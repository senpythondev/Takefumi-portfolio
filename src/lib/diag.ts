/**
 * The diagnostic log behind the ?debug HUD's 「ログをコピー」 (owner, 2026-12-16): what made the page
 * heavy or made the 3D stop, recorded on the visitor's own device.
 *
 * - Records only when the URL has `?debug`; otherwise every call is a no-op and nothing observes.
 * - Shared by the stage chunks (quality, context, worlds, post) and the HUD (debug chunk only), so it
 *   has no imports and stays tiny. One instance per page: kept on `window.__diag`.
 *
 * What it keeps: quality changes with their reason; WebGL context lost/restored and restore attempts;
 * frames over 100 ms with their source (Long Animation Frames where the browser has them, else gaps
 * between animation frames), each tagged with the operations running at that moment (`begin`); the
 * fps of the last 60 s (animation frames and frames actually drawn); the JS heap; renderer memory;
 * which worlds are mounted.
 */

type Entry = { t: number; kind: string; [key: string]: unknown };
type Span = { label: string; start: number; end: number };
type Providers = { renderer?: () => unknown; worlds?: () => unknown; decision?: () => unknown };

const MAX_EVENTS = 300;
const MAX_LONG = 120;
const LONG_MS = 100;

const round = (n: number) => Math.round(n);

function createDiag(on: boolean) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const now = () => round(performance.now() - t0);
  const events: Entry[] = [];
  const longFrames: Entry[] = [];
  const spans: Span[] = [];
  const fps: { t: number; raf: number; drawn: number }[] = [];
  const heap: { t: number; mb: number }[] = [];
  const providers: Providers = {};
  let drawnThisSecond = 0;
  let started = false;

  const push = (list: Entry[], max: number, entry: Entry) => {
    list.push(entry);
    if (list.length > max) list.shift();
  };

  /** Labels of the operations that overlapped [start, end] (performance.now() times). */
  const during = (start: number, end: number) => {
    const out: string[] = [];
    for (const s of spans) if (s.start <= end && s.end >= start) out.push(s.label);
    return out;
  };

  const start = () => {
    if (started || !on || typeof window === 'undefined') return;
    started = true;
    let loaf = false;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          blockingDuration?: number;
          scripts?: { sourceURL?: string; sourceFunctionName?: string; invoker?: string; invokerType?: string; duration: number; forcedStyleAndLayoutDuration?: number }[];
        })[]) {
          if (e.duration < LONG_MS) continue;
          const scripts = [...(e.scripts ?? [])]
            .sort((a, b) => b.duration - a.duration)
            .slice(0, 3)
            .map((s) => ({
              source: (s.sourceURL ?? '').replace(/^.*\/_next\/static\/chunks\//, 'chunks/'),
              fn: s.sourceFunctionName || undefined,
              invoker: s.invoker || s.invokerType || undefined,
              ms: round(s.duration),
              forcedLayoutMs: round(s.forcedStyleAndLayoutDuration ?? 0),
            }));
          push(longFrames, MAX_LONG, { t: round(e.startTime - t0), kind: 'long-frame', ms: round(e.duration), blockingMs: round(e.blockingDuration ?? 0), scripts, during: during(e.startTime, e.startTime + e.duration) });
        }
      }).observe({ type: 'long-animation-frame', buffered: true });
      loaf = true;
    } catch {
      // no Long Animation Frames (Safari, Firefox): gaps between animation frames instead
    }
    let last = performance.now();
    let second = last;
    let frames = 0;
    const tick = (ts: number) => {
      const gap = ts - last;
      if (!loaf && gap >= LONG_MS && !document.hidden) push(longFrames, MAX_LONG, { t: round(last - t0), kind: 'frame-gap', ms: round(gap), during: during(last, ts) });
      last = ts;
      frames += 1;
      if (ts - second >= 1000) {
        fps.push({ t: round(ts - t0), raf: round((frames * 1000) / (ts - second)), drawn: round((drawnThisSecond * 1000) / (ts - second)) });
        if (fps.length > 60) fps.shift();
        frames = 0;
        drawnThisSecond = 0;
        second = ts;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const sampleHeap = () => {
      const m = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      if (m) {
        heap.push({ t: now(), mb: Math.round(m.usedJSHeapSize / 1048576) });
        if (heap.length > 12) heap.shift();
      }
    };
    sampleHeap();
    window.setInterval(sampleHeap, 5000);
    document.addEventListener('visibilitychange', () => event('visibility', { hidden: document.hidden }));
  };

  function event(kind: string, detail: Record<string, unknown> = {}) {
    if (!on) return;
    start();
    push(events, MAX_EVENTS, { t: now(), kind, ...detail });
  }

  return {
    on,
    start,
    event,
    /** Marks an operation (world mount, compile, quality change…) so long frames during it name it. Returns the end. */
    begin(label: string): () => void {
      if (!on) return () => {};
      start();
      const span: Span = { label, start: performance.now(), end: Number.POSITIVE_INFINITY };
      spans.push(span);
      if (spans.length > 200) spans.shift();
      return () => {
        span.end = performance.now();
      };
    },
    /** One frame was actually drawn (the stage calls this; the fps history shows drawn vs animation frames). */
    drawn() {
      if (on) drawnThisSecond += 1;
    },
    provide(p: Providers) {
      Object.assign(providers, p);
    },
    snapshot() {
      const m = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
      const read = (f?: () => unknown) => {
        try {
          return f ? f() : null;
        } catch {
          return null;
        }
      };
      return {
        version: 1,
        takenAt: new Date().toISOString(),
        sinceLoadMs: now(),
        url: location.pathname + location.search,
        quality: read(providers.decision),
        renderer: read(providers.renderer),
        worldsMounted: read(providers.worlds),
        jsHeapMB: m ? { used: Math.round(m.usedJSHeapSize / 1048576), total: Math.round(m.totalJSHeapSize / 1048576), limit: Math.round(m.jsHeapSizeLimit / 1048576) } : null,
        jsHeapHistory: heap,
        fpsLast60s: fps,
        events,
        longFrames,
      };
    },
  };
}

export type Diag = ReturnType<typeof createDiag>;

function instance(): Diag {
  if (typeof window === 'undefined') return createDiag(false);
  const w = window as Window & { __diag?: Diag };
  if (!w.__diag) w.__diag = createDiag(new URLSearchParams(window.location.search).has('debug'));
  return w.__diag;
}

export const diag: Diag = instance();
