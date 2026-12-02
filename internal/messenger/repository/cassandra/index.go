package cassandra

import (
	"context"

	"quartz/internal/messenger/domain"
	"quartz/internal/messenger/repository/cassandra/db"
)

// ScanMessages считывает все сообщения батчами по 200.
func (r *Messenger) ScanMessages(ctx context.Context, action func(context.Context, domain.Message) error) error {
	iter := r.session.Session.Query(
		"SELECT chat_id, message_id, sender_id, content, deleted FROM messages",
	).WithContext(ctx).PageSize(200).Iter()

	var row db.MessagesStruct
	for iter.Scan(&row.ChatId, &row.MessageId, &row.SenderId, &row.Content, &row.Deleted) {
		if err := action(ctx, rowToMessage(row)); err != nil {
			_ = iter.Close()
			return err
		}
	}
	return iter.Close()
}
