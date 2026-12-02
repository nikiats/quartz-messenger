package wsevent

import "github.com/google/uuid"

type UserOnlineStatusChange struct {
	UserID   uuid.UUID `json:"userId"`
	IsOnline bool      `json:"isOnline"`
}
