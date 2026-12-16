/** The eleven layers, surface to the next layer (BRIEF §4). No imports: the 3D code uses this too. */
export const LAYER_IDS = [
  'surface',
  'current',
  'genten',
  'site-migration',
  'php-audit',
  'auction',
  'patent',
  'deep',
  'catchup',
  'bedrock',
  'next',
] as const;

export type LayerId = (typeof LAYER_IDS)[number];

/**
 * The bands of the home's core (STORYBOARD v2.6): the layers the home tells, surface to the next
 * layer. The deep layer's band stands for the merged 「経歴とスキル」 section (deep, catch-up, bedrock).
 */
export const HOME_LAYERS = ['surface', 'current', 'genten', 'site-migration', 'php-audit', 'auction', 'patent', 'deep', 'next'] as const satisfies readonly LayerId[];

export type HomeLayerId = (typeof HOME_LAYERS)[number];
