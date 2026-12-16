'use client';

import { useEffect } from 'react';
import { mailtoHref } from '@/content/contact';

/**
 * Turns every e-mail button (`a[data-mail]`, src/components/layout/ProLinks.tsx) into the assembled
 * `mailto:` once the page runs, so the address is never written in the HTML (CLAUDE.md §1-2).
 * Before that, and without JavaScript, the buttons lead to the contact card.
 */
export function MailLinks() {
  useEffect(() => {
    const href = mailtoHref();
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-mail]')) a.href = href;
  }, []);
  return null;
}
