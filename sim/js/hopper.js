// Project 1 models, built to PLAN.md 1.15 SIM SPEC (mm -> m). three.js y = PLAN z (up), three.js z = -PLAN y.
import * as THREE from 'three';
import { V3, Y, MAT, mesh, pla, makeLabel, canvasTex, DEG } from './common.js';

const mm = v => v / 1000;
export const CG = 238;                 // Hopper CG, mm above vane-ring bottom
export const ly = z => mm(z - CG);     // Hopper local y of a PLAN local z
export const PIN_Z = 370;              // catch-pin underside, mm above vane-ring bottom
const R = mm(41);
const C = { petg: 0x3b3e44, white: 0xecebe6, orange: 0xe8731c, red: 0xc8312a, grey: 0x9ea3aa, lgrey: 0xc9ccd0 };

function tube(r, h, mat, open = true, seg = 48) {
  const m = mesh(new THREE.CylinderGeometry(r, r, h, seg, 1, open), mat); return m;
}
function seam(parent, y) { const s = mesh(new THREE.CylinderGeometry(R + 0.0005, R + 0.0005, 0.0012, 48, 1, true), MAT.black, false); s.position.y = y; parent.add(s); }
function rod(a, b, r, mat) {
  const m = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize()); return m;
}
function addLabel(parent, text, pos) { const l = makeLabel(text); l.position.copy(pos); l.visible = false; parent.add(l); return l; }

