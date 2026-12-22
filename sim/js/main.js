import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { pointScale, clamp, smooth } from './common.js';
import { createP1Scene } from './rocket.js';
import { createOrbitScene } from './orbit.js';
import { createBeamScene } from './beam.js';
import { audio } from './audio.js';

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 3000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;

const makers = [() => createP1Scene('A'), () => createP1Scene('B'), createOrbitScene, createBeamScene];
const built = [];
let S = null, idx = -1, speed = 1, camMode = 'static', tween = null, camName = '';
const $ = id => document.getElementById(id);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  pointScale.value = h * 0.6 * Math.min(devicePixelRatio, 2) / 1.2;
}
addEventListener('resize', resize); resize();

function presetGoal(name) {
  const p = S.presets[name]();
  if (!p.follow) return { pos: p.pos, target: p.target, follow: false };
  const tgt = S.followPos();
  return { pos: tgt.clone().add(p.offset), target: tgt, follow: true };
}

function applyPreset(name, instant) {
  camName = name;
  [...$('cams').querySelectorAll('.btn')].forEach(b => b.classList.toggle('sel', b.textContent === name));
  const g = presetGoal(name);
  camMode = g.follow ? 'follow' : 'static';
  if (instant) { camera.position.copy(g.pos); controls.target.copy(g.target); tween = null; }
  else tween = { t: 0, fromP: camera.position.clone(), fromT: controls.target.clone() };
  controls.update();
}

function optionUI(opt) {
  const d = document.createElement('div');
  if (opt.choices) {
    d.className = 'row seg'; d.innerHTML = `<div class="lbl">${opt.label}</div>`;
    for (const [v, t] of opt.choices) {
      const b = document.createElement('button'); b.className = 'btn' + (opt.get() === v ? ' sel' : ''); b.textContent = t;
      b.onclick = () => { const r = opt.set(v); d.querySelectorAll('.btn').forEach(x => x.classList.toggle('sel', x === b)); after(r); };
      d.appendChild(b);
    }
  } else {
    d.className = 'row';
    d.innerHTML = `<label class="chk"><input type="checkbox" ${opt.get() ? 'checked' : ''}> ${opt.label}</label>`;
    d.querySelector('input').onchange = e => after(opt.set(e.target.checked));
  }
  return d;
}
function after(r) { if (r === 'reset') { S.reset(); applyPreset(S.defaultPreset, true); } else if (typeof r === 'string') applyPreset(r); }

// ---- Parameters panel: S.params = { defs, values, defaults, derived() -> { rows, warn, note } } ----
const fmtV = (d, v) => (d.choices ? (d.choices.find(c => c[0] === v) || [v, v])[1] : (+v).toFixed(d.dp ?? (d.step < 1 ? String(d.step).split('.')[1].length : 0)) + (d.unit ? ' ' + d.unit : ''));
function paramsUI() {
  const el = $('params'), P = S.params;
  if (!P) { el.style.display = 'none'; return; }
  el.style.display = '';
  el.innerHTML = `<summary>Parameters: what we can change <span class="pw"></span></summary><div class="pin"></div><table class="drv"></table><div class="pwarn"></div><div class="pnote"></div>
    <div class="row" style="margin-top:7px"><button class="btn" data-r>Reset to plan values</button></div>`;
  const box = el.querySelector('.pin');
  for (const d of P.defs) {
    const r = document.createElement('label'); r.className = 'prow';
    if (d.choices) {
      r.innerHTML = `<span>${d.label}</span><select>${d.choices.map((c, i) => `<option value="${i}">${c[1]}</option>`).join('')}</select>`;
      const sel = r.querySelector('select'); sel.selectedIndex = Math.max(0, d.choices.findIndex(c => c[0] === P.values[d.k]));
      sel.onchange = () => { P.values[d.k] = d.choices[sel.selectedIndex][0]; refreshParams(); applyParams(); };
    } else {
      r.innerHTML = `<span>${d.label}</span><input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${P.values[d.k]}"><b></b>`;
      const inp = r.querySelector('input'), out = r.querySelector('b'); out.textContent = fmtV(d, P.values[d.k]);
      inp.oninput = () => { P.values[d.k] = +inp.value; out.textContent = fmtV(d, P.values[d.k]); refreshParams(); };
      inp.onchange = applyParams;
    }
    r.dataset.k = d.k; box.appendChild(r);
  }
  el.querySelector('[data-r]').onclick = () => { Object.assign(P.values, P.defaults); paramsUI(); applyParams(); };
  refreshParams();
}
function refreshParams() {
  const el = $('params'), P = S.params; if (!P) return;
  const D = P.derived();
  el.querySelector('.drv').innerHTML = D.rows.map(r => `<tr class="${r[4] ? 'bad' : ''}"><td>${r[0]}</td><td class="n">${r[1]} ${r[2] || ''}${r[3] ? '<span class="est">est.</span>' : ''}</td></tr>`).join('');
  el.querySelector('.pwarn').innerHTML = D.warn.map(w => `<div>${w}</div>`).join('');
  el.querySelector('.pnote').textContent = D.note || '';
  el.querySelector('.pw').textContent = D.warn.length ? D.warn.length + (D.warn.length > 1 ? ' warnings' : ' warning') : '';
}
// Applies to the next run: if nothing is flying, reset now so the scene shows the new design.
function applyParams() { if (!S.running) { S.reset(); S.drawGraphs?.(); } }

