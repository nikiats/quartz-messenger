import { mount } from 'svelte';
import App from './app/App.svelte';
import './reset.css';
import './styles.css';

async function start() {
    if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true') {
        const { worker } = await import('./mocks/browser');
        await worker.start({ onUnhandledFrame: 'bypass' });
    }

    const target = document.getElementById('app');

    if (!target) {
        throw new Error('Element #app not found');
    }

    mount(App, { target });
}

void start();
