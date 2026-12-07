import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { runtimeHasDomain } from './domain-availability.js';
import { installTheme } from './theme.js';
import { App } from './ui/App';
import './styles.css';

// The website's light or dark palette, chosen by the shell theme when it offers one.
const close = installTheme(runtimeHasDomain('theme'));
window.addEventListener('pagehide', close, { once: true });
createRoot(document.querySelector('#app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
