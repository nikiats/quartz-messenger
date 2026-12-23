// nats содержит объект Subscriber для подписки на события из NATS.
package nats

import (
	"encoding/json"
	"log/slog"

	"github.com/google/uuid"
	"github.com/nats-io/nats.go"

	"quartz/internal/api/bus"
	"quartz/internal/gateway/service"
)

// Subscriber получает сообщения из NATS и вызывает
// соответствующие хендлеры service.Hub.
type Subscriber struct {
	nc  *nats.Conn
	hub *service.Gateway
}

// NewSubscriber создает подписчика на события NATS,
// требующие действий со стороны шлюза.
func NewSubscriber(nc *nats.Conn, hub *service.Gateway) *Subscriber {
	return &Subscriber{
		nc:  nc,
		hub: hub,
	}
}

// Start запускает подписку на события NATS и сразу возвращает управление.
func (s *Subscriber) Start(gatewayID uuid.UUID) error {
	if _, err := s.nc.Subscribe(bus.SubjectSessionRevoked, s.handleSessionRevoked); err != nil {
		return err
	}

	_, err := s.nc.Subscribe(bus.SubjectGatewayDeliver(gatewayID), s.handleDeliver)
	return err
}

// handleSessionRevoked обрабатывает событие отзыва сессии.
func (s *Subscriber) handleSessionRevoked(msg *nats.Msg) {
	var event bus.SessionRevokedEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		slog.Warn("invalid session revoked event", "error", err)
		return
	}

	s.hub.CloseSession(event.SessionID)
}

// handleDeliver обрабатывает событие поступления сообщения.
func (s *Subscriber) handleDeliver(msg *nats.Msg) {
	for _, recipient := range msg.Header.Values(bus.HeaderRecipient) {
		userID, err := uuid.Parse(recipient)
		if err != nil {
			slog.Warn("invalid recipient", "recipient", recipient, "error", err)
			continue
		}

		s.hub.Deliver(userID, msg.Data)
	}
}
