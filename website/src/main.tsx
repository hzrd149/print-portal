import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import { App } from './App';
import { tray } from './lib/print/store';
import { promptUpdate, reloadOnPreloadError } from './lib/pwa';

reloadOnPreloadError();
const update = registerSW({ onNeedRefresh: () => promptUpdate(tray, () => update(true)) });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
