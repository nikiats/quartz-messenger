package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"quartz/internal/common/auth"
	"quartz/internal/common/token"
	"quartz/internal/gateway/config"
	"quartz/internal/gateway/messenger"
	"quartz/internal/gateway/presence"
	"quartz/internal/gateway/registry"
	ns "quartz/internal/gateway/transport/nats"
	"quartz/internal/gateway/transport/ws"
	"quartz/internal/gateway/usecase"
	"syscall"
	"time"

	"github.com/google/uuid"
	"github.com/nats-io/nats.go"
	"github.com/redis/go-redis/v9"
)

const defaultGatewayPresenceTTL = 30 * time.Second

// run выполняет запуск шлюза, последовательно проводящий:
//
//   - установку соединений NATS, Redis
//   - настройку компонентов бизнес-логики и клиентов
//   - прием запросов и соединений через NATS и WebSocket
//   - корректное завершение работы по SIGTERM и логгирование ошибок
func run(cfg config.Config) error {
	gatewayID := uuid.New()

	signalCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	ctx, cancel := context.WithCancelCause(signalCtx)
	defer cancel(nil)

	// соединения: NATS и Redis
	nc, err := connectNATS(cfg.NATSUrl)
	if err != nil {
		return err
	}
	defer nc.Drain()
	rdb, err := connectRedis(ctx, cfg.RedisAddress)
	if err != nil {
		return err
	}
	defer rdb.Close()

	// бизнес логика: хаб, аутентификация и клиент к сервису мессенджера
	hub := usecase.NewHub(registry.New(), presence.New(rdb, gatewayID))
	authentication := auth.NewAuthentication(rdb, token.NewVerifier(cfg.JWTSecret))
	messengerClient := messenger.NewClient(nc)

	gatewayPresence := presence.NewGateway(gatewayID, rdb, cfg.GatewayPresenceTTL)
	if err := gatewayPresence.Start(ctx, cancel); err != nil {
		return err
	}
	maintainer := presence.NewMaintainer(gatewayID, rdb, cfg.GatewayPresenceTTL)
	go maintainer.Start(ctx)

	// транспорт: WebSocket и NATS подписчик
	if err := ns.NewSubscriber(nc, hub).Start(gatewayID); err != nil {
		return err
	}
	wsServer := newWSServer(cfg, authentication, messengerClient, hub)

	// запуск
	errs := make(chan error, 1)
	go func() {
		errs <- wsServer.ListenAndServe()
	}()

	slog.Info("gateway started", "id", gatewayID, "ws", cfg.WSAddress)

	// обработка ошибок
	select {
	case err := <-errs:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			cancel(err)
		}
	case <-ctx.Done():
	}

	return shutdown(wsServer, hub, context.Cause(ctx))
}

// connectNATS создает соединение с NATS для
// обслуживания событий и вызова сервиса мессенджера.
func connectNATS(url string) (*nats.Conn, error) {
	nc, err := nats.Connect(
		url,
		nats.Name("gateway"),
		nats.MaxReconnects(-1),
		nats.ReconnectWait(5*time.Second),
		nats.DisconnectErrHandler(func(_ *nats.Conn, err error) { slog.Warn("nats disconnected", "error", err) }),
		nats.ReconnectHandler(func(_ *nats.Conn) { slog.Info("nats reconnected") }),
	)
	if err != nil {
		return nil, fmt.Errorf("connect to nats: %w", err)
	}
	return nc, nil
}

// connectRedis создает соединение с СУБД Redis.
func connectRedis(ctx context.Context, addr string) (*redis.Client, error) {
	rdb := redis.NewClient(&redis.Options{Addr: addr})
	if err := rdb.Ping(ctx).Err(); err != nil {
		rdb.Close()
		return nil, fmt.Errorf("connect to redis: %w", err)
	}

	return rdb, nil
}

// newWSServer создает и настраивает HTTP
// сервер для обслуживания WebSocket соединений.
func newWSServer(
	cfg config.Config,
	authentication *auth.Authentication,
	messengerClient *messenger.Client,
	hub *usecase.Hub,
) *http.Server {
	public := http.NewServeMux()
	public.Handle("GET /ws", ws.NewHandler(authentication, messengerClient, hub, cfg.OriginPatterns))
	return &http.Server{
		Addr:              cfg.WSAddress,
		Handler:           public,
		ReadHeaderTimeout: 5 * time.Second,
	}
}

// shutdown выполняет корректное завершение работы:
// перестает принимать соединения и очищает данные о соединениях.
func shutdown(server *http.Server, hub *usecase.Hub, cause error) error {
	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()

	shutdownErr := server.Shutdown(shutdownCtx)
	if shutdownErr != nil && !errors.Is(shutdownErr, http.ErrServerClosed) {
		slog.Error("ws server shutdown failed", "error", shutdownErr)
	}

	hub.CloseAll(shutdownCtx)
	if cause != nil && !errors.Is(cause, context.Canceled) {
		return cause
	}
	if shutdownErr != nil && !errors.Is(shutdownErr, http.ErrServerClosed) {
		return shutdownErr
	}

	slog.Info("gateway stopped gracefully")
	return nil
}
