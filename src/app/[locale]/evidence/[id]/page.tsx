import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getContent, metricLayers } from '@/content';
import { buildCharts } from '@/content/charts';
import { routing } from '@/i18n/routing';
import { evidenceHtml, getEvidenceLabels } from '@/components/evidence/evidence-html';
import { evidencePath, EVIDENCE_TITLE_ID } from '@/components/evidence/ids';
import { layerAnchor, workPath } from '@/components/acts/anchors';
import { isWorkId } from '@/content/acts';
import { SiteFooter, SiteHeader } from '@/components/layout/SiteChrome';
import { socialMeta } from '@/lib/social';
import { evidenceParams } from './params';

/**
 * One static page per metric (PM_REVIEW_07 §2-1): every number has its own URL, readable without
 * JS. The site's metric links point here; with JS the same content opens in a dialog instead.
 */
export const dynamicParams = false;

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return evidenceParams(params.locale);
}

export async function generateMetadata({ params }: PageProps<'/[locale]/evidence/[id]'>): Promise<Metadata> {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const content = getContent(locale);
  const metric = content.metrics.find((m) => m.id === id);
  if (!metric) return {};
  const t = await getTranslations({ locale, namespace: 'evidence' });
  const title = `${t('pageTitle', { label: metric.label })} — ${content.person.name}`;
  const description = metric.evidence.statement;
  return {
    title,
    description,
    alternates: {
      canonical: evidencePath(locale, id),
      languages: Object.fromEntries(routing.locales.map((l) => [l, evidencePath(l, id)])),
    },
    ...(await socialMeta(locale, { url: evidencePath(locale, id), title, description })),
  };
}

export default async function EvidencePage({ params }: PageProps<'/[locale]/evidence/[id]'>) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const content = getContent(locale);
  const metric = content.metrics.find((m) => m.id === id);
  if (!metric) notFound();
  const chart = metric.evidence.chart ? buildCharts(content)[metric.evidence.chart] : undefined;
  const html = evidenceHtml(metric, { labels: await getEvidenceLabels(locale), chart, heading: 'h1', titleId: EVIDENCE_TITLE_ID });
  const layer = metricLayers(content).get(id);
  const t = await getTranslations('evidence');
  const other = routing.locales.find((l) => l !== locale) ?? routing.defaultLocale;

  return (
    <>
      <SiteHeader locale={locale} person={content.person} langHref={{ href: evidencePath(other, id), locale: other }} />
      <main id="main" tabIndex={-1} className="evidence-page">
        <article className="evidence-panel" aria-labelledby={EVIDENCE_TITLE_ID} dangerouslySetInnerHTML={{ __html: html }} />
        <p className="evidence-back">
          {/* Back to where the number is told in full: its case study, or the home for the hero's numbers. */}
          <a href={layer && isWorkId(layer) ? workPath(locale, layer) : layer ? `/${locale}#${layerAnchor(layer)}` : `/${locale}`}>{t('back')}</a>
        </p>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
