/**
 * Quality tier for the 3D stage (CLAUDE.md §2–3; owner, 2026-12-16).
 *
 *   high   desktop at start: bloom (half resolution) in one post pass, DPR ≤ 1.5
 *   medium touch devices at start: no post-processing, DPR ≤ 1.25
 *   low    the floor of the automatic adjustment: simplest materials, DPR 1
 *   static no 3D at all: reduced motion, Save-Data, no WebGL2, WebGL drawn in software, `?quality=static`,
 *          or two failed restores of a lost WebGL context. **Never because of the frame rate.**
 *
 * The starting tier is a simple, synchronous decision; `createAdaptiveQuality` moves it between the
 * starting tier and `low` from the frame rate actually drawn (see there).
 */
import type { Quality } from '@/lib/scroll/store';

export const QUALITY_ORDER: readonly Quality[] = ['static', 'low', 'medium', 'high'];
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;

export type LiveQuality = Exclude<Quality, 'static'>;

/** Owner, 2026-12-16: a 2× screen draws 56 % of its pixels on high. */
export const DPR_CAP: Record<LiveQuality, number> = { high: 1.5, medium: 1.25, low: 1 };

export type QualityDecision = { quality: Quality; reason: string; renderer: string | null };

function isQuality(v: string | null): v is Quality {
  return v !== null && (QUALITY_ORDER as readonly string[]).includes(v);
}

/** WebGL2 support and the renderer string, using one short-lived probe context. */
function probeWebGL2(): { ok: boolean; renderer: string | null } {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return { ok: false, renderer: null };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    // Release the probe context right away: the page must only ever hold one (the stage).
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { ok: true, renderer };
  } catch {
    return { ok: false, renderer: null };
  }
}

export function decideQuality(forced: string | null): QualityDecision {
  if (isQuality(forced)) return { quality: forced, reason: `forced by ?quality=${forced}`, renderer: null };
  const { ok, renderer } = probeWebGL2();
  if (!ok) return { quality: 'static', reason: 'WebGL2 unavailable', renderer };
  // Software rasterisers (VMs, blocklisted GPUs) cannot keep 3D smooth: static version instead.
  if (renderer && SOFTWARE_RENDERER.test(renderer)) return { quality: 'static', reason: 'software renderer', renderer };
  if (window.matchMedia('(pointer: coarse)').matches) return { quality: 'medium', reason: 'touch device starts at medium (PM_REVIEW_03 §8)', renderer };
  return { quality: 'high', reason: 'desktop starts at high', renderer };
}

const LIVE: readonly LiveQuality[] = ['low', 'medium', 'high'];

/** Frames are counted in windows of this length; each window gives one frame rate. */
const WINDOW_MS = 250;
/** Step down when the median over 3 s is below 42 fps; step up when the median over 8 s is at least 57. */
const DOWN_WINDOWS = 12;
const DOWN_FPS = 42;
const UP_WINDOWS = 32;
const UP_FPS = 57;
/** At least this long between two changes, and samples are ignored this long after one. */
const DWELL_MS = 8000;
const SETTLE_MS = 2000;
/** After this many changes of direction, the tier no longer climbs for the rest of the visit. */
const MAX_REVERSALS = 3;

export type QualityChange = { from: LiveQuality; to: LiveQuality; reason: string };

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * The automatic adjustment (replaces drei's PerformanceMonitor; owner, 2026-12-16). Fed with the time
 * of every frame that is actually drawn.
 *
 * - Thresholds that do not depend on the screen's refresh rate (drei's default lower bound is 60 fps
 *   above 100 Hz: a 120 Hz laptop at a steady 55 fps was stepped down until the 3D was gone).
 * - Hysteresis: down below 42 fps (median of 3 s), up from 57 fps (median of 8 s).
 * - Only continuous drawing counts: `idle()` (nothing to draw) and `settle()` (a mount, a compile, a
 *   change of tier) discard the samples, so a pause or a one-off hitch cannot step the tier down.
 * - At least 8 s between changes; the floor is `low` and the ceiling the starting tier; after three
 *   changes of direction it stays at the lower tier for the rest of the visit.
 */
export function createAdaptiveQuality(start: LiveQuality) {
  const ceiling = LIVE.indexOf(start);
  let current = ceiling;
  let windows: number[] = [];
  let windowStart = -1;
  let frames = 0;
  let ignoreUntil = -Infinity;
  let lastChange = -Infinity;
  let lastDirection: 0 | 1 | -1 = 0;
  let reversals = 0;

  const reset = () => {
    windows = [];
    windowStart = -1;
    frames = 0;
  };

  const change = (direction: 1 | -1, at: number, reason: string): QualityChange | null => {
    if (lastDirection !== 0 && lastDirection !== direction) {
      if (direction === 1 && reversals + 1 >= MAX_REVERSALS) return null;
      reversals += 1;
    }
    const from = LIVE[current] as LiveQuality;
    current += direction;
    lastDirection = direction;
    lastChange = at;
    ignoreUntil = at + SETTLE_MS;
    reset();
    return { from, to: LIVE[current] as LiveQuality, reason };
  };

  return {
    get: (): LiveQuality => LIVE[current] as LiveQuality,
    /** One frame was drawn at `at` (ms). Returns the change of tier it causes, if any. */
    frame(at: number): QualityChange | null {
      if (at < ignoreUntil) {
        reset();
        return null;
      }
      if (windowStart < 0) {
        windowStart = at;
        frames = 0;
        return null;
      }
      frames += 1;
      if (at - windowStart < WINDOW_MS) return null;
      windows.push((frames * 1000) / (at - windowStart));
      if (windows.length > UP_WINDOWS) windows.shift();
      windowStart = at;
      frames = 0;
      if (at - lastChange < DWELL_MS) return null;
      if (current > 0 && windows.length >= DOWN_WINDOWS) {
        const m = median(windows.slice(-DOWN_WINDOWS));
        if (m < DOWN_FPS) return change(-1, at, `median ${m.toFixed(1)} fps over 3 s < ${DOWN_FPS}`);
      }
      if (current < ceiling && windows.length >= UP_WINDOWS) {
        const m = median(windows);
        if (m >= UP_FPS) return change(1, at, `median ${m.toFixed(1)} fps over 8 s ≥ ${UP_FPS}`);
      }
      return null;
    },
    /** Drawing stopped (nothing changes, or the tab is hidden): the next samples start afresh. */
    idle: reset,
    /** A mount, a compile or another planned hitch: ignore the samples for a moment. */
    settle(at: number, ms = SETTLE_MS) {
      ignoreUntil = Math.max(ignoreUntil, at + ms);
      reset();
    },
  };
}
