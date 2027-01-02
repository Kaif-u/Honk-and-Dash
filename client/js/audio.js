// Procedural Web Audio: every sound and the funk/chiptune loop is synthesized — no asset files.
export class AudioFX {
  constructor() {
    this.ctx = null; this.musicOn = false; this.level = 1;
    this.settings = { muted: false, music: 0.5, sfx: 0.8 };
  }

  /** Must be called from a user gesture (browser autoplay rules). */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.connect(c.destination);
    this.musicGain = c.createGain(); this.musicGain.connect(this.master);
    this.sfxGain = c.createGain(); this.sfxGain.connect(this.master);
    const len = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.apply(this.settings);
  }

  apply(s) {
    this.settings = { ...this.settings, ...s };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : 1, t, 0.02);
    this.musicGain.gain.setTargetAtTime(this.settings.music * 0.35, t, 0.05);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfx * 0.6, t, 0.02);
  }

  ok() { return this.ctx && !this.settings.muted; }

  tone(freq, dur, { type = 'square', vol = 0.3, slide = null, delay = 0, out = this.sfxGain, attack = 0.005 } = {}) {
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  }

  noise(dur, { vol = 0.3, freq = 1200, type = 'lowpass', delay = 0, out = this.sfxGain } = {}) {
    const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  // ---------- SFX ----------
  honk(pitch = 1, vol = 1) {
    if (!this.ok()) return;
    this.tone(330 * pitch, 0.28, { type: 'square', vol: 0.18 * vol });
    this.tone(415 * pitch, 0.28, { type: 'sawtooth', vol: 0.12 * vol });
  }
  tick(f = 0) { if (!this.ok()) return; this.tone(880 + f * 700, 0.05, { vol: 0.09, type: 'triangle' }); } // coins counting up
  coin() { if (!this.ok()) return; this.tone(988, 0.07, { vol: 0.15 }); this.tone(1319, 0.18, { vol: 0.15, delay: 0.06 }); }
  star() { if (!this.ok()) return; [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.15, { vol: 0.14, delay: i * 0.06, type: 'triangle' })); }
  crash() {
    if (!this.ok()) return;
    this.noise(0.4, { vol: 0.6, freq: 900 });
    this.tone(160, 0.35, { type: 'sine', vol: 0.5, slide: 40 });
    this.tone(600, 0.5, { type: 'triangle', vol: 0.12, slide: 120, delay: 0.1 }); // cartoon "bwooo"
  }
  boing() { if (!this.ok()) return; this.tone(180, 0.25, { type: 'sine', vol: 0.3, slide: 520 }); }
  bump() { if (!this.ok()) return; this.tone(220, 0.12, { type: 'sine', vol: 0.3, slide: 90 }); this.noise(0.08, { vol: 0.2, freq: 600 }); }
  near(combo) {
    if (!this.ok()) return;
    const base = 440 * Math.pow(2, Math.min(combo, 12) / 12);
    this.tone(base, 0.08, { vol: 0.12, type: 'triangle' });
    this.tone(base * 1.5, 0.14, { vol: 0.12, type: 'triangle', delay: 0.07 });
    if (combo >= 3) this.tone(base * 2, 0.18, { vol: 0.1, type: 'square', delay: 0.14 }); // combo jingle
  }
  beep(high) { if (!this.ok()) return; this.tone(high ? 880 : 440, high ? 0.4 : 0.15, { vol: 0.18 }); }
  fanfare() { if (!this.ok()) return; [392, 523, 659, 784, 659, 784].forEach((f, i) => this.tone(f, 0.16, { vol: 0.14, delay: i * 0.09 })); }
  finish() { if (!this.ok()) return; [523, 784, 1047, 1568].forEach((f, i) => this.tone(f, 0.25, { vol: 0.15, delay: i * 0.1, type: 'triangle' })); }
  sad() { if (!this.ok()) return; [392, 370, 349, 330].forEach((f, i) => this.tone(f, 0.3, { vol: 0.14, delay: i * 0.22, type: 'triangle' })); }
  whoosh() { if (!this.ok()) return; this.noise(0.22, { vol: 0.28, freq: 2400, type: 'bandpass' }); this.tone(320, 0.18, { type: 'sine', vol: 0.12, slide: 900 }); }
  reveal() { if (!this.ok()) return; [392, 523, 659, 880].forEach((f, i) => this.tone(f, 0.12, { vol: 0.12, delay: i * 0.05, type: 'square' })); }
  shieldPop() { if (!this.ok()) return; this.tone(900, 0.25, { type: 'sine', vol: 0.25, slide: 200 }); this.noise(0.1, { vol: 0.2, freq: 3000, type: 'highpass' }); }
  /** Music position in beats (for things that dance), or null when the music is off. */
  beat() {
    if (!this.ctx || !this.musicOn) return null;
    const stepDur = 60 / Math.min(156, 108 + this.level * 3) / 4;
    return (this.step - (this.nextT - this.ctx.currentTime) / stepDur) / 4;
  }
  pop() { if (!this.ok()) return; this.tone(700, 0.06, { type: 'sine', vol: 0.15, slide: 1200 }); }

  // ---------- Music: a 2-bar funky loop; tempo rises with level ----------
  startMusic(level = 1) {
    this.level = level;
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true; this.step = 0; this.nextT = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }
  stopMusic() { this.musicOn = false; clearInterval(this.timer); }
  setLevel(l) { this.level = l; }

  schedule() {
    const c = this.ctx; if (!c) return;
    const bpm = Math.min(156, 108 + this.level * 3);
    const stepDur = 60 / bpm / 4;
    // C minor-pentatonic funk. 0 = rest.
    const bass = [65, 0, 65, 78, 0, 87, 0, 98, 65, 0, 117, 0, 98, 0, 87, 78];
    const lead = [523, 0, 622, 0, 698, 622, 0, 523, 0, 466, 0, 523, 622, 0, 784, 0];
    while (this.nextT < c.currentTime + 0.12) {
      const s = this.step % 16, bar = Math.floor(this.step / 16) % 4, t = this.nextT - c.currentTime;
      const o = this.musicGain;
      if (s % 4 === 0) this.tone(150, 0.18, { type: 'sine', vol: 0.55, slide: 45, delay: t, out: o });     // kick
      if (s === 4 || s === 12) this.noise(0.12, { vol: 0.25, freq: 1800, type: 'bandpass', delay: t, out: o }); // snare
      if (s % 2 === 1) this.noise(0.04, { vol: 0.12, freq: 8000, type: 'highpass', delay: t, out: o });        // hat
      if (bass[s]) this.tone(bass[s] * (bar === 3 ? 1.335 : 1), stepDur * 1.6, { type: 'sawtooth', vol: 0.2, delay: t, out: o });
      if (bar % 2 === 1 && lead[s]) this.tone(lead[s], stepDur * 1.2, { type: 'square', vol: 0.06, delay: t, out: o });
      this.nextT += stepDur; this.step++;
    }
  }
}
