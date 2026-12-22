// Shared helpers: materials (printed PLA/PETG look), particles, labels, environments, flight helpers.
import * as THREE from 'three';

export const V3 = THREE.Vector3;
export const ACCENT = 0x1F3BD6;
export const Y = new V3(0, 1, 0);
export const G = 9.81;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const DEG = Math.PI / 180;

export const MAT = {
  white: new THREE.MeshStandardMaterial({ color: 0xf1f2f4, roughness: 0.5 }),
  light: new THREE.MeshStandardMaterial({ color: 0xd3d6db, roughness: 0.6 }),
  grey: new THREE.MeshStandardMaterial({ color: 0x8f959d, roughness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.6, metalness: 0.2 }),
  black: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.55 }),
  carbon: new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.35, metalness: 0.3 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xc4c9cf, roughness: 0.28, metalness: 0.85 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc9a043, roughness: 0.3, metalness: 0.85 }),
  accent: new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.5 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xe8c12a, roughness: 0.8 }),
  red: new THREE.MeshStandardMaterial({ color: 0xc23b2a, roughness: 0.6 }),
  green: new THREE.MeshStandardMaterial({ color: 0x2f7d3e, roughness: 0.55 }),
};

export function mesh(geo, mat, cast = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = true;
  return m;
}

// Layer-line texture: 8 layers per tile, each a bright line with a thin darker groove.
let _band;
function bandTex() {
  if (_band) return _band;
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 64; i++) { const k = i % 8, v = k === 7 ? 212 : k === 0 || k === 6 ? 236 : 252; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, i, 4, 1); }
  _band = new THREE.CanvasTexture(c); _band.wrapS = _band.wrapT = THREE.RepeatWrapping; _band.colorSpace = THREE.SRGBColorSpace;
  return _band;
}
// Matte printed plastic. h = part height in metres along the texture's v axis; layer pitch drawn at 1.2 mm (real 0.2 mm, exaggerated to be visible).
export function pla(color, h = 0.1, o = {}) {
  const t = bandTex().clone(); t.repeat.set(1, Math.max(1, h / 0.0096)); t.needsUpdate = true;
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.78, metalness: 0, map: t, bumpMap: t, bumpScale: 0.5 }, o));
}

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Screen-constant text label (sprite).
export function makeLabel(text, color = '#1b2230') {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  g.font = '600 52px -apple-system, "Helvetica Neue", Arial, sans-serif';
  const w = Math.min(1016, g.measureText(text).width + 52);
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(0, 22, w, 84);
  g.fillStyle = '#1F3BD6'; g.fillRect(0, 22, 8, 84);
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 26, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, transparent: true }));
  s.scale.set(0.16, 0.02, 1); s.center.set(-0.04, 0.5); s.renderOrder = 10;
  return s;
}

// ArUco-style 6x6 marker texture (deterministic pattern per id).
export function markerTex(id) {
  return canvasTex(128, 128, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#000'; g.fillRect(8, 8, 112, 112);
    let s = 7 + id * 977;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      s = (s * 16807) % 2147483647;
      if (s % 2) { g.fillStyle = '#fff'; g.fillRect(24 + x * 20, 24 + y * 20, 20, 20); }
    }
  });
}

let _dot;
export function dotTexture() {
  if (_dot) return _dot;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (_dot = new THREE.CanvasTexture(c));
}

export const pointScale = { value: 400 };

