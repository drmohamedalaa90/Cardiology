// Admin page for public live events: create an event, share its link/QR, run its questions.
import { supabaseClient } from "./supabase-client.js";
import { askText, askConfirm, showNotice } from "./acl-dialog.js?v=20261226a";
import { startLive } from "./acl-live-core.js?v=20261226a";
import { createGameAdmin } from "./acl-live-game.js?v=20261226a";
import { createEcgAdmin } from "./acl-live-ecg.js?v=20261226a";
import { createCupAdmin } from "./acl-live-cup.js?v=20261226a";

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const PUBLIC_BASE = new URL("live.html", location.href).href.split("?")[0];
const main = document.getElementById("laMain");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const eventParam = new URLSearchParams(location.search).get("event") || "";
const joinLink = (code) => PUBLIC_BASE + "?e=" + code;
// The tab participants' phones open on. Quizzes unless the host changes it.
const VIEWS = [["ecg", "📈 Quizzes"], ["lecture", "🗳 Lectures"], ["game", "🏆 CardioCoin"]];
const viewOf = (ev) => (VIEWS.some(([v]) => v === ev.default_view) ? ev.default_view : "ecg");

async function tokens() {
  const list = [];
  for (const t of [sessionStorage.getItem("aclLegacyToken"), localStorage.getItem("aclLegacyToken")]) if (t && !list.includes(t)) list.push(t);
  try {
    const s = (await supabaseClient.auth.getSession())?.data?.session;
    const t = s?.access_token || s?.accessToken;
    if (t && !list.includes(t)) list.push(t);
  } catch {}
  return list;
}

async function call(method, body, query = "") {
  const list = await tokens();
  if (!list.length) throw Object.assign(new Error("Please sign in to ACL as the admin first."), { code: "signed_out" });
  for (const token of list) {
    let r;
    try {
      r = await fetch(API + "/learning/live-event" + (method === "GET" ? "?" + query.replace(/^&/, "") : ""), {
        method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: method === "POST" ? JSON.stringify(body) : undefined
      });
    } catch {
      throw Object.assign(new Error("Could not connect to ACL. Check your internet connection."), { code: "offline" });
    }
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 || data.linked === false) continue;
    if (!r.ok) throw Object.assign(new Error(data.message || "Something went wrong (HTTP " + r.status + ")."), { code: data.error || "http_" + r.status });
    return data;
  }
  throw Object.assign(new Error("Your sign-in has expired. Please sign in to ACL again."), { code: "signed_out" });
}

function qrSvg(text) {
  try {
    const q = window.qrcode(0, "M");
    q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true, alt: "QR code to join" });
  } catch { return ""; }
}

/* ---------- participants: ban a fake name ---------- */
// Opens the list of everyone who joined an event. Ban signs the person out and hides them
// from every list and ranking; nothing is deleted, so a ban can be lifted.
async function openGuests(eventId) {
  const dlg = document.createElement("dialog");
  dlg.className = "la-guests";
  document.body.append(dlg);
  let rows = [], q = "", err = "", loading = true;
  const ask = (query) => call("GET", null, "event=" + encodeURIComponent(eventId) + query);
  const paint = () => {
    const shown = rows.filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase()));
    const active = rows.filter((g) => !g.banned).length;
    dlg.innerHTML = `<div class="la-guests-head"><h2>👥 Participants <small>${active} in · ${rows.length - active} banned</small></h2><button type="button" data-g="close" aria-label="Close">✕</button></div>
      <input class="la-guests-q" type="search" placeholder="Search a name" value="${esc(q)}" aria-label="Search a name">
      ${err ? `<p class="lp-error" role="alert">${esc(err)}</p>` : ""}
      <ul class="la-guests-list">${loading ? '<li class="lp-muted">Loading…</li>' : shown.length ? shown.map((g) => `<li class="${g.banned ? "is-banned" : ""}">
        <span><b>${esc(g.name)}</b><small>${g.banned ? "Banned" : "Joined " + new Date(g.joined_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></span>
        <button type="button" data-ban="${g.id}" class="${g.banned ? "" : "la-danger"}">${g.banned ? "Lift ban" : "🚫 Ban"}</button></li>`).join("") : '<li class="lp-muted">Nobody yet.</li>'}</ul>`;
    const input = dlg.querySelector(".la-guests-q");
    input.addEventListener("input", () => { q = input.value; const pos = input.selectionStart; paint(); const i = dlg.querySelector(".la-guests-q"); i.focus(); i.setSelectionRange(pos, pos); });
  };
  const load = async () => {
    try { rows = (await ask("&guests=1")).guests || []; err = ""; }
    catch (e) { err = e.message; }
    loading = false; paint();
  };
  dlg.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.g === "close") { dlg.close(); return; }
    const g = rows.find((x) => x.id === b.dataset.ban); if (!g) return;
    const ban = !g.banned;
    if (ban && !await askConfirm(`“${g.name}” is signed out of this event, cannot answer, and disappears from every list and ranking on the screen.\n\nYou can lift the ban later.`, { title: "Ban this participant?", icon: "🚫", ok: "Ban", danger: true })) return;
    b.disabled = true;
    try { await call("POST", { action: "ban_guest", event_id: eventId, guest_id: g.id, banned: ban }); g.banned = ban; err = ""; }
    catch (ex) { err = String(ex.code).startsWith("http_5") || /banned_at|column/i.test(ex.message) ? "The server is not ready for bans yet. Run sql/2026-12-18-live-event-ban.sql on Neon, then try again." : ex.message; }
    paint();
  });
  dlg.addEventListener("close", () => dlg.remove());
  paint(); dlg.showModal(); await load();
}

