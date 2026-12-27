/**
 * 纯程序化钟表擒纵棘轮与十八瓣水晶模态泛音声景合成器（零外部音频资产，Web Audio 物理建模）：
 * 1) 丝杠/行星齿轮啮合棘轮咔哒声：严格因果绑定真实丝杠角位移增量 |ΔscrewAngle|（花停音止，快动密响）
 * 2) 18 瓣水晶竖琴泛音：五声音阶 + 玻璃晶体非整数倍模态频比 [1, 2.756, 5.404]
 * 3) 捏合谐振和弦与应激护核插销闭锁声
 * 4) 十八瓣拆解气动解锁音、单瓣空间飞行晶振滑音与归位咬合棘轮音（平滑增益包络防爆音）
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
  private lastFlightAt = 0;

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
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtor();
      const len = Math.max(256, Math.floor(this.ctx.sampleRate * 0.25));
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
    if (now - this.lastTickAt < 0.022) return;
    this.lastTickAt = now;

    const jitter = Math.random() * 0.0025;
    const t0 = now + jitter;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      (isAccent ? 3600 : 4200) + speedNorm * 950 + (Math.random() - 0.5) * 320,
      t0,
    );
    bp.Q.setValueAtTime(isAccent ? 5.2 : 3.8, t0);

    const gain = ctx.createGain();
    const peak = Math.min(0.11, (isAccent ? 0.075 : 0.042) * (0.45 + 0.65 * speedNorm));
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.0016);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.014);
    gain.gain.linearRampToValueAtTime(0, t0 + 0.016);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      gain.disconnect();
    };
    src.start(t0, 0, 0.018);
  }

  /** 单枚冰晶花瓣被拨动时的模态晶振泛音 */
  playPetalHarmonic(petalIndex: number, intensity = 0.6) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastPetalChimeAt < 0.075) return;
    this.lastPetalChimeAt = now;

    const baseFreq =
      PENTATONIC_HZ[((petalIndex % PENTATONIC_HZ.length) + PENTATONIC_HZ.length) % PENTATONIC_HZ.length];
    const partials = [1.0, 2.756, 5.404];

    const master = ctx.createGain();
    const amp = Math.min(0.085, 0.032 + 0.048 * intensity);
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(amp, now + 0.008);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 1.32);
    master.gain.linearRampToValueAtTime(0, now + 1.36);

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
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
        if (idx === partials.length - 1) {
          master.disconnect();
          lp.disconnect();
        }
      };
      osc.start(now);
      osc.stop(now + 1.40);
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
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.85);
      g.gain.linearRampToValueAtTime(0, t0 + 1.90);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(t0);
      osc.stop(t0 + 1.94);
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
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
    g.gain.linearRampToValueAtTime(0, t0 + 0.145);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + 0.155);
    this.playEscapementTick(1.0, true);
  }

  /** 花瓣拆解气动解锁音：精密插销脱扣 + 带通微气动泄压 */
  playPneumaticUnlock() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime;

    // 1) 微气动泄压丝声
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, t0);
    bp.frequency.exponentialRampToValueAtTime(920, t0 + 0.21);
    bp.Q.setValueAtTime(2.6, t0);

    const gNoise = ctx.createGain();
    gNoise.gain.setValueAtTime(0.0001, t0);
    gNoise.gain.linearRampToValueAtTime(0.055, t0 + 0.015);
    gNoise.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.21);
    gNoise.gain.linearRampToValueAtTime(0, t0 + 0.23);

    src.connect(bp);
    bp.connect(gNoise);
    gNoise.connect(ctx.destination);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      gNoise.disconnect();
    };
    src.start(t0, 0, 0.24);

    // 2) 钛金铰链脱扣短促泛音
    const osc = ctx.createOscillator();
    const gOsc = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, t0);
    osc.frequency.exponentialRampToValueAtTime(1180, t0 + 0.085);
    gOsc.gain.setValueAtTime(0.0001, t0);
    gOsc.gain.linearRampToValueAtTime(0.048, t0 + 0.008);
    gOsc.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    gOsc.gain.linearRampToValueAtTime(0, t0 + 0.24);
    osc.connect(gOsc);
    gOsc.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gOsc.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + 0.25);
  }

  /** 单瓣空间飞行晶振滑音：克制的晶体频率滑移 */
  playPetalFlightGlide(petalIndex = 0, upward = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    if (t0 - this.lastFlightAt < 0.09) return;
    this.lastFlightAt = t0;

    const base =
      PENTATONIC_HZ[((petalIndex % PENTATONIC_HZ.length) + PENTATONIC_HZ.length) % PENTATONIC_HZ.length];
    const target = upward ? base * 1.25 : base * 0.84;

    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, t0);
    osc.frequency.exponentialRampToValueAtTime(target, t0 + 0.28);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3400, t0);

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.036, t0 + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
    g.gain.linearRampToValueAtTime(0, t0 + 0.36);

    osc.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      lp.disconnect();
      g.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + 0.38);
  }

  /** 花瓣归位咬合棘轮音：双段精密锁止 + 温暖五度和鸣 */
  playReassembleLatch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime;

    // 1) 主轴齿轮啮合收尾微震（连续 2 枚短促钢齿咬合脉冲）
    for (let k = 0; k < 2; k++) {
      const start = t0 + k * 0.022;
      const len = Math.floor(ctx.sampleRate * 0.018);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 18.0);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = k === 0 ? 2900 : 2100;
      bp.Q.value = 3.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.065, start);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.016);
      g.gain.linearRampToValueAtTime(0, start + 0.018);
      src.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      };
      src.start(start);
      src.stop(start + 0.02);
    }

    // 2) 重型机械底盘落锁低频闷响（无旋律、纯机械质量感）
    const thudStart = t0 + 0.038;
    const thud = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gThud = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(118, thudStart);
    thud.frequency.exponentialRampToValueAtTime(42, thudStart + 0.085);
    lp.type = 'lowpass';
    lp.frequency.value = 240;

    gThud.gain.setValueAtTime(0.0001, thudStart);
    gThud.gain.linearRampToValueAtTime(0.11, thudStart + 0.006);
    gThud.gain.exponentialRampToValueAtTime(0.0001, thudStart + 0.12);
    gThud.gain.linearRampToValueAtTime(0, thudStart + 0.13);

    thud.connect(lp);
    lp.connect(gThud);
    gThud.connect(ctx.destination);
    thud.onended = () => {
      thud.disconnect();
      lp.disconnect();
      gThud.disconnect();
    };
    thud.start(thudStart);
    thud.stop(thudStart + 0.14);
  }

  /** 粒子重塑声效（保留方法名兼容旧调用，纯轻柔风切无幼稚琶音） */
  playBreathBloom() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime;

    const dur = 0.72;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI) * Math.pow(1 - i / len, 0.55);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, t0);
    bp.frequency.exponentialRampToValueAtTime(2400, t0 + 0.3);
    bp.frequency.exponentialRampToValueAtTime(850, t0 + dur);
    bp.Q.value = 1.6;
    const gNoise = ctx.createGain();
    gNoise.gain.setValueAtTime(0.0001, t0);
    gNoise.gain.linearRampToValueAtTime(0.048, t0 + 0.12);
    gNoise.gain.exponentialRampToValueAtTime(0.0001, t0 + dur - 0.03);
    gNoise.gain.linearRampToValueAtTime(0, t0 + dur);
    noise.connect(bp);
    bp.connect(gNoise);
    gNoise.connect(ctx.destination);
    noise.onended = () => {
      noise.disconnect();
      bp.disconnect();
      gNoise.disconnect();
    };
    noise.start(t0);
    noise.stop(t0 + dur + 0.02);
  }

  /**
   * 精密机械卡扣序列合体音效（零音乐旋律）：
   * 1) 齿轮棘轮微咬合（3 枚 7ms 间隔金属齿脉冲）
   * 2) 钛金卡扣非谐波金属撞击瞬态（非乐音比例 1 : 2.76 : 4.18）
   * 3) 低频机匣落位闷响（内层紧致清脆 → 中层扎实 → 外层厚重锁死）
   */
  playSequentialLock(tier: 0 | 1 | 2, slot: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const slotJitter = ((slot % 6) - 2.5) * 0.015;

    // 1) 齿轮棘轮快速拨齿（2–3 枚极短促金属脉冲）
    const toothCount = tier === 0 ? 3 : 2;
    for (let k = 0; k < toothCount; k++) {
      const start = t0 + k * 0.0075;
      const toothLen = Math.floor(ctx.sampleRate * 0.009);
      const buf = ctx.createBuffer(1, toothLen, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < toothLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp((-i / toothLen) * 20.0);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const toothBase = tier === 2 ? 4300 : tier === 1 ? 3400 : 2500;
      bp.frequency.value = toothBase * (1 + k * 0.12 + slotJitter);
      bp.Q.value = 5.2;

      const gTooth = ctx.createGain();
      gTooth.gain.setValueAtTime(0.036, start);
      gTooth.gain.exponentialRampToValueAtTime(0.0001, start + 0.008);
      gTooth.gain.linearRampToValueAtTime(0, start + 0.009);

      src.connect(bp);
      bp.connect(gTooth);
      gTooth.connect(ctx.destination);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        gTooth.disconnect();
      };
      src.start(start);
      src.stop(start + 0.01);
    }

    // 2) 钛金卡扣瞬态咬合（短促宽带钢片撞击 + 非谐波金属壳体共振）
    const clackStart = t0 + 0.016;
    const clackLen = Math.floor(ctx.sampleRate * 0.022);
    const clackBuf = ctx.createBuffer(1, clackLen, ctx.sampleRate);
    const clackData = clackBuf.getChannelData(0);
    for (let i = 0; i < clackLen; i++) {
      clackData[i] = (Math.random() * 2 - 1) * Math.exp((-i / clackLen) * 15.0);
    }
    const clackNoise = ctx.createBufferSource();
    clackNoise.buffer = clackBuf;
    const clackBp = ctx.createBiquadFilter();
    clackBp.type = 'bandpass';
    clackBp.frequency.value = (tier === 2 ? 2600 : tier === 1 ? 1950 : 1450) * (1 + slotJitter);
    clackBp.Q.value = 2.4;
    const gClack = ctx.createGain();
    gClack.gain.setValueAtTime(tier === 0 ? 0.092 : 0.072, clackStart);
    gClack.gain.exponentialRampToValueAtTime(0.0001, clackStart + 0.02);
    gClack.gain.linearRampToValueAtTime(0, clackStart + 0.022);
    clackNoise.connect(clackBp);
    clackBp.connect(gClack);
    gClack.connect(ctx.destination);
    clackNoise.onended = () => {
      clackNoise.disconnect();
      clackBp.disconnect();
      gClack.disconnect();
    };
    clackNoise.start(clackStart);
    clackNoise.stop(clackStart + 0.024);

    // 非谐波金属腔体短促阻尼脉冲（极短 38ms 衰减，绝不产生音乐音高感）
    const bodyBase = (tier === 2 ? 420 : tier === 1 ? 330 : 255) * (1 + slotJitter);
    const ratios = [1.0, 2.76, 4.18];
    ratios.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const f0 = bodyBase * ratio;
      osc.frequency.setValueAtTime(f0 * 1.18, clackStart);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.78, clackStart + 0.028);

      const amp = (idx === 0 ? 0.024 : idx === 1 ? 0.015 : 0.009) * (tier === 0 ? 1.15 : 0.9);
      g.gain.setValueAtTime(0.0001, clackStart);
      g.gain.linearRampToValueAtTime(amp, clackStart + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, clackStart + 0.036);
      g.gain.linearRampToValueAtTime(0, clackStart + 0.04);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(clackStart);
      osc.stop(clackStart + 0.044);
    });

    // 3) 低频机械落座闷响（实心金属惯性反馈）
    const thump = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gThump = ctx.createGain();
    thump.type = 'sine';
    const startHz = tier === 2 ? 150 : tier === 1 ? 122 : 98;
    const endHz = tier === 2 ? 62 : tier === 1 ? 48 : 38;
    thump.frequency.setValueAtTime(startHz, clackStart);
    thump.frequency.exponentialRampToValueAtTime(endHz, clackStart + 0.045);

    lp.type = 'lowpass';
    lp.frequency.value = 210;

    const thumpAmp = tier === 0 ? 0.095 : tier === 1 ? 0.072 : 0.052;
    gThump.gain.setValueAtTime(0.0001, clackStart);
    gThump.gain.linearRampToValueAtTime(thumpAmp, clackStart + 0.003);
    gThump.gain.exponentialRampToValueAtTime(0.0001, clackStart + 0.058);
    gThump.gain.linearRampToValueAtTime(0, clackStart + 0.064);

    thump.connect(lp);
    lp.connect(gThump);
    gThump.connect(ctx.destination);
    thump.onended = () => {
      thump.disconnect();
      lp.disconnect();
      gThump.disconnect();
    };
    thump.start(clackStart);
    thump.stop(clackStart + 0.068);
  }
}

export const soundEngine = new HorologicalCrystalSoundEngine();
