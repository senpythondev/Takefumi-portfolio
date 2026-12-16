import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { getContent, metricLayers, metricMap, type Layer } from '@/content';
import { ACTS, isWorkId, type Act as ActDef } from '@/content/acts';
import { HOME_LAYERS } from '@/content/layer-ids';
import { COMPARE } from '@/content/results';
import { routing } from '@/i18n/routing';
import { LINKS, SCHEMA_ORG } from '@/content/links';
import { siteUrl } from '@/lib/site';
import { EvidenceController } from '@/components/evidence/EvidenceController';
import { EvidenceDialog } from '@/components/evidence/EvidenceDialog';
import { METRIC_HINT_ID } from '@/components/evidence/ids';
import { Hero } from '@/components/layers/Hero';
import type { RichContext } from '@/components/layers/RichText';
import { SiteFooter, SiteHeader } from '@/components/layout/SiteChrome';
import { Act } from '@/components/acts/Act';
import { ActCompare } from '@/components/acts/ActCompare';
import { ActIndex } from '@/components/acts/ActIndex';
import { Ledger, ledgerRows } from '@/components/acts/Ledger';
import { AuctionExtras, CareerOutro, CurrentExtras, DeepExtras, GentenExtras, PatentExtras, PhpExtras } from '@/components/acts/ActExtras';
import { workPath } from '@/components/acts/anchors';
import { PatentLive } from '@/components/acts/PatentLive';
import { FinaleDrawer } from '@/components/acts/FinaleDrawer';
import { StageLoader } from '@/three/StageLoader';
import { LayerTracker } from '@/lib/scroll/LayerTracker';
import { DebugHudLoader } from '@/components/debug/DebugHudLoader';

/**
 * The cinematic home (docs/STORYBOARD.md v2.6): ten sections. The hero and the split core as the
 * index (one passage), the six projects, 「経歴とスキル」 (the deep layers, the catch-up and the
 * bedrock in one) and the finale — each a pinned frame with its headline, two or three big numbers
 * and the link to its case study (/[locale]/work/[id], where the long texts live).
 * Everything here is server-rendered HTML; the 3D worlds behind are aria-hidden decoration.
 * Each metric's evidence lives on its own static page (/[locale]/evidence/[id]).
 */
