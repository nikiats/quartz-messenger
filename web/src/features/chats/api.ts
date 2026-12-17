import { client } from '../../lib/api/client';
import { settings } from '../../settings';
import { writable } from 'svelte/store';
import type { components } from '../../lib/api/schema';
import { websocket, type IncomingMessage } from '../../lib/ws';

export const unreadCounts = writable<Record<string, number>>({});
const firstUnreadMessages = new Map<string, string>();

/** Увеличивает число непрочитанных сообщений чата. */
export function addUnread(chatId: string, messageId: string) {
	if (!firstUnreadMessages.has(chatId)) {
		firstUnreadMessages.set(chatId, messageId);
	}
	unreadCounts.update((counts) => ({
		...counts,
		[chatId]: (counts[chatId] ?? 0) + 1,
	}));
}

export function getFirstUnreadMessage(chatId: string) {
	return firstUnreadMessages.get(chatId);
}

/** Сбрасывает число непрочитанных сообщений чата. */
export function markChatRead(chatId: string) {
	firstUnreadMessages.delete(chatId);
	unreadCounts.update((counts) => {
		const updated = { ...counts };
		delete updated[chatId];
		return updated;
	});
}

export function clearUnread() {
	firstUnreadMessages.clear();
	unreadCounts.set({});
}

/** Загружает список чатов пользователя. */
export async function getChats() {
	const { data, response } = await client.GET('/chats');
	if (!response.ok || !data) {
		throw new Error('Не удалось загрузить чаты');
	}
	return data;
}

/** Ищет пользователей по имени пользователя. */
export async function searchUsers(query: string) {
	const { data, response } = await client.GET('/users', {
		params: { query: { q: query } },
	});
	if (!response.ok || !data) {
		throw new Error('Не удалось найти пользователей');
	}
	return data;
}

/** Создаёт чат или возвращает существующий личный чат. */
export async function createChat(chat: components['schemas']['ChatCreate']) {
	const { data, response } = await client.POST('/chats', { body: chat });
	if (!response.ok || !data) {
		throw new Error('Не удалось создать чат');
	}
	return data;
}

/** Загружает данные чата. */
export async function getChat(id: string) {
	const { data, response } = await client.GET('/chats/{id}', {
		params: { path: { id } },
	});
	if (!response.ok || !data) {
		throw new Error('Не удалось загрузить чат');
	}
	return data;
}

export async function getMembers(id: string) {
	const { data, response } = await client.GET('/chats/{id}/members', { params: { path: { id } } });
	if (!response.ok || !data) throw new Error('Не удалось загрузить участников');
	return data;
}

export async function getUser(id: string) {
	const { data, response } = await client.GET('/users/{id}', { params: { path: { id } } });
	if (!response.ok || !data) throw new Error('Не удалось загрузить пользователя');
	return data;
}

export async function addMember(id: string, userId: string) {
	const { response } = await client.POST('/chats/{id}/members', {
		params: { path: { id } }, body: { userId },
	});
	if (!response.ok) throw new Error('Не удалось добавить участника');
}

export async function removeMember(id: string, userId: string) {
	const { response } = await client.DELETE('/chats/{id}/members/{userId}', {
		params: { path: { id, userId } },
	});
	if (!response.ok) throw new Error('Не удалось удалить участника');
}

export async function deleteChat(id: string) {
	const { response } = await client.DELETE('/chats/{id}', { params: { path: { id } } });
	if (!response.ok) throw new Error('Не удалось удалить чат');
}

/** Загружает страницу сообщений до указанного сообщения. */
export async function getMessages(id: string, before: string, query?: string) {
	const { data, response } = await client.GET('/chats/{id}/messages', {
		params: { path: { id }, query: { before, limit: settings.messagesPageSize, ...(query ? { q: query } : {}) } },
	});
	if (!response.ok || !data) {
		throw new Error('Не удалось загрузить сообщения');
	}
	return data;
}

