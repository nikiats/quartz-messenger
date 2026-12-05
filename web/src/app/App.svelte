<script lang="ts">
	import { onMount } from "svelte";
	import IconSquareRotated from "@tabler/icons-svelte/icons/square-rotated";
	import IconMessageCircle from "@tabler/icons-svelte/icons/message-circle";
	import IconUser from "@tabler/icons-svelte/icons/user";
	import Router, { router } from "svelte-spa-router";
	import Home from "../pages/Home.svelte";
	import Login from "../pages/Login.svelte";
	import Register from "../pages/Register.svelte";
	import { auth, restoreAuth } from "../features/auth/auth.svelte";
	import { pendingRequests } from "../lib/api/client";

	const routes = {
		"/": Home,
		"/me": Home,
		"/login": Login,
		"/register": Register,
	};

	onMount(() => {
		void restoreAuth();
	});
</script>

{#if auth.current.status === "loading"}
	<p>Проверяем сессию...</p>
{:else}
	{#if auth.current.status === "error"}
		<p role="alert">{auth.current.message}</p>
		<button onclick={() => void restoreAuth()}>Повторить</button>
	{/if}
	<Router {routes} />
	{#if !Object.hasOwn(routes, router.location)}
		<h1>Ошибка 404: страница не найдена</h1>
	{/if}
{/if}

{#if auth.current.status === "authenticated"}
	<nav class="tabs" aria-label="Основная навигация">
		<a href="#/" aria-label="Чаты" aria-current={router.location === "/" ? "page" : undefined}>
			<IconMessageCircle size={26} />
		</a>
		<a href="#/me" aria-label="Я" aria-current={router.location === "/me" ? "page" : undefined}>
			<IconUser size={26} />
		</a>
	</nav>
{/if}

{#if $pendingRequests > 0}
	<div class="loading" class:with-tabs={auth.current.status === "authenticated"} role="status" aria-label="Загрузка">
		<IconSquareRotated size={36} stroke={1.8} />
	</div>
{/if}

<style>
	.tabs {
		position: fixed;
		bottom: 0;
		left: 50%;
		z-index: 1;
		display: grid;
		grid-template-columns: 1fr 1fr;
		width: min(100%, 56.25vh);
		width: min(100%, 56.25dvh);
		border: 1px solid #161616;
		background: #fff;
		transform: translateX(-50%);
	}

	.tabs a {
		display: grid;
		place-items: center;
		min-height: 56px;
		color: #161616;
		text-decoration: none;
	}

	.tabs a[aria-current="page"] {
		box-shadow: inset 0 -3px #161616;
	}

	.tabs a:focus-visible {
		outline: 2px solid #777;
		outline-offset: -3px;
	}

	.loading {
		position: fixed;
		bottom: 20px;
		left: 50%;
		z-index: 1;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		background: #fff;
		transform: translateX(-50%);
		pointer-events: none;
	}

	.loading :global(svg) {
		animation: spin 1s linear infinite;
	}

	.loading.with-tabs {
		bottom: 76px;
	}

	@keyframes spin {
		to { transform: rotate(360deg); }
	}

	@media (prefers-reduced-motion: reduce) {
		.loading :global(svg) {
			animation-duration: 3s;
		}
	}
</style>
