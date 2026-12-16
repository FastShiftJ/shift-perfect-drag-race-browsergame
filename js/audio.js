/**
 * audio.js – Vollständig synthetischer Sound mit der WebAudio-API.
 * Keine Audiodateien: Motor, Turbo, Blow-off, Begrenzer, Reifen, Ampel-Pieptöne.
 * Der AudioContext wird erst nach der ersten Nutzerinteraktion erzeugt (Autoplay-Regeln).
 */

/** Weiche Sättigungskurve für den Motor-Klang */
function makeDriveCurve(amount = 2.5) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

/**
 * Eine Motorstimme (Spieler oder Gegner).
 * Verbrenner: Sägezahn (Zündfrequenz) + Rechteck (Unterton) + Obertöne + Ansaugrauschen
 *             → Sättigung → Tiefpass (öffnet mit Drehzahl & Last)
 * Elektro:    Sinus/Dreieck-Heulen mit Inverter-Pfeifen
 */
class EngineVoice {
  constructor(audio, { cylinders = 4, ev = false, turbo = false, pan = 0, level = 1 }) {
    this.audio = audio;
    const ctx = audio.ctx;
    this.ctx = ctx;
    this.ev = ev;
    this.cyl = Math.max(2, cylinders);
    this.level = level;
    this.turbo = turbo;
    this.stopped = false;

    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.panner = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (this.panner.pan) this.panner.pan.value = pan;
    this.out.connect(this.panner).connect(audio.engineBus);

    const t = ctx.currentTime;
    this.oscs = [];
    if (!ev) {
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.Q.value = 3.5;
      this.shaper = ctx.createWaveShaper();
      this.shaper.curve = makeDriveCurve(this.cyl >= 8 ? 3.2 : 2.2);
      this.pre = ctx.createGain();
      this.pre.gain.value = 0.5;
      this.pre.connect(this.shaper).connect(this.filter).connect(this.out);

      // Grundton, Unterton und Oberton
      const defs = [
        { type: 'sawtooth', mul: 1, gain: 0.55 },
        { type: 'square', mul: 0.5, gain: this.cyl >= 8 ? 0.55 : 0.3 },
        { type: 'sawtooth', mul: 2.01, gain: 0.18 },
      ];
      for (const d of defs) {
        const o = ctx.createOscillator();
        o.type = d.type;
        const g = ctx.createGain();
        g.gain.value = d.gain;
        o.connect(g).connect(this.pre);
        o.start(t);
        this.oscs.push({ o, mul: d.mul });
      }
      // V8-Blubbern: langsame Amplitudenmodulation
      this.lfo = ctx.createOscillator();
      this.lfo.type = 'sine';
      this.lfoGain = ctx.createGain();
      this.lfoGain.gain.value = this.cyl >= 8 ? 0.25 : 0.08;
      this.lfo.connect(this.lfoGain).connect(this.pre.gain);
      this.lfo.start(t);

      // Ansaugrauschen
      this.noise = audio.makeNoise();
      this.noiseFilter = ctx.createBiquadFilter();
      this.noiseFilter.type = 'bandpass';
      this.noiseFilter.Q.value = 1.2;
      this.noiseGain = ctx.createGain();
      this.noiseGain.gain.value = 0;
      this.noise.connect(this.noiseFilter).connect(this.noiseGain).connect(this.out);
    } else {
      // Elektromotor: mehrere harmonische Heultöne
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 6000;
      this.filter.connect(this.out);
      const defs = [
        { type: 'triangle', mul: 1, gain: 0.35 },
        { type: 'sine', mul: 2.5, gain: 0.18 },
        { type: 'sine', mul: 6, gain: 0.07 },
      ];
      for (const d of defs) {
        const o = ctx.createOscillator();
        o.type = d.type;
        const g = ctx.createGain();
        g.gain.value = d.gain;
        o.connect(g).connect(this.filter);
        o.start(t);
        this.oscs.push({ o, mul: d.mul, g });
      }
    }

    // Turbo-Pfeifen
    if (turbo || ev) {
      this.whistle = ctx.createOscillator();
      this.whistle.type = 'sine';
      this.whistleGain = ctx.createGain();
      this.whistleGain.gain.value = 0;
      this.whistle.connect(this.whistleGain).connect(this.out);
      this.whistle.start(t);
    }

    // Reifenquietschen
    this.squeal = audio.makeNoise();
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1700;
    this.squealFilter.Q.value = 6;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    this.squeal.connect(this.squealFilter).connect(this.squealGain).connect(this.out);
  }

