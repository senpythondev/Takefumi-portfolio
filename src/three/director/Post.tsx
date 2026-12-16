/**
 * Post-processing for the cinematic home (STORYBOARD v2.6 §3-4; owner, 2026-12-16): high tier only.
 *
 * One light bloom at half resolution, merged by the post-processing library with the grain and the
 * tone mapping into a single full-screen pass. No depth of field, no chromatic aberration, no grain
 * pulse (they cost several full-screen passes and were removed). The vignette is CSS on every tier
 * (`body::before` in globals.css), so the tiers without post-processing keep the same frame.
 *
 * Its own lazy chunk, loaded after the first frames, and only for a stage that started on high.
 * Below high it stays mounted but disabled (`enabled`): stepping back up compiles nothing, and the
 * director renders the scene directly meanwhile.
 */
import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, Noise, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode, type BloomEffect } from 'postprocessing';
import { useEffect, useRef } from 'react';
import { diag } from '@/lib/diag';
import { postLive } from './post-live';

export default function Post({ enabled, onReady }: { enabled: boolean; onReady: (ready: true) => void }) {
  const bloom = useRef<BloomEffect>(null);
  useEffect(() => {
    diag.event('post', { type: 'mounted' });
    onReady(true);
  }, [onReady]);
  useFrame(() => {
    if (bloom.current) bloom.current.intensity = 0.9 * postLive.bloom;
  }, 0);

  return (
    <EffectComposer enabled={enabled} multisampling={0} renderPriority={1}>
      <Bloom ref={bloom} mipmapBlur intensity={0.9} luminanceThreshold={0.55} luminanceSmoothing={0.3} resolutionScale={0.5} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.28} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
