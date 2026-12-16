import { getTranslations } from 'next-intl/server';
import { LINKS, displayHost } from '@/content/links';

/**
 * The live patent-disclosure system (owner, 2026-12-16: linked with the client's permission), in the
 * patent section's result and at the top of its case study, with the note that says so.
 */
export async function PatentLive() {
  const t = await getTranslations('pro');
  const te = await getTranslations('links');
  return (
    <p className="patent-live">
      <a className="patent-live-link" href={LINKS.patentSystem} target="_blank" rel="noopener noreferrer">
        {t('patentLive')}
        <span className="patent-live-host">{displayHost(LINKS.patentSystem)}</span>
        <span className="sr-only">{te('external')}</span>
        <span aria-hidden="true"> ↗</span>
      </a>
      <span className="patent-live-note">{t('patentNote')}</span>
    </p>
  );
}
