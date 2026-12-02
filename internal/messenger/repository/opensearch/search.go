package opensearch

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/opensearch-project/opensearch-go/v5/opensearchapi"
	"github.com/opensearch-project/opensearch-go/v5/opensearchutil"

	"quartz/internal/messenger/domain"
)

var ErrInvalidSearchQuery = errors.New("message search requires before, limit and search text")

var escapeWildcard = strings.NewReplacer(`\`, `\\`, `*`, `\*`, `?`, `\?`)

// Search выполняет поиск и выдачу сообщений по текстовому запросу.
// Поиск - по вхождению подстроки в сообщение без чувствительности к регистру.
func (c *Client) Search(ctx context.Context, chatID int64, query domain.MessageQuery) ([]domain.Message, error) {
	if query.Before == nil || query.Limit < 1 || query.Search == "" {
		return nil, ErrInvalidSearchQuery
	}
	pattern := "*" + escapeWildcard.Replace(query.Search) + "*"
	body := map[string]any{
		"size": query.Limit,
		"sort": []map[string]string{{"message_id": "desc"}},
		"query": map[string]any{
			"bool": map[string]any{
				"filter": []map[string]any{
					{"term": map[string]any{"chat_id": chatID}},
					{"term": map[string]any{"deleted": false}},
					{"range": map[string]any{"message_id": map[string]int64{"lt": *query.Before}}},
					{"wildcard": map[string]any{"text": map[string]string{"value": pattern}}},
				},
			},
		},
	}

	response, err := c.api.Search(ctx, &opensearchapi.SearchReq{
		Indices:    []string{messagesAlias},
		BodyReader: opensearchutil.NewJSONReader(body),
		Params:     &opensearchapi.SearchParams{AllowPartialSearchResults: new(false)},
	})
	if err != nil {
		return nil, err
	}

	messages := make([]domain.Message, 0, len(response.Hits.Hits))
	for _, hit := range response.Hits.Hits {
		var doc document
		if err := json.Unmarshal(hit.Source, &doc); err != nil {
			return nil, err
		}
		messages = append(messages, domain.Message{
			ID:       doc.MessageID,
			ChatID:   doc.ChatID,
			SenderID: doc.SenderID,
			SentAt:   doc.SentAt,
			Content:  domain.MessageContent{Text: doc.Text},
		})
	}
	return messages, nil
}
