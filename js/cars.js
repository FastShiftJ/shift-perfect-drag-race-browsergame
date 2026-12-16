/**
 * cars.js – Fahrzeugdaten, Tuning-System, KI-Gegner und Daily-Setup.
 * Alle Autos und Namen sind frei erfunden.
 */
import { computeShiftPoints, lerpCurve } from './physics.js';

/* ------------------------------------------------------------------
 * Fahrzeugdefinitionen
 *  curve: Drehmomentkurve [U/min, Nm] (bei vollem Ladedruck)
 *  gears/final/r: Getriebe, Achsübersetzung, Reifenradius (m)
 *  wd: statischer Lastanteil der Antriebsachse, hL: Schwerpunkthöhe/Radstand
 *  launch: optimales Launch-Fenster [lo, opt, hi]
 *  perfectBand: ± U/min um den optimalen Schaltpunkt für „Perfect“
 *  model: Parameter für das 3D-Modell
 * ------------------------------------------------------------------ */
export const CARS = {
  kestrel: {
    id: 'kestrel',
    name: 'Kestrel RS',
    tagline: 'Leichter Hecktriebler, dreht bis 9.000',
    desc: 'Der ideale Einstieg: gutmütiger Launch, breites Schaltfenster, 6 Gänge.',
    price: 0,
    unlock: 'start',
    drive: 'RWD',
    engine: '2,0 l R4 Sauger',
    mass: 1120, wd: 0.52, hL: 0.2,
    mu: 1.1, cdA: 0.62, crr: 0.013, eff: 0.9,
    idle: 1000, limiter: 9000,
    revRate: 3800, revFall: 2800,
    curve: [[1000, 150], [2000, 176], [3000, 196], [4000, 214], [5000, 230], [6000, 246],
      [6800, 254], [7500, 250], [8200, 238], [8800, 220], [9200, 205]],
    gears: [3.35, 2.25, 1.68, 1.32, 1.08, 0.88], final: 4.6, r: 0.31,
    shiftTime: 0.17, shiftTorque: 0, clutchTime: 0.32,
    launch: [4300, 5000, 5800],
    perfectBand: 260,
    turbo: null, turboKit: { lagRpm: 4200, spool: 3.0 },
    ev: false, cylinders: 4,
    difficulty: 1,
    color: '#ff7a00',
    model: { style: 'hatch', length: 4.15, width: 1.78, wing: true },
  },
  vanta: {
    id: 'vanta',
    name: 'Vanta GT',
    tagline: 'Allrad-Biturbo mit Doppelkupplung',
    desc: 'Klebt am Asphalt, schaltet blitzschnell – aber das Perfect-Fenster ist winzig.',
    price: 4500,
    unlock: 'buy',
    drive: 'AWD',
    engine: '3,0 l R6 Biturbo',
    mass: 1640, wd: 0.5, hL: 0.2,
    mu: 1.1, cdA: 0.68, crr: 0.013, eff: 0.87,
    idle: 900, limiter: 7200,
    revRate: 3600, revFall: 2600,
    curve: [[900, 300], [2000, 450], [2500, 560], [3000, 610], [4500, 610], [5500, 595],
      [6200, 565], [6800, 515], [7300, 470]],
    gears: [3.6, 2.42, 1.76, 1.36, 1.1, 0.92, 0.78], final: 3.7, r: 0.335,
    shiftTime: 0.06, shiftTorque: 0.35, clutchTime: 0.28,
    launch: [3100, 3600, 4100],
    perfectBand: 110,
    turbo: { share: 0.38, lagRpm: 3000, spool: 2.6 },
    ev: false, cylinders: 6,
    difficulty: 2,
    color: '#3a4a63',
    model: { style: 'gt', length: 4.6, width: 1.92, wing: false },
  },
  brute: {
    id: 'brute',
    name: 'Brute V8',
    tagline: 'Muscle-Car mit Drehmoment ohne Ende',
    desc: '7 Liter, 4 Gänge, schmales Launch-Fenster. Wer ihn bändigt, fliegt.',
    price: 8000,
    unlock: 'buy',
    drive: 'RWD',
    engine: '7,0 l V8 Sauger',
    mass: 1700, wd: 0.47, hL: 0.23,
    mu: 1.28, cdA: 0.84, crr: 0.014, eff: 0.88,
    idle: 800, limiter: 6600,
    revRate: 3000, revFall: 2200,
    curve: [[800, 420], [1500, 600], [2500, 740], [3500, 820], [4200, 840], [5000, 815],
      [5800, 760], [6400, 700], [6800, 650]],
    gears: [2.66, 1.78, 1.3, 1.0], final: 3.9, r: 0.345,
    shiftTime: 0.24, shiftTorque: 0, clutchTime: 0.36,
    launch: [1900, 2200, 2550],
    perfectBand: 200,
    turbo: null, turboKit: { lagRpm: 3300, spool: 2.2 },
    ev: false, cylinders: 8,
    difficulty: 3,
    color: '#b3121b',
    model: { style: 'muscle', length: 4.85, width: 1.95, wing: false, scoop: true },
  },
  volt: {
    id: 'volt',
    name: 'Volt-E',
    tagline: 'Elektro-Hypercar, 2 Gänge, 850 PS',
    desc: 'Bonus-Belohnung: Nur wer die Bonus-Challenge nach dem Boss gewinnt, bekommt den Schlüssel.',
    price: 0,
    unlock: 'bonus',
    drive: 'AWD',
    engine: '2 E-Motoren, 800 V',
    mass: 1950, wd: 0.5, hL: 0.18,
    mu: 1.12, cdA: 0.58, crr: 0.012, eff: 0.94,
    idle: 0, limiter: 16000,
    revRate: 7000, revFall: 5500,
    curve: [[0, 950], [6500, 950], [8000, 780], [10000, 625], [12000, 520], [14000, 446], [16000, 390]],
    gears: [2.4, 1.35], final: 4.9, r: 0.35,
    shiftTime: 0.12, shiftTorque: 0.2, clutchTime: 0.1,
    launch: [3500, 6000, 8500],
    perfectBand: 400,
    turbo: null, turboKit: null,
    ev: true, cylinders: 0,
    difficulty: 2,
    color: '#e9eef2',
    model: { style: 'hyper', length: 4.7, width: 2.0, wing: false, lightbar: true },
  },
};

