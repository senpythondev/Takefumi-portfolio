/**
 * The single WebGL stage (CLAUDE.md §3: one Canvas, one context). Loaded lazily via ./boot.
 *
 * - R3F `createRoot` on our own <canvas> instead of <Canvas>: only the classes in ./registry are
 *   bundled (3D base ≈ 196 KB gzip with Turbopack; <Canvas> would register all of three.js).
 * - The root scene belongs to the director (src/three/director): the wall, the hero core and the
 *   cinematic acts; on high through one post-processing pass (render priority 1), else directly.
 * - frameloop 'never': the effects bundle's single RAF loop calls `advance`, and only while
 *   something changes (owner, 2026-12-16).
 * - The tier adapts to the frame rate between the starting tier and `low` (./quality.ts), without
 *   rebuilding anything; it never becomes `static` because of the frame rate. A lost WebGL context
 *   is waited for, then the stage is recreated (boot.ts); static only after two failed restores.
 */
import { advance, createRoot, events, type ReconcilerRoot } from '@react-three/fiber';
import { lazy, Suspense, useMemo, useSyncExternalStore } from 'react';
import { HOME_LAYERS } from '@/content/layer-ids';
import { diag } from '@/lib/diag';
import { scrollLive, scrollStore } from '@/lib/scroll/store';
import type { FrameListener } from '@/lib/scroll/effects';
import { DPR_CAP, createAdaptiveQuality, type LiveQuality } from './quality';
import './registry';

export type StageEnd = 'static' | 'recreate';
export type StageHandle = { root: ReconcilerRoot<HTMLCanvasElement>; canvas: HTMLCanvasElement; dispose: (end?: StageEnd) => void };

/** The director of the cinematic home: its own lazy chunk (the scene, its shaders and timelines). */
const Director = lazy(() => import('./director/Director'));

function viewportSize() {
  return { width: window.innerWidth, height: window.innerHeight, top: 0, left: 0 };
}

function StageTree({ initial }: { initial: LiveQuality }) {
  const live = useSyncExternalStore(scrollStore.subscribe, () => scrollStore.get().quality, () => initial);
  const ids = useMemo(() => [...HOME_LAYERS], []);
  if (live === 'static' || live === 'pending') return null;
  return (
    <Suspense fallback={null}>
      <Director ids={ids} initial={initial} quality={live} />
    </Suspense>
  );
}

/** Nothing has changed for this long: the frame loop stops drawing (owner, 2026-12-16). */
const IDLE_MS = 1500;
/** A lost WebGL context has this long to come back before the attempt counts as failed. */
const RESTORE_WAIT_MS = 3000;
/** A context lost again this soon after a restore counts as a failed restore. */
const RELOSS_MS = 10_000;