// Pooled particle system with per-particle size, colour and alpha. Sizes in metres.
export class Particles {
  constructor(parent, o) {
    this.o = Object.assign({ count: 300, life: 1, size0: 0.2, size1: 1, c0: 0xffffff, c1: 0x888888, alpha: 1, drag: 1, rise: 0, additive: false, ground: 0.0, fadeIn: 0.05 }, o);
    const n = (this.n = this.o.count); this.i = 0; this.acc = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1e9); this.life = new Float32Array(n).fill(1);
    this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('palpha', new THREE.BufferAttribute(this.alpha, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { map: { value: dotTexture() }, scale: pointScale },
      vertexShader: `attribute float psize; attribute float palpha; attribute vec3 color; varying vec3 vC; varying float vA;
        uniform float scale;
        void main(){ vC=color; vA=palpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv;
          gl_PointSize = min(psize*scale/max(-mv.z,0.001), 256.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA;
        void main(){ vec4 t=texture2D(map, gl_PointCoord); gl_FragColor=vec4(vC, t.a*vA);
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: this.o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = 5;
    parent.add(this.points);
    this.c0 = new THREE.Color(this.o.c0); this.c1 = new THREE.Color(this.o.c1); this.tmp = new THREE.Color();
  }
  emit(p, v, spread = 0.5, lifeScale = 1) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
    this.vel[k * 3] = v.x + (Math.random() - 0.5) * 2 * spread;
    this.vel[k * 3 + 1] = v.y + (Math.random() - 0.5) * 2 * spread;
    this.vel[k * 3 + 2] = v.z + (Math.random() - 0.5) * 2 * spread;
    this.age[k] = 0; this.life[k] = this.o.life * lifeScale * (0.7 + 0.3 * Math.random());
  }
  stream(rate, dt, fn) {
    this.acc += rate * dt;
    while (this.acc >= 1) { this.acc -= 1; const [p, v, s, l] = fn(); this.emit(p, v, s, l); }
  }
  update(dt) {
    const o = this.o, f = Math.exp(-o.drag * dt);
    for (let k = 0; k < this.n; k++) {
      if (this.age[k] > this.life[k]) { this.alpha[k] = 0; continue; }
      this.age[k] += dt;
      const t = Math.min(1, this.age[k] / this.life[k]), i = k * 3;
      this.vel[i] *= f; this.vel[i + 1] = this.vel[i + 1] * f + o.rise * dt; this.vel[i + 2] *= f;
      this.pos[i] += this.vel[i] * dt; this.pos[i + 1] += this.vel[i + 1] * dt; this.pos[i + 2] += this.vel[i + 2] * dt;
      if (o.ground !== null && this.pos[i + 1] < o.ground) {
        this.pos[i + 1] = o.ground;
        const sp = Math.abs(this.vel[i + 1]) * 0.6; this.vel[i + 1] = 0;
        const a = Math.random() * 6.283; this.vel[i] += Math.cos(a) * sp; this.vel[i + 2] += Math.sin(a) * sp;
      }
      this.tmp.copy(this.c0).lerp(this.c1, Math.min(1, t * 1.6));
      this.col[i] = this.tmp.r; this.col[i + 1] = this.tmp.g; this.col[i + 2] = this.tmp.b;
      this.size[k] = o.size0 + (o.size1 - o.size0) * t;
      this.alpha[k] = o.alpha * Math.min(1, t / o.fadeIn) * Math.pow(1 - t, 1.4);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.psize.needsUpdate = a.palpha.needsUpdate = true;
  }
  clear() { this.age.fill(1e9); this.alpha.fill(0); this.points.geometry.attributes.palpha.needsUpdate = true; }
}

function sunLight(scene, center, size, pos, intensity) {
  const sun = new THREE.DirectionalLight(0xfff4e6, intensity);
  sun.position.copy(center).add(pos); sun.target.position.copy(center);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -size; sc.right = size; sc.top = size; sc.bottom = -size; sc.near = 0.1; sc.far = pos.length() * 2 + size;
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.01; sun.shadow.radius = 4;
  scene.add(sun, sun.target);
  return sun;
}

// Outdoor school field (for 1A): grass with mowing stripes, sky gradient, one soft sun.
export function makeField(scene, shadowCenter, shadowSize) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x9db9d8) }, hor: { value: new THREE.Color(0xe6ebef) } },
    vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `uniform vec3 top; uniform vec3 hor; varying vec3 vP; void main(){ float h=clamp(vP.y,0.0,1.0); gl_FragColor=vec4(mix(hor,top,pow(h,0.6)),1.0);
      #include <colorspace_fragment>
      }`,
  }));
  scene.add(sky);
  scene.fog = new THREE.Fog(0xe6ebef, 120, 800);
  scene.add(new THREE.HemisphereLight(0xe8eef6, 0x7d8a5c, 1.15));
  const sun = sunLight(scene, shadowCenter, shadowSize, new V3(-30, 55, 28), 2.3);
  const grassT = canvasTex(512, 512, (g) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#7f9a58' : '#87a35e'; g.fillRect(0, i * 64, 512, 64); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${40 + Math.random() * 40},${70 + Math.random() * 50},20,0.18)`; g.fillRect(Math.random() * 512, Math.random() * 512, 1, 3); }
  });
  grassT.wrapS = grassT.wrapT = THREE.RepeatWrapping; grassT.repeat.set(60, 60);
  const ground = mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ map: grassT, roughness: 1 }), false);
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  // A few distant trees and a fence line for depth.
  const leaf = new THREE.MeshStandardMaterial({ color: 0x5d7646, roughness: 1 }), trunk = new THREE.MeshStandardMaterial({ color: 0x6b5440, roughness: 1 });
  for (let i = 0; i < 14; i++) {
    const a = -1.2 + i * 0.22 + Math.sin(i * 7) * 0.05, r = 55 + (i % 3) * 9;
    const t = new THREE.Group(); t.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    const s = 0.8 + (i % 4) * 0.2;
    const tr = mesh(new THREE.CylinderGeometry(0.15, 0.2, 2.2 * s, 6), trunk); tr.position.y = 1.1 * s; t.add(tr);
    const cr = mesh(new THREE.SphereGeometry(2.0 * s, 10, 8), leaf); cr.position.y = 3.6 * s; cr.scale.y = 1.2; t.add(cr);
    scene.add(t);
  }
  return { sun };
}

