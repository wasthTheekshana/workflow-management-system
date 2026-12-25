import React from 'react';
import ReactDOM from 'react-dom/client';
import { startLanguage } from './i18n/language';
import './index.css';

async function start() {
  await startLanguage();
  const { default: App } = await import('./App');
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

start();
