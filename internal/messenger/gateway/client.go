package gateway

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"github.com/nats-io/nats.go"
	"github.com/redis/go-redis/v9"

	"quartz/internal/api/bus"
	"quartz/internal/api/wsevent"
	"quartz/internal/common/rediskey"
	"quartz/internal/messenger/domain"
)

// Client представляет методы работы со шлюзами:
//   - Отправка сообщения всем указанным пользователям;
//   - Уведомление шлюзов об истечении сессии пользователя.
type Client struct {
	nc         *nats.Conn
	r          *redis.Client
	revokedTTL time.Duration
}

// NewClient создает gateway.Client для работы со шлюзами.
func NewClient(natsConn *nats.Conn, redis *redis.Client, revokedTTL time.Duration) *Client {
	return &Client{
		nc:         natsConn,
		r:          redis,
		revokedTTL: revokedTTL,
	}
}

// DeliverMessage доставляет сообщение пользователям с ID из recipientIDs.
// Не подтверждает успешность доставки сообщения пользователям.
// При возникновении ошибки отправка адресатам прекращается.
// Даже при возникновении ошибки некоторые пользователи могут получить сообщение.
func (c *Client) DeliverMessage(ctx context.Context, recipientIDs []uuid.UUID, message domain.Message) error {
	return c.dispatch(
		ctx,
		recipientIDs,
		wsevent.NewReceiveMessage(
			message.ChatID,
			message.ID,
			message.SenderID,
			message.SentAt,
			message.Content.Text,
		),
	)
}

// InvalidateSession передает всем шлюзам сообщение об аннулировании
// сессии с указанным sessionID.
func (c *Client) InvalidateSession(ctx context.Context, sessionID uuid.UUID) error {
	if err := c.r.Set(ctx, rediskey.RevokedSession(sessionID), "1", c.revokedTTL).Err(); err != nil {
		return err
	}

	data, err := json.Marshal(bus.SessionRevokedEvent{SessionID: sessionID})
	if err != nil {
		return err
	}

	return c.nc.Publish(bus.SubjectSessionRevoked, data)
}
