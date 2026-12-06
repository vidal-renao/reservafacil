// Catálogo de servicios típicos de peluquería que el owner puede añadir con un clic. Solo llevan una duración sugerida:
// nunca precio (lo decide cada salón). El nombre visible sale de messages/*.json (panel.services.presets.<key>).

export const SERVICE_PRESETS = [
  { key: 'herrenschnitt', durationMin: 30 },
  { key: 'damenschnitt', durationMin: 45 },
  { key: 'kinderschnitt', durationMin: 30 },
  { key: 'maschinenschnitt', durationMin: 15 },
  { key: 'waschenFoehnen', durationMin: 30 },
  { key: 'trockenschnitt', durationMin: 30 },
  { key: 'faerben', durationMin: 90 },
  { key: 'straehnen', durationMin: 120 },
  { key: 'dauerwelle', durationMin: 120 },
  { key: 'hochsteckfrisur', durationMin: 60 },
  { key: 'bartpflege', durationMin: 30 },
  { key: 'augenbrauen', durationMin: 15 },
] as const satisfies readonly { key: string; durationMin: number }[];

export type ServicePresetKey = (typeof SERVICE_PRESETS)[number]['key'];

export const presetByKey = (key: string): (typeof SERVICE_PRESETS)[number] | undefined => SERVICE_PRESETS.find((preset) => preset.key === key);

/** Comparación de nombres para no duplicar: sin mayúsculas ni espacios sobrantes. */
export const normalizeServiceName = (name: string): string => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-CH');
