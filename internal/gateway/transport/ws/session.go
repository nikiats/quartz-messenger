package ws

import (
	"context"
	"encoding/json"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
	"github.com/google/uuid"

	"quartz/internal/common/auth"
	"quartz/internal/gateway/messenger"
	"quartz/internal/gateway/service"
)

const (
	idleTimeout  = 60 * time.Second
	reauthGap    = 30 * time.Second
	writeTimeout = 5 * time.Second
	readLimit    = 16 << 10
	outboxSize   = 256
)

// clientSession управляет соединением пользователя со шлюзом.
type clientSession struct {
	conn      *websocket.Conn
	auth      *auth.Authentication
	messenger *messenger.Client
	hub       *service.Gateway

	userID    uuid.UUID
	sessionID uuid.UUID

	askReauthTimer *time.Timer
	expireTimer    *time.Timer

	// очередь сообщений, отправляемых пользователю
	// нужна, чтобы доставки не зависали в ожидании доставки по WebSocket
	outbox     chan []byte
	overflowed atomic.Bool
}

func (s *clientSession) UserID() uuid.UUID {
	return s.userID
}

func (s *clientSession) SessionID() uuid.UUID {
	return s.sessionID
}

// Deliver вызывается при получении данных шлюзом
// и доставляет их пользователю по WebSocket.
// Перед доставкой данные попадают в outbox, который позволяет
// избежать блокирование вызывающей стороны на время доставки по сети.
func (s *clientSession) Deliver(payload []byte) {
	select {
	case s.outbox <- payload:
	default:
		if !s.overflowed.Swap(true) {
			// TODO: обрабатывать ситуацию переполнения аутбокса, не разрывая соединение с пользователем.
			go s.Close("delivery queue overflow")
		}
	}
}

// Close закрывает WebSocket соединение.
func (s *clientSession) Close(reason string) {
	_ = s.conn.Close(websocket.StatusPolicyViolation, reason)
}

// run запускает цикл получения и обработки сообщений, поступающих через WebSocket.
// При ошибке обработки сообщения, соединение закрывается.
// Закрывает соединение по тайм-ауту при отсутствии сообщений.
func (s *clientSession) run(ctx context.Context) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer s.hub.Disconnect(s)
	defer s.stopTimers()

	go s.streamFromOutbox(ctx)

	idleTimer := time.AfterFunc(idleTimeout, func() {
		s.Close("idle timeout")
	})
	defer idleTimer.Stop()

	for {
		messageType, data, err := s.conn.Read(ctx)
		if err != nil {
			return
		}
		idleTimer.Reset(idleTimeout)

		if messageType != websocket.MessageText {
			s.Close("expected text message")
			return
		}

		if err := s.handle(ctx, data); err != nil {
			slog.Debug("closing websocket session", "user", s.userID, "error", err)
			s.Close("request rejected")
			return
		}
	}
}

// streamFromOutbox выполняет доставку сообщений, поступающих в буфер,
// по WebSocket соединению.
func (s *clientSession) streamFromOutbox(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case payload := <-s.outbox:
			if err := s.write(ctx, payload); err != nil {
				return
			}
		}
	}
}

// send отправляет пользователю сообщение шлюза.
func (s *clientSession) send(ctx context.Context, data any) error {
	payload, err := json.Marshal(data)
	if err != nil {
		return err
	}

	return s.write(ctx, payload)
}

// write выполняет запись сериализованного сообщения в WebSocket.
func (s *clientSession) write(ctx context.Context, payload []byte) error {
	ctx, cancel := context.WithTimeout(ctx, writeTimeout)
	defer cancel()

	return s.conn.Write(ctx, websocket.MessageText, payload)
}

// isAuthorized определяет, является ли соединение авторизованным.
func (s *clientSession) isAuthorized() bool {
	return s.userID != uuid.Nil
}

// setupSessionExpiry задает время, спустя которое без повторной авторизации
// клиент будет принудительно отключен.
// За clientSession.reauthGap до этого момента направляет приглашение повторно
// авторизоваться клиенту.
// При успешной авторизации таймер истечения сессии будет обновлен.
func (s *clientSession) setupSessionExpiry(expiresAt time.Time) {
	s.stopTimers()

	ttl := time.Until(expiresAt)

	s.askReauthTimer = time.AfterFunc(ttl-reauthGap, func() {
		_ = s.send(context.Background(), requireAuthorize{base{methodRequireAuthorize}})
	})

	s.expireTimer = time.AfterFunc(ttl, func() {
		s.Close("session expired")
	})
}

// stopTimers отключает таймеры слежения
// за временем неактивности и моментом истечения сессии.
func (s *clientSession) stopTimers() {
	if s.askReauthTimer != nil {
		s.askReauthTimer.Stop()
	}
	if s.expireTimer != nil {
		s.expireTimer.Stop()
	}
}
