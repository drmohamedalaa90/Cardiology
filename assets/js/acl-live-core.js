// Shared engine for live questions, used by the Visitors' Hall (course members) and by public
// live events (guests who join with a name, no ACL login).
// Admin: prepare questions per session/part, send one to every screen, watch the live responder
// count, then reveal results, the correct answer and the responder lists.
// Participants: the question appears on their screen; they answer once.
// Updates arrive over one WebSocket per page; if it drops, the page polls slowly until it reconnects.
import { askConfirm } from "./acl-dialog.js?v=20261226d";
const LETTERS = "ABCDEF";
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const seconds = (ms) => (Number(ms) / 1000).toFixed(1) + " s";

/* cfg: { api(method, body, query), key, admin, mode: "overlay" | "page", memberHost,
          waitingHtml(), idleHtml(presenter), joinHtml(presenter) (small join QR beside a live question), mediaToken(), sessionWord, onConsoleClose(), mountAdminEntry(open) } */
let cfg = null, liveReady = false;
const api = (...args) => cfg.api(...args);
const st = {
  admin: false, poll: null, me: null, key: [], bank: null, session: null,
  consoleOpen: false, presenter: false, editing: null, list: null, listKey: "",
  memberOpen: false, autoKey: "", picked: null, busy: false, clockOffset: 0, expiredKey: "", winnerKey: ""
};
let ws = null, wsOpen = false, backoff = 2000, reconnectTimer = null, pingTimer = null, fallbackTimer = null;

/* ---------- live connection ---------- */
async function connect() {
  clearTimeout(reconnectTimer);
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  try {
    const { ws_url } = await api("POST", { action: "ticket" });
    const socket = new WebSocket(ws_url);
    ws = socket;
    socket.onopen = () => {
      wsOpen = true; backoff = 2000; stopFallback();
      clearInterval(pingTimer);
      pingTimer = setInterval(() => { try { socket.send("ping"); } catch {} }, 30000);
    };
    socket.onmessage = (e) => {
      if (e.data === "pong") return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.kind === "state") void onLiveState(m.poll);
      else if (m.kind === "game") cfg.onGame?.(m.game, m.now);
      else if (m.kind === "cup") cfg.onCup?.(m);
    };
    socket.onclose = () => {
      if (ws !== socket) return;
      wsOpen = false; ws = null; clearInterval(pingTimer); startFallback();
      reconnectTimer = setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 60000);
    };
  } catch {
    startFallback();
    reconnectTimer = setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 60000);
  }
}
function startFallback() {
  if (fallbackTimer) return;
  fallbackTimer = setInterval(() => { if (document.visibilityState === "visible" && !wsOpen) void refresh(); }, 6000);
}
function stopFallback() { clearInterval(fallbackTimer); fallbackTimer = null; }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !liveReady) return;
  void refresh();
  if (!wsOpen) { backoff = 2000; void connect(); }
});

async function refresh() {
  try {
    const r = await api("GET");
    st.admin = !!r.admin;
    if (st.admin && Array.isArray(r.key)) st.key = r.key;
    await onLiveState(r.poll, r.me);
  } catch {}
}

const mineKey = (id) => `acl-live-answer:${cfg.key}:${id}`;
// me: the member's own answer when the server sent it (GET), undefined when unknown (socket push).
async function onLiveState(poll, me) {
  // A phone opened with a lecture's own code ignores questions of other lectures.
  if (poll && cfg.onlySession && poll.session_number !== cfg.onlySession) { poll = null; me = null; }
  const prev = st.poll;
  st.poll = poll || null;
  if (poll?.now) st.clockOffset = poll.now - Date.now();
  // A new lecture question went live (not just the first state after loading): tell the host page.
  if (poll && st.pollReady && prev?.id !== poll.id) cfg.onLectureQuestion?.(poll);
  st.pollReady = true;
  if (!poll) {
    st.me = null; st.picked = null; st.list = null; st.listKey = "";
    if (prev && st.admin && st.consoleOpen && st.bank) void loadBank();
    render(); return;
  }
  if (!prev || prev.id !== poll.id) {
    st.picked = null;
    if (!st.admin) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(mineKey(poll.id)) || "null"); } catch {}
      st.me = me || saved || null;
    }
    if (st.admin) { try { const r = await api("GET"); st.key = Array.isArray(r.key) ? r.key : []; } catch {} }
  }
  else if (!st.admin && me) st.me = me;
  if (st.admin) await loadList();
  if (st.admin && st.consoleOpen && st.bank && (!prev || prev.id !== poll.id || prev.status !== poll.status)) void loadBank();
  render();
}

async function loadList() {
  const p = st.poll;
  if (!p || p.display === "none") { st.list = null; st.listKey = ""; return; }
  const key = p.id + ":" + p.display + ":" + p.responders;
  if (key === st.listKey) return;
  st.listKey = key;
  try { st.list = await api("GET", null, "&poll=" + p.id + "&list=" + p.display); } catch (e) { st.list = { error: e.message, rows: [] }; }
}

async function loadBank() {
  try {
    st.bank = await api("GET", null, "&bank=1");
    const current = st.bank.polls.find((q) => q.is_current);
    if (current) st.key = current.correct;
    if (!st.session) {
      const saved = Number(localStorage.getItem("acl-live-session:" + cfg.key));
      const numbers = st.bank.sessions.map((s) => s.session_number);
      st.session = numbers.includes(saved) ? saved : numbers[0] || 1;
      cfg.onSession?.(st.session);
    }
  } catch (e) { st.bank = { error: e.message, sessions: [], polls: [] }; }
  render();
}

