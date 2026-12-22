// Project 1 scenes: 1A (solid booster + Hopper, outdoors) and 1B (Hopper only, in the lab net).
// Numbers from PLAN.md 1.4-1.8 and 1.15 SIM SPEC, design change 22 Dec 2026 (no collar, no legs, catch pins, grid fins).
// three.js y = PLAN z, three.js z = -PLAN y. Metres.
import * as THREE from 'three';
import { V3, Y, MAT, G, clamp, smooth, DEG, mesh, Particles, makeField, makeLab, makePerson, makeRuler, makeLabel, Body, guidance, flyStep, Mission, dimLine, Trace, VecArrow, Arc, gridDecal, heightScale, ACCENT, WARM } from './common.js';
import { TimePlot, COL } from './graphs.js';
import { buildHopper, buildBooster, buildTower, buildPad, buildLaunchRod, buildStand, ly, PIN_Z, STAND_TOP } from './hopper.js';

const RHO = 1.225, CG_H = 0.238;
const K_BODY = 0.0024;                // ½ρ·Cd·A, Ø82 body nose-first, Cd 0.75 (est.); the Ø140 collar (k 0.012) is gone
const K_BOOSTER = 0.001;              // booster fins + open cage (est.)
const BOOST_STRUCT = 0.110;           // kg, booster without motor (PLAN 1.4)
const NOSE = ly(500), PIN = ly(PIN_Z);
const PIN_REST = 0.804;               // pin underside resting on the arm pads (pad top z 804)
const CATCH_XZ = new V3(0, 0, -0.1);  // PLAN catch point (0, 100, 800)
const CG_CAUGHT = PIN_REST - PIN;
const SENSOR_HI = 0.86;               // pin sensor height
const VANE_A = 0.0012, VANE_ARM = 0.21; // m², vane area 30 x 40; lever CG to vanes (PLAN 1.5)

// EDF lookup at its rated voltage. 70 mm/6S from PLAN 1.2 (checked); the others are estimates from listings.
const EDF = {
  50: { cells: 4, g: 700, A: 40, W: 590, mass: 75, est: true },
  64: { cells: 4, g: 1300, A: 71, W: 1050, mass: 120, est: true },
  70: { cells: 6, g: 2300, A: 70, W: 1764, mass: 178, est: false },
  80: { cells: 6, g: 3200, A: 95, W: 2400, mass: 290, est: true },
};
// Published nominal values (manufacturer data, rounded); est. for the sim curve shape.
const MOTORS = {
  'A8-3': { I: 2.5, peak: 10.7, burn: 0.5, delay: 3, mass: 16 },
  'B6-4': { I: 5.0, peak: 12.1, burn: 0.8, delay: 4, mass: 20 },
  'C6-5': { I: 10, peak: 14.1, burn: 1.85, delay: 5, mass: 24 },
  'D12-3': { I: 20, peak: 32.9, burn: 1.6, delay: 3, mass: 43 },
  'E12-4': { I: 30, peak: 33.4, burn: 2.4, delay: 4, mass: 58, rule: 'E12: check Spanish/EU rules before buying, some countries need a permit above D' },
  'F15-4': { I: 49.6, peak: 25.3, burn: 3.4, delay: 4, mass: 102, rule: 'F15 needs a rocketry certification / permit, and an airspace clearance at this height' },
};
// Spike to peak, decay, sustain, tail-off; sustain level solved so the area equals the total impulse (D12 gives the PLAN curve: 11 N sustain).
function thrustCurve(M) {
  const tr = Math.min(0.15, 0.25 * M.burn), td = Math.min(0.2, 0.25 * M.burn), tb = M.burn;
  const s = Math.max(0, (M.I - 0.5 * M.peak * tr - 0.5 * M.peak * td) / (0.5 * td + (tb - 0.1 - tr - td) + 0.05));
  return t => (t < 0 ? 0 : t < tr ? M.peak * t / tr : t < tr + td ? M.peak + (s - M.peak) * (t - tr) / td : t < tb - 0.1 ? s : t < tb ? s * (tb - t) / 0.1 : 0);
}

const PLAN_VALUES = { cells: 6, mah: 1500, edf: 70, loss: 20, body: 170, payload: 0, vane: 20, fin: 40, gust: 0, motor: 'D12-3', sep: 0.3 };

// All design numbers from the parameters. Thrust ∝ V², power ∝ V³ for a fixed fan (est.); hover power ∝ T^1.5 (PLAN 1.5).
function design(P, A) {
  const f = EDF[P.edf], V = 3.7 * P.cells, Vr = 3.7 * f.cells, r = V / Vr;
  const Tbare = f.g / 1000 * G * r * r, Pmax = f.W * r ** 3, Imax = Pmax / V;
  const Tinst = Tbare * (1 - P.loss / 100);
  const mBat = 250 * P.cells * P.mah / 9000;                 // 6S 1500 = 250 g, scaled by cells x mAh
  const finEach = 8 * (P.fin / 40) ** 2;
  const rows = [
    ['EDF ' + P.edf + ' mm with motor', f.mass, f.est], ['ESC 80-90 A', 85, true], [`Battery ${P.cells}S ${P.mah} mAh`, Math.round(mBat), true],
    ['Flight controller, receiver, GPS, flow', 32, true], ['Wiring, XT60', 40, true], ['4 vane servos', 48, true], ['Vanes, pins, linkages', 20, true],
    ['Printed body, all sections', P.body, true], ['Intake cone', 15, true], ['Nose cone', 25, true],
    ['4 grid fins (printed lattice) NEW', Math.round(4 * finEach), true], ['4 grid-fin micro servos NEW', 20, true], ['2 catch pins + hardpoints NEW', 10, true],
    ['Screws, inserts', 25, true],
  ];
  if (P.payload) rows.push(['Payload', P.payload, false]);
  const gHop = rows.reduce((s, x) => s + x[1], 0), mHop = gHop / 1000;
  const M = MOTORS[P.motor], mBoost = BOOST_STRUCT + M.mass / 1000, mStack = mHop + mBoost;
  const W = mHop * G, TW = Tinst / W;
  const afan = Math.PI / 4 * ((P.edf * 0.99) ** 2 - (P.edf * 0.43) ** 2) * 1e-6;
  const fanP = T => Pmax * Math.pow(clamp(T / (1 - P.loss / 100) / Tbare, 0, 1.2), 1.5);
  const hoverP = fanP(W), hoverI = hoverP / V, Ah = P.mah / 1000;
  const cl = d => 0.04 * Math.min(d, 25);                    // vane / grid-fin lift slope per degree (PLAN 1.5: 0.6 at 15°), stall cap 25°
  const vaneF = T => 2 * T / (2 * afan) * VANE_A * cl(P.vane); // pair, from exhaust dynamic pressure ½ρv² = T / (2 A)
  const finA = (P.fin / 1000) ** 2 * 0.75;
  const finF = v => 2 * 0.5 * RHO * v * v * finA * 1.0;      // pair at 20° (Cl ≈ 1.0, est.)
  const kDesc = K_BODY + 0.5 * RHO * 1.2 * 4 * finA;         // fins open add drag in descent
  const gustF = 0.5 * RHO * P.gust * P.gust * 0.041 * 1.0;   // side area 0.082 x 0.5 m, Cd 1
  const D = { P, A, V, Tbare, Tinst, Tcage: Tinst * 0.848, Pmax, Imax, mBat, rows, gHop, mHop, mBoost, mStack, W, TW, afan, fanP, hoverP, hoverI, Ah,
    hoverMin: V * Ah * 0.8 / hoverP * 60, C: Imax / Ah, vaneF, finF, kDesc, gustF, motor: M, solid: thrustCurve(M), finEach };
  if (A) D.apex = predictApex(D);
  return D;
}
// Same equations as the sim: boost on the rod (fan through the cage + solid), separation, coast with the fan idling.
function predictApex(D) {
  const dt = 0.004, ts = D.motor.burn + D.P.sep; let t = 0, v = 0, h = 0, vb = 0, hb = 0;
  while (t < ts) { const m = D.mStack, a = (D.Tcage + D.solid(t)) / m - G - (K_BODY + K_BOOSTER) * v * Math.abs(v) / m; v = Math.max(0, v + a * dt); h += v * dt; t += dt; if (t <= D.motor.burn) { vb = v; hb = h; } }
  while (v > 0 && t < 60) { const a = 1 / D.mHop - G - K_BODY * v * v / D.mHop; v += a * dt; h += v * dt; t += dt; }
  return { h, vb, hb, t };
}

