<script lang="ts">
	import { router } from "svelte-spa-router";
	import IconUser from "@tabler/icons-svelte/icons/user";
	import { auth, logout } from "../features/auth/auth.svelte";
	import Chats from "../features/chats/Chats.svelte";
	import { client, notifyError } from "../lib/api/client";
	import type { components } from "../lib/api/schema";

	let pending = $state(false);
	let profile = $state<components["schemas"]["User"] | null>(null);
	let profileLoading = $state(false);
	let profileError = $state("");
	let editing = $state(false);
	let saving = $state(false);
	let visibleName = $state("");
	let username = $state("");
	let profileUserId = $derived(auth.current.status === "authenticated" ? auth.current.userId : null);

	/** Загружает профиль текущего пользователя. */
	async function loadProfile(userId: string) {
		profileLoading = true;
		profileError = "";
		try {
			const { data, response } = await client.GET("/users/{id}", {
				params: { path: { id: userId } },
			});
			if (!response.ok || !data) {
				throw new Error("Не удалось загрузить профиль");
			}
			if (auth.current.status === "authenticated" && auth.current.userId === userId) {
				profile = data;
			}
		} catch {
			profileError = "Не удалось загрузить профиль. Попробуйте снова.";
			notifyError(profileError);
		} finally {
			profileLoading = false;
		}
	}

	$effect(() => {
		if (router.location === "/me" && profileUserId) {
			profile = null;
			editing = false;
			void loadProfile(profileUserId);
		}
	});

	/** Открывает форму с текущими данными профиля. */
	function editProfile() {
		visibleName = profile?.visibleName ?? "";
		username = profile?.username ?? "";
		profileError = "";
		editing = true;
	}

	/** Сохраняет изменения профиля. */
	async function saveProfile(event: SubmitEvent) {
		event.preventDefault();
		if (!profile || saving) {
			return;
		}
		saving = true;
		profileError = "";
		try {
			const changes: components["schemas"]["ProfileEdit"] = {};
			if (visibleName !== (profile.visibleName ?? "")) {
				changes.visibleName = visibleName;
			}
			if (username !== (profile.username ?? "")) {
				changes.username = username;
			}
			const { response } = await client.PATCH("/profile", { body: changes });
			if (response.status === 409) {
				profileError = "Это имя пользователя уже занято.";
				notifyError(profileError);
				return;
			}
			if (!response.ok) {
				throw new Error("Не удалось сохранить профиль");
			}
			profile = { ...profile, ...changes };
			editing = false;
		} catch {
			profileError = "Не удалось сохранить профиль. Попробуйте снова.";
			notifyError(profileError);
		} finally {
			saving = false;
		}
	}

	async function handleLogout() {
		if (pending) {
			return;
		}
		pending = true;
		try {
			await logout();
		} catch {
			notifyError("Не удалось выйти. Проверьте соединение и попробуйте снова.");
		} finally {
			pending = false;
		}
	}
</script>