/* ---------- shared pieces ---------- */
function bars(p, { mine = null, showKeyHint = false } = {}) {
  const counts = Array.isArray(p.counts) ? p.counts : null;
  const total = counts ? counts.reduce((a, b) => a + Number(b || 0), 0) : 0;
  const correct = Array.isArray(p.correct) ? p.correct.map(Number) : [];
  return `<ol class="hlp-choices">${p.options.map((label, i) => {
    const n = counts ? Number(counts[i] || 0) : 0, pct = total ? Math.round((n * 100) / total) : 0;
    const cls = [correct.includes(i) ? "is-correct" : "", p.reveal === "answer" && !correct.includes(i) ? "is-wrong" : "", mine === i ? "is-mine" : "", counts ? "has-bar" : ""].join(" ");
    return `<li class="hlp-choice ${cls}"><b class="hlp-letter">${LETTERS[i]}</b><span class="hlp-label">${esc(label)}${mine === i ? '<em class="hlp-mine-tag">Your answer</em>' : ""}${showKeyHint && st.key.map(Number).includes(i) && p.reveal !== "answer" ? '<em class="hlp-key-tag">Key</em>' : ""}</span>${counts ? `<span class="hlp-pct">${pct}%<small>${n}</small></span><i class="hlp-bar" style="--w:${pct}%"></i>` : ""}${correct.includes(i) ? '<span class="hlp-tick" aria-label="Correct answer">✓</span>' : ""}</li>`;
  }).join("")}</ol>`;
}
/* ---------- countdown ---------- */
const remainingMs = (p) => (p && p.status === "open" && p.closes_at ? p.closes_at - (Date.now() + st.clockOffset) : null);
const timeUp = (p) => { const r = remainingMs(p); return r !== null && r <= 0; };
function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 ? Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : String(s);
}
const timerHtml = (p) => (remainingMs(p) === null ? "" : `<div class="hlp-timer" data-timer role="timer" aria-label="Time left"><span>⏱</span><strong>${clock(remainingMs(p))}</strong></div>`);
function tickTimers() {
  const p = st.poll;
  const r = remainingMs(p);
  document.querySelectorAll("[data-timer]").forEach((el) => {
    if (r === null) { el.remove(); return; }
    el.querySelector("strong").textContent = r <= 0 ? "Time's up" : clock(r);
    el.classList.toggle("is-low", r > 0 && r <= 5000);
    el.classList.toggle("is-up", r <= 0);
  });
  if (r === null || r > 0) return;
  const key = p.id + ":" + p.closes_at;
  if (st.expiredKey === key) return;
  st.expiredKey = key;
  // Time is up: the admin's screen stops the answers for everyone; members' screens lock at once.
  if (st.admin) api("POST", { action: "control", id: p.id, op: "close" }).catch(() => {});
  else render();
}
setInterval(tickTimers, 250);
const DIFF = { easy: "🟢 Easy", medium: "🟠 Medium", hard: "🔴 Hard" };
const diffTag = (p) => (p.difficulty && DIFF[p.difficulty] ? ` · <span class="hlp-diff is-${p.difficulty}">${DIFF[p.difficulty]}</span>` : "");
// The hint is folded away: a member opens it only if they want it.
const hintHtml = (p) => (p.hint ? `<details class="hlp-hint"><summary>💡 Hint</summary><p>${esc(p.hint)}</p></details>` : "");
const explainHtml = (text) => (text ? `<div class="hlp-explain"><b>Explanation</b><p>${esc(text)}</p></div>` : "");
// Control view only: the host sees the hint and explanation of the question on screen (from the bank).
// On the projector the explanation waits until the answer is revealed.
function hostNotes(p) {
  const q = st.bank?.polls?.find((x) => x.id === p.id) || p;
  const explanation = st.presenter ? (p.reveal === "answer" ? q.explanation : null) : q.explanation;
  if (st.presenter) return explainHtml(explanation);
  return (q.hint ? `<p class="hlp-host-note">💡 <b>Hint:</b> ${esc(q.hint)}</p>` : "") + (explanation ? `<p class="hlp-host-note">📖 <b>Explanation${p.reveal === "answer" ? "" : " (members see it when you reveal the answer)"}:</b> ${esc(explanation)}</p>` : "");
}
const image = (p) => (p.image_url ? `<img class="hlp-image" src="${esc(p.image_url)}" alt="Question image" loading="lazy">` : "");

