import { client } from '../../lib/api/client';
import { settings } from '../../settings';
import { writable } from 'svelte/store';
import type { components } from '../../lib/api/schema';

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
export async function getMessages(id: string, before: string) {
	const { data, response } = await client.GET('/chats/{id}/messages', {
		params: { path: { id }, query: { before, limit: settings.messagesPageSize } },
	});
	if (!response.ok || !data) {
		throw new Error('Не удалось загрузить сообщения');
	}
	return data;
}

/** Отправляет сообщение в чат. */
export async function sendMessage(id: string, clientMessageId: string, text: string) {
	const { data, response } = await client.POST('/chats/{id}/messages', {
		params: { path: { id } },
		body: { clientMessageId, content: { text } },
	});
	if (!response.ok || !data) {
		throw new Error('Не удалось отправить сообщение');
	}
	return data;
}
