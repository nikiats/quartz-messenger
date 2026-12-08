<script lang="ts">
	import { onMount } from "svelte";
	import IconMessageCircle from "@tabler/icons-svelte/icons/message-circle";
	import IconUser from "@tabler/icons-svelte/icons/user";
	import Router, { router } from "svelte-spa-router";
	import Home from "../pages/Home.svelte";
	import Login from "../pages/Login.svelte";
	import Register from "../pages/Register.svelte";
	import Chat from "../features/chats/Chat.svelte";
	import { auth, restoreAuth } from "../features/auth/auth.svelte";
	import { errorNotice, notifyError, pendingRequests } from "../lib/api/client";
	import { websocket } from "../lib/ws";
	import { addUnread, clearUnread } from "../features/chats/api";

	let websocketUserId = $derived(auth.current.status === "authenticated" ? auth.current.userId : null);

	const routes = {
		"/": Home,
		"/me": Home,
		"/login": Login,
		"/register": Register,
		"/chats/:id": Chat,
	};

	onMount(() => {
		let validationReported = false;
		function handleInvalid(event: Event) {
			event.preventDefault();
			if (validationReported || !(event.target instanceof HTMLInputElement)) {
				return;
			}
			validationReported = true;
			event.target.focus();
			notifyError(event.target.validationMessage);
			queueMicrotask(() => { validationReported = false; });
		}
		function handleUnexpectedError() {
			notifyError("Произошла ошибка. Попробуйте снова.");
		}
		document.addEventListener("invalid", handleInvalid, true);
		window.addEventListener("error", handleUnexpectedError);
		window.addEventListener("unhandledrejection", handleUnexpectedError);
		void restoreAuth();
		return () => {
			document.removeEventListener("invalid", handleInvalid, true);
			window.removeEventListener("error", handleUnexpectedError);
			window.removeEventListener("unhandledrejection", handleUnexpectedError);
		};
	});

	$effect(() => {
		if (websocketUserId) {
			const unsubscribe = websocket.onMessage((message) => {
				if (router.location !== `/chats/${message.chatId}`) {
					addUnread(message.chatId, message.messageId);
				}
			});
			websocket.start();
			return () => {
				unsubscribe();
				websocket.stop();
				clearUnread();
			};
		}
	});

	$effect(() => {
		if (auth.current.status === "error") {
			notifyError(auth.current.message);
		}
	});

	$effect(() => {
		if ($errorNotice) {
			const timer = setTimeout(() => errorNotice.set(null), 5000);
			return () => clearTimeout(timer);
		}
	});
</script>

