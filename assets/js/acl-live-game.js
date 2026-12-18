// CardioCoin Challenge: the 15-question prize ladder inside a public live event.
// Episodes with several competitors, fans answering every question (top-3 fans podium), host timers,
// and a star-rated question bank (questions 1-3 one star ... 13-15 five stars).
// Admin: stage (projector), step-by-step controls and the question bank.
// Guests: register, speed question, hot seat with helps, fan answers, friend answer.
import { parsePastedQuestion } from "./acl-live-core.js?v=20261218a";
import { askConfirm, askText } from "./acl-dialog.js?v=20261218a";

export const LADDER = [100, 200, 300, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 750000, 1000000];
const CHECKPOINTS = [5, 10];
const L = ["A", "B", "C", "D"];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const secs = (ms) => (Number(ms) / 1000).toFixed(2) + " s";

/* ---------- artwork (original) ---------- */
export const COIN = `<svg class="cc-coin" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="ccg" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#fff3b0"/><stop offset=".45" stop-color="#f5c542"/><stop offset="1" stop-color="#b9800f"/></radialGradient></defs>
  <circle cx="32" cy="32" r="30" fill="url(#ccg)" stroke="#8a5d08" stroke-width="2"/><circle cx="32" cy="32" r="24" fill="none" stroke="#a8720c" stroke-width="1.5" stroke-dasharray="2 3"/>
  <path d="M32 47 C18 37 15 29 20 24 C24 20 30 22 32 27 C34 22 40 20 44 24 C49 29 46 37 32 47Z" fill="#c62f3a" stroke="#7d1620" stroke-width="1.2"/>
  <path d="M16 33 H25 L28 27 L32 39 L35 30 H48" fill="none" stroke="#fff6d8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICONS = {
  fifty: `<svg viewBox="0 0 48 48" aria-hidden="true"><text x="24" y="30" text-anchor="middle" font-size="15" font-weight="900" fill="currentColor" font-family="system-ui,sans-serif">50:50</text></svg>`,
  audience: `<svg viewBox="0 0 48 48" aria-hidden="true" fill="currentColor"><rect x="8" y="24" width="6" height="14" rx="1.5"/><rect x="17" y="16" width="6" height="22" rx="1.5"/><rect x="26" y="20" width="6" height="18" rx="1.5"/><rect x="35" y="11" width="6" height="27" rx="1.5"/><rect x="6" y="40" width="37" height="2.5" rx="1"/></svg>`,
  friend: `<svg viewBox="0 0 48 48" aria-hidden="true" fill="currentColor"><path d="M14 8c2 0 6 7 6 9s-3 3-3 5c0 3 6 9 9 9 2 0 3-3 5-3s9 4 9 6c0 3-4 7-8 7C21 41 7 27 7 16c0-4 4-8 7-8z"/></svg>`,
  expert: `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M12 7v10a8 8 0 0 0 16 0V7"/><path d="M20 25v6a9 9 0 0 0 18 0v-4"/><circle cx="38" cy="23" r="4.5"/></svg>`,
  switch: `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M37 17A15 15 0 0 0 10 20"/><path d="M37 8v9h-9"/><path d="M11 31a15 15 0 0 0 27-3"/><path d="M11 40v-9h9"/></svg>`
};
const HELP_NAMES = { fifty: "Remove two answers", audience: "Attendees vote", friend: "Ask a friend", expert: "Ask the expert", switch: "Change the question" };
const HELPS = Object.keys(HELP_NAMES);

/* ---------- original sound effects (synthesised, no recordings) ---------- */
let ac = null, beatTimer = null, muted = localStorage.getItem("cc-muted") === "1";
const audio = () => {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ac.state === "suspended") ac.resume().catch(() => {});
  return ac;
};
document.addEventListener("pointerdown", () => { if (ac) audio(); }, { passive: true });
// Every sound goes through one master: a strong boost for big rooms and projectors, then a limiter
// so the loud parts never distort. The music bus gets an extra lift so it is as present as the effects.
let master = null;
const BOOST = 3.2, MUSIC_LIFT = 2.4;
function out() {
  const a = audio(); if (!a) return null;
  if (!master) {
    const lim = a.createDynamicsCompressor();
    lim.threshold.value = -8; lim.knee.value = 4; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.2;
    master = a.createGain(); master.gain.value = BOOST;
    master.connect(lim).connect(a.destination);
  }
  return master;
}
function tone(freq, start, dur, { type = "triangle", vol = 0.18, slide = 0 } = {}) {
  const a = audio(); if (!a || muted) return;
  const t = a.currentTime + start, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out()); o.start(t); o.stop(t + dur + 0.05);
}
const chord = (notes, start, dur, opts) => notes.forEach((f) => tone(f, start, dur, opts));
const SOUND = {
  question() { tone(392, 0, 0.18); tone(523, 0.16, 0.3); },
  correct() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.32)); chord([523, 659, 784], 0.48, 0.7, { vol: 0.12 }); },
  checkpoint() { [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.14, 0.3, { type: "sawtooth", vol: 0.1 })); chord([523, 659, 784, 1047], 0.6, 1.4, { vol: 0.12 }); chord([587, 740, 880], 1.9, 1.2, { vol: 0.1 }); },
  wrong() { tone(330, 0, 0.45, { type: "sawtooth", vol: 0.12, slide: 0.7 }); tone(220, 0.4, 0.9, { type: "sawtooth", vol: 0.12, slide: 0.6 }); },
  help() { tone(700, 0, 0.35, { type: "sine", vol: 0.12, slide: 2 }); },
  big() { for (let i = 0; i < 3; i++) chord([523 * (1 + i * 0.125), 659 * (1 + i * 0.125), 784 * (1 + i * 0.125)], i * 0.45, 0.6, { type: "sawtooth", vol: 0.08 }); chord([523, 659, 784, 1047, 1319], 1.4, 2.2, { vol: 0.12 }); },
  heartbeat(on) {
    clearInterval(beatTimer); beatTimer = null;
    if (!on) return;
    const beat = () => { tone(62, 0, 0.16, { type: "sine", vol: 0.5 }); tone(55, 0.2, 0.18, { type: "sine", vol: 0.4 }); };
    beat(); beatTimer = setInterval(beat, 900);
  },
  // Safe points (questions 5 and 10): a grand brass fanfare with a timpani roll.
  safe() {
    const a = audio(); if (!a || muted) return;
    const t0 = a.currentTime + 0.05;
    timpani(t0, 1.1);
    const D = [146.8, 185, 220, 293.7], G = [146.8, 196, 246.9, 293.7], A = [164.8, 220, 277.2, 329.6], D2 = [146.8, 220, 293.7, 370, 440, 587.3];
    [[D, 0.9, 0.45], [G, 1.4, 0.45], [A, 1.9, 0.55], [D2, 2.55, 2.6]].forEach(([ch, at, dur]) => ch.forEach((f) => brass(f, t0 + at, dur, 0.05)));
    [587.3, 740, 880, 1174.7].forEach((f, i) => note(f, t0 + 2.55 + i * 0.09, 1.9, { type: "triangle", vol: 0.05 }));
    timpani(t0 + 2.5, 0.5);
  },
  // Welcome a competitor: drum roll, a rising brass call, then a big bright chord with shimmer (about 7 s).
  welcome() {
    const a = audio(); if (!a || muted) return;
    const t0 = a.currentTime + 0.05;
    timpani(t0, 1.6);
    [[146.8, 1.7], [196, 2.05], [246.9, 2.4], [293.7, 2.75], [392, 3.1]].forEach(([f, at]) => brass(f, t0 + at, 0.42, 0.06));
    [196, 246.9, 293.7, 392, 493.9, 587.3].forEach((f) => brass(f, t0 + 3.6, 3.2, 0.045));
    [784, 987.8, 1174.7, 1568].forEach((f, i) => note(f, t0 + 3.6 + i * 0.12, 2.6, { type: "triangle", vol: 0.04 }));
    timpani(t0 + 3.5, 0.45);
  },
  // Ask a friend: a phone ringing (two rings), stops by itself.
  ring() {
    const a = audio(); if (!a || muted) return;
    const t0 = a.currentTime + 0.05;
    for (const start of [0, 1.3]) for (let k = 0; k < 16; k++) {
      const t = t0 + start + k * 0.05;
      note(k % 2 ? 1300 : 1600, t, 0.045, { type: "square", vol: 0.035 });
    }
  },
  // Ask the expert: the message whooshes out.
  sent() {
    const a = audio(); if (!a || muted) return;
    const t = a.currentTime + 0.03, s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = noise(); f.type = "bandpass"; f.Q.value = 1.4; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3500, t + 0.35);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    s.connect(f).connect(g).connect(out()); s.start(t); s.stop(t + 0.45);
    tone(880, 0.32, 0.12, { type: "sine", vol: 0.1 });
  },
  // A reply arrives (expert message or the friend's answer).
  ping() { tone(988, 0, 0.14, { type: "sine", vol: 0.14 }); tone(1319, 0.12, 0.3, { type: "sine", vol: 0.12 }); },
  // Wrong answer: the crowd groans "Ohh…", then a sad descending trombone.
  wrong2() {
    const a = audio(); if (!a || muted) return;
    const t0 = a.currentTime + 0.05;
    const f1 = a.createBiquadFilter(), f2 = a.createBiquadFilter(), g = a.createGain();
    f1.type = f2.type = "bandpass"; f1.frequency.value = 480; f1.Q.value = 5; f2.frequency.value = 820; f2.Q.value = 7;
    g.gain.value = 1; f1.connect(g); f2.connect(g); g.connect(out());
    for (let i = 0; i < 16; i++) {
      const o = a.createOscillator(), v = a.createGain(), s = t0 + Math.random() * 0.14, f = 130 + Math.random() * 170;
      o.type = "sawtooth"; o.frequency.setValueAtTime(f * 1.06, s); o.frequency.exponentialRampToValueAtTime(f * 0.86, s + 1.9);
      v.gain.setValueAtTime(0.0001, s); v.gain.exponentialRampToValueAtTime(0.045, s + 0.28); v.gain.setValueAtTime(0.045, s + 0.8); v.gain.exponentialRampToValueAtTime(0.0001, s + 2.1);
      o.connect(v); v.connect(f1); v.connect(f2); o.start(s); o.stop(s + 2.2);
    }
    const n = a.createBufferSource(), nf = a.createBiquadFilter(), ng = a.createGain();
    n.buffer = noise(); nf.type = "bandpass"; nf.frequency.value = 650; nf.Q.value = 1.2;
    ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.05, t0 + 0.3); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9);
    n.connect(nf).connect(ng).connect(out()); n.start(t0); n.stop(t0 + 2);
    [[196, 0.42], [185, 0.42], [174.6, 0.42], [164.8, 1.5]].reduce((at, [f, d], i) => { brass(f, t0 + at, d, 0.07, i === 3 ? 6 : 0); return at + d + 0.04; }, 1.7);
  }
};

