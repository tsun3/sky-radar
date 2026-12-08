/**
 * MapLibre GL JS with its worker and CSS. This module is only reached through
 * the dynamic import in loader.ts, so the library (~450 kB gzip) is
 * downloaded when the map is first turned on, not at start-up.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Map, setWorkerUrl } from 'maplibre-gl';

setWorkerUrl(workerUrl);

export { Map };
