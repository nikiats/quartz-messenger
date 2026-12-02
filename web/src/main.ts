import { mount } from 'svelte';
import App from './App.svelte';
import './reset.css';

const target = document.getElementById('app');

if (!target) {
  throw new Error('Element #app not found');
}

mount(App, { target });