/* ---------- original game music (synthesised): question bed and suspense ---------- */
let noiseBuf = null;
function noise() {
  const a = audio();
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  return noiseBuf;
}
// One note at an absolute time, optionally into a given bus.
function note(freq, t, dur, { type = "triangle", vol = 0.1, dest = null, cutoff = 0 } = {}) {
  const a = audio(); if (!a || muted) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o.connect(g);
  if (cutoff) { const f = a.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = cutoff; node = node.connect(f); }
  node.connect(dest || out()); o.start(t); o.stop(t + dur + 0.05);
}
function brass(freq, t, dur, vol, vibrato = 0) {
  const a = audio(); if (!a || muted) return;
  const o = a.createOscillator(), o2 = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain();
  o.type = o2.type = "sawtooth"; o.frequency.setValueAtTime(freq, t); o2.frequency.setValueAtTime(freq * 1.004, t);
  f.type = "lowpass"; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(2600, t + 0.08); f.frequency.linearRampToValueAtTime(1500, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.06); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (vibrato) { const l = a.createOscillator(), lg = a.createGain(); l.frequency.value = vibrato; lg.gain.value = freq * 0.03; l.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency); l.start(t + 0.3); l.stop(t + dur); }
  o.connect(f); o2.connect(f); f.connect(g).connect(out());
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}
function timpani(t, roll) {
  const a = audio(); if (!a || muted) return;
  for (let x = 0; x < roll; x += 0.07) {
    const o = a.createOscillator(), g = a.createGain(), v = 0.05 + (x / roll) * 0.2;
    o.type = "sine"; o.frequency.setValueAtTime(95, t + x); o.frequency.exponentialRampToValueAtTime(70, t + x + 0.25);
    g.gain.setValueAtTime(0.0001, t + x); g.gain.exponentialRampToValueAtTime(v, t + x + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + x + 0.3);
    o.connect(g).connect(out()); o.start(t + x); o.stop(t + x + 0.35);
  }
}
const MUSIC = (() => {
  let mode = "none", level = 0, bus = null, timer = null, step = 0, nextAt = 0, drones = [];
  // A minor game-show ostinato: Am – F – Dm – E, the bass and tempo rise with the level.
  const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [146.8, 174.6, 220], [164.8, 207.7, 246.9]];
  function stop() {
    clearInterval(timer); timer = null;
    const a = ac, b = bus, ds = drones;
    bus = null; drones = [];
    if (a && b) { b.gain.cancelScheduledValues(a.currentTime); b.gain.setTargetAtTime(0.0001, a.currentTime, 0.2); setTimeout(() => { ds.forEach((n) => { try { n.stop(); } catch {} }); try { b.disconnect(); } catch {} }, 1500); }
  }
  function questionBed() {
    const a = audio();
    const beat = Math.max(0.2, 0.3 - level * 0.006); // eighth notes
    while (nextAt < a.currentTime + 0.25) {
      const bar = Math.floor(step / 8), ch = CHORDS[bar % 4], i = step % 8;
      note(ch[[0, 1, 2, 1, 0, 2, 1, 2][i]] * 2, nextAt, beat * 0.9, { type: "triangle", vol: 0.035, dest: bus, cutoff: 2400 });
      if (i % 4 === 0) note(ch[0] / 2, nextAt, beat * 3.6, { type: "sawtooth", vol: 0.04 + Math.min(level, 15) * 0.002, dest: bus, cutoff: 420 });
      if (i === 0) ch.forEach((f) => note(f, nextAt, beat * 8, { type: "sine", vol: 0.018, dest: bus }));
      if (level >= 6 && i % 2 === 0) note(58, nextAt, 0.14, { type: "sine", vol: 0.09, dest: bus });
      nextAt += beat; step++;
    }
  }
  function suspense() {
    const a = audio();
    // Ticking clock and a deep string swell every two seconds over a rising drone.
    while (nextAt < a.currentTime + 0.25) {
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = noise(); f.type = "highpass"; f.frequency.value = step % 2 ? 5200 : 7000;
      g.gain.setValueAtTime(0.0001, nextAt); g.gain.exponentialRampToValueAtTime(step % 2 ? 0.03 : 0.05, nextAt + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, nextAt + 0.06);
      s.connect(f).connect(g).connect(bus); s.start(nextAt, Math.random()); s.stop(nextAt + 0.08);
      if (step % 4 === 0) [110, 130.8].forEach((fr) => note(fr, nextAt, 2.2, { type: "sawtooth", vol: 0.025, dest: bus, cutoff: 700 }));
      nextAt += 0.5; step++;
    }
  }
  function start(kind) {
    const a = audio(); if (!a) return;
    bus = a.createGain(); bus.gain.setValueAtTime(0.0001, a.currentTime); bus.gain.exponentialRampToValueAtTime(MUSIC_LIFT, a.currentTime + 0.6); bus.connect(out());
    step = 0; nextAt = a.currentTime + 0.1;
    if (kind === "suspense") {
      const f = a.createBiquadFilter(), g = a.createGain();
      f.type = "lowpass"; f.frequency.setValueAtTime(180, a.currentTime); f.frequency.linearRampToValueAtTime(900, a.currentTime + 25);
      g.gain.value = 0.05; f.connect(g).connect(bus);
      [55, 55.4, 82.4].forEach((fr) => { const o = a.createOscillator(); o.type = "sawtooth"; o.frequency.value = fr; o.connect(f); o.start(); drones.push(o); });
    }
    const run = kind === "suspense" ? suspense : questionBed;
    run(); timer = setInterval(run, 60);
  }
  return {
    set(next, lv = 0) {
      if (muted || (next !== "none" && !audio())) next = "none";
      if (next === mode && (next !== "question" || lv === level)) return;
      stop(); mode = next; level = lv;
      SOUND.heartbeat(next === "suspense");
      if (next !== "none") start(next);
    }
  };
})();

/* ---------- shared pieces ---------- */
function ladderHtml(g) {
  const cur = g?.status === "playing" || g?.status === "won" || g?.status === "lost" || g?.status === "walked" ? g.level : 0;
  return `<ol class="cc-ladder">${LADDER.map((amt, i) => i + 1).reverse().map((lv) => {
    const passed = lv < cur || (lv === cur && g.answer_state === "correct");
    return `<li class="${lv === cur ? "is-current" : ""} ${CHECKPOINTS.includes(lv) || lv === 15 ? "is-safe" : ""} ${passed ? "is-passed" : ""}"><b>${lv}</b><span>${fmt(LADDER[lv - 1])}</span></li>`;
  }).join("")}</ol>`;
}
// After a safe point (questions 5 and 10): the competitor's remaining helps, one by one with a moving icon.
const HELP_LINES = {
  fifty: "Two wrong answers disappear.",
  audience: "The attendees vote on their phones.",
  friend: "Call a friend in the hall for their answer.",
  expert: "The expert gives you a tip.",
  switch: "Swap the question for a new one of the same level."
};
function safeHelpsHtml(g, { phone = false } = {}) {
  if (!(g?.status === "playing" && g.answer_state === "correct" && CHECKPOINTS.includes(g.level))) return "";
  const used = g.lifelines || {}, left = HELPS.filter((h) => !used[h]);
  const name = esc(g.contestant?.name || "");
  const rows = left.length
    ? left.map((h, i) => `<li style="--i:${i}"><span class="cc-safe-icon cc-anim-${h}">${ICONS[h]}</span><span class="cc-safe-text"><b>${HELP_NAMES[h]}</b><small>${HELP_LINES[h]}</small></span></li>`).join("")
    : `<li style="--i:0" class="is-none"><span class="cc-safe-text"><b>No helps left</b><small>From here on it is all ${phone ? "you" : name}. Trust your knowledge!</small></span></li>`;
  return `<div class="cc-safe ${phone ? "is-phone" : ""}" role="status" style="${animT("safe:" + g.id + ":" + g.level)}"><div class="cc-safe-card">
    <p class="cc-safe-kick">🛡 SAFE POINT REACHED</p>
    <h3>${fmt(LADDER[g.level - 1])} CardioCoins are safe!</h3>
    <p class="cc-safe-sub">${phone ? "Your" : name + ", your"} helps for the road ahead${left.length ? ` · ${left.length} left` : ""}</p>
    <ul class="cc-safe-list">${rows}</ul></div></div>`;
}
/* ---------- one screen, no scrolling ----------
   Shrinks the content (CSS zoom) until it fits its box; it grows back when there is room again. Below `min`, the box scrolls. */
export function fitInto(box, inner, { min = 0.5, space = null } = {}) {
  if (!box || !inner || !box.isConnected) return;
  const cs = getComputedStyle(box);
  const avail = space ?? box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
  if (avail < 80) return;
  let z = Number(inner.dataset.zoom || 1);
  for (let i = 0; i < 4; i++) {
    const h = inner.getBoundingClientRect().height;
    if (!h) return;
    const next = Math.max(min, Math.min(1, z * avail / h));
    if (Math.abs(next - z) < 0.005) break;
    z = Math.floor(next * 1000) / 1000;
    inner.style.zoom = z === 1 ? "" : String(z);
  }
  // Margins and borders the measure above misses: if the box still scrolls, shrink by what is left.
  const over = space === null ? box.scrollHeight - box.clientHeight : 0;
  if (over > 1 && z > min) { z = Math.max(min, Math.floor(z * (1 - (over + 2) / box.scrollHeight) * 1000) / 1000); inner.style.zoom = String(z); }
  inner.dataset.zoom = String(z);
}

/* ---------- ask a friend: search by name ---------- */
const normName = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
const friendSearchHtml = (id, q) => `<input type="search" id="${id}" class="cc-fq" data-fq placeholder="🔍 Search a name…" value="${esc(q || "")}" autocomplete="off" enterkeyhint="search">`;
const friendBtn = (attr, p) => `<button type="button" ${attr}="${p.id}" data-fname="${esc(normName(p.name))}">${esc(p.name)}</button>`;
// Hides the names that do not match; the stage friend and Cancel stay. Enter picks the only match.
function filterFriends(root, q) {
  const words = normName(q).split(" ").filter(Boolean);
  root?.querySelectorAll("[data-fq]").forEach((inp) => {
    const box = inp.parentElement;
    let shown = 0;
    box.querySelectorAll("[data-fname]").forEach((b) => {
      const name = b.dataset.fname, ok = words.every((w) => name.includes(w));
      b.style.display = ok ? "" : "none"; if (ok) shown++;
    });
    let none = box.querySelector(".cc-fnone");
    if (!none) { none = document.createElement("span"); none.className = "cc-fnone"; box.querySelector("[data-fname]")?.parentElement.prepend(none); }
    none.textContent = shown || !words.length ? "" : "No registered player with that name.";
  });
}
function friendEnter(e) {
  if (e.key !== "Enter" || !e.target.matches?.("[data-fq]")) return;
  e.preventDefault();
  const vis = [...e.target.parentElement.querySelectorAll("[data-fname]")].filter((b) => b.style.display !== "none");
  if (vis.length === 1) vis[0].click();
}
// Puts the focus (and caret) back in a search box after a redraw.
function refocus(id) {
  const el = id && document.getElementById(id); if (!el || document.activeElement === el) return;
  el.focus({ preventScroll: true }); try { el.setSelectionRange(el.value.length, el.value.length); } catch {}
}

/* ---------- cinematic moments (welcome, expert chat, friend call) ----------
   Screens redraw often (fan counts, clocks). Each moment remembers when it started, and its CSS delays include
   --t (minus the seconds already played), so a redraw continues the animation instead of starting it again. */
