// CardioCoin Challenge: the 15-question prize ladder inside a public live event.
// Admin: stage (projector), step-by-step controls and the game question editor.
// Guests: register, speed question, hot seat with helps, attendee vote, friend answer.
import { parsePastedQuestion } from "./acl-live-core.js?v=20261215g";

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
  return `<ol class="hlp-choices cc-answers">${q.options.map((o, i) => {
    const removed = o === null;
    const cls = [removed ? "is-removed" : "", g.answer === i && g.answer_state === "locked" ? "is-locked" : "", g.correct === i ? "is-correct" : "",
      g.correct !== null && g.answer === i && g.correct !== i ? "is-wrongpick" : "", pick === i ? "is-picked" : "", mine === i ? "is-mine" : ""].join(" ");
    const inner = `<b class="hlp-letter">${L[i]}</b><span class="hlp-label">${removed ? "" : esc(o)}</span>`;
    return clickable && !removed ? `<li class="hlp-choice ${cls}"><button type="button" class="cc-pick" ${clickable}="${i}">${inner}</button></li>` : `<li class="hlp-choice ${cls}">${inner}</li>`;
  }).join("")}</ol>`;
}
function helpBox(g, { forAdmin = false } = {}) {
  const h = g.help || {};
  if (h.type === "audience") {
    if (h.open) return `<div class="cc-box">${ICONS.audience}<p><b>Attendees are voting…</b> ${h.votes || 0} vote${h.votes === 1 ? "" : "s"} so far</p></div>`;
    const total = (h.counts || []).reduce((a, b) => a + b, 0) || 1;
    return `<div class="cc-box cc-poll">${ICONS.audience}<div class="cc-bars">${(h.counts || [0, 0, 0, 0]).map((n, i) => `<div class="cc-bar"><i style="--h:${Math.round((n * 100) / total)}%"></i><em>${Math.round((n * 100) / total)}%</em><b>${L[i]}</b></div>`).join("")}</div></div>`;
  }
  if (h.type === "friend") return `<div class="cc-box">${ICONS.friend}<p>${h.done ? `<b>${esc(h.friend_name)}</b> says: <strong class="cc-say">${L[h.answer]}</strong>${h.note ? ` <q>${esc(h.note)}</q>` : ""}` : `Calling <b>${esc(h.friend_name)}</b>… waiting for their answer`}</p></div>`;
  if (h.type === "expert") return `<div class="cc-box">${ICONS.expert}<p>${h.done ? `<b>The expert:</b> ${esc(h.tip)}` : `<b>Asking the expert…</b>${forAdmin ? " Type the tip below." : ""}`}</p></div>`;
  return "";
}
const resultTitle = (g) => (g.status === "won" ? "Top prize!" : g.status === "walked" ? "Walked away with" : "Leaves with");

