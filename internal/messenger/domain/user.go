package domain

import "github.com/google/uuid"

// User представляет данные о профиле пользователя.
type User struct {
	ID          uuid.UUID
	Username    string
	VisibleName string
}

// Credentials содержит набор данных
// для проверки возможности входа в аккаунт.
type Credentials struct {
	UserID       uuid.UUID
	PasswordHash string
	Suspended    bool
}
