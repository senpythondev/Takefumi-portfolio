import { expect, test } from '@playwright/test';
import { EMAIL_PARTS, LINKS } from '../../src/content/links.ts';

/**
 * The professional links (owner, 2026-12-16) and the patent system's public site (the client's
 * permission, owner 2026-12-16). The e-mail address is assembled in the browser, never in the HTML.
 */
const ADDRESS = `${EMAIL_PARTS.user}@${EMAIL_PARTS.domain}`;
const NAMES = {
  ja: { dev: '技術記事（DEV）', github: 'GitHub', email: 'メールで相談する' },
  en: { dev: 'Articles on DEV', github: 'GitHub', email: 'Email me' },
} as const;

for (const locale of ['ja', 'en'] as const) {
  const names = NAMES[locale];

  test(`/${locale}: the three links in the header, the hero, the contact card and the footer`, async ({ page }) => {
    await page.goto(`/${locale}?quality=static`);
    const header = page.locator('.site-header');
    // Phones show icons only; the names stay for assistive technology.
    await expect(header.getByRole('link', { name: locale === 'ja' ? /^DEV の技術記事/ : /^Articles on DEV/ })).toHaveAttribute('href', LINKS.devProfile);
    await expect(header.getByRole('link', { name: /^GitHub/ })).toHaveAttribute('href', LINKS.github);
    await expect(header.getByRole('link', { name: names.email })).toBeVisible();

    // The hero: right under the availability badge, in this order.
    const hero = page.locator('.pro-links-hero');
    await expect(hero).toBeVisible();
    expect(await hero.locator('.pro-link-text').allTextContents()).toEqual([names.dev, names.github, names.email]);
    const badge = await page.locator('.hero-body > *').evaluateAll((els) => els.findIndex((e) => e.classList.contains('pro-links-hero')));
    expect(badge).toBeGreaterThan(0);

    // The contact card and the footer carry the same three.
    expect(await page.locator('.pro-links-card .pro-link-text').allTextContents()).toEqual([names.dev, names.github, names.email]);
    expect(await page.locator('.pro-links-footer .pro-link-text').allTextContents()).toEqual([names.dev, names.github, names.email]);

    // External links open in a new tab; every e-mail button has the assembled address.
    for (const a of await page.locator('a.pro-link[data-pro="dev"], a.pro-link[data-pro="github"]').all()) {
      await expect(a).toHaveAttribute('target', '_blank');
      await expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    }
    const mails = page.locator('a.pro-link[data-mail]');
    expect(await mails.count()).toBe(4);
    for (const a of await mails.all()) await expect(a).toHaveAttribute('href', `mailto:${ADDRESS}`);
  });

  test(`/${locale}: without JavaScript the e-mail buttons lead to the contact card, and the address is not in the HTML`, async ({ browser, request }) => {
    for (const path of [`/${locale}`, `/${locale}/work/patent`, `/${locale}/evidence/genten-acc-genten`]) {
      expect(await (await request.get(path)).text(), path).not.toContain(ADDRESS);
    }
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`/${locale}`);
    for (const a of await page.locator('a.pro-link[data-mail]').all()) await expect(a).toHaveAttribute('href', '#contact');
    await page.goto(`/${locale}/work/genten`);
    await expect(page.locator('.site-header a.pro-link[data-mail]')).toHaveAttribute('href', `/${locale}#contact`);
    await context.close();
  });

  test(`/${locale}: the patent system's public site, with the note, in the section and its case study`, async ({ page }) => {
    for (const path of [`/${locale}?quality=static`, `/${locale}/work/patent`]) {
      await page.goto(path);
      const link = page.locator('a.patent-live-link');
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute('href', LINKS.patentSystem);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(link).toContainText('mtl-research.com');
      await expect(page.locator('.patent-live-note')).toHaveText(locale === 'ja' ? 'クライアントの許可を得て掲載' : "Published with the client's permission");
    }
    // The other client's site stays off (NEXT_PUBLIC_ENABLE_PEGASUS_LINK).
    const other = new URL(LINKS.clientSite).host;
    for (const path of [`/${locale}`, `/${locale}/work/site-migration`]) {
      await page.goto(path);
      expect(await page.content(), path).not.toContain(other);
    }
  });
}

test('link previews: every page shares its own address (og:url = canonical)', async ({ page }) => {
  for (const path of ['/ja', '/en/work/genten', '/ja/work/patent', '/en/evidence/genten-acc-genten']) {
    await page.goto(path);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(canonical, path).toMatch(new RegExp(`${path.replace(/\//g, '\\/')}$`));
    await expect(page.locator('meta[property="og:url"]'), path).toHaveAttribute('content', canonical ?? '');
    await expect(page.locator('meta[property="og:image"]'), path).toHaveAttribute('content', /\/media\/og\/(ja|en)\.jpg$/);
  }
});
