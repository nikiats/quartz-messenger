import { client } from '../../lib/api/client';
import { settings } from '../../settings';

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
