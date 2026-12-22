// Procedural sound (Web Audio only, no files). Each scene exposes `sfx` (plain state); update() turns it into sound every frame.
// Rocket sfx: { id, pos, phase, fan 0..1 (thrust / full thrust), solid 0..1 (motor thrust / peak), arm, fin (0..1 positions), streamer, landed, speed }
// Table sfx: { id, pos, phase, air, noz (valves open), edges, shots, hits (running counters) }.  Beam sfx: { id, pos, phase, hum }.
const KEY = 'sim.sound';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const FAN_RPM = 30000, BLADES = 12;            // 70 mm EDF at full thrust: blade-pass = 12 x 30000 / 60 = 6 kHz

export const audio = {
  enabled: localStorage.getItem(KEY) !== '0',
  dbg: {},                                      // last target values, read by the tests
  ctx: null,
  unlock() { if (!this.ctx && this.enabled) init(); if (this.ctx && this.enabled && this.ctx.state === 'suspended') this.ctx.resume(); },
  toggle() {
    this.enabled = !this.enabled; localStorage.setItem(KEY, this.enabled ? '1' : '0');
    if (this.enabled) this.unlock(); else if (this.ctx) this.ctx.suspend();
    return this.enabled;
  },
  update(st, camPos, speed, running) { if (this.ctx && this.enabled) tick(st, camPos, speed, running); },
};

let ctx, master, bus, busLp, noiseBuf, V, prev = {}, lastT = 0, spool = { rpm: 0 };

function noiseSrc(loop = true) { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = loop; if (loop) s.loopStart = Math.random(); return s; }
function chain(src, ...nodes) { let n = src; for (const x of nodes) { n.connect(x); n = x; } n.connect(bus); return n; }
function filt(type, f, q = 0.7) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function gain(v = 0) { const g = ctx.createGain(); g.gain.value = v; return g; }
function osc(type, f) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; }
// continuous voices: source -> filter -> gain -> bus
function noiseVoice(type, f, q) { const s = noiseSrc(), fl = filt(type, f, q), g = gain(0); chain(s, fl, g); s.start(); return { s, fl, g }; }
function toneVoice(type, f, lpf = 20000) { const o = osc(type, f), fl = filt('lowpass', lpf), g = gain(0); chain(o, fl, g); return { o, fl, g }; }

// one-shots (routed through the same distance bus)
function burst({ type = 'bandpass', f = 1000, q = 1, dur = 0.05, g = 0.4, delay = 0, f1 }) {
  const t = ctx.currentTime + delay, s = noiseSrc(false), fl = filt(type, f, q), e = gain(0);
  s.connect(fl); fl.connect(e); e.connect(bus); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.002); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function thump({ f0 = 150, f1 = 50, dur = 0.15, g = 0.5, delay = 0, type = 'sine' }) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), e = gain(0);
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.003); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(e); e.connect(bus); o.start(t); o.stop(t + dur + 0.05);
}
const clack = (d = 0) => { burst({ f: 2800, q: 2, dur: 0.03, g: 0.5, delay: d }); thump({ f0: 900, f1: 500, dur: 0.04, g: 0.18, delay: d, type: 'square' }); };
const sfxFx = {
  ignition: () => { burst({ type: 'lowpass', f: 2500, f1: 300, dur: 0.25, g: 0.7 }); thump({ f0: 120, f1: 35, dur: 0.25, g: 0.6 }); },
  stage: () => { clack(); clack(0.07); },
  flap: () => { for (let i = 0; i < 7; i++) burst({ f: 500 + Math.random() * 400, q: 0.8, dur: 0.07, g: 0.1 * (1 - i / 9), delay: i * 0.09 + Math.random() * 0.04 }); },
  clunk: () => { thump({ f0: 180, f1: 70, dur: 0.14, g: 0.5 }); burst({ type: 'lowpass', f: 1200, dur: 0.06, g: 0.3 }); },
  crash: () => { thump({ f0: 110, f1: 30, dur: 0.4, g: 0.9 }); burst({ type: 'lowpass', f: 2000, f1: 200, dur: 0.5, g: 0.8 }); burst({ f: 1500, q: 0.6, dur: 0.12, g: 0.4, delay: 0.1 }); },
  landed: () => { thump({ f0: 160, f1: 60, dur: 0.12, g: 0.3 }); burst({ type: 'lowpass', f: 900, dur: 0.1, g: 0.25 }); },
  valve: () => { burst({ f: 3500, q: 1.2, dur: 0.05, g: 0.2 }); thump({ f0: 1800, f1: 900, dur: 0.01, g: 0.08, type: 'square' }); },
  shot: () => { thump({ f0: 240, f1: 70, dur: 0.12, g: 0.55 }); burst({ f: 1800, q: 0.7, dur: 0.1, g: 0.35 }); },
  hit: () => { thump({ f0: 420, f1: 180, dur: 0.07, g: 0.4 }); burst({ f: 1300, q: 1, dur: 0.05, g: 0.3 }); },
  crackle: () => burst({ f: 1500 + Math.random() * 4000, q: 1.5, dur: 0.012 + Math.random() * 0.02, g: 0.12 + Math.random() * 0.15 }),
};

function init() {
  ctx = audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  master = gain(0.5);
  const lim = ctx.createDynamicsCompressor();   // limiter on the master bus: no clipping
  lim.threshold.value = -14; lim.knee.value = 6; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.15;
  master.connect(lim); lim.connect(ctx.destination);
  busLp = filt('lowpass', 16000, 0.5); bus = gain(1); bus.connect(busLp); busLp.connect(master);   // bus = distance gain, busLp = air absorption
  const bp = (f, q) => noiseVoice('bandpass', f, q);
  V = {
    fanBpf: toneVoice('sine', 1000), fanBpf2: toneVoice('sine', 2000), fanRot: toneVoice('triangle', 300, 1500), fanAir: bp(2000, 0.8),
    roar: noiseVoice('lowpass', 2500, 0.5), rumble: noiseVoice('lowpass', 220, 0.7), wind: bp(800, 0.7),
    armSv: toneVoice('sawtooth', 160, 900), finSv: toneVoice('sawtooth', 300, 1400),
    air: noiseVoice('highpass', 3000, 0.5), puff: bp(4200, 1), hum: toneVoice('sine', 100), hum2: toneVoice('sine', 200),
  };
}

