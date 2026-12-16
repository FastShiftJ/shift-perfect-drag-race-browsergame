/**
 * game.js – Einstiegspunkt und Spielsteuerung von „Shift Perfect“.
 * Verantwortlich für: Spielschleife (fester Physik-Zeitschritt), Rennablauf
 * (Christmas Tree, Launch, Schalten, Ziel), Eingaben, Ergebnisse, Fortschritt.
 */
import * as Storage from './storage.js';
import {
  CARS, OPPONENTS, BONUS_OPPONENT, buildSpec, dailySetup, mulberry32, tuningCost,
} from './cars.js';
import { CarSim, AIDriver, PHYS_DT, QUARTER, MARKS } from './physics.js';
import { World } from './scene.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';

const SLOWMO_SCALE = 0.22;      // Zeitlupenfaktor beim knappen Zieleinlauf
const AMBER_STEP = 0.5;         // Abstand der gelben Lichter (Sportsman-Tree)

/** Zwischenzeiten eines Ghosts aus seinen Positionsdaten berechnen */
function ghostSplits(g) {
  const splits = {};
  const speeds = {};
  let mi = 0;
  const p = g.pos;
  for (let i = 1; i < p.length && mi < MARKS.length; i++) {
    while (mi < MARKS.length && p[i] >= MARKS[mi].d) {
      const f = (MARKS[mi].d - p[i - 1]) / Math.max(1e-6, p[i] - p[i - 1]);
      splits[MARKS[mi].id] = (i - 1 + f) * g.dt;
      speeds[MARKS[mi].id] = (p[i] - p[i - 1]) / g.dt;
      mi++;
    }
  }
  if (g.et) splits.quarter = g.et;
  return { splits, speeds };
}

class Game {
  constructor() {
    const st = Storage.load();
    if (!st.colors) st.colors = {};

    this.audio = new AudioEngine();
    this.audio.volume = st.settings.volume;
    this.audio.muted = st.settings.muted;

    this.world = new World(document.getElementById('scene'), st.settings.quality);
    this.ui = new UI(this);

    this.input = { gas: false };
    this.state = 'menu';         // 'menu' | 'race' | 'result'
    this.race = null;
    this.paused = false;
    this.acc = 0;
    this.timeScale = 1;
    this.targetScale = 1;
    this.last = performance.now();
    this.lastFrameNow = this.last;
    this.voices = { player: null, opp: null };

    this._bindInput();
    if (this.ui.isTouch) this.world.raceOffsetY = 0.13;
    this.world.setCar('player', st.selectedCar, this.carColor(st.selectedCar));
    this.world.setCameraMode('menu');
    this.ui.show('menu');
    // Beim allerersten Start das Tutorial zeigen
    if (!st.tutorialSeen) setTimeout(() => { if (this.state === 'menu') this.ui.openTutorial(); }, 700);

    requestAnimationFrame((t) => this._frame(t));
  }

  /* ================= Eingabe ================= */

  _bindInput() {
    // Audio erst nach erster Interaktion freischalten (iOS/Safari-Regeln)
    const unlock = () => this.audio.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { capture: true, passive: true });

    /*
     * Tastenbelegung:
     *   Shift (links/rechts) halten = Gas → vor dem Start hochdrehen
     *   Leertaste oder ↑           = Launch bei Grün · Hochschalten
     */
    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' && e.code !== 'Escape') return;

      // Tutorial geöffnet: Tasten blättern nur durch die Seiten
      if (this.ui.tutorialOpen) {
        if (['ArrowRight', 'Enter', 'Space'].includes(e.code)) { e.preventDefault(); if (!e.repeat) this.ui.tutorialStep(1); }
        else if (e.code === 'ArrowLeft') { e.preventDefault(); this.ui.tutorialStep(-1); }
        else if (e.code === 'Escape') { e.preventDefault(); this.ui.closeTutorial(); }
        return;
      }

