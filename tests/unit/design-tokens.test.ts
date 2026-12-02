import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');

function block(source: string, start: RegExp): string {
  const m = start.exec(source);
  if (!m) return '';
  let i = source.indexOf('{', m.index) + 1;
  let depth = 1;
  const from = i;
  while (i < source.length && depth > 0) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') depth--;
    i++;
  }
  return source.slice(from, i - 1);
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z-]+)\s*:\s*([^;]+);/g)) out[m[1] ?? ''] = (m[2] ?? '').trim();
  return out;
}

const darkBlock = block(css, /@media\s*\(prefers-color-scheme:\s*dark\)/);
const light = tokens(block(css, /(^|\n):root\s*\{/));
const dark = tokens(block(darkBlock, /:root\s*\{/));

function lum(hex: string): number {
  const c: number[] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = c;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const hi = Math.max(lum(a), lum(b));
  const lo = Math.min(lum(a), lum(b));
  return (hi + 0.05) / (lo + 0.05);
}

const EXPECTED: Record<string, [string, string]> = {
  bg: ['#f4f6f5', '#101415'],
  surface: ['#ffffff', '#182022'],
  fg: ['#1c2224', '#eef3f2'],
  muted: ['#4d5a5e', '#aab8b6'],
  border: ['#d6dcda', '#2a3436'],
  'border-strong': ['#6f7d80', '#6b7b7d'],
  accent: ['#0f5c5c', '#6fc3bf'],
  'accent-hover': ['#0b4848', '#98d6d2'],
  'accent-fg': ['#ffffff', '#0c1a1a'],
  'accent-soft': ['#e4efee', '#1a2e2e'],
  danger: ['#a4141b', '#ff9aa0'],
  'danger-soft': ['#fdeeee', '#3a1a1d'],
  ok: ['#176b2d', '#7fd99a'],
  'ok-soft': ['#e9f6ed', '#15301f'],
  warn: ['#8a4b00', '#f2c067'],
  'warn-soft': ['#fdf4e3', '#33270f'],
};

// [token texto/borde, token fondo, mínimo]
const PAIRS: Array<[string, string, number]> = [
  ['fg', 'bg', 4.5],
  ['fg', 'surface', 4.5],
  ['muted', 'bg', 4.5],
  ['muted', 'surface', 4.5],
  ['accent', 'bg', 4.5],
  ['accent', 'surface', 4.5],
  ['accent-fg', 'accent', 4.5],
  ['accent-fg', 'accent-hover', 4.5],
  ['accent', 'accent-soft', 4.5],
  ['danger', 'danger-soft', 4.5],
  ['danger-fg', 'danger', 4.5],
  ['ok', 'ok-soft', 4.5],
  ['warn', 'warn-soft', 4.5],
  ['border-strong', 'surface', 3],
  ['border-strong', 'bg', 3],
];

describe('tokens de diseño (CA-1)', () => {
  for (const [name, mode, theme] of [
    ['claro', 0, light],
    ['oscuro', 1, dark],
  ] as const) {
    describe(name, () => {
      it('define todos los tokens con el valor del plan', () => {
        for (const [token, values] of Object.entries(EXPECTED)) {
          expect(theme[token], `--${token}`).toBe(values[mode]);
        }
        expect(light.brand).toBe('var(--accent)');
      });
      for (const [a, b, min] of PAIRS) {
        it(`--${a} sobre --${b} >= ${min}:1`, () => {
          const fg = theme[a];
          const bg = theme[b];
          if (!fg || !bg) throw new Error(`falta --${a} o --${b}`);
          expect(ratio(fg, bg)).toBeGreaterThanOrEqual(min);
        });
      }
    });
  }
});

describe('los colores repetidos fuera de globals.css coinciden con los tokens', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
  const [accentLight = '', accentDark = ''] = EXPECTED.accent ?? [];
  const [bgLight = ''] = EXPECTED.bg ?? [];

  it('themeColor, manifiesto e icono usan el acento claro', () => {
    expect(read('src/app/[locale]/layout.tsx')).toContain(accentLight);
    expect(read('src/app/manifest.ts')).toContain(`theme_color: '${accentLight}'`);
    expect(read('src/app/manifest.ts')).toContain(`background_color: '${bgLight}'`);
    expect(read('src/app/icons/[name]/route.tsx')).toContain(`background: '${accentLight}'`);
  });

  it('la página sin conexión usa todos los colores de los tokens, en claro y en oscuro', () => {
    const offline = read('public/offline.html');
    for (const token of ['bg', 'fg', 'border', 'accent-hover', 'muted', 'accent', 'accent-fg']) {
      const [l = '', d = ''] = EXPECTED[token] ?? [];
      expect(offline, `--${token} claro`).toContain(l);
      expect(offline, `--${token} oscuro`).toContain(d);
    }
    expect(offline).toContain(accentDark);
  });
});
