/**
 * The section worlds (STORYBOARD v2.6 §6-3): each is its own lazily loaded chunk. Only ONE world
 * is mounted at a time — the act on screen (owner, 2026-12-16; CLAUDE.md §3): everything else is
 * disposed to free GPU memory. The next world's code is fetched ahead and its CPU-side data
 * prepared at idle (`prepare`), but it is not mounted until the current one has gone. Hovering or
 * focusing a band in the index prefetches that band's world too, so a flight there is quick.
 */
import { Group, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { ACTS, beatsOf } from '@/content/acts';
import { diag } from '@/lib/diag';
import type { World, WorldContext, WorldFactory, Tier } from '../worlds/kit';

export type WorldId = 'current' | 'genten' | 'site-migration' | 'php-audit' | 'auction' | 'patent' | 'deep' | 'next';

// One import() per world, written out, so the bundler makes one chunk per world.
type WorldModule = { default: WorldFactory; prepare?: (tier: Tier) => unknown };

const LOADERS: Record<WorldId, () => Promise<WorldModule>> = {
  current: () => import('../worlds/current'),
  genten: () => import('../worlds/genten'),
  'site-migration': () => import('../worlds/site-migration'),
  'php-audit': () => import('../worlds/php-audit'),
  auction: () => import('../worlds/auction'),
  patent: () => import('../worlds/patent'),
  deep: () => import('../worlds/deep'),
  next: () => import('../worlds/finale'),
};

/** Next idle moment (Safari has no requestIdleCallback). */
function idle(fn: () => void) {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout: 1500 });
  else window.setTimeout(fn, 200);
}

export function isWorldId(id: string): id is WorldId {
  return id in LOADERS;
}

type Entry = { world: World | null; loading: Promise<void> | null; ready: boolean; disposed: boolean };

export function createWorldHost({
  scene,
  gl,
  camera,
  tier,
  tints,
  coreModel,
}: {
  scene: Scene;
  gl: WebGLRenderer;
  camera: PerspectiveCamera;
  /** The tier now: a world is built for the tier at the moment it is mounted. */
  tier: () => Tier;
  tints: Record<string, string>;
  coreModel: (bands: number) => Group;
}) {
  const modules = new Map<WorldId, Promise<WorldModule>>();
  const mounted = new Map<WorldId, Entry>();
  const prepared = new Map<string, unknown>();
  const root = new Group();
  root.name = 'worlds';

  const code = (id: WorldId) => {
    let m = modules.get(id);
    if (!m) {
      m = LOADERS[id]();
      modules.set(id, m);
      m.catch(() => modules.delete(id));
    }
    return m;
  };

  const mount = (id: WorldId) => {
    if (mounted.has(id)) return;
    const section = document.querySelector<HTMLElement>(`section[data-act="${id}"]`);
    if (!section) return;
    const entry: Entry = { world: null, loading: null, ready: false, disposed: false };
    mounted.set(id, entry);
    entry.loading = code(id).then(async ({ default: create }) => {
      if (entry.disposed) return;
      const end = diag.begin(`world:mount ${id}`);
      const t = tier();
      const scale = t === 'high' ? 1 : t === 'medium' ? 0.5 : 0.25;
      const act = ACTS.find((a) => a.id === id);
      const result = act ? beatsOf(act).result : 0.8;
      const ctx: WorldContext = { tier: t, gl, section, tint: tints[id] ?? '#988979', count: (n) => Math.max(8, Math.round(n * scale)), coreModel, result, prepared: prepared.get(`${id}:${t}`) };
      const world = create(ctx);
      world.group.name = id;
      entry.world = world;
      world.group.visible = false;
      root.add(world.group);
      await world.ready;
      if (entry.disposed) return end();
      // Compile its programs before it is needed (no compile at the moment it appears).
      world.group.visible = true;
      const endCompile = diag.begin(`world:compile ${id}`);
      await gl.compileAsync(world.group, camera).catch(() => undefined);
      endCompile();
      world.group.visible = false;
      entry.ready = true;
      end();
      diag.event('world', { type: 'mounted', id, tier: t });
    });
  };

  const release = (id: WorldId) => {
    const entry = mounted.get(id);
    if (!entry) return;
    entry.disposed = true;
    mounted.delete(id);
    if (entry.world) {
      root.remove(entry.world.group);
      entry.world.dispose();
    }
    diag.event('world', { type: 'released', id });
  };

  return {
    /** Adds the worlds' group to the scene (in an effect, never during a render). */
    attach() {
      if (!root.parent) scene.add(root);
    },
    /** Fetch the code, and prepare the world's CPU-side data at idle (no GPU work, nothing mounted). */
    prefetch(id: string) {
      if (!isWorldId(id)) return;
      void code(id)
        .then(({ prepare }) => {
          const t = tier();
          const key = `${id}:${t}`;
          if (!prepare || prepared.has(key)) return;
          prepared.set(key, null);
          idle(() => {
            const end = diag.begin(`world:prepare ${id}`);
            prepared.set(key, prepare(t));
            end();
          });
        })
        .catch(() => undefined);
    },
    /** Keep exactly these worlds mounted. */
    keep(ids: WorldId[]) {
      for (const id of ids) mount(id);
      for (const id of [...mounted.keys()]) if (!ids.includes(id)) release(id);
    },
    /** The world, once it is ready to be shown. */
    get(id: string): World | null {
      if (!isWorldId(id)) return null;
      const e = mounted.get(id);
      return e?.ready ? e.world : null;
    },
    mounted: () => [...mounted.entries()].filter(([, e]) => e.ready).map(([id]) => id),
    hideAll() {
      for (const e of mounted.values()) if (e.world) e.world.group.visible = false;
    },
    dispose() {
      for (const id of [...mounted.keys()]) release(id);
      scene.remove(root);
    },
  };
}