<main class="screen">
	<div class="phone">
		<div class="welcome" class:chat-list={auth.current.status === "authenticated" && router.location !== "/me"} class:profile-page={auth.current.status === "authenticated" && router.location === "/me"}>
			{#if auth.current.status === "authenticated"}
				{#if router.location === "/me"}
					{#if profileLoading}
						<div class="profile-placeholder" role="status" aria-label="Загружаем профиль">
							<div class="skeleton placeholder-avatar" aria-hidden="true"></div>
							<div class="placeholder-name" aria-hidden="true">
								<div class="skeleton placeholder-name-line"></div>
								<div class="skeleton placeholder-username"></div>
							</div>
							<div class="placeholder-fields" aria-hidden="true">
								{#each [1, 2] as placeholder}
									<div class="profile-field">
										<div class="skeleton placeholder-label"></div>
										<div class="skeleton placeholder-value"></div>
									</div>
								{/each}
							</div>
							<div class="skeleton placeholder-button" aria-hidden="true"></div>
							<div class="skeleton placeholder-button" aria-hidden="true"></div>
						</div>
					{:else if profile}
						<div class="profile-avatar" aria-hidden="true"><IconUser size={38} stroke={1.4} /></div>
						<div class="profile-title">
							<strong>{profile.visibleName || "Пользователь"}</strong>
							{#if profile.username}<span>@{profile.username}</span>{/if}
						</div>
						<form class="profile-form" onsubmit={saveProfile}>
							<div class="profile">
								<div class="profile-field">
								{#if editing}
									<label for="visibleName">Имя</label>
									<input id="visibleName" type="text" maxlength="32" bind:value={visibleName} />
								{:else}
									<span>Имя</span>
									<p>{profile.visibleName || "Не указано"}</p>
								{/if}
								</div>
								<div class="profile-field">
								{#if editing}
									<label for="username">Имя пользователя</label>
									<input id="username" type="text" minlength="3" maxlength="24" required={!!profile.username} bind:value={username} />
								{:else}
									<span>Имя пользователя</span>
									<p>{profile.username || "Не указано"}</p>
								{/if}
								</div>
							</div>
							<div class="profile-actions">
							{#if editing}
								<button class="button" type="submit" disabled={saving}>Сохранить</button>
								<button class="button secondary" type="button" disabled={saving} onclick={() => { editing = false; profileError = ""; }}>Отмена</button>
							{:else}
								<button class="button" type="button" onclick={editProfile}>Редактировать</button>
							{/if}
							</div>
						</form>
					{:else if profileError}
						<button class="button" onclick={() => void loadProfile(auth.current.status === "authenticated" ? auth.current.userId : "")}>Повторить</button>
					{/if}
					{#if profile && !profileLoading}
						<button class="button logout" onclick={handleLogout} disabled={pending}>Выйти</button>
					{/if}
				{:else}
					<Chats />
				{/if}
			{:else if auth.current.status === "anonymous"}
				<div class="brand-mark" aria-hidden="true"><img src="/logo.png" alt="" /></div>
				<div class="brand-title">
					<h1>Quartz</h1>
				</div>
				<div class="actions">
					<a class="button" href="#/register">Регистрация</a>
					<a class="button secondary" href="#/login">Вход</a>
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
		grid-template-columns: minmax(0, 1fr);
		width: 100%;
		min-width: 0;
	}

	.welcome.profile-page {
		align-self: start;
		gap: 16px;
		width: calc(100% - 48px);
		padding: 32px 0 calc(110px + env(safe-area-inset-bottom));
	}

	.profile-placeholder {
		display: grid;
		justify-items: center;
		gap: 16px;
		width: 100%;
	}

	.placeholder-avatar {
		width: 84px;
		height: 84px;
		border-radius: 50%;
	}

	.placeholder-name {
		display: grid;
		justify-items: center;
		gap: 8px;
	}

	.placeholder-name-line {
		width: 150px;
		height: 22px;
	}

	.placeholder-username {
		width: 100px;
		height: 14px;
	}

	.placeholder-fields {
		width: 100%;
		padding: 4px 0;
	}

	.placeholder-label {
		width: 90px;
		height: 13px;
	}

	.placeholder-value {
		align-self: center;
		width: 55%;
		height: 16px;
	}

	.placeholder-button {
		width: 100%;
		height: 50px;
		border-radius: 16px;
	}

	.profile-avatar {
		display: grid;
		place-items: center;
		width: 84px;
		height: 84px;
		border: 1px solid #4d4e49;
		border-radius: 50%;
		background: #30312e;
		color: #d4d2c9;
	}

	.brand-mark {
		width: 100px;
		height: 136px;
	}

	.brand-mark img {
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.profile-title,
	.brand-title {
		display: grid;
		gap: 8px;
		text-align: center;
	}

	.profile-title strong {
		font-size: 22px;
		font-weight: 700;
	}

	.profile-title span {
		color: #a1a19b;
		font-size: 14px;
	}

	.brand-title {
		margin: 4px 0 28px;
	}

	.profile-form {
		display: grid;
		gap: 16px;
		width: 100%;
	}

	.profile {
		padding: 4px 0;
		overflow-wrap: anywhere;
	}

	.profile-field {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: 16px 32px;
		gap: 4px;
		padding: 12px 0;
	}

	.profile-field + .profile-field {
		border-top: 1px solid #393a37;
	}

	.profile-field label,
	.profile-field span {
		color: #a1a19b;
		font-size: 13px;
		line-height: 16px;
	}

	.profile-field p,
	.profile-field input {
		width: 100%;
		height: 32px;
		padding: 5px 8px;
		margin: 0;
		border: 1px solid transparent;
		border-radius: 8px;
		background: transparent;
		color: #f0efeb;
		font: inherit;
		line-height: 20px;
	}

	.profile-field p {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.profile-field input {
		border-color: #60615a;
		background: #30312e;
	}

	.profile-field input:focus-visible {
		outline: 2px solid #d1cfc7;
		outline-offset: 2px;
	}

	.profile-actions {
		display: flex;
		gap: 8px;
	}

	.profile-actions .button {
		flex: 1;
		min-width: 0;
		padding-right: 10px;
		padding-left: 10px;
	}

	.secondary,
	.logout {
		background: #30312e;
		color: #e5e3dd;
	}

	.secondary:hover:not(:disabled),
	.logout:hover:not(:disabled) {
		background: #42433e;
	}

	.logout {
		color: #ff9a9f;
	}

	.actions {
		display: grid;
		grid-template-columns: 1fr;
		gap: 16px;
		width: 100%;
	}

	.welcome > .button {
		width: 100%;
	}
</style>
