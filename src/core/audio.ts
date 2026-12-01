/* ------------------------------------------------------------------ *
 * Synthesised soundscape
 *
 * Nothing is loaded from disk: every layer is generated with the Web
 * Audio API, so the piece works offline and the whole ambience can be
 * faded to silence with one gain node.
 *
 * Layers
 *   wind      — filtered noise, the constant presence over the polders
 *   water     — low noise with a slow swell, for canals and the IJ
 *   murmur    — a band of noise standing in for distant human voices
 *   bell      — a struck bronze tone for the churches
 *   gull      — thin cries over the harbour
 *   creak     — timber working, in the yards and the mills
 *   birds     — short woodland calls in the countryside
 *
 * The context is only created after a real user gesture, as browsers
 * require, and the whole thing starts muted.
 * ------------------------------------------------------------------ */

export type SoundScene = 'city' | 'canals' | 'harbor' | 'mills' | 'countryside';

interface SceneMix {
  wind: number;
  water: number;
  murmur: number;
  bell: number;
  gull: number;
  creak: number;
  birds: number;
}

const MIXES: Record<SoundScene, SceneMix> = {
  city: { wind: 0.16, water: 0.14, murmur: 0.5, bell: 0.4, gull: 0.04, creak: 0.08, birds: 0.03 },
  canals: { wind: 0.18, water: 0.52, murmur: 0.2, bell: 0.18, gull: 0.03, creak: 0.05, birds: 0.04 },
  harbor: { wind: 0.3, water: 0.44, murmur: 0.14, bell: 0.05, gull: 0.42, creak: 0.36, birds: 0.02 },
  mills: { wind: 0.62, water: 0.2, murmur: 0.05, bell: 0.02, gull: 0.02, creak: 0.3, birds: 0.06 },
  countryside: { wind: 0.5, water: 0.08, murmur: 0.02, bell: 0.08, gull: 0.02, creak: 0.05, birds: 0.5 },
};

function sceneForDistrict(id: string): SoundScene {
  switch (id) {
    case 'harbour':
    case 'voc':
      return 'harbor';
    case 'canal':
    case 'jordaan':
    case 'oldcity':
    case 'dam':
    case 'churches':
      return id === 'canal' ? 'canals' : 'city';
    case 'zaan':
      return 'mills';
    case 'polders':
    case 'haarlem':
      return 'countryside';
    default:
      return 'city';
  }
}

export class Soundscape {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private layers: Record<string, GainNode> = {};
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private volume = 0.55;
  private scene: SoundScene = 'city';
  private timer = 0;
  private raf = 0;
  private started = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  get currentVolume(): number {
    return this.volume;
  }

  /** Create the audio graph. Must be called from a user gesture. */
  async start(): Promise<void> {
    if (this.started) {
      await this.resume();
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    await this.resume();

    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // a gentle room reverb built from decaying noise
    const conv = ctx.createConvolver();
    conv.buffer = this.makeImpulse(ctx, 2.4, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.28;
    conv.connect(wet);
    wet.connect(this.master);

    this.noiseBuffer = this.makeNoise(ctx, 4);

    /* wind — broad band noise with a slowly wandering filter */
    this.layers.wind = this.makeNoiseLayer(ctx, 'bandpass', 420, 0.7, conv);

    /* water — lower, softer, with a slow swell */
    this.layers.water = this.makeNoiseLayer(ctx, 'lowpass', 780, 0.55, conv);

    /* murmur — a narrow band where voices would sit */
    this.layers.murmur = this.makeNoiseLayer(ctx, 'bandpass', 620, 2.4, conv);

    this.applyMix(0.01);
    this.started = true;

    this.timer = window.setInterval(() => this.tick(), 1400);
    this.raf = requestAnimationFrame(() => this.loop());
  }

  private async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
  }

  private makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // a touch of brown noise gives the bed more body
      last = (last + 0.02 * white) / 1.02;
      d[i] = white * 0.7 + last * 3.5;
    }
    return buf;
  }

  private makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  private makeNoiseLayer(
    ctx: AudioContext,
    type: BiquadFilterType,
    freq: number,
    q: number,
    dest: AudioNode,
  ): GainNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.value = freq;
    filt.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.master!);
    gain.connect(dest);
    src.start();

    // slow LFO on the filter so the bed breathes
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045 + Math.random() * 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = type === 'lowpass' ? 240 : 130;
    lfo.connect(lfoGain);
    lfoGain.connect(filt.frequency);
    lfo.start();

    return gain;
  }

  /** Move the mix towards the current scene over a short glide. */
  private applyMix(fade = 1.4): void {
    if (!this.ctx || !this.master) return;
    const mix = MIXES[this.scene];
    const t = this.ctx.currentTime;
    for (const key of Object.keys(this.layers)) {
      const target = (mix as unknown as Record<string, number>)[key] ?? 0;
      const g = this.layers[key].gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(target, t + fade);
    }
  }

  setScene(scene: SoundScene): void {
    if (scene === this.scene) return;
    this.scene = scene;
    if (this.started) this.applyMix();
  }

  setDistrict(id: string): void {
    this.setScene(sceneForDistrict(id));
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(this.master.gain.value, t);
      this.master.gain.linearRampToValueAtTime(this.enabled ? this.volume : 0, t + 0.25);
    }
  }

  async setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (on) {
      await this.start();
      await this.resume();
      if (this.master && this.ctx) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setValueAtTime(this.master.gain.value, t);
        this.master.gain.linearRampToValueAtTime(this.volume, t + 0.8);
      }
    } else if (this.master && this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(this.master.gain.value, t);
      this.master.gain.linearRampToValueAtTime(0, t + 0.4);
    }
  }

  dispose(): void {
    if (this.timer) window.clearInterval(this.timer);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.timer = 0;
    this.raf = 0;
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.started = false;
  }

  /* ---- event sounds ---- */

  private strike(freq: number, dur: number, gain: number, type: OscillatorType = 'sine'): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private chirp(f0: number, f1: number, dur: number, gain: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private creak(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 240 + Math.random() * 300;
    filt.Q.value = 9;
    const g = ctx.createGain();
    const dur = 0.5 + Math.random() * 0.7;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.05);
  }

  /** Occasional events, weighted by the current scene. */
  private tick(): void {
    if (!this.enabled || !this.ctx) return;
    const mix = MIXES[this.scene];
    const r = Math.random();

    if (r < mix.bell * 0.06) {
      // a church bell, with its partials
      const base = 196 + Math.random() * 60;
      this.strike(base, 3.4, 0.1);
      this.strike(base * 2.02, 2.2, 0.05);
      this.strike(base * 2.98, 1.5, 0.03);
    } else if (r < mix.bell * 0.06 + mix.gull * 0.22) {
      this.chirp(1250, 780, 0.28, 0.045);
      window.setTimeout(() => this.chirp(1150, 700, 0.24, 0.035), 340);
    } else if (r < mix.bell * 0.06 + mix.gull * 0.22 + mix.birds * 0.3) {
      const f = 2300 + Math.random() * 1400;
      this.chirp(f, f * 1.5, 0.09, 0.03);
    } else if (r < mix.bell * 0.06 + mix.gull * 0.22 + mix.birds * 0.3 + mix.creak * 0.35) {
      this.creak();
    }
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
  };
}
