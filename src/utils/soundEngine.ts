/**
 * 纯程序化钟表擒纵棘轮与十八瓣水晶模态泛音声景合成器（零外部音频资产，Web Audio 物理建模）：
 * 1) 丝杠/行星齿轮啮合棘轮咔哒声：严格因果绑定真实丝杠角位移增量 |ΔscrewAngle|（花停音止，快动密响）
 * 2) 18 瓣水晶竖琴泛音：五声音阶 + 玻璃晶体非整数倍模态频比 [1, 2.76, 5.4]
 * 3) 捏合谐振和弦与应激护核插销闭锁声
 */

const PENTATONIC_HZ = [
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66,// D6
  1318.51,// E6
  1567.98,// G6
  1760.0, // A6
];

class HorologicalCrystalSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private enabled = false;
  private lastTickAt = 0;
  private lastPetalChimeAt = 0;

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) {
      this.ensureContext();
    } else if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtor();
      const len = Math.max(256, Math.floor(this.ctx.sampleRate * 0.02));
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = this.noiseBuf.getChannelData(0);
      let s = 20261226;
      for (let i = 0; i < len; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        ch[i] = (s / 4294967296) * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  /** 行星齿轮/螺旋丝杠真实齿距棘轮微响 */
  playEscapementTick(speedNorm = 0.5, isAccent = false) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    if (now - this.lastTickAt < 0.026) return;
    this.lastTickAt = now;

    const jitter = Math.random() * 0.0025;
    const t0 = now + jitter;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((isAccent ? 3600 : 4200) + speedNorm * 950 + (Math.random() - 0.5) * 320, t0);
    bp.Q.setValueAtTime(isAccent ? 5.2 : 3.8, t0);

    const gain = ctx.createGain();
    const peak = Math.min(0.11, (isAccent ? 0.075 : 0.042) * (0.45 + 0.65 * speedNorm));
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.0016);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.014);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + 0.017);
  }

  /** 单枚冰晶花瓣被拨动时的模态晶振泛音 */
  playPetalHarmonic(petalIndex: number, intensity = 0.6) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastPetalChimeAt < 0.075) return;
    this.lastPetalChimeAt = now;

    const baseFreq = PENTATONIC_HZ[((petalIndex % PENTATONIC_HZ.length) + PENTATONIC_HZ.length) % PENTATONIC_HZ.length];
    const partials = [1.0, 2.756, 5.404];

    const master = ctx.createGain();
    const amp = Math.min(0.085, 0.032 + 0.048 * intensity);
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(amp, now + 0.008);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5800, now);
    master.connect(lp);
    lp.connect(ctx.destination);

    partials.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * ratio, now);
      g.gain.setValueAtTime(idx === 0 ? 0.72 : idx === 1 ? 0.20 : 0.08, now);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 1.42);
    });
  }

  /** 捏合释放时的黄金叶脉全花冠水晶共鸣泛音簇 */
  playResonanceBurst(strength = 0.8) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const chord = [587.33, 880.0, 1174.66, 1760.0];
    chord.forEach((freq, i) => {
      const t0 = ctx.currentTime + i * 0.045;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.042 * strength, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 1.95);
    });
  }

  /** 含羞应激护核时的低频青铜机械闭锁声 */
  playStartleLatch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, t0);
    osc.frequency.exponentialRampToValueAtTime(68, t0 + 0.11);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.12, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.16);
    this.playEscapementTick(1.0, true);
  }
}

export const soundEngine = new HorologicalCrystalSoundEngine();