export async function getMessagesAfter(id: string, after: string) {
	const { data, response } = await client.GET('/chats/{id}/messages', {
		params: { path: { id }, query: { after, limit: settings.messagesPageSize } },
	});
	if (!response.ok || !data) {
		throw new Error('Не удалось загрузить сообщения');
	}
	return data;
}

export async function getInitialChat(id: string, lastReadId: string | null, firstUnreadId?: string, isActive = () => true) {
	const data = await getChat(id);
	if (!isActive()) throw new Error('Загрузка отменена');
	let page = data.lastMessage
		? await getMessages(id, (BigInt(data.lastMessage.id) + 1n).toString())
		: { messages: [], hasMore: false };
	let messages = page.messages;
	let positionId = lastReadId ?? firstUnreadId;
	if (positionId && messages.length && BigInt(positionId) > BigInt(messages[0].id)) {
		positionId = firstUnreadId;
	}
	while (positionId && page.hasMore && !messages.some((message) => message.id === positionId)
		&& BigInt(positionId) < BigInt(messages[messages.length - 1].id)) {
		if (!isActive()) throw new Error('Загрузка отменена');
		page = await getMessages(id, messages[messages.length - 1].id);
		messages = [...messages, ...page.messages];
	}
	if (!isActive()) throw new Error('Загрузка отменена');
	return { data, page, messages };
}

type PreparedLoad<T> = { userId: string; chatId: string; promise: Promise<T>; incoming: IncomingMessage[]; unsubscribe: () => void };
let preparedChat: PreparedLoad<Awaited<ReturnType<typeof getInitialChat>>> | undefined;
let preparedChats: PreparedLoad<Awaited<ReturnType<typeof getChats>>> | undefined;
let preparedProfile: PreparedLoad<Awaited<ReturnType<typeof getUser>>> | undefined;

function prepareLoad<T>(chatId: string, userId: string, load: () => Promise<T>, captureMessages: boolean): PreparedLoad<T> {
	const incoming: IncomingMessage[] = [];
	const unsubscribe = captureMessages ? websocket.onMessage((message) => {
		if (!chatId || message.chatId === chatId) incoming.push(message);
	}) : () => {};
	return { chatId, userId, incoming, unsubscribe, promise: load() };
}

export function prepareChat(id: string, userId: string, isActive: () => boolean) {
	preparedChat?.unsubscribe();
	const entry = prepareLoad(id, userId, () => getInitialChat(id, localStorage.getItem(`quartz.lastRead.${userId}.${id}`), getFirstUnreadMessage(id), isActive), true);
	preparedChat = entry;
	return entry;
}

export function takePreparedChat(id: string, userId: string) {
	if (preparedChat?.chatId !== id || preparedChat.userId !== userId) return;
	const entry = preparedChat;
	preparedChat = undefined;
	entry.unsubscribe();
	return entry;
}

export function prepareChats(userId: string) {
	preparedChats?.unsubscribe();
	const entry = prepareLoad('', userId, getChats, true);
	preparedChats = entry;
	return entry;
}

export function takePreparedChats(userId: string) {
	if (preparedChats?.userId !== userId) return;
	const entry = preparedChats;
	preparedChats = undefined;
	entry.unsubscribe();
	return entry;
}

export function prepareProfile(userId: string) {
	const entry = prepareLoad('', userId, () => getUser(userId), false);
	preparedProfile = entry;
	return entry;
}

export function takePreparedProfile(userId: string) {
	if (preparedProfile?.userId !== userId) return;
	const entry = preparedProfile;
	preparedProfile = undefined;
	return entry;
}

export function discardPrepared(entry: PreparedLoad<unknown>) {
	entry.unsubscribe();
	if (preparedChat === entry) preparedChat = undefined;
	if (preparedChats === entry) preparedChats = undefined;
	if (preparedProfile === entry) preparedProfile = undefined;
}