function setScene(i) {
  if (i === idx) return;
  idx = i;
  if (!built[i]) {
    const s = makers[i]();
    s._g = document.createElement('div'); s._g.style.cssText = 'display:grid;gap:8px';
    s._x = document.createElement('div');
    built[i] = s; S = s;
    $('graphs').replaceChildren(s._g); $('extra').replaceChildren(s._x);
    s.mountGraphs?.(s._g); s.mountPanel?.(s._x);
  }
  S = built[i];
  $('graphs').replaceChildren(S._g); $('extra').replaceChildren(S._x);
  $('extra').style.display = S.mountPanel ? '' : 'none';
  [...$('tabs').children].forEach((b, k) => b.classList.toggle('on', k === i));
  $('caption').innerHTML = S.caption;
  paramsUI();
  const cams = $('cams'); cams.querySelectorAll('.btn').forEach(b => b.remove());
  for (const n of Object.keys(S.presets)) {
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = n; b.onclick = () => applyPreset(n); cams.appendChild(b);
  }
  $('options').replaceChildren(...(S.options || []).map(optionUI));
  applyPreset(S.defaultPreset, true);
  S.drawGraphs?.();
}

$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setScene(+b.dataset.i); });
$('launch').onclick = () => S.launch();
$('reset').onclick = () => { S.reset(); applyPreset(S.defaultPreset, true); };
for (const v of [0.25, 0.5, 1, 2, 4]) {
  const b = document.createElement('button'); b.className = 'btn' + (v === 1 ? ' sel' : ''); b.textContent = v + 'x';
  b.onclick = () => { speed = v; $('speed').querySelectorAll('.btn').forEach(x => x.classList.toggle('sel', x === b)); };
  $('speed').appendChild(b);
}
const sb = document.createElement('button'); sb.className = 'btn'; $('speed').appendChild(sb);
const sbText = () => { sb.textContent = 'Sound ' + (audio.enabled ? 'on' : 'off'); sb.classList.toggle('sel', audio.enabled); };
sb.onclick = () => { audio.toggle(); sbText(); }; sbText();
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => audio.unlock()); // browsers start audio only after a user gesture
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (S.onKey && S.onKey(e.code, true)) { e.preventDefault(); return; }
  if (e.code === 'Space') { e.preventDefault(); S.launch(); }
});
addEventListener('keyup', e => { if (S.onKey && S.onKey(e.code, false)) e.preventDefault(); });

function updateCamera(dt) {
  if (tween) {
    tween.t += dt / 1.2;
    const g = presetGoal(camName), f = smooth(tween.t);
    camera.position.lerpVectors(tween.fromP, g.pos, f); controls.target.lerpVectors(tween.fromT, g.target, f);
    controls.enabled = false;
    if (tween.t >= 1) { tween = null; controls.enabled = true; }
  } else if (camMode === 'follow') {
    const tgt = S.followPos(), off = camera.position.clone().sub(controls.target);
    controls.target.copy(tgt); camera.position.copy(tgt).add(off);
  }
  const d = camera.position.distanceTo(controls.target);
  camera.near = clamp(d * 0.01, 0.002, 1); camera.far = 2500; camera.updateProjectionMatrix();
  controls.update();
}

function updateHud() {
  $('phaseV').textContent = S.phase;
  const t = S.time;
  $('phaseT').textContent = `T${t < 0 ? '−' : '+'} ${Math.abs(t).toFixed(1)} s${S.running ? '' : S.phase === 'READY' ? '' : '  · paused'}${S.badge ? '  · ' + S.badge : ''}`;
  $('phaseS').textContent = S.label || '';
  $('launch').textContent = S.running ? 'Pause' : S.phase === 'READY' ? (S.startText || 'Launch') : 'Resume';
  const rows = S.hud(), tb = $('hudT');
  if (tb.rows.length !== rows.length) tb.innerHTML = rows.map(() => '<tr><td></td><td class="n"></td><td class="u"></td></tr>').join('');
  rows.forEach((r, i) => {
    const c = tb.rows[i].cells; c[0].textContent = r[0];
    const html = (r[3] !== undefined ? `<span class="bar"><i style="width:${(clamp(r[3], 0, 1) * 100).toFixed(1)}%"></i></span>` : '') + r[1];
    if (c[1]._h !== html) { c[1].innerHTML = html; c[1]._h = html; }
    const u = r[2] + (r[4] ? '<span class="est">est.</span>' : '');
    if (c[2]._h !== u) { c[2].innerHTML = u; c[2]._h = u; }
  });
  S.drawGraphs?.();
}

const H = 1 / 120;
let acc = 0, last = performance.now(), hudT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.05, (now - last) / 1000); last = now;
  const sim = real * speed * (S.timeScale ?? 1);
  acc += sim;
  let n = 0;
  while (acc >= H && n < 80) { S.step(H); acc -= H; n++; }
  if (n >= 80) acc = 0;
  S.visual(S.running ? sim : 0, camera);
  audio.update(S.sfx, camera.position, speed * (S.timeScale ?? 1), S.running);
  updateCamera(real);
  hudT -= real; if (hudT <= 0) { updateHud(); hudT = 0.1; }
  renderer.render(S.scene, camera);
}

setScene(+(new URLSearchParams(location.search).get('tab') || 0));
if (new URLSearchParams(location.search).has('autostart')) S.launch();
requestAnimationFrame(frame);
window.sim = { get S() { return S; }, setScene, applyPreset, camera, controls, setSpeed: v => { speed = v; }, audio }; // test hook
