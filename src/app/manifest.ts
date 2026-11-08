import type { MetadataRoute } from 'next';

// Manifiesto de la PWA (REQ-023). Los colores son los del tema claro (src/app/globals.css). La aplicación arranca en alemán,
// el idioma por defecto; la persona cambia de idioma dentro. Los iconos se generan en /icons/* (PNG).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ReservaFácil',
    short_name: 'ReservaFácil',
    description: 'Online-Reservierungen für Friseursalons · Online booking for hair salons · Reservas online para peluquerías',
    lang: 'de',
    id: '/',
    start_url: '/de',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0b5cad',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