{#if auth.current.status === "loading"}
	<main class="screen">
		<div class="phone">
			<div class="startup-placeholder" role="status" aria-label="Проверяем сессию">
				<div class="skeleton startup-avatar" aria-hidden="true"></div>
				<div class="skeleton startup-title" aria-hidden="true"></div>
				<div class="startup-actions" aria-hidden="true">
					<div class="skeleton startup-button"></div>
					<div class="skeleton startup-button"></div>
				</div>
			</div>
		</div>
	</main>
{:else}
	{#if auth.current.status === "error"}
		<button class="button" onclick={() => void restoreAuth()}>Повторить</button>
	{/if}
	<Router {routes} />
	{#if !Object.hasOwn(routes, router.location) && !/^\/chats\/[^/]+$/.test(router.location)}
		<h1>Ошибка 404: страница не найдена</h1>
	{/if}
{/if}

{#if auth.current.status === "authenticated" && !router.location.startsWith("/chats/")}
	<nav class="tabs" class:profile-active={router.location === "/me"} class:has-active={router.location === "/" || router.location === "/me"} aria-label="Основная навигация">
		<a href="#/" aria-label="Чаты" aria-current={router.location === "/" ? "page" : undefined}>
			<IconMessageCircle size={24} stroke={1.8} />
			<span>Чаты</span>
		</a>
		<a href="#/me" aria-label="Профиль" aria-current={router.location === "/me" ? "page" : undefined}>
			<IconUser size={24} stroke={1.8} />
			<span>Профиль</span>
		</a>
	</nav>
{/if}

{#if $pendingRequests > 0 && router.location !== "/me" && !router.location.startsWith("/chats/") && !(router.location === "/" && auth.current.status === "authenticated")}
	<div class="loading" class:with-tabs={auth.current.status === "authenticated"} role="status" aria-label="Загрузка">
		<span class="loading-dots" aria-hidden="true"><span></span><span></span><span></span></span>
	</div>
{/if}

{#if $errorNotice}
	{#key $errorNotice.id}
		<div class="error-notice" role="alert">{$errorNotice.message}</div>
	{/key}
{/if}

<style>
	.startup-placeholder {
		display: grid;
		justify-items: center;
		gap: 16px;
		width: min(100% - 32px, 380px);
	}

	.startup-avatar {
		width: 64px;
		height: 136px;
		border-radius: 12px;
	}

	.startup-title {
		width: 120px;
		height: 32px;
		margin: 4px 0 28px;
	}

	.startup-actions {
		display: grid;
		gap: 16px;
		width: 100%;
	}

	.startup-button {
		width: 100%;
		height: 50px;
		border-radius: 16px;
	}

	.error-notice {
		position: fixed;
		top: max(16px, env(safe-area-inset-top));
		left: 50%;
		z-index: 3;
		width: max-content;
		max-width: min(calc(100% - 32px), 380px);
		padding: 14px 20px;
		border-radius: 18px;
		background: #9e333a;
		color: #fff;
		font-size: 14px;
		font-weight: 600;
		line-height: 1.4;
		text-align: center;
		box-shadow: 0 8px 24px #0006;
		transform: translateX(-50%);
		animation: fade-notice 5s ease forwards;
		pointer-events: none;
	}

	@keyframes fade-notice {
		0%, 60% { opacity: 1; }
		100% { opacity: 0; }
	}

	.tabs {
		position: fixed;
		bottom: 0;
		left: 50%;
		z-index: 1;
		display: grid;
		grid-template-columns: 1fr 1fr;
		width: min(100%, 56.25vh);
		width: min(100%, 56.25dvh);
		padding: 8px 16px max(8px, env(safe-area-inset-bottom));
		background: rgba(35, 36, 34, 0.94);
		backdrop-filter: blur(20px);
		transform: translateX(-50%);
	}

	.tabs a {
		position: relative;
		z-index: 1;
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 4px;
		min-height: 52px;
		border-radius: 16px;
		color: #92938d;
		font-size: 11px;
		font-weight: 600;
		text-decoration: none;
		transition: color 200ms ease;
	}

	.tabs::before {
		position: absolute;
		top: 8px;
		left: 16px;
		width: calc((100% - 32px) / 2);
		height: 52px;
		border-radius: 16px;
		background: #3a3b37;
		opacity: 0;
		transition: transform 250ms ease, opacity 150ms ease;
		content: "";
		pointer-events: none;
	}

	.tabs.has-active::before {
		opacity: 1;
	}

	.tabs.profile-active::before {
		transform: translateX(100%);
	}

	.tabs a[aria-current="page"] {
		color: #f0efeb;
	}

	.tabs a:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: -3px;
	}

	.loading {
		position: fixed;
		bottom: 20px;
		left: 50%;
		z-index: 1;
		display: grid;
		place-items: center;
		width: 54px;
		height: 36px;
		border-radius: 12px;
		background: #30312f;
		color: #d1cfc7;
		transform: translateX(-50%);
		pointer-events: none;
	}

	.loading.with-tabs {
		bottom: calc(84px + env(safe-area-inset-bottom));
	}

	@media (prefers-reduced-motion: reduce) {
		.tabs::before,
		.tabs a {
			transition: none;
		}
		.error-notice {
			animation: none;
		}
	}
</style>
