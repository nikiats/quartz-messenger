import { http, HttpResponse } from 'msw';
import type { components } from '../../lib/api/schema';
import { MOCK_CHATS, MOCK_MESSAGES, MOCK_MESSAGE_CURRENT_USER_ID } from '../static';
import { getSession } from './auth';

/** Подставляет текущего пользователя в данные мока. */
function chatForUser(chat: components['schemas']['Chat'], userId: string) {
	if (!chat.lastMessage || chat.lastMessage.senderId !== MOCK_MESSAGE_CURRENT_USER_ID) {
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
			if (message.senderId === MOCK_MESSAGE_CURRENT_USER_ID) {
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
];
