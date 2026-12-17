import { http, HttpResponse } from 'msw';
import type { RegisterCredentials, SessionCredentials } from '../../features/auth/types';
import type { components } from '../../lib/api/schema';
import { createId } from '../../lib/api/client';
import { MOCK_PROFILES, MOCK_USERS } from '../static';

type MockUser = {
	id: string;
	login: string;
	password: string;
	suspended: boolean;
};

type MockSession = {
	id: string;
	userId: string;
	accessTokens: string[];
	refreshToken: string;
	refreshExpiresAt: number;
	revoked: boolean;
};

const USERS_STORAGE_KEY = 'quartz.mock.users';
const SESSIONS_STORAGE_KEY = 'quartz.mock.sessions';
const PROFILES_STORAGE_KEY = 'quartz.mock.profiles';
const ACCESS_TOKEN_LIFETIME_SECONDS = 60 * 60;
const REFRESH_TOKEN_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const MIN_LOGIN_LENGTH = 3;
const MAX_LOGIN_LENGTH = 12;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 32;

function readUsers(): MockUser[] {
	const stored = localStorage.getItem(USERS_STORAGE_KEY);
	const users: MockUser[] = stored ? JSON.parse(stored) : [];
	for (const user of MOCK_USERS) {
		if (!users.some((item) => item.id === user.id || item.login === user.login)) {
			users.push(user);
		}
	}
	return users;
}

function readSessions(): MockSession[] {
	const stored = localStorage.getItem(SESSIONS_STORAGE_KEY);
	return stored ? JSON.parse(stored) : [];
}

function saveUsers(users: MockUser[]) {
	localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
}

function saveSessions(sessions: MockSession[]) {
	localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
}

/** Читает сохранённые профили или начальные данные. */
function readProfiles(): components['schemas']['User'][] {
	const stored = localStorage.getItem(PROFILES_STORAGE_KEY);
	const profiles: components['schemas']['User'][] = stored ? JSON.parse(stored) : [];
	for (const profile of MOCK_PROFILES) {
		if (!profiles.some((item) => item.userId === profile.userId)) {
			profiles.push(profile);
		}
	}
	return profiles;
}

export function getMockProfile(userId: string) {
	return readProfiles().find((profile) => profile.userId === userId);
}

/** Находит активную сессию по access токену. */
export function getSession(request: Request): MockSession | undefined {
	const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
	return getSessionByToken(token);
}

/** Находит активную сессию по токену. */
export function getSessionByToken(token: string): MockSession | undefined {
	return readSessions().find((session) =>
		session.accessTokens.includes(token) && !session.revoked && !tokenExpired(token)
	);
}

function errorResponse(status: number, code: string, message: string) {
	return HttpResponse.json({ code, message }, { status });
}

/** Создаёт mock JWT без подписи. */
function createToken(userId: string, sessionId: string, type: 'access' | 'refresh') {
	const lifetime = type === 'access'
		? ACCESS_TOKEN_LIFETIME_SECONDS
		: REFRESH_TOKEN_LIFETIME_SECONDS;
	const header = { alg: 'none', typ: 'JWT' };
	const payload = {
		sub: userId,
		sid: sessionId,
		typ: type,
		exp: Math.floor(Date.now() / 1000) + lifetime,
		jti: createId(),
	};
	const encodedHeader = btoa(JSON.stringify(header));
	const encodedPayload = btoa(JSON.stringify(payload));
	return `${encodedHeader}.${encodedPayload}.mock`;
}

/** Выдаёт новую пару токенов и обновляет mock сессию. */
function issueTokens(session: MockSession) {
	const token = createToken(session.userId, session.id, 'access');
	const refreshToken = createToken(session.userId, session.id, 'refresh');
	session.accessTokens.push(token);
	session.refreshToken = refreshToken;
	session.refreshExpiresAt = Date.now() + REFRESH_TOKEN_LIFETIME_SECONDS * 1000;
	return { token, refreshToken };
}

/** Проверяет срок действия mock токена. */
function tokenExpired(token: string): boolean {
	try {
		const payload = JSON.parse(atob(token.split('.')[1]));
		return typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now();
	} catch {
		return true;
	}
}

/** Читает логин и пароль из тела запроса. */
async function readCredentials(request: Request): Promise<RegisterCredentials | null> {
	const body: unknown = await request.json().catch(() => null);
	if (typeof body !== 'object' || body === null) {
		return null;
	}
	if (!('login' in body) || typeof body.login !== 'string') {
		return null;
	}
	if (!('password' in body) || typeof body.password !== 'string') {
		return null;
	}
	return { login: body.login, password: body.password };
}

