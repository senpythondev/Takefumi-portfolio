import { getTranslations } from 'next-intl/server';
import { ProLinks } from '@/components/layout/ProLinks';
import { EmailReveal } from './EmailReveal';

/**
 * The finale's contact card (owner, 2026-12-16): first in the drawer, large — the three professional
 * links, then the address (assembled in the browser) with its copy button. `#contact` is where the
 * e-mail buttons lead before the page runs, and without JavaScript (the note there says how to reach
 * me instead).
 */
export async function ContactCard() {
  const t = await getTranslations('pro');
  const tc = await getTranslations('contact');
  return (
    <section id="contact" className="contact-card" aria-labelledby="contact-title">
      <h2 id="contact-title" className="contact-card-title">
        {t('contactTitle')}
      </h2>
      <p className="contact-card-lead">{t('contactLead')}</p>
      <ProLinks variant="card" />
      <EmailReveal labels={{ copy: tc('copy'), copied: tc('copied'), noscript: tc('noscript') }} />
    </section>
  );
}
