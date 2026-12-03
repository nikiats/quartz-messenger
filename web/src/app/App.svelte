<script lang="ts">
    import { onMount } from 'svelte';
    import Home from '../pages/Home.svelte';
    import Login from '../pages/Login.svelte';
    import Register from '../pages/Register.svelte';

    let path = $state(window.location.pathname);

    function navigate(event: MouseEvent) {
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }

        const link = target.closest('a[data-link]');
        if (
            !(link instanceof HTMLAnchorElement) ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
        ) {
            return;
        }

        event.preventDefault();
        window.history.pushState({}, '', link.href);
        path = window.location.pathname;
    }

    onMount(() => {
        function updatePath() {
            path = window.location.pathname;
        }

        window.addEventListener('popstate', updatePath);
        return () => window.removeEventListener('popstate', updatePath);
    });
</script>

<div onclick={navigate} role="presentation">
  {#if path === '/'}
    <Home />
  {:else if path === '/login'}
    <Login />
  {:else if path === '/register'}
    <Register />
  {:else}
    <h1>404 — Страница не найдена</h1>
  {/if}
</div>
