package presence

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"

	"quartz/internal/common/rediskey"
)

// User позволяет управлять связями пользователя и шлюза в Redis.
// Возможна регистрация и удаление связей шлюз -> пользователи и пользователь -> шлюзы.
type User struct {
	rdb       *redis.Client
	gatewayID uuid.UUID
}

// New создает объект presence.Presence для управления присутствием пользователя в шлюзах.
func New(rdb *redis.Client, gatewayID uuid.UUID) *User {
	return &User{
		rdb:       rdb,
		gatewayID: gatewayID,
	}
}

// Register записывает в Redis связь пользователя и шлюза в обоих направлениях.
func (p *User) Register(ctx context.Context, userID uuid.UUID) error {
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

// Unregister удаляет из Redis запись о связи пользователя и шлюза в обоих направлениях.
func (p *User) Unregister(ctx context.Context, userID uuid.UUID) error {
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
