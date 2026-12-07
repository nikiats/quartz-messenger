import type { components } from '../lib/api/schema';

export const MOCK_USERS = [
	{
		id: '00000000-0000-4000-8000-000000000001',
		login: 'testuser',
		password: 'password123',
		suspended: false,
	},
	{
		id: '00000000-0000-4000-8000-000000000002',
		login: 'suspended',
		password: 'password123',
		suspended: true,
	},
];

export const MOCK_PROFILES: components['schemas']['User'][] = [
	{
		userId: MOCK_USERS[0].id,
		username: 'testuser',
		visibleName: 'Тестовый пользователь',
	},
	{
		userId: MOCK_USERS[1].id,
		username: 'suspended',
		visibleName: 'Заблокированный пользователь',
	},
];

export const MOCK_CHATS: components['schemas']['Chat'][] = [
	...Array.from({ length: 3 }, (_, index) => ({
		id: String(index + 1),
		type: 'private' as const,
		title: `Чат ${index + 1}`,
	})),
	...Array.from({ length: 47 }, (_, index) => ({
		id: String(index + 4),
		type: 'private' as const,
		title: `Недействительный чат ${index + 4}`,
		lastMessage: {
			id: String(index + 1),
			senderId: MOCK_USERS[0].id,
			preview: 'Тестовое сообщение',
			sentAt: '2026-01-01T12:00:00Z',
		},
	})),
];
