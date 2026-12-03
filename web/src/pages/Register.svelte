<main class="screen">
  <div class="phone">
    <a class="button back" href="/" data-link>← Назад</a>
    <form class="auth-form" onsubmit={(event) => event.preventDefault()}>
      <h1>Регистрация</h1>
      <input type="text" name="login" placeholder="Логин" aria-label="Логин" autocomplete="username" />
      <input type="password" name="password" placeholder="Пароль" aria-label="Пароль" autocomplete="new-password" />
      <button class="button" type="submit">Зарегистрироваться</button>
    </form>
  </div>
</main>
