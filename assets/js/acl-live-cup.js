// Cardio Rescue Cup: the phone tab (register, play, follow) and the host's big screen (draw, pots, live race, bracket).
// Everything that decides a result lives in the Worker (worker/src/live-cup.js); this page only shows it.
import { askConfirm as baseConfirm, showNotice as baseNotice, askText as baseText } from "./acl-dialog.js?v=20261225b";
const askConfirm = (t, o = {}) => baseConfirm(t, o), showNotice = (t, o = {}) => baseNotice(t, o), askText = (t, o = {}) => baseText(t, o);

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const POTS = ["", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Intern 1", "Intern 2"];
const LONG = ["", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Intern · year 1", "Intern · year 2"];
const STAGES = { q: "Qualifying", p: "Play-off", r32: "Round of 32", r16: "Round of 16", r8: "Quarter-finals", r4: "Semi-finals", r2: "Final" };
const ROUNDS = ["r32", "r16", "r8", "r4", "r2"];
const LETTERS = "ABCDEF";
const DECIDED = { time: "won on time", walkover: "opponent absent", seed: "higher qualifying rank", bye: "goes through", host: "host's decision" };
const secs = (v) => (v / 1000).toFixed(1) + " s";
const clock = (v) => { const s = Math.max(0, Math.ceil(v / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const ord = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const chip = (pot) => `<i class="cup-chip pot-${pot}">${POTS[pot] || ""}</i>`;
const nameOk = (v) => v.trim().split(/\s+/).filter((w) => (w.match(/\p{L}/gu) || []).length >= 2).length >= 3;

function yearTable(years) {
  if (!years?.length) return "";
  const max = Math.max(1, ...years.map((y) => y.points));
  return `<ol class="cup-years">${years.map((y, i) => `<li><b>${i + 1}</b>${chip(y.pot)}<span class="cup-bar"><span class="pot-${y.pot}" style="width:${Math.max(3, (100 * y.points) / max)}%"></span></span><strong>${y.points}</strong><small>${y.average}% + ${plural(y.wins, "win")}</small></li>`).join("")}</ol>`;
}
const firstOf = (n) => String(n || "").trim().split(/\s+/)[0] || "";
const shortName = (n) => { const w = String(n || "").trim().split(/\s+/); return w.length > 2 ? w[0] + " " + w[w.length - 1] : w.join(" "); };
// A scoreboard card: colour flag of the year, name, score; "FULL TIME" once the round is closed.
function matchCard(m, meId = "", small = false) {
  const side = (s) => !s ? `<div class="cup-side is-bye"><span>Goes through</span></div>`
    : `<div class="cup-side pot-${s.pot} ${m.winner === s.id ? "is-win" : m.winner ? "is-out" : ""} ${s.id === meId ? "is-me" : ""}">${chip(s.pot)}<span dir="auto" title="${esc(s.name)}">${esc(small ? shortName(s.name) : s.name)}</span>${s.pos !== undefined && !m.winner ? `<em>${s.done ? "✓" : "Q" + (s.pos + 1)}</em>` : ""}${s.score !== undefined ? `<b>${s.score}</b>` : ""}</div>`;
  const note = m.winner ? (m.decided === "bye" ? "" : "FULL TIME" + (DECIDED[m.decided] ? " · " + DECIDED[m.decided] : "")) : "";
  return `<article class="cup-match ${m.winner ? "is-done" : ""}" data-match="${m.id}">${side(m.a)}${side(m.b)}${note ? `<small>${note}</small>` : ""}</article>`;
}
// The bracket: both wings run to the trophy in the middle. Rounds are drawn one at a time, so the tree is
// built backwards from the latest round through each player's previous win.
function bracketTree(c) {
  if (!c.round) return "";
  const before = (id, stage) => { for (let k = ROUNDS.indexOf(stage) - 1; k >= 0; k--) { const m = c.matches.find((x) => x.stage === ROUNDS[k] && x.winner === id); if (m) return m; } return null; };
  const node = (m) => { const kids = [m.a, m.b].map((s) => s && before(s.id, m.stage)).filter(Boolean); return `<div class="cup-node">${kids.length ? `<div class="cup-kids">${kids.map(node).join("")}</div>` : ""}${matchCard(m, "", true)}</div>`; };
  const now = c.matches.filter((m) => m.stage === c.round), final = c.round === "r2" ? now[0] : null;
  const wings = final ? [final.a, final.b].map((s) => [s && before(s.id, "r2")].filter(Boolean)) : [now.slice(0, Math.ceil(now.length / 2)), now.slice(Math.ceil(now.length / 2))];
  return `<div class="cup-tree"><div class="cup-wing">${wings[0].map(node).join("")}</div><div class="cup-centre"><span aria-hidden="true">🏆</span><h3>${final ? "Final" : "Road to the final"}</h3>${final ? matchCard(final) : ""}</div><div class="cup-wing is-right">${wings[1].map(node).join("")}</div></div>`;
}

/* ================= phone ================= */
export function createCupGuest({ api, host, onChange }) {
  const st = { cup: null, loaded: false, err: "", busy: false, picked: null, qKey: "", form: { name: "", pot: 0, code: "" }, mode: "" };
  let offset = 0, timer = null, lateTry = 0, asked = 0;
  const now = () => Date.now() + offset;

  const ready = () => !!st.cup;
  const play = () => st.cup?.play || null;
  const inQuestion = () => !!(play()?.started && !play()?.done);
  // Something waiting for this player: a round to start.
  const pending = () => !!(play() && !play().started);

  function take(data) {
    if (data.now) offset = data.now - Date.now();
    if (data.cup !== undefined) st.cup = data.cup;
    if (data.play && st.cup) st.cup.play = data.play;
    st.loaded = true;
  }
  async function load() {
    asked = Date.now();
    try { take(await api("GET", null, "&cup=1")); if (!st.busy) st.err = ""; }
    catch (e) { if (!st.loaded) st.err = e.message; }
    paint(); onChange?.();
  }
  async function send(body) {
    if (st.busy) return false;
    st.busy = true; st.err = ""; paint();
    try { take(await api("POST", body)); return true; }
    catch (e) { st.err = e.message; if (["closed", "not_yours"].includes(e.code)) setTimeout(load, 300); return false; }
    finally { st.busy = false; st.picked = null; paint(); onChange?.(); }
  }

  const crest = (sub) => `<header class="cup-hero"><i class="cup-band" aria-hidden="true"></i><small>CARDIO RESCUE</small><h2>CUP <b>26</b></h2><p>${sub}</p></header>`;
  const potPick = () => `<fieldset><legend>Your year</legend><div class="cup-pick">${[1, 2, 3, 4, 5, 6, 7].map((p) => `<button type="button" class="pot-${p}" data-pot="${p}" aria-pressed="${st.form.pot === p}">${LONG[p]}</button>`).join("")}</div></fieldset>`;
  function registerHtml() {
    const c = st.cup, f = st.form;
    if (!c.reg_open) return `${crest(c.stage === "registration" ? "Registration is closed right now." : "Registration is closed. Follow the Cup here!")}${c.stage === "registration" ? `<section class="cup-card"><p>Already registered? Keep your player code. The entry opens here on cup day.</p></section>` : ""}${follow()}`;
    return `${crest("Play for yourself <b>and</b> for your year")}<section class="cup-card"><h3>Register</h3>
      <form id="cupForm"><label for="cupName">Your full name <small>at least 3 names</small></label>
        <input id="cupName" dir="auto" autocomplete="name" maxlength="80" value="${esc(f.name)}" placeholder="First  Middle  Last" required>${potPick()}
        <button type="submit" class="cup-go" ${st.busy ? "disabled" : ""}>${st.busy ? "Registering…" : "Join the Cup"}</button>${err()}</form>
      ${c.entry_open ? `<button type="button" class="cup-link" data-cup="to-enter">I already have a code: enter the Cup</button>` : `<p class="cup-small">Already registered? Keep your player code for cup day.</p>`}</section>${countsHtml()}`;
  }
  // Cup day: first name + year + code open the competition.
  function entryHtml() {
    const c = st.cup, f = st.form;
    return `${crest("Cup day! Enter to compete")}<section class="cup-card"><h3>Enter the competition</h3>
      <form id="cupEnter"><label for="cupFirst">Your first name</label><input id="cupFirst" dir="auto" autocomplete="given-name" maxlength="40" value="${esc(f.name)}" required>${potPick()}
        <label for="cupCode">Your player code <small>2 letters + 2 numbers</small></label><input id="cupCode" class="cup-codein" maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="AB23" value="${esc(f.code)}" required>
        <button type="submit" class="cup-go" ${st.busy ? "disabled" : ""}>${st.busy ? "Checking…" : "Enter the Cup"}</button>${err()}</form>
      ${c.reg_open && !c.me ? `<button type="button" class="cup-link" data-cup="to-register">Not registered yet? Register</button>` : `<p class="cup-small">Lost your code? Ask the organisers.</p>`}</section>${follow()}`;
  }
  function ticketHtml() {
    const me = st.cup.me;
    return `${crest("You're in!")}<section class="cup-ticket pot-${me.pot}"><div><small>PLAYER</small><h3 dir="auto">${esc(me.name)}</h3><span>${LONG[me.pot]}</span></div><div class="cup-stub"><small>PLAYER CODE</small><strong>${esc(me.code)}</strong></div></section>
      <section class="cup-card cup-steps"><h3>📸 Take a screenshot now</h3><p>On cup day open this same link and enter:</p><ol><li>your first name <b dir="auto">${esc(firstOf(me.name))}</b></li><li>your year <b>${LONG[me.pot]}</b></li><li>your code <b>${esc(me.code)}</b></li></ol></section>${countsHtml()}`;
  }
  const err = () => (st.err ? `<p class="cup-err" role="alert">${esc(st.err)}</p>` : "");
  const countsHtml = () => `<section class="cup-card"><h3>👥 ${plural(st.cup.total, "player")} registered</h3><ul class="cup-counts">${st.cup.pots.map((p) => `<li class="pot-${p.pot}"><b>${p.players}</b><span>${POTS[p.pot]}</span></li>`).join("")}</ul></section>`;

  function statusHtml() {
    const c = st.cup, me = c.me, p = play();
    const seat = `<header class="cup-me pot-${me.pot}"><i class="cup-band" aria-hidden="true"></i><span>${LONG[me.pot]}</span><h2 dir="auto">${esc(me.name)}</h2><small>✓ Entered · code <b>${esc(me.code)}</b> also works on another phone</small></header>`;
    let box;
    const last = c.round && c.matches.filter((m) => m.stage === c.round).find((m) => m.a.id === me.id || m.b?.id === me.id);
    if (p && !p.started) {
      const foe = last && ROUNDS.includes(p.heat.stage) ? (last.a.id === me.id ? last.b : last.a) : null;
      box = `<div class="cup-call"><span class="cup-live">● NOW</span><h3>${STAGES[p.heat.stage]}${p.heat.stage === "q" ? " · " + POTS[p.heat.pot] : ""}</h3>${foe ? `<p>You play <b dir="auto">${esc(foe.name)}</b> ${chip(foe.pot)}</p>` : ""}
        <p>${plural(p.heat.count, "question")} · ${p.heat.seconds} s each · one try. Most correct wins, then the fastest.</p>
        <button type="button" class="cup-go" data-cup="start" ${st.busy ? "disabled" : ""}>▶ Start</button><small>Closes in <b data-until="${p.heat.closes_at}">${clock(p.heat.closes_at - now())}</b></small>${err()}</div>`;
    } else if (p?.done) box = `<div class="cup-call"><h3>✓ Answers sent</h3><p>Results appear when everyone has finished. Look at the big screen!</p></div>`;
    else if (c.champion) box = `<div class="cup-call is-gold"><h3>👑 ${esc(c.champion.name)}</h3><p>Cardio Rescue Cup champion · ${POTS[c.champion.pot]}</p></div>`;
    else if (last?.winner) box = last.winner === me.id ? `<div class="cup-call is-gold"><h3>🎉 You're through!</h3><p>${STAGES[last.stage]} won. Wait for the next draw.</p></div>` : `<div class="cup-call"><h3>Your run ends in the ${STAGES[last.stage].toLowerCase().replace(/s$/, "")}</h3><p>Your points still count for ${POTS[me.pot]}. Cheer for your year!</p></div>`;
    else if (last) { const foe = last.a.id === me.id ? last.b : last.a; box = `<div class="cup-call"><h3>${STAGES[last.stage]}</h3><p>You play <b dir="auto">${esc(foe?.name)}</b> ${foe ? chip(foe.pot) : ""}</p><p>Keep this page open: the match opens here.</p></div>`; }
    else if (c.round) box = `<div class="cup-call"><h3>Thank you for playing!</h3><p>The knockout is on. Cheer for ${POTS[me.pot]}!</p></div>`;
    else if (me.playoff_in) box = `<div class="cup-call is-gold"><h3>🎉 Through from the play-off!</h3><p>${ord(me.playoff_place)} in the play-off. Wait for the draw.</p></div>`;
    else if (me.playoff_place) box = `<div class="cup-call"><h3>${ord(me.playoff_place)} in the play-off</h3><p>The first ${c.seats} went through. Cheer for your year!</p></div>`;
    else if (me.direct) box = `<div class="cup-call is-gold"><h3>🎉 Qualified!</h3><p>${ord(me.place)} in ${POTS[me.pot]}: straight to the knockout.</p></div>`;
    else if (me.playoff) box = `<div class="cup-call"><h3>${me.place ? `${ord(me.place)} in ${POTS[me.pot]}` : "One more chance"}</h3><p>You are in the <b>play-off</b> for the last ${plural(c.seats, "seat")}. Keep this page open.</p></div>`;
    else if (me.place) box = `<div class="cup-call"><h3>${ord(me.place)} in ${POTS[me.pot]}</h3><p>Waiting for the other pots to finish.</p></div>`;
    else if (c.stage === "registration") box = `<div class="cup-call is-gold"><h3>✓ You have entered!</h3><p>Next: the draw on the big screen, then ${plural(c.settings.q.n, "question")} for your year.</p></div>`;
    else box = `<div class="cup-call"><h3>You are in the ${POTS[me.pot]} pot</h3><p>Top ${c.direct_per_pot} go straight to the knockout. Keep this page open: your questions open here.</p></div>`;
    const rank = c.pot_rank?.length ? `<section class="cup-card"><h3>${chip(me.pot)} Qualifying ranking</h3><ol class="cup-rank">${c.pot_rank.map((r, i) => `<li class="${i < c.direct_per_pot ? "is-in" : ""} ${r.id === me.id ? "is-me" : ""}"><b>${i + 1}</b><span dir="auto">${esc(r.name)}</span><strong>${r.score}/${c.pot_count}</strong><small>${secs(r.ms)}</small></li>`).join("")}</ol></section>` : "";
    const rv = c.review, review = rv ? `<details class="cup-card cup-review"><summary>📖 My ${STAGES[rv.stage].toLowerCase()} answers · ${rv.score}/${rv.count}</summary><ol>${rv.items.map((x) => `<li class="${x.ok ? "ok" : "no"}"><p dir="auto">${esc(x.text)}</p>${x.ok ? "" : `<small>Your answer: ${x.yours ? esc(x.yours) : "none"}</small>`}<small>✓ ${esc(x.right)}</small></li>`).join("")}</ol></details>` : "";
    return seat + box + (c.stage === "registration" ? countsHtml() : "") + rank + review + follow();
  }
  function follow() {
    const c = st.cup; if (!c.exists || c.stage === "registration") return "";
    const list = c.round ? c.matches.filter((m) => m.stage === c.round) : [];
    return `${list.length ? `<section class="cup-card"><h3>⚔ ${STAGES[c.round]}</h3><div class="cup-matches">${list.map((m) => matchCard(m, c.me?.id)).join("")}</div></section>` : ""}
      ${c.years.some((y) => y.points) ? `<section class="cup-card"><h3>🎓 Year Cup</h3>${yearTable(c.years)}</section>` : ""}`;
  }
  function questionHtml() {
    const q = play().question;
    return `<section class="cup-card cup-q"><div class="cup-qtop"><span>Question ${q.i + 1} of ${q.count}</span><b data-until="${q.ends_at}">${clock(q.ends_at - now())}</b></div>
      <div class="cup-time"><i id="cupBar"></i></div><h2 dir="auto">${esc(q.text)}</h2>${q.image ? `<img src="${esc(q.image)}" alt="Question image">` : ""}
      <div class="cup-options" role="radiogroup" aria-label="Choices">${q.options.map((o, i) => `<button type="button" role="radio" aria-checked="${st.picked === i}" data-pick="${i}"><b>${LETTERS[i]}</b><span dir="auto">${esc(o)}</span></button>`).join("")}</div>
      <button type="button" class="cup-go" data-cup="answer" ${st.picked === null || st.busy ? "disabled" : ""}>${st.busy ? "Sending…" : "Send answer"}</button>${err()}</section>`;
  }

  function screen() {
    const c = st.cup, me = c.me;
    if (me?.entered) return statusHtml();
    if (c.entry_open && !(st.mode === "register" && c.reg_open && !me)) {
      if (me && !st.form.name && !st.form.pot) { st.form.name = firstOf(me.name); st.form.pot = me.pot; }
      return entryHtml();
    }
    return me ? (c.stage === "registration" ? ticketHtml() : `${crest("The Cup has started")}${follow()}`) : registerHtml();
  }
  function paint() {
    if (!host) return;
    const typing = document.activeElement?.id, caret = ["cupName", "cupFirst"].includes(typing) ? document.activeElement.selectionStart : 0;
    if (!st.loaded) host.innerHTML = `<p class="lp-loading">${st.err ? esc(st.err) : "Opening the Cup…"}</p>`;
    else if (!st.cup || (!st.cup.exists && !st.cup.me)) host.innerHTML = `${crest("Coming soon")}`;
    else host.innerHTML = `<div class="cup-phone">${inQuestion() ? questionHtml() : screen()}</div>`;
    if (["cupName", "cupFirst", "cupCode"].includes(typing)) { const i = document.getElementById(typing); i?.focus(); if (typing !== "cupCode") i?.setSelectionRange(caret, caret); else i?.setSelectionRange(i.value.length, i.value.length); }
    tick();
  }
  function tick() {
    host.querySelectorAll("[data-until]").forEach((n) => { n.textContent = clock(Number(n.dataset.until) - now()); });
    if (!inQuestion()) return;
    const q = play().question, left = q.ends_at - now(), bar = document.getElementById("cupBar");
    if (bar) { bar.style.width = Math.max(0, Math.min(100, left / (q.seconds * 10))) + "%"; bar.classList.toggle("is-low", left < 6000); }
    // Time is up: the server counts it as missed and gives the next question.
    if (left < -2300 && !st.busy && Date.now() - lateTry > 2500) { lateTry = Date.now(); void load(); }
    else if (left <= 0) host.querySelectorAll(".cup-options button, .cup-q .cup-go").forEach((b) => { b.disabled = true; });
  }

  host.addEventListener("input", (e) => { if (["cupName", "cupFirst"].includes(e.target.id)) st.form.name = e.target.value; if (e.target.id === "cupCode") st.form.code = e.target.value; });
  host.addEventListener("submit", async (e) => {
    if (!["cupForm", "cupEnter"].includes(e.target.id)) return;
    e.preventDefault();
    const f = st.form;
    if (e.target.id === "cupEnter") {
      if (!f.pot) { st.err = "Choose your year."; paint(); return; }
      if (await send({ action: "cup_enter", name: f.name, pot: f.pot, player_code: f.code })) scrollTo({ top: 0 });
      return;
    }
    if (!nameOk(f.name)) { st.err = "Write your full name: at least 3 names."; paint(); return; }
    if (!f.pot) { st.err = "Choose your year."; paint(); return; }
    if (!await askConfirm(`${f.name.trim()}\n${LONG[f.pot]}\n\nYour year cannot be changed later from your phone.`, { title: "Join the Cup?", icon: "🏆", ok: "Join" })) return;
    if (await send({ action: "cup_register", name: f.name, pot: f.pot })) { st.form = { name: "", pot: 0, code: "" }; st.mode = ""; paint(); scrollTo({ top: 0 }); }
  });
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.pot) { st.form.pot = Number(b.dataset.pot); st.err = ""; paint(); }
    else if (b.dataset.pick !== undefined && !st.busy) { st.picked = Number(b.dataset.pick); paint(); }
    else if (b.dataset.cup === "to-enter" || b.dataset.cup === "to-register") { st.mode = b.dataset.cup.slice(3); st.err = ""; st.form.name = ""; paint(); }
    else if (b.dataset.cup === "start") void send({ action: "cup_start", heat: play().heat.id }).then(() => scrollTo({ top: 0 }));
    else if (b.dataset.cup === "answer" && st.picked !== null) void send({ action: "cup_answer", heat: play().heat.id, i: play().question.i, selected: st.picked });
  });
  timer = setInterval(() => {
    tick();
    // Safety net if a live nudge was missed: ask now and then, never while a question is open.
    if (document.visibilityState === "visible" && !inQuestion() && !st.busy && st.shown?.() && Date.now() - asked > 15000) void load();
  }, 250);

  return {
    load, inQuestion, pending, ready,
    // The live nudge: phones ask at slightly different moments so they do not all arrive together.
    onNudge: () => { if (!inQuestion()) setTimeout(load, Math.random() * 900); },
    attach: ({ shown }) => { st.shown = shown; },
    stop: () => clearInterval(timer)
  };
}

/* ================= host ================= */
// Reads pasted MCQs: a question line, then choices "A) ..." and "Answer: B" (or a * / ✓ after the right choice).
export function parseQuestions(text) {
  const out = []; let q = null;
  const push = () => { if (q && (q.question || q.options.length)) out.push(q); q = null; };
  for (const raw of String(text).replace(/\r/g, "").split("\n")) {
    const line = raw.trim(); if (!line) { if (q?.options.length >= 2 && q.correct !== null) push(); continue; }
    const key = line.match(/^(?:correct\s*answer|correct|answer|ans|key)\s*[:.\-]?\s*\(?([A-Fa-f])\)?(?:[).:\s].*)?$/i);
    const opt = line.match(/^\(?([A-Fa-f])[).:\-]\s*(.+)$/);
    if (key && q) { q.correct = key[1].toUpperCase().charCodeAt(0) - 65; push(); }
    else if (opt && q && opt[1].toUpperCase().charCodeAt(0) - 65 === q.options.length) {
      let t = opt[2].trim(); if (/(\*|✓|✅|✔️?)$/.test(t)) { t = t.replace(/\s*(\*+|✓|✅|✔️?)$/, ""); q.correct = q.options.length; }
      q.options.push(t);
    } else {
      if (q?.options.length) push();
      const t = line.replace(/^(?:q(?:uestion)?\s*)?\d+\s*[).:\-]\s*/i, "");
      q = q ? { ...q, question: (q.question + " " + t).trim() } : { question: t, options: [], correct: null };
    }
  }
  push();
  return out;
}

