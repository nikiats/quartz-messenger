<script lang="ts">
	import { tick, untrack } from "svelte";
	import IconChevronLeft from "@tabler/icons-svelte/icons/chevron-left";
	import type { components } from "../../lib/api/schema";
	import { auth } from "../auth/auth.svelte";
	import { notifyError } from "../../lib/api/client";
	import { settings } from "../../settings";
	import { getChat, getMessages } from "./api";

	let { params }: { params: { id: string } } = $props();
	let chat = $state<components["schemas"]["Chat"] | null>(null);
	let messages = $state<components["schemas"]["Message"][]>([]);
	let hasMore = $state(false);
	let loading = $state(false);
	let failed = $state(false);
	let loadMoreFailed = $state(false);
	let messageList: HTMLDivElement;
	let requestId = 0;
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
			const page = data.lastMessage
				? await getMessages(id, (BigInt(data.lastMessage.id) + 1n).toString())
				: { messages: [], hasMore: false };
			if (currentRequest !== requestId) {
				return;
			}
			chat = data;
			messages = page.messages.reverse();
			hasMore = page.hasMore;
			await tick();
			messageList.scrollTop = messageList.scrollHeight;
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

	$effect(() => {
		const id = params.id;
		const currentRequest = ++requestId;
		chat = null;
		messages = [];
		hasMore = false;
		failed = false;
		loadMoreFailed = false;
		if (untrack(() => auth.current.status) === "authenticated") {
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
			<strong>{chat?.title || "Чат"}</strong>
		</header>
		<div class="messages" bind:this={messageList} onscroll={checkLoadMore}>
			{#if auth.current.status === "anonymous"}
				<a class="button" href="#/login">Войти</a>
			{:else if loading && !chat}
				<div class="empty" role="status" aria-label="Загружаем чат">
					<span class="loading-dots" aria-hidden="true"><span></span><span></span><span></span></span>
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
							<span>Начало переписки</span>
						{/if}
					</div>
				{/if}
				{#if messages.length === 0}
					<p class="empty">Пока нет сообщений</p>
				{/if}
				{#each messages as message (message.id)}
					<div class="message" class:own={auth.current.status === "authenticated" && message.senderId === auth.current.userId}>
						<p>{message.content.text}</p>
						<time datetime={message.sentAt}>{timeFormat.format(new Date(message.sentAt))}</time>
					</div>
				{/each}
			{/if}
		</div>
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
	}

	.history-status {
		display: grid;
		flex: none;
		place-items: center;
		min-height: 32px;
		color: #a1a19b;
		font-size: 12px;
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

	.message time {
		display: block;
		margin-top: 4px;
		color: #d1cfc7;
		font-size: 11px;
		text-align: right;
	}
</style>
