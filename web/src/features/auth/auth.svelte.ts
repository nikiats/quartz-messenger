import type { SessionCredentials } from './types';
import { configureAuth } from '../../lib/api/client';
import { AuthApiError, refreshTokens, revokeSession } from './api';
import { clearSession, readSession, SESSION_KEY, writeSession } from './storage';
import { readAccessToken } from './token';

type AuthState =
	| { status: 'loading' }
	| { status: 'anonymous' }
	| { status: 'authenticated'; userId: string }
	| { status: 'error'; message: string };

/** Состояние авторизации для компонентов. */
export const auth = $state<{ current: AuthState }>({
	current: { status: 'loading' }
});

const retryDelayMs = 30_000;
let expirationTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Восстанавливает сессию и обновляет состояние авторизации.
 * При временной ошибке обновления сохраняет токены и повторяет попытку позже.
 */
async function restoreSession(rejectedToken?: string) {
	clearTimeout(expirationTimer);
	try {
		let session = readSession();
		if (!session) {
			auth.current = { status: 'anonymous' };
			return;
		}
		let claims = session.token === rejectedToken ? null : readAccessToken(session.token);
		if (!claims) {
			const previousSession = session;
			try {
				const tokens = await refreshTokens(session.refreshToken);
				if (readSession()?.refreshToken !== previousSession.refreshToken) {
					return restoreSession();
				}
				session = { ...session, ...tokens };
				claims = readAccessToken(session.token);
				if (!claims) {
					throw new Error('Сервер вернул недействительный токен');
				}
				writeSession(session);
			} catch (error) {
				if (readSession()?.refreshToken !== previousSession.refreshToken) {
					return restoreSession();
				}
				if (error instanceof AuthApiError && (error.status === 400 || error.status === 401)) {
					clearSession();
					auth.current = { status: 'anonymous' };
				} else {
					auth.current = { status: 'error', message: 'Не удалось продлить сессию' };
					expirationTimer = setTimeout(() => void restoreAuth(), retryDelayMs);
				}
				return;
			}
		}
		auth.current = { status: 'authenticated', userId: claims.userId };
		expirationTimer = setTimeout(() => void restoreAuth(), Math.min(Math.max(0, claims.expiresAt - Date.now()), 2_147_483_647));
	} catch {
		auth.current = { status: 'error', message: 'Не удалось прочитать данные сессии' };
	}
}

let restoring: Promise<void> | undefined;

/**
 * Запускает восстановление авторизации или ожидает уже запущенную проверку.
 * @param rejectedToken токен, отклонённый сервером
 */
export function restoreAuth(rejectedToken?: string): Promise<void> {
	if (restoring) {
		if (rejectedToken) {
			return restoring.then(() => restoreAuth(rejectedToken));
		}
		return restoring;
	}

	restoring = restoreWithLock(rejectedToken).finally(() => {
		restoring = undefined;
	});
	return restoring;
}

/**
 * Восстанавливает сессию под блокировкой между вкладками, если браузер её поддерживает.
 */
async function restoreWithLock(rejectedToken?: string): Promise<void> {
	if (!navigator.locks) {
		await restoreSession(rejectedToken);
		return;
	}

	await navigator.locks.request('quartz.session.refresh', async () => {
		await restoreSession(rejectedToken);
	});
}

/**
 * Сохраняет сессию и запускает восстановление состояния авторизации.
 * @param session данные сессии, полученные при входе.
 * @throws если access token некорректен или истёк.
 */
export function saveSession(session: SessionCredentials) {
	if (!readAccessToken(session.token)) {
		throw new Error('Сервер вернул недействительный токен');
	}
	writeSession(session);
	void restoreAuth();
}

/** Отзывает текущую сессию и очищает её после ответа сервера. */
export async function logout(): Promise<void> {
	await restoreAuth();
	const session = readSession();
	if (!session) {
		return;
	}

	try {
		await revokeSession(session.sessionId);
	} catch (error) {
		if (!(error instanceof AuthApiError) || error.status !== 401) {
			throw error;
		}
		if (readSession()?.sessionId === session.sessionId) {
			throw error;
		}
	}

	if (readSession()?.sessionId === session.sessionId) {
		clearSession();
		clearTimeout(expirationTimer);
		auth.current = { status: 'anonymous' };
	}
}

/** Подключает авторизацию к API и синхронизирует состояние между вкладками. */
export function initializeAuth() {
	configureAuth({
		async getToken() {
			await restoreAuth();
			if (auth.current.status !== 'authenticated') {
				return null;
			}
			return readSession()?.token ?? null;
		},

		async handleUnauthorized(token, code) {
			const session = readSession();
			if (!session || session.token !== token) {
				return;
			}
			if (code === 'session_expired') {
				await restoreAuth(token);
				return;
			}
			if (code === 'session_revoked' || code === 'suspended_user' || code === 'authorization_failed') {
				clearSession();
				clearTimeout(expirationTimer);
				auth.current = { status: 'anonymous' };
			}
		},
	});

	window.addEventListener('storage', (event) => {
		if (event.key !== SESSION_KEY && event.key !== null) {
			return;
		}

		if (restoring) {
			void restoring.then(() => restoreAuth());
			return;
		}
		void restoreAuth();
	});
}
