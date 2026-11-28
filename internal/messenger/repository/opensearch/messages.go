package opensearch

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	opensearchsdk "github.com/opensearch-project/opensearch-go/v5"
	"github.com/opensearch-project/opensearch-go/v5/opensearchapi"
	"github.com/opensearch-project/opensearch-go/v5/opensearchutil"

	"quartz/internal/messenger/domain"
)

var ErrNotConfirmed = errors.New("index or alias creation not confirmed")

const messagesIndex = "messages-v1"
const messagesAlias = "messages"

const messagesMapping = `{
	"aliases": {"` + messagesAlias + `": {}},
	"settings": {"number_of_shards": 1, "number_of_replicas": 0},
	"mappings": {
		"properties": {
			"chat_id": {"type": "long"},
			"message_id": {"type": "long"},
			"sender_id": {"type": "keyword"},
			"sent_at": {"type": "date"},
			"text": {"type": "wildcard", "normalizer": "lowercase"},
			"deleted": {"type": "boolean"}
		}
	}
}`

type document struct {
	ChatID    int64     `json:"chat_id"`
	MessageID int64     `json:"message_id"`
	SenderID  uuid.UUID `json:"sender_id"`
	SentAt    time.Time `json:"sent_at"`
	Text      string    `json:"text"`
	Deleted   bool      `json:"deleted"`
}

// Index выполняет индексацию одного сообщения.
func (c *Client) Index(ctx context.Context, message domain.Message) error {
	doc := document{
		ChatID:    message.ChatID,
		MessageID: message.ID,
		SenderID:  message.SenderID,
		SentAt:    message.SentAt,
		Text:      message.Content.Text,
		Deleted:   message.Deleted,
	}
	if doc.Deleted {
		doc.Text = ""
	}

	_, err := c.api.Document.Index(ctx, opensearchapi.IndexReq{
		Index: messagesAlias,
		ID:    strconv.FormatInt(message.ID, 10),
		Body:  opensearchutil.NewJSONReader(doc),
		Params: &opensearchapi.IndexParams{
			RequireAlias: new(true),
		},
	})
	return err
}

// CreateIndex создает поисковой индекс для сообщений.
func (c *Client) CreateIndex(ctx context.Context) error {
	response, err := c.api.Indices.Create(ctx, opensearchapi.IndicesCreateReq{
		Index:      messagesIndex,
		BodyReader: strings.NewReader(messagesMapping),
	})
	if err == nil {
		if !response.Acknowledged || !response.ShardsAcknowledged {
			return ErrNotConfirmed
		}
		return nil
	}

	var failure *opensearchsdk.StructError
	if !errors.As(err, &failure) || failure.Err.Type != "resource_already_exists_exception" {
		return err
	}
	alias, err := c.api.Index.PutAlias(ctx, opensearchapi.IndicesPutAliasReq{
		Indices: []string{messagesIndex},
		Name:    messagesAlias,
	})
	if err != nil {
		return err
	}
	if !alias.Acknowledged {
		return ErrNotConfirmed
	}
	return nil
}