export async function mountStage({
  quality,
  adaptive,
  addFrameListener,
  onContextFailure,
}: {
  quality: LiveQuality;
  adaptive: boolean;
  addFrameListener: (fn: FrameListener) => () => void;
  /** A lost WebGL context did not come back (boot.ts recreates the stage, or goes static after two). */
  onContextFailure: () => void;
}): Promise<StageHandle> {
  const canvas = document.createElement('canvas');
  canvas.className = 'stage-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.stage = '';
  document.body.appendChild(canvas);

  // `?dpr=0.5` renders at a reduced resolution (debugging, and tests on software-rendered WebGL).
  const dprParam = Number(new URLSearchParams(window.location.search).get('dpr'));
  const dprFor = (q: LiveQuality): number | [number, number] => (dprParam > 0 ? dprParam : [1, DPR_CAP[q]]);
  const debug = new URLSearchParams(window.location.search).has('debug');

  const root = createRoot(canvas);
  const endMount = diag.begin('stage:mount');
  // R3F's configure() resets every option it is not given (a new default camera, its own continuous
  // frame loop, a size measured from the canvas's parent: the whole page). So every later call passes
  // this same base, with the same camera object, and changes only dpr or size (fixed 2026-12-16: the
  // resize path had done this since Phase 3).
  const base = {
    events,
    frameloop: 'never' as const,
    gl: { antialias: quality === 'high', powerPreference: 'high-performance' as const, alpha: true },
    // The director's camera: the hero core is framed in a plane 10 units in front of it.
    camera: { fov: 30, position: [0, 0, 10] as [number, number, number], near: 0.1, far: 60 },
  };
  let dpr = dprFor(quality);
  let size = viewportSize();
  const reconfigure = () => root.configure({ ...base, dpr, size });
  await root.configure({
    ...base,
    dpr,
    size,
    onCreated: (state) => {
      // Content sits above the fixed canvas, so pointer events are read from the document.
      state.events.connect?.(document.body);
      state.setEvents({
        compute: (event, s) => {
          s.pointer.set((event.clientX / s.size.width) * 2 - 1, -(event.clientY / s.size.height) * 2 + 1);
          s.raycaster.setFromCamera(s.pointer, s.camera);
        },
      });
      const info = () => ({
        ...state.gl.info.memory,
        programs: state.gl.info.programs?.length ?? 0,
        calls: state.gl.info.render.calls,
        triangles: state.gl.info.render.triangles,
        points: state.gl.info.render.points,
        dpr: state.viewport.dpr,
        size: `${state.size.width}x${state.size.height}`,
      });
      diag.provide({ renderer: info });
      if (debug) {
        (window as unknown as { __stage: unknown }).__stage = { info, quality: () => scrollStore.get().quality };
        (window as unknown as { __world: unknown }).__world = { depth: 0, beam: 0 };
        // Debugging only: the scene, to look into a world from the console.
        (window as unknown as { __scene: unknown }).__scene = state.scene;
      }
    },
  });

  let disposed = false;
  const adapt = adaptive ? createAdaptiveQuality(quality) : null;
  const setQuality = (q: LiveQuality) => {
    scrollStore.set({ quality: q });
    dpr = dprFor(q);
    void reconfigure();
  };

  // Renderer/context creation and the first React render are separate tasks.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  scrollStore.set({ quality });
  root.render(<StageTree initial={quality} />);
  document.documentElement.dataset.stage = 'live';
  performance.mark('stage:live');
  endMount();
  adapt?.settle(performance.now(), 3000);

  // Draw only while something changes (owner, 2026-12-16; it was the low tier's rule only): the
  // scroll, the pointer, keys, a resize, a change of layer, or the director's springs still moving,
  // and for a short tail afterwards. An idle page, or a hidden tab, costs the device nothing.
  let lastActivity = performance.now();
  let drawing = true;
  let paused = false;
  const poke = () => {
    lastActivity = performance.now();
  };
  const ACTIVITY = ['scroll', 'pointermove', 'pointerdown', 'pointerup', 'keydown', 'wheel', 'touchstart', 'touchmove'] as const;
  for (const type of ACTIVITY) window.addEventListener(type, poke, { passive: true });
  const unsubscribe = scrollStore.subscribe(poke);
  const onVisibility = () => {
    if (!document.hidden) poke();
    adapt?.idle();
  };
  document.addEventListener('visibilitychange', onVisibility);
  // R3F takes the timestamp as it is given and hands it to every useFrame as the clock: it must be
  // in seconds. (Until 2026-11-20 milliseconds were passed: every `elapsed` and `delta` in the 3D was
  // 1000× too large — shader time raced and every spring ran at its per-frame cap.)
  const removeFrame = addFrameListener((ms) => {
    const now = performance.now();
    const active = !paused && !document.hidden && (now - lastActivity < IDLE_MS || scrollLive.settling);
    if (!active) {
      if (drawing) adapt?.idle();
      drawing = false;
      return;
    }
    drawing = true;
    advance(ms / 1000);
    diag.drawn();
    const change = adapt?.frame(now);
    if (change) {
      diag.event('quality', { ...change });
      setQuality(change.to);
    }
  });
  const onResize = () => {
    poke();
    size = viewportSize();
    void reconfigure();
  };
  window.addEventListener('resize', onResize);

  // A lost WebGL context (memory pressure, a GPU reset, a background tab on a phone): wait for the
  // browser to restore it and carry on; if it does not come back, the stage is recreated (boot.ts),
  // and only after two failed restores does the page become the static version.
  let restoreTimer = 0;
  let restoredAt = -Infinity;
  const fail = (why: string) => {
    window.clearTimeout(restoreTimer);
    if (disposed) return;
    diag.event('context', { type: 'restore-failed', why });
    onContextFailure();
  };
  const onContextLost = (e: Event) => {
    e.preventDefault();
    paused = true;
    diag.event('context', { type: 'lost' });
    if (performance.now() - restoredAt < RELOSS_MS) return fail('lost again within 10 s of a restore');
    restoreTimer = window.setTimeout(() => fail(`not restored within ${RESTORE_WAIT_MS / 1000} s`), RESTORE_WAIT_MS);
  };
  const onContextRestored = () => {
    window.clearTimeout(restoreTimer);
    restoredAt = performance.now();
    paused = false;
    poke();
    adapt?.settle(restoredAt, 3000);
    diag.event('context', { type: 'restored' });
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const handle: StageHandle = {
    root,
    canvas,
    dispose: (end = 'static') => {
      if (disposed) return;
      disposed = true;
      window.clearTimeout(restoreTimer);
      removeFrame();
      unsubscribe();
      for (const type of ACTIVITY) window.removeEventListener(type, poke);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      root.unmount();
      canvas.remove();
      // Recreating: the cinema layout stays; the new stage takes over the same page.
      if (end === 'recreate') return;
      scrollStore.set({ quality: 'static' });
      document.documentElement.dataset.stage = 'off';
      delete document.documentElement.dataset.world;
      // Without 3D the acts are the stacked poster-and-HTML version.
      delete document.documentElement.dataset.cinema;
      document.querySelector<HTMLElement>('.world')?.style.setProperty('--drill', '1');
      document.querySelector<HTMLElement>('.world')?.style.setProperty('--bore', '1');
    },
  };
  return handle;
}
