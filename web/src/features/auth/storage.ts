import type { SessionCredentials } from './types';

export const SESSION_KEY = 'quartz.session';

/** Читает сессию из браузера и проверяет формат сохранённых данных. */
export function readSession(): SessionCredentials | null {
	const stored = localStorage.getItem(SESSION_KEY);
	if (!stored) {
		return null;
	}

	const session: unknown = JSON.parse(stored);
	if (typeof session !== 'object' || session === null) {
		return null;
	}
	if (!('token' in session) || typeof session.token !== 'string') {
		return null;
	}
	if (!('refreshToken' in session) || typeof session.refreshToken !== 'string') {
		return null;
	}
	if (!('sessionId' in session) || typeof session.sessionId !== 'string') {
		return null;
	}
	return {
		token: session.token,
		refreshToken: session.refreshToken,
		sessionId: session.sessionId 
	};
}

/**
 * Сохраняет пару токенов и ID сессии.
 * @param session данные сессии
 */
export function writeSession(session: SessionCredentials): void {
	localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

/** Удаляет сохранённую сессию. */
export function clearSession(): void {
	localStorage.removeItem(SESSION_KEY);
}
