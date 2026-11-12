import type { ReactNode } from 'react';

// Envoltorio de la gestión de una reserva por enlace.
export default function BookingLinkLayout({ children }: { children: ReactNode }) {
  return <div className="public-page">{children}</div>;
}
