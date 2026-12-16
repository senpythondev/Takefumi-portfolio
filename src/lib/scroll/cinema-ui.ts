/**
 * The HTML side of the cinematic home (docs/STORYBOARD.md v2.6 §1, §3, §8.6–8.7). Loaded with the
 * effects bundle, only when the 3D runs (never for reduced motion or the static tier, where every
 * link is a plain anchor and every number is simply shown).
 *
 * - Flights: a link to an act (the index, the header's summary) jumps to the act's
 *   first frame — the same hub framing the index is in — and glides to the end of its entry, so the
 *   camera flies into the band's cut face. Focus then moves to the act's headline.
 * - The index: hovering or focusing a band's link tells the director which band to bring forward;
 *   clicking a band in 3D (the director's raycast) follows that band's link.
 * - Count-up (§3): an act's numbers count up when its result appears. The real value stays in the
 *   DOM; the counting copy is an aria-hidden overlay (`data-ticker`), and it ends on the exact text.
 * - Ripples (§8.6) on everything pressed, and the cursor that follows (§8.7, fine pointers only).
 * - The thin progress bar under the header (v2.6).
 */
import type Lenis from 'lenis';
import { ACTS } from '@/content/acts';
import { HOME_LAYERS } from '@/content/layer-ids';
import { scrollLive } from './store';
import type { FrameListener } from './effects';
import { tune } from './tune';
import { KANJI_STROKES } from '@/content/kanji-strokes';
import { Spring } from '@/three/director/motion';

/**
 * After the browser has painted its response to the current interaction (the ripple): the flight
 * (layout, Lenis, ScrollTrigger) then never delays that paint, which is what INP measures.
 */
function afterNextPaint(fn: () => void): void {
  requestAnimationFrame(() => setTimeout(fn, 0));
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);

