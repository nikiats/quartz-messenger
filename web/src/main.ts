import { mount } from 'svelte';
import App from './app/App.svelte';
import { initializeAuth } from './features/auth/auth.svelte';
import './reset.css';
import './styles.css';

async function start() {
    if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true') {
        const { worker } = await import('./mocks/worker');
        await worker.start({ onUnhandledFrame: 'bypass' });
    }

    const target = document.getElementById('app');

    if (!target) {
        throw new Error('Element #app not found');
    }

    initializeAuth();
    mount(App, { target });
}

void start();
