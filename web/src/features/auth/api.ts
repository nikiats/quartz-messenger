import { client } from '../../lib/api/client';
import type {
    AuthErrorResponse,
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

function throwAuthError(response: Response, error: AuthErrorResponse | undefined): never {
    throw new AuthApiError(response.status, error?.code, error?.message ?? 'Request failed');
}

export async function register(credentials: RegisterCredentials): Promise<void> {
    const { response, error } = await client.POST('/users', { body: credentials });
    if (!response.ok) {
        throwAuthError(response, error);
    }
}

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
