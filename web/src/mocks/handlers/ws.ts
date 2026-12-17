import { ws } from 'msw/ws';
import { MOCK_WS_TEXTS } from '../static';
import { getSessionByToken } from './auth';
import { addIncomingMessage, sendMockMessage } from './chats';

const gateway = ws.link('*/ws');

export const websocketHandlers = [
	gateway.addEventListener('connection', ({ client }) => {
		let sessionId: string | undefined;
		let userId: string | undefined;
		const timers = new Map<string, ReturnType<typeof setTimeout>>();
		let messageNumber = 0;

		/** Отправляет сообщение от собеседника. */
		function sendIncomingMessage(chatId: string) {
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
			const delayMs = 10_000 + Math.random() * 20_000;
			const timer = setTimeout(() => {
				sendIncomingMessage(chatId);
				scheduleMessage(chatId);
			}, delayMs);
			timers.set(chatId, timer);
		}

		client.addEventListener('message', (event) => {
			let message: { method: string; token?: string; chatId?: string; clientMessageId?: string; content?: { text?: string } };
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
				userId = session.userId;
				client.send(JSON.stringify({ method: 'authorizeResponse', success: true }));
				if (timers.size === 0) {
					for (const chatId of ['1', '2', '3']) {
						scheduleMessage(chatId);
					}
				}
			} else if (message.method === 'sendMessage' && userId) {
				const { chatId, clientMessageId, content } = message;
				if (!chatId || !clientMessageId || !content?.text || Array.from(content.text).length > 1000) {
					client.send(JSON.stringify({ method: 'error', error: { code: 'invalid_payload', message: 'invalid message' } }));
					return;
				}
				const sent = sendMockMessage(userId, chatId, { clientMessageId, content: { text: content.text } });
				client.send(JSON.stringify(sent
					? { method: 'sendMessageResponse', clientMessageId, success: true, messageId: sent.id, sentAt: sent.sentAt }
					: { method: 'sendMessageResponse', clientMessageId, success: false, error: { code: 'send_failed', message: 'failed to send message' } }));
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