export default async function Page({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const content = getContent(locale);
  const other = routing.locales.find((l) => l !== locale) ?? routing.defaultLocale;
  const tc = await getTranslations('confidence');
  const te = await getTranslations('evidence');
  const tcin = await getTranslations('cinema');
  const ctx: RichContext = {
    locale,
    metrics: metricMap(content),
    labels: {
      confidence: { measured: tc('measured'), approx: tc('approx'), reconstructed: tc('reconstructed') },
    },
  };

  const layers = new Map(content.layers.map((l) => [l.id, l]));
  const layerAt = (id: string) => layers.get(id as Layer['id']) as Layer;
  const surface = layerAt('surface');
  // The career section's catch-up durations: each captioned with the project it belongs to.
  const firstLayer = metricLayers(content);
  const projectCaptions = Object.fromEntries(
    (content.cinema.acts.deep.also ?? []).map((id) => {
      const metric = ctx.metrics.get(id);
      const project = layerAt(firstLayer.get(id) ?? 'catchup');
      return [id, `${project.title}：${metric?.label ?? ''}`];
    }),
  );

  // §13.3: the results ledger — the finale's list.
  const ledger = ledgerRows(content, ctx);
  // The home's layers (v2.6): nine bands; the deep layers' band is the career section.
  const homeLayers = HOME_LAYERS.map((id) => layerAt(id));
  const careerTitle = content.cinema.careerTitle;

  const extras = (act: ActDef, layer: Layer): ReactNode => {
    switch (act.id) {
      case 'current':
        return <CurrentExtras />;
      case 'genten':
        return <GentenExtras layer={layer} clash={content.cinema.gentenClash} />;
      case 'php-audit':
        return <PhpExtras />;
      case 'auction':
        return <AuctionExtras />;
      case 'patent':
        return <PatentExtras />;
      case 'deep':
        return <DeepExtras layer={layer} ctx={ctx} />;
      case 'next':
        return (
          <>
            <Ledger rows={ledger} ctx={ctx} />
            <a className="act-drawer-open" href="#finale-drawer">
              {tcin('openDrawer')} <span aria-hidden="true">↓</span>
            </a>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <>
      {/* The world behind the page: a poster until the 3D wall is drawn over it (src/three/world). */}
      <div className="world" data-world-slot="" aria-hidden="true">
        <div className="world-poster" />
        {/* §10-A: while the page loads, the strata are laid down from the oldest up (CSS only). */}
        <div className="world-sediment">
          <div className="world-sediment-cover" />
        </div>
        {/* Act 0: the borehole is drilled as the 3D loads (StageLoader sets --drill 0–1). */}
        <div className="world-drill" />
        <span className="world-drill-meter">
          {tcin('drilling')} <span data-drill-pct="">0%</span>
        </span>
      </div>
      {/* Person structured data: the same public facts as the page (name, role, GitHub, DEV) — no e-mail. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': SCHEMA_ORG,
            '@type': 'Person',
            name: content.person.name,
            alternateName: content.person.nameLatin,
            jobTitle: content.person.role,
            url: new URL(`/${locale}`, siteUrl()).toString(),
            sameAs: [LINKS.github, LINKS.devProfile],
            knowsLanguage: ['ja', 'en'],
          }).replace(/</g, '\\u003c'),
        }}
      />
      <SiteHeader locale={locale} person={content.person} langHref={{ href: `/${other}`, locale: other }} progress />
      <main id="main" tabIndex={-1} data-cursor-enter={tcin('enter')} data-cursor-read={tcin('read')}>
        <Hero layer={surface} person={content.person} ctx={ctx} nextAnchor="index" coreHeadline={content.cinema.coreHeadline} />
        <ActIndex layers={homeLayers} guide={content.cinema.indexGuide} locale={locale} titles={{ deep: careerTitle }} />
        {ACTS.filter((a) => a.layer && a.layer !== 'surface').map((act) => {
          const layer = layerAt(act.layer as string);
          const index = homeLayers.indexOf(layer);
          const career = act.id === 'deep';
          return (
            <Act
              key={act.id}
              act={act}
              layer={layer}
              index={index}
              copy={content.cinema.acts[act.id as keyof typeof content.cinema.acts]}
              ctx={ctx}
              work={isWorkId(act.id)}
              title={career ? careerTitle : undefined}
              minor={career ? { ids: content.cinema.acts.deep.also ?? [], captions: projectCaptions } : undefined}
              outro={career ? <CareerOutro bedrock={layerAt('bedrock')} /> : act.id === 'patent' ? <PatentLive /> : undefined}
              cases={career ? [{ href: workPath(locale, 'catchup'), label: layerAt('catchup').title }] : undefined}
              compare={act.id in COMPARE ? <ActCompare id={act.id} layer={layer} cinema={content.cinema} ctx={ctx} /> : undefined}
              after={act.id === 'next' ? <FinaleDrawer next={layer} surface={surface} ctx={ctx} /> : undefined}
            >
              {extras(act, layer)}
            </Act>
          );
        })}
      </main>
      {/* Filled only if the 3D could not be restored after two lost GPU contexts (src/three/boot.ts). */}
      <p className="stage-note" role="status" data-stage-note={tcin('stageNote')} />
      <SiteFooter locale={locale} home />
      <span id={METRIC_HINT_ID} hidden>
        {te('open')}
      </span>
      <EvidenceDialog />
      <EvidenceController />
      <LayerTracker />
      <StageLoader />
      <DebugHudLoader />
    </>
  );
}
