// Project 3: Sun-to-Earth power beam on the table (PLAN.md 3.2-3.4, 3.11 SIM SPEC).
import * as THREE from 'three';
import { V3, MAT, clamp, smooth, DEG, mesh, pla, makeLab, makeLabel, canvasTex, Mission, makeTag, dimLine, Arc, ACCENT, WARM } from './common.js';
import { TimePlot, CustomPlot, COL } from './graphs.js';
import { buildTable, to3, H } from './orbit.js';

const P = (X, Y, Z) => to3(X / 1000, Y / 1000, Z / 1000, false);
const BEAM_PLAN = { lampW: 100, lampD: 400, panelA: 223, eff: 15, ledW: 0.77, wl: 660, div: 1.9, earthD: 580, cap: 2.5 };
const CELL_A = 0.053 * 0.03;
// PLAN 3.3 chain, scaled: irradiance ∝ lamp power / distance² (60 W/m² at 100 W, 0.4 m); spot Ø = 20 mm lens + 2·d·tan(divergence) (60 mm at 0.6 m);
// storage 75 % of panel; LED driver draws 1.8 x LED power; light out 39 % (660 nm) / 35 % (850 nm, est.); Earth cell 20 % at 660 nm / 24 % at 850 nm (est.).
function beamDesign(P) {
  const irr = 58.4 * (P.lampW / 100) * (0.4 / (P.lampD / 1000)) ** 2, light = irr * P.panelA * 1e-4, panelW = light * P.eff / 100, store = panelW * 0.75;
  const E = 8 * P.cap, eLow = 4.5 * P.cap, ledOut = P.ledW * (P.wl === 660 ? 0.39 : 0.35), inSpot = ledOut * 0.567;
  const spotD = 0.02 + 2 * (P.earthD / 1000) * Math.tan(P.div * DEG), frac = Math.min(1, CELL_A / (Math.PI * spotD * spotD / 4));
  const onCell = inSpot * frac, earthW = onCell * (P.wl === 660 ? 0.2 : 0.24), draw = P.ledW * 1.82;
  return { irr, light, panelW, store, E, eLow, ledOut, inSpot, spotD, frac, onCell, earthW, draw, chargeT: E / store, fireT: E / draw, e2e: earthW / P.lampW * 100,
    chain: [['Lamp, electrical', P.lampW], ['Lamp light out', P.lampW * 0.3], ['Light on the panel', light], ['Panel electricity', panelW], ['Into storage', store],
      ['LED electrical (burst)', P.ledW], [(P.wl === 660 ? 'Red' : 'IR') + ' light out', ledOut], ['Light in the spot', inSpot], ['Light on Earth cell', onCell], ['Electricity at Earth', earthW]] };
}

