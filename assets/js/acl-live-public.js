// Public live event page: guests join with their name (no ACL account, no login page).
import { startLive } from "./acl-live-core.js?v=20261226d";
import { createGameGuest } from "./acl-live-game.js?v=20261226d";
import { createEcgGuest } from "./acl-live-ecg.js?v=20261226d";
import { createCupGuest } from "./acl-live-cup.js?v=20261226d";

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const main = document.getElementById("lpMain");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const params = new URLSearchParams(location.search);
let code = (params.get("e") || params.get("code") || "").trim().toUpperCase();
const tokenKey = () => "acl-live-guest:" + code;
const banKey = () => "acl-live-banned:" + code;
// One pass per event: opening another lecture's code of the same event needs no new name.
const eventTokenKey = (eventId) => "acl-live-guest-ev:" + eventId;
// The host banned this person: no more answering, and this browser cannot simply rejoin.
function showBanned() {
  localStorage.removeItem(tokenKey());
  // First time: reload once so every live connection and timer stops; the reload shows this screen.
  if (!localStorage.getItem(banKey())) { localStorage.setItem(banKey(), "1"); location.reload(); return; }
  main.innerHTML = `<section class="lp-card lp-banned"><span class="lp-banned-icon" aria-hidden="true">🚫</span><h1>You were removed from this event</h1>
    <p>The host removed this name. If you think this is a mistake, speak to the host.</p></section>`;
}
let eventInfo = null, myName = "";

async function call(method, body, query = "", opts = {}) {
  const token = localStorage.getItem(tokenKey()) || "";
  let r;
  try {
    r = await fetch(API + "/public/live-event" + (method === "GET" ? "?code=" + encodeURIComponent(code) + query : ""), {
      method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: method === "POST" ? JSON.stringify({ code, ...body }) : undefined, keepalive: !!opts.keepalive
    });
  } catch {
    throw Object.assign(new Error("Could not connect. Check your internet connection."), { code: "offline" });
  }
  const data = await r.json().catch(() => ({}));
  if (data.error === "banned") { showBanned(); throw Object.assign(new Error(data.message || "Removed by the host."), { code: "banned" }); }
  if (!r.ok) throw Object.assign(new Error(data.message || "Something went wrong. Please try again."), { code: data.error || "http_" + r.status });
  return data;
}

// Used by the live engine. If the guest pass is no longer valid, ask for the name again.
async function api(method, body, query, opts) {
  try {
    const data = await call(method, body, query, opts);
    if (method === "GET" && data.joined === false) throw Object.assign(new Error("Join again"), { code: "join_first" });
    return data;
  } catch (e) {
    if (e.code === "join_first") { localStorage.removeItem(tokenKey()); location.reload(); }
    throw e;
  }
}

function showCodeForm(message = "") {
  main.innerHTML = `<section class="lp-card"><span class="lp-kicker">ACL LIVE</span><h1>Join a live session</h1><p>Type the code shown on the screen.</p>
    <form id="lpCodeForm" class="lp-form"><label for="lpCode">Event code</label><input id="lpCode" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="6" value="${esc(code)}" placeholder="ABC123" required>
    <button type="submit">Continue →</button><p class="lp-error" role="alert">${esc(message)}</p></form></section>`;
  const input = document.getElementById("lpCode");
  input.focus();
  document.getElementById("lpCodeForm").addEventListener("submit", (e) => {
    e.preventDefault();
    code = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    history.replaceState(null, "", "?e=" + encodeURIComponent(code));
    void boot();
  });
}

function showJoin(event, message = "") {
  if (!event.is_open) {
    main.innerHTML = `<section class="lp-card"><span class="lp-kicker">ACL LIVE</span><h1>${esc(event.title)}</h1><p>This event is closed for new participants.</p></section>`;
    return;
  }
  main.innerHTML = `<section class="lp-card"><span class="lp-kicker">ACL LIVE · ${esc(event.code)}</span><h1>${esc(event.title)}${event.lecture ? " · Lecture " + event.lecture : ""}</h1><p>Write your name to join. It may appear on the screen with the fastest answers.</p>
    <form id="lpJoinForm" class="lp-form"><label for="lpName">Your name</label><input id="lpName" autocomplete="name" maxlength="40" value="${esc(localStorage.getItem("acl-live-name") || "")}" required>
    <button type="submit">Join</button><p class="lp-error" role="alert">${esc(message)}</p></form></section>`;
  const input = document.getElementById("lpName");
  input.focus();
  document.getElementById("lpJoinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = e.currentTarget.querySelector("button");
    button.disabled = true; button.textContent = "Joining…";
    try {
      const r = await call("POST", { action: "join", name: input.value });
      localStorage.setItem(tokenKey(), r.token);
      localStorage.setItem("acl-live-name", r.name);
      await start();
    } catch (err) {
      showJoin(event, err.message);
    }
  });
}