const set = (p, v, t, k = 0.05) => p.setTargetAtTime(v, t, k);

function tick(st, camPos, speed, running) {
  const t = ctx.currentTime, dt = Math.min(0.1, Math.max(0.001, t - lastT)); lastT = t;
  const D = audio.dbg, rate = Math.sqrt(clamp(speed, 0.25, 4));          // sim speed shifts pitch (0.5x .. 2x)
  const same = st && prev.id === st.id, p = same ? prev : {};
  // ---- one-shot events, from state edges (also fire on the frame a run ends, i.e. while paused) ----
  if (st && same) {
    if (st.phase !== prev.phase) {
      if (st.phase === 'BOOST') sfxFx.ignition();
      else if (st.phase === 'STAGING') sfxFx.stage();
      else if (st.phase === 'CAUGHT') sfxFx.clunk();
      else if (st.phase === 'CRASH') sfxFx.crash();
    }
    if (st.streamer && !p.streamer) sfxFx.flap();
    if (st.landed && !p.landed) sfxFx.landed();
    for (let i = Math.min(3, (st.edges || 0) - (p.edges || 0)); i > 0; i--) sfxFx.valve();
    if ((st.shots || 0) > (p.shots || 0)) sfxFx.shot();
    if ((st.hits || 0) > (p.hits || 0)) sfxFx.hit();
  }
  // ---- continuous voices ----
  const on = st && running ? 1 : 0, s = st || {};
  const dist = st && st.pos ? camPos.distanceTo(st.pos) : 1;
  set(bus.gain, clamp(1 / (1 + dist / 3), 0.02, 1), t, 0.1);                 // inverse-distance loudness
  set(busLp.frequency, clamp(16000 / (1 + dist / 5), 500, 16000), t, 0.1);   // air absorbs the highs
  const f = on * clamp(s.fan || 0, 0, 1), rpm = FAN_RPM * Math.sqrt(f);       // rpm ∝ sqrt(thrust)
  const bpf = clamp(BLADES * rpm / 60 * rate, 20, 12000), fg = f > 0.004 ? 1 : 0;
  set(V.fanBpf.o.frequency, bpf, t, 0.04); set(V.fanBpf2.o.frequency, clamp(bpf * 2, 20, 16000), t, 0.04); set(V.fanRot.o.frequency, clamp(rpm / 60 * rate, 20, 2000), t, 0.04);
  set(V.fanBpf.g.gain, fg * (0.02 + 0.10 * f), t); set(V.fanBpf2.g.gain, fg * 0.03 * f, t); set(V.fanRot.g.gain, fg * 0.06 * f, t);
  set(V.fanAir.g.gain, fg * 0.35 * f, t); set(V.fanAir.fl.frequency, 1500 + 3500 * f, t);
  const so = on * clamp(s.solid || 0, 0, 1);
  set(V.roar.g.gain, 0.55 * Math.pow(so, 0.7), t, 0.02); set(V.roar.fl.frequency, 1500 + 3000 * so, t, 0.03); set(V.rumble.g.gain, 0.9 * so, t, 0.02);
  if (so > 0.02 && Math.random() < 90 * so * dt) sfxFx.crackle();
  const sp = on * (s.speed || 0);
  set(V.wind.g.gain, 0.4 * clamp((sp / 40) ** 2, 0, 1), t, 0.1); set(V.wind.fl.frequency, 400 + sp * 35, t, 0.1);   // rush ∝ speed²
  const arm = clamp(on * Math.abs((s.arm || 0) - (p.arm ?? s.arm ?? 0)) / dt / 1.5, 0, 1), fin = clamp(on * Math.abs((s.fin || 0) - (p.fin ?? s.fin ?? 0)) / dt / 1.5, 0, 1);
  const wob = 1 + 0.06 * Math.sin(t * 40);
  set(V.armSv.g.gain, 0.05 * arm, t, 0.02); set(V.armSv.o.frequency, 150 * rate * wob, t, 0.02);
  set(V.finSv.g.gain, 0.03 * fin, t, 0.02); set(V.finSv.o.frequency, 290 * rate * wob, t, 0.02);
  set(V.air.g.gain, on * (s.air ? 0.045 : 0), t, 0.2);
  set(V.puff.g.gain, on * Math.min(0.15, (s.noz || 0) * 0.04), t, 0.02);
  set(V.hum.g.gain, on * (s.hum ? 0.012 : 0), t, 0.2); set(V.hum2.g.gain, on * (s.hum ? 0.005 : 0), t, 0.2);
  Object.assign(D, { id: s.id, fanGain: V.fanBpf.g.gain.value, fanTarget: fg * (0.02 + 0.10 * f), fanHz: bpf, fanRpm: rpm, solidTarget: 0.55 * Math.pow(so, 0.7), windTarget: 0.4 * clamp((sp / 40) ** 2, 0, 1), armTarget: 0.05 * arm, dist, busGain: clamp(1 / (1 + dist / 3), 0.02, 1) });
  prev = st ? { id: st.id, phase: st.phase, streamer: st.streamer, landed: st.landed, edges: st.edges, shots: st.shots, hits: st.hits, arm: st.arm, fin: st.fin } : {};
}
