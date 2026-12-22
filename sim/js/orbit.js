// Project 2: air-table orbit demo (PLAN.md 2.3-2.6, 2.13 SIM SPEC). 2D physics on the table plane.
// Table frame: X along 1,200 mm, Y along 800 mm, origin at the corner (metres here). three.js: x = X - 0.6, z = 0.4 - Y, y = up.
import * as THREE from 'three';
import { V3, MAT, G, clamp, DEG, mesh, pla, makeLab, makeLabel, markerTex, canvasTex, Particles, Mission, makeTag, dimLine, Trace, VecArrow, ACCENT, WARM } from './common.js';
import { TimePlot, CustomPlot, COL } from './graphs.js';

export const H = 0.761;                 // sheet top above the floor
let RAMP_X = 0.3;                        // atmosphere ramp width (parameter); buildTable reads it
const FELT_X = 0.04, HIGH_X = 0.9, VIS_TILT = 3 * DEG;
const A_RAMP = G * Math.sin(0.5 * DEG); // 0.086 m/s^2 real pull on the ramp
export const surf = X => (X < RAMP_X ? -(RAMP_X - X) * Math.tan(VIS_TILT) : 0);
export const to3 = (X, Y, z = 0, ramp = true) => new V3(X - 0.6, H + (ramp ? surf(X) : 0) + z, 0.4 - Y);
let F1 = 0.12, NOZ_S = 0.45e-3 / 16e-3; // N per nozzle; fraction of a 16 g cartridge per nozzle-second (35.5 s); set from parameters