const waitingHtml = () => `<section class="lp-wait"><span class="lp-pulse" aria-hidden="true"></span><h2>You're in, ${esc(myName)}!</h2>
  <p>Waiting for the next question on the screen…</p><small>${esc(eventInfo?.title || "")}${eventInfo?.lecture ? " · Lecture " + eventInfo.lecture : ""}</small>
  <button type="button" class="lp-link" data-leave>Not ${esc(myName)}? Change name</button></section>`;

async function start() {
  const state = await call("GET");
  if (!state.joined) { showJoin(state.event); return; }
  eventInfo = state.event; myName = state.name;
  localStorage.setItem(eventTokenKey(eventInfo.id), localStorage.getItem(tokenKey()) || "");
  document.title = eventInfo.title + (eventInfo.lecture ? " · Lecture " + eventInfo.lecture : "") + " · ACL Live";
  main.innerHTML = `<nav id="lpTabs" class="lp-tabs" hidden aria-label="Choose what to answer">
      <button type="button" data-tab="lecture">🗳 Lectures<i class="lp-dot" hidden></i></button><button type="button" data-tab="ecg">📈 Quizzes<i class="lp-dot" hidden></i></button><button type="button" data-tab="game">🪙 CardioCoin<i class="lp-dot" hidden></i></button><button type="button" data-tab="cup">🏆 Rescue Cup<i class="lp-dot" hidden></i></button></nav>
    <div id="lpGame" class="lp-live" hidden></div><div id="lpSoon" class="lp-live" hidden><section class="lp-wait lp-soon"><span class="lp-soon-icon" aria-hidden="true">🏆</span><h2>CardioCoin is not available now</h2><p>When the host starts a CardioCoin episode it opens here.</p></section></div><div id="lpEcg" class="lp-live"></div><div id="lpCup" class="lp-live" hidden></div><div id="lpLive" class="lp-live"></div>`;
  const game = createGameGuest({ api, host: document.getElementById("lpGame") });
  // The ECG quiz: self-paced with a passcode. While an ECG is on screen nothing else may take the screen.
  const ecg = createEcgGuest({ api, host: document.getElementById("lpEcg"), onChange: () => { syncTabs(); live?.render(); } });
  // Three tabs, always there: Lectures, Quizzes (the ECG quiz) and CardioCoin.
  // The phone opens on the event's default tab, chosen by the host (Quizzes unless changed).
  // The game still opens by itself for the hot seat or a friend call; a new lecture question opens Lectures.
  const tabs = document.getElementById("lpTabs"), soon = document.getElementById("lpSoon");
  // The ECG quiz (Quizzes tab) belongs to the ECG Demystified course: only events named with "ECG" have it.
  const ecgEvent = /\becg\b/i.test(eventInfo.title || "");
  if (!ecgEvent) { tabs.querySelector('[data-tab="ecg"]').remove(); tabs.classList.add("is-two"); }
  // The Cardio Rescue Cup belongs to Cardio Rescue events only.
  const cupEvent = /cardio\s*rescue/i.test(eventInfo.title || ""), cupBox = document.getElementById("lpCup");
  const cup = cupEvent ? createCupGuest({ api, host: cupBox, onChange: () => { syncTabs(); live?.render(); } }) : null;
  if (cup) { tabs.classList.remove("is-two"); tabs.classList.add("is-three"); cup.attach({ shown: () => view === "cup", live: () => live?.isLive?.() }); }
  else tabs.querySelector('[data-tab="cup"]').remove();
  let view = ["lecture", "ecg", "game"].includes(eventInfo.default_view) ? eventInfo.default_view : "ecg";
  if (!ecgEvent && view === "ecg") view = "lecture";
  let seenQ = "", live = null, ecgResumed = false, lectureNew = false, cupCalled = false;
  const syncTabs = () => {
    const on = game.memberOverride(), busy = ecg.inQuestion() || !!cup?.inQuestion();
    if (!ecgResumed && ecg.inProgress()) { ecgResumed = true; view = "ecg"; } // came back mid-quiz
    if (ecg.inQuestion()) view = "ecg";
    else if (cup?.inQuestion()) view = "cup";
    else if (cup?.pending() && !cupCalled) { cupCalled = true; view = "cup"; } // a Cup round opened for this player
    else if (on && game.urgent()) view = "game"; // called to the hot seat or as a friend: back to the game
    if (cup && !cup.pending()) cupCalled = false;
    if (view === "lecture") lectureNew = false;
    cupBox.hidden = view !== "cup";
    tabs.hidden = busy;
    soon.hidden = !(view === "game" && !on);
    main.classList.toggle("lp-view-lecture", view === "lecture");
    main.classList.toggle("lp-view-ecg", view === "ecg");
    main.classList.toggle("lp-view-game", view === "game");
    main.classList.toggle("lp-view-cup", view === "cup");
    tabs.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === view)));
    tabs.querySelector('[data-tab="game"]').classList.toggle("is-off", !on);
    const q = game.questionKey();
    if (view === "game") seenQ = q;
    tabs.querySelector('[data-tab="lecture"] .lp-dot').hidden = !(view !== "lecture" && lectureNew);
    tabs.querySelector('[data-tab="game"] .lp-dot').hidden = !(view !== "game" && q && q !== seenQ);
    if (cup) tabs.querySelector('[data-tab="cup"] .lp-dot').hidden = !(view !== "cup" && cup.pending());
    if (ecgEvent) tabs.querySelector('[data-tab="ecg"] .lp-dot').hidden = !(view !== "ecg" && ecg.pending());
  };
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    view = b.dataset.tab;
    if (view === "ecg") ecg.shown();
    if (view === "cup") void cup.load();
    syncTabs(); live.render(); scrollTo({ top: 0 });
  });
  const host = document.getElementById("lpLive");
  host.addEventListener("click", (e) => {
    if (!e.target.closest("[data-leave]")) return;
    localStorage.removeItem(tokenKey());
    localStorage.removeItem(eventTokenKey(eventInfo.id));
    location.reload();
  });
  // A lecture's own code: only that lecture's questions reach this phone.
  live = await startLive({ api, key: "event-" + eventInfo.id, mode: "page", memberHost: host, waitingHtml, sessionWord: "LECTURE", mediaToken: async () => "",
    onlySession: eventInfo.lecture || null,
    onCup: (m) => cup?.onNudge(m),
    onGame: (g, now) => game.onGame(g, now), memberOverride: () => view !== "lecture",
    // A new lecture question: show it, unless an ECG quiz attempt is running (then a dot on Lectures).
    onLectureQuestion: () => { if (ecg.inProgress() || ecg.inQuestion() || cup?.inQuestion()) lectureNew = true; else view = "lecture"; syncTabs(); } });
  game.attach({ render: () => { syncTabs(); live.render(); } });
  void ecg.load();
  void cup?.load();
  // If the live connection drops, keep the game fresh by asking now and then.
  setInterval(() => { if (document.visibilityState === "visible" && !live.isLive()) void game.refresh(); }, 6000);
}

