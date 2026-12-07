<script lang="ts">
	import { onMount } from "svelte";
	import type { components } from "../../lib/api/schema";
	import { getChats } from "./api";
	import { notifyError } from "../../lib/api/client";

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
			notifyError(error);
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
	{:else}
		<ul>
			{#each chats as chat (chat.id)}
				<li>
					<a href={`#/chats/${chat.id}`}>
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

	.chats h1 {
		margin-bottom: 24px;
		padding: 0 24px;
		font-size: 30px;
		font-weight: 700;
		letter-spacing: -0.035em;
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

	.chats time {
		align-self: flex-start;
		padding-top: 17px;
		color: #969791;
		font-size: 12px;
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