// ---------- Hopper ----------
export function buildHopper() {
  const root = new THREE.Group(); root.name = 'Hopper';
  const secs = [], labels = [];
  const mkSec = (name, z0, z1) => { const g = new THREE.Group(); g.name = name; g.userData.y0 = ly(z0); g.position.y = ly(z0); root.add(g); secs.push(g); return g; };
  const petg = h => pla(C.petg, h, { side: THREE.DoubleSide });
  const white = h => pla(C.white, h, { side: THREE.DoubleSide });

  // A. Vane ring z 0-60
  const vr = mkSec('VaneRing', 0, 60);
  const ring = tube(R, mm(60), petg(mm(60))); ring.position.y = mm(30); vr.add(ring);
  const lip = mesh(new THREE.TorusGeometry(R - 0.001, 0.0012, 6, 48), MAT.dark); lip.rotation.x = Math.PI / 2; vr.add(lip);
  const vanes = [], horns = [];
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    const piv = new THREE.Group(); piv.rotation.y = -a; piv.position.y = mm(30); vr.add(piv);
    const vane = new THREE.Group(); piv.add(vane);           // rotates about its radial (local x) axis
    const plate = mesh(new THREE.BoxGeometry(mm(30), mm(40), mm(3)), new THREE.MeshStandardMaterial({ color: C.orange, roughness: 0.7 }));
    plate.position.set(mm(25), -mm(5), 0); vane.add(plate);  // pivot at 25 % chord
    const pin = rod(new V3(mm(8), 0, 0), new V3(mm(46), 0, 0), mm(1), MAT.steel); vane.add(pin);
    vanes.push(vane);
    const bl = mesh(new THREE.BoxGeometry(mm(14), mm(30), mm(25)), petg(mm(30))); bl.position.set(R + mm(7), 0, 0); piv.add(bl);
    const horn = new THREE.Group(); horn.position.set(R + mm(14.5), 0, 0); piv.add(horn);
    const hb = mesh(new THREE.BoxGeometry(mm(2), mm(18), mm(4)), MAT.white); horn.add(hb);
    const hub = mesh(new THREE.CylinderGeometry(mm(3), mm(3), mm(3), 12), MAT.white); hub.rotation.z = Math.PI / 2; horn.add(hub);
    horns.push(horn);
  }
  labels.push(addLabel(vr, 'Vane ring + 4 vanes, servos (PETG)', new V3(0.07, mm(10), 0)));

  // B. Exhaust duct z 60-110
  const du = mkSec('ExhaustDuct', 60, 110);
  const d1 = tube(R, mm(50), petg(mm(50))); d1.position.y = mm(25); du.add(d1); seam(du, 0);
  labels.push(addLabel(du, 'Exhaust duct (PETG)', new V3(0.07, mm(25), 0)));

  // C. Fan bay z 110-190, with the EDF unit
  const fb = mkSec('FanBay', 110, 190);
  const f1 = tube(R, mm(80), petg(mm(80))); f1.position.y = mm(40); fb.add(f1); seam(fb, 0);
  const edf = new THREE.Group(); edf.name = 'EDF'; edf.position.y = mm(40); fb.add(edf);
  const hous = tube(mm(37.85), mm(65), new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.35, metalness: 0.7, side: THREE.DoubleSide })); edf.add(hous);
  const rotor = new THREE.Group(); rotor.position.y = mm(18); edf.add(rotor);
  rotor.add(mesh(new THREE.CylinderGeometry(mm(15), mm(15), mm(14), 20), MAT.dark, false));
  const sp = mesh(new THREE.ConeGeometry(mm(15), mm(14), 20), MAT.dark, false); sp.position.y = mm(14); rotor.add(sp);
  const bladeM = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.4 });
  for (let i = 0; i < 12; i++) {
    const p = new THREE.Group(); p.rotation.y = i * Math.PI * 2 / 12; rotor.add(p);
    const b = mesh(new THREE.BoxGeometry(mm(19.5), mm(1), mm(9)), bladeM, false); b.position.x = mm(24.7); b.rotation.x = 0.55; p.add(b);
  }
  for (let i = 0; i < 7; i++) {
    const p = new THREE.Group(); p.rotation.y = i * Math.PI * 2 / 7; p.position.y = -mm(14); edf.add(p);
    const b = mesh(new THREE.BoxGeometry(mm(22), mm(14), mm(1)), MAT.grey, false); b.position.x = mm(25); p.add(b);
  }
  const motor = mesh(new THREE.CylinderGeometry(mm(14), mm(14), mm(30), 20), new THREE.MeshStandardMaterial({ color: 0x9a7b3a, metalness: 0.7, roughness: 0.35 })); motor.position.y = -mm(10); edf.add(motor);
  const edfLab = addLabel(edf, 'EDF 70 mm, 12 blades, 2.3 kg bare thrust', new V3(0.05, 0, 0)); labels.push(edfLab);
  labels.push(addLabel(fb, 'Fan bay (PETG)', new V3(-0.16, mm(70), 0)));

  // D. Intake bay z 190-270: 6 slots 70 x 30 with grille bars, black liner behind, cone inside
  const ib = mkSec('IntakeBay', 190, 270);
  const wm = white(mm(80));
  for (const [y, h] of [[mm(2.5), mm(5)], [mm(77.5), mm(5)]]) { const r = tube(R, h, wm); r.position.y = y; ib.add(r); }
  const slotA = 30 / 41, pillarA = Math.PI * 2 / 6 - slotA;
  for (let i = 0; i < 6; i++) {
    const p = mesh(new THREE.CylinderGeometry(R, R, mm(70), 6, 1, true, i * Math.PI / 3, pillarA), wm); p.position.y = mm(40); ib.add(p);
    for (let j = 1; j <= 3; j++) {
      const a0 = i * Math.PI / 3 + pillarA, bar = mesh(new THREE.CylinderGeometry(R - mm(0.6), R - mm(0.6), mm(1.6), 8, 1, true, a0, slotA), MAT.light, false);
      bar.position.y = mm(5 + j * 17.5); ib.add(bar);
    }
  }
  const liner = tube(mm(37), mm(70), new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.9, side: THREE.DoubleSide }), true); liner.position.y = mm(40); ib.add(liner);
  const cone = mesh(new THREE.ConeGeometry(mm(36), mm(55), 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a2c30, side: THREE.DoubleSide })); cone.position.y = mm(40); cone.rotation.x = Math.PI; ib.add(cone);
  const esc = mesh(new THREE.BoxGeometry(mm(22), mm(55), mm(12)), new THREE.MeshStandardMaterial({ color: 0x2b4fa8, roughness: 0.6 })); esc.position.set(mm(20), mm(40), 0); ib.add(esc);
  seam(ib, 0);
  labels.push(addLabel(ib, 'Intake bay: 6 slots 70 x 30 mm, ESC inside', new V3(0.07, mm(40), 0)));

  // E. Avionics + battery bay z 270-400
  const av = mkSec('AvionicsBay', 270, 400);
  const a1 = tube(R, mm(130), white(mm(130))); a1.position.y = mm(65); av.add(a1); seam(av, 0);
  const bat = new THREE.Group(); bat.position.y = mm(10 + 37.5); av.add(bat);
  bat.add(mesh(new THREE.BoxGeometry(mm(38), mm(75), mm(45)), new THREE.MeshStandardMaterial({ color: 0xe6c22a, roughness: 0.65 })));
  const batL = mesh(new THREE.BoxGeometry(mm(38.5), mm(30), mm(45.5)), MAT.black); batL.position.y = mm(10); bat.add(batL);
  labels.push(addLabel(bat, 'Battery 6S 1500 mAh, 250 g', new V3(0.03, 0, 0)));
  const fc = new THREE.Group(); fc.position.y = mm(100); av.add(fc);
  fc.add(mesh(new THREE.BoxGeometry(mm(36), mm(1.6), mm(36)), MAT.green));
  const chip = mesh(new THREE.BoxGeometry(mm(10), mm(2), mm(10)), MAT.black); chip.position.y = mm(1.5); fc.add(chip);
  const gps = mesh(new THREE.CylinderGeometry(mm(12), mm(12), mm(6), 20), MAT.dark); gps.position.y = mm(18); fc.add(gps);
  labels.push(addLabel(fc, 'Flight controller (H743, ArduPilot) + GPS', new V3(0.03, 0, 0)));
  labels.push(addLabel(av, 'Avionics bay (PLA)', new V3(-0.15, mm(65), 0)));

  // Catch pins (Super Heavy style): 2 printed hardpoints with Ø10 pins along ±x, underside at PIN_Z. They rest on the tower arms.
  const pins = new THREE.Group(); pins.position.y = mm(PIN_Z + 5 - 270); av.add(pins);
  for (const sx of [1, -1]) {
    const hp = mesh(new THREE.BoxGeometry(mm(8), mm(22), mm(16)), pla(C.red, mm(22))); hp.position.x = sx * (R + mm(3)); pins.add(hp);
    const pn = mesh(new THREE.CylinderGeometry(mm(5), mm(5), mm(22), 16), MAT.steel); pn.rotation.z = Math.PI / 2; pn.position.x = sx * (R + mm(11)); pins.add(pn);
    const cap = mesh(new THREE.CylinderGeometry(mm(6.5), mm(6.5), mm(2), 16), pla(C.red, mm(2))); cap.rotation.z = Math.PI / 2; cap.position.x = sx * (R + mm(22)); pins.add(cap);
  }
  labels.push(addLabel(pins, 'Catch pins Ø10 + printed hardpoints (x2)', new V3(0.075, mm(8), 0)));

  // 4 grid fins at 45° offsets, hinge at z 395. deploy: 0 folded flat down the body, 1 out horizontal. steer: rotation about the radial axis.
  const gridFins = [];
  const finM = pla(C.petg, mm(8)), barM = finM;
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const piv = new THREE.Group(); piv.rotation.y = -a; piv.position.y = mm(395 - 270); av.add(piv);
    const blister = mesh(new THREE.BoxGeometry(mm(6), mm(24), mm(14)), pla(C.white, mm(24))); blister.position.set(R + mm(2), -mm(10), 0); piv.add(blister);
    const deploy = new THREE.Group(); deploy.position.x = R + mm(4); piv.add(deploy);
    const steer = new THREE.Group(); deploy.add(steer);
    const lat = new THREE.Group(); steer.add(lat);      // lattice: s (radial) x 0.75 s (tangential) x 8 deep, built for s = 40, scaled later
    const s = mm(40), w = mm(30), d = mm(8), t = mm(1.4);
    for (const z of [-w / 2, w / 2]) { const b = mesh(new THREE.BoxGeometry(s, d, t * 1.6), barM); b.position.set(s / 2, 0, z); lat.add(b); }
    for (const x of [0, s]) { const b = mesh(new THREE.BoxGeometry(t * 1.6, d, w), barM); b.position.set(x, 0, 0); lat.add(b); }
    for (let i = 1; i < 5; i++) { const b = mesh(new THREE.BoxGeometry(t, d, w), barM, false); b.position.set(s * i / 5, 0, 0); lat.add(b); }
    for (let i = 1; i < 4; i++) { const b = mesh(new THREE.BoxGeometry(s, d, t), barM, false); b.position.set(s / 2, 0, -w / 2 + w * i / 4); lat.add(b); }
    const hinge = mesh(new THREE.CylinderGeometry(mm(2), mm(2), mm(16), 10), MAT.steel); hinge.rotation.x = Math.PI / 2; deploy.add(hinge);
    gridFins.push({ deploy, steer, lat });
  }
  labels.push(addLabel(av, 'Grid fins x4, printed lattice, micro servos', new V3(0.08, mm(125), 0)));
  function setGridFins(deployed, size = 40) {
    for (const f of gridFins) { f.deploy.rotation.z = -(1 - deployed) * Math.PI / 2; f.lat.scale.setScalar(size / 40); }
  }
  setGridFins(0);

  // F. Nose ogive z 404-500
  const no = mkSec('Nose', 404, 500);
  const L = mm(96), rho = (R * R + L * L) / (2 * R), pts = [];
  for (let i = 0; i <= 24; i++) { const h = L * i / 24, x = L - h; pts.push(new THREE.Vector2(Math.max(0, Math.sqrt(Math.max(0, rho * rho - (L - x) ** 2)) + R - rho), h)); }
  const ng = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p.x, 0.0001), p.y)), 48);
  no.add(mesh(ng, pla(C.white, L)));
  const tipH = mm(14), tipR = Math.sqrt(Math.max(0, rho * rho - (L - tipH) ** 2)) + R - rho;
  const tip = mesh(new THREE.ConeGeometry(tipR + 0.0003, tipH, 24), MAT.black); tip.position.y = L - tipH / 2; no.add(tip);
  seam(no, 0);
  labels.push(addLabel(no, 'Nose cone (PLA)', new V3(0.06, mm(40), 0)));
  labels.push(addLabel(root, 'Coupler rings + M3 inserts join the segments', new V3(-0.2, ly(190), 0)));

  // Explode: sections spread along the axis, EDF / battery / FC slide out sideways.
  const order = [vr, du, fb, ib, av, no];
  function explode(e) {
    order.forEach((s, k) => { s.position.y = s.userData.y0 + (k - 2) * 0.05 * e; });
    edf.position.x = -0.13 * e; bat.position.x = 0.13 * e; fc.position.x = -0.12 * e;
    for (const l of labels) l.visible = e > 0.6;
  }
  root.userData = { vanes, horns, rotor, explode, secs, gridFins, setGridFins };
  return root;
}