export const CAR_ORDER = ['kestrel', 'vanta', 'brute', 'volt'];

/* ------------------------------------------------------------------
 * Tuning
 * ------------------------------------------------------------------ */
export const TUNING_CATS = ['engine', 'turbo', 'gearbox', 'tires', 'weight'];
export const TUNING_MAX = 3;
const BASE_COST = [500, 1100, 2300];

/** Anzeigename und Beschreibung einer Tuning-Kategorie (abhängig vom Auto) */
export function tuningInfo(car, cat) {
  switch (cat) {
    case 'engine': return { name: car.ev ? 'Motor & Akku' : 'Motor', icon: '⚙', desc: car.ev ? '+6 % Drehmoment je Stufe' : '+6 % Drehmoment, +150 U/min Begrenzer je Stufe' };
    case 'turbo':
      if (car.ev) return { name: 'Inverter', icon: '⚡', desc: '+7 % Leistung im oberen Bereich je Stufe' };
      if (car.turbo) return { name: 'Turbo', icon: '◎', desc: '+8 % Ladedruck-Drehmoment, schnelleres Ansprechen' };
      return { name: 'Turbo-Kit', icon: '◎', desc: 'Nachrüst-Turbo: +8 % Drehmoment über Ladedruck (mit Turboloch)' };
    case 'gearbox': return { name: 'Getriebe', icon: '⛓', desc: '−20 % Schaltzeit, +1 % Wirkungsgrad je Stufe' };
    case 'tires': return { name: 'Reifen', icon: '◉', desc: '+7 % Grip, breiteres Launch-Fenster je Stufe' };
    case 'weight': return { name: 'Gewicht', icon: '⬇', desc: '−3,5 % Masse je Stufe' };
    default: return { name: cat, icon: '', desc: '' };
  }
}

/** Kosten der nächsten Stufe (null = ausgebaut) */
export function tuningCost(carId, cat, currentLevel) {
  if (currentLevel >= TUNING_MAX) return null;
  const f = { kestrel: 1, vanta: 1.35, brute: 1.5, volt: 1.7 }[carId] || 1;
  const catF = { engine: 1.2, turbo: 1.3, gearbox: 0.8, tires: 0.9, weight: 0.9 }[cat] || 1;
  return Math.round((BASE_COST[currentLevel] * f * catF) / 50) * 50;
}

export const FINAL_DRIVE_LABEL = { '-1': 'Lang', 0: 'Standard', 1: 'Kurz' };

/**
 * Baut aus Fahrzeug + Tuning die konkreten Physikwerte (Spec).
 */