// Lab room (for 1B, air table, beam): floor, two walls, ceiling light as one shadowing light.
export function makeLab(scene, { center = new V3(), size = 2.5, dim = false, room = 8 } = {}) {
  scene.background = new THREE.Color(dim ? 0x2a2e35 : 0xe7eaee);
  scene.add(new THREE.HemisphereLight(0xf2f4f8, 0x8f8a82, dim ? 0.35 : 1.0));
  const sun = sunLight(scene, center, size, new V3(-1.6, 4.2, 1.9), dim ? 0.25 : 2.0);
  const floorT = canvasTex(512, 512, (g) => {
    g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.04})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.strokeRect(0, 0, 512, 512);
  });
  floorT.wrapS = floorT.wrapT = THREE.RepeatWrapping; floorT.repeat.set(room / 0.6, room / 0.6);
  const floor = mesh(new THREE.PlaneGeometry(room * 2, room * 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.85 }), false);
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const wallM = new THREE.MeshStandardMaterial({ color: dim ? 0x3a3f47 : 0xeef0f2, roughness: 0.95 });
  const back = mesh(new THREE.PlaneGeometry(room * 2, 3.2), wallM, false); back.position.set(0, 1.6, room * 0.45); back.rotation.y = Math.PI; scene.add(back);
  const side = mesh(new THREE.PlaneGeometry(room * 2, 3.2), wallM, false); side.position.set(-room * 0.45, 1.6, 0); side.rotation.y = Math.PI / 2; scene.add(side);
  const skirt = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.7 });
  const s1 = mesh(new THREE.BoxGeometry(room * 2, 0.1, 0.02), skirt, false); s1.position.set(0, 0.05, room * 0.45 - 0.01); scene.add(s1);
  const s2 = mesh(new THREE.BoxGeometry(0.02, 0.1, room * 2), skirt, false); s2.position.set(-room * 0.45 + 0.01, 0.05, 0); scene.add(s2);
  return { sun };
}

// Scale references.
export function makePerson(h = 1.75) {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x7d838c, roughness: 0.9 });
  const s = h / 1.75;
  for (const x of [-0.09, 0.09]) { const l = mesh(new THREE.CylinderGeometry(0.06 * s, 0.05 * s, 0.85 * s, 10), m); l.position.set(x * s, 0.425 * s, 0); g.add(l); }
  const t = mesh(new THREE.CapsuleGeometry(0.17 * s, 0.42 * s, 4, 12), m); t.position.y = 1.18 * s; t.scale.z = 0.6; g.add(t);
  const hd = mesh(new THREE.SphereGeometry(0.105 * s, 16, 12), m); hd.position.y = 1.64 * s; g.add(hd);
  const lab = makeLabel('Person 1.75 m'); lab.position.y = 1.85 * s; g.add(lab);
  return g;
}
export function makeRuler() {
  const g = new THREE.Group();
  const t = canvasTex(16, 160, (c) => { for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? '#1b1d21' : '#f4f4f2'; c.fillRect(0, i * 16, 16, 16); } });
  const p = mesh(new THREE.BoxGeometry(0.02, 1, 0.02), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 })); p.position.y = 0.5; g.add(p);
  const b = mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.015, 20), MAT.dark); b.position.y = 0.0075; g.add(b);
  const lab = makeLabel('1 m'); lab.position.y = 1.04; g.add(lab);
  return g;
}

