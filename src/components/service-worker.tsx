'use client';

import { useEffect } from 'react';

// Registra el service worker (REQ-023) solo en producción: en desarrollo estorbaría con la recarga en caliente. Si el
// navegador no lo admite, o falla, la aplicación funciona igual (el service worker solo añade la página sin conexión).
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  return null;
}
