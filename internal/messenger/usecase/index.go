package usecase

import (
	"context"
	"log/slog"
	"time"

	"quartz/internal/messenger/domain"
)

// MessageIndex описывает интерфейс взаимодействия с поисковым сервисом
// для поиска и индексации сообщений.
type MessageIndex interface {
	Search(ctx context.Context, chatID int64, query domain.MessageQuery) ([]domain.Message, error)
	Index(ctx context.Context, message domain.Message) error
}

// indexMessage выполняет индексацию сообщения с указанным (chatID, messageID)
// в поисковом сервисе.
func (m *Messages) indexMessage(ctx context.Context, chatID, messageID int64) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	message, err := m.r.GetMessage(ctx, chatID, messageID)
	if err == nil {
		err = m.indexer.Index(ctx, message)
	}
	if err != nil {
		slog.Warn("message indexing failed", "chat", chatID, "message", messageID, "error", err)
	}
}
