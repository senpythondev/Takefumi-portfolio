import { StaticHtml } from '@/lib/static-html';
import { getTranslations } from 'next-intl/server';
import type { CSSProperties } from 'react';
import { ActStill } from '@/components/acts/ActStill';
import { InkText } from '@/components/acts/InkText';
import { layerAnchor } from '@/components/acts/anchors';
import type { Layer, SiteContent } from '@/content';
import { ACTS } from '@/content/acts';
import { phrases } from '@/components/text/Phrase';
import { BlockView } from './Blocks';
import { ProLinks } from '@/components/layout/ProLinks';
import { RichText, type RichContext } from './RichText';

/**
 * Layer 0 (surface) = acts 0–1 of the cinematic home (docs/STORYBOARD.md).
 *
 * - The catch copy is the LCP element: plain server-rendered text, no JS. It stays horizontal: it is
 *   one block with the name and the chips.
 * - With the cinema on (`html[data-cinema]`) the section is tall. The hero text scrolls away in the
 *   normal flow (it may be taller than a phone screen, so it is never pinned) and fades as it goes
 *   (`--hero-fade`); behind it the core is pulled out of the borehole and, straight after, splits into
 *   the index (v2.6: one passage). The act frame is pinned and holds the act headline, which appears
 *   like ink once the core lies still (`data-lit`, STORYBOARD v2.1 §8.2). The director drives both.
 * - Without it (no JS, reduced motion, static tier) the same story is stacked: hero, act headline,
 *   a still of the core.
 */
export async function Hero({ layer, person, ctx, nextAnchor, coreHeadline }: { layer: Layer; person: SiteContent['person']; ctx: RichContext; nextAnchor: string; coreHeadline: string }) {
  const tn = await getTranslations('nav');
  const tc = await getTranslations('cinema');
  const anchor = layerAnchor(layer.id);
  const firstView = layer.blocks.filter((b) => b.kind === 'chips' || b.kind === 'availability');
  const act = ACTS[0] as (typeof ACTS)[number];

  return (
    <section
      id={anchor}
      className="layer layer-surface act act-surface"
      data-layer={layer.id}
      data-act="surface"
      data-side={act.side ?? undefined}
      aria-labelledby={`${anchor}-title`}
      style={{ '--len': act.len } as CSSProperties}
    >
      {/* §10-G: today's date on the thin glowing bed just under the surface. Filled in the browser
          from the visitor's own clock (cinema-ui.ts); decorative, and never sent anywhere. */}
      <p className="today-layer needs-cinema" data-today="" data-label={tc('todayLayer')} aria-hidden="true" />
      {/* Server-only HTML (src/lib/static-html.tsx): React is handed one string for each part. */}
      <StaticHtml className="hero-content" data-hero-content="">
        <header className="hero-header">
          <h1 id={`${anchor}-title`}>
            <span className="hero-name">{person.name}</span>
            {person.name !== person.nameLatin ? (
              <span className="hero-name-latin" lang="en">
                {person.nameLatin}
              </span>
            ) : null}
            <span className="hero-role">{person.role}</span>
          </h1>
          <p className="hero-copy">{phrases(layer.title)}</p>
          <p className="hero-lead">
            <RichText text={layer.lead} ctx={ctx} />
          </p>
        </header>
        <div className="hero-body">
          {firstView.map((block, i) => (
            <BlockView key={i} block={block} ctx={ctx} id={`${anchor}-b${i}`} />
          ))}
          {/* Right under the availability badge: the three professional links (owner, 2026-12-16). */}
          <ProLinks variant="hero" />
        </div>
        <p className="dig">
          <a href={`#${nextAnchor}`}>
            {tn('dig')} <span aria-hidden="true">↓</span>
          </a>
        </p>
      </StaticHtml>
      <StaticHtml className="act-frame">
        <div className="act-head">
          <h2 className="act-headline" id="act-core-title" tabIndex={-1} data-act-headline="surface">
            <InkText text={coreHeadline} ctx={ctx} />
          </h2>
        </div>
      </StaticHtml>
      <ActStill name="surface" />
    </section>
  );
}
