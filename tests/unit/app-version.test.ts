import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/app-version';

// Copyright VIDAL ECOSYSTEM con el número de versión de la app: una sola fuente (package.json).
const read = (path: string): string => readFileSync(path, 'utf8');
const pkg = JSON.parse(read('package.json')) as { version: string };

describe('versión de la app', () => {
  it('sale de package.json y es una versión publicada', () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(APP_VERSION).not.toBe('0.0.0');
  });

  it.each(['de', 'en', 'es'])('el pie en %s lleva copyright y versión', (locale) => {
    const messages = JSON.parse(read(`messages/${locale}.json`)) as { common: { copyright: string } };
    expect(messages.common.copyright).toBe('© {year} VIDAL ECOSYSTEM · v{version}');
  });

  it('la página sin conexión (estática) muestra la misma versión', () => {
    expect(read('public/offline.html')).toContain(`VIDAL ECOSYSTEM · v${pkg.version}`);
  });
});
