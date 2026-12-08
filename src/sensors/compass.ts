import { normDeg, toDeg, toRad } from '../geo/geo';

export type CompassResult = 'granted' | 'denied' | 'unavailable';

interface IOSOrientationEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

type PermissionFn = () => Promise<'granted' | 'denied' | 'default'>;

/**
 * Device heading (degrees clockwise from magnetic north) from DeviceOrientation.
 * iOS: webkitCompassHeading (needs a permission request from a tap).
 * Others: deviceorientationabsolute alpha.
 * The value is low-pass filtered; callers add the magnetic declination.
 */
export class CompassService {
  private active = false;
  private x = 0;
  private y = 0;
  private hasValue = false;
  /** Smoothed magnetic heading, or null before the first reading. */
  heading: number | null = null;

  constructor(private readonly onHeading: (magneticDeg: number) => void) {}

  /** Must be called from a user gesture (tap) on iOS. */
  async enable(): Promise<CompassResult> {
    if (typeof DeviceOrientationEvent === 'undefined') return 'unavailable';
    const req = (DeviceOrientationEvent as unknown as { requestPermission?: PermissionFn }).requestPermission;
    if (typeof req === 'function') {
      try {
        const r = await req();
        if (r !== 'granted') return 'denied';
      } catch {
        return 'denied';
      }
    }
    this.active = true;
    this.hasValue = false;
    window.addEventListener('deviceorientation', this.onEvent);
    window.addEventListener('deviceorientationabsolute', this.onEvent as EventListener);
    return 'granted';
  }

  disable(): void {
    this.active = false;
    window.removeEventListener('deviceorientation', this.onEvent);
    window.removeEventListener('deviceorientationabsolute', this.onEvent as EventListener);
    this.heading = null;
  }

  private onEvent = (e: DeviceOrientationEvent): void => {
    if (!this.active) return;
    const ios = e as IOSOrientationEvent;
    let h: number | null = null;
    if (typeof ios.webkitCompassHeading === 'number' && ios.webkitCompassHeading >= 0) {
      h = ios.webkitCompassHeading;
    } else if (e.type === 'deviceorientationabsolute' || e.absolute) {
      if (typeof e.alpha === 'number') h = 360 - e.alpha;
    }
    if (h === null) return;
    h = normDeg(h + screenAngle());
    // Low-pass filter on the unit circle (handles the 359°→0° wrap).
    const k = this.hasValue ? 0.25 : 1;
    this.x = this.x * (1 - k) + Math.cos(toRad(h)) * k;
    this.y = this.y * (1 - k) + Math.sin(toRad(h)) * k;
    this.hasValue = true;
    this.heading = normDeg(toDeg(Math.atan2(this.y, this.x)));
    this.onHeading(this.heading);
  };
}

/** Rotation of the screen relative to the device's natural (portrait) orientation. */
function screenAngle(): number {
  const so = typeof screen !== 'undefined' ? screen.orientation : undefined;
  if (so && typeof so.angle === 'number') return so.angle;
  const wo = (window as unknown as { orientation?: number }).orientation;
  return typeof wo === 'number' ? wo : 0;
}