// ---------- Booster (1A) ----------
export function buildBooster() {
  const g = new THREE.Group(); g.name = 'Booster';
  const labels = [];
  const ring = tube(R, mm(25), pla(C.grey, mm(25), { side: THREE.DoubleSide })); ring.position.y = ly(-12.5); g.add(ring);
  const latch = mesh(new THREE.BoxGeometry(mm(12), mm(14), mm(8)), MAT.dark); latch.position.set(0, ly(-8), -R - mm(4)); g.add(latch);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2, x = Math.cos(a) * mm(35), z = Math.sin(a) * mm(35);
    g.add(rod(new V3(x, ly(-125), z), new V3(x, ly(-25), z), mm(2), MAT.carbon));
  }
  const ms = tube(R, mm(120), pla(C.white, mm(120), { side: THREE.DoubleSide })); ms.position.y = ly(-185); g.add(ms);
  const cap = mesh(new THREE.CylinderGeometry(R, R, mm(3), 48), MAT.white); cap.position.y = ly(-126.5); g.add(cap);
  const band = tube(R + mm(0.4), mm(15), MAT.black); band.position.y = ly(-150); g.add(band);
  const mot = mesh(new THREE.CylinderGeometry(mm(12), mm(12), mm(70), 24), new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.9 })); mot.position.y = ly(-245 + 35 - 4); g.add(mot);
  const noz = mesh(new THREE.CylinderGeometry(mm(6), mm(9), mm(4), 16), MAT.dark); noz.position.y = ly(-247); g.add(noz);
  const bot = mesh(new THREE.RingGeometry(mm(12), R, 48), MAT.dark); bot.rotation.x = Math.PI / 2; bot.position.y = ly(-245); g.add(bot);
  const st = tube(mm(8), mm(80), MAT.light, false, 16); st.position.set(mm(24), ly(-180), 0); g.add(st);
  // fins: root 100 on the motor section, span 80, 3 thick, at 120 deg
  const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.lineTo(mm(80), -mm(40)); fs.lineTo(mm(80), -mm(90)); fs.lineTo(0, -mm(100)); fs.closePath();
  const fg = new THREE.ExtrudeGeometry(fs, { depth: mm(3), bevelEnabled: false }); fg.translate(0, 0, -mm(1.5));
  const finM = pla(C.red, mm(100));
  for (let k = 0; k < 3; k++) {
    const p = new THREE.Group(); p.rotation.y = k * Math.PI * 2 / 3 + Math.PI / 6; p.position.y = ly(-145); g.add(p);
    const f = mesh(fg, finM); f.position.x = R - mm(1); p.add(f);
  }
  const lug = mesh(new THREE.CylinderGeometry(mm(4), mm(4), mm(30), 10, 1, true), MAT.light); lug.position.set(0, ly(-200), R + mm(4)); g.add(lug);
  // flame + streamer
  const flame = new THREE.Group(); flame.position.y = ly(-249); g.add(flame);
  const fl = new THREE.Mesh(new THREE.ConeGeometry(mm(11), mm(150), 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  fl.rotation.x = Math.PI; fl.position.y = -mm(75); flame.add(fl);
  const core = new THREE.Mesh(new THREE.ConeGeometry(mm(6), mm(70), 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  core.rotation.x = Math.PI; core.position.y = -mm(35); flame.add(core);
  flame.visible = false;
  const strG = new THREE.PlaneGeometry(mm(30), 1.2, 1, 24); strG.translate(0, 0.6, 0);
  const streamer = new THREE.Mesh(strG, new THREE.MeshStandardMaterial({ color: 0xe8731c, roughness: 0.8, side: THREE.DoubleSide }));
  streamer.position.y = ly(-130); streamer.visible = false; streamer.castShadow = true; g.add(streamer);
  const sb = strG.attributes.position.array.slice();
  labels.push(addLabel(g, 'Booster: open strut cage, D motor, 3 fins', new V3(0.07, ly(-150), 0)));
  g.userData = { flame, streamer, streamerBase: sb, labels };
  return g;
}

// ---------- Catch tower ----------
export function buildTower() {
  const g = new THREE.Group(); g.name = 'CatchTower';
  const wood = canvasTex(256, 256, (c) => {
    c.fillStyle = '#c8a27a'; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) { c.strokeStyle = `rgba(120,80,40,${0.08 + Math.random() * 0.1})`; c.lineWidth = 1 + Math.random() * 2; c.beginPath(); const y = Math.random() * 256; c.moveTo(0, y); c.bezierCurveTo(80, y + 8, 160, y - 8, 256, y + 4); c.stroke(); }
  });
  const board = mesh(new THREE.BoxGeometry(0.4, mm(18), 0.4), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.85 })); board.position.y = mm(9); board.name = 'BaseBoard'; g.add(board);
  const col = new THREE.Group(); col.position.set(0, mm(18), mm(125)); g.add(col); // column centre at PLAN (0, -125)
  const sockM = pla(C.lgrey, mm(20));
  const sock = mesh(new THREE.BoxGeometry(mm(190), mm(20), mm(190)), sockM); sock.position.y = mm(10); col.add(sock);
  const truss = (y0, h, mat, bar = 9) => {
    const s = new THREE.Group(); s.position.y = y0 - mm(18); col.add(s);
    const w = mm(75 - bar / 2), b = mm(bar), d = mm(bar * 0.6);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = mesh(new THREE.BoxGeometry(b, h, b), mat); p.position.set(x * w, h / 2, z * w); s.add(p); }
    for (const y of [b / 2, h - b / 2]) for (const [x, z, ry] of [[0, -1, 0], [0, 1, 0], [-1, 0, Math.PI / 2], [1, 0, Math.PI / 2]]) {
      const r = mesh(new THREE.BoxGeometry(2 * w, b, b), mat); r.position.set(x * w, y, z * w); r.rotation.y = ry; s.add(r);
    }
    const dl = Math.hypot(2 * w, h - b), ang = Math.atan2(h - b, 2 * w);
    for (const [x, z, ry] of [[0, -1, 0], [0, 1, 0], [-1, 0, Math.PI / 2], [1, 0, Math.PI / 2]]) for (const sgn of [1, -1]) {
      const r = mesh(new THREE.BoxGeometry(dl, d, d), mat); r.position.set(x * w, h / 2, z * w); r.rotation.set(0, ry, sgn * ang, 'YXZ'); s.add(r);
    }
    return s;
  };
  const segs = [];
  for (let i = 0; i < 4; i++) {
    const s = truss(mm(20 + i * 180), mm(180), pla(C.lgrey, mm(180)));
    segs.push(s);
  }
  const head = mesh(new THREE.BoxGeometry(mm(150), mm(100), mm(150)), pla(C.petg, mm(100))); head.position.y = mm(790) - mm(18); col.add(head);
  const mast = truss(mm(840), mm(160), pla(C.lgrey, mm(160)), 7);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const t = mesh(new THREE.CylinderGeometry(mm(4), mm(4), mm(982), 12), MAT.steel); t.position.set(x * mm(69), mm(491), z * mm(69)); col.add(t);
  }
  // servos on the head, pivots at PLAN (+-51, -50, 800)
  const servoM = new THREE.MeshStandardMaterial({ color: 0x1e1f22, roughness: 0.5 });
  const arms = [];
  for (const sx of [-1, 1]) {
    const sv = mesh(new THREE.BoxGeometry(mm(20), mm(40), mm(38)), servoM); sv.position.set(sx * mm(85), mm(782), mm(-45)); col.add(sv);
    const piv = new THREE.Group(); piv.position.set(sx * mm(51), mm(795), mm(50)); g.add(piv);
    const hub = mesh(new THREE.BoxGeometry(mm(30), mm(30), mm(40)), pla(C.petg, mm(30))); hub.position.z = -mm(10); piv.add(hub);
    const bolt = mesh(new THREE.CylinderGeometry(mm(2.5), mm(2.5), mm(44), 12), MAT.steel); piv.add(bolt);
    const tubeA = mesh(new THREE.CylinderGeometry(mm(5), mm(5), mm(300), 16), MAT.carbon); tubeA.rotation.x = Math.PI / 2; tubeA.position.z = -mm(150); piv.add(tubeA);
    const pad = mesh(new THREE.BoxGeometry(mm(8), mm(14), mm(100)), MAT.yellow); pad.position.set(-sx * mm(6), mm(2), -mm(150)); piv.add(pad);
    piv.userData.s = sx; arms.push(piv);
  }
  // VL53L1X sensors facing +PLAN-Y (three -z): body sensor at z 800 (centre line), pin sensor at z 860 offset to the pin line x = 52
  const sensors = [];
  for (const [z, x] of [[800, 0], [860, 52]]) {
    const sb = new THREE.Group(); sb.position.set(mm(x), mm(z), mm(50) - mm(3)); g.add(sb);
    sb.add(mesh(new THREE.BoxGeometry(mm(25), mm(13), mm(5)), MAT.black));
    const lens = mesh(new THREE.CylinderGeometry(mm(2), mm(2), mm(1.5), 10), new THREE.MeshStandardMaterial({ color: 0x553355, roughness: 0.2 })); lens.rotation.x = Math.PI / 2; lens.position.z = -mm(3); sb.add(lens);
    const beamG = new THREE.CylinderGeometry(mm(1), mm(6), mm(150), 12, 1, true); beamG.rotateX(Math.PI / 2); beamG.translate(0, 0, -mm(75));
    const beam = new THREE.Mesh(beamG, new THREE.MeshBasicMaterial({ color: 0x1F3BD6, transparent: true, opacity: 0.25, depthWrite: false }));
    beam.visible = false; sb.add(beam);
    sensors.push({ g: sb, beam });
  }
  const mastSupport = mesh(new THREE.BoxGeometry(mm(30), mm(70), mm(6)), pla(C.lgrey, mm(70))); mastSupport.position.set(0, mm(865), mm(53)); g.add(mastSupport);
  const pinBracket = mesh(new THREE.BoxGeometry(mm(60), mm(12), mm(6)), pla(C.lgrey, mm(12))); pinBracket.position.set(mm(26), mm(860), mm(53)); g.add(pinBracket);
  // ballast bottles in cradles
  const bottleM = new THREE.MeshPhysicalMaterial({ color: 0x5b8fd6, roughness: 0.15, transmission: 0.0, transparent: true, opacity: 0.75 });
  for (const sx of [-1, 1]) {
    const b = new THREE.Group(); b.position.set(sx * mm(150), mm(18 + 43), mm(50)); g.add(b);
    const body = mesh(new THREE.CylinderGeometry(mm(42.5), mm(42.5), mm(250), 24), bottleM); body.rotation.x = Math.PI / 2; b.add(body);
    const neck = mesh(new THREE.CylinderGeometry(mm(14), mm(40), mm(40), 20), bottleM); neck.rotation.x = -Math.PI / 2; neck.position.z = -mm(145); b.add(neck);
    const capB = mesh(new THREE.CylinderGeometry(mm(14), mm(14), mm(12), 16), MAT.accent); capB.rotation.x = Math.PI / 2; capB.position.z = -mm(171); b.add(capB);
    for (const z of [-80, 80]) { const cr = mesh(new THREE.BoxGeometry(mm(100), mm(30), mm(20)), pla(C.lgrey, mm(30))); cr.position.set(0, -mm(28), mm(z)); b.add(cr); }
  }
  // ESP32 box + stop button on the board
  const esp = mesh(new THREE.BoxGeometry(mm(60), mm(25), mm(40)), pla(0xf2f2ef, mm(25))); esp.position.set(mm(100), mm(18 + 12.5), mm(-150)); g.add(esp);
  const stop = mesh(new THREE.CylinderGeometry(mm(12), mm(12), mm(10), 20), MAT.red); stop.position.set(mm(150), mm(18 + 5), mm(-150)); g.add(stop);

  function setArms(open) { // 0 closed (parallel, along PLAN +Y), 1 open (35 deg outward)
    for (const a of arms) a.rotation.y = -a.userData.s * 35 * DEG * open;
  }
  setArms(0);
  g.userData = { arms, sensors, setArms };
  return g;
}

