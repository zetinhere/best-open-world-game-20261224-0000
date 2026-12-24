// audio.js — every sound in Embervale is synthesized with WebAudio:
// a slow wandering pad for the island, birdsong by day, crickets by night,
// and small honest noises for feet, swords, shards, beacons and the cart.
// Nothing loads; the first key or click wakes the context.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.padTimer = 0;
    this.chord = 0;
  }
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
  tone(freq, dur, { type = 'sine', gain = 0.16, slide = 0, delay = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  noise(dur, { gain = 0.12, freq = 900, q = 0.8, delay = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }
  // Ambient bed, called every frame: a soft chord pad that changes like
  // weather, plus sparse birds (day) or crickets (night).
  ambience(dt, hour) {
    if (!this.ctx || this.muted) return;
    this.padTimer -= dt;
    if (this.padTimer <= 0) {
      this.padTimer = 7;
      const chords = [
        [196, 246.9, 293.7], [174.6, 220, 261.6], [146.8, 220, 293.7], [164.8, 246.9, 329.6],
      ];
      const notes = chords[this.chord++ % chords.length];
      for (const f of notes) this.tone(f, 7.5, { type: 'triangle', gain: 0.028 });
      this.tone(notes[0] / 2, 7.5, { type: 'sine', gain: 0.035 });
    }
    const day = hour > 6.5 && hour < 18.5;
    if (Math.random() < dt * (day ? 0.5 : 0.9)) {
      if (day) {  // a two-note bird, somewhere in the trees
        const base = 2100 + Math.random() * 1400;
        this.tone(base, 0.09, { gain: 0.02, slide: 500 });
        this.tone(base * 1.18, 0.11, { gain: 0.018, slide: -350, delay: 0.12 });
      } else {    // cricket pulse
        for (let i = 0; i < 3; i++) this.tone(4300, 0.045, { gain: 0.012, delay: i * 0.09 });
      }
    }
  }
  step(running) { this.noise(0.07, { gain: running ? 0.05 : 0.035, freq: 420 + Math.random() * 160, q: 0.6 }); }
  leap() { this.noise(0.16, { gain: 0.05, freq: 700, q: 0.7 }); }
  land() { this.noise(0.1, { gain: 0.07, freq: 300, q: 0.6 }); }
  swing() { this.noise(0.14, { gain: 0.1, freq: 1900, q: 2.2 }); }
  hitFlesh() { this.noise(0.12, { gain: 0.16, freq: 520, q: 0.9 }); this.tone(150, 0.14, { type: 'square', gain: 0.05, slide: -70 }); }
  wolfYelp() { this.tone(880, 0.22, { type: 'sawtooth', gain: 0.045, slide: -520 }); }
  wolfGrowl() { this.tone(96, 0.5, { type: 'sawtooth', gain: 0.05, slide: 26 }); }
  hurt() { this.tone(220, 0.2, { type: 'square', gain: 0.07, slide: -110 }); }
  shard() {
    this.tone(1318.5, 0.34, { gain: 0.11 });
    this.tone(1760, 0.42, { gain: 0.09, delay: 0.07 });
    this.tone(2637, 0.5, { gain: 0.05, delay: 0.14 });
  }
  beacon() {
    for (const [f, d] of [[392, 0], [523.3, 0.12], [659.3, 0.24], [784, 0.36], [1046.5, 0.52]]) {
      this.tone(f, 1.1, { type: 'triangle', gain: 0.11, delay: d });
    }
    this.noise(0.9, { gain: 0.03, freq: 2600, q: 1.4 });
  }
  discover() {
    this.tone(523.3, 0.5, { type: 'triangle', gain: 0.09 });
    this.tone(783.99, 0.7, { type: 'triangle', gain: 0.09, delay: 0.14 });
  }
  talk() { this.tone(660, 0.07, { type: 'triangle', gain: 0.05 }); }
  quest() {
    for (const [f, d] of [[523.3, 0], [659.3, 0.11], [784, 0.22]]) {
      this.tone(f, 0.55, { type: 'triangle', gain: 0.1, delay: d });
    }
  }
  cartBell() { this.tone(1567, 0.3, { gain: 0.06 }); this.tone(2093, 0.36, { gain: 0.04, delay: 0.05 }); }
  crown() {
    for (const [f, d] of [[659.3, 0], [783.99, 0.13], [1046.5, 0.26], [1318.5, 0.42]]) {
      this.tone(f, 0.9, { type: 'triangle', gain: 0.12, delay: d });
    }
  }
  fanfare() {
    const line = [[523.3, 0], [523.3, 0.18], [523.3, 0.36], [659.3, 0.54], [784, 0.9], [659.3, 1.3], [784, 1.55]];
    for (const [f, d] of line) {
      this.tone(f, 0.75, { type: 'triangle', gain: 0.14, delay: d });
      this.tone(f / 2, 0.75, { type: 'sine', gain: 0.08, delay: d });
    }
  }
}
