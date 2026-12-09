/**
 * Procedural Web Audio API Sound Synthesizer for Wizard's Chess.
 * Zero external audio assets — all stone grinds, thuds, shatters, and gothic chimes
 * are synthesized in real time with a procedural subterranean cavern reverb.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.dryBus = null;
    this.reverbBus = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.75;
      this.masterGain.connect(this.ctx.destination);

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.85;
      this.dryBus.connect(this.masterGain);

      this.reverbBus = this.ctx.createGain();
      this.reverbBus.gain.value = 0.28;

      const convolver = this.ctx.createConvolver();
      convolver.buffer = this._createCavernImpulse(1.85, 2.8);
      this.reverbBus.connect(convolver);
      convolver.connect(this.masterGain);

      this.noiseBuffer = this._createNoiseBuffer(2.0);
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.03);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  isMuted() {
    return this.muted;
  }

  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly brown/pink weighted noise for heavy stone texture
      data[i] = (lastOut + 0.08 * white) / 1.08;
      lastOut = data[i];
    }
    return buffer;
  }

  _createCavernImpulse(duration, decay) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        const white = (Math.random() * 2 - 1) * env;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp;
      }
    }
    return impulse;
  }

  _connectBoth(node) {
    node.connect(this.dryBus);
    node.connect(this.reverbBus);
  }

  /**
   * Heavy stone-on-stone grinding/sliding sound.
   */
  playStoneSlide(duration = 0.5) {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.linearRampToValueAtTime(380, now + duration * 0.5);
    filter.frequency.linearRampToValueAtTime(190, now + duration);
    filter.Q.value = 2.2;

    // Grit amplitude LFO
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 19;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.08;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.42, now + 0.06);
    env.gain.setValueAtTime(0.36, now + Math.max(0.08, duration - 0.1));
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);

    // Low stone rumble oscillator
    const rumble = this.ctx.createOscillator();
    rumble.type = 'triangle';
    rumble.frequency.setValueAtTime(76, now);
    const rumbleGain = this.ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.001, now);
    rumbleGain.gain.linearRampToValueAtTime(0.14, now + 0.05);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    lfo.connect(lfoGain);
    lfoGain.connect(env.gain);

    src.connect(filter);
    filter.connect(env);
    this._connectBoth(env);

    rumble.connect(rumbleGain);
    this._connectBoth(rumbleGain);

    src.start(now);
    lfo.start(now);
    rumble.start(now);
    src.stop(now + duration + 0.02);
    lfo.stop(now + duration + 0.02);
    rumble.stop(now + duration + 0.02);
  }

  /**
   * Deep resonant thud when a piece settles onto a square.
   */
  playStoneThud(intensity = 1.0) {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.55 * intensity, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(oscGain);
    this._connectBoth(oscGain);

    // Crisp stone knock transient
    const knock = this.ctx.createBufferSource();
    knock.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    const kGain = this.ctx.createGain();
    kGain.gain.setValueAtTime(0.45 * intensity, now);
    kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    knock.connect(lp);
    lp.connect(kGain);
    this._connectBoth(kGain);

    osc.start(now);
    knock.start(now);
    osc.stop(now + 0.24);
    knock.stop(now + 0.11);
  }

  /**
   * Metallic blade/staff clang during physical strike.
   */
  playCombatStrike() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const partials = [1340, 2090, 3010, 4280, 5590];
    partials.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 0.35);

      const g = this.ctx.createGain();
      const amp = 0.14 / (idx + 1);
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.32 - idx * 0.03);

      osc.connect(g);
      this._connectBoth(g);
      osc.start(now);
      osc.stop(now + 0.36);
    });

    // Whoosh/slash noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1200, now);
    hp.Q.value = 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.32, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(hp);
    hp.connect(ng);
    this._connectBoth(ng);
    noise.start(now);
    noise.stop(now + 0.16);
  }

  /**
   * Explosive rock-shattering crunch + staggered stone debris clatter.
   */
  playShatter() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Sub-bass concussive impact boom
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.38);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.82, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    sub.connect(subGain);
    this._connectBoth(subGain);
    sub.start(now);
    sub.stop(now + 0.44);

    // 2. Wide-band violent stone crack burst
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'lowpass';
    crackFilter.frequency.setValueAtTime(3600, now);
    crackFilter.frequency.exponentialRampToValueAtTime(240, now + 0.45);
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.95, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    this._connectBoth(crackGain);
    crack.start(now);
    crack.stop(now + 0.5);

    // 3. Staggered tumbling stone/obsidian clatter pops across the board
    const clatterCount = 11;
    for (let i = 0; i < clatterCount; i++) {
      const delay = 0.08 + i * 0.055 + Math.random() * 0.04;
      const t = now + delay;
      const pop = this.ctx.createBufferSource();
      pop.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(750 + Math.random() * 2400, t);
      bp.Q.value = 3.5;

      const pg = this.ctx.createGain();
      const amp = 0.38 * Math.pow(0.84, i);
      pg.gain.setValueAtTime(amp, t);
      pg.gain.exponentialRampToValueAtTime(0.001, t + 0.08);

      pop.connect(bp);
      bp.connect(pg);
      this._connectBoth(pg);
      pop.start(t, Math.random() * 0.5);
      pop.stop(t + 0.09);
    }
  }

  playSelect() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    [523.25, 1046.5].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(idx === 0 ? 0.12 : 0.05, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(g);
      this._connectBoth(g);
      osc.start(now);
      osc.stop(now + 0.15);
    });
  }

  /**
   * Ethereal ominous low gothic chime for Check.
   */
  playCheck() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // D2, F2, Ab2, D3 diminished gothic chord
    const freqs = [146.83, 174.61, 207.65, 293.66];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16 / (idx * 0.5 + 1), now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 1.45);
      osc.connect(g);
      this._connectBoth(g);
      osc.start(now);
      osc.stop(now + 1.5);
    });
  }

  /**
   * Deep reverberant cathedral toll for Checkmate.
   */
  playCheckmate() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [73.42, 110.0, 146.83, 174.61, 220.0];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx < 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22 / (idx * 0.45 + 1), now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 2.6);
      osc.connect(g);
      this._connectBoth(g);
      osc.start(now);
      osc.stop(now + 2.7);
    });
  }

  playStalemate() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [98.0, 146.83].forEach((f) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
      osc.connect(g);
      this._connectBoth(g);
      osc.start(now);
      osc.stop(now + 1.65);
    });
  }

  playPromote() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [293.66, 369.99, 440.0, 587.33];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g);
      this._connectBoth(g);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  /**
   * Subtle tactile stone/wood click for Chamber UI interactions.
   */
  playUiClick() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.dryBus);

    src.start(now);
    src.stop(now + 0.036);
  }
}
