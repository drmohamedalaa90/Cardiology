// CardioCoin Challenge: the 15-question prize ladder inside a public live event.
// Episodes with several competitors, fans answering every question (top-3 fans podium), host timers,
// and a star-rated question bank (questions 1-3 one star ... 13-15 five stars).
// Admin: stage (projector), step-by-step controls and the question bank.
// Guests: register, speed question, hot seat with helps, fan answers, friend answer.
import { parsePastedQuestion } from "./acl-live-core.js?v=20261215i";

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
function tone(freq, start, dur, { type = "triangle", vol = 0.18, slide = 0 } = {}) {
  const a = audio(); if (!a || muted) return;
  const t = a.currentTime + start, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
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
  }
};

/* ---------- shared pieces ---------- */
function ladderHtml(g) {
  const cur = g?.status === "playing" || g?.status === "won" || g?.status === "lost" || g?.status === "walked" ? g.level : 0;
  return `<ol class="cc-ladder">${LADDER.map((amt, i) => i + 1).reverse().map((lv) => {
    const passed = lv < cur || (lv === cur && g.answer_state === "correct");
    return `<li class="${lv === cur ? "is-current" : ""} ${CHECKPOINTS.includes(lv) || lv === 15 ? "is-safe" : ""} ${passed ? "is-passed" : ""}"><b>${lv}</b><span>${fmt(LADDER[lv - 1])}</span></li>`;
  }).join("")}</ol>`;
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
  if (h.type === "friend") return `<div class="cc-box">${ICONS.friend}<p>${h.done ? `<b>${esc(h.friend_name)}</b> says: <strong class="cc-say">${L[h.answer]}</strong>${h.note ? ` <q>${esc(h.note)}</q>` : ""}` : `Calling <b>${esc(h.friend_name)}</b>… waiting for their answer`}</p></div>`;
  if (h.type === "expert") return `<div class="cc-box">${ICONS.expert}<p>${h.done ? `<b>The expert:</b> ${esc(h.tip)}` : `<b>Asking the expert…</b>${forAdmin ? " Type the tip below." : ""}`}</p></div>`;
  return "";
}
const resultTitle = (g) => (g.status === "won" ? "Top prize!" : g.status === "walked" ? "Walked away with" : "Leaves with");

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
    `<div class="cc-results"><section><h3>🏆 Competitors</h3>${list}</section><section><h3>👥 Top fans</h3>${podium}</section></div>`;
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
export function createGameAdmin({ api, joinHtml }) {
  const st = { on: localStorage.getItem("cc-mode") === "1", data: null, error: "", editing: null, addStars: 1, paste: "", timersOpen: false,
    render: () => {}, presenter: () => false, prev: null, busy: false, auto: "", lastPoll: 0 };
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

  function sounds(state) {
    const g = state?.game, p = st.prev?.game, ep = state?.episode, pe = st.prev?.episode;
    st.prev = state;
    if (!st.presenter() || !state) { SOUND.heartbeat(false); return; }
    if (ep && pe && ep.screen === "standings" && pe.screen !== "standings") SOUND.big();
    if (!g || !p || p.id !== g.id) return;
    const locked = g.answer_state === "locked";
    if (locked !== (p.answer_state === "locked")) SOUND.heartbeat(locked);
    if (g.answer_state === "correct" && p.answer_state !== "correct") {
      if (g.status === "won") SOUND.big(); else if (CHECKPOINTS.includes(g.level)) SOUND.checkpoint(); else SOUND.correct();
    }
    if (g.answer_state === "wrong" && p.answer_state !== "wrong") SOUND.wrong();
    if (g.status === "walked" && p.status !== "walked") SOUND.correct();
    if (g.status === "ready" && p.status !== "ready" && g.contestant) SOUND.checkpoint();
    if (g.question?.id && g.question.id !== p.question?.id && (g.status === "playing" || g.status === "qualifier")) SOUND.question();
    if (Object.keys(g.lifelines || {}).length > Object.keys(p.lifelines || {}).length) SOUND.help();
  }

  const title = (ep) => `<div class="cc-title">${COIN}<div><strong>CardioCoin Challenge</strong><span>${ep ? "Episode " + ep.number + " · " : ""}15 questions to 1,000,000 CardioCoins</span></div></div>`;
  function stageHtml() {
    const s = S(), ep = s?.episode, g = s?.game;
    if (!ep) return `<div class="cc-stage">${title()}<p class="cc-big">Start an episode to open registration.</p></div>`;
    if (ep.screen === "standings") return `<div class="cc-stage">${ep.status === "ended" ? confettiHtml() : ""}${standingsHtml(ep)}</div>`;
    const players = ep.players || [];
    if (!g) return `<div class="cc-stage">${title(ep)}<div class="cc-reg"><div><p class="cc-big">Register on your phone to play!</p><p class="cc-sub">Registered players answer every question as fans (the top 3 fans win) and can win the hot seat with the speed question.</p>
      <div class="cc-count"><strong>${players.length}</strong><span>registered</span></div><div class="cc-names">${players.slice(-40).map((p) => `<span>${esc(p.name)}</span>`).join("")}</div></div>${joinHtml?.() || ""}</div>
      ${ep.standings?.length ? standingsHtml(ep, { compact: true }) : ""}</div>`;
    const eligible = players.filter((p) => !(g.played || []).includes(p.id)).length;
    if (g.status === "qualifier") return `<div class="cc-stage">${title(ep)}<p class="cc-kick">⚡ SPEED QUESTION · fastest correct answer plays ${clockHtml(g.closes_at)}</p><h2 class="hlp-question">${esc(g.question?.text)}</h2>${answersHtml(g)}
      <p class="cc-sub">${g.answered || 0} of ${eligible} players answered</p></div>`;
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
        <div class="cc-friendlist">${friends.length ? friends.map((p) => `<button type="button" data-cc-friend="${p.id}">${esc(p.name)}</button>`).join("") : "<span>No other registered players.</span>"}<button type="button" class="ghost" data-cc="friendcancel">Cancel</button></div></div></div>` : "";
    return `<div class="cc-stage cc-play">${g.status === "won" || g.status === "walked" ? confettiHtml() : ""}<div class="cc-main">
        <div class="cc-top">${helpsHtml(g, { clickable: canAct && !helpRunning })}<div class="cc-player"><span>Episode ${ep.number} · in the hot seat</span><strong>${esc(g.contestant?.name || "")}</strong></div></div>
        ${ended ? `<div class="cc-final">${COIN}<span>${resultTitle(g)}</span><strong>${fmt(g.prize)}</strong><em>CardioCoins</em></div>` : ""}
        ${friendBox || helpBox(g)}
        ${g.question ? `<p class="cc-kick">QUESTION ${g.level} ${starsHtml(g.question.stars || starsFor(g.level))} FOR ${fmt(LADDER[g.level - 1])} CARDIOCOINS</p><h2 class="hlp-question">${esc(g.question.text)}</h2>${answersHtml(g, { clickable: canAct ? "data-cc-lock" : "" })}${fansLine(g)}` : ""}
        ${ended && ep.standings?.length ? standingsHtml(ep, { compact: true }) : ""}
      </div><aside class="cc-side">${COIN}${ladderHtml(g)}</aside></div>`;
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
    else if (g.status === "ready") x = g.contestant ? b("next", "▶ Question 1") : b("speed", "⚡ Speed question again");
    else if (g.answer_state === "open") {
      const h = g.help || {};
      if (h.type === "audience" && h.open) x += b("audienceclose", "📊 Show vote");
      if (h.type === "expert" && !h.done) x += b("expertprompt", "🩺 Type expert tip");
      if (h.type && h.done) x += b("helpclear", "Hide help box");
    } else if (g.answer_state === "locked") x = b("reveal", "🎬 Reveal");
    else if (g.answer_state === "correct" && g.level < 15) x = b("next", "▶ Question " + (g.level + 1));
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
      <button type="button" data-cc="close" class="ghost">Back to lecture questions</button></div>`;
    let step = "";
    const players = ep?.players || [];
    const fresh = players.filter((p) => !(g?.played || []).includes(p.id) && p.id !== g?.contestant?.id);
    const pickPlayer = (label) => fresh.length ? `<div class="cc-row"><select id="ccPlayer">${fresh.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select><button type="button" data-cc="contestant">${label}</button></div>` : "";
    if (!ep || ep.status === "ended") {
      const resumable = (d.episodes || []).filter((e) => e.status === "open" && e.id !== ep?.id);
      step = (ep ? `<p>Episode ${ep.number} has ended.</p>` : `<p>An episode can have several competitors. Set your timers and start.</p>`) +
        timersForm(ep, "▶ Start episode " + (((d.episodes || [])[0]?.number || 0) + 1)) +
        (resumable.length ? `<p class="cc-note">Or continue: ${resumable.map((e) => `<button type="button" class="ghost" data-cc-resume="${e.id}">Episode ${e.number}</button>`).join(" ")}</p>` : "");
    } else {
      const t = ep.timers;
      const timerLine = `<p class="cc-note">Episode <b>${ep.number}</b> · ⚡ ${t.speed}s · 👥 fans ${t.fan}s · 📊 vote ${t.vote}s <button type="button" class="cc-link" data-cc="timersopen">Edit timers</button></p>${st.timersOpen ? timersForm(ep) : ""}`;
      if (!g || ["won", "lost", "walked", "ended"].includes(g.status)) {
        step = (g && g.contestant ? `<p>${esc(g.contestant.name)} ${g.status === "won" ? "won" : g.status === "walked" ? "walked away with" : "leaves with"} <b>${fmt(g.prize)}</b> CardioCoins.</p>` : `<p><b>${players.length}</b> registered.</p>`) +
          `<button type="button" class="primary" data-cc="speed">⚡ Next competitor: speed question</button>${pickPlayer("Or choose the competitor")}` +
          (ep.standings?.length ? `<button type="button" class="ghost" data-cc="end">🏁 End episode and show results</button>` : "");
      } else if (g.status === "qualifier") {
        step = `<p>${g.answered || 0} answered · key <b>${L[d.key] ?? "?"}</b> ${clockHtml(g.closes_at)}</p><p class="cc-note">Stops by itself when the time is up.</p><button type="button" class="primary" data-cc="speedclose">Stop now and pick the fastest</button>`;
      } else if (g.status === "ready") {
        step = `<p>Competitor: <b>${esc(g.contestant?.name || "nobody yet")}</b></p>${pickPlayer("Change competitor")}
          ${g.contestant ? `<button type="button" class="primary" data-cc="next">▶ Question 1 ${starsHtml(1)}</button>` : ""}<button type="button" class="ghost" data-cc="speed">⚡ Run the speed question again</button>`;
      } else if (g.status === "playing") {
        const h = g.help || {};
        step = `<p>Question <b>${g.level}</b> ${starsHtml(starsFor(g.level))} for ${fmt(LADDER[g.level - 1])} · key <b>${L[d.key] ?? "?"}</b> <small>(only you see this)</small></p>`;
        if (d.audience && !["correct", "wrong"].includes(g.answer_state)) step += `<p class="cc-note">👥 Fans so far: ${d.audience.map((n, i) => `${L[i]} ${n}`).join(" · ")} ${g.answer_state === "open" ? clockHtml(g.closes_at) : ""}</p>`;
        if (g.answer_state === "open") {
          step += `<p class="cc-note">Waiting for ${esc(g.contestant?.name || "")} to lock an answer on their phone. Or lock it for them:</p><div class="cc-row">${L.map((x, i) => `<button type="button" data-cc-lock="${i}" ${g.question?.options[i] === null ? "disabled" : ""}>${x}</button>`).join("")}</div>`;
          if (h.type === "audience" && h.open) step += `<button type="button" class="primary" data-cc="audienceclose">Show the vote now</button>`;
          if (h.type === "expert" && !h.done) step += `<label class="cc-tip">Expert tip<textarea id="ccTip" rows="2" maxlength="280" placeholder="e.g. Think about the ECG criteria…"></textarea></label><button type="button" class="primary" data-cc="expert">Send the tip to the screen</button>`;
          if (h.type && h.done) step += `<button type="button" class="ghost" data-cc="helpclear">Hide the help box</button>`;
        } else if (g.answer_state === "locked") step += `<p>Final answer: <b>${L[g.answer]}</b></p><button type="button" class="primary" data-cc="reveal">🎬 Reveal</button>`;
        else if (g.answer_state === "correct") step += g.level < 15 ? `<p>✓ Correct!</p><button type="button" class="primary" data-cc="next">▶ Question ${g.level + 1} ${starsHtml(starsFor(g.level + 1))}</button>` : "";
      }
      step = timerLine + step;
    }
    return `<div class="cc-ctl">${head}${err}<div class="cc-step">${step}</div>${bankHtml()}</div>`;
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
    const groups = [0, 1, 2, 3, 4, 5].map((s) => {
      const items = qs.filter((q) => q.stars === s);
      if (!items.length) return "";
      return `<details class="cc-lv" ${st.open?.[s] ? "open" : ""} data-cc-group="${s}"><summary>${STAR_NAMES[s]} · ${count(s).free} unused of ${items.length}</summary>${items.map((q) => `<article class="hlp-q ${q.used ? "is-used" : ""}"><div><small>key ${L[q.correct]}${q.used ? " · used" : ""}</small><strong>${esc(q.question)}</strong></div><div class="hlp-q-actions"><button type="button" data-cc-edit="${q.id}">Edit</button><button type="button" class="danger" data-cc-del="${q.id}">Delete</button></div></article>`).join("")}</details>`;
    }).join("");
    return `<section class="cc-editor"><h3>Question bank</h3><div class="cc-chips">${chips}</div>
      <p class="cc-note">${perComp > 0 ? `Enough unused questions for ${perComp} more competitor${perComp === 1 ? "" : "s"}.` : "Each competitor needs 1 speed question and 3 unused questions of every star level."} Extra questions are spares for “Change the question”. A question is used once per event.</p>
      ${form}${groups}</section>`;
  }

  async function onClick(e) {
    const t = e.target.closest("button");
    if (!t) return;
    const g = S()?.game;
    const a = t.dataset.cc;
    if (t.dataset.ccStars !== undefined) { st.addStars = Number(t.dataset.ccStars); st.render(); return; }
    if (st.busy && !["cancel", "sound", "timersopen", "friendcancel"].includes(a)) return;
    if (t.dataset.ccLock !== undefined) { if (confirm(`Final answer ${L[t.dataset.ccLock]}? Lock it for ${g?.contestant?.name || "the competitor"}.`)) await call({ action: "game_lock", selected: Number(t.dataset.ccLock) }); return; }
    if (t.dataset.help) {
      const h = t.dataset.help;
      if (h === "friend") { st.friendPick = true; st.render(); return; }
      if (!confirm(`Use “${HELP_NAMES[h]}” for ${g?.contestant?.name || "the competitor"}?`)) return;
      audio(); await call({ action: "game_help", type: h });
      if (h === "expert" && !st.error) { const tip = (prompt("The expert's tip (or leave empty and type it later):") || "").trim(); if (tip) await call({ action: "game_expert", tip }); }
      return;
    }
    if (t.dataset.ccFriend) { st.friendPick = false; audio(); await call({ action: "game_help", type: "friend", friend_id: t.dataset.ccFriend }); return; }
    if (a === "friendcancel") { st.friendPick = false; st.render(); return; }
    if (t.dataset.ccEdit) { const q = st.data.questions.find((x) => x.id === t.dataset.ccEdit); st.editing = { ...q, options: [...q.options] }; st.render(); return; }
    if (t.dataset.ccDel) { if (confirm("Delete this question from the bank?")) await call({ action: "game_q_delete", id: t.dataset.ccDel }); return; }
    if (t.dataset.ccResume) { await call({ action: "game_episode_resume", id: t.dataset.ccResume }); return; }
    if (!a) return;
    const timers = () => ({ speed_s: Number($("ccSpeedS")?.value), fan_s: Number($("ccFanS")?.value), vote_s: Number($("ccVoteS")?.value) });
    if (a === "sound") { muted = !muted; localStorage.setItem("cc-muted", muted ? "1" : "0"); if (muted) SOUND.heartbeat(false); else audio(); st.render(); return; }
    if (a === "timersopen") { st.timersOpen = !st.timersOpen; st.render(); return; }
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
    if (a === "close") { if (!confirm("Leave CardioCoin and go back to the lecture questions on every screen? The episode can be continued later.")) return; SOUND.heartbeat(false); await call({ action: "game_close" }); st.on = false; localStorage.setItem("cc-mode", "0"); st.render(); return; }
    if (a === "end") { if (!confirm("End this episode and show the results?" + (g && !["won", "lost", "walked", "ended"].includes(g.status) ? " The current competitor keeps what is banked." : ""))) return; await call({ action: "game_episode_end" }); return; }
    if (a === "screen-standings" || a === "screen-game") { await call({ action: "game_screen", screen: a.slice(7) }); return; }
    if (a === "contestant") { await call({ action: "game_contestant", guest_id: $("ccPlayer").value }); return; }
    if (a === "expert") { const tip = $("ccTip").value.trim(); if (!tip) return; await call({ action: "game_expert", tip }); return; }
    if (a === "expertprompt") { const tip = (prompt("The expert's tip:") || "").trim(); if (tip) await call({ action: "game_expert", tip }); return; }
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

  return {
    isOn: () => st.on,
    toggle() { st.on = !st.on; localStorage.setItem("cc-mode", st.on ? "1" : "0"); if (st.on) void load(); else SOUND.heartbeat(false); st.render(); },
    attach({ render, presenter }) { st.render = render; st.presenter = presenter; if (st.on) void load(); },
    onGame(state, now) {
      setNow(now);
      sounds(state);
      if (state && !st.on) { st.on = true; localStorage.setItem("cc-mode", "1"); }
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
        box.addEventListener("toggle", (e) => { if (st.on) onToggle(e); }, true);
      }
      if (!st.data) { live.innerHTML = `<div class="cc-stage"><p class="cc-big">Loading the game…</p></div>`; st.lastStage = ""; bank.innerHTML = ""; void load(); return true; }
      // Redraw the stage only when it changed, so a click on a choice or help is never lost to a refresh.
      // (The clocks tick by themselves, so their current text is left out of the comparison.)
      const stage = stageHtml() + (presenter ? presenterControls() : "");
      const sig = stage.replace(/<span class="cc-clock[^"]*"( data-until="\d+")>[^<]*<\/span>/g, "<span$1></span>");
      if (sig !== st.lastStage || !live.querySelector(":scope > .cc-stage")) { live.innerHTML = stage; st.lastStage = sig; }
      // Keep what the host is typing (edit form, paste box, timers, expert tip) when live updates arrive.
      const ctl = controlsHtml();
      const ctlSig = ctl.replace(/<span class="cc-clock[^"]*"( data-until="\d+")>[^<]*<\/span>/g, "<span$1></span>");
      if (ctlSig === st.lastCtl && bank.querySelector(":scope > .cc-ctl")) { if (!presenter) SOUND.heartbeat(false); return true; }
      st.lastCtl = ctlSig;
      const saved = ["ccForm", "ccPaste", "ccTip", "ccSpeedS", "ccFanS", "ccVoteS"].map((id) => $(id)).filter(Boolean);
      const focused = document.activeElement?.id;
      const scroll = bank.scrollTop;
      bank.innerHTML = ctl;
      saved.forEach((el) => { const fresh = $(el.id); if (fresh && fresh !== el) fresh.replaceWith(el); });
      bank.scrollTop = scroll;
      if (focused) $(focused)?.focus({ preventScroll: true });
      if (!presenter) SOUND.heartbeat(false);
      return true;
    }
  };
}

