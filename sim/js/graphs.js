// Small engineering-style 2D charts (canvas). Redrawn by main.js at <= 10 Hz.
export const COL = { accent: '#1F3BD6', warm: '#C8641E', ink: '#1b2230', mute: '#6b7280', grid: '#e3e6ea', axis: '#9aa1ab', grey: '#8a9099', green: '#3f7d4e' };
const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

export function niceTicks(a, b, n = 4) {
  if (!(b > a)) b = a + 1;
  const raw = (b - a) / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  const out = []; for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + 1e-9; v += step) out.push(+v.toFixed(10));
  return { ticks: out, step };
}
const fmt = (v, step) => { const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); return v.toFixed(Math.min(d, 3)); };

export class Chart {
  constructor(parent, title, unit = '', h = 104) {
    this.el = document.createElement('div'); this.el.className = 'chart';
    this.cv = document.createElement('canvas'); this.el.appendChild(this.cv); parent.appendChild(this.el);
    this.title = title; this.unit = unit; this.h = h; this.legend = [];
  }
  begin() {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = this.el.clientWidth || 270, h = this.h;
    if (this.cv.width !== Math.round(w * dpr) || this.cv.height !== Math.round(h * dpr)) {
      this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr); this.cv.style.height = h + 'px';
    }
    const g = this.cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.font = `600 10.5px -apple-system, "Helvetica Neue", Arial, sans-serif`; g.fillStyle = COL.ink; g.textBaseline = 'top'; g.textAlign = 'left';
    g.fillText(this.title, 0, 0);
    let x = g.measureText(this.title).width + 6;
    g.font = `10px ${MONO}`; g.fillStyle = COL.mute; if (this.unit) { g.fillText('[' + this.unit + ']', x, 1); x += g.measureText('[' + this.unit + ']').width + 10; }
    let lx = w;
    for (const [name, c, dash] of [...this.legend].reverse()) {
      const tw = g.measureText(name).width; lx -= tw; g.fillStyle = COL.mute; g.fillText(name, lx, 1);
      lx -= 16; g.strokeStyle = c; g.lineWidth = 1.5; g.setLineDash(dash ? [3, 2] : []); g.beginPath(); g.moveTo(lx, 6); g.lineTo(lx + 12, 6); g.stroke(); g.setLineDash([]); lx -= 8;
    }
    this.g = g; this.w = w;
    return g;
  }
  // Axes box with ticks; returns mapping functions.
  frame(xr, yr, xLabel, o = {}) {
    const g = this.g, L = o.left ?? 36, T = 16, R = this.w - 4, B = this.h - (xLabel ? 24 : 12);
    const X = v => L + (v - xr[0]) / (xr[1] - xr[0]) * (R - L), Yf = v => B - (v - yr[0]) / (yr[1] - yr[0]) * (B - T);
    g.font = `9px ${MONO}`; g.fillStyle = COL.mute; g.lineWidth = 1;
    const xt = niceTicks(xr[0], xr[1], o.xn ?? 5), yt = niceTicks(yr[0], yr[1], o.yn ?? 3);
    g.strokeStyle = COL.grid; g.beginPath();
    for (const v of xt.ticks) { const x = Math.round(X(v)) + 0.5; g.moveTo(x, T); g.lineTo(x, B); }
    for (const v of yt.ticks) { const y = Math.round(Yf(v)) + 0.5; g.moveTo(L, y); g.lineTo(R, y); }
    g.stroke();
    g.strokeStyle = COL.axis; g.strokeRect(L + 0.5, T + 0.5, R - L, B - T);
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (const v of xt.ticks) g.fillText(fmt(v, xt.step), X(v), B + 2);
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of yt.ticks) g.fillText(fmt(v, yt.step), L - 3, Yf(v));
    if (xLabel) { g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillText(xLabel, R, this.h); }
    this.box = { L, T, R, B };
    return { X, Y: Yf, L, T, R, B };
  }
  clip(fn) { const { L, T, R, B } = this.box, g = this.g; g.save(); g.beginPath(); g.rect(L, T, R - L, B - T); g.clip(); fn(g); g.restore(); }
}

// Time series: add(t, [v0, v1, ...]); marks are vertical event lines.
export class TimePlot extends Chart {
  constructor(parent, o) {
    super(parent, o.title, o.unit, o.h);
    this.o = Object.assign({ yMin: undefined, yMax: undefined, tMin: 10 }, o);
    this.series = o.series; this.legend = o.series.length > 1 || o.legend ? o.series.map(s => [s.name, s.color, s.dash]) : [];
    this.clear();
  }
  clear() { this.t = []; this.d = this.series.map(() => []); this.marks = []; }
  add(t, vals) { this.t.push(t); vals.forEach((v, i) => this.d[i].push(v)); if (this.t.length > 3000) { this.t.shift(); this.d.forEach(a => a.shift()); } }
  mark(t, text) { this.marks.push([t, text]); }
  draw() {
    const g = this.begin(), o = this.o;
    const t0 = this.t.length ? Math.min(0, this.t[0]) : 0, t1 = Math.max(o.tMin + t0, this.t.length ? this.t[this.t.length - 1] : 0);
    let lo = Infinity, hi = -Infinity;
    for (const a of this.d) for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (o.yMin !== undefined) lo = Math.min(lo, o.yMin); if (o.yMax !== undefined) hi = Math.max(hi, o.yMax);
    if (hi - lo < 1e-6) hi = lo + 1;
    const pad = (hi - lo) * 0.08; if (o.yMin === undefined || lo < o.yMin) lo -= pad; hi += pad;
    const f = this.frame([t0, t1], [lo, hi], 't [s]');
    this.clip(g => {
      this.marks.forEach(([t, text], mi) => {
        const x = Math.round(f.X(t)) + 0.5; g.strokeStyle = COL.axis; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(x, f.T); g.lineTo(x, f.B); g.stroke(); g.setLineDash([]);
        g.font = `9px ${MONO}`; g.fillStyle = COL.mute; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(text, x + 2, f.T + 2 + (mi % 2) * 10);
      });
      this.series.forEach((s, i) => {
        const a = this.d[i]; if (!a.length) return;
        g.strokeStyle = s.color; g.lineWidth = 1.5; g.setLineDash(s.dash ? [3, 2] : []); g.beginPath();
        for (let k = 0; k < a.length; k++) { const x = f.X(this.t[k]), y = f.Y(a[k]); k ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke(); g.setLineDash([]);
        const k = a.length - 1; g.fillStyle = s.color; g.beginPath(); g.arc(f.X(this.t[k]), f.Y(a[k]), 2, 0, 6.283); g.fill();
      });
    });
  }
}

// Free-form chart: draw(chart) does its own frame/plot.
export class CustomPlot extends Chart {
  constructor(parent, title, unit, h, draw, legend = []) { super(parent, title, unit, h); this.fn = draw; this.legend = legend; }
  draw() { this.begin(); this.fn(this, this.g); }
}
