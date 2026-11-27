package presence

import (
	"context"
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

func NewGateway(gatewayID uuid.UUID, rdb *redis.Client, gatewayPresenceTTL time.Duration) *Gateway {
	return &Gateway{
		gatewayID:          gatewayID,
		rdb:                rdb,
		gatewayPresenceTTL: gatewayPresenceTTL,
	}
}

func (g *Gateway) Start(ctx context.Context, cancel context.CancelCauseFunc) {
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
}

func (g *Gateway) updatePresence(ctx context.Context) error {
	activeAt := time.Now().Format(rediskey.GatewayTimeLayout)
	return g.rdb.Set(
		ctx,
		rediskey.GatewayTime(g.gatewayID),
		activeAt,
		g.gatewayPresenceTTL,
	).Err()
}
