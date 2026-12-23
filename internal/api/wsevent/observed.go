package wsevent

import "github.com/google/uuid"

// UserOnlineStatus содержит факт присутствия пользователя в мессенджере.
type UserOnlineStatus struct {
	UserID   uuid.UUID `json:"userId"`
	IsOnline bool      `json:"isOnline"`
}

// UserTypingStatus содержит факт набора текста
// пользователем с ID UserID
// в чате с ID ChatID.
type UserTypingStatus struct {
	UserID   uuid.UUID `json:"userId"`
	ChatID   uuid.UUID `json:"chatId"`
	IsTyping bool      `json:"isTyping"`
}