function showProblem(e) {
  const signIn = e.code === "signed_out" || e.code === "admin_required";
  main.innerHTML = `<section class="lp-card"><span class="lp-kicker">LIVE EVENTS</span><h1>${signIn ? "Admin sign-in needed" : "Something went wrong"}</h1><p>${esc(e.message)}</p>
    ${signIn ? '<a class="lp-btn" href="neon-google-login-test.html">Sign in to ACL</a>' : '<button type="button" class="lp-btn" onclick="location.reload()">Try again</button>'}</section>`;
}

/* ---------- list of events ---------- */
async function showList() {
  let data;
  try { data = await call("GET"); } catch (e) { showProblem(e); return; }
  main.innerHTML = `<section class="lp-card lp-wide"><span class="lp-kicker">PUBLIC LIVE EVENTS</span><h1>Voting &amp; quizzes without login</h1>
    <p>Create an event, show its QR code or link, and run questions exactly like the Visitors' Hall. Participants only type their name.</p>
    <form id="laCreate" class="lp-form lp-inline"><label for="laTitle">New event title</label><input id="laTitle" maxlength="120" placeholder="e.g. Cardiology Day · Grand Round" required><button type="submit">+ Create event</button><p class="lp-error" role="alert"></p></form></section>
    <section class="la-events">${data.events.length ? data.events.map((ev) => `<article class="la-event ${ev.is_open ? "" : "is-closed"}">
      <div class="la-event-main"><small>${new Date(ev.created_at).toLocaleDateString()} · ${ev.guests} joined · ${ev.questions} questions</small><h2>${esc(ev.title)}</h2>
      <div class="la-code"><b>${esc(ev.code)}</b><span>${esc(joinLink(ev.code))}</span></div>
      <label class="la-view">Phones open on <select data-view="${ev.id}">${VIEWS.map(([v, label]) => `<option value="${v}" ${viewOf(ev) === v ? "selected" : ""}>${label}</option>`).join("")}</select></label></div>
      <div class="la-event-actions"><a class="lp-btn" href="?event=${ev.id}">Run ▶</a><button type="button" data-copy="${esc(joinLink(ev.code))}">Copy link</button>
      <button type="button" data-toggle="${ev.id}" data-open="${ev.is_open ? 1 : 0}">${ev.is_open ? "Close joining" : "Reopen joining"}</button>
      <button type="button" data-guests="${ev.id}">👥 Participants</button><button type="button" data-edit="${ev.id}">✎ Edit name</button><button type="button" class="la-danger" data-del="${ev.id}">🗑 Delete</button></div></article>`).join("") : '<p class="lp-muted">No events yet.</p>'}</section>`;
  document.getElementById("laCreate").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = e.currentTarget.querySelector(".lp-error"), button = e.currentTarget.querySelector("button");
    button.disabled = true;
    try {
      const r = await call("POST", { action: "create_event", title: document.getElementById("laTitle").value });
      location.href = "?event=" + r.event.id;
    } catch (ex) { err.textContent = ex.message; button.disabled = false; }
  });
  main.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied ✓"; } catch { await askText("Copy this link:", { title: "Event link", icon: "🔗", value: b.dataset.copy, ok: "Done", cancel: "" }); }
  }));
  const byId = (id) => data.events.find((ev) => ev.id === id);
  main.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", async () => {
    const ev = byId(b.dataset.edit);
    const title = await askText("The name participants see on their phones.", { title: "Edit event name", icon: "✎", value: ev.title, ok: "Save", max: 120 });
    if (title === null || !title.trim() || title.trim() === ev.title) return;
    try { await call("POST", { action: "update_event", event_id: ev.id, title: title.trim() }); await showList(); }
    catch (ex) { await showNotice(ex.message, { title: "Could not rename the event", icon: "⚠" }); }
  }));
  main.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
    const ev = byId(b.dataset.del);
    const code = await askText(`“${ev.title}” is deleted for good with its ${ev.guests} participants, ${ev.questions} questions and all votes, CardioCoin games and ECG quiz results. This cannot be undone.\n\nType the event code ${ev.code} to confirm.`,
      { title: "Delete this event?", icon: "🗑", ok: "Delete for good", danger: true, placeholder: ev.code, max: 12 });
    if (code === null) return;
    if (code.trim().toUpperCase() !== ev.code) { await showNotice("The code did not match, so nothing was deleted.", { title: "Not deleted", icon: "ℹ" }); return; }
    try { await call("POST", { action: "delete_event", event_id: ev.id, confirm_code: code.trim() }); await showList(); }
    catch (ex) { await showNotice(ex.message, { title: "Could not delete the event", icon: "⚠" }); }
  }));
  main.querySelectorAll("[data-guests]").forEach((b) => b.addEventListener("click", () => void openGuests(b.dataset.guests)));
  main.querySelectorAll("[data-view]").forEach((sel) => sel.addEventListener("change", async () => {
    const ev = byId(sel.dataset.view), before = viewOf(ev);
    sel.disabled = true;
    try { await call("POST", { action: "update_event", event_id: ev.id, default_view: sel.value }); ev.default_view = sel.value; }
    catch (ex) {
      sel.value = before;
      await showNotice(String(ex.code).startsWith("http_5") || /default_view|column/i.test(ex.message) ? "The server is not ready for this setting yet. Run sql/2026-12-18-live-event-default-view.sql on Neon, then try again." : ex.message, { title: "Could not change the opening tab", icon: "⚠" });
    }
    sel.disabled = false;
  }));
  main.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await call("POST", { action: "update_event", event_id: b.dataset.toggle, is_open: b.dataset.open !== "1" }); await showList(); }
    catch (ex) { await showNotice(ex.message, { title: "Could not update the event", icon: "⚠" }); b.disabled = false; }
  }));
}