/* ================= GUEST (phone) ================= */
export function createGameGuest({ api, host }) {
  const st = { state: null, me: null, pick: null, busy: false, msg: "", friendSent: {}, friendPicking: false, render: () => {}, painted: "" };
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
    return me.fan_answer === g.correct ? `<p class="cc-ok">✓ You were right! +1 point</p>` : `<p class="cc-miss">✗ Not this time</p>`;
  }
  function body() {
    const ep = st.state.episode, g = st.state.game, me = st.me || {}, isMe = !!g && g.contestant?.id === me.id;
    const head = `<div class="cc-phone-head">${COIN}<div><strong>CardioCoin Challenge</strong><span>Episode ${ep.number}${g?.status === "playing" ? ` · Question ${g.level} · ${fmt(LADDER[g.level - 1])} CardioCoins` : ""}</span></div></div>`;
    const msg = st.msg ? `<p class="hlp-error">${esc(st.msg)}</p>` : "";
    if (ep.screen === "standings") return head + standingsHtml(ep, { title: false }) + myLine();
    if (!me.registered) {
      if (ep.status === "ended") return head + `<p class="cc-sub">This episode has ended.</p>`;
      return head + `<p class="cc-sub">Register to answer every question as a fan (the top 3 fans win) and to compete for the hot seat.</p><button type="button" class="cc-cta" data-g="register" ${st.busy ? "disabled" : ""}>🏆 Register to play</button>${msg}`;
    }
    if (!g || g.status === "ended") return head + `<p class="cc-ok">✓ You are registered. The next competitor will be picked by a speed question.</p>${myLine()}`;
    const played = (g.played || []).includes(me.id);
    if (g.status === "qualifier") {
      if (played) return head + `<p class="cc-sub">You already played in this episode. Watch the speed question!</p>${myLine()}`;
      if (me.speed_answered) return head + `<p class="cc-ok">⚡ Answer sent! Fastest correct answer takes the hot seat…</p>${myLine()}`;
      if (left(g.closes_at) <= 0) return head + `<p class="cc-sub">⏱ Time is up for the speed question.</p>${myLine()}`;
      return head + `<p class="cc-kick">⚡ SPEED QUESTION · tap fast! ${clockHtml(g.closes_at)}</p><h2>${esc(g.question?.text)}</h2>${answersHtml(g, { clickable: "data-speed" })}${msg}`;
    }
    if (g.status === "ready") return head + (isMe ? `<p class="cc-hot">🔥 You are in the hot seat!</p><p class="cc-sub">Your questions will appear here. Good luck!</p>`
      : g.contestant ? `<p class="cc-sub">🔥 <b>${esc(g.contestant.name)}</b> takes the hot seat! Answer every question as a fan to collect points.</p>` : `<p class="cc-sub">Waiting for the host…</p>`) + myLine();
    if (["won", "lost", "walked"].includes(g.status)) return head + `<div class="cc-final">${COIN}<span>${esc(g.contestant?.name || "")} · ${resultTitle(g).toLowerCase()}</span><strong>${fmt(g.prize)}</strong><em>CardioCoins</em></div>${g.question && !isMe ? fanResult(g) + answersHtml(g, { mine: me.fan_answer }) : ""}${myLine()}`;
    // playing
    const h = g.help || {};
    const q = `<p class="cc-kick">${starsHtml(g.question?.stars || starsFor(g.level))}</p><h2>${esc(g.question?.text)}</h2>`;
    if (isMe) {
      if (g.answer_state === "open") {
        const helps = helpsHtml(g, { clickable: !(h.type && !h.done) });
        const friendPick = st.friendPicking ? `<div class="cc-friends"><p>Choose a friend (registered players):</p>${ep.players.filter((p) => p.id !== me.id).map((p) => `<button type="button" data-friend="${p.id}">${esc(p.name)}</button>`).join("") || "<p>No other registered players.</p>"}<button type="button" class="ghost" data-g="nofriend">Cancel</button></div>` : "";
        return head + helps + friendPick + helpBox(g) + q + answersHtml(g, { clickable: "data-pickans", pick: st.pick }) +
          `<button type="button" class="cc-cta" data-g="lock" ${st.pick === null || st.busy ? "disabled" : ""}>Final answer${st.pick !== null ? ": " + L[st.pick] : ""}</button>
           <button type="button" class="cc-walk" data-g="walk">Stop and keep ${fmt(g.banked)} CardioCoins</button>${msg}`;
      }
      return head + helpBox(g) + q + answersHtml(g) + `<p class="cc-sub">${g.answer_state === "locked" ? "🔒 Locked. Watch the screen…" : g.answer_state === "correct" ? `✓ Correct! You have ${fmt(LADDER[g.level - 1])} CardioCoins.` : ""}</p>`;
    }
    if (h.type === "friend" && h.friend_id === me.id && !h.done && !st.friendSent[g.question?.id]) {
      return head + `<p class="cc-hot">📞 ${esc(g.contestant?.name || "")} is asking you!</p>${q}${answersHtml(g, { clickable: "data-friendans", pick: st.pick })}
        <input id="ccNote" maxlength="140" placeholder="Short note (optional)" class="cc-input"><button type="button" class="cc-cta" data-g="friendsend" ${st.pick === null ? "disabled" : ""}>Send my answer</button>${msg}`;
    }
    // Fan view: every registered attendee answers on their own.
    const open = g.answer_state === "open" && left(g.closes_at) > 0;
    const vote = h.type === "audience" && h.open;
    if (me.fan_answer === null || me.fan_answer === undefined) {
      if (open) return head + `<p class="cc-kick">${vote ? `📊 Your answer is also a vote for ${esc(g.contestant?.name || "the player")}!` : "👥 FAN QUESTION · answer on your own"} ${clockHtml(g.closes_at)}</p>${q}${answersHtml(g, { clickable: "data-fan" })}${msg}${myLine()}`;
      return head + helpBox(g) + q + answersHtml(g) + `<p class="cc-sub">⏱ Answers are closed for fans. ${esc(g.contestant?.name || "")} is playing…</p>${myLine()}`;
    }
    return head + helpBox(g) + q + fanResult(g) + answersHtml(g, { mine: me.fan_answer }) +
      (g.correct === null ? `<p class="cc-sub">Your answer: <b>${L[me.fan_answer]}</b>${vote ? " (counted in the vote)" : ""} · wait for the reveal</p>` : "") + myLine();
  }
  function paint() {
    if (!active()) { host.hidden = true; host.innerHTML = ""; st.painted = ""; return; }
    st.painted = paintKey();
    host.hidden = false;
    const note = document.getElementById("ccNote")?.value;
    host.innerHTML = `<section class="cc-phone">${body()}</section>`;
    if (note) { const n = document.getElementById("ccNote"); if (n) n.value = note; }
  }
  host.addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t || !st.state || st.busy) return;
    const g = st.state.game;
    if (t.dataset.speed !== undefined) return send({ action: "game_speed", selected: Number(t.dataset.speed) });
    if (t.dataset.fan !== undefined) { st.me = { ...st.me, fan_answer: Number(t.dataset.fan) }; return send({ action: "game_fan", selected: Number(t.dataset.fan) }); }
    if (t.dataset.pickans !== undefined || t.dataset.friendans !== undefined) { st.pick = Number(t.dataset.pickans ?? t.dataset.friendans); paint(); return; }
    if (t.dataset.friend) { st.friendPicking = false; return send({ action: "game_help", type: "friend", friend_id: t.dataset.friend }); }
    if (t.dataset.help) {
      if (t.dataset.help === "friend") { st.friendPicking = true; paint(); return; }
      if (!confirm(`Use “${HELP_NAMES[t.dataset.help]}”? Each help works once.`)) return;
      return send({ action: "game_help", type: t.dataset.help });
    }
    const a = t.dataset.g;
    if (a === "register") return send({ action: "game_register" });
    if (a === "nofriend") { st.friendPicking = false; paint(); return; }
    if (a === "lock" && st.pick !== null) { if (!confirm(`Final answer ${L[st.pick]}?`)) return; return send({ action: "game_lock", selected: st.pick }); }
    if (a === "walk") { if (!confirm(`Stop now and keep ${fmt(g.banked)} CardioCoins?`)) return; return send({ action: "game_walk" }); }
    if (a === "friendsend" && st.pick !== null) { st.friendSent[g.question.id] = true; return send({ action: "game_friend", selected: st.pick, note: document.getElementById("ccNote")?.value || "" }); }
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
      if (state && changed) setTimeout(load, Math.random() * 1500);
      paint(); st.render();
    },
    refresh: load,
    memberOverride: () => active()
  };
}
