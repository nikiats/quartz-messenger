package domain

import (
	"time"

	"github.com/google/uuid"
)

// ChatType представляет тип чата -
// личный ChatPrivate или групповой ChatGroup
type ChatType string

const (
	ChatPrivate ChatType = "private"
	ChatGroup   ChatType = "group"
)

// Chat представляет информацию о чате.
//
// Личный "private": определены UserA и UserB,
// причем UserA < UserB. Title при выдаче равен отображаемому
// имени собеседника, в БД пустой.
//
// Групповой "group": определены AdminID и Title.
//
// Остальные поля общие для всех типов.
type Chat struct {
	ID       int64
	Type     ChatType
	Title    string
	UserA    uuid.UUID
	UserB    uuid.UUID
	AdminID  uuid.UUID
	Deleted  bool
	Version  int32
	Activity LastMessage
}

type LastMessage = Message

type Role string

const (
	RoleRegular Role = "regular"
	RoleAdmin   Role = "admin"
)

type Member struct {
	UserID   uuid.UUID
	Role     Role
	JoinedAt time.Time
}
