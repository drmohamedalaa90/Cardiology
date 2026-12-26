// The patient monitor of the final ("Save the patient"): a moving ECG trace beside heart rate, blood pressure and oxygen.
// The trace is drawn from its rhythm; it is an illustration, not a recorded ECG.
export const RHYTHMS = { sinus: "Sinus rhythm", "tall t": "Tall T waves", "st elevation": "ST elevation", af: "Atrial fibrillation", vt: "Ventricular tachycardia", vf: "Ventricular fibrillation", block: "Complete heart block", flat: "Flat line" };
const LOOP = 24;                 // seconds before the trace repeats
const bump = (t, at, width, h) => h * Math.exp(-((t - at) ** 2) / (2 * width * width));
const noise = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const lists = new Map();
function beats(rh, hr) {
  const k = rh + hr; if (lists.has(k)) return lists.get(k);
  const out = [], rr = 60 / Math.max(20, hr || 75);
  for (let t = 0, i = 0; t < LOOP - rr * .5; i++) { out.push(t); t += rh === "af" ? rr * (.62 + noise(i + 1) * .78) : rr; }
  lists.set(k, out); return out;
}
function beat(rh, d) {
  if (rh === "vt") return bump(d, 0, .055, 1.05) + bump(d, .17, .06, -.65);
  if (rh === "block") return bump(d, 0, .04, .95) + bump(d, .08, .03, -.45) + bump(d, .36, .07, -.3);
  const p = rh === "af" ? 0 : bump(d, -.16, .022, .13), qrs = bump(d, -.03, .008, -.12) + bump(d, 0, .011, 1.1) + bump(d, .032, .01, -.28);
  if (rh === "tall t") return p + qrs + bump(d, .09, .03, -.2) + bump(d, .25, .045, .8);
  if (rh === "st elevation") return p + qrs + bump(d, .1, .05, .38) + bump(d, .22, .06, .6);
  return p + qrs + bump(d, .26, .04, .24);
}
// Height of the trace at second t.
export function trace(rh, hr, t) {
  const at = ((t % LOOP) + LOOP) % LOOP;
  if (rh === "flat") return Math.sin(at * 1.7) * .015;
  if (rh === "vf") { const w = .55 + .4 * Math.sin(at * 1.1) * Math.sin(at * .43); return w * (Math.sin(at * 31 + 2.2 * Math.sin(at * 2.3)) * .5 + Math.sin(at * 24 + 1.7 * Math.sin(at * 3.1)) * .42 + Math.sin(at * 43) * .14); }
  let y = rh === "af" ? Math.sin(at * 38) * .035 + Math.sin(at * 47 + 1) * .03 : 0;
  if (rh === "block") for (let p = at % .68, i = -1; i < 2; i++) y += bump(p - i * .68, .2, .024, .15);
  for (const b of beats(rh, rh === "block" ? Math.min(hr || 36, 45) : hr)) { const d = at - b; if (d > -.3 && d < .6) y += beat(rh, d); }
  return y;
}
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const monitorHtml = (m) => `<div class="cup-mon ${["vf", "flat", "vt"].includes(m.rh) ? "is-alarm" : ""}" role="img" aria-label="Patient monitor"><canvas data-rh="${esc(m.rh)}" data-hr="${Number(m.hr) || 0}"></canvas>
  <div class="is-hr"><small>HR</small><b>${m.hr || "– –"}</b></div><div class="is-bp"><small>BP</small><b>${esc(m.bp || "– –")}</b></div><div class="is-sp"><small>SpO₂</small><b>${m.sp ? m.sp + "%" : "– –"}</b></div></div>`;

// One loop draws every monitor on the page, and stops when there is none.
const still = matchMedia("(prefers-reduced-motion:reduce)").matches, SPEED = 5.5; // seconds across the screen
let running = false;
function draw(c, now) {
  const r = c.getBoundingClientRect(); if (!r.width) return;
  const k = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext("2d"), t = now / 1000, head = still ? w : ((t % SPEED) / SPEED) * w, from = still ? 0 : t - (t % SPEED), gap = still ? 0 : w * .035, yOf = (v) => h * .66 - v * h * .46;
  g.clearRect(0, 0, w, h); g.strokeStyle = "rgba(0,230,118,.11)"; g.lineWidth = 1; g.beginPath();
  const cell = h / 5; for (let x = cell; x < w; x += cell) { g.moveTo(x, 0); g.lineTo(x, h); } for (let y = cell; y < h; y += cell) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke();
  g.strokeStyle = "#00e676"; g.lineWidth = Math.max(2, h * .022); g.lineJoin = "round"; g.shadowColor = "#00e676"; g.shadowBlur = 6 * k; g.beginPath();
  let pen = false;
  for (let x = 0; x <= w; x += k) {
    if (x > head && x < head + gap) { pen = false; continue; }
    const v = trace(c.dataset.rh, Number(c.dataset.hr), from + (x / w) * SPEED - (x > head ? SPEED : 0));
    pen ? g.lineTo(x, yOf(v)) : g.moveTo(x, yOf(v)); pen = true;
  }
  g.stroke(); g.shadowBlur = 0;
}
export function runMonitors() {
  if (running) return; running = true;
  const frame = () => { const all = document.querySelectorAll(".cup-mon canvas"); if (!all.length) { running = false; return; } for (const c of all) draw(c, Date.now()); if (still) { running = false; return; } requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
}
