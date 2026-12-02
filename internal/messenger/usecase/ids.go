package usecase

// IDGenerator описывает генератор уникальных ID сообщений.
// Generate должен гарантированно давать уникальное значение,
// включая ситуации одновременного вызова на нескольких инстансах.
type IDGenerator interface {
	Generate() int64
}