/* ================= ADMIN ================= */
export function createGameAdmin({ api, joinHtml }) {
  const st = { on: localStorage.getItem("cc-mode") === "1", data: null, error: "", editing: null, render: () => {}, presenter: () => false, prev: null, busy: false };
  const call = async (body) => {
    st.busy = true;
    try { st.data = await api("POST", body); st.error = ""; }
    catch (e) { st.error = e.message; }
    st.busy = false; st.render();
  };
  const load = async () => { try { st.data = await api("GET", null, "&game=1"); st.error = ""; } catch (e) { st.error = e.message; } st.render(); };

  function sounds(g) {
    const p = st.prev; st.prev = g;
    if (!st.presenter() || !g) { SOUND.heartbeat(false); return; }
    if (!p || p.id !== g.id) return;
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

  function stageHtml() {
    const g = st.data?.game;
    const title = `<div class="cc-title">${COIN}<div><strong>CardioCoin Challenge</strong><span>15 questions to 1,000,000 CardioCoins</span></div></div>`;
    if (!g) return `<div class="cc-stage">${title}<p class="cc-big">Press <b>New game</b> to open registration.</p></div>`;
    const players = g.players || [];
    if (g.status === "registration") return `<div class="cc-stage">${title}<div class="cc-reg"><div><p class="cc-big">Register on your phone to play!</p><p class="cc-sub">Then answer the speed question: the fastest correct answer takes the hot seat.</p>
      <div class="cc-count"><strong>${players.length}</strong><span>registered</span></div><div class="cc-names">${players.slice(-40).map((p) => `<span>${esc(p.name)}</span>`).join("")}</div></div>${joinHtml?.() || ""}</div></div>`;
    if (g.status === "qualifier") return `<div class="cc-stage">${title}<p class="cc-kick">⚡ SPEED QUESTION · fastest correct answer plays</p><h2 class="hlp-question">${esc(g.question?.text)}</h2>${answersHtml(g)}
      <p class="cc-sub">${g.answered || 0} of ${players.length} registered players answered</p></div>`;
    if (g.status === "ready") return `<div class="cc-stage">${title}${g.question ? `<p class="cc-kick">⚡ SPEED QUESTION RESULT</p>${answersHtml(g)}` : ""}
      ${g.ranking?.length ? `<ol class="cc-rank">${g.ranking.map((r, i) => `<li class="${i === 0 ? "is-first" : ""}"><b>${i + 1}</b><span>${esc(r.name)}</span><time>${secs(r.ms)}</time></li>`).join("")}</ol>` : ""}
      ${g.contestant ? `<p class="cc-big cc-hot">🔥 <b>${esc(g.contestant.name)}</b> takes the hot seat!</p>` : `<p class="cc-big">Nobody answered correctly. Run the speed question again or choose a player.</p>`}</div>`;
    const ended = ["won", "lost", "walked"].includes(g.status);
    const confetti = g.status === "won" || g.status === "walked" ? `<div class="hlp-confetti" aria-hidden="true">${Array.from({ length: 50 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(2.6 + ((i * 13) % 20) / 10).toFixed(1)}s;--w:${((i * 7) % 16) / 10}s;--c:${["#ffcf5a", "#fff", "#c62f3a", "#5b8def"][i % 4]};--r:${(i * 47) % 360}deg"></i>`).join("")}</div>` : "";
    return `<div class="cc-stage cc-play">${confetti}<div class="cc-main">
        <div class="cc-top">${helpsHtml(g)}<div class="cc-player"><span>In the hot seat</span><strong>${esc(g.contestant?.name || "")}</strong></div></div>
        ${ended ? `<div class="cc-final">${COIN}<span>${resultTitle(g)}</span><strong>${fmt(g.prize)}</strong><em>CardioCoins</em></div>` : ""}
        ${helpBox(g)}
        ${g.question ? `<p class="cc-kick">QUESTION ${g.level} · FOR ${fmt(LADDER[g.level - 1])} CARDIOCOINS</p><h2 class="hlp-question">${esc(g.question.text)}</h2>${answersHtml(g)}` : ""}
      </div><aside class="cc-side">${COIN}${ladderHtml(g)}</aside></div>`;
  }

  // Small faded buttons on the projector: the next step only, never the answer key.
  function presenterControls() {
    const g = st.data?.game;
    const b = (cc, label, extra = "") => `<button type="button" data-cc="${cc}" ${extra}>${label}</button>`;
    let x = "";
    if (!g || ["won", "lost", "walked", "ended"].includes(g.status)) x = b("new", "New game");
    else if (g.status === "registration") x = b("speed", "⚡ Speed question");
    else if (g.status === "qualifier") x = b("speedclose", "Stop · pick fastest");
    else if (g.status === "ready") x = g.contestant ? b("next", "▶ Question 1") : b("speed", "⚡ Speed question again");
    else if (g.answer_state === "open") {
      const h = g.help || {};
      if (h.type === "audience" && h.open) x += b("audienceclose", "📊 Close vote");
      if (h.type === "expert" && !h.done) x += b("expertprompt", "🩺 Type expert tip");
      if (h.type && h.done) x += b("helpclear", "Hide help box");
    } else if (g.answer_state === "locked") x = b("reveal", "🎬 Reveal");
    else if (g.answer_state === "correct" && g.level < 15) x = b("next", `▶ Question ${g.level + 1}`);
    return x ? `<div class="cc-pctl">${x}<button type="button" data-cc="sound" title="Sound">${muted ? "🔇" : "🔊"}</button></div>` : "";
  }

  function controlsHtml() {
    const d = st.data || {}, g = d.game;
    const err = st.error ? `<p class="hlp-error">${esc(st.error)}</p>` : "";
    const head = `<div class="cc-ctl-head"><strong>🏆 CardioCoin Challenge</strong><button type="button" data-cc="sound" class="ghost" title="Sound on the projector">${muted ? "🔇" : "🔊"}</button>
      <button type="button" data-cc="new" class="ghost">New game</button>${g ? `<button type="button" data-cc="close" class="ghost">Back to lecture questions</button>` : ""}</div>`;
    let step = "";
    const players = g?.players || [];
    const pickPlayer = (label) => players.length ? `<div class="cc-row"><select id="ccPlayer">${players.map((p) => `<option value="${p.id}" ${g.contestant?.id === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select><button type="button" data-cc="contestant">${label}</button></div>` : "";
    if (!g) step = `<p>Start a new game: attendees register on their phones, then a speed question picks the contestant.</p>`;
    else if (g.status === "registration") step = `<p><b>${players.length}</b> registered.</p><button type="button" class="primary" data-cc="speed">⚡ Start the speed question</button>${pickPlayer("Or choose the contestant")}`;
    else if (g.status === "qualifier") step = `<p>${g.answered || 0} of ${players.length} answered. Key: <b>${L[d.key] ?? "?"}</b></p><button type="button" class="primary" data-cc="speedclose">Stop and pick the fastest</button>`;
    else if (g.status === "ready") step = `<p>Contestant: <b>${esc(g.contestant?.name || "nobody yet")}</b></p>${pickPlayer("Change contestant")}
      ${g.contestant ? `<button type="button" class="primary" data-cc="next">▶ Question 1 (${fmt(LADDER[0])})</button>` : ""}<button type="button" class="ghost" data-cc="speed">⚡ Run the speed question again</button><button type="button" class="ghost" data-cc="registration">Reopen registration</button>`;
    else if (g.status === "playing") {
      const h = g.help || {};
      step = `<p>Level <b>${g.level}</b> for ${fmt(LADDER[g.level - 1])} · key <b>${L[d.key] ?? "?"}</b> <small>(only you see this)</small></p>`;
      if (g.answer_state === "open") {
        step += `<p class="cc-note">Waiting for ${esc(g.contestant?.name || "")} to lock an answer on their phone. Or lock it for them:</p><div class="cc-row">${L.map((x, i) => `<button type="button" data-cc-lock="${i}" ${g.question?.options[i] === null ? "disabled" : ""}>${x}</button>`).join("")}</div>`;
        if (h.type === "audience" && h.open) step += `<p>Votes: ${(d.audience || []).map((n, i) => `${L[i]} ${n}`).join(" · ")}</p><button type="button" class="primary" data-cc="audienceclose">Close the vote and show results</button>`;
        if (h.type === "expert" && !h.done) step += `<label class="cc-tip">Expert tip<textarea id="ccTip" rows="2" maxlength="280" placeholder="e.g. Think about the ECG criteria…"></textarea></label><button type="button" class="primary" data-cc="expert">Send the tip to the screen</button>`;
        if (h.type && h.done) step += `<button type="button" class="ghost" data-cc="helpclear">Hide the help box</button>`;
      } else if (g.answer_state === "locked") step += `<p>Final answer: <b>${L[g.answer]}</b></p><button type="button" class="primary" data-cc="reveal">🎬 Reveal</button>`;
      else if (g.answer_state === "correct") step += g.level < 15 ? `<p>✓ Correct!</p><button type="button" class="primary" data-cc="next">▶ Question ${g.level + 1} (${fmt(LADDER[g.level])})</button>` : "";
    } else step = `<p>Game over: ${esc(g.contestant?.name || "")} ${g.status === "won" ? "won" : g.status === "walked" ? "walked away with" : "leaves with"} <b>${fmt(g.prize)}</b> CardioCoins.</p><button type="button" class="primary" data-cc="new">New game</button>`;
    return `<div class="cc-ctl">${head}${err}<div class="cc-step">${step}</div>${editorHtml()}</div>`;
  }

  function editorHtml() {
    const qs = st.data?.questions || [];
    const used = (st.data?.used || []).map(String);
    const byLevel = (lv) => qs.filter((q) => q.level === lv);
    const missing = Array.from({ length: 16 }, (_, i) => i).filter((lv) => !byLevel(lv).length);
    const e = st.editing;
    const form = e ? `<form id="ccForm" class="hlp-form"><h3>${e.id ? "Edit game question" : "New game question"}</h3>
      <label>Level<select id="ccLevel">${Array.from({ length: 16 }, (_, i) => `<option value="${i}" ${e.level === i ? "selected" : ""}>${i === 0 ? "Speed question (picks the contestant)" : `Level ${i} · ${fmt(LADDER[i - 1])}${CHECKPOINTS.includes(i) ? " · safe point" : ""}`}</option>`).join("")}</select></label>
      <label>Question<textarea id="ccQ" rows="3" maxlength="600" required placeholder="Type, or paste the question with its 4 choices (one per line, mark the right one with *)">${esc(e.question || "")}</textarea></label>
      <fieldset><legend>4 choices · tick the correct one</legend>${L.map((x, i) => `<div class="hlp-opt"><label class="hlp-key"><input type="radio" name="ccKey" value="${i}" ${e.correct === i ? "checked" : ""}><b>${x}</b></label><input type="text" class="ccOpt" maxlength="200" value="${esc(e.options?.[i] || "")}" placeholder="Choice ${x}" required></div>`).join("")}</fieldset>
      <div class="hlp-form-actions"><button type="submit" class="primary">Save</button><button type="button" class="ghost" data-cc="cancel">Cancel</button></div><p id="ccFormStatus" class="hlp-status"></p></form>` : `<button type="button" class="hlp-new" data-cc="add">+ Add a game question</button>`;
    const list = Array.from({ length: 16 }, (_, lv) => {
      const items = byLevel(lv);
      if (!items.length) return "";
      return `<div class="cc-lv"><h4>${lv === 0 ? "⚡ Speed question" : `Level ${lv} · ${fmt(LADDER[lv - 1])}`}${items.length > 1 ? ` <small>${items.length - 1} spare</small>` : ""}</h4>${items.map((q) => `<article class="hlp-q"><div><small>key ${L[q.correct]}${used.includes(q.id) ? " · used in this game" : ""}</small><strong>${esc(q.question)}</strong></div>
        <div class="hlp-q-actions"><button type="button" data-cc-edit="${q.id}">Edit</button><button type="button" class="danger" data-cc-del="${q.id}">Delete</button></div></article>`).join("")}</div>`;
    }).join("");
    return `<section class="cc-editor"><h3>Game questions</h3>${missing.length ? `<p class="cc-note">Still needed: ${missing.map((m) => (m === 0 ? "speed question" : "level " + m)).join(", ")}. Add extra questions to a level as spares for “Change the question”.</p>` : `<p class="cc-note">All levels ready ✓</p>`}${form}${list}</section>`;
  }

  async function onClick(e) {
    const t = e.target.closest("button");
    if (!t || st.busy && !t.dataset.cc?.match(/^(add|cancel|sound)$/)) return;
    const g = st.data?.game;
    const a = t.dataset.cc;
    if (t.dataset.ccLock !== undefined) { if (confirm(`Lock answer ${L[t.dataset.ccLock]} for the contestant?`)) await call({ action: "game_lock", selected: Number(t.dataset.ccLock) }); return; }
    if (t.dataset.ccEdit) { const q = st.data.questions.find((x) => x.id === t.dataset.ccEdit); st.editing = { ...q, options: [...q.options] }; st.render(); return; }
    if (t.dataset.ccDel) { if (confirm("Delete this game question?")) await call({ action: "game_q_delete", id: t.dataset.ccDel }); return; }
    if (!a) return;
    if (a === "sound") { muted = !muted; localStorage.setItem("cc-muted", muted ? "1" : "0"); if (muted) SOUND.heartbeat(false); else audio(); st.render(); return; }
    if (a === "add") { st.editing = { level: Math.max(0, (st.data?.questions || []).reduce((m, q) => Math.max(m, q.level), -1) + 1) % 16, question: "", options: ["", "", "", ""], correct: -1 }; st.render(); $("ccQ")?.focus(); return; }
    if (a === "cancel") { st.editing = null; st.render(); return; }
    if (a === "new") { if (g && !["won", "lost", "walked", "ended"].includes(g.status) && !confirm("Start a new game? The current one stops.")) return; audio(); await call({ action: "game_new" }); return; }
    if (a === "close") { if (!confirm("Leave the game and go back to the lecture questions on every screen?")) return; SOUND.heartbeat(false); await call({ action: "game_close" }); st.on = false; localStorage.setItem("cc-mode", "0"); st.render(); return; }
    const map = { speed: "game_speed_start", speedclose: "game_speed_close", next: "game_next", reveal: "game_reveal", audienceclose: "game_audience_close", helpclear: "game_help_clear", registration: "game_registration" };
    if (a === "contestant") { await call({ action: "game_contestant", guest_id: $("ccPlayer").value }); return; }
    if (a === "expert") { const tip = $("ccTip").value.trim(); if (!tip) return; await call({ action: "game_expert", tip }); return; }
    if (a === "expertprompt") { const tip = (prompt("The expert's tip:") || "").trim(); if (tip) await call({ action: "game_expert", tip }); return; }
    if (map[a]) { audio(); await call({ action: map[a] }); }
  }
  async function onSubmit(e) {
    if (e.target.id !== "ccForm") return;
    e.preventDefault(); e.stopImmediatePropagation();
    const options = [...document.querySelectorAll("#ccForm .ccOpt")].map((x) => x.value.trim());
    const correct = Number(document.querySelector('input[name="ccKey"]:checked')?.value ?? -1);
    const status = $("ccFormStatus");
    if (correct < 0) { status.textContent = "Tick the correct answer."; return; }
    const body = { action: "game_q_save", id: st.editing.id, level: Number($("ccLevel").value), question: $("ccQ").value.trim(), options, correct };
    status.textContent = "Saving…";
    try { st.data = await api("POST", body); st.editing = null; st.error = ""; st.render(); } catch (err) { status.textContent = err.message; }
  }
  function onPaste(e) {
    if (e.target.id !== "ccQ") return;
    const text = e.clipboardData?.getData("text/plain") || "";
    const parsed = parsePastedQuestion(text);
    if (parsed.options.length < 2) return;
    e.preventDefault();
    $("ccQ").value = parsed.question;
    document.querySelectorAll("#ccForm .ccOpt").forEach((x, i) => { x.value = parsed.options[i] || ""; });
    document.querySelectorAll('input[name="ccKey"]').forEach((r) => { r.checked = Number(r.value) === parsed.key; });
    $("ccFormStatus").textContent = `Pasted the question and ${Math.min(4, parsed.options.length)} choices${parsed.key >= 0 && parsed.key < 4 ? `, correct answer ${L[parsed.key]}` : " · tick the correct answer"}.${parsed.options.length !== 4 ? " Game questions need exactly 4 choices." : ""}`;
  }
  const $ = (id) => document.getElementById(id);
  let bound = false;

  return {
    isOn: () => st.on,
    toggle() { st.on = !st.on; localStorage.setItem("cc-mode", st.on ? "1" : "0"); if (st.on) void load(); else SOUND.heartbeat(false); st.render(); },
    attach({ render, presenter }) { st.render = render; st.presenter = presenter; if (st.on) void load(); },
    onGame(game) {
      sounds(game);
      if (game && !st.on) { st.on = true; localStorage.setItem("cc-mode", "1"); }
      if (st.on) void load(); else st.render();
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
        box.addEventListener("paste", (e) => { if (st.on) onPaste(e); }, true);
      }
      if (!st.data) { live.innerHTML = `<div class="cc-stage"><p class="cc-big">Loading the game…</p></div>`; bank.innerHTML = ""; void load(); return true; }
      live.innerHTML = stageHtml() + (presenter ? presenterControls() : "");
      // Keep a half-typed question when live updates arrive.
      const form = $("ccForm");
      if (form && st.editing && form.dataset.k === String(st.editing.id || "new")) {
        const keep = document.createElement("div"); keep.append(form);
        bank.innerHTML = controlsHtml();
        $("ccForm")?.replaceWith(form);
      } else {
        bank.innerHTML = controlsHtml();
        if ($("ccForm")) $("ccForm").dataset.k = String(st.editing?.id || "new");
      }
      if (!presenter) SOUND.heartbeat(false);
      return true;
    }
  };
}

