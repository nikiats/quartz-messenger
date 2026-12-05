/**
 * Читает данные access JWT без проверки подписи.
 * @param token access токен
 * @returns ID пользователя и срок действия или null для недействительного токена
 */
export function readAccessToken(token: string): { userId: string; expiresAt: number } | null {
	try {
		const parts = token.split('.');
		if (parts.length !== 3) {
			return null;
		}

		const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
		const payload: unknown = JSON.parse(atob(base64));
		if (typeof payload !== 'object' || payload === null) {
			return null;
		}

		const { sub, exp, typ } = payload as Record<string, unknown>;
		if (typeof sub !== 'string' || !sub) {
			return null;
		}
		if (typeof exp !== 'number' || !Number.isFinite(exp) || typ !== 'access') {
			return null;
		}

		const expiresAt = exp * 1000;
		if (expiresAt <= Date.now()) {
			return null;
		}

		return { userId: sub, expiresAt };
	} catch {
		return null;
	}
}
