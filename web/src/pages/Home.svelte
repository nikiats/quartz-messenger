<script lang="ts">
	import { auth, logout } from "../features/auth/auth.svelte";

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
		<div class="welcome">
			<h1>QUARTZ</h1>
			{#if auth.current.status === "authenticated"}
				<p>Вы вошли в аккаунт</p>
				<button
					class="button"
					onclick={handleLogout}
					disabled={pending}
				>
					Выйти
				</button>
				{#if error}<p role="alert">{error}</p>{/if}
			{:else if auth.current.status === "anonymous"}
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