export function buildSpec(carId, tuning = {}) {
  const c = CARS[carId];
  const t = { engine: 0, turbo: 0, gearbox: 0, tires: 0, weight: 0, fd: 0, ...tuning };
  const spec = {
    id: c.id,
    drive: c.drive,
    mass: Math.round(c.mass * (1 - 0.035 * t.weight)),
    wd: c.wd, hL: c.hL,
    mu: c.mu * (1 + 0.07 * t.tires),
    cdA: c.cdA, crr: c.crr,
    eff: Math.min(0.97, c.eff + 0.01 * t.gearbox),
    idle: c.idle,
    limiter: c.limiter + (c.ev ? 0 : 150 * t.engine),
    revRate: c.revRate, revFall: c.revFall,
    curve: c.curve,
    torqueMult: 1 + 0.06 * t.engine,
    gears: c.gears.slice(),
    final: c.final * (1 + 0.07 * t.fd),
    r: c.r,
    shiftTime: c.shiftTime * (1 - 0.2 * t.gearbox),
    shiftTorque: c.shiftTorque,
    clutchTime: c.clutchTime,
    perfectBand: c.perfectBand,
    turbo: null,
    ev: c.ev,
    cylinders: c.cylinders,
  };

  // Elektro: Inverter-Stufen erhöhen die Leistung im Feldschwächbereich
  if (c.ev && t.turbo > 0) {
    const k = 0.07 * t.turbo;
    spec.curve = c.curve.map(([rpm, nm]) => [rpm, nm * (1 + k * Math.min(1, rpm / 8000))]);
  }

  // Turbo: Serienturbo oder Nachrüst-Kit
  if (c.turbo) {
    spec.turbo = { share: c.turbo.share, lagRpm: c.turbo.lagRpm * (1 - 0.04 * t.turbo), spool: c.turbo.spool * (1 + 0.15 * t.turbo), gain: 0.08 * t.turbo };
  } else if (c.turboKit && t.turbo > 0) {
    spec.turbo = { share: 0, lagRpm: c.turboKit.lagRpm, spool: c.turboKit.spool, gain: 0.08 * t.turbo };
  }

  // Begrenzer bei Motor-Tuning: Kurve über den alten Begrenzer hinaus verlängern
  if (!c.ev && t.engine > 0) {
    const last = spec.curve[spec.curve.length - 1];
    if (last[0] < spec.limiter + 300) spec.curve = [...spec.curve, [spec.limiter + 400, last[1] * 0.93]];
  }

  // Launch-Fenster: Reifen verbreitern es
  const [lo, opt, hi] = c.launch;
  const widen = 1 + 0.12 * t.tires;
  spec.launch = {
    lo: Math.round(opt - (opt - lo) * widen),
    opt,
    hi: Math.round(opt + (hi - opt) * widen),
  };
  spec.shiftRpm = computeShiftPoints(spec);
  return spec;
}

/** Spitzenwerte für Anzeige (PS, Nm) */
export function peakFigures(spec) {
  let maxT = 0, maxP = 0;
  const top = spec.limiter;
  for (let rpm = Math.max(500, spec.idle); rpm <= top; rpm += 50) {
    const boost = spec.turbo ? 1 : 0;
    let t = lerpCurve(spec.curve, rpm) * spec.torqueMult;
    if (spec.turbo) t *= (1 - spec.turbo.share + spec.turbo.share * boost) * (1 + spec.turbo.gain * boost);
    const p = (t * rpm * Math.PI * 2) / 60 / 1000;
    maxT = Math.max(maxT, t);
    maxP = Math.max(maxP, p);
  }
  return { nm: Math.round(maxT), kw: Math.round(maxP), ps: Math.round(maxP * 1.3596) };
}

/* ------------------------------------------------------------------
 * Karriere: 10 Gegner + Bonus-Challenge (Volt-E)
 * skill: rt (s), rtVar, launchErr (U/min), shiftErr (U/min), shiftBias
 * ------------------------------------------------------------------ */
