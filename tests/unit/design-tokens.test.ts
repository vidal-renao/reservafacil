import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app/globals.css', 'utf8');
const roots = [...css.matchAll(/:root\s*\{([^}]+)\}/g)].map((match) =>
  Object.fromEntries<string | undefined>([...String(match[1]).matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((token) => [token[1] ?? '', token[2]?.trim()])),
);
const names = ['bg', 'surface', 'fg', 'muted', 'rule', 'border-strong', 'accent', 'accent-hover', 'accent-fg', 'accent-soft', 'danger', 'danger-soft', 'ok', 'ok-soft', 'warn', 'warn-soft'];
const palettes = [
  ['#f4f6f5', '#ffffff', '#1c2224', '#4d5a5e', '#d6dcda', '#6f7d80', '#0f5c5c', '#0b4848', '#ffffff', '#e4efee', '#a4141b', '#fdeeee', '#176b2d', '#e9f6ed', '#8a4b00', '#fdf4e3'],
  ['#101415', '#182022', '#eef3f2', '#aab8b6', '#2a3436', '#6b7b7d', '#6fc3bf', '#98d6d2', '#0c1a1a', '#1a2e2e', '#ff9aa0', '#3a1a1d', '#7fd99a', '#15301f', '#f2c067', '#33270f'],
];
function luminance(hex: string): number {
  if (!/^#[a-f\d]{6}$/i.test(hex)) throw new Error(`Token de color ausente o inválido: ${hex}`);
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722;
}
function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('T-17 A: contrato de tokens Agenda de citas', () => {
  it('el cálculo de contraste distingue negro/blanco y un borde insuficiente', () => {
    expect(contrast('#000000', '#ffffff')).toBe(21);
    expect(contrast('#c5ccd6', '#ffffff')).toBeLessThan(3);
  });
  for (const [index, mode] of ['claro', 'oscuro'].entries()) {
    const tokens = roots[index] ?? {};
    it(`${mode}: valores aprobados y aliases`, () => {
      names.forEach((name, i) => expect(tokens[name], name).toBe(palettes[index]?.[i]));
      expect(tokens.border).toBe('var(--rule)');
      expect(tokens.brand).toBe('var(--accent)');
    });
    const pairs: [string, string, number][] = [
      ...['fg', 'muted', 'accent'].flatMap((fg) => ['bg', 'surface'].map((bg): [string, string, number] => [fg, bg, 4.5])),
      ['accent-fg', 'accent', 4.5], ['accent-fg', 'accent-hover', 4.5], ['accent', 'accent-soft', 4.5],
      ['danger', 'danger-soft', 4.5], ['ok', 'ok-soft', 4.5], ['warn', 'warn-soft', 4.5],
      ['border-strong', 'surface', 3], ['border-strong', 'bg', 3],
    ];
    for (const [fg, bg, min] of pairs) {
      it(`${mode}: ${fg}/${bg} ≥ ${min}:1`, () => {
        expect(contrast(tokens[fg] ?? '', tokens[bg] ?? '')).toBeGreaterThanOrEqual(min);
      });
    }
  }
  it('define escala, espaciado y radios sin fuentes externas', () => {
    const light = roots[0] ?? {};
    for (const [name, value] of Object.entries({ 'text-sm': '0.875rem', 'text-base': '1rem', 'text-lg': '1.125rem', 'text-xl': '1.375rem', 'text-2xl': '1.75rem', 'radius-sm': '6px', 'radius-md': '10px', 'radius-pill': '999px' })) expect(light[name]).toBe(value);
    for (let i = 1; i <= 8; i++) expect(light[`space-${i}`]).toBe(`${i / 4}rem`);
    expect(light['font-salon']).toBe('"Iowan Old Style", Georgia, serif');
    expect(css).not.toContain('@font-face');
    expect(css.trimStart().startsWith('@import')).toBe(true);
  });
  it('mantiene colores PWA y offline coherentes y cambia la caché anterior', () => {
    const offline = readFileSync('public/offline.html', 'utf8');
    for (const path of ['src/app/[locale]/layout.tsx', 'src/app/manifest.ts', 'src/app/icons/[name]/route.tsx']) expect(readFileSync(path, 'utf8')).toContain('#0f5c5c');
    expect(offline).toContain('name="theme-color" content="#0f5c5c"');
    const offlineRoots = [...offline.matchAll(/:root\s*\{([^}]+)\}/g)];
    for (const [index, root] of offlineRoots.entries()) {
      const block = root[1] ?? '';
      for (const name of ['bg', 'fg', 'muted', 'accent', 'accent-fg']) expect(block).toContain(`--${name}: ${roots[index]?.[name] ?? 'missing'}`);
    }
    expect(offlineRoots).toHaveLength(2);
    expect(readFileSync('public/sw.js', 'utf8')).toContain("const CACHE = 'reservafacil-offline-v3'");
  });
});