export const authHandlers = [
	http.get('/api/users', ({ request }) => {
		const session = getSession(request);
		if (!session) {
			return errorResponse(401, 'authorization_failed', 'authorization failed');
		}
		const query = new URL(request.url).searchParams.get('q')?.trim().toLowerCase() ?? '';
		const users = readUsers();
		const profiles = readProfiles().filter((profile) => {
			const user = users.find((item) => item.id === profile.userId);
			return query && user && !user.suspended && user.id !== session.userId
				&& profile.username?.toLowerCase().includes(query);
		});
		return HttpResponse.json(profiles);
	}),

	http.get('/api/users/:id', ({ request, params }) => {
		if (!getSession(request)) {
			return errorResponse(401, 'authorization_failed', 'authorization failed');
		}
		const user = readUsers().find((item) => item.id === params.id);
		if (!user) {
			return errorResponse(404, 'user_not_found', 'user not found');
		}
		const profile = readProfiles().find((item) => item.userId === user.id);
		return HttpResponse.json(profile ?? { userId: user.id });
	}),

	http.patch('/api/profile', async ({ request }) => {
		const session = getSession(request);
		if (!session) {
			return errorResponse(401, 'authorization_failed', 'authorization failed');
		}
		const changes = await request.json() as components['schemas']['ProfileEdit'];
		const profiles = readProfiles();
		if (changes.username && profiles.some((profile) =>
			profile.userId !== session.userId && profile.username === changes.username
		)) {
			return errorResponse(409, 'username_taken', 'username already taken');
		}
		let profile = profiles.find((item) => item.userId === session.userId);
		if (!profile) {
			profile = { userId: session.userId };
			profiles.push(profile);
		}
		Object.assign(profile, changes);
		localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
		return new HttpResponse(null, { status: 200 });
	}),

	http.post('/api/users', async ({ request }) => {
		const credentials = await readCredentials(request);
		if (!credentials) {
			return errorResponse(400, 'invalid_request', 'invalid request');
		}

		const loginLength = Array.from(credentials.login).length;
		if (loginLength < MIN_LOGIN_LENGTH || loginLength > MAX_LOGIN_LENGTH) {
			return errorResponse(400, 'invalid_request', 'login length must be [3; 12]');
		}

		const passwordLength = Array.from(credentials.password).length;
		if (passwordLength < MIN_PASSWORD_LENGTH || passwordLength > MAX_PASSWORD_LENGTH) {
			return errorResponse(400, 'invalid_request', 'password length must be [8; 32]');
		}

		const users = readUsers();
		if (users.some((user) => user.login === credentials.login)) {
			return errorResponse(409, 'login_taken', 'login already taken');
		}

		users.push({ ...credentials, id: createId(), suspended: false });
		saveUsers(users);
		return new HttpResponse(null, { status: 201 });
	}),

	http.post('/api/sessions', async ({ request }) => {
		const credentials = await readCredentials(request);
		if (!credentials) {
			return errorResponse(400, 'invalid_request', 'invalid request');
		}

		const user = readUsers().find((item) => item.login === credentials.login);
		if (!user || user.password !== credentials.password) {
			return errorResponse(401, 'authorization_failed', 'invalid login or password');
		}
		if (user.suspended) {
			return errorResponse(401, 'suspended_user', 'account is suspended');
		}

		const session: MockSession = {
			id: createId(),
			userId: user.id,
			accessTokens: [],
			refreshToken: '',
			refreshExpiresAt: 0,
			revoked: false,
		};
		const tokens = issueTokens(session);
		const sessions = readSessions();
		sessions.push(session);
		saveSessions(sessions);

		const response: SessionCredentials = { ...tokens, sessionId: session.id };
		return HttpResponse.json(response, { status: 201 });
	}),

	http.post('/api/tokens', async ({ request }) => {
		const body: unknown = await request.json().catch(() => null);
		if (typeof body !== 'object' || body === null || !('refreshToken' in body)) {
			return errorResponse(400, 'invalid_request', 'invalid request');
		}
		if (typeof body.refreshToken !== 'string') {
			return errorResponse(400, 'invalid_request', 'invalid request');
		}

		const sessions = readSessions();
		const session = sessions.find((item) => item.refreshToken === body.refreshToken);
		if (!session) {
			return errorResponse(401, 'authorization_failed', 'refresh token is invalid');
		}
		if (session.refreshExpiresAt <= Date.now() || tokenExpired(body.refreshToken)) {
			return errorResponse(401, 'session_expired', 'session expired');
		}
		if (session.revoked) {
			return errorResponse(401, 'authorization_failed', 'refresh token is invalid');
		}
		if (readUsers().find((user) => user.id === session.userId)?.suspended) {
			return errorResponse(401, 'authorization_failed', 'refresh token is invalid');
		}

		const tokens = issueTokens(session);
		saveSessions(sessions);
		return HttpResponse.json(tokens);
	}),

	http.delete('/api/sessions/:id', ({ request, params }) => {
		const authorization = request.headers.get('Authorization') ?? '';
		const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
		const sessions = readSessions();
		const currentSession = sessions.find((item) => item.accessTokens.includes(token));

		if (!currentSession) {
			return errorResponse(401, 'authorization_failed', 'authorization failed');
		}
		if (tokenExpired(token)) {
			return errorResponse(401, 'session_expired', 'authorization failed');
		}
		if (currentSession.revoked) {
			return errorResponse(401, 'session_revoked', 'authorization failed');
		}

		const target = sessions.find((item) =>
			item.id === params.id && item.userId === currentSession.userId && !item.revoked
		);
		if (!target) {
			return errorResponse(404, 'session_not_found', 'session not found');
		}

		target.revoked = true;
		saveSessions(sessions);
		return new HttpResponse(null, { status: 204 });
	}),
];
