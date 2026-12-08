import type { MsgKey } from '../i18n';

export interface Preset {
  id: string;
  name: MsgKey;
  lat: number;
  lon: number;
  /** Ground elevation (m). */
  altM: number;
}

export const PRESETS: readonly Preset[] = [
  { id: 'tokyo', name: 'preset.tokyo', lat: 35.6812, lon: 139.7671, altM: 5 },
  { id: 'haneda', name: 'preset.haneda', lat: 35.5494, lon: 139.7798, altM: 6 },
  { id: 'narita', name: 'preset.narita', lat: 35.772, lon: 140.3929, altM: 41 },
  { id: 'itami', name: 'preset.itami', lat: 34.7855, lon: 135.4382, altM: 12 },
  { id: 'kix', name: 'preset.kix', lat: 34.432, lon: 135.2304, altM: 5 },
  { id: 'chubu', name: 'preset.chubu', lat: 34.8584, lon: 136.8054, altM: 4 },
  { id: 'fukuoka', name: 'preset.fukuoka', lat: 33.5859, lon: 130.4507, altM: 9 },
  { id: 'chitose', name: 'preset.chitose', lat: 42.7752, lon: 141.6923, altM: 25 },
  { id: 'naha', name: 'preset.naha', lat: 26.1958, lon: 127.6459, altM: 3 },
  { id: 'lhr', name: 'preset.lhr', lat: 51.47, lon: -0.4543, altM: 25 },
  { id: 'fra', name: 'preset.fra', lat: 50.0379, lon: 8.5622, altM: 111 },
  { id: 'jfk', name: 'preset.jfk', lat: 40.6413, lon: -73.7781, altM: 4 },
  { id: 'lax', name: 'preset.lax', lat: 33.9416, lon: -118.4085, altM: 38 },
];

export function presetById(id: string): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}
