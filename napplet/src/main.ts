import { mount } from 'svelte';
import { runtimeHasDomain } from './domain-availability.js';
import { installTheme } from './theme.js';
import App from './ui/App.svelte';
import './styles.css';

// The website's light or dark palette, chosen by the shell theme when it offers one.
const close = installTheme(runtimeHasDomain('theme'));
window.addEventListener('pagehide', close, { once: true });
mount(App, { target: document.querySelector('#app')! });