/* ================= GUEST (phone) ================= */
export function createGameGuest({ api, host }) {
  const st = { game: null, me: null, pick: null, busy: false, msg: "", voted: {}, friendSent: {}, render: () => {} };
  const load = async () => {
    try { const r = await api("GET", null, "&game=1"); st.game = r.game; st.me = r.me; } catch {}
    paint(); st.render();
  };
  const send = async (body) => {
    st.busy = true; st.msg = ""; paint();
    try { const r = await api("POST", body); st.game = r.game; st.me = r.me; }
    catch (e) { st.msg = e.message; }
    st.busy = false; paint();
  };
  const active = () => st.game && st.game.status !== "ended";

  function body() {
    const g = st.game, me = st.me || {}, isMe = g.contestant?.id === me.id;
    const head = `<div class="cc-phone-head">${COIN}<div><strong>CardioCoin Challenge</strong><span>${g.status === "playing" ? `Question ${g.level} · ${fmt(LADDER[g.level - 1])} CardioCoins` : "15 questions to 1,000,000"}</span></div></div>`;
    const msg = st.msg ? `<p class="hlp-error">${esc(st.msg)}</p>` : "";
    if (g.status === "registration") return head + (me.registered
      ? `<p class="cc-ok">✓ You are registered. Get ready for the speed question!</p><p class="cc-sub">${g.players.length} registered</p>`
      : `<p class="cc-sub">Want to play for the CardioCoins? Register, then be the fastest to answer the speed question correctly.</p><button type="button" class="cc-cta" data-g="register" ${st.busy ? "disabled" : ""}>🏆 Register to play</button>`) + msg;
    if (g.status === "qualifier") {
      if (!me.registered) return head + `<p class="cc-sub">⚡ The speed question is running for registered players. Watch the screen!</p>`;
      if (me.speed_answered) return head + `<p class="cc-ok">⚡ Answer sent! Fastest correct answer takes the hot seat…</p>`;
      return head + `<p class="cc-kick">⚡ SPEED QUESTION · tap fast!</p><h2>${esc(g.question?.text)}</h2>${answersHtml(g, { clickable: "data-speed" })}${msg}`;
    }
    if (g.status === "ready") return head + (isMe ? `<p class="cc-hot">🔥 You are in the hot seat!</p><p class="cc-sub">Your questions will appear here. Good luck!</p>`
      : g.contestant ? `<p class="cc-sub">🔥 <b>${esc(g.contestant.name)}</b> takes the hot seat!</p>` : `<p class="cc-sub">Waiting for the host…</p>`);
    if (["won", "lost", "walked"].includes(g.status)) return head + `<div class="cc-final">${COIN}<span>${esc(g.contestant?.name || "")} · ${resultTitle(g).toLowerCase()}</span><strong>${fmt(g.prize)}</strong><em>CardioCoins</em></div>${g.question ? answersHtml(g) : ""}`;
    // playing
    const h = g.help || {};
    const q = `<h2>${esc(g.question?.text)}</h2>`;
    if (isMe) {
      if (g.answer_state === "open") {
        const helps = helpsHtml(g, { clickable: !(h.type && !h.done) });
        const friendPick = st.friendPicking ? `<div class="cc-friends"><p>Choose a friend (registered players):</p>${g.players.filter((p) => p.id !== me.id).map((p) => `<button type="button" data-friend="${p.id}">${esc(p.name)}</button>`).join("") || "<p>No other registered players.</p>"}<button type="button" class="ghost" data-g="nofriend">Cancel</button></div>` : "";
        return head + helps + friendPick + helpBox(g) + q + answersHtml(g, { clickable: "data-pickans", pick: st.pick })
          + `<button type="button" class="cc-cta" data-g="lock" ${st.pick === null || st.busy ? "disabled" : ""}>Final answer${st.pick !== null ? ": " + L[st.pick] : ""}</button>
             <button type="button" class="cc-walk" data-g="walk">Stop and keep ${fmt(g.banked)} CardioCoins</button>${msg}`;
      }
      return head + helpBox(g) + q + answersHtml(g) + `<p class="cc-sub">${g.answer_state === "locked" ? "🔒 Locked. Watch the screen…" : g.answer_state === "correct" ? `✓ Correct! You have ${fmt(LADDER[g.level - 1])} CardioCoins.` : ""}</p>`;
    }
    if (h.type === "friend" && h.friend_id === me.id && !h.done && !st.friendSent[g.question?.id]) {
      return head + `<p class="cc-hot">📞 ${esc(g.contestant?.name || "")} is asking you!</p>${q}${answersHtml(g, { clickable: "data-friendans", pick: st.pick })}
        <input id="ccNote" maxlength="140" placeholder="Short note (optional)" class="cc-input"><button type="button" class="cc-cta" data-g="friendsend" ${st.pick === null ? "disabled" : ""}>Send my answer</button>${msg}`;
    }
    if (h.type === "audience" && h.open && me.registered && !st.voted[g.question?.id]) {
      return head + `<p class="cc-kick">${ICONS.audience} VOTE: help ${esc(g.contestant?.name || "")}!</p>${q}${answersHtml(g, { clickable: "data-vote" })}${msg}`;
    }
    return head + helpBox(g) + q + answersHtml(g) + `<p class="cc-sub">${g.answer_state === "locked" ? `🔒 ${esc(g.contestant?.name || "")} locked an answer…` : `${esc(g.contestant?.name || "")} is playing. Watch the screen!`}</p>`;
  }
  function paint() {
    if (!active()) { host.hidden = true; host.innerHTML = ""; return; }
    host.hidden = false;
    host.innerHTML = `<section class="cc-phone">${body()}</section>`;
  }
  host.addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t || !st.game) return;
    const g = st.game;
    if (t.dataset.speed !== undefined) return send({ action: "game_speed", selected: Number(t.dataset.speed) });
    if (t.dataset.pickans !== undefined || t.dataset.friendans !== undefined) { st.pick = Number(t.dataset.pickans ?? t.dataset.friendans); paint(); return; }
    if (t.dataset.vote !== undefined) { st.voted[g.question.id] = true; return send({ action: "game_vote", selected: Number(t.dataset.vote) }); }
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
    onGame(game) {
      const prev = st.game;
      st.game = game;
      if (game?.question?.id !== prev?.question?.id || game?.answer_state !== prev?.answer_state) st.pick = null;
      // A new game or a new step: re-read my own status (registered, speed answer).
      if (game && (!prev || prev.id !== game.id || prev.status !== game.status || !st.me)) { void load(); return; }
      paint(); st.render();
    },
    refresh: load,
    memberOverride: () => !!active()
  };
}
