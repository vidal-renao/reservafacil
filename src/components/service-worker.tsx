'use client';

import { useEffect } from 'react';

// Registra el service worker (REQ-023) solo en producción: en desarrollo estorbaría con la recarga en caliente. Si el
// navegador no lo admite, o falla, la aplicación funciona igual (el service worker solo añade la página sin conexión).
// Se registra cuando la página ya cargó y el navegador está libre, para no competir con lo que ve el visitante.
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const register = (): void => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    };
    const whenIdle = (): void => {
      window.setTimeout(register, 1500);
    };
    if (document.readyState === 'complete') whenIdle();
    else window.addEventListener('load', whenIdle, { once: true });
  }, []);
  return null;
}
