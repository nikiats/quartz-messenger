import { ws } from 'msw/ws';
import { MOCK_WS_TEXTS } from '../static';
import { getSessionByToken } from './auth';
import { addIncomingMessage } from './chats';

const gateway = ws.link('*/ws');

export const websocketHandlers = [
	gateway.addEventListener('connection', ({ client }) => {
		let sessionId: string | undefined;
		const timers = new Map<string, ReturnType<typeof setTimeout>>();
		let messageNumber = 0;

		/** Отправляет сообщение от собеседника. */
		function sendMessage(chatId: string) {
			const text = MOCK_WS_TEXTS[messageNumber % MOCK_WS_TEXTS.length];
			messageNumber++;
			const message = addIncomingMessage(chatId, text);
			if (!message) return;
			client.send(JSON.stringify({
				method: 'receiveMessage',
				data: {
					chatId: message.chatId,
					messageId: message.id,
					senderId: message.senderId,
					content: message.content,
					sentAt: message.sentAt,
				},
			}));
		}

		/** Планирует следующее сообщение для чата. */
		function scheduleMessage(chatId: string) {
			const delay = 10_000 + Math.random() * 20_000;
			const timer = setTimeout(() => {
				sendMessage(chatId);
				scheduleMessage(chatId);
			}, delay);
			timers.set(chatId, timer);
		}

		client.addEventListener('message', (event) => {
			let message: { method: string; token?: string };
			try {
				message = JSON.parse(String(event.data));
			} catch {
				client.close(1008, 'invalid message');
				return;
			}

			if (message.method === 'authorize') {
				const session = getSessionByToken(message.token ?? '');
				if (!session || (sessionId && session.id !== sessionId)) {
					const code = session ? 'session_mismatch' : 'session_invalid';
					client.send(JSON.stringify({
						method: 'authorizeResponse',
						success: false,
						error: { code, message: 'authorization failed' },
					}));
					client.close(1008, 'authorization failed');
					return;
				}
				sessionId = session.id;
				client.send(JSON.stringify({ method: 'authorizeResponse', success: true }));
				if (timers.size === 0) {
					for (const chatId of ['1', '2', '3']) {
						scheduleMessage(chatId);
					}
				}
			} else if (message.method === 'ping' && sessionId) {
				client.send(JSON.stringify({ method: 'pong' }));
			} else if (!sessionId) {
				client.close(1008, 'authorization required');
			}
		});

		client.addEventListener('close', () => {
			for (const timer of timers.values()) {
				clearTimeout(timer);
			}
			timers.clear();
		});
	}),
];
