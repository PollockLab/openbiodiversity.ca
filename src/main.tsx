import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// A tab opened before a deploy asks for chunk names that no longer exist: reload once to get the new ones
window.addEventListener('vite:preloadError', (e) => {
  try {
    if (sessionStorage.getItem('chunkReload')) return;
    sessionStorage.setItem('chunkReload', '1');
  } catch { return; }
  e.preventDefault();
  location.reload();
});
window.addEventListener('load', () => setTimeout(() => { try { sessionStorage.removeItem('chunkReload'); } catch { /* storage blocked */ } }, 10000));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