// The Cup's own link: only the Cup, no lecture or CardioCoin. The pass is made when the player registers or enters.
async function startCup(event) {
  eventInfo = event;
  document.title = "Cardio Rescue Cup";
  main.innerHTML = `<div id="lpCup" class="lp-live"></div><div id="lpLive" hidden></div>`;
  main.classList.add("lp-view-cup");
  let live = null;
  const goLive = async () => {
    if (live || !localStorage.getItem(tokenKey())) return;
    live = {};
    try { live = await startLive({ api, key: "event-" + event.id, mode: "page", memberHost: document.getElementById("lpLive"), waitingHtml: () => "", sessionWord: "LECTURE", mediaToken: async () => "", memberOverride: () => true, onLectureQuestion: () => {}, onCup: (m) => cup.onNudge(m) }); }
    catch { live = null; }
  };
  const pass = async (name) => {
    const r = await call("POST", { action: "join", name: String(name || "Player").trim().slice(0, 40) });
    localStorage.setItem(tokenKey(), r.token); localStorage.setItem(eventTokenKey(event.id), r.token);
  };
  const cupApi = async (method, body, query) => {
    if (method === "GET") return call(method, body, query);
    if (!localStorage.getItem(tokenKey())) await pass(body.name);
    let data;
    try { data = await call(method, body, query); }
    catch (e) { if (e.code !== "join_first" || !body.name) throw e; await pass(body.name); data = await call(method, body, query); } // the pass of an earlier day has expired
    void goLive();
    return data;
  };
  const cup = createCupGuest({ api: cupApi, host: document.getElementById("lpCup"), onChange: () => {} });
  cup.attach({ shown: () => true, live: () => live?.isLive?.() });
  await cup.load();
  void goLive();
}

async function boot() {
  if (code && localStorage.getItem(banKey())) { showBanned(); return; }
  if (!/^[A-Z2-9]{6}$/.test(code)) { showCodeForm(code ? "Check the code: 6 letters and numbers." : ""); return; }
  main.innerHTML = `<p class="lp-loading">Opening…</p>`;
  try {
    let state = await call("GET");
    // Joined this event before (another lecture's code)? Reuse that pass instead of asking the name again.
    const saved = !state.joined && state.event?.id ? localStorage.getItem(eventTokenKey(state.event.id)) : "";
    if (saved && saved !== localStorage.getItem(tokenKey())) {
      localStorage.setItem(tokenKey(), saved);
      try { state = await call("GET"); } catch (e) { if (e.code === "banned") return; state = { joined: false, event: state.event }; }
      if (!state.joined) { localStorage.removeItem(tokenKey()); localStorage.removeItem(eventTokenKey(state.event.id)); }
    }
    if (state.event?.cup) await startCup(state.event);
    else if (state.joined) await start();
    else showJoin(state.event);
  } catch (e) {
    if (e.code === "banned") return;
    if (e.code === "event_not_found" || e.code === "invalid_code") showCodeForm(e.message);
    else main.innerHTML = `<section class="lp-card"><h1>Connection problem</h1><p>${esc(e.message)}</p><button type="button" class="lp-btn" onclick="location.reload()">Try again</button></section>`;
  }
}
void boot();
