<script lang="ts">
	import { onMount } from "svelte";
	import type { components } from "../../lib/api/schema";
	import { getChats } from "./api";

	let chats = $state<components["schemas"]["Chat"][]>([]);
	let loading = $state(true);
	let error = $state("");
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
		} catch {
			error = "Не удалось загрузить чаты";
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadChats();
	});
</script>

<section class="chats">
	<h1>Чаты</h1>
	{#if loading}
		<p>Загружаем чаты...</p>
	{:else if error}
		<p role="alert">{error}</p>
		<button class="button" onclick={loadChats}>Повторить</button>
	{:else if chats.length === 0}
		<p>Пока нет чатов</p>
	{:else}
		<ul>
			{#each chats as chat (chat.id)}
				<li>
					<div class="avatar" aria-hidden="true"></div>
					<div class="chat-content">
						<strong>{chat.title || "Чат"}</strong>
						{#if chat.lastMessage}
							<p>{chat.lastMessage.preview}</p>
						{/if}
					</div>
					{#if chat.lastMessage}
						<time datetime={chat.lastMessage.sentAt}>
							{timeFormat.format(new Date(chat.lastMessage.sentAt))}
						</time>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.chats {
		width: 100%;
		padding: 16px 0 72px;
	}

	.chats h1 {
		margin-bottom: 16px;
		padding: 0 16px;
	}

	.chats > p,
	.chats > .button {
		margin-left: 16px;
	}

	.chats ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.chats li {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 16px;
		border-bottom: 1px solid #ddd;
	}

	.avatar {
		flex: none;
		width: 48px;
		height: 48px;
		border: 1px solid #161616;
		border-radius: 50%;
	}

	.chat-content {
		flex: 1;
		min-width: 0;
	}

	.chats time {
		align-self: start;
		color: #777;
		font-size: 14px;
	}

	.chats li p {
		margin-top: 4px;
		color: #777;
	}
</style>