/* ---------- run one event ---------- */
let eventInfo = null, guests = 0;
async function eventApi(method, body, query = "") {
  const data = await call(method, method === "POST" ? { event_id: eventParam, ...body } : null, "event=" + encodeURIComponent(eventParam) + (query || ""));
  if (data.event) eventInfo = data.event;
  if (typeof data.guests === "number") guests = data.guests;
  return data;
}

// The lecture's home screen before a question is sent: join QR + code, who is in,
// rotating messages to warm the room up, the rules and the lecture's plan.
const HYPE = [
  "🔥 Fastest correct answers light up the big screen. Be quick, be right!",
  "🧠 Every question sharpens your clinical instinct.",
  "🏆 After each question the top responders get the spotlight.",
  "💡 Stuck? Tap the hint on your phone.",
  "🎯 A brave guess beats an empty answer.",
  "⚡ Get ready: the first question is coming soon!",
];
const RULES = [
  "Scan the QR code or type the code, then join with your <b>real full name</b>.",
  "Questions pop up on your phone by themselves. Keep the page open.",
  "<b>One answer per question</b>: once sent, it is final.",
  "Speed counts: the <b>fastest correct answers</b> appear on the screen.",
  "The correct answer and its explanation come after everyone has answered.",
];
// Names are this lecture's check-ins: a phone checks in to the lecture the host has selected.
let names = [], namesSeen = new Set(), namesFresh = new Set(), lobbyAt = 0, namesSession = 0, namesReady = true;
const hypeNow = () => HYPE[Math.floor(Date.now() / 7000) % HYPE.length];
async function loadNames() {
  if (!namesSession) return false;
  const session = namesSession;
  try {
    const data = await eventApi("GET", null, "&checkins=" + session);
    if (session !== namesSession) return false; // the host switched lecture meanwhile
    namesReady = data.ready !== false;
    const rows = data.checkins || [];
    const first = !namesSeen.size;
    namesFresh = new Set(first ? [] : rows.filter((g) => !namesSeen.has(g.id)).map((g) => g.id));
    rows.forEach((g) => namesSeen.add(g.id));
    const changed = rows.map((g) => g.id).join() !== names.map((g) => g.id).join();
    names = rows; // newest first
    return changed;
  } catch { return false; }
}

