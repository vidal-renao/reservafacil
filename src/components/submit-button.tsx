'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

// Botón de envío que se desactiva mientras la acción está en curso: un doble clic no manda dos peticiones (con «cualquier
// empleado» la segunda podría crear una reserva duplicada a la misma hora con otra persona).
export function SubmitButton({ children, variant }: { children: ReactNode; variant?: 'danger' }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={variant} disabled={pending} aria-disabled={pending}>
      {children}
    </button>
  );
}
