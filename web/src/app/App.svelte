<script lang="ts">
	import { onMount } from "svelte";
	import Router, { router } from "svelte-spa-router";
	import Home from "../pages/Home.svelte";
	import Login from "../pages/Login.svelte";
	import Register from "../pages/Register.svelte";
	import { auth, restoreAuth } from "../features/auth/auth.svelte";

	const routes = {
		"/": Home,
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