/* ---------- member screen ---------- */
function renderMember() {
  const p = st.poll, page = cfg.mode === "page", box = page ? cfg.memberHost : $("hlpMember"), pill = $("hlpPill");
  if (page) {
    pill.hidden = true;
    if (cfg.memberOverride?.()) { box.hidden = true; return; }
    box.hidden = false;
    if (!p) { box.innerHTML = cfg.waitingHtml(); return; }
    st.memberOpen = true;
    if (!box.querySelector(".hlp-member-card")) box.innerHTML = '<section class="hlp-member-card is-page"></section>';
  } else if (!p) { box.hidden = true; pill.hidden = true; document.body.classList.remove("hlp-lock"); return; }
  const autoKey = p.id + ":" + p.reveal + ":" + p.status;
  if (autoKey !== st.autoKey) {
    const reopenNeeded = st.autoKey.split(":")[0] !== p.id || p.reveal !== "none" || (p.status === "open" && !st.me);
    st.autoKey = autoKey;
    if (reopenNeeded) st.memberOpen = true;
  }
  if (!page) { box.hidden = !st.memberOpen; pill.hidden = st.memberOpen; }
  pill.innerHTML = `<i class="hlp-dot"></i> Live question${p.status === "open" && !st.me ? " · answer now" : ""}`;
  if (!page) document.body.classList.toggle("hlp-lock", st.memberOpen);
  if (!st.memberOpen) return;
  const mine = st.me ? Number(st.me.selected) : null;
  let body;
  if (p.status === "open" && mine === null && !timeUp(p)) {
    body = timerHtml(p) + hintHtml(p) + `<div class="hlp-pick" role="radiogroup" aria-label="Choices">${p.options.map((o, i) => `<button type="button" role="radio" aria-checked="${st.picked === i}" class="hlp-pick-btn ${st.picked === i ? "is-picked" : ""}" data-pick="${i}"><b>${LETTERS[i]}</b><span>${esc(o)}</span></button>`).join("")}</div>
      <button id="hlpSubmit" class="hlp-submit" type="button" ${st.picked === null || st.busy ? "disabled" : ""}>${st.busy ? "Sending…" : "Send my answer"}</button><p id="hlpMemberStatus" class="hlp-status" role="status"></p>`;
  } else {
    let note = "";
    if (p.reveal === "answer" && p.has_correct) {
      const correct = (p.correct || []).map(Number);
      note = mine === null ? `<p class="hlp-result">You did not answer. The correct answer is ${correct.map((i) => LETTERS[i]).join(", ")}.</p>`
        : correct.includes(mine) ? `<p class="hlp-result is-good">✓ Correct! Answered in ${seconds(st.me.response_ms)}.</p>`
        : `<p class="hlp-result is-bad">✗ Not this time. The correct answer is ${correct.map((i) => LETTERS[i]).join(", ")}.</p>`;
    } else if (mine !== null) note = `<p class="hlp-result">✓ Answer received${st.me.response_ms != null ? " in " + seconds(st.me.response_ms) : ""}. ${p.reveal === "none" ? "Watch the screen for the results." : ""}</p>`;
    else if (p.status !== "open" || timeUp(p)) note = `<p class="hlp-result">${timeUp(p) ? "⏱ Time's up. " : ""}Answers are closed for this question.</p>`;
    if (p.status === "open" && mine !== null) note = timerHtml(p) + note;
    body = (p.reveal !== "none" || mine !== null ? bars(p, { mine }) : "") + note + (p.reveal === "answer" ? explainHtml(p.explanation) : "");
  }
  box.querySelector(".hlp-member-card").innerHTML = `${page ? "" : '<button class="hlp-x" type="button" data-member-close aria-label="Minimise the question">×</button>'}
    <span class="hlp-kicker">${p.status === "open" ? '<i class="hlp-dot"></i> LIVE QUESTION' : "QUESTION"} · ${cfg.sessionWord} ${p.session_number}${diffTag(p)}</span>
    <h2 id="hlpMemberTitle">${esc(p.question)}</h2>${image(p)}${body}`;
}

/* ---------- admin console ---------- */
function renderConsole() {
  const box = $("hlpConsole"), pill = $("hlpPill"), p = st.poll;
  pill.hidden = st.consoleOpen || !p;
  if (!st.consoleOpen && p) pill.innerHTML = `<i class="hlp-dot"></i> Question on screen · ${p.responders} answered`;
  box.hidden = !st.consoleOpen;
  document.body.classList.toggle("hlp-lock", st.consoleOpen);
  if (!st.consoleOpen) return;
  box.classList.toggle("is-presenter", st.presenter);
  // A plug-in (the CardioCoin Challenge) can take over both console panels.
  const takeover = !!cfg.consoleOverride?.(st.presenter);
  box.classList.toggle("is-game", takeover);
  if (takeover) { $("hlpWinner")?.remove(); return; }
  const live = $("hlpLive");
  // A question left over from another lecture does not stay on the stage: the chosen lecture
  // opens on its joining screen until a question of this lecture is sent.
  const stale = !!p && p.session_number !== st.session;
  if (!p || stale) {
    const lecture = { session: st.session, word: cfg.sessionWord, title: st.bank?.sessions?.find((x) => x.session_number === st.session)?.title || "", polls: (st.bank?.polls || []).filter((q) => q.session_number === st.session) };
    const staleNote = stale && !st.presenter ? `<p class="hlp-private hlp-stale">📱 Phones still show the last question of ${esc(cfg.sessionWord.toLowerCase())} ${p.session_number}. <button type="button" data-op="end" class="ghost">⏹ Clear it from phones</button></p>` : "";
    live.innerHTML = staleNote + (cfg.idleHtml ? cfg.idleHtml(st.presenter, lecture) : `<div class="hlp-empty"><span>🗳</span><strong>No question on screen</strong><p>Choose a prepared question or write a new one, then press <b>Send</b>. It appears on every member's screen at once.</p></div>`);
  } else {
    const listTitle = { fast: st.list && !st.list.has_correct ? "⚡ Fastest responders" : "⚡ Fastest correct answers", all: "👥 All responders", correct: "✓ All correct answers" }[p.display];
    const rows = st.list?.rows || [];
    // On the projector, right/wrong marks wait until the answer is revealed; the admin's control view always shows them.
    const showMarks = !st.presenter || p.reveal === "answer";
    const listNote = st.list && p.display === "fast" && !st.list.has_correct ? " <small>(no answer key, all responders)</small>" : "";
    const emptyText = !p.responders ? "No answers yet." : (p.display === "correct" || p.display === "fast") && st.list?.has_correct !== false ? "Nobody chose the correct answer." : "No answers yet.";
    const mark = (r) => !showMarks ? "<i></i>" : r.is_correct === true ? '<i class="hlp-mark ok" title="Correct">✓</i>' : r.is_correct === false ? '<i class="hlp-mark no" title="Wrong">✗</i>' : "<i></i>";
    const listHtml = p.display === "none" ? "" : `<section class="hlp-list"><h3>${listTitle}${listNote}</h3>${st.list?.error ? `<p class="hlp-error">${esc(st.list.error)}</p>` : rows.length ? `<ol>${rows.map((r, i) => `<li class="${!showMarks ? "" : r.is_correct === true ? "ok" : r.is_correct === false ? "no" : ""}"><b>${i + 1}</b><span>${esc(r.name)}${r.seat_number ? `<small>Seat ${String(r.seat_number).padStart(3, "0")}</small>` : ""}</span><em>${LETTERS[r.selected] || "?"}</em>${mark(r)}<time>${seconds(r.response_ms)}</time></li>`).join("")}</ol>` : `<p>${st.list ? emptyText : "Loading…"}</p>`}</section>`;
    const privateNote = st.presenter ? "" : `<p class="hlp-private">🔒 <b>Control view: only for you.</b> It shows the answer key. To share your screen or project, press <b>⛶ Presenter view</b>.</p>`;
    const running = remainingMs(p) !== null;
    const btn = (attrs, icon, label) => `<button ${attrs} title="${label}" aria-label="${label}"><i aria-hidden="true">${icon}</i><span>${label}</span></button>`;
    const timerButtons = p.status !== "open" ? "" : running
      ? btn('data-timer-op="add" class="ghost"', "+15", "Add 15 seconds") + btn('data-timer-op="stop" class="ghost"', "⏲", "Stop timer")
      : btn('data-timer-op="start" class="ghost"', "⏱", `Start ${p.time_limit || 30} s timer`);
    live.innerHTML = `${privateNote}<div class="hlp-live-head"><span class="hlp-kicker">${p.status === "open" ? '<i class="hlp-dot"></i> ANSWERS OPEN' : "ANSWERS CLOSED"} · ${cfg.sessionWord} ${p.session_number}${diffTag(p)}</span>${cfg.joinHtml ? cfg.joinHtml(st.presenter, p.session_number) : ""}${timerHtml(p)}<div class="hlp-count" aria-live="polite"><strong>${p.responders}</strong><span>responded</span></div></div>
      <h2 class="hlp-question">${esc(p.question)}</h2>${image(p)}${hostNotes(p)}<div class="hlp-live-body">${bars(p, { showKeyHint: !st.presenter })}${listHtml}</div>
      <div class="hlp-controls">
        ${p.status === "open" ? btn('data-op="close"', "⏸", "Stop answers") : btn('data-op="open" class="ghost"', "▶", "Reopen answers")}
        ${btn(`data-op="results" class="${p.reveal !== "none" ? "on" : ""}"`, "📊", "Show results %")}
        ${btn(`data-op="answer" class="${p.reveal === "answer" ? "on" : ""}" ${p.has_correct ? "" : "disabled"}`, "✅", p.has_correct ? "Show correct answer" : "No correct answer set")}
        ${p.reveal !== "none" ? btn('data-op="hide" class="ghost"', "🙈", "Hide results") : ""}
        ${btn(`data-display="fast" class="${p.display === "fast" ? "on" : ""}"`, "🏆", "Winner")}
        ${btn(`data-display="all" class="${p.display === "all" ? "on" : ""}"`, "👥", "All responders")}
        ${btn(`data-display="correct" class="${p.display === "correct" ? "on" : ""}" ${p.has_correct ? "" : "disabled"}`, "✔️", "All correct")}
        ${timerButtons}
        ${btn('data-op="end" class="danger"', "⏹", "End question")}
      </div><p id="hlpLiveStatus" class="hlp-status" role="status"></p>`;
  }
  renderWinner();
  renderBank();
}

