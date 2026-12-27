import { useBlossomStore } from '../store/useBlossomStore';

/**
 * 3A 拆信程序化拟音合成器（Foley Audio Engine）：
 * - 零外部音频文件，纯 Web Audio API 物理包络建模
 * - 严格遵循全局静音开关（useBlossomStore.getState().soundEnabled）
 * - 时间轴毫秒级咬合：
 *   0.00s 按压沉音 + 0.12s 朱红火漆崩裂脆响 + 0.25s 碎蜡微磕
 *   0.45s 320g 手工厚棉纸折痕翻折低频沙沙摩擦
 *   1.05s 宣纸抽离丝绸内袋与袋口边缘纤维滑擦声
 *   2.35s 信纸空中展平落定时的极轻温润古编钟气音
 */
class CoutureEnvelopeFoleyEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private activeTimers: number[] = [];

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!useBlossomStore.getState().soundEnabled) return null;

    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtor();
      const len = Math.max(4096, Math.floor(this.ctx.sampleRate * 1.5));
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      let seed = 20261227;
      let pink0 = 0;
      let pink1 = 0;
      let pink2 = 0;
      for (let i = 0; i < len; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const white = (seed / 4294967296) * 2 - 1;
        pink0 = 0.99765 * pink0 + white * 0.099046;
        pink1 = 0.963 * pink1 + white * 0.2965164;
        pink2 = 0.57 * pink2 + white * 1.0526913;
        data[i] = Math.max(-1, Math.min(1, (pink0 + pink1 + pink2 + white * 0.18) * 0.22));
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  cancelScheduled(): void {
    if (typeof window !== 'undefined') {
      for (const id of this.activeTimers) {
        window.clearTimeout(id);
      }
    }
    this.activeTimers.length = 0;
  }

  /** 0.00s 指尖按压信封沉音 + 0.12s 脆蜡崩裂双瞬态 */
  playWaxPressAndCrack(): void {
    const ctx = this.getContext();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;

    // 1) 0.00s 指腹按压厚信封低频柔沉声
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(128, now);
    thudOsc.frequency.exponentialRampToValueAtTime(46, now + 0.085);
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(0.085, now + 0.008);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    thudOsc.connect(thudGain);
    thudGain.connect(ctx.destination);
    thudOsc.start(now);
    thudOsc.stop(now + 0.1);

    // 2) 0.12s 松香火漆脆裂主瞬态 + 0.165s 次级裂纹脆响
    const snaps = [
      { offset: 0.118, freq: 2850, q: 4.4, peak: 0.13, dur: 0.028 },
      { offset: 0.158, freq: 3920, q: 5.2, peak: 0.095, dur: 0.022 },
      { offset: 0.245, freq: 2150, q: 3.6, peak: 0.048, dur: 0.032 },
    ];

    for (const sn of snaps) {
      const t0 = now + sn.offset;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(900, t0);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(sn.freq, t0);
      bp.Q.setValueAtTime(sn.q, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(sn.peak, t0 + 0.0014);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + sn.dur);

      src.connect(hp);
      hp.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.start(t0, 0.05 + sn.offset, sn.dur + 0.01);
    }
  }

  /** 0.45s 高克重手工棉纸上盖翻折低频纤维柔韧声 */
  playCottonFlapTurn(): void {
    const ctx = this.getContext();
    if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t0);
    bp.frequency.exponentialRampToValueAtTime(860, t0 + 0.34);
    bp.frequency.exponentialRampToValueAtTime(510, t0 + 0.72);
    bp.Q.setValueAtTime(1.45, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.055, t0 + 0.14);
    g.gain.linearRampToValueAtTime(0.042, t0 + 0.44);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.76);

    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(t0, 0.12, 0.8);
  }

  /** 1.05s 宣纸信笺滑出丝绸内衬与棉纸袋口摩擦 + 1.75s 空中折痕舒展声 */
  playXuanSlideAndUnfold(): void {
    const ctx = this.getContext();
    if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime;

    // 抽纸滑擦段
    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = this.noiseBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1320, t0);
    bp.frequency.linearRampToValueAtTime(2180, t0 + 0.56);
    bp.Q.setValueAtTime(1.9, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.048, t0 + 0.12);
    g.gain.linearRampToValueAtTime(0.056, t0 + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);

    slideSrc.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    slideSrc.start(t0, 0.2, 0.76);

    // 空中宣纸中折线展开轻柔舒展声 (+0.68s)
    const t1 = t0 + 0.68;
    const unfoldSrc = ctx.createBufferSource();
    unfoldSrc.buffer = this.noiseBuf;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.setValueAtTime(960, t1);
    bp2.frequency.exponentialRampToValueAtTime(1540, t1 + 0.38);
    bp2.Q.setValueAtTime(1.6, t1);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t1);
    g2.gain.linearRampToValueAtTime(0.036, t1 + 0.11);
    g2.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.48);

    unfoldSrc.connect(bp2);
    bp2.connect(g2);
    g2.connect(ctx.destination);
    unfoldSrc.start(t1, 0.45, 0.52);
  }

  /** 2.35s 宣纸展平归正时的温润古编钟余韵气音 */
  playSettleWarmChime(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const t0 = ctx.currentTime;

    const partials = [
      { freq: 528.0, amp: 0.034, decay: 1.85 },
      { freq: 792.0, amp: 0.021, decay: 1.55 },
      { freq: 1056.0, amp: 0.011, decay: 1.25 },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(p.amp, t0 + 0.026);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.decay);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + p.decay + 0.04);
    }
  }
}

export const envelopeFoley = new CoutureEnvelopeFoleyEngine();
