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
  for (const m of body.matchAll(/--([a-z-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const darkBlock = block(css, /@media\s*\(prefers-color-scheme:\s*dark\)/);
const light = tokens(block(css, /(^|\n):root\s*\{/));
const dark = tokens(block(darkBlock, /:root\s*\{/));

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const EXPECTED: Record<string, [string, string]> = {
  bg: ['#f5f6f8', '#0f1318'],
  surface: ['#ffffff', '#171c23'],
  fg: ['#14181f', '#f1f4f8'],
  muted: ['#4a5568', '#b6c0cd'],
  border: ['#d5dae1', '#2c343f'],
  'border-strong': ['#7a8594', '#6b7685'],
  accent: ['#0b5cad', '#7ab8f5'],
  'accent-hover': ['#094a8c', '#a3cdf8'],
  'accent-fg': ['#ffffff', '#0b1a2b'],
  'accent-soft': ['#e7f0fb', '#1a2a3d'],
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
          const hover = a === 'accent-fg' && b === 'accent-hover';
          const bg = theme[b];
          expect(bg, `--${b}`).toBeDefined();
          expect(ratio(theme[a], bg), hover ? 'hover' : '').toBeGreaterThanOrEqual(min);
        });
      }
    });
  }
});
