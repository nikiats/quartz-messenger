<script lang="ts">
	import { onMount, tick, untrack } from "svelte";
	import IconChevronLeft from "@tabler/icons-svelte/icons/chevron-left";
	import IconArrowUp from "@tabler/icons-svelte/icons/arrow-up";
	import type { components } from "../../lib/api/schema";
	import { auth } from "../auth/auth.svelte";
	import { createId, notifyError } from "../../lib/api/client";
	import { settings } from "../../settings";
	import { websocket, type IncomingMessage } from "../../lib/ws";
	import { getChat, getFirstUnreadMessage, getMessages, markChatRead, sendMessage } from "./api";

	type ChatMessage = components["schemas"]["Message"] & {
		localId?: string;
		sending?: boolean;
		failed?: boolean;
	};

	let { params }: { params: { id: string } } = $props();
	let chat = $state<components["schemas"]["Chat"] | null>(null);
	let messages = $state<ChatMessage[]>([]);
	let messageText = $state("");
	let hasMore = $state(false);
	let loading = $state(false);
	let failed = $state(false);
	let loadMoreFailed = $state(false);
	let messageList: HTMLDivElement;
	let messageInput = $state<HTMLTextAreaElement>();
	let requestId = 0;
	let pendingMessages: IncomingMessage[] = [];
	let unreadMessageId = $state<string | null>(null);
	let firstUnreadId: string | undefined;
	let lastReadId: string | null = null;
	let readStorageKey = "";
	let restoringPosition = false;
	const timeFormat = new Intl.DateTimeFormat("ru-RU", {
		hour: "2-digit",
		minute: "2-digit",
	});

	/** Загружает чат и последнюю страницу сообщений. */
	async function loadChat(id: string, currentRequest: number) {
		loading = true;
		failed = false;
		try {
			const data = await getChat(id);
			let page = data.lastMessage
				? await getMessages(id, (BigInt(data.lastMessage.id) + 1n).toString())
				: { messages: [], hasMore: false };
			if (currentRequest !== requestId) {
				return;
			}
			let loadedMessages = page.messages;
			let positionId = lastReadId ?? firstUnreadId;
			if (positionId && loadedMessages.length && BigInt(positionId) > BigInt(loadedMessages[0].id)) {
				positionId = firstUnreadId;
			}
			while (positionId && page.hasMore && !loadedMessages.some((message) => message.id === positionId)
				&& BigInt(positionId) < BigInt(loadedMessages[loadedMessages.length - 1].id)) {
				page = await getMessages(id, loadedMessages[loadedMessages.length - 1].id);
				if (currentRequest !== requestId) {
					return;
				}
				loadedMessages = [...loadedMessages, ...page.messages];
			}
			if (currentRequest !== requestId) {
				return;
			}
			chat = data;
			messages = loadedMessages.reverse();
			for (const incoming of pendingMessages) {
				appendMessage(incoming);
			}
			pendingMessages = [];
			const lastReadIndex = messages.findIndex((message) => message.id === lastReadId);
			if (lastReadIndex !== -1) {
				unreadMessageId = messages[lastReadIndex + 1]?.id ?? null;
			} else {
				lastReadId = null;
				unreadMessageId = firstUnreadId ?? null;
			}
			hasMore = page.hasMore;
			await tick();
			if (currentRequest !== requestId) {
				return;
			}
			const position = Array.from(messageList.querySelectorAll<HTMLElement>("[data-message-id]"))
				.find((message) => message.dataset.messageId === (lastReadId ?? firstUnreadId));
			if (position) {
				messageList.scrollTop = position.offsetTop + position.offsetHeight - messageList.offsetTop - messageList.clientHeight;
			} else {
				lastReadId = null;
				messageList.scrollTop = messageList.scrollHeight;
			}
			restoringPosition = false;
			saveLastRead();
		} catch {
			if (currentRequest === requestId) {
				failed = true;
				notifyError("Не удалось загрузить чат. Попробуйте снова.");
			}
		} finally {
			if (currentRequest === requestId) {
				loading = false;
				checkLoadMore();
			}
		}
	}

	/** Сохраняет последнее видимое сообщение. */
	function saveLastRead() {
		if (restoringPosition || !chat) {
			return;
		}
		const bounds = messageList.getBoundingClientRect();
		const visible = Array.from(messageList.querySelectorAll<HTMLElement>("[data-message-id]"))
			.filter((message) => {
				const position = message.getBoundingClientRect();
				return position.top < bounds.bottom && position.bottom > bounds.top;
			});
		const id = visible.at(-1)?.dataset.messageId;
		if (id && (!lastReadId || BigInt(id) > BigInt(lastReadId))) {
			lastReadId = id;
			localStorage.setItem(readStorageKey, id);
		}
	}

	function handleScroll() {
		saveLastRead();
		checkLoadMore();
	}

	/** Добавляет входящее сообщение в открытый чат. */
	function appendMessage(incoming: IncomingMessage) {
		if (messages.some((message) => message.id === incoming.messageId)) {
			return;
		}
		const atBottom = messageList.scrollHeight - messageList.scrollTop - messageList.clientHeight < 80;
		messages = [...messages, {
			id: incoming.messageId,
			chatId: incoming.chatId,
			senderId: incoming.senderId,
			content: incoming.content,
			sentAt: incoming.sentAt,
		}];
		const currentRequest = requestId;
		void tick().then(() => {
			if (currentRequest === requestId) {
				if (atBottom && !restoringPosition) {
					messageList.scrollTop = messageList.scrollHeight;
				}
				saveLastRead();
			}
		});
	}

	onMount(() => {
		return websocket.onMessage((incoming) => {
			if (incoming.chatId !== params.id) {
				return;
			}
			if (!chat) {
				pendingMessages.push(incoming);
				return;
			}
			appendMessage(incoming);
		});
	});

	/** Проверяет, сколько загруженных сообщений осталось выше экрана. */
	function checkLoadMore() {
		if (loading || !hasMore || loadMoreFailed || !messageList) {
			return;
		}
		const top = messageList.getBoundingClientRect().top;
		const hidden = Array.from(messageList.querySelectorAll('.message'))
			.filter((message) => message.getBoundingClientRect().bottom <= top).length;
		if (hidden <= settings.messagesPreloadThreshold) {
			void loadMore();
		}
	}

	/** Загружает более старые сообщения. */
	async function loadMore() {
		if (loading || !hasMore || !chat || !messages.length) {
			return;
		}
		loading = true;
		loadMoreFailed = false;
		const currentRequest = requestId;
		try {
			const page = await getMessages(chat.id, messages[0].id);
			if (currentRequest !== requestId) {
				return;
			}
			const previousHeight = messageList.scrollHeight;
			const previousTop = messageList.scrollTop;
			messages = [...page.messages.reverse(), ...messages];
			hasMore = page.hasMore && page.messages.length > 0;
			await tick();
			messageList.scrollTop = previousTop + messageList.scrollHeight - previousHeight;
		} catch {
			if (currentRequest === requestId) {
				loadMoreFailed = true;
				notifyError("Не удалось загрузить сообщения. Попробуйте снова.");
			}
		} finally {
			if (currentRequest === requestId) {
				loading = false;
				checkLoadMore();
			}
		}
	}

	/** Подстраивает высоту поля под текст. */
	function resizeMessageInput() {
		if (!messageInput) {
			return;
		}
		messageInput.style.height = "auto";
		const borderHeight = messageInput.offsetHeight - messageInput.clientHeight;
		messageInput.style.height = `${messageInput.scrollHeight + borderHeight}px`;
	}

	/** Показывает сообщение и отправляет его на сервер. */
	async function submitMessage(event: SubmitEvent) {
		event.preventDefault();
		const text = messageText.trim();
		if (!text || !chat || auth.current.status !== "authenticated") {
			return;
		}

		const id = chat.id;
		const currentRequest = requestId;
		const localId = createId();
		const message: ChatMessage = {
			id: localId,
			localId,
			sending: true,
			chatId: id,
			senderId: auth.current.userId,
			content: { text },
			sentAt: new Date().toISOString(),
		};
		messages = [...messages, message];
		messageText = "";
		if (messageInput) {
			messageInput.style.height = "";
		}
		void tick().then(() => {
			if (currentRequest === requestId) {
				messageList.scrollTop = messageList.scrollHeight;
			}
		});

		try {
			const sent = await sendMessage(id, localId, text);
			if (currentRequest === requestId) {
				messages = messages.map((item) => item.localId === localId ? { ...sent, localId } : item);
				await tick();
				if (currentRequest === requestId) {
					saveLastRead();
				}
			}
		} catch {
			if (currentRequest === requestId) {
				messages = messages.map((item) => item.localId === localId ? { ...item, sending: false, failed: true } : item);
			}
		}
	}

	$effect(() => {
		const id = params.id;
		const currentRequest = ++requestId;
		chat = null;
		messages = [];
		pendingMessages = [];
		unreadMessageId = null;
		messageText = "";
		hasMore = false;
		failed = false;
		loadMoreFailed = false;
		const user = untrack(() => auth.current);
		if (user.status === "authenticated") {
			firstUnreadId = getFirstUnreadMessage(id);
			markChatRead(id);
			readStorageKey = `quartz.lastRead.${user.userId}.${id}`;
			lastReadId = localStorage.getItem(readStorageKey);
			restoringPosition = true;
			void loadChat(id, currentRequest);
		}
		return () => { requestId++; };
	});
