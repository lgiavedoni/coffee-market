// Synthesised sound (Web Audio, no files): crowd murmur and wind, crunchy footsteps on snowy stones,
// a cup clink now and then, and short cues for the basket and the till.
export class Sound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private noise?: AudioBuffer;
  muted = false;
  private nextClink = 3;

  start() {
    if (this.ctx) {
      // Phones pause the sound when you leave the page; the next tap brings it back.
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); // brownish
      d[i] = b * 3 + (Math.random() * 2 - 1) * 0.15;
    }
    // Crowd murmur: band-limited noise with a slow, uneven swell, in a few voices.
    for (const [freq, q, gain, rate] of [[420, 1.2, 0.05, 0.13], [800, 2.5, 0.035, 0.21], [1500, 3, 0.012, 0.31]] as const) {
      const src = this.loop();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const lg = ctx.createGain();
      lg.gain.value = gain * 0.5;
      lfo.connect(lg).connect(g.gain);
      src.connect(bp).connect(g).connect(this.master);
      lfo.start();
    }
    // Wind.
    const wind = this.loop();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const wg = ctx.createGain();
    wg.gain.value = 0.06;
    wind.connect(lp).connect(wg).connect(this.master);
  }

  private loop() {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise!;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 2);
    return s;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.1);
  }

  update(dt: number) {
    if (!this.ctx) return;
    this.nextClink -= dt;
    if (this.nextClink < 0) {
      this.nextClink = 2 + Math.random() * 6;
      this.clink(0.03 + Math.random() * 0.03, Math.random() * 1.6 - 0.8);
    }
  }

  private clink(vol: number, pan: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.master!);
    for (const f of [2300 + Math.random() * 900, 5200 + Math.random() * 800]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(p);
      o.start(t);
      o.stop(t + 0.4);
    }
  }

  /** A step on packed snow over cobblestones: a low thud plus a short crunchy burst. */
  step(intensity = 1, pan = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.master!);
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1800 + Math.random() * 900;
    hp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22 * intensity, t + 0.008);
    // Crunch: a few quick decays.
    g.gain.exponentialRampToValueAtTime(0.05 * intensity, t + 0.05);
    g.gain.linearRampToValueAtTime(0.12 * intensity, t + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(hp).connect(g).connect(p);
    src.start(t, Math.random() * 2, 0.2);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.25 * intensity, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(og).connect(p);
    o.start(t);
    o.stop(t + 0.12);
  }

  /** Bag dropped into the basket. */
  pop() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(880, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.3);
  }

  /** Till bell when an order goes through. */
  chime() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    [[1318.5, 0], [1760, 0.12], [2637, 0.24]].forEach(([f, d]) => {
      for (const [mult, v] of [[1, 0.16], [2.76, 0.05], [5.4, 0.02]]) {
        const o = ctx.createOscillator();
        o.frequency.value = f * mult;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + d);
        g.gain.linearRampToValueAtTime(v, t + d + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 1.4);
        o.connect(g).connect(this.master!);
        o.start(t + d);
        o.stop(t + d + 1.5);
      }
    });
  }

  error() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.3);
  }
}
