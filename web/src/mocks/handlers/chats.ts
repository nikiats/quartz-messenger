import { http, HttpResponse } from 'msw';
import type { components } from '../../lib/api/schema';
import { MOCK_CHATS, MOCK_MESSAGES, MOCK_MESSAGE_CURRENT_USER_ID, MOCK_MESSAGE_OTHER_USER_ID } from '../static';
import { getSession } from './auth';

const sentMessages = new Map<string, components['schemas']['Message']>();
const sentMessageIds = new Set<string>();
let nextMessageId = BigInt(Date.now()) * 1_000_000n;

/** Добавляет входящее сообщение в историю мока. */
export function addIncomingMessage(chatId: string, text: string) {
	const message: components['schemas']['Message'] = {
		id: String(++nextMessageId),
		chatId,
		senderId: MOCK_MESSAGE_OTHER_USER_ID,
		content: { text },
		sentAt: new Date().toISOString(),
	};
	MOCK_MESSAGES[chatId].push(message);
	const index = MOCK_CHATS.findIndex((chat) => chat.id === chatId);
	const [chat] = MOCK_CHATS.splice(index, 1);
	chat.lastMessage = {
		id: message.id,
		senderId: message.senderId,
		preview: message.content.text,
		sentAt: message.sentAt,
	};
	MOCK_CHATS.unshift(chat);
	return message;
}

/** Подставляет текущего пользователя в данные мока. */
function chatForUser(chat: components['schemas']['Chat'], userId: string) {
	if (!chat.lastMessage || sentMessageIds.has(chat.lastMessage.id) || chat.lastMessage.senderId !== MOCK_MESSAGE_CURRENT_USER_ID) {
		return chat;
	}
	return {
		...chat,
		lastMessage: { ...chat.lastMessage, senderId: userId },
	};
}

export const chatHandlers = [
	http.get('/api/chats', ({ request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const chats = [];
		for (const chat of MOCK_CHATS) {
			chats.push(chatForUser(chat, session.userId));
		}
		return HttpResponse.json(chats);
	}),

	http.get('/api/chats/:id', ({ params, request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const chat = MOCK_CHATS.find((item) => item.id === params.id);
		if (!chat) {
			return HttpResponse.json({ code: 'chat_not_found', message: 'chat not found' }, { status: 404 });
		}
		return HttpResponse.json(chatForUser(chat, session.userId));
	}),

	http.get('/api/chats/:id/messages', ({ params, request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const chat = MOCK_CHATS.find((item) => item.id === params.id);
		if (!chat) {
			return HttpResponse.json({ code: 'chat_not_found', message: 'chat not found' }, { status: 404 });
		}
		const query = new URL(request.url).searchParams;
		const before = query.get('before');
		const limit = Number(query.get('limit') ?? 10);
		if (!before || !/^\d{1,19}$/.test(before) || query.has('after') || !Number.isInteger(limit) || limit < 1 || limit > 100) {
			return HttpResponse.json({ code: 'invalid_request', message: 'invalid pagination' }, { status: 400 });
		}
		const chatMessages = MOCK_MESSAGES[chat.id] ?? [];
		const messages: components['schemas']['Message'][] = [];
		for (let index = chatMessages.length - 1; index >= 0; index--) {
			const message = chatMessages[index];
			if (BigInt(message.id) >= BigInt(before)) {
				continue;
			}
			if (!sentMessageIds.has(message.id) && message.senderId === MOCK_MESSAGE_CURRENT_USER_ID) {
				messages.push({ ...message, senderId: session.userId });
			} else {
				messages.push(message);
			}
			if (messages.length > limit) {
				break;
			}
		}
		return HttpResponse.json({ messages: messages.slice(0, limit), hasMore: messages.length > limit });
	}),

	http.post('/api/chats/:id/messages', async ({ params, request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const chat = MOCK_CHATS.find((item) => item.id === params.id);
		if (!chat) {
			return HttpResponse.json({ code: 'chat_not_found', message: 'chat not found' }, { status: 404 });
		}
		const body = await request.json() as components['schemas']['SendMessage'];
		if (!body.clientMessageId || !body.content?.text || body.content.text.length > 1000) {
			return HttpResponse.json({ code: 'invalid_request', message: 'invalid message' }, { status: 400 });
		}
		const requestKey = `${session.userId}:${chat.id}:${body.clientMessageId}`;
		const existing = sentMessages.get(requestKey);
		if (existing) {
			return HttpResponse.json(existing, { status: 201 });
		}

		const message: components['schemas']['Message'] = {
			id: String(++nextMessageId),
			chatId: chat.id,
			senderId: session.userId,
			content: body.content,
			sentAt: new Date().toISOString(),
		};
		if (!MOCK_MESSAGES[chat.id]) {
			MOCK_MESSAGES[chat.id] = [];
		}
		MOCK_MESSAGES[chat.id].push(message);
		sentMessages.set(requestKey, message);
		sentMessageIds.add(message.id);
		chat.lastMessage = {
			id: message.id,
			senderId: message.senderId,
			preview: message.content.text,
			sentAt: message.sentAt,
		};
		return HttpResponse.json(message, { status: 201 });
	}),
];
