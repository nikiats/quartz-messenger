package config

import "time"

// Config содержит конфигурацию шлюза.
type Config struct {
	WSAddress          string        `env:"WS_ADDR,notEmpty"`
	NATSUrl            string        `env:"NATS_URL,notEmpty"`
	RedisAddress       string        `env:"REDIS_ADDR,notEmpty"`
	JWTSecret          string        `env:"JWT_SECRET,notEmpty"`
	OriginPatterns     []string      `env:"ORIGIN_PATTERNS,notEmpty" envSeparator:","`
	GatewayPresenceTTL time.Duration `env:"GATEWAY_PRESENCE_TTL" envDefault:"15s"`
}
