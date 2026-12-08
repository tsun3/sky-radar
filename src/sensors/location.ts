export type GpsState = 'off' | 'locating' | 'ok' | 'denied' | 'unavailable';

export interface GpsFix {
  lat: number;
  lon: number;
  altM?: number;
  accuracyM: number;
  time: number;
}

/** Thin wrapper around navigator.geolocation.watchPosition. */
export class GpsService {
  private watchId: number | null = null;
  state: GpsState = 'off';
  last: GpsFix | null = null;

  constructor(
    private readonly onFix: (fix: GpsFix) => void,
    private readonly onState: (s: GpsState) => void,
  ) {}

  start(): void {
    if (this.watchId !== null) return;
    if (!('geolocation' in navigator)) {
      this.setState('unavailable');
      return;
    }
    this.setState('locating');
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const c = pos.coords;
        this.last = {
          lat: c.latitude,
          lon: c.longitude,
          altM: c.altitude ?? undefined,
          accuracyM: c.accuracy,
          time: pos.timestamp,
        };
        this.setState('ok');
        this.onFix(this.last);
      },
      (err) => {
        this.setState(err.code === err.PERMISSION_DENIED ? 'denied' : this.last ? 'ok' : 'unavailable');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 },
    );
  }

  stop(): void {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    this.setState('off');
  }

  private setState(s: GpsState): void {
    if (s === this.state) return;
    this.state = s;
    this.onState(s);
  }
}
