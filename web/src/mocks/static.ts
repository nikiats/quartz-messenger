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
	{
		id: '00000000-0000-4000-8000-000000000003',
		login: 'anna',
		password: 'password123',
		suspended: false,
	},
	{
		id: '00000000-0000-4000-8000-000000000004',
		login: 'ivan',
		password: 'password123',
		suspended: false,
	},
	{
		id: '00000000-0000-4000-8000-000000000005',
		login: 'maria',
		password: 'password123',
		suspended: false,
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
	{ userId: MOCK_USERS[2].id, username: 'anna', visibleName: 'Анна' },
	{ userId: MOCK_USERS[3].id, username: 'ivan', visibleName: 'Иван' },
	{ userId: MOCK_USERS[4].id, username: 'maria', visibleName: 'Мария' },
];

const MESSAGE_WORDS = [
	'lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'adipiscing',
	'elit', 'integer', 'tempor', 'nunc', 'vitae', 'volutpat', 'felis',
	'aliquam', 'semper', 'mauris', 'lacus', 'magna', 'porta',
];

export const MOCK_MESSAGE_CURRENT_USER_ID = MOCK_USERS[0].id;
export const MOCK_MESSAGE_OTHER_USER_ID = '00000000-0000-4000-8000-000000000003';
export const MOCK_WS_TEXTS = [
	'Привет! Как дела?',
	'Что нового?',
	'Хорошо, договорились.',
	'Спасибо за сообщение!',
];
const MESSAGES_PER_CHAT = 100;

function createMessages(chatNumber: number): components['schemas']['Message'][] {
	const messages: components['schemas']['Message'][] = [];

	for (let index = 0; index < MESSAGES_PER_CHAT; index++) {
		const wordCount = 3 + (index + chatNumber) % 16;
		const words: string[] = [];
		for (let wordIndex = 0; wordIndex < wordCount; wordIndex++) {
			const position = (index + chatNumber + wordIndex) % MESSAGE_WORDS.length;
			words.push(MESSAGE_WORDS[position]);
		}

		let senderId = MOCK_MESSAGE_OTHER_USER_ID;
		if (Math.random() < 0.5) {
			senderId = MOCK_MESSAGE_CURRENT_USER_ID;
		}
		messages.push({
			id: String(chatNumber * 1000 + index + 1),
			chatId: String(chatNumber),
			senderId,
			content: { text: `${words.join(' ')}.` },
			sentAt: new Date(Date.UTC(2026, 0, 1, 10, index * 5)).toISOString(),
		});
	}
	return messages;
}

export const MOCK_MESSAGES: Record<string, components['schemas']['Message'][]> = {};
export const MOCK_CHATS: components['schemas']['Chat'][] = [];

for (let chatNumber = 1; chatNumber <= 3; chatNumber++) {
	const id = String(chatNumber);
	const messages = createMessages(chatNumber);
	const lastMessage = messages[messages.length - 1];
	MOCK_MESSAGES[id] = messages;
	MOCK_CHATS.push({
		id,
		type: 'private',
		title: `Чат ${chatNumber}`,
		lastMessage: {
			id: lastMessage.id,
			senderId: lastMessage.senderId,
			preview: lastMessage.content.text,
			sentAt: lastMessage.sentAt,
		},
	});
}

for (let chatNumber = 4; chatNumber <= 50; chatNumber++) {
	MOCK_CHATS.push({
		id: String(chatNumber),
		type: 'private',
		title: `Недействительный чат ${chatNumber}`,
		lastMessage: {
			id: String(chatNumber - 3),
			senderId: MOCK_MESSAGE_CURRENT_USER_ID,
			preview: 'Тестовое сообщение',
			sentAt: '2026-01-01T12:00:00Z',
		},
	});
}
