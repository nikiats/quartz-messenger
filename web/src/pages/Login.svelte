<script lang="ts">
	import { push } from "svelte-spa-router";
	import { AuthApiError, login as loginRequest } from "../features/auth/api";
	import { saveSession } from "../features/auth/auth.svelte";
	import { notifyError } from "../lib/api/client";

	let login = $state("");
	let password = $state("");
	let pending = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) {
			return;
		}
		pending = true;
		try {
			const session = await loginRequest({ login, password });
			saveSession(session);
			await push("/");
		} catch (cause) {
			let error: string;
			if (cause instanceof AuthApiError && cause.code === "suspended_user") {
				error = "Аккаунт заблокирован.";
			} else if (cause instanceof AuthApiError && cause.status === 401) {
				error = "Неверный логин или пароль.";
			} else {
				error = "Не удалось войти. Проверьте соединение и попробуйте снова.";
			}
			notifyError(error);
		} finally {
			pending = false;
		}
	}
</script>

<main class="screen">
	<div class="phone auth-phone">
		<a class="button back" href="#/">← Назад</a>
		<form class="auth-form" onsubmit={submit}>
			<img class="auth-logo" src="/logo.png" alt="" />
			<h1>Вход</h1>
			<div class="auth-field">
				<label for="login">Логин</label>
				<input
					id="login"
					type="text"
					name="login"
					aria-label="Логин"
					autocomplete="username"
					bind:value={login}
					required
				/>
			</div>
			<div class="auth-field">
				<label for="password">Пароль</label>
				<input
					id="password"
					type="password"
					name="password"
					aria-label="Пароль"
					autocomplete="current-password"
					bind:value={password}
					required
				/>
			</div>
			<button class="button" type="submit" disabled={pending}>
				Войти
			</button>
		</form>
	</div>
</main>
