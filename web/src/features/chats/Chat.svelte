<script lang="ts">
	import { onMount, tick, untrack } from "svelte";
	import IconChevronLeft from "@tabler/icons-svelte/icons/chevron-left";
	import IconArrowUp from "@tabler/icons-svelte/icons/arrow-up";
	import IconUser from "@tabler/icons-svelte/icons/user";
	import IconUsers from "@tabler/icons-svelte/icons/users";
	import IconPlus from "@tabler/icons-svelte/icons/plus";
	import IconSearch from "@tabler/icons-svelte/icons/search";
	import IconX from "@tabler/icons-svelte/icons/x";
	import { push } from "svelte-spa-router";
	import type { components } from "../../lib/api/schema";
	import { auth } from "../auth/auth.svelte";
	import { createId, notifyError } from "../../lib/api/client";
	import { settings } from "../../settings";
	import { connectionState, websocket, type IncomingMessage } from "../../lib/ws";
	import { addMember, deleteChat, getChat, getFirstUnreadMessage, getInitialChat, getMembers, getMessages, getMessagesAfter, getUser, markChatRead, removeMember, searchUsers, takePreparedChat } from "./api";

	type ChatMessage = components["schemas"]["Message"] & {
		localId?: string;
		sending?: boolean;
		failed?: boolean;
	};
	type Member = components["schemas"]["Member"] & { user: components["schemas"]["User"] };

	let { params }: { params: { id: string } } = $props();
	let chat = $state<components["schemas"]["Chat"] | null>(null);
	let messages = $state<ChatMessage[]>([]);
	let messageText = $state("");
	let hasMore = $state(false);
	let hasNewer = $state(false);
	let loading = $state(false);
	let failed = $state(false);
	let loadMoreFailed = $state(false);
	let loadNewerFailed = $state(false);
	let messageList: HTMLDivElement;
	let messageInput = $state<HTMLTextAreaElement>();
	let requestId = 0;
	let pendingMessages: IncomingMessage[] = [];
	let deferredIncoming: IncomingMessage[] = [];
	let deferredLocal: ChatMessage[] = [];
	let switchingHistory = false;
	let senderNames = $state<Record<string, string>>({});
	let loadingSenderIds = new Set<string>();
	let failedSenderIds = new Set<string>();
	let latestMessageId = "0";
	let syncAfterId: string | undefined;
	let syncGeneration = 0;
	let syncing = false;
	let syncError = $state(false);
	let initialHistoryLoaded = false;
	let disconnectedDuringLoad = false;
	let connected = false;
	let searchDialog: HTMLDialogElement;
	let searchOpen = $state(false);
	let messageQuery = $state("");
	let searchResults = $state<components["schemas"]["Message"][]>([]);
	let searchLoading = $state(false);
	let searchMoreLoading = $state(false);
	let searchHasMore = $state(false);
	let messageSearchError = $state("");
	let searchJumping = $state(false);
	let searchVersion = 0;
	let searchAttempt = $state(0);
	let focusedMessageId = $state<string | null>(null);
	let unreadMessageId = $state<string | null>(null);
	let firstUnreadId: string | undefined;
	let lastReadId: string | null = null;
	let readStorageKey = "";
	let restoringPosition = false;
	let view = $state<"chat" | "profile" | "member" | "add">("chat");
	let members = $state<Member[]>([]);
	let profileLoading = $state(false);
	let profileFailed = $state(false);
	let selectedMember = $state<Member | null>(null);
	let userQuery = $state("");
	let foundUsers = $state<components["schemas"]["User"][]>([]);
	let searching = $state(false);
	let searchFailed = $state(false);
	let busy = $state(false);
	let confirmation = $state<"delete" | "leave" | "remove" | null>(null);
	let confirmationError = $state("");
	let confirmDialog: HTMLDialogElement;
	let profileRequest = 0;
	let userId = $derived(auth.current.status === "authenticated" ? auth.current.userId : "");
	let isAdmin = $derived(members.some((member) => member.userId === userId && member.role === "admin"));
	let orderedMembers = $derived([...members].sort((a, b) => Number(b.userId === userId) - Number(a.userId === userId)));
	let otherMember = $derived(members.find((member) => member.userId !== userId));
	const timeFormat = new Intl.DateTimeFormat("ru-RU", {
		hour: "2-digit",
		minute: "2-digit",
	});
	const searchTimeFormat = new Intl.DateTimeFormat("ru-RU", {
		day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
	});

	function openMessageSearch() {
		messageQuery = "";
		searchOpen = true;
		searchDialog.showModal();
		searchDialog.querySelector("input")?.focus();
	}

	$effect(() => {
		if (chat?.type !== "group") return;
		const ids = new Set(messages.filter((message) => message.senderId !== userId).map((message) => message.senderId));
		untrack(() => {
			for (const id of ids) void loadSender(id);
		});
	});

	async function loadSender(id: string) {
		if (id in senderNames || loadingSenderIds.has(id)) return;
		const current = requestId;
		loadingSenderIds.add(id);
		try {
			const user = await getUser(id);
			if (current === requestId) senderNames[id] = user.visibleName || user.username || "Пользователь";
		} catch {
			if (current === requestId) {
				failedSenderIds.add(id);
				senderNames[id] = "Пользователь";
			}
		} finally {
			if (current === requestId) loadingSenderIds.delete(id);
		}
	}

	function updateLatestMessageId(id: string) {
		if (BigInt(id) > BigInt(latestMessageId)) latestMessageId = id;
	}

	async function syncMissedMessages() {
		if (!chat || !initialHistoryLoaded || !connected || syncing || syncAfterId === undefined) return;
		const currentRequest = requestId;
		const currentGeneration = syncGeneration;
		const chatId = chat.id;
		let cursor = syncAfterId;
		syncing = true;
		syncError = false;
		try {
			const refreshedChat = await getChat(chatId);
			if (currentRequest !== requestId || currentGeneration !== syncGeneration || !connected) return;
			chat = refreshedChat;
			while (true) {
				const page = await getMessagesAfter(chatId, cursor);
				if (currentRequest !== requestId || currentGeneration !== syncGeneration || !connected) return;
				for (const message of page.messages) {
					deferredIncoming.push({
						chatId: message.chatId,
						messageId: message.id,
						senderId: message.senderId,
						content: message.content,
						sentAt: message.sentAt,
					});
					updateLatestMessageId(message.id);
				}
				if (!page.hasMore || !page.messages.length) break;
				cursor = page.messages[page.messages.length - 1].id;
			}
			syncAfterId = undefined;
		} catch {
			if (currentRequest === requestId && currentGeneration === syncGeneration) syncError = true;
		} finally {
			if (currentRequest === requestId) {
				const atBottom = !hasNewer && !switchingHistory && !restoringPosition && messageList.scrollHeight - messageList.scrollTop - messageList.clientHeight < 80;
				syncing = false;
				flushDeferredMessages();
				if (atBottom) void tick().then(() => {
					if (currentRequest === requestId) {
						messageList.scrollTop = messageList.scrollHeight;
						saveLastRead();
					}
				});
				if (currentGeneration !== syncGeneration && connected) void syncMissedMessages();
			}
		}
	}

	$effect(() => {
		const id = params.id;
		const query = messageQuery.trim();
		searchAttempt;
		const version = ++searchVersion;
		messageSearchError = "";
		searchResults = [];
		searchHasMore = false;
		searchMoreLoading = false;
		if (!searchOpen || !query) {
			searchLoading = false;
			return;
		}
		searchLoading = true;
		const timer = setTimeout(async () => {
			try {
				const page = await getMessages(id, "9223372036854775807", query);
				if (version !== searchVersion) return;
				searchResults = page.messages;
				searchHasMore = page.hasMore && page.messages.length > 0;
			} catch {
				if (version === searchVersion) messageSearchError = "Не удалось найти сообщения. Попробуйте снова.";
			} finally {
				if (version === searchVersion) searchLoading = false;
			}
		}, 300);
		return () => { clearTimeout(timer); searchVersion++; };
	});

	async function loadMoreResults() {
		if (!searchHasMore || searchMoreLoading || !searchResults.length) return;
		const version = searchVersion;
		searchMoreLoading = true;
		messageSearchError = "";
		try {
			const page = await getMessages(params.id, searchResults[searchResults.length - 1].id, messageQuery.trim());
			if (version !== searchVersion) return;
			searchResults = [...searchResults, ...page.messages];
			searchHasMore = page.hasMore && page.messages.length > 0;
		} catch {
			if (version === searchVersion) messageSearchError = "Не удалось загрузить результаты. Попробуйте снова.";
		} finally {
			if (version === searchVersion) searchMoreLoading = false;
		}
	}

	async function showSearchResult(message: components["schemas"]["Message"]) {
		if (!chat || loading || searchJumping || messages.some((item) => item.sending)) return;
		const current = requestId;
		searchJumping = true;
		loading = true;
		switchingHistory = true;
		messageSearchError = "";
		try {
			const [older, newer] = await Promise.all([
				getMessages(chat.id, (BigInt(message.id) + 1n).toString()),
				getMessagesAfter(chat.id, message.id),
			]);
			if (current !== requestId) return;
			if (!older.messages.some((item) => item.id === message.id)) throw new Error("message not found");
			restoringPosition = true;
			deferredLocal.push(...messages.filter((item) => item.failed));
			messages = [...older.messages.reverse(), ...newer.messages];
			hasMore = older.hasMore;
			hasNewer = newer.hasMore;
			loadMoreFailed = false;
			loadNewerFailed = false;
			focusedMessageId = message.id;
			searchDialog.close();
			await tick();
			if (current !== requestId) return;
			const target = Array.from(messageList.querySelectorAll<HTMLElement>("[data-message-id]"))
				.find((item) => item.dataset.messageId === message.id);
			if (target) messageList.scrollTop = target.offsetTop - messageList.offsetTop - (messageList.clientHeight - target.offsetHeight) / 2;
			setTimeout(() => { if (focusedMessageId === message.id) focusedMessageId = null; }, 2500);
		} catch {
			if (current === requestId) messageSearchError = "Не удалось открыть сообщение. Попробуйте снова.";
		} finally {
			if (current === requestId) {
				switchingHistory = false;
				loading = false;
				flushDeferredMessages();
				restoringPosition = false;
				checkHistoryPagination();
			}
			searchJumping = false;
		}
	}

	async function loadProfile() {
		if (!chat) return;
		const current = ++profileRequest;
		const id = chat.id;
		profileLoading = true;
		profileFailed = false;
		try {
			const list = await getMembers(id);
			const profiles = await Promise.allSettled(list.map((member) => getUser(member.userId)));
			if (current !== profileRequest) return;
			members = list.map((member, index) => ({
				...member,
				user: profiles[index].status === "fulfilled" ? profiles[index].value : { userId: member.userId },
			}));
		} catch {
			if (current === profileRequest) {
				profileFailed = true;
				notifyError("Не удалось загрузить информацию о чате.");
			}
		} finally {
			if (current === profileRequest) profileLoading = false;
		}
	}

	async function openProfile() {
		if (!chat || profileLoading) return;
		const current = requestId;
		members = [];
		if (!settings.disableSkeletons) view = "profile";
		await loadProfile();
		if (settings.disableSkeletons && current === requestId && !profileFailed) view = "profile";
	}

	function closeProfile() {
		profileRequest++;
		view = "chat";
	}

	function returnFromProfile() {
		if (view === "profile") {
			closeProfile();
		} else {
			view = "profile";
			userQuery = "";
		}
	}

	function askConfirmation(action: "delete" | "leave" | "remove") {
		confirmation = action;
		confirmationError = "";
		confirmDialog.showModal();
	}

	async function confirmAction() {
		if (!chat || !confirmation || busy) return;
		const action = confirmation;
		const id = chat.id;
		const memberId = selectedMember?.userId;
		busy = true;
		confirmationError = "";
		try {
			if (action === "delete") await deleteChat(id);
			else if (action === "leave") await removeMember(id, userId);
			else if (memberId) await removeMember(id, memberId);
			else return;
			confirmDialog.close();
			if (action === "remove") {
				view = "profile";
				selectedMember = null;
				await loadProfile();
			} else {
				markChatRead(id);
				await push("/");
			}
		} catch {
			confirmationError = "Не удалось выполнить действие. Попробуйте снова.";
		} finally {
			busy = false;
		}
	}

	async function selectUser(user: components["schemas"]["User"]) {
		if (!chat || busy) return;
		busy = true;
		try {
			await addMember(chat.id, user.userId);
			view = "profile";
			userQuery = "";
			await loadProfile();
		} catch {
			notifyError("Не удалось добавить участника. Обновите список и попробуйте снова.");
		} finally {
			busy = false;
		}
	}

	$effect(() => {
		const query = userQuery.trim().replace(/^@/, "");
		searchFailed = false;
		if (view !== "add" || !query) {
			foundUsers = [];
			searching = false;
			return;
		}
		let active = true;
		searching = true;
		foundUsers = [];
		const timer = setTimeout(async () => {
			try {
				const users = await searchUsers(query);
				if (active) foundUsers = users;
			} catch {
				if (active) searchFailed = true;
			} finally {
				if (active) searching = false;
			}
		}, 300);
		return () => { active = false; clearTimeout(timer); };
	});

	/** Загружает чат и последнюю страницу сообщений. */
	async function loadChat(id: string, currentRequest: number) {
		loading = true;
		failed = false;
		try {
			const currentUser = untrack(() => auth.current);
			const prepared = currentUser.status === "authenticated" ? takePreparedChat(id, currentUser.userId) : undefined;
			const { data, page, messages: loadedMessages } = await (prepared?.promise ?? getInitialChat(id, lastReadId, firstUnreadId, () => currentRequest === requestId));
			if (currentRequest !== requestId) {
				return;
			}
			chat = data;
			latestMessageId = data.lastMessage?.id ?? "0";
			messages = loadedMessages.reverse();
			for (const incoming of [...(prepared?.incoming ?? []), ...pendingMessages]) {
				handleIncomingMessage(incoming);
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
			initialHistoryLoaded = true;
			if (disconnectedDuringLoad) syncAfterId = data.lastMessage?.id ?? "0";
			if (connected) void syncMissedMessages();
		} catch {
			if (currentRequest === requestId) {
				failed = true;
				notifyError("Не удалось загрузить чат. Попробуйте снова.");
			}
		} finally {
			if (currentRequest === requestId) {
				loading = false;
				checkHistoryPagination();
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
		checkHistoryPagination();
	}

	/** Добавляет входящее сообщение в открытый чат. */
	function handleIncomingMessage(incoming: IncomingMessage) {
		updateLatestMessageId(incoming.messageId);
		if (hasNewer || switchingHistory || syncing) {
			deferredIncoming.push(incoming);
			return;
		}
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

	function flushDeferredMessages() {
		if (hasNewer || switchingHistory || syncing) return;
		const knownMessageIds = new Set(messages.map((message) => message.id));
		const newMessages: ChatMessage[] = [];
		for (const message of deferredIncoming) {
			if (knownMessageIds.has(message.messageId)) continue;
			knownMessageIds.add(message.messageId);
			newMessages.push({
				id: message.messageId,
				chatId: message.chatId,
				senderId: message.senderId,
				content: message.content,
				sentAt: message.sentAt,
			});
		}
		deferredIncoming = [];
		if (newMessages.length) {
			const localMessages = messages.filter((message) => message.sending || message.failed);
			messages = [...messages.filter((message) => !message.sending && !message.failed), ...newMessages]
				.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0)
				.concat(localMessages);
		}
		if (deferredLocal.length) {
			messages = [...messages, ...deferredLocal];
			deferredLocal = [];
		}
	}

	onMount(() => {
		const unsubscribe = websocket.onMessage((incoming) => {
			if (incoming.chatId !== params.id) {
				return;
			}
			if (!chat) {
				pendingMessages.push(incoming);
				return;
			}
			handleIncomingMessage(incoming);
		});
		const unsubscribeConnection = connectionState.subscribe((state) => {
			if (state === "connected") {
				connected = true;
				for (const id of failedSenderIds) {
					delete senderNames[id];
					void loadSender(id);
				}
				failedSenderIds.clear();
				if (initialHistoryLoaded && syncAfterId !== undefined) void syncMissedMessages();
			} else {
				if (connected) {
					syncGeneration++;
					if (initialHistoryLoaded && syncAfterId === undefined) syncAfterId = latestMessageId;
				}
				connected = false;
				if (!initialHistoryLoaded) disconnectedDuringLoad = true;
			}
		});
		return () => { unsubscribe(); unsubscribeConnection(); };
	});

	function checkHistoryPagination() {
		if (loading || !messageList) {
			return;
		}
		const bounds = messageList.getBoundingClientRect();
		const elements = Array.from(messageList.querySelectorAll('.message'));
		const above = elements.filter((message) => message.getBoundingClientRect().bottom <= bounds.top).length;
		const below = elements.filter((message) => message.getBoundingClientRect().top >= bounds.bottom).length;
		if (hasMore && !loadMoreFailed && above <= settings.messagesPreloadThreshold) {
			void loadOlderMessages();
		} else if (hasNewer && !loadNewerFailed && below <= settings.messagesPreloadThreshold) {
			void loadNewerMessages();
		}
	}

	/** Загружает более старые сообщения. */
	async function loadOlderMessages() {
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
				checkHistoryPagination();
			}
		}
	}

	async function loadNewerMessages() {
		if (loading || !hasNewer || !chat || !messages.length) return;
		loading = true;
		loadNewerFailed = false;
		const current = requestId;
		try {
			const page = await getMessagesAfter(chat.id, messages[messages.length - 1].id);
			if (current !== requestId) return;
			for (const message of page.messages) updateLatestMessageId(message.id);
			messages = [...messages, ...page.messages];
			hasNewer = page.hasMore && page.messages.length > 0;
			flushDeferredMessages();
			await tick();
		} catch {
			if (current === requestId) {
				loadNewerFailed = true;
				notifyError("Не удалось загрузить сообщения. Попробуйте снова.");
			}
		} finally {
			if (current === requestId) {
				loading = false;
				checkHistoryPagination();
			}
		}
	}

	async function loadLatestMessages() {
		if (!chat || loading) return false;
		const current = requestId;
		loading = true;
		switchingHistory = true;
		try {
			const latestChat = await getChat(chat.id);
			const page = latestChat.lastMessage
				? await getMessages(chat.id, (BigInt(latestChat.lastMessage.id) + 1n).toString())
				: { messages: [], hasMore: false };
			if (current !== requestId) return false;
			deferredLocal.push(...messages.filter((message) => message.failed || message.sending));
			messages = page.messages.reverse();
			if (latestChat.lastMessage) updateLatestMessageId(latestChat.lastMessage.id);
			hasMore = page.hasMore;
			hasNewer = false;
			loadMoreFailed = false;
			loadNewerFailed = false;
			return true;
		} catch {
			if (current === requestId) notifyError("Не удалось загрузить последние сообщения. Попробуйте снова.");
			return false;
		} finally {
			if (current === requestId) {
				switchingHistory = false;
				loading = false;
				flushDeferredMessages();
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

	function handleMessageKeydown(event: KeyboardEvent) {
		if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
			event.preventDefault();
			(event.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
		}
	}

	async function deliverMessage(message: ChatMessage) {
		if (!message.localId) return;
		const localId = message.localId;
		const currentMessage = messages.find((item) => item.localId === localId) ?? deferredLocal.find((item) => item.localId === localId);
		if (!currentMessage || currentMessage.sending) return;
		const current = requestId;
		const update = (item: ChatMessage) => item.localId === localId ? { ...item, sending: true, failed: false } : item;
		messages = messages.map(update);
		deferredLocal = deferredLocal.map(update);
		try {
			const result = await websocket.sendMessage(message.chatId, localId, message.content.text);
			if (current !== requestId) return;
			const sent = { id: result.messageId, chatId: message.chatId, senderId: message.senderId, content: message.content, sentAt: result.sentAt };
			updateLatestMessageId(sent.id);
			messages = messages.filter((item) => item.id !== sent.id || item.localId === localId)
				.map((item) => item.localId === localId ? { ...sent, localId } : item);
			deferredLocal = deferredLocal.map((item) => item.localId === localId ? { ...sent, localId } : item);
			await tick();
			if (current === requestId) saveLastRead();
		} catch {
			if (current === requestId) {
				const fail = (item: ChatMessage) => item.localId === localId ? { ...item, sending: false, failed: true } : item;
				messages = messages.map(fail);
				deferredLocal = deferredLocal.map(fail);
			}
		}
	}

	/** Показывает сообщение и отправляет его на сервер. */
	async function submitMessage(event: SubmitEvent) {
		event.preventDefault();
		const text = messageText.trim();
		if (!text || !chat || auth.current.status !== "authenticated") {
			return;
		}
		if (hasNewer && !(await loadLatestMessages())) return;
		if (!chat || auth.current.status !== "authenticated") return;

		const id = chat.id;
		const currentRequest = requestId;
		const localId = createId();
		const message: ChatMessage = {
			id: localId,
			localId,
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

		void deliverMessage(message);
	}

	$effect(() => {
		const id = params.id;
		const currentRequest = ++requestId;
		profileRequest++;
		view = "chat";
		members = [];
		selectedMember = null;
		chat = null;
		messages = [];
		pendingMessages = [];
		senderNames = {};
		loadingSenderIds = new Set();
		failedSenderIds = new Set();
		latestMessageId = "0";
		syncAfterId = undefined;
		syncGeneration++;
		syncing = false;
		syncError = false;
		initialHistoryLoaded = false;
		disconnectedDuringLoad = !connected;
		deferredIncoming = [];
		deferredLocal = [];
		switchingHistory = false;
		unreadMessageId = null;
		messageText = "";
		hasMore = false;
		hasNewer = false;
		failed = false;
		loadMoreFailed = false;
		loadNewerFailed = false;
		focusedMessageId = null;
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
			{#if loading && !chat}
				{#if !settings.disableSkeletons}
					<div class="avatar" aria-hidden="true"></div>
					<div class="skeleton placeholder-title" aria-hidden="true"></div>
				{/if}
			{:else if chat}
				<button class="chat-heading" type="button" onclick={openProfile} aria-label={chat.type === "group" ? "Открыть профиль группы" : "Открыть профиль пользователя"}>
					<span class="avatar" aria-hidden="true"></span>
					<strong>{chat.title || "Чат"}</strong>
				</button>
				<button class="search-button" type="button" aria-label="Поиск сообщений" onclick={openMessageSearch}><IconSearch size={23} stroke={1.8} /></button>
			{/if}
		</header>
		{#if syncError && $connectionState === "connected"}
			<button class="sync-retry" type="button" onclick={syncMissedMessages}>Не удалось обновить сообщения. Повторить</button>
		{/if}
		<div class="messages" bind:this={messageList} onscroll={handleScroll}>
			{#if auth.current.status === "anonymous"}
				<a class="button" href="#/login">Войти</a>
			{:else if loading && !chat}
				{#if !settings.disableSkeletons}
					<div class="chat-placeholder" role="status" aria-label="Загружаем чат">
						<div class="skeleton placeholder-message" aria-hidden="true"></div>
						<div class="skeleton placeholder-message own" aria-hidden="true"></div>
						<div class="skeleton placeholder-message short" aria-hidden="true"></div>
						<div class="skeleton placeholder-message own" aria-hidden="true"></div>
					</div>
				{/if}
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
							<button class="load-more" onclick={loadOlderMessages}>Повторить загрузку</button>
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
					<div class="message" data-message-id={!message.sending && !message.failed ? message.id : undefined} class:own={auth.current.status === "authenticated" && message.senderId === auth.current.userId} class:failed={message.failed} class:sending={message.sending} class:focused={message.id === focusedMessageId}>
						{#if chat.type === "group" && message.senderId !== userId}
							<strong class="sender-name">{senderNames[message.senderId] || "Пользователь"}</strong>
						{/if}
						<p>{message.content.text}</p>
						{#if message.failed}
							<button class="send-error" type="button" onclick={() => deliverMessage(message)}>Не отправлено · Повторить</button>
						{/if}
						<div class="message-meta">
							<time datetime={message.sentAt}>{timeFormat.format(new Date(message.sentAt))}</time>
							{#if auth.current.status === "authenticated" && message.senderId === auth.current.userId && !message.failed}
								<span class="message-status" class:sending={message.sending} role="img" aria-label={message.sending ? "Отправляется" : "Отправлено на сервер"}></span>
							{/if}
						</div>
					</div>
				{/each}
				{#if hasNewer}
					<div class="history-status" aria-live="polite">
						{#if loading}<span role="status">Загружаем сообщения...</span>{:else if loadNewerFailed}<button class="load-more" onclick={loadNewerMessages}>Повторить загрузку</button>{/if}
					</div>
				{/if}
			{/if}
		</div>
		{#if chat && auth.current.status === "authenticated"}
			<form class="composer" onsubmit={submitMessage}>
				<textarea aria-label="Сообщение" placeholder="Сообщение" maxlength="1000" rows="1" disabled={hasNewer && loading} bind:this={messageInput} bind:value={messageText} oninput={resizeMessageInput} onkeydown={handleMessageKeydown}></textarea>
				<button type="submit" aria-label="Отправить сообщение" disabled={!messageText.trim() || (hasNewer && loading)}>
					<IconArrowUp size={22} stroke={2.5} />
				</button>
			</form>
		{:else if loading && !chat && !settings.disableSkeletons}
			<div class="composer" aria-hidden="true">
				<div class="skeleton placeholder-input"></div>
				<div class="skeleton placeholder-send"></div>
			</div>
		{/if}
		{#if view !== "chat" && chat}
			<section class="profile-view" aria-label={view === "add" ? "Добавление участника" : view === "member" ? "Профиль участника" : chat.type === "group" ? "Профиль группы" : "Профиль пользователя"}>
				<header class="chat-header profile-header">
					<button class="back-button" type="button" aria-label="Назад" disabled={busy} onclick={returnFromProfile}><IconChevronLeft size={28} stroke={3} /></button>
					<strong>{view === "add" ? "Добавить участника" : view === "member" ? "Участник" : chat.type === "group" ? "Группа" : "Профиль"}</strong>
				</header>
				<div class="profile-content">
					{#if view === "add"}
						<input class="user-search" type="search" aria-label="Поиск пользователей" placeholder="Поиск по имени пользователя" bind:value={userQuery} />
						{#if searching}
							<p class="profile-status" role="status">Ищем пользователей...</p>
						{:else if searchFailed}
							<p class="profile-status">Не удалось найти пользователей. Попробуйте изменить запрос.</p>
						{:else if userQuery.trim() && foundUsers.length === 0}
							<p class="profile-status">Пользователи не найдены</p>
						{:else}
							<div class="member-list">
								{#each foundUsers as user (user.userId)}
									{@const alreadyMember = members.some((member) => member.userId === user.userId)}
									<button class="member-row" type="button" disabled={busy || alreadyMember} onclick={() => selectUser(user)}>
										<span class="member-avatar" aria-hidden="true"></span>
										<span class="member-info"><strong>{user.visibleName || user.username || "Пользователь"}</strong>{#if user.username}<small>@{user.username}</small>{/if}</span>
										{#if alreadyMember}<small>Участник</small>{:else}<IconPlus size={20} />{/if}
									</button>
								{/each}
							</div>
						{/if}
					{:else if view === "member" && selectedMember}
						<div class="profile-identity">
							<div class="profile-avatar"><IconUser size={38} stroke={1.4} /></div>
							<strong>{selectedMember.user.visibleName || selectedMember.user.username || "Пользователь"}</strong>
							{#if selectedMember.user.username}<span>@{selectedMember.user.username}</span>{/if}
						</div>
						{#if isAdmin && selectedMember.userId !== userId}
							<button class="button danger" type="button" onclick={() => askConfirmation("remove")}>Исключить из чата</button>
						{/if}
					{:else}
						<div class="profile-identity">
							<div class="profile-avatar">{#if chat.type === "group"}<IconUsers size={38} stroke={1.4} />{:else}<IconUser size={38} stroke={1.4} />{/if}</div>
							<strong>{chat.type === "private" ? otherMember?.user.visibleName || otherMember?.user.username || chat.title || "Пользователь" : chat.title || "Группа"}</strong>
							{#if chat.type === "private" && otherMember?.user.username}<span>@{otherMember.user.username}</span>{/if}
						</div>
						{#if profileLoading}
							<p class="profile-status" role="status">Загружаем информацию...</p>
						{:else if profileFailed}
							<button class="button secondary" type="button" onclick={loadProfile}>Повторить</button>
						{:else if chat.type === "group"}
							<div class="members-heading"><span>Участники · {members.length}</span></div>
							<div class="member-list">
								{#each orderedMembers as member (member.userId)}
									{@const memberName = member.user.visibleName || member.user.username || "Пользователь"}
									<button class="member-row" type="button" onclick={() => { selectedMember = member; view = "member"; }}>
										<span class="member-avatar" aria-hidden="true"></span>
										<span class="member-info"><strong>{memberName}{member.userId === userId ? " (вы)" : ""}</strong>{#if member.user.username}<small>@{member.user.username}</small>{/if}</span>
										<span class="role-badge">{member.role === "admin" ? "Админ" : "Участник"}</span>
									</button>
								{/each}
							</div>
							{#if isAdmin}<button class="add-member" type="button" onclick={() => { view = "add"; }}><IconPlus size={20} /> Добавить участника</button>{/if}
						{/if}
						{#if chat.type === "private" || (!profileLoading && !profileFailed && isAdmin)}
							<button class="button danger" type="button" onclick={() => askConfirmation("delete")}>{chat.type === "group" ? "Удалить группу" : "Удалить чат"}</button>
						{/if}
						{#if chat.type === "group" && !profileLoading && !profileFailed}
							<button class="button danger" type="button" onclick={() => askConfirmation("leave")}>Выйти из группы</button>
						{/if}
					{/if}
				</div>
			</section>
		{/if}
	</div>
</main>

<dialog class="search-dialog" bind:this={searchDialog} onclose={() => { searchOpen = false; }} oncancel={(event) => { if (searchJumping) event.preventDefault(); }} aria-labelledby="search-title">
	<div class="message-search">
		<header class="search-header">
			<h2 id="search-title">Поиск сообщений</h2>
			<button type="button" aria-label="Закрыть" disabled={searchJumping} onclick={() => searchDialog.close()}><IconX size={20} /></button>
		</header>
		<input class="user-search" type="search" aria-label="Поиск сообщений" placeholder="Поиск по тексту" maxlength="100" disabled={searchJumping} bind:value={messageQuery} />
		{#if searchLoading}
			<p class="profile-status" role="status">Ищем сообщения...</p>
		{:else if searchJumping}
			<p class="profile-status" role="status">Открываем сообщение...</p>
		{:else if messageQuery.trim() && !searchResults.length && !messageSearchError}
			<p class="profile-status">Сообщения не найдены</p>
		{/if}
		{#if messageSearchError}
			<p class="search-error" role="alert">{messageSearchError}</p>
			{#if !searchResults.length}<button class="button secondary" type="button" onclick={() => { searchAttempt++; }}>Повторить</button>{/if}
		{/if}
		{#if searchResults.length}
			<div class="search-results">
				{#each searchResults as message (message.id)}
					<button type="button" disabled={searchJumping || loading || messages.some((item) => item.sending)} onclick={() => showSearchResult(message)}>
						<time datetime={message.sentAt}>{searchTimeFormat.format(new Date(message.sentAt))}</time>
						<span>{message.content.text}</span>
					</button>
				{/each}
				{#if searchHasMore}<button class="more-results" type="button" disabled={searchMoreLoading || searchJumping} onclick={loadMoreResults}>{searchMoreLoading ? "Загружаем..." : "Показать ещё"}</button>{/if}
			</div>
		{/if}
	</div>
</dialog>

<dialog bind:this={confirmDialog} oncancel={(event) => { if (busy) event.preventDefault(); }} aria-labelledby="confirm-title">
	<div class="confirmation">
		<h2 id="confirm-title">{confirmation === "remove" ? "Исключить участника?" : confirmation === "leave" ? "Выйти из группы?" : chat?.type === "group" ? "Удалить группу?" : "Удалить чат?"}</h2>
		<p>{confirmation === "remove" ? `Исключить ${selectedMember?.user.visibleName || selectedMember?.user.username || "участника"} из группы?` : confirmation === "leave" ? "Вы больше не будете участником группы." : "Чат будет удалён для всех участников."}</p>
		{#if confirmationError}<p class="confirmation-error" role="alert">{confirmationError}</p>{/if}
		<div class="confirmation-actions">
			<button class="button secondary" type="button" disabled={busy} onclick={() => confirmDialog.close()}>Отмена</button>
			<button class="button danger" type="button" disabled={busy} onclick={confirmAction}>{confirmation === "remove" ? "Исключить" : confirmation === "leave" ? "Выйти" : "Удалить"}</button>
		</div>
	</div>
</dialog>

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
		flex: none;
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

	.chat-heading, .back-button {
		display: flex;
		align-items: center;
		gap: 16px;
		min-width: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: #f0efeb;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.chat-heading strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chat-heading { flex: 1; }

	.search-button, .search-header button {
		display: grid;
		flex: none;
		place-items: center;
		width: 44px;
		height: 44px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: #f0efeb;
		cursor: pointer;
	}

	.search-button:focus-visible, .search-header button:focus-visible, .search-results button:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: 2px;
	}

	.back-button {
		justify-content: center;
		width: 44px;
		height: 44px;
		flex: none;
	}

	.chat-heading:focus-visible, .back-button:focus-visible, .member-row:focus-visible, .add-member:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: 2px;
	}

	.profile-view {
		position: absolute;
		inset: 0;
		z-index: 1;
		display: flex;
		flex-direction: column;
		background: #171818;
	}

	.profile-header { flex: none; }

	.profile-content {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 16px;
		min-height: 0;
		padding: 32px 24px max(24px, env(safe-area-inset-bottom));
		overflow-y: auto;
	}

	.profile-identity {
		display: grid;
		justify-items: center;
		gap: 8px;
		margin-bottom: 12px;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.profile-avatar {
		display: grid;
		place-items: center;
		width: 84px;
		height: 84px;
		margin-bottom: 8px;
		border-radius: 50%;
		background: #30312e;
		color: #d4d2c9;
	}

	.profile-identity strong { font-size: 22px; font-weight: 700; }
	.profile-identity span, .members-heading, .profile-status { color: #a1a19b; font-size: 13px; }
	.profile-status { line-height: 1.4; text-align: center; }
	.member-list { display: grid; }

	.member-row {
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

	.member-row:disabled { color: #a1a19b; cursor: default; }
	.member-row > small { color: #a1a19b; font-size: 12px; }
	.member-avatar { flex: none; width: 42px; height: 42px; border-radius: 50%; background: #41423e; }
	.member-info { display: grid; flex: 1; gap: 4px; min-width: 0; }
	.member-info strong {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.member-info small { color: #a1a19b; font-size: 12px; }
	.role-badge {
		flex: none;
		padding: 6px 9px;
		border-radius: 12px;
		background: #393a37;
		color: #d1cfc7;
		font-size: 11px;
	}

	.add-member {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 42px;
		padding: 0 4px;
		border: 0;
		background: transparent;
		color: #d1cfc7;
		font: inherit;
		cursor: pointer;
	}

	.user-search {
		width: 100%;
		min-height: 48px;
		padding: 12px 16px;
		border: 1px solid #393a37;
		border-radius: 22px;
		background: #252624;
		color: #f0efeb;
		font: inherit;
	}

	.user-search::placeholder { color: #a1a19b; }
	.secondary, .danger { background: #30312e; color: #e5e3dd; }
	.danger { color: #ff9a9f; }
	.secondary:hover:not(:disabled), .danger:hover:not(:disabled) { background: #42433e; }

	dialog {
		width: min(calc(100% - 32px), 390px);
		padding: 0;
		border: 0;
		border-radius: 24px;
		background: #252624;
		color: #f0efeb;
	}

	dialog::backdrop { background: #000a; }
	.message-search {
		display: flex;
		flex-direction: column;
		gap: 16px;
		max-height: min(75vh, 640px);
		padding: 24px;
	}
	.search-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
	.search-header h2 { font-size: 20px; font-weight: 600; }
	.search-header button { width: 36px; height: 36px; }
	.search-error { color: #ff9a9f; font-size: 13px; line-height: 1.4; }
	.search-results { display: grid; min-height: 0; overflow-y: auto; }
	.search-results button {
		display: grid;
		gap: 6px;
		padding: 12px 4px;
		border: 0;
		border-bottom: 1px solid #393a37;
		background: transparent;
		color: #f0efeb;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.search-results button:disabled { opacity: 0.6; cursor: default; }
	.search-results time { color: #a1a19b; font-size: 12px; }
	.search-results span {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		line-height: 1.4;
		white-space: pre-wrap;
	}
	.search-results .more-results { color: #d1cfc7; text-align: center; }
	.confirmation { display: grid; gap: 16px; padding: 24px; }
	.confirmation h2 { font-size: 20px; font-weight: 600; }
	.confirmation p { color: #a1a19b; font-size: 14px; line-height: 1.4; }
	.confirmation .confirmation-error { color: #ff9a9f; }
	.confirmation-actions { display: flex; gap: 8px; }
	.confirmation-actions .button { flex: 1; min-width: 0; padding-right: 10px; padding-left: 10px; }

	.avatar {
		flex: none;
		width: 44px;
		height: 44px;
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

	.message.focused { outline: 2px solid #c5c3bb; outline-offset: 2px; }

	.message p {
		white-space: pre-wrap;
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

	.sender-name {
		display: block;
		margin-bottom: 4px;
		color: #c5c3bb;
		font-size: 12px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.sync-retry {
		padding: 10px 24px;
		border: 0;
		background: #393a37;
		color: #ffb1b5;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.send-error {
		display: block;
		padding: 0;
		margin-top: 4px;
		border: 0;
		background: transparent;
		color: #ffd5d5;
		font: inherit;
		font-size: 11px;
		text-align: left;
		cursor: pointer;
	}

	.send-error:focus-visible, .sync-retry:focus-visible { outline: 2px solid #d1cfc7; outline-offset: 2px; }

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
