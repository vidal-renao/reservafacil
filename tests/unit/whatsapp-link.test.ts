import { describe, expect, it } from 'vitest';
import { normalizeWhatsappPhone, whatsappUrl } from '../../src/lib/whatsapp-link';

// SPEC-002 nivel A: el número del salón se guarda en formato internacional (como private.normalize_phone) y el botón abre wa.me.
describe('normalizeWhatsappPhone', () => {
  it('acepta números suizos y los pasa a formato internacional', () => {
    expect(normalizeWhatsappPhone('079 123 45 67')).toBe('+41791234567');
    expect(normalizeWhatsappPhone('0041 79 123 45 67')).toBe('+41791234567');
    expect(normalizeWhatsappPhone('+41 (79) 123-45-67')).toBe('+41791234567');
    expect(normalizeWhatsappPhone('+34 612.345.678')).toBe('+34612345678');
  });

  it('rechaza lo que no es un número de teléfono', () => {
    for (const bad of ['', '   ', 'abc', '079 abc 45', '+41', '+4179', '+1234567890123456', '12345', '+41 79 123 45 67 ext 2', 'wa.me/41791234567']) {
      expect(normalizeWhatsappPhone(bad), bad).toBeNull();
    }
  });
});

describe('whatsappUrl', () => {
  it('construye un enlace wa.me con solo cifras y el texto codificado', () => {
    expect(whatsappUrl('+41791234567', 'Hallo & willkommen')).toBe('https://wa.me/41791234567?text=Hallo%20%26%20willkommen');
  });

  it('el texto no puede añadir parámetros ni cambiar el destino', () => {
    const url = whatsappUrl('+41791234567', 'x&phone=123#frag?y=1 /../');
    expect(url.startsWith('https://wa.me/41791234567?text=')).toBe(true);
    expect(new URL(url).searchParams.getAll('text')).toEqual(['x&phone=123#frag?y=1 /../']);
    expect([...new URL(url).searchParams.keys()]).toEqual(['text']);
    expect(new URL(url).hash).toBe('');
  });

  it('un número no internacional no genera enlace', () => {
    expect(() => whatsappUrl('0791234567', 'hola')).toThrow();
  });
});
