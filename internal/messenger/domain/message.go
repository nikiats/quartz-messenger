package domain

import (
	"time"

	"github.com/google/uuid"
)

// MessageContent отображает содержимое сообщения.
// Может в дальнейшем меняться для добавления новых видов контента.
type MessageContent struct {
	Text string
}

// Message содержит контент сообщения с метаданными.
type Message struct {
	ID       int64
	ChatID   int64
	SenderID uuid.UUID
	SentAt   time.Time
	Content  MessageContent
	Deleted  bool
}

// MessageQuery представляет набор правил
// для подгрузки истории сообщений.
type MessageQuery struct {
	Before *int64
	After  *int64
	Limit  int
	Search string
}
