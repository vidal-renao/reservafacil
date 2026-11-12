import type { ReactNode } from 'react';

// «Mi cuenta»: comparte el aspecto de las páginas públicas (reservas en tarjetas, gestión de una reserva).
export default function AccountLayout({ children }: { children: ReactNode }) {
  return <div className="public-page account-page">{children}</div>;
}
