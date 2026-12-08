import { describe, expect, it } from 'vitest';
import { TrackStore } from '../src/data/tracks';
import type { Aircraft } from '../src/types';

function ac(hex: string, t: number): Aircraft {
  return { hex, dbFlags: 0, lat: 35, lon: 139, posTime: t, seenTime: t, onGround: false, source: 'adsb', altFt: 10_000 };
}
const snap = (list: Aircraft[], t: number) => ({ aircraft: list, serverNow: t, receivedAt: t });

describe('track store', () => {
  it('a partial snapshot (single lookup) does not drop the other aircraft', () => {
    const s = new TrackStore();
    s.ingest(snap([ac('aaaaaa', 0), ac('bbbbbb', 0)], 0), 0);
    s.ingest(snap([ac('aaaaaa', 30_000)], 30_000), 30_000, true);
    expect(s.active().map((t) => t.hex).sort()).toEqual(['aaaaaa', 'bbbbbb']);
    // A full snapshot without it does.
    s.ingest(snap([ac('aaaaaa', 31_000)], 31_000), 31_000);
    expect(s.active().map((t) => t.hex)).toEqual(['aaaaaa']);
  });

  it('a lookup keeps a selected aircraft outside the fetched area alive', () => {
    const s = new TrackStore();
    s.ingest(snap([ac('aaaaaa', 0), ac('cccccc', 0)], 0), 0);
    for (let t = 5_000; t <= 60_000; t += 5_000) {
      s.ingest(snap([ac('aaaaaa', t)], t), t); // regular poll: cccccc has left the area
      s.ingest(snap([ac('cccccc', t)], t), t, true); // lookup by address
    }
    expect(s.get('cccccc')?.active).toBe(true);
  });
});
