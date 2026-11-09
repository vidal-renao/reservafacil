// Enlace «Reservar por WhatsApp» (SPEC-002, nivel A): abre https://wa.me/<número>?text=<mensaje>. No usa la API de WhatsApp,
// no envía nada desde el servidor y no cuesta nada: solo abre la aplicación del cliente con un mensaje preparado.

const INTERNATIONAL = /^\+[0-9]{6,15}$/;

/**
 * Número internacional (+41791234567) a partir de lo que escribe el owner, con las mismas reglas que `private.normalize_phone`
 * de la base de datos: se quitan espacios, paréntesis, puntos, guiones y barras; `00` pasa a `+` y un `0` inicial es suizo (+41).
 * Devuelve null si no es un número válido.
 */
export function normalizeWhatsappPhone(input: string): string | null {
  let phone = input.replace(/[ ()./-]/g, '');
  if (/^00[0-9]+$/.test(phone)) phone = `+${phone.slice(2)}`;
  else if (/^0[0-9]+$/.test(phone)) phone = `+41${phone.slice(1)}`;
  return INTERNATIONAL.test(phone) ? phone : null;
}

/** Enlace wa.me para un número internacional ya validado. El texto va codificado: no puede añadir parámetros ni cambiar el destino. */
export function whatsappUrl(phone: string, text: string): string {
  if (!INTERNATIONAL.test(phone)) throw new Error('Número de WhatsApp no válido');
  return `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(text)}`;
}
