// Cardio Rescue Cup: the phone tab (register, answer, follow) and the host's big screen (questions, scores, draw, bracket).
// Everything that decides a result lives in the Worker (worker/src/live-cup.js); this page only shows it.
import { drawFilm, finalFilm, cue, sound } from "./acl-cup-films.js?v=20261226d";
import { RHYTHMS, monitorHtml, runMonitors } from "./acl-live-monitor.js?v=20261226d";
import { askConfirm as baseConfirm, showNotice as baseNotice, askText as baseText } from "./acl-dialog.js?v=20261226d";
const askConfirm = (t, o = {}) => baseConfirm(t, o), showNotice = (t, o = {}) => baseNotice(t, o), askText = (t, o = {}) => baseText(t, o);

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const POTS = ["", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Intern 1", "Intern 2"];
const LONG = ["", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Intern · year 1", "Intern · year 2"];
const STAGES = { q: "Qualifying", p: "Play-off", r32: "Round of 32", r16: "Round of 16", r8: "Quarter-finals", r4: "Semi-finals", r2: "Final" };
const ROUNDS = ["r32", "r16", "r8", "r4", "r2"];
const LETTERS = "ABCDEF";
const LEVELS = { 1: "Easy", 2: "Intermediate", 3: "Hard", 5: "Expert" };
const GROUPS = [1, 2, 3, 4, 5, 0, 6, 7]; // the bracket from top to bottom; 0 = the four from the play-off
const EXPERTS = ["", "Cardiology Expert · Years 1 & 2", "Cardiology Expert · Years 3 & 4", "Cardiology Expert · Year 5 & Play-off", "Cardiology Expert of the Interns"];
// Groups with nobody of their own year (all their places went to the play-off): known once the bracket is drawn.
let openGroups = new Set();
function findOpenGroups(c) {
  const size = c?.settings?.size, first = (c?.matches || []).filter((m) => m.stage === "r" + size), at = (slot) => (size === 32 ? Math.ceil(slot / 2) - 1 : slot - 1);
  openGroups = new Set(!first.length ? [] : GROUPS.map((_, g) => g).filter((g) => GROUPS[g] && !first.some((m) => (size === 8 ? m.slot - 1 === g >> 1 : at(m.slot) === g) && [m.a, m.b].some((x) => x?.pot === GROUPS[g]))));
}
const groupName = (g) => (openGroups.has(g) ? "Open group" : GROUPS[g] ? POTS[GROUPS[g]] : "Play-off");
const isKo = (stage) => ROUNDS.includes(stage);
// What is on now: "Year 1", "Round of 32 · Year 1", "Quarter-final 2".
function heatName(h, long = true) {
  if (h.stage === "q") return POTS[h.pot];
  if (h.stage === "p" || h.stage === "r2") return STAGES[h.stage];
  if (h.stage === "r32" || h.stage === "r16") return `${long ? STAGES[h.stage] + " · " : ""}${groupName(h.pot - 1)}`;
  return `${STAGES[h.stage].slice(0, -1)} ${h.pot}`;
}
// What winning this match makes a player. A winner from another year (an empty seat was filled) gets a neutral title.
function titleOf(m) {
  if (!m?.winner) return "";
  if (m.stage === "r2") return "Cardio Rescue Cup Champion";
  if (m.stage === "r4") return "Finalist";
  if (m.stage === "r8") return EXPERTS[m.slot];
  if (m.stage !== "r16") return "";
  const pot = GROUPS[m.slot - 1], w = m.winner === m.a.id ? m.a : m.b;
  return !pot ? "Play-off Champion" : w.pot === pot ? `Champion of ${POTS[pot]}` : openGroups.has(m.slot - 1) ? "Open group winner" : `${POTS[pot]} group winner`;
}
// The highest title so far (matches arrive sorted by slot, not by round).
const titleFor = (matches, id) => titleOf(matches.filter((m) => m.winner === id && titleOf(m)).sort((a, b) => ROUNDS.indexOf(b.stage) - ROUNDS.indexOf(a.stage))[0]);
const DECIDED = { extra: "after extra questions", speed: "extra questions, won on speed", time: "won on time", walkover: "opponent absent", seed: "higher qualifying rank", bye: "goes through", host: "host's decision" };
const secs = (v) => (v / 1000).toFixed(1) + " s";
const clock = (v) => { const s = Math.max(0, Math.ceil(v / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const ord = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const chip = (pot) => `<i class="cup-chip pot-${pot}">${POTS[pot] || ""}</i>`;
const nameOk = (v) => v.trim().split(/\s+/).filter((w) => (w.match(/\p{L}/gu) || []).length >= 2).length >= 3;

// The special question that closes the obligatory ones in the rounds of 16, 8 and 4, and the one patient of the final (worker/src/cup-special.js).
const SPECIAL = { r16: "who", r8: "order", r4: "near", r2: "case" };
const KINDS = { who: "🕵️ Who am I?", order: "🔢 Arrange", near: "🎯 Closest number", case: "🫀 Save the patient" };
const RULES = {
  case: "One patient, from arrival to discharge. Watch the monitor: it changes with every decision. <b>The last decision counts double!</b>",
  who: "A new clue every 6 seconds, from hard to easy, and each one costs a point: <b>4, 3, 2, 1</b>. <b>One try!</b> Write the <b>full name</b> or a <b>standard abbreviation</b> only.",
  order: "Put the steps in the right order. <b>All</b> must be right. If both are right, the faster takes the point.",
  near: "The closest number takes the point. <b>Exactly right counts double!</b>"
};
const worthOf = (q, i) => q.options.length - i; // the points while clue i is the newest one
const isTop = (x, n) => !!x.top && n === x.hi; // the end of the line can have a name, e.g. "Forever"
const amount = (x, n) => (isTop(x, n) ? x.top : n) + (x.unit && !isTop(x, n) ? " " + x.unit : "");
const sayOf = (q, s) => (q.kind === "who" ? s : q.kind === "near" ? amount(q, s) : q.kind ? s.map((i) => q.options[i]).join(" → ") : `${LETTERS[s]}. ${q.options[s]}`);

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
    : `<div class="cup-side pot-${s.pot} ${m.winner === s.id ? "is-win" : m.winner ? "is-out" : ""} ${s.id === meId ? "is-me" : ""}">${chip(s.pot)}<span dir="auto" title="${esc(s.name)}">${esc(small ? shortName(s.name) : s.name)}</span>${s.score !== undefined ? `<b>${s.score}</b>` : ""}</div>`;
  const note = m.winner ? (m.decided === "bye" ? "" : "FULL TIME" + (DECIDED[m.decided] ? " · " + DECIDED[m.decided] : "")) : "";
  return `<article class="cup-match ${m.winner ? "is-done" : ""}" data-match="${m.id}">${side(m.a)}${side(m.b)}${note ? `<small>${note}</small>` : ""}</article>`;
}
// The whole road to the final, like a wall chart: two wings, empty boxes until a player gets there.
function bracketTree(c) {
  const first = "r" + c.settings.size, rounds = ROUNDS.slice(ROUNDS.indexOf(first), -1), at = (r, slot) => c.matches.find((m) => m.stage === r && m.slot === slot);
  const count = (r) => Number(r.slice(1)) / 2;
  const name = (x, m) => !x ? `<div class="cup-seat is-empty"><b>?</b></div>` : `<div class="cup-seat pot-${x.pot} ${m?.winner === x.id ? "is-win" : m?.winner ? "is-out" : ""}"><span dir="auto" title="${esc(x.name)}">${esc(shortName(x.name))}</span><small>${POTS[x.pot]}</small>${x.score !== undefined && m?.b ? `<em>${x.score}</em>` : ""}</div>`;
  // A place that is known before its round is drawn: the winner of the match that feeds it.
  const winnerOf = (r, slot) => { const m = at(r, slot); return m?.winner ? { ...(m.winner === m.a.id ? m.a : m.b), score: undefined } : null; };
  const box = (r, slot) => {
    const m = at(r, slot), prev = rounds[rounds.indexOf(r) - 1] || (r === "r2" ? rounds.at(-1) : null);
    const [a, b] = m ? [m.a, m.b] : prev ? [winnerOf(prev, 2 * slot - 1), winnerOf(prev, 2 * slot)] : [null, null];
    const t = m && titleOf(m);
    return `<div class="cup-box ${m?.winner && m.b ? "is-done" : ""}" ${m ? `data-match="${m.id}"` : ""}>${name(a, m)}${m && !m.b ? `<div class="cup-seat is-empty"><small>goes through</small></div>` : name(b, m)}${t && r !== "r2" ? `<i>👑 ${esc(t)}</i>` : ""}</div>`;
  };
  const col = (r, side) => { const n = count(r) / 2, from = side ? n + 1 : 1; return `<div class="cup-col">${Array.from({ length: n }, (_, i) => `<div class="cup-cell">${box(r, from + i)}</div>`).join("")}</div>`; };
  const labels = (side) => `<div class="cup-col is-names">${(side ? [4, 5, 6, 7] : [0, 1, 2, 3]).map((g) => `<div class="cup-cell"><b class="cup-group pot-${GROUPS[g]}">${groupName(g)}</b></div>`).join("")}</div>`;
  const heads = (side) => { const h = rounds.map((r) => `<span>${STAGES[r]}</span>`); return `<div class="cup-heads"><span></span>${(side ? h.reverse() : h).join("")}<span></span></div>`; };
  const wing = (side) => { const cols = [labels(side), ...rounds.map((r) => col(r, side))]; return `<div class="cup-wing2 ${side ? "is-right" : ""}" style="--cols:${rounds.length}">${(side ? cols.reverse() : cols).join("")}</div>`; };
  const champ = c.champion;
  return `<div class="cup-chart"><div class="cup-chartbody">${wing(0)}<div class="cup-mid"><small>CARDIO RESCUE CHAMPION</small><div class="cup-crown ${champ ? `pot-${champ.pot}` : "is-empty"}">${champ ? `<span dir="auto">${esc(champ.name)}</span><small>${POTS[champ.pot]}</small>` : "?"}</div><h4>Final</h4>${box("r2", 1)}<div class="cup-cupart" aria-hidden="true">🏆</div></div>${wing(1)}</div></div>`;
}
const levelCells = (r) => Object.keys(LEVELS).map((l) => `<td>${r.levels[l][0]}<small>/${r.levels[l][1]}</small></td>`).join("");

/* ================= phone ================= */
export function createCupGuest({ api, host, onChange }) {
  const st = { cup: null, loaded: false, err: "", busy: false, picked: null, seen: "", form: { name: "", pot: 0, code: "" }, mode: "", draft: {} };
  let offset = 0, timer = null, asked = 0;
  const now = () => Date.now() + offset;

  const ready = () => !!st.cup;
  const play = () => st.cup?.play || null;
  const mineAt = (p) => p.mine?.[p.i];
  // What this phone shows of the running round: soon -> open -> sent | late -> (review) ...
  function moment() {
    const p = play(); if (!p) return "";
    if (p.phase !== "q") return p.phase;
    return now() < p.opens ? "soon" : mineAt(p) !== undefined ? "sent" : now() < p.ends ? "open" : "late";
  }
  // The answer to a special question while it is being written; every question starts with a new one.
  function draft() {
    const p = play(), key = p.heat.id + ":" + p.i, q = p.question;
    if (st.draft.key !== key) st.draft = { key, text: "", order: [], near: q?.kind === "near" ? q.lo + Math.round((q.hi - q.lo) / q.step / 2) * q.step : 0 };
    return st.draft;
  }
  const written = () => { const p = play(), k = p?.question?.kind, d = k && draft(); return !k ? st.picked : k === "who" ? d.text.trim() || null : k === "near" ? d.near : d.order.length === p.question.options.length ? d.order : null; };
  const inQuestion = () => ["soon", "open"].includes(moment());
  const pending = () => ["ready", "sent", "late"].includes(moment());

  function take(data) {
    if (data.now) offset = data.now - Date.now();
    if (data.cup !== undefined) st.cup = data.cup;
    findOpenGroups(st.cup);
    const p = play(); if (data.saved && p?.heat.id === data.saved.heat) (p.mine ||= {})[data.saved.i] = data.saved.s;
    st.loaded = true;
  }
  // The live message carries the question itself, so the whole hall gets it at the same moment.
  function onPlay(p) {
    const was = play(), same = was?.heat.id === p.heat.id;
    if (same && p.v < was.v) return;
    if (!same || p.i !== was.i || p.phase !== was.phase) { st.picked = null; st.err = ""; }
    st.cup.play = { ...p, mine: same ? was.mine || {} : {} };
    if (p.question?.image) new Image().src = p.question.image;
    paint(); onChange?.();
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
    catch (e) { st.err = e.message; if (["closed", "late"].includes(e.code)) setTimeout(load, 300); return false; }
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
    if (p) box = playHtml(p, last);
    else if (c.champion) box = `<div class="cup-call is-gold"><h3>👑 ${esc(c.champion.name)}</h3><p>Cardio Rescue Cup champion · ${POTS[c.champion.pot]}</p></div>`;
    else if (last?.winner) box = last.winner === me.id ? `<div class="cup-call is-gold"><h3>${titleOf(last) ? "👑 " + esc(titleOf(last)) : "🎉 You're through!"}</h3><p>${STAGES[last.stage]} won. Your next match opens here.</p></div>` : `<div class="cup-call"><h3>Your run ends in the ${STAGES[last.stage].toLowerCase().replace(/s$/, "")}</h3><p>Stay with us: you still answer every round, and every correct answer counts.</p></div>`;
    else if (last) { const foe = last.a.id === me.id ? last.b : last.a; box = `<div class="cup-call"><h3>${STAGES[last.stage]}</h3><p>You play <b dir="auto">${esc(foe?.name)}</b> ${foe ? chip(foe.pot) : ""}</p><p>Keep this page open: the match opens here.</p></div>`; }
    else if (c.round) box = `<div class="cup-call"><h3>Keep playing!</h3><p>The knockout is on. Keep this page open: you answer every round too, and every correct answer counts.</p></div>`;
    else if (me.playoff_in) box = `<div class="cup-call is-gold"><h3>🎉 Through from the play-off!</h3><p>${ord(me.playoff_place)} in the play-off. Wait for the draw.</p></div>`;
    else if (me.playoff_place) box = `<div class="cup-call"><h3>${ord(me.playoff_place)} in the play-off</h3><p>The first ${c.seats} went through. Keep this page open: you answer every round too.</p></div>`;
    else if (me.direct && me.through) box = `<div class="cup-call is-gold"><h3>🎉 You are through!</h3><p>${POTS[me.pot]} has only ${plural(c.pots[me.pot - 1].players, "player")}, so you go straight to the knockout. Keep this page open: you answer the other years' questions too, and every correct answer counts.</p></div>`;
    else if (me.direct) box = `<div class="cup-call is-gold"><h3>🎉 Qualified!</h3><p>${ord(me.place)} in ${POTS[me.pot]}: straight to the knockout. Keep answering: every correct answer counts.</p></div>`;
    else if (me.playoff) box = `<div class="cup-call"><h3>${me.place ? `${ord(me.place)} in ${POTS[me.pot]}` : "One more chance"}</h3><p>You are in the <b>play-off</b> for the last ${plural(c.seats, "seat")}. Keep this page open.</p></div>`;
    else if (me.place) box = `<div class="cup-call"><h3>${ord(me.place)} in ${POTS[me.pot]}</h3><p>Keep this page open: you answer the other years' questions too.</p></div>`;
    else if (c.stage === "registration") box = `<div class="cup-call is-gold"><h3>✓ You have entered!</h3><p>Next: the draw on the big screen, then the questions, year by year. You answer them all!</p></div>`;
    else box = `<div class="cup-call"><h3>You are in the ${POTS[me.pot]} pot</h3><p>Top ${c.direct_per_pot} go straight to the knockout. Keep this page open: every round opens here, and you answer them all.</p></div>`;
    const rank = c.pot_rank?.length ? `<section class="cup-card"><h3>${chip(me.pot)} Qualifying ranking</h3><ol class="cup-rank">${c.pot_rank.map((r, i) => `<li class="${i < c.direct_per_pot ? "is-in" : ""} ${r.id === me.id ? "is-me" : ""}"><b>${i + 1}</b><span dir="auto">${esc(r.name)}</span><strong>${r.score}/${c.pot_count}</strong><small>${secs(r.ms)}</small></li>`).join("")}</ol></section>` : "";
    const rv = c.review, review = rv ? `<details class="cup-card cup-review"><summary>📖 My ${STAGES[rv.stage].toLowerCase()} answers · ${rv.score}/${rv.count}</summary><ol>${rv.items.map((x) => `<li class="${x.ok ? "ok" : "no"}"><p dir="auto">${esc(x.text)}</p>${x.ok ? "" : `<small>Your answer: ${x.yours ? esc(x.yours) : "none"}</small>`}<small>✓ ${esc(x.right)}</small></li>`).join("")}</ol></details>` : "";
    return seat + leagueHtml() + box + (c.stage === "registration" ? countsHtml() : "") + rank + review + follow();
  }
  // Shown only after the host reveals it.
  function leagueHtml() {
    const l = st.cup.league; if (!l) return "";
    const m = l.me, row = (r) => `<li class="${m?.id === r.id ? "is-me" : ""}"><b>${r.rank}</b><span dir="auto">${esc(r.name)}</span><strong>${r.points}</strong><small>${r.correct}/${r.tried} ✓</small></li>`;
    return `<section class="cup-card is-league"><h3>🏅 The League</h3>${m ? `<div class="cup-mine"><strong>${ord(m.rank)}</strong><span>of ${l.players} · <b>${m.points}</b> points<br>${m.correct} correct of ${m.tried} attempted</span></div><ul class="cup-levels">${Object.entries(LEVELS).map(([k, n]) => `<li><b>${m.levels[k][0]}<small>/${m.levels[k][1]}</small></b><span>${n}</span></li>`).join("")}</ul>` : ""}<ol class="cup-rank">${l.top.map(row).join("")}${m && m.rank > 10 ? row(m) : ""}</ol></section>`;
  }
  function follow() {
    const c = st.cup; if (!c.exists || c.stage === "registration") return "";
    const list = c.round ? c.matches.filter((m) => m.stage === c.round) : [];
    return `${list.length ? `<section class="cup-card"><h3>⚔ ${STAGES[c.round]}</h3><div class="cup-matches">${list.map((m) => matchCard(m, c.me?.id)).join("")}</div></section>` : ""}
      ${c.years.some((y) => y.points) ? `<section class="cup-card"><h3>🎓 Year Cup</h3>${yearTable(c.years)}</section>` : ""}`;
  }
  const racing = (p) => (p.who.ids ? p.who.ids.includes(st.cup.me.id) : p.who.playoff ? st.cup.me.playoff : p.who.pot === st.cup.me.pot);
  function playHtml(p, last) {
    const h = p.heat, on = moment(), mine = racing(p), foe = mine && last && isKo(h.stage) ? (last.a.id === st.cup.me.id ? last.b : last.a) : null, top = `<span class="cup-live">● LIVE</span>`;
    if (on === "ready") return `<div class="cup-call ${mine ? "is-gold" : ""}">${top}<h3>${heatName(h)}</h3>${mine ? `<p class="cup-race">⚔ This is YOUR round!</p>` : `<p><b>Play along!</b> This round is not yours, but every correct answer of yours counts too.</p>`}${foe ? `<p>You play <b dir="auto">${esc(foe.name)}</b> ${chip(foe.pot)}</p>` : ""}<p>${plural(h.count, "question")} · ${h.seconds} s each. ${p.special === "case" ? `It ends with <b>${KINDS.case}</b>: one patient, and the last decision counts double.` : p.special ? `The last one is special: <b>${KINDS[p.special]}</b>` : ""} They open here and on the big screen together. ${isKo(h.stage) ? "1 point per correct answer. If it is a draw: extra questions, and from the 3rd one the fastest wins." : "Most correct first, then the fastest!"}</p></div>`;
    if (on === "sent") return `<div class="cup-call">${top}<h3>✓ ${p.question.kind ? "Your answer" : "Answer " + LETTERS[mineAt(p)]} is locked</h3><p dir="auto">${esc(p.question.kind ? sayOf(p.question, mineAt(p)) : p.question.options[mineAt(p)])}</p><p>Look at the big screen: the next question opens here.</p></div>`;
    if (on === "late") return `<div class="cup-call">${top}<h3>⏱ Time is over</h3><p>No answer for this one. The next question opens here.</p></div>`;
    if (on === "rev" && p.question?.kind) {
      const q = p.question, m = mineAt(p), ok = p.right?.includes(st.cup.me.id);
      return `<div class="cup-call ${ok ? "is-right" : ""}">${top}<h3>${ok ? "✓ Correct!" : m === undefined ? "No answer" : "✗ Not this time"}</h3><p dir="auto">${esc(q.text)}</p>${m !== undefined && !ok ? `<p>Your answer: ${esc(sayOf(q, m))}</p>` : ""}<p><b>✓ ${esc(q.kind === "near" ? amount(q, p.key) : q.kind === "order" ? p.key.join(" → ") : p.key)}</b></p></div>`;
    }
    if (on === "rev" && p.question) { const m = mineAt(p); return `<div class="cup-call ${m === p.key ? "is-right" : ""}">${top}<h3>${m === p.key ? "✓ Correct!" : m === undefined ? "No answer" : "✗ Not this time"}</h3><p dir="auto">${esc(p.question.text)}</p>${m !== undefined && m !== p.key ? `<p>Your answer: ${LETTERS[m]}. ${esc(p.question.options[m])}</p>` : ""}<p><b>✓ ${LETTERS[p.key]}. ${esc(p.question.options[p.key])}</b></p></div>`; }
    return `<div class="cup-call">${top}<h3>🥁 The result…</h3><p>Look at the big screen!</p></div>`;
  }
  const numberOf = (p) => (p.extra ? `⚡ Extra question ${p.extra}` : `Question ${p.i + 1} of ${p.heat.count}`);
  function questionHtml() {
    const p = play(), q = p.question;
    if (moment() === "soon") return `<section class="cup-card cup-q is-soon"><p>${esc(heatName(p.heat))}</p><h3>${numberOf(p)}</h3><strong data-count="${p.opens}">${Math.max(1, Math.ceil((p.opens - now()) / 1000))}</strong>${q?.kind ? `<h3>${KINDS[q.kind]}</h3><p>${RULES[q.kind]}</p>` : q?.first ? `<h3>${KINDS.case}</h3><p>${RULES.case}</p>` : q?.double ? `<h3>Last decision: double points!</h3>` : ""}<p>Get ready…${p.extra >= 3 ? " Speed counts now!" : ""}</p></section>`;
    if (q.kind) return specialHtml(p, q);
    return `<section class="cup-card cup-q"><div class="cup-qtop"><span>${numberOf(p)}</span><b data-until="${p.ends}">${clock(p.ends - now())}</b></div>
      <div class="cup-time"><i id="cupBar"></i></div>${q.monitor ? monitorHtml(q.monitor) : ""}${q.double ? `<p class="cup-x2">Double points</p>` : ""}<h2 dir="auto">${esc(q.text)}</h2>${q.image ? `<img src="${esc(q.image)}" alt="Question image">` : ""}
      <div class="cup-options" role="radiogroup" aria-label="Choices">${q.options.map((o, i) => `<button type="button" role="radio" aria-checked="${st.picked === i}" data-pick="${i}"><b>${LETTERS[i]}</b><span dir="auto">${esc(o)}</span></button>`).join("")}</div>
      <button type="button" class="cup-go" data-cup="answer" ${st.picked === null || st.busy ? "disabled" : ""}>${st.busy ? "Sending…" : "Send answer"}</button>${err()}</section>`;
  }

  function specialHtml(p, q) {
    const d = draft(), big = q.step * ((q.hi - q.lo) / q.step > 40 ? 10 : 5), body = q.kind === "who"
      ? `<ol class="cup-clues">${q.options.map((c, i) => `<li data-clue="${p.opens + i * q.every}" class="${now() >= p.opens + i * q.every ? "is-on" : ""}" dir="auto">${esc(c)}</li>`).join("")}</ol>
        <label for="cupWho">I am… <small id="cupWorth"></small></label><input id="cupWho" maxlength="60" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" placeholder="Write your answer" value="${esc(d.text)}"><p class="cup-only"><b>Full name</b> or <b>standard abbreviation</b> only. One try!</p>`
      : q.kind === "order"
      ? `<p class="cup-small">Tap them in the right order. Tap again to remove.</p><div class="cup-options">${q.options.map((o, i) => { const n = d.order.indexOf(i) + 1; return `<button type="button" data-ord="${i}" aria-checked="${n > 0}"><b>${n || ""}</b><span dir="auto">${esc(o)}</span></button>`; }).join("")}</div>`
      : `<output class="cup-near" id="cupNearN">${esc(amount(q, d.near))}</output><input type="range" id="cupNear" min="${q.lo}" max="${q.hi}" step="${q.step}" value="${d.near}" aria-label="Your number"><div class="cup-plus">${[-big, -q.step, q.step, big].map((x) => `<button type="button" data-add="${x}">${x > 0 ? "+" : "−"}${Math.abs(x)}</button>`).join("")}</div><p class="cup-only">The closest wins. Exactly right counts <b>double</b>!</p>`;
    return `<section class="cup-card cup-q is-special"><div class="cup-qtop"><span>${KINDS[q.kind]}</span><b data-until="${p.ends}">${clock(p.ends - now())}</b></div><div class="cup-time"><i id="cupBar"></i></div>
      ${q.kind === "who" ? "" : `<h2 dir="auto">${esc(q.text)}</h2>`}${body}<button type="button" class="cup-go" data-cup="answer" ${written() === null || st.busy ? "disabled" : ""}>${st.busy ? "Sending…" : "Send answer"}</button>${err()}</section>`;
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
    st.seen = moment();
    const typing = document.activeElement?.id, caret = ["cupName", "cupFirst", "cupWho"].includes(typing) ? document.activeElement.selectionStart : 0;
    if (!st.loaded) host.innerHTML = `<p class="lp-loading">${st.err ? esc(st.err) : "Opening the Cup…"}</p>`;
    else if (!st.cup || (!st.cup.exists && !st.cup.me)) host.innerHTML = `${crest("Coming soon")}`;
    else host.innerHTML = `<div class="cup-phone">${st.cup.me?.entered && inQuestion() ? questionHtml() : screen()}</div>`;
    if (["cupName", "cupFirst", "cupCode", "cupWho"].includes(typing)) { const i = document.getElementById(typing); i?.focus(); if (typing !== "cupCode") i?.setSelectionRange(caret, caret); else i?.setSelectionRange(i.value.length, i.value.length); }
    tick(); runMonitors();
  }
  function tick() {
    host.querySelectorAll("[data-until]").forEach((n) => { n.textContent = clock(Number(n.dataset.until) - now()); });
    host.querySelectorAll("[data-count]").forEach((n) => { n.textContent = Math.max(1, Math.ceil((Number(n.dataset.count) - now()) / 1000)); });
    if (moment() !== st.seen && !st.busy) { paint(); onChange?.(); return; } // the question opened, or its time is over
    host.querySelectorAll("[data-clue]").forEach((n) => n.classList.toggle("is-on", now() >= Number(n.dataset.clue)));
    const worth = document.getElementById("cupWorth"); if (worth) worth.textContent = `a right answer now: ${plural(worthOf(play().question, Math.max(0, host.querySelectorAll("[data-clue].is-on").length - 1)), "point")}`;
    const p = play(), bar = document.getElementById("cupBar"); if (!bar || !p) return;
    const left = p.ends - now(); bar.style.width = Math.max(0, Math.min(100, (100 * left) / (p.ends - p.opens))) + "%"; bar.classList.toggle("is-low", left < 6000);
  }

  host.addEventListener("input", (e) => { if (["cupName", "cupFirst"].includes(e.target.id)) st.form.name = e.target.value; if (e.target.id === "cupCode") st.form.code = e.target.value;
    if (e.target.id === "cupWho") { draft().text = e.target.value; ready4send(); }
    if (e.target.id === "cupNear") nearIs(Number(e.target.value)); });
  const ready4send = () => { const b = host.querySelector('[data-cup="answer"]'); if (b) b.disabled = st.busy || written() === null; };
  const nearIs = (n) => { const q = play()?.question; if (q?.kind !== "near") return; draft().near = Math.min(q.hi, Math.max(q.lo, n)); host.querySelector("#cupNearN").textContent = amount(q, draft().near); host.querySelector("#cupNear").value = draft().near; };
  const sendAnswer = () => { const p = play(), selected = moment() === "open" ? written() : null; if (selected !== null && !st.busy) void send({ action: "cup_answer", heat: p.heat.id, i: p.i, selected }); };
  host.addEventListener("keydown", (e) => { if (e.target.id === "cupWho" && e.key === "Enter" && !e.isComposing) { e.preventDefault(); sendAnswer(); } });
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
    else if (b.dataset.ord !== undefined && !st.busy) { const o = draft().order, i = Number(b.dataset.ord), n = o.indexOf(i); n < 0 ? o.push(i) : o.splice(n, 1); paint(); }
    else if (b.dataset.add) nearIs(draft().near + Number(b.dataset.add));
    else if (b.dataset.cup === "answer") sendAnswer();
  });
  timer = setInterval(() => {
    tick();
    // Safety net if a live message was missed: ask now and then, never while a question is open. Without the live
    // connection the phone asks every few seconds.
    const every = st.live?.() === false ? 3000 : 15000;
    if (document.visibilityState === "visible" && moment() !== "open" && !st.busy && st.shown?.() && Date.now() - asked > every) void load();
  }, 200);

  return {
    load, inQuestion, pending, ready,
    // A live message: the running question, or only a nudge. After a nudge the phones ask at slightly different moments.
    onNudge: (m) => { if (m?.now) offset = m.now - Date.now(); if (m?.play && st.cup) { if (st.cup.me?.entered) onPlay(m.play); } else setTimeout(load, Math.random() * 900); },
    attach: ({ shown, live }) => { st.shown = shown; st.live = live; },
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
const BANK_PARTS = { "year 1": ["q", 1], "year 2": ["q", 2], "year 3": ["q", 3], "year 4": ["q", 4], "year 5": ["q", 5], "intern 1": ["q", 6], "intern 2": ["q", 7], "play-off": ["p", 0], "round of 32": ["r32", 0], "round of 16": ["r16", 0], "round of 8": ["r8", 0], "round of 4": ["r4", 0], final: ["r2", 0], "who am i?": ["r16", 0, "who"], arrange: ["r8", 0, "order"], "closest number": ["r4", 0, "near"], "save the patient": ["r2", 0, "case"] };
// The special questions: a numbered question, then lines such as "Clue: ...", "Answers: a | b", "Step: ...", "Number: 120".
export function parseSpecial(kind, text) {
  const out = []; let q = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim(), m = line.match(/^(clue|answers?|step|number|range|jump|unit|top|monitor|after|then)\s*:\s*(.+)$/i), n = line.match(/^\d+\s*[).:\-]\s*(.+)$/), o = kind === "case" && line.match(/^[A-F]\)\s*(.+)$/);
    if (n) { q = { kind, question: n[1], clues: [], answers: [], steps: [], number: "", lo: "", hi: "", step: 1, unit: "", top: "", choices: [], monitor: "", after: "", then: "" }; out.push(q); continue; }
    if (o && q) { q.choices.push(o[1]); continue; }
    if (!m || !q) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (kind === "case" && k === "answer") { const i = "ABCDEF".indexOf(v[0].toUpperCase()); if (q.choices[i]) q.choices[i] += " ✓"; continue; }
    if (k === "clue") q.clues.push(v); else if (k.startsWith("answer")) q.answers.push(...v.split("|").map((x) => x.trim()).filter(Boolean)); else if (k === "step") q.steps.push(v);
    else if (k === "number") q.number = Number(v); else if (k === "jump") q.step = Number(v); else if (["unit", "top", "monitor", "after", "then"].includes(k)) q[k] = v;
    else { const r = v.match(/(-?\d+)\s*(?:to|-)\s*(-?\d+)/i); if (r) { q.lo = Number(r[1]); q.hi = Number(r[2]); } }
  }
  return out;
}
export function parseBank(text) {
  const parts = []; let p = null;
  for (const line of String(text).split(/\r?\n/)) {
    const h = line.match(/^\s*===\s*(.+?)\s*===\s*$/);
    if (h) { const at = BANK_PARTS[h[1].toLowerCase()]; parts.push(p = { name: h[1], stage: at?.[0], pot: at?.[1], kind: at?.[2], lines: [line] }); } else p?.lines.push(line);
  }
  return parts.map((x) => ({ ...x, text: x.lines.join("\n"), questions: x.kind ? parseSpecial(x.kind, x.lines.slice(1).join("\n")) : parseQuestions(x.lines.slice(1).join("\n")) }));
}

export function createCupAdmin({ api, mediaToken, linkOf, qrSvg }) {
  const st = { cup: null, tab: "stage", err: "", busy: false, bank: null, set: { stage: "q", pot: 1 }, sent: "", heard: "", edit: null, paste: null, find: "", show: null, form: null, league: null };
  let dlg = null, poll = null, offset = 0, clockT = null;
  const now = () => Date.now() + offset;

  function take(data) { if (data.now) offset = data.now - Date.now(); st.cup = data.cup; findOpenGroups(st.cup); }
  const same = () => JSON.stringify({ ...st.cup, now: 0 });
  async function load(quiet) {
    const before = quiet ? same() : "";
    try { take(await api("GET", null, "&cup=1")); st.err = ""; }
    catch (e) { if (!quiet || !st.cup) st.err = e.message; }
    if (!dlg?.open || st.show) return;
    // Quiet refreshes redraw only the stage, and only when something changed (keeps scrolling and typing). While a
    // question is on the screen only its numbers move.
    if (!quiet || (st.tab === "stage" && same() !== before && !patchShow())) paint();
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
  const rankList = (rows, h, n = 99) => `<ol class="cup-rank is-final">${rows.slice(0, n).map((r, i) => `<li class="${r.direct ? "is-in" : ""}"><b>${i + 1}</b><span dir="auto">${esc(r.name)}</span><strong>${r.score}/${h.count}</strong><small>${secs(r.ms)}</small></li>`).join("")}${rows.length > n ? `<li class="cup-more">+ ${rows.length - n} more</li>` : ""}</ol>`;

  /* ---------- the running round: question, percentages, matches ---------- */
  const toldKey = (o) => o.heat.id + ":" + o.i;
  const showMoment = (o) => (o.phase !== "q" ? o.phase : o.over ? (st.told !== toldKey(o) ? "held" : st.level === toldKey(o) ? "level" : "over") : now() < o.opens ? "soon" : now() < o.ends ? "open" : "closing");
  const drawnShow = () => { const o = st.cup?.on; return o ? [o.heat.id, o.v, showMoment(o)].join() : ""; };
  const sideHtml = (m, x, left = null) => `<div class="cup-duel-side pot-${x.pot}"><span dir="auto">${esc(x.name)}</span><small>${POTS[x.pot]} <i data-sent="${x.id}">${x.sent && !left ? "✓ answered" : ""}</i></small>${left?.reveal ? saidHtml(left.reveal, x) : ""}</div>`;
  // After a special question: what this player answered. A refused spelling can be accepted here.
  const markBtn = (text, ok, label) => btn("mark", label, "is-small is-mark", `data-text="${esc(text)}" data-ok="${ok ? 1 : ""}"`);
  const saidHtml = (r, x) => {
    const e = r.said[x.id], o = st.cup.on, k = o.question.kind; if (!e) return `<p class="cup-said is-no">no answer</p>`;
    const mark = k === "near" ? (e.ok ? "· 🎯 exactly right, x2" : isTop(o.question, e.s) || isTop(o.question, o.reveal.key) ? "· not exact" : `· off by ${amount(o.question, e.d)}`) : e.ok ? `✓ ${k === "who" ? plural(e.p, "point") : "right"} · ${secs(e.ms)}` : k === "order" ? "✗ wrong order" : "✗";
    return `<p class="cup-said ${e.ok ? "is-ok" : k === "near" ? "" : "is-no"}">${k === "order" ? "" : `<b dir="auto">${esc(e.text)}</b> `}${mark}</p>${k === "who" && !o.extra && o.phase === "q" ? (e.ok ? (e.m ? markBtn(e.text, false, "↩ Undo") : "") : markBtn(e.text, true, "✓ Mark it correct")) : ""}`;
  };
  function specialShow(o, over, rev) {
    const q = o.question, r = over && o.reveal, on = (i) => over || o.over || now() >= o.opens + i * q.every;
    if (q.kind === "who") return `<div class="cup-sp"><h2>${r ? `I am <b dir="auto">${esc(r.key)}</b>` : "Who am I?"}</h2>${r ? "" : `<p class="cup-only">✍️ Full name or standard abbreviation only · one try</p>`}<ol class="cup-spclues">${q.options.map((c, i) => `<li ${over || o.over ? "" : `data-clue="${o.opens + i * q.every}"`} class="${on(i) ? "is-on" : ""}"><b class="is-pts">${worthOf(q, i)}<small>${worthOf(q, i) > 1 ? "POINTS" : "POINT"}</small></b><span dir="auto">${esc(c)}</span></li>`).join("")}</ol></div>`;
    if (q.kind === "order") return `<div class="cup-sp"><h2 dir="auto">${esc(q.text)}</h2><ol class="cup-spsteps ${r ? "is-key" : ""}">${(r ? r.key : q.options).map((x, i) => `<li style="--i:${i}"><b>${r ? i + 1 : "?"}</b><span dir="auto">${esc(x)}</span></li>`).join("")}</ol></div>`;
    const at = (n) => (100 * (n - q.lo)) / (q.hi - q.lo), two = r && !rev && o.matches ? [o.matches[0].a, o.matches[0].b] : [];
    return `<div class="cup-sp"><h2 dir="auto">${esc(q.text)}</h2>${r ? `<strong class="cup-spn">${esc(amount(q, r.key))}</strong>` : ""}<div class="cup-line ${r ? "is-key" : ""}"><span>${esc(amount(q, q.lo))}</span><span>${esc(amount(q, q.hi))}</span>${r ? `<u style="left:${at(r.key)}%"></u>` : ""}${two.map((x, i) => (r.said[x.id] ? `<div class="pot-${x.pot} ${i ? "is-low" : ""}" style="left:${at(r.said[x.id].s)}%"><small dir="auto">${esc(firstOf(x.name))}</small><b>${isTop(q, r.said[x.id].s) ? esc(q.top) : r.said[x.id].s}</b></div>` : "")).join("")}</div></div>`;
  }
  // The other answers of the hall that were refused: they count for the League only.
  const othersHtml = (r) => (r?.others.length ? `<details class="cup-others"><summary>Other answers in the hall · ${r.others.length}</summary><div>${r.others.map((x) => `<span class="${x.ok ? "is-ok" : ""}"><b dir="auto">${esc(x.text)}</b> × ${x.n} ${markBtn(x.text, !x.ok, x.ok ? "↩ Undo" : "✓ Correct")}</span>`).join("")}</div></details>` : "");
  // In extra questions only the matches still being played are on the screen.
  const playing = (o) => (o.phase === "q" && o.extra ? o.matches.filter((m) => !m.winner || m.extras >= o.extra) : o.matches);
  // The score stays secret, also from the host's own screen, until the winner is announced.
  const duels = (o) => `<div class="cup-duels n${playing(o).length}">${playing(o).map((m) => `<article class="cup-duel">${sideHtml(m, m.a, told(o))}<div class="cup-duel-score"><b>VS</b>${o.phase === "q" && o.over && o.asked >= o.heat.count ? `<em>FULL TIME</em>` : ""}</div>${sideHtml(m, m.b, told(o))}</article>`).join("")}</div>`;
  const told = (o) => (o.reveal && showMoment(o) === "over" ? o : null);
  function patchShow() {
    const o = st.cup.on; if (!o || drawnShow() !== st.painted) return false;
    const a = dlg.querySelector("#cupAns"); if (a) a.textContent = o.answered;
    for (const m of o.matches || []) for (const x of [m.a, m.b]) {
      const t = dlg.querySelector(`[data-sent="${x.id}"]`);

      if (t) t.textContent = x.sent && !told(o) ? "✓ answered" : "";
    }
    return true;
  }
  function showHtml(o) {
    const h = o.heat, ko = isKo(h.stage), on = showMoment(o), q = o.question, last = o.asked >= h.count, pot = h.stage === "q" ? h.pot : ["r32", "r16"].includes(h.stage) ? GROUPS[h.pot - 1] : 0;
    const num = o.extra ? `⚡ Extra question ${o.extra}` : `Question ${o.i + 1}<small> / ${o.phase === "rev" ? o.asked : h.count}</small>`;
    const step = (to, label, cls = "is-main is-big", more = "") => btn("step", label, cls, `data-to="${to}" ${more}`);
    const cancel = btn("cancel-round", "✕ Cancel this round", "is-small is-quiet");
    const head = (mid, right = "") => `<header class="cup-qhead"><b class="cup-tag pot-${pot}">${heatName(h)}</b><strong>${mid}</strong><div>${right}</div></header>`;
    if (on === "ready") {
      const seats = h.stage === "q" ? st.cup.direct_per_pot : st.cup.seats;
      return `<div class="cup-live-q is-ready pot-${pot}"><small>${ko ? "KNOCKOUT" : h.stage === "p" ? "LAST CHANCE" : "QUALIFYING"}</small><h2>${heatName(h)}</h2><p>${plural(h.count, "question")} · ${h.seconds} s each · ${ko ? `1 point per correct answer. ${o.special === "case" ? `It ends with <b>${KINDS.case}</b>: one patient, and the last decision counts double. ` : o.special ? `The last one is special: <b>${KINDS[o.special]}</b> ` : ""}Draw? Extra questions; from the 3rd, the fastest wins` : `most correct, then fastest: the best <b>${seats}</b> go to the knockout`}. <b>Everyone answers!</b></p>
        ${ko ? duels(o) : `<ul class="cup-cast">${o.players.slice(0, 32).map((p) => `<li class="pot-${p.pot}" dir="auto">${esc(shortName(p.name))}</li>`).join("")}${o.players.length > 32 ? `<li>+ ${o.players.length - 32} more</li>` : ""}</ul>`}</div><div class="cup-actions">${step("next", "▶ Question 1")}${cancel}</div>`;
    }
    if (on === "soon") return `<div class="cup-live-q is-soon">${head("")}<h2>${q?.kind ? KINDS[q.kind] : q?.first ? KINDS.case : q?.double ? "The last decision" : num}</h2>${q?.kind || q?.first ? `<p class="cup-rule">${RULES[q.kind || "case"]}</p>` : q?.double ? `<p class="cup-rule"><b>Double points!</b></p>` : ""}${o.extra ? `<p class="cup-duo">${playing(o).map((m) => `<span dir="auto">${esc(shortName(m.a.name))}</span> vs <span dir="auto">${esc(shortName(m.b.name))}</span>`).join("<br>")}</p>` : ""}${o.extra >= 3 ? "<p>From now on, speed decides!</p>" : ""}<strong class="cup-count" data-count="${o.opens}">3</strong></div>`;
    // Full time: every match is a draw or over. Nobody hears yet who won.
    const go = () => (o.spare ? step("extra", `⚡ Go to extra question ${o.next_extra}`) : `<p class="cup-note">No spare question is left. Add one in the Questions tab, or:</p>${step("rank", "Decide by the qualifying rank", "is-main", `data-force="1"`)}`);
    if (on === "level") {
      const list = playing(o), lv = list.filter((m) => !m.winner), n = lv.length;
      return `<div class="cup-live-q is-ready is-level pot-${pot}"><small>${heatName(h)}</small><h2>Full time!</h2>
        <div class="cup-duels n${list.length}">${list.map((m) => `<article class="cup-duel ${m.winner ? "is-end" : "is-tie"}">${sideHtml(m, m.a)}<div class="cup-duel-score"><b>${m.winner ? "GAME<br>OVER" : "DRAW"}</b></div>${sideHtml(m, m.b)}</article>`).join("")}</div>
        <p>${n ? `${lv.map((m) => `<b dir="auto">${esc(shortName(m.a.name))}</b> and <b dir="auto">${esc(shortName(m.b.name))}</b>`).join(", ")}: get ready for ${o.extra ? "another" : "an"} extra question. ${o.next_extra >= 3 ? "<br><b>Now speed counts: if both are right, the fastest wins!</b>" : "The first to lead wins."}` : `We have ${o.matches.length > 1 ? "the winners" : "a winner"}. Who is it?`.replace("the winners. Who is it?", "the winners. Who are they?")}</p></div><div class="cup-actions">${n ? go() : step("rank", "🏁 Show the winner") + step("review", "📖 Review the answers", "")}${cancel}</div>`;
    }
    if (on === "rank") return `<div class="cup-live-q is-ready pot-${pot}"><small>RESULT</small><h2>${heatName(h)}</h2></div><div class="cup-actions">${btn("result", "🎬 Show the result", "is-main is-big")}${cancel}</div>`;
    const over = on === "over" || on === "rev", held = on === "held", shut = over || held, sum = o.answered || 0, sp = q.kind, pct = (i) => (sum ? Math.round((100 * o.counts[i]) / sum) : 0), rev = on === "rev", next = over && o.next, key = next ? next.key : rev ? o.key : null;
    const right = shut ? `<span class="cup-of"><b>${sum}</b>/${o.everyone} answered</span>` : `<span class="cup-of"><b id="cupAns">${o.answered}</b>/${o.everyone} answered</span><b class="cup-bigclock" data-secs="${o.ends}">${Math.max(0, Math.ceil((o.ends - now()) / 1000))}</b>`;
    const opts = `<div class="cup-qopts ${q.options.some((x) => x.length > 60) ? "is-long" : ""}">${q.options.map((x, i) => `<div class="cup-qopt c${i} ${key !== null ? (i === key ? "is-key" : "is-not") : ""}">${over ? `<u style="--w:${pct(i)}%"></u>` : ""}<b>${LETTERS[i]}</b><span dir="auto">${esc(x)}</span>${over ? `<em>${pct(i)}%<small>${o.counts[i]}</small></em>` : ""}</div>`).join("")}</div>`;
    const acts = held ? btn("told", q.monitor ? "🫀 What happened to the patient?" : sp ? "📣 Show the answer" : "📊 Show the percentages", "is-main is-big") : !over ? (on === "open" ? step("stop", "⏹ Close the answers now", "") : "")
      : rev ? (o.i ? step("back", "◀", "") : "") + (o.i + 1 < o.asked ? step("next", "Next answer ▶") : step("rank", ko ? "🏁 Show the winner" : `🏆 Who qualified?`))
      : !last ? step("next", `▶ Question ${o.i + 2}`)
      : ko ? btn("level", "🏁 Full time ▶", "is-main is-big")
      : step("review", "📖 Review the answers") + step("rank", "🏆 Straight to the result", "");
    return `<div class="cup-live-q ${q.monitor ? "is-case" : ""} ${ko && !rev ? "has-duel" : ""} ${shut ? "is-over" : ""} ${held ? "is-held" : ""}">${head(rev ? `Review · ${num}` : held ? "⏱ Time is over" : num, right)}${shut ? "" : `<div class="cup-time"><i id="cupHostBar"></i></div>`}
      ${q.monitor ? monitorHtml(next ? next.monitor : q.monitor) : ""}${q.double && !shut ? `<p class="cup-x2">Double points</p>` : ""}${sp ? specialShow(o, over, rev) : `<div class="cup-qmain ${q.image ? "has-img" : ""}"><h2 dir="auto" class="${q.text.length > 150 ? "is-long" : ""}">${esc(q.text)}</h2>${q.image ? `<img src="${esc(q.image)}" alt="Question image">` : ""}</div>${opts}`}${next?.then ? `<p class="cup-then"><b>What happened?</b> <span dir="auto">${esc(next.then)}</span></p>` : ""}
      ${ko && !rev ? duels(o) : rev ? `<p class="cup-got">${sp ? (sum ? Math.round((100 * (o.reveal?.right || 0)) / sum) : 0) : pct(o.key)}% of the hall got it right</p>` : ""}${sp && over && !rev ? othersHtml(o.reveal) : ""}</div>${acts ? `<div class="cup-actions">${acts}${shut ? cancel : ""}</div>` : ""}`;
  }
  // The newest names, those who entered first; the rest are counted, so the screen always fits.
  const namesList = (p, max = 12) => { const all = p.names.map((n, i) => ({ n, here: p.here[i], i })).sort((a, b) => !!b.here - !!a.here || b.i - a.i); return `<ul class="cup-names">${all.slice(0, max).map((x) => `<li dir="auto" class="${x.here ? "is-here" : ""}">${esc(x.n)}</li>`).join("")}${all.length > max ? `<li class="cup-more">+ ${all.length - max} more</li>` : ""}</ul>`; };
  function potsHtml(c) {
    return `<div class="cup-pots">${c.pots.map((p) => `<section class="cup-pot pot-${p.pot}" data-potbox="${p.pot}"><header><h3>${POTS[p.pot]}</h3><b class="cup-num">${!c.drawn && c.entry_open ? `${p.arrived}<small>/${p.players}</small>` : p.players}</b></header>
      ${p.heat ? rankList(p.rank, p.heat, 8) : namesList(p)}
      ${p.through ? `<p class="cup-through">✓ Straight to the knockout</p>` : c.drawn && p.players && !p.heat ? btn("start-pot", "▶ Start", "is-small", `data-pot="${p.pot}"`) : ""}</section>`).join("")}</div>`;
  }
  const bracketHtml = (c) => bracketTree(c);
  // The Cup's own link and QR, separate from the lectures and CardioCoin.
  const shareHtml = (c) => (c.join_code ? `<div class="cup-share"><div class="cup-qr">${qrSvg(linkOf(c.join_code))}</div><div><small>CUP CODE</small><strong>${esc(c.join_code)}</strong><span>${esc(linkOf(c.join_code).replace(/^https?:\/\//, ""))}</span><div class="cup-sharebtns">${btn("copy", "🔗 Copy link", "is-small")}${btn("qr", "⬇ QR image", "is-small")}</div></div></div>` : "");
  function stageHtml() {
    const c = st.cup, big = (title, sub = "") => `<div class="cup-title"><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>`;
    if (c.on) return showHtml(c.on);
    // The Year Cup has its own page, so no page needs scrolling.
    if (st.years) return `${big("🎓 Year Cup", "Average of the best 5 in qualifying + 10 per knockout win")}<section class="cup-yearbox">${yearTable(c.years)}</section><div class="cup-actions">${btn("years", "◀ Back", "is-main is-big")}</div>`;
    const years = c.years.some((y) => y.points) ? btn("years", "🎓 Year Cup") : "";
    if (c.stage === "registration") {
      const n = c.entry_open ? c.arrived : c.total;
      const hint = n && n < c.settings.size ? `<p class="cup-note">${plural(n, "player")} ${c.entry_open ? "entered" : "registered"} for a bracket of ${c.settings.size}. With fewer than ${c.settings.size}, choose a smaller bracket in Settings.</p>` : "";
      const sub = c.entry_open ? "Cup day! Scan, then enter your <b>first name</b>, <b>year</b> and <b>player code</b>." : c.reg_open ? "Scan, write your <b>full name</b>, choose your <b>year</b> and keep your <b>player code</b>." : "Registration is closed. The entry opens on cup day.";
      return `${big(c.entry_open ? "Enter the Cup" : "Register now", sub)}
        <div class="cup-reg">${shareHtml(c)}<div class="cup-total"><b>${c.total}</b><span>registered</span></div>${c.entry_open ? `<div class="cup-total is-in"><b>${c.arrived}</b><span>entered</span></div>` : ""}</div>${potsHtml(c)}${hint}
        <div class="cup-actions">${btn("reg", c.reg_open ? "Close registration" : "Open registration", c.reg_open || c.entry_open ? "" : "is-main", `data-open="${c.reg_open ? "" : 1}"`)}${btn("entry", c.entry_open ? "Close the entry" : "🎟 Cup day: open the entry", c.entry_open || c.reg_open ? "" : "is-main", `data-open="${c.entry_open ? "" : 1}"`)}${c.total ? btn("export", "⬇ Export the list") : ""}${c.entry_open && c.arrived > 1 ? btn("draw", "🎬 Start the draw", "is-main") : ""}</div>`;
    }
    if (c.stage === "pots" || c.stage === "qualifying") {
      const next = c.pots.find((p) => p.players && !p.heat && !p.through);
      return `${big("Qualifying", `Top <b>${c.direct_per_pot}</b> of each pot go straight to the knockout. The others play the <b>Play-off</b> for the last seats. <b>Everyone answers every round.</b>`)}${potsHtml(c)}
        <div class="cup-actions">${next ? btn("start-pot", `▶ ${c.pots.some((p) => p.heat) ? "Next" : "Start"}: ${POTS[next.pot]}`, "is-main is-big", `data-pot="${next.pot}"`) : ""}${c.stage === "pots" ? btn("replay-draw", "🎬 Play the draw again") + btn("undo", "Undo the draw") : ""}
        ${c.qualified ? (c.seats && c.playoff.players ? btn("start-p", `▶ Start the Play-off · ${c.playoff.players} for ${plural(c.seats, "seat")}`, "is-main") + btn("draw-skip", "Skip the play-off") : btn("draw-round", "🎬 Go to the draw!", "is-main is-big")) : ""}${years}${redo(c, "q")}</div>`;
    }
    if (c.stage === "playoff") {
      const h = c.playoff.heat;
      return `${big("The Play-off", `<b>${c.playoff.players}</b> players · <b>${plural(c.seats, "seat")}</b> left in the knockout`)}<div class="cup-wide">${rankList(c.playoff.rank, h, 16)}</div>
        <div class="cup-actions">${h?.closed ? btn("draw-round", "🎬 Go to the draw!", "is-main is-big") : ""}${years}${redo(c, "p")}</div>`;
    }
    const champ = c.champion ? `<div class="cup-champ"><span aria-hidden="true">🏆</span><small>CHAMPION</small><h2 dir="auto">${esc(c.champion.name)}</h2>${chip(c.champion.pot)}</div>` : "";
    const nx = c.next_unit, unit = nx && { stage: c.round, pot: nx }, opening = c.round === "r" + c.settings.size, after = ROUNDS[ROUNDS.indexOf(c.round) + 1];
    return `<div class="cup-ko">${champ || big(STAGES[c.round], c.round_done ? "Results are in!" : { r32: "Best against 4th, 2nd against 3rd, inside each year.", r16: "The winner is the champion of the year!", r8: "Champion against champion. A new title for each winner.", r4: "Two seats in the final.", r2: "One match. One champion." }[c.round])}</div>${bracketHtml(c)}
      <div class="cup-actions">${nx ? (c.round === "r2" ? btn("start-round", "▶ Kick off the final", "is-main is-big") + btn("final-film", "🎬 Opening film again") : btn("start-round", `▶ ${heatName(unit, false)}`, "is-main is-big") + btn("replay-round", "🎬 The draw film again")) : ""}${c.round_done && c.round !== "r2" ? btn("draw-round", c.round === "r4" ? "🎬 Go to the final!" : `🎬 Draw: ${STAGES[after]}`, "is-main is-big") : ""}${c.champion ? btn("league-show", c.league_shown ? "🏅 The League" : "🤫 Reveal the hidden League", "is-main is-big") + btn("league-csv", "⬇ Export the League") : ""}${years}${redo(c, c.round)}</div>`;
  }
  // Replaying is offered only for the stage that is on, before the next one exists.
  function redo(c, stage) {
    const heats = stage === "q" ? c.pots.map((p) => p.heat).filter(Boolean) : stage === "p" ? [c.playoff.heat].filter(Boolean) : c.round_heats;
    return heats.length ? `<select class="cup-redo" data-redo aria-label="Play again"><option value="">↺ Play again…</option>${heats.map((h) => `<option value="${h.id}">${heatName(h)}</option>`).join("")}</select>` : "";
  }

  /* ---------- questions, settings, players ---------- */
  const setLabel = (s, p) => STAGES[s] + (p ? " · " + POTS[p] : s === "q" || s === "p" ? "" : " · all years");
  function questionsHtml() {
    const c = st.cup, { stage, pot } = st.set, sp = c.settings[stage].x ? SPECIAL[stage] : "", story = sp === "case", each = story ? c.settings[stage].e : c.settings[stage].n - (sp ? 1 : 0), many = c.units[stage] || 1, need = each * many;
    const list = (st.bank || []).filter((q) => q.stage === stage && q.pot === pot && Array.isArray(q.options)), specials = (st.bank || []).filter((q) => q.stage === stage && !Array.isArray(q.options));
    const have = (s, p) => c.bank[s]?.[p] || 0;
    const tab = (s) => { const ok = s === "q" ? [1, 2, 3, 4, 5, 6, 7].every((p) => have(s, p) >= c.settings[s].n) : c.settings[s].x && SPECIAL[s] === "case" ? have(s, "x") >= 3 && have(s, 0) >= c.settings[s].e : have(s, 0) >= (c.settings[s].n - (c.settings[s].x ? 1 : 0)) * (c.units[s] || 1) && (!c.settings[s].x || have(s, "x") >= c.units[s]); return `<button type="button" data-setstage="${s}" aria-pressed="${s === stage}">${STAGES[s]}${ok ? " ✓" : ""}</button>`; };
    const pots = stage === "p" ? [0] : stage === "q" ? [1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
    const e = st.edit;
    return `<div class="cup-form"><div class="cup-seg">${Object.keys(STAGES).map(tab).join("")}</div>
      ${pots.length > 1 ? `<div class="cup-seg is-small">${pots.map((p) => `<button type="button" data-setpot="${p}" aria-pressed="${p === pot}">${p ? POTS[p] : "All years"} <small>${have(stage, p)}</small></button>`).join("")}</div>` : ""}
      ${stage !== "q" && stage !== "p" && !story ? `<p class="cup-note">The whole hall sees every question, so each match has its own: ${many > 1 ? `${many} ${stage === "r32" ? "years" : "matches"} × ${each}` : each}. Extra ones at the end are kept for draws. ${["r32", "r16"].includes(stage) ? "A year with its own full set uses that first." : ""}</p>` : ""}
      ${story ? "" : `<p class="cup-need ${list.length >= need ? "is-ok" : ""}">${setLabel(stage, pot)}: <b>${list.length}</b> of ${need} questions${list.length > need ? (isKo(stage) ? ` · ${list.length - need} spare for draws` : `. The first ${need} are used.`) : ""}</p>`}
      ${SPECIAL[stage] && !pot ? specialBank(SPECIAL[stage], specials, story ? 3 : many, !!sp) : ""}${story ? `<p class="cup-need ${list.length > each ? "is-ok" : ""}"><b>${list.length}</b> expert questions: ${each ? `the first ${each} open the final, before the patient. ` : ""}<b>${Math.max(0, list.length - each)}</b> kept for a draw</p>` : ""}
      ${st.paste !== null ? `<div class="cup-editor"><label>Paste questions<textarea id="cupPaste" rows="12" placeholder="1. First-line drug for stable narrow-complex SVT after vagal manoeuvres?&#10;A) Adenosine&#10;B) Digoxin&#10;C) Lidocaine&#10;D) Atropine&#10;Answer: A">${esc(st.paste)}</textarea></label><p id="cupPasteInfo" class="cup-note"></p><div class="cup-actions">${btn("paste-save", "Save all", "is-main")}${btn("cancel", "Cancel")}</div></div>`
      : e?.kind ? specialEditor(e) : e ? `<div class="cup-editor"><label>Question<textarea id="cupQ" rows="3" maxlength="1200" dir="auto">${esc(e.question)}</textarea></label>
        ${e.options.map((o, i) => `<div class="cup-opt"><input type="radio" name="cupKey" value="${i}" ${e.correct === i ? "checked" : ""} aria-label="Choice ${LETTERS[i]} is correct"><b>${LETTERS[i]}</b><input type="text" data-opt="${i}" maxlength="300" dir="auto" value="${esc(o)}" aria-label="Choice ${LETTERS[i]}"></div>`).join("")}
        <p class="cup-note">Mark the correct choice with the circle. The phones show the choices in this same order.</p>
        <label>Image <small>optional</small><input type="file" id="cupImg" accept="image/jpeg,image/png,image/webp"></label>${e.image_url ? `<div class="cup-img"><img src="${esc(e.image_url)}" alt="">${btn("noimg", "Remove image", "is-small")}</div>` : ""}
        <div class="cup-actions">${btn("q-save", "Save", "is-main")}${btn("cancel", "Cancel")}</div></div>`
      : `<div class="cup-actions">${btn("q-new", "+ Add question", "is-main")}${btn("paste", "📋 Paste many")}</div>`}
      <ol class="cup-qlist">${list.map((q) => `<li><div><p dir="auto">${q.image_url ? "🖼 " : ""}${esc(q.question)}</p><small>${q.options.map((o, i) => `<span class="${i === q.correct ? "is-key" : ""}">${LETTERS[i]}. ${esc(o)}</span>`).join(" ")}</small></div>${btn("q-edit", "✎", "is-small", `data-id="${q.id}" aria-label="Edit"`)}${btn("q-del", "🗑", "is-small", `data-id="${q.id}" aria-label="Delete"`)}</li>`).join("") || `<li class="cup-note">${st.bank ? "No questions here yet." : "Loading…"}</li>`}</ol></div>`;
  }
  // The special questions of this round: one for each match, in this order.
  function specialBank(kind, list, many, on) {
    const line = (x) => (kind === "who" ? `✓ ${x.answers.join(" · ")}` : kind === "order" ? x.steps.map((s, i) => `${i + 1}. ${s}`).join("  ") : kind === "case" ? `🖥 ${monText(x.m)}` : `✓ ${amount(x, x.n)} · from ${amount(x, x.lo)} to ${amount(x, x.hi)}`);
    return `<section class="cup-spbank"><h3>${KINDS[kind]} <small>${kind === "case" ? "one patient: the questions of the final, in this order" : "the last obligatory question of every match"}</small></h3><p class="cup-need ${on && list.length >= many ? "is-ok" : ""}">${on ? `<b>${list.length}</b> ${kind === "case" ? "decisions. The last one counts double." : `of ${many}. Match 1 takes the first, match 2 the second…`}` : "Switched off in Settings."}</p>
      <ol class="cup-qlist">${list.map((q) => `<li><div><p dir="auto">${esc(kind === "who" ? q.options.answers[0] : q.question)}</p><small>${kind === "who" ? q.options.clues.map((c, i) => `<span>${i + 1}. ${esc(c)}</span>`).join(" ") : kind === "case" ? q.options.choices.map((c, i) => `<span class="${i === q.correct ? "is-key" : ""}">${LETTERS[i]}. ${esc(c)}</span>`).join(" ") : ""}<span ${kind === "case" ? "" : `class="is-key"`}>${esc(line(q.options))}</span>${q.options.then ? `<span>→ ${esc(q.options.then)}</span>` : ""}</small></div>${btn("q-edit", "✎", "is-small", `data-id="${q.id}" aria-label="Edit"`)}${btn("q-del", "🗑", "is-small", `data-id="${q.id}" aria-label="Delete"`)}</li>`).join("")}</ol>${st.edit || st.paste !== null ? "" : btn("sp-new", kind === "case" ? "+ Add a decision" : `+ Add ${KINDS[kind]}`, "", `data-kind="${kind}"`)}</section>`;
  }
  const monText = (m) => (m ? [m.rh, m.hr || "-", m.bp || "-", m.sp || "-"].join(" | ") : "");
  const line1 = (e, k, label, max) => `<label>${label}<input type="text" data-sp="${k}" maxlength="${max}" dir="auto" value="${esc(e[k])}"></label>`;
  function specialEditor(e) {
    const area = (k, label, rows) => `<label>${label}<textarea data-sp="${k}" rows="${rows}" dir="auto">${esc(e[k].join("\n"))}</textarea></label>`, num = (k, label) => `<label>${label}<input type="number" data-sp="${k}" value="${esc(e[k])}"></label>`;
    return `<div class="cup-editor"><h3>${KINDS[e.kind]}</h3>${e.kind === "who" ? area("clues", "Clues, one on each line, from hard to easy", 4) + area("answers", "Accepted answers, one on each line. The first one is shown as the right answer. Capital letters, spaces, dots and small spelling mistakes do not matter.", 6)
      : `<label>Question<textarea data-sp="question" rows="2" maxlength="600" dir="auto">${esc(e.question)}</textarea></label>${e.kind === "order" ? area("steps", "Steps in the RIGHT order, one on each line. The phones show them mixed.", 5) : e.kind === "case" ? area("choices", "Choices, one on each line. Put ✓ (or *) at the end of the right one.", 4) + line1(e, "monitor", `Monitor: rhythm | heart rate | blood pressure | oxygen <small>rhythm: ${Object.keys(RHYTHMS).join(", ")}</small>`, 80) + line1(e, "then", "What happened next (shown after the answer)", 300) + line1(e, "after", "Monitor after the answer <small>optional, written the same way</small>", 80) : `<div class="cup-nums">${num("number", "Right number")}${num("lo", "Lowest")}${num("hi", "Highest")}${num("step", "Steps of")}<label>Unit<input type="text" data-sp="unit" maxlength="20" value="${esc(e.unit)}"></label>${line1(e, "top", "Name of the highest <small>optional, e.g. Forever</small>", 20)}</div>`}`}
      <div class="cup-actions">${btn("q-save", "Save", "is-main")}${btn("cancel", "Cancel")}</div></div>`;
  }
  function settingsHtml() {
    const s = st.form || st.cup.settings, k = s.size / 8;
    return `<div class="cup-form"><h3>Bracket</h3><div class="cup-seg">${[8, 16, 32].map((n) => `<button type="button" data-size="${n}" aria-pressed="${s.size === n}">${n} players</button>`).join("")}</div>
      <p class="cup-note">Best ${k} of each of the 7 years (${7 * k}) + ${k} from the Play-off = ${s.size}. A year with ${k} players or fewer goes straight through without qualifying, and its empty seats go to the Play-off.</p>
      <h3>Questions, time and level</h3><p class="cup-note">The level sets the League points for each correct answer: easy 1, intermediate 2, hard 3, expert 5.</p><table class="cup-table"><thead><tr><th>Stage</th><th>Questions</th><th>Seconds each</th><th>Level</th></tr></thead><tbody>${Object.keys(STAGES).map((x) => `<tr><th>${STAGES[x]}</th><td>${SPECIAL[x] === "case" && s[x].x ? `<input type="number" min="0" max="10" data-cfg="${x}.e" value="${s[x].e}" aria-label="Final: questions before the patient"> <small>+ the patient</small>` : `<input type="number" min="1" max="40" data-cfg="${x}.n" value="${s[x].n}" aria-label="${STAGES[x]} questions">`}</td><td><input type="number" min="5" max="300" data-cfg="${x}.s" value="${s[x].s}" aria-label="${STAGES[x]} seconds"></td><td><select data-cfg="${x}.l" aria-label="${STAGES[x]} level">${Object.entries(LEVELS).map(([v, n]) => `<option value="${v}" ${Number(v) === s[x].l ? "selected" : ""}>${n} · ${v}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table>
      <h3>Special questions</h3><p class="cup-note">In the rounds of 16, 8 and 4 it is the last of the questions above, one for every match. The final starts with ordinary questions, then follows one patient, with one question for each decision of the story.</p><div class="cup-seg">${Object.entries(SPECIAL).map(([x, k]) => `<button type="button" data-special="${x}" aria-pressed="${!!s[x].x}">${s[x].x ? "✓ " : ""}${STAGES[x]}: ${KINDS[k]}</button>`).join("")}</div>
      <p class="cup-note">⏱ With these numbers the whole Cup takes about <b id="cupTime">${lasts(s)}</b>.</p><div class="cup-actions">${btn("save-settings", "Save settings", "is-main")}</div>
      <p class="cup-note">A phone failed during a match? On the bracket, click the finished match to change its winner.</p>
      <h3>Start over</h3><p class="cup-note">Deletes the draw, all results and who has entered. Players, their codes and questions stay.</p><div class="cup-actions">${btn("reset", "Reset the Cup", "is-danger")}</div></div>`;
  }
  // Reading, answering, percentages and review, the result films, a draw now and then.
  function lasts(s) {
    const pots = st.cup.pots.filter((p) => p.players > s.size / 8).length, each = (x) => (x === "r2" && s.r2.x ? s.r2.e + (st.cup.bank.r2?.x || 7) : s[x].n) * (s[x].s + 13), ko = ROUNDS.filter((x) => Number(x.slice(1)) <= s.size);
    const total = pots * (each("q") + s.q.n * 11 + 45) + each("p") + s.p.n * 11 + 45 + ko.reduce((t, x) => t + (x === "r32" ? 8 : Number(x.slice(1)) / 2) * (each(x) + 55 + (s[x].x ? 20 : 0)) + 45, 0), m = Math.round(total / 300) * 5;
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
  }
  function playersHtml() {
    const q = st.find.toLowerCase(), rows = st.cup.players.filter((p) => !q || p.name.toLowerCase().includes(q));
    return `<div class="cup-form"><input type="search" id="cupFind" placeholder="Search a name" aria-label="Search a name" value="${esc(st.find)}"><p class="cup-note">On cup day a player enters with first name, year and this code. ✓ = already entered.</p>
      <div class="cup-actions">${btn("export", `⬇ Export the list (${st.cup.players.length})`, "is-main")}</div><ul class="cup-people">${rows.map((p) => `<li>${chip(p.pot)}<span dir="auto">${esc(p.name)}</span>${p.entered_at ? `<i class="cup-tick" title="Entered">✓</i>` : ""}<code>${esc(p.code)}</code>${btn("p-name", "✎", "is-small", `data-id="${p.id}" aria-label="Edit name"`)}<select data-year="${p.id}" aria-label="Year">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${n === p.pot ? "selected" : ""}>${POTS[n]}</option>`).join("")}</select>${btn("p-del", "🗑", "is-small", `data-id="${p.id}" aria-label="Remove"`)}</li>`).join("") || `<li class="cup-note">Nobody yet.</li>`}</ul></div>`;
  }

  function leagueTab() {
    const l = st.league; if (!l) return `<p class="cup-note">Loading…</p>`;
    const c = st.cup;
    return `<div class="cup-form is-wide"><div class="cup-title"><h2>🏅 The League</h2><p>${c.league_shown ? "Shown to the players." : "🤫 Hidden: only you see this page. The players do not know the ranking."} Easy 1 · Intermediate 2 · Hard 3 · Expert 5 points.</p></div>
      <div class="cup-actions">${btn("league-csv", "⬇ Export the League", "is-main")}${btn("league-load", "↻ Refresh")}${c.champion ? btn("league-toggle", c.league_shown ? "Hide it from the players" : "Reveal it to the players") : ""}</div>
      ${leagueTable(l)}</div>`;
  }
  const leagueTable = (l, n = 1000) => `<table class="cup-league"><thead><tr><th>#</th><th>Player</th><th>Year</th><th>Points</th><th>Correct</th><th>Attempted</th>${Object.values(LEVELS).map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${l.slice(0, n).map((r) => `<tr class="${r.rank <= 3 && r.points ? "is-top" : ""}"><td>${r.rank <= 3 && r.points ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</td><td dir="auto">${esc(r.name)}</td><td>${chip(r.pot)}</td><td><b>${r.points}</b></td><td>${r.correct}</td><td>${r.tried}</td>${levelCells(r)}</tr>`).join("") || `<tr><td colspan="10">Nobody has entered yet.</td></tr>`}</tbody></table>`;
  async function loadLeague() { try { st.league = (await api("GET", null, "&cup=league")).league; st.err = ""; } catch (e) { st.err = e.message; } paint(); return !st.err; }

  function paint() {
    if (!dlg?.open || st.show) return;
    const scroller = dlg.querySelector(".cup-body"), top = scroller?.scrollTop || 0, wasTab = dlg.dataset.tab;
    dlg.dataset.tab = st.tab;
    const tabs = [["stage", "🏆 Big screen"], ["questions", "📝 Questions"], ["settings", "⚙ Settings"], ["players", "👥 Players"], ["league", "🏅 League (private)"]];
    dlg.innerHTML = `<header class="cup-top"><strong class="cup-mark">CARDIO RESCUE <b>CUP 26</b></strong><nav>${tabs.map(([t, l]) => `<button type="button" data-tabto="${t}" aria-pressed="${t === st.tab}">${l}</button>`).join("")}</nav><button type="button" data-act="sound">🔊 Sound</button><button type="button" data-act="full" aria-label="Full screen">⛶</button><button type="button" data-act="exit" aria-label="Close">✕</button></header>
      <i class="cup-band" aria-hidden="true"></i><div class="cup-body is-${st.tab}">${st.err ? `<p class="cup-err" role="alert">${esc(st.err)}</p>` : ""}${!st.cup ? (st.err ? "" : "<p>Loading…</p>") : st.tab === "stage" ? stageHtml() : st.tab === "questions" ? questionsHtml() : st.tab === "settings" ? settingsHtml() : st.tab === "league" ? leagueTab() : playersHtml()}</div><div class="cup-show" hidden></div>`;
    const now1 = st.tab === "stage" ? drawnShow() : "";
    if (wasTab === st.tab && st.painted === now1) dlg.querySelector(".cup-body").scrollTop = top;
    st.painted = now1; tick(); fit(); runMonitors();
  }
  // A page of the big screen never scrolls: when it is taller than the screen, everything on it gets smaller.
  function fit() {
    const body = dlg?.querySelector(".cup-body.is-stage, .cup-body.is-settings"); if (!body) return;
    const parts = [...body.children].filter((x) => !x.matches(".cup-actions")), size = (z) => { for (const x of parts) x.style.zoom = z; };
    size(1); if (innerWidth < 900) return; // a phone or a small tablet scrolls as usual
    for (let z = 1; z > .4 && body.scrollHeight > body.clientHeight + 1; z -= .03) size(z);
  }
  /* ---------- where the sound comes out, and how loud ---------- */
  async function soundBox() {
    const d = document.createElement("dialog"); d.className = "cup-sound"; dlg.append(d);
    const draw = async (msg = "") => {
      const list = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) || []).filter((x) => x.kind === "audiooutput" && x.label && x.deviceId !== "communications"), can = sound.canChoose(), at = sound.get();
      d.innerHTML = `<h3>🔊 Sound</h3><p>Connected to the projector, but you want the sound from the laptop? Choose the laptop speakers here.</p>
        ${!can ? `<p class="cup-err">This browser cannot choose the speaker. Use Chrome or Edge, or choose it in Windows: click the speaker icon near the clock, then the arrow beside the volume.</p>` : list.length ? `<div class="cup-outs">${list.map((x) => `<button type="button" data-out="${esc(x.deviceId)}" aria-pressed="${(at.sink || "default") === x.deviceId}">${esc(x.label)}</button>`).join("")}</div>` : `<button type="button" class="cup-btn is-main" data-find>Show my speakers</button><p class="cup-note">The browser asks for the microphone once: it only then tells the names of the speakers. Nothing is recorded.</p>`}
        <label>Loudness <input type="range" min="1" max="4" step=".25" value="${at.loud}" data-loud></label><p class="cup-err" ${msg ? "" : "hidden"}>${esc(msg)}</p>
        <div class="cup-actions"><button type="button" class="cup-btn" data-test>▶ Test the sound</button><button type="button" class="cup-btn is-main" data-close>Done</button></div>`;
    };
    d.addEventListener("click", async (e) => {
      e.stopPropagation(); const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.close !== undefined) d.close(); else if (b.dataset.test !== undefined) cue("win");
      else if (b.dataset.find !== undefined) { try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); await draw(); } catch { await draw("The browser did not allow it. Click the icon beside the address, allow the microphone, and try again."); } }
      else if (b.dataset.out !== undefined) { const ok = await sound.choose(b.dataset.out); await draw(ok ? "" : "This speaker could not be opened."); if (ok) cue("hit"); }
    });
    d.addEventListener("input", (e) => { if (e.target.dataset.loud !== undefined) sound.louder(Number(e.target.value)); });
    d.addEventListener("cancel", (e) => e.stopPropagation()); d.addEventListener("close", (e) => { e.stopPropagation(); d.remove(); });
    await draw(); d.showModal();
  }

  /* ---------- the draw films ---------- */
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  function openShow(html) {
    st.show = { skip: false };
    const box = dlg.querySelector(".cup-show"); box.hidden = false; box.innerHTML = html + `<button type="button" class="cup-skip" data-act="skip">Skip ⏭</button><button type="button" class="cup-skip is-auto" data-act="auto" hidden>▶▶ Show all, one after another</button><button type="button" class="cup-skip is-main" data-act="go" hidden></button>`;
    return box;
  }
  function closeShow() { st.show = null; paint(); }
  // Waits for the host: nothing moves on by itself.
  // With `auto` the host may also let the rest come one after another.
  async function press(label, last, auto) {
    const run = st.show, b = dlg.querySelector(".cup-skip.is-main"); if (!run || !b || (run.skip && !last)) return;
    if (last) { run.skip = false; dlg.querySelector('.cup-skip[data-act="skip"]').hidden = true; }
    if (auto && run.auto) { await pause(1200); return; }
    const all = dlg.querySelector(".cup-skip.is-auto"); if (all) all.hidden = !auto;
    run.go = false; b.textContent = label; b.hidden = false;
    while (st.show === run && !run.go && !run.skip && dlg.open) await wait(50);
    b.hidden = true; if (all) all.hidden = true;
  }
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
    await press("Continue ▶", true); closeShow();
  }
  // The cinematic draw and the opening of the final: drawn live with the real names, with their own music.
  async function cinema(film, data) {
    const box = openShow(`<div class="cup-cinema"><canvas aria-label="Film"></canvas></div>`), run = st.show;
    try { await film(box.querySelector("canvas"), data, () => !!run.skip || !dlg.open); } catch (e) { console.error("cup film", e); run.skip = true; }
    if (!run.skip) await press("Continue ▶", true);
    closeShow();
  }
  const who = (s) => s && { name: s.name, year: POTS[s.pot], pot: s.pot };
  // Later rounds: a short draw, one ball for each match.
  const laterData = (c) => {
    const y = (g) => (GROUPS[g] ? groupName(g).toUpperCase() : "PLAY-OFF");
    return { short: true, title: STAGES[c.round], sub: { r16: "every winner is a champion of the year", r8: "champion against champion", r4: "two seats in the final" }[c.round],
      groups: c.matches.filter((m) => m.stage === c.round).map((m) => ({ pot: c.round === "r16" ? GROUPS[m.slot - 1] : 0, name: String(m.slot), ball: c.round === "r16" ? y(m.slot - 1) : `MATCH ${m.slot}`,
        head: c.round === "r16" ? (openGroups.has(m.slot - 1) ? "OPEN GROUP WINNER?" : GROUPS[m.slot - 1] ? `CHAMPION OF ${y(m.slot - 1)}?` : "PLAY-OFF CHAMPION?") : c.round === "r8" ? `${y(2 * m.slot - 2)}  v  ${y(2 * m.slot - 1)}` : `SEMI-FINAL ${m.slot}`, matches: [[who(m.a), who(m.b)]] })) };
  };
  const drawData = (c) => {
    const first = c.matches.filter((m) => m.stage === "r" + c.settings.size);
    const per = first.length ? Number(c.settings.size) / 16 : 1; // matches of one group in the first round
    return { groups: GROUPS.map((pot, g) => ({ pot, name: groupName(g), matches: c.settings.size === 8 ? first.filter((m) => m.slot === g + 1).map((m) => [who(m.a), who(m.b)]) : first.filter((m) => m.slot > g * per && m.slot <= (g + 1) * per).map((m) => [who(m.a), who(m.b)]) })).filter((g) => g.matches.length) };
  };
  const finalData = (c) => { const m = c.matches.find((x) => x.stage === "r2"), who = (s) => s && { name: s.name, year: POTS[s.pot], pot: s.pot, title: titleFor(c.matches.filter((x) => x.stage !== "r4"), s.id) }; const n = c.settings.size, road = [[n, "PLAYERS IN THE KNOCKOUT"], [16, "SURVIVED THE ROUND OF 32"], [8, "WERE CROWNED CHAMPIONS"], [4, "REACHED THE SEMI-FINALS"]].filter((x, i) => !i || x[0] < n); while (road.length < 4) road.unshift([c.arrived, "PLAYERS ENTERED"]); return { a: who(m.a), b: who(m.b), steps: road.slice(-4) }; };

  function roundFilm() {
    const c = st.cup;
    return c.round === "r2" ? cinema(finalFilm, finalData(c)) : cinema(drawFilm, c.round === "r" + c.settings.size ? drawData(c) : laterData(c));
  }

  // The result of a round. The phones learn it only after the hall has seen it; then the host goes on.
  async function resultFilm() {
    const o = st.cup.on, h = o.heat, ko = isKo(h.stage);
    if (ko) await winnersFilm(o); else await ranksFilm(o);
    if (!st.show) return;
    if (await send({ action: "cup_close_heat" })) await press("Continue ▶", true);
    closeShow();
  }
  // The four who qualify, from the last seat up to the first place.
  async function ranksFilm(o) {
    const h = o.heat, n = h.stage === "p" ? st.cup.seats : st.cup.direct_per_pot, top = o.rank.slice(0, n), next = o.rank[n];
    const box = openShow(`<div class="cup-film is-ranks pot-${h.pot}"><i class="cup-band" aria-hidden="true"></i><h2>${heatName(h)}</h2><p>${top.length ? "Who goes to the knockout?" : "Nobody answered in this round."}</p><ol>${top.map((r, i) => `<li data-place="${i + 1}"><b>${i + 1}</b><span dir="auto">?</span></li>`).join("")}</ol><footer></footer></div>`);
    if (top.length > 4) box.querySelector("ol").style.zoom = 4.4 / top.length;
    for (let i = top.length - 1; i >= 0; i--) {
      const r = top[i], li = box.querySelector(`[data-place="${i + 1}"]`);
      li.classList.add("is-next"); await press(`Reveal number ${i + 1} ▶`, false, true);
      if (!st.show?.skip) { li.classList.add("is-roll"); cue("roll"); await pause(i ? 1900 : 2600); if (!st.show?.skip) cue("hit"); }
      li.className = `is-on pot-${r.pot}`; li.innerHTML = `<b>${i + 1}</b><span dir="auto">${esc(r.name)}</span><small>${POTS[r.pot]}</small><strong>${r.score}/${h.count}<em>${secs(r.ms)}</em></strong>`;
    }
    await pause(700);
    if (!top.length) return;
    box.querySelector("p").textContent = `${plural(top.length, "player")} through to the knockout!`;
    if (next && h.stage === "q") box.querySelector("footer").innerHTML = `So close: <b dir="auto">${esc(next.name)}</b>, ${next.score}/${h.count}. The Play-off is the second chance.`;
    cue("win"); confetti();
  }
  // Each match: a roll of drums, then the score, the winner and the title together.
  async function winnersFilm(o) {
    const h = o.heat, list = o.matches, winners = list.map((m) => ({ m, w: m.winner === m.a.id ? m.a : m.b, l: m.winner === m.a.id ? m.b : m.a }));
    const box = openShow(`<div class="cup-film is-result"><i class="cup-band" aria-hidden="true"></i><h2>${heatName(h)}</h2><div id="cupFt"></div></div>`), ft = box.querySelector("#cupFt");
    for (const { m } of winners) {
      const sd = (x) => `<div class="cup-board-side pot-${x.pot}" data-side="${x.id}"><small>${LONG[x.pot]}</small><span dir="auto">${esc(x.name)}</span></div>`;
      ft.innerHTML = `<div class="cup-board">${sd(m.a)}<div class="cup-score"><small>FULL TIME</small><b class="is-secret">VS</b><em></em></div>${sd(m.b)}</div>`;
      await press("🥁 And the winner is…"); if (!st.show?.skip) cue("roll"); await pause(2300);
      const sc = ft.querySelector(".cup-score b"); sc.className = "is-shown"; sc.innerHTML = `${m.a.score}<i>–</i>${m.b.score}`;
      for (const x of [m.a, m.b]) ft.querySelector(`[data-side="${x.id}"]`).classList.add(x.id === m.winner ? "is-win" : "is-out");
      ft.querySelector("em").textContent = DECIDED[m.decided] || ""; if (!st.show?.skip) cue("hit");
      await press(m !== list.at(-1) ? "Next match ▶" : winners.length > 1 ? "The two winners ▶" : "Celebrate the winner ▶");
    }
    const t = titleOf(list[0]);
    box.querySelector("h2").textContent = t ? "" : "Through to the next round";
    ft.innerHTML = `<div class="cup-heroes n${winners.length}">${winners.map(({ m, w }) => `<section class="pot-${w.pot}"><i>${t ? (m.stage === "r2" ? "🏆" : "👑") : "✓"}</i><h3 dir="auto">${esc(w.name)}</h3><small>${LONG[w.pot]}</small>${t ? `<strong>${esc(titleOf(m))}</strong>` : ""}</section>`).join("")}</div>`;
    cue("win"); confetti(); if (h.stage === "r2") setTimeout(confetti, 3000);
  }
  // The League is revealed from the bottom of the top ten up to the first place.
  async function leagueFilm() {
    const l = st.league, top = l.filter((r) => r.tried).slice(0, 10);
    const box = openShow(`<div class="cup-film is-leaguefilm"><h2>🏅 The League</h2><p>Every answer of every player, in every round</p><ol id="cupLg"></ol></div>`), ol = box.querySelector("#cupLg");
    for (const r of [...top].reverse()) {
      await press(`Reveal number ${r.rank} ▶`, false, true); if (!st.show?.skip && r.rank <= 3) { cue("roll"); await pause(1900); cue("hit"); }
      ol.insertAdjacentHTML("afterbegin", `<li class="pot-${r.pot} ${r.rank <= 3 ? "is-top" : ""}"><b>${r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</b><span dir="auto">${esc(r.name)}</span><small>${POTS[r.pot]}</small><em>${r.correct}/${r.tried} correct</em><strong>${r.points}</strong></li>`);
    }
    if (st.show) { cue("win"); confetti(); await press("Close ✕", true); }
    closeShow();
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
  function exportLeague(l) {
    const cell = (v) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; }, champs = st.cup.matches;
    const lines = [["Rank", "Full name", "Year", "Points", "Correct answers", "Questions attempted", "Accuracy %", ...Object.values(LEVELS).flatMap((n) => [`${n} correct`, `${n} attempted`]), "Cup title"],
      ...l.map((r) => [r.rank, r.name, LONG[r.pot], r.points, r.correct, r.tried, r.tried ? Math.round((100 * r.correct) / r.tried) : "", ...Object.keys(LEVELS).flatMap((k) => r.levels[k]), titleFor(champs, r.id)])];
    save(new Blob(["\ufeff" + lines.map((x) => x.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), "cardio-rescue-cup-league.csv");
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
  const readEdit = () => { const e = st.edit; if (!e) return;
    if (e.kind) { for (const n of dlg.querySelectorAll("[data-sp]")) { const k = n.dataset.sp; e[k] = Array.isArray(e[k]) ? n.value.split("\n").map((x) => x.trim()).filter(Boolean) : ["question", "unit", "top", "monitor", "after", "then"].includes(k) ? n.value : n.value === "" ? "" : Number(n.value); } return; }
    e.question = dlg.querySelector("#cupQ").value; e.options = [...dlg.querySelectorAll("[data-opt]")].map((i) => i.value); const k = dlg.querySelector("[name=cupKey]:checked"); e.correct = k ? Number(k.value) : null; };
  const pasted = () => parseQuestions(dlg.querySelector("#cupPaste")?.value || "");
  const badOf = (list) => list.findIndex((q) => q.kind ? (q.kind === "who" ? q.clues.length < 2 || !q.answers.length : q.kind === "order" ? q.steps.length < 3 : q.kind === "case" ? q.choices.filter((x) => x.endsWith("✓")).length !== 1 || !q.monitor : [q.number, q.lo, q.hi].some((x) => x === "" || !Number.isFinite(x))) : !q.question || q.options.length < 2 || q.correct === null || q.correct >= q.options.length);

  async function act(name, b) {
    const c = st.cup;
    if (name === "exit") return dlg.close();
    if (name === "years") { st.years = !st.years; return paint(); }
    if (name === "sound") return soundBox();
    if (name === "told") { st.told = toldKey(c.on); return paint(); }
    if (name === "mark") return send({ action: "cup_mark", heat: c.on.heat.id, i: c.on.i, text: b.dataset.text, ok: !!b.dataset.ok });
    if (name === "level") { st.level = toldKey(c.on); return paint(); }
    if (name === "auto") { if (st.show) st.show.auto = st.show.go = true; return; }
    if (name === "go") { if (st.show) st.show.go = true; return; }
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
    if (name === "final-film") return roundFilm();
    if (name === "result") return resultFilm();
    if (name === "step") {
      const to = b.dataset.to;
      if (!await send({ action: "cup_step", heat: c.on.heat.id, v: c.on.v, to, force: !!b.dataset.force })) return;
      if (to === "rank" && st.cup.on?.phase === "rank") await resultFilm();
      return;
    }
    if (name === "cancel-round") { if (await askConfirm(`${heatName(c.on.heat)}: its answers are deleted and the round can be started again.`, { title: "Cancel this round?", icon: "✕", ok: "Cancel the round", cancel: "Keep playing", danger: true })) await send({ action: "cup_replay", heat: c.on.heat.id }); return; }
    if (name === "league-load") return loadLeague();
    if (name === "league-csv") { if (await loadLeague()) exportLeague(st.league); return; }
    if (name === "league-toggle") return send({ action: "cup_league", show: !c.league_shown });
    if (name === "league-show") {
      if (!c.league_shown && !await askConfirm("The ranking of all players appears here, and on every phone.", { title: "Reveal the League?", icon: "🏅", ok: "Reveal" })) return;
      if ((c.league_shown || await send({ action: "cup_league", show: true })) && await loadLeague()) await leagueFilm();
      return;
    }
    if (name === "start-p") return send({ action: "cup_start_heat", stage: "p" });
    if (name === "start-round") return send({ action: "cup_start_heat", stage: c.round, unit: c.next_unit });
    if (name === "draw-round" || name === "draw-skip") {
      if (name === "draw-skip" && !await askConfirm("The knockout starts with the direct qualifiers only.", { title: "Skip the play-off?", icon: "⏭", ok: "Skip" })) return;
      if (await send({ action: "cup_draw_round", skip_playoff: name === "draw-skip" })) await roundFilm(); return;
    }
    if (name === "replay-round") return roundFilm();
    if (name === "save-settings") { if (await send({ action: "cup_settings", settings: st.form || c.settings })) { st.form = null; paint(); await showNotice("Settings saved.", { title: "Saved", icon: "✓" }); } return; }
    if (name === "reset") { const w = await askText("The draw, all results and the entries are deleted for good. Players, their codes and the questions stay.\n\nType RESET to confirm.", { title: "Reset the Cup?", icon: "↺", ok: "Reset", danger: true, max: 10 }); if (w !== null && await send({ action: "cup_reset", confirm: w })) { st.tab = "stage"; paint(); } return; }
    if (name === "q-new") { st.edit = { question: "", options: ["", "", "", "", ""], correct: null, image_url: "" }; return paint(); }
    if (name === "q-edit") { const q = st.bank.find((x) => x.id === b.dataset.id), x = q.options; st.edit = !Array.isArray(x) ? { id: q.id, kind: x.k, question: q.question, clues: x.clues || [], answers: x.answers || [], steps: x.steps || [], number: x.n, lo: x.lo, hi: x.hi, step: x.step, unit: x.unit || "", top: x.top || "", choices: (x.choices || []).map((v, i) => (i === q.correct ? v + " ✓" : v)), monitor: monText(x.m), after: monText(x.am), then: x.then || "" } : { ...q, options: [...q.options, "", "", "", "", ""].slice(0, Math.max(5, q.options.length)) }; st.paste = null; paint(); dlg.querySelector(".cup-editor").scrollIntoView({ block: "center" }); return; }
    if (name === "sp-new") { st.edit = { kind: b.dataset.kind, question: "", clues: [], answers: [], steps: [], number: "", lo: 0, hi: 100, step: 1, unit: "", top: "", choices: [], monitor: "", after: "", then: "" }; st.paste = null; paint(); dlg.querySelector(".cup-editor").scrollIntoView({ block: "center" }); return; }
    if (name === "q-del") { if (await askConfirm("This question is deleted for good.", { title: "Delete the question?", icon: "🗑", ok: "Delete", danger: true }) && await send({ action: "cup_delete_question", id: b.dataset.id })) await loadBank(); return; }
    if (name === "noimg") { readEdit(); st.edit.image_url = ""; return paint(); }
    if (name === "cancel") { st.edit = null; st.paste = null; st.err = ""; return paint(); }
    if (name === "q-save") {
      readEdit(); const e = st.edit;
      if (e.kind) { if (await send({ action: "cup_save_question", stage: st.set.stage, pot: 0, ...e })) { st.edit = null; await loadBank(); } return; }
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
      if (b?.dataset.tabto) { st.tab = b.dataset.tabto; st.err = ""; st.edit = null; st.paste = null; st.form = null; paint(); if (st.tab === "questions") await loadBank(); if (st.tab === "league") await loadLeague(); return; }
      if (b?.dataset.setstage) { st.set = { stage: b.dataset.setstage, pot: b.dataset.setstage === "q" ? 1 : 0 }; st.edit = null; st.paste = null; st.err = ""; return paint(); }
      if (b?.dataset.setpot) { st.set.pot = Number(b.dataset.setpot); st.edit = null; st.paste = null; st.err = ""; return paint(); }
      if (b?.dataset.size) { st.form ||= JSON.parse(JSON.stringify(st.cup.settings)); st.form.size = Number(b.dataset.size); return paint(); }
      if (b?.dataset.special) { st.form ||= JSON.parse(JSON.stringify(st.cup.settings)); const x = st.form[b.dataset.special]; x.x = !x.x; return paint(); }
      const m = e.target.closest("[data-match]"), c = st.cup;
      if (m && st.tab === "stage" && !st.show && !c.on && c.round) {
        const x = c.matches.find((y) => y.id === m.dataset.match); if (!x?.b || !x.winner || x.stage !== c.round || x.stage === "r2") return;
        const other = x.winner === x.a.id ? x.b : x.a;
        if (await askConfirm(`${other.name} goes through instead.`, { title: "Change the winner?", icon: "⚖", ok: "Change" })) await send({ action: "cup_set_winner", match_id: x.id, winner: other.id });
      }
    });
    dlg.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.cfg) { st.form ||= JSON.parse(JSON.stringify(st.cup.settings)); const [s, k] = t.dataset.cfg.split("."); st.form[s][k] = Number(t.value); const e = dlg.querySelector("#cupTime"); if (e) e.textContent = lasts(st.form); }
      if (t.id === "cupPaste") { const parts = parseBank(t.value); if (parts.length) { dlg.querySelector("#cupPasteInfo").textContent = parts.map((x) => `${x.name}: ${x.stage ? x.questions.length + (badOf(x.questions) >= 0 ? " ⚠" : " ✓") : "unknown heading ⚠"}`).join(" · "); return; } const l = pasted(), bad = badOf(l); dlg.querySelector("#cupPasteInfo").textContent = l.length ? `${plural(l.length, "question")} found${bad >= 0 ? `. Question ${bad + 1} is missing choices or its answer.` : ", all with an answer ✓"}` : ""; }
      if (t.id === "cupFind") { st.find = t.value; paint(); const i = dlg.querySelector("#cupFind"); i.focus(); i.setSelectionRange(st.find.length, st.find.length); }
    });
    dlg.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.dataset.year) { if (!await send({ action: "cup_player", player_id: t.dataset.year, pot: Number(t.value) })) paint(); }
      if (t.dataset.redo !== undefined && t.value) { const id = t.value, label = t.selectedOptions[0].textContent; t.value = ""; if (await askConfirm(`${label}: all its answers and results are deleted, then you start it again.`, { title: "Play again?", icon: "↺", ok: "Delete and replay", danger: true })) await send({ action: "cup_replay", heat: id }); }
      if (t.id === "cupImg" && t.files[0]) { readEdit(); const edit = st.edit; st.busy = true; try { edit.image_url = await upload(t.files[0]); st.err = ""; } catch (x) { st.err = x.message; } st.busy = false; paint(); }
    });
    addEventListener("resize", () => { if (dlg.open) fit(); }); dlg.addEventListener("load", (e) => { if (e.target.tagName === "IMG") fit(); }, true); dlg.addEventListener("toggle", fit, true);
    // A presenter's clicker, or the right arrow: the yellow button.
    document.addEventListener("keydown", (e) => {
      if (!["PageDown", "ArrowRight"].includes(e.key) || !dlg.open || document.querySelectorAll("dialog[open]").length > 1 || st.tab !== "stage" || st.busy || e.repeat || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const b = st.show ? dlg.querySelector(".cup-skip.is-main:not([hidden])") : st.cup?.on ? dlg.querySelector(".cup-body .cup-btn.is-main") : null;
      if (b) { e.preventDefault(); b.click(); }
    });
    dlg.addEventListener("cancel", (e) => { if (st.show || st.edit || st.paste !== null) e.preventDefault(); });
    dlg.addEventListener("close", () => { clearTimeout(poll); clearInterval(clockT); if (st.show) st.show.skip = true; st.show = null; });
  }
  // Clocks, sounds, and the moments when a question opens or its time is over.
  function tick() {
    if (!dlg?.open) return;
    dlg.querySelectorAll("[data-until]").forEach((n) => { n.textContent = clock(Number(n.dataset.until) - now()); });
    const o = st.cup?.on; if (!o || st.tab !== "stage" || st.show) return;
    const on = showMoment(o), left = Math.ceil((o.ends - now()) / 1000);
    dlg.querySelectorAll("[data-count]").forEach((n) => { n.textContent = Math.max(1, Math.ceil((Number(n.dataset.count) - now()) / 1000)); });
    dlg.querySelectorAll("[data-secs]").forEach((n) => { n.textContent = Math.max(0, left); n.classList.toggle("is-low", left <= 5); });
    const clues = [...dlg.querySelectorAll("[data-clue]")]; for (const n of clues) n.classList.toggle("is-on", now() >= Number(n.dataset.clue));
    const bar = dlg.querySelector("#cupHostBar"); if (bar) { bar.style.width = Math.max(0, Math.min(100, (100 * (o.ends - now())) / (o.ends - o.opens))) + "%"; bar.classList.toggle("is-low", left <= 5); }
    const at = [o.heat.id, o.v, on, on === "open" && left <= 5 ? left : "", clues.filter((n) => n.classList.contains("is-on")).length].join();
    if (at !== st.heard) { st.heard = at; if (on === "soon") st.rung = false; if (on === "soon") cue("ready"); else if (on === "open") cue(left <= 5 && left > 0 ? "tick" : "open"); else if (on === "closing" || (on === "held" && !st.rung)) cue("time"); else if (on === "level") cue("hit"); else if (on === "over" && o.matches) cue("hit"); else if (on === "rev") setTimeout(() => cue("key"), 1500); if (on === "closing" || on === "held") st.rung = true; }
    if (drawnShow() !== st.painted && !st.busy) paint();
  }
  function loop() { clearTimeout(poll); poll = setTimeout(async () => { if (!dlg?.open) return; if (document.visibilityState === "visible" && !st.show && !st.busy && !dlg.querySelector(".cup-redo:focus")) await load(true); loop(); }, st.cup?.on?.phase === "q" && !st.cup.on.over ? 900 : 4000); }
  return {
    async open() {
      if (!dlg) build();
      if (!dlg.open) dlg.showModal();
      paint(); await load(); loop();
      clearInterval(clockT); clockT = setInterval(tick, 100);
    }
  };
}
