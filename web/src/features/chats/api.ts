import { client } from '../../lib/api/client';

/** Загружает список чатов пользователя. */
export async function getChats() {
	const { data, response } = await client.GET('/chats');
	if (!response.ok || !data) {
		throw new Error('Не удалось загрузить чаты');
	}
	return data;
}
