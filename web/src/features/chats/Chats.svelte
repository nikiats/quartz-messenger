<script lang="ts">
	import { onMount } from "svelte";
	import IconPlus from "@tabler/icons-svelte/icons/plus";
	import IconX from "@tabler/icons-svelte/icons/x";
	import { push } from "svelte-spa-router";
	import type { components } from "../../lib/api/schema";
	import { createChat, getChat, getChats, searchUsers, takePreparedChats, unreadCounts } from "./api";
	import { createId, notifyError } from "../../lib/api/client";
	import { connectionState, websocket, type IncomingMessage } from "../../lib/ws";
	import { auth } from "../auth/auth.svelte";
	import { settings } from "../../settings";

	let chats = $state<components["schemas"]["Chat"][]>([]);
	let loading = $state(true);
	let hasLoaded = $state(false);
	let reloadAfterLoading = false;
	let mounted = false;
	let error = $state("");
	let search = $state("");
	let dialog: HTMLDialogElement;
	let dialogOpen = $state(false);
	let chatType = $state<"private" | "group">("private");
	let addingUsers = $state(false);
	let groupTitle = $state("");
	let userQuery = $state("");
	let users = $state<components["schemas"]["User"][]>([]);
	let selectedUsers = $state<components["schemas"]["User"][]>([]);
	let searching = $state(false);
	let searchFailed = $state(false);
	let creating = $state(false);
	let createError = $state("");
	let clientRequestId = "";
	let filteredChats = $derived.by(() => {
		const query = search.trim().toLocaleLowerCase();
		return chats.filter((chat) => (chat.title || "Чат").toLocaleLowerCase().includes(query));
	});
	let pendingMessages: IncomingMessage[] = [];
	const timeFormat = new Intl.DateTimeFormat("ru-RU", {
		hour: "2-digit",
		minute: "2-digit",
	});

	function openDialog() {
		chatType = "private";
		addingUsers = false;
		groupTitle = "";
		userQuery = "";
		selectedUsers = [];
		createError = "";
		clientRequestId = createId();
		dialogOpen = true;
		dialog.showModal();
	}

	function selectChatType(type: "private" | "group") {
		chatType = type;
		userQuery = "";
		selectedUsers = [];
		createError = "";
	}

	function finishUserSearch() {
		addingUsers = false;
		userQuery = "";
	}

	function removeSelectedUser(userId: string) {
		selectedUsers = selectedUsers.filter((user) => user.userId !== userId);
	}

	function selectUser(user: components["schemas"]["User"]) {
		if (creating) return;
		if (chatType === "private") {
			void openChat({ type: "private", memberIds: [user.userId] });
		} else if (selectedUsers.some((item) => item.userId === user.userId)) {
			removeSelectedUser(user.userId);
		} else if (selectedUsers.length < 100) {
			selectedUsers = [...selectedUsers, user];
		}
	}

	async function submitChat(event: SubmitEvent) {
		event.preventDefault();
		if (chatType !== "group" || !groupTitle.trim()) {
			return;
		}
		await openChat({
			type: "group",
			memberIds: selectedUsers.map((user) => user.userId),
			title: groupTitle.trim(),
			clientRequestId,
		});
	}

	async function openChat(data: components["schemas"]["ChatCreate"]) {
		if (creating) return;
		creating = true;
		createError = "";
		try {
			const chat = await createChat(data);
			dialog.close();
			await push(`/chats/${chat.id}`);
		} catch {
			createError = data.type === "group" ? "Не удалось создать чат. Попробуйте снова." : "Не удалось открыть чат. Попробуйте снова.";
		} finally {
			creating = false;
		}
	}

	$effect(() => {
		const query = userQuery.trim().replace(/^@/, "");
		searchFailed = false;
		if (!dialogOpen || !query) {
			users = [];
			searching = false;
			return;
		}
		let active = true;
		searching = true;
		users = [];
		const timer = setTimeout(async () => {
			try {
				const found = await searchUsers(query);
				if (active) {
					users = found;
				}
			} catch {
				if (active) {
					searchFailed = true;
					notifyError("Не удалось найти пользователей. Попробуйте снова.");
				}
			} finally {
				if (active) {
					searching = false;
				}
			}
		}, 300);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	});

	/** Загружает чаты для отображения. */
	async function loadChats() {
		loading = true;
		error = "";
		try {
			const prepared = auth.current.status === "authenticated" ? takePreparedChats(auth.current.userId) : undefined;
			chats = await (prepared?.promise ?? getChats());
			hasLoaded = true;
			const pending = [...(prepared?.incoming ?? []), ...pendingMessages];
			pendingMessages = [];
			for (const message of pending) {
				void updateChatPreview(message);
			}
		} catch {
			error = "Не удалось загрузить чаты";
			notifyError(error);
		} finally {
			loading = false;
			if (reloadAfterLoading && mounted) {
				reloadAfterLoading = false;
				void loadChats();
			}
		}
	}

	/** Обновляет последнее сообщение и поднимает чат в списке. */
	async function updateChatPreview(message: IncomingMessage) {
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
		mounted = true;
		let disconnected = false;
		const unsubscribe = websocket.onMessage((message) => {
			if (loading) {
				pendingMessages.push(message);
			} else {
				void updateChatPreview(message);
			}
		});
		const unsubscribeConnection = connectionState.subscribe((state) => {
			if (state !== "connected") {
				disconnected = true;
			} else if (disconnected) {
				disconnected = false;
				if (loading) reloadAfterLoading = true;
				else void loadChats();
			}
		});
		void loadChats();
		return () => { mounted = false; unsubscribe(); unsubscribeConnection(); };
	});
