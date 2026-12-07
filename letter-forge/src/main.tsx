import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { runtimeHasDomain } from './domain-availability.ts';
import { installTheme } from './theme.ts';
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
