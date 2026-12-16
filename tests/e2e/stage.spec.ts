import { expect, test, type Page } from '@playwright/test';
import { expectStageOff, startStage } from './stage-helpers';

type Info = { geometries: number; textures: number; programs: number; calls: number };

const info = (page: Page) => page.evaluate(() => (window as unknown as { __stage: { info: () => Info } }).__stage.info());

/** Through every act, stopping in the middle of each (where its world is on screen). */
async function scrollThrough(page: Page, direction: 'down' | 'up') {
  const ids = await page.locator('section[data-act]').evaluateAll((els) => els.map((e) => e.getAttribute('data-act') as string));
  for (const id of direction === 'down' ? ids : [...ids].reverse()) {
    await page.locator(`section[data-act="${id}"]`).evaluate((el) => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top + Math.max(0, (el as HTMLElement).offsetHeight - window.innerHeight) * 0.45);
    });
    await page.waitForTimeout(400);
  }
  if (direction === 'up') await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
}

// The stage is forced on with the `low` tier: test machines render WebGL in software, where the
// full-screen wall shader of the higher tiers takes seconds per frame and starves every other test.
// (Real visitors on a software renderer get the static tier and no 3D at all.) `dpr=0.4` renders at
// reduced resolution for the same reason: these tests check the stage's mechanics, not its pixels.
test.describe('3D stage', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'stage tests run once, on the desktop project');
  });

  test('mounts one canvas / one WebGL context, without console errors', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/ja?quality=low&dpr=0.4&debug=1');
    await startStage(page); // the stage loads on the first interaction, once the page listens
    await expect(page.locator('canvas')).toHaveCount(1);
    await expect.poll(async () => (await info(page)).geometries, { timeout: 10_000 }).toBeGreaterThan(0);
    await scrollThrough(page, 'down');
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('scrolling top → bottom → top three times does not grow GPU resources', async ({ page }) => {
    // Six full passes over the acts with software-rendered WebGL, through the cinematic acts (the
    // director's frames compete with each scroll step for the main thread): ~1 min locally, more
    // than 150 s on a slow CI runner with parallel workers (CI run 44502457619). Only the time limit
    // changed; the GPU resource assertions are the same.
    test.setTimeout(300_000);
    await page.goto('/ja?quality=low&dpr=0.4&debug=1');
    await startStage(page); // the stage loads on the first interaction, once the page listens
    // three.js counts resources once uploaded; offscreen neighbours upload on first view.
    // So the reference is the steady state after one full round trip, not the first paint.
    await scrollThrough(page, 'down');
    await scrollThrough(page, 'up');
    await page.waitForTimeout(2000);
    const steady = await info(page);
    // Back at the top only the core's own resources remain (wall, bands, dust, particles, the
    // holograms): the section worlds were disposed as they were left.
    expect(steady.geometries).toBeLessThanOrEqual(24);
    for (let i = 0; i < 2; i += 1) {
      await scrollThrough(page, 'down');
      // One world is mounted at a time (CLAUDE.md §3, owner 2026-12-16).
      expect((await info(page)).geometries).toBeLessThanOrEqual(90);
      await scrollThrough(page, 'up');
      await page.waitForTimeout(2000);
    }
    await expect
      .poll(async () => {
        const now = await info(page);
        return [now.geometries, now.textures, now.programs];
      }, { timeout: 10_000 })
      .toEqual([steady.geometries, steady.textures, steady.programs]);
  });

  test('auto-adjust: under heavy CPU throttling the stage steps down to low and stays there — never static', async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/ja?quality=medium&dpr=0.4&adaptive=1&debug=1');
    await startStage(page);
    const tier = () => page.evaluate(() => (window as unknown as { __stage: { quality: () => string } }).__stage.quality());
    const cdp = await page.context().newCDPSession(page);
    // 20×: the slowdown must be unambiguous on any machine (owner, 2026-12-16: a dip never means static).
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
    // The stage only draws (and so only measures) while the visitor is doing something.
    await expect(async () => {
      await page.mouse.move(100 + Math.random() * 400, 200 + Math.random() * 200);
      expect(await tier()).toBe('low');
    }).toPass({ timeout: 90_000 });
    // Still under load, well past the 8 s between changes: the floor is low; the canvas stays.
    const until = Date.now() + 15_000;
    while (Date.now() < until) {
      await page.mouse.move(100 + Math.random() * 400, 200 + Math.random() * 200);
      await page.waitForTimeout(250);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    expect(await tier()).toBe('low');
    await expect(page.locator('canvas')).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'live');
    await expect(page.locator('html')).toHaveAttribute('data-cinema', '');
    // The reason is in the diagnostic log.
    const events = await page.evaluate(() => (window as unknown as { __diag: { snapshot: () => { events: { kind: string; to?: string; reason?: string }[] } } }).__diag.snapshot().events);
    expect(events.filter((e) => e.kind === 'quality' && e.to === 'low').map((e) => e.reason)).toEqual([expect.stringMatching(/fps/)]);
    expect(events.some((e) => e.kind === 'quality' && e.to === 'static')).toBe(false);
    expect(errors).toEqual([]);
  });

  test('a lost WebGL context that comes back: the same canvas carries on', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/ja?quality=low&dpr=0.4&debug=1');
    await startStage(page);
    await page.evaluate(async () => {
      const canvas = document.querySelector('canvas[data-stage]') as HTMLCanvasElement;
      canvas.dataset.first = '';
      const lose = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
      lose?.loseContext();
      await new Promise((r) => setTimeout(r, 600));
      lose?.restoreContext();
    });
    await page.waitForTimeout(4_000); // past the 3 s a restore is given
    await page.mouse.move(300, 300);
    await expect(page.locator('canvas[data-stage][data-first]')).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'live');
    const kinds = await page.evaluate(() =>
      (window as unknown as { __diag: { snapshot: () => { events: { kind: string; type?: string }[] } } }).__diag
        .snapshot()
        .events.filter((e) => e.kind === 'context')
        .map((e) => e.type),
    );
    expect(kinds).toEqual(['lost', 'restored']);
    await expect(page.locator('[data-stage-note]')).toBeEmpty();
    expect(errors).toEqual([]);
  });

  test('a context that does not come back: recreated once, then the static version with a note', async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/ja?quality=low&dpr=0.4&debug=1');
    await startStage(page);
    const lose = () =>
      page.evaluate(() => {
        const canvas = document.querySelector('canvas[data-stage]:not([data-lost])') as HTMLCanvasElement;
        canvas.dataset.lost = '';
        canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      });
    await lose();
    // First failure: a new canvas and renderer, at the same tier; the 3D goes on.
    await expect(page.locator('canvas[data-stage]:not([data-lost])')).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator('canvas[data-stage][data-lost]')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'live', { timeout: 60_000 });
    await expect(page.locator('[data-stage-note]')).toBeEmpty();
    await lose();
    // Second failure: the static version, and the short note.
    await expect(page.locator('canvas')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'off');
    await expect(page.locator('html')).not.toHaveAttribute('data-cinema');
    await expect(page.locator('[data-stage-note]')).toHaveText('軽量表示に切り替えました（再読み込みで元に戻ります）');
    await expect(page.locator('section[data-layer="genten"] h2')).toBeVisible();
  });

  test('?quality=static loads no 3D at all', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => r.resourceType() === 'script' && scripts.push(r.url()));
    await page.goto('/ja?quality=static', { waitUntil: 'networkidle' });
    await expectStageOff(page); // decided after hydration, so the interaction below is a real test
    await page.mouse.move(10, 10);
    await page.waitForTimeout(1500);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await page.evaluate(() => performance.getEntriesByName('stage:start').length)).toBe(0);
  });
});

test('reduced motion loads no 3D, Lenis or GSAP', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'reduced-motion', 'only with prefers-reduced-motion');
  await page.goto('/ja', { waitUntil: 'networkidle' });
  await expectStageOff(page);
  await page.mouse.move(10, 10);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(1500);
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(await page.evaluate(() => performance.getEntriesByName('stage:start').length)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.classList.contains('lenis'))).toBe(false);
});