// Small round launch pad (1B) and a launch rod with blast plate (1A).
export function buildPad() {
  const t = canvasTex(256, 256, (c) => {
    c.fillStyle = '#d9d6cf'; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#2b2f36'; c.lineWidth = 5; c.beginPath(); c.arc(128, 128, 120, 0, 6.283); c.stroke();
    c.lineWidth = 2; c.beginPath(); c.arc(128, 128, 54, 0, 6.283); c.stroke();
    c.beginPath(); c.moveTo(128, 20); c.lineTo(128, 236); c.moveTo(20, 128); c.lineTo(236, 128); c.stroke();
    c.fillStyle = '#1F3BD6'; c.fillRect(120, 120, 16, 16);
  });
  const p = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.01, 48), [MAT.light, new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }), MAT.light], false);
  p.position.y = 0.005; return p;
}
export function buildLaunchRod() {
  const g = new THREE.Group();
  const plate = mesh(new THREE.BoxGeometry(0.25, 0.006, 0.25), MAT.steel); plate.position.y = 0.12; g.add(plate);
  for (const [x, z] of [[-0.1, -0.1], [0.1, -0.1], [0, 0.12]]) g.add(rod(new V3(x * 1.6, 0, z * 1.6), new V3(x * 0.4, 0.12, z * 0.4), 0.006, MAT.dark));
  const r = mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 1.0, 8), MAT.steel); r.position.set(0, 0.62, mm(45)); g.add(r);
  const box = mesh(new THREE.BoxGeometry(0.14, 0.06, 0.09), MAT.red); box.position.set(1.2, 0.03, 0.4); g.add(box);
  const key = mesh(new THREE.BoxGeometry(0.02, 0.03, 0.01), MAT.yellow); key.position.set(1.2, 0.07, 0.4); g.add(key);
  return g;
}

