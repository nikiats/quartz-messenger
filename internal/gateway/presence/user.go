package presence

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"

	"quartz/internal/common/rediskey"
)

// Presence позволяет управлять связями пользователя и шлюза в Redis.
// Возможна регистрация и удаление связей шлюз->пользователи и пользователь->шлюзы.
type Presence struct {
	rdb       *redis.Client
	gatewayID uuid.UUID
}

// New создает объект Presence
func New(rdb *redis.Client, gatewayID uuid.UUID) *Presence {
	return &Presence{
		rdb:       rdb,
		gatewayID: gatewayID,
	}
}

func (p *Presence) Register(ctx context.Context, userID uuid.UUID) error {
	err := p.rdb.SAdd(ctx, rediskey.GatewayUsers(p.gatewayID), userID.String()).Err()
	if err != nil {
		return fmt.Errorf("register gateway -> users[], user %s: %w", userID, err)
	}

	err = p.rdb.SAdd(ctx, rediskey.UserGateways(userID), p.gatewayID.String()).Err()
	if err != nil {
		return fmt.Errorf("register user -> gateway[], user %s: %w", userID, err)
	}

	return nil
}

func (p *Presence) Unregister(ctx context.Context, userID uuid.UUID) error {
	err := p.rdb.SRem(ctx, rediskey.UserGateways(userID), p.gatewayID.String()).Err()
	if err != nil {
		return fmt.Errorf("unregister user -> gateway[], user %s: %w", userID, err)
	}

	err = p.rdb.SRem(ctx, rediskey.GatewayUsers(p.gatewayID), userID.String()).Err()
	if err != nil {
		return fmt.Errorf("unregister gateway -> user[], user %s: %w", userID, err)
	}

	return nil
}
