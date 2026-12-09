import type { ColorRole } from '../data/classify';

/** Symbol colours by role, shared by the radar, the card and the map's "type" colouring. */
export const COLORS: Record<ColorRole, string> = {
  normal: '#36e2ff',
  heli: '#ffb020',
  mil: '#ff5c7a',
  pub: '#8fe05a',
  emg: '#ff3347',
  ground: '#6aa7b8',
};
