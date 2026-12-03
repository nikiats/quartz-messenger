<script lang="ts">
	import { push } from "svelte-spa-router";
	import { AuthApiError, register } from "../features/auth/api";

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
			await register({ login, password });
			await push("/login");
		} catch (cause) {
			if (cause instanceof AuthApiError && cause.code === "login_taken") {
				error = "Этот логин уже занят.";
			} else if (cause instanceof AuthApiError && cause.status === 400) {
				error =
					"Логин должен содержать от 3 до 12 символов, пароль — от 8 до 32.";
			} else {
				error = "Не удалось зарегистрироваться. Попробуйте снова.";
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
			<h1>Регистрация</h1>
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
				autocomplete="new-password"
				bind:value={password}
				required
			/>
			{#if error}<p role="alert">{error}</p>{/if}
			<button class="button" type="submit" disabled={pending}>
				Зарегистрироваться
			</button>
		</form>
	</div>
</main>
