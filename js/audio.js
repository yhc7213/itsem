// audio.js — every sound is synthesized on the device, so there are no audio files to download.

const PENTATONIC = [0, 2, 4, 7, 9];

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.haptics = true;
  }

  // Browsers only allow sound after the first touch, so this is called from pointerdown.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      } catch { this.ctx = null; return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  _tone(freq, { dur = 0.22, gain = 0.22, type = 'sine', when = 0, overtone = 0.12 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + when;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.02);
    if (overtone > 0) {
      const g2 = this.ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(gain * overtone, t + 0.005);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.35);
      g2.connect(this.master);
      const o2 = this.ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 4, t);
      o2.connect(g2);
      o2.start(t);
      o2.stop(t + dur * 0.4);
    }
  }

  _note(step) {
    const semis = PENTATONIC[step % 5] + 12 * Math.floor(step / 5);
    return 293.66 * Math.pow(2, semis / 12);
  }

  // one step up the scale for every tile added to the chain
  tick(n) { this._tone(this._note(Math.min(n, 12)), { dur: 0.2, gain: 0.2 }); }
  back() { this._tone(196, { dur: 0.1, gain: 0.1, overtone: 0 }); }
  exact(n) {
    this._tone(this._note(Math.min(n, 12)) * 2, { dur: 0.3, gain: 0.14, when: 0.05 });
  }
  clear(len) {
    const n = Math.min(len, 7);
    for (let i = 0; i < n; i++) this._tone(this._note(i + 2), { dur: 0.32, gain: 0.16, when: i * 0.045 });
    this._tone(this._note(n + 4), { dur: 0.5, gain: 0.14, when: n * 0.045 });
  }
  bad() { this._tone(130.8, { dur: 0.16, gain: 0.16, type: 'triangle', overtone: 0 }); }
  refund() {
    this._tone(880, { dur: 0.18, gain: 0.12, when: 0.3 });
    this._tone(1174.7, { dur: 0.3, gain: 0.12, when: 0.38 });
  }
  level() {
    [0, 2, 4, 5, 7].forEach((s, i) => this._tone(this._note(s + 3), { dur: 0.4, gain: 0.14, when: 0.35 + i * 0.07 }));
  }
  shuffle() {
    for (let i = 0; i < 5; i++) this._tone(300 + i * 70, { dur: 0.08, gain: 0.07, when: i * 0.04, overtone: 0 });
  }
  over() {
    [7, 5, 3, 0].forEach((s, i) => this._tone(this._note(s), { dur: 0.5, gain: 0.16, when: i * 0.16 }));
  }
  tap() { this._tone(520, { dur: 0.07, gain: 0.08, overtone: 0 }); }
  // a long chain: a bright rising flourish on top of the normal clear
  praise(len) {
    const n = Math.min(len, 8);
    for (let i = 0; i < 4; i++) this._tone(this._note(n + i * 2), { dur: 0.36, gain: 0.1, when: 0.22 + i * 0.06 });
  }
  streak(n) {
    const base = this._note(Math.min(n + 4, 12));
    this._tone(base, { dur: 0.16, gain: 0.1, when: 0.12, type: 'triangle' });
    this._tone(base * 1.5, { dur: 0.3, gain: 0.1, when: 0.2, type: 'triangle' });
  }
  mission() {
    [0, 4, 7, 12].forEach((s, i) => this._tone(523.25 * Math.pow(2, s / 12), { dur: 0.34, gain: 0.13, when: 0.45 + i * 0.075 }));
  }
  swap() {
    this._tone(392, { dur: 0.12, gain: 0.12 });
    this._tone(587.3, { dur: 0.2, gain: 0.12, when: 0.07 });
  }
  land() { this._tone(110, { dur: 0.09, gain: 0.07, type: 'triangle', overtone: 0 }); }
  // beads arriving: a quick run of bright ticks
  coin(n = 3) {
    for (let i = 0; i < Math.min(6, n); i++) this._tone(1318.5 * Math.pow(2, (i % 3) / 12), { dur: 0.12, gain: 0.09, when: i * 0.06 });
  }
  buy() {
    this._tone(659.3, { dur: 0.14, gain: 0.12 });
    this._tone(987.8, { dur: 0.26, gain: 0.12, when: 0.08 });
  }
  hammer() {
    this._tone(98, { dur: 0.16, gain: 0.2, type: 'triangle', overtone: 0 });
    this._tone(1568, { dur: 0.1, gain: 0.07, when: 0.02 });
  }
  win() {
    [0, 4, 7, 12, 16].forEach((s, i) => this._tone(392 * Math.pow(2, s / 12), { dur: 0.4, gain: 0.13, when: 0.5 + i * 0.08 }));
  }

  vibrate(pattern) {
    if (!this.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch { /* not allowed here */ }
  }
}
