import { describe, expect, it } from 'vitest';
import de from '../../messages/de.json';
import en from '../../messages/en.json';
import es from '../../messages/es.json';
import { normalizeServiceName, presetByKey, SERVICE_PRESETS } from '../../src/lib/service-presets';

describe('presets de servicios', () => {
  it('no hay claves duplicadas', () => {
    const keys = SERVICE_PRESETS.map((preset) => preset.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('la duración es válida para serviceSchema: 15 a 480 en múltiplos de 15', () => {
    for (const preset of SERVICE_PRESETS) {
      expect(preset.durationMin).toBeGreaterThanOrEqual(15);
      expect(preset.durationMin).toBeLessThanOrEqual(480);
      expect(preset.durationMin % 15).toBe(0);
    }
  });

  it('cada preset tiene nombre en de, en y es, y no se repite dentro de un idioma', () => {
    for (const [lang, messages] of Object.entries({ de, en, es })) {
      const names: Record<string, string> = messages.panel.services.presets;
      const seen = new Set<string>();
      for (const preset of SERVICE_PRESETS) {
        const name = names[preset.key];
        expect(name, `${lang}:${preset.key}`).toBeTruthy();
        seen.add(normalizeServiceName(String(name)));
      }
      expect(seen.size).toBe(SERVICE_PRESETS.length);
      expect(Object.keys(names).sort()).toEqual(SERVICE_PRESETS.map((preset) => preset.key).sort());
    }
  });

  it('presetByKey solo reconoce claves del catálogo y los nombres se normalizan', () => {
    expect(presetByKey('faerben')?.durationMin).toBe(90);
    expect(presetByKey('inventado')).toBeUndefined();
    expect(normalizeServiceName('  Färben  ')).toBe(normalizeServiceName('färben'));
  });
});