      switch (e.code) {
        case 'ShiftLeft':
        case 'ShiftRight':
          if (this.state === 'race') { e.preventDefault(); this.input.gas = true; }
          break;
        case 'Space':
        case 'ArrowUp':
          // Im Rennen/Ergebnis nie einen fokussierten Button „mitklicken“
          if (this.state !== 'menu') e.preventDefault();
          if (e.repeat) break;
          if (this.state === 'race') this.action();
          else if (this.state === 'result' && e.code === 'Space' && performance.now() - this.resultAt > 800) this.retry();
          break;
        case 'Escape':
        case 'KeyP':
          if (this.state === 'race') this.togglePause();
          else if (this.state === 'menu' && this.ui.current && this.ui.current !== 'menu') this.ui.show('menu');
          break;
        case 'KeyH':
          if (this.state === 'menu') this.ui.openTutorial();
          break;
        case 'KeyM':
          this.toggleMute();
          this.ui.updateCredits();
          break;
        case 'Enter':
        case 'KeyR':
          if (this.state === 'result' && !e.repeat) { e.preventDefault(); this.retry(); }
          break;
        default:
          break;
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.input.gas = false;
      if (e.code === 'Space' && this.state !== 'menu') e.preventDefault();
    });
    window.addEventListener('blur', () => { this.input.gas = false; });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'race' && !this.paused && !(this.race && this.race.over)) this.togglePause(true);
    });

    // Touch-Buttons
    const gas = document.getElementById('btn-gas');
    const shift = document.getElementById('btn-shift');
    const gasOn = (e) => { e.preventDefault(); this.input.gas = true; gas.classList.add('down'); try { gas.setPointerCapture(e.pointerId); } catch (err) { /* egal */ } };
    const gasOff = () => { this.input.gas = false; gas.classList.remove('down'); };
    gas.addEventListener('pointerdown', gasOn);
    gas.addEventListener('pointerup', gasOff);
    gas.addEventListener('pointercancel', gasOff);
    gas.addEventListener('lostpointercapture', gasOff);
    shift.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      shift.classList.add('down');
      this.action();
    });
    const shiftUp = () => shift.classList.remove('down');
    shift.addEventListener('pointerup', shiftUp);
    shift.addEventListener('pointercancel', shiftUp);
    // Kontextmenü / Doppeltipp-Zoom auf den Buttons verhindern
    for (const b of [gas, shift]) b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Launch (vor dem Start) bzw. Hochschalten */
  action() {
    const r = this.race;
    if (this.state !== 'race' || !r || this.paused || r.over) return;
    const p = r.player;
    if (p.phase === 'pre') {
      if (r.t < r.stageAt) return;                // noch nicht gestaged → ignorieren
      // Exakte Reaktionszeit: Zeitpunkt des Tastendrucks innerhalb des aktuellen Frames
      const extra = ((performance.now() - this.lastFrameNow) / 1000) * this.timeScale;
      const tPress = r.t + Math.max(0, Math.min(0.05, extra));
      if (tPress < r.greenAt) {
        this._foul(tPress - r.greenAt);
        return;
      }
      r.playerRt = tPress - r.greenAt;
      p.launch();
    } else if (p.phase === 'run') {
      p.shift();
    }
  }

  /* ================= Rennen starten ================= */

  startCareer(idx) {
    const st = Storage.get();
    const opp = idx === 'bonus' ? BONUS_OPPONENT : OPPONENTS[idx];
    if (!opp) return;
    const carId = st.selectedCar;
    const rematch = idx === 'bonus' ? st.career.bonusDone : idx < st.career.beaten;
    this.startRace({
      mode: 'career', idx, opp, rematch, carId,
      tuning: { ...Storage.getTuning(carId) }, color: this.carColor(carId),
    });
  }

  startTimeAttack(carId) {
    const st = Storage.get();
    if (!st.unlockedCars.includes(carId)) carId = st.selectedCar;
    this.startRace({
      mode: 'timeattack', carId,
      tuning: { ...Storage.getTuning(carId) }, color: this.carColor(carId),
      ghost: Storage.decompressGhost(st.ghosts[carId]),
    });
  }

  startDaily() {
    const date = Storage.todayKey();
    const d = dailySetup(date);
    this.startRace({ mode: 'daily', date, carId: d.carId, tuning: d.tuning, color: d.color, opp: d.rival, seed: d.seed });
  }

  startRace(cfg) {
    this.lastCfg = cfg;
    const spec = buildSpec(cfg.carId, cfg.tuning);
    const player = new CarSim(spec);
    let opp = null;
    let ai = null;
    if (cfg.opp) {
      // Daily: Rivale mit festem Seed → jeden Tag gleich stark
      const rng = cfg.mode === 'daily' ? mulberry32(cfg.seed) : Math.random;
      opp = new CarSim(buildSpec(cfg.opp.car, cfg.opp.tuning), rng);
      ai = new AIDriver(opp, cfg.opp.skill, rng);
    }
    const ghost = cfg.ghost || null;

    // Ampel-Zeitplan
    const prestageAt = 0.9;
    const stageAt = 1.8;
    const amberAt = stageAt + 0.7 + Math.random() * 1.3;
    const greenAt = amberAt + AMBER_STEP * 3;

    this.race = {
      cfg, spec, player, opp, ai, ghost,
      t: 0, prestageAt, stageAt, amberAt, greenAt,
      playerRt: null, foul: false, foulRt: null,
      finishT: null, oppFinishT: null, ghostX: 0,
      samples: [], over: false,
      slowmoDone: false, slowmoActive: false, slowmoReal: 0,
      treeKey: '', lastTreePhase: -1,
      shiftHintShown: false, camChased: false,
    };

    // Welt vorbereiten (Modelle sind gecacht → kein Nachladen)
    this.world.setCar('player', cfg.carId, cfg.color);
    if (opp) this.world.setCar('opp', cfg.opp.car, cfg.opp.color);
    else if (ghost) this.world.setCar('opp', cfg.carId, cfg.color, true);
    else this.world.hideCar('opp');
    this.world.clearEffects();
    this.world.setBoard('player', null, null);
    this.world.setBoard('opp', null, null);
    this.world.setCameraMode('intro');
    this.world.setTree({});
    this.world.placeCar('player', 0);
    if (this.world.cars.opp) this.world.placeCar('opp', 0);

    // Sound
    this.audio.stopAllEngines();
    this.voices.player = this.audio.createEngine({ cylinders: spec.cylinders, ev: spec.ev, turbo: !!spec.turbo, pan: 0.15, level: 1 });
    this.voices.opp = opp ? this.audio.createEngine({ cylinders: opp.spec.cylinders, ev: opp.spec.ev, turbo: !!opp.spec.turbo, pan: -0.45, level: 0.45 }) : null;
    this.audio.setPaused(false);

    // HUD
    const oppName = opp ? cfg.opp.name : ghost ? 'Ghost' : '';
    this.ui.hideScreens();
    this.ui.showPause(false);
    this.ui.setupHUD({ spec, oppName, hasOpp: !!(opp || ghost) });
    this.ui.showHUD(true);

    // Fokus von Buttons nehmen, damit die Leertaste nur schaltet
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();

    this.state = 'race';
    this.paused = false;
    this.acc = 0;
    this.timeScale = 1;
    this.targetScale = 1;
    this.input.gas = false;
  }

  /* ================= Rennlogik pro Physik-Schritt ================= */

  _raceStep(dt) {
    const r = this.race;
    r.t += dt;
    const tg = r.t - r.greenAt;
    const p = r.player;

    if (p.phase === 'pre') p.revHeld = this.input.gas && !r.over;
    if (r.ai) r.ai.update(tg);
    p.step(dt);
    if (r.opp) r.opp.step(dt);
    if (p.finished && r.finishT == null) r.finishT = r.t;

    // Ghost-Aufzeichnung (alle 50 ms ab dem Launch, bis kurz hinter die Ziellinie)
    if (p.phase !== 'pre' && !r.foul) {
      const recT = p.phase === 'run' ? p.time : p.et + (r.t - r.finishT);
      const maxN = p.finished ? Math.ceil(p.et / Storage.GHOST_DT) + 12 : Infinity;
      while (recT >= r.samples.length * Storage.GHOST_DT && r.samples.length < maxN) r.samples.push(p.x);
    }

    // Ghost-Wiedergabe
    if (r.ghost) {
      r.ghostX = Storage.ghostPositionAt(r.ghost, tg - r.ghost.rt);
      if (r.oppFinishT == null && r.ghostX >= QUARTER) r.oppFinishT = r.t;
    }
    if (r.opp && r.opp.finished && r.oppFinishT == null) r.oppFinishT = r.t;
    if (p.finished && r.finishT == null) r.finishT = r.t;

    this._updateTree();

    if (r.over) return;

    // Zeitlupe bei knappem Zieleinlauf
    const oppX = this._oppX();
    if (!r.slowmoDone && oppX != null && p.phase === 'run' && QUARTER - p.x < 24 && QUARTER - p.x > 2) {
      if (Math.abs(p.x - oppX) < 3.2 && oppX < QUARTER) {
        r.slowmoDone = true;
        r.slowmoActive = true;
        r.slowmoReal = 0;
        this.targetScale = SLOWMO_SCALE;
        this.world.setCameraMode('finish');
      }
    }

    // Rennende: Spieler im Ziel, Gegner im Ziel (oder deutlich zurück)
    if (r.finishT != null) {
      const oppDone = oppX == null || r.oppFinishT != null;
      const since = r.t - r.finishT;
      if ((oppDone && since > 0.9) || since > 3.5) this._endRace();
    }
  }

  _oppX() {
    const r = this.race;
    if (!r) return null;
    if (r.opp) return r.opp.x;
    if (r.ghost) return r.ghostX;
    return null;
  }

  /** Christmas-Tree-Zustand berechnen, Pieptöne bei Übergängen */
  _updateTree() {
    const r = this.race;
    const t = r.t;
    let phase = 0;
    if (t >= r.prestageAt) phase = 1;
    if (t >= r.stageAt) phase = 2;
    for (let i = 0; i < 3; i++) if (t >= r.amberAt + i * AMBER_STEP) phase = 3 + i;
    if (t >= r.greenAt) phase = 6;
    if (phase !== r.lastTreePhase) {
      if (phase === 2) this.audio.treeBeep('stage');
      if (phase >= 3 && phase <= 5) this.audio.treeBeep('amber');
      if (phase === 6 && !r.foul) this.audio.treeBeep('green');
      r.lastTreePhase = phase;
    }
    const lane = (car, foul) => {
      const left = car && car.phase !== 'pre' && car.x > 0.4;
      return {
        prestage: phase >= 1 && !(car && car.x > 0.2),
        stage: phase >= 2 && !left,
        amber: [0, 1, 2].map((i) => phase === 3 + i && !foul),
        green: phase >= 6 && !foul,
        red: !!foul,
      };
    };
    const state = {
      player: lane(r.player, r.foul),
      opp: (r.opp || r.ghost) ? lane(r.opp || { phase: r.ghostX > 0 ? 'run' : 'pre', x: r.ghostX }, false) : {},
    };
    const key = JSON.stringify(state);
    if (key !== r.treeKey) {
      r.treeKey = key;
      this.world.setTree(state);
      this.ui.setTree(state);
    }
  }

  /** Frühstart: Rotlicht, Rennen verloren */
  _foul(rt) {
    const r = this.race;
    r.foul = true;
    r.foulRt = rt;
    r.playerRt = rt;
    this.audio.treeBeep('red');
    this.ui.setHint('FRÜHSTART – Rotlicht!', 'bad');
    this.ui.showRating('late', 'Rotlicht');
    this._updateTree();
    this.input.gas = false;
    setTimeout(() => { if (this.race === r && !r.over) this._endRace(); }, 1600);
  }

  /* ================= Ereignisse → Sound, Effekte, HUD ================= */

  _processEvents() {
    const r = this.race;
    const p = r.player;
    for (const ev of p.events) {
      if (ev.type === 'launch') {
        this.world.addShake(0.09);
        this.world.setCameraMode('chase');
        r.camChased = true;
        const rt = r.playerRt != null ? `RT ${r.playerRt.toFixed(3).replace('.', ',')} s` : '';
        this.ui.showRating(ev.rating, rt);
        this.ui.fadeTree();
        if (ev.rating === 'spin') this.world.emitSmoke('player', 3, 0);
        if (!p.spec.ev) this.audio.backfire(0.1, 0.6);
      } else if (ev.type === 'shift') {
        this.ui.showRating(ev.rating, `${ev.gear}. Gang`);
        this.audio.ratingSound(ev.rating);
        this.audio.shiftClunk(0.1);
        if (ev.turbo) {
          this.audio.blowOff(0.15, 1);
          this.world.emitFlame('player', ev.rating === 'perfect' ? 1.4 : 1);
        } else if (!p.spec.ev && (ev.rating === 'late' || ev.rating === 'perfect')) {
          this.audio.backfire(0.1, 0.5);
        }
        if (!r.shiftHintShown) { r.shiftHintShown = true; this.ui.setHint(''); }
      } else if (ev.type === 'limiter') {
        if (!p.spec.ev && Math.random() < 0.35) {
          this.audio.backfire(0.1, 0.35);
          if (p.phase === 'run') this.world.emitFlame('player', 0.5);
        }
      } else if (ev.type === 'finish') {
        this.world.setBoard('player', p.et, p.trap * 3.6);
      }
    }
    p.events.length = 0;

    if (r.opp) {
      for (const ev of r.opp.events) {
        if (ev.type === 'shift') {
          if (ev.turbo) { this.audio.blowOff(-0.45, 0.4); this.world.emitFlame('opp', 1); }
        } else if (ev.type === 'launch' && ev.rating === 'spin') {
          this.world.emitSmoke('opp', 3, 0);
        } else if (ev.type === 'finish') {
          this.world.setBoard('opp', r.opp.et, r.opp.trap * 3.6);
        }
      }
      r.opp.events.length = 0;
    }
    if (r.ghost && r.oppFinishT != null && !r.ghostBoard) {
      r.ghostBoard = true;
      const gs = ghostSplits(r.ghost);
      this.world.setBoard('opp', r.ghost.et, (gs.speeds.quarter || 0) * 3.6);
    }
  }

  /** Hinweistexte während der Startphase */
  _updateHints() {
    const r = this.race;
    if (r.over || r.foul) return;
    const p = r.player;
    const touch = this.ui.isTouch;
    const gasKey = touch ? '<b>GAS</b>' : '<kbd>Shift</kbd>';
    const goKey = touch ? '<b>LAUNCH</b>' : '<kbd>Leertaste</kbd>';
    if (p.phase === 'pre') {
      if (r.t < r.greenAt) {
        this.ui.setHint(`${gasKey} halten → Nadel ins <span class="g">grüne Fenster</span><br>Bei <span class="g">GRÜN</span>: ${goKey}`);
      } else if (r.t - r.greenAt > 2.5) {
        this.ui.setHint(`Los! Drück ${goKey}!`, 'warn');
      } else this.ui.setHint(`<span class="g">GRÜN!</span> ${goKey}`, 'go');
    } else if (p.phase === 'run' && !r.shiftHintShown && p.time > 0.5) {
      this.ui.setHint(`Schalten mit ${touch ? '<b>SCHALTEN</b>' : '<kbd>Leertaste</kbd>'}, wenn die LEDs <span class="b">blau</span> blinken`);
    }
  }

  /* ================= Rennende & Auswertung ================= */

  _endRace() {
    const r = this.race;
    if (r.over) return;
    r.over = true;
    this.targetScale = 1;
    this.input.gas = false;
    const st = Storage.get();
    const cfg = r.cfg;
    const p = r.player;

    // Spielerwerte
    const me = {
      rt: r.playerRt, splits: r.foul ? {} : p.splits, speeds: r.foul ? {} : p.speeds,
      shifts: r.foul ? [] : p.shifts, launchRating: r.foul ? null : p.launchRating, launchRpm: Math.round(p.launchRpm),
    };
    // Gegnerwerte
    let opp = null;
    if (r.opp) opp = { rt: r.ai.rt, splits: r.opp.splits, speeds: r.opp.speeds, et: r.opp.et };
    else if (r.ghost) { const gs = ghostSplits(r.ghost); opp = { rt: r.ghost.rt, splits: gs.splits, speeds: gs.speeds, et: r.ghost.et }; }

    // Ergebnis (Paket = Reaktionszeit + Laufzeit, wie im echten Bracket Racing)
    let outcome = 'none';
    let margin = '';
    if (r.foul) outcome = 'lose';
    else if (opp) {
      const mine = r.playerRt + p.et;
      const theirs = opp.et ? opp.rt + opp.et : Infinity;
      outcome = mine < theirs ? 'win' : 'lose';
      if (isFinite(theirs)) margin = `${Math.abs(theirs - mine).toFixed(3).replace('.', ',')} s`;
      if (r.ghost) outcome = mine < theirs ? 'win' : 'lose';
    }

    // Credits
    const credits = [];
    let record = '';
    if (!r.foul) {
      if (cfg.mode === 'career') {
        if (outcome === 'win') credits.push([cfg.rematch ? 'Revanche gewonnen' : 'Sieg', cfg.rematch ? Math.round(cfg.opp.reward * 0.4) : cfg.opp.reward]);
        else credits.push(['Startgeld', 60]);
      } else if (cfg.mode === 'timeattack') {
        credits.push(['Time-Attack-Lauf', 60]);
      } else if (cfg.mode === 'daily') {
        credits.push(['Daily-Lauf', 40]);
      }
      if (p.launchRating === 'perfect') credits.push(['Perfect Launch', 40]);
      const perf = p.shifts.filter((s) => s.rating === 'perfect').length;
      const good = p.shifts.filter((s) => s.rating === 'good').length;
      if (perf) credits.push([`${perf}× Perfect Shift`, perf * 25]);
      if (good) credits.push([`${good}× Good Shift`, good * 10]);
      if (r.playerRt != null && r.playerRt < 0.1) credits.push(['Hole Shot (RT < 0,100)', 30]);

      // Bestzeiten & Ghost (Karriere + Time Attack mit eigenem Auto)
      if (cfg.mode !== 'daily') {
        const best = st.bestTimes[cfg.carId];
        if (!best || p.et < best.et) {
          st.bestTimes[cfg.carId] = { et: +p.et.toFixed(3), trap: +p.trap.toFixed(2), rt: +r.playerRt.toFixed(3), date: new Date().toLocaleDateString('de-DE') };
          st.ghosts[cfg.carId] = Storage.compressGhost(r.samples, r.playerRt, p.et);
          if (best) { record = `${CARS[cfg.carId].name}: ${p.et.toFixed(3).replace('.', ',')} s (vorher ${best.et.toFixed(3).replace('.', ',')} s)`; credits.push(['Neuer Rekord', 150]); }
          else record = cfg.mode === 'timeattack' ? `Erste Bestzeit: ${p.et.toFixed(3).replace('.', ',')} s` : '';
        }
      }
      // Daily
      if (cfg.mode === 'daily') {
        const first = Storage.registerDailyPlay();
        if (first) credits.push([`Tagesbonus (Serie ${st.daily.streak})`, 100 + 20 * Math.min(10, st.daily.streak)]);
        const db = st.daily.best[cfg.date];
        if (!db || p.et < db) {
          if (db) { record = `Tagesbestzeit: ${p.et.toFixed(3).replace('.', ',')} s`; credits.push(['Neue Tagesbestzeit', 60]); }
          st.daily.best[cfg.date] = +p.et.toFixed(3);
          // Alte Tageseinträge aufräumen (nur 30 Tage behalten)
          const keys = Object.keys(st.daily.best).sort();
          while (keys.length > 30) delete st.daily.best[keys.shift()];
        }
      }
      // Statistik
      st.stats.perfectShifts += perf;
      if (st.stats.bestRt == null || r.playerRt < st.stats.bestRt) st.stats.bestRt = +r.playerRt.toFixed(3);
    }
    st.stats.races += 1;
    if (outcome === 'win') st.stats.wins += 1;

    // Karriere-Fortschritt
    let canNext = false;
    let subline = '';
    if (cfg.mode === 'career') {
      if (outcome === 'win') {
        if (cfg.idx === 'bonus') {
          if (!st.career.bonusDone) {
            st.career.bonusDone = true;
            if (!st.unlockedCars.includes('volt')) st.unlockedCars.push('volt');
            subline = 'Volt-E freigeschaltet! Du findest ihn in der Garage.';
          }
        } else if (cfg.idx === st.career.beaten) {
          st.career.beaten += 1;
          subline = OPPONENTS[cfg.idx].boss ? 'Boss besiegt! Die Bonus-Challenge wartet.' : `${OPPONENTS[cfg.idx].name} besiegt.`;
        }
        canNext = st.career.beaten < OPPONENTS.length || !st.career.bonusDone;
        if (cfg.idx === 'bonus') canNext = false;
      } else if (!r.foul) {
        subline = 'Tipp: Tuning in der Garage oder ein besseres Auto hilft.';
      }
    } else if (cfg.mode === 'timeattack') {
      subline = r.ghost ? (outcome === 'win' ? 'Ghost geschlagen!' : 'Dein Ghost war schneller.') : 'Dein Ghost fährt ab jetzt mit.';
    } else if (cfg.mode === 'daily') {
      subline = `Serie: ${st.daily.streak} ${st.daily.streak === 1 ? 'Tag' : 'Tage'} 🔥`;
    }
    if (r.foul) subline = `Reaktionszeit ${r.foulRt.toFixed(3).replace('.', ',')} s – zu früh losgefahren.`;

    const total = credits.reduce((a, [, v]) => a + v, 0);
    st.credits += total;
    Storage.save();

    const modeLabel = cfg.mode === 'career' ? (cfg.idx === 'bonus' ? 'Bonus-Challenge' : `Karriere · Gegner ${cfg.idx + 1}/10`) : cfg.mode === 'timeattack' ? 'Time Attack' : 'Daily Challenge';
    const result = {
      modeLabel, outcome, foul: r.foul, margin, record, subline, credits, canNext,
      player: me, opp,
      oppLabel: r.opp ? cfg.opp.name.replace(/^(BOSS|Bonus): /, '') : 'GHOST',
      carLabel: `${CARS[cfg.carId].name}`,
    };

    // Kamera & HUD
    setTimeout(() => {
      if (this.race !== r) return;
      this.ui.showHUD(false);
      this.ui.showResult(result);
      this.state = 'result';
      this.resultAt = performance.now();
      if (outcome === 'win' || record) this.audio.fanfare();
    }, r.foul ? 0 : 700);
    this.world.setCameraMode('outro');
  }

  /* ================= Hauptschleife ================= */

  _frame(now) {
    requestAnimationFrame((t) => this._frame(t));
    const realDt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    let simDt = realDt;
    const r = this.race;

    if ((this.state === 'race' || this.state === 'result') && r && !this.paused) {
      // Zeitlupe weich ein- und ausblenden
      if (r.slowmoActive) {
        r.slowmoReal += realDt;
        const oppDone = r.oppFinishT != null;
        if ((r.player.finished && oppDone && r.slowmoReal > 0.6) || r.slowmoReal > 2.6) {
          r.slowmoActive = false;
          this.targetScale = 1;
          this.world.setCameraMode('outro');
        }
      }
      this.timeScale += (this.targetScale - this.timeScale) * Math.min(1, realDt * 12);
      simDt = realDt * this.timeScale;
      this.acc += simDt;
      let n = 0;
      while (this.acc >= PHYS_DT && n < 240) {
        this._raceStep(PHYS_DT);
        this.acc -= PHYS_DT;
        n++;
      }
      this.lastFrameNow = now;
      this._processEvents();
      this._updateHints();
      this._updateRaceVisuals(realDt);
      if (r.camChased === false && r.t > 2.6 && this.world.camMode === 'intro') { r.camChased = true; this.world.setCameraMode('chase'); }
      if (r.finishT != null && !r.slowmoActive && this.world.camMode === 'chase' && r.t - r.finishT > 0.3) this.world.setCameraMode('outro');
    } else if (this.state === 'menu') {
      this.world.placeCar('player', 0, { launched: false, rpmShake: 0.15 });
    }

    const pv = r && this.state !== 'menu' ? r.player.v : 0;
    this.world.update(this.state === 'menu' ? realDt : simDt, {
      playerX: r && this.state !== 'menu' ? r.player.x : 0,
      playerV: pv,
      oppX: this._oppX(),
      excite: this.state === 'menu' ? 0.15 : 0.3 + Math.min(1, pv / 60),
    });
    this.world.render();
  }

  _updateRaceVisuals(realDt) {
    const r = this.race;
    const p = r.player;
    const w = this.world;
    const launched = p.phase !== 'pre';
    w.placeCar('player', p.x, {
      wheelAngle: p.wheelAngle, accel: p.a, braking: p.phase === 'done', spin: p.spin,
      launched, rpmShake: p.rpm / p.spec.limiter,
    });
    const fpsK = Math.min(2, realDt * 60) * (this.timeScale < 0.9 ? 0.5 : 1);
    if (p.spin > 0.05 && p.phase === 'run') w.emitSmoke('player', p.spin * fpsK, p.v);
    if (r.opp) {
      const o = r.opp;
      w.placeCar('opp', o.x, {
        wheelAngle: o.wheelAngle, accel: o.a, braking: o.phase === 'done', spin: o.spin,
        launched: o.phase !== 'pre', rpmShake: o.rpm / o.spec.limiter,
      });
      if (o.spin > 0.05 && o.phase === 'run') w.emitSmoke('opp', o.spin * fpsK, o.v);
    } else if (r.ghost) {
      w.placeCar('opp', r.ghostX, { wheelAngle: r.ghostX / 0.33, launched: r.ghostX > 0 });
    }

    // HUD
    const raceTime = p.phase === 'pre' ? 0 : p.finished ? p.et : p.time;
    if (!r.over) this.ui.updateHUD({ car: p, raceTime, oppX: this._oppX(), launched });

    // Motorsound
    if (this.voices.player) {
      this.voices.player.update({ rpm: p.rpm, throttle: p.throttle, boost: p.boost, spin: p.spin, limiter: p.onLimiter, speed: p.v });
    }
    if (this.voices.opp && r.opp) {
      const o = r.opp;
      // Lautstärke des Gegners mit dem Abstand dämpfen
      const gap = Math.abs(o.x - p.x);
      this.voices.opp.level = 0.45 / (1 + gap * 0.04);
      this.voices.opp.update({ rpm: o.rpm, throttle: o.throttle, boost: o.boost, spin: o.spin, limiter: o.onLimiter, speed: o.v });
    }
  }

  /* ================= Menü-Aktionen ================= */

  onScreen() {
    if (this.state !== 'menu') return;
    const st = Storage.get();
    this.world.setCar('player', st.selectedCar, this.carColor(st.selectedCar));
    this.world.hideCar('opp');
    if (this.world.camMode !== 'menu') this.world.setCameraMode('menu');
  }

  retry() {
    const c = this.lastCfg;
    if (!c) return;
    if (c.mode === 'timeattack') this.startTimeAttack(c.carId);
    else if (c.mode === 'daily') this.startDaily();
    else this.startCareer(c.idx);
  }

  nextOpponent() {
    const st = Storage.get();
    if (st.career.beaten < OPPONENTS.length) this.startCareer(st.career.beaten);
    else if (!st.career.bonusDone) this.startCareer('bonus');
    else this.quitToMenu();
  }

  quitToMenu() {
    this.audio.stopAllEngines();
    this.voices = { player: null, opp: null };
    this.paused = false;
    this.ui.showPause(false);
    this.ui.showHUD(false);
    this.state = 'menu';
    this.race = null;
    this.timeScale = 1;
    this.targetScale = 1;
    this.world.clearEffects();
    this.world.setTree({});
    this.world.setCameraMode('menu');
    this.ui.show('menu');
  }

  togglePause(force) {
    if (this.state !== 'race' || !this.race || this.race.over) return;
    this.paused = typeof force === 'boolean' ? force : !this.paused;
    this.input.gas = false;
    this.ui.showPause(this.paused);
    this.audio.setPaused(this.paused);
    this.last = performance.now();
  }

  toggleMute() {
    const st = Storage.get();
    Storage.updateSettings({ muted: !st.settings.muted });
    this.audio.setMuted(Storage.get().settings.muted);
  }

  setVolume(v) {
    Storage.updateSettings({ volume: v });
    this.audio.setVolume(v);
  }

  setQuality(q) {
    if (Storage.get().settings.quality === q) return;
    Storage.updateSettings({ quality: q });
    this.world.setQuality(q);
  }

  carColor(id) {
    const st = Storage.get();
    return (st.colors && st.colors[id]) || CARS[id].color;
  }

  paintCar(id, color) {
    const st = Storage.get();
    if (!st.colors) st.colors = {};
    st.colors[id] = color;
    Storage.save();
    if (st.selectedCar === id) this.world.setCar('player', id, color);
  }

  selectCar(id) {
    const st = Storage.get();
    if (!st.unlockedCars.includes(id)) return;
    st.selectedCar = id;
    Storage.save();
    this.world.setCar('player', id, this.carColor(id));
  }

  buyCar(id) {
    const car = CARS[id];
    const st = Storage.get();
    if (car.unlock !== 'buy' || st.unlockedCars.includes(id)) return false;
    if (!Storage.spendCredits(car.price)) return false;
    st.unlockedCars.push(id);
    st.selectedCar = id;
    Storage.save();
    this.world.setCar('player', id, this.carColor(id));
    return true;
  }

  upgrade(carId, cat) {
    const t = Storage.getTuning(carId);
    const cost = tuningCost(carId, cat, t[cat] || 0);
    if (cost == null) return 'max';
    if (!Storage.spendCredits(cost)) return false;
    t[cat] = (t[cat] || 0) + 1;
    Storage.save();
    return true;
  }

  setFinalDrive(carId, v) {
    const t = Storage.getTuning(carId);
    t.fd = Math.max(-1, Math.min(1, v));
    Storage.save();
  }

  resetProgress() {
    Storage.resetProgress();
    const st = Storage.get();
    st.colors = {};
    Storage.save();
    this.world.setCar('player', st.selectedCar, this.carColor(st.selectedCar));
  }
}

/* ---------- Start ---------- */
try {
  window.__shiftPerfect = new Game();
  window.__spBooted = true;
  document.getElementById('loading').classList.add('done');
} catch (err) {
  console.error(err);
  const msg = document.getElementById('loading-msg');
  if (msg) {
    msg.innerHTML = 'Das Spiel konnte nicht gestartet werden.<br><small>WebGL wird benötigt. Bitte aktiviere Hardwarebeschleunigung oder nutze einen aktuellen Browser.</small>';
  }
  window.__spBooted = true;
}