const animStart = new Map();
function animT(key) {
  if (!animStart.has(key)) animStart.set(key, Date.now());
  return `--t:-${((Date.now() - animStart.get(key)) / 1000).toFixed(2)}s`;
}
export const stripAnimT = (html) => html.replace(/--t:-[\d.]+s/g, "--t:0");
const clock = (msTime) => new Date(msTime || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const initials = (name) => esc(String(name || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase());

// Welcome intro before question 1: the name, the road to 1,000,000 (safe points marked) and the 5 helps.
function welcomeHtml(g, ep, { phone = false, mine = false } = {}) {
  if (!(g?.status === "ready" && g.contestant && g.help?.type === "welcome")) return "";
  const t = animT("welcome:" + g.id + ":" + g.help.at);
  const pts = LADDER.map((_, i) => [40 + i * 66, 112 + Math.round(Math.sin(i * 0.78) * 38)]);
  const big = (lv) => CHECKPOINTS.includes(lv) || lv === 15;
  const nodes = pts.map(([x, y], i) => {
    const lv = i + 1, r = lv === 15 ? 22 : big(lv) ? 17 : 11;
    const label = big(lv) ? `<text x="${x}" y="${y - r - 10}" class="cc-road-amt">${fmt(LADDER[i])}${lv < 15 ? " · SAFE" : ""}</text>` : "";
    return `<g class="cc-road-node ${big(lv) ? "is-safe" : ""} ${lv === 15 ? "is-top" : ""}" style="--i:${i}">${label}<circle cx="${x}" cy="${y}" r="${r}"/><text x="${x}" y="${y + 4}" class="cc-road-n">${lv === 15 ? "🏆" : lv}</text></g>`;
  }).join("");
  const road = `<svg class="cc-road-svg" viewBox="0 0 1000 175" aria-hidden="true"><polyline class="cc-road-line" points="${pts.map((p) => p.join(",")).join(" ")}" pathLength="100"/>${nodes}</svg>`;
  const aids = HELPS.map((h, i) => `<li style="--i:${i}"><span class="cc-safe-icon cc-anim-${h}">${ICONS[h]}</span><span class="cc-safe-text"><b>${HELP_NAMES[h]}</b><small>${HELP_LINES[h]}</small></span></li>`).join("");
  const name = esc(g.contestant.name);
  return `<div class="cc-welcome ${phone ? "is-phone" : ""}" style="${t}">
    <div class="cc-wel-head">${COIN}<p class="cc-wel-kick">EPISODE ${ep?.number || ""} · IN THE HOT SEAT</p><h2>Welcome, <b>${name}</b>!</h2></div>
    <div class="cc-road"><p>${mine ? "Your" : name + "'s"} road to <b>1,000,000</b> CardioCoins · safe at <b>1,000</b> and <b>50,000</b></p>${road}</div>
    <div class="cc-wel-aids"><p>${mine ? "Your" : name + "'s"} 5 helps</p><ul class="cc-safe-list">${aids}</ul></div></div>`;
}

// Ask the expert: a chat-app conversation (the help request goes out, the expert types, the reply comes in).
function expertChatHtml(g, { phone = false } = {}) {
  const h = g.help || {};
  const name = esc(g.contestant?.name || "The competitor");
  const opts = (g.question?.options || []).map((o, i) => (o === null ? "" : `<li><b>${L[i]}</b> ${esc(o)}</li>`)).join("");
  const out = `<div class="cc-msg is-out ${h.done ? "is-static" : ""}" style="${animT("exp:" + g.id + ":" + h.at)}"><p>🆘 <b>${name}</b> needs your help for <b>${fmt(LADDER[g.level - 1])}</b> CardioCoins!</p>
    <p class="cc-msg-q">${esc(g.question?.text || "")}</p><ol>${opts}</ol><time>${clock(h.at)} <i class="cc-ticks">✓✓</i></time></div>`;
  const reply = h.done
    ? `<div class="cc-msg is-in" style="${animT("expans:" + g.id + ":" + h.answered_at)}">${h.answer !== null && h.answer !== undefined ? `<p class="cc-msg-pick">I'd go with <b>${L[h.answer]}</b></p>` : ""}${h.tip ? `<p>${esc(h.tip)}</p>` : ""}<time>${clock(h.answered_at)}</time></div>`
    : `<div class="cc-msg is-in is-typing" style="${animT("exp:" + g.id + ":" + h.at)}"><span></span><span></span><span></span></div>`;
  return `<div class="cc-chat ${phone ? "is-phone" : ""}"><div class="cc-chat-head"><span class="cc-chat-av">${ICONS.expert}</span><div><b>The Expert</b><small>${h.done ? "online" : "typing…"}</small></div></div>
    <div class="cc-chat-body">${out}${reply}</div></div>`;
}

// Ask a friend: a phone call. It rings, “NAME, I need your help!” – “Sure, go on!”, then the friend's answer and how sure they are.
function friendCallHtml(g, { phone = false } = {}) {
  const h = g.help || {};
  const me = esc(g.contestant?.name || "Competitor"), fr = esc(h.friend_name || "Friend");
  const t = animT("call:" + g.id + ":" + h.at);
  const answer = h.done
    ? `<div class="cc-call-ans" style="${animT("callans:" + g.id + ":" + h.answered_at)}"><p><b>${fr}</b> says</p><strong>${L[h.answer]}${g.question?.options?.[h.answer] ? `<small>${esc(g.question.options[h.answer])}</small>` : ""}</strong>
        ${h.sure !== null && h.sure !== undefined ? `<div class="cc-sure"><i style="--w:${h.sure}%"></i><span>${h.sure}% sure</span></div>` : ""}${h.note ? `<q>${esc(h.note)}</q>` : ""}</div>`
    : `<p class="cc-call-wait">${fr} is thinking<span class="cc-dots"><i></i><i></i><i></i></span></p>`;
  return `<div class="cc-call ${phone ? "is-phone" : ""} ${h.done ? "is-done" : ""}" style="${t}">
    <div class="cc-call-row">
      <div class="cc-call-p"><span class="cc-av">${initials(g.contestant?.name)}</span><b>${me}</b><small>in the hot seat</small></div>
      <div class="cc-call-mid"><span class="cc-ring">${ICONS.friend}</span><i class="cc-wave"></i><i class="cc-wave w2"></i><small>${h.done ? "on the line" : "calling…"}</small></div>
      <div class="cc-call-p"><span class="cc-av is-friend">${initials(h.friend_name)}</span><b>${fr}</b><small>${h.on_stage ? "on the stage" : "in the hall"}</small></div>
    </div>
    <div class="cc-call-lines"><p class="cc-line l1">“${fr}, I need your help!”</p><p class="cc-line l2">“Sure, go on!”</p></div>
    ${answer}</div>`;
}
// The help area on the stage: the cinematic moments for expert and friend, the plain box for the others.
function stageHelpHtml(g, opts) {
  const h = g.help || {};
  if (h.type === "expert" && g.status === "playing") return expertChatHtml(g, opts);
  if (h.type === "friend" && g.status === "playing") return friendCallHtml(g, opts);
  return helpBox(g);
}

function helpsHtml(g, { clickable = false } = {}) {
  const used = g?.lifelines || {};
  return `<div class="cc-helps">${HELPS.map((h) => `<button type="button" class="cc-help ${used[h] ? "is-used" : ""}" ${clickable ? `data-help="${h}"` : "tabindex=\"-1\""} ${used[h] || !clickable ? "disabled" : ""} title="${HELP_NAMES[h]}" aria-label="${HELP_NAMES[h]}${used[h] ? " (used)" : ""}">${ICONS[h]}</button>`).join("")}</div>`;
}
function answersHtml(g, { pick = null, clickable = "", mine = null } = {}) {
  const q = g.question;
  const split = g.fans?.split, splitTotal = split ? split.reduce((a, b) => a + b, 0) : 0;
  return `<ol class="hlp-choices cc-answers">${q.options.map((o, i) => {
    const removed = o === null;
    const cls = [removed ? "is-removed" : "", g.answer === i && g.answer_state === "locked" ? "is-locked" : "", g.correct === i ? "is-correct" : "",
      g.correct !== null && g.answer === i && g.correct !== i ? "is-wrongpick" : "", pick === i ? "is-picked" : "", mine === i ? "is-mine" : ""].join(" ");
    const pct = split && splitTotal && !removed ? `<em class="cc-pct" title="Fans who chose ${L[i]}">${Math.round((split[i] * 100) / splitTotal)}%</em>` : "";
    const inner = `<b class="hlp-letter">${L[i]}</b><span class="hlp-label">${removed ? "" : esc(o)}</span>${pct}`;
    return clickable && !removed ? `<li class="hlp-choice ${cls}"><button type="button" class="cc-pick" ${clickable}="${i}">${inner}</button></li>` : `<li class="hlp-choice ${cls}">${inner}</li>`;
  }).join("")}</ol>`;
}
function helpBox(g, { forAdmin = false } = {}) {
  const h = g.help || {};
  if (h.type === "audience") {
    if (h.open) return `<div class="cc-box">${ICONS.audience}<p><b>Attendees are voting…</b> ${h.votes || 0} vote${h.votes === 1 ? "" : "s"} so far ${clockHtml(g.closes_at)}</p></div>`;
    const total = (h.counts || []).reduce((a, b) => a + b, 0) || 1;
    return `<div class="cc-box cc-poll">${ICONS.audience}<div class="cc-bars">${(h.counts || [0, 0, 0, 0]).map((n, i) => `<div class="cc-bar"><i style="--h:${Math.round((n * 100) / total)}%"></i><em>${Math.round((n * 100) / total)}%</em><b>${L[i]}</b></div>`).join("")}</div></div>`;
  }
  if (h.type === "friend") return `<div class="cc-box">${ICONS.friend}<p>${h.done ? `<b>${esc(h.friend_name)}</b> says: <strong class="cc-say">${L[h.answer]}</strong>${h.sure !== null && h.sure !== undefined ? ` · ${h.sure}% sure` : ""}${h.note ? ` <q>${esc(h.note)}</q>` : ""}` : `Calling <b>${esc(h.friend_name)}</b>… waiting for their answer`}</p></div>`;
  if (h.type === "expert") return `<div class="cc-box">${ICONS.expert}<p>${h.done ? `<b>The expert:</b> ${h.answer !== null && h.answer !== undefined ? `<strong class="cc-say">${L[h.answer]}</strong> ` : ""}${esc(h.tip || "")}` : `<b>Asking the expert…</b>${forAdmin ? " Type the tip below." : ""}`}</p></div>`;
  return "";
}
const resultTitle = (g) => (g.status === "won" ? "Top prize!" : g.status === "walked" ? "Withdrew with" : "Leaves with");

/* ---------- clocks, stars, standings ---------- */
let offset = 0; // server time minus this device's time
const serverNow = () => Date.now() + offset;
const setNow = (now) => { if (Number.isFinite(Number(now)) && Number(now) > 0) offset = Number(now) - Date.now(); };
const left = (until) => (until ? until - serverNow() : -1);
const clockText = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 60 ? Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : String(s); };
function clockHtml(until) {
  if (!until) return "";
  const ms = left(until);
  return `<span class="cc-clock ${ms <= 5000 ? "is-low" : ""}" data-until="${until}">${ms > 0 ? "⏱ " + clockText(ms) : "Time's up"}</span>`;
}
const expireHooks = new Set();
setInterval(() => {
  document.querySelectorAll(".cc-clock[data-until]").forEach((el) => {
    const ms = left(Number(el.dataset.until));
    el.textContent = ms > 0 ? "⏱ " + clockText(ms) : "Time's up";
    el.classList.toggle("is-low", ms <= 5000);
  });
  expireHooks.forEach((fn) => fn());
}, 250);
const STAR_NAMES = { 0: "⚡ Speed", 1: "★", 2: "★★", 3: "★★★", 4: "★★★★", 5: "★★★★★" };
const starsHtml = (n) => `<span class="cc-stars" aria-label="${n} star difficulty">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
const starsFor = (level) => Math.min(5, Math.max(1, Math.ceil(level / 3)));
const medal = (i) => ["🥇", "🥈", "🥉"][i] || "#" + (i + 1);

function standingsHtml(ep, { title = true, compact = false } = {}) {
  const st = ep.standings || [];
  const fans = ep.fans || [];
  const list = st.length
    ? `<ol class="cc-standings">${st.map((c, i) => `<li class="${i === 0 && c.prize > 0 ? "is-top" : ""}"><b>${i + 1}</b><span>${esc(c.name)}${["playing", "ready", "qualifier"].includes(c.status) ? " <small>playing</small>" : ""}</span><strong>${COIN}${fmt(c.prize)}</strong></li>`).join("")}</ol>`
    : `<p class="cc-sub">No competitor yet.</p>`;
  if (compact) return `<div class="cc-mini"><h3>Episode ${ep.number} so far</h3>${list}</div>`;
  const order = [1, 0, 2].filter((i) => fans[i]);
  const podium = fans.length
    ? `<div class="cc-podium">${order.map((i) => `<div class="cc-step-${i + 1}"><span>${esc(fans[i].name)}</span><em>${fans[i].points} pt${fans[i].points === 1 ? "" : "s"}</em><b>${medal(i)}</b></div>`).join("")}</div>` +
      (fans.length > 3 ? `<ol class="cc-fanlist" start="4">${fans.slice(3).map((f) => `<li><span>${esc(f.name)}</span><em>${f.points} pts</em></li>`).join("")}</ol>` : "")
    : `<p class="cc-sub">No fan points yet.</p>`;
  return (title ? `<div class="cc-title">${COIN}<div><strong>Episode ${ep.number} · Results</strong><span>CardioCoin Challenge</span></div></div>` : "") +
    `<div class="cc-results"><section><h3>🏆 Competitors</h3>${list}</section><section><h3>👥 Top fans</h3><p class="cc-fan-rule">Most right answers · fastest total time breaks ties</p>${podium}</section></div>`;
}
// The fans' meter under the answers: how many answered while the question is open, how many got it right after the reveal.
function fansLine(g) {
  const f = g.fans;
  if (!f) return "";
  const meter = (n, of, cls) => `<span class="cc-meter ${cls}" aria-hidden="true"><i style="width:${of ? Math.round((n * 100) / of) : 0}%"></i></span>`;
  const pc = (n, of) => (of ? Math.round((n * 100) / of) : 0) + "%";
  if (f.correct !== null && f.correct !== undefined) {
    return `<div class="cc-fans is-result"><p><b>${pc(f.correct, f.answered)}</b> of the fans got it right <small>${f.correct} of ${f.answered}</small></p>${meter(f.correct, f.answered, "is-right")}</div>`;
  }
  const open = g.answer_state === "open" && left(g.closes_at) > 0;
  return `<div class="cc-fans"><p>👥 <b>${pc(f.answered, f.total)}</b> of the fans answered <small>${f.answered} of ${f.total}</small> ${open ? clockHtml(g.closes_at) : "<small>· answers closed</small>"}</p>${meter(f.answered, f.total, "")}</div>`;
}
const confettiHtml = () => `<div class="hlp-confetti" aria-hidden="true">${Array.from({ length: 50 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(2.6 + ((i * 13) % 20) / 10).toFixed(1)}s;--w:${((i * 7) % 16) / 10}s;--c:${["#ffcf5a", "#fff", "#c62f3a", "#5b8def"][i % 4]};--r:${(i * 47) % 360}deg"></i>`).join("")}</div>`;

// Split a paste into questions: one question per block, blocks separated by an empty line.
export function parseBank(text) {
  return String(text || "").replace(/\r/g, "").split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean).map((block, i) => {
    const p = parsePastedQuestion(block);
    const problem = !p.question ? "no question text" : p.options.length !== 4 ? p.options.length + " choices (needs 4)" : p.key < 0 ? "no correct answer marked" : "";
    return { n: i + 1, question: p.question, options: p.options.slice(0, 4), correct: p.key, problem };
  });
}
const pasteInfo = (parsed) => {
  const good = parsed.filter((p) => !p.problem), bad = parsed.filter((p) => p.problem);
  return parsed.length ? `✓ ${good.length} ready${bad.length ? " · ⚠ " + bad.map((p) => `question ${p.n}: ${p.problem}`).join("; ") : ""}` : "Mark the right choice with * or add a line like “Answer: B”.";
};

/* ================= ADMIN ================= */
export function createGameAdmin({ api, joinHtml, enabled = true }) {
  // While CardioCoin is switched off it never takes over the console.
  if (!enabled) localStorage.setItem("cc-mode", "0");
  const st = { fit: () => {}, on: localStorage.getItem("cc-mode") === "1", data: null, error: "", editing: null, addStars: 1, paste: "", timersOpen: false,
    render: () => {}, presenter: () => false, prev: null, busy: false, auto: "", lastPoll: 0,
    remote: localStorage.getItem("cc-remote") === "1", expAns: null, friendAns: null, friendSure: 70, helpKey: "" };
  const S = () => st.data?.game || null; // { episode, game }
  const call = async (body) => {
    st.busy = true;
    try { const d = await api("POST", body); st.data = d; setNow(d.now); st.error = ""; }
    catch (e) { st.error = e.message; }
    st.busy = false; st.render();
  };
  const load = async () => { try { const d = await api("GET", null, "&game=1"); st.data = d; setNow(d.now); st.error = ""; } catch (e) { st.error = e.message; } st.render(); };

  // Timer ends: the host page closes the speed question and the vote by itself.
  expireHooks.add(() => {
    if (!st.on) return;
    const g = S()?.game;
    if (!g) return;
    const ms = left(g.closes_at);
    if (g.status === "qualifier" && g.closes_at && ms <= 0 && st.auto !== "speed" + g.id) { st.auto = "speed" + g.id; void call({ action: "game_speed_close" }); return; }
    if (g.help?.type === "audience" && g.help.open && g.closes_at && ms <= 0 && st.auto !== "vote" + g.question?.id) { st.auto = "vote" + g.question?.id; void call({ action: "game_audience_close" }); return; }
    // Live answer counts while answers come in (fan and speed answers are not broadcast).
    const open = (g.status === "qualifier" || (g.status === "playing" && g.answer_state === "open")) && ms > -2500;
    if (open && !st.busy && Date.now() - st.lastPoll > 2000) { st.lastPoll = Date.now(); void load(); }
  });

  // Background music follows the game: a bed while the question is open, suspense once the answer is locked.
  function musicFor(state) {
    const g = state?.game;
    if (!st.on || !st.presenter() || !g || state.episode?.screen === "standings") return MUSIC.set("none");
    if (g.status === "qualifier") return MUSIC.set("question", 12);
    if (g.status === "playing" && g.answer_state === "open") return MUSIC.set("question", g.level);
    if (g.status === "playing" && g.answer_state === "locked") return MUSIC.set("suspense");
    return MUSIC.set("none");
  }
  function sounds(state) {
    const g = state?.game, p = st.prev?.game, ep = state?.episode, pe = st.prev?.episode;
    st.prev = state;
    if (!st.presenter() || !state) { MUSIC.set("none"); return; }
    musicFor(state);
    if (ep && pe && ep.screen === "standings" && pe.screen !== "standings") SOUND.big();
    if (!g || !p || p.id !== g.id) return;
    if (g.answer_state === "correct" && p.answer_state !== "correct") {
      if (g.status === "won") SOUND.big(); else if (CHECKPOINTS.includes(g.level)) SOUND.safe(); else SOUND.correct();
    }
    if (g.answer_state === "wrong" && p.answer_state !== "wrong") SOUND.wrong2();
    if (g.status === "walked" && p.status !== "walked") SOUND.correct();
    if (g.status === "ready" && p.status !== "ready" && g.contestant) SOUND.checkpoint();
    if (g.question?.id && g.question.id !== p.question?.id && (g.status === "playing" || g.status === "qualifier")) SOUND.question();
    const h = g.help || {}, ph = p.help || {};
    if (h.type === "welcome" && ph.type !== "welcome") SOUND.welcome();
    if (h.type === "friend" && ph.type !== "friend") SOUND.ring();
    else if (h.type === "expert" && ph.type !== "expert") SOUND.sent();
    else if (Object.keys(g.lifelines || {}).length > Object.keys(p.lifelines || {}).length) SOUND.help();
    if (["friend", "expert"].includes(h.type) && h.done && !ph.done) SOUND.ping();
  }

  const title = (ep) => `<div class="cc-title">${COIN}<div><strong>CardioCoin Challenge</strong><span>${ep ? "Episode " + ep.number + " · " : ""}15 questions to 1,000,000 CardioCoins</span></div></div>`;
  function stageHtml() {
    const s = S(), ep = s?.episode, g = s?.game;
    if (!ep) return `<div class="cc-stage">${title()}<p class="cc-big">Start an episode to open registration.</p></div>`;
    if (ep.screen === "standings") return `<div class="cc-stage">${ep.status === "ended" ? confettiHtml() : ""}${standingsHtml(ep)}</div>`;
    const players = ep.players || [];
    if (!g) return `<div class="cc-stage">${title(ep)}<div class="cc-reg"><div><p class="cc-big">Register on your phone to play!</p><p class="cc-sub">Registered players answer every question as fans: never knocked out, one point per right answer, fastest time breaks ties (the top 3 fans win) and can win the hot seat with the speed question.</p>
      <div class="cc-count"><strong>${players.length}</strong><span>registered</span></div><div class="cc-names">${players.slice(-40).map((p) => `<span>${esc(p.name)}</span>`).join("")}</div></div>${joinHtml?.() || ""}</div>
      ${ep.standings?.length ? standingsHtml(ep, { compact: true }) : ""}</div>`;
    const eligible = players.filter((p) => !(g.played || []).includes(p.id)).length;
    if (g.status === "qualifier") return `<div class="cc-stage">${title(ep)}<p class="cc-kick">⚡ SPEED QUESTION · fastest correct answer plays ${clockHtml(g.closes_at)}</p><h2 class="hlp-question">${esc(g.question?.text)}</h2>${answersHtml(g)}
      <p class="cc-sub">${g.answered || 0} of ${eligible} players answered</p></div>`;
    if (g.status === "ready" && g.help?.type === "welcome" && g.contestant) return `<div class="cc-stage cc-stage-welcome">${welcomeHtml(g, ep)}</div>`;
    if (g.status === "ready") return `<div class="cc-stage">${title(ep)}${g.question ? `<p class="cc-kick">⚡ SPEED QUESTION RESULT</p>${answersHtml(g)}` : ""}
      ${g.ranking?.length ? `<ol class="cc-rank">${g.ranking.map((r, i) => `<li class="${i === 0 ? "is-first" : ""}"><b>${i + 1}</b><span>${esc(r.name)}</span><time>${secs(r.ms)}</time></li>`).join("")}</ol>` : ""}
      ${g.contestant ? `<p class="cc-big cc-hot">🔥 <b>${esc(g.contestant.name)}</b> takes the hot seat!</p>` : `<p class="cc-big">Nobody answered correctly. Run the speed question again or choose a player.</p>`}</div>`;
    const ended = ["won", "lost", "walked", "ended"].includes(g.status);
    // The host answers for the competitor on the stage: tap a choice to lock it, tap a help to use it.
    const canAct = g.status === "playing" && g.answer_state === "open";
    const helpRunning = !!(g.help?.type && !g.help.done);
    if (!canAct) st.friendPick = false;
    const friends = players.filter((p) => p.id !== g.contestant?.id);
    const friendBox = st.friendPick && canAct ? `<div class="cc-box cc-friendpick">${ICONS.friend}<div><p><b>Ask a friend:</b> who does ${esc(g.contestant?.name || "the competitor")} call?</p>
        ${friends.length ? friendSearchHtml("ccFriendQS", st.friendQ) : ""}<div class="cc-friendlist">${friends.length ? friends.map((p) => friendBtn("data-cc-friend", p)).join("") : "<span>No other registered players.</span>"}<button type="button" data-cc="friendstage">🎤 Someone on the stage</button><button type="button" class="ghost" data-cc="friendcancel">Cancel</button></div></div></div>` : "";
    return `<div class="cc-stage cc-play">${g.status === "won" || g.status === "walked" ? confettiHtml() : ""}<div class="cc-main">
        <div class="cc-top">${helpsHtml(g, { clickable: canAct && !helpRunning })}<div class="cc-player"><span>Episode ${ep.number} · in the hot seat</span><strong>${esc(g.contestant?.name || "")}</strong></div></div>
        ${ended ? `<div class="cc-final">${COIN}<span>${resultTitle(g)}</span><strong>${fmt(g.prize)}</strong><em>CardioCoins</em></div>` : ""}
        ${friendBox || stageHelpHtml(g)}${safeHelpsHtml(g)}
        ${g.question ? `<p class="cc-kick">QUESTION ${g.level} FOR ${fmt(LADDER[g.level - 1])} CARDIOCOINS</p><h2 class="hlp-question">${esc(g.question.text)}</h2>${answersHtml(g, { clickable: canAct ? "data-cc-lock" : "" })}${fansLine(g)}` : ""}
        ${ended && ep.standings?.length ? standingsHtml(ep, { compact: true }) : ""}
      </div><aside class="cc-side">${COIN}${ladderHtml(g)}</aside></div>`;
  }

  // Remote mode (the host's phone): a small summary of the projector instead of the full stage.
  function remoteHtml() {
    const d = st.data || {}, s = S(), ep = s?.episode, g = s?.game;
    const top = `<p class="cc-remote-kick">📱 REMOTE · the projector shows the stage</p>`;
    if (!ep) return `<div class="cc-remote">${top}<p>No episode running.</p></div>`;
    if (ep.screen === "standings") return `<div class="cc-remote">${top}<p>📋 Standings are on the screen.</p></div>`;
    if (!g) return `<div class="cc-remote">${top}<p>Registration: <b>${(ep.players || []).length}</b> players.</p></div>`;
    const who = g.contestant ? `<b>${esc(g.contestant.name)}</b>` : "nobody yet";
    if (g.status === "qualifier") return `<div class="cc-remote">${top}<p>⚡ Speed question · ${g.answered || 0} answered ${clockHtml(g.closes_at)}</p><p class="cc-remote-q">${esc(g.question?.text || "")}</p></div>`;
    if (g.status === "ready") return `<div class="cc-remote">${top}<p>🔥 In the hot seat: ${who}${g.help?.type === "welcome" ? " · 🎬 welcome on screen" : ""}</p></div>`;
    const opts = (g.question?.options || []).map((o, i) => o === null ? "" : `<li class="${d.key === i ? "is-key" : ""} ${g.answer === i ? "is-locked" : ""}"><b>${L[i]}</b> ${esc(o)}${d.key === i ? " <em>✓ key</em>" : ""}</li>`).join("");
    const state = g.answer_state === "locked" ? `🔒 Locked: <b>${L[g.answer]}</b>` : g.answer_state === "correct" ? "✓ Correct" : g.answer_state === "wrong" ? "✗ Wrong" : `Open ${clockHtml(g.closes_at)}`;
    return `<div class="cc-remote">${top}<p>${who} · Question <b>${g.level || "–"}</b> for ${fmt(LADDER[(g.level || 1) - 1])} · ${state}</p>
      ${g.question ? `<p class="cc-remote-q">${esc(g.question.text)}</p><ol class="cc-remote-opts">${opts}</ol>` : ""}</div>`;
  }

  // Small faded buttons on the projector: the next step only, never the answer key.
  function presenterControls() {
    const s = S(), ep = s?.episode, g = s?.game;
    const b = (cc, label) => `<button type="button" data-cc="${cc}">${label}</button>`;
    let x = "";
    if (!ep || ep.status === "ended") x = ep?.screen === "standings" ? "" : b("episode", "▶ New episode");
    else if (ep.screen === "standings") x = b("screen-game", "Back to the game");
    else if (!g || ["won", "lost", "walked", "ended"].includes(g.status)) x = b("speed", "⚡ Next competitor") + (ep.standings?.length ? b("screen-standings", "📋 Standings") + b("end", "🏁 End episode") : "");
    else if (g.status === "qualifier") x = b("speedclose", "Stop · pick fastest");
    else if (g.status === "ready") x = g.contestant ? (g.help?.type === "welcome" ? "" : b("welcome", "🎬 Welcome " + esc(g.contestant.name))) + b("next", "▶ Question 1") : b("speed", "⚡ Speed question again");
    else if (g.answer_state === "open") {
      const h = g.help || {};
      if (h.type === "audience" && h.open) x += b("audienceclose", "📊 Show vote");
      if (h.type && h.done) x += b("helpclear", "Hide help box");
      if (g.banked > 0) x += b("walk", "💰 Withdraw");
    } else if (g.answer_state === "locked") x = b("reveal", "🎬 Reveal");
    else if (g.answer_state === "correct" && g.level < 15) x = b("next", "▶ Question " + (g.level + 1)) + b("walk", "💰 Withdraw");
    return `<div class="cc-pctl">${x}<button type="button" data-cc="sound" title="Sound">${muted ? "🔇" : "🔊"}</button></div>`;
  }

  function timersForm(ep, startLabel) {
    const t = ep?.timers || { speed: 20, fan: 30, vote: 20 };
    const f = (id, label, v, hint) => `<label class="cc-timer"><span>${label}</span><input id="${id}" type="number" min="5" max="600" step="5" value="${v}"><small>${hint}</small></label>`;
    return `<div class="cc-timers">${f("ccSpeedS", "⚡ Speed question", t.speed, "seconds")}${f("ccFanS", "👥 Fans answer", t.fan, "seconds per question")}${f("ccVoteS", "📊 Attendee vote", t.vote, "seconds")}
      <button type="button" class="primary" data-cc="${startLabel ? "episode" : "timers"}">${startLabel || "Save timers"}</button></div>`;
  }

  function controlsHtml() {
    const d = st.data || {}, s = S(), ep = s?.episode, g = s?.game;
    const err = st.error ? `<p class="hlp-error">${esc(st.error)}</p>` : "";
    const head = `<div class="cc-ctl-head"><strong>🏆 CardioCoin Challenge</strong><button type="button" data-cc="sound" class="ghost" title="Sound on the projector">${muted ? "🔇" : "🔊"}</button>
      ${ep ? `<button type="button" data-cc="screen-${ep.screen === "standings" ? "game" : "standings"}" class="ghost">${ep.screen === "standings" ? "Show the game" : "📋 Standings"}</button>` : ""}
      <button type="button" data-cc="remote" class="ghost ${st.remote ? "on" : ""}" title="Use this phone as the remote: the projector keeps the stage">${st.remote ? "🖥 Show the stage here" : "📱 Remote mode"}</button>
      <button type="button" data-cc="close" class="ghost">Back to lecture questions</button></div>`;
    let step = "";
    const players = ep?.players || [];
    const fresh = players.filter((p) => !(g?.played || []).includes(p.id) && p.id !== g?.contestant?.id);
    const pickPlayer = (label) => fresh.length ? `<div class="cc-row"><select id="ccPlayer">${fresh.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select><button type="button" data-cc="contestant">${label}</button></div>` : "";
    if (!ep || ep.status === "ended") {
      const resumable = (d.episodes || []).filter((e) => e.status === "open" && e.id !== ep?.id);
      step = (ep ? `<p>Episode ${ep.number} has ended. <button type="button" class="cc-link is-danger" data-cc="reset">↺ Reset and replay episode ${ep.number}</button></p>` : `<p>An episode can have several competitors. Set your timers and start.</p>`) +
        timersForm(ep, "▶ Start episode " + (((d.episodes || [])[0]?.number || 0) + 1)) +
        (resumable.length ? `<p class="cc-note">Or continue: ${resumable.map((e) => `<button type="button" class="ghost" data-cc-resume="${e.id}">Episode ${e.number}</button>`).join(" ")}</p>` : "");
    } else {
      const t = ep.timers;
      const timerLine = `<p class="cc-note">Episode <b>${ep.number}</b> · ⚡ ${t.speed}s · 👥 fans ${t.fan}s · 📊 vote ${t.vote}s <button type="button" class="cc-link" data-cc="timersopen">Edit timers</button> · <button type="button" class="cc-link is-danger" data-cc="reset">↺ Reset episode</button></p>${st.timersOpen ? timersForm(ep) : ""}${planLine()}`;
      if (!g || ["won", "lost", "walked", "ended"].includes(g.status)) {
        step = (g && g.contestant ? `<p>${esc(g.contestant.name)} ${g.status === "won" ? "won" : g.status === "walked" ? "withdrew with" : "leaves with"} <b>${fmt(g.prize)}</b> CardioCoins.</p>` : `<p><b>${players.length}</b> registered.</p>`) +
          `<button type="button" class="primary" data-cc="speed">⚡ Next competitor: speed question</button>${pickPlayer("Or choose the competitor")}` +
          `<p class="cc-note"><button type="button" class="cc-link" data-cc="playersopen">${st.playersOpen ? "▾ Hide registered players" : `▸ Manage registered players (${players.length})`}</button></p>` +
          (st.playersOpen ? `<div class="cc-form cc-players"><div class="cc-player-list">${players.map((p) => `<span>${esc(p.name)}<button type="button" data-cc-unreg="${p.id}" title="Remove ${esc(p.name)}" aria-label="Remove ${esc(p.name)}">×</button></span>`).join("") || "<em>Nobody has registered yet.</em>"}</div>
            ${players.length ? `<button type="button" class="danger" data-cc="playersclear">🗑 Clear the whole list</button>` : ""}<p class="cc-note">Removed people can register again from their phone. Results already played stay.</p></div>` : "") +
          (ep.standings?.length ? `<button type="button" class="ghost" data-cc="end">🏁 End episode and show results</button>` : "");
      } else if (g.status === "qualifier") {
        step = `<p>${g.answered || 0} answered · key <b>${L[d.key] ?? "?"}</b> ${clockHtml(g.closes_at)}</p><p class="cc-note">Stops by itself when the time is up.</p><button type="button" class="primary" data-cc="speedclose">Stop now and pick the fastest</button>`;
      } else if (g.status === "ready") {
        step = `<p>Competitor: <b>${esc(g.contestant?.name || "nobody yet")}</b></p>${pickPlayer("Change competitor")}
          ${g.contestant ? `${g.help?.type === "welcome" ? `<p class="cc-note">🎬 The welcome is on the screen.</p>` : `<button type="button" class="primary" data-cc="welcome">🎬 Welcome ${esc(g.contestant.name)} (music, road to 1,000,000, helps)</button>`}
            <button type="button" class="${g.help?.type === "welcome" ? "primary" : "ghost"}" data-cc="next">▶ Question 1 ${starsHtml(1)}</button>` : ""}<button type="button" class="ghost" data-cc="speed">⚡ Run the speed question again</button>`;
      } else if (g.status === "playing") {
        const h = g.help || {};
        step = `<p>Question <b>${g.level}</b> ${starsHtml(starsFor(g.level))} for ${fmt(LADDER[g.level - 1])} · key <b>${L[d.key] ?? "?"}</b> <small>(only you see this)</small></p>`;
        if (d.audience && !["correct", "wrong"].includes(g.answer_state)) step += `<p class="cc-note">👥 Fans so far: ${d.audience.map((n, i) => `${L[i]} ${n}`).join(" · ")} ${g.answer_state === "open" ? clockHtml(g.closes_at) : ""}</p>`;
        if (g.answer_state === "open") {
          step += `<p class="cc-note">Waiting for ${esc(g.contestant?.name || "")} to lock an answer on their phone. Or lock it for them:</p><div class="cc-row">${L.map((x, i) => `<button type="button" data-cc-lock="${i}" ${g.question?.options[i] === null ? "disabled" : ""}>${x}</button>`).join("")}</div>` +
            (g.banked > 0 ? `<button type="button" class="ghost cc-walkbtn" data-cc="walk">💰 ${esc(g.contestant?.name || "Competitor")} withdraws: keeps ${fmt(g.banked)}</button>` : "");
          const running = !!(h.type && !h.done);
          step += `<p class="cc-note">Helps (tap to use one for ${esc(g.contestant?.name || "the competitor")}):</p><div class="cc-ctl-helps">${helpsHtml(g, { clickable: !running })}</div>`;
          if (st.friendPick && !running) step += `<div class="cc-form"><p><b>📞 Who is the friend?</b></p>${friendSearchHtml("ccFriendQ", st.friendQ)}<div class="cc-friendlist">${players.filter((p) => p.id !== g.contestant?.id).map((p) => friendBtn("data-cc-friend", p)).join("")}
              <button type="button" data-cc="friendstage">🎤 Someone on the stage</button><button type="button" class="ghost" data-cc="friendcancel">Cancel</button></div></div>`;
          if (h.type === "audience" && h.open) step += `<button type="button" class="primary" data-cc="audienceclose">Show the vote now</button>`;
          const letters = (attr, on) => `<div class="cc-row cc-letters">${L.map((x, i) => g.question?.options[i] === null ? "" : `<button type="button" ${attr}="${i}" class="${on === i ? "on" : ""}">${x}</button>`).join("")}</div>`;
          if (h.type === "expert" && !h.done) step += `<div class="cc-form"><p><b>🩺 Reply as the expert</b> <small>(the message appears on the screen)</small></p>${letters("data-cc-expans", st.expAns)}
              <textarea id="ccTip" rows="2" maxlength="280" placeholder="Your message, e.g. Think about the ECG criteria…"></textarea><button type="button" class="primary" data-cc="expert">Send the reply ➤</button></div>`;
          if (h.type === "friend" && !h.done) step += `<div class="cc-form"><p><b>📞 ${esc(h.friend_name)}'s answer</b> <small>${h.on_stage ? "(on the stage: enter it here)" : "(answering on their phone… or enter it for them)"}</small></p>${letters("data-cc-fans", st.friendAns)}
              <label class="cc-sure-in">How sure? <input type="range" id="ccSure" min="0" max="100" step="10" value="${st.friendSure}"><output>${st.friendSure}%</output></label>
              <button type="button" class="primary" data-cc="friendsend" ${st.friendAns === null ? "disabled" : ""}>Show the answer on the screen ➤</button></div>`;
          if (h.type && h.done) step += `<button type="button" class="ghost" data-cc="helpclear">Hide the help box</button>`;
        } else if (g.answer_state === "locked") step += `<p>Final answer: <b>${L[g.answer]}</b></p><button type="button" class="primary" data-cc="reveal">🎬 Reveal</button>`;
        else if (g.answer_state === "correct") step += g.level < 15 ? `<p>✓ Correct!</p><button type="button" class="primary" data-cc="next">▶ Question ${g.level + 1} ${starsHtml(starsFor(g.level + 1))}</button>
          <button type="button" class="ghost cc-walkbtn" data-cc="walk">💰 ${esc(g.contestant?.name || "Competitor")} withdraws: keeps ${fmt(g.banked)}</button>` : "";
      }
      step = timerLine + step;
    }
    return `<div class="cc-ctl">${head}${st.remote ? remoteHtml() : ""}${err}<div class="cc-step">${step}</div>${bankHtml()}</div>`;
  }

  /* ----- episode planner: Episode N · Competitor 1, 2, 3 … with chosen questions ----- */
  const planKey = (p) => `${p.episode_number}-${p.slot}`;
  // Question id -> "Episode 1 · Competitor 2" for every saved plan except the one open in the editor.
  function plannedWhere(exceptKey = "") {
    const map = new Map();
    for (const p of st.data?.plans || []) {
      if (planKey(p) === exceptKey) continue;
      [p.speed, ...(p.questions || [])].filter(Boolean).forEach((id) => map.set(String(id), `E${p.episode_number}·C${p.slot}`));
    }
    return map;
  }
  // Which plan the competitor in the hot seat (or the next one) uses.
  function planLine() {
    const now = st.data?.slot;
    if (!now || !st.data?.plans) return "";
    const p = st.data.plans.find((x) => x.episode_number === now.episode && x.slot === now.slot);
    return `<p class="cc-note">📋 Competitor ${now.slot} of episode ${now.episode}: ${p ? `your planned questions (${[p.speed, ...(p.questions || [])].filter(Boolean).length}/16 chosen, the rest random)` : "no plan, random questions"}</p>`;
  }
  function plannerHtml() {
    const plans = st.data?.plans;
    if (plans === null) return `<section class="cc-editor cc-plan"><h3>📋 Episode planner</h3><p class="cc-note">The planner needs a small database update first. Until then every question is drawn at random.</p></section>`;
    if (!plans) return "";
    const qs = st.data?.questions || [], byId = new Map(qs.map((q) => [q.id, q]));
    const now = st.data?.slot; // { episode, slot } playing now or next
    const pe = st.planEdit;
    if (pe) {
      const elsewhere = plannedWhere(`${pe.episode}-${pe.slot}`);
      const chosen = [pe.speed, ...pe.questions];
      const row = (label, i, stars) => {
        const cur = chosen[i] || "";
        const opts = qs.filter((q) => q.stars === stars).map((q) => {
          const where = elsewhere.get(q.id), dupe = q.id !== cur && chosen.includes(q.id);
          const why = q.used ? " · used" : where ? " · in " + where : dupe ? " · chosen above" : "";
          return `<option value="${q.id}" ${q.id === cur ? "selected" : ""} ${(q.used || where || dupe) && q.id !== cur ? "disabled" : ""}>${esc(q.question.slice(0, 110))}${q.question.length > 110 ? "…" : ""}${why}</option>`;
        }).join("");
        const q = byId.get(cur);
        return `<div class="cc-plan-row"><span class="cc-plan-n">${label}</span><div><select data-cc-plan="${i}"><option value="">🎲 Random ${STAR_NAMES[stars]} question</option>${opts}</select>${q ? `<small>Key ${L[q.correct]}: ${esc(q.options[q.correct])}</small>` : ""}</div></div>`;
      };
      const filled = chosen.filter(Boolean).length;
      return `<section class="cc-editor cc-plan"><h3>📋 Episode ${pe.episode} · Competitor ${pe.slot}</h3>
        ${pe.isNew ? `<div class="cc-row cc-plan-nums"><label>Episode <input type="number" id="ccPlanEp" min="1" max="99" value="${pe.episode}"></label><label>Competitor <input type="number" id="ccPlanSlot" min="1" max="30" value="${pe.slot}"></label></div>` : ""}
        <p class="cc-note">${filled} of 16 chosen. Questions left on 🎲 are drawn at random when the competitor reaches them. “Change the question” always draws a random spare.</p>
        <div class="cc-row"><button type="button" class="ghost" data-cc="planfill">🎲 Fill the empty ones now</button><button type="button" class="ghost" data-cc="planclear">Clear all</button></div>
        ${row("⚡", 0, 0)}${Array.from({ length: 15 }, (_, i) => row(`Q${i + 1}<em>${fmt(LADDER[i])}</em>`, i + 1, starsFor(i + 1))).join("")}
        <div class="hlp-form-actions"><button type="button" class="primary" data-cc="plansave">Save competitor ${pe.slot}</button><button type="button" class="ghost" data-cc="plancancel">Cancel</button></div></section>`;
    }
    const eps = [...new Set(plans.map((p) => p.episode_number))].sort((a, b) => a - b);
    // The next episode to plan: after the last planned one, or the episode still open (or the next to start).
    const last = (st.data?.episodes || [])[0];
    const nextEp = eps.length ? Math.max(...eps) + 1 : last ? (last.status === "open" ? last.number : last.number + 1) : 1;
    const list = eps.map((n) => {
      const mine = plans.filter((p) => p.episode_number === n).sort((a, b) => a.slot - b.slot);
      const nextSlot = Math.max(...mine.map((p) => p.slot)) + 1;
      return `<div class="cc-plan-ep"><strong>Episode ${n}</strong>${mine.map((p) => {
        const count = [p.speed, ...(p.questions || [])].filter(Boolean).length;
        const isNow = now && now.episode === n && now.slot === p.slot;
        return `<div class="cc-plan-item ${isNow ? "is-now" : ""}"><span>Competitor ${p.slot}${isNow ? " <b>· next / playing</b>" : ""}</span><small>${count}/16 chosen</small><button type="button" data-cc-planedit="${planKey(p)}">Edit</button><button type="button" class="danger" data-cc-plandel="${planKey(p)}">Remove</button></div>`;
      }).join("")}<button type="button" class="ghost" data-cc-plannew="${n}-${nextSlot}">＋ Competitor ${nextSlot}</button></div>`;
    }).join("");
    return `<section class="cc-editor cc-plan"><h3>📋 Episode planner</h3>
      <p class="cc-note">Choose each competitor's questions in advance. Competitor 1 is the first person in the hot seat of that episode, competitor 2 the next, and so on. Without a plan the questions are random.</p>
      ${list}<button type="button" class="primary" data-cc-plannew="${nextEp}-1">＋ Plan episode ${nextEp}</button></section>`;
  }
  function openPlan(epNo, slot) {
    const p = (st.data?.plans || []).find((x) => x.episode_number === epNo && x.slot === slot);
    st.planEdit = { isNew: !p, episode: epNo, slot, speed: p?.speed || "", questions: Array.from({ length: 15 }, (_, i) => p?.questions?.[i] || "") };
  }

  function bankHtml() {
    const qs = st.data?.questions || [];
    const count = (s) => ({ all: qs.filter((q) => q.stars === s).length, free: qs.filter((q) => q.stars === s && !q.used).length });
    const perComp = Math.min(...[1, 2, 3, 4, 5].map((s) => Math.floor(count(s).free / 3)), count(0).free);
    const chips = [0, 1, 2, 3, 4, 5].map((s) => { const c = count(s); return `<span class="cc-chip ${c.free < (s ? 3 : 1) ? "is-low" : ""}"><b>${STAR_NAMES[s]}</b>${c.free}${c.all !== c.free ? "/" + c.all : ""}</span>`; }).join("");
    const e = st.editing;
    let form;
    if (e) {
      form = `<form id="ccForm" class="hlp-form"><h3>Edit question</h3><label>Difficulty<select id="ccStars">${[0, 1, 2, 3, 4, 5].map((s) => `<option value="${s}" ${e.stars === s ? "selected" : ""}>${STAR_NAMES[s]}${s ? ` (questions ${s * 3 - 2}–${s * 3})` : " question (picks the competitor)"}</option>`).join("")}</select></label>
        <label>Question<textarea id="ccQ" rows="3" maxlength="600" required>${esc(e.question || "")}</textarea></label>
        <fieldset><legend>4 choices · tick the correct one</legend>${L.map((x, i) => `<div class="hlp-opt"><label class="hlp-key"><input type="radio" name="ccKey" value="${i}" ${e.correct === i ? "checked" : ""}><b>${x}</b></label><input type="text" class="ccOpt" maxlength="200" value="${esc(e.options?.[i] || "")}" placeholder="Choice ${x}" required></div>`).join("")}</fieldset>
        <div class="hlp-form-actions"><button type="submit" class="primary">Save</button><button type="button" class="ghost" data-cc="cancel">Cancel</button></div><p id="ccFormStatus" class="hlp-status"></p></form>`;
    } else {
      const parsed = parseBank(st.paste);
      const good = parsed.filter((p) => !p.problem).length;
      form = `<div class="cc-add"><div class="cc-starpick" role="group" aria-label="Difficulty">${[0, 1, 2, 3, 4, 5].map((s) => `<button type="button" data-cc-stars="${s}" class="${st.addStars === s ? "on" : ""}">${STAR_NAMES[s]}</button>`).join("")}</div>
        <p class="cc-note">${st.addStars ? `Used for questions ${st.addStars * 3 - 2}–${st.addStars * 3} of every competitor.` : "Speed questions pick each competitor."}</p>
        <textarea id="ccPaste" rows="6" placeholder="Paste one or many questions. Leave an empty line between questions.&#10;&#10;Which leads show an inferior STEMI?&#10;A. V1–V2&#10;B. II, III, aVF *&#10;C. I, aVL&#10;D. V5–V6">${esc(st.paste)}</textarea>
        <p class="cc-note" id="ccPasteInfo">${pasteInfo(parsed)}</p>
        <button type="button" class="primary" data-cc="addmany" ${good ? "" : "disabled"}>Add ${good || ""} ${STAR_NAMES[st.addStars]} question${good === 1 ? "" : "s"}</button></div>`;
    }
    const planned = plannedWhere();
    const groups = [0, 1, 2, 3, 4, 5].map((s) => {
      const items = qs.filter((q) => q.stars === s);
      if (!items.length) return "";
      return `<details class="cc-lv" ${st.open?.[s] ? "open" : ""} data-cc-group="${s}"><summary>${STAR_NAMES[s]} · ${count(s).free} unused of ${items.length}</summary>${items.map((q) => `<article class="hlp-q ${q.used ? "is-used" : ""}"><div><small>key ${L[q.correct]}${q.used ? " · used" : planned.has(q.id) ? " · 📋 " + planned.get(q.id) : ""}</small><strong>${esc(q.question)}</strong></div><div class="hlp-q-actions"><button type="button" data-cc-edit="${q.id}">Edit</button><button type="button" class="danger" data-cc-del="${q.id}">Delete</button></div></article>`).join("")}</details>`;
    }).join("");
    return plannerHtml() + `<section class="cc-editor"><h3>Question bank</h3><div class="cc-chips">${chips}</div>
      <p class="cc-note">${perComp > 0 ? `Enough unused questions for ${perComp} more competitor${perComp === 1 ? "" : "s"}.` : "Each competitor needs 1 speed question and 3 unused questions of every star level."} Extra questions are spares for “Change the question”. A question is used once per event.</p>
      ${form}${groups}</section>`;
  }

  async function onClick(e) {
    const t = e.target.closest("button");
    if (!t) return;
    const g = S()?.game;
    const a = t.dataset.cc;
    if (t.dataset.ccStars !== undefined) { st.addStars = Number(t.dataset.ccStars); st.render(); return; }
    if (st.busy && !["cancel", "sound", "timersopen", "friendcancel", "remote"].includes(a)) return;
    if (t.dataset.ccLock !== undefined) { const x = L[t.dataset.ccLock]; if (await askConfirm(`Lock answer ${x} for ${g?.contestant?.name || "the competitor"}?`, { title: `Final answer ${x}?`, icon: "🔒", ok: `Lock ${x}` })) await call({ action: "game_lock", selected: Number(t.dataset.ccLock) }); return; }
    if (t.dataset.help) {
      const h = t.dataset.help;
      if (h === "friend") { st.friendPick = true; st.friendQ = ""; st.render(); return; }
      if (!await askConfirm(`Use it for ${g?.contestant?.name || "the competitor"}? Each help works once.`, { title: HELP_NAMES[h], icon: "🛟", ok: "Use it" })) return;
      audio(); await call({ action: "game_help", type: h });
      return;
    }
    if (t.dataset.ccFriend) { st.friendPick = false; audio(); await call({ action: "game_help", type: "friend", friend_id: t.dataset.ccFriend }); return; }
    if (t.dataset.ccExpans !== undefined) { const i = Number(t.dataset.ccExpans); st.expAns = st.expAns === i ? null : i; st.render(); return; }
    if (t.dataset.ccFans !== undefined) { st.friendAns = Number(t.dataset.ccFans); st.render(); return; }
    if (a === "friendstage") {
      const name = ((await askText("They answer out loud; you enter their answer and how sure they are.", { title: "Friend on the stage", icon: "🎤", placeholder: "Friend's name", ok: "Call them", max: 40 })) || "").trim();
      if (!name) return;
      st.friendPick = false; audio(); await call({ action: "game_help", type: "friend", friend_id: "stage", friend_name: name }); return;
    }
    if (a === "friendsend") {
      if (st.friendAns === null) return;
      const sure = Number($("ccSure")?.value ?? st.friendSure);
      await call({ action: "game_friend_answer", selected: st.friendAns, sure }); return;
    }
    if (a === "walk") {
      const g = S()?.game; if (!g) return;
      if (!await askConfirm(`${g.contestant?.name || "The competitor"} stops playing and keeps ${fmt(g.banked)} CardioCoins.`, { title: "Withdraw and take the coins?", icon: "💰", ok: "Withdraw" })) return;
      await call({ action: "game_walk" }); return;
    }
    if (a === "friendcancel") { st.friendPick = false; st.render(); return; }
    if (t.dataset.ccEdit) { const q = st.data.questions.find((x) => x.id === t.dataset.ccEdit); st.editing = { ...q, options: [...q.options] }; st.render(); return; }
    if (t.dataset.ccDel) { if (await askConfirm("It will be removed from the question bank.", { title: "Delete this question?", icon: "🗑", ok: "Delete", danger: true })) await call({ action: "game_q_delete", id: t.dataset.ccDel }); return; }
    if (t.dataset.ccResume) { await call({ action: "game_episode_resume", id: t.dataset.ccResume }); return; }
    const planArgs = (key) => { const [e, s] = key.split("-").map(Number); return [e, s]; };
    if (t.dataset.ccPlannew || t.dataset.ccPlanedit) { openPlan(...planArgs(t.dataset.ccPlannew || t.dataset.ccPlanedit)); st.render(); $("hlpBank")?.querySelector(".cc-plan")?.scrollIntoView({ block: "start" }); return; }
    if (t.dataset.ccPlandel) {
      const [e, s] = planArgs(t.dataset.ccPlandel);
      if (await askConfirm("Its questions go back to the bank as spares.", { title: `Remove Episode ${e} · Competitor ${s}?`, icon: "📋", ok: "Remove", danger: true })) await call({ action: "game_plan_delete", episode_number: e, slot: s });
      return;
    }
    if (a === "plancancel") { st.planEdit = null; st.render(); return; }
    if (a === "planclear") { st.planEdit.speed = ""; st.planEdit.questions = st.planEdit.questions.map(() => ""); st.render(); return; }
    if (a === "planfill") {
      const pe = st.planEdit, elsewhere = plannedWhere(`${pe.episode}-${pe.slot}`), qs = st.data?.questions || [];
      const taken = new Set([pe.speed, ...pe.questions].filter(Boolean));
      const draw = (stars) => {
        const free = qs.filter((q) => q.stars === stars && !q.used && !elsewhere.has(q.id) && !taken.has(q.id));
        const q = free[Math.floor(Math.random() * free.length)];
        if (q) taken.add(q.id);
        return q?.id || "";
      };
      if (!pe.speed) pe.speed = draw(0);
      pe.questions = pe.questions.map((id, i) => id || draw(starsFor(i + 1)));
      st.render(); return;
    }
    if (a === "plansave") {
      const pe = st.planEdit;
      const epNo = pe.isNew ? Number($("ccPlanEp")?.value) : pe.episode, slot = pe.isNew ? Number($("ccPlanSlot")?.value) : pe.slot;
      if (!(Number.isInteger(epNo) && epNo >= 1 && epNo <= 99 && Number.isInteger(slot) && slot >= 1 && slot <= 30)) { st.error = "Choose an episode (1–99) and a competitor number (1–30)."; st.render(); return; }
      const exists = (st.data?.plans || []).some((p) => p.episode_number === epNo && p.slot === slot);
      if (pe.isNew && exists && !await askConfirm("This competitor already has a plan. The new choices will replace it.", { title: `Replace Episode ${epNo} · Competitor ${slot}?`, icon: "📋", ok: "Replace" })) return;
      await call({ action: "game_plan_save", episode_number: epNo, slot, speed_question_id: pe.speed || null, questions: pe.questions.map((x) => x || null) });
      if (!st.error) st.planEdit = null;
      st.render(); return;
    }
    if (t.dataset.ccUnreg) {
      const p = (S()?.episode?.players || []).find((x) => x.id === t.dataset.ccUnreg);
      if (!p || !await askConfirm("They can register again from their phone.", { title: `Remove ${p.name}?`, icon: "👤", ok: "Remove", danger: true })) return;
      await call({ action: "game_player_remove", episode_number: S()?.episode?.number, guest_id: p.id }); return;
    }
    if (!a) return;
    const timers = () => ({ speed_s: Number($("ccSpeedS")?.value), fan_s: Number($("ccFanS")?.value), vote_s: Number($("ccVoteS")?.value) });
    if (a === "sound") { muted = !muted; localStorage.setItem("cc-muted", muted ? "1" : "0"); if (muted) MUSIC.set("none"); else audio(); st.render(); musicFor(S()); return; }
    if (a === "timersopen") { st.timersOpen = !st.timersOpen; st.render(); return; }
    if (a === "remote") { st.remote = !st.remote; localStorage.setItem("cc-remote", st.remote ? "1" : "0"); st.lastStage = ""; st.render(); return; }
    if (a === "welcome") { audio(); await call({ action: "game_welcome" }); return; }
    if (a === "cancel") { st.editing = null; st.render(); return; }
    if (a === "addmany") {
      const items = parseBank($("ccPaste")?.value ?? st.paste).filter((p) => !p.problem);
      if (!items.length) return;
      await call({ action: "game_q_bulk", stars: st.addStars, items });
      if (!st.error) { st.paste = ""; const box = $("ccPaste"); if (box) box.value = ""; }
      st.render(); return;
    }
    if (a === "episode") {
      if (!$("ccSpeedS")) { if (st.data) st.data.game = { episode: null, game: null }; st.render(); return; }
      audio(); await call({ action: "game_episode_new", ...timers() }); return;
    }
    if (a === "timers") { await call({ action: "game_episode_settings", ...timers() }); if (!st.error) st.timersOpen = false; st.render(); return; }
    if (a === "close") { if (!await askConfirm("Every screen goes back to the lecture questions. You can continue the episode later.", { title: "Leave CardioCoin?", icon: "↩", ok: "Leave" })) return; MUSIC.set("none"); await call({ action: "game_close" }); st.on = false; localStorage.setItem("cc-mode", "0"); st.render(); return; }
    if (a === "playersopen") { st.playersOpen = !st.playersOpen; st.render(); return; }
    if (a === "playersclear") {
      const ep = S()?.episode; const n = (ep?.players || []).length;
      if (!ep || !await askConfirm(`${n === 1 ? "The 1 registered player" : `All ${n} registered players`} of Episode ${ep.number} ${n === 1 ? "is" : "are"} removed. Everyone who wants to play registers again from their phone. Results already played stay.`, { title: "Clear the registration list?", icon: "🗑", ok: "Clear the list", danger: true })) return;
      await call({ action: "game_players_clear", episode_number: ep.number }); return;
    }
    if (a === "reset") {
      const ep = S()?.episode;
      if (!ep) return;
      if (!await askConfirm(`All competitors, results and fan points of Episode ${ep.number} are removed, and the questions it used go back to the bank. Registered players stay, so you can start again at once. Other episodes are not touched. This cannot be undone.`,
        { title: `Reset Episode ${ep.number}?`, icon: "↺", ok: "Reset episode", danger: true })) return;
      MUSIC.set("none"); st.friendPick = false;
      await call({ action: "game_episode_reset", episode_number: ep.number }); return;
    }
    if (a === "end") { if (!await askConfirm("The results go up on the screen." + (g && !["won", "lost", "walked", "ended"].includes(g.status) ? " The current competitor keeps what is banked." : ""), { title: "End this episode?", icon: "🏁", ok: "End and show results" })) return; await call({ action: "game_episode_end" }); return; }
    if (a === "screen-standings" || a === "screen-game") { await call({ action: "game_screen", screen: a.slice(7) }); return; }
    if (a === "contestant") { await call({ action: "game_contestant", guest_id: $("ccPlayer").value }); return; }
    if (a === "expert") { const tip = $("ccTip").value.trim(); if (!tip && st.expAns === null) return; await call({ action: "game_expert", tip, answer: st.expAns }); return; }
    const map = { speed: "game_speed_start", speedclose: "game_speed_close", next: "game_next", reveal: "game_reveal", audienceclose: "game_audience_close", helpclear: "game_help_clear" };
    if (map[a]) { audio(); await call({ action: map[a] }); }
  }
  async function onSubmit(e) {
    if (e.target.id !== "ccForm") return;
    e.preventDefault(); e.stopImmediatePropagation();
    const options = [...document.querySelectorAll("#ccForm .ccOpt")].map((x) => x.value.trim());
    const correct = Number(document.querySelector('input[name="ccKey"]:checked')?.value ?? -1);
    const status = $("ccFormStatus");
    if (correct < 0) { status.textContent = "Tick the correct answer."; return; }
    status.textContent = "Saving…";
    try {
      const d = await api("POST", { action: "game_q_save", id: st.editing.id, stars: Number($("ccStars").value), question: $("ccQ").value.trim(), options, correct });
      st.data = d; st.editing = null; st.error = ""; st.render();
    } catch (err) { status.textContent = err.message; }
  }
  function onInput(e) {
    if (e.target.matches?.("[data-fq]")) { st.friendQ = e.target.value; filterFriends(e.target.parentElement.parentElement, st.friendQ); return; }
    if (e.target.id === "ccSure") { st.friendSure = Number(e.target.value); const o = e.target.parentElement.querySelector("output"); if (o) o.textContent = st.friendSure + "%"; return; }
    const pi = e.target.dataset?.ccPlan;
    if (pi !== undefined && st.planEdit) {
      if (pi === "0") st.planEdit.speed = e.target.value; else st.planEdit.questions[Number(pi) - 1] = e.target.value;
      st.render(); return;
    }
    if (e.target.id !== "ccPaste") return;
    st.paste = e.target.value;
    const parsed = parseBank(st.paste), good = parsed.filter((p) => !p.problem).length;
    const info = $("ccPasteInfo"), btn = document.querySelector('[data-cc="addmany"]');
    if (info) info.textContent = pasteInfo(parsed);
    if (btn) { btn.disabled = !good; btn.textContent = `Add ${good || ""} ${STAR_NAMES[st.addStars]} question${good === 1 ? "" : "s"}`; }
  }
  function onToggle(e) {
    const d = e.target.closest?.("[data-cc-group]");
    if (d) { st.open = { ...(st.open || {}), [d.dataset.ccGroup]: d.open }; }
  }
  const $ = (id) => document.getElementById(id);
  let bound = false;
  st.hostSig = null;
  // What only the host changes: episode, screen, competitor, question, answer step, help.
  const hostSig = (s) => {
    if (!s?.episode) return "none";
    const e = s.episode, g = s.game, h = g?.help || {};
    return [e.id, e.status, e.screen, g?.id, g?.status, g?.contestant?.id, g?.question?.id, g?.answer_state, h.type, h.at, h.done, h.open].join("|");
  };

  return {
    isOn: () => st.on,
    // A lecture question was sent: every host screen shows it (the episode stays open for later).
    lectureShown() { if (!st.on) return; st.on = false; localStorage.setItem("cc-mode", "0"); MUSIC.set("none"); st.render(); },
    toggle() { if (!enabled) return; st.on = !st.on; localStorage.setItem("cc-mode", st.on ? "1" : "0"); if (st.on) void load(); else MUSIC.set("none"); st.render(); },
    attach({ render, presenter }) { st.render = render; st.presenter = presenter; if (st.on) void load(); },
    onGame(state, now) {
      setNow(now);
      sounds(state);
      // Take over the screen only when the host moves the game on (from this device or the phone remote):
      // never for fans registering or answering, so a lecture question being presented stays on screen.
      const sig = hostSig(state), moved = st.hostSig !== null && sig !== st.hostSig;
      st.hostSig = sig;
      if (enabled && state && !st.on && moved) { st.on = true; localStorage.setItem("cc-mode", "1"); }
      if (st.on) { if (st.data) st.data.game = state; void load(); } else st.render();
    },
    // Called by the live engine's console render. Returns true when the game owns the console.
    consoleOverride(presenter) {
      if (!st.on) return false;
      const live = $("hlpLive"), bank = $("hlpBank");
      if (!bound) {
        bound = true;
        const box = $("hlpConsole");
        box.addEventListener("click", (e) => { if (st.on && e.target.closest("#hlpBank, #hlpLive")) void onClick(e); });
        box.addEventListener("submit", (e) => { if (st.on) void onSubmit(e); }, true);
        box.addEventListener("input", (e) => { if (st.on) onInput(e); }, true);
        box.addEventListener("keydown", (e) => { if (st.on) friendEnter(e); }, true);
        box.addEventListener("toggle", (e) => { if (st.on) onToggle(e); }, true);
        const refit = () => { if (st.on) requestAnimationFrame(() => st.fit()); };
        addEventListener("resize", refit); document.addEventListener("fullscreenchange", refit);
      }
      st.fit = () => {
        fitInto(live, live.querySelector(":scope > .cc-fit"), { min: 0.45 });
        const c = bank.querySelector(":scope > .cc-ctl");
        if (remote) fitInto(bank, c, { min: 0.62 });
        else if (c) { c.style.zoom = ""; c.dataset.zoom = "1"; }
      };
      if (!st.data) { live.innerHTML = `<div class="cc-stage"><p class="cc-big">Loading the game…</p></div>`; st.lastStage = ""; bank.innerHTML = ""; void load(); return true; }
      // Redraw the stage only when it changed, so a click on a choice or help is never lost to a refresh.
      // (The clocks tick by themselves, so their current text is left out of the comparison.)
      const hg = S()?.game, hh = hg?.help || {}, hk = (hg?.id || "") + ":" + (hh.type || "") + ":" + (hh.at || "");
      if (hk !== st.helpKey) { st.helpKey = hk; st.expAns = null; st.friendAns = null; st.friendSure = 70; }
      const remote = st.remote && !presenter;
      $("hlpConsole")?.classList.toggle("cc-remote-on", remote);
      const stage = remote ? remoteHtml() : `<div class="cc-fit">${stageHtml()}${presenter ? presenterControls() : ""}</div>`;
      const sig = stripAnimT(stage).replace(/<span class="cc-clock[^"]*"( data-until="\d+")>[^<]*<\/span>/g, "<span$1></span>");
      const focused = document.activeElement?.id;
      if (sig !== st.lastStage || !live.querySelector(remote ? ":scope > .cc-remote" : ":scope > .cc-fit")) { live.innerHTML = stage; st.lastStage = sig; filterFriends(live, st.friendQ); if (focused === "ccFriendQS") refocus(focused); }
      // Keep what the host is typing (edit form, paste box, timers, expert tip) when live updates arrive.
      const ctl = controlsHtml();
      const ctlSig = ctl.replace(/<span class="cc-clock[^"]*"( data-until="\d+")>[^<]*<\/span>/g, "<span$1></span>");
      if (ctlSig === st.lastCtl && bank.querySelector(":scope > .cc-ctl")) { musicFor(S()); st.fit(); return true; }
      st.lastCtl = ctlSig;
      const saved = ["ccForm", "ccPaste", "ccTip", "ccSure", "ccFriendQ", "ccSpeedS", "ccFanS", "ccVoteS", "ccPlanEp", "ccPlanSlot"].map((id) => $(id)).filter(Boolean);
      const scroll = bank.scrollTop;
      bank.innerHTML = ctl;
      saved.forEach((el) => { const fresh = $(el.id); if (fresh && fresh !== el) fresh.replaceWith(el); });
      bank.scrollTop = scroll;
      if (focused) $(focused)?.focus({ preventScroll: true });
      filterFriends(bank, st.friendQ);
      musicFor(S());
      st.fit();
      return true;
    }
  };
}

/* ================= GUEST (phone) ================= */
export function createGameGuest({ api, host }) {
  const st = { state: null, me: null, pick: null, busy: false, msg: "", friendSent: {}, friendPicking: false, render: () => {}, painted: "", accepted: {}, sure: 70 };
  const load = async () => {
    try { const r = await api("GET", null, "&game=1"); setNow(r.now); st.state = r.game; st.me = r.me; } catch {}
    paint(); st.render();
  };
  const send = async (body) => {
    st.busy = true; st.msg = ""; paint();
    try { const r = await api("POST", body); setNow(r.now); if (r.game !== undefined) st.state = r.game; st.me = r.me; }
    catch (e) { st.msg = e.message; if (body.action === "game_fan") st.me = { ...st.me, fan_answer: null }; }
    st.busy = false; paint();
  };
  const active = () => !!st.state?.episode;
  const paintKey = () => { const g = st.state?.game; return g ? g.id + ":" + g.question?.id + ":" + (left(g.closes_at) > 0) : ""; };
  // Repaint once when a timer runs out so the answer buttons disappear.
  expireHooks.add(() => { if (active() && paintKey() !== st.painted) paint(); });

  const myLine = () => {
    const me = st.me || {};
    if (!me.registered) return "";
    return `<p class="cc-me">⭐ ${me.points || 0} point${me.points === 1 ? "" : "s"} as a fan${me.rank ? " · " + medal(me.rank - 1) + (me.rank > 3 ? " place" : "") : ""}</p>`;
  };
  function fanResult(g) {
    const me = st.me || {};
    if (g.correct === null || g.correct === undefined || me.fan_answer === null || me.fan_answer === undefined) return "";
    return me.fan_answer === g.correct ? `<p class="cc-ok">✓ You were right! +1 point</p>` : `<p class="cc-miss">✗ Not this time. Keep going: every question is a new point!</p>`;
  }
  function body() {
    const ep = st.state.episode, g = st.state.game, me = st.me || {}, isMe = !!g && g.contestant?.id === me.id;
    const head = `<div class="cc-phone-head">${COIN}<div><strong>CardioCoin Challenge</strong><span>Episode ${ep.number}${g?.status === "playing" ? ` · Question ${g.level} · ${fmt(LADDER[g.level - 1])} CardioCoins` : ""}</span></div></div>`;
    const msg = st.msg ? `<p class="hlp-error">${esc(st.msg)}</p>` : "";
    if (ep.screen === "standings") return head + standingsHtml(ep, { title: false }) + myLine();
    if (!me.registered) {
      if (ep.status === "ended") return head + `<p class="cc-sub">This episode has ended.</p>`;
      return head + `<p class="cc-sub">Register to answer every question as a fan and to compete for the hot seat. Fans are never knocked out: one point for every right answer, and the fastest total time breaks ties. The top 3 fans win.</p><button type="button" class="cc-cta" data-g="register" ${st.busy ? "disabled" : ""}>🏆 Register to play</button>${msg}`;
    }
    if (!g || g.status === "ended") return head + `<p class="cc-ok">✓ You are registered. The next competitor will be picked by a speed question.</p>${myLine()}`;
    const played = (g.played || []).includes(me.id);
    if (g.status === "qualifier") {
      if (played) return head + `<p class="cc-sub">You already played in this episode. Watch the speed question!</p>${myLine()}`;
      if (me.speed_answered) return head + `<p class="cc-ok">⚡ Answer sent! Fastest correct answer takes the hot seat…</p>${myLine()}`;
      if (left(g.closes_at) <= 0) return head + `<p class="cc-sub">⏱ Time is up for the speed question.</p>${myLine()}`;
      return head + `<p class="cc-kick">⚡ SPEED QUESTION · tap fast! ${clockHtml(g.closes_at)}</p><h2>${esc(g.question?.text)}</h2>${answersHtml(g, { clickable: "data-speed" })}${msg}`;
    }
    if (g.status === "ready" && g.help?.type === "welcome" && g.contestant) return head + welcomeHtml(g, ep, { phone: true, mine: isMe }) + (isMe ? "" : myLine());
    if (g.status === "ready") return head + (isMe ? `<p class="cc-hot">🔥 You are in the hot seat!</p><p class="cc-sub">Your questions will appear here. Good luck!</p>`
      : g.contestant ? `<p class="cc-sub">🔥 <b>${esc(g.contestant.name)}</b> takes the hot seat! Answer every question as a fan to collect points: a wrong answer never knocks you out.</p>` : `<p class="cc-sub">Waiting for the host…</p>`) + myLine();
    if (["won", "lost", "walked"].includes(g.status)) return head + `<div class="cc-final">${COIN}<span>${esc(g.contestant?.name || "")} · ${resultTitle(g).toLowerCase()}</span><strong>${fmt(g.prize)}</strong><em>CardioCoins</em></div>${g.question && !isMe ? fanResult(g) + answersHtml(g, { mine: me.fan_answer }) : ""}${myLine()}`;
    // playing
    const h = g.help || {};
    const q = `<h2>${esc(g.question?.text)}</h2>`;
    if (isMe) {
      if (g.answer_state === "open") {
        const helps = helpsHtml(g, { clickable: !(h.type && !h.done) });
        const friendPick = st.friendPicking ? `<div class="cc-friends"><p>Choose a friend (registered players):</p>${friendSearchHtml("ccFriendQG", st.friendQ)}<div class="cc-friendlist">${ep.players.filter((p) => p.id !== me.id).map((p) => friendBtn("data-friend", p)).join("") || "<p>No other registered players.</p>"}</div><button type="button" class="ghost" data-g="nofriend">Cancel</button></div>` : "";
        return head + helps + friendPick + stageHelpHtml(g, { phone: true }) + q + answersHtml(g, { clickable: "data-pickans", pick: st.pick }) +
          `<button type="button" class="cc-cta" data-g="lock" ${st.pick === null || st.busy ? "disabled" : ""}>Final answer${st.pick !== null ? ": " + L[st.pick] : ""}</button>
           ${g.banked > 0 ? `<button type="button" class="cc-walk" data-g="walk">💰 Withdraw and keep ${fmt(g.banked)} CardioCoins</button>` : ""}${msg}`;
      }
      return head + safeHelpsHtml(g, { phone: true }) + stageHelpHtml(g, { phone: true }) + q + answersHtml(g) + `<p class="cc-sub">${g.answer_state === "locked" ? "🔒 Locked. Watch the screen…" : g.answer_state === "correct" ? `✓ Correct! You have ${fmt(LADDER[g.level - 1])} CardioCoins.` : ""}</p>` +
        (g.answer_state === "correct" && g.level < 15 ? `<button type="button" class="cc-walk" data-g="walk">💰 Withdraw now and keep ${fmt(g.banked)} CardioCoins</button><p class="cc-sub">Or wait for the next question.</p>${msg}` : "");
    }
    if (h.type === "friend" && h.friend_id === me.id && !h.done && !st.friendSent[g.question?.id]) {
      const caller = esc(g.contestant?.name || "");
      if (!st.accepted[h.at]) return head + `<div class="cc-incoming"><span class="cc-av">${initials(g.contestant?.name)}</span><p>📞 Incoming call</p><h2>${caller}</h2><small>needs your help on Question ${g.level}</small>
          <button type="button" class="cc-accept" data-g="accept">${ICONS.friend}<span>Answer</span></button></div>`;
      return head + `<div class="cc-oncall" style="${animT("oncall:" + h.at)}"><p class="cc-line l1">${caller}: “I need your help!”</p><p class="cc-line l2">You: “Sure, go on!”</p></div>${q}${answersHtml(g, { clickable: "data-friendans", pick: st.pick })}
        <label class="cc-sure-in is-phone">How sure are you? <input type="range" id="ccSureG" min="0" max="100" step="10" value="${st.sure}"><output>${st.sure}%</output></label>
        <input id="ccNote" maxlength="140" placeholder="Short note (optional)" class="cc-input"><button type="button" class="cc-cta" data-g="friendsend" ${st.pick === null ? "disabled" : ""}>Send my answer${st.pick !== null ? ": " + L[st.pick] : ""}</button>${msg}`;
    }
    // Fan view: every registered attendee answers on their own.
    const open = g.answer_state === "open" && left(g.closes_at) > 0;
    const vote = h.type === "audience" && h.open;
    if (me.fan_answer === null || me.fan_answer === undefined) {
      if (open) return head + `<p class="cc-kick">${vote ? `📊 Your answer is also a vote for ${esc(g.contestant?.name || "the player")}!` : "👥 FAN QUESTION · answer on your own"} ${clockHtml(g.closes_at)}</p>${q}${answersHtml(g, { clickable: "data-fan" })}${msg}${myLine()}`;
      return head + stageHelpHtml(g, { phone: true }) + q + answersHtml(g) + `<p class="cc-sub">⏱ Answers are closed for fans. ${esc(g.contestant?.name || "")} is playing…</p>${myLine()}`;
    }
    return head + stageHelpHtml(g, { phone: true }) + q + fanResult(g) + answersHtml(g, { mine: me.fan_answer }) +
      (g.correct === null ? `<p class="cc-sub">Your answer: <b>${L[me.fan_answer]}</b>${vote ? " (counted in the vote)" : ""} · wait for the reveal</p>` : "") + myLine();
  }
  function paint() {
    if (!active()) { host.hidden = true; host.innerHTML = ""; st.painted = ""; return; }
    st.painted = paintKey();
    host.hidden = false;
    const note = document.getElementById("ccNote")?.value, focused = document.activeElement?.id;
    host.innerHTML = `<section class="cc-phone">${body()}</section>`;
    filterFriends(host, st.friendQ); if (focused === "ccFriendQG") refocus(focused);
    if (note) { const n = document.getElementById("ccNote"); if (n) n.value = note; }
    fitPhone();
  }
  function fitPhone() {
    const card = host.firstElementChild; if (!card) return;
    // Room = screen height − what is above the card − the page's own space below it.
    const top = card.getBoundingClientRect().top + scrollY;
    const below = Math.max(0, document.documentElement.scrollHeight - (card.getBoundingClientRect().bottom + scrollY));
    fitInto(host, card, { min: 0.72, space: innerHeight - top - below - 4 });
  }
  addEventListener("resize", () => requestAnimationFrame(fitPhone));
  host.addEventListener("keydown", friendEnter);
  host.addEventListener("input", (e) => {
    if (e.target.matches?.("[data-fq]")) { st.friendQ = e.target.value; filterFriends(host, st.friendQ); return; }
    if (e.target.id !== "ccSureG") return;
    st.sure = Number(e.target.value);
    const o = e.target.parentElement.querySelector("output"); if (o) o.textContent = st.sure + "%";
  });
  host.addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t || !st.state || st.busy) return;
    const g = st.state.game;
    if (t.dataset.speed !== undefined) return send({ action: "game_speed", selected: Number(t.dataset.speed) });
    if (t.dataset.fan !== undefined) { st.me = { ...st.me, fan_answer: Number(t.dataset.fan) }; return send({ action: "game_fan", selected: Number(t.dataset.fan) }); }
    if (t.dataset.pickans !== undefined || t.dataset.friendans !== undefined) { st.pick = Number(t.dataset.pickans ?? t.dataset.friendans); paint(); return; }
    if (t.dataset.friend) { st.friendPicking = false; return send({ action: "game_help", type: "friend", friend_id: t.dataset.friend }); }
    if (t.dataset.help) {
      if (t.dataset.help === "friend") { st.friendPicking = true; st.friendQ = ""; paint(); return; }
      if (!await askConfirm("Each help works once.", { title: `Use “${HELP_NAMES[t.dataset.help]}”?`, icon: "🛟", ok: "Use it" })) return;
      return send({ action: "game_help", type: t.dataset.help });
    }
    const a = t.dataset.g;
    if (a === "register") return send({ action: "game_register" });
    if (a === "nofriend") { st.friendPicking = false; paint(); return; }
    if (a === "lock" && st.pick !== null) { const pick = st.pick; if (!await askConfirm("Once locked, it cannot be changed.", { title: `Final answer ${L[pick]}?`, icon: "🔒", ok: `Lock ${L[pick]}` })) return; return send({ action: "game_lock", selected: pick }); }
    if (a === "walk") { if (!await askConfirm(`You stop playing and keep ${fmt(g.banked)} CardioCoins.`, { title: "Withdraw and take the coins?", icon: "💰", ok: "Withdraw" })) return; return send({ action: "game_walk" }); }
    if (a === "accept") { st.accepted[g.help.at] = true; paint(); return; }
    if (a === "friendsend" && st.pick !== null) { st.friendSent[g.question.id] = true; return send({ action: "game_friend", selected: st.pick, sure: st.sure, note: document.getElementById("ccNote")?.value || "" }); }
  });
  return {
    attach({ render }) { st.render = render; void load(); },
    onGame(state, now) {
      setNow(now);
      const prev = st.state;
      st.state = state;
      const g = state?.game, p = prev?.game;
      if (g?.question?.id !== p?.question?.id || g?.answer_state !== p?.answer_state) st.pick = null;
      if (st.me && g?.question?.id !== p?.question?.id) st.me = { ...st.me, fan_answer: null, fan_correct: null };
      // My own status (registered, speed answer, points, rank) changes at these moments: re-read it, spread over 1.5 s.
      const changed = !prev || prev.episode?.id !== state?.episode?.id || p?.id !== g?.id || p?.status !== g?.status ||
        (p?.answer_state !== g?.answer_state && ["correct", "wrong"].includes(g?.answer_state)) || prev.episode?.screen !== state?.episode?.screen;
      // Removed from the list by the host: re-read my status so the Register button comes back.
      const dropped = st.me?.registered && state?.episode && !(state.episode.players || []).some((p) => p.id === st.me.id);
      if (dropped) st.me = { ...st.me, registered: false };
      if (state && (changed || dropped)) setTimeout(load, Math.random() * 1500);
      paint(); st.render();
    },
    refresh: load,
    memberOverride: () => active(),
    // Something only this attendee can do right now: play in the hot seat, or answer as the called friend.
    urgent: () => {
      const g = st.state?.game, me = st.me || {};
      if (!g || !me.id) return false;
      return (g.contestant?.id === me.id && ["ready", "playing"].includes(g.status)) || (g.help?.type === "friend" && g.help.friend_id === me.id && !g.help.done);
    },
    questionKey: () => { const g = st.state?.game; return g?.question?.id && ["qualifier", "playing"].includes(g.status) ? g.question.id : ""; }
  };
}