</script>

<section class="chats">
	<header class="chat-toolbar">
		<button class="compose" type="button" aria-label="Написать" onclick={openDialog}>
			<IconPlus size={24} stroke={1.8} />
		</button>
		<label class="search">
			<input type="search" aria-label="Поиск чатов" placeholder="Поиск чатов" bind:value={search} onblur={() => { search = ""; }} />
		</label>
	</header>
	{#if loading && !hasLoaded}
		{#if !settings.disableSkeletons}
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
		{/if}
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

<dialog bind:this={dialog} onclose={() => { dialogOpen = false; }} oncancel={(event) => { if (creating || addingUsers) event.preventDefault(); if (addingUsers) finishUserSearch(); }} aria-labelledby="create-chat-title">
	<form class="create-chat" onsubmit={submitChat}>
		<header class="dialog-header">
			<h2 id="create-chat-title">{addingUsers ? "Добавить участников" : "Новый чат"}</h2>
			<button class="close-dialog" type="button" aria-label="Закрыть" disabled={creating} onclick={() => dialog.close()}>
				<IconX size={20} />
			</button>
		</header>
		{#if !addingUsers}
			<div class="chat-types" aria-label="Тип чата">
				<button type="button" class:active={chatType === "private"} aria-pressed={chatType === "private"} disabled={creating} onclick={() => selectChatType("private")}>Личный</button>
				<button type="button" class:active={chatType === "group"} aria-pressed={chatType === "group"} disabled={creating} onclick={() => selectChatType("group")}>Групповой</button>
			</div>
		{/if}
		{#if chatType === "group" && !addingUsers}
			<input class="dialog-input" type="text" aria-label="Название группы" placeholder="Название группы" maxlength="100" bind:value={groupTitle} />
			<div class="group-members">
				<span class="members-label">Участники</span>
				{#each selectedUsers as user (user.userId)}
					<div class="member-row">
						<span class="user-avatar" aria-hidden="true"></span>
						<span class="user-info"><strong>{user.visibleName || user.username || "Пользователь"}</strong>{#if user.username}<small>@{user.username}</small>{/if}</span>
						<button type="button" class="remove-member" onclick={() => removeSelectedUser(user.userId)} aria-label={`Убрать ${user.visibleName || user.username}`}><IconX size={16} /></button>
					</div>
				{/each}
				<button class="add-member" type="button" onclick={() => { addingUsers = true; }}><IconPlus size={20} /> Добавить участника</button>
			</div>
		{:else}
		<input class="dialog-input" type="search" aria-label="Поиск пользователей" placeholder="Поиск по имени пользователя" disabled={creating} bind:value={userQuery} />
		{#if selectedUsers.length}
			<div class="selected-users" aria-label="Выбранные участники">
				{#each selectedUsers as user (user.userId)}
					<button type="button" onclick={() => removeSelectedUser(user.userId)} aria-label={`Убрать ${user.visibleName || user.username}`}>
						{user.visibleName || user.username} <IconX size={15} />
					</button>
				{/each}
			</div>
		{/if}
		{#if searching}
			<div class="search-status" role="status" aria-label="Поиск пользователей"><span class="loading-dots" aria-hidden="true"><span></span><span></span><span></span></span></div>
		{:else if userQuery.trim() && !searchFailed && users.length === 0}
			<p class="search-status">Пользователи не найдены</p>
		{:else if users.length}
			<div class="user-results">
				{#each users as user (user.userId)}
					{@const selected = selectedUsers.some((item) => item.userId === user.userId)}
					<button type="button" class:selected={chatType === "group" && selected} aria-pressed={chatType === "group" ? selected : undefined} disabled={creating} onclick={() => selectUser(user)}>
						<span class="user-avatar" aria-hidden="true"></span>
						<span class="user-info"><strong>{user.visibleName || user.username || "Пользователь"}</strong>{#if user.username}<small>@{user.username}</small>{/if}</span>
						{#if chatType === "group"}<span class="user-select" aria-hidden="true">{selected ? "✓" : "+"}</span>{/if}
					</button>
				{/each}
			</div>
		{/if}
		{/if}
		{#if createError}<p role="alert">{createError}</p>{/if}
		{#if creating && chatType === "private"}<p class="search-status" role="status">Открываем чат...</p>{/if}
		{#if addingUsers}
			<button class="button create-button" type="button" onclick={finishUserSearch}>Готово</button>
		{:else if chatType === "group"}
			<button class="button create-button" type="submit" disabled={creating || !groupTitle.trim()}>Создать чат</button>
		{/if}
	</form>
</dialog>

<style>
	dialog {
		--dialog-top: max(16px, calc(50vh - 160px));
		--dialog-top: max(16px, calc(50dvh - 160px));
		position: fixed;
		top: var(--dialog-top);
		right: 0;
		bottom: auto;
		left: 0;
		width: min(calc(100% - 32px), 390px);
		max-height: calc(100vh - var(--dialog-top) - 16px);
		max-height: calc(100dvh - var(--dialog-top) - 16px);
		margin: 0 auto;
		padding: 0;
		border: 0;
		border-radius: 24px;
		background: #252624;
		color: #f0efeb;
	}

	dialog::backdrop {
		background: #000a;
	}

	.create-chat {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 24px;
	}

	.dialog-header,
	.chat-types,
	.dialog-input,
	.create-button {
		flex: none;
	}

	.dialog-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.dialog-header h2 {
		font-size: 20px;
		font-weight: 600;
	}

	.close-dialog {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border: 0;
		border-radius: 50%;
		background: #393a37;
		color: #f0efeb;
		cursor: pointer;
	}

	.chat-types {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4px;
		padding: 4px;
		border-radius: 18px;
		background: #171818;
	}

	.chat-types button {
		min-height: 38px;
		border: 0;
		border-radius: 14px;
		background: transparent;
		color: #a1a19b;
		font: inherit;
		cursor: pointer;
	}

	.chat-types button.active {
		background: #41423e;
		color: #f0efeb;
	}

	.dialog-input {
		width: 100%;
		min-width: 0;
		min-height: 44px;
		padding: 10px 16px;
		border: 1px solid #393a37;
		border-radius: 22px;
		background: #171818;
		color: #f0efeb;
		font: inherit;
	}

	.dialog-input::placeholder {
		color: #a1a19b;
	}

	.group-members {
		display: grid;
		gap: 8px;
		max-height: 230px;
		overflow-y: auto;
	}

	.members-label {
		color: #a1a19b;
		font-size: 13px;
	}

	.member-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 6px 4px;
	}

	.remove-member,
	.add-member {
		display: flex;
		align-items: center;
		gap: 10px;
		border: 0;
		background: transparent;
		color: #d1cfc7;
		font: inherit;
		cursor: pointer;
	}

	.remove-member {
		justify-content: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: #393a37;
	}

	.add-member {
		min-height: 42px;
		padding: 0 4px;
	}

	.selected-users {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.selected-users button {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 7px 10px;
		border: 0;
		border-radius: 16px;
		background: #41423e;
		color: #f0efeb;
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}

	.search-status {
		color: #a1a19b;
		font-size: 13px;
		text-align: center;
	}

	.user-results {
		display: grid;
		max-height: 220px;
		overflow-y: auto;
	}

	.user-results button {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		padding: 10px 4px;
		border: 0;
		background: transparent;
		color: #f0efeb;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.user-avatar {
		flex: none;
		width: 42px;
		height: 42px;
		border-radius: 50%;
		background: #41423e;
	}

	.user-info {
		display: grid;
		flex: 1;
		gap: 4px;
		min-width: 0;
	}

	.user-info strong {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.user-info small {
		color: #a1a19b;
		font-size: 12px;
	}

	.user-select {
		display: grid;
		flex: none;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: #393a37;
		color: #d1cfc7;
	}

	.user-results button.selected .user-select {
		background: #c5c3bb;
		color: #1b1b19;
	}

	.create-button {
		width: 100%;
	}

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
		background: #c5c3bb;
		color: #1b1b19;
		cursor: pointer;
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
