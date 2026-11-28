package gateway

import (
	"context"
	"encoding/json"

	"github.com/google/uuid"
	"github.com/nats-io/nats.go"
	"github.com/redis/go-redis/v9"

	"quartz/internal/api/bus"
	"quartz/internal/api/wsevent"
	"quartz/internal/common/rediskey"
)

// dispatch осуществляет доставку события указанным пользователям.
// Определяет шлюзы, к которым указанные пользователи подключены, после чего
// передает шлюзам указание доставить сообщение конкретному пользователю.
//
// Важно: на первой ошибке доставка останавливается, TODO: изменить логику доставки на более надежную.
func (c *Client) dispatch(ctx context.Context, recipientIDs []uuid.UUID, event wsevent.WSEvent) error {
	payload, err := json.Marshal(event)
	if err != nil {
		return err
	}

	pipe := c.r.Pipeline()
	userGateways := make([]*redis.StringSliceCmd, len(recipientIDs))
	for i, userID := range recipientIDs {
		userGateways[i] = pipe.SMembers(ctx, rediskey.UserGateways(userID))
	}
	if _, err := pipe.Exec(ctx); err != nil {
		return err
	}

	gatewayUsers := make(map[string][]uuid.UUID)
	for i, userID := range recipientIDs {
		for _, gateway := range userGateways[i].Val() {
			gatewayUsers[gateway] = append(gatewayUsers[gateway], userID)
		}
	}

	for gateway, userIDs := range gatewayUsers {
		gatewayID, err := uuid.Parse(gateway)
		if err != nil {
			return err
		}

		subject := bus.SubjectGatewayDeliver(gatewayID)
		msg := nats.NewMsg(subject)
		msg.Data = payload
		for _, userID := range userIDs {
			msg.Header.Add(bus.HeaderRecipient, userID.String())
		}

		if err := c.nc.PublishMsg(msg); err != nil {
			return err
		}
	}

	return nil
}
