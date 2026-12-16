/**
 * physics.js – Vereinfachte, aber glaubwürdige Längsdynamik für Drag Races.
 *
 * Modell (pro festem Zeitschritt):
 *  - Motor: Drehmoment aus Lookup-Tabelle (lineare Interpolation) × Tuning × Ladedruck
 *  - Antriebsstrang: Gang × Achsübersetzung × Wirkungsgrad / Reifenradius
 *  - Traktion: µ × Last auf der Antriebsachse (inkl. dynamischer Achslastverlagerung)
 *  - Widerstände: Luftwiderstand (½ρ·cwA·v²) und Rollwiderstand (crr·m·g)
 *  - Launch: Kupplung schleift von der Launch-Drehzahl auf die Raddrehzahl herunter;
 *    zu hoch = Wheelspin, zu niedrig = „Bog“ (Motor fällt ins Loch)
 *  - Schalten: Zugkraftunterbrechung für die Schaltzeit, Bewertung der Schaltdrehzahl
 *  - Begrenzer: Kraftstoffabschaltung, sobald die Drehzahl die Grenze erreicht
 *
 * Dieses Modul hat keine Abhängigkeiten und läuft auch in Node (für Tests).
 */

export const PHYS_DT = 1 / 240;          // fester Physik-Zeitschritt (s)
export const G = 9.81;
const RHO = 1.2;                          // Luftdichte kg/m³
const RPM2RAD = (Math.PI * 2) / 60;
export const QUARTER = 402.336;           // 1/4 Meile in Metern

/** Messpunkte für den Timeslip */
export const MARKS = [
  { id: 'ft60', label: '60 ft', d: 18.288 },
  { id: 'ft330', label: '330 ft', d: 100.584 },
  { id: 'eighth', label: '1/8 Meile', d: 201.168 },
  { id: 'ft1000', label: '1000 ft', d: 304.8 },
  { id: 'quarter', label: '1/4 Meile', d: QUARTER },
];