function idleHtml(presenter, lecture = {}) {
  if (!eventInfo) return "";
  lobbyAt = Date.now();
  const code = codeFor(lecture.session);
  const link = joinLink(code);
  const polls = lecture.polls || [];
  const count = (d) => polls.filter((q) => q.difficulty === d).length;
  const levels = [["easy", "🟢 Easy"], ["medium", "🟠 Medium"], ["hard", "🔴 Hard"]].filter(([d]) => count(d)).map(([d, l]) => `<span>${l} · ${count(d)}</span>`).join("");
  const limits = polls.map((q) => q.time_limit_s).filter(Boolean);
  const seconds = limits.length ? Math.max(...limits) : 30;
  const word = (lecture.word || "LECTURE").toLowerCase().replace(/^./, (c) => c.toUpperCase());
  const heading = `${word} ${lecture.session || ""}${lecture.title && !lecture.title.toLowerCase().startsWith(word.toLowerCase()) ? " · " + esc(lecture.title) : ""}`;
  const shown = names.slice(0, 60), more = names.length - shown.length;
  const total = names.length;
  return `<div class="lp-lobby ${presenter ? "is-big" : ""}">
    <div class="lp-lobby-head"><span class="lp-lobby-kicker"><i class="hlp-dot"></i> ${eventInfo.is_open ? "JOIN NOW" : "JOINING IS CLOSED"}</span><h2>${heading}</h2>
      <p class="lp-hype" id="lpHype" aria-live="polite">${hypeNow()}</p></div>
    <div class="lp-lobby-join"><div class="lp-qr">${qrSvg(link)}</div>
      <div class="lp-join-text"><span>SCAN OR OPEN</span><strong class="lp-join-url">${esc(link.replace(/^https?:\/\//, ""))}</strong>
      <span>${lectureCodes[lecture.session] ? "CODE FOR THIS LECTURE" : "CODE"}</span><b class="lp-code">${esc(code)}</b>
      <p class="lp-joined"><b>${total}</b> checked in</p></div></div>
    <div class="lp-lobby-info">
      <section class="lp-rules"><h3>📋 How it works</h3><ol>${RULES.map((r) => `<li>${r}</li>`).join("")}</ol></section>
      <section class="lp-plan"><h3>⏱ Today</h3>
        <p><b>${polls.length || "A few"}</b> question${polls.length === 1 ? "" : "s"}</p>
        ${levels ? `<div class="lp-levels">${levels}</div>` : ""}
        <p>About <b>${seconds} s</b> to answer each</p></section>
    </div>
    <section class="lp-names"><h3>👋 Who's in for ${heading.split(" · ")[0]} <small>${total}</small></h3>${!namesReady ? `<p class="lp-muted">Check-ins per lecture start once sql/2026-12-21-live-lecture-checkins.sql is run on Neon.</p>` : shown.length
      ? `<ul>${shown.map((g) => `<li class="${namesFresh.has(g.id) ? "is-new" : ""}">${esc(g.name)}</li>`).join("")}${more > 0 ? `<li class="lp-more">+${more} more</li>` : ""}</ul>`
      : `<p class="lp-muted">Be the first to join!</p>`}</section>
    ${presenter ? "" : `<p class="lp-muted lp-lobby-tip">This is what the room sees before a question. Prepare questions on the right, then press <b>Send</b>.</p>`}
  </div>`;
}

// Small QR + code beside every live question, so late arrivals can still join.
let joinCache = { code: "", svg: "" };
function joinHtml(presenter, session) {
  if (!eventInfo || !eventInfo.is_open) return "";
  const code = codeFor(session);
  const link = joinLink(code);
  if (joinCache.code !== code) joinCache = { code, svg: qrSvg(link) };
  return `<div class="lp-join-mini"><div class="lp-join-mini-qr">${joinCache.svg}</div><div class="lp-join-mini-text"><span>📱 SCAN TO JOIN</span><b>${esc(code)}</b><small>${esc(link.replace(/^https?:\/\//, ""))}</small></div></div>`;
}