export function createBeamScene() {
  const scene = new THREE.Scene();
  const lab = makeLab(scene, { center: new V3(0, H, 0), size: 0.9, dim: true }); lab.sun.castShadow = false;
  buildTable(scene, { ramp: false });

  // Sun: floodlight on its side, face toward -X
  const sun = new THREE.Group(); sun.position.copy(P(1180, 400, 120)); scene.add(sun);
  const box = mesh(new THREE.BoxGeometry(0.06, 0.14, 0.18), MAT.black); sun.add(box);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.13), new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xfff0d0, emissiveIntensity: 2.2 })); face.rotation.y = -Math.PI / 2; face.position.x = -0.0305; sun.add(face);
  for (let i = -3; i <= 3; i++) { const fin = mesh(new THREE.BoxGeometry(0.012, 0.13, 0.004), MAT.dark); fin.position.set(0.036, 0, i * 0.024); sun.add(fin); }
  const cradle = mesh(new THREE.BoxGeometry(0.08, 0.05, 0.2), pla(0x3b3e44, 0.05)); cradle.position.y = -0.095; sun.add(cradle);
  const spot = new THREE.SpotLight(0xffe7c4, 3.2, 0, 50 * DEG, 0.7, 1.0); spot.position.copy(P(1148, 400, 120)); spot.target.position.copy(P(400, 400, 60));
  spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0004; spot.shadow.radius = 5; spot.shadow.camera.near = 0.02; spot.shadow.camera.far = 2;
  scene.add(spot, spot.target);
  const cg = new THREE.ConeGeometry(0.55, 1.0, 40, 1, true); cg.rotateZ(Math.PI / 2); cg.translate(-0.5, 0, 0);
  const lightCone = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.035, depthWrite: false, side: THREE.DoubleSide })); lightCone.position.copy(P(1148, 400, 120)); scene.add(lightCone);
  const sl = makeLabel('SUN: LED floodlight on its side'); sl.position.copy(P(1150, 400, 230)); scene.add(sl);
  const sunPole = mesh(new THREE.CylinderGeometry(0.01, 0.01, 1, 10), MAT.steel); scene.add(sunPole);
  const sunFoot = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.012, 24), MAT.dark); scene.add(sunFoot);

  // Helios
  const base = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 48), pla(0x3b3e44, 0.03)); base.position.copy(P(750, 400, 15)); scene.add(base);
  const body = new THREE.Group(); body.position.copy(P(750, 400, 30)); scene.add(body);
  const shell = mesh(new THREE.BoxGeometry(0.08, 0.1, 0.08), pla(0xecebe6, 0.1)); shell.position.y = 0.05; body.add(shell);
  const goldM = new THREE.MeshStandardMaterial({ color: 0xc99a3a, metalness: 0.9, roughness: 0.35 });
  for (const s of [1, -1]) { const gp = mesh(new THREE.PlaneGeometry(0.066, 0.08), goldM, false); gp.position.set(s * 0.0405, 0.05, 0); gp.rotation.y = s * Math.PI / 2; body.add(gp); }
  // cap bank window on the +z face (toward the viewer at the start) with 2 blue caps and a gauge
  const win = mesh(new THREE.PlaneGeometry(0.05, 0.04), MAT.black, false); win.position.set(0, 0.065, 0.0405); body.add(win);
  for (const x of [-0.009, 0.009]) { const cap = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.025, 16), new THREE.MeshStandardMaterial({ color: 0x2b5fbf, roughness: 0.4 })); cap.position.set(x, 0.065, 0.046); body.add(cap); }
  const gaugeBg = mesh(new THREE.PlaneGeometry(0.05, 0.008), new THREE.MeshBasicMaterial({ color: 0x30343a }), false); gaugeBg.position.set(0, 0.036, 0.0406); body.add(gaugeBg);
  const gaugeFill = mesh(new THREE.PlaneGeometry(0.05, 0.008), new THREE.MeshBasicMaterial({ color: 0x3f9d55 }), false); gaugeFill.position.set(0, 0.036, 0.0408); body.add(gaugeFill);
  // solar wing on an arm (local -z), normal = local +x; tilts about the arm axis
  const arm = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 8), MAT.steel); arm.rotation.x = Math.PI / 2; arm.position.set(0, 0.08, -0.06); body.add(arm);
  const wing = new THREE.Group(); wing.position.set(0, 0.08, -0.11); body.add(wing);
  const cells = canvasTex(135, 165, (c) => { c.fillStyle = '#16264d'; c.fillRect(0, 0, 135, 165); c.strokeStyle = '#b8c0cc'; c.lineWidth = 1; for (let x = 0; x <= 135; x += 22.5) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 165); c.stroke(); } for (let y = 0; y <= 165; y += 20.6) { c.beginPath(); c.moveTo(0, y); c.lineTo(135, y); c.stroke(); } });
  const plate = mesh(new THREE.BoxGeometry(0.005, 0.165, 0.135), [MAT.dark, MAT.dark, MAT.dark, MAT.dark, MAT.dark, MAT.dark]); wing.add(plate);
  const face1 = mesh(new THREE.PlaneGeometry(0.135, 0.165), new THREE.MeshStandardMaterial({ map: cells, roughness: 0.25, metalness: 0.3 }), false); face1.rotation.y = Math.PI / 2; face1.position.x = 0.0026; wing.add(face1);
  // emitter: pan base on top, tilt yoke, LED tube + class 2 laser side by side
  const pan = new THREE.Group(); pan.position.y = 0.1; body.add(pan);
  const panBase = mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.012, 24), MAT.dark); panBase.position.y = 0.006; pan.add(panBase);
  const tilt = new THREE.Group(); tilt.position.y = 0.035; pan.add(tilt);
  for (const s of [1, -1]) { const y = mesh(new THREE.BoxGeometry(0.01, 0.03, 0.004), MAT.dark); y.position.set(0, -0.012, s * 0.02); pan.add(y); y.position.y = 0.022; }
  const tube = mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.065, 24), MAT.black); tube.rotation.z = -Math.PI / 2; tilt.add(tube);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.012, 24), new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xc0141c, emissiveIntensity: 0 })); lens.rotation.y = Math.PI / 2; lens.position.x = 0.0326; tilt.add(lens);
  const laser = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.02, 12), MAT.steel); laser.rotation.z = -Math.PI / 2; laser.position.set(0.02, 0.019, 0); tilt.add(laser);
  const hl = makeLabel('HELIOS: panel, supercaps, emitter'); hl.position.copy(P(750, 400, 330)); scene.add(hl);

  // Earth station (all parts in earthRig, moved by the Earth-distance parameter)
  const earthRig = new THREE.Group(); scene.add(earthRig);
  const earthT = canvasTex(256, 128, (c) => { c.fillStyle = '#2a5d9e'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#4f8a4a'; for (const [x, y, r] of [[40, 40, 22], [70, 70, 16], [150, 45, 28], [190, 80, 18], [120, 95, 12], [220, 30, 14]]) { c.beginPath(); c.ellipse(x, y, r * 1.4, r, 0.3, 0, 6.3); c.fill(); } });
  const earth = mesh(new THREE.SphereGeometry(0.075, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ map: earthT, roughness: 0.7 })); earth.position.copy(P(150, 400, 0)); earthRig.add(earth);
  const cellG = new THREE.Group(); cellG.position.copy(P(170, 400, 95)); cellG.rotation.z = -45 * DEG; earthRig.add(cellG); // faces +X, 45 deg up
  const cellM = mesh(new THREE.BoxGeometry(0.003, 0.03, 0.053), [MAT.dark, MAT.dark, MAT.dark, MAT.dark, MAT.dark, MAT.dark]); cellG.add(cellM);
  const cellFace = mesh(new THREE.PlaneGeometry(0.053, 0.03), new THREE.MeshStandardMaterial({ map: canvasTex(53, 30, (c) => { c.fillStyle = '#1b2c58'; c.fillRect(0, 0, 53, 30); c.strokeStyle = '#9aa6bd'; for (let x = 0; x < 53; x += 6.6) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 30); c.stroke(); } }), roughness: 0.3 }), false);
  cellFace.rotation.y = Math.PI / 2; cellFace.position.x = 0.0016; cellG.add(cellFace);
  const spotDisc = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), new THREE.MeshBasicMaterial({ color: 0xd0202a, transparent: true, opacity: 0, depthWrite: false })); spotDisc.rotation.y = Math.PI / 2; spotDisc.position.x = 0.0022; cellG.add(spotDisc);
  const stand = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8), MAT.dark); stand.position.copy(P(165, 400, 75)); earthRig.add(stand);
  const cityM = new THREE.MeshStandardMaterial({ color: 0x8a8d92, emissive: 0xff2020, emissiveIntensity: 0, roughness: 0.3 });
  const city = mesh(new THREE.SphereGeometry(0.004, 16, 10), cityM); city.position.copy(P(150, 430, 80)); earthRig.add(city);
  const cityStem = mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.012, 6), MAT.dark); cityStem.position.copy(P(150, 430, 72)); earthRig.add(cityStem);
  const cityLight = new THREE.PointLight(0xff3030, 0, 0.25, 2); cityLight.position.copy(P(150, 430, 88)); earthRig.add(cityLight);
  const back = mesh(new THREE.BoxGeometry(0.003, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 1 })); back.position.copy(P(60, 400, 100)); earthRig.add(back);
  const el = makeLabel('EARTH: PV cell + LED "city"'); el.position.copy(P(150, 400, 230)); earthRig.add(el);

  // beams
  const aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]), new THREE.LineBasicMaterial({ color: 0xff2a2a })); scene.add(aimLine);
  const aimDot = mesh(new THREE.SphereGeometry(0.0025, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3a3a }), false); scene.add(aimDot);
  const beamGeo = r => { const g = new THREE.CylinderGeometry(r, 0.01, 1, 32, 1, true); g.rotateZ(-Math.PI / 2); g.translate(0.5, 0, 0); return g; };
  const beam = new THREE.Mesh(beamGeo(0.03), new THREE.MeshBasicMaterial({ color: 0xb0141e, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide })); scene.add(beam);

  // measurement overlays
  const meas = new THREE.Group(); scene.add(meas);
  const dyn = new THREE.Group(); meas.add(dyn);
  meas.add(dimLine(P(690, 470, 1), P(810, 470, 1), 'Ø120', new V3(0, 0, -1), { tagOffset: -0.015 }));
  earthRig.add(dimLine(P(75, 300, 1), P(225, 300, 1), 'Ø150', new V3(0, 0, 1), { tagOffset: 0.015 }));
  const beamTag = makeTag('', '#8f1a1a', 0.015); scene.add(beamTag);
  const panelArc = new Arc(scene, WARM), aimArc = new Arc(scene, ACCENT);

  const M = new Mission();
  const opt = { meas: true };
  const params = { values: Object.assign({}, BEAM_PLAN), defaults: Object.assign({}, BEAM_PLAN), defs: [
    { k: 'lampW', label: 'Lamp power ("Sun")', min: 20, max: 200, step: 5, unit: 'W' },
    { k: 'lampD', label: 'Lamp to satellite', min: 250, max: 800, step: 10, unit: 'mm' },
    { k: 'panelA', label: 'Solar panel area', min: 50, max: 600, step: 5, unit: 'cm²' },
    { k: 'eff', label: 'Panel efficiency', min: 5, max: 25, step: 1, unit: '%' },
    { k: 'ledW', label: 'Emitter LED power', min: 0.2, max: 3, step: 0.01, unit: 'W' },
    { k: 'wl', label: 'Emitter wavelength', choices: [[660, '660 nm red (PLAN)'], [850, '850 nm infrared']] },
    { k: 'div', label: 'Beam divergence (half-angle)', min: 0.5, max: 8, step: 0.1, unit: '°' },
    { k: 'earthD', label: 'Satellite to Earth cell', min: 300, max: 700, step: 10, unit: 'mm' },
    { k: 'cap', label: 'Supercapacitor bank', min: 0.5, max: 10, step: 0.5, unit: 'F' },
  ] };
  params.derived = () => {
    const P = params.values, d = beamDesign(P), rows = [], warn = [];
    rows.push(['Light on the panel', `${d.irr.toFixed(0)} W/m², ${d.light.toFixed(2)}`, 'W', true]);
    rows.push(['Panel electricity', (d.panelW * 1000).toFixed(0), 'mW', true]);
    rows.push(['Usable storage (5.0 → 3.0 V)', d.E.toFixed(1), 'J']);
    rows.push(['Charge time (real)', d.chargeT >= 120 ? (d.chargeT / 60).toFixed(1) + ' min' : d.chargeT.toFixed(0) + ' s', '', true, d.chargeT > 600]);
    rows.push(['Fire time per burst', d.fireT.toFixed(1), 's', true, d.fireT < 3]);
    rows.push(['Spot diameter at Earth', (d.spotD * 1000).toFixed(0), 'mm', true]);
    rows.push(['Share of the spot on the cell', (d.frac * 100).toFixed(0), '%', true]);
    rows.push(['Power at Earth', (d.earthW * 1000).toFixed(1), 'mW', true, d.earthW < 0.004]);
    rows.push(['End to end', d.e2e.toFixed(3), '%', true]);
    if (P.wl === 850) warn.push('850 nm infrared is almost invisible: only with the lab\'s written OK. Never 940 nm, never an infrared laser.');
    if (d.earthW < 0.004) warn.push(`Only ${(d.earthW * 1000).toFixed(1)} mW at Earth: the city LED stays dark (needs about 4 mW).`);
    if (d.chargeT > 600) warn.push(`Charging takes ${(d.chargeT / 60).toFixed(0)} min: too slow for a live demo.`);
    if (d.fireT < 3) warn.push(`Burst lasts only ${d.fireT.toFixed(1)} s: hard to see. Use a bigger capacitor bank.`);
    if (d.irr > 400) warn.push(`${d.irr.toFixed(0)} W/m² on the satellite: the printed PLA body softens near 60 °C.`);
    if (P.div < 1) warn.push('Under 1° needs a better lens than the 20 mm LED optic (est.).');
    return { rows, warn, note: 'PLAN 3.3 chain scaled: irradiance ∝ lamp W / distance², spot grows with divergence, Earth cell catches its share. Applies on Reset / next Start.' };
  };
  let B = beamDesign(params.values);
  let ang = 0, tiltA = 0, panA = 0, tiltE = 0, E = B.eLow, scan = [], best = 90, aimR = 0, aimPhi = 0, graphs = null, sampT = 0, firing = false, aimOn = false, chargeX = 10;
  const cellC = P(170, 400, 95), cellBase = cellC.clone();
  const sunDir = P(1150, 400, 120).sub(P(750, 400, 110)).normalize();
  function placeRigs() {
    const p = params.values, sx = 750 + p.lampD, ex = 750 - p.earthD;
    sun.position.copy(P(sx, 400, 120)); spot.position.copy(P(sx - 32, 400, 120)); lightCone.position.copy(spot.position); sl.position.copy(P(sx, 400, 230));
    const off = sx > 1190; sunPole.visible = sunFoot.visible = off;
    if (off) { const top = sun.position.y - 0.12; sunPole.position.set(sun.position.x, top / 2, sun.position.z); sunPole.scale.y = top; sunFoot.position.set(sun.position.x, 0.006, sun.position.z); }
    cradle.visible = !off;
    earthRig.position.x = (ex - 170) / 1000; cellC.copy(cellBase); cellC.x += earthRig.position.x;
    const s2 = Math.sqrt(p.panelA / 223); wing.scale.set(1, s2, s2);
    beam.geometry.dispose(); beam.geometry = beamGeo(B.spotD / 2); spotDisc.scale.setScalar(B.spotD / 0.06);
    beam.material.color.setHex(p.wl === 660 ? 0xb0141e : 0x5a1a22); beam.material.opacity = p.wl === 660 ? 0.09 : 0.035;
    dyn.clear();
    dyn.add(dimLine(P(750, 300, 2), P(sx, 300, 2), `Sun to Helios ${p.lampD} mm`, new V3(0, 0, 1), { tagOffset: 0.022 }));
    dyn.add(dimLine(P(ex, 520, 2), P(750, 520, 2), `Helios to Earth cell ${p.earthD} mm`, new V3(0, 0, -1), { tagOffset: -0.022 }));
  }
  const panelNormal = () => new V3(1, 0, 0).applyAxisAngle(new V3(0, 0, 1), tiltA * DEG).applyAxisAngle(new V3(0, 1, 0), (ang - 90) * DEG);
  const panelPower = () => B.panelW * Math.pow(Math.max(0, panelNormal().dot(sunDir)), 1.3);
  const volts = () => Math.sqrt(2 * E / params.values.cap);

  function reset() {
    Object.assign(M, new Mission()); M.label = 'Helios waits. Press Start.';
    B = beamDesign(params.values); placeRigs(); chargeX = Math.max(10, Math.ceil(B.chargeT / 40 / 10) * 10);
    ang = 0; tiltA = 0; E = B.eLow; scan = []; best = 90; aimR = 0; firing = false; aimOn = false; sampT = 0;
    if (graphs) graphs.forEach(g => g.clear && g.clear());
    panA = 90; tiltE = 0; sync();
  }
  function emitterAim(target, dt, rate = 90) {
    const em = new V3(); tilt.getWorldPosition(em);
    const d = target.clone().sub(em), yaw = Math.atan2(-d.z, d.x) / DEG, el = Math.atan2(d.y, Math.hypot(d.x, d.z)) / DEG;
    let want = yaw - (ang - 90); want = ((want + 540) % 360) - 180;
    const k = rate * dt; panA += clamp(want - panA, -k, k); tiltE += clamp(el - tiltE, -k, k);
    return Math.abs(want - panA) < 0.3 && Math.abs(el - tiltE) < 0.3;
  }

  function step(dt) {
    if (!M.running) return;
    M.tick(dt);
    const t = M.t;
    if (M.phase === 'SEEK SUN') {
      if (t < 5.4) { const k = Math.min(36, Math.floor(t / 0.146)); const a = k * 5; if (a !== ang || !scan.length) { ang = a; scan.push([a, panelPower()]); } }
      else if (t < 6.4) { best = scan.reduce((m, s) => (s[1] > m[1] ? s : m), scan[0])[0]; ang += clamp(best - ang, -60 * dt, 60 * dt); }
      else { const u = (t - 6.4) / 1.6; ang = best + Math.sin(u * 6.28 * 2) * (1 - u) * 1.5; tiltA = Math.sin(u * 6.28) * 8 * (1 - u) + 1.4 * smooth(u); }
      if (t >= 8) { ang = best; tiltA = 1.4; M.setPhase('CHARGE', `Collecting ${(B.panelW * 1000).toFixed(0)} mW. Charging: ${(B.chargeT / 60).toFixed(1)} min in real time`); mark('charge'); }
    } else if (M.phase === 'CHARGE') {
      E = Math.min(B.E + B.eLow, E + B.store * chargeX * dt);   // shown faster than real (badge), real time in the Parameters panel
      if (E >= B.E + B.eLow - 1e-9) { M.setPhase('AIM', 'Aiming beam: class 2 laser, under 1 mW. Earth reports signal strength by radio'); mark('aim'); }
    } else if (M.phase === 'AIM') {
      const pt = M.phaseT, u = clamp((pt - 2) / 7, 0, 1);
      aimOn = pt > 1.2;
      aimR = 0.06 * (1 - u); aimPhi = (pt - 2) * 9;
      const off = new V3(0, Math.sin(aimPhi) * aimR, Math.cos(aimPhi) * aimR);
      emitterAim(cellC.clone().add(off), dt, pt < 2 ? 60 : 400);
      if (pt >= 10) { M.setPhase('FIRE', `Power beam: ${(B.inSpot * 1000).toFixed(0)} mW of ${params.values.wl === 660 ? 'red' : 'infrared'} light → ${(B.earthW * 1000).toFixed(1)} mW on Earth. ${B.earthW >= 0.004 ? 'The city lights up' : 'Too weak: the city stays dark'}`); firing = true; mark('fire'); }
    } else if (M.phase === 'FIRE') {
      emitterAim(cellC, dt, 400);
      E = Math.max(B.eLow, E - B.draw * dt);
      if (E <= B.eLow + 1e-9) { firing = false; aimOn = false; M.setPhase('END', `End to end: about ${B.e2e.toFixed(3)} %. Charge again.`); mark('off'); }
    } else if (M.phase === 'END') {
      if (M.phaseT >= 8) { M.setPhase('DONE'); M.running = false; }
    }
    if (M.phase === 'END') emitterAim(cellC, dt);
    sampT -= dt;
    if (graphs && sampT <= 0) {
      sampT = 0.1;
      graphs[1].add(t, [E - B.eLow]);
      graphs[2].add(t, [firing ? B.inSpot * 1000 : 0, firing ? B.earthW * 1000 : 0, panelPower() * 1000]);
    }
  }
  function mark(txt) { if (graphs) { graphs[1].mark(M.t, txt); graphs[2].mark(M.t, txt); } }

  function sync() {
    body.rotation.y = (ang - 90) * DEG;
    wing.rotation.set(0, 0, tiltA * DEG);
    pan.rotation.y = panA * DEG; tilt.rotation.z = tiltE * DEG;
    const f = clamp((volts() - 3) / 2, 0, 1); gaugeFill.scale.x = Math.max(0.001, f); gaugeFill.position.x = -0.025 + 0.025 * f;
    const em = new V3(), dir = new V3(1, 0, 0); tilt.getWorldPosition(em); tilt.getWorldQuaternion(new THREE.Quaternion()); dir.applyQuaternion(tilt.getWorldQuaternion(new THREE.Quaternion()));
    const lensP = em.clone().addScaledVector(dir, 0.033);
    // laser: hits the plane x = cell x
    const tHit = (cellC.x - lensP.x) / dir.x, hit = lensP.clone().addScaledVector(dir, tHit);
    aimLine.visible = aimDot.visible = aimOn;
    if (aimOn) { const lp = lensP.clone().add(new V3(0, 0.019, 0)); aimLine.geometry.setFromPoints([lp, hit.clone().add(new V3(0, 0.0, 0))]); aimDot.position.copy(hit); }
    beam.visible = firing;
    if (firing) { const L = lensP.distanceTo(cellC); beam.position.copy(lensP); beam.scale.set(L, 1, 1); beam.quaternion.setFromUnitVectors(new V3(1, 0, 0), cellC.clone().sub(lensP).normalize()); }
    lens.material.emissiveIntensity = firing ? 2.5 : 0;
    spotDisc.material.opacity = firing ? 0.55 : 0;
    const lit = firing && B.earthW >= 0.004;
    cityM.emissiveIntensity = lit ? 3 * Math.min(1, B.earthW / 0.02) : 0; cityM.color.setHex(lit ? 0xff4040 : 0x8a8d92); cityLight.intensity = lit ? 0.03 : 0;
    meas.visible = opt.meas;
    beamTag.visible = opt.meas && (aimOn || firing);
    if (beamTag.visible) { beamTag.position.copy(lensP.clone().lerp(cellC, 0.5).add(new V3(0, 0.03, 0))); beamTag.set('beam path ' + (lensP.distanceTo(cellC) * 1000).toFixed(0) + ' mm'); }
    panelArc.visible = opt.meas;
    if (opt.meas) {
      const c = new V3(); wing.getWorldPosition(c); c.y += 0.1;
      const n = panelNormal(), off = Math.acos(clamp(n.dot(sunDir), -1, 1)) / DEG;
      panelArc.update(c, sunDir, n, 0.07, 'panel off-Sun ' + off.toFixed(1) + '°');
    }
    aimArc.visible = opt.meas && (aimOn || firing);
    if (aimArc.line.visible) { const c = em.clone().add(new V3(0, 0.045, 0)); const fwd = new V3(1, 0, 0).applyAxisAngle(new V3(0, 1, 0), (ang - 90) * DEG); const d2 = dir.clone(); d2.y = 0; aimArc.update(c, fwd, d2.normalize(), 0.05, 'pan ' + panA.toFixed(1) + '°'); }
  }
  function visual() { sync(); }
  function launch() {
    if (M.phase === 'READY' && !M.running) { M.running = true; M.setPhase('SEEK SUN', 'Searching for the Sun: measure, turn, compare'); }
    else if (M.phase === 'DONE' && !M.running) { reset(); launch(); }
    else M.running = !M.running;
  }

  reset();
  return {
    scene, startText: 'Start', params,
    get badge() { return M.phase === 'CHARGE' ? 'time x' + chargeX : ''; },
    caption: 'Miniature of space-based solar power: a satellite turns its panel to the most light, stores it in supercapacitors, aims with a class 2 laser and fires a 660 nm LED beam at a solar cell on "Earth", whose LED lights only from the beam.',
    get sfx() { return { id: 'B', pos: new V3(0, H, 0), phase: M.phase, hum: true }; },
    launch, reset, step, visual,
    get phase() { return M.phase; }, get label() { return M.label; }, get time() { return M.t; }, get running() { return M.running; },
    followPos: () => P(750, 400, 90),
    presets: {
      Wide: () => ({ pos: new V3(0.25, H + 0.95, 1.45), target: new V3(0.0, H + 0.06, 0) }),
      'Top-down': () => ({ pos: new V3(0, H + 1.6, 0.001), target: new V3(0, H, 0) }),
      Close: () => ({ pos: P(560, 120, 260), target: P(760, 400, 90) }),
    },
    defaultPreset: 'Wide',
    options: [{ label: 'Measurements', get: () => opt.meas, set: x => { opt.meas = x; } }],
    mountGraphs(el) {
      graphs = [
        new CustomPlot(el, 'Panel power vs body angle (scan)', 'mW', 110, (ch, g) => {
          const f = ch.frame([0, 180], [0, Math.max(50, B.panelW * 1100)], 'angle [deg]', { xn: 6 });
          if (!scan.length) return;
          g.strokeStyle = COL.accent; g.lineWidth = 1.5; g.beginPath(); scan.forEach(([a, p], i) => { const x = f.X(a), y = f.Y(p * 1000); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
          g.fillStyle = COL.accent; for (const [a, p] of scan) g.fillRect(f.X(a) - 1.5, f.Y(p * 1000) - 1.5, 3, 3);
          if (scan.length > 30) {
            const pk = scan.reduce((m, s) => (s[1] > m[1] ? s : m), scan[0]);
            g.strokeStyle = COL.warm; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(f.X(pk[0]), f.T); g.lineTo(f.X(pk[0]), f.B); g.stroke(); g.setLineDash([]);
            g.fillStyle = COL.warm; g.font = '9px ui-monospace, Menlo, monospace'; g.textAlign = 'left'; g.textBaseline = 'top';
            g.fillText(`peak ${pk[0]}°, ${(pk[1] * 1000).toFixed(0)} mW`, f.X(pk[0]) + 3, f.T + 2);
          }
          g.fillStyle = COL.ink; g.beginPath(); g.arc(f.X(clamp(ang, 0, 180)), f.Y(panelPower() * 1000), 2.5, 0, 6.3); g.fill();
        }),
        new TimePlot(el, { title: 'Stored energy (above 3.0 V)', unit: 'J', series: [{ name: 'E', color: COL.accent }], yMin: 0, yMax: 4, tMin: 50 }),
        new TimePlot(el, { title: 'Power', unit: 'mW', series: [{ name: 'beam light', color: '#b0141e' }, { name: 'at Earth', color: COL.warm }, { name: 'panel', color: COL.accent, dash: true }], yMin: 0, tMin: 50 }),
        new CustomPlot(el, 'Efficiency chain (log scale)', 'W', 152, (ch, g) => {
          const L = 118, R = ch.w - 34, lg = v => clamp((Math.log10(Math.max(v, 1e-4)) + 3) / 5.5, 0.005, 1); g.font = '9px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle';
          const act = { 'SEEK SUN': [0, 3], CHARGE: [0, 4], AIM: [0, 4], FIRE: [5, 9], END: [0, 9], DONE: [0, 9] }[M.phase] || [-1, -1];
          for (const d of [0.001, 0.01, 0.1, 1, 10, 100]) { const x = L + (R - L) * lg(d); g.strokeStyle = COL.grid; g.beginPath(); g.moveTo(x, 16); g.lineTo(x, 146); g.stroke(); }
          B.chain.forEach(([n, v], i) => {
            const y = 20 + i * 13, on = i >= act[0] && i <= act[1];
            g.fillStyle = COL.mute; g.textAlign = 'left'; g.fillText(n, 0, y + 4);
            g.fillStyle = on ? (i >= 5 ? '#b0141e' : COL.accent) : '#d5d9de'; g.fillRect(L, y, (R - L) * lg(v), 8);
            g.fillStyle = COL.ink; g.textAlign = 'right'; g.fillText(v >= 1 ? v.toFixed(1) : v >= 0.01 ? v.toFixed(3) : v.toFixed(4), ch.w, y + 4);
          });
        }),
      ];
    },
    drawGraphs() { if (graphs) graphs.forEach(g => g.draw()); },
    hud() {
      const V = volts(), stored = Math.max(0, E - B.eLow);
      return [
        ['Body angle', ang.toFixed(1), 'deg'],
        ['Panel tilt', tiltA.toFixed(1), 'deg'],
        ['Panel power', panelPower().toFixed(3), 'W', undefined, true],
        ['Capacitor', V.toFixed(2), 'V', (V - 3) / 2],
        ['Stored (usable)', stored.toFixed(1), 'J', undefined, true],
        ['Beam light in spot', firing ? B.inSpot.toFixed(3) : '0.000', 'W', undefined, true],
        ['LED electrical', firing ? params.values.ledW.toFixed(2) : '0.00', 'W', undefined, true],
        ['Earth power', firing ? B.earthW.toFixed(4) : '0.0000', 'W', undefined, true],
        ['End to end', B.e2e.toFixed(3), '%', undefined, true],
        ['Emitter pan / tilt', `${panA.toFixed(1)} / ${tiltE.toFixed(1)}`, 'deg'],
      ];
    },
  };
}
