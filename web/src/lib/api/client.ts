import createClient from 'openapi-fetch';
import { writable } from 'svelte/store';
import type { paths } from './schema';

export const pendingRequests = writable(0);
export const errorNotice = writable<{ id: number; message: string } | null>(null);

let noticeId = 0;

/** Показывает сообщение об ошибке. */
export function notifyError(message: string) {
	errorNotice.set({ id: ++noticeId, message });
}

export const client = createClient<paths>({
	baseUrl: '/api',
	async fetch(request: Request, options?: RequestInit) {
		pendingRequests.update((count) => count + 1);
		try {
			return await fetch(request, options);
		} finally {
			pendingRequests.update((count) => count - 1);
		}
	},
});

type AuthHandlers = {
	getToken: () => Promise<string | null>;
	handleUnauthorized: (token: string, code: string | undefined) => Promise<void>;
};

let authHandlers: AuthHandlers | undefined;

/** Подключает авторизацию к защищённым запросам API. */
export function configureAuth(handlers: AuthHandlers) {
	authHandlers = handlers;
}

/** Определяет запросы, для которых не нужен access токен. */
function isPublicRequest(request: Request): boolean {
	const path = new URL(request.url).pathname;
	return request.method === 'POST' && (
		path === '/api/users' || path === '/api/sessions' || path === '/api/tokens'
	);
}

client.use({
	async onRequest({ request }) {
		if (isPublicRequest(request)) {
			return request;
		}
		if (!authHandlers) {
			throw new Error('Авторизация не настроена');
		}

		const token = await authHandlers.getToken();
		if (!token) {
			throw new Error('Нет действующей сессии');
		}

		request.headers.set('Authorization', `Bearer ${token}`);
		return request;
	},

	async onResponse({ request, response }) {
		if (response.status !== 401 || isPublicRequest(request) || !authHandlers) {
			return response;
		}

		const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
		if (!token) {
			return response;
		}

		const body: unknown = await response.clone().json().catch(() => null);
		let code: string | undefined;
		if (typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string') {
			code = body.code;
		}
		await authHandlers.handleUnauthorized(token, code);
		return response;
	},
});