// ---------- table (shared with Project 3) ----------
export function buildTable(scene, { ramp = true } = {}) {
  const g = new THREE.Group(); scene.add(g);
  // lab table + board
  const top = mesh(new THREE.BoxGeometry(1.5, 0.03, 1.05), new THREE.MeshStandardMaterial({ color: 0xbfc3c8, roughness: 0.6 })); top.position.y = 0.725; g.add(top);
  for (const [x, z] of [[-0.7, -0.47], [0.7, -0.47], [0.7, 0.47], [-0.7, 0.47]]) { const l = mesh(new THREE.BoxGeometry(0.04, 0.71, 0.04), MAT.dark); l.position.set(x, 0.355, z); g.add(l); }
  for (const [x, z] of [[-0.58, -0.38], [0.58, -0.38], [0, 0.38]]) { const f = mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.012, 12), MAT.steel); f.position.set(x, 0.744, z); g.add(f); }
  // sheet texture: 2 px per mm, 10 cm major grid, 1 cm minor grid, mm numbers on two edges
  const tex = canvasTex(2400, 1600, (c) => {
    c.fillStyle = '#16233f'; c.fillRect(0, 0, 2400, 1600);
    if (ramp) {
      const gr = c.createLinearGradient(0, 0, RAMP_X * 2000, 0); gr.addColorStop(0, 'rgba(178,60,40,0.75)'); gr.addColorStop(1, 'rgba(200,110,40,0.28)');
      c.fillStyle = gr; c.fillRect(0, 0, RAMP_X * 2000, 1600);
    }
    c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 1; c.beginPath();
    for (let x = 0; x <= 1200; x += 10) { c.moveTo(x * 2 + 0.5, 0); c.lineTo(x * 2 + 0.5, 1600); }
    for (let y = 0; y <= 800; y += 10) { c.moveTo(0, y * 2 + 0.5); c.lineTo(2400, y * 2 + 0.5); }
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.32)'; c.lineWidth = 2; c.beginPath();
    for (let x = 0; x <= 1200; x += 100) { c.moveTo(x * 2, 0); c.lineTo(x * 2, 1600); }
    for (let y = 0; y <= 800; y += 100) { c.moveTo(0, y * 2); c.lineTo(2400, y * 2); }
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = '500 22px ui-monospace, Menlo, monospace'; c.textBaseline = 'bottom';
    for (let x = 100; x < 1200; x += 100) c.fillText(String(x), x * 2 + 5, 1596);
    c.textBaseline = 'top';
    for (let y = 100; y < 800; y += 100) c.fillText(String(y), 6, 1600 - y * 2 + 4);
    c.fillText('X mm →', 2270, 1600 - 30 * 2); c.fillText('Y mm ↑', 1210 * 0 + 6, 6);
    if (ramp) {
      c.setLineDash([24, 16]); c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 4; c.beginPath(); c.moveTo(1800, 0); c.lineTo(1800, 1600); c.stroke(); c.setLineDash([]);
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.font = '700 150px -apple-system, Helvetica, Arial'; c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText('ORBIT', 1500, 800);
    }
  });
  const acrylic = o => new THREE.MeshPhysicalMaterial(Object.assign({ map: tex, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }, o));
  const orbitT = tex.clone(); orbitT.offset.x = RAMP_X / 1.2; orbitT.repeat.x = 1 - RAMP_X / 1.2; orbitT.needsUpdate = true;
  const rampT = tex.clone(); rampT.repeat.x = RAMP_X / 1.2; rampT.needsUpdate = true;
  // [hinge x (three), plane centre in the hinge frame, width, texture, tilt]
  const parts = ramp ? [[RAMP_X - 0.6, (1.2 - RAMP_X) / 2, 1.2 - RAMP_X, orbitT, 0], [RAMP_X - 0.6, -RAMP_X / 2, RAMP_X, rampT, VIS_TILT]] : [[-0.6, 0.6, 1.2, tex, 0]];
  const bm = pla(0x9aa0a8, 0.015);
  for (const [hx, cx, w, t, tilt] of parts) {
    const p = new THREE.Group(); p.position.set(hx, H, 0); p.rotation.z = tilt; g.add(p);
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.8), acrylic({ map: t })); pl.rotation.x = -Math.PI / 2; pl.position.x = cx; pl.receiveShadow = true; p.add(pl);
    const bd = mesh(new THREE.BoxGeometry(w + (tilt ? 0 : 0.04), 0.018, 0.84), new THREE.MeshStandardMaterial({ color: 0xa88f70, roughness: 0.85 })); bd.position.set(cx + (tilt ? 0 : 0.02), -0.012, 0); p.add(bd);
    const ed = mesh(new THREE.BoxGeometry(w, 0.003, 0.8), new THREE.MeshPhysicalMaterial({ color: 0x0e1a30, roughness: 0.1, transparent: true, opacity: 0.85 }), false); ed.position.set(cx, -0.0016, 0); p.add(ed);
    for (const zz of [-0.4075, 0.4075]) { const b = mesh(new THREE.BoxGeometry(w, 0.015, 0.015), bm); b.position.set(cx, 0.0075, zz); p.add(b); }
    if (!tilt) { const b = mesh(new THREE.BoxGeometry(0.015, 0.015, 0.83), bm); b.position.set(cx + w / 2 + 0.0075, 0.0075, 0); p.add(b); }
    if (tilt) {
      const felt = mesh(new THREE.BoxGeometry(FELT_X, 0.002, 0.8), new THREE.MeshStandardMaterial({ map: canvasTex(64, 256, (c) => { c.fillStyle = '#8e2a22'; c.fillRect(0, 0, 64, 256); for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.2})`; c.fillRect(Math.random() * 64, Math.random() * 256, 1, 1); } }), roughness: 1 }), false);
      felt.position.set(-w + FELT_X / 2, 0.001, 0); p.add(felt);
    }
  }
  // overhead camera on a boom
  const pole = mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 10), MAT.steel); pole.position.set(0, H + 0.675 - 0.02, -0.5); g.add(pole);
  const boom = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 10), MAT.steel); boom.rotation.x = Math.PI / 2; boom.position.set(0, H + 1.33, -0.25); g.add(boom);
  const cam = mesh(new THREE.BoxGeometry(0.06, 0.04, 0.04), MAT.black); cam.position.set(0, H + 1.3, 0); g.add(cam);
  const lens = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.01, 16), MAT.dark); lens.position.set(0, H + 1.275, 0); g.add(lens);
  const cl = makeLabel('Overhead webcam, 1.3 m'); cl.position.set(0.04, H + 1.32, 0); g.add(cl);
  // dimensions
  g.add(dimLine(to3(0, -0.06, 0, false), to3(1.2, -0.06, 0, false), '1200 mm', new V3(0, 0, -1), { tagOffset: -0.03 }));
  g.add(dimLine(to3(1.26, 0, 0, false), to3(1.26, 0.8, 0, false), '800 mm', new V3(1, 0, 0), { tagOffset: 0.06 }));
  if (ramp) g.add(dimLine(to3(0, 0.85, 0.005), to3(RAMP_X, 0.85, 0.005, false), `ramp ${Math.round(RAMP_X * 1000)} mm`, new V3(0, 0, -1), { tagOffset: -0.03 }));
  return { group: g, camPos: new V3(0, H + 1.28, 0) };
}

// ---------- pucks ----------
function airGlow(r) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.8, r * 1.08, 40), new THREE.MeshBasicMaterial({ color: 0xbfd6ff, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.0006; return m;
}
const NOZZLES = []; // [lx, ly, dirx, diry] local frame, front = +x. 0-7: two per side at ±60 mm; 8-11: one centred per side.
for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const o of [0.06, -0.06]) NOZZLES.push(sx ? [sx * 0.095, o, sx, 0] : [o, sy * 0.095, 0, sy]);
for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) NOZZLES.push([sx * 0.095, sy * 0.095, sx, sy]);
// 8: all paired; 6: pairs on the ±X faces (push axis, spin) + one centred on ±Y; 4: one centred per side (no spin control)
const NOZ_SETS = { 8: [0, 1, 2, 3, 4, 5, 6, 7], 6: [0, 1, 2, 3, 10, 11], 4: [8, 9, 10, 11] };

function buildTug() {
  const g = new THREE.Group(); g.name = 'Tug';
  const base = mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.02, 48), pla(0x3b3e44, 0.02)); base.position.y = 0.0103; g.add(base);
  const d1 = mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.003, 48), pla(0xecebe6, 0.003)); d1.position.y = 0.0215; g.add(d1);
  const d2 = d1.clone(); d2.position.y = 0.0615; g.add(d2);
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, s = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 8), MAT.steel); s.position.set(Math.cos(a) * 0.078, 0.076, Math.sin(a) * 0.078); g.add(s); }
  const jets = [], nozM = [];
  NOZZLES.forEach(([lx, ly, dx, dy], i) => {
    const a = Math.atan2(dy, dx), r3 = new V3(lx, 0.045, -ly);
    const v = mesh(new THREE.BoxGeometry(0.018, 0.022, 0.018), MAT.black); v.position.set(lx * 0.62, 0.034, -ly * 0.62); g.add(v);
    const n = mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.01, 10), MAT.brass); n.position.copy(r3); n.rotation.set(0, a, -Math.PI / 2, 'YXZ'); g.add(n); nozM.push([v, n]);
    const jg = new THREE.ConeGeometry(0.008, 0.04, 12, 1, true); jg.rotateZ(Math.PI / 2); jg.translate(0.025, 0, 0);
    const j = new THREE.Mesh(jg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    j.position.copy(r3); j.rotation.y = a; j.visible = false; g.add(j); jets.push(j);
  });
  const tank = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.09, 20), MAT.steel); tank.rotation.z = Math.PI / 2; tank.position.set(-0.02, 0.075, 0.035); g.add(tank);
  const reg = mesh(new THREE.BoxGeometry(0.03, 0.026, 0.026), MAT.black); reg.position.set(0.04, 0.076, 0.035); g.add(reg);
  const gauge = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.004, 20), new THREE.MeshStandardMaterial({ map: canvasTex(64, 64, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 31, 0, 6.3); c.fill(); c.fillStyle = '#111'; c.font = '700 15px Arial'; c.textAlign = 'center'; c.fillText('1.0', 32, 30); c.font = '10px Arial'; c.fillText('bar', 32, 44); }) }));
  gauge.position.set(0.04, 0.091, 0.035); g.add(gauge);
  const bat = mesh(new THREE.BoxGeometry(0.06, 0.018, 0.03), new THREE.MeshStandardMaterial({ color: 0x2b4fa8, roughness: 0.6 })); bat.position.set(-0.01, 0.072, -0.04); g.add(bat);
  const esp = mesh(new THREE.BoxGeometry(0.05, 0.004, 0.026), MAT.green); esp.position.set(-0.04, 0.066, 0.0); g.add(esp);
  const topP = mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.01, 48), pla(0xecebe6, 0.01)); topP.position.y = 0.135; g.add(topP);
  const stripe = mesh(new THREE.CylinderGeometry(0.0955, 0.0955, 0.004, 48, 1, true), MAT.accent); stripe.position.y = 0.135; g.add(stripe);
  const mk = mesh(new THREE.PlaneGeometry(0.06, 0.06), new THREE.MeshStandardMaterial({ map: markerTex(0), roughness: 0.6 })); mk.rotation.x = -Math.PI / 2; mk.position.y = 0.1405; g.add(mk);
  for (const s of [1, -1]) { const b = mesh(new THREE.BoxGeometry(0.012, 0.04, 0.088), MAT.yellow); b.position.set(0.106, 0.04, -s * 0.038); b.rotation.y = s * 25 * DEG; g.add(b); }
  const ltube = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.11, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xd8dadd, roughness: 0.6, side: THREE.DoubleSide })); ltube.rotation.z = Math.PI / 2; ltube.position.set(0.085, 0.09, 0); g.add(ltube);
  const ball = buildBall(); ball.position.set(0.12, 0.09, 0); g.add(ball);
  g.add(airGlow(0.095));
  g.userData = { jets, ball, nozM };
  return g;
}
function buildBall() {
  const t = canvasTex(64, 32, (c) => { c.fillStyle = '#151618'; c.fillRect(0, 0, 64, 32); c.fillStyle = '#e8c12a'; c.beginPath(); c.arc(16, 16, 4, 0, 6.3); c.fill(); });
  return mesh(new THREE.SphereGeometry(0.02, 20, 14), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }));
}
function hoverDisc(g) {
  const d = mesh(new THREE.CylinderGeometry(0.088, 0.09, 0.065, 40), new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.6 })); d.position.y = 0.0328; g.add(d);
  const rim = mesh(new THREE.TorusGeometry(0.089, 0.007, 10, 40), new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.95 })); rim.rotation.x = Math.PI / 2; rim.position.y = 0.012; g.add(rim);
  g.add(airGlow(0.09));
}
function buildEnemy() {
  const g = new THREE.Group(); g.name = 'EnemySat'; hoverDisc(g);
  const body = mesh(new THREE.BoxGeometry(0.1, 0.08, 0.1), pla(0xb9372c, 0.08)); body.position.y = 0.105; g.add(body);
  const wt = canvasTex(180, 70, (c) => { c.fillStyle = '#1d2c56'; c.fillRect(0, 0, 180, 70); c.strokeStyle = '#8fa0c8'; c.lineWidth = 1; for (let x = 0; x <= 180; x += 15) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 70); c.stroke(); } for (let y = 0; y <= 70; y += 14) { c.beginPath(); c.moveTo(0, y); c.lineTo(180, y); c.stroke(); } });
  for (const s of [1, -1]) { const w = mesh(new THREE.BoxGeometry(0.07, 0.003, 0.18), new THREE.MeshStandardMaterial({ map: wt, roughness: 0.4, metalness: 0.2 })); w.position.set(0, 0.11, s * 0.14); g.add(w); }
  const mk = mesh(new THREE.PlaneGeometry(0.06, 0.06), new THREE.MeshStandardMaterial({ map: markerTex(1) })); mk.rotation.x = -Math.PI / 2; mk.position.y = 0.1455; g.add(mk);
  return g;
}
function buildDebris() {
  const g = new THREE.Group(); g.name = 'Debris'; hoverDisc(g);
  const geo = new THREE.CylinderGeometry(0.045, 0.045, 0.15, 14, 6, true), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + (Math.sin(i * 12.9898) * 43758.5 % 1) * 0.18; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); if (Math.abs(y) > 0.07) p.setY(i, y + (Math.sin(i * 7.1) * 0.012)); }
  geo.computeVertexNormals();
  const sc = canvasTex(128, 64, (c) => { const gr = c.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, '#2a2725'); gr.addColorStop(0.5, '#8c8f93'); gr.addColorStop(1, '#3a3532'); c.fillStyle = gr; c.fillRect(0, 0, 128, 64); for (let i = 0; i < 200; i++) { c.fillStyle = `rgba(20,15,10,${Math.random() * 0.4})`; c.fillRect(Math.random() * 128, Math.random() * 64, 3, 2); } });
  const cyl = mesh(geo, new THREE.MeshStandardMaterial({ map: sc, roughness: 0.7, metalness: 0.5, side: THREE.DoubleSide })); cyl.rotation.z = Math.PI / 2; cyl.position.y = 0.11; g.add(cyl);
  const mk = mesh(new THREE.PlaneGeometry(0.05, 0.05), new THREE.MeshStandardMaterial({ map: markerTex(2) })); mk.rotation.x = -Math.PI / 2; mk.position.y = 0.159; g.add(mk);
  return g;
}

// ---------- parameters ----------
const ORBIT_PLAN = { press: 1.0, dia: 1.0, noz: 8, tug: 1.04, enemy: 0.30, debris: 0.20, cap: 16, ballM: 24, ballV: 3, ramp: 300, fric: 0.012 };
const CART_FULL = { 12: 42, 16: 56, 25: 85, 74: 230 };   // g, cartridge + gas (16 g from PLAN 2.5; others est.)
// Choked flow through the nozzle: mass flow and thrust ∝ absolute supply pressure x hole area (est.), anchored at 1.0 bar gauge, Ø1.0 mm = 0.12 N, 0.45 g/s (PLAN 2.4).
function orbitDesign(P) {
  const k = (P.press + 1) / 2 * P.dia * P.dia, F1 = 0.12 * k, flow = 0.45 * k;
  const mTug = P.tug + (CART_FULL[P.cap] - 56) / 1000, sideF = (P.noz === 4 ? 1 : 2) * F1;
  const J = P.ballM / 1000 * P.ballV;
  return { F1, flow, cap: P.cap, mTug, sideF, acc: sideF / mTug, margin: sideF / (mTug * A_RAMP), ns: P.cap / flow, J, E: 0.5 * P.ballM / 1000 * P.ballV ** 2,
    dvE: 1.35 * J / (P.enemy + P.ballM / 1000), dvD: 1.35 * J / (P.debris + P.ballM / 1000), recoil: J / mTug, counter: J / sideF, glide: P.fric > 0 ? 0.25 / P.fric : Infinity };
}

// ---------- scene ----------
export function createOrbitScene() {
  const scene = new THREE.Scene();
  makeLab(scene, { center: new V3(0, H, 0), size: 0.9 });
  let T = buildTable(scene, { ramp: true }), tableRamp = RAMP_X;
  const labs = [['ORBIT', 0.62, 0.74], ['VERY LOW ORBIT: drag pulls you down', 0.03, 0.6], ['ATMOSPHERE: no way back', 0.0, 0.32], ['HIGH ORBIT', HIGH_X, 0.78], ['Slope 0.5°, drawn 6x steeper', 0.03, 0.08]];
  for (const [t, X, Yy] of labs) { const l = makeLabel(t); l.position.copy(to3(X, Yy, 0.05)); scene.add(l); }

  const mk = (kind, m, r, grp, id) => { scene.add(grp); return { kind, m, r, I: 0.5 * m * r * r, g: grp, id, X: 0, Y: 0, vx: 0, vy: 0, th: 0, w: 0, stuck: false }; };
  const tug = mk('OURS', 1.04, 0.095, buildTug(), 0);
  const enemy = mk('ENEMY', 0.30, 0.09, buildEnemy(), 1); enemy.rBall = 0.05;
  const debris = mk('DEBRIS', 0.20, 0.09, buildDebris(), 2); debris.rBall = 0.07;
  const pucks = [tug, enemy, debris];
  const ball = { m: 0.024, r: 0.02, X: 0, Y: 0, vx: 0, vy: 0, z: 0.09, vz: 0, active: false, hit: false, g: buildBall() }; scene.add(ball.g);
  for (const p of pucks) { const d = dimLine(new V3(-p.r, 0.002, 0.12), new V3(p.r, 0.002, 0.12), 'Ø' + Math.round(p.r * 2000), new V3(0, 0, 1), { tagOffset: 0.018 }); p.dim = d; scene.add(d); }

  // overlays: detection boxes, planned path, traces, velocity arrows, distance readout, camera cone
  const det = pucks.map((p, i) => {
    const s = 0.125, pts = [[-s, -s], [s, -s], [s, s], [-s, s], [-s, -s]].map(([a, b]) => new V3(a, 0, b));
    const box = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: i ? 0xc23b2a : ACCENT }));
    const tag = makeTag(`${p.kind} · ID ${p.id} · ${p.m.toFixed(2)} kg`, i ? '#9b2f23' : '#1F3BD6', 0.014);
    scene.add(box, tag); return { box, tag };
  });
  const pathLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3(), new V3()]), new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 0.015, gapSize: 0.01 }));
  scene.add(pathLine);
  const traces = pucks.map((p, i) => new Trace(scene, [ACCENT, 0xc23b2a, 0x6b7280][i], 6000));
  for (const t of traces) t.minStep = 0.003;
  const arrows = pucks.map((p, i) => new VecArrow(scene, i ? WARM : ACCENT));
  const distLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]), new THREE.LineDashedMaterial({ color: 0x30353d, dashSize: 0.01, gapSize: 0.006 }));
  const distTag = makeTag('', '#30353d', 0.015); scene.add(distLine, distTag);
  const coneG = new THREE.ConeGeometry(0.5, 1.28, 4, 1, true); coneG.rotateY(Math.PI / 4); coneG.translate(0, -0.64, 0);
  const cone = new THREE.Mesh(coneG, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  cone.position.copy(T.camPos); scene.add(cone);
  const puffs = new Particles(scene, { count: 600, life: 0.45, size0: 0.012, size1: 0.05, c0: 0xffffff, c1: 0xe6ecf5, alpha: 0.5, drag: 4, ground: null });
  const ballTrail = new Trace(scene, WARM, 800); ballTrail.minStep = 0.002;

  const M = new Mission();
  const opt = { ctrl: 'auto', attack: 'push', target: 'debris', meas: true };
  const params = { values: Object.assign({}, ORBIT_PLAN), defaults: Object.assign({}, ORBIT_PLAN), defs: [
    { k: 'press', label: 'Tank pressure (regulator)', min: 0.3, max: 2.0, step: 0.1, unit: 'bar' },
    { k: 'dia', label: 'Nozzle hole', min: 0.6, max: 1.4, step: 0.1, unit: 'mm' },
    { k: 'noz', label: 'Nozzle count', choices: [[4, '4 (one per side)'], [6, '6'], [8, '8 (PLAN)']] },
    { k: 'tug', label: 'Tug mass (16 g cartridge)', min: 0.7, max: 1.6, step: 0.02, unit: 'kg' },
    { k: 'enemy', label: 'Enemy satellite mass', min: 0.1, max: 0.8, step: 0.02, unit: 'kg' },
    { k: 'debris', label: 'Debris mass', min: 0.05, max: 0.6, step: 0.01, unit: 'kg' },
    { k: 'cap', label: 'Gas capacity (CO2)', choices: [[12, '12 g cartridge'], [16, '16 g (PLAN)'], [25, '25 g cartridge'], [74, '74 g (upgrade)']] },
    { k: 'ballM', label: 'Projectile mass', min: 5, max: 60, step: 1, unit: 'g' },
    { k: 'ballV', label: 'Projectile speed', min: 1, max: 6, step: 0.1, unit: 'm/s' },
    { k: 'ramp', label: 'Atmosphere zone width', min: 150, max: 450, step: 10, unit: 'mm' },
    { k: 'fric', label: 'Air-film friction', min: 0, max: 0.3, step: 0.002, unit: '1/s', dp: 3 },
  ] };
  params.derived = () => {
    const P = params.values, d = orbitDesign(P), rows = [], warn = [];
    rows.push(['Thrust per nozzle', d.F1.toFixed(3), 'N', true]);
    rows.push(['Push force (one face)', d.sideF.toFixed(3), 'N', true]);
    rows.push(['Tug mass with cartridge', d.mTug.toFixed(2), 'kg', true]);
    rows.push(['Tug acceleration', (d.acc * 1000).toFixed(0), 'mm/s²', true]);
    rows.push(['Climb margin on the ramp', d.margin.toFixed(1) + ' ×', '', true, d.margin < 1.5]);
    rows.push(['Gas: nozzle-seconds', d.ns.toFixed(0), 's', true, d.ns < 22]);
    rows.push(['Missions per cartridge (22 s each)', (d.ns / 22).toFixed(1), '', true]);
    rows.push(['Projectile momentum / energy', `${d.J.toFixed(3)} kg·m/s / ${d.E.toFixed(2)}`, 'J']);
    rows.push(['Δv enemy / debris (e = 0.35)', `${d.dvE.toFixed(2)} / ${d.dvD.toFixed(2)}`, 'm/s', true]);
    rows.push(['Recoil Δv / counter-burn', `${(d.recoil * 1000).toFixed(0)} mm/s / ${d.counter.toFixed(2)}`, 's']);
    rows.push(['Coast distance from 250 mm/s', isFinite(d.glide) ? d.glide.toFixed(1) : '∞', 'm', true, d.glide < 1.2]);
    if (P.press > 1.5) warn.push(`${P.press.toFixed(1)} bar is above the 1.5 bar limit for the valves and tubing (PLAN 2.11).`);
    if (d.margin < 1.5) warn.push(`Climb margin only ${d.margin.toFixed(1)} ×: the tug may not get back out of very low orbit.`);
    if (P.noz === 4) warn.push('4 nozzles: no spin control. The heading drifts after every contact.');
    if (d.ns < 22) warn.push(`Gas for only ${d.ns.toFixed(0)} nozzle-seconds: one mission needs about 22 (PLAN 2.4). Expect OUT OF GAS.`);
    if (d.E > 0.5) warn.push(`Projectile energy ${d.E.toFixed(2)} J: above 0.5 J is not a safe classroom shot.`);
    if (d.mTug > 1.4) warn.push(`Tug ${d.mTug.toFixed(2)} kg: heavier than the lift fan was sized for (≈ 1.4 kg, PLAN 2.10).`);
    if (d.glide < 1.2) warn.push('Too much friction: a pushed target stops before it reaches the atmosphere.');
    return { rows, warn, note: 'Choked nozzle: thrust and gas flow ∝ absolute pressure × hole area (est.). Anchor 1.0 bar, Ø1.0 mm = 0.12 N, 0.45 g/s (PLAN 2.4). Applies on Reset / next Start.' };
  };
  const keys = new Set(), panelKeys = new Set();
  let nozOn = new Array(12).fill(false), nozHold = new Array(12).fill(0), gasUsed = 0, counterT = 0, slowT = 0, graphs = null, sampT = 0;
  let pHist = { ball: 0, target: 0, tug: 0, before: 0 }, recX = HIGH_X, recY = 0.4, fired = false, doneT = -1, minEdge = 9, active = NOZ_SETS[8], FP = 0.24, TP = 0.0144, sideF = 0.24, NW = [];
  const recArrow = new VecArrow(scene, 0x2f7d3e);
  const tgt = () => (opt.target === 'enemy' ? enemy : debris);

  function applyParams() {
    const P = params.values, d = orbitDesign(P);
    if (P.ramp / 1000 !== tableRamp) {          // rebuild the table for a new atmosphere width
      RAMP_X = P.ramp / 1000; tableRamp = RAMP_X;
      scene.remove(T.group); T.group.traverse(o => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach(m => { m.map?.dispose(); m.dispose(); }); });
      T = buildTable(scene, { ramp: true });
    }
    F1 = d.F1; NOZ_S = d.flow / d.cap; FP = 2 * F1; TP = 2 * F1 * 0.06;
    active = NOZ_SETS[P.noz]; sideF = d.sideF;
    NW = NOZZLES.map(([lx, ly, dx, dy]) => { const fx = -dx * F1, fy = -dy * F1; return [fx / FP, fy / FP, (lx * fy - ly * fx) / TP]; });
    tug.g.userData.nozM.forEach((m, i) => { m[0].visible = m[1].visible = active.includes(i); });
    tug.m = d.mTug; tug.I = 0.5 * tug.m * tug.r * tug.r;
    enemy.m = P.enemy; enemy.I = 0.5 * enemy.m * enemy.r ** 2; debris.m = P.debris; debris.I = 0.5 * debris.m * debris.r ** 2;
    ball.m = P.ballM / 1000; ball.speed = P.ballV;
    pucks.forEach((p, i) => det[i].tag.set(`${p.kind} · ID ${p.id} · ${p.m.toFixed(2)} kg`));
  }
  function reset() {
    applyParams();
    Object.assign(M, new Mission());
    Object.assign(tug, { X: 0.9, Y: 0.4, vx: 0, vy: 0, th: Math.PI, w: 0, stuck: false });
    Object.assign(enemy, { X: 0.6, Y: 0.55, vx: 0, vy: 0, th: 0, w: 0, stuck: false });
    Object.assign(debris, { X: 0.65, Y: 0.2, vx: 0, vy: 0, th: 0.4, w: 20 * DEG, stuck: false });
    Object.assign(ball, { active: false, hit: false, vx: 0, vy: 0, z: 0.09, vz: 0 });
    tug.g.userData.ball.visible = true; ball.g.visible = false;
    nozOn.fill(false); nozHold.fill(0); gasUsed = 0; counterT = 0; slowT = 0; fired = false; doneT = -1; minEdge = 9;
    pHist = { ball: 0, target: 0, tug: 0, before: 0, after: 0 };
    puffs.clear(); traces.forEach(t => t.clear()); ballTrail.clear(); sampT = 0;
    if (graphs) graphs.forEach(g => g.clear && g.clear());
    M.label = opt.ctrl === 'manual' ? 'Manual: press Start, then WASD move, Q/E turn, F fire' : `Auto ${opt.attack.toUpperCase()} on the ${opt.target.toUpperCase()}: press Start`;
    sync();
  }

  // --- thruster allocation: desired local wrench (fx, fy in N, tau in N·m) -> nozzles on ---
  function allocate(fx, fy, tau) {
    const w = [clamp(fx / FP, -1, 1), clamp(fy / FP, -1, 1), clamp(tau / TP, -1, 1)], n = Math.hypot(...w);
    return NW.map((c, i) => active.includes(i) && n > 0.15 && (c[0] * w[0] + c[1] * w[1] + c[2] * w[2]) / n > 0.34);
  }
  const cnt = { edges: 0, shots: 0, hits: 0 };   // running counters for the sound
  function setNozzles(want, dt) {
    for (let i = 0; i < 12; i++) { // valves stay in a state for at least 40 ms
      nozHold[i] -= dt;
      if (nozHold[i] <= 0 && want[i] !== nozOn[i]) { nozOn[i] = want[i]; nozHold[i] = 0.04; if (want[i]) cnt.edges++; }
    }
    if (gasUsed >= 1 / NOZ_S) nozOn.fill(false);
  }
  const toLocal = (ax, ay, th) => [Math.cos(th) * ax + Math.sin(th) * ay, -Math.sin(th) * ax + Math.cos(th) * ay];
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  // velocity-limited position + heading controller with a deadband (saves gas)
  function control(tx, ty, th, vmax, o = {}) {
    let vdx = (tx - tug.X) * (o.kp ?? 1.2), vdy = (ty - tug.Y) * (o.kp ?? 1.2);
    const vm = Math.hypot(vdx, vdy); if (vm > vmax) { vdx *= vmax / vm; vdy *= vmax / vm; }
    if (o.vx !== undefined) vdx = o.vx; if (o.vy !== undefined) vdy = o.vy;
    let ax = (vdx - tug.vx) * 2.5, ay = (vdy - tug.vy) * 2.5;
    if (tug.X < RAMP_X) ax += A_RAMP;
    const [lx, ly] = toLocal(ax, ay, tug.th), db = o.db ?? 0.035;
    const fx = Math.abs(lx) > db ? lx * tug.m : 0, fy = Math.abs(ly) > db ? ly * tug.m : 0;
    const e = wrap(th - tug.th), tauCmd = (e * 6 - tug.w * 4) * tug.I;
    return allocate(fx, fy, Math.abs(e) > 2 * DEG || Math.abs(tug.w) > 0.05 ? tauCmd : 0);
  }
  const settled = (x, y, th, tol = 0.008) => Math.hypot(tug.X - x, tug.Y - y) < tol && Math.hypot(tug.vx, tug.vy) < 0.008 && Math.abs(wrap(th - tug.th)) < 3 * DEG && Math.abs(tug.w) < 0.05;

  function autoLogic(dt) {
    const t = tgt(), ph = M.phase, rr = t.r + tug.r;
    let want = new Array(8).fill(false);
    if (ph === 'DETECT') { if (M.phaseT > 2) M.setPhase('PLAN', opt.attack === 'push' ? `Plan: get behind the ${t.kind.toLowerCase()} on the line to the atmosphere` : `Plan: aim from 300 mm, fire one squash ball`); }
    else if (ph === 'PLAN') { if (M.phaseT > 1.5) M.setPhase(opt.attack === 'push' ? 'APPROACH' : 'AIM', opt.attack === 'push' ? `Approach: ${F1.toFixed(2)} N per nozzle` : 'Aim'); }
    else if (ph === 'APPROACH') {
      const sx = t.X + rr + 0.05, sy = t.Y; want = control(sx, sy, Math.PI, 0.12);
      if (settled(sx, sy, Math.PI)) M.setPhase('CLOSE IN', 'Closing at under 50 mm/s');
    } else if (ph === 'CLOSE IN') {
      want = control(t.X + rr - 0.02, t.Y, Math.PI, 0.04);
      if (Math.hypot(tug.X - t.X, tug.Y - t.Y) <= rr + 0.003) M.setPhase('PUSH', `Push: ${sideF.toFixed(2)} N on ${(tug.m + t.m).toFixed(2)} kg`);
    } else if (ph === 'PUSH') {
      const [, ly] = toLocal(0, (t.Y - tug.Y) * 2 - tug.vy * 2, tug.th);
      want = allocate(FP, Math.abs(ly) > 0.03 ? ly * tug.m : 0, 0);
      // let go early enough that the counter-burn stops the tug before the atmosphere (stopping distance + 40 mm margin)
      const stopD = tug.vx * tug.vx / (2 * 0.8 * sideF / tug.m);
      if (t.vx <= -0.25 || t.X < RAMP_X + 0.12 || tug.X - tug.r - stopD - 0.04 <= RAMP_X) startRecover(`Release at ${(-t.vx * 1000).toFixed(0)} mm/s. RECOVER: counter-burn, then climb back to high orbit`);
    } else if (ph === 'RECOVER') {
      want = control(recX, recY, Math.PI, 0.15);
      if (settled(recX, recY, Math.PI, 0.012)) M.setPhase('HOLD', 'Holding station on the high-orbit line');
    } else if (ph === 'HOLD') {
      want = control(recX, recY, Math.PI, 0.05, { db: 0.05, kp: 0.8 });
      const name = t.kind[0] + t.kind.slice(1).toLowerCase();
      if (t.stuck) M.setPhase('DONE', `${name} de-orbited. Tug holding high orbit at x = ${(tug.X * 1000).toFixed(0)} mm`);
      else if (M.phaseT > 6 && Math.hypot(t.vx, t.vy) < 0.004 && t.X > RAMP_X) M.setPhase('DONE', `${name} stopped short of the atmosphere: more push (or less friction) needed`);
      else if (M.phaseT > 40) M.setPhase('DONE', `${name} still drifting after 40 s`);
    } else if (ph === 'AIM') {
      const ax = t.X + 0.30, ay = t.Y; want = control(ax, ay, Math.PI, 0.12);
      if (settled(ax, ay, Math.PI, 0.006)) { fire(); M.setPhase('FIRE', `Recoil: ${(ball.m * ball.speed).toFixed(3)} kg·m/s. Counter-burn ${counterT.toFixed(2)} s`); }
    } else if (ph === 'FIRE') {
      if (counterT <= 0) want = control(tug.X, tug.Y, Math.PI, 0.02, { db: 0.06, kp: 0.5 });
      if (counterT <= 0 && M.phaseT > 0.6) startRecover('RECOVER: recoil cancelled, back to the high-orbit line');
    } else if (ph === 'DONE') {
      want = control(tug.X, tug.Y, Math.PI, 0.02, { db: 0.08, kp: 0.5 });
      if (M.phaseT > 3) M.running = false;
    }
    return want;
  }
  function startRecover(text) {
    recX = Math.max(HIGH_X, Math.min(tug.X, 1.2 - tug.r - 0.02)); recY = clamp(tug.Y, 0.15, 0.65);
    M.setPhase('RECOVER', text); markAll('recover');
  }
  function manualLogic() {
    const k = c => keys.has(c) || panelKeys.has(c);
    const fxw = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0), fyw = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0), rot = (k('KeyQ') ? 1 : 0) - (k('KeyE') ? 1 : 0);
    const [lx, ly] = toLocal(fxw, fyw, tug.th);
    return allocate(lx * FP, ly * FP, rot * TP);
  }
  function fire() {
    if (fired) return; fired = true; cnt.shots++;
    const c = Math.cos(tug.th), s = Math.sin(tug.th), J = ball.m * ball.speed;
    Object.assign(ball, { active: true, hit: false, X: tug.X + c * 0.15, Y: tug.Y + s * 0.15, vx: tug.vx + c * ball.speed, vy: tug.vy + s * ball.speed, z: 0.09, vz: 0 });
    tug.vx -= c * J / tug.m; tug.vy -= s * J / tug.m;   // recoil: same 0.072 kg·m/s backwards
    tug.g.userData.ball.visible = false; ball.g.visible = true;
    counterT = J / sideF; slowT = 0.35; pHist.before = J;
    markAll('fire');
  }

  function physics(dt) {
    // thrust on the tug
    let fx = 0, fy = 0, tau = 0;
    NOZZLES.forEach(([lx, ly, dx, dy], i) => { if (!nozOn[i]) return; const ffx = -dx * F1, ffy = -dy * F1; fx += ffx; fy += ffy; tau += lx * ffy - ly * ffx; gasUsed += dt; });
    const c = Math.cos(tug.th), s = Math.sin(tug.th);
    tug.vx += (c * fx - s * fy) / tug.m * dt; tug.vy += (s * fx + c * fy) / tug.m * dt; tug.w += tau / tug.I * dt;
    for (const p of pucks) {
      if (p.X < RAMP_X) p.vx -= A_RAMP * dt;
      const damp = Math.exp(-params.values.fric * dt); p.vx *= damp; p.vy *= damp; p.w *= Math.exp(-0.03 * dt);
      if (p.X - p.r < FELT_X) { p.stuck = true; }
      if (p.stuck) { const k = Math.exp(-10 * dt); p.vx *= k; p.vy *= k; p.w *= k; }
      p.X += p.vx * dt; p.Y += p.vy * dt; p.th += p.w * dt;
      if (p.X > 1.2 - p.r) { p.X = 1.2 - p.r; p.vx = -Math.abs(p.vx) * 0.5; }
      if (p.Y < p.r) { p.Y = p.r; p.vy = Math.abs(p.vy) * 0.5; }
      if (p.Y > 0.8 - p.r) { p.Y = 0.8 - p.r; p.vy = -Math.abs(p.vy) * 0.5; }
      if (p.X < p.r) { p.X = p.r; p.vx = 0; }
    }
    // puck-puck contacts (foam, e = 0.15)
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) collide(pucks[i], pucks[j], pucks[i].r + pucks[j].r, 0.15);
    if (ball.active) {
      const sp = Math.hypot(ball.vx, ball.vy);
      if (ball.hit || ball.z <= 0.021) { const dec = Math.min(sp, 0.25 * dt); if (sp > 0) { ball.vx -= ball.vx / sp * dec; ball.vy -= ball.vy / sp * dec; } }
      if (ball.hit) { ball.vz -= G * dt; ball.z += ball.vz * dt; if (ball.z < 0.02) { ball.z = 0.02; ball.vz = Math.abs(ball.vz) * 0.3; } }
      if (ball.X < RAMP_X) ball.vx -= A_RAMP * dt;
      ball.X += ball.vx * dt; ball.Y += ball.vy * dt;
      if (ball.X > 1.2 - 0.02 || ball.X < 0.02) ball.vx *= -0.4; if (ball.Y < 0.02 || ball.Y > 0.78) ball.vy *= -0.4;
      ball.X = clamp(ball.X, 0.02, 1.18); ball.Y = clamp(ball.Y, 0.02, 0.78);
      for (const p of pucks) {
        const rr = (!ball.hit && p !== tug ? p.rBall : p.r) + ball.r;
        const before = p.m * Math.hypot(p.vx, p.vy);
        if (collide(p, ball, rr, 0.35) && p !== tug && !ball.hit) {
          ball.hit = true; cnt.hits++; ball.vz = 0.4; slowT = Math.max(slowT, 0.2);
          const dv = Math.hypot(p.vx, p.vy);
          pHist.after = p.m * dv;
          M.label = `Momentum: ${(ball.m * 1000).toFixed(0)} g × ${ball.speed} m/s → ${p.m.toFixed(2)} kg target gains ${dv.toFixed(2)} m/s`;
          markAll('hit');
        }
      }
    }
  }
  // circle contact with positional correction and restitution; returns true if an impulse was applied
  function collide(a, b, rr, e) {
    const dx = b.X - a.X, dy = b.Y - a.Y, d = Math.hypot(dx, dy);
    if (d >= rr || d === 0) return false;
    const nx = dx / d, ny = dy / d, ia = a.stuck ? 0 : 1 / a.m, ib = b.stuck ? 0 : 1 / b.m;
    if (ia + ib === 0) return false;
    const pen = rr - d; a.X -= nx * pen * ia / (ia + ib); a.Y -= ny * pen * ia / (ia + ib); b.X += nx * pen * ib / (ia + ib); b.Y += ny * pen * ib / (ia + ib);
    const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (vn >= 0) return false;
    const j = -(1 + e) * vn / (ia + ib);
    a.vx -= j * nx * ia; a.vy -= j * ny * ia; b.vx += j * nx * ib; b.vy += j * ny * ib;
    return true;
  }

  function step(dt) {
    if (!M.running) return;
    M.tick(dt);
    if (slowT > 0) slowT -= dt;
    let want;
    const outGas = gasUsed >= 1 / NOZ_S;
    if (opt.ctrl === 'auto' && outGas && !['OUT OF GAS', 'DONE'].includes(M.phase)) M.setPhase('OUT OF GAS', `OUT OF GAS after ${gasUsed.toFixed(1)} nozzle-s: the tug drifts`);
    if (opt.ctrl === 'auto' && M.phase === 'OUT OF GAS') { want = new Array(12).fill(false); if (M.phaseT > 10) M.running = false; }
    else if (opt.ctrl === 'auto') want = autoLogic(dt);
    else {
      want = manualLogic();
      if (tug.stuck && M.phase !== 'LOST') M.setPhase('LOST', 'Tug lost in the atmosphere: out of thrust margin');
      for (const p of [enemy, debris]) if (p.stuck && !p.reported) { p.reported = true; M.label = `${p.kind} de-orbited`; }
    }
    if (counterT > 0) { counterT -= dt; want = allocate(FP, 0, 0); } // automatic counter-burn after firing
    setNozzles(want, dt);
    physics(dt);
    minEdge = Math.min(minEdge, tug.X - tug.r);
    const now = M.t;
    pucks.forEach((p, i) => traces[i].add(to3(p.X, p.Y, 0.004), now));
    if (ball.active) ballTrail.add(to3(ball.X, ball.Y, ball.z), now);
    // puffs from open nozzles
    const c = Math.cos(tug.th), s = Math.sin(tug.th);
    NOZZLES.forEach(([lx, ly, dx, dy], i) => {
      if (!nozOn[i]) return;
      const wx = tug.X + c * lx - s * ly, wy = tug.Y + s * lx + c * ly, dwx = c * dx - s * dy, dwy = s * dx + c * dy;
      puffs.stream(M.phase === 'RECOVER' ? 140 : 60, dt, () => [to3(wx, wy, 0.045), new V3(dwx * 0.5, 0.02, -dwy * 0.5), 0.08]);
    });
    sampT -= dt;
    if (graphs && sampT <= 0) {
      sampT = 0.1;
      const t = tgt();
      graphs[1].add(now, [Math.hypot(tug.vx, tug.vy) * 1000, Math.hypot(t.vx, t.vy) * 1000]);
      graphs[2].add(now, [100 * (1 - gasUsed * NOZ_S)]);
    }
  }

  const cPos = new V3();
  function sync() {
    for (const p of pucks) {
      const onRamp = p.X < RAMP_X;
      p.g.position.copy(to3(p.X, p.Y, p.stuck ? 0 : 0.0003)); p.g.rotation.set(0, 0, 0); p.g.rotateZ(onRamp ? VIS_TILT : 0); p.g.rotateY(p.th);
      p.g.children.forEach(ch => { if (ch.geometry && ch.geometry.type === 'RingGeometry') ch.visible = !p.stuck; });
      p.dim.position.copy(to3(p.X, p.Y, 0)); p.dim.visible = opt.meas && M.phase === 'READY';
    }
    tug.g.userData.jets.forEach((j, i) => { j.visible = nozOn[i]; });
    ball.g.position.copy(to3(ball.X, ball.Y, ball.z));
    const showDet = opt.ctrl === 'manual' || (M.phase !== 'READY');
    pucks.forEach((p, i) => {
      det[i].box.visible = det[i].tag.visible = showDet;
      det[i].box.position.copy(to3(p.X, p.Y, 0.16)); det[i].tag.position.copy(to3(p.X, p.Y + 0.15, 0.17));
    });
    cone.material.opacity = M.phase === 'DETECT' ? 0.06 + 0.05 * Math.sin(M.phaseT * 12) : 0;
    const t = tgt(), ph = M.phase;
    pathLine.visible = opt.ctrl === 'auto' && ['PLAN', 'APPROACH', 'CLOSE IN', 'AIM'].includes(ph);
    if (pathLine.visible) {
      const sx = opt.attack === 'push' ? t.X + t.r + tug.r + 0.05 : t.X + 0.3;
      pathLine.geometry.setFromPoints([to3(tug.X, tug.Y, 0.02), to3(sx, t.Y, 0.02), to3(opt.attack === 'push' ? 0.02 : t.X, t.Y, 0.02)]); pathLine.computeLineDistances();
    }
    const m = opt.meas;
    traces.forEach(tr => { tr.visible = m; }); ballTrail.visible = m;
    pucks.forEach((p, i) => { const sp = Math.hypot(p.vx, p.vy); arrows[i].update(to3(p.X, p.Y, 0.17), new V3(p.vx, 0, -p.vy), m ? sp * 0.6 : 0, (sp * 1000).toFixed(0) + ' mm/s', 0.004); });
    const d = Math.hypot(t.X - tug.X, t.Y - tug.Y) - t.r - tug.r;
    distLine.visible = distTag.visible = m && !t.stuck;
    if (distLine.visible) {
      distLine.geometry.setFromPoints([to3(tug.X, tug.Y, 0.15), to3(t.X, t.Y, 0.15)]); distLine.computeLineDistances();
      distTag.position.copy(to3((tug.X + t.X) / 2, (tug.Y + t.Y) / 2 - 0.03, 0.15)); distTag.set('gap ' + Math.max(0, d * 1000).toFixed(0) + ' mm');
    }
  }
  function visual(dt) {
    puffs.update(dt); sync();
    const show = M.phase === 'RECOVER', dx = recX - tug.X, dy = recY - tug.Y, L = Math.hypot(dx, dy);
    recArrow.update(to3(tug.X, tug.Y, 0.2), new V3(dx, 0, -dy), show ? Math.max(0.08, Math.min(0.3, L)) : 0, 'RECOVER → high orbit', 0.01);
  }
  function markAll(txt) { if (graphs) graphs[1].mark(M.t, txt), graphs[2].mark(M.t, txt); }

  function launch() {
    if (M.phase === 'READY' && !M.running) {
      M.running = true;
      if (opt.ctrl === 'auto') M.setPhase('DETECT', 'Camera finds: OURS, ENEMY, DEBRIS'); else M.setPhase('MANUAL', 'Manual: WASD move, Q/E turn, F fire');
    } else if (['DONE', 'LOST', 'OUT OF GAS'].includes(M.phase) && !M.running) { reset(); launch(); }
    else M.running = !M.running;
  }

  reset();
  const ZONE = () => [[0, FELT_X, 'rgba(142,42,34,0.35)'], [FELT_X, RAMP_X, 'rgba(200,110,40,0.16)']];
  return {
    scene, startText: 'Start', params,
    get sfx() { return { id: 'T', pos: to3(tug.X, tug.Y, 0), phase: M.phase, air: true, noz: nozOn.filter(Boolean).length, ...cnt }; },
    get _state() { return { X: tug.X, Y: tug.Y, minEdge, r: tug.r, ramp: RAMP_X, high: HIGH_X, tgtStuck: tgt().stuck, gas: gasUsed }; },
    get timeScale() { return slowT > 0 ? 0.1 : 1; }, get badge() { return slowT > 0 ? 'slow motion 0.1x' : ''; },
    caption: 'Miniature of an air-bearing spacecraft test table and a debris-removal tug: three hover pucks glide almost without friction; our tug pushes or shoots a target into the "atmosphere" ramp, then thrusts back to high orbit on CO2.',
    launch, reset, step, visual,
    get phase() { return M.phase; }, get label() { return M.label; }, get time() { return M.t; }, get running() { return M.running; },
    followPos: () => to3(tug.X, tug.Y, 0.07),
    presets: {
      Wide: () => ({ pos: new V3(0.3, 2.15, 1.75), target: new V3(-0.06, H, 0.02) }),
      'Top-down': () => ({ pos: new V3(0, H + 1.75, 0.001), target: new V3(0, H, 0) }),
      Close: () => ({ follow: true, offset: new V3(0.3, 0.28, 0.42) }),
    },
    defaultPreset: 'Wide',
    options: [
      { label: 'Control', choices: [['auto', 'Auto'], ['manual', 'Manual']], get: () => opt.ctrl, set: v => { opt.ctrl = v; return 'reset'; } },
      { label: 'Attack mode', choices: [['push', 'Push'], ['fire', 'Fire']], get: () => opt.attack, set: v => { opt.attack = v; return 'reset'; } },
      { label: 'Target', choices: [['debris', 'Debris'], ['enemy', 'Enemy']], get: () => opt.target, set: v => { opt.target = v; return 'reset'; } },
      { label: 'Measurements and traces', get: () => opt.meas, set: x => { opt.meas = x; } },
    ],
    onKey(code, down) {
      if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF'].includes(code)) return false;
      if (opt.ctrl !== 'manual') return false;
      if (down) { keys.add(code); if (code === 'KeyF' && M.running) fire(); } else keys.delete(code);
      return true;
    },
    mountPanel(el) {
      el.innerHTML = `<div class="lbl">Manual control panel</div><div class="keys">
        ${[['KeyQ', 'Q ↺'], ['KeyW', 'W ↑'], ['KeyE', 'E ↻'], ['KeyA', 'A ←'], ['KeyS', 'S ↓'], ['KeyD', 'D →']].map(([c, t]) => `<button class="btn" data-k="${c}">${t}</button>`).join('')}
        <button class="btn" data-k="KeyF" style="grid-column:span 3">F  Fire squash ball (24 g, 3 m/s)</button></div>
        <div class="hint">Select Control: Manual, press Start. Each key opens the nozzles that push that way. Firing triggers the automatic counter-burn that cancels the recoil.</div>`;
      el.querySelectorAll('[data-k]').forEach(b => {
        const k = b.dataset.k;
        b.onpointerdown = e => { e.preventDefault(); if (opt.ctrl !== 'manual') return; b.classList.add('on'); if (k === 'KeyF') { if (M.running) fire(); } else panelKeys.add(k); };
        b.onpointerup = b.onpointerleave = () => { b.classList.remove('on'); panelKeys.delete(k); };
      });
    },
    mountGraphs(el) {
      graphs = [
        new CustomPlot(el, 'Top view', 'mm', 150, (ch, g) => {
          const f = ch.frame([0, 1200], [0, 800], 'X [mm]', { yn: 4 });
          for (const [a, b, col] of ZONE()) { g.fillStyle = col; g.fillRect(f.X(a * 1000), f.T, f.X(b * 1000) - f.X(a * 1000), f.B - f.T); }
          g.strokeStyle = COL.axis; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(f.X(900), f.T); g.lineTo(f.X(900), f.B); g.stroke(); g.setLineDash([]);
          const cols = [COL.accent, '#b23a2c', COL.grey];
          traces.forEach((tr, i) => {
            const P = tr.pos; g.strokeStyle = cols[i]; g.lineWidth = 1.4; g.beginPath();
            for (let k = 0; k < tr.k; k++) { const X = (P[k * 3] + 0.6) * 1000, Y = (0.4 - P[k * 3 + 2]) * 1000; k ? g.lineTo(f.X(X), f.Y(Y)) : g.moveTo(f.X(X), f.Y(Y)); }
            g.stroke();
            g.fillStyle = cols[i]; for (let k = 0; k < tr.dk; k++) { g.fillRect(f.X((tr.dpos[k * 3] + 0.6) * 1000) - 1.5, f.Y((0.4 - tr.dpos[k * 3 + 2]) * 1000) - 1.5, 3, 3); }
            const p = pucks[i]; g.strokeStyle = cols[i]; g.beginPath(); g.arc(f.X(p.X * 1000), f.Y(p.Y * 1000), (f.X(p.r * 1000) - f.X(0)), 0, 6.283); g.stroke();
          });
          g.font = '9px ui-monospace, Menlo, monospace'; g.fillStyle = COL.mute; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('atmosphere', f.X(5), f.T + 2); g.fillText('high orbit', f.X(905), f.T + 2);
        }, [['tug', COL.accent], ['enemy', '#b23a2c'], ['debris', COL.grey]]),
        new TimePlot(el, { title: 'Speed', unit: 'mm/s', series: [{ name: 'tug', color: COL.accent }, { name: 'target', color: COL.warm }], yMin: 0, tMin: 20 }),
        new TimePlot(el, { title: 'Gas remaining (CO2)', unit: '%', series: [{ name: 'gas', color: COL.accent }], yMin: 0, yMax: 100, tMin: 20 }),
        new CustomPlot(el, 'Momentum at the FIRE shot', 'kg·m/s', 96, (ch, g) => {
          const t = tgt(), J = pHist.before, rows = [['ball before', J, COL.warm], ['target after', pHist.after || 0, '#b23a2c'], ['ball after', ball.hit ? ball.m * Math.hypot(ball.vx, ball.vy) : 0, COL.grey], ['tug recoil', J, COL.accent]];
          const L = 76, R = ch.w - 44, max = Math.max(0.1, J * 1.25); g.font = '9.5px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle';
          rows.forEach(([n, v, c], i) => {
            const y = 22 + i * 17; g.fillStyle = COL.mute; g.textAlign = 'left'; g.fillText(n, 0, y + 5);
            g.fillStyle = '#eef0f2'; g.fillRect(L, y, R - L, 10); g.fillStyle = c; g.fillRect(L, y, (R - L) * Math.min(1, v / max), 10);
            g.fillStyle = COL.ink; g.textAlign = 'right'; g.fillText(v ? v.toFixed(3) : '-', ch.w, y + 5);
          });
          if (!J) { g.fillStyle = COL.mute; g.textAlign = 'center'; g.fillText(opt.attack === 'fire' || opt.ctrl === 'manual' ? 'waiting for the shot' : 'PUSH mode: no shot', (L + R) / 2, 90); }
        }),
      ];
    },
    drawGraphs() { if (graphs) graphs.forEach(g => g.draw()); },
    hud() {
      const t = tgt(), gas = clamp(1 - gasUsed * NOZ_S, 0, 1), n = nozOn.filter(Boolean).length;
      return [
        ['Mode', `${opt.ctrl.toUpperCase()} · ${opt.attack.toUpperCase()}`, ''],
        ['Target', `${t.kind} ${t.m.toFixed(2)}`, 'kg'],
        ['Gas left', (gas * 100).toFixed(0), '%', gas, true],
        ['Gas used', gasUsed.toFixed(1), 'nozzle-s', undefined, true],
        ['Thrust now', (n * F1).toFixed(3), 'N', undefined, true],
        ['Tug speed', (Math.hypot(tug.vx, tug.vy) * 1000).toFixed(0), 'mm/s'],
        ['Target speed', (Math.hypot(t.vx, t.vy) * 1000).toFixed(0), 'mm/s'],
        ['Tug position', `${(tug.X * 1000).toFixed(0)}, ${(tug.Y * 1000).toFixed(0)}`, 'mm'],
        ['p tug', (tug.m * Math.hypot(tug.vx, tug.vy)).toFixed(3), 'kg·m/s'],
        ['p target', (t.m * Math.hypot(t.vx, t.vy)).toFixed(3), 'kg·m/s'],
        ['p ball', (ball.active ? ball.m * Math.hypot(ball.vx, ball.vy) : 0).toFixed(3), 'kg·m/s'],
      ];
    },
  };
}
