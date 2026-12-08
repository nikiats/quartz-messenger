<script lang="ts">
	import { onMount } from "svelte";
	import IconPlus from "@tabler/icons-svelte/icons/plus";
	import type { components } from "../../lib/api/schema";
	import { getChat, getChats, unreadCounts } from "./api";
	import { notifyError } from "../../lib/api/client";
	import { websocket, type IncomingMessage } from "../../lib/ws";

	let chats = $state<components["schemas"]["Chat"][]>([]);
	let loading = $state(true);
	let error = $state("");
	let search = $state("");
	let filteredChats = $derived.by(() => {
		const query = search.trim().toLocaleLowerCase();
		return chats.filter((chat) => (chat.title || "Чат").toLocaleLowerCase().includes(query));
	});
	let pendingMessages: IncomingMessage[] = [];
	const timeFormat = new Intl.DateTimeFormat("ru-RU", {
		hour: "2-digit",
		minute: "2-digit",
	});

	/** Загружает чаты для отображения. */
	async function loadChats() {
		loading = true;
		error = "";
		try {
			chats = await getChats();
			const pending = pendingMessages;
			pendingMessages = [];
			for (const message of pending) {
				void updateChat(message);
			}
		} catch {
			error = "Не удалось загрузить чаты";
			notifyError(error);
		} finally {
			loading = false;
		}
	}

	/** Обновляет последнее сообщение и поднимает чат в списке. */
	async function updateChat(message: IncomingMessage) {
		let chat = chats.find((item) => item.id === message.chatId);
		if (!chat) {
			try {
				chat = await getChat(message.chatId);
			} catch {
				notifyError("Не удалось обновить список чатов.");
				return;
			}
		}

		const current = chats.find((item) => item.id === message.chatId) ?? chat;
		if (current.lastMessage && BigInt(current.lastMessage.id) >= BigInt(message.messageId)) {
			if (!chats.some((item) => item.id === current.id)) {
				chats = [current, ...chats];
			}
			return;
		}
		const updated = {
			...current,
			lastMessage: {
				id: message.messageId,
				senderId: message.senderId,
				preview: message.content.text,
				sentAt: message.sentAt,
			},
		};
		chats = [updated, ...chats.filter((item) => item.id !== updated.id)];
	}

	onMount(() => {
		const unsubscribe = websocket.onMessage((message) => {
			if (loading) {
				pendingMessages.push(message);
			} else {
				void updateChat(message);
			}
		});
		void loadChats();
		return unsubscribe;
	});
</script>

<section class="chats">
	<header class="chat-toolbar">
		<button class="compose" type="button" aria-label="Написать" title="Создание чата пока недоступно" disabled>
			<IconPlus size={24} stroke={1.8} />
		</button>
		<label class="search">
			<input type="search" aria-label="Поиск чатов" placeholder="Поиск чатов" bind:value={search} onblur={() => { search = ""; }} />
		</label>
	</header>
	{#if loading}
		<div role="status" aria-label="Загружаем чаты">
			<ul aria-hidden="true">
				{#each [1, 2, 3, 4, 5, 6] as placeholder}
					<li>
						<div class="placeholder-row">
							<div class="skeleton placeholder-avatar"></div>
							<div class="placeholder-content">
								<div class="skeleton placeholder-title"></div>
								<div class="skeleton placeholder-preview"></div>
							</div>
							<div class="skeleton placeholder-time"></div>
						</div>
					</li>
				{/each}
			</ul>
		</div>
	{:else if error}
		<button class="button" onclick={loadChats}>Повторить</button>
	{:else if chats.length === 0}
		<p>Пока нет чатов</p>
	{:else if filteredChats.length === 0}
		<p>Чаты не найдены</p>
	{:else}
		<ul>
			{#each filteredChats as chat (chat.id)}
				<li>
					<a href={`#/chats/${chat.id}`} onmousedown={(event) => { if (search) event.preventDefault(); }}>
					<div class="avatar" aria-hidden="true"></div>
					<div class="chat-content">
						<strong>{chat.title || "Чат"}</strong>
						{#if chat.lastMessage}
							<p>{chat.lastMessage.preview}</p>
						{/if}
					</div>
					<div class="chat-info">
						{#if chat.lastMessage}
							<time datetime={chat.lastMessage.sentAt}>
								{timeFormat.format(new Date(chat.lastMessage.sentAt))}
							</time>
						{/if}
						{#if $unreadCounts[chat.id]}
							<span class="unread" aria-label={`Непрочитанных сообщений: ${$unreadCounts[chat.id]}`}>
								{$unreadCounts[chat.id]}
							</span>
						{/if}
					</div>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.chats {
		width: 100%;
		padding: 32px 0 calc(100px + env(safe-area-inset-bottom));
	}

	.chat-toolbar {
		display: flex;
		align-items: center;
		gap: 12px;
		margin-bottom: 24px;
		padding: 0 24px;
	}

	.compose {
		display: grid;
		flex: none;
		place-items: center;
		width: 64px;
		height: 44px;
		border: 0;
		border-radius: 22px;
		background: #30312f;
		color: #80817d;
	}

	.search {
		display: flex;
		flex: 1;
		align-items: center;
		min-width: 0;
		min-height: 44px;
		padding: 0 16px;
		border: 1px solid #393a37;
		border-radius: 22px;
		background: #252624;
		color: #a1a19b;
	}

	.search input {
		width: 100%;
		min-width: 0;
		min-height: 42px;
		padding: 0;
		border: 0;
		outline: none;
		background: transparent;
		color: #f0efeb;
		font: inherit;
	}

	.search input::placeholder {
		color: #a1a19b;
	}

	.chats > p,
	.chats > .button {
		margin-left: 24px;
	}

	.chats > .button {
		margin-top: 16px;
	}

	.chats ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.chats li {
		position: relative;
	}

	.chats li a {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 80px;
		padding: 10px 24px;
		color: inherit;
		text-decoration: none;
	}

	.placeholder-row {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 80px;
		padding: 10px 24px;
	}

	.placeholder-avatar {
		flex: none;
		width: 54px;
		height: 54px;
		border-radius: 50%;
	}

	.placeholder-content {
		display: grid;
		flex: 1;
		gap: 9px;
		min-width: 0;
	}

	.placeholder-title {
		width: 45%;
		height: 15px;
	}

	.placeholder-preview {
		width: 80%;
		height: 13px;
	}

	.placeholder-time {
		align-self: flex-start;
		width: 30px;
		height: 11px;
		margin-top: 17px;
	}

	.chats li a:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: -2px;
	}

	.chats li + li::before {
		position: absolute;
		top: 0;
		right: 0;
		left: 0;
		height: 1px;
		background: #30312f;
		content: "";
	}

	.avatar {
		flex: none;
		width: 54px;
		height: 54px;
		border: 1px solid #4d4e49;
		border-radius: 50%;
		background: #30312e;
	}

	.chat-content {
		flex: 1;
		min-width: 0;
		padding: 12px 0;
	}

	.chat-content strong {
		display: block;
		overflow: hidden;
		font-size: 16px;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chat-info {
		display: flex;
		flex: none;
		flex-direction: column;
		align-items: flex-end;
		justify-content: center;
		gap: 8px;
	}

	.chats time {
		color: #969791;
		font-size: 12px;
	}

	.unread {
		display: grid;
		place-items: center;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 10px;
		background: #c5c3bb;
		color: #1b1b19;
		font-size: 12px;
		font-weight: 700;
	}

	.chats li p {
		overflow: hidden;
		margin-top: 6px;
		color: #a1a19b;
		font-size: 14px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
