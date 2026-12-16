import { HOME_LAYERS } from '@/content/layer-ids';

/**
 * The anchor of a layer's act on the home page (`#layer-<id>`); the evidence and case-study pages
 * link back to it. Catch-up and bedrock are told in 「経歴とスキル」 (the deep layer's section) on
 * the home since v2.6, so they lead there.
 */
export function layerAnchor(id: string): string {
  return `layer-${(HOME_LAYERS as readonly string[]).includes(id) ? id : 'deep'}`;
}

/** The case-study page of a layer (STORYBOARD v2.1 §6-1). */
export function workPath(locale: string, id: string): string {
  return `/${locale}/work/${id}`;
}
