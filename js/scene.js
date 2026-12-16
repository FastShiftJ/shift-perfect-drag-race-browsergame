/**
 * scene.js – 3D-Darstellung mit Three.js:
 * nächtlicher Dragstrip, Flutlicht, Ampelturm (Christmas Tree), Tribüne,
 * Low-Poly-Autos aus Grundformen, Partikel (Rauch, Flammen) und Kamera.
 */
import * as THREE from 'three';
import { CARS } from './cars.js';
import { QUARTER } from './physics.js';

export const LANE = { player: 2.4, opp: -2.4 };
const TRACK_END = QUARTER + 320;     // Auslaufzone
const TRACK_START = 70;              // Asphalt hinter der Startlinie
const TREE_Z = -7;                   // Ampelturm steht leicht vor der Startlinie

/* ---------- kleine Helfer ---------- */

function canvasTexture(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.anisotropy = 4;
  return tex;
}

/** Weiche runde Textur (Glühen, Schatten, Rauch) */
function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  return canvasTexture(size, size, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, inner);
    grd.addColorStop(1, outer);
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  });
}

/** Wolkige Rauch-Textur */
function smokeTexture() {
  return canvasTexture(128, 128, (g, w) => {
    g.clearRect(0, 0, w, w);
    for (let i = 0; i < 22; i++) {
      const x = w / 2 + (Math.random() - 0.5) * w * 0.45;
      const y = w / 2 + (Math.random() - 0.5) * w * 0.45;
      const r = w * (0.15 + Math.random() * 0.22);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.22)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
}

/* ---------- Partikelsystem (ein Draw-Call pro System) ---------- */

class Particles {
  constructor(max, texture, additive) {
    this.max = max;
    this.limit = max;
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: texture }, uScale: { value: 500 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        uniform float uScale; varying vec3 vColor; varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(512.0, aSize * uScale / max(0.1, -mv.z));
          vColor = aColor; vAlpha = aAlpha;
        }`,
      fragmentShader: `
        uniform sampler2D uMap; varying vec3 vColor; varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * t.rgb, t.a * vAlpha);
          if (gl_FragColor.a < 0.004) discard;
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    // Zustandsdaten je Partikel
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.baseAlpha = new Float32Array(max);
    this.cursor = 0;
  }

  spawn(x, y, z, vx, vy, vz, size, grow, life, alpha, r, g, b) {
    // Ringpuffer: älteste Partikel werden überschrieben
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.limit;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.size[i] = size; this.grow[i] = grow;
    this.life[i] = life; this.maxLife[i] = life;
    this.baseAlpha[i] = alpha;
  }

  update(dt, drag = 1.2, buoyancy = 0.6) {
    const damp = Math.exp(-drag * dt);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const i3 = i * 3;
      this.vel[i3] *= damp; this.vel[i3 + 2] *= damp;
      this.vel[i3 + 1] = this.vel[i3 + 1] * damp + buoyancy * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = this.baseAlpha[i] * Math.min(1, k * 1.6) * Math.min(1, (1 - k) * 8 + 0.2);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
  }

  clear() { this.life.fill(0); this.alpha.fill(0); }
}

/* ---------- Fahrzeugmodell ---------- */

/** Seitenprofile (u: −0.5 Heck … +0.5 Front, y in Metern) */
const PROFILES = {
  hatch: {
    top: [[0.5, 0.5], [0.49, 0.62], [0.42, 0.72], [0.18, 0.84], [-0.3, 0.9], [-0.47, 0.9], [-0.505, 0.72]],
    glass: [[0.2, 0.82], [0.0, 1.27], [-0.28, 1.31], [-0.43, 1.18], [-0.47, 0.88]],
    bottom: 0.27, axleF: 0.31, axleR: -0.32,
  },
  gt: {
    top: [[0.5, 0.46], [0.49, 0.58], [0.4, 0.68], [0.12, 0.8], [-0.25, 0.86], [-0.46, 0.88], [-0.505, 0.7]],
    glass: [[0.14, 0.78], [-0.05, 1.22], [-0.27, 1.24], [-0.44, 0.97], [-0.47, 0.86]],
    bottom: 0.24, axleF: 0.32, axleR: -0.31,
  },
  muscle: {
    top: [[0.5, 0.52], [0.495, 0.74], [0.44, 0.82], [0.1, 0.9], [-0.36, 0.95], [-0.49, 0.96], [-0.505, 0.62]],
    glass: [[0.1, 0.88], [-0.06, 1.3], [-0.3, 1.31], [-0.39, 1.12], [-0.42, 0.93]],
    bottom: 0.3, axleF: 0.33, axleR: -0.3,
  },
  hyper: {
    top: [[0.5, 0.36], [0.47, 0.5], [0.3, 0.66], [0.05, 0.78], [-0.3, 0.84], [-0.48, 0.82], [-0.505, 0.6]],
    glass: [[0.2, 0.7], [0.0, 1.1], [-0.22, 1.13], [-0.4, 0.9], [-0.44, 0.8]],
    bottom: 0.2, axleF: 0.33, axleR: -0.31,
  },
};

function profileShape(points, L, bottom, axleF, axleR, wheelR, withArches) {
  const s = new THREE.Shape();
  const archR = wheelR + 0.07;
  s.moveTo(-L / 2 + 0.02, bottom);
  if (withArches) {
    s.lineTo(axleR * L - archR, bottom);
    s.absarc(axleR * L, wheelR, archR, Math.PI, 0, true);
    s.lineTo(axleF * L - archR, bottom);
    s.absarc(axleF * L, wheelR, archR, Math.PI, 0, true);
  }
  s.lineTo(L / 2 - 0.05, bottom);
  s.splineThru(points.map(([u, y]) => new THREE.Vector2(u * L, y)));
  s.lineTo(-L / 2 + 0.02, bottom);
  return s;
}

