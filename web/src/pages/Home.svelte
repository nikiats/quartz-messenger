<script lang="ts">
	import { router } from "svelte-spa-router";
	import { auth, logout } from "../features/auth/auth.svelte";
	import Chats from "../features/chats/Chats.svelte";

	let pending = $state(false);
	let error = $state("");

	async function handleLogout() {
		if (pending) {
			return;
		}
		pending = true;
		error = "";
		try {
			await logout();
		} catch {
			error =
				"Не удалось выйти. Проверьте соединение и попробуйте снова.";
		} finally {
			pending = false;
		}
	}
</script>

<main class="screen">
	<div class="phone">
		<div class="welcome" class:chat-list={auth.current.status === "authenticated" && router.location !== "/me"}>
			{#if auth.current.status === "authenticated"}
				{#if router.location === "/me"}
					<h1>Я</h1>
					<button class="button" onclick={handleLogout} disabled={pending}>Выйти</button>
					{#if error}<p role="alert">{error}</p>{/if}
				{:else}
					<Chats />
				{/if}
			{:else if auth.current.status === "anonymous"}
				<h1>QUARTZ</h1>
				<div class="actions">
					<a class="button" href="#/register">Регистрация</a>
					<a class="button" href="#/login">Вход</a>
				</div>
			{/if}
		</div>
	</div>
</main>

<style>
	.welcome {
		display: grid;
		justify-items: center;
		gap: 16px;
		width: min(100% - 32px, 380px);
	}

	.welcome.chat-list {
		align-self: start;
		width: 100%;
	}

	.actions {
		display: grid;
		grid-template-columns: 1fr;
		gap: 8px;
		width: 100%;
	}

	.welcome > .button {
		width: 100%;
	}
</style>