// 1B launch stand (printed base + 2 tubes + U cradles): holds the Hopper by its catch pins, vane ring 150 mm above the pad.
export const STAND_TOP = 0.15 + mm(PIN_Z);   // cradle seat height above the pad (0.52 m)
export function buildStand() {
  const g = new THREE.Group(); g.name = 'LaunchStand';
  const base = mesh(new THREE.BoxGeometry(mm(50), mm(8), mm(180)), pla(C.lgrey, mm(8)));
  for (const sx of [1, -1]) {
    const b = base.clone(); b.position.set(sx * mm(72), mm(4), 0); g.add(b);
    const t = mesh(new THREE.CylinderGeometry(mm(4), mm(4), STAND_TOP, 12), MAT.steel); t.position.set(sx * mm(72), STAND_TOP / 2, 0); g.add(t);
    const arm = mesh(new THREE.BoxGeometry(mm(26), mm(10), mm(16)), pla(C.petg, mm(10))); arm.position.set(sx * mm(62), STAND_TOP - mm(5), 0); g.add(arm);
    for (const dz of [-1, 1]) { const u = mesh(new THREE.BoxGeometry(mm(14), mm(12), mm(3)), pla(C.petg, mm(12))); u.position.set(sx * mm(54), STAND_TOP + mm(4), dz * mm(7.5)); g.add(u); }
  }
  const defl = mesh(new THREE.ConeGeometry(mm(45), mm(30), 32), MAT.steel); defl.position.y = mm(15); g.add(defl);
  const l = makeLabel('Printed launch stand: holds the pins, 520 mm'); l.position.set(0.09, STAND_TOP + 0.03, 0); g.add(l);
  return g;
}
