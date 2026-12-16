/**
 * storage.js – Zentrales, versioniertes Speichermodul für „Shift Perfect“.
 * Alle Daten liegen ausschließlich lokal im Browser (localStorage).
 */

export const STORAGE_KEY = 'fsj_shiftperfect_v1';
export const SAVE_VERSION = 1;

/** Leere Tuning-Konfiguration eines Autos */
export function emptyTuning() {
  return { engine: 0, turbo: 0, gearbox: 0, tires: 0, weight: 0, fd: 0 };
}

/** Standard-Speicherstand für neue Spieler */
function defaultSave() {
  return {
    version: SAVE_VERSION,
    credits: 1000,
    unlockedCars: ['kestrel'],
    selectedCar: 'kestrel',
    tuning: {
      kestrel: emptyTuning(),
      vanta: emptyTuning(),
      brute: emptyTuning(),
      volt: emptyTuning(),
    },
    career: { beaten: 0, bonusDone: false },
    bestTimes: {},        // carId -> { et, trap, rt, date }
    ghosts: {},           // carId -> komprimierter Ghost
    daily: { lastDate: '', streak: 0, bestStreak: 0, best: {} }, // best: datum -> et
    stats: { races: 0, wins: 0, perfectShifts: 0, bestRt: null },
    colors: {},           // carId -> Lackfarbe
    tutorialSeen: false,  // Tutorial beim ersten Start automatisch zeigen
    settings: { quality: 'high', volume: 0.7, muted: false },
  };
}

/** Tiefe Zusammenführung: fehlende Felder werden aus den Standardwerten ergänzt */
function mergeDefaults(target, defaults) {
  for (const key of Object.keys(defaults)) {
    const dv = defaults[key];
    if (target[key] === undefined || target[key] === null && dv !== null) {
      target[key] = structuredClone(dv);
    } else if (dv && typeof dv === 'object' && !Array.isArray(dv) && typeof target[key] === 'object') {
      mergeDefaults(target[key], dv);
    }
  }
  return target;
}

/** Migration älterer Speicherstände (künftige Versionen hängen hier an) */
function migrate(data) {
  if (!data || typeof data !== 'object') return defaultSave();
  if (typeof data.version !== 'number') data.version = 1;
  // Beispiel für spätere Versionen: if (data.version < 2) { ...; data.version = 2; }
  return mergeDefaults(data, defaultSave());
}

let state = null;
let storageOk = true;

/** Lädt den Speicherstand (einmalig) */
export function load() {
  if (state) return state;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    state = raw ? migrate(JSON.parse(raw)) : defaultSave();
  } catch (err) {
    // z. B. privater Modus oder defekte Daten
    console.warn('[Shift Perfect] Speicherstand nicht lesbar, starte neu.', err);
    storageOk = false;
    state = defaultSave();
  }
  return state;
}

/** Schreibt den aktuellen Stand zurück */
export function save() {
  if (!state) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageOk = true;
  } catch (err) {
    storageOk = false;
    console.warn('[Shift Perfect] Speichern fehlgeschlagen.', err);
  }
}

/** Direkter Zugriff auf den Zustand */
export function get() { return load(); }
export function isStorageOk() { return storageOk; }

/** Setzt den gesamten Fortschritt zurück (Einstellungen bleiben erhalten) */
export function resetProgress() {
  const keep = load().settings;
  state = defaultSave();
  state.settings = keep;
  save();
  return state;
}

/* ---------- Komfortfunktionen ---------- */

export function addCredits(n) {
  const s = load();
  s.credits = Math.max(0, Math.round(s.credits + n));
  save();
}

export function spendCredits(n) {
  const s = load();
  if (s.credits < n) return false;
  s.credits -= n;
  save();
  return true;
}

export function getTuning(carId) {
  const s = load();
  if (!s.tuning[carId]) s.tuning[carId] = emptyTuning();
  return s.tuning[carId];
}

export function updateSettings(patch) {
  Object.assign(load().settings, patch);
  save();
}

/* ---------- Ghost-Kompression ----------
 * Positionen werden alle 50 ms aufgezeichnet, in Dezimeter gerundet
 * und als Differenzen (Delta-Codierung) gespeichert. Ein 12-s-Lauf
 * belegt so nur ca. 240 kleine Ganzzahlen.
 */
export const GHOST_DT = 0.05;

export function compressGhost(samples, rt, et) {
  const d = [];
  let prev = 0;
  for (const x of samples) {
    const dm = Math.round(x * 10);
    d.push(dm - prev);
    prev = dm;
  }
  return { rt: +rt.toFixed(3), et: +et.toFixed(3), dt: GHOST_DT, d };
}

export function decompressGhost(g) {
  if (!g || !Array.isArray(g.d)) return null;
  const pos = new Float32Array(g.d.length);
  let acc = 0;
  for (let i = 0; i < g.d.length; i++) {
    acc += g.d[i];
    pos[i] = acc / 10;
  }
  return { rt: g.rt, et: g.et, dt: g.dt || GHOST_DT, pos };
}

/** Position eines Ghosts zur Zeit t (Sekunden seit dessen Start) – linear interpoliert */
export function ghostPositionAt(ghost, t) {
  if (!ghost || t <= 0) return 0;
  const f = t / ghost.dt;
  const i = Math.floor(f);
  const p = ghost.pos;
  if (i >= p.length - 1) {
    // nach dem Ziel: mit letzter Geschwindigkeit ausrollen lassen
    const last = p[p.length - 1], prev = p[p.length - 2] ?? last;
    const v = (last - prev) / ghost.dt;
    const extra = (f - (p.length - 1)) * ghost.dt;
    return last + Math.max(0, v * extra - 3.5 * extra * extra);
  }
  return p[i] + (p[i + 1] - p[i]) * (f - i);
}

/* ---------- Datum & Daily ---------- */

/** Lokales Datum als YYYY-MM-DD */
export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function yesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayKey(d);
}

/** Registriert ein gespieltes Daily-Rennen; liefert true, wenn es das erste des Tages war */
export function registerDailyPlay() {
  const s = load();
  const today = todayKey();
  if (s.daily.lastDate === today) return false;
  s.daily.streak = s.daily.lastDate === yesterdayKey() ? s.daily.streak + 1 : 1;
  s.daily.bestStreak = Math.max(s.daily.bestStreak, s.daily.streak);
  s.daily.lastDate = today;
  save();
  return true;
}

/** Aktuelle Serie (0, wenn gestern und heute nicht gespielt wurde) */
export function currentStreak() {
  const s = load();
  if (s.daily.lastDate === todayKey() || s.daily.lastDate === yesterdayKey()) return s.daily.streak;
  return 0;
}
