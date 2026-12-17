import { http, HttpResponse } from 'msw';
import type { components } from '../../lib/api/schema';
import { MOCK_CHATS, MOCK_MESSAGES, MOCK_MESSAGE_CURRENT_USER_ID, MOCK_MESSAGE_OTHER_USER_ID } from '../static';
import { getMockProfile, getSession } from './auth';

type CreatedChat = {
	chat: components['schemas']['Chat'];
	memberIds: string[];
	ownerId: string;
	clientRequestId?: string;
	messages: components['schemas']['Message'][];
};

const CREATED_CHATS_STORAGE_KEY = 'quartz.mock.chats';
const DELETED_CHATS_STORAGE_KEY = 'quartz.mock.deletedChats';

const sentMessages = new Map<string, components['schemas']['Message']>();
const sentMessageIds = new Set<string>();
let nextMessageId = BigInt(Date.now()) * 1_000_000n;

function readCreatedChats(): CreatedChat[] {
	const stored = localStorage.getItem(CREATED_CHATS_STORAGE_KEY);
	return stored ? JSON.parse(stored) : [];
}

function saveCreatedChats(chats: CreatedChat[]) {
	localStorage.setItem(CREATED_CHATS_STORAGE_KEY, JSON.stringify(chats));
}

function getMockChat(id: string) {
	const deleted: string[] = JSON.parse(localStorage.getItem(DELETED_CHATS_STORAGE_KEY) ?? '[]');
	return deleted.includes(id) ? undefined : MOCK_CHATS.find((chat) => chat.id === id);
}

function createdChatForUser(created: CreatedChat, userId: string) {
	if (created.chat.type === 'group') {
		return created.chat;
	}
	const otherId = created.memberIds.find((id) => id !== userId);
	const profile = otherId ? getMockProfile(otherId) : undefined;
	return { ...created.chat, title: profile?.visibleName || profile?.username || 'Пользователь' };
}

