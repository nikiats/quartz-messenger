package usecase

import (
	"context"
	"errors"
	"log/slog"
	"quartz/internal/common/snowflake"
	"quartz/internal/messenger/domain"

	"github.com/google/uuid"
)

// Messages представляет набор методов для действий с сообщениями мессенджера.
type Messages struct {
	r           MessengerRepository
	gateway     Gateway
	idempotency IdempotencyRepository
	ids         IDGenerator
	indexer     MessageIndex
}

// NewMessages создает usecase.Messages для работы с сообщениями.
//   - r: хранилище не административных сущностей;
//   - gateway: клиент к шлюзам;
//   - idempotency: получение идемпотентных ID;
//   - ids: генератор уникальных ID;
//   - indexer: поисковой индекс;
func NewMessages(
	r MessengerRepository,
	gateway Gateway,
	idempotency IdempotencyRepository,
	ids IDGenerator,
	indexer MessageIndex,
) *Messages {
	return &Messages{
		r:           r,
		gateway:     gateway,
		idempotency: idempotency,
		ids:         ids,
		indexer:     indexer,
	}
}

// History для пользователя с userID подгружает сообщения чата с chatID по границам
// и поисковому запросу, задаваемым в query.
// Перед этим проверяет права пользователя читать данный чат.
//
// При отсутствии поискового запроса (пустая строка в query.Search),
// выполняет простую загрузку сообщений из БД.
// При наличии запроса, сообщения загружаются через поисковой индекс.
func (m *Messages) History(
	ctx context.Context,
	userID uuid.UUID,
	chatID int64,
	query domain.MessageQuery,
) ([]domain.Message, bool, error) {
	if _, err := activeChat(ctx, m.r, chatID, userID); err != nil {
		return nil, false, err
	}

	getMessages := m.r.GetMessages
	if query.Search != "" {
		getMessages = m.indexer.Search
	}

	limit := query.Limit
	query.Limit = limit + 1

	messages, err := getMessages(ctx, chatID, query)
	if err != nil {
		return nil, false, err
	}

	hasMore := len(messages) > limit
	if hasMore {
		messages = messages[:limit]
	}

	return messages, hasMore, nil
}

// Send отправляет сообщение в чат с chatID от пользователя с senderID.
// Для идемпотентности отправки ключом служит clientMessageID.
// Перед отправкой выполняется проверка прав пользователя на отправку в данный чат.
//
// Возвращает объект, описывающий отправленное сообщение, содержащий ID и время отправки.
func (m *Messages) Send(
	ctx context.Context,
	senderID uuid.UUID,
	chatID int64,
	clientMessageID uuid.UUID,
	content domain.MessageContent,
) (domain.Message, error) {
	if _, err := activeChat(ctx, m.r, chatID, senderID); err != nil {
		return domain.Message{}, err
	}

	newID := m.ids.Generate()
	messageID, err := m.idempotency.MessageID(ctx, chatID, senderID, clientMessageID, newID)
	if err != nil {
		return domain.Message{}, err
	}

	message := domain.Message{
		ID:       messageID,
		ChatID:   chatID,
		SenderID: senderID,
		SentAt:   snowflake.Time(messageID),
		Content:  content,
	}

	saved := false
	if messageID != newID {
		_, err := m.r.GetMessage(ctx, chatID, messageID)
		switch {
		case err == nil:
			saved = true
		case !errors.Is(err, domain.ErrMessageNotFound):
			return domain.Message{}, err
		}
	}

	if !saved {
		if err := m.r.CreateMessage(ctx, message); err != nil {
			return domain.Message{}, err
		}
	}

	if err := m.r.UpdateChatActivity(ctx, message); err != nil {
		return domain.Message{}, err
	}

	// TODO: ограничение параллелизма, система воркеров для индексации
	background := context.WithoutCancel(ctx)
	go m.deliver(background, message)
	go m.indexMessage(background, chatID, message.ID)

	return message, nil
}

// deliver доставляет сообщение всем участникам чата, в который
// оно было отправлено.
func (m *Messages) deliver(ctx context.Context, message domain.Message) {
	members, err := m.r.GetChatMembers(ctx, message.ChatID)
	if err != nil {
		slog.Warn("message delivery failed", "chat", message.ChatID, "error", err)
		return
	}

	recipientIDs := make([]uuid.UUID, 0, len(members))
	for _, member := range members {
		if member.UserID != message.SenderID {
			recipientIDs = append(recipientIDs, member.UserID)
		}
	}

	if err := m.gateway.DeliverMessage(ctx, recipientIDs, message); err != nil {
		slog.Warn("message delivery failed", "chat", message.ChatID, "error", err)
	}
}
