// Public live event page: guests join with their name (no ACL account, no login page).
import { startLive } from "./acl-live-core.js?v=20261215q";
import { createGameGuest } from "./acl-live-game.js?v=20261215q";

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const main = document.getElementById("lpMain");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const params = new URLSearchParams(location.search);
let code = (params.get("e") || params.get("code") || "").trim().toUpperCase();
const tokenKey = () => "acl-live-guest:" + code;
let eventInfo = null, myName = "";

async function call(method, body, query = "") {
  const token = localStorage.getItem(tokenKey()) || "";
  let r;
  try {
    r = await fetch(API + "/public/live-event" + (method === "GET" ? "?code=" + encodeURIComponent(code) + query : ""), {
      method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: method === "POST" ? JSON.stringify({ code, ...body }) : undefined
    });
  } catch {
    throw Object.assign(new Error("Could not connect. Check your internet connection."), { code: "offline" });
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.message || "Something went wrong. Please try again."), { code: data.error || "http_" + r.status });
  return data;
}

// Used by the live engine. If the guest pass is no longer valid, ask for the name again.
async function api(method, body, query) {
  try {
    const data = await call(method, body, query);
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
  main.innerHTML = `<section class="lp-card"><span class="lp-kicker">ACL LIVE · ${esc(event.code)}</span><h1>${esc(event.title)}</h1><p>Write your name to join. It may appear on the screen with the fastest answers.</p>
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
  <p>Waiting for the next question on the screen…</p><small>${esc(eventInfo?.title || "")}</small>
  <button type="button" class="lp-link" data-leave>Not ${esc(myName)}? Change name</button></section>`;

async function start() {
  const state = await call("GET");
  if (!state.joined) { showJoin(state.event); return; }
  eventInfo = state.event; myName = state.name;
  document.title = eventInfo.title + " · ACL Live";
  main.innerHTML = `<nav id="lpTabs" class="lp-tabs" hidden aria-label="Choose what to answer">
      <button type="button" data-tab="game">🏆 CardioCoin<i class="lp-dot" hidden></i></button><button type="button" data-tab="lecture">🗳 Lecture questions</button></nav>
    <div id="lpGame" class="lp-live" hidden></div><div id="lpLive" class="lp-live"></div>`;
  const game = createGameGuest({ api, host: document.getElementById("lpGame") });
  // While a CardioCoin episode runs, the attendee can switch to the ordinary lecture questions and back.
  const tabs = document.getElementById("lpTabs"), viewKey = "lp-view:" + code;
  let view = sessionStorage.getItem(viewKey) === "lecture" ? "lecture" : "game", seenQ = "";
  const syncTabs = () => {
    const on = game.memberOverride();
    if (on && game.urgent()) view = "game"; // called to the hot seat or as a friend: back to the game
    tabs.hidden = !on;
    main.classList.toggle("lp-view-lecture", on && view === "lecture");
    tabs.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === view)));
    const q = game.questionKey();
    if (view === "game") seenQ = q;
    tabs.querySelector(".lp-dot").hidden = !(view === "lecture" && q && q !== seenQ);
  };
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    view = b.dataset.tab; sessionStorage.setItem(viewKey, view);
    syncTabs(); live.render(); scrollTo({ top: 0 });
  });
  const host = document.getElementById("lpLive");
  host.addEventListener("click", (e) => {
    if (!e.target.closest("[data-leave]")) return;
    localStorage.removeItem(tokenKey());
    location.reload();
  });
  const live = await startLive({ api, key: "event-" + eventInfo.id, mode: "page", memberHost: host, waitingHtml, sessionWord: "LECTURE", mediaToken: async () => "",
    onGame: (g, now) => game.onGame(g, now), memberOverride: () => game.memberOverride() && view === "game" });
  game.attach({ render: () => { syncTabs(); live.render(); } });
  // If the live connection drops, keep the game fresh by asking now and then.
  setInterval(() => { if (document.visibilityState === "visible" && !live.isLive()) void game.refresh(); }, 6000);
}

async function boot() {
  if (!/^[A-Z2-9]{6}$/.test(code)) { showCodeForm(code ? "Check the code: 6 letters and numbers." : ""); return; }
  main.innerHTML = `<p class="lp-loading">Opening…</p>`;
  try {
    const state = await call("GET");
    if (state.joined) await start();
    else showJoin(state.event);
  } catch (e) {
    if (e.code === "event_not_found" || e.code === "invalid_code") showCodeForm(e.message);
    else main.innerHTML = `<section class="lp-card"><h1>Connection problem</h1><p>${esc(e.message)}</p><button type="button" class="lp-btn" onclick="location.reload()">Try again</button></section>`;
  }
}
void boot();
