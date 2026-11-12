import type { ReactNode } from 'react';

// Tarjeta de acceso: formulario centrado de 28rem (estilos en src/styles/auth.css).
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="auth-page">{children}</div>;
}