// A whole bank in one paste: a heading line such as "=== Year 1 ===" or "=== Round of 32 ===" starts each part.
const BANK_PARTS = { "year 1": ["q", 1], "year 2": ["q", 2], "year 3": ["q", 3], "year 4": ["q", 4], "year 5": ["q", 5], "intern 1": ["q", 6], "intern 2": ["q", 7], "play-off": ["p", 0], "round of 32": ["r32", 0], "round of 16": ["r16", 0], "round of 8": ["r8", 0], "round of 4": ["r4", 0], final: ["r2", 0] };
export function parseBank(text) {
  const parts = []; let p = null;
  for (const line of String(text).split(/\r?\n/)) {
    const h = line.match(/^\s*===\s*(.+?)\s*===\s*$/);
    if (h) { const at = BANK_PARTS[h[1].toLowerCase()]; parts.push(p = { name: h[1], stage: at?.[0], pot: at?.[1], lines: [line] }); } else p?.lines.push(line);
  }
  return parts.map((x) => ({ ...x, text: x.lines.join("\n"), questions: parseQuestions(x.lines.slice(1).join("\n")) }));
}

export function createCupAdmin({ api, mediaToken, linkOf, qrSvg }) {
  const st = { cup: null, tab: "stage", err: "", busy: false, bank: null, set: { stage: "q", pot: 1 }, edit: null, paste: null, find: "", show: null, form: null };
  let dlg = null, poll = null, offset = 0, clockT = null;
  const now = () => Date.now() + offset;

  function take(data) { if (data.now) offset = data.now - Date.now(); st.cup = data.cup; }
  const same = () => JSON.stringify({ ...st.cup, now: 0 });
  async function load(quiet) {
    const before = quiet ? same() : "";
    try { take(await api("GET", null, "&cup=1")); st.err = ""; }
    catch (e) { if (!quiet || !st.cup) st.err = e.message; }
    if (!dlg?.open || st.show) return;
    // Quiet refreshes redraw only the stage, and only when something changed (keeps scrolling and typing).
    if (!quiet || (st.tab === "stage" && same() !== before)) paint();
  }
  async function loadBank() { try { st.bank = (await api("GET", null, "&cup=questions")).questions; } catch (e) { st.err = e.message; } paint(); }
  async function send(body) {
    if (st.busy) return false;
    st.busy = true; st.err = ""; paint();
    try { take(await api("POST", body)); return true; }
    catch (e) { st.err = e.message; return false; }
    finally { st.busy = false; paint(); }
  }

  /* ---------- stage view (what the room sees) ---------- */
  const btn = (act, label, cls = "", more = "") => `<button type="button" class="cup-btn ${cls}" data-act="${act}" ${more} ${st.busy ? "disabled" : ""}>${label}</button>`;
  const rankList = (rows, h, n = 99) => `<ol class="cup-rank ${h?.closed ? "is-final" : ""}">${rows.slice(0, n).map((r, i) => `<li class="${r.direct ? "is-in" : ""} ${h && !h.closed && !r.started ? "is-idle" : ""}"><b>${i + 1}</b><span dir="auto">${esc(r.name)}</span>${h?.closed ? `<strong>${r.score}/${h.count}</strong><small>${secs(r.ms)}</small>` : `<strong>${r.started ? r.score : "–"}</strong><small>${r.done ? "✓ done" : r.started ? `Q${Math.min(h.count, r.pos + 1)}/${h.count}` : "waiting"}</small>`}</li>`).join("")}</ol>`;

  function liveBar(c) {
    if (!c.live.length) return "";
    const players = c.live.reduce((s, h) => s + h.players, 0), done = c.live.reduce((s, h) => s + h.finished, 0), started = c.live.reduce((s, h) => s + h.started, 0);
    const end = Math.max(...c.live.map((h) => h.closes_at)), all = players > 0 && done === players;
    return `<div class="cup-livebar"><span class="cup-live">● LIVE</span><b>${started}/${players}</b> started · <b>${done}/${players}</b> finished · closes in <b data-until="${end}">${clock(end - now())}</b>${btn("close", all || c.live.every((h) => h.over) ? "🏁 Show results" : "🏁 End now & show results", all || c.live.every((h) => h.over) ? "is-main is-pulse" : "")}</div>`;
  }
  function potsHtml(c) {
    return `<div class="cup-pots">${c.pots.map((p) => `<section class="cup-pot pot-${p.pot} ${p.heat && !p.heat.closed ? "is-live" : ""}" data-potbox="${p.pot}"><header><h3>${POTS[p.pot]}</h3><b class="cup-num">${!c.drawn && c.entry_open ? `${p.arrived}<small>/${p.players}</small>` : p.players}</b></header>
      ${p.heat ? rankList(p.rank, p.heat) : `<ul class="cup-names">${p.names.map((n, i) => `<li dir="auto" class="${p.here[i] ? "is-here" : ""}">${esc(n)}</li>`).join("")}</ul>`}
      ${c.drawn && p.players && !p.heat ? btn("start-pot", "▶ Start", "is-small", `data-pot="${p.pot}"`) : ""}</section>`).join("")}</div>`;
  }
  function bracketHtml(c) {
    const now = c.matches.filter((m) => m.stage === c.round);
    return `${c.round === "r2" ? "" : `<div class="cup-matches is-board">${now.map((m) => matchCard(m)).join("")}</div>`}${c.matches.length > now.length || c.round === "r2" ? bracketTree(c) : ""}`;
  }
  // The Cup's own link and QR, separate from the lectures and CardioCoin.
  const shareHtml = (c) => (c.join_code ? `<div class="cup-share"><div class="cup-qr">${qrSvg(linkOf(c.join_code))}</div><div><small>CUP CODE</small><strong>${esc(c.join_code)}</strong><span>${esc(linkOf(c.join_code).replace(/^https?:\/\//, ""))}</span><div class="cup-sharebtns">${btn("copy", "🔗 Copy link", "is-small")}${btn("qr", "⬇ QR image", "is-small")}</div></div></div>` : "");
  function stageHtml() {
    const c = st.cup, big = (title, sub = "") => `<div class="cup-title"><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>`;
    const years = c.years.some((y) => y.points) ? `<section class="cup-yearbox"><h3>🎓 Year Cup <small>average of the best 5 in qualifying + 10 per knockout win</small></h3>${yearTable(c.years)}</section>` : "";
    if (c.stage === "registration") {
      const n = c.entry_open ? c.arrived : c.total;
      const hint = n && n < c.settings.size ? `<p class="cup-note">${plural(n, "player")} ${c.entry_open ? "entered" : "registered"} for a bracket of ${c.settings.size}. With fewer than ${c.settings.size}, choose a smaller bracket in Settings.</p>` : "";
      const sub = c.entry_open ? "Cup day! Scan, then enter your <b>first name</b>, <b>year</b> and <b>player code</b>." : c.reg_open ? "Scan, write your <b>full name</b>, choose your <b>year</b> and keep your <b>player code</b>." : "Registration is closed. The entry opens on cup day.";
      return `${big(c.entry_open ? "Enter the Cup" : "Register now", sub)}
        <div class="cup-reg">${shareHtml(c)}<div class="cup-total"><b>${c.total}</b><span>registered</span></div>${c.entry_open ? `<div class="cup-total is-in"><b>${c.arrived}</b><span>entered</span></div>` : ""}</div>${potsHtml(c)}${hint}
        <div class="cup-actions">${btn("reg", c.reg_open ? "Close registration" : "Open registration", c.reg_open || c.entry_open ? "" : "is-main", `data-open="${c.reg_open ? "" : 1}"`)}${btn("entry", c.entry_open ? "Close the entry" : "🎟 Cup day: open the entry", c.entry_open || c.reg_open ? "" : "is-main", `data-open="${c.entry_open ? "" : 1}"`)}${c.total ? btn("export", "⬇ Export the list") : ""}${c.entry_open && c.arrived > 1 ? btn("draw", "🎬 Start the draw", "is-main") : ""}</div>`;
    }
    if (c.stage === "pots" || c.stage === "qualifying") {
      const left = c.pots.filter((p) => p.players && !p.heat).length;
      return `${big("Qualifying", `Top <b>${c.direct_per_pot}</b> of each pot go straight to the knockout. The others play for the last seats.`)}${liveBar(c)}${potsHtml(c)}
        <div class="cup-actions">${left ? btn("start-all", left > 1 ? `▶ Start all ${left} pots` : "▶ Start the last pot", "is-main") : ""}${c.stage === "pots" ? btn("replay-draw", "🎬 Play the draw again") + btn("undo", "Undo the draw") : ""}
        ${c.qualified ? (c.seats && c.playoff.players ? btn("start-p", `▶ Start the play-off · ${c.playoff.players} for ${plural(c.seats, "seat")}`, "is-main") + btn("draw-skip", "Skip the play-off") : btn("draw-round", "🎬 Draw the knockout", "is-main")) : ""}${redo(c, "q")}</div>${years}`;
    }
    if (c.stage === "playoff") {
      const h = c.playoff.heat;
      return `${big("Play-off", `<b>${c.playoff.players}</b> players · <b>${plural(c.seats, "seat")}</b> left in the knockout`)}${liveBar(c)}<div class="cup-wide">${rankList(c.playoff.rank, h, 40)}</div>
        <div class="cup-actions">${h.closed ? btn("draw-round", "🎬 Draw the knockout", "is-main") : ""}${redo(c, "p")}</div>${years}`;
    }
    const champ = c.champion ? `<div class="cup-champ"><span aria-hidden="true">🏆</span><small>CHAMPION</small><h2 dir="auto">${esc(c.champion.name)}</h2>${chip(c.champion.pot)}</div>` : "";
    const h = c.round_heat;
    return `${champ || big(STAGES[c.round], h && !h.closed ? "Every match is on now. Most correct wins, then the fastest." : c.round_done ? "Results are in!" : "Players meet the same year, or the closest one.")}${liveBar(c)}${bracketHtml(c)}
      <div class="cup-actions">${!h && !c.round_done ? btn("start-round", `▶ Start ${STAGES[c.round]}`, "is-main") + btn("replay-round", "🎬 Show the draw again") : ""}${c.round_done && c.round !== "r2" ? btn("draw-round", "🎬 Draw the next round", "is-main") : ""}${redo(c, c.round)}</div>${h?.closed && !c.champion ? `<p class="cup-note">A phone failed? Click a match to change its winner.</p>` : ""}${years}`;
  }
  // Replaying is offered only for the stage that is on, before the next one exists.
  function redo(c, stage) {
    const heats = stage === "q" ? c.pots.map((p) => p.heat).filter(Boolean) : [stage === "p" ? c.playoff.heat : c.round_heat].filter(Boolean);
    return heats.length ? `<select class="cup-redo" data-redo aria-label="Play again"><option value="">↺ Play again…</option>${heats.map((h) => `<option value="${h.id}">${STAGES[h.stage]}${h.pot ? " · " + POTS[h.pot] : ""}</option>`).join("")}</select>` : "";
  }

  /* ---------- questions, settings, players ---------- */
  const setLabel = (s, p) => STAGES[s] + (p ? " · " + POTS[p] : s === "q" || s === "p" ? "" : " · all years");
  function questionsHtml() {
    const c = st.cup, { stage, pot } = st.set, need = c.settings[stage].n;
    const list = (st.bank || []).filter((q) => q.stage === stage && q.pot === pot);
    const have = (s, p) => c.bank[s]?.[p] || 0;
    const tab = (s) => { const ok = s === "q" ? [1, 2, 3, 4, 5, 6, 7].every((p) => have(s, p) >= c.settings[s].n) : have(s, 0) >= c.settings[s].n; return `<button type="button" data-setstage="${s}" aria-pressed="${s === stage}">${STAGES[s]}${ok ? " ✓" : ""}</button>`; };
    const pots = stage === "p" ? [0] : stage === "q" ? [1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
    const e = st.edit;
    return `<div class="cup-form"><div class="cup-seg">${Object.keys(STAGES).map(tab).join("")}</div>
      ${pots.length > 1 ? `<div class="cup-seg is-small">${pots.map((p) => `<button type="button" data-setpot="${p}" aria-pressed="${p === pot}">${p ? POTS[p] : "All years"} <small>${have(stage, p)}</small></button>`).join("")}</div>` : ""}
      ${stage !== "q" && stage !== "p" ? `<p class="cup-note">Write one set for <b>All years</b>. If a year has its own full set, matches of that year use it instead.</p>` : ""}
      <p class="cup-need ${list.length >= need ? "is-ok" : ""}">${setLabel(stage, pot)}: <b>${list.length}</b> of ${need} questions${list.length > need ? `. The first ${need} are used.` : ""}</p>
      ${st.paste !== null ? `<div class="cup-editor"><label>Paste questions<textarea id="cupPaste" rows="12" placeholder="1. First-line drug for stable narrow-complex SVT after vagal manoeuvres?&#10;A) Adenosine&#10;B) Digoxin&#10;C) Lidocaine&#10;D) Atropine&#10;Answer: A">${esc(st.paste)}</textarea></label><p id="cupPasteInfo" class="cup-note"></p><div class="cup-actions">${btn("paste-save", "Save all", "is-main")}${btn("cancel", "Cancel")}</div></div>`
      : e ? `<div class="cup-editor"><label>Question<textarea id="cupQ" rows="3" maxlength="1200" dir="auto">${esc(e.question)}</textarea></label>
        ${e.options.map((o, i) => `<div class="cup-opt"><input type="radio" name="cupKey" value="${i}" ${e.correct === i ? "checked" : ""} aria-label="Choice ${LETTERS[i]} is correct"><b>${LETTERS[i]}</b><input type="text" data-opt="${i}" maxlength="300" dir="auto" value="${esc(o)}" aria-label="Choice ${LETTERS[i]}"></div>`).join("")}
        <p class="cup-note">Mark the correct choice with the circle. Choices are shuffled on every phone.</p>
        <label>Image <small>optional</small><input type="file" id="cupImg" accept="image/jpeg,image/png,image/webp"></label>${e.image_url ? `<div class="cup-img"><img src="${esc(e.image_url)}" alt="">${btn("noimg", "Remove image", "is-small")}</div>` : ""}
        <div class="cup-actions">${btn("q-save", "Save", "is-main")}${btn("cancel", "Cancel")}</div></div>`
      : `<div class="cup-actions">${btn("q-new", "+ Add question", "is-main")}${btn("paste", "📋 Paste many")}</div>`}
      <ol class="cup-qlist">${list.map((q) => `<li><div><p dir="auto">${q.image_url ? "🖼 " : ""}${esc(q.question)}</p><small>${q.options.map((o, i) => `<span class="${i === q.correct ? "is-key" : ""}">${LETTERS[i]}. ${esc(o)}</span>`).join(" ")}</small></div>${btn("q-edit", "✎", "is-small", `data-id="${q.id}" aria-label="Edit"`)}${btn("q-del", "🗑", "is-small", `data-id="${q.id}" aria-label="Delete"`)}</li>`).join("") || `<li class="cup-note">${st.bank ? "No questions here yet." : "Loading…"}</li>`}</ol></div>`;
  }
  function settingsHtml() {
    const s = st.form || st.cup.settings, k = s.size / 8;
    return `<div class="cup-form"><h3>Bracket</h3><div class="cup-seg">${[8, 16, 32].map((n) => `<button type="button" data-size="${n}" aria-pressed="${s.size === n}">${n} players</button>`).join("")}</div>
      <p class="cup-note">Best ${k} of each of the 7 pots (${7 * k}) + ${k} from the play-off = ${s.size}. If a pot is short, its seats go to the play-off.</p>
      <h3>Questions and time</h3><table class="cup-table"><thead><tr><th>Stage</th><th>Questions</th><th>Seconds each</th></tr></thead><tbody>${Object.keys(STAGES).map((x) => `<tr><th>${STAGES[x]}</th><td><input type="number" min="1" max="40" data-cfg="${x}.n" value="${s[x].n}" aria-label="${STAGES[x]} questions"></td><td><input type="number" min="5" max="300" data-cfg="${x}.s" value="${s[x].s}" aria-label="${STAGES[x]} seconds"></td></tr>`).join("")}</tbody></table>
      <div class="cup-actions">${btn("save-settings", "Save settings", "is-main")}</div>
      <h3>Start over</h3><p class="cup-note">Deletes the draw, all results and who has entered. Players, their codes and questions stay.</p><div class="cup-actions">${btn("reset", "Reset the Cup", "is-danger")}</div></div>`;
  }
  function playersHtml() {
    const q = st.find.toLowerCase(), rows = st.cup.players.filter((p) => !q || p.name.toLowerCase().includes(q));
    return `<div class="cup-form"><input type="search" id="cupFind" placeholder="Search a name" aria-label="Search a name" value="${esc(st.find)}"><p class="cup-note">On cup day a player enters with first name, year and this code. ✓ = already entered.</p>
      <div class="cup-actions">${btn("export", `⬇ Export the list (${st.cup.players.length})`, "is-main")}</div><ul class="cup-people">${rows.map((p) => `<li>${chip(p.pot)}<span dir="auto">${esc(p.name)}</span>${p.entered_at ? `<i class="cup-tick" title="Entered">✓</i>` : ""}<code>${esc(p.code)}</code>${btn("p-name", "✎", "is-small", `data-id="${p.id}" aria-label="Edit name"`)}<select data-year="${p.id}" aria-label="Year">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${n === p.pot ? "selected" : ""}>${POTS[n]}</option>`).join("")}</select>${btn("p-del", "🗑", "is-small", `data-id="${p.id}" aria-label="Remove"`)}</li>`).join("") || `<li class="cup-note">Nobody yet.</li>`}</ul></div>`;
  }

  function paint() {
    if (!dlg?.open || st.show) return;
    const scroller = dlg.querySelector(".cup-body"), top = scroller?.scrollTop || 0, wasTab = dlg.dataset.tab;
    dlg.dataset.tab = st.tab;
    const tabs = [["stage", "🏆 Big screen"], ["questions", "📝 Questions"], ["settings", "⚙ Settings"], ["players", "👥 Players"]];
    dlg.innerHTML = `<header class="cup-top"><strong class="cup-mark">CARDIO RESCUE <b>CUP 26</b></strong><nav>${tabs.map(([t, l]) => `<button type="button" data-tabto="${t}" aria-pressed="${t === st.tab}">${l}</button>`).join("")}</nav><button type="button" data-act="full" aria-label="Full screen">⛶</button><button type="button" data-act="exit" aria-label="Close">✕</button></header>
      <i class="cup-band" aria-hidden="true"></i><div class="cup-body is-${st.tab}">${st.err ? `<p class="cup-err" role="alert">${esc(st.err)}</p>` : ""}${!st.cup ? (st.err ? "" : "<p>Loading…</p>") : st.tab === "stage" ? stageHtml() : st.tab === "questions" ? questionsHtml() : st.tab === "settings" ? settingsHtml() : playersHtml()}</div><div class="cup-show" hidden></div>`;
    if (wasTab === st.tab) dlg.querySelector(".cup-body").scrollTop = top;
  }

  /* ---------- the draw films ---------- */
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  function openShow(html) {
    st.show = { skip: false };
    const box = dlg.querySelector(".cup-show"); box.hidden = false; box.innerHTML = html + `<button type="button" class="cup-skip" data-act="skip">Skip ⏭</button>`;
    return box;
  }
  function closeShow() { st.show = null; paint(); }
  const pause = async (t) => { const run = st.show, end = Date.now() + t; while (run && !run.skip && Date.now() < end) await wait(Math.min(60, Math.max(1, end - Date.now()))); };

  // Every name leaves the trophy and flies into the pot of its year; each pot counts its competitors.
  async function potsFilm() {
    const c = st.cup, people = c.pots.flatMap((p) => p.names.map((name) => ({ name, pot: p.pot })));
    for (let i = people.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [people[i], people[k]] = [people[k], people[i]]; }
    const box = openShow(`<div class="cup-film"><h2 id="cupFilmT">The draw</h2><div class="cup-orb" id="cupOrb"><span>🏆</span></div><div class="cup-bowls">${c.pots.map((p) => `<div class="cup-bowl pot-${p.pot}" data-bowl="${p.pot}"><b>0</b><i></i><span>${POTS[p.pot]}</span></div>`).join("")}</div></div>`);
    const film = box.querySelector(".cup-film"), title = box.querySelector("#cupFilmT"), counts = Array(8).fill(0);
    const land = (p) => { counts[p.pot]++; const b = film.querySelector(`[data-bowl="${p.pot}"]`); b.querySelector("b").textContent = counts[p.pot]; b.style.setProperty("--fill", Math.min(100, 15 + (85 * counts[p.pot]) / Math.max(1, ...c.pots.map((x) => x.players))) + "%"); if (!calm()) b.animate([{ transform: "scale(1)" }, { transform: "scale(1.07)" }, { transform: "scale(1)" }], 240); };
    for (const n of ["3", "2", "1"]) { title.textContent = n; await pause(calm() ? 200 : 800); }
    title.textContent = plural(people.length, "competitor");
    const gap = Math.max(70, Math.min(700, 24000 / people.length)), flights = [];
    for (const p of people) {
      if (st.show?.skip) { land(p); continue; }
      if (calm()) { land(p); await pause(Math.min(gap, 60)); continue; }
      const f = film.getBoundingClientRect(), o = film.querySelector("#cupOrb").getBoundingClientRect(), t = film.querySelector(`[data-bowl="${p.pot}"]`).getBoundingClientRect();
      const card = document.createElement("div"); card.className = `cup-fly pot-${p.pot}`; card.dir = "auto"; card.textContent = p.name; film.append(card);
      const x0 = o.left + o.width / 2 - f.left, y0 = o.top + o.height / 2 - f.top, x1 = t.left + t.width / 2 - f.left, y1 = t.top + 40 - f.top, at = (x, y, s) => `translate(${x}px,${y}px) translate(-50%,-50%) scale(${s})`;
      const a = card.animate([{ transform: at(x0, y0, .2), opacity: 0 }, { transform: at(x0, y0 - 90, 1.25), opacity: 1, offset: .3 }, { transform: at((x0 + x1) / 2, Math.min(y0, y1) - 40, 1.05), opacity: 1, offset: .65 }, { transform: at(x1, y1, .5), opacity: 1 }], { duration: 1700, easing: "cubic-bezier(.4,0,.3,1)" });
      // A timer as well: a hidden window pauses animations, and the draw must still finish.
      flights.push(Promise.race([a.finished.catch(() => {}), wait(2100)]).then(() => { card.remove(); land(p); }));
      await pause(gap);
    }
    await Promise.all(flights);
    title.textContent = "The pots are ready!"; film.classList.add("is-end");
    if (!st.show?.skip) await pause(3200);
    closeShow();
  }
  // Knockout draw: the matches appear one after the other.
  async function roundFilm() {
    const c = st.cup, list = c.matches.filter((m) => m.stage === c.round);
    const box = openShow(`<div class="cup-film is-round"><h2>${STAGES[c.round]}</h2><div class="cup-versus" id="cupVs"></div><div class="cup-drawn" id="cupDrawn"></div></div>`);
    const vs = box.querySelector("#cupVs"), drawn = box.querySelector("#cupDrawn"), step = Math.max(1100, Math.min(3200, 26000 / list.length));
    await pause(900);
    for (const m of list) {
      if (!st.show?.skip) {
        const who = (s) => (s ? `<div class="cup-who pot-${s.pot}"><span dir="auto">${esc(s.name)}</span><small>${LONG[s.pot]}</small></div>` : `<div class="cup-who"><span>Goes through</span></div>`);
        vs.innerHTML = `${who(m.a)}<b>VS</b>${who(m.b)}`;
        await pause(step);
      }
      drawn.insertAdjacentHTML("beforeend", matchCard({ ...m, winner: null }));
    }
    vs.innerHTML = `<b class="is-all">${plural(list.length, "match").replace("matchs", "matches")}</b>`;
    if (!st.show?.skip) await pause(2500);
    closeShow();
  }

  // Full time: one scoreboard per match, then the champion.
  async function resultsFilm() {
    const c = st.cup, list = c.matches.filter((m) => m.stage === c.round && m.b);
    const box = openShow(`<div class="cup-film is-result"><i class="cup-band" aria-hidden="true"></i><h2>${STAGES[c.round]}</h2><div id="cupFt"></div></div>`), ft = box.querySelector("#cupFt");
    const step = Math.max(1300, Math.min(4200, 34000 / list.length));
    for (const m of list) {
      if (st.show?.skip) break;
      const who = (s) => `<div class="cup-board-side pot-${s.pot} ${m.winner === s.id ? "is-win" : "is-out"}"><small>${LONG[s.pot]}</small><span dir="auto">${esc(s.name)}</span></div>`;
      ft.innerHTML = `<div class="cup-board">${who(m.a)}<div class="cup-score"><small>FULL TIME</small><b>${m.a.score}<i>–</i>${m.b.score}</b><em>${DECIDED[m.decided] || ""}</em></div>${who(m.b)}</div>`;
      await pause(step);
    }
    closeShow();
    if (c.champion) confetti();
  }
  function confetti() {
    if (calm() || !dlg.open) return;
    const rain = document.createElement("div"); rain.className = "cup-rain"; dlg.append(rain);
    for (let i = 0; i < 140; i++) {
      const s = document.createElement("i"); s.className = "pot-" + (1 + (i % 7)); s.style.left = Math.random() * 100 + "%"; rain.append(s);
      s.animate([{ transform: "translateY(-12vh) rotate(0)" }, { transform: `translate(${(Math.random() - .5) * 220}px,112vh) rotate(${600 + Math.random() * 900}deg)` }], { duration: 2600 + Math.random() * 3200, delay: Math.random() * 1800, fill: "both", easing: "linear" });
    }
    setTimeout(() => rain.remove(), 7800);
  }

  /* ---------- list and QR files ---------- */
  function save(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; dlg.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  // Opens in Excel (UTF-8 mark for Arabic names). A leading = + - or @ is quoted so it can never run as a formula.
  function exportList(c) {
    const cell = (v) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; };
    const at = (t) => { if (!t) return ""; const d = new Date(t), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
    const rows = [...c.players].sort((a, b) => a.pot - b.pot || a.name.localeCompare(b.name));
    const lines = [["No.", "Full name", "Year", "Player code", "Registered at", "Entered on cup day"], ...rows.map((p, i) => [i + 1, p.name, LONG[p.pot], p.code, at(p.registered_at), at(p.entered_at)]), [], ["Year", "Registered"], ...[1, 2, 3, 4, 5, 6, 7].map((n) => [LONG[n], rows.filter((p) => p.pot === n).length]), ["Total", rows.length]];
    save(new Blob(["\ufeff" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), `cardio-rescue-cup-players-${at(Date.now()).slice(0, 10)}.csv`);
  }
  function saveQr(c) {
    const q = window.qrcode(0, "M"); q.addData(linkOf(c.join_code)); q.make();
    const n = q.getModuleCount(), k = 24, pad = 4 * k, size = n * k + 2 * pad, cv = document.createElement("canvas"); cv.width = size; cv.height = size + 90;
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = "#0a0a12";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect(pad + x * k, pad + y * k, k, k);
    g.font = "900 58px Impact, 'Arial Narrow', sans-serif"; g.textAlign = "center"; g.fillText("CARDIO RESCUE CUP · " + c.join_code, size / 2, size + 40);
    cv.toBlob((b) => save(b, "cardio-rescue-cup-qr.png"), "image/png");
  }

  /* ---------- host actions ---------- */
  async function upload(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPG, PNG or WebP image.");
    if (file.size > 5 * 1024 * 1024) throw new Error("The image is larger than 5 MB.");
    const r = await fetch(API + "/learning/media?scope=live-ecg", { method: "POST", headers: { Authorization: "Bearer " + (await mediaToken()), "Content-Type": file.type }, body: file }).catch(() => { throw new Error("Could not reach ACL media storage. Check your connection."); });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) throw new Error(j.message || "The image could not be uploaded (" + (j.error || r.status) + ").");
    return j.url;
  }
  const readEdit = () => { const e = st.edit; if (!e) return; e.question = dlg.querySelector("#cupQ").value; e.options = [...dlg.querySelectorAll("[data-opt]")].map((i) => i.value); const k = dlg.querySelector("[name=cupKey]:checked"); e.correct = k ? Number(k.value) : null; };
  const pasted = () => parseQuestions(dlg.querySelector("#cupPaste")?.value || "");
  const badOf = (list) => list.findIndex((q) => !q.question || q.options.length < 2 || q.correct === null || q.correct >= q.options.length);

  async function act(name, b) {
    const c = st.cup;
    if (name === "exit") return dlg.close();
    if (name === "skip") { if (st.show) st.show.skip = true; return; }
    if (name === "full") { if (document.fullscreenElement) await document.exitFullscreen(); else await dlg.requestFullscreen().catch(() => {}); return; }
    if (name === "reg") return send({ action: "cup_registration", open: !!b.dataset.open });
    if (name === "draw") { if (await askConfirm(`${plural(c.arrived, "player")} go into the pots and registration closes.${c.total > c.arrived ? ` ${plural(c.total - c.arrived, "registered player")} have not entered; they can still enter until their pot finishes.` : ""}`, { title: "Start the draw?", icon: "🎬", ok: "Start" }) && await send({ action: "cup_draw_pots" })) await potsFilm(); return; }
    if (name === "replay-draw") return potsFilm();
    if (name === "entry") return send({ action: "cup_entry", open: !!b.dataset.open });
    if (name === "export") return exportList(c);
    if (name === "copy") { try { await navigator.clipboard.writeText(linkOf(c.join_code)); b.textContent = "Copied ✓"; } catch { await askText("Copy this link:", { title: "Cup link", icon: "🔗", value: linkOf(c.join_code), ok: "Done", cancel: "" }); } return; }
    if (name === "qr") return saveQr(c);
    if (name === "undo") { if (await askConfirm("Registration opens again. Nobody is removed.", { title: "Undo the draw?", icon: "↩", ok: "Undo" })) await send({ action: "cup_undo_draw" }); return; }
    if (name === "start-pot") return send({ action: "cup_start_heat", stage: "q", pots: [Number(b.dataset.pot)] });
    if (name === "start-all") return send({ action: "cup_start_heat", stage: "q", pots: [1, 2, 3, 4, 5, 6, 7] });
    if (name === "start-p") return send({ action: "cup_start_heat", stage: "p" });
    if (name === "start-round") return send({ action: "cup_start_heat", stage: c.round });
    if (name === "close") {
      const left = c.live.reduce((s, h) => s + h.players - h.finished, 0);
      if (left && !c.live.every((h) => h.over) && !await askConfirm(`${plural(left, "player")} not finished yet. Unanswered questions count as missed.`, { title: "End now?", icon: "🏁", ok: "End now", danger: true })) return;
      const round = c.round && c.live.some((h) => h.stage === c.round);
      if (await send({ action: "cup_close_heat" }) && round) await resultsFilm();
      return;
    }
    if (name === "draw-round" || name === "draw-skip") {
      if (name === "draw-skip" && !await askConfirm("The knockout starts with the direct qualifiers only.", { title: "Skip the play-off?", icon: "⏭", ok: "Skip" })) return;
      if (await send({ action: "cup_draw_round", skip_playoff: name === "draw-skip" })) await roundFilm(); return;
    }
    if (name === "replay-round") return roundFilm();
    if (name === "save-settings") { if (await send({ action: "cup_settings", settings: st.form || c.settings })) { st.form = null; paint(); await showNotice("Settings saved.", { title: "Saved", icon: "✓" }); } return; }
    if (name === "reset") { const w = await askText("The draw, all results and the entries are deleted for good. Players, their codes and the questions stay.\n\nType RESET to confirm.", { title: "Reset the Cup?", icon: "↺", ok: "Reset", danger: true, max: 10 }); if (w !== null && await send({ action: "cup_reset", confirm: w })) { st.tab = "stage"; paint(); } return; }
    if (name === "q-new") { st.edit = { question: "", options: ["", "", "", "", ""], correct: null, image_url: "" }; return paint(); }
    if (name === "q-edit") { const q = st.bank.find((x) => x.id === b.dataset.id); st.edit = { ...q, options: [...q.options, "", "", "", "", ""].slice(0, Math.max(5, q.options.length)) }; st.paste = null; paint(); dlg.querySelector(".cup-editor").scrollIntoView({ block: "center" }); return; }
    if (name === "q-del") { if (await askConfirm("This question is deleted for good.", { title: "Delete the question?", icon: "🗑", ok: "Delete", danger: true }) && await send({ action: "cup_delete_question", id: b.dataset.id })) await loadBank(); return; }
    if (name === "noimg") { readEdit(); st.edit.image_url = ""; return paint(); }
    if (name === "cancel") { st.edit = null; st.paste = null; st.err = ""; return paint(); }
    if (name === "q-save") {
      readEdit(); const e = st.edit;
      // Empty choices are dropped; the key keeps pointing at the same text.
      const map = e.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o), key = map.findIndex((x) => x.i === e.correct);
      if (await send({ action: "cup_save_question", id: e.id, stage: st.set.stage, pot: st.set.pot, question: e.question, options: map.map((x) => x.o), correct: key < 0 ? null : key, image_url: e.image_url })) { st.edit = null; await loadBank(); }
      return;
    }
    if (name === "paste") { st.paste = ""; st.edit = null; return paint(); }
    if (name === "paste-save") {
      st.paste = dlg.querySelector("#cupPaste").value;
      const parts = parseBank(st.paste);
      if (parts.length) {
        const wrong = parts.find((x) => !x.stage || !x.questions.length || badOf(x.questions) >= 0);
        if (wrong) { st.err = !wrong.stage ? `Unknown heading: ${wrong.name}` : `${wrong.name}: ${wrong.questions.length ? `question ${badOf(wrong.questions) + 1} is missing choices or its answer` : "no questions found"}.`; return paint(); }
        // Parts already saved leave the box, so a second try never saves them twice.
        while (parts.length) { const x = parts[0]; if (!await send({ action: "cup_add_questions", stage: x.stage, pot: x.pot, questions: x.questions })) return; parts.shift(); st.paste = parts.map((y) => y.text).join("\n"); }
        st.paste = null; await loadBank(); return;
      }
      const list = pasted(), bad = badOf(list);
      if (!list.length || bad >= 0) { st.err = list.length ? `Question ${bad + 1} needs at least 2 choices and an answer line, e.g. "Answer: B".` : "No questions were found."; return paint(); }
      if (await send({ action: "cup_add_questions", ...st.set, questions: list })) { st.paste = null; await loadBank(); }
      return;
    }
    const p = c.players.find((x) => x.id === b.dataset.id);
    if (name === "p-name" && p) { const n = await askText("At least 3 names.", { title: "Edit the name", icon: "✎", value: p.name, ok: "Save", max: 80 }); if (n !== null && n.trim() !== p.name) await send({ action: "cup_player", player_id: p.id, name: n }); }
    if (name === "p-del" && p) { if (await askConfirm(`“${p.name}” leaves the Cup. They can register again while registration is open.`, { title: "Remove this player?", icon: "🗑", ok: "Remove", danger: true })) await send({ action: "cup_player", player_id: p.id, remove: true }); }
  }

  function build() {
    dlg = document.createElement("dialog"); dlg.className = "cup-host"; document.body.append(dlg);
    dlg.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (b?.dataset.act) return void act(b.dataset.act, b);
      if (b?.dataset.tabto) { st.tab = b.dataset.tabto; st.err = ""; st.edit = null; st.paste = null; st.form = null; paint(); if (st.tab === "questions") await loadBank(); return; }
      if (b?.dataset.setstage) { st.set = { stage: b.dataset.setstage, pot: b.dataset.setstage === "q" ? 1 : 0 }; st.edit = null; st.paste = null; st.err = ""; return paint(); }
      if (b?.dataset.setpot) { st.set.pot = Number(b.dataset.setpot); st.edit = null; st.paste = null; st.err = ""; return paint(); }
      if (b?.dataset.size) { st.form ||= JSON.parse(JSON.stringify(st.cup.settings)); st.form.size = Number(b.dataset.size); return paint(); }
      const m = e.target.closest("[data-match]"), c = st.cup;
      if (m && st.tab === "stage" && !st.show && c.round_heat?.closed) {
        const x = c.matches.find((y) => y.id === m.dataset.match); if (!x?.b || x.stage !== c.round) return;
        const other = x.winner === x.a.id ? x.b : x.a;
        if (await askConfirm(`${other.name} goes through instead.`, { title: "Change the winner?", icon: "⚖", ok: "Change" })) await send({ action: "cup_set_winner", match_id: x.id, winner: other.id });
      }
    });
    dlg.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.cfg) { st.form ||= JSON.parse(JSON.stringify(st.cup.settings)); const [s, k] = t.dataset.cfg.split("."); st.form[s][k] = Number(t.value); }
      if (t.id === "cupPaste") { const parts = parseBank(t.value); if (parts.length) { dlg.querySelector("#cupPasteInfo").textContent = parts.map((x) => `${x.name}: ${x.stage ? x.questions.length + (badOf(x.questions) >= 0 ? " ⚠" : " ✓") : "unknown heading ⚠"}`).join(" · "); return; } const l = pasted(), bad = badOf(l); dlg.querySelector("#cupPasteInfo").textContent = l.length ? `${plural(l.length, "question")} found${bad >= 0 ? `. Question ${bad + 1} is missing choices or its answer.` : ", all with an answer ✓"}` : ""; }
      if (t.id === "cupFind") { st.find = t.value; paint(); const i = dlg.querySelector("#cupFind"); i.focus(); i.setSelectionRange(st.find.length, st.find.length); }
    });
    dlg.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.dataset.year) { if (!await send({ action: "cup_player", player_id: t.dataset.year, pot: Number(t.value) })) paint(); }
      if (t.dataset.redo !== undefined && t.value) { const id = t.value, label = t.selectedOptions[0].textContent; t.value = ""; if (await askConfirm(`${label}: all its answers and results are deleted, then you start it again.`, { title: "Play again?", icon: "↺", ok: "Delete and replay", danger: true })) await send({ action: "cup_replay", heat: id }); }
      if (t.id === "cupImg" && t.files[0]) { readEdit(); const edit = st.edit; st.busy = true; try { edit.image_url = await upload(t.files[0]); st.err = ""; } catch (x) { st.err = x.message; } st.busy = false; paint(); }
    });
    dlg.addEventListener("cancel", (e) => { if (st.show || st.edit || st.paste !== null) e.preventDefault(); });
    dlg.addEventListener("close", () => { clearTimeout(poll); clearInterval(clockT); if (st.show) st.show.skip = true; st.show = null; });
  }
  function loop() { clearTimeout(poll); poll = setTimeout(async () => { if (!dlg?.open) return; if (document.visibilityState === "visible" && !st.show && !st.busy && !dlg.querySelector(".cup-redo:focus")) await load(true); loop(); }, st.cup?.live?.length ? 2000 : 4000); }
  return {
    async open() {
      if (!dlg) build();
      if (!dlg.open) dlg.showModal();
      paint(); await load(); loop();
      clearInterval(clockT); clockT = setInterval(() => dlg.querySelectorAll("[data-until]").forEach((n) => { n.textContent = clock(Number(n.dataset.until) - now()); }), 500);
    }
  };
}