export function startCinemaUi({ lenis, addFrameListener }: { lenis: Lenis; addFrameListener: (fn: FrameListener) => () => void }) {
  const cleanups: (() => void)[] = [];
  const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
    window.addEventListener(type, fn as EventListener, opts);
    cleanups.push(() => window.removeEventListener(type, fn as EventListener, opts));
  };
  const main = document.querySelector<HTMLElement>('main');

  // ── Flights ──
  const topOf = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
  const flyTo = (layer: string, then?: Element | null) => {
    if (layer === 'surface') {
      lenis.scrollTo(0, { duration: 1.6, easing: easeInOutCubic, force: true });
      return;
    }
    const index = ACTS.findIndex((a) => a.layer === layer);
    const act = ACTS[index];
    const section = act ? document.querySelector<HTMLElement>(`[data-act="${act.id}"]`) : null;
    if (!act || !section) return;
    const top = topOf(section);
    const length = (act.len / 100) * tune.length * window.innerHeight;
    scrollLive.jumpTo = index;
    lenis.scrollTo(top, { immediate: true, force: true });
    const target = then ? topOf(then) - 0.1 * window.innerHeight : top + (act.id === 'next' ? 0.4 : 0.155) * length;
    lenis.scrollTo(target, {
      duration: then ? 2.2 : 1.6,
      easing: easeInOutCubic,
      force: true,
      onComplete: () => {
        const focusTarget = then instanceof HTMLElement ? then : section.querySelector<HTMLElement>('.act-headline');
        if (focusTarget && !focusTarget.hasAttribute('tabindex')) focusTarget.setAttribute('tabindex', '-1');
        focusTarget?.focus({ preventScroll: true });
      },
    });
    history.replaceState(null, '', then?.id ? `#${then.id}` : `#layer-${layer}`);
  };

  on(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href^="#"]') as HTMLAnchorElement | null;
      const hash = link?.getAttribute('href') ?? '';
      const layer = /^#layer-([a-z-]+)$/.exec(hash)?.[1];
      if (link && layer && (HOME_LAYERS as readonly string[]).includes(layer)) {
        // Stopped here so Lenis's own anchor scrolling does not take the flight over.
        e.preventDefault();
        e.stopPropagation();
        afterNextPaint(() => flyTo(layer));
        return;
      }
      if (link && (hash === '#summary' || hash === '#finale-drawer' || hash === '#contact')) {
        e.preventDefault();
        e.stopPropagation();
        afterNextPaint(() => flyTo('next', document.querySelector(hash)));
        return;
      }
      // A band chosen in 3D (the director's raycast over the split core).
      if (!link && scrollLive.hub && scrollLive.pointerBand >= 0 && !(e.target as Element | null)?.closest?.('a, button, input, label, summary')) {
        const layer = HOME_LAYERS[scrollLive.pointerBand];
        if (layer === 'next' && document.querySelector('[data-act="next"][data-on]')) afterNextPaint(() => flyTo('next', document.querySelector('#finale-drawer')));
        else if (layer) afterNextPaint(() => flyTo(layer));
      }
    },
    { capture: true },
  );

  // ── The index: links tell the director which band to bring forward ──
  const bandOf = (el: Element | null): number => {
    const a = el?.closest?.('[data-band-link]') as HTMLAnchorElement | null;
    if (!a) return -1;
    return (HOME_LAYERS as readonly string[]).indexOf(a.dataset.bandLink ?? '');
  };
  on('pointerover', (e) => {
    scrollLive.linkBand = bandOf(e.target as Element);
  });
  on('focusin', (e) => {
    scrollLive.linkBand = bandOf(e.target as Element);
  });
  on('focusout', () => {
    scrollLive.linkBand = -1;
  });

  // ── 3-6: 確認 opens the sample document as a full page, watermarked in this browser (the viewer
  //    is its own chunk, fetched when the name field is first used) ──
  const nameInput = document.querySelector<HTMLInputElement>('[data-control="watermark"]');
  const confirm = document.querySelector<HTMLButtonElement>('[data-watermark-confirm]');
  const viewer = document.querySelector<HTMLDialogElement>('[data-doc-viewer]');
  if (nameInput && confirm && viewer) {
    const patent = nameInput.closest<HTMLElement>('section[data-act]');
    const sync = () => {
      confirm.disabled = nameInput.value.trim() === '';
    };
    const open = () => {
      const name = nameInput.value.trim().slice(0, 40);
      if (!name) return;
      void import('@/lib/watermark/viewer').then(({ openDocViewer }) => {
        patent?.setAttribute('data-viewing', '');
        lenis.stop();
        openDocViewer(viewer, name, () => {
          patent?.removeAttribute('data-viewing');
          lenis.start();
          confirm.focus({ preventScroll: true });
        });
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.isComposing) open();
    };
    nameInput.addEventListener('input', sync);
    nameInput.addEventListener('keydown', onKey);
    confirm.addEventListener('click', open);
    sync();
    cleanups.push(() => {
      nameInput.removeEventListener('input', sync);
      nameInput.removeEventListener('keydown', onKey);
      confirm.removeEventListener('click', open);
    });
  }

  // ── §10-G: today's date on the newest bed (the visitor's own clock; nothing is sent) ──
  const today = document.querySelector<HTMLElement>('[data-today]');
  if (today) {
    const d = new Date();
    today.textContent = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}　${today.dataset.label ?? ''}`;
  }

  // ── §10-C: the thread of evidence. A big number under the pointer (or focused) sends a thread of
  //    light into the rock (the director draws it); clicked with a pointer, the camera follows the
  //    thread for a moment and then the evidence opens as it always does. From the keyboard, and
  //    for every number that is not one of an act's big numbers, the evidence opens at once. ──
  const BIG = '.act-metric a.metric[data-metric]';
  const seedOf = (id: string) => [...id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 9973, 7);
  const aim = (el: Element | null) => {
    const link = el?.closest?.(BIG) as HTMLElement | null;
    if (!link) {
      scrollLive.thread = null;
      return null;
    }
    const r = link.getBoundingClientRect();
    scrollLive.thread = { x: r.left + r.width / 2, y: r.top + r.height / 2, seed: seedOf(link.dataset.metric ?? '') };
    return link;
  };
  on('pointerover', (e) => {
    if (e.pointerType === 'mouse') aim(e.target as Element);
  });
  on('focusin', (e) => {
    aim(e.target as Element);
  });
  on('focusout', () => {
    scrollLive.thread = null;
  });
  let following = false;
  on(
    'click',
    (e) => {
      if (following || e.defaultPrevented || e.detail === 0 || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = aim(e.target as Element);
      if (!link) return;
      e.preventDefault();
      e.stopPropagation();
      scrollLive.threadFollow = performance.now();
      window.setTimeout(() => {
        following = true;
        link.click(); // now the evidence opens (EvidenceController), exactly as without the thread
        following = false;
        if (!link.matches(':hover')) scrollLive.thread = null;
      }, 900);
    },
    { capture: true },
  );

  // ── Keyboard: a section's overlay is fixed to the screen and follows the story (v2.4), so focusing
  //    one of its links no longer scrolls the page there by itself: fly to that section. ──
  const onFocusIn = (e: FocusEvent) => {
    const target = e.target as HTMLElement | null;
    const section = target?.closest<HTMLElement>('.act-world:not(.act-next)');
    if (!section || !target?.closest('.act-frame') || !target.matches('a, button, input, select, textarea')) return;
    if (!target.matches(':focus-visible')) return;
    const here = scrollLive.acts[section.dataset.act ?? ''] ?? 0;
    if (here > 0 && here < 1) return;
    // Straight there (no flight, and the focus stays where the keyboard put it).
    const index = ACTS.findIndex((x) => x.id === section.dataset.act);
    const act = ACTS[index];
    if (!act) return;
    scrollLive.jumpTo = index;
    lenis.scrollTo(topOf(section) + 0.5 * (act.len / 100) * tune.length * window.innerHeight, { immediate: true, force: true });
  };
  document.addEventListener('focusin', onFocusIn);
  cleanups.push(() => document.removeEventListener('focusin', onFocusIn));

  // ── Headlines (§8.2): one span per character (English: per word), so the ink can come one at a
  //    time with the scroll. Only the cinema needs them, so they are made here, not in the HTML. ──
  const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
  const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
  for (const headline of document.querySelectorAll<HTMLElement>('.act-headline:not([data-inked])')) {
    let i = 0;
    const unit = (content: Node | string, cls = 'ink') => {
      const span = document.createElement('span');
      span.className = cls;
      span.style.setProperty('--i', String(i));
      span.append(content);
      i += 1;
      return span;
    };
    for (const node of [...headline.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent ?? '';
        const parts = JAPANESE.test(text) ? [...graphemes.segment(text)].map((g) => g.segment) : text.split(/(?<=\s)/);
        const frag = document.createDocumentFragment();
        for (const part of parts) if (part) frag.append(unit(part));
        node.replaceWith(frag);
      } else if (node instanceof HTMLElement && node.tagName !== 'WBR') {
        // A number: revealed as one unit, and it stays a real link.
        const holder = unit('', 'ink ink-metric');
        node.replaceWith(holder);
        holder.append(node);
      }
    }
    headline.setAttribute('data-inked', '');
  }

  // ── The brush of light (§10-B; v2.6: on the title card's mark only): the strokes, added here
  //    because only the cinema draws them. ──
  for (const mark of document.querySelectorAll<HTMLElement>('.act-card-kanji[data-kanji]')) {
    const strokes = KANJI_STROKES[mark.dataset.kanji ?? ''] ?? [];
    if (strokes.length === 0 || mark.querySelector('svg')) continue;
    mark.style.setProperty('--n', String(strokes.length));
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'kanji-strokes');
    svg.setAttribute('viewBox', '0 0 109 109');
    svg.setAttribute('focusable', 'false');
    strokes.forEach((d, i) => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('pathLength', '1');
      path.style.setProperty('--i', String(i));
      svg.append(path);
    });
    mark.append(svg);
  }
  cleanups.push(() => {
    for (const svg of document.querySelectorAll('.kanji-strokes')) svg.remove();
  });

  // ── Count-up when the result appears ──
  const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
  const counting = new Map<HTMLElement, { from: number; to: number; act: string; format: (v: number) => string }>();
  const startCount = (value: HTMLElement, id: string, act: string) => {
    const text = value.textContent ?? '';
    const numbers = text.match(NUMBER) ?? [];
    let format: ((v: number) => string) | null = null;
    let from = 0;
    let to = 0;
    if (id === 'site-migration-downtime') {
      // The stopwatch runs down from 20:00 and stops on the real figure (STORYBOARD act 3-3).
      to = Number(numbers[0] ?? 0);
      from = to;
      const minutes = to;
      format = (v) => `${String(Math.floor(minutes - v)).padStart(2, '0')}:${String(Math.floor(((minutes - v) % 1) * 60)).padStart(2, '0')}`;
      from = 0;
    } else if (numbers.length === 1 && Number((numbers[0] as string).replace(/,/g, '')) > 0) {
      const raw = numbers[0] as string;
      to = Number(raw.replace(/,/g, ''));
      const decimals = raw.includes('.') ? (raw.split('.')[1] ?? '').length : 0;
      const grouped = raw.includes(',');
      format = (v) => {
        const n = decimals ? v.toFixed(decimals) : String(Math.round(v));
        return text.replace(raw, grouped ? Number(n).toLocaleString('en-US') : n);
      };
    }
    if (!format) return;
    counting.set(value, { from, to, act, format });
  };
  const sections = [...document.querySelectorAll<HTMLElement>('section[data-act]')];
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const section = r.target as HTMLElement;
      const now = section.hasAttribute(r.attributeName ?? '');
      if (!now) {
        // The result has gone (scrolled on or back): its numbers show their real text again.
        if (r.attributeName === 'data-result') {
          for (const [el, c] of counting) {
            if (c.act !== section.dataset.act) continue;
            counting.delete(el);
            el.removeAttribute('data-ticker');
          }
        }
        continue;
      }
      if (r.attributeName === 'data-result') {
        for (const li of section.querySelectorAll<HTMLElement>('.act-metrics:not(.act-metrics-then) .act-metric')) {
          const v = li.querySelector<HTMLElement>('.metric-value');
          if (v) startCount(v, li.dataset.count ?? '', section.dataset.act ?? '');
        }
      }
    }
  });
  for (const s of sections) mo.observe(s, { attributes: true, attributeFilter: ['data-result'] });
  cleanups.push(() => mo.disconnect());

  // ── Ripples (§8.6): a soft ring of light from whatever was pressed. It starts when the press is
  //    let go, where the cursor's ring opens again (§11.2), so the two read as one motion. ──
  const ripples = Array.from({ length: 3 }, () => {
    const el = document.createElement('span');
    el.className = 'ripple';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    return el;
  });
  let nextRipple = 0;
  const PRESSABLE = 'a, button, .gate, input[type="range"], [data-band-link]';
  const pressableAt = (target: Element | null) => !!target?.closest?.(PRESSABLE) || (scrollLive.hub && scrollLive.pointerBand >= 0);
  let pressed = false;
  let pressedOn = false;
  on(
    'pointerdown',
    (e) => {
      pressed = true;
      pressedOn = pressableAt(e.target as Element | null);
    },
    { passive: true },
  );
  on(
    'pointerup',
    (e) => {
      pressed = false;
      if (!pressedOn) return;
      pressedOn = false;
      const el = ripples[nextRipple % ripples.length] as HTMLElement;
      nextRipple += 1;
      el.style.left = `${e.clientX}px`;
      el.style.top = `${e.clientY}px`;
      el.getAnimations().forEach((a) => a.cancel());
      el.animate(
        [
          { opacity: 0.85, transform: 'scale(0.08)' },
          { opacity: 0, transform: 'scale(1)' },
        ],
        { duration: 1400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    },
    { passive: true },
  );
  on('pointercancel', () => {
    pressed = false;
    pressedOn = false;
  });
  cleanups.push(() => ripples.forEach((r) => r.remove()));

  // ── The cursor that follows (§8.7, §11.2): fine pointers only; gone on touch and keyboard.
  //    A ring a little behind the pointer; over a band, a card or a button it is drawn toward it and
  //    takes a little of its shape; pressed, it closes, and opens again into the ripple. Soft and slow
  //    before anything else. (The comet tail was removed in v2.6: owner, 2026-12-16.) ──
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  let cursor: HTMLElement | null = null;
  let ring: HTMLElement | null = null;
  let labelEl: HTMLElement | null = null;
  const ptr = { x: -100, y: -100 };
  const cx = new Spring(-100, 13);
  const cy = new Spring(-100, 13);
  const size = new Spring(1, 9);
  const press = new Spring(1, 16);
  const pull = new Spring(0, 7);
  const sx = new Spring(1, 7);
  const sy = new Spring(1, 7);
  let hidden = true;
  let label = '';
  if (fine.matches) {
    cursor = document.createElement('div');
    cursor.className = 'cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.innerHTML = '<span class="cursor-ring"></span><span class="cursor-dot"></span><span class="cursor-label"></span>';
    document.body.appendChild(cursor);
    ring = cursor.querySelector<HTMLElement>('.cursor-ring');
    labelEl = cursor.querySelector<HTMLElement>('.cursor-label');
    cleanups.push(() => cursor?.remove());
  }
  const enterText = main?.dataset.cursorEnter ?? '';
  const readText = main?.dataset.cursorRead ?? '';
  let overLink: Element | null = null;
  // What the ring is drawn toward: only the thing under the pointer (pointerover), and only its own
  // box, read when the pointer moves onto it or moves (at most every 100 ms) — never in the frame
  // after the director has written to the page, and not while the page scrolls: a scroll only drops
  // the box until the pointer moves again. (The old scan of every link forced layouts of up to 188 ms
  // at 4x CPU, and reading one box on scroll still forced 92 ms: WORKLOG 2026-12-16.)
  const MAGNET = 'a[href], button:not([disabled]), .gate';
  type Box = { x: number; y: number; w: number; h: number };
  let magnet: HTMLElement | null = null;
  let box: Box | null = null;
  let boxAt = -1e9;
  const readBox = (force = false) => {
    const now = performance.now();
    if (!magnet || (!force && now - boxAt < 100)) return;
    boxAt = now;
    const r = magnet.getBoundingClientRect();
    const big = r.width > 0.6 * window.innerWidth || r.height > 0.5 * window.innerHeight;
    box = r.width < 4 || r.height < 4 || big ? null : { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  };
  on(
    'pointerover',
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(MAGNET) ?? null;
      magnet = el && el.closest('main, .site-header, .site-footer') ? el : null;
      box = null;
      readBox(true);
    },
    { passive: true },
  );
  on(
    'scroll',
    () => {
      box = null;
      boxAt = -1e9;
    },
    { passive: true },
  );
  on(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') {
        hidden = true;
        return;
      }
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      if (hidden) {
        cx.snap(ptr.x);
        cy.snap(ptr.y);
      }
      hidden = false;
      overLink = (e.target as Element | null)?.closest?.('a[href], button:not([disabled]), .gate') ?? null;
      readBox();
    },
    { passive: true },
  );
  on('keydown', () => {
    hidden = true;
  });
  on('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') hidden = true;
  });
  const onDocLeave = () => (hidden = true);
  document.documentElement.addEventListener('pointerleave', onDocLeave);
  cleanups.push(() => document.documentElement.removeEventListener('pointerleave', onDocLeave));
  // ── v2.6: the thin progress bar under the header — how far down the page the reader is. The
  //    page's height is read on resize only (a ResizeObserver), never in the frame; the frame reads
  //    scrollY (no layout) and writes one transform when it changed. ──
  const progressBar = document.querySelector<HTMLElement>('[data-progress]');
  let maxScroll = 1;
  const measureMax = () => {
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  };
  measureMax();
  const pageSize = new ResizeObserver(measureMax);
  pageSize.observe(document.body);
  cleanups.push(() => pageSize.disconnect());
  let progressAt = -1;
  let pointerShown = false;
  let lastFrame = 0;
  const written = new Map<string, string>();
  const put = (key: string, value: string, apply: () => void) => {
    if (written.get(key) === value) return;
    written.set(key, value);
    apply();
  };

  const removeFrame = addFrameListener((timeMs) => {
    // §9-3: the numbers count with the scroll (and back), not with a clock.
    for (const [el, c] of counting) {
      const t = scrollLive.revealAct === c.act ? scrollLive.reveal : 1;
      if (t >= 0.999) el.removeAttribute('data-ticker');
      else el.setAttribute('data-ticker', c.format(c.from + (c.to - c.from) * easeOutQuint(t)));
    }
    if (progressBar) {
      const at = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      if (Math.abs(at - progressAt) > 0.0005) {
        progressAt = at;
        progressBar.style.transform = `scaleX(${at.toFixed(4)})`;
      }
    }
    if (!cursor || !ring) return;
    const dt = Math.min(0.1, lastFrame ? (timeMs - lastFrame) / 1000 : 0.016);
    lastFrame = timeMs;

    // The nearest thing to press, and how strongly it draws the ring (within ~44 px of its edge).
    let near: Box | null = null;
    let amount = 0;
    const band = scrollLive.hub && scrollLive.pointerBand >= 0;
    if (!hidden) {
      if (box) {
        const dx = Math.max(0, Math.abs(ptr.x - box.x) - box.w / 2);
        const dy = Math.max(0, Math.abs(ptr.y - box.y) - box.h / 2);
        const d = Math.hypot(dx, dy);
        if (d < 44) {
          near = box;
          amount = 1 - d / 44;
        }
      }
      if (band && scrollLive.pointerBandAt) {
        near = { x: scrollLive.pointerBandAt[0], y: scrollLive.pointerBandAt[1], w: 60, h: 60 };
        amount = 1;
      }
    }
    const k = pull.step(near ? amount * amount * (3 - 2 * amount) : 0, dt);
    // Drawn toward it, never onto it: the ring stays nearer the pointer than the target.
    const tx = near ? ptr.x + (near.x - ptr.x) * 0.38 * k : ptr.x;
    const ty = near ? ptr.y + (near.y - ptr.y) * 0.38 * k : ptr.y;
    const x = cx.step(tx, dt);
    const y = cy.step(ty, dt);
    const overBand = band || (overLink?.matches?.('[data-band-link]') ?? false);
    const next = overBand ? enterText : overLink ? readText : '';
    const s = size.step(next ? 2.6 : 1, dt) * press.step(pressed ? 0.72 : 1, dt);
    // A little of the target's shape: wider over a wide link, taller over a tall one.
    const aspect = near && !next ? Math.min(2.2, Math.max(0.45, near.w / near.h)) : 1;
    const wx = sx.step(1 + 0.22 * k * (aspect > 1 ? Math.min(1, aspect - 1) : -Math.min(1, 1 / aspect - 1) * 0.5), dt);
    const wy = sy.step(1 + 0.22 * k * (aspect < 1 ? Math.min(1, 1 / aspect - 1) : -Math.min(1, aspect - 1) * 0.5), dt);
    if (next !== label) {
      label = next;
      if (labelEl) labelEl.textContent = label;
    }
    const lantern = window.scrollY < window.innerHeight * 0.8;
    put('hidden', String(hidden), () => cursor?.toggleAttribute('data-hidden', hidden));
    put('lantern', String(lantern), () => cursor?.toggleAttribute('data-lantern', lantern));
    put('label', String(!!label), () => cursor?.toggleAttribute('data-label', !!label));
    if (band !== pointerShown) {
      pointerShown = band;
      document.body.style.cursor = band ? 'pointer' : '';
    }
    const c = cursor;
    const r = ring;
    put('pos', `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`, () => (c.style.transform = written.get('pos') as string));
    put('ring', `scale(${(s * wx).toFixed(3)}, ${(s * wy).toFixed(3)})`, () => (r.style.transform = written.get('ring') as string));
  });
  cleanups.push(removeFrame);

  // §11.4: a click on bare rock drills it (its own small chunk, fetched once the page is idle).
  let stopDrill: (() => void) | null = null;
  let live = true;
  const loadDrill = () => {
    void import('./drill').then(({ startDrill }) => {
      if (live) stopDrill = startDrill(addFrameListener);
    });
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(loadDrill, { timeout: 4000 });
  else setTimeout(loadDrill, 2000);
  cleanups.push(() => {
    live = false;
    stopDrill?.();
  });

  return () => cleanups.forEach((f) => f());
}
