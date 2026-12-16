import { getTranslations } from 'next-intl/server';
import { LINKS } from '@/content/links';

/**
 * The three professional links (owner, 2026-12-16): technical articles on DEV, GitHub and e-mail.
 * Server-rendered HTML in four places — the header, the hero (under the availability badge), the
 * finale's contact card and the footer — so they cost nothing at first paint and shift nothing.
 *
 * The e-mail button is written as a link to the contact card (`#contact` on the home); `MailLinks` turns it into
 * the assembled `mailto:` in the browser, so the address never appears in the HTML (CLAUDE.md §1-2).
 * Without JavaScript it leads to the card's note.
 *
 * Accessible names: in the header the visible label is short (DEV, GitHub, メール / Email) and the
 * name is the full one, which contains it (WCAG 2.5.3); on phones the header shows the icons only.
 */
export type ProVariant = 'header' | 'hero' | 'card' | 'footer';

const ICON = {
  // The DEV logo (a rounded square with "DEV"), simplified to one path set.
  dev: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <rect x="1.5" y="4" width="21" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5.5 9h1.6a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H5.5zM12.8 9h-2.4v6h2.4M10.4 12h1.9M14.6 9l1.6 6 1.6-6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  // The GitHub mark (Octocat silhouette).
  github: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.44 9.8 8.21 11.39 .6 .11 .79 -.26 .79 -.58v-2.23c-3.34 .73 -4.03 -1.42 -4.03 -1.42 -.55 -1.39 -1.33 -1.76 -1.33 -1.76 -1.09 -.75 .08 -.73 .08 -.73 1.2 .08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49 1 .11 -.78 .42 -1.31 .76 -1.6 -2.67 -.31 -5.47 -1.34 -5.47 -5.93 0 -1.31 .47 -2.38 1.24 -3.22 -.12 -.3 -.54 -1.52 .12 -3.18 0 0 1.01 -.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29 -1.55 3.3 -1.23 3.3 -1.23 .65 1.65 .24 2.87 .12 3.18 .77 .84 1.23 1.91 1.23 3.22 0 4.61 -2.81 5.62 -5.48 5.92 .43 .37 .82 1.1 .82 2.22v3.29c0 .32 .19 .69 .8 .58C20.57 21.8 24 17.3 24 12c0 -6.63 -5.37 -12 -12 -12Z"
      />
    </svg>
  ),
  email: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <rect x="2.5" y="5" width="19" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

export async function ProLinks({ variant, mailHref = '#contact' }: { variant: ProVariant; mailHref?: string }) {
  const t = await getTranslations('pro');
  const te = await getTranslations('links');
  const short = variant === 'header';
  const items = [
    // The header's name starts with the visible "DEV": checkers drop the bracketed part of 「技術記事（DEV）」.
    { key: 'dev', href: LINKS.devProfile, name: t('devName'), label: short ? t('devShort') : t('dev'), external: true },
    { key: 'github', href: LINKS.github, name: t('github'), label: t('github'), external: true },
    { key: 'email', href: mailHref, name: t('email'), label: short ? t('emailShort') : t('email'), external: false },
  ] as const;
  return (
    <ul className={`pro-links pro-links-${variant}`} aria-label={variant === 'footer' || variant === 'header' ? t('label') : undefined}>
      {items.map((item) => (
        <li key={item.key}>
          <a
            className="pro-link"
            data-pro={item.key}
            data-mail={item.key === 'email' ? '' : undefined}
            href={item.href}
            target={item.external ? '_blank' : undefined}
            rel={item.external ? 'noopener noreferrer' : undefined}
            aria-label={short ? `${item.name}${item.external ? te('external') : ''}` : undefined}
          >
            {variant === 'footer' ? null : <span className="pro-link-icon">{ICON[item.key]}</span>}
            <span className="pro-link-text">{item.label}</span>
            {item.external && !short ? (
              <>
                <span className="sr-only">{te('external')}</span>
                <span className="pro-link-arrow" aria-hidden="true">
                  ↗
                </span>
              </>
            ) : null}
          </a>
        </li>
      ))}
    </ul>
  );
}