function extrudeCentered(shape, width, bevel = 0.05) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.05, width - bevel * 2), bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 10,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2);           // Profil-x → Fahrzeug-Längsachse (Front = −z)
  geo.computeVertexNormals();
  return geo;
}

/** Baut ein Auto aus Grundformen. Rückgabe: { group, body, wheels, tail, exhausts, length } */
export function buildCarModel(carId, color, quality = 'high', ghost = false, withBeams = true) {
  const car = CARS[carId];
  const m = car.model;
  const P = PROFILES[m.style];
  const L = m.length;
  const W = m.width;
  const wr = car.r;

  const group = new THREE.Group();
  const body = new THREE.Group();          // Karosserie (neigt sich beim Beschleunigen)
  group.add(body);

  const high = quality === 'high';
  const paint = high
    ? new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 })
    : new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.32 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x06080c, metalness: 0.3, roughness: 0.04, clearcoat: high ? 1 : 0 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.6, metalness: 0.2 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 1, roughness: 0.18 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1020, emissiveIntensity: 1.4 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff1ff, emissiveIntensity: 2.2 });

  // Karosserie mit Radläufen
  const bodyGeo = extrudeCentered(profileShape(P.top, L, P.bottom, P.axleF, P.axleR, wr, true), W, 0.07);
  const bodyMesh = new THREE.Mesh(bodyGeo, paint);
  body.add(bodyMesh);

  // Glas-Kabine (etwas schmaler)
  const gShape = new THREE.Shape();
  const gp = P.glass.map(([u, y]) => new THREE.Vector2(u * L, y));
  gShape.moveTo(gp[0].x, gp[0].y);
  gShape.splineThru(gp.slice(1));
  gShape.lineTo(gp[0].x, gp[0].y);
  const glassMesh = new THREE.Mesh(extrudeCentered(gShape, W * 0.8, 0.06), glass);
  body.add(glassMesh);

  // Dachstreifen in Wagenfarbe
  const roofLen = Math.abs(P.glass[2][0] - P.glass[1][0]) * L * 0.9;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.74, 0.05, roofLen), paint);
  roof.position.set(0, Math.max(P.glass[1][1], P.glass[2][1]) + 0.035, -((P.glass[1][0] + P.glass[2][0]) / 2) * L);
  body.add(roof);

  // Unterboden / Seitenschweller
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.1, L * 0.5), black);
  skirt.position.set(0, P.bottom + 0.03, -((P.axleF + P.axleR) / 2) * L);
  body.add(skirt);

  // Grill + Scheinwerfer
  const grill = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, 0.14, 0.06), black);
  grill.position.set(0, P.bottom + 0.2, -L / 2 - 0.02);
  body.add(grill);
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(W * 0.2, 0.06, 0.08), headMat);
    hl.position.set(sx * W * 0.33, P.top[1][1] - 0.04, -L * 0.505 - 0.03);
    body.add(hl);
  }

  // Rückleuchten (eigene Materialien → Bremslicht)
  const tail = [];
  if (m.lightbar || m.style === 'gt') {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.05, 0.06), tailMat);
    bar.position.set(0, P.top[P.top.length - 1][1] + 0.08, L * 0.505 + 0.04);
    body.add(bar); tail.push(bar);
  }
  for (const sx of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(W * 0.22, 0.09, 0.06), tailMat);
    tl.position.set(sx * W * 0.34, P.top[P.top.length - 1][1] + 0.06, L * 0.505 + 0.05);
    body.add(tl); tail.push(tl);
  }
  // Diffusor
  const diff = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.12, 0.1), black);
  diff.position.set(0, P.bottom + 0.06, L / 2 - 0.03);
  body.add(diff);

  // Auspuff (kein Auspuff beim E-Auto)
  const exhausts = [];
  if (!car.ev) {
    const pipes = car.cylinders >= 8 ? [-0.55, -0.42, 0.42, 0.55] : car.cylinders >= 6 ? [-0.35, 0.35] : [0.38];
    for (const px of pipes) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.18, 12), chrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(px * W * 0.5 / 0.55 * 0.55, P.bottom + 0.06, L / 2 + 0.02);
      body.add(pipe);
      exhausts.push(new THREE.Vector3(pipe.position.x, pipe.position.y, L / 2 + 0.12));
    }
  }

  // Spoiler / Hutze / Spiegel
  if (m.wing) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.035, 0.32), black);
    wing.position.set(0, P.top[5][1] + 0.27, L * 0.45);
    wing.rotation.x = -0.12;
    body.add(wing);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.12), black);
      post.position.set(sx * W * 0.3, P.top[5][1] + 0.13, L * 0.45);
      body.add(post);
    }
  }
  if (m.scoop) {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(W * 0.28, 0.12, L * 0.18), black);
    scoop.position.set(0, P.top[3][1] + 0.02, -L * 0.25);
    body.add(scoop);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.06, 0.2), paint);
    lip.position.set(0, P.top[5][1] + 0.03, L * 0.47);
    body.add(lip);
  }
  for (const sx of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.12), paint);
    mirror.position.set(sx * (W * 0.5 + 0.04), P.glass[0][1] + 0.1, -P.glass[0][0] * L + 0.15);
    body.add(mirror);
  }
  if (m.style === 'hyper') {
    // Frontlichtband beim Hypercar
    const fl = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.03, 0.05), headMat);
    fl.position.set(0, P.top[1][1] - 0.02, -L * 0.5 - 0.03);
    body.add(fl);
  }

  // Räder: Reifen + Felge mit Speichen
  const wheels = [];
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: m.style === 'muscle' ? 0xb8bec6 : 0x26282d, metalness: 0.9, roughness: 0.25 });
  const tireW = 0.26;
  const rearW = car.drive === 'RWD' ? 0.32 : tireW;
  const segs = high ? 28 : 16;
  for (const [u, rear] of [[P.axleF, false], [P.axleR, true]]) {
    for (const sx of [-1, 1]) {
      const tw = rear ? rearW : tireW;
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(wr, wr, tw, segs), tireMat);
      tire.rotation.z = Math.PI / 2;
      wg.add(tire);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.66, wr * 0.66, tw + 0.01, segs), rimMat);
      rim.rotation.z = Math.PI / 2;
      wg.add(rim);
      // Speichen (gut sichtbar beim Drehen)
      for (let k = 0; k < 5; k++) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.03, wr * 1.2, 0.07), chrome);
        sp.position.x = sx * (tw / 2 + 0.006);
        sp.rotation.x = (k / 5) * Math.PI;
        wg.add(sp);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, tw + 0.03, 10), chrome);
      hub.rotation.z = Math.PI / 2;
      wg.add(hub);
      wg.position.set(sx * (W / 2 - tw / 2 + 0.02), wr, -u * L);
      group.add(wg);
      wheels.push({ group: wg, rear, side: sx });
    }
  }

  // Weicher Bodenschatten
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.6, L * 1.35),
    new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  shadow.renderOrder = 1;
  group.add(shadow);

  // Scheinwerferkegel (nur Hoch)
  if (high && !ghost && withBeams) {
    const beamMat = new THREE.MeshBasicMaterial({
      map: canvasTexture(64, 256, (g, w, h) => {
        const grd = g.createLinearGradient(0, 0, 0, h);
        grd.addColorStop(0, 'rgba(255,255,255,0)');
        grd.addColorStop(1, 'rgba(255,255,255,1)');
        g.fillStyle = grd; g.fillRect(0, 0, w, h);
      }),
      color: 0xbfdcff, transparent: true, opacity: 0.022, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    for (const sx of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 14, 16, 1, true), beamMat);
      cone.rotation.x = -Math.PI / 2 - 0.06;
      cone.position.set(sx * W * 0.33, P.top[1][1] - 0.1, -L / 2 - 7);
      body.add(cone);
    }
  }

  // Ghost: alle Materialien durch halbtransparentes Leuchten ersetzen
  if (ghost) {
    const gm = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
    group.traverse((o) => { if (o.isMesh && o !== shadow) o.material = gm; });
    shadow.visible = false;
  }

  return { group, body, wheels, tail, tailMat, exhausts, length: L, width: W, car, ghost };
}

