// presence содержит объект User для управления связями между
// пользователями и шлюзами в Redis.
// Также предоставляет объект Gateway для управления присутствием
// шлюза и обслуживания его через Maintainer.
package presence

import (
	"context"
	"errors"
	"fmt"
	"quartz/internal/common/rediskey"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// Gateway поддерживает присутствие шлюза в Redis.
// После остановки, следующая обработка обслуживающим шлюзом
// (при его наличии) приведет к тому, что все присутствия пользователей
// на данном шлюзе будут удалены.
type Gateway struct {
	rdb                *redis.Client
	gatewayPresenceTTL time.Duration
	gatewayID          uuid.UUID
}

// NewGateway создает presence.Gateway для управления записью о присутствии шлюза в Redis.
func NewGateway(gatewayID uuid.UUID, rdb *redis.Client, gatewayPresenceTTL time.Duration) *Gateway {
	return &Gateway{
		gatewayID:          gatewayID,
		rdb:                rdb,
		gatewayPresenceTTL: gatewayPresenceTTL,
	}
}

// Start запускает поддержку присутствия шлюза в Redis.
// При ошибке продления присутствия, вызывает cancel, который должен останавливать шлюз.
func (g *Gateway) Start(ctx context.Context, cancel context.CancelCauseFunc) error {
	if err := g.startPresence(ctx); err != nil {
		return fmt.Errorf("failed to register gateway presence: %w", err)
	}

	go func() {
		ticker := time.NewTicker(g.gatewayPresenceTTL / 3)
		defer ticker.Stop()

		for {
			select {
			case <-ticker.C:
				if err := g.updatePresence(ctx); err != nil {
					cancel(fmt.Errorf("failed to prolong gateway presence: %w", err))
					return
				}
			case <-ctx.Done():
				return
			}
		}
	}()
	return nil
}

// startPresence выполняет первоначальную запись данных
// о шлюзе в Redis.
func (g *Gateway) startPresence(ctx context.Context) error {
	activeAt := time.Now().Format(rediskey.GatewayTimeLayout)
	err := g.rdb.Set(
		ctx,
		rediskey.GatewayTime(g.gatewayID),
		activeAt,
		g.gatewayPresenceTTL,
	).Err()
	if err != nil {
		return err
	}

	return g.rdb.SAdd(ctx, rediskey.GatewaysAll(), g.gatewayID.String()).Err()
}

// startPresence продлевает TTL записей о шлюзе в Redis.
func (g *Gateway) updatePresence(ctx context.Context) error {
	updated, err := g.rdb.SetXX(
		ctx,
		rediskey.GatewayTime(g.gatewayID),
		time.Now().Format(rediskey.GatewayTimeLayout),
		g.gatewayPresenceTTL,
	).Result()
	if err != nil {
		return err
	}

	if !updated {
		return errors.New("gateway presence expired")
	}
	return nil
}
