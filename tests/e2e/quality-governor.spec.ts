import { expect, test } from '@playwright/test';
import { createAdaptiveQuality, type QualityChange } from '../../src/three/quality';

/**
 * The automatic quality adjustment (owner, 2026-12-16), checked without a browser: the frame rate on
 * a test machine is too close to the thresholds to drive these cases reliably. Runs once, in `desktop`.
 *
 * `run(fps, ms)` feeds frames at a steady rate and returns every change they cause.
 */
function driver(start: 'high' | 'medium' | 'low') {
  const q = createAdaptiveQuality(start);
  let t = 0;
  const run = (fps: number, ms: number): QualityChange[] => {
    const changes: QualityChange[] = [];
    const end = t + ms;
    for (; t < end; t += 1000 / fps) {
      const c = q.frame(t);
      if (c) changes.push(c);
    }
    return changes;
  };
  /** Feeds frames until the first change (or `ms`), and returns it. */
  const until = (fps: number, ms: number): QualityChange | null => {
    const end = t + ms;
    for (; t < end; t += 1000 / fps) {
      const c = q.frame(t);
      if (c) return c;
    }
    return null;
  };
  return { q, run, until };
}

test.describe('adaptive quality', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'pure logic: one project is enough'));

  test('a smooth desktop at high stays at high', () => {
    const d = driver('high');
    expect(d.run(60, 60_000)).toEqual([]);
    expect(d.q.get()).toBe('high');
  });

  test('sustained load steps down to low and never further', () => {
    const d = driver('high');
    const changes = d.run(20, 120_000);
    expect(changes.map((c) => c.to)).toEqual(['medium', 'low']);
    expect(changes[0]?.reason).toMatch(/median .* fps over 3 s < 42/);
    expect(d.q.get()).toBe('low');
  });

  test('a dip shorter than the 3 s window changes nothing', () => {
    const d = driver('high');
    d.run(60, 10_000);
    expect(d.run(15, 1_200)).toEqual([]);
    expect(d.run(60, 20_000)).toEqual([]);
    expect(d.q.get()).toBe('high');
  });

  test('the band between 42 and 57 fps holds the tier (hysteresis)', () => {
    const d = driver('high');
    d.run(30, 9_000); // one step down (the next one could come 8 s later at the earliest)
    expect(d.q.get()).toBe('medium');
    expect(d.run(50, 60_000)).toEqual([]);
    expect(d.q.get()).toBe('medium');
  });

  test('steps back up when the frame rate recovers, never above the starting tier', () => {
    const d = driver('medium');
    expect(d.run(25, 9_000).map((c) => c.to)).toEqual(['low']);
    const up = d.run(60, 30_000);
    expect(up.map((c) => c.to)).toEqual(['medium']);
    expect(up[0]?.reason).toMatch(/over 8 s ≥ 57/);
    expect(d.run(60, 30_000)).toEqual([]);
    expect(d.q.get()).toBe('medium');
  });

  test('at least 8 s between two changes', () => {
    const d = driver('high');
    const changes: number[] = [];
    const q = d.q;
    for (let t = 0; t < 40_000; t += 50) if (q.frame(t)) changes.push(t);
    expect(changes.length).toBe(2);
    expect((changes[1] as number) - (changes[0] as number)).toBeGreaterThanOrEqual(8_000);
  });

  test('idle time and planned hitches are not counted', () => {
    const d = driver('high');
    // Frames far apart (the page drew one frame, then nothing for a second): idle() between them.
    let t = 0;
    for (let i = 0; i < 60; i++, t += 1000) {
      d.q.idle();
      expect(d.q.frame(t)).toBeNull();
    }
    // A mount: settle() discards the slow frames that follow it.
    d.q.settle(t, 2000);
    for (const end = t + 1900; t < end; t += 200) expect(d.q.frame(t)).toBeNull();
    expect(d.q.get()).toBe('high');
  });

  test('after three changes of direction the tier stays at the lower one', () => {
    const d = driver('high');
    expect(d.until(25, 20_000)?.to).toBe('medium');
    expect(d.until(60, 30_000)?.to).toBe('high'); // reversal 1
    expect(d.until(25, 30_000)?.to).toBe('medium'); // reversal 2
    expect(d.run(60, 60_000)).toEqual([]); // climbing again would be the third: refused
    expect(d.q.get()).toBe('medium');
  });
});
