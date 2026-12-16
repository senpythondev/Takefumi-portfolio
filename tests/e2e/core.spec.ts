import { expect, test } from '@playwright/test';
import { startStage } from './stage-helpers';

test.describe('header, progress bar, evidence extras, HUD', () => {
  test('the thin progress bar under the header follows the scroll (cinema only)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'once is enough');
    test.setTimeout(90_000);
    await page.goto('/ja?quality=low&dpr=0.4');
    await expect(page.locator('html')).toHaveAttribute('data-cinema', '');
    const bar = page.locator('.site-progress-bar[data-progress]');
    await expect(bar).toBeVisible({ timeout: 30_000 }).catch(() => undefined);
    const scale = () => bar.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
    await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2));
    await expect.poll(scale, { timeout: 15_000 }).toBeGreaterThan(0.4);
    await expect.poll(scale, { timeout: 15_000 }).toBeLessThan(0.6);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(scale, { timeout: 15_000 }).toBeLessThan(0.02);
  });

  test('the stacked version has no progress bar and no navigator', async ({ page }) => {
    await page.goto('/ja?quality=static');
    await expect(page.locator('.site-progress')).toBeHidden();
    await expect(page.locator('nav.core-nav, .depth-meter, [data-sound-toggle]')).toHaveCount(0);
  });

  test('Genten evidence shows a labelled chart, and the evidence link can be copied', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'clipboard permission flow covered on desktop');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/ja#ev-genten-acc-genten');
    const dialog = page.locator('dialog#evidence-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('svg[role="img"]')).toHaveAttribute('aria-label', /100%/);
    const copy = dialog.locator('button.evidence-copy');
    await expect(copy).toBeVisible();
    await copy.click();
    // The copied link is the evidence's own page (PM_REVIEW_07 §2-1), which works without JS.
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https?:\/\/[^/]+\/ja\/evidence\/genten-acc-genten$/);
  });

  test('the standalone evidence page has no copy button (its URL is the link)', async ({ page }) => {
    await page.goto('/ja/evidence/genten-acc-genten');
    await expect(page.locator('.evidence-figure')).toHaveText('100%');
    await expect(page.locator('button.evidence-copy')).toHaveCount(0);
  });

  test('without ?debug the HUD code is never downloaded (PM_REVIEW_05 §2-4)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'once is enough');
    test.setTimeout(60_000);
    const urls: string[] = [];
    page.on('response', (r) => r.request().resourceType() === 'script' && urls.push(r.url()));
    await page.goto('/ja?quality=low', { waitUntil: 'networkidle' });
    await startStage(page); // the stage loads on the first interaction, once the page listens
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.debug-hud')).toHaveCount(0);
    for (const url of urls) {
      const body = await (await page.request.get(url)).text();
      expect(body.includes('debug-hud'), `${url} must not contain the HUD`).toBe(false);
    }
  });

  test('?debug=1 HUD records 10 s and outputs JSON', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'once is enough');
    test.setTimeout(40_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/ja?debug=1');
    const hud = page.locator('.debug-hud');
    await expect(hud).toBeVisible();
    await hud.locator('button.debug-hud-measure').click();
    const out = hud.locator('textarea');
    await expect(out).toBeVisible({ timeout: 15_000 });
    const json = JSON.parse(await out.inputValue()) as { fpsAvg: number; durationMs: number; device: { dpr: number } };
    expect(json.durationMs).toBe(10_000);
    expect(json.fpsAvg).toBeGreaterThan(0);
    expect(json.device.dpr).toBeGreaterThan(0);
  });

  test('?debug=1 「ログをコピー」 copies the diagnostic log with every part the owner asked for', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'once is enough');
    test.setTimeout(120_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/ja?quality=low&dpr=0.4&debug=1');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'live', { timeout: 90_000 });
    const hud = page.locator('.debug-hud');
    await hud.locator('button.debug-hud-log').click();
    await expect(hud.locator('button.debug-hud-log')).toHaveText('ログをコピーしました');
    const log = JSON.parse(await page.evaluate(() => navigator.clipboard.readText())) as Record<string, unknown>;
    for (const key of ['quality', 'events', 'longFrames', 'fpsLast60s', 'jsHeapMB', 'renderer', 'worldsMounted', 'device', 'hud'])
      expect(log, `log.${key}`).toHaveProperty(key);
    // The renderer's memory (renderer.info) is there once the 3D runs.
    expect(log.renderer).toMatchObject({ geometries: expect.any(Number), textures: expect.any(Number), programs: expect.any(Number) });
  });
});
