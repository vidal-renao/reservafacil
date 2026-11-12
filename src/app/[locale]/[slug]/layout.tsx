import type { ReactNode } from 'react';

// Envoltorio de las páginas públicas del salón (perfil y reserva): aquí se aplica el acento `--brand` del salón.
export default function SalonPublicLayout({ children }: { children: ReactNode }) {
  return <div className="public-page">{children}</div>;
}
