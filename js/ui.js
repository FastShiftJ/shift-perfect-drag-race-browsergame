/**
 * ui.js – Alle DOM-Oberflächen: Hauptmenü (Bento-Grid), Garage, Tuning mit
 * Leistungsdiagramm, Karriere, Time Attack, Daily, Einstellungen, HUD, Pause, Timeslip.
 * Klicks laufen über Event-Delegation (data-action / data-arg).
 */
import * as Storage from './storage.js';
import {
  CARS, CAR_ORDER, TUNING_CATS, TUNING_MAX, tuningInfo, tuningCost, buildSpec, peakFigures,
  OPPONENTS, BONUS_OPPONENT, FINAL_DRIVE_LABEL, dailySetup,
} from './cars.js';
import { simulatePerfect, engineTorque, enginePowerKW, RATING_LABEL } from './physics.js';
import { tutorialPages, visualHTML, animateVisual } from './tutorial.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Zahlformat (deutsch) */
const fmt = (n, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtTime = (t) => (t == null || !isFinite(t) ? '–' : t.toFixed(3).replace('.', ','));
const kmh = (ms) => ms * 3.6;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const PAINTS = ['#ff7a00', '#e9eef2', '#1d1f24', '#b3121b', '#2457ff', '#3a4a63', '#0fbf8a', '#ffd23f', '#8e5bff'];

/** Cache für Schätzzeiten (Simulation ist schnell, aber nicht kostenlos) */
const etCache = new Map();
function estimate(carId, tuning) {
  const key = carId + JSON.stringify(tuning);
  if (!etCache.has(key)) etCache.set(key, simulatePerfect(buildSpec(carId, tuning)));
  return etCache.get(key);
}

export class UI {
  constructor(game) {
    this.game = game;
    this.current = null;
    this.tuneCar = null;
    this.tuneCat = 'engine';
    this.taCar = null;
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    document.body.classList.toggle('touch', this.isTouch);

    this.app = $('#app');
    this.app.addEventListener('click', (e) => this.onClick(e));
    this.app.addEventListener('input', (e) => this.onInput(e));

    this._buildHUD();

    // Tutorial-Zustand
    this.tutorialOpen = false;
    this.tutPage = 0;
    this._tutRaf = 0;
    // Klick auf den abgedunkelten Hintergrund schließt das Tutorial
    $('#tutorial').addEventListener('click', (e) => {
      if (e.target.id === 'tutorial') this.closeTutorial();
    });
    // Wischen auf Touch-Geräten blättert
    let sx = null;
    $('#tutorial').addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    $('#tutorial').addEventListener('touchend', (e) => {
      if (sx == null) return;
      const dx = e.changedTouches[0].clientX - sx;
      sx = null;
      if (Math.abs(dx) > 60) this.tutorialStep(dx < 0 ? 1 : -1);
    });
  }

  /* ================= Tutorial ================= */

  openTutorial(page = 0) {
    if (this.tutorialOpen) return;
    // Läuft gerade ein Rennen, wird es pausiert
    const g = this.game;
    if (g.state === 'race' && !g.paused) g.togglePause(true);
    this.tutorialOpen = true;
    this.tutPages = tutorialPages(this.isTouch);
    this.tutPage = Math.max(0, Math.min(page, this.tutPages.length - 1));
    $('#tut-dots').innerHTML = this.tutPages.map((p, i) => `<button class="tut-dot" data-action="tut-go" data-arg="${i}" aria-label="Seite ${i + 1}: ${esc(p.title)}"></button>`).join('');
    this._renderTutorial();
    $('#tutorial').classList.add('open');
    // Animationsschleife für die Grafik der aktuellen Seite
    const loop = (now) => {
      if (!this.tutorialOpen) return;
      const pg = this.tutPages[this.tutPage];
      animateVisual(pg.visual, $('#tut-visual'), Math.max(0, now - this._tutT0) / 1000);
      this._tutRaf = requestAnimationFrame(loop);
    };
    this._tutRaf = requestAnimationFrame(loop);
  }

  closeTutorial() {
    if (!this.tutorialOpen) return;
    this.tutorialOpen = false;
    cancelAnimationFrame(this._tutRaf);
    $('#tutorial').classList.remove('open');
    const st = Storage.get();
    if (!st.tutorialSeen) { st.tutorialSeen = true; Storage.save(); }
  }

  /** dir: +1 / -1; nach der letzten Seite schließt „Weiter“ das Tutorial */
  tutorialStep(dir) {
    if (!this.tutorialOpen) return;
    const n = this.tutPage + dir;
    if (n >= this.tutPages.length) { this.closeTutorial(); return; }
    if (n < 0 || n === this.tutPage) return;
    this.tutPage = n;
    this._renderTutorial();
  }

  _renderTutorial() {
    const p = this.tutPages[this.tutPage];
    const last = this.tutPage === this.tutPages.length - 1;
    $('#tut-kicker').textContent = `${p.kicker} · ${this.tutPage + 1}/${this.tutPages.length}`;
    $('#tut-title').textContent = p.title;
    $('#tut-body').innerHTML = p.body;
    $('#tut-body').scrollTop = 0;
    $('#tut-visual').innerHTML = visualHTML(p.visual, this.isTouch);
    $('#tut-visual').dataset.v = p.visual;
    $('#tut-prev').disabled = this.tutPage === 0;
    $('#tut-next').textContent = last ? 'Los geht’s!' : 'Weiter ›';
    $$('#tut-dots .tut-dot').forEach((d, i) => d.classList.toggle('on', i === this.tutPage));
    this._tutT0 = performance.now();
    // Kurze Einblend-Animation beim Seitenwechsel
    const dlg = $('.tut-dialog');
    dlg.classList.remove('flip');
    void dlg.offsetWidth;
    dlg.classList.add('flip');
  }

  /* ================= Navigation ================= */

  show(name) {
    const target = $(`#screen-${name}`);
    if (!target) return;
    const render = this['render_' + name];
    if (render) render.call(this, target);
    $$('.screen').forEach((s) => s.classList.toggle('active', s === target));
    this.current = name;
    const inMenus = !['result'].includes(name);
    $('#topbar').classList.toggle('visible', inMenus);
    $('#topbar').classList.toggle('show-back', name !== 'menu');
    this.updateCredits();
    this.game.onScreen(name);
  }

  hideScreens() {
    $$('.screen').forEach((s) => s.classList.remove('active'));
    $('#topbar').classList.remove('visible');
    this.current = null;
  }

  updateCredits() {
    $('#credits-value').textContent = fmt(Storage.get().credits);
    const s = Storage.get().settings;
    $('#mute-btn').classList.toggle('muted', s.muted);
    $('#mute-btn').setAttribute('aria-label', s.muted ? 'Ton an' : 'Ton aus');
  }

  /** Kleine Animation, wenn sich Credits ändern */
  bumpCredits() {
    const el = $('#credits-pill');
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  toast(msg, kind = '') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'show ' + kind;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.className = ''; }, 2400);
  }

  confirm(title, text, okLabel = 'Bestätigen') {
    return new Promise((resolve) => {
      const m = $('#modal');
      $('#modal-title').textContent = title;
      $('#modal-text').textContent = text;
      $('#modal-ok').textContent = okLabel;
      m.classList.add('open');
      const done = (v) => {
        m.classList.remove('open');
        $('#modal-ok').onclick = null;
        $('#modal-cancel').onclick = null;
        resolve(v);
      };
      $('#modal-ok').onclick = () => done(true);
      $('#modal-cancel').onclick = () => done(false);
    });
  }

  /* ================= Event-Delegation ================= */

  onClick(e) {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const a = el.dataset.action;
    const arg = el.dataset.arg;
    const g = this.game;
    g.audio.click();
    switch (a) {
      case 'nav': this.show(arg); break;
      case 'back': this.show('menu'); break;
      case 'career-race': g.startCareer(+arg); break;
      case 'bonus-race': g.startCareer('bonus'); break;
      case 'ta-car': this.taCar = arg; this.show('timeattack'); break;
      case 'ta-start': g.startTimeAttack(this.taCar || Storage.get().selectedCar); break;
      case 'daily-start': g.startDaily(); break;
      case 'car-select': g.selectCar(arg); this.show('garage'); break;
      case 'car-buy': this.buyCar(arg); break;
      case 'car-paint': { const [id, col] = arg.split('|'); g.paintCar(id, col); this.show('garage'); break; }
      case 'tune-car': this.tuneCar = arg; this.show('tuning'); break;
      case 'tune-cat': this.tuneCat = arg; this.show('tuning'); break;
      case 'tune-buy': this.buyTuning(arg); break;
      case 'tune-fd': g.setFinalDrive(this.tuneCar, +arg); this.show('tuning'); break;
      case 'quality': g.setQuality(arg); this.show('settings'); break;
      case 'mute': g.toggleMute(); this.updateCredits(); if (this.current === 'settings') this.show('settings'); break;
      case 'reset': this.resetProgress(); break;
      case 'pause': g.togglePause(); break;
      case 'resume': g.togglePause(false); break;
      case 'restart': g.retry(); break;
      case 'quit': g.quitToMenu(); break;
      case 'retry': g.retry(); break;
      case 'next': g.nextOpponent(); break;
      case 'menu': g.quitToMenu(); break;
      case 'tutorial': this.openTutorial(); break;
      case 'tut-next': this.tutorialStep(1); break;
      case 'tut-prev': this.tutorialStep(-1); break;
      case 'tut-go': this.tutorialStep(+arg - this.tutPage); break;
      case 'tut-close': this.closeTutorial(); break;
      default: break;
    }
  }

  onInput(e) {
    if (e.target.id === 'volume') {
      this.game.setVolume(+e.target.value / 100);
      $('#volume-val').textContent = e.target.value + ' %';
    }
  }

  async buyCar(id) {
    const car = CARS[id];
    const ok = await this.confirm(`${car.name} kaufen?`, `Preis: ${fmt(car.price)} Credits. Du hast ${fmt(Storage.get().credits)} Credits.`, 'Kaufen');
    if (!ok) return;
    if (this.game.buyCar(id)) { this.toast(`${car.name} gehört dir!`, 'good'); this.bumpCredits(); }
    else this.toast('Nicht genug Credits', 'bad');
    this.show('garage');
  }

  buyTuning(cat) {
    const res = this.game.upgrade(this.tuneCar, cat);
    if (res === true) { this.toast('Upgrade eingebaut', 'good'); this.bumpCredits(); }
    else if (res === 'max') this.toast('Bereits maximal');
    else this.toast('Nicht genug Credits', 'bad');
    this.show('tuning');
  }

  async resetProgress() {
    const ok = await this.confirm('Fortschritt zurücksetzen?', 'Credits, Autos, Tuning, Bestzeiten, Ghosts und Daily-Serie werden gelöscht. Das kann nicht rückgängig gemacht werden.', 'Alles löschen');
    if (!ok) return;
    this.game.resetProgress();
    this.toast('Fortschritt zurückgesetzt');
    this.show('menu');
  }

  /* ================= Hauptmenü (Bento-Grid) ================= */

  render_menu(root) {
    const s = Storage.get();
    const carId = s.selectedCar;
    const car = CARS[carId];
    const spec = buildSpec(carId, Storage.getTuning(carId));
    const pk = peakFigures(spec);
    const careerIdx = Math.min(s.career.beaten, OPPONENTS.length);
    const careerDone = careerIdx >= OPPONENTS.length;
    const nextOpp = careerDone ? (s.career.bonusDone ? null : BONUS_OPPONENT) : OPPONENTS[careerIdx];
    const best = s.bestTimes[carId];
    const today = Storage.todayKey();
    const daily = dailySetup(today);
    const dBest = s.daily.best[today];
    const streak = Storage.currentStreak();
    const tunedLv = TUNING_CATS.reduce((a, c) => a + (Storage.getTuning(carId)[c] || 0), 0);

    root.innerHTML = `
      <div class="bento menu-bento">
        <button class="tile tile-career glass" data-action="nav" data-arg="career">
          <div class="tile-kicker">Karriere</div>
          <div class="tile-title">${nextOpp ? esc(nextOpp.name) : 'Leiter abgeschlossen'}</div>
          <div class="tile-sub">${nextOpp ? `${CARS[nextOpp.car].name} · „${esc(nextOpp.quote)}“` : 'Du bist der König der Viertelmeile.'}</div>
          <div class="ladder-dots">${OPPONENTS.map((o, i) => `<i class="${i < s.career.beaten ? 'done' : i === s.career.beaten ? 'next' : ''} ${o.boss ? 'boss' : ''}"></i>`).join('')}<i class="bonus ${s.career.bonusDone ? 'done' : ''}"></i></div>
          <div class="tile-cta">${nextOpp ? 'Zum Rennen' : 'Revanchen fahren'} <span>→</span></div>
        </button>
        <button class="tile tile-ta glass" data-action="nav" data-arg="timeattack">
          <div class="tile-kicker">Time Attack</div>
          <div class="tile-big num">${best ? fmtTime(best.et) : '<span class="ph">--,---</span>'}<small>s</small></div>
          <div class="tile-sub">Gegen deinen Ghost · ${car.name}</div>
        </button>
        <button class="tile tile-daily glass" data-action="nav" data-arg="daily">
          <div class="tile-kicker">Daily Challenge</div>
          <div class="tile-title sm">${CARS[daily.carId].name}</div>
          <div class="tile-sub">${dBest ? `Heute: <b class="num">${fmtTime(dBest)} s</b>` : 'Heute noch nicht gefahren'}</div>
          <div class="streak ${streak ? 'on' : ''}"><span class="flame">🔥</span><b class="num">${streak}</b> ${streak === 1 ? 'Tag' : 'Tage'}</div>
        </button>
        <button class="tile tile-garage glass" data-action="nav" data-arg="garage">
          <div class="tile-kicker">Garage</div>
          <div class="tile-title sm">${car.name}</div>
          <div class="tile-sub">${pk.ps} PS · ${fmt(spec.mass)} kg · ${car.drive}</div>
          <div class="swatch" style="--c:${this.game.carColor(carId)}"></div>
        </button>
        <button class="tile tile-tuning glass" data-action="tune-car" data-arg="${carId}">
          <div class="tile-kicker">Tuning</div>
          <div class="tile-big num">${tunedLv}<small>/15</small></div>
          <div class="tile-sub">Stufen verbaut</div>
        </button>
        <div class="tile tile-stats glass">
          <div class="tile-kicker">Statistik</div>
          <div class="stats-row">
            <div><b class="num">${s.stats.races}</b><span>Rennen</span></div>
            <div><b class="num">${s.stats.wins}</b><span>Siege</span></div>
            <div><b class="num">${s.stats.perfectShifts}</b><span>Perfect</span></div>
            <div><b class="num">${s.stats.bestRt != null ? fmtTime(s.stats.bestRt) : '–'}</b><span>Beste RT</span></div>
          </div>
        </div>
        <button class="tile tile-tutorial glass" data-action="tutorial">
          <div class="tile-kicker">Tutorial</div>
          <div class="tile-title sm">So spielst du</div>
          <div class="tile-sub">Ziel, Tasten, Launch &amp; Schalten</div>
          <div class="tile-cta">Öffnen <span>→</span></div>
        </button>
      </div>`;
  }

  /* ================= Garage ================= */

  render_garage(root) {
    const s = Storage.get();
    const cards = CAR_ORDER.map((id) => {
      const car = CARS[id];
      const owned = s.unlockedCars.includes(id);
      const tuning = Storage.getTuning(id);
      const spec = buildSpec(id, tuning);
      const pk = peakFigures(spec);
      const est = estimate(id, tuning);
      const sel = s.selectedCar === id;
      const color = this.game.carColor(id);
      const bars = [
        ['Leistung', pk.ps / 1300],
        ['Traktion', (spec.mu * (car.drive === 'AWD' ? 1.15 : 1) - 0.8) / 0.9],
        ['Gewicht', 1 - (spec.mass - 1000) / 1100],
        ['Schaltfenster', car.perfectBand / 420],
      ];
      let action;
      if (owned) action = sel ? '<span class="pill pill-on">Ausgewählt</span>' : `<button class="btn" data-action="car-select" data-arg="${id}">Auswählen</button>`;
      else if (car.unlock === 'buy') action = `<button class="btn btn-accent" data-action="car-buy" data-arg="${id}" ${s.credits < car.price ? 'disabled' : ''}>Kaufen · ${fmt(car.price)} Cr</button>`;
      else action = '<span class="pill pill-lock">🔒 Bonus-Challenge gewinnen</span>';
      return `
        <article class="car-card glass ${sel ? 'selected' : ''} ${owned ? '' : 'locked'}">
          <div class="car-head">
            <div>
              <div class="tile-kicker">${car.drive} · ${esc(car.engine)}</div>
              <h3>${car.name}</h3>
              <p class="muted">${esc(car.tagline)}</p>
            </div>
            <div class="diff" title="Schwierigkeit">${'●'.repeat(car.difficulty)}${'○'.repeat(3 - car.difficulty)}</div>
          </div>
          <p class="car-desc">${esc(car.desc)}</p>
          <div class="car-figs">
            <div><b class="num">${pk.ps}</b><span>PS</span></div>
            <div><b class="num">${pk.nm}</b><span>Nm</span></div>
            <div><b class="num">${fmt(spec.mass)}</b><span>kg</span></div>
            <div><b class="num">${fmtTime(est.et)}</b><span>s ideal</span></div>
          </div>
          <div class="bars">${bars.map(([l, v]) => `<div class="bar-row"><span>${l}</span><div class="bar"><i style="width:${Math.round(Math.max(0.05, Math.min(1, v)) * 100)}%"></i></div></div>`).join('')}</div>
          ${owned ? `<div class="paints">${PAINTS.map((p) => `<button class="paint ${p === color ? 'on' : ''}" style="--c:${p}" data-action="car-paint" data-arg="${id}|${p}" aria-label="Lackfarbe ${p}"></button>`).join('')}</div>` : ''}
          <div class="car-actions">${action}${owned ? `<button class="btn btn-ghost" data-action="tune-car" data-arg="${id}">Tuning</button>` : ''}</div>
        </article>`;
    }).join('');
    root.innerHTML = `
      <div class="screen-head"><h2>Garage</h2><p class="muted">Wähle dein Auto. Gekaufte Autos behalten ihr Tuning.</p></div>
      <div class="bento garage-grid">${cards}</div>`;
  }

  /* ================= Tuning ================= */

  render_tuning(root) {
    const s = Storage.get();
    if (!this.tuneCar || !s.unlockedCars.includes(this.tuneCar)) this.tuneCar = s.selectedCar;
    const id = this.tuneCar;
    const car = CARS[id];
    const tuning = Storage.getTuning(id);
    const cat = this.tuneCat;
    const lvl = tuning[cat] || 0;
    const preview = { ...tuning, [cat]: Math.min(TUNING_MAX, lvl + 1) };
    const hasPreview = lvl < TUNING_MAX;
    const specNow = buildSpec(id, tuning);
    const specNext = buildSpec(id, preview);
    const pkNow = peakFigures(specNow);
    const pkNext = peakFigures(specNext);
    const etNow = estimate(id, tuning);
    const etNext = estimate(id, preview);

    const tabs = s.unlockedCars.map((cid) => `<button class="seg ${cid === id ? 'on' : ''}" data-action="tune-car" data-arg="${cid}">${CARS[cid].name}</button>`).join('');
    const cats = TUNING_CATS.map((c) => {
      const info = tuningInfo(car, c);
      const l = tuning[c] || 0;
      const cost = tuningCost(id, c, l);
      return `
        <button class="tune-cat glass ${c === cat ? 'on' : ''}" data-action="tune-cat" data-arg="${c}">
          <span class="tc-icon">${info.icon}</span>
          <span class="tc-body"><b>${info.name}</b><small>${info.desc}</small></span>
          <span class="tc-lvl">${[0, 1, 2].map((k) => `<i class="${k < l ? 'on' : ''}"></i>`).join('')}</span>
          <span class="tc-cost num">${cost == null ? 'MAX' : fmt(cost) + ' Cr'}</span>
        </button>`;
    }).join('');
    const cost = tuningCost(id, cat, lvl);
    const delta = (a, b, d = 0, unit = '', inv = false) => {
      if (!hasPreview || Math.abs(b - a) < 1e-9) return `<b class="num">${fmt(a, d)}${unit}</b>`;
      const better = inv ? b < a : b > a;
      return `<b class="num">${fmt(a, d)}${unit}</b><em class="${better ? 'up' : 'down'} num">→ ${fmt(b, d)}${unit}</em>`;
    };

    root.innerHTML = `
      <div class="screen-head"><h2>Tuning</h2><div class="segmented">${tabs}</div></div>
      <div class="tuning-layout">
        <div class="tune-list">${cats}
          <div class="fd glass">
            <div><b>Achsübersetzung</b><small>Kurz = mehr Zugkraft, Lang = mehr Endtempo (kostenlos)</small></div>
            <div class="segmented small">${[-1, 0, 1].map((v) => `<button class="seg ${tuning.fd === v ? 'on' : ''}" data-action="tune-fd" data-arg="${v}">${FINAL_DRIVE_LABEL[v]}</button>`).join('')}</div>
          </div>
        </div>
        <div class="tune-detail glass">
          <div class="chart-head">
            <div><div class="tile-kicker">Leistungsdiagramm</div><b>${car.name} · ${tuningInfo(car, cat).name} ${hasPreview ? `Stufe ${lvl} → ${lvl + 1}` : '(ausgebaut)'}</b></div>
            <div class="legend"><span class="lg now">Aktuell</span>${hasPreview ? '<span class="lg next">Nach Upgrade</span>' : ''}<span class="lg dash">Leistung (gestrichelt)</span></div>
          </div>
          <canvas id="tune-chart"></canvas>
          <div class="tune-figs">
            <div><span>Leistung</span>${delta(pkNow.ps, pkNext.ps, 0, ' PS')}</div>
            <div><span>Drehmoment</span>${delta(pkNow.nm, pkNext.nm, 0, ' Nm')}</div>
            <div><span>Gewicht</span>${delta(specNow.mass, specNext.mass, 0, ' kg', true)}</div>
            <div><span>Grip µ</span>${delta(specNow.mu, specNext.mu, 2)}</div>
            <div><span>Schaltzeit</span>${delta(specNow.shiftTime * 1000, specNext.shiftTime * 1000, 0, ' ms', true)}</div>
            <div><span>1/4 Meile (ideal)</span>${delta(etNow.et, etNext.et, 2, ' s', true)}</div>
          </div>
          <div class="tune-buy">
            <div class="muted small">Launch-Fenster: <b class="num">${fmt(specNow.launch.lo)}–${fmt(specNow.launch.hi)}</b> U/min · Perfect-Schaltpunkt: <b class="num">${fmt(specNow.shiftRpm[0] || 0)}</b> U/min</div>
            <button class="btn btn-accent big" data-action="tune-buy" data-arg="${cat}" ${cost == null || s.credits < cost ? 'disabled' : ''}>${cost == null ? 'Ausgebaut' : `Einbauen · ${fmt(cost)} Cr`}</button>
          </div>
        </div>
      </div>`;
    requestAnimationFrame(() => this.drawChart($('#tune-chart', root), specNow, hasPreview ? specNext : null));
  }

  /** Drehmoment (durchgezogen) und Leistung (gestrichelt), vorher/nachher */
  drawChart(canvas, a, b) {
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext('2d');
    g.scale(dpr, dpr);
    const pad = { l: 44, r: 46, t: 24, b: 26 };
    const maxRpm = Math.max(a.limiter, b ? b.limiter : 0) + 200;
    const minRpm = Math.max(500, a.idle);
    const samples = (spec, fn) => {
      const out = [];
      for (let r = minRpm; r <= spec.limiter; r += (maxRpm - minRpm) / 120) out.push([r, fn(spec, r)]);
      return out;
    };
    const tq = (spec, r) => engineTorque(spec, r, 1);
    const pw = (spec, r) => enginePowerKW(spec, r, 1) * 1.3596;
    const sets = [a, b].filter(Boolean).map((s) => ({ t: samples(s, tq), p: samples(s, pw) }));
    const maxT = Math.max(...sets.flatMap((s) => s.t.map((x) => x[1]))) * 1.12;
    const maxP = Math.max(...sets.flatMap((s) => s.p.map((x) => x[1]))) * 1.12;
    const X = (r) => pad.l + ((r - minRpm) / (maxRpm - minRpm)) * (W - pad.l - pad.r);
    const YT = (v) => H - pad.b - (v / maxT) * (H - pad.t - pad.b);
    const YP = (v) => H - pad.b - (v / maxP) * (H - pad.t - pad.b);

    g.clearRect(0, 0, W, H);
    g.font = '11px -apple-system, Inter, system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.strokeStyle = 'rgba(255,255,255,0.07)';
    g.lineWidth = 1;
    const step = maxRpm > 12000 ? 2000 : 1000;
    for (let r = Math.ceil(minRpm / step) * step; r <= maxRpm; r += step) {
      g.beginPath(); g.moveTo(X(r), pad.t); g.lineTo(X(r), H - pad.b); g.stroke();
      g.textAlign = 'center';
      g.fillText(`${r / 1000}k`, X(r), H - 8);
    }
    for (let k = 0; k <= 4; k++) {
      const y = pad.t + (k / 4) * (H - pad.t - pad.b);
      g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke();
      g.textAlign = 'right';
      g.fillText(Math.round(maxT * (1 - k / 4)), pad.l - 6, y + 4);
      g.textAlign = 'left';
      g.fillText(Math.round(maxP * (1 - k / 4)), W - pad.r + 6, y + 4);
    }
    g.textAlign = 'left'; g.fillText('Nm', 6, 11);
    g.textAlign = 'right'; g.fillText('PS', W - 4, 11);

    const line = (pts, Y, color, dash, width) => {
      g.beginPath();
      g.setLineDash(dash);
      g.strokeStyle = color;
      g.lineWidth = width;
      pts.forEach(([r, v], i) => (i ? g.lineTo(X(r), Y(v)) : g.moveTo(X(r), Y(v))));
      g.stroke();
      g.setLineDash([]);
    };
    // Fläche unter der neuen Drehmomentkurve
    if (sets[1]) {
      const grd = g.createLinearGradient(0, pad.t, 0, H - pad.b);
      grd.addColorStop(0, 'rgba(255,122,0,0.28)');
      grd.addColorStop(1, 'rgba(255,122,0,0)');
      g.beginPath();
      sets[1].t.forEach(([r, v], i) => (i ? g.lineTo(X(r), YT(v)) : g.moveTo(X(r), YT(v))));
      g.lineTo(X(sets[1].t[sets[1].t.length - 1][0]), H - pad.b);
      g.lineTo(X(sets[1].t[0][0]), H - pad.b);
      g.fillStyle = grd;
      g.fill();
    }
    line(sets[0].t, YT, 'rgba(255,255,255,0.85)', [], 2);
    line(sets[0].p, YP, 'rgba(255,255,255,0.55)', [5, 4], 1.6);
    if (sets[1]) {
      line(sets[1].t, YT, '#ff7a00', [], 2.4);
      line(sets[1].p, YP, '#ff9a3c', [5, 4], 2);
    }
    // Begrenzer markieren
    g.strokeStyle = 'rgba(255,60,60,0.6)';
    g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(X(a.limiter), pad.t); g.lineTo(X(a.limiter), H - pad.b); g.stroke();
    g.setLineDash([]);
  }

  /* ================= Karriere ================= */

  render_career(root) {
    const s = Storage.get();
    const rows = OPPONENTS.map((o, i) => {
      const beaten = i < s.career.beaten;
      const next = i === s.career.beaten;
      const locked = i > s.career.beaten;
      const est = estimate(o.car, o.tuning);
      const reward = beaten ? Math.round(o.reward * 0.4) : o.reward;
      return `
        <div class="opp-row glass ${beaten ? 'beaten' : ''} ${next ? 'next' : ''} ${locked ? 'locked' : ''} ${o.boss ? 'boss' : ''}">
          <div class="opp-num num">${String(i + 1).padStart(2, '0')}</div>
          <div class="opp-swatch" style="--c:${o.color}"></div>
          <div class="opp-main"><b>${esc(o.name)}</b><small>${CARS[o.car].name} · ideal ${fmtTime(est.et)} s · „${esc(o.quote)}“</small></div>
          <div class="opp-reward num">${fmt(reward)} Cr</div>
          ${locked ? '<span class="pill pill-lock">🔒</span>'
            : `<button class="btn ${next ? 'btn-accent' : 'btn-ghost'}" data-action="career-race" data-arg="${i}">${beaten ? 'Revanche' : 'Rennen'}</button>`}
        </div>`;
    }).join('');
    const b = BONUS_OPPONENT;
    const bonusOpen = s.career.beaten >= OPPONENTS.length;
    const bonusRow = `
      <div class="opp-row glass bonus ${s.career.bonusDone ? 'beaten' : ''} ${bonusOpen ? 'next' : 'locked'}">
        <div class="opp-num">⚡</div>
        <div class="opp-swatch" style="--c:${b.color}"></div>
        <div class="opp-main"><b>${esc(b.name)}</b><small>Sieg schaltet den Volt-E frei · „${esc(b.quote)}“</small></div>
        <div class="opp-reward num">${s.career.bonusDone ? fmt(Math.round(b.reward * 0.4)) : fmt(b.reward)} Cr</div>
        ${bonusOpen ? `<button class="btn ${s.career.bonusDone ? 'btn-ghost' : 'btn-accent'}" data-action="bonus-race">${s.career.bonusDone ? 'Revanche' : 'Challenge'}</button>` : '<span class="pill pill-lock">🔒 Boss besiegen</span>'}
      </div>`;
    root.innerHTML = `
      <div class="screen-head"><h2>Karriere</h2><p class="muted">Du fährst mit: <b>${CARS[s.selectedCar].name}</b> · ${s.career.beaten}/${OPPONENTS.length} besiegt</p></div>
      <div class="opp-list">${rows}${bonusRow}</div>`;
  }

  /* ================= Time Attack ================= */

  render_timeattack(root) {
    const s = Storage.get();
    if (!this.taCar || !s.unlockedCars.includes(this.taCar)) this.taCar = s.selectedCar;
    const id = this.taCar;
    const best = s.bestTimes[id];
    const hasGhost = !!s.ghosts[id];
    const est = estimate(id, Storage.getTuning(id));
    const tabs = s.unlockedCars.map((cid) => `<button class="seg ${cid === id ? 'on' : ''}" data-action="ta-car" data-arg="${cid}">${CARS[cid].name}</button>`).join('');
    const allBest = CAR_ORDER.map((cid) => {
      const b = s.bestTimes[cid];
      return `<div class="pb-row ${cid === id ? 'on' : ''}"><span>${CARS[cid].name}</span><b class="num">${b ? fmtTime(b.et) + ' s' : '–'}</b><small class="num">${b ? fmt(kmh(b.trap), 1) + ' km/h' : ''}</small></div>`;
    }).join('');
    root.innerHTML = `
      <div class="screen-head"><h2>Time Attack</h2><div class="segmented">${tabs}</div></div>
      <div class="bento ta-grid">
        <div class="tile glass ta-main">
          <div class="tile-kicker">Bestzeit · ${CARS[id].name}</div>
          <div class="tile-huge num">${best ? fmtTime(best.et) : '<span class="ph">--,---</span>'}<small>s</small></div>
          <div class="tile-sub">${best ? `${fmt(kmh(best.trap), 1)} km/h · RT ${fmtTime(best.rt)} s · ${best.date || ''}` : 'Noch keine Zeit gefahren'}</div>
          <div class="ghost-info">${hasGhost ? '👻 Dein Ghost fährt auf der linken Bahn mit.' : 'Nach deinem ersten Lauf fährt dein Ghost mit.'}</div>
          <div class="muted small">Ideale Zeit mit aktuellem Tuning: <b class="num">${fmtTime(est.et)} s</b></div>
          <button class="btn btn-accent big" data-action="ta-start">Start</button>
        </div>
        <div class="tile glass ta-side">
          <div class="tile-kicker">Persönliche Bestzeiten</div>
          ${allBest}
        </div>
      </div>`;
  }

  /* ================= Daily ================= */

  render_daily(root) {
    const s = Storage.get();
    const today = Storage.todayKey();
    const d = dailySetup(today);
    const car = CARS[d.carId];
    const best = s.daily.best[today];
    const streak = Storage.currentStreak();
    const playedToday = s.daily.lastDate === today;
    const levels = TUNING_CATS.map((c) => `<div class="lvl-row"><span>${tuningInfo(car, c).name}</span><span class="tc-lvl">${[0, 1, 2].map((k) => `<i class="${k < d.tuning[c] ? 'on' : ''}"></i>`).join('')}</span></div>`).join('');
    const est = estimate(d.carId, d.tuning);
    const dateStr = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    root.innerHTML = `
      <div class="screen-head"><h2>Daily Challenge</h2><p class="muted">${dateStr} · Gleiches Auto & Setup für alle – nur dein Können zählt.</p></div>
      <div class="bento daily-grid">
        <div class="tile glass daily-main">
          <div class="tile-kicker">Auto des Tages</div>
          <div class="tile-title">${car.name}</div>
          <div class="tile-sub">${car.drive} · ${esc(car.engine)} · Übersetzung ${FINAL_DRIVE_LABEL[d.tuning.fd]}</div>
          <div class="levels">${levels}</div>
          <div class="muted small">Rivale: ${CARS[d.rival.car].name} · Ideal-Zeit deines Setups: ${fmtTime(est.et)} s</div>
          <button class="btn btn-accent big" data-action="daily-start">${playedToday ? 'Nochmal fahren' : 'Challenge starten'}</button>
        </div>
        <div class="tile glass daily-best">
          <div class="tile-kicker">Tagesbestzeit</div>
          <div class="tile-huge num">${best ? fmtTime(best) : '<span class="ph">--,---</span>'}<small>s</small></div>
        </div>
        <div class="tile glass daily-streak">
          <div class="tile-kicker">Serie</div>
          <div class="streak big ${streak ? 'on' : ''}"><span class="flame">🔥</span><b class="num">${streak}</b></div>
          <div class="tile-sub">${streak === 1 ? 'Tag' : 'Tage'} in Folge · Rekord ${s.daily.bestStreak}</div>
          <div class="muted small">${playedToday ? 'Heute erledigt ✓' : 'Fahre heute, um deine Serie zu halten.'}</div>
        </div>
      </div>`;
  }

  /* ================= Einstellungen ================= */

  render_settings(root) {
    const st = Storage.get().settings;
    const vol = Math.round(st.volume * 100);
    root.innerHTML = `
      <div class="screen-head"><h2>Einstellungen</h2></div>
      <div class="bento settings-grid">
        <div class="tile glass">
          <div class="tile-kicker">Grafik</div>
          <div class="segmented">
            <button class="seg ${st.quality === 'low' ? 'on' : ''}" data-action="quality" data-arg="low">Niedrig</button>
            <button class="seg ${st.quality === 'high' ? 'on' : ''}" data-action="quality" data-arg="high">Hoch</button>
          </div>
          <p class="muted small">Niedrig: geringere Auflösung, weniger Licht, Partikel und Zuschauer – ideal für ältere Smartphones. Kantenglättung ändert sich nach dem Neuladen.</p>
        </div>
        <div class="tile glass">
          <div class="tile-kicker">Sound</div>
          <div class="slider-row"><input id="volume" type="range" min="0" max="100" value="${vol}" aria-label="Lautstärke"><span id="volume-val" class="num">${vol} %</span></div>
          <button class="btn ${st.muted ? 'btn-accent' : 'btn-ghost'}" data-action="mute">${st.muted ? '🔇 Stumm – Ton einschalten' : '🔊 Ton an – stummschalten'}</button>
          <p class="muted small">Taste <kbd>M</kbd> schaltet jederzeit stumm.</p>
        </div>
        <div class="tile glass keys-tile">
          <div class="tile-kicker">Steuerung</div>
          <table class="keys">
            <tr><td><kbd>Shift</kbd> halten</td><td>Gas · Launch-Drehzahl halten (vor dem Start)</td></tr>
            <tr><td><kbd>Leertaste</kbd> oder <kbd>↑</kbd></td><td>Launch bei Grün · Hochschalten</td></tr>
            <tr><td><kbd>Esc</kbd> / <kbd>P</kbd></td><td>Pause</td></tr>
            <tr><td><kbd>Enter</kbd> / <kbd>R</kbd> / <kbd>Leertaste</kbd></td><td>Nochmal (Ergebnis-Screen)</td></tr>
            <tr><td><kbd>M</kbd></td><td>Ton an/aus</td></tr>
            <tr><td><kbd>H</kbd></td><td>Tutorial (im Menü)</td></tr>
            <tr><td>Touch links</td><td>GAS halten (Launch-Drehzahl)</td></tr>
            <tr><td>Touch rechts</td><td>LAUNCH / SCHALTEN</td></tr>
          </table>
          <button class="btn btn-ghost" data-action="tutorial">Tutorial öffnen</button>
        </div>
        <div class="tile glass danger-tile">
          <div class="tile-kicker">Speicherstand</div>
          <p class="muted small">Alles wird nur lokal in diesem Browser gespeichert (${Storage.isStorageOk() ? 'aktiv' : '⚠ Speichern nicht möglich – privater Modus?'}).</p>
          <button class="btn btn-danger" data-action="reset">Fortschritt zurücksetzen</button>
        </div>
        <div class="tile glass about-tile">
          <div class="tile-kicker">Über</div>
          <p class="small">Shift Perfect · ein Spiel von <b>Fast-Shift_J Studios</b>. Alle Fahrzeuge und Namen sind frei erfunden.</p>
        </div>
      </div>`;
  }

  /* ================= HUD ================= */

  _buildHUD() {
    // Shift-Light-LEDs
    const leds = $('#leds');
    leds.innerHTML = Array.from({ length: 10 }, (_, i) => `<i class="${i < 4 ? 'g' : i < 7 ? 'y' : 'r'}"></i>`).join('');
    this.ledEls = $$('#leds i');
    this.hud = {
      root: $('#hud'),
      fill: $('#tacho-fill'),
      win: $('#tacho-window'),
      red: $('#tacho-red'),
      marker: $('#tacho-marker'),
      ticks: $('#tacho-ticks'),
      gear: $('#hud-gear'),
      speed: $('#hud-speed'),
      rpm: $('#hud-rpm'),
      time: $('#hud-time'),
      hint: $('#hud-hint'),
      rating: $('#hud-rating'),
      meBar: $('#hud-me-bar'),
      oppBar: $('#hud-opp-bar'),
      oppName: $('#hud-opp-name'),
      shiftBtn: $('#btn-shift'),
      gasBtn: $('#btn-gas'),
      tree: $('#hud-tree'),
    };
    this.ledState = -1;
  }

  /** Polar → Kartesisch für den Bogen-Drehzahlmesser */
  _arc(a0, a1, r = 92) {
    const p = (a) => [110 + r * Math.cos((a * Math.PI) / 180), 110 + r * Math.sin((a * Math.PI) / 180)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    const large = a1 - a0 > 180 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  /** Bereitet das HUD für ein Rennen vor */
  setupHUD({ spec, oppName, hasOpp }) {
    this.spec = spec;
    this.maxRpm = Math.ceil((spec.limiter * 1.06) / 1000) * 1000;
    const ang = (rpm) => 150 + 240 * Math.min(1, rpm / this.maxRpm);
    this.ang = ang;
    $('#tacho-bg').setAttribute('d', this._arc(150, 390));
    this.hud.fill.setAttribute('d', this._arc(150, 390));
    this.hud.red.setAttribute('d', this._arc(ang(spec.limiter - (spec.ev ? 800 : 400)), 390));
    this.hud.win.setAttribute('d', this._arc(ang(spec.launch.lo), ang(spec.launch.hi), 80));
    // Skalenbeschriftung
    const step = this.maxRpm > 12000 ? 2000 : 1000;
    let ticks = '';
    for (let r = 0; r <= this.maxRpm; r += step) {
      const a = (ang(r) * Math.PI) / 180;
      const x = 110 + 68 * Math.cos(a);
      const y = 110 + 68 * Math.sin(a);
      ticks += `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}">${r / 1000}</text>`;
    }
    this.hud.ticks.innerHTML = ticks;
    this.hud.oppName.textContent = oppName || '';
    $('#hud-opp-lane').style.display = hasOpp ? '' : 'none';
    this.hud.rating.className = '';
    this.hud.rating.textContent = '';
    this.setHint('');
    this.hud.tree.classList.remove('fade');
    this.setTree({});
    this.lastGear = -1;
  }

  showHUD(on) {
    this.hud.root.classList.toggle('visible', on);
  }

  setHint(html, kind = '') {
    if (this._hint === html + kind) return;
    this._hint = html + kind;
    this.hud.hint.innerHTML = html;
    this.hud.hint.className = kind;
  }

  /** Bewertung groß einblenden */
  showRating(rating, extra = '') {
    const el = this.hud.rating;
    el.className = '';
    void el.offsetWidth;
    el.innerHTML = `${RATING_LABEL[rating] || rating}${extra ? `<small>${extra}</small>` : ''}`;
    el.className = 'show r-' + rating;
  }

  /** Mini-Christmas-Tree im HUD */
  setTree(state) {
    for (const lane of ['player', 'opp']) {
      const s = state[lane] || {};
      const col = $(`#hud-tree .col[data-lane="${lane}"]`);
      if (!col) continue;
      col.querySelector('.pre').classList.toggle('on', !!s.prestage);
      col.querySelector('.stage').classList.toggle('on', !!s.stage);
      col.querySelectorAll('.amber').forEach((b, i) => b.classList.toggle('on', !!(s.amber && s.amber[i])));
      col.querySelector('.green').classList.toggle('on', !!s.green);
      col.querySelector('.red').classList.toggle('on', !!s.red);
    }
  }

  fadeTree() { this.hud.tree.classList.add('fade'); }

  /** Pro Frame: Drehzahl, Tempo, Gang, LEDs, Fortschritt */
  updateHUD({ car, raceTime, oppX, launched }) {
    const s = this.spec;
    const h = this.hud;
    const rpm = car.rpm;
    h.fill.setAttribute('stroke-dasharray', `${((Math.min(rpm, this.maxRpm) / this.maxRpm) * 1000).toFixed(1)} 1000`);
    h.rpm.textContent = Math.round(rpm / 10) * 10;
    h.speed.textContent = Math.round(kmh(car.v));
    if (car.gear !== this.lastGear || launched !== this.lastLaunched) {
      h.gear.textContent = launched ? car.gear + 1 : 'N';
      this.lastGear = car.gear;
      this.lastLaunched = launched;
      h.win.style.opacity = launched ? 0 : 1;
      h.shiftBtn.textContent = launched ? 'SCHALTEN' : 'LAUNCH';
      h.gasBtn.classList.toggle('inactive', launched);
      // Markierung des optimalen Schaltpunkts im aktuellen Gang
      const opt = s.shiftRpm[car.gear];
      if (launched && opt) {
        const a = (this.ang(opt) * Math.PI) / 180;
        h.marker.setAttribute('x1', (110 + 80 * Math.cos(a)).toFixed(1));
        h.marker.setAttribute('y1', (110 + 80 * Math.sin(a)).toFixed(1));
        h.marker.setAttribute('x2', (110 + 101 * Math.cos(a)).toFixed(1));
        h.marker.setAttribute('y2', (110 + 101 * Math.sin(a)).toFixed(1));
        h.marker.style.opacity = 1;
      } else h.marker.style.opacity = 0;
    }
    h.time.textContent = raceTime > 0 ? raceTime.toFixed(3).replace('.', ',') : '0,000';
    h.meBar.style.transform = `scaleX(${Math.min(1, car.x / 402.336)})`;
    if (oppX != null) h.oppBar.style.transform = `scaleX(${Math.min(1, oppX / 402.336)})`;

    // Shift-Light-Leiste
    let state;
    let n = 0;
    if (!launched) {
      // Vor dem Start: zeigt das Launch-Fenster
      const w = s.launch;
      if (rpm > w.hi) state = 'over';
      else if (rpm >= w.lo) state = 'window';
      else { state = 'fill'; n = Math.floor((rpm / w.lo) * 9); }
    } else if (car.gear >= s.gears.length - 1) {
      state = car.onLimiter ? 'over' : 'off';
    } else {
      const opt = s.shiftRpm[car.gear];
      const band = s.perfectBand;
      const span = Math.max(1400, s.limiter * 0.24);
      if (Math.abs(rpm - opt) <= band) state = 'perfect';
      else if (rpm > opt + band) state = 'over';
      else { state = 'fill'; n = Math.max(0, Math.min(10, Math.floor(((rpm - (opt - span)) / (span - band)) * 10))); }
    }
    const key = state + n;
    if (key !== this.ledState) {
      this.ledState = key;
      const leds = $('#leds');
      leds.className = state;
      this.ledEls.forEach((el, i) => el.classList.toggle('on', state === 'fill' ? i < n : state !== 'off'));
    }
  }

  setShiftEnabled(on) {
    this.hud.shiftBtn.classList.toggle('disabled', !on);
  }

  /* ================= Pause ================= */

  showPause(on) {
    $('#pause').classList.toggle('open', on);
  }

  /* ================= Ergebnis / Timeslip ================= */

  showResult(r) {
    const root = $('#screen-result');
    const rowsDef = [
      ['R/T', (x) => (x.rt != null ? fmtTime(x.rt) : '–')],
      ['60 ft', (x) => fmtTime(x.splits.ft60)],
      ['330 ft', (x) => fmtTime(x.splits.ft330)],
      ['1/8 Meile', (x) => fmtTime(x.splits.eighth)],
      ['1/8 km/h', (x) => (x.speeds.eighth ? fmt(kmh(x.speeds.eighth), 1) : '–')],
      ['1000 ft', (x) => fmtTime(x.splits.ft1000)],
      ['1/4 Meile', (x) => fmtTime(x.splits.quarter)],
      ['1/4 km/h', (x) => (x.speeds.quarter ? fmt(kmh(x.speeds.quarter), 1) : '–')],
    ];
    const me = r.player;
    const op = r.opp;
    const slipRows = rowsDef.map(([label, fn], i) => `
      <tr class="${i === 6 ? 'et' : ''}"><td>${label}</td>${op ? `<td class="num">${fn(op)}</td>` : ''}<td class="num">${fn(me)}</td></tr>`).join('');
    const date = new Date().toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const chips = me.shifts.map((s) => `<span class="chip r-${s.rating}"><b>${s.gear}→${s.gear + 1}</b>${RATING_LABEL[s.rating]}<small class="num">${fmt(s.rpm)}</small></span>`).join('');
    const credits = r.credits.map(([l, v]) => `<div class="cr-row"><span>${l}</span><b class="num">+${fmt(v)}</b></div>`).join('');
    const total = r.credits.reduce((a, [, v]) => a + v, 0);

    let headline;
    let cls;
    if (r.foul) { headline = 'Frühstart'; cls = 'lose'; }
    else if (r.outcome === 'win') { headline = 'Sieg'; cls = 'win'; }
    else if (r.outcome === 'lose') { headline = 'Niederlage'; cls = 'lose'; }
    else { headline = 'Lauf beendet'; cls = 'neutral'; }

    root.innerHTML = `
      <div class="result-wrap">
        <div class="result-head ${cls}">
          <div class="tile-kicker">${esc(r.modeLabel)}</div>
          <h1>${headline}</h1>
          <p>${esc(r.subline || '')}</p>
        </div>
        ${r.record ? `<div class="record-banner"><span>★ Neuer Rekord ★</span><small>${esc(r.record)}</small></div>` : ''}
        <div class="result-grid">
          <div class="timeslip">
            <div class="slip-head">
              <b>FAST-SHIFT_J DRAGWAY</b>
              <span>TIMESLIP · ${date}</span>
            </div>
            <table>
              <thead><tr><th></th>${op ? `<th>${esc(r.oppLabel)}${r.outcome === 'lose' ? ' <em>WIN</em>' : ''}</th>` : ''}<th>DU${r.outcome === 'win' ? ' <em>WIN</em>' : ''}</th></tr></thead>
              <tbody>${slipRows}</tbody>
            </table>
            <div class="slip-foot">${esc(r.carLabel)}${r.margin ? ` · Vorsprung ${esc(r.margin)}` : ''}</div>
          </div>
          <div class="result-side glass">
            <div class="tile-kicker">Launch</div>
            <div class="chips">${me.launchRating ? `<span class="chip r-${me.launchRating}"><b>Start</b>${RATING_LABEL[me.launchRating]}<small class="num">${fmt(me.launchRpm)}</small></span>` : '<span class="chip r-late"><b>Start</b>Rotlicht</span>'}</div>
            <div class="tile-kicker">Schaltvorgänge</div>
            <div class="chips">${chips || '<span class="muted small">keine</span>'}</div>
            <div class="tile-kicker">Credits</div>
            <div class="credits-list">${credits}<div class="cr-row total"><span>Gesamt</span><b class="num">+${fmt(total)} Cr</b></div></div>
          </div>
        </div>
        <div class="result-actions">
          <button class="btn btn-accent big" data-action="retry">Nochmal <kbd>Enter</kbd></button>
          ${r.canNext ? '<button class="btn big" data-action="next">Nächster Gegner →</button>' : ''}
          <button class="btn btn-ghost big" data-action="menu">Menü</button>
        </div>
      </div>`;
    $$('.screen').forEach((s) => s.classList.toggle('active', s === root));
    $('#topbar').classList.remove('visible');
    this.current = 'result';
    this.updateCredits();
    if (total > 0) this.bumpCredits();
  }
}