const T0 = { engine: 0, turbo: 0, gearbox: 0, tires: 0, weight: 0, fd: 0 };
export const OPPONENTS = [
  { name: 'Lia „Rookie“ Brandt', car: 'kestrel', color: '#7fd1ff', tuning: { ...T0 },
    skill: { rt: 0.42, rtVar: 0.06, launchErr: 900, shiftErr: 700, shiftBias: -900 }, reward: 300,
    quote: 'Mein erstes Rennen. Sei nett.' },
  { name: 'Tomasz Kral', car: 'kestrel', color: '#9cff6b', tuning: { ...T0, tires: 1 },
    skill: { rt: 0.33, rtVar: 0.05, launchErr: 600, shiftErr: 500, shiftBias: -500 }, reward: 450,
    quote: 'Ich schalte nach Gehör.' },
  { name: 'Nia Okafor', car: 'kestrel', color: '#ffd23f', tuning: { ...T0, engine: 1, tires: 1, weight: 1 },
    skill: { rt: 0.26, rtVar: 0.04, launchErr: 400, shiftErr: 350, shiftBias: -250 }, reward: 600,
    quote: 'Leicht ist schnell.' },
  { name: 'Yuki Tanabe', car: 'kestrel', color: '#ff4fa3', tuning: { engine: 3, turbo: 2, gearbox: 2, tires: 2, weight: 2, fd: 1 },
    skill: { rt: 0.2, rtVar: 0.03, launchErr: 300, shiftErr: 180, shiftBias: -80 }, reward: 1000,
    quote: 'Klein, aber gemein.' },
  { name: 'Diego „Tacho“ Ruiz', car: 'vanta', color: '#c0c6cf', tuning: { ...T0 },
    skill: { rt: 0.3, rtVar: 0.05, launchErr: 400, shiftErr: 300, shiftBias: -350 }, reward: 800,
    quote: 'Allrad schlägt alles.' },
  { name: 'Hank Mercer', car: 'brute', color: '#1d1d1f', tuning: { ...T0, tires: 1 },
    skill: { rt: 0.24, rtVar: 0.04, launchErr: 250, shiftErr: 220, shiftBias: -150 }, reward: 1250,
    quote: 'Hubraum ist durch nichts zu ersetzen.' },
  { name: 'Sofia Lindqvist', car: 'vanta', color: '#f4f4f6', tuning: { engine: 2, turbo: 2, gearbox: 1, tires: 1, weight: 1, fd: 0 },
    skill: { rt: 0.18, rtVar: 0.03, launchErr: 200, shiftErr: 120, shiftBias: -60 }, reward: 1500,
    quote: 'Ich verliere nicht. Nie.' },
  { name: 'Marcus „Torque“ Bell', car: 'brute', color: '#ff7a00', tuning: { engine: 2, turbo: 2, gearbox: 1, tires: 3, weight: 1, fd: 0 },
    skill: { rt: 0.16, rtVar: 0.025, launchErr: 150, shiftErr: 120, shiftBias: -60 }, reward: 1800,
    quote: 'Spürst du das Beben?' },
  { name: 'Aiko „Ghostline“ Mori', car: 'vanta', color: '#6a5cff', tuning: { engine: 2, turbo: 2, gearbox: 3, tires: 2, weight: 2, fd: 0 },
    skill: { rt: 0.15, rtVar: 0.02, launchErr: 120, shiftErr: 70, shiftBias: -20 }, reward: 2200,
    quote: 'Du siehst nur meine Rücklichter.' },
  { name: 'BOSS: Mara „Zero“ Voss', car: 'brute', color: '#0b0b0c', boss: true, tuning: { engine: 3, turbo: 3, gearbox: 3, tires: 3, weight: 3, fd: 0 },
    skill: { rt: 0.09, rtVar: 0.015, launchErr: 60, shiftErr: 50, shiftBias: -10 }, reward: 4000,
    quote: 'Null Fehler. Null Gnade.' },
];

/** Bonus-Challenge nach dem Boss: Sieg schaltet den Volt-E frei */
export const BONUS_OPPONENT = {
  name: 'Bonus: „Silent Phantom“', car: 'volt', color: '#00e5ff', bonus: true,
  tuning: { ...T0 },
  skill: { rt: 0.2, rtVar: 0.03, launchErr: 900, shiftErr: 900, shiftBias: -1500 }, reward: 3000,
  quote: 'Hörst du mich kommen? Nein.',
};

/* ------------------------------------------------------------------
 * Daily Challenge: Seed aus dem Datum
 * ------------------------------------------------------------------ */
/** Deterministischer Zufallsgenerator (mulberry32) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Text-Hash (FNV-1a) für Seeds */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const DAILY_COLORS = ['#ff7a00', '#00c2ff', '#ff3b5c', '#a4ff3b', '#ffd23f', '#c77dff', '#f4f4f6'];

/** Festes Auto + Setup + Rivale für einen Tag */
export function dailySetup(dateKey) {
  const seed = hashString('shiftperfect-' + dateKey);
  const rng = mulberry32(seed);
  const carId = CAR_ORDER[Math.floor(rng() * CAR_ORDER.length)];
  const lvl = () => Math.floor(rng() * 4);
  const tuning = { engine: lvl(), turbo: lvl(), gearbox: lvl(), tires: lvl(), weight: lvl(), fd: Math.floor(rng() * 3) - 1 };
  const rivalCar = CAR_ORDER[Math.floor(rng() * 3)];
  const rivalTuning = { engine: lvl(), turbo: lvl(), gearbox: lvl(), tires: lvl(), weight: lvl(), fd: 0 };
  const skill = {
    rt: 0.15 + rng() * 0.12, rtVar: 0.02,
    launchErr: 150 + rng() * 250, shiftErr: 100 + rng() * 200, shiftBias: -50 - rng() * 200,
  };
  return {
    seed,
    carId,
    tuning,
    color: DAILY_COLORS[Math.floor(rng() * DAILY_COLORS.length)],
    rival: { name: 'Tagesrivale', car: rivalCar, tuning: rivalTuning, skill, color: '#d0d4da', reward: 0 },
  };
}
