import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  redirects() {
    return Promise.resolve([{ source: '/', destination: '/de', permanent: false }]);
  },
  headers() {
    // Las páginas con un token en la ruta no deben filtrarlo por la cabecera Referer ni guardarse en cachés.
    const tokenPages = ['/:locale/onboarding/:token', '/:locale/staff-invite/:token', '/:locale/booking/:token', '/:locale/booking/:token/:path*'];
    return Promise.resolve([
      // Para todas las rutas: sin marcos de terceros (clickjacking sobre acciones de un clic como «Desactivar»).
      // Una CSP completa necesita nonces para los scripts de Next y queda como mejora pendiente.
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      // El service worker y la página sin conexión se revisan siempre: un service worker viejo en caché no se actualizaría.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Content-Type', value: 'application/javascript; charset=utf-8' }] },
      { source: '/offline.html', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      // Las pantallas de «mis reservas» llevan datos personales: tampoco se guardan en cachés.
      { source: '/:locale/account/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      ...tokenPages.map((source) => ({
        source,
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      })),
    ]);
  },
};

export default withNextIntl(config);
