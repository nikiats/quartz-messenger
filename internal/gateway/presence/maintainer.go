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
// Необходимо для ситуаций, когда шлюз упал и не
// удалил записи о подключенных пользователях.
type Maintainer struct {
	rdb                *redis.Client
	gatewayID          uuid.UUID
	gatewayPresenceTTL time.Duration
}

// NewMaintainer создает объект *Maintainer
// для обслуживания данных о шлюзах и пользователях.
func NewMaintainer(gatewayID uuid.UUID, rdb *redis.Client, gatewayPresenceTTL time.Duration) *Maintainer {
	return &Maintainer{
		gatewayID:          gatewayID,
		rdb:                rdb,
		gatewayPresenceTTL: gatewayPresenceTTL,
	}
}

// Start запускает периодические попытки выполнить обслуживание
// данных о шлюзах и пользователях.
// Сразу возвращает управление.
// Остановка выполняется путем отмены ctx.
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

// processGateways проверяет у каждого шлюза, не прошло ли с
// момента присутствия больше времени чем TTL присутствия.
// Если это так, значит шлюз упал и необходимо выполнить очистку данных
// о подключенных к нему пользователях.
func (m *Maintainer) processGateways(ctx context.Context) error {
	gateways, err := m.rdb.SMembers(ctx, rediskey.GatewaysAll()).Result()
	if err != nil {
		return err
	}
	gatewaysTimeKeys := make([]string, 0, len(gateways))
	for _, gatewayID := range gateways {
		uuid := uuid.MustParse(gatewayID)
		gatewaysTimeKeys = append(gatewaysTimeKeys, rediskey.GatewayTime(uuid))
	}

	presenceTimes, err := m.rdb.MGet(ctx, gatewaysTimeKeys...).Result()
	for i, activeAt := range presenceTimes {
		if activeAt == nil {
			continue
		}
		activeAtParsed, err := time.Parse(rediskey.GatewayTimeLayout, activeAt.(string))
		if err != nil {
			slog.Error("failed to parse gateway active time", "error", err)
			continue
		}
		gatewayID := gateways[i]
		uuid := uuid.MustParse(gatewayID)
		if time.Since(activeAtParsed) > m.gatewayPresenceTTL {
			err := m.eraseGateway(ctx, uuid)
			if err != nil {
				slog.Error("failed to erase gateway", "error", err)
			}
		}
	}
	return nil
}

// eraseGateway очищает связи пользователей с указанным
// шлюзом по его gatewayID, после чего удаляет запись о
// активности шлюза.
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

	gatewaysAllKey := rediskey.GatewaysAll()
	if err := m.rdb.SRem(ctx, gatewaysAllKey, gatewayID.String()).Err(); err != nil {
		return err
	}

	gatewayTimeKey := rediskey.GatewayTime(gatewayID)
	if err := m.rdb.Del(ctx, gatewayTimeKey).Err(); err != nil {
		return err
	}

	if err := m.rdb.Del(ctx, gatewayUsersKey).Err(); err != nil {
		return err
	}

	return nil
}
