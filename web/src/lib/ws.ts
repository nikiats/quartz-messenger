import { restoreAuth } from '../features/auth/auth.svelte';
import { readSession } from '../features/auth/storage';
import { notifyError } from './api/client';
import { writable } from 'svelte/store';

export const connectionState = writable<'connecting' | 'connected' | 'disconnected'>('disconnected');

export type IncomingMessage = {
	chatId: string;
	messageId: string;
	senderId: string;
	content: { text: string };
	sentAt: string;
};

type GatewayEvent =
	| { method: 'authorizeResponse'; success: boolean; error?: { code: string } }
	| { method: 'requireAuthorize' }
	| { method: 'sendMessageResponse'; clientMessageId: string; success: boolean; messageId?: string; sentAt?: string; error?: { message: string } }
	| { method: 'receiveMessage'; data: IncomingMessage }
	| ({ method: 'receiveMessage' } & IncomingMessage)
	| { method: 'error'; error: { code: string; message: string } }
	| { method: 'pong' };

class WebSocketController {
	private socket: WebSocket | undefined;
	private running = false;
	private token = '';
	private reconnectDelayMs = 1_000;
	private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	private pingTimer: ReturnType<typeof setInterval> | undefined;
	private awaitingPong = false;
	private authorized = false;
	private pendingMessages = new Map<string, {
		resolve: (result: { messageId: string; sentAt: string }) => void;
		reject: (error: Error) => void;
		timer: ReturnType<typeof setTimeout>;
	}>();
	private listeners = new Set<(message: IncomingMessage) => void>();

	/** Запускает соединение. */
	start() {
		if (this.running) {
			return;
		}
		this.running = true;
		connectionState.set('connecting');
		this.connect();
	}

	/** Закрывает соединение и останавливает переподключение. */
	stop() {
		this.running = false;
		clearTimeout(this.reconnectTimer);
		clearInterval(this.pingTimer);
		this.reconnectDelayMs = 1_000;
		this.awaitingPong = false;
		this.authorized = false;
		this.rejectPendingMessages();
		connectionState.set('disconnected');
		const socket = this.socket;
		this.socket = undefined;
		socket?.close();
	}

	/** Подписывает на входящие сообщения. */
	onMessage(listener: (message: IncomingMessage) => void) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	sendMessage(chatId: string, clientMessageId: string, text: string) {
		const socket = this.socket;
		if (!this.authorized || !socket || socket.readyState !== WebSocket.OPEN || this.pendingMessages.has(clientMessageId)) {
			return Promise.reject(new Error('Нет соединения с сервером'));
		}
		return new Promise<{ messageId: string; sentAt: string }>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pendingMessages.delete(clientMessageId);
				reject(new Error('Сервер не подтвердил отправку'));
			}, 20_000);
			this.pendingMessages.set(clientMessageId, { resolve, reject, timer });
			try {
				socket.send(JSON.stringify({ method: 'sendMessage', chatId, clientMessageId, content: { text } }));
			} catch {
				clearTimeout(timer);
				this.pendingMessages.delete(clientMessageId);
				reject(new Error('Не удалось отправить сообщение'));
			}
		});
	}

	private rejectPendingMessages() {
		for (const pending of this.pendingMessages.values()) {
			clearTimeout(pending.timer);
			pending.reject(new Error('Соединение с сервером потеряно'));
		}
		this.pendingMessages.clear();
	}

	/** Подключается к шлюзу и обрабатывает события. */
	private connect() {
		const url = new URL(import.meta.env.VITE_WS_URL || '/ws', window.location.href);
		if (url.protocol === 'http:') {
			url.protocol = 'ws:';
		} else if (url.protocol === 'https:') {
			url.protocol = 'wss:';
		}

		const socket = new WebSocket(url);
		this.socket = socket;
		socket.addEventListener('open', () => {
			if (this.socket !== socket) {
				return;
			}
			const session = readSession();
			if (!session) {
				socket.close();
				return;
			}
			this.authorize(socket, session.token);
		});

		socket.addEventListener('message', (event) => {
			if (this.socket !== socket) {
				return;
			}
			let message: GatewayEvent;
			try {
				message = JSON.parse(event.data);
			} catch {
				return;
			}
			if (message.method === 'authorizeResponse') {
				if (!message.success) {
					if (message.error?.code === 'session_invalid') {
						void this.refreshAuthorization(socket);
					}
					socket.close();
					return;
				}
				this.reconnectDelayMs = 1_000;
				this.awaitingPong = false;
				this.authorized = true;
				connectionState.set('connected');
				clearInterval(this.pingTimer);
				this.pingTimer = setInterval(() => {
					if (socket.readyState !== WebSocket.OPEN) return;
					if (this.awaitingPong) {
						socket.close();
						return;
					}
					this.awaitingPong = true;
					socket.send(JSON.stringify({ method: 'ping' }));
				}, 30_000);
			} else if (message.method === 'requireAuthorize') {
				void this.refreshAuthorization(socket);
			} else if (message.method === 'sendMessageResponse') {
				const pending = this.pendingMessages.get(message.clientMessageId);
				if (!pending) return;
				clearTimeout(pending.timer);
				this.pendingMessages.delete(message.clientMessageId);
				if (message.success && message.messageId && message.sentAt) {
					pending.resolve({ messageId: message.messageId, sentAt: message.sentAt });
				} else {
					pending.reject(new Error(message.error?.message ?? 'Не удалось отправить сообщение'));
				}
			} else if (message.method === 'receiveMessage') {
				const incoming = 'data' in message ? message.data : message;
				for (const listener of this.listeners) {
					listener(incoming);
				}
			} else if (message.method === 'pong') {
				this.awaitingPong = false;
			} else if (message.method === 'error') {
				notifyError('Ошибка соединения с сервером.');
			}
		});

		socket.addEventListener('close', () => {
			if (this.socket !== socket) {
				return;
			}
			this.socket = undefined;
			clearInterval(this.pingTimer);
			this.awaitingPong = false;
			this.authorized = false;
			this.rejectPendingMessages();
			connectionState.set('disconnected');
			if (this.running) {
				this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelayMs);
				this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 30_000);
			}
		});
	}

	/** Передаёт токен шлюзу. */
	private authorize(socket: WebSocket, token: string) {
		this.token = token;
		socket.send(JSON.stringify({ method: 'authorize', token }));
	}

	/** Обновляет токен по запросу шлюза. */
	private async refreshAuthorization(socket: WebSocket) {
		try {
			await restoreAuth(this.token);
			if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) {
				return;
			}
			const session = readSession();
			if (!session) {
				socket.close();
				return;
			}
			this.authorize(socket, session.token);
		} catch {
			socket.close();
		}
	}
}

export const websocket = new WebSocketController();
