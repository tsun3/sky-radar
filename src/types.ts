/** How the position was obtained (readsb "type" field, simplified). */
export type SourceKind = 'adsb' | 'mlat' | 'tisb' | 'adsr' | 'adsc' | 'modes' | 'other' | 'unknown';

/** One aircraft, normalized from a readsb v2 style record. */
export interface Aircraft {
  /** ICAO 24-bit address, lower case (TIS-B non-ICAO addresses keep their "~" prefix). */
  hex: string;
  /** Callsign / flight number, trimmed. */
  flight?: string;
  /** Registration. */
  reg?: string;
  /** ICAO type designator (e.g. B789). */
  typeCode?: string;
  /** Long type description from the provider's database (e.g. "BOEING 787-9 Dreamliner"). */
  desc?: string;
  ownOp?: string;
  year?: string;
  /** ADS-B emitter category (A1..C7). */
  category?: string;
  /** readsb database flags: bit 0 = military. */
  dbFlags: number;
  lat: number;
  lon: number;
  /** Epoch ms at which lat/lon were valid. */
  posTime: number;
  /** Epoch ms of the last message of any kind. */
  seenTime: number;
  onGround: boolean;
  altBaroFt?: number;
  altGeomFt?: number;
  /** Altitude used by the app: geometric if present, else barometric (feet). */
  altFt?: number;
  gsKt?: number;
  trackDeg?: number;
  trueHeadingDeg?: number;
  /** Vertical rate (ft/min): geometric if present, else barometric. */
  vRateFpm?: number;
  squawk?: string;
  emergency?: string;
  source: SourceKind;
  rssi?: number;
}

export type LocationMode = 'gps' | 'preset' | 'manual';

export interface Observer {
  lat: number;
  lon: number;
  /** Observer altitude above sea level (m). */
  altM: number;
  /** GPS horizontal accuracy (m), when known. */
  accuracyM?: number;
  mode: LocationMode;
}

export type ProviderId = 'adsbfi' | 'adsblol' | 'adsbx' | 'demo';
export type SourceSetting = 'auto' | 'adsbfi' | 'adsblol' | 'adsbx';
export type FilterId = 'all' | 'heli' | 'mil' | 'low' | 'emg';
