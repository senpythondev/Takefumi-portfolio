/**
 * Lazy entry point of the effects/3D layer, imported by StageLoader.
 * Loads in three separate steps (separate chunks, separate tasks) so no single long task is
 * created: quality decision (and the cinematic layout) → effects bundle (Lenis + GSAP) → 3D base
 * (three + R3F + drei).
 * The performance marks let tests attribute every chunk to its budget.
 */
import { diag } from '@/lib/diag';
import { scrollStore } from '@/lib/scroll/store';
import { decideQuality, type LiveQuality } from './quality';

/** Give the main thread back between steps so each step is its own, shorter task. */
function yieldToMain(): Promise<void> {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return s?.yield ? s.yield() : new Promise((resolve) => setTimeout(resolve, 0));
}

export async function boot(forced: string | null): Promise<void> {
  const decision = decideQuality(forced);
  diag.provide({ decision: () => ({ start: decision, now: scrollStore.get().quality }) });
  diag.event('quality-decision', { ...decision });
  if (new URLSearchParams(window.location.search).has('debug')) {
    (window as unknown as { __qualityDecision: unknown }).__qualityDecision = decision;
  }
  if (decision.quality === 'static') {
    // No 3D here (no WebGL2, software renderer): back to the stacked poster-and-HTML story.
    scrollStore.set({ quality: 'static' });
    const root = document.documentElement;
    root.dataset.stage = 'off';
    document.querySelector<HTMLElement>('.world')?.style.setProperty('--drill', '1');
    document.querySelector<HTMLElement>('.world')?.style.setProperty('--bore', '1');
    return;
  }
  // The 3D will run: the acts become pinned, before the scroll effects measure the page.
  document.documentElement.dataset.cinema = '';

  await yieldToMain();
  performance.mark('stage:effects');
  const { startEffects } = await import('@/lib/scroll/effects');
  await yieldToMain();
  const effects = startEffects();
  // The HTML side of the cinema: flights into the acts, the cursor, ripples, count-up.
  const { startCinemaUi } = await import('@/lib/scroll/cinema-ui');
  startCinemaUi(effects);

  await yieldToMain();
  performance.mark('stage:3d');
  // One import on purpose: importing 'three' on its own pulls in the whole namespace and defeats
  // tree-shaking (measured: 3D base 195.2 KB → 257.6 KB). A module's evaluation cannot be split.
  const { mountStage } = await import('./Stage');
  await yieldToMain();
  performance.mark('stage:scenes');
  // A forced tier (?quality=) is pinned for testing/debugging; add &adaptive=1 to let it adapt.
  const params = new URLSearchParams(window.location.search);
  const adaptive = forced === null || params.has('adaptive');

  // A lost WebGL context that does not come back: recreate the stage at the tier it had; after two
  // failed restores, the static version with a short note (owner, 2026-12-16).
  let failures = 0;
  const launch = async (quality: LiveQuality): Promise<void> => {
    let handle: Awaited<ReturnType<typeof mountStage>> | null = null;
    const onContextFailure = () => {
      failures += 1;
      const tier = scrollStore.get().quality;
      if (failures >= 2) {
        if (handle) handle.dispose('static');
        else staticPage();
        lightweightNote();
        diag.event('context', { type: 'static', failures });
        return;
      }
      handle?.dispose('recreate');
      for (const leftover of document.querySelectorAll('canvas[data-stage]')) leftover.remove();
      diag.event('context', { type: 'recreate', failures });
      void launch(tier === 'high' || tier === 'medium' || tier === 'low' ? tier : quality);
    };
    try {
      handle = await mountStage({ quality, adaptive, addFrameListener: effects.addFrameListener, onContextFailure });
    } catch (error) {
      // The context could not even be created (the GPU is gone): count it as a failed restore.
      diag.event('context', { type: 'create-failed', message: String(error) });
      onContextFailure();
    }
  };
  await launch(decision.quality);
}

/** The stacked poster-and-HTML version, when no stage is left to dispose. */
function staticPage(): void {
  for (const leftover of document.querySelectorAll('canvas[data-stage]')) leftover.remove();
  scrollStore.set({ quality: 'static' });
  const root = document.documentElement;
  root.dataset.stage = 'off';
  delete root.dataset.cinema;
  document.querySelector<HTMLElement>('.world')?.style.setProperty('--drill', '1');
  document.querySelector<HTMLElement>('.world')?.style.setProperty('--bore', '1');
}

/** The short note after the 3D gave way to the static version (its text is in the page: no strings here). */
function lightweightNote(): void {
  const note = document.querySelector<HTMLElement>('[data-stage-note]');
  if (note) note.textContent = note.dataset.stageNote ?? '';
}