// The host's selected lecture is the one phones check in to; its joining screen lists them.
// Each lecture has its own join code + QR (made by the server the first time the lecture is opened).
let liveRef = null;
const lectureCodes = {};
const codeFor = (session) => lectureCodes[session] || eventInfo?.code || "";
async function selectLecture(n) {
  if (n === namesSession) return;
  namesSession = n; names = []; namesSeen = new Set(); namesFresh = new Set();
  try { const r = await eventApi("POST", { action: "set_session", session_number: n }); if (r.lecture_code) lectureCodes[n] = r.lecture_code; } catch {}
  if (await loadNames() || liveRef) liveRef?.render();
}

// CardioCoin is switched off for now: set to true to bring it back.
const CARDIOCOIN_AVAILABLE = false;

async function runEvent() {
  try {
    const game = createGameAdmin({ api: eventApi, enabled: CARDIOCOIN_AVAILABLE, joinHtml: () => (eventInfo ? joinHtml().replace("lp-join-mini", "lp-join-mini cc-join") : "") });
    const live = await startLive({
      api: eventApi, key: "event-" + eventParam, sessionWord: "LECTURE", idleHtml, joinHtml, onSession: (n) => void selectLecture(n),
      onGame: (g, now) => game.onGame(g, now), consoleOverride: (presenter) => game.consoleOverride(presenter),
      onLectureQuestion: () => game.lectureShown(),
      mediaToken: async () => (await tokens())[0] || "",
      onConsoleClose: () => { location.href = "live-admin.html"; },
      headerLinks: '<a class="hlp-head-link" href="live-admin.html">All events</a><button type="button" id="ccToggle" class="hlp-head-link cc-toggle"' + (CARDIOCOIN_AVAILABLE ? '' : ' disabled title="CardioCoin is not available now" style="opacity:.45;cursor:not-allowed"') + '>🪙 CardioCoin' + (CARDIOCOIN_AVAILABLE ? '' : ' · not available now') + '</button><button type="button" id="cupOpen" class="hlp-head-link cc-toggle">🏆 Rescue Cup</button><button type="button" id="ecgOpen" class="hlp-head-link ecg-open">📈 ECG Demystified</button><button type="button" id="guestsOpen" class="hlp-head-link cc-toggle">👥 Participants</button>'
    });
    const ecgAdmin = createEcgAdmin({ api: eventApi, mediaToken: async () => (await tokens())[0] || "" });
    // The ECG quiz belongs to the ECG Demystified course: its button shows only in events named with "ECG"
    // (e.g. "ECG Demystified"), never in Cardio Rescue or other events.
    const isEcgEvent = /\becg\b/i.test(eventInfo?.title || "");
    if (!isEcgEvent) document.getElementById("ecgOpen")?.remove();
    document.getElementById("ecgOpen")?.addEventListener("click", () => void ecgAdmin.open());
    // The Cardio Rescue Cup shows only in Cardio Rescue events.
    if (/cardio\s*rescue/i.test(eventInfo?.title || "")) {
      const cup = createCupAdmin({ api: eventApi, mediaToken: async () => (await tokens())[0] || "", linkOf: joinLink, qrSvg });
      document.getElementById("cupOpen")?.addEventListener("click", () => void cup.open());
    } else document.getElementById("cupOpen")?.remove();
    document.getElementById("guestsOpen")?.addEventListener("click", () => void openGuests(eventParam));
    game.attach({ render: () => { live.render(); document.getElementById("ccToggle")?.classList.toggle("on", game.isOn()); }, presenter: live.isPresenter });
    document.getElementById("ccToggle")?.addEventListener("click", () => game.toggle());
    document.getElementById("ccToggle")?.classList.toggle("on", game.isOn());
    live.setTitle("🗳 " + (eventInfo?.title || "Live event"));
    live.openConsole();
    // ECG Demystified is the default view of its own event only (not Cardio Rescue or others).
    if (isEcgEvent) void ecgAdmin.open();
    // The Cup is the first screen of Cardio Rescue; closing it (✕) gives the lectures.
    else document.getElementById("cupOpen")?.click();
    liveRef = live;
    if (namesSession && await loadNames()) live.render();
    // Keep this lecture's check-ins fresh on the joining screen.
    setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      void live.refresh();
      if (Date.now() - lobbyAt < 12000 && await loadNames()) live.render();
    }, 8000);
    // Rotate the warm-up message without redrawing the screen.
    setInterval(() => { const h = document.getElementById("lpHype"); if (h && h.textContent !== hypeNow()) { h.textContent = hypeNow(); h.classList.remove("is-in"); void h.offsetWidth; h.classList.add("is-in"); } }, 1000);
  } catch (e) { showProblem(e); }
}

if (eventParam) void runEvent(); else void showList();
