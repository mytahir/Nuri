import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import loaderImage from './assets/images/nuur-loader-stabilized.gif';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  registerSW({ immediate: true });
}

const loader = document.querySelector<HTMLImageElement>('.noor-loader-logo');
if (loader) {
  loader.src = loaderImage;
  loader.style.animation = 'none';
}

const mountEl = document.getElementById('smart-cam-root') || document.getElementById('root');
if (mountEl) {
  createRoot(mountEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