/* ---------- Welt ---------- */

export class World {
  constructor(canvas, quality = 'high') {
    this.quality = quality;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04060b);
    this.scene.fog = new THREE.Fog(0x05070d, 70, 520);
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 1500);
    this.camera.position.set(6, 2, 8);

    this.models = new Map();
    this.cars = { player: null, opp: null };
    this.camMode = 'menu';
    this.camT = 0;
    this.orbit = 0.6;
    this.shake = 0;
    this.time = 0;
    this.camPos = new THREE.Vector3(6, 2, 8);
    this.camLook = new THREE.Vector3();
    this.raceOffsetY = 0;                // Touch: Szene im Rennen etwas nach oben schieben (Platz für Bedienelemente)
    this.menuOffset = 0.22;              // Anteil der Bildbreite, um den das Auto im Menü nach rechts rückt

    this._buildEnvironment();
    this._buildTrack();
    this._buildStructures();
    this._buildTree();
    this._buildLights();
    this._buildSky();

    this.smoke = new Particles(500, smokeTexture(), false);
    this.flames = new Particles(160, radialTexture('rgba(255,255,255,1)', 'rgba(255,120,20,0)'), true);
    this.scene.add(this.smoke.points, this.flames.points);

    this.setQuality(quality);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /* --- Aufbau --- */

  _buildEnvironment() {
    // Reflexions-Umgebung: dunkler Raum mit hellen Flutlicht-Flächen (für den Lackglanz)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x020306);
    const panel = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 2), panel);
      m.position.set(Math.cos(a) * 18, 9, Math.sin(a) * 18);
      m.lookAt(0, 0, 0);
      env.add(m);
    }
    const warm = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 3, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x5a2c08, side: THREE.BackSide }));
    warm.position.y = 1;
    env.add(warm);
    const top = new THREE.Mesh(new THREE.CircleGeometry(10, 24), new THREE.MeshBasicMaterial({ color: 0x404858 }));
    top.position.y = 22; top.rotation.x = Math.PI / 2;
    env.add(top);
    this.envMap = pmrem.fromScene(env, 0.03).texture;
    this.scene.environment = this.envMap;
    if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.75;
    pmrem.dispose();
  }

  _buildTrack() {
    const len = TRACK_END + TRACK_START;
    const centerZ = -(TRACK_END - TRACK_START) / 2;

    // Umgebung (dunkler Boden)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: 0x07090a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    // Asphalt mit Rauschtextur
    const asphalt = canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#2a2b2f';
      g.fillRect(0, 0, w, h);
      const img = g.getImageData(0, 0, w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = (Math.random() - 0.5) * 38;
        img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n + 2;
      }
      g.putImageData(img, 0, 0);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.05)`;
        g.beginPath(); g.arc(Math.random() * w, Math.random() * h, Math.random() * 10, 0, 7); g.fill();
      }
    }, { repeat: [3, len / 6] });
    const trackMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.82, metalness: 0.0 });
    const track = new THREE.Mesh(new THREE.PlaneGeometry(15, len), trackMat);
    track.rotation.x = -Math.PI / 2;
    track.position.z = centerZ;
    this.scene.add(track);

    // Gummiabrieb: dunkle Reifenspuren, die nach vorne ausblenden
    const rubber = canvasTexture(256, 1024, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const tracks = [0.16, 0.34, 0.66, 0.84];
      for (const tx of tracks) {
        for (let k = 0; k < 14; k++) {
          const x = tx * w + (Math.random() - 0.5) * 22;
          const grd = g.createLinearGradient(0, h, 0, 0);
          const a = 0.18 + Math.random() * 0.25;
          grd.addColorStop(0, `rgba(0,0,0,${a})`);
          grd.addColorStop(0.35, `rgba(0,0,0,${a * 0.6})`);
          grd.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grd;
          g.fillRect(x, 0, 3 + Math.random() * 9, h * (0.6 + Math.random() * 0.4));
        }
      }
    });
    rubber.wrapS = rubber.wrapT = THREE.ClampToEdgeWrapping;
    for (const lx of [LANE.player, LANE.opp]) {
      const rm = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 160),
        new THREE.MeshBasicMaterial({ map: rubber, transparent: true, depthWrite: false, opacity: 0.95 }));
      rm.rotation.x = -Math.PI / 2;
      rm.position.set(lx, 0.006, -72);
      this.scene.add(rm);
    }
    // Burnout-Box hinter der Linie
    const box = new THREE.Mesh(new THREE.PlaneGeometry(13, 22), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
    box.rotation.x = -Math.PI / 2;
    box.position.set(0, 0.005, 20);
    this.scene.add(box);

    // Linien: Mittellinie, Randlinien, Start, 1/8, Ziel
    const white = new THREE.MeshBasicMaterial({ color: 0xd8d8d8 });
    const addLine = (x, z, w, l, mat = white) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.01, z);
      this.scene.add(m);
      return m;
    };
    addLine(0, centerZ, 0.12, len);
    addLine(-6.8, centerZ, 0.15, len);
    addLine(6.8, centerZ, 0.15, len);
    addLine(0, 0, 13.4, 0.22);   // Startlinie
    addLine(0, -201.168, 13.4, 0.15, new THREE.MeshBasicMaterial({ color: 0xff7a00 }));
    const checker = canvasTexture(256, 32, (g, w, h) => {
      const s = 16;
      for (let x = 0; x < w; x += s) for (let y = 0; y < h; y += s) {
        g.fillStyle = ((x + y) / s) % 2 ? '#111' : '#eee';
        g.fillRect(x, y, s, s);
      }
    });
    addLine(0, -QUARTER, 13.4, 1.6, new THREE.MeshBasicMaterial({ map: checker }));
  }

  _buildStructures() {
    const len = TRACK_END + TRACK_START;
    const centerZ = -(TRACK_END - TRACK_START) / 2;

    // Betonwände mit Werbebanner der Plattform
    const banner = canvasTexture(1024, 128, (g, w, h) => {
      g.fillStyle = '#1b1c20'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff7a00'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
      g.font = '800 56px -apple-system, Inter, Helvetica, Arial, sans-serif';
      g.textBaseline = 'middle';
      g.fillStyle = '#ffffff';
      g.fillText('FAST-SHIFT_J STUDIOS', 30, h / 2);
      g.fillStyle = '#ff7a00';
      g.fillText('SHIFT PERFECT', 640, h / 2);
    }, { repeat: [len / 26, 1] });
    const wallMat = new THREE.MeshStandardMaterial({ map: banner, roughness: 0.7, emissive: 0xffffff, emissiveMap: banner, emissiveIntensity: 0.18 });
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.05, len), wallMat);
      wall.position.set(sx * 7.3, 0.52, centerZ);
      this.scene.add(wall);
    }

    // Flutlichtmasten (Instanzen)
    this.towerZs = [];
    for (let z = 40; z > -TRACK_END; z -= 46) this.towerZs.push(z);
    const n = this.towerZs.length * 2;
    const poleGeo = new THREE.CylinderGeometry(0.18, 0.28, 17, 8);
    poleGeo.translate(0, 8.5, 0);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.6, roughness: 0.5 }), n);
    const headGeo = new THREE.BoxGeometry(3.4, 1.3, 0.35);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 3 }), n);
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const glowPos = [];
    let i = 0;
    for (const z of this.towerZs) {
      for (const sx of [-1, 1]) {
        mtx.makeTranslation(sx * 11.5, 0, z);
        poles.setMatrixAt(i, mtx);
        q.setFromEuler(new THREE.Euler(0.5, sx * -1.1, 0));
        mtx.compose(new THREE.Vector3(sx * 11, 17, z), q, new THREE.Vector3(1, 1, 1));
        heads.setMatrixAt(i, mtx);
        glowPos.push(sx * 10.8, 16.9, z);
        i++;
      }
    }
    this.scene.add(poles, heads);
    // Leuchthöfe um die Scheinwerfer
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
    this.glows = new THREE.Points(glowGeo, new THREE.PointsMaterial({
      size: 16, map: radialTexture('rgba(255,240,215,0.9)', 'rgba(255,200,140,0)'), transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    }));
    this.scene.add(this.glows);

    // Lichtkegel (Atmosphäre)
    this.cones = new THREE.Group();
    const coneMat = new THREE.MeshBasicMaterial({
      map: canvasTexture(32, 256, (g, w, h) => {
        const grd = g.createLinearGradient(0, 0, 0, h);
        grd.addColorStop(0, 'rgba(255,255,255,0)');
        grd.addColorStop(1, 'rgba(255,255,255,1)');
        g.fillStyle = grd; g.fillRect(0, 0, w, h);
      }),
      color: 0xffe9c8, transparent: true, opacity: 0.016, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    for (const z of this.towerZs) {
      for (const sx of [-1, 1]) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(7, 18, 18, 1, true), coneMat);
        c.position.set(sx * 7, 8.5, z);
        c.rotation.z = sx * -0.42;
        this.cones.add(c);
      }
    }
    this.scene.add(this.cones);

    // Tribüne links mit Zuschauern
    const stand = new THREE.Group();
    const conc = new THREE.MeshStandardMaterial({ color: 0x1a1c21, roughness: 0.9 });
    const standLen = 190;
    const standZ = -55;
    for (let s = 0; s < 9; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.5 + s * 0.55, standLen), conc);
      step.position.set(-13 - s * 1.4, (0.5 + s * 0.55) / 2, standZ);
      stand.add(step);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15, 0.3, standLen), new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.6, metalness: 0.4 }));
    roof.position.set(-19, 9.4, standZ);
    roof.rotation.z = -0.08;
    stand.add(roof);
    for (let z = standZ - standLen / 2; z <= standZ + standLen / 2; z += 19) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.3, 9.6, 0.3), conc);
      pil.position.set(-26, 4.8, z);
      stand.add(pil);
    }
    // Lichtleiste unter dem Dach
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, standLen), new THREE.MeshBasicMaterial({ color: 0xff8a2a }));
    strip.position.set(-12.2, 8.95, standZ);
    stand.add(strip);
    this.scene.add(stand);

    const maxFans = 1100;
    const fanGeo = new THREE.BoxGeometry(0.34, 0.6, 0.28);
    fanGeo.translate(0, 0.3, 0);
    this.fans = new THREE.InstancedMesh(fanGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), maxFans);
    const col = new THREE.Color();
    const palette = [0xff7a00, 0xffffff, 0x2b6cff, 0xd23b3b, 0x333333, 0x58c26b, 0xffd23f, 0x8e5bff, 0x777777];
    this.fanData = [];
    for (let k = 0; k < maxFans; k++) {
      const s = Math.floor(Math.random() * 9);
      const x = -13 - s * 1.4 + (Math.random() - 0.5) * 0.6;
      const y = 0.5 + s * 0.55;
      const z = standZ + (Math.random() - 0.5) * standLen * 0.97;
      this.fanData.push({ x, y, z, ph: Math.random() * 6.28, amp: 0.05 + Math.random() * 0.08 });
      mtx.makeTranslation(x, y, z);
      this.fans.setMatrixAt(k, mtx);
      this.fans.setColorAt(k, col.setHex(palette[k % palette.length]).multiplyScalar(0.3 + Math.random() * 0.3));
    }
    this.scene.add(this.fans);

    // Ziel-Portal mit Anzeigetafeln
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x23262c, metalness: 0.6, roughness: 0.4 });
    const gz = -QUARTER;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7, 0.5), gantryMat);
      post.position.set(sx * 7.6, 3.5, gz);
      this.scene.add(post);
    }
    const finishTex = canvasTexture(1024, 128, (g, w, h) => {
      g.fillStyle = '#0d0e11'; g.fillRect(0, 0, w, h);
      g.font = '900 84px -apple-system, Inter, Helvetica, Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ff7a00';
      g.fillText('FINISH', w / 2, h / 2 + 4);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.4, 0.5),
      new THREE.MeshStandardMaterial({ map: finishTex, emissive: 0xffffff, emissiveMap: finishTex, emissiveIntensity: 1 }));
    beam.position.set(0, 6.6, gz);
    this.scene.add(beam);

    // Anzeigetafeln (Zeit + Tempo je Bahn)
    this.boards = {};
    for (const [key, sx] of [['opp', -1], ['player', 1]]) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 256;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5),
        new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      board.position.set(sx * 10.5, 5.2, gz - 22);
      board.rotation.y = sx * -0.35;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(5.3, 2.8, 0.2), gantryMat);
      frame.position.copy(board.position);
      frame.position.z -= 0.12;
      frame.rotation.y = board.rotation.y;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4, 0.3), gantryMat);
      leg.position.set(sx * 10.5, 2, gz - 22.2);
      this.scene.add(frame, board, leg);
      this.boards[key] = { canvas: c, tex };
      this.setBoard(key, null, null);
    }

    // Distanzschilder
    const signs = [[-18.288, '60 FT'], [-100.584, '330 FT'], [-201.168, '1/8'], [-304.8, '1000 FT']];
    for (const [z, text] of signs) {
      const tex = canvasTexture(256, 96, (g, w, h) => {
        g.fillStyle = '#ff7a00'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#0c0c0e'; g.font = '900 54px -apple-system, Inter, Helvetica, Arial, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, w / 2, h / 2 + 3);
      });
      for (const sx of [-1, 1]) {
        const s = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: tex }));
        s.position.set(sx * 7.1, 1.45, z);
        s.rotation.y = sx * -0.5;
        this.scene.add(s);
      }
    }

    // Boxengasse rechts: Transporter, Zelte
    const pitMat = new THREE.MeshStandardMaterial({ color: 0x24272d, roughness: 0.7 });
    for (let k = 0; k < 9; k++) {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 11), pitMat);
      tr.position.set(17 + (k % 2) * 4, 1.5, 30 - k * 24);
      this.scene.add(tr);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(3, 1.5, 4), new THREE.MeshStandardMaterial({ color: k % 3 ? 0x333a44 : 0xff7a00, roughness: 0.8 }));
      tent.position.set(13.5, 2.6, 24 - k * 24);
      tent.rotation.y = Math.PI / 4;
      this.scene.add(tent);
    }
  }

  _buildTree() {
    // Christmas Tree: zwei Spalten (links Gegner, rechts Spieler)
    const tree = new THREE.Group();
    tree.position.set(0, 0, TREE_Z);
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.5, roughness: 0.5 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.8, 10), dark);
    pole.position.y = 0.9;
    tree.add(pole);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.35, 0.22), dark);
    housing.position.y = 2.75;
    tree.add(housing);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.3), new THREE.MeshStandardMaterial({ color: 0xff7a00, emissive: 0xff7a00, emissiveIntensity: 0.6 }));
    cap.position.y = 3.95;
    tree.add(cap);

    const glowTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    const rows = [
      { id: 'prestage', y: 3.75, color: 0xfff1b0, r: 0.06, dual: true },
      { id: 'stage', y: 3.55, color: 0xfff1b0, r: 0.06, dual: true },
      { id: 'amber0', y: 3.25, color: 0xffa21a, r: 0.11 },
      { id: 'amber1', y: 2.95, color: 0xffa21a, r: 0.11 },
      { id: 'amber2', y: 2.65, color: 0xffa21a, r: 0.11 },
      { id: 'green', y: 2.3, color: 0x29ff6a, r: 0.12 },
      { id: 'red', y: 1.95, color: 0xff2020, r: 0.12 },
    ];
    this.treeLights = { player: {}, opp: {} };
    for (const [lane, sx] of [['opp', -1], ['player', 1]]) {
      for (const row of rows) {
        const bulbs = [];
        const xs = row.dual ? [sx * 0.14, sx * 0.3] : [sx * 0.22];
        for (const x of xs) {
          const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(row.color).multiplyScalar(0.08), toneMapped: false });
          const b = new THREE.Mesh(new THREE.CircleGeometry(row.r, 18), mat);
          b.position.set(x, row.y, 0.115);
          tree.add(b);
          const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: row.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
          halo.position.set(x, row.y, 0.2);
          halo.scale.setScalar(row.r * 9);
          halo.visible = false;
          tree.add(halo);
          bulbs.push({ mat, halo, color: new THREE.Color(row.color) });
        }
        this.treeLights[lane][row.id] = bulbs;
      }
    }
    this.scene.add(tree);
    this.tree = tree;
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0x8fa3c8, 0x1a1410, 0.55);
    this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0xdfe7ff, 0.9);
    this.moon.position.set(-20, 40, 15);
    this.scene.add(this.moon);
    this.scene.add(this.moon.target);
    // Wandernde Punktlichter: nehmen immer die Flutlichtmasten in Fahrzeugnähe ein
    this.floods = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffe8c8, 900, 75, 2);
      this.scene.add(l);
      this.floods.push(l);
    }
  }

  _buildSky() {
    // Sterne
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI * 0.42;
      const r = 1100;
      pos[i * 3] = Math.cos(th) * Math.sin(ph) * r;
      pos[i * 3 + 1] = Math.cos(ph) * r * 0.6 + 60;
      pos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfd0ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
    this.scene.add(this.stars);

    // Horizont-Leuchten (Stadt in der Ferne)
    const glow = canvasTexture(16, 256, (gc, w, h) => {
      const grd = gc.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(0.7, 'rgba(255,110,30,0.10)');
      grd.addColorStop(1, 'rgba(255,140,60,0.32)');
      gc.fillStyle = grd; gc.fillRect(0, 0, w, h);
    });
    const horizon = new THREE.Mesh(new THREE.CylinderGeometry(1000, 1000, 160, 48, 1, true),
      new THREE.MeshBasicMaterial({ map: glow, transparent: true, side: THREE.BackSide, depthWrite: false, fog: false }));
    horizon.position.y = 70;
    this.scene.add(horizon);

    // Skyline-Silhouette
    const sky = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x07080c, fog: false }), 160);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 160; i++) {
      const a = (i / 160) * Math.PI * 2;
      const h = 20 + Math.random() * 90;
      const w = 18 + Math.random() * 30;
      m.compose(new THREE.Vector3(Math.cos(a) * 850, h / 2, Math.sin(a) * 850),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0)), new THREE.Vector3(w, h, w));
      sky.setMatrixAt(i, m);
    }
    this.scene.add(sky);
  }

  /* --- Einstellungen --- */

  setQuality(q) {
    this.quality = q;
    const high = q === 'high';
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(high ? Math.min(dpr, 2) : Math.min(dpr, 1));
    this.cones.visible = high;
    this.fans.count = high ? this.fans.instanceMatrix.count : 350;
    this.floods.forEach((l, i) => { l.visible = high ? i < 6 : i < 3; });
    this.smoke.limit = high ? this.smoke.max : 180;
    this.flames.limit = high ? this.flames.max : 70;
    this.smoke.clear();
    this.flames.clear();
    // Modelle werden mit passenden Materialien neu aufgebaut
    for (const v of this.models.values()) this.scene.remove(v.group);
    this.models.clear();
    const keep = { ...this.carSpecs };
    this.cars = { player: null, opp: null };
    if (keep.player) this.setCar('player', keep.player.id, keep.player.color);
    if (keep.opp) this.setCar('opp', keep.opp.id, keep.opp.color, keep.opp.ghost);
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /* --- Fahrzeuge --- */

  setCar(slot, carId, color, ghost = false) {
    if (!this.carSpecs) this.carSpecs = {};
    const key = `${carId}|${color}|${ghost}|${slot}`;
    const prev = this.cars[slot];
    if (prev && prev.key === key) { prev.group.visible = true; return prev; }
    if (prev) prev.group.visible = false;
    let model = this.models.get(key);
    if (!model) {
      model = buildCarModel(carId, color, this.quality, ghost, slot === 'player');
      model.key = key;
      this.models.set(key, model);
      this.scene.add(model.group);
    }
    model.group.visible = true;
    this.cars[slot] = model;
    this.carSpecs[slot] = { id: carId, color, ghost };
    return model;
  }

  hideCar(slot) {
    if (this.cars[slot]) this.cars[slot].group.visible = false;
    this.cars[slot] = null;
    if (this.carSpecs) this.carSpecs[slot] = null;
  }

  /**
   * Positioniert ein Auto. x = gefahrene Strecke (m); Front steht bei x = 0 an der Linie.
   */
  placeCar(slot, x, { wheelAngle = 0, accel = 0, braking = false, spin = 0, launched = false, rpmShake = 0 } = {}) {
    const m = this.cars[slot];
    if (!m) return;
    const lane = LANE[slot];
    m.group.position.set(lane, 0, -x + m.length / 2 + 0.1);
    // Karosserie neigt sich (Heck geht beim Beschleunigen in die Knie)
    const pitch = THREE.MathUtils.clamp(accel * 0.006, -0.05, 0.07);
    m.body.rotation.x += (pitch - m.body.rotation.x) * 0.2;
    // Motorvibration im Stand
    m.body.position.y = !launched ? Math.sin(this.time * 90) * 0.004 * rpmShake : 0;
    for (const w of m.wheels) {
      const extra = w.rear || m.car.drive === 'AWD' ? spin * 0.6 : 0;
      w.group.rotation.x = -(wheelAngle + extra * this.time * 40);
    }
    const bright = braking ? 5 : 1.4;
    m.tailMat.emissiveIntensity += (bright - m.tailMat.emissiveIntensity) * 0.3;
  }

  /** Weltkoordinaten der Antriebsräder (für Rauch) */
  wheelPositions(slot, out = []) {
    const m = this.cars[slot];
    out.length = 0;
    if (!m) return out;
    for (const w of m.wheels) {
      if (m.car.drive === 'RWD' && !w.rear) continue;
      const p = new THREE.Vector3();
      w.group.getWorldPosition(p);
      out.push(p);
    }
    return out;
  }

  emitSmoke(slot, intensity, speed) {
    const m = this.cars[slot];
    if (!m || intensity <= 0.02 || m.ghost) return;
    const pts = this.wheelPositions(slot);
    const count = Math.random() < intensity ? 1 : 0;
    for (const p of pts) {
      for (let k = 0; k < count; k++) {
        const s = 0.55 + Math.random() * 0.4;
        this.smoke.spawn(
          p.x + (Math.random() - 0.5) * 0.3, 0.25, p.z + 0.3,
          (Math.random() - 0.5) * 2.2 + Math.sign(p.x - LANE[slot]) * 0.8, 0.6 + Math.random() * 0.9, 2 + Math.random() * 3 + speed * 0.25,
          0.8 + Math.random() * 0.6, 1.8 + Math.random() * 1.2, 1.4 + Math.random() * 1.4, 0.22 * Math.min(1, intensity) + 0.08,
          0.82 * s, 0.84 * s, 0.88 * s,
        );
      }
    }
  }

  emitFlame(slot, strength = 1) {
    const m = this.cars[slot];
    if (!m || !m.exhausts.length || m.ghost) return;
    for (const e of m.exhausts) {
      const p = e.clone();
      m.body.localToWorld(p);
      const n = Math.round(6 * strength);
      for (let k = 0; k < n; k++) {
        const blue = k < 2;
        this.flames.spawn(
          p.x + (Math.random() - 0.5) * 0.05, p.y + (Math.random() - 0.5) * 0.05, p.z,
          (Math.random() - 0.5) * 0.8, Math.random() * 0.6, 5 + Math.random() * 6,
          blue ? 0.3 : 0.45 + Math.random() * 0.35, -0.6, 0.08 + Math.random() * 0.12, 1,
          blue ? 0.45 : 1, blue ? 0.6 : 0.55 + Math.random() * 0.2, blue ? 1 : 0.15,
        );
      }
    }
  }

  /* --- Ampel & Anzeigen --- */

  /** state[lane] = { prestage, stage, amber:[b,b,b], green, red } */
  setTree(state) {
    for (const lane of ['player', 'opp']) {
      const s = state[lane] || {};
      const on = {
        prestage: !!s.prestage, stage: !!s.stage,
        amber0: !!(s.amber && s.amber[0]), amber1: !!(s.amber && s.amber[1]), amber2: !!(s.amber && s.amber[2]),
        green: !!s.green, red: !!s.red,
      };
      for (const id of Object.keys(on)) {
        for (const b of this.treeLights[lane][id]) {
          const lit = on[id];
          if (b.lit === lit) continue;
          b.lit = lit;
          b.mat.color.copy(b.color).multiplyScalar(lit ? 1.6 : 0.08);
          b.halo.visible = lit;
        }
      }
    }
  }

  setBoard(key, et, kmh) {
    const b = this.boards[key];
    const g = b.canvas.getContext('2d');
    g.fillStyle = '#050506'; g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#ff7a00'; g.lineWidth = 6; g.strokeRect(6, 6, 500, 244);
    g.textAlign = 'center';
    g.font = '700 30px -apple-system, Inter, Helvetica, Arial, sans-serif';
    g.fillStyle = '#9aa0aa';
    g.fillText(key === 'player' ? 'RECHTE BAHN' : 'LINKE BAHN', 256, 48);
    g.font = '800 92px ui-monospace, Menlo, Consolas, monospace';
    g.fillStyle = et ? '#ffb347' : '#3a2a1a';
    g.fillText(et ? et.toFixed(3) : '-.---', 256, 145);
    g.font = '700 46px ui-monospace, Menlo, Consolas, monospace';
    g.fillStyle = kmh ? '#ff4040' : '#3a1a1a';
    g.fillText(kmh ? `${kmh.toFixed(1)} KM/H` : '---.- KM/H', 256, 214);
    b.tex.needsUpdate = true;
  }

  clearEffects() {
    this.smoke.clear();
    this.flames.clear();
  }

  /* --- Kamera --- */

  setCameraMode(mode) {
    this.camMode = mode;
    this.camT = 0;
  }

  /** view: { playerX, playerV, oppX, accel, slowmo } */
  update(dt, view = {}) {
    this.time += dt;
    this.camT += dt;
    const cam = this.camera;
    const px = view.playerX ?? 0;
    const pv = view.playerV ?? 0;
    const carZ = -px + 2.2;
    const target = new THREE.Vector3();
    const look = new THREE.Vector3();
    let fov = 55;
    let follow = 6;

    switch (this.camMode) {
      case 'menu': {
        // Langsame Umrundung des ausgewählten Autos
        this.orbit += dt * 0.12;
        const r = 7.2;
        target.set(LANE.player + Math.cos(this.orbit) * r, 1.6 + Math.sin(this.orbit * 0.7) * 0.3, carZ + Math.sin(this.orbit) * r);
        look.set(LANE.player, 0.7, carZ);
        fov = 42;
        follow = 3;
        break;
      }
      case 'intro': {
        // Von schräg vorne zur Verfolgerperspektive
        const k = Math.min(1, this.camT / 2.4);
        const e = k * k * (3 - 2 * k);
        const a = new THREE.Vector3(LANE.player + 5.5, 1.2, carZ - 7.5);
        const b = new THREE.Vector3(LANE.player - 0.4, 1.85, carZ + 6.4);
        target.lerpVectors(a, b, e);
        const la = new THREE.Vector3(0, 1.0, carZ);
        const lb = new THREE.Vector3(LANE.player - 0.6, 1.1, carZ - 10);
        look.lerpVectors(la, lb, e);
        fov = 50 + e * 6;
        follow = 20;
        break;
      }
      case 'chase': {
        target.set(LANE.player - 0.4, 1.85 + pv * 0.004, carZ + 6.4 + pv * 0.025);
        look.set(LANE.player - 0.6, 1.1, carZ - 10);
        fov = 56 + Math.min(24, pv * 0.26);
        follow = 9;
        break;
      }
      case 'finish': {
        // Seitliche Kamera an der Ziellinie (Zeitlupe)
        const ox = view.oppX ?? px;
        // Kamera innerhalb der Mauer, knapp hinter der Ziellinie
        target.set(6.4, 1.05, -QUARTER - 3);
        look.set(0, 0.7, -(px + ox) / 2 + 1.5);
        fov = 40;
        follow = 30;
        break;
      }
      case 'outro': {
        target.set(LANE.player + 3.5, 2.4 + Math.min(2, this.camT), carZ + 9 + this.camT * 2);
        look.set(LANE.player, 0.8, carZ);
        fov = 52;
        follow = 2.5;
        break;
      }
      default:
        break;
    }

    // Kamera-Shake bei hoher Geschwindigkeit und beim Launch
    if (this.camMode === 'chase') {
      const sp = THREE.MathUtils.clamp((pv - 15) / 60, 0, 1);
      const amp = sp * sp * 0.05 + this.shake;
      target.x += Math.sin(this.time * 31) * amp + Math.sin(this.time * 17.3) * amp * 0.6;
      target.y += Math.cos(this.time * 27.1) * amp * 0.7;
    }
    this.shake *= Math.exp(-dt * 5);

    const k = 1 - Math.exp(-dt * follow);
    if (this.camMode === 'finish' && this.camT < 0.05) { this.camPos.copy(target); this.camLook.copy(look); }
    this.camPos.lerp(target, k);
    this.camLook.lerp(look, Math.min(1, k * 1.5));
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    // Im Menü das Auto nach rechts schieben (links liegt das Bento-Grid)
    const wantOff = this.camMode === 'menu' ? this.menuOffset : 0;
    const wantOffY = this.camMode === 'menu' ? 0 : this.raceOffsetY;
    this.viewOff = (this.viewOff ?? wantOff) + (wantOff - (this.viewOff ?? wantOff)) * Math.min(1, dt * 3);
    const W = window.innerWidth, H = window.innerHeight;
    this.viewOffY = (this.viewOffY ?? wantOffY) + (wantOffY - (this.viewOffY ?? wantOffY)) * Math.min(1, dt * 3);
    if (Math.abs(this.viewOff) > 0.002 || Math.abs(this.viewOffY) > 0.002) cam.setViewOffset(W, H, -this.viewOff * W, this.viewOffY * H, W, H);
    else if (cam.view && cam.view.enabled) cam.clearViewOffset();
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 4);
    cam.updateProjectionMatrix();

    // Flutlichter: die nächsten Masten um die Kamera beleuchten
    const cz = this.camPos.z - 25;
    const sorted = this.towerZs.slice().sort((a, b) => Math.abs(a - cz) - Math.abs(b - cz));
    let li = 0;
    for (let i = 0; i < sorted.length && li < this.floods.length; i++) {
      for (const sx of [-1, 1]) {
        if (li >= this.floods.length) break;
        this.floods[li].position.set(sx * 9, 14, sorted[i]);
        li++;
      }
    }
    this.moon.position.set(-20, 40, this.camPos.z + 15);
    this.moon.target.position.set(0, 0, this.camPos.z - 30);

    // Zuschauer wippen (nur Hoch)
    if (this.quality === 'high' && this.fans.visible) {
      const mtx = this.fanMtx || (this.fanMtx = new THREE.Matrix4());
      const excite = view.excite ?? 0.3;
      const n = Math.min(this.fans.count, 260);
      const start = Math.floor((this.time * 60) % 4) * 260;
      for (let i = start; i < Math.min(this.fans.count, start + n); i++) {
        const f = this.fanData[i];
        mtx.makeTranslation(f.x, f.y + Math.max(0, Math.sin(this.time * 9 + f.ph)) * f.amp * excite * 3, f.z);
        this.fans.setMatrixAt(i, mtx);
      }
      this.fans.instanceMatrix.needsUpdate = true;
    }

    // Partikel
    this.smoke.update(dt, 1.1, 0.5);
    this.flames.update(dt, 4, 1.5);
    const scale = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    this.smoke.mat.uniforms.uScale.value = scale;
    this.flames.mat.uniforms.uScale.value = scale;
  }

  addShake(a) { this.shake = Math.max(this.shake, a); }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
