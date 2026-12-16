import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

/**
 * Link previews (OGP / X) for one page. Next.js replaces the layout's whole `openGraph` object when a
 * page sets one, so every page builds the full block here: its own address, title and description,
 * and the shared image (a capture of the real hero, scripts/build-og.mjs).
 */
export async function socialMeta(
  locale: string,
  page: { url: string; title: string; description: string },
): Promise<Pick<Metadata, 'openGraph' | 'twitter'>> {
  const t = await getTranslations({ locale, namespace: 'meta' });
  const image = { url: `/media/og/${locale}.jpg`, width: 1200, height: 630, alt: t('ogAlt') };
  return {
    openGraph: {
      type: 'website',
      siteName: t('siteName'),
      title: page.title,
      description: page.description,
      url: page.url,
      locale: locale === 'ja' ? 'ja_JP' : 'en_US',
      alternateLocale: locale === 'ja' ? ['en_US'] : ['ja_JP'],
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: page.title, description: page.description, images: [image] },
  };
}
