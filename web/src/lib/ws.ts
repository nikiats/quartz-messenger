import { restoreAuth } from '../features/auth/auth.svelte';
import { readSession } from '../features/auth/storage';
import { notifyError } from './api/client';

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
	| { method: 'receiveMessage'; data: IncomingMessage }
	| ({ method: 'receiveMessage' } & IncomingMessage)
	| { method: 'error'; error: { code: string; message: string } }
	| { method: 'pong' };

class WebSocketController {
	private socket: WebSocket | undefined;
	private running = false;
	private token = '';
	private reconnectDelay = 1_000;
	private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	private pingTimer: ReturnType<typeof setInterval> | undefined;
	private listeners = new Set<(message: IncomingMessage) => void>();

	/** Запускает соединение. */
	start() {
		if (this.running) {
			return;
		}
		this.running = true;
		this.connect();
	}

	/** Закрывает соединение и останавливает переподключение. */
	stop() {
		this.running = false;
		clearTimeout(this.reconnectTimer);
		clearInterval(this.pingTimer);
		this.reconnectDelay = 1_000;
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
				this.reconnectDelay = 1_000;
				clearInterval(this.pingTimer);
				this.pingTimer = setInterval(() => {
					if (socket.readyState === WebSocket.OPEN) {
						socket.send(JSON.stringify({ method: 'ping' }));
					}
				}, 30_000);
			} else if (message.method === 'requireAuthorize') {
				void this.refreshAuthorization(socket);
			} else if (message.method === 'receiveMessage') {
				const incoming = 'data' in message ? message.data : message;
				for (const listener of this.listeners) {
					listener(incoming);
				}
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
			if (this.running) {
				this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelay);
				this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30_000);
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
