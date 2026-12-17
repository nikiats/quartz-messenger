<script lang="ts">
	import { push } from "svelte-spa-router";
	import { AuthApiError, register } from "../features/auth/api";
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
			await register({ login, password });
			await push("/login");
		} catch (cause) {
			let error: string;
			if (cause instanceof AuthApiError && cause.code === "login_taken") {
				error = "Этот логин уже занят.";
			} else if (cause instanceof AuthApiError && cause.status === 400) {
				error = "Логин должен содержать от 3 до 12 символов, пароль — от 8 до 32.";
			} else {
				error = "Не удалось зарегистрироваться. Попробуйте снова.";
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
			<h1>Регистрация</h1>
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
					autocomplete="new-password"
					bind:value={password}
					required
				/>
			</div>
			<button class="button" type="submit" disabled={pending}>
				Зарегистрироваться
			</button>
		</form>
	</div>
</main>