/** Добавляет входящее сообщение в историю мока. */
export function addIncomingMessage(chatId: string, text: string) {
	if (!getMockChat(chatId)) return;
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

export function sendMockMessage(userId: string, chatId: string, body: components['schemas']['SendMessage']) {
	const createdChats = readCreatedChats();
	const created = createdChats.find((item) => item.chat.id === chatId && item.memberIds.includes(userId));
	const chat = created?.chat ?? getMockChat(chatId);
	if (!chat) return;

	const requestKey = `${userId}:${chat.id}:${body.clientMessageId}`;
	const existing = sentMessages.get(requestKey);
	if (existing) return existing;

	const message: components['schemas']['Message'] = {
		id: String(++nextMessageId),
		chatId: chat.id,
		senderId: userId,
		content: body.content,
		sentAt: new Date().toISOString(),
	};
	if (created) {
		created.messages.push(message);
	} else {
		if (!MOCK_MESSAGES[chat.id]) MOCK_MESSAGES[chat.id] = [];
		MOCK_MESSAGES[chat.id].push(message);
	}
	sentMessages.set(requestKey, message);
	sentMessageIds.add(message.id);
	chat.lastMessage = {
		id: message.id,
		senderId: message.senderId,
		preview: message.content.text,
		sentAt: message.sentAt,
	};
	if (created) saveCreatedChats(createdChats);
	return message;
}

export const chatHandlers = [
	http.get('/api/chats', ({ request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const chats = [];
		for (const created of readCreatedChats()) {
			if (created.memberIds.includes(session.userId)) {
				chats.push(createdChatForUser(created, session.userId));
			}
		}
		for (const chat of MOCK_CHATS) {
			if (getMockChat(chat.id)) chats.push(chatForUser(chat, session.userId));
		}
		return HttpResponse.json(chats);
	}),

	http.post('/api/chats', async ({ request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const body = await request.json() as components['schemas']['ChatCreate'];
		const members = body.memberIds;
		if (!Array.isArray(members) || members.length > 100 || members.includes(session.userId)
			|| new Set(members).size !== members.length
			|| (body.type === 'private' && (members.length !== 1 || body.title))
			|| (body.type === 'group' && (!body.title?.trim() || !body.clientRequestId))) {
			return HttpResponse.json({ code: 'invalid_request', message: 'invalid chat' }, { status: 400 });
		}
		if (members.some((id) => !getMockProfile(id))) {
			return HttpResponse.json({ code: 'user_not_found', message: 'user not found' }, { status: 404 });
		}
		const chats = readCreatedChats();
		const existing = chats.find((item) => {
			if (body.type === 'private') {
				return item.chat.type === 'private' && item.memberIds.includes(session.userId)
					&& item.memberIds.includes(members[0]);
			}
			return item.ownerId === session.userId && item.clientRequestId === body.clientRequestId;
		});
		if (existing) {
			return HttpResponse.json(createdChatForUser(existing, session.userId));
		}
		const created: CreatedChat = {
			chat: { id: String(++nextMessageId), type: body.type, title: body.title },
			memberIds: [session.userId, ...members],
			ownerId: session.userId,
			clientRequestId: body.clientRequestId,
			messages: [],
		};
		chats.unshift(created);
		saveCreatedChats(chats);
		return HttpResponse.json(createdChatForUser(created, session.userId), { status: 201 });
	}),

	http.get('/api/chats/:id', ({ params, request }) => {
		const session = getSession(request);
		if (!session) {
			return HttpResponse.json({ code: 'authorization_failed', message: 'authorization failed' }, { status: 401 });
		}
		const created = readCreatedChats().find((item) => item.chat.id === params.id && item.memberIds.includes(session.userId));
		const chat = created ? createdChatForUser(created, session.userId) : getMockChat(String(params.id));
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
		const created = readCreatedChats().find((item) => item.chat.id === params.id && item.memberIds.includes(session.userId));
		const chat = created?.chat ?? getMockChat(String(params.id));
		if (!chat) {
			return HttpResponse.json({ code: 'chat_not_found', message: 'chat not found' }, { status: 404 });
		}
		const query = new URL(request.url).searchParams;
		const before = query.get('before');
		const after = query.get('after');
		const search = query.get('q');
		const limit = Number(query.get('limit') ?? 10);
		const hasBefore = Boolean(before);
		const hasAfter = Boolean(after);
		if (hasBefore === hasAfter
			|| !/^\d{1,19}$/.test(before ?? after ?? '')
			|| (search !== null && (!before || !search || Array.from(search).length > 100))
			|| !Number.isInteger(limit) || limit < 1 || limit > 100) {
			return HttpResponse.json({ code: 'invalid_request', message: 'invalid pagination' }, { status: 400 });
		}
		const chatMessages = created?.messages ?? MOCK_MESSAGES[chat.id] ?? [];
		const messages: components['schemas']['Message'][] = [];
		const orderedMessages = after ? chatMessages : [...chatMessages].reverse();
		const searchText = search?.toLowerCase();
		for (const message of orderedMessages) {
			if ((before && BigInt(message.id) >= BigInt(before))
				|| (after && BigInt(message.id) <= BigInt(after))
				|| (searchText && !message.content.text.toLowerCase().includes(searchText))) {
				continue;
			}
			if (!created && !sentMessageIds.has(message.id) && message.senderId === MOCK_MESSAGE_CURRENT_USER_ID) {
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
		const body = await request.json() as components['schemas']['SendMessage'];
		if (!body.clientMessageId || !body.content?.text || body.content.text.length > 1000) {
			return HttpResponse.json({ code: 'invalid_request', message: 'invalid message' }, { status: 400 });
		}
		const message = sendMockMessage(session.userId, String(params.id), body);
		if (!message) return HttpResponse.json({ code: 'chat_not_found', message: 'chat not found' }, { status: 404 });
		return HttpResponse.json(message, { status: 201 });
	}),

	http.get('/api/chats/:id/members', ({ params, request }) => {
		const session = getSession(request);
		if (!session) return HttpResponse.json({ code: 'authorization_failed' }, { status: 401 });
		const created = readCreatedChats().find((item) => item.chat.id === params.id && item.memberIds.includes(session.userId));
		const mock = getMockChat(String(params.id));
		if (!created && !mock) return HttpResponse.json({ code: 'chat_not_found' }, { status: 404 });
		const ids = created?.memberIds ?? [session.userId, session.userId === MOCK_MESSAGE_OTHER_USER_ID ? MOCK_MESSAGE_CURRENT_USER_ID : MOCK_MESSAGE_OTHER_USER_ID];
		return HttpResponse.json(ids.map((userId) => ({
			userId, role: created?.ownerId === userId ? 'admin' : 'regular', joinedAt: '2026-01-01T00:00:00Z',
		})));
	}),

	http.post('/api/chats/:id/members', async ({ params, request }) => {
		const session = getSession(request);
		if (!session) return HttpResponse.json({ code: 'authorization_failed' }, { status: 401 });
		const chats = readCreatedChats();
		const created = chats.find((item) => item.chat.id === params.id && item.memberIds.includes(session.userId));
		if (!created) return HttpResponse.json({ code: 'chat_not_found' }, { status: 404 });
		if (created.chat.type !== 'group' || created.ownerId !== session.userId) return HttpResponse.json({ code: 'need_privileges' }, { status: 403 });
		const { userId } = await request.json() as components['schemas']['MemberAdd'];
		if (!getMockProfile(userId)) return HttpResponse.json({ code: 'user_not_found' }, { status: 404 });
		if (created.memberIds.includes(userId)) return HttpResponse.json({ code: 'already_member' }, { status: 409 });
		created.memberIds.push(userId);
		saveCreatedChats(chats);
		return new HttpResponse(null, { status: 201 });
	}),

	http.delete('/api/chats/:id/members/:userId', ({ params, request }) => {
		const session = getSession(request);
		if (!session) return HttpResponse.json({ code: 'authorization_failed' }, { status: 401 });
		const chats = readCreatedChats();
		const created = chats.find((item) => item.chat.id === params.id && item.memberIds.includes(session.userId));
		if (!created) return HttpResponse.json({ code: 'chat_not_found' }, { status: 404 });
		if (created.chat.type !== 'group' || (params.userId !== session.userId && created.ownerId !== session.userId)) return HttpResponse.json({ code: 'need_privileges' }, { status: 403 });
		if (!created.memberIds.includes(String(params.userId))) return HttpResponse.json({ code: 'member_not_found' }, { status: 404 });
		created.memberIds = created.memberIds.filter((id) => id !== params.userId);
		if (!created.memberIds.length) chats.splice(chats.indexOf(created), 1);
		else if (created.ownerId === params.userId) created.ownerId = created.memberIds[0];
		saveCreatedChats(chats);
		return new HttpResponse(null, { status: 204 });
	}),

	http.delete('/api/chats/:id', ({ params, request }) => {
		const session = getSession(request);
		if (!session) return HttpResponse.json({ code: 'authorization_failed' }, { status: 401 });
		const chats = readCreatedChats();
		const created = chats.find((item) => item.chat.id === params.id && item.memberIds.includes(session.userId));
		if (created) {
			if (created.chat.type === 'group' && created.ownerId !== session.userId) return HttpResponse.json({ code: 'need_privileges' }, { status: 403 });
			chats.splice(chats.indexOf(created), 1);
			saveCreatedChats(chats);
		} else if (getMockChat(String(params.id))) {
			const deleted: string[] = JSON.parse(localStorage.getItem(DELETED_CHATS_STORAGE_KEY) ?? '[]');
			localStorage.setItem(DELETED_CHATS_STORAGE_KEY, JSON.stringify([...deleted, params.id]));
		} else return HttpResponse.json({ code: 'chat_not_found' }, { status: 404 });
		return new HttpResponse(null, { status: 204 });
	}),
];
