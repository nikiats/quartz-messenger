import { client } from '../../lib/api/client';
import { settings } from '../../settings';
import { writable } from 'svelte/store';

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