/* ---------- winner celebration ---------- */
// Pressing 🏆 Winner shows the fastest correct answer in a pop-up on the console and the projector.
function renderWinner() {
  const p = st.poll, rows = st.list?.rows || [];
  const key = p && st.consoleOpen && p.session_number === st.session && p.display === "fast" && rows.length && !st.list.error ? p.id + ":" + rows[0].name : "";
  const old = $("hlpWinner");
  if (!key) { st.winnerKey = ""; old?.remove(); return; }
  if (key === st.winnerKey) return; // already shown (or closed by the admin)
  st.winnerKey = key;
  old?.remove();
  const w = rows[0], keyed = st.list.has_correct !== false, revealed = p.reveal === "answer";
  const colours = ["#d7ac36", "#f4d27a", "#082f57", "#1f9d5b", "#d64545", "#5b8def", "#ffffff"];
  const confetti = Array.from({ length: 70 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(2.6 + ((i * 13) % 20) / 10).toFixed(1)}s;--w:${(i * 7) % 16 / 10}s;--c:${colours[i % colours.length]};--r:${(i * 47) % 360}deg"></i>`).join("");
  const medal = ["🥈", "🥉"];
  const runners = rows.slice(1, 3).map((r, i) => `<li>${medal[i]} <b>${esc(r.name)}</b> <time>${seconds(r.response_ms)}</time></li>`).join("");
  $("hlpConsole").insertAdjacentHTML("beforeend", `<div id="hlpWinner" class="hlp-winner" role="dialog" aria-modal="true" aria-labelledby="hlpWinnerName">
    <div class="hlp-confetti" aria-hidden="true">${confetti}</div>
    <div class="hlp-winner-card">
      <button type="button" class="hlp-winner-x" data-winner-close aria-label="Close">×</button>
      <div class="hlp-winner-rays" aria-hidden="true"></div>
      <div class="hlp-trophy" aria-hidden="true">🏆</div>
      <span class="hlp-winner-kicker">${keyed ? "Fastest correct answer" : "Fastest answer"}</span>
      <h2 id="hlpWinnerName">${esc(w.name)}</h2>
      ${w.seat_number ? `<small class="hlp-winner-seat">Seat ${String(w.seat_number).padStart(3, "0")}</small>` : ""}
      <p class="hlp-winner-time">⚡ ${seconds(w.response_ms)}${keyed && revealed ? ` · answer ${LETTERS[w.selected] || "?"}` : ""}</p>
      ${runners ? `<ol class="hlp-winner-runners">${runners}</ol>` : ""}
      <button type="button" class="hlp-winner-ok" data-winner-close>Continue</button>
    </div></div>`);
}

function renderBank() {
  const host = $("hlpBank"), b = st.bank;
  if (!b) { host.innerHTML = `<p class="hlp-status">Loading questions…</p>`; return; }
  if (b.error) { host.innerHTML = `<p class="hlp-error">${esc(b.error)}</p><button data-reload-bank type="button">Try again</button>`; return; }
  const sel = $("hlpSession");
  const word = cfg.sessionWord.charAt(0) + cfg.sessionWord.slice(1).toLowerCase();
  const opts = b.sessions.map((s) => `<option value="${s.session_number}">${s.title && !s.title.startsWith(word) ? `${word} ${s.session_number} · ${esc(s.title)}` : esc(s.title || word + " " + s.session_number)}</option>`).join("");
  if (sel.dataset.opts !== opts) { sel.innerHTML = opts; sel.dataset.opts = opts; }
  sel.value = String(st.session);
  const polls = b.polls.filter((q) => q.session_number === st.session);
  const form = st.editing ? editorHtml(st.editing) : `<button id="hlpNew" class="hlp-new" type="button">+ New question for ${word} ${st.session}</button>`;
  const listHtml = `${polls.length ? polls.map((q, i) => {
    const used = q.responders > 0, pct = q.correct.length && q.responders ? Math.round((q.correct_count * 100) / q.responders) : null;
    const chip = q.is_current ? '<span class="chip live">On screen</span>' : used ? `<span class="chip">${q.responders} answered${pct !== null ? " · " + pct + "% correct" : ""}</span>` : '<span class="chip ready">Ready</span>';
    return `<article class="hlp-q ${q.is_current ? "is-current" : ""}"><div><small>Q${i + 1} · ${q.options.length} choices${q.correct.length ? " · key " + LETTERS[q.correct[0]] : " · opinion"}${q.image_url ? " · 🖼" : ""}${q.difficulty ? " · " + DIFF[q.difficulty] : ""}${q.hint ? " · 💡" : ""}${q.explanation ? " · 📖" : ""}${q.time_limit_s ? " · ⏱ " + clock(q.time_limit_s * 1000) + (q.time_limit_s < 60 ? " s" : "") : ""}</small><strong>${esc(q.question)}</strong>${chip}</div>
      <div class="hlp-q-actions">${q.is_current ? "" : `<button data-send="${q.id}" class="primary">${used ? "Send again" : "Send ▶"}</button>`}${used && !q.is_current ? `<button data-show="${q.id}">Show result</button>` : ""}<button data-edit="${q.id}">Edit</button>${used || q.is_current ? "" : `<button data-delete="${q.id}" class="danger">Delete</button>`}</div></article>`;
  }).join("") : `<p class="hlp-status">No questions prepared for this ${word.toLowerCase()} yet.</p>`}`;
  // While a question is being written, live updates refresh only the list, never the half-typed form.
  const editKey = st.editing ? (st.editing.id || "new") + "|" + st.session + "|" + (st.editing.image_url || "") : "";
  const form0 = $("hlpForm");
  if (editKey && form0 && form0.dataset.editKey === editKey && $("hlpBankList")) { $("hlpBankList").innerHTML = listHtml; return; }
  host.innerHTML = `${form}<div id="hlpBankList" class="hlp-bank-list">${listHtml}</div><p id="hlpBankStatus" class="hlp-status" role="status"></p>`;
  if (editKey && $("hlpForm")) $("hlpForm").dataset.editKey = editKey;
}

function editorHtml(q) {
  const options = q.options?.length ? q.options : ["", "", "", ""];
  const key = q.correct?.length ? Number(q.correct[0]) : -1;
  return `<form id="hlpForm" class="hlp-form"><h3>${q.id ? "Edit question" : "New question · " + cfg.sessionWord.charAt(0) + cfg.sessionWord.slice(1).toLowerCase() + " " + st.session}</h3>
    <label>Question<textarea id="hlpQ" rows="3" maxlength="600" required placeholder="Type, or paste a whole question: first line the question, then one choice per line. Mark the correct one with * or add a line like Answer: B">${esc(q.question || "")}</textarea></label>
    <div class="hlp-img-row"><label class="hlp-upload">📷 ${q.image_url ? "Change image" : "Add image"}<input id="hlpImg" type="file" accept="image/jpeg,image/png,image/webp" hidden></label>${q.image_url ? `<img src="${esc(q.image_url)}" alt=""><button type="button" id="hlpImgRemove" class="ghost">Remove image</button>` : ""}<span id="hlpImgStatus" class="hlp-status"></span></div>
    <div class="hlp-timer-row"><label>⏱ Timer <input id="hlpTime" type="number" inputmode="numeric" min="5" max="3600" step="5" value="${q.time_limit_s || ""}" placeholder="none"> seconds</label><span>${[0, 15, 30, 60, 90].map((n) => `<button type="button" class="ghost" data-time="${n}">${n ? n + " s" : "No timer"}</button>`).join("")}</span></div>
    <fieldset><legend>Choices · tick the correct one</legend><div id="hlpOpts">${options.map((o, i) => optionRow(o, i, key === i)).join("")}</div>
      <button type="button" id="hlpAddOpt" class="ghost" ${options.length >= 6 ? "hidden" : ""}>+ Add choice</button>
      <label class="hlp-noKey"><input type="radio" name="hlpKey" value="-1" ${key < 0 ? "checked" : ""}> No correct answer (opinion question)</label></fieldset>
    <div class="hlp-extra"><label>Difficulty <select id="hlpDiff"><option value="">Not set</option>${Object.entries(DIFF).map(([k, v]) => `<option value="${k}" ${q.difficulty === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>💡 Hint <small>(members can open it while answering)</small><input id="hlpHint" type="text" maxlength="300" value="${esc(q.hint || "")}" placeholder="Optional"></label>
      <label>📖 Explanation <small>(shown when you reveal the answer)</small><textarea id="hlpExplain" rows="3" maxlength="2000" placeholder="Optional">${esc(q.explanation || "")}</textarea></label></div>
    <div class="hlp-form-actions"><button type="submit" class="primary" data-and-send="1">Save &amp; send now ▶</button><button type="submit">Save</button><button type="button" id="hlpCancel" class="ghost">Cancel</button></div>
    <p id="hlpFormStatus" class="hlp-status" role="status"></p></form>`;
}
const optionRow = (value, i, checked) => `<div class="hlp-opt"><label class="hlp-key" title="Correct answer"><input type="radio" name="hlpKey" value="${i}" ${checked ? "checked" : ""}><b>${LETTERS[i]}</b></label><input type="text" maxlength="200" value="${esc(value)}" placeholder="Choice ${LETTERS[i]}" aria-label="Choice ${LETTERS[i]}"><button type="button" class="hlp-opt-x" data-remove-opt aria-label="Remove choice ${LETTERS[i]}">×</button></div>`;

/* Smart paste: turn pasted lines into a question, its choices and the correct answer.
   First line(s) = question; then one choice per line ("A) …", "b. …", "1- …", "• …" or plain lines).
   Correct answer: a choice marked with * ✓ ✔ ✅ or "(correct)", or a line such as "Answer: B". */
const CORRECT_MARK = /(^\s*[*✓✔✅]\s*|\s*[*✓✔✅]\s*$|\s*[([]\s*(correct|right|true|key)\s*[)\]]\s*$)/i;
export function parsePastedQuestion(text, { withQuestion = true } = {}) {
  let lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  let key = -1;
  const answerRe = /^(?:correct\s+answer|answer|ans|key|correct)\s*(?:is)?\s*[:=\-–]?\s*\(?([A-Fa-f]|[1-6])\)?(?:[\s.)].*)?$/i;
  lines = lines.filter((l) => {
    const m = l.match(answerRe);
    if (!m) return true;
    key = /\d/.test(m[1]) ? Number(m[1]) - 1 : m[1].toUpperCase().charCodeAt(0) - 65;
    return false;
  });
  const choiceRe = /^(?:\(?([A-Fa-f])[).:\-–]\s*|\(?([1-6])[).:\-–]\s*|[-•▪●◦–]\s+)(.+)$/;
  const isChoice = (l) => choiceRe.test(l.replace(CORRECT_MARK, "").trim()) || choiceRe.test(l);
  let questionLines = [], choiceLines = lines;
  if (withQuestion) {
    const first = lines.findIndex((l, i) => i > 0 && isChoice(l));
    const cut = first > 0 ? first : 1;
    questionLines = lines.slice(0, cut);
    choiceLines = lines.slice(cut);
  }
  // "* text" on every choice line is a bullet list, not a correct-answer mark.
  if (choiceLines.length > 1 && choiceLines.every((l) => /^\*\s/.test(l))) choiceLines = choiceLines.map((l) => l.replace(/^\*\s+/, ""));
  const options = [];
  choiceLines.forEach((raw) => {
    let l = raw, marked = false;
    if (CORRECT_MARK.test(l)) { marked = true; l = l.replace(CORRECT_MARK, "").trim(); }
    const m = l.match(choiceRe);
    if (m) l = m[3].trim();
    if (CORRECT_MARK.test(l)) { marked = true; l = l.replace(CORRECT_MARK, "").trim(); }
    if (!l) return;
    if (marked && key < 0) key = options.length;
    options.push(l.slice(0, 200));
  });
  const question = questionLines.join(" ").replace(/^(?:q(?:uestion)?\s*\d*\s*[:.)\-–]|\d+\s*[.)\-–])\s*/i, "").trim().slice(0, 600);
  const extra = Math.max(0, options.length - 6);
  const kept = options.slice(0, 6);
  return { question, options: kept, key: key >= 0 && key < kept.length ? key : -1, dropped: extra };
}
function fillFromPaste(parsed, startRow = 0) {
  if (parsed.question !== undefined && parsed.question !== null && startRow < 0) $("hlpQ").value = parsed.question;
  const current = [...document.querySelectorAll("#hlpOpts .hlp-opt input[type=text]")].map((x) => x.value);
  const from = Math.max(0, startRow);
  const merged = current.slice(0, from).concat(parsed.options).slice(0, 6);
  while (merged.length < 2) merged.push("");
  const key = parsed.key >= 0 ? from + parsed.key : -1;
  $("hlpOpts").innerHTML = merged.map((o, i) => optionRow(o, i, key === i)).join("");
  if (key < 0) document.querySelectorAll('input[name="hlpKey"]').forEach((r) => { r.checked = false; });
  renumberOptions();
  const status = $("hlpFormStatus");
  if (status) status.textContent = `Pasted ${startRow < 0 ? "the question and " : ""}${parsed.options.length} choice${parsed.options.length === 1 ? "" : "s"}${parsed.key >= 0 ? `, correct answer ${LETTERS[key]}` : " · tick the correct answer (or choose opinion question)"}${parsed.dropped ? ` · ${parsed.dropped} extra line(s) skipped (6 choices max)` : ""}. Check, then save.`;
}

function collectForm() {
  const rows = [...document.querySelectorAll("#hlpOpts .hlp-opt")];
  const options = [], map = {};
  rows.forEach((row, i) => { const v = row.querySelector('input[type="text"]').value.trim(); if (v) { map[i] = options.length; options.push(v); } });
  const keyRaw = Number(document.querySelector('input[name="hlpKey"]:checked')?.value ?? -1);
  const time = Math.round(Number($("hlpTime")?.value || 0));
  return { question: $("hlpQ").value.trim(), time_limit: time > 0 ? time : 0, options,
    difficulty: $("hlpDiff")?.value || "", hint: ($("hlpHint")?.value || "").trim(), explanation: ($("hlpExplain")?.value || "").trim(), correct: keyRaw >= 0 && map[keyRaw] !== undefined ? [map[keyRaw]] : [], keyLost: keyRaw >= 0 && map[keyRaw] === undefined };
}
function renumberOptions() {
  document.querySelectorAll("#hlpOpts .hlp-opt").forEach((row, i) => {
    row.querySelector("b").textContent = LETTERS[i];
    row.querySelector('input[type="radio"]').value = i;
    row.querySelector('input[type="text"]').placeholder = "Choice " + LETTERS[i];
  });
  const n = document.querySelectorAll("#hlpOpts .hlp-opt").length;
  $("hlpAddOpt").hidden = n >= 6;
}

async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.86));
    return blob && blob.type === "image/webp" && blob.size < file.size ? blob : file;
  } catch { return file; }
}
async function uploadImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPG, PNG or WebP image.");
  const blob = await shrinkImage(file);
  if (blob.size > 5 * 1024 * 1024) throw new Error("The image is larger than 5 MB even after resizing.");
  const token = await cfg.mediaToken();
  let r;
  try { r = await fetch(API + "/learning/media?scope=hall-poll", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": blob.type }, body: blob }); }
  catch { throw new Error("Could not reach ACL media storage. Check your connection."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) throw new Error(j.message || "The image could not be uploaded.");
  return j.url;
}

function render() {
  if (!$("hlpPill")) return;
  if (st.admin) renderConsole(); else renderMember();
}

/* ---------- events ---------- */
function bindEvents() {
  $("hlpPill").addEventListener("click", () => { if (st.admin) openConsole(); else { st.memberOpen = true; render(); } });
  (cfg.mode === "page" ? cfg.memberHost : $("hlpMember")).addEventListener("click", async (e) => {
    if (e.target === e.currentTarget || e.target.closest("[data-member-close]")) { st.memberOpen = false; render(); return; }
    const pick = e.target.closest("[data-pick]");
    if (pick) { st.picked = Number(pick.dataset.pick); render(); return; }
    if (e.target.closest("#hlpSubmit") && st.picked !== null && st.poll) {
      st.busy = true; render();
      const pollId = st.poll.id;
      try {
        const r = await api("POST", { action: "answer", poll_id: pollId, selected: st.picked });
        st.me = r.me;
        localStorage.setItem(mineKey(pollId), JSON.stringify(r.me));
        st.busy = false; render();
      } catch (err) {
        st.busy = false; render();
        if ($("hlpMemberStatus")) $("hlpMemberStatus").textContent = err.message;
        if (err.code === "question_not_live" || err.code === "answers_closed") void refresh();
      }
    }
  });
  $("hlpConsoleClose").addEventListener("click", closeConsole);
  $("hlpPresenter").addEventListener("click", () => { st.presenter = !st.presenter; $("hlpPresenter").textContent = st.presenter ? "✎ Control view" : "⛶ Presenter view"; render(); });
  $("hlpFullscreen").addEventListener("click", () => { const el = $("hlpConsole"); if (document.fullscreenElement) document.exitFullscreen?.(); else el.requestFullscreen?.().catch(() => {}); });
  $("hlpSession").addEventListener("change", (e) => { st.session = Number(e.target.value); st.editing = null; localStorage.setItem("acl-live-session:" + cfg.key, st.session); cfg.onSession?.(st.session); render(); });
  $("hlpConsole").addEventListener("click", async (e) => {
    if (e.target.id === "hlpWinner" || e.target.closest("[data-winner-close]")) { $("hlpWinner")?.remove(); return; }
    const t = e.target.closest("button");
    if (!t) return;
    const p = st.poll;
    const liveStatus = (msg) => { if ($("hlpLiveStatus")) $("hlpLiveStatus").textContent = msg; };
    const bankStatus = (msg) => { if ($("hlpBankStatus")) $("hlpBankStatus").textContent = msg; };
    try {
      if (t.dataset.op && p) {
        t.disabled = true;
        if (t.dataset.op === "end" && !await askConfirm("It is removed from every screen. Its answers stay saved.", { title: "End this question?", icon: "⏹", ok: "End question" })) { t.disabled = false; return; }
        if (t.dataset.op === "hide") await api("POST", { action: "control", id: p.id, op: "hide" });
        else await api("POST", { action: "control", id: p.id, op: t.dataset.op });
      } else if (t.dataset.timerOp && p) {
        t.disabled = true;
        const op = t.dataset.timerOp;
        await api("POST", { action: "control", id: p.id, op: "timer", seconds: op === "stop" ? 0 : op === "add" ? 15 : p.time_limit || 30, add: op === "add" });
      } else if (t.dataset.time !== undefined) {
        $("hlpTime").value = Number(t.dataset.time) || "";
      } else if (t.dataset.display && p) {
        t.disabled = true;
        await api("POST", { action: "control", id: p.id, op: "display", display: p.display === t.dataset.display ? "none" : t.dataset.display });
      } else if (t.dataset.send || t.dataset.show) {
        t.disabled = true;
        const id = t.dataset.send || t.dataset.show;
        if (p && p.id !== id && p.status === "open" && !await askConfirm("Another question is still taking answers.", { title: "Replace it on screen?", icon: "🔁", ok: "Replace" })) { t.disabled = false; return; }
        await api("POST", { action: "send", id, reopen: !!t.dataset.send });
        await loadBank();
      } else if (t.dataset.edit) {
        const q = st.bank.polls.find((x) => x.id === t.dataset.edit);
        st.editing = { ...q, options: [...q.options], correct: [...q.correct] };
        render(); $("hlpQ")?.focus();
      } else if (t.dataset.delete) {
        if (!await askConfirm("It has not been used yet and will be removed.", { title: "Delete this question?", icon: "🗑", ok: "Delete", danger: true })) return;
        await api("POST", { action: "delete", id: t.dataset.delete });
        await loadBank();
      } else if (t.id === "hlpNew") {
        st.editing = { question: "", options: ["", "", "", ""], correct: [], image_url: null };
        render(); $("hlpQ")?.focus();
      } else if (t.id === "hlpCancel") { st.editing = null; render(); }
      else if (t.id === "hlpAddOpt") {
        const box = $("hlpOpts");
        if (box.children.length < 6) { box.insertAdjacentHTML("beforeend", optionRow("", box.children.length, false)); renumberOptions(); }
      } else if (t.dataset.removeOpt !== undefined) {
        if ($("hlpOpts").children.length <= 2) return;
        t.closest(".hlp-opt").remove(); renumberOptions();
      } else if (t.id === "hlpImgRemove") { st.editing = { ...st.editing, ...collectFormSafe(), image_url: null }; render(); }
      else if (t.dataset.reloadBank !== undefined) { st.bank = null; render(); await loadBank(); }
    } catch (err) {
      t.disabled = false;
      if (t.dataset.op || t.dataset.display || t.dataset.timerOp) liveStatus(err.message); else bankStatus(err.message);
    }
  });
  // Smart paste into the question box (whole question) or a choice box (several choices).
  $("hlpConsole").addEventListener("paste", (e) => {
    const target = e.target;
    const inQuestion = target.id === "hlpQ";
    const optRow = target.closest?.("#hlpOpts .hlp-opt");
    if (!inQuestion && !optRow) return;
    const text = e.clipboardData?.getData("text/plain") || "";
    const lineCount = text.split(/\r?\n/).filter((l) => l.trim()).length;
    if (lineCount < 2) return; // one line: normal paste
    const parsed = parsePastedQuestion(text, { withQuestion: inQuestion });
    if (inQuestion && parsed.options.length < 2) return; // not a question with choices: normal paste
    e.preventDefault();
    if (inQuestion) fillFromPaste(parsed, -1);
    else fillFromPaste(parsed, [...$("hlpOpts").children].indexOf(optRow));
  });
  $("hlpConsole").addEventListener("change", async (e) => {
    if (e.target.id !== "hlpImg" || !e.target.files[0]) return;
    const status = $("hlpImgStatus");
    status.textContent = "Uploading…";
    try {
      const url = await uploadImage(e.target.files[0]);
      st.editing = { ...st.editing, ...collectFormSafe(), image_url: url };
      render();
    } catch (err) { status.textContent = err.message; }
  });
  $("hlpConsole").addEventListener("submit", async (e) => {
    e.preventDefault();
    const andSend = !!e.submitter?.dataset.andSend;
    const f = collectForm(), status = $("hlpFormStatus");
    if (!f.question) { status.textContent = "Write the question first."; return; }
    if (f.options.length < 2) { status.textContent = "Give at least two choices."; return; }
    if (f.keyLost) { status.textContent = "The choice you ticked as correct is empty."; return; }
    if (f.time_limit && (f.time_limit < 5 || f.time_limit > 3600)) { status.textContent = "Set the timer between 5 and 3600 seconds, or choose No timer."; return; }
    if (andSend && st.poll && st.poll.id !== st.editing.id && st.poll.status === "open" && !await askConfirm("Another question is still taking answers.", { title: "Replace it on screen?", icon: "🔁", ok: "Replace" })) return;
    status.textContent = "Saving…";
    [...e.target.querySelectorAll("button")].forEach((b) => (b.disabled = true));
    try {
      const r = await api("POST", { action: "save", id: st.editing.id || undefined, session_number: st.editing.id ? st.editing.session_number : st.session, question: f.question, options: f.options, correct: f.correct, image_url: st.editing.image_url || null, time_limit: f.time_limit, difficulty: f.difficulty, hint: f.hint, explanation: f.explanation });
      if (andSend) await api("POST", { action: "send", id: r.id, reopen: true });
      st.editing = null;
      await loadBank();
    } catch (err) {
      status.textContent = err.message;
      [...e.target.querySelectorAll("button")].forEach((b) => (b.disabled = false));
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("hlpWinner")) { e.stopImmediatePropagation(); $("hlpWinner").remove(); return; }
    if (st.consoleOpen && !document.fullscreenElement) { e.stopImmediatePropagation(); closeConsole(); }
    else if (!st.admin && st.memberOpen) { e.stopImmediatePropagation(); st.memberOpen = false; render(); }
  }, true);
}
function collectFormSafe() {
  try { const f = collectForm(); return { question: f.question, time_limit_s: f.time_limit || null, options: [...document.querySelectorAll("#hlpOpts input[type=text]")].map((x) => x.value), correct: f.correct, difficulty: f.difficulty, hint: f.hint, explanation: f.explanation }; } catch { return {}; }
}
function openConsole() { st.consoleOpen = true; render(); void loadBank(); }
function closeConsole() { st.consoleOpen = false; if (document.fullscreenElement) document.exitFullscreen?.(); render(); cfg.onConsoleClose?.(); }

/* ---------- mount ---------- */
function mount() {
  document.body.insertAdjacentHTML("beforeend", `
    <button id="hlpPill" class="hlp-pill" type="button" hidden></button>
    <div id="hlpMember" class="hlp-member" hidden role="dialog" aria-modal="true" aria-labelledby="hlpMemberTitle"><section class="hlp-member-card"></section></div>
    <div id="hlpConsole" class="hlp-console" hidden role="dialog" aria-modal="true" aria-label="Live questions">
      <header class="hlp-console-head"><strong id="hlpConsoleTitle">🗳 Live questions</strong>
        <select id="hlpSession" aria-label="Session"></select>
        ${cfg.headerLinks || ""}
        <span class="hlp-spacer"></span>
        <button id="hlpPresenter" type="button">⛶ Presenter view</button>
        <button id="hlpFullscreen" type="button" title="Full screen">⤢</button>
        <button id="hlpConsoleClose" type="button" aria-label="Close live questions">×</button></header>
      <div class="hlp-console-body"><section id="hlpLive" class="hlp-live"></section><aside id="hlpBank" class="hlp-bank"></aside></div>
    </div>`);
  bindEvents();
}
export async function startLive(config) {
  cfg = { mode: "overlay", sessionWord: "SESSION", ...config };
  const r = await api("GET");
  liveReady = true;
  mount();
  st.admin = !!r.admin;
  if (st.admin) { st.key = Array.isArray(r.key) ? r.key : []; cfg.mountAdminEntry?.(openConsole); }
  await onLiveState(r.poll, r.me);
  void connect();
  return { openConsole, refresh, isLive: () => wsOpen, isPresenter: () => st.presenter, setTitle: (t) => { if ($("hlpConsoleTitle")) $("hlpConsoleTitle").textContent = t; }, render };
}
