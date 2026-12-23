// ws содержит ws.Handler для запуска WebSocket сервера
// с целью поддержки долговременных соединений с пользователями.
package ws

import (
	"net/http"

	"github.com/coder/websocket"

	"quartz/internal/common/auth"
	"quartz/internal/gateway/messenger"
	"quartz/internal/gateway/service"
)

// Handler является реализацией http.Handler, обслуживающей WebSocket соединения.
type Handler struct {
	auth           *auth.Authentication
	messenger      *messenger.Client
	hub            *service.Gateway
	originPatterns []string
}

// NewHandler создает Handler для обслуживания WebSocket соединений.
func NewHandler(
	authentication *auth.Authentication,
	messengerClient *messenger.Client,
	hub *service.Gateway,
	originPatterns []string,
) *Handler {
	return &Handler{
		auth:           authentication,
		messenger:      messengerClient,
		hub:            hub,
		originPatterns: originPatterns,
	}
}

// ServeHTTP реализует обработку WebSocket соединения с пользователем.
func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: h.originPatterns,
	})
	if err != nil {
		return
	}

	conn.SetReadLimit(readLimit)

	session := &clientSession{
		conn:      conn,
		auth:      h.auth,
		messenger: h.messenger,
		hub:       h.hub,
		outbox:    make(chan []byte, outboxSize),
	}

	session.run(r.Context())
}
