<script lang="ts">
	import { push } from "svelte-spa-router";
	import { AuthApiError, login as loginRequest } from "../features/auth/api";
	import { saveSession } from "../features/auth/auth.svelte";

	let login = $state("");
	let password = $state("");
	let pending = $state(false);
	let error = $state("");

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) {
			return;
		}
		pending = true;
		error = "";
		try {
			const session = await loginRequest({ login, password });
			saveSession(session);
			await push("/");
		} catch (cause) {
			if (
				cause instanceof AuthApiError &&
				cause.code === "suspended_user"
			) {
				error = "Аккаунт заблокирован.";
			} else if (cause instanceof AuthApiError && cause.status === 401) {
				error = "Неверный логин или пароль.";
			} else {
				error =
					"Не удалось войти. Проверьте соединение и попробуйте снова.";
			}
		} finally {
			pending = false;
		}
	}
</script>

<main class="screen">
	<div class="phone">
		<a class="button back" href="#/">← Назад</a>
		<form class="auth-form" onsubmit={submit}>
			<h1>Вход</h1>
			<input
				type="text"
				name="login"
				placeholder="Логин"
				aria-label="Логин"
				autocomplete="username"
				bind:value={login}
				required
			/>
			<input
				type="password"
				name="password"
				placeholder="Пароль"
				aria-label="Пароль"
				autocomplete="current-password"
				bind:value={password}
				required
			/>
			{#if error}<p role="alert">{error}</p>{/if}
			<button class="button" type="submit" disabled={pending}>
				Войти
			</button>
		</form>
	</div>
</main>
