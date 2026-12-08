type MapLibreModule = typeof import('./maplibre');

let pending: Promise<MapLibreModule> | null = null;

/** Load MapLibre once (lazily); a failed load can be retried. */
export function loadMapLibre(): Promise<MapLibreModule> {
  if (!pending) {
    pending = import('./maplibre');
    pending.catch(() => {
      pending = null;
    });
  }
  return pending;
}
