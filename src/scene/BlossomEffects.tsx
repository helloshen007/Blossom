import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';

/**
 * 超越原版 cosmic-portfolio 的 4x MSAA HalfFloat HDR 电影级后处理管线：
 * - multisampling={4}：消除钛金薄棱倒角、游标微刻度与全息晶核棱边的 1px 闪烁锯齿
 * - 7 级 mipmapBlur 选择性 HDR Bloom（严格限制 threshold=0.88, intensity=0.40，仅高亮核心产生光学柔晕，绝不过曝泛滥）
 * - ACES Filmic 色调映射 + 0.015 暗部胶片微粒（彻底消除 8-bit 深空色带） + 柔和光学暗角
 */
export function BlossomEffects() {
  return (
    <EffectComposer multisampling={4} enableNormalPass={false}>
      <Bloom
        mipmapBlur
        luminanceThreshold={0.88}
        luminanceSmoothing={0.22}
        intensity={0.40}
        radius={0.64}
        levels={7}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Noise premultiply={false} blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.015} />
      <Vignette offset={0.42} darkness={0.45} eskil={false} />
    </EffectComposer>
  );
}
