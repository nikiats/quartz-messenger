import { http, HttpResponse } from 'msw';
import type {
    AuthErrorResponse,
    RegisterCredentials,
    SessionCredentials,
} from '../../features/auth/types';

const users = new Map<string, string>([['testuser', 'password123']]);

function error(status: number, code: AuthErrorResponse['code'], message: string) {
    return HttpResponse.json<AuthErrorResponse>({ code, message }, { status });
}

async function readCredentials(request: Request): Promise<RegisterCredentials | null> {
    const body: unknown = await request.json().catch(() => null);
    if (
        typeof body !== 'object' ||
        body === null ||
        !('login' in body) ||
        !('password' in body)
    ) {
        return null;
    }

    if (typeof body.login !== 'string' || typeof body.password !== 'string') {
        return null;
    }

    return { login: body.login, password: body.password };
}

export const authHandlers = [
    http.post('/api/users', async ({ request }) => {
        const credentials = await readCredentials(request);
        if (!credentials) {
            return error(400, 'invalid_request', 'invalid request');
        }

        const loginLength = Array.from(credentials.login).length;
        const passwordLength = Array.from(credentials.password).length;
        if (loginLength < 3 || loginLength > 12) {
            return error(400, 'invalid_request', 'login length must be [3; 12]');
        }
        if (passwordLength < 8 || passwordLength > 32) {
            return error(400, 'invalid_request', 'password length must be [8; 32]');
        }
        if (users.has(credentials.login)) {
            return error(409, 'login_taken', 'login already taken');
        }

        users.set(credentials.login, credentials.password);
        return new HttpResponse(null, { status: 201 });
    }),

    http.post<never, never, SessionCredentials | AuthErrorResponse>(
        '/api/sessions',
        async ({ request }) => {
            const credentials = await readCredentials(request);
            if (!credentials) {
                return error(400, 'invalid_request', 'invalid request');
            }
            if (users.get(credentials.login) !== credentials.password) {
                return error(401, 'authorization_failed', 'invalid login or password');
            }

            return HttpResponse.json<SessionCredentials>(
                {
                    token: `mock-token-${crypto.randomUUID()}`,
                    refreshToken: `mock-refresh-token-${crypto.randomUUID()}`,
                    sessionId: crypto.randomUUID(),
                },
                { status: 201 },
            );
        },
    ),
];