function buildNet(scene, cx, cz, w, d, h) {
  const pts = [], s = 0.1;
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  for (let y = 0; y <= h + 1e-6; y += s) pts.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
  for (let x = x0; x <= x1 + 1e-6; x += s) pts.push(x, 0, z0, x, h, z0, x, 0, z1, x, h, z1, x, h, z0, x, h, z1);
  for (let z = z0; z <= z1 + 1e-6; z += s) pts.push(x0, 0, z, x0, h, z, x1, 0, z, x1, h, z, x0, h, z, x1, h, z);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x30343a, transparent: true, opacity: 0.16 })));
  for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { const p = mesh(new THREE.CylinderGeometry(0.015, 0.015, h, 10), MAT.steel); p.position.set(x, h / 2, z); scene.add(p); }
  const lab = makeLabel('Safety net 3 x 3 m'); lab.position.set(x1, h + 0.05, z0); scene.add(lab);
}

export function createP1Scene(variant) {
  const A = variant === 'A';
  const scene = new THREE.Scene();
  if (A) makeField(scene, new V3(0, 0, -5), 12);
  else { makeLab(scene, { center: new V3(0, 0.5, -0.45), size: 1.7 }); buildNet(scene, 0, -0.45, 3, 3, 2.4); }
  const params = { defs: [], values: Object.assign({}, PLAN_VALUES, { dist: A ? 10 : 1.0 }), defaults: Object.assign({}, PLAN_VALUES, { dist: A ? 10 : 1.0 }) };
  let D = design(params.values, A);

  const tower = buildTower(); scene.add(tower);
  const ruler = makeRuler(); ruler.position.set(-0.3, 0, 0.12); scene.add(ruler);
  const person = makePerson(); scene.add(person);
  if (A) { person.position.set(1.3, 0, 0.8); person.rotation.y = -2.2; } else { person.position.set(1.25, 0, 0.7); person.rotation.y = -2.6; }
  const tl = makeLabel('Printed catch tower, 1.0 m'); tl.position.set(0.1, 1.04, 0.13); scene.add(tl);

  // ---- measurement layer: grid, height scale, dimension lines ----
  const meas = new THREE.Group(); scene.add(meas);
  if (A) { const gd = gridDecal({ w: 14, d: 24, major: 1, pxPerM: 48, origin: [-7, -2], labelEvery: 2, unit: 'm', alpha: 0.45, color: '#1d2a14' }); gd.position.set(0, 0.004, -10); meas.add(gd); }
  else { const gd = gridDecal({ w: 3, d: 3, major: 0.5, minor: 0.1, pxPerM: 300, origin: [-1.5, -1.0], scale: 100, unit: 'cm', alpha: 0.5 }); gd.position.set(0, 0.002, -0.5); meas.add(gd); }
  meas.add(dimLine(new V3(-0.13, 0, 0.05), new V3(-0.13, 1.0, 0.05), '1000 mm', new V3(-1, 0, 0), { tagOffset: -0.06 }));
  meas.add(dimLine(new V3(0.051, 0.83, -0.25), new V3(0.051, 0.83, 0.05), 'arm 300', new V3(0, 1, 0), { tagOffset: 0.02 }));
  meas.add(dimLine(new V3(-0.2, 0.002, -0.23), new V3(0.2, 0.002, -0.23), '400 mm board', new V3(0, 0, -1), { tagOffset: -0.025 }));

  // launch site (moves with the tower-distance parameter)
  const site = new THREE.Group(); scene.add(site); let siteDist = -1, startY = 0;
  function placeSite() {
    const d = params.values.dist; if (d === siteDist) return; siteDist = d;
    site.clear();
    if (A) {
      const rod = buildLaunchRod(); rod.position.set(0, 0, -d); site.add(rod);
      const l = makeLabel(`Launch rod, ${d} m from the tower`); l.position.set(0.1, 1.2, -d); site.add(l);
      const hs = heightScale(50, 10, 2, y => y.toFixed(0) + ' m'); hs.position.set(-2.5, 0, -d); site.add(hs);
      const dl = dimLine(new V3(0.6, 0.01, -0.1), new V3(0.6, 0.01, -d), `rod to catch point ${d.toFixed(1)} m`, new V3(1, 0, 0), { tagOffset: 0.5 }); site.add(dl);
      site.userData.meas = [hs, dl];
    } else {
      const pad = buildPad(); pad.position.set(0, 0, -d); site.add(pad);
      const st = buildStand(); st.position.set(0, 0.01, -d); site.add(st);
      const hs = heightScale(2.0, 0.5, 0.1, y => y.toFixed(1) + ' m'); hs.position.set(-0.4, 0, -d); site.add(hs);
      const dl = dimLine(new V3(0.2, 0.003, -0.1), new V3(0.2, 0.003, -d), `pad to catch point ${(d - 0.1).toFixed(2)} m`, new V3(1, 0, 0), { tagOffset: 0.05 }); site.add(dl);
      site.userData.meas = [hs, dl];
    }
  }

  const hop = buildHopper(); scene.add(hop);
  const hopDims = new THREE.Group(); hop.add(hopDims);
  hopDims.add(dimLine(new V3(0.095, ly(0), 0), new V3(0.095, ly(500), 0), '500 mm', new V3(1, 0, 0), { tagOffset: 0.04 }));
  hopDims.add(dimLine(new V3(-0.041, ly(-12), 0), new V3(0.041, ly(-12), 0), 'Ø82', new V3(0, -1, 0), { tagOffset: -0.018 }));
  hopDims.add(dimLine(new V3(-0.064, ly(PIN_Z + 22), 0), new V3(0.064, ly(PIN_Z + 22), 0), 'catch pins 128', new V3(0, 1, 0), { tagOffset: 0.016 }));
  hopDims.add(dimLine(new V3(-0.11, ly(PIN_Z), 0.02), new V3(-0.11, ly(0), 0.02), `pin z ${PIN_Z}`, new V3(-1, 0, 0), { tagOffset: -0.035 }));
  const trace = new Trace(scene, ACCENT), vArrow = new VecArrow(scene, ACCENT), tiltArc = new Arc(scene, WARM), vaneArc = new Arc(scene, WARM);
  const v = new Body(hop);
  const booster = A ? buildBooster() : null;
  if (A) booster.add(dimLine(new V3(0.07, ly(-245), 0), new V3(0.07, ly(0), 0), '245 mm', new V3(1, 0, 0), { tagOffset: 0.04 }));
  const B = { p: new V3(), v: new V3(), attached: true, landed: false, tip: 0, deployT: -1 };

  // exhaust: translucent blue cone below the vane ring + faint particles
  const exG = new THREE.CylinderGeometry(0.035, 0.075, 1, 24, 1, true); exG.translate(0, -0.5, 0);
  const exhaust = new THREE.Mesh(exG, new THREE.MeshBasicMaterial({ color: 0x9cc2ff, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide }));
  exhaust.position.y = ly(0); hop.add(exhaust);
  const fx = {
    jet: new Particles(scene, { count: 500, life: 0.4, size0: 0.02, size1: 0.12, c0: 0xdbe7ff, c1: 0xffffff, alpha: 0.2, drag: 2.5, ground: 0.004, fadeIn: 0.02 }),
    smoke: new Particles(scene, { count: 900, life: 3.2, size0: 0.08, size1: 1.1, c0: 0xe6e3de, c1: 0xbdbab5, alpha: 0.42, drag: 0.9, rise: 0.35, ground: 0.02 }),
    fire: new Particles(scene, { count: 300, life: 0.16, size0: 0.05, size1: 0.12, c0: 0xfff3d6, c1: 0xff7a1a, alpha: 0.9, drag: 3, additive: true, ground: 0.02, fadeIn: 0.01 }),
  };
  const gustArrow = new THREE.ArrowHelper(new V3(1, 0, 0), new V3(), 0.4, 0x1F3BD6, 0.1, 0.05); gustArrow.visible = false; scene.add(gustArrow);

  const M = new Mission();
  const opt = { explode: false, meas: true };
  let graphs = null, sampT = 0, massEl = null;
  let explodeE = 0, arm = 0, armTarget = 0, fanSpin = 0, Tsolid = 0, Efan = 0, solidT = 0, finDep = 0, finTarget = 0;
  let gust = new V3(), gustT = 0, gustNext = 2, gustDir = new V3(), vaneMax = 0, sensed = false, hoverY = 1.3;
  let Fvane = 0, Fgrid = 0, uSteer = 0, maxFall = 0;
  const steer = new V3();               // fall phase: horizontal steering command (unit dir x fraction)
  const delta = [0, 0, 0, 0], gdelta = [0, 0, 0, 0];

  function reset() {
    D = design(params.values, A);
    placeSite();
    Object.assign(M, new Mission());
    explodeE = opt.explode ? 1 : 0; Efan = 0; Tsolid = 0; solidT = -3; vaneMax = 0; sensed = false;
    gust.set(0, 0, 0); gustT = 0; gustNext = 2; Fvane = Fgrid = uSteer = 0; steer.set(0, 0, 0); maxFall = 0;
    finDep = finTarget = 0; hop.userData.setGridFins(0, params.values.fin);
    v.v.set(0, 0, 0); v.u.set(0, 1, 0); v.T = 0; v.cmdDir = null;
    const d = params.values.dist;
    if (A) {
      hoverY = 1.3;
      v.m = D.mStack; v.p.set(0, 0.123 + 0.245 + CG_H, -d); startY = v.p.y;
      if (booster.parent !== hop) { booster.removeFromParent(); hop.add(booster); }
      booster.position.set(0, 0, 0); booster.quaternion.identity();
      booster.userData.flame.visible = false; booster.userData.streamer.visible = false;
      Object.assign(B, { attached: true, landed: false, tip: 0, deployT: -1 }); B.v.set(0, 0, 0);
      arm = armTarget = 1; M.label = `Stack on the launch rod, ${d} m from the tower and people`;
    } else {
      hoverY = 1.3 + CG_H;
      v.m = D.mHop; v.p.set(0, 0.01 + STAND_TOP - PIN, -d); startY = v.p.y;
      arm = armTarget = 0; M.label = 'Hopper hangs by its pins on the printed launch stand';
    }
    for (const k in fx) fx[k].clear();
    trace.clear(); sampT = 0;
    if (graphs) for (const g of graphs) g.clear();
    renderMass();
    sync(0);
  }

  function flightTarget() {
    const pz = -params.values.dist;
    switch (M.phase) {
      case 'CLIMB': return [new V3(0, hoverY, pz), { kp: 1.0, kv: 2.5, vh: 0.2, vup: 0.45, vdn: 0.3 }];
      case 'TRANSLATE': return [new V3(0, hoverY, CATCH_XZ.z), { kp: 0.9, kv: 2.5, vh: 0.17, vup: 0.2, vdn: 0.2 }];
      case 'RETURN': { const dy = v.p.y - hoverY; return [new V3(0, hoverY, CATCH_XZ.z), { kp: 0.6, kv: 1.8, vh: 1.5, vup: 1, vdn: dy > 2 ? 2 : 0.3 }]; }
      case 'DESCENT': case 'CATCH': case 'SETTLE': {
        const p = v.p.y + PIN;
        return [new V3(0, CG_CAUGHT - 0.05, CATCH_XZ.z), { kp: 1, kv: 2.5, vh: 0.05, vup: 0.1, vdn: p > 1.0 ? 0.12 : 0.08 }];
      }
    }
    return null;
  }
  const aNet = () => (D.Tinst - D.W) / D.mHop;           // best braking deceleration with the fan at 100 %
  const toTower = () => new V3(CATCH_XZ.x - v.p.x, 0, CATCH_XZ.z - v.p.z);

  function step(dt) {
    if (!M.running) return;
    M.tick(dt);
    arm += clamp(armTarget - arm, -dt / 0.2, dt / 0.6); // open in 0.6 s, close in 0.2 s
    finDep += clamp(finTarget - finDep, -dt * 2, dt * 2);
    if (A) solidT = M.t - 3;
    const ph = M.phase, P = params.values;
    // gusts while in free flight above the tower
    if (P.gust > 0 && ['CLIMB', 'TRANSLATE', 'FALL', 'BRAKE', 'RETURN', 'DESCENT'].includes(ph) && v.p.y + PIN > 1.0) {
      gustNext -= dt;
      if (gustNext <= 0 && gustT <= 0) { gustT = 2.2; gustNext = 3.5 + Math.random() * 2; const a = Math.random() * 6.283; gustDir.set(Math.cos(a), 0, Math.sin(a)); }
    }
    if (gustT > 0) { gustT -= dt; gust.copy(gustDir).multiplyScalar(D.gustF * Math.sin(Math.PI * clamp(1 - gustT / 2.2, 0, 1))); } else gust.set(0, 0, 0);
    const kNow = finDep > 0.5 ? D.kDesc : K_BODY;
    steer.set(0, 0, 0);

    if (ph === 'HOT START') {                  // 1A, T-3..0: fan 70 % (≈ 49 % thrust), below stack weight, stays on the rod
      v.T = Math.min(0.49 * D.Tcage, 0.95 * D.mStack * G, v.T + 6 * dt);
      if (M.t >= 3) { M.setPhase('BOOST', `Solid ${P.motor}: ${D.motor.I} N·s, ${D.motor.burn} s`); markAll(0, 'ignition'); booster.userData.flame.visible = true; }
    } else if (ph === 'BOOST' || ph === 'BURN-OUT') {
      Tsolid = D.solid(solidT);
      if (solidT > 0.03) v.T = Math.min(D.Tcage, v.T + 40 * dt);   // >1.5 g seen -> fan to 100 %
      const a = (v.T + Tsolid) / v.m - G - (K_BODY + K_BOOSTER) * v.v.y * Math.abs(v.v.y) / v.m;
      v.v.set(0, Math.max(0, v.v.y + a * dt), 0); v.p.addScaledVector(v.v, dt);
      if (ph === 'BOOST' && solidT >= D.motor.burn) { M.setPhase('BURN-OUT', 'Burn-out at ' + (v.p.y - startY).toFixed(0) + ' m, ' + v.v.y.toFixed(0) + ' m/s'); booster.userData.flame.visible = false; Tsolid = 0; }
      if (ph === 'BURN-OUT' && solidT >= D.motor.burn + P.sep) {
        if (v.p.y - startY < 0.3) { M.setPhase('NO LIFT', `Stack too heavy: fan ${(D.Tcage / G).toFixed(2)} kgf + motor never lifted ${D.mStack.toFixed(2)} kg`); M.running = false; }
        else { stage(); markAll(solidT, 'staging'); }
      }
    } else if (ph === 'STAGING' || ph === 'COAST') {
      v.T += (1.0 - v.T) * Math.min(1, dt * 6);            // fan idles while the Hopper coasts up
      v.turnToward(Y, 4, dt);
      const a = v.T / v.m - G - K_BODY * v.v.y * Math.abs(v.v.y) / v.m;
      v.v.y += a * dt; v.p.addScaledVector(v.v, dt);
      if (ph === 'STAGING' && M.phaseT > 1.2) M.setPhase('COAST', 'Stage 2 coasts up, grid fins still folded');
      if (v.v.y <= 0) { B.apex = v.p.y; finTarget = 1; M.setPhase('FALL', `Apogee ${(v.p.y - CG_H).toFixed(0)} m. Grid fins open: fast descent, grid fins steer`); markAll(solidT, 'apogee'); }
    } else if (ph === 'FALL') {
      // unpowered descent tail-first (like Super Heavy): fan idles, grid fins steer toward the point above the tower
      v.T += (0.5 - v.T) * Math.min(1, dt * 4);
      v.turnToward(Y, 4, dt);
      const tt = toTower(), dist = tt.length(), vH = new V3(v.v.x, 0, v.v.z);
      const aDes = tt.normalize().multiplyScalar(Math.min(4, dist * 0.4)).sub(vH).multiplyScalar(0.8);
      const sp = v.v.length(), authority = (D.finF(sp) * finDep + D.vaneF(v.T)) / v.m;
      uSteer = authority > 1e-6 ? clamp(aDes.length() / authority, 0, 1) : 0;
      if (aDes.length() > 1e-6) steer.copy(aDes).normalize().multiplyScalar(uSteer);
      const a = steer.clone().multiplyScalar(authority).addScaledVector(gust, 1 / v.m);
      a.y = v.T / v.m - G;
      a.addScaledVector(v.v, -kNow * sp / v.m);
      v.v.addScaledVector(a, dt); v.p.addScaledVector(v.v, dt);
      maxFall = Math.max(maxFall, -v.v.y);
      const h = v.p.y - hoverY, an = aNet();
      if (an < 0.5 || h - 1.0 <= v.v.y * v.v.y / (2 * 0.6 * an)) { M.setPhase('BRAKE', 'Landing burn: fan to 100 %, exhaust vanes take over'); markAll(solidT, 'brake'); }
    } else if (ph === 'SPOOL UP') {
      v.T = Math.min(D.W * 0.95, D.Tinst * 0.95, v.T + 4.5 * dt);
      if (M.phaseT > 2) {
        if (D.TW < 1.1) { M.setPhase('NO LIFT', `T/W ${D.TW.toFixed(2)} is below 1.1: not enough margin to climb and steer. Stays on the stand.`); M.running = false; v.T = 0; }
        else { M.setPhase('CLIMB', `Thrust ${(D.Tinst / G).toFixed(2)} kg, weight ${D.mHop.toFixed(2)} kg, T/W ${D.TW.toFixed(1)}`); markAll(M.t, 'lift-off'); }
      }
    } else if (ph === 'CAUGHT') {
      v.T *= Math.exp(-2.5 * dt);
      v.p.set(0, CG_CAUGHT, CATCH_XZ.z); v.v.set(0, 0, 0); v.u.lerp(Y, Math.min(1, dt * 3)).normalize();
      if (M.phaseT > 3) M.running = false;
    } else if (!['READY', 'NO LIFT', 'CRASH'].includes(ph)) {
      const cfg = { maxTilt: 12 * DEG, Tmin: 0.5, Tmax: D.Tinst, k: kNow, spool: 8, turn: 8 * clamp(D.vaneF(D.W) / 2.9, 0.3, 1.5) };
      if (ph === 'BRAKE') {
        const h = v.p.y - hoverY, an = Math.max(0.3, aNet());
        const vdy = -Math.sqrt(2 * 0.6 * an * Math.max(0, h));
        const aDes = guidance(v.p, v.v, new V3(0, hoverY, CATCH_XZ.z), { kp: 0.5, kv: 1.5, vh: 2 });
        aDes.y = (vdy - v.v.y) * 3;
        flyStep(v, aDes, cfg, dt, gust);
        if (h < 0.6 && Math.abs(v.v.y) < 0.4) M.setPhase('RETURN', 'Hovering on the fan: back over the tower, exhaust vanes steer');
      } else {
        const ft = flightTarget();
        if (ft) flyStep(v, guidance(v.p, v.v, ft[0], ft[1]), cfg, dt, gust);
      }
      const hd = Math.hypot(v.p.x - CATCH_XZ.x, v.p.z - CATCH_XZ.z), hs = Math.hypot(v.v.x, v.v.z);
      if (ph === 'CLIMB' && v.p.y > hoverY - 0.02 && Math.abs(v.v.y) < 0.08) M.setPhase('TRANSLATE', 'Slow hover: 4 exhaust vanes steer');
      if ((ph === 'TRANSLATE' || ph === 'RETURN') && hd < 0.008 && hs < 0.02 && Math.abs(v.p.y - hoverY) < 0.03 && Math.abs(v.v.y) < 0.05) {
        M.setPhase('DESCENT', 'Descending over the catch point. Arms open, grid fins out'); armTarget = 1; finTarget = 1;
      }
      if (['DESCENT', 'CATCH', 'SETTLE'].includes(ph)) {
        // precision hold over the catch point (optical flow + range sensor); arms also centre the body
        const k = Math.min(1, dt * 2.5); v.p.x += (CATCH_XZ.x - v.p.x) * k; v.p.z += (CATCH_XZ.z - v.p.z) * k;
        const nose = v.p.y + NOSE, pin = v.p.y + PIN;
        if (!sensed && nose < 0.8) { sensed = true; M.label = 'Body sensor sees the Hopper'; }
        if (ph === 'DESCENT' && pin < SENSOR_HI) { M.setPhase('CATCH', 'Pin sensor sees the catch pins: arms close under them'); armTarget = 0; markAll(A ? M.t - 3 : M.t, 'arms close'); }
        if (ph === 'CATCH' && arm < 0.01) M.setPhase('SETTLE', 'Pins settle onto the arms');
        if (ph === 'SETTLE' && pin <= PIN_REST) { v.p.y = CG_CAUGHT; v.v.set(0, 0, 0); M.setPhase('CAUGHT', 'Caught on its pins. Motor off.'); }
      }
      // ground: no legs, so touching the ground in flight is a crash; resting on the stand before lift-off
      const nearPad = Math.hypot(v.p.x, v.p.z + params.values.dist) < 0.05;
      const floor = !A && nearPad ? startY : CG_H;
      if (v.p.y < floor) {
        if (v.v.y < -1.5) { M.setPhase('CRASH', `Hit the ground at ${(-v.v.y).toFixed(1)} m/s: not enough thrust to brake`); M.running = false; }
        v.p.y = floor; v.v.y = Math.max(0, v.v.y);
      }
    }
    if (['FALL'].includes(ph) && v.p.y < CG_H) { M.setPhase('CRASH', `Hit the ground at ${(-v.v.y).toFixed(1)} m/s`); M.running = false; v.p.y = CG_H; }
    // steering forces: vanes from exhaust pressure, grid fins from airspeed (both at the current deflection)
    const uAct = clamp(vaneMax / (params.values.vane * DEG), 0, 1);
    Fvane = uAct * D.vaneF(v.T);
    Fgrid = uAct * finDep * D.finF(v.v.length());
    if (A && !B.attached) boosterStep(dt);
    Efan += D.fanP(v.T) * dt;
    effects(dt);
    const tt = A ? M.t - 3 : M.t;
    if (ph !== 'CAUGHT' || M.phaseT < 3) trace.add(v.p, tt);
    sampT -= dt;
    if (graphs && sampT <= 0) {
      sampT = 0.05;
      graphs[0].add(tt, [Math.max(0, v.p.y - CG_H)]);
      graphs[1].add(tt, [v.v.y]);
      graphs[2].add(tt, A ? [v.T, Tsolid] : [v.T, D.W]);
      graphs[3].add(tt, [Fvane, Fgrid]);
    }
  }

  function markAll(t, txt) { if (graphs) for (const g of graphs) g.mark(t, txt); }
  function stage() {
    M.setPhase('STAGING', 'Stage 1 drops away');
    hop.updateMatrixWorld(true); scene.attach(booster);
    B.attached = false; B.p.copy(booster.position); B.v.copy(v.v); B.deployT = D.motor.burn + D.motor.delay;
    v.m = D.mHop;
  }
  function boosterStep(dt) {
    const ud = booster.userData;
    if (B.landed) {
      B.tip = Math.min(1, B.tip + dt * 1.6);
      booster.quaternion.setFromAxisAngle(new V3(1, 0, 0), smooth(B.tip) * Math.PI / 2);
      booster.position.set(B.p.x, 0.041 * smooth(B.tip) + 0.483 * (1 - smooth(B.tip)), B.p.z);
      ud.streamer.visible = B.tip < 0.5;
      return;
    }
    const deployed = solidT >= B.deployT;
    if (deployed && !ud.streamer.visible) { ud.streamer.visible = true; ud.streamer.scale.y = 0.01; if (M.phase === 'COAST' || M.phase === 'FALL') M.label = `Booster streamer out (T+${B.deployT.toFixed(1)} s): it drifts down`; }
    const k = deployed ? 0.095 : 0.004;
    const sp = B.v.length();
    B.v.y -= G * dt; B.v.addScaledVector(B.v, -k * sp / D.mBoost * dt);
    B.v.x += 0.3 * dt; // light breeze
    B.p.addScaledVector(B.v, dt);
    if (deployed) ud.streamer.scale.y = Math.min(1, ud.streamer.scale.y + dt * 2);
    if (B.p.y < 0.483) { B.p.y = 0.483; B.v.set(0, 0, 0); B.landed = true; }
    booster.position.copy(B.p);
  }

  const tmpV = new V3();
  function effects(dt) {
    const f = v.T / D.Tinst;
    if (v.T > 0.5 && M.phase !== 'CAUGHT') {
      const dn = v.u.clone().multiplyScalar(-1);
      const ex = v.p.clone().addScaledVector(v.u, A && B.attached ? ly(-75) : ly(0));
      if (A && B.attached) {      // exhaust escapes sideways through the open strut cage
        fx.jet.stream(220 * f, dt, () => { const a = Math.random() * 6.283; return [ex, new V3(Math.cos(a) * 5, -1, Math.sin(a) * 5).add(v.v), 0.8]; });
      } else fx.jet.stream(160 * f, dt, () => [ex, dn.clone().multiplyScalar(9).add(v.v), 0.9]);
    }
    if (A && Tsolid > 0) {
      const nz = v.p.clone().add(new V3(0, ly(-250), 0));
      fx.fire.stream(300, dt, () => [nz, new V3(0, -12, 0).add(v.v), 1.2]);
      fx.smoke.stream(120, dt, () => [nz.clone().add(new V3(0, -0.1, 0)), new V3(0, -4, 0).add(tmpV.copy(v.v).multiplyScalar(0.2)), 1.2]);
    }
  }

  function sync(dt) {
    v.sync();
    // vanes + grid fins: deflect against the attitude error (powered) or along the steering command (fall)
    const vmax = params.values.vane * DEG;
    const e = v.cmdDir && M.phase !== 'FALL' ? v.cmdDir.clone().sub(v.u).multiplyScalar(4) : steer.clone().multiplyScalar(vmax);
    e.add(gust.clone().multiplyScalar(0.06));
    const on = v.T > 0.3 && !['CAUGHT', 'NO LIFT', 'CRASH', 'READY'].includes(M.phase);
    vaneMax = 0;
    const k12 = Math.min(1, (dt || 1) * 12);
    hop.userData.vanes.forEach((vn, k) => {
      const a = k * Math.PI / 2, t = new V3(-Math.sin(a), 0, Math.cos(a));
      const tw = on ? 2.5 * DEG * Math.sin(M.t * (5 + k * 1.3) + k) : 0;
      const target = on ? clamp(e.dot(t) + tw, -vmax, vmax) : 0;
      delta[k] += (target - delta[k]) * k12;
      vn.rotation.x = delta[k]; hop.userData.horns[k].rotation.x = delta[k];
      vaneMax = Math.max(vaneMax, Math.abs(delta[k]));
    });
    hop.userData.gridFins.forEach((gf, k) => {
      const a = Math.PI / 4 + k * Math.PI / 2, t = new V3(-Math.sin(a), 0, Math.cos(a));
      const target = on && finDep > 0.95 ? clamp(-e.dot(t), -20 * DEG, 20 * DEG) : 0;
      gdelta[k] += (target - gdelta[k]) * k12;
      gf.steer.rotation.x = gdelta[k];
    });
    hop.userData.setGridFins(smooth(finDep), params.values.fin);
    const f = v.T / D.Tinst;
    exhaust.visible = v.T > 0.5 && !(A && B.attached) && !['CAUGHT', 'NO LIFT'].includes(M.phase);
    exhaust.scale.y = 0.08 + 0.32 * f; exhaust.material.opacity = 0.03 + 0.07 * f;
    tower.userData.setArms(arm);
    meas.visible = hopDims.visible = opt.meas; trace.visible = opt.meas;
    for (const m of site.userData.meas || []) m.visible = opt.meas;
    if (A) booster.children[booster.children.length - 1].visible = opt.meas;
    const sp = v.v.length();
    vArrow.update(v.p, v.v, opt.meas ? (A ? Math.min(0.9, 0.12 + sp * 0.03) : sp * 0.8) : 0, sp.toFixed(2) + ' m/s', A ? 0.13 : 0.01);
    const tilt = v.tiltDeg();
    tiltArc.visible = opt.meas && v.T > 0.5;
    if (tiltArc.line.visible) tiltArc.update(v.p.clone().addScaledVector(v.u, ly(500)), Y, v.u, 0.07, 'tilt ' + tilt.toFixed(1) + '°');
    vaneArc.visible = opt.meas && v.T > 0.5 && explodeE < 0.1;
    if (vaneArc.line.visible) {
      const c = v.p.clone().addScaledVector(v.u, ly(0)), dn = v.u.clone().negate();
      const d1 = dn.clone().applyAxisAngle(new V3(1, 0, 0), vaneMax);
      vaneArc.update(c, dn, d1, 0.06, 'vane ' + (vaneMax / DEG).toFixed(1) + '°');
    }
    const s = tower.userData.sensors, near = v.p.y > 0.5 && Math.hypot(v.p.x, v.p.z - CATCH_XZ.z) < 0.05;
    s[0].beam.visible = near && v.p.y + NOSE < 0.8 + 0.02;
    s[1].beam.visible = near && v.p.y + PIN < SENSOR_HI + 0.005;
    if (gust.length() > 0.05) {
      gustArrow.visible = true; gustArrow.setDirection(gust.clone().normalize());
      gustArrow.position.copy(v.p).addScaledVector(gust.clone().normalize(), -0.45);
      gustArrow.setLength(0.15 + gust.length() * 0.4, 0.06, 0.035);
    } else gustArrow.visible = false;
  }

  function visual(dt) {
    for (const k in fx) fx[k].update(dt);
    fanSpin += dt * 30 * Math.sqrt(v.T / D.Tinst);
    hop.userData.rotor.rotation.y = fanSpin;
    const et = opt.explode ? 1 : 0;
    explodeE += clamp(et - explodeE, -1.5 * (dt || 0.016), 1.5 * (dt || 0.016));
    hop.userData.explode(smooth(explodeE));
    if (A) {
      for (const l of booster.userData.labels) l.visible = explodeE > 0.6;
      if (B.attached) booster.position.y = -0.09 * smooth(explodeE);
      const ud = booster.userData;
      if (ud.flame.visible) { const fl = 0.85 + 0.3 * Math.random(); ud.flame.scale.set(1, fl, 1); }
      if (ud.streamer.visible) {
        const p = ud.streamer.geometry.attributes.position, base = ud.streamerBase;
        for (let i = 0; i < p.count; i++) { const yy = base[i * 3 + 1]; p.array[i * 3 + 2] = Math.sin(yy * 7 - M.t * 9) * 0.04 * yy; }
        p.needsUpdate = true;
      }
    }
    sync(dt);
  }

  function launch() {
    if (M.phase === 'READY' && !M.running) {
      M.running = true;
      if (A) M.setPhase('HOT START', 'Hot staging: fan runs before lift-off');
      else M.setPhase('SPOOL UP', `Fan spins up: ${D.hoverI.toFixed(0)} A, ${D.hoverP.toFixed(0)} W at hover`);
    } else if (['CAUGHT', 'NO LIFT', 'CRASH'].includes(M.phase) && !M.running) { reset(); launch(); }
    else M.running = !M.running;
  }

  function renderMass() {
    if (!massEl) return;
    const r = D.rows, est = '<span class="est">est.</span>';
    massEl.innerHTML = `<div class="lbl">Mass budget (grams, design 22 Dec)</div><table class="mass">${r.map(x => `<tr><td>${x[0]}${x[2] ? est : ''}</td><td>${x[1]}</td></tr>`).join('')}
      <tr><td style="color:#8a9099;text-decoration:line-through">Catch collar Ø140, 4 legs + sockets</td><td style="color:#8a9099">−50</td></tr>
      <tr class="tot"><td>Hopper total</td><td>${D.gHop}</td></tr><tr><td>With 10 % margin</td><td>${Math.round(D.gHop * 1.1)}</td></tr>
      ${A ? `<tr><td>Booster structure + ${params.values.motor} motor</td><td>${Math.round(D.mBoost * 1000)}</td></tr><tr class="tot"><td>1A stack</td><td>${Math.round(D.mStack * 1000)}</td></tr>` : ''}
      <tr><td>Limit</td><td>1,500</td></tr></table>`;
  }

  // ---- parameters panel ----
  const p = params, motorChoices = Object.keys(MOTORS).map(k => [k, k + (MOTORS[k].rule ? (k[0] === 'F' ? ' (certification)' : ' (check rules)') : '')]);
  p.defs = [
    { k: 'cells', label: 'Battery cells', choices: [3, 4, 5, 6].map(n => [n, `${n}S · ${(n * 3.7).toFixed(1)} V`]) },
    { k: 'mah', label: 'Battery capacity', min: 850, max: 3000, step: 50, unit: 'mAh' },
    { k: 'edf', label: 'Ducted fan (EDF)', choices: [[50, '50 mm (est.)'], [64, '64 mm (est.)'], [70, '70 mm (PLAN)'], [80, '80 mm (est.)']] },
    { k: 'loss', label: 'Duct + intake loss', min: 5, max: 40, step: 1, unit: '%' },
    { k: 'body', label: 'Printed body mass', min: 100, max: 350, step: 5, unit: 'g' },
    { k: 'payload', label: 'Payload mass', min: 0, max: 300, step: 10, unit: 'g' },
    { k: 'vane', label: 'Vane max angle', min: 5, max: 30, step: 1, unit: '°' },
    { k: 'fin', label: 'Grid-fin size', min: 25, max: 60, step: 1, unit: 'mm' },
    { k: 'gust', label: 'Wind gusts', min: 0, max: 8, step: 0.5, unit: 'm/s' },
    A ? { k: 'dist', label: 'Rod to tower', min: 5, max: 20, step: 1, unit: 'm' } : { k: 'dist', label: 'Pad to tower', min: 0.6, max: 1.8, step: 0.1, unit: 'm' },
  ];
  if (A) p.defs.push({ k: 'motor', label: 'Solid motor (stage 1)', choices: motorChoices }, { k: 'sep', label: 'Separation after burn-out', min: 0, max: 2, step: 0.1, unit: 's' });
  p.derived = () => {
    const d = design(p.values, A), P = p.values, f = EDF[P.edf], rows = [], warn = [];
    rows.push(['Battery', `${P.cells}S ${d.V.toFixed(1)} V, ${Math.round(d.mBat)}`, 'g', true]);
    rows.push(['Fan thrust bare / installed', `${(d.Tbare / G * 1000).toFixed(0)} / ${(d.Tinst / G * 1000).toFixed(0)}`, 'g', P.edf !== 70 || P.cells !== 6]);
    rows.push(['Hopper mass', d.gHop, 'g', true, d.mHop > 1.5]);
    if (A) rows.push(['1A stack mass', Math.round(d.mStack * 1000), 'g', true, d.mStack > 1.5]);
    rows.push(['Thrust-to-weight (fan)', d.TW.toFixed(2), '', true, d.TW < 1.1]);
    rows.push(['Hover power / current', `${d.hoverP.toFixed(0)} W / ${d.hoverI.toFixed(0)}`, 'A', true]);
    rows.push(['Full-throttle current', `${d.Imax.toFixed(0)} A = ${d.C.toFixed(0)}`, 'C', true, d.Imax > 90 || d.C > 100]);
    rows.push(['Hover time (80 % of pack)', d.TW < 1 ? '–' : d.hoverMin.toFixed(1), 'min', true]);
    rows.push(['Vane side force at hover', d.vaneF(d.W).toFixed(2), 'N', true]);
    rows.push(['Grid-fin force at 20 m/s / 0.3 m/s', `${d.finF(20).toFixed(2)} / ${d.finF(0.3).toFixed(4)}`, 'N', true]);
    if (A) {
      const M = d.motor;
      rows.push([`${P.motor}: impulse, burn, peak`, `${M.I} N·s, ${M.burn} s, ${M.peak}`, 'N', true]);
      rows.push(['Predicted burn-out', `${d.apex.hb.toFixed(0)} m, ${d.apex.vb.toFixed(0)}`, 'm/s', true]);
      rows.push(['Predicted apogee', d.apex.h.toFixed(0), 'm', true, d.apex.h > 120]);
      if (M.rule) warn.push(M.rule + '.');
      if (d.apex.h > 120) warn.push(`Apogee ${d.apex.h.toFixed(0)} m: too high for a school field; needs an airspace clearance.`);
      if (d.mStack > 1.5) warn.push(`Over the 1.5 kg limit: stack ${d.mStack.toFixed(2)} kg.`);
    }
    rows.push(['Tower height (fixed)', '1.00', 'm']);
    if (d.TW < 1.1) warn.push(`Won't lift: fan T/W ${d.TW.toFixed(2)} is below 1.1 (no margin to climb and steer).`);
    if (d.mHop > 1.5) warn.push(`Over the 1.5 kg limit: Hopper ${d.mHop.toFixed(2)} kg.`);
    if (P.cells > f.cells) warn.push(`Over-voltage: the ${P.edf} mm fan is rated ${f.cells}S. ${P.cells}S will overheat the motor.`);
    if (P.edf === 80) warn.push('80 mm fan housing (≈ 85 mm) does not fit the Ø82 body: needs a Ø92 body (est.).');
    if (d.Imax > 90) warn.push(`Full-throttle current ${d.Imax.toFixed(0)} A is above the 90 A ESC.`);
    else if (d.C > 100) warn.push(`Battery needs ${d.C.toFixed(0)}C: above 100C packs. Use more mAh.`);
    if (P.vane > 25) warn.push('Vanes stall above about 25° (est.): extra angle gives no extra force.');
    if (P.gust > 0 && d.gustF > 0.5 * d.vaneF(d.W)) warn.push(`Gust force ${d.gustF.toFixed(2)} N is more than half the vane force: catch will be unreliable.`);
    return { rows, warn, note: 'Fixed fan: thrust ∝ V², power ∝ V³ (est.). Anchor 70 mm / 6S = 2300 g at 70 A (PLAN 1.2). Battery mass ∝ cells × mAh from 6S 1500 = 250 g. Applies on Reset / next Launch.' };
  };

  reset();
  const options = [{ label: 'Measurements and traces', get: () => opt.meas, set: x => { opt.meas = x; } }, { label: 'Exploded view (printed parts)', get: () => opt.explode, set: x => { opt.explode = x; return x ? 'Close' : null; } }];
  return {
    scene, dynamicNear: true, params,
    caption: '<b>Fast descent: grid fins steer. Slow hover and catch: exhaust vanes steer.</b>' + (A
      ? 'Miniature of a two-stage launch with hot staging and a tower catch (Starship / Super Heavy): a solid booster kicks the fan-powered Hopper up, drops away on a streamer; the Hopper falls tail-first steering with 4 grid fins, brakes on its fan and is caught by its pins in the printed tower arms.'
      : 'Miniature of a tower catch (SpaceX Super Heavy): one ducted fan inside the body, 4 vanes in the exhaust steer it, 4 grid fins open for descent, and two printed "chopstick" arms close under its 2 catch pins.'),
    launch, reset, step, visual,
    get phase() { return M.phase; }, get label() { return M.label; },
    get time() { return A ? M.t - 3 : M.t; }, get running() { return M.running; },
    get _state() { return { y: v.p.y, z: v.p.z, Fvane, Fgrid, maxFall, apex: B.apex, D }; },
    followPos: () => v.p.clone(),
    presets: A ? {
      Wide: () => ({ pos: new V3(42, 24, 12), target: new V3(0, 20, -5) }),
      Follow: () => ({ follow: true, offset: new V3(1.5, 0.35, -1.9) }),
      Close: () => ({ follow: true, offset: new V3(0.42, 0.06, -0.52) }),
    } : {
      Wide: () => ({ pos: new V3(2.15, 1.4, -2.35), target: new V3(0, 0.72, -0.5) }),
      Follow: () => ({ follow: true, offset: new V3(0.85, 0.12, -1.05) }),
      Close: () => ({ follow: true, offset: new V3(0.4, 0.05, -0.5) }),
    },
    defaultPreset: 'Follow',
    options,
    mountGraphs(el) {
      const tm = A ? 20 : 15;
      graphs = [
        new TimePlot(el, { title: 'Altitude (vane ring)', unit: 'm', series: [{ name: 'alt', color: COL.accent }], yMin: 0, tMin: tm }),
        new TimePlot(el, { title: 'Vertical speed', unit: 'm/s', series: [{ name: 'vz', color: COL.accent }], tMin: tm }),
        new TimePlot(el, { title: 'Thrust', unit: 'N', series: A ? [{ name: 'fan', color: COL.accent }, { name: 'solid', color: COL.warm }] : [{ name: 'fan', color: COL.accent }, { name: 'weight', color: COL.grey, dash: true }], yMin: 0, tMin: tm }),
        new TimePlot(el, { title: 'Steering side force', unit: 'N', series: [{ name: 'vanes', color: COL.warm }, { name: 'grid fins', color: COL.accent }], yMin: 0, yMax: 0.3, tMin: tm }),
      ];
    },
    drawGraphs() { if (graphs) for (const g of graphs) g.draw(); },
    get _graphs() { return graphs; },
    mountPanel(el) { massEl = el; renderMass(); },
    hud() {
      const m = A && B.attached ? D.mStack : D.mHop, fan = v.T;
      const pct = clamp(100 * (1 - Efan / 3600 / (D.V * D.Ah)), 0, 100);
      const rows = [
        ['Altitude (vane ring)', Math.max(0, v.p.y - CG_H).toFixed(A ? 1 : 2), 'm'],
        ['Speed', v.v.length().toFixed(2), 'm/s'],
        ['Mass', m.toFixed(2), 'kg', undefined, true],
        ['Fan thrust', (fan / G).toFixed(2), 'kgf', undefined, true],
      ];
      if (A) rows.push(['Solid motor thrust', Tsolid.toFixed(1), 'N']);
      rows.push(['T/W', ((fan + Tsolid) / (m * G)).toFixed(2), ''],
        ['Fan power', D.fanP(fan).toFixed(0), 'W', undefined, true],
        ['Fan current', (D.fanP(fan) / D.V).toFixed(1), 'A', undefined, true],
        ['Battery', pct.toFixed(0), '%', pct / 100, true],
        ['Vane force', Fvane.toFixed(2), 'N', undefined, true],
        ['Grid-fin force', Fgrid.toFixed(2), 'N', undefined, true],
        ['Steering by', Fvane + Fgrid < 0.005 ? '–' : Fgrid > Fvane ? 'grid fins' : 'vanes', '']);
      return rows;
    },
  };
}