// Velocity-loop guidance: position error -> desired velocity (limited) -> desired acceleration.
export function guidance(p, v, target, { kp = 0.6, kv = 1.8, vh = 6, vup = 4, vdn = 6 } = {}) {
  const vd = target.clone().sub(p).multiplyScalar(kp);
  const h = Math.hypot(vd.x, vd.z);
  if (h > vh) { vd.x *= vh / h; vd.z *= vh / h; }
  vd.y = clamp(vd.y, -vdn, vup);
  return vd.sub(v).multiplyScalar(kv);
}

export function thrustCommand(aDes, m, maxTilt, Tmin, Tmax) {
  const F = new V3(aDes.x * m, Math.max((aDes.y + G) * m, Tmin * 0.6), aDes.z * m);
  const h = Math.hypot(F.x, F.z), maxH = F.y * Math.tan(maxTilt);
  if (h > maxH) { F.x *= maxH / h; F.z *= maxH / h; }
  const T = clamp(F.length(), Tmin, Tmax);
  return { dir: F.normalize(), T };
}

export class Body {
  constructor(group) { this.g = group; this.p = new V3(); this.v = new V3(); this.u = new V3(0, 1, 0); this.m = 1; this.T = 0; }
  turnToward(dir, rate, dt) { this.u.lerp(dir, Math.min(1, rate * dt)).normalize(); }
  sync() { this.g.position.copy(this.p); this.g.quaternion.setFromUnitVectors(Y, this.u); }
  tiltDeg() { return Math.acos(clamp(this.u.y, -1, 1)) / DEG; }
}

const ZERO = new V3();
export function flyStep(b, aDes, cfg, dt, extraF = ZERO) {
  const cmd = thrustCommand(aDes, b.m, cfg.maxTilt, cfg.Tmin, cfg.Tmax);
  b.T += (cmd.T - b.T) * Math.min(1, dt * (cfg.spool || 6));
  b.turnToward(cmd.dir, cfg.turn || 5, dt);
  b.cmdDir = cmd.dir;
  const sp = b.v.length();
  const a = b.u.clone().multiplyScalar(b.T / b.m).addScaledVector(b.v, -cfg.k * sp / b.m).addScaledVector(extraF, 1 / b.m);
  a.y -= G;
  b.v.addScaledVector(a, dt); b.p.addScaledVector(b.v, dt);
}

export class Mission {
  constructor() { this.phase = 'READY'; this.phaseT = 0; this.t = 0; this.running = false; this.label = ''; }
  setPhase(p, label) { this.phase = p; this.phaseT = 0; if (label !== undefined) this.label = label; }
  tick(dt) { if (this.running) { this.t += dt; this.phaseT += dt; } }
}

// ---------- Measurement overlays (engineering-drawing style) ----------
export const INK = 0x30353d, WARM = 0xC8641E;
const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

