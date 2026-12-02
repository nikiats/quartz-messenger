package opensearch

import (
	"errors"
	"net/url"
	"strings"
	"time"

	opensearchsdk "github.com/opensearch-project/opensearch-go/v5"
	"github.com/opensearch-project/opensearch-go/v5/opensearchapi"
)

var ErrInvalidURL = errors.New("invalid OPENSEARCH_URL")

// Client представляет методы для работы с поисковым сервисом.
type Client struct {
	api *opensearchapi.Client
}

// New создает opensearch.Client для работы с поисковым сервисом OpenSearch.
func New(address string) (*Client, error) {
	endpoint, err := url.Parse(address)
	if err != nil || endpoint.Host == "" || (endpoint.Scheme != "http" && endpoint.Scheme != "https") ||
		endpoint.RawQuery != "" || endpoint.ForceQuery || endpoint.Fragment != "" {
		return nil, ErrInvalidURL
	}
	api, err := opensearchapi.NewClient(opensearchapi.Config{
		Client: opensearchsdk.Config{
			Addresses:            []string{strings.TrimRight(endpoint.String(), "/")},
			DiscoverNodesOnStart: new(false),
			DisableRetry:         true,
			RequestTimeout:       5 * time.Second,
		},
	})
	if err != nil {
		return nil, err
	}
	return &Client{api: api}, nil
}

func (c *Client) Close() error {
	return c.api.Close()
}
