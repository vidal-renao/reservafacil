// Envoltorio HTML común de todos los correos de ReservaFácil (avisos de reserva, invitación de personal, enlace de reserva).
// Pensado para clientes de correo (Gmail, Outlook, Apple Mail): maquetado con tablas, estilos en línea, ancho máximo de
// 560 px, sin imágenes ni fuentes web, legible con las imágenes bloqueadas y en modo oscuro. Módulo puro: no importa nada
// del envío (server-only, nodemailer), así se puede probar y previsualizar sin servidor.

/** Línea de marca del pie (HTML y texto plano). El nombre de la marca no se traduce. */
export const BRAND_LINE = 'ReservaFácil · © VIDAL ECOSYSTEM';
/** Firma secundaria aceptada por el propietario; solo en el pie HTML, bajo la línea de marca. */
export const BRAND_SIGNATURE = 'Digital Transformation by VIDAL ECOSYSTEM';

/** Paleta «Agenda de citas» de src/app/globals.css (modo claro); el oscuro solo lo aplican los clientes que lo admiten. */
const C = {
  bg: '#f4f6f5',
  surface: '#ffffff',
  soft: '#e4efee',
  fg: '#1c2224',
  muted: '#4d5a5e',
  border: '#d6dcda',
  accent: '#0f5c5c',
  accentFg: '#ffffff',
} as const;

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface EmailLayout {
  lang: string;
  /** Título del documento (el asunto). Texto sin escapar. */
  title: string;
  /** Texto de vista previa que muestran las bandejas de entrada. Texto sin escapar. */
  preheader: string;
  /** Cabecera de color (el nombre del salón). Texto sin escapar. */
  heading: string;
  /** Frase principal. Texto sin escapar. */
  lead: string;
  /** Pares etiqueta/valor de la tarjeta de datos. Texto sin escapar. */
  details?: readonly (readonly [string, string])[];
  /** Botón principal; si falta, no hay botón ni enlace de respaldo. */
  cta?: { label: string; href: string; fallbackLabel: string } | null;
  /** Líneas del pie antes de la línea de marca. Texto sin escapar. */
  footer?: readonly string[];
}

// Clases solo para los clientes que respetan prefers-color-scheme (Apple Mail, algunos Outlook). Los demás usan los
// colores en línea, o los invierten ellos mismos, y el contraste se mantiene.
const DARK_STYLE = [
  ':root{color-scheme:light dark;supported-color-schemes:light dark;}',
  '@media (prefers-color-scheme:dark){',
  '.rf-bg{background-color:#101415 !important;}',
  '.rf-card{background-color:#182022 !important;border-color:#2a3436 !important;}',
  '.rf-soft{background-color:#1a2e2e !important;}',
  '.rf-fg{color:#eef3f2 !important;}',
  '.rf-muted{color:#aab8b6 !important;}',
  '.rf-link{color:#6fc3bf !important;}',
  '}',
].join('');

function detailsCard(details: readonly (readonly [string, string])[]): string {
  if (details.length === 0) return '';
  const rows = details
    .map(
      ([label, value], index) =>
        `<tr><td class="rf-soft" style="padding:${index === 0 ? '16px' : '0'} 20px ${index === details.length - 1 ? '16px' : '12px'};background-color:${C.soft};font-family:${FONT};">` +
        `<div class="rf-muted" style="font-size:13px;line-height:18px;color:${C.muted};">${escapeHtml(label)}</div>` +
        `<div class="rf-fg" style="font-size:16px;line-height:22px;font-weight:600;color:${C.fg};">${escapeHtml(value)}</div>` +
        `</td></tr>`,
    )
    .join('');
  return (
    `<tr><td style="padding:0 24px 24px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-left:4px solid ${C.accent};border-radius:6px;">` +
    rows +
    `</table></td></tr>`
  );
}

function ctaBlock(cta: NonNullable<EmailLayout['cta']>): string {
  const href = escapeHtml(cta.href);
  return (
    `<tr><td align="center" style="padding:0 24px 8px;">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
    `<td align="center" bgcolor="${C.accent}" style="border-radius:8px;background-color:${C.accent};">` +
    `<a href="${href}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:${C.accentFg};text-decoration:none;border-radius:8px;">${escapeHtml(cta.label)}</a>` +
    `</td></tr></table></td></tr>` +
    `<tr><td class="rf-muted" style="padding:8px 24px 24px;font-family:${FONT};font-size:13px;line-height:19px;color:${C.muted};word-break:break-all;">` +
    `${escapeHtml(cta.fallbackLabel)}<br>` +
    `<a class="rf-link" href="${href}" style="color:${C.accent};text-decoration:underline;">${href}</a>` +
    `</td></tr>`
  );
}

/** Documento HTML completo del correo. Escapa aquí todo el texto recibido. */
export function renderEmailLayout(layout: EmailLayout): string {
  const footer = [...(layout.footer ?? []).map(escapeHtml), escapeHtml(BRAND_LINE)].join('<br>') + `<br><span style="font-size:12px;">${escapeHtml(BRAND_SIGNATURE)}</span>`;
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeHtml(layout.lang)}" xmlns="http://www.w3.org/1999/xhtml">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${escapeHtml(layout.title)}</title>`,
    `<style>${DARK_STYLE}</style>`,
    '</head>',
    `<body class="rf-bg" style="margin:0;padding:0;background-color:${C.bg};">`,
    `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.bg};">${escapeHtml(layout.preheader)}${'&#8199;&#65279;&#847; '.repeat(30)}</div>`,
    `<table role="presentation" class="rf-bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.bg};">`,
    '<tr><td align="center" style="padding:24px 12px;">',
    `<table role="presentation" class="rf-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background-color:${C.surface};border:1px solid ${C.border};border-radius:10px;border-collapse:separate;">`,
    `<tr><td bgcolor="${C.accent}" style="padding:20px 24px;background-color:${C.accent};border-radius:10px 10px 0 0;font-family:${FONT};">` +
      `<h1 style="margin:0;font-size:22px;line-height:28px;font-weight:600;color:${C.accentFg};">${escapeHtml(layout.heading)}</h1></td></tr>`,
    `<tr><td class="rf-fg" style="padding:24px 24px 20px;font-family:${FONT};font-size:17px;line-height:25px;color:${C.fg};">` +
      `<p style="margin:0;">${escapeHtml(layout.lead)}</p></td></tr>`,
    detailsCard(layout.details ?? []),
    layout.cta ? ctaBlock(layout.cta) : '',
    `<tr><td class="rf-muted" style="padding:16px 24px 20px;border-top:1px solid ${C.border};font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};">${footer}</td></tr>`,
    '</table>',
    '</td></tr></table>',
    '</body>',
    '</html>',
  ].join('\n');
}
