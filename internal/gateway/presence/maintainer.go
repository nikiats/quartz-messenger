package presence

import (
	"context"
	"errors"
	"log/slog"
	"quartz/internal/common/rediskey"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// Maintainer используется для поддержки актуального состояния
// связей между пользователями и шлюзами.
// Необходим для ситуаций, когда шлюз упал и не
// удалил записи о подключенных пользователях.
type Maintainer struct {
	rdb                *redis.Client
	gatewayID          uuid.UUID
	gatewayPresenceTTL time.Duration
}

// NewMaintainer создает объект presence.Maintainer
// для обслуживания данных о шлюзах и пользователях.
// Выполнение Maintainer необходимо для поддержки актуальности данных в Redis.
func NewMaintainer(gatewayID uuid.UUID, rdb *redis.Client, gatewayPresenceTTL time.Duration) *Maintainer {
	return &Maintainer{
		gatewayID:          gatewayID,
		rdb:                rdb,
		gatewayPresenceTTL: gatewayPresenceTTL,
	}
}

// Start запускает периодические попытки выполнить обслуживание
// данных о шлюзах и пользователях.
// Если шлюз-maintainer уже есть, не выполняет действий по обслуживанию.
// Сразу возвращает управление.
// Остановка выполняется путем отмены контекста.
func (m *Maintainer) Start(ctx context.Context) {
	ticker := time.NewTicker(m.gatewayPresenceTTL / 3)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			if err := m.maintain(ctx); err != nil {
				slog.Error("maintainance failed", "error", err)
			}
		case <-ctx.Done():
			return
		}
	}
}

// maintain выполняет попытку стать обслуживающим шлюзом и
// в случае успеха сразу выполняет обслуживание processGateways.
// В случае неудачи (например, уже есть обслуживающий шлюз),
// функция не выполняет действий.
func (m *Maintainer) maintain(ctx context.Context) error {
	setArgs := redis.SetArgs{
		Mode: string(redis.NX),
		Get:  true,
		TTL:  m.gatewayPresenceTTL,
	}
	stringID := m.gatewayID.String()
	old, err := m.rdb.SetArgs(
		ctx,
		rediskey.GatewayMaintainer(),
		stringID,
		setArgs,
	).Result()
	if err != nil && !errors.Is(err, redis.Nil) {
		return err
	}

	if !errors.Is(err, redis.Nil) && old != stringID {
		return nil
	}

	if old == stringID {
		if err := m.rdb.Expire(
			ctx,
			rediskey.GatewayMaintainer(),
			m.gatewayPresenceTTL,
		).Err(); err != nil {
			return err
		}
	}

	return m.processGateways(ctx)
}

// processGateways очищает связи шлюзов, чей ключ присутствия истёк.
func (m *Maintainer) processGateways(ctx context.Context) error {
	gateways, err := m.rdb.SMembers(ctx, rediskey.GatewaysAll()).Result()
	if err != nil {
		return err
	}
	pipe := m.rdb.Pipeline()
	checks := make(map[uuid.UUID]*redis.IntCmd, len(gateways))
	for _, rawID := range gateways {
		gatewayID, err := uuid.Parse(rawID)
		if err != nil {
			slog.Error("invalid gateway ID", "id", rawID, "error", err)
			continue
		}
		checks[gatewayID] = pipe.Exists(ctx, rediskey.GatewayTime(gatewayID))
	}

	if _, err := pipe.Exec(ctx); err != nil {
		return err
	}
	for gatewayID, check := range checks {
		if check.Val() != 0 {
			continue
		}
		if err := m.eraseGateway(ctx, gatewayID); err != nil {
			slog.Error("failed to erase gateway", "gateway", gatewayID, "error", err)
		}
	}
	return nil
}

// eraseGateway очищает связи пользователей с указанным
// шлюзом и удаляет его из общего списка после очистки.
func (m *Maintainer) eraseGateway(ctx context.Context, gatewayID uuid.UUID) error {
	gatewayUsersKey := rediskey.GatewayUsers(gatewayID)
	users, err := m.rdb.SMembers(ctx, gatewayUsersKey).Result()
	if err != nil {
		return err
	}

	for _, userID := range users {
		userGatewayKey := rediskey.UserGateways(uuid.MustParse(userID))
		if err := m.rdb.SRem(ctx, userGatewayKey, gatewayID.String()).Err(); err != nil {
			return err
		}
	}

	gatewayTimeKey := rediskey.GatewayTime(gatewayID)
	if err := m.rdb.Del(ctx, gatewayTimeKey).Err(); err != nil {
		return err
	}

	if err := m.rdb.Del(ctx, gatewayUsersKey).Err(); err != nil {
		return err
	}

	return m.rdb.SRem(ctx, rediskey.GatewaysAll(), gatewayID.String()).Err()
}
