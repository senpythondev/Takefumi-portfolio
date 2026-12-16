import { LINKS } from '@/content/links';
import { getTranslations } from 'next-intl/server';
import type { SiteContent } from '@/content';
import { MailLinks } from '@/components/contact/MailLinks';
import { ProLinks } from './ProLinks';

/**
 * The header of every page (STORYBOARD v2.6, owner 2026-12-16): the name, the 30-second summary,
 * the three professional links (labels on wide screens, icons on phones) and the language switch.
 * Solid and quiet. On the home, a 2 px bar under it shows how far down the story the reader is
 * (`progress`; driven from the frame loop by src/lib/scroll/cinema-ui.ts, shown only with the cinema).
 */
export async function SiteHeader({
  locale,
  person,
  langHref,
  progress = false,
}: {
  locale: SiteContent['locale'];
  person: SiteContent['person'];
  /** The same page in the other language. */
  langHref: { href: string; locale: string };
  progress?: boolean;
}) {
  const t = await getTranslations('nav');
  const home = progress;
  return (
    <header className="site-header">
      <a className="skip-link" href="#main">
        {t('skip')}
      </a>
      <a className="site-brand" href={`/${locale}`}>
        {person.name}
      </a>
      <nav className="site-actions" aria-label={person.name}>
        {/* Phones show the short label; the full one stays the link's name (it contains the short one). */}
        <a className="action-summary" href={home ? '#summary' : `/${locale}#summary`}>
          <span className="label-long">{t('summary')}</span>
          <span className="label-short" aria-hidden="true">
            {t('summaryShort')}
          </span>
        </a>
        <ProLinks variant="header" mailHref={home ? '#contact' : `/${locale}#contact`} />
        <a className="action-lang" href={langHref.href} hrefLang={langHref.locale} lang={langHref.locale}>
          {t('switchLanguage')}
        </a>
      </nav>
      {progress ? (
        <div className="site-progress" aria-hidden="true">
          <span className="site-progress-bar" data-progress="" />
        </div>
      ) : null}
      <MailLinks />
    </header>
  );
}

export async function SiteFooter({ locale, home = false }: { locale: SiteContent['locale']; home?: boolean }) {
  const t = await getTranslations('footer');
  return (
    <footer className="site-footer">
      <ProLinks variant="footer" mailHref={home ? '#contact' : `/${locale}#contact`} />
      <p>{t('builtWith')}</p>
      <p>{t('rights')}</p>
      <p>
        {t('kanjiCredit')}
        <a href={LINKS.kanjivg} target="_blank" rel="noopener noreferrer">
          KanjiVG
        </a>
        {t('kanjiCreditRest')}
      </p>
    </footer>
  );
}
