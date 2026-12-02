package domain

import (
	"time"

	"github.com/google/uuid"
)

// Session содержит информацию о
// сессии пользователя.
type Session struct {
	UserID    uuid.UUID
	SessionID uuid.UUID
	ExpiresAt time.Time
}

// Tokens является парой токенов
// access (доступа) и refresh (продления).
type Tokens struct {
	AccessToken  string
	RefreshToken string
}
