package service

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
)

const unregisterTimeout = 5 * time.Second

var ErrHubClosed = errors.New("hub is closed")

type Presence interface {
	Register(ctx context.Context, userID uuid.UUID) error
	Unregister(ctx context.Context, userID uuid.UUID) error
}

// Gateway представляет интерфейс для работы со шлюзом:
//   - методы добавления и удаления соединения в реестр;
//   - методы доставки сообщений и принудительного разрыва соединений.
type Gateway struct {
	mu     sync.Mutex
	closed bool
	r      *registry
	p      Presence
}

// NewGateway создает объект для управления реестром соединений
func NewGateway(presence Presence) *Gateway {
	return &Gateway{
		r: newRegistry(),
		p: presence,
	}
}

func (h *Gateway) Connect(ctx context.Context, conn connection) error {
	h.mu.Lock()
	defer h.mu.Unlock()

	if h.closed {
		return ErrHubClosed
	}

	h.r.add(conn)

	if err := h.p.Register(ctx, conn.UserID()); err != nil {
		h.r.remove(conn)
		return err
	}

	return nil
}

func (h *Gateway) Disconnect(conn connection) {
	h.mu.Lock()
	defer h.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), unregisterTimeout)
	defer cancel()

	h.remove(ctx, conn)
}

func (h *Gateway) Deliver(userID uuid.UUID, payload []byte) {
	for _, conn := range h.r.byUser(userID) {
		conn.Deliver(payload)
	}
}

func (h *Gateway) CloseSession(sessionID uuid.UUID) {
	for _, conn := range h.r.bySession(sessionID) {
		go conn.Close("session revoked")
	}
}

func (h *Gateway) CloseAll(ctx context.Context) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.closed = true

	for _, conn := range h.r.all() {
		h.remove(ctx, conn)
		go conn.Close("server shutdown")
	}
}

func (h *Gateway) remove(ctx context.Context, conn connection) {
	if !h.r.remove(conn) {
		return
	}

	if err := h.p.Unregister(ctx, conn.UserID()); err != nil {
		slog.Error("presence unregister failed", "error", err)
	}
}