</script>

<main class="screen">
	<div class="phone chat-phone">
		<header class="chat-header">
			<a href="#/" aria-label="Назад к чатам"><IconChevronLeft size={28} stroke={3} /></a>
			<div class="avatar" aria-hidden="true"></div>
			{#if loading && !chat}
				<div class="skeleton placeholder-title" aria-hidden="true"></div>
			{:else}
				<strong>{chat?.title || "Чат"}</strong>
			{/if}
		</header>
		<div class="messages" bind:this={messageList} onscroll={handleScroll}>
			{#if auth.current.status === "anonymous"}
				<a class="button" href="#/login">Войти</a>
			{:else if loading && !chat}
				<div class="chat-placeholder" role="status" aria-label="Загружаем чат">
					<div class="skeleton placeholder-message" aria-hidden="true"></div>
					<div class="skeleton placeholder-message own" aria-hidden="true"></div>
					<div class="skeleton placeholder-message short" aria-hidden="true"></div>
					<div class="skeleton placeholder-message own" aria-hidden="true"></div>
				</div>
			{:else if failed}
				<button class="button" onclick={() => void loadChat(params.id, requestId)}>Повторить</button>
			{:else if chat}
				{#if messages.length > 0}
					<div class="history-status" aria-live="polite">
						{#if loading}
							<span role="status" aria-label="Загружаем сообщения">
								<span class="loading-dots" aria-hidden="true"><span></span><span></span><span></span></span>
							</span>
						{:else if loadMoreFailed}
							<button class="load-more" onclick={loadMore}>Повторить загрузку</button>
						{:else if !hasMore}
							<span class="history-marker">Начало переписки</span>
						{/if}
					</div>
				{/if}
				{#if messages.length === 0}
					<p class="empty">Пока нет сообщений</p>
				{/if}
				{#each messages as message (message.localId ?? message.id)}
					{#if message.id === unreadMessageId}
						<div class="history-status"><span class="history-marker">Непрочитанные сообщения</span></div>
					{/if}
					<div class="message" data-message-id={!message.sending && !message.failed ? message.id : undefined} class:own={auth.current.status === "authenticated" && message.senderId === auth.current.userId} class:failed={message.failed} class:sending={message.sending}>
						<p>{message.content.text}</p>
						{#if message.failed}<span class="send-error">Не отправлено</span>{/if}
						<div class="message-meta">
							<time datetime={message.sentAt}>{timeFormat.format(new Date(message.sentAt))}</time>
							{#if auth.current.status === "authenticated" && message.senderId === auth.current.userId && !message.failed}
								<span class="message-status" class:sending={message.sending} role="img" aria-label={message.sending ? "Отправляется" : "Отправлено на сервер"}></span>
							{/if}
						</div>
					</div>
				{/each}
			{/if}
		</div>
		{#if chat && auth.current.status === "authenticated"}
			<form class="composer" onsubmit={submitMessage}>
				<textarea aria-label="Сообщение" placeholder="Сообщение" maxlength="1000" rows="1" bind:this={messageInput} bind:value={messageText} oninput={resizeMessageInput}></textarea>
				<button type="submit" aria-label="Отправить сообщение" disabled={!messageText.trim()}>
					<IconArrowUp size={22} stroke={2.5} />
				</button>
			</form>
		{:else if loading && !chat}
			<div class="composer" aria-hidden="true">
				<div class="skeleton placeholder-input"></div>
				<div class="skeleton placeholder-send"></div>
			</div>
		{/if}
	</div>
</main>

<style>
	.chat-phone {
		display: flex;
		flex-direction: column;
		height: 100vh;
		height: 100dvh;
	}

	.chat-header {
		display: flex;
		align-items: center;
		gap: 16px;
		width: 100%;
		min-height: 72px;
		padding: 12px 24px;
		border-bottom: 1px solid #30312f;
	}

	.chat-header a {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		color: #f0efeb;
		text-decoration: none;
	}

	.chat-header a:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: 2px;
	}

	.avatar {
		flex: none;
		width: 44px;
		height: 44px;
		border: 1px solid #4d4e49;
		border-radius: 50%;
		background: #30312e;
	}

	.chat-header strong {
		font-size: 17px;
		font-weight: 600;
	}

	.placeholder-title {
		width: 130px;
		height: 17px;
	}

	.messages {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 10px;
		width: 100%;
		min-height: 0;
		padding: 16px 24px max(16px, env(safe-area-inset-bottom));
		overflow-y: auto;
		overflow-anchor: none;
		scrollbar-width: none;
	}

	.messages::-webkit-scrollbar {
		display: none;
	}

	.history-status {
		display: grid;
		flex: none;
		place-items: center;
		min-height: 32px;
		color: #a1a19b;
		font-size: 12px;
	}

	.history-marker {
		padding: 7px 12px;
		border-radius: 16px;
		background: #30312f;
	}

	.chat-placeholder {
		display: flex;
		flex-direction: column;
		gap: 10px;
		width: 100%;
		margin-top: auto;
	}

	.placeholder-message {
		align-self: flex-start;
		width: 65%;
		height: 58px;
		border-radius: 16px 16px 16px 4px;
	}

	.placeholder-message.own {
		align-self: flex-end;
		width: 55%;
		border-radius: 16px 16px 4px 16px;
	}

	.placeholder-message.short {
		width: 40%;
		height: 40px;
	}

	.placeholder-input {
		flex: 1;
		min-width: 0;
		height: 44px;
		border-radius: 22px;
	}

	.placeholder-send {
		flex: none;
		width: 44px;
		height: 44px;
		border-radius: 50%;
	}

	.empty {
		margin: auto;
		color: #a1a19b;
	}

	.message {
		align-self: flex-start;
		max-width: 80%;
		padding: 10px 12px;
		border-radius: 16px 16px 16px 4px;
		background: #30312e;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}

	.message.own {
		align-self: flex-end;
		border-radius: 16px 16px 4px 16px;
		background: #55574f;
	}

	.message.sending {
		animation: message-appear 180ms ease-out;
	}

	@keyframes message-appear {
		from { opacity: 0; transform: translateY(5px); }
		to { opacity: 1; transform: translateY(0); }
	}

	@media (prefers-reduced-motion: reduce) {
		.message.sending {
			animation: none;
		}
	}

	.message.failed {
		background: #802f35;
	}

	.send-error {
		display: block;
		margin-top: 4px;
		color: #ffd5d5;
		font-size: 11px;
	}

	.message-meta {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 5px;
		margin-top: 4px;
	}

	.message time {
		color: #d1cfc7;
		font-size: 11px;
	}

	.message-status {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: #a1a19b;
		transition: background-color 200ms ease;
	}

	.message-status.sending {
		background: #ffa553;
	}

	.composer {
		display: flex;
		flex: none;
		align-items: flex-end;
		gap: 10px;
		width: 100%;
		padding: 12px 24px max(12px, env(safe-area-inset-bottom));
		background: #171818;
	}

	.composer textarea {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		max-height: 160px;
		padding: 10px 16px;
		border: 1px solid #393a37;
		border-radius: 22px;
		background: #252624;
		color: #f0efeb;
		font: inherit;
		line-height: 22px;
		overflow-x: hidden;
		overflow-y: auto;
		resize: none;
	}

	.composer textarea::placeholder {
		color: #a1a19b;
	}

	.composer button {
		display: grid;
		flex: none;
		place-items: center;
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: 50%;
		background: #c5c3bb;
		color: #1b1b19;
		cursor: pointer;
		transition: background-color 150ms ease, color 150ms ease;
	}

	.composer button:disabled {
		background: #30312f;
		color: #80817d;
		cursor: default;
	}

	.composer textarea:focus {
		outline: none;
	}

	.composer button:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.message-status,
		.composer button {
			transition: none;
		}
	}
</style>
