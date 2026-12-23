package service

import (
	"maps"
	"slices"
	"sync"

	"github.com/google/uuid"
)

// connection определяет методы, которыми должен
// обладать объект управления соединением пользователя.
type connection interface {
	UserID() uuid.UUID
	SessionID() uuid.UUID

	Deliver(payload []byte)
	Close(reason string)
}

type connectionSet map[connection]struct{}

// registry является реестром соединений пользователей с данным шлюзом.
type registry struct {
	mu           sync.RWMutex
	userConns    map[uuid.UUID]connectionSet
	sessionConns map[uuid.UUID]connectionSet
}

// newRegistry создает объект для учета соединений.
func newRegistry() *registry {
	return &registry{
		userConns:    map[uuid.UUID]connectionSet{},
		sessionConns: map[uuid.UUID]connectionSet{},
	}
}

// add добавляет в реестр соединение.
func (r *registry) add(conn connection) {
	r.mu.Lock()
	defer r.mu.Unlock()

	add(r.userConns, conn.UserID(), conn)
	add(r.sessionConns, conn.SessionID(), conn)
}

// remove удаляет соединение из реестра.
func (r *registry) remove(conn connection) (lastUserConn bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if !r.contains(conn) {
		return false
	}

	remove(r.userConns, conn.UserID(), conn)
	remove(r.sessionConns, conn.SessionID(), conn)

	return len(r.userConns[conn.UserID()]) == 0
}

// byUser передает список соединений пользователя.
func (r *registry) byUser(userID uuid.UUID) []connection {
	return r.list(r.userConns, userID)
}

// bySession передает список соединений сессии.
func (r *registry) bySession(sessionID uuid.UUID) []connection {
	return r.list(r.sessionConns, sessionID)
}

// all возвращает все соединения.
func (r *registry) all() []connection {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var all []connection
	for _, conns := range r.userConns {
		all = slices.AppendSeq(all, maps.Keys(conns))
	}
	return all
}

// contains проверяет наличие соединения в реестре.
func (r *registry) contains(conn connection) bool {
	_, found := r.userConns[conn.UserID()][conn]
	return found
}

func (r *registry) list(index map[uuid.UUID]connectionSet, id uuid.UUID) []connection {
	r.mu.RLock()
	defer r.mu.RUnlock()

	return slices.Collect(maps.Keys(index[id]))
}

// add добавляет в мапу index соединение для указанного ключа id.
// Обязательно выполнять вызов при заблокированном мьютексе.
func add(index map[uuid.UUID]connectionSet, id uuid.UUID, conn connection) {
	if index[id] == nil {
		index[id] = connectionSet{}
	}
	index[id][conn] = struct{}{}
}

// remove удаляет из мапы index соединение для указанного ключа id.
// Обязательно выполнять вызов при заблокированном мьютексе.
func remove(index map[uuid.UUID]connectionSet, id uuid.UUID, conn connection) {
	delete(index[id], conn)
	if len(index[id]) == 0 {
		delete(index, id)
	}
}