  /** Aktualisiert die Klangparameter (ca. 60× pro Sekunde) */
  update({ rpm, throttle, boost = 0, spin = 0, limiter = false, speed = 0 }) {
    if (this.stopped) return;
    const t = this.ctx.currentTime;
    const tc = 0.03;
    let vol = this.level;
    if (!this.ev) {
      const f = Math.max(18, (rpm / 60) * (this.cyl / 2));     // Zündfrequenz
      for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, tc);
      this.lfo.frequency.setTargetAtTime(f * 0.25, t, tc);
      const cutoff = 300 + rpm * 0.32 + throttle * 2200;
      this.filter.frequency.setTargetAtTime(cutoff, t, tc);
      this.noiseFilter.frequency.setTargetAtTime(400 + rpm * 0.25, t, tc);
      this.noiseGain.gain.setTargetAtTime(0.05 + throttle * 0.12, t, tc);
      vol *= 0.25 + throttle * 0.55 + Math.min(0.2, rpm / 40000);
      if (limiter && Math.random() < 0.5) vol *= 0.15;       // Begrenzer-Stottern
    } else {
      const f = 30 + rpm * 0.05;
      for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, tc);
      vol *= 0.18 + throttle * 0.4;
    }
    this.out.gain.setTargetAtTime(vol * 0.5, t, 0.02);

    if (this.whistle) {
      const wf = this.ev ? 1800 + rpm * 0.35 : 1800 + boost * 4200 + rpm * 0.2;
      this.whistle.frequency.setTargetAtTime(wf, t, 0.05);
      const wg = this.ev ? 0.02 + throttle * 0.03 : boost * boost * 0.06;
      this.whistleGain.gain.setTargetAtTime(wg, t, 0.05);
    }
    this.squealGain.gain.setTargetAtTime(Math.min(1, spin) * (speed < 0.5 && spin < 0.1 ? 0 : 0.22), t, 0.04);
    this.squealFilter.frequency.setTargetAtTime(1400 + Math.sin(t * 23) * 300, t, 0.05);
  }

  /** Blendet die Stimme aus und gibt alle Knoten frei */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    const nodes = [...this.oscs.map((x) => x.o), this.lfo, this.whistle, this.noise, this.squeal].filter(Boolean);
    setTimeout(() => {
      for (const n of nodes) { try { n.stop(); } catch (e) { /* bereits gestoppt */ } }
      try { this.panner.disconnect(); } catch (e) { /* ignorieren */ }
    }, 400);
  }
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.muted = false;
    this.voices = new Set();
    this.noiseBuffer = null;
  }

  /** Muss aus einem Nutzer-Event aufgerufen werden (Klick, Taste, Touch) */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.master.connect(this.comp).connect(this.ctx.destination);
      this.engineBus = this.ctx.createGain();
      this.engineBus.gain.value = 1;
      this.engineBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.applyVolume();
      // Rauschpuffer (2 s) für Rauschen, Zischen, Knallen
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  applyVolume() {
    if (!this.master) return;
    const v = this.muted ? 0 : this.volume;
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.05);
  }
  setVolume(v) { this.volume = v; this.applyVolume(); }
  setMuted(m) { this.muted = m; this.applyVolume(); }

  /** Pausieren dämpft nur die Motorgeräusche */
  setPaused(p) {
    if (!this.engineBus) return;
    this.engineBus.gain.setTargetAtTime(p ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  makeNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.start(this.ctx.currentTime, Math.random() * 1.5);
    return src;
  }

  createEngine(opts) {
    if (!this.ctx) return null;
    const v = new EngineVoice(this, opts);
    this.voices.add(v);
    return v;
  }

  stopEngine(v) {
    if (!v) return;
    v.stop();
    this.voices.delete(v);
  }

  stopAllEngines() {
    for (const v of this.voices) v.stop();
    this.voices.clear();
  }

  /* ---------- Einzelne Effekte ---------- */

  /** Kurzer Piepton (Ampel, UI) */
  beep(freq = 880, dur = 0.12, type = 'sine', gain = 0.25) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.setValueAtTime(gain, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Gefiltertes Rauschen mit Hüllkurve */
  noiseBurst({ dur = 0.3, freq = 1200, endFreq = null, q = 1, gain = 0.3, type = 'bandpass', pan = 0, delay = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    let node = src.connect(f).connect(g);
    if (this.ctx.createStereoPanner && pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  /** Turbo-Blow-off beim Schalten („Pschhh“) */
  blowOff(pan = 0, level = 1) {
    this.noiseBurst({ dur: 0.45, freq: 3800, endFreq: 900, q: 0.9, gain: 0.22 * level, pan });
    // kurzes Flattern
    this.noiseBurst({ dur: 0.18, freq: 600, endFreq: 300, q: 4, gain: 0.08 * level, pan, delay: 0.05 });
  }

  /** Fehlzündung / Knall aus dem Auspuff */
  backfire(pan = 0, level = 1) {
    this.noiseBurst({ dur: 0.12, freq: 220, q: 0.7, gain: 0.5 * level, type: 'lowpass', pan });
    this.noiseBurst({ dur: 0.08, freq: 900, q: 1, gain: 0.2 * level, pan, delay: 0.09 });
  }

  /** Mechanisches Schaltgeräusch */
  shiftClunk(pan = 0) {
    this.noiseBurst({ dur: 0.06, freq: 2500, q: 2, gain: 0.12, pan });
  }

  /** Bewertungs-Jingle */
  ratingSound(rating) {
    if (rating === 'perfect') { this.beep(1318, 0.08, 'triangle', 0.12); setTimeout(() => this.beep(1760, 0.12, 'triangle', 0.12), 70); }
    else if (rating === 'good') this.beep(1046, 0.09, 'triangle', 0.09);
    else this.beep(330, 0.12, 'square', 0.05);
  }

  /** Ampel-Töne */
  treeBeep(kind) {
    if (kind === 'stage') this.beep(660, 0.06, 'square', 0.06);
    else if (kind === 'amber') this.beep(880, 0.1, 'sine', 0.18);
    else if (kind === 'green') this.beep(1320, 0.28, 'sine', 0.24);
    else if (kind === 'red') { this.beep(180, 0.5, 'sawtooth', 0.16); }
  }

  /** UI-Klick */
  click() { this.beep(1600, 0.03, 'sine', 0.05); }

  /** Kurzer Jubel-Akkord bei Sieg / Rekord */
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.beep(f, 0.16, 'triangle', 0.1), i * 90));
  }
}
