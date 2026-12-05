import { client } from '../../lib/api/client';
import type {
    LoginCredentials,
    RegisterCredentials,
    SessionCredentials,
} from './types';

export class AuthApiError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string | undefined,
        message: string,
    ) {
        super(message);
        this.name = 'AuthApiError';
    }
}

/** Преобразует ответ API в ошибку авторизации. */
function throwAuthError(response: Response, error: { code: string; message: string } | undefined): never {
    throw new AuthApiError(response.status, error?.code, error?.message ?? 'Request failed');
}

/**
 * Регистрирует пользователя.
 * @param credentials логин и пароль
 */
export async function register(credentials: RegisterCredentials): Promise<void> {
    const { response, error } = await client.POST('/users', { body: credentials });
    if (!response.ok) {
        throwAuthError(response, error);
    }
}

/**
 * Создаёт сессию пользователя.
 * @param credentials логин и пароль
 * @returns токены и ID сессии
 */
export async function login(credentials: LoginCredentials): Promise<SessionCredentials> {
    const { response, data, error } = await client.POST('/sessions', { body: credentials });
    if (!response.ok) {
        throwAuthError(response, error);
    }
    if (!data) {
        throw new Error('no credentials in response');
    }
    return data;
}

/**
 * Обновляет пару токенов сессии.
 * @param refreshToken токен для обновления
 * @returns новые access и refresh токены
 */
export async function refreshTokens(refreshToken: string) {
    const { response, data, error } = await client.POST('/tokens', { body: { refreshToken } });
    if (!response.ok) {
        throwAuthError(response, error);
    }
    if (!data) {
        throw new Error('no tokens in response');
    }
    return data;
}

/**
 * Отзывает собственную сессию на сервере.
 * @param sessionId ID сессии
 */
export async function revokeSession(sessionId: string): Promise<void> {
    const { response, error } = await client.DELETE('/sessions/{id}', {
        params: { path: { id: sessionId } },
    });
    if (!response.ok) {
        throwAuthError(response, error);
    }
}