/** Lineare Interpolation in einer Kurve [[x, y], ...] */
export function lerpCurve(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) {
      const [x0, y0] = curve[i - 1];
      const [x1, y1] = curve[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return curve[curve.length - 1][1];
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Ladedruck-Zielwert (0..1) abhängig von der Drehzahl */
export function boostTarget(spec, rpm) {
  if (!spec.turbo) return 0;
  return smoothstep(spec.turbo.lagRpm * 0.55, spec.turbo.lagRpm, rpm);
}

/**
 * Motordrehmoment in Nm bei gegebener Drehzahl und Ladedruck (0..1).
 * Turbo-Modell: ein Anteil „share“ des Basisdrehmoments kommt erst mit Ladedruck,
 * „gain“ ist der zusätzliche Tuning-Gewinn bei vollem Ladedruck.
 */
export function engineTorque(spec, rpm, boost = 1) {
  let t = lerpCurve(spec.curve, rpm) * spec.torqueMult;
  if (spec.turbo) {
    const { share, gain } = spec.turbo;
    t *= (1 - share + share * boost) * (1 + gain * boost);
  }
  return t;
}

/** Leistung in kW */
export function enginePowerKW(spec, rpm, boost = 1) {
  return (engineTorque(spec, rpm, boost) * rpm * RPM2RAD) / 1000;
}

/**
 * Optimale Schaltdrehzahl je Gang: der Punkt, an dem die Zugkraft im nächsten Gang
 * die im aktuellen Gang übertrifft. Liegt dieser Punkt jenseits des Begrenzers,
 * wird kurz vor dem Begrenzer geschaltet.
 */
export function computeShiftPoints(spec) {
  const pts = [];
  const maxOpt = spec.limiter - spec.perfectBand * 1.6;
  for (let g = 0; g < spec.gears.length - 1; g++) {
    const rho = spec.gears[g + 1] / spec.gears[g];
    let opt = maxOpt;
    const start = Math.max(spec.launch.hi, spec.limiter * 0.5);
    for (let rpm = start; rpm <= spec.limiter; rpm += 20) {
      const fCur = engineTorque(spec, rpm, 1) * spec.gears[g];
      const fNext = engineTorque(spec, rpm * rho, 1) * spec.gears[g + 1];
      if (fNext >= fCur) { opt = rpm; break; }
    }
    pts.push(Math.round(Math.min(opt, maxOpt) / 10) * 10);
  }
  return pts;
}

/** Bewertungstexte */
export const RATING_LABEL = {
  perfect: 'Perfect', good: 'Good', early: 'Early', late: 'Late',
  spin: 'Wheelspin', bog: 'Zu niedrig',
};

/**
 * Simulation eines einzelnen Fahrzeugs.
 * Phasen: 'pre' (an der Linie), 'run' (Rennen), 'done' (über die Ziellinie, bremst)
 */
export class CarSim {
  constructor(spec, rng = Math.random) {
    this.spec = spec;
    this.rng = rng;
    this.reset();
  }

  reset() {
    const s = this.spec;
    this.x = 0; this.v = 0; this.a = 0;
    this.gear = 0;
    this.rpm = s.idle;
    this.boost = 0;
    this.phase = 'pre';
    this.revHeld = false;
    this.time = 0;              // Zeit seit Launch
    this.launchRpm = 0;
    this.launchRating = null;
    this.bogStart = 1;
    this.shiftTimer = 0;
    this.shiftFrom = 0;
    this.spinTimer = 0;
    this.spin = 0;              // 0..1 Schlupf-Intensität (für Rauch/Sound)
    this.limiterTime = 0;
    this.onLimiter = false;
    this.splits = {};
    this.speeds = {};
    this.markIdx = 0;
    this.finished = false;
    this.et = 0; this.trap = 0;
    this.shifts = [];
    this.events = [];           // Ereignisse für Audio/Effekte (werden extern geleert)
    this.wheelAngle = 0;
    this.throttle = 0;          // 0..1 für den Motorsound
  }

  /** Startet das Auto mit der aktuell gehaltenen Drehzahl */
  launch() {
    if (this.phase !== 'pre') return;
    const s = this.spec;
    const L = this.rpm;
    const w = s.launch;
    this.phase = 'run';
    this.launchRpm = L;
    this.time = 0;
    if (L > w.hi) {
      // Zu viel Drehzahl: Reifen brechen aus – Dauer wächst mit der Überschreitung
      const k = Math.min(1, (L - w.hi) / Math.max(600, s.limiter - w.hi));
      this.spinTimer = 0.5 + 1.3 * k;
      this.launchRating = 'spin';
    } else if (L < w.lo) {
      // Zu wenig Drehzahl: Motor fällt ins Drehzahlloch
      const k = Math.min(1, Math.max(0, (L - s.idle) / Math.max(1, w.lo - s.idle)));
      this.bogStart = 0.2 + 0.5 * k;
      this.launchRating = 'bog';
    } else {
      const rel = Math.abs(L - w.opt) / ((w.hi - w.lo) / 2);
      this.launchRating = rel <= 0.5 ? 'perfect' : 'good';
    }
    this.events.push({ type: 'launch', rating: this.launchRating });
  }

  /** Hochschalten; liefert die Bewertung oder null */
  shift() {
    const s = this.spec;
    if (this.phase !== 'run' || this.shiftTimer > 0 || this.gear >= s.gears.length - 1) return null;
    const opt = s.shiftRpm[this.gear];
    const band = s.perfectBand;
    const E = this.rpm;
    const d = E - opt;
    let rating;
    if (this.limiterTime > 0.12) rating = 'late';
    else if (Math.abs(d) <= band) rating = 'perfect';
    else if (d < 0) rating = d >= -band * 2.5 ? 'good' : 'early';
    else rating = d <= band * 2 ? 'good' : 'late';
    this.shifts.push({ gear: this.gear + 1, rpm: Math.round(E), rating });
    this.shiftFrom = E;
    this.gear++;
    this.shiftTimer = s.shiftTime;
    this.limiterTime = 0;
    if (s.turbo) this.boost *= 0.55;     // Blow-off: Ladedruck bricht ein
    this.events.push({ type: 'shift', rating, gear: this.gear + 1, turbo: !!s.turbo });
    return rating;
  }

  /** Ein fester Physik-Schritt */
  step(dt) {
    const s = this.spec;

    if (this.phase === 'pre') {
      // Vor dem Start: Drehzahl folgt dem Gaspedal (Motor im Leerlauf, Transbrake hält)
      if (this.revHeld) this.rpm += s.revRate * dt * (1 - 0.3 * (this.rpm / s.limiter));
      else this.rpm -= s.revFall * dt;
      this.onLimiter = false;
      if (this.rpm >= s.limiter) {
        this.rpm = s.limiter - 250 - this.rng() * 250;
        this.onLimiter = true;
        this.events.push({ type: 'limiter' });
      }
      this.rpm = Math.max(s.idle, this.rpm);
      this.throttle = this.revHeld ? 1 : 0;
      if (s.turbo) {
        const tgt = boostTarget(s, this.rpm) * 0.35;  // ohne Last nur wenig Ladedruck
        this.boost += (tgt - this.boost) * (1 - Math.exp(-s.turbo.spool * dt));
      }
      return;
    }

    if (this.phase === 'done') {
      // Nach dem Ziel: abbremsen
      this.v = Math.max(0, this.v - 7.5 * dt);
      this.x += this.v * dt;
      this.a = -7.5;
      const ratio = s.gears[this.gear] * s.final;
      this.rpm = Math.max(s.idle, Math.min(this.rpm, (this.v / s.r / RPM2RAD) * ratio * 0.8 + s.idle));
      this.rpm += (s.idle - this.rpm) * Math.min(1, dt * 1.5);
      this.throttle = 0;
      this.spin = 0;
      this.wheelAngle += (this.v / s.r) * dt;
      return;
    }

    // --- Rennphase ---
    this.time += dt;
    const ratio = s.gears[this.gear] * s.final;
    const wheelRpm = this.v / s.r / RPM2RAD;
    const W = wheelRpm * ratio;               // Motordrehzahl bei geschlossener Kupplung
    let E;
    let driveFactor = 1;

    if (this.shiftTimer > 0) {
      // Schaltvorgang: Drehzahl fällt auf die Anschlussdrehzahl, Zugkraft unterbrochen
      this.shiftTimer -= dt;
      const k = 1 - Math.max(0, this.shiftTimer) / s.shiftTime;
      E = this.shiftFrom + (W - this.shiftFrom) * k;
      driveFactor = s.shiftTorque;
    } else if (this.time < s.clutchTime) {
      // Launch: Kupplung schleift von Launch-Drehzahl hinunter
      const k = this.time / s.clutchTime;
      E = Math.max(W, this.launchRpm + (W - this.launchRpm) * k);
    } else {
      E = W;
    }
    E = Math.max(E, s.idle);

    // Wheelspin nach zu hohem Launch: Drehzahl „flattert“ hoch
    if (this.spinTimer > 0) {
      E = Math.max(E, Math.min(s.limiter - 100, this.launchRpm * 0.92 + W * 0.25));
    }

    // Drehzahlbegrenzer: Kraftstoffabschaltung
    this.onLimiter = false;
    if (W >= s.limiter - 5 && this.shiftTimer <= 0) {
      driveFactor = 0;
      E = s.limiter - this.rng() * 180;
      this.onLimiter = true;
      this.limiterTime += dt;
      if (this.rng() < dt * 22) this.events.push({ type: 'limiter' });
    } else if (this.shiftTimer <= 0) {
      this.limiterTime = 0;
    }
    E = Math.min(E, s.limiter);
    this.rpm = E;

    // Turbo-Ladedruck
    if (s.turbo) {
      const tgt = this.shiftTimer > 0 ? 0.2 : boostTarget(s, this.spinTimer > 0 ? Math.min(E, W + 500) : E);
      const rate = this.shiftTimer > 0 ? 4 : s.turbo.spool;
      this.boost += (tgt - this.boost) * (1 - Math.exp(-rate * dt));
    }

    // Antriebskraft
    let T = engineTorque(s, E, this.boost);
    if (this.bogStart < 1 && this.time < 1.3) {
      T *= this.bogStart + (1 - this.bogStart) * (this.time / 1.3);
    }
    const Fdrive = (T * ratio * s.eff * driveFactor) / s.r;
    this.throttle = driveFactor > 0 ? 1 : 0.15;

    // Traktion mit Achslastverlagerung
    let N;
    if (s.drive === 'AWD') N = s.mass * G;
    else if (s.drive === 'RWD') N = s.mass * G * s.wd + s.mass * Math.max(0, this.a) * s.hL;
    else N = s.mass * G * s.wd - s.mass * Math.max(0, this.a) * s.hL;
    const perfectBonus = this.launchRating === 'perfect' && this.time < 1.2 ? 1.05 : 1;
    const Fgrip = s.mu * perfectBonus * N;

    let Fx;
    if (this.spinTimer > 0) {
      this.spinTimer -= dt;
      Fx = Math.min(Fdrive, Fgrip * 0.42);
      this.spin = 1;
    } else if (Fdrive > Fgrip) {
      // Traktionsgrenze überschritten: Schlupf kostet Vortrieb
      const over = Math.min(1, Fdrive / Fgrip - 1);
      Fx = Fgrip * (1 - 0.15 * over);
      this.spin = 0.25 + 0.75 * over;
    } else {
      Fx = Fdrive;
      this.spin = Math.max(0, this.spin - dt * 4);
    }

    // Widerstände
    const Fdrag = 0.5 * RHO * s.cdA * this.v * this.v;
    const Froll = s.crr * s.mass * G;
    const mEff = s.mass * (1.03 + 0.0016 * ratio * ratio);   // rotierende Massen
    this.a = (Fx - Fdrag - Froll) / mEff;
    if (this.v <= 0 && this.a < 0) this.a = 0;

    const prevX = this.x;
    const prevV = this.v;
    this.v = Math.max(0, this.v + this.a * dt);
    this.x += this.v * dt;
    this.wheelAngle += (this.v / s.r) * dt + this.spin * 25 * dt;

    // Zwischenzeiten exakt interpolieren
    while (this.markIdx < MARKS.length && this.x >= MARKS[this.markIdx].d) {
      const m = MARKS[this.markIdx];
      const f = (m.d - prevX) / Math.max(1e-6, this.x - prevX);
      this.splits[m.id] = this.time - dt + dt * f;
      this.speeds[m.id] = prevV + (this.v - prevV) * f;
      this.markIdx++;
      if (m.id === 'quarter') {
        this.finished = true;
        this.et = this.splits.quarter;
        this.trap = this.speeds.quarter;
        this.phase = 'done';
        this.events.push({ type: 'finish' });
      }
    }
  }
}

/**
 * Simuliert einen fehlerfreien Lauf (optimaler Launch, perfekte Schaltpunkte).
 * Wird für Tuning-Vorschau und Gegnerbalance genutzt.
 */
export function simulatePerfect(spec, maxTime = 40) {
  const car = new CarSim(spec, () => 0.5);
  car.rpm = spec.launch.opt;
  car.launch();
  let t = 0;
  while (!car.finished && t < maxTime) {
    if (car.gear < spec.gears.length - 1 && car.shiftTimer <= 0 && car.rpm >= spec.shiftRpm[car.gear]) car.shift();
    car.step(PHYS_DT);
    t += PHYS_DT;
  }
  return { et: car.et, trap: car.trap, splits: car.splits, speeds: car.speeds };
}

/* ---------- KI-Fahrer ---------- */

/** Einfache normalverteilte Zufallszahl (Box-Muller) */
export function gauss(rng) {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * KI-Fahrer mit Fähigkeitsprofil:
 *  rt: mittlere Reaktionszeit, rtVar: Streuung,
 *  launchErr: Streuung der Launch-Drehzahl (rpm),
 *  shiftErr: Streuung der Schaltdrehzahl (rpm), shiftBias: systematisch zu früh(-)/spät(+)
 */
export class AIDriver {
  constructor(car, skill, rng = Math.random) {
    this.car = car;
    this.rng = rng;
    const s = car.spec;
    this.rt = Math.max(0.02, skill.rt + gauss(rng) * skill.rtVar);
    this.launchTarget = s.launch.opt + gauss(rng) * skill.launchErr;
    this.shiftTargets = s.shiftRpm.map((opt) =>
      Math.min(s.limiter - 40, opt + skill.shiftBias + gauss(rng) * skill.shiftErr));
  }

  /** Steuerung pro Schritt; tGreen = Zeit seit Grün (negativ = noch nicht grün) */
  update(tGreen) {
    const car = this.car;
    if (car.phase === 'pre') {
      // Drehzahl im Zielbereich halten (mit kleiner Hysterese)
      if (tGreen > -1.6) car.revHeld = car.rpm < this.launchTarget - 80;
      if (tGreen >= this.rt) car.launch();
    } else if (car.phase === 'run') {
      const g = car.gear;
      if (g < car.spec.gears.length - 1 && car.shiftTimer <= 0 && car.rpm >= this.shiftTargets[g]) car.shift();
    }
  }
}