// Plain monospace text sprite (no box), screen-constant size; tag.set(text) redraws only when changed.
export function makeTag(text, color = '#30353d', px = 0.016) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, transparent: true }));
  s.scale.set(px * 16, px, 1); s.center.set(0.5, 0.5); s.renderOrder = 11;
  s.set = (txt, col = color) => {
    if (txt === s.txt && col === s.col) return; s.txt = txt; s.col = col;
    const g = c.getContext('2d'); g.clearRect(0, 0, 1024, 64);
    g.font = `500 40px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.strokeText(txt, 512, 34);
    g.fillStyle = col; g.fillText(txt, 512, 34); t.needsUpdate = true;
  };
  s.set(text);
  return s;
}

const lineMat = (color, opacity = 0.9) => new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: true });

// Dimension line from a to b with arrowheads and extension ticks; side = direction the ticks/arrows lie in.
export function dimLine(a, b, text, side, { color = INK, tagOffset = 0 } = {}) {
  const g = new THREE.Group(), d = b.clone().sub(a), L = d.length(), u = d.clone().normalize();
  const s = side.clone().sub(u.clone().multiplyScalar(side.dot(u))).normalize(), ah = Math.min(L * 0.12, 0.01 + L * 0.03);
  const P = [];
  const seg = (p, q) => P.push(p.x, p.y, p.z, q.x, q.y, q.z);
  seg(a, b);
  for (const [p, dir] of [[a, u], [b, u.clone().negate()]]) {
    seg(p, p.clone().addScaledVector(dir, ah).addScaledVector(s, ah * 0.35));
    seg(p, p.clone().addScaledVector(dir, ah).addScaledVector(s, -ah * 0.35));
    seg(p.clone().addScaledVector(s, -ah * 0.6), p.clone().addScaledVector(s, ah * 0.6));
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.add(new THREE.LineSegments(geo, lineMat(color)));
  const tag = makeTag(text, '#' + new THREE.Color(color).getHexString(), 0.015);
  tag.position.copy(a).add(b).multiplyScalar(0.5).addScaledVector(s, tagOffset); g.add(tag);
  g.userData.tag = tag;
  return g;
}

// Trajectory trace with a dot every 1 s of sim time.
export class Trace {
  constructor(parent, color = ACCENT, n = 4000) {
    this.n = n; this.k = 0; this.pos = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setDrawRange(0, 0);
    this.line = new THREE.Line(g, lineMat(color, 0.8)); this.line.frustumCulled = false; parent.add(this.line);
    this.dpos = new Float32Array(600 * 3); this.dk = 0;
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(this.dpos, 3)); dg.setDrawRange(0, 0);
    this.dots = new THREE.Points(dg, new THREE.PointsMaterial({ color, size: 5, sizeAttenuation: false })); this.dots.frustumCulled = false; parent.add(this.dots);
    this.lastSec = -1e9; this.minStep = 0.002;
  }
  add(p, t) {
    if (this.k > 0) { const i = (this.k - 1) * 3; if (Math.hypot(p.x - this.pos[i], p.y - this.pos[i + 1], p.z - this.pos[i + 2]) < this.minStep && Math.floor(t) === this.lastSec) return; }
    if (this.k < this.n) { this.pos.set([p.x, p.y, p.z], this.k * 3); this.k++; this.line.geometry.setDrawRange(0, this.k); this.line.geometry.attributes.position.needsUpdate = true; }
    const sec = Math.floor(t);
    if (sec !== this.lastSec && this.dk < 600) { this.lastSec = sec; this.dpos.set([p.x, p.y, p.z], this.dk * 3); this.dk++; this.dots.geometry.setDrawRange(0, this.dk); this.dots.geometry.attributes.position.needsUpdate = true; }
  }
  clear() { this.k = 0; this.dk = 0; this.lastSec = -1e9; this.line.geometry.setDrawRange(0, 0); this.dots.geometry.setDrawRange(0, 0); }
  set visible(v) { this.line.visible = this.dots.visible = v; }
}

// Velocity (or force) arrow with a value tag.
export class VecArrow {
  constructor(parent, color = ACCENT) {
    this.a = new THREE.ArrowHelper(new V3(1, 0, 0), new V3(), 0.1, color, 0.02, 0.012); parent.add(this.a);
    this.tag = makeTag('', '#' + new THREE.Color(color).getHexString(), 0.015); parent.add(this.tag);
  }
  update(origin, vec, len, text, minLen = 0.002) {
    const show = len > minLen; this.a.visible = this.tag.visible = show; if (!show) return;
    const d = vec.clone().normalize(); this.a.position.copy(origin); this.a.setDirection(d);
    const head = Math.min(len * 0.3, Math.max(0.012, len * 0.18)); this.a.setLength(len, head, head * 0.55);
    this.tag.position.copy(origin).addScaledVector(d, len * 1.08 + 0.02); this.tag.set(text);
  }
  set visible(v) { this.a.visible = this.tag.visible = v; }
}

// Angle arc between directions d0 and d1 around centre c, radius r, with a tag.
export class Arc {
  constructor(parent, color = WARM) {
    this.pos = new Float32Array(33 * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.line = new THREE.Line(g, lineMat(color)); this.line.frustumCulled = false; parent.add(this.line);
    this.ref = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]), new THREE.LineDashedMaterial({ color, dashSize: 0.006, gapSize: 0.004, transparent: true, opacity: 0.8 })); parent.add(this.ref);
    this.tag = makeTag('', '#' + new THREE.Color(color).getHexString(), 0.014); parent.add(this.tag);
  }
  update(c, d0, d1, r, text) {
    const a = d0.clone().normalize(), b = d1.clone().normalize(), ang = Math.acos(clamp(a.dot(b), -1, 1));
    const ax = a.clone().cross(b); if (ax.lengthSq() < 1e-10) ax.set(0, 0, 1); ax.normalize();
    for (let i = 0; i <= 32; i++) { const p = a.clone().applyAxisAngle(ax, ang * i / 32).multiplyScalar(r).add(c); this.pos.set([p.x, p.y, p.z], i * 3); }
    this.line.geometry.attributes.position.needsUpdate = true;
    this.ref.geometry.setFromPoints([c, c.clone().addScaledVector(a, r * 1.3)]); this.ref.computeLineDistances();
    this.tag.position.copy(a.clone().applyAxisAngle(ax, ang / 2).multiplyScalar(r * 1.35).add(c)); this.tag.set(text);
  }
  set visible(v) { this.line.visible = this.ref.visible = this.tag.visible = v; }
}

// Measured grid decal: w x d metres, major/minor spacing, numbers along two edges. Lies in the XZ plane.
export function gridDecal({ w, d, major, minor, pxPerM, origin = [0, 0], unit = 'm', scale = 1, labelEvery = 1, color = '#2b3038', alpha = 0.5, bg = null, extra }) {
  const W = Math.round(w * pxPerM), H = Math.round(d * pxPerM);
  const tex = canvasTex(W, H, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
    if (extra) extra(g, W, H);
    g.strokeStyle = color;
    const lines = (step, a, lw) => {
      g.globalAlpha = a; g.lineWidth = lw; g.beginPath();
      for (let x = 0; x <= w + 1e-6; x += step) { const px = Math.round(x * pxPerM) + 0.5; g.moveTo(px, 0); g.lineTo(px, H); }
      for (let y = 0; y <= d + 1e-6; y += step) { const py = Math.round(H - y * pxPerM) + 0.5; g.moveTo(0, py); g.lineTo(W, py); }
      g.stroke();
    };
    if (minor) lines(minor, alpha * 0.35, 1);
    lines(major, alpha, Math.max(1.5, pxPerM * major * 0.012));
    g.globalAlpha = Math.min(1, alpha * 1.6); g.fillStyle = color; g.font = `500 ${Math.round(pxPerM * major * 0.22)}px ${MONO}`;
    g.textBaseline = 'top'; g.textAlign = 'left';
    let i = 0;
    for (let x = 0; x <= w + 1e-6; x += major, i++) if (i % labelEvery === 0) g.fillText(((origin[0] + x) * scale).toFixed(0), Math.round(x * pxPerM) + 4, H - pxPerM * major * 0.3);
    i = 0;
    for (let y = major; y <= d + 1e-6; y += major) if (++i % labelEvery === 0) g.fillText(((origin[1] + y) * scale).toFixed(0) + (y + major > d ? ' ' + unit : ''), 4, Math.round(H - y * pxPerM) + 3);
    g.globalAlpha = 1;
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: tex, transparent: !bg, roughness: 0.9, depthWrite: !!bg, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}

// Vertical scale with ticks and numbers (height ruler drawn as lines).
export function heightScale(h, major, minor, fmtFn, color = INK) {
  const g = new THREE.Group(), P = [];
  P.push(0, 0, 0, 0, h, 0);
  for (let y = 0; y <= h + 1e-6; y += minor) { const L = Math.abs(y / major - Math.round(y / major)) < 1e-6 ? 0.06 : 0.025; P.push(0, y, 0, L * Math.max(1, h / 3), y, 0); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.add(new THREE.LineSegments(geo, lineMat(color, 0.75)));
  for (let y = major; y <= h + 1e-6; y += major) { const t = makeTag(fmtFn(y), '#30353d', 0.013); t.position.set(0.11 * Math.max(1, h / 3), y, 0); g.add(t); }
  return g;
}
