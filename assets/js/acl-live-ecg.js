// ECG Demystified quiz inside a public live event: the participant's phone tab and the host's set-up/results panel.
// Rules are enforced by the Worker (worker/src/live-ecg.js); this page only shows them and reports
// when the screen is left. Each ECG is bound to a random "view" id kept only in this page's memory,
// so a reload or another device can never bring a seen ECG back.
import { askConfirm as baseConfirm, showNotice as baseNotice, askText as baseText } from "./acl-dialog.js?v=20261221c";
// Pop-ups in the ECG Demystified look (monitor green), not the CardioCoin blue and gold.
const askConfirm = (text, opts = {}) => baseConfirm(text, { theme: "ecg", ...opts });
const showNotice = (text, opts = {}) => baseNotice(text, { theme: "ecg", ...opts });
const askText = (text, opts = {}) => baseText(text, { theme: "ecg", ...opts });
const APPEAL = { pending: "⏳ Review requested · waiting for the host", accepted: "✓ Review accepted · counted as correct", declined: "✗ Review declined" };
// The course mark: a heartbeat trace on a monitor.
const PULSE = `<svg viewBox="0 0 48 24" aria-hidden="true"><path class="ecg-trace" d="M0 13h10l3-5 3 5h4l3-12 4 22 3-10h5l3-3 3 3h5"/></svg>`;

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[b % 64]).join("");
const pad = (n) => String(n).padStart(2, "0");
const clock = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (h ? h + ":" + pad(m) : m) + ":" + pad(s % 60); };
const timeOf = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dayTime = (t) => new Date(t).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const norm = (v) => String(v || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Suggestions while typing: a broad list, so they never give the answer away.
const DIAGNOSES = ["Normal sinus rhythm", "Sinus tachycardia", "Sinus bradycardia", "Sinus arrhythmia", "Sinus arrest", "Atrial fibrillation", "Atrial flutter",
  "Multifocal atrial tachycardia", "Focal atrial tachycardia", "AVNRT", "AVRT (orthodromic)", "Wolff-Parkinson-White pattern", "Junctional rhythm",
  "Accelerated idioventricular rhythm", "Ventricular tachycardia", "Polymorphic VT / Torsades de pointes", "Ventricular fibrillation", "Asystole",
  "First-degree AV block", "Mobitz type I (Wenckebach)", "Mobitz type II", "2:1 AV block", "Complete heart block", "Left bundle branch block (LBBB)",
  "Right bundle branch block (RBBB)", "Left anterior fascicular block", "Left posterior fascicular block", "Bifascicular block", "Trifascicular block",
  "Anterior STEMI", "Anterolateral STEMI", "Extensive anterior STEMI", "Inferior STEMI", "Lateral STEMI", "Posterior STEMI", "Right ventricular infarction",
  "NSTEMI / ischaemic ST depression", "Wellens syndrome", "De Winter T waves", "Left main / multivessel ischaemia (STE aVR)", "Acute pericarditis",
  "Left ventricular hypertrophy", "Right ventricular hypertrophy", "Hyperkalaemia", "Hypokalaemia", "Hypercalcaemia", "Long QT", "Brugada pattern",
  "Pulmonary embolism (S1Q3T3)", "Digoxin effect", "Early repolarisation", "Ventricular paced rhythm", "Atrial paced rhythm", "Low voltage QRS",
  "Premature ventricular complexes", "Premature atrial complexes", "Ventricular bigeminy", "Dextrocardia", "Limb lead reversal"];

/* ===================== PARTICIPANT (phone) ===================== */
// The host's hint: its last line (the question, e.g. "What is the rhythm?") labels the answer box,
// the rest stays above the ECG. On one line: the last sentence, or a trailing question that
// starts with a question word ("... palpitations What is the rhythm?").
const ASK_RE = /(?:^|\s)((?:What|Which|How|Why|Where|When|Who|Is|Are|Does|Do|Can|Name|Identify|Describe|Give|Diagnose|Interpret)\b[^?]*\?)\s*$/;
function splitStem(stem) {
  const text = String(stem || "").trim();
  if (!text) return { context: "", ask: "" };
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1) return { context: lines.slice(0, -1).join(" "), ask: lines[lines.length - 1] };
  const sentence = text.match(/^(.*[.!?])\s+([^.!?]+\?)$/);
  if (sentence) return { context: sentence[1].trim(), ask: sentence[2].trim() };
  const q = text.match(ASK_RE);
  if (q && q.index > 0) return { context: text.slice(0, q.index).trim().replace(/[,;:\s]+$/, ""), ask: q[1].trim() };
  if (/\?$/.test(text)) return { context: "", ask: text };
  return { context: text, ask: "" };
}

export function createEcgGuest({ api, host, onChange = () => {} }) {
  const st = { quiz: null, attempt: null, offset: 0, question: null, view: "", busy: false, msg: "", note: "", left: null, loaded: false, typed: "", hiddenAt: 0, resumeChecked: false };
  const now = () => Date.now() + st.offset;
  const set = (d) => {
    if (!d) return;
    if (typeof d.now === "number") st.offset = d.now - Date.now();
    if ("ecg" in d) st.quiz = d.ecg;
    if ("attempt" in d) st.attempt = d.attempt;
    st.loaded = true;
  };
  async function load() {
    try { set(await api("GET", null, "&ecg=1")); } catch {}
    paint(); onChange();
    if (!st.resumeChecked && st.loaded) { st.resumeChecked = true; await resumeAfterReload(); }
  }
  async function send(body, opts) {
    st.busy = true; st.msg = ""; paint();
    try { const d = await api("POST", body, "", opts); set(d); return d; }
    catch (e) { st.msg = e.message; if (["stale", "not_started", "busy"].includes(e.code)) { st.question = null; await load(); } return null; }
    finally { st.busy = false; paint(); onChange(); }
  }
  // Shows the next ECG on this screen (a new view id for every ECG; the same one when resuming).
  async function next(resumeView = "") {
    st.view = resumeView || nonce(); st.typed = ""; closeZoom();
    const d = await send({ action: "ecg_view", view: st.view });
    if (!d) { clearResume(); return; }
    if (d.left_before) st.note = "The ECG that was open when you left the screen was counted as wrong.";
    st.question = d.question || null;
    if (!st.question) { st.view = ""; clearResume(); } else saveResume();
    paint(); onChange();
    // On a phone, focusing would pop the keyboard up over the ECG.
    if (st.question && matchMedia("(pointer: fine)").matches) document.getElementById("ecgAns")?.focus({ preventScroll: true });
  }

  // Leaving the screen while an ECG is shown counts it as wrong (the server decides).
  // Brief interruptions are forgiven: coming back within HIDE_GRACE (a rotation, an in-app browser
  // redrawing, a notification), or this same tab reloading within RELOAD_GRACE, keeps the same ECG.
  // The view id is kept in this tab's sessionStorage, so another tab or device still counts as leaving.
  const HIDE_GRACE = 3000, RELOAD_GRACE = 10000, RESUME = "acl-ecg-resume";
  function saveResume(extra = {}) {
    if (!st.question) return;
    try { sessionStorage.setItem(RESUME, JSON.stringify({ i: st.question.i, view: st.view, ...extra })); } catch {}
  }
  function readResume() { try { return JSON.parse(sessionStorage.getItem(RESUME) || "null"); } catch { return null; } }
  function clearResume() { try { sessionStorage.removeItem(RESUME); } catch {} }
  function reportLeft(i, view, reason) {
    st.left = { i, view };
    st.question = null; closeZoom(); clearResume();
    void api("POST", { action: "ecg_left", view, reason }, "", { keepalive: true }).then((d) => { set(d); paint(); onChange(); }, () => {});
  }
  function leaving(reason) {
    if (!st.question || st.left) return;
    reportLeft(st.question.i, st.view, reason);
    paint(); onChange();
  }
  // After a reload of this tab: bring the same ECG back, or count it if the page was gone too long.
  async function resumeAfterReload() {
    const saved = readResume(), a = st.attempt;
    if (!saved || !a || a.done || saved.i !== a.pos || !saved.view) { clearResume(); return; }
    if (saved.hiddenAt && Date.now() - saved.hiddenAt > RELOAD_GRACE) { reportLeft(saved.i, saved.view, "closed"); paint(); onChange(); return; }
    await next(saved.view);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (st.question && !st.hiddenAt) { st.hiddenAt = Date.now(); saveResume({ hiddenAt: st.hiddenAt }); }
      return;
    }
    const away = st.hiddenAt ? Date.now() - st.hiddenAt : 0;
    st.hiddenAt = 0;
    if (st.question) { if (away > HIDE_GRACE) leaving("hidden"); else saveResume(); }
    else if (st.left) { paint(); onChange(); void load(); }
  });
  addEventListener("pagehide", () => { if (st.question) saveResume({ hiddenAt: st.hiddenAt || Date.now() }); });

  // Enlarged ECG: its own layer over the page, so changing the zoom never rebuilds the quiz,
  // never moves the focus to the answer box (no keyboard popping up) and keeps the spot being read.
  let zoomEl = null, zoom = 2;
  function closeZoom() { zoomEl?.remove(); zoomEl = null; document.body.classList.remove("ecg-zoom-open"); }
  function setZoom(z) {
    if (!zoomEl) return;
    const box = zoomEl.querySelector(".ecg-zoom-scroll"), img = box.querySelector("img");
    const cx = (box.scrollLeft + box.clientWidth / 2) / (box.scrollWidth || 1), cy = (box.scrollTop + box.clientHeight / 2) / (box.scrollHeight || 1);
    zoom = Math.min(4, Math.max(1, z));
    img.style.width = zoom * 100 + "%";
    zoomEl.querySelector(".ecg-zoom-bar b").textContent = zoom + "×";
    box.scrollLeft = cx * box.scrollWidth - box.clientWidth / 2;
    box.scrollTop = cy * box.scrollHeight - box.clientHeight / 2;
  }
  function openZoom() {
    if (!st.question) return;
    document.activeElement?.blur?.();
    closeZoom();
    zoomEl = document.createElement("div");
    zoomEl.className = "ecg-zoom";
    zoomEl.innerHTML = `<div class="ecg-zoom-scroll"><img src="${esc(st.question.image)}" alt="ECG ${st.question.i + 1} enlarged" draggable="false"></div>
      <div class="ecg-zoom-bar"><button type="button" data-z="-1" aria-label="Zoom out">−</button><b></b><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="close">✕ Close</button></div>
      <p>Pinch or use + / −. Turning the phone sideways shows more.</p>`;
    zoomEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-z]"); if (!b) return;
      if (b.dataset.z === "close") closeZoom(); else setZoom(zoom + Number(b.dataset.z));
    });
    zoomEl.addEventListener("contextmenu", (e) => e.preventDefault());
    document.body.append(zoomEl);
    document.body.classList.add("ecg-zoom-open");
    const img = zoomEl.querySelector("img");
    const fit = () => setZoom(zoom);
    if (img.complete) fit(); else img.addEventListener("load", fit, { once: true });
    setZoom(zoom);
  }

  const tick = () => {
    host.querySelectorAll("[data-until]").forEach((el) => { el.textContent = clock((Number(el.dataset.until) - now()) / 1000); });
    const a = st.attempt, q = st.quiz;
    if (st.question && a && now() >= a.deadline + 500 && !st.busy) { st.question = null; void load(); }
    else if (q && !a && ((q.phase === "before" && now() >= q.opens_at) || (q.phase === "open" && now() >= q.closes_at)) && !st.busy) void load();
  };
  setInterval(tick, 1000);
  // Before it opens (or after finishing, waiting for the review), check now and then.
  // (also how a newly published quiz shows up as a tab).
  setInterval(() => { if (document.visibilityState === "visible" && !st.question && !st.busy) void load(); }, 45000);

  // A wrong typed answer can be sent to the host for a manual review, with a reason.
  function appealHtml(r, i) {
    if (r.appeal) return `<div class="ecg-appeal is-${esc(r.appeal.status)}"><b>${APPEAL[r.appeal.status] || ""}</b><small>Your reason: ${esc(r.appeal.reason)}</small>${r.appeal.note ? `<small>Host: ${esc(r.appeal.note)}</small>` : ""}</div>`;
    return r.can_appeal ? `<button type="button" class="ecg-appeal-btn" data-e="appeal" data-i="${i}" ${st.busy ? "disabled" : ""}>🙋 I think this is right · ask for a review</button>` : "";
  }
  function rulesHtml(q) {
    return `<ul class="ecg-rules">
      <li>📈 <b>${q.count} ECGs</b>, one at a time. Type the diagnosis.</li>
      <li>⏱ <b>${Math.round(q.limit_s / 60)} minutes</b> from the moment you start${q.closes_at ? ` (the quiz closes at ${timeOf(q.closes_at)})` : ""}.</li>
      <li>🚫 <b>Stay on this screen.</b> Leaving it (another app, tab, call, locking the phone, reloading) counts the ECG on screen as <b>wrong</b>.</li>
      <li>➡ <b>No going back:</b> a submitted answer cannot be changed.</li>
      <li>🔁 One attempt per person. Turn on Do Not Disturb before you start.</li></ul>`;
  }
  const dots = (a) => `<div class="ecg-dots">${Array.from({ length: a.count }, (_, i) => `<i class="${i < a.answered ? "is-done" : i === a.pos ? "is-now" : ""}"></i>`).join("")}</div>`;
  const head = (sub = "") => `<div class="ecg-head"><span class="ecg-logo">${PULSE}</span><div><em class="ecg-brand">ECG DEMYSTIFIED</em><strong>${esc(st.quiz?.title || "ECG Demystified Quiz")}</strong><small>${sub}</small></div></div>`;

  function body() {
    const q = st.quiz, a = st.attempt;
    if (!st.loaded) return `<p class="ecg-sub">Loading…</p>`;
    if (!q && !a) return head() + `<p class="ecg-sub">There is no ECG quiz right now.</p>`;
    const msg = st.msg ? `<p class="ecg-error" role="alert">${esc(st.msg)}</p>` : "";
    // An ECG on screen.
    if (st.question && a && !a.done) {
      const i = st.question.i;
      const { context, ask } = splitStem(st.question.stem);
      return `<div class="ecg-qhead"><b>ECG ${i + 1} <span>of ${a.count}</span></b>${dots(a)}<span class="ecg-time ${a.deadline - now() < 60000 ? "is-low" : ""}">⏱ <b data-until="${a.deadline}">${clock((a.deadline - now()) / 1000)}</b></span></div>
        ${context ? `<p class="ecg-stem">${esc(context)}</p>` : ""}
        <button type="button" class="ecg-fig" data-e="zoom" aria-label="Open the ECG full screen"><img src="${esc(st.question.image)}" alt="ECG ${i + 1}" draggable="false"><span>🔍 Tap to enlarge</span></button>
        <form class="ecg-answer" data-e="answer"><label for="ecgAns" class="${ask ? "is-ask" : ""}">${esc(ask || "Your diagnosis")}</label>
          <input id="ecgAns" autocomplete="off" autocapitalize="sentences" spellcheck="false" maxlength="200" enterkeyhint="send" value="${esc(st.typed)}" placeholder="Type your answer">
          <button type="submit" class="ecg-cta" ${st.typed.trim() && !st.busy ? "" : "disabled"}>${i + 1 === a.count ? "Submit the last ECG ✓" : "Submit & next ECG ➜"}</button></form>
        <p class="ecg-warn">⚠ Stay on this screen · no going back</p>${msg}`;
    }
    // Came back after leaving the screen.
    if (st.left && a && !a.done) {
      return head("Attempt in progress") + `<div class="ecg-alert">⚠ You left the screen while <b>ECG ${st.left.i + 1}</b> was open, so it counts as wrong.</div>
        ${dots(a)}<p class="ecg-sub">Time left: <b data-until="${a.deadline}">${clock((a.deadline - now()) / 1000)}</b></p>
        <button type="button" class="ecg-cta" data-e="next" ${st.busy ? "disabled" : ""}>Continue: ECG ${Math.min(a.pos + 1, a.count)} of ${a.count} ➜</button>${msg}`;
    }
    if (a && a.done) {
      const pct = Math.round((a.score / a.count) * 100), secs = Math.round((a.finished_at - a.started_at) / 1000);
      const review = a.review ? `<h3 class="ecg-rev-h">Your answers</h3>${a.review.map((r, i) => `<article class="ecg-rev ${r.ok ? "is-ok" : "is-bad"}">
          <img src="${esc(r.image)}" alt="ECG ${i + 1}" loading="lazy"><div><b>ECG ${i + 1} · ${r.ok ? "✓ Correct" : "✗ Wrong"}</b>
          ${r.stem ? `<p class="ecg-stem">${esc(r.stem)}</p>` : ""}<p>Your answer: <i>${r.left ? "left the screen" : r.timeout ? "no answer (time)" : esc(r.text)}</i></p><p>Correct: <b>${esc(r.answer)}</b></p>${r.teach ? `<p class="ecg-teach">💡 ${esc(r.teach)}</p>` : ""}${appealHtml(r, i)}</div></article>`).join("")}`
        : `<p class="ecg-sub">📖 The correct answers and teaching points open here when the quiz closes${q?.closes_at ? ` at <b>${timeOf(q.closes_at)}</b>` : ""}.</p>`;
      return head("Finished") + `<div class="ecg-score"><span>Your score</span><strong>${a.score}<small>/${a.count}</small></strong><em>${pct}% · ${clock(secs)}${a.left_count ? ` · left the screen ${a.left_count}×` : ""}</em></div>${review}${msg}`;
    }
    if (a && !a.done) {
      return head("Attempt in progress") + `${dots(a)}<p class="ecg-sub">Time left: <b data-until="${a.deadline}">${clock((a.deadline - now()) / 1000)}</b></p>
        ${a.last_left !== null && a.last_left === a.pos - 1 ? `<div class="ecg-alert">⚠ <b>ECG ${a.last_left + 1}</b> was open when you left the screen, so it counts as wrong.</div>` : st.note ? `<div class="ecg-alert">${esc(st.note)}</div>` : ""}
        <button type="button" class="ecg-cta" data-e="next" ${st.busy ? "disabled" : ""}>${a.answered ? "Continue" : "Show the first ECG"}: ECG ${a.pos + 1} of ${a.count} ➜</button>
        <p class="ecg-warn">⚠ Stay on this screen once the ECG appears.</p>${msg}`;
    }
    if (q.phase === "before") return head("Starts " + dayTime(q.opens_at)) + `<div class="ecg-wait"><span>Opens in</span><b data-until="${q.opens_at}">${clock((q.opens_at - now()) / 1000)}</b></div>${rulesHtml(q)}`;
    if (q.phase === "closed") return head("Closed") + `<p class="ecg-sub">The ECG quiz closed at ${timeOf(q.closes_at)}.</p>`;
    return head(`Open until ${timeOf(q.closes_at)}`) + rulesHtml(q) + `<form class="ecg-start" data-e="start"><label for="ecgCode">Passcode (from the host)</label>
      <input id="ecgCode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="Passcode" required>
      <button type="submit" class="ecg-cta" ${st.busy ? "disabled" : ""}>Start the quiz ▶</button></form>${msg}`;
  }
  function paint() {
    if (!st.question) closeZoom();
    const focused = document.activeElement?.id, caret = document.activeElement?.selectionStart;
    const code = document.getElementById("ecgCode")?.value;
    host.innerHTML = `<section class="ecg-card ${st.question ? "is-q" : ""}">${body()}</section>`;
    if (code) { const c = document.getElementById("ecgCode"); if (c) c.value = code; }
    if (focused) { const el = document.getElementById(focused); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(caret, caret); } catch {} } }
  }
  host.addEventListener("input", (e) => {
    if (e.target.id !== "ecgAns") return;
    st.typed = e.target.value;
    // Repaint the button only.
    const b = host.querySelector(".ecg-answer .ecg-cta"); if (b) b.disabled = !st.typed.trim() || st.busy;
  });
  host.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.dataset.e;
    if (f === "start") {
      const code = document.getElementById("ecgCode").value;
      if (!await askConfirm(`Your ${Math.round(st.quiz.limit_s / 60)} minutes start now. Leaving the screen during an ECG counts it as wrong, and you cannot go back.`, { title: "Start the ECG quiz?", icon: "📈", ok: "Start" })) return;
      const d = await send({ action: "ecg_start", passcode: code });
      if (d?.attempt && !d.attempt.done) await next();
    }
    if (f === "answer" && st.question && st.typed.trim()) {
      const text = st.typed.trim(), i = st.question.i;
      if (!st.question || st.question.i !== i) return; // left the screen meanwhile
      const d = await send({ action: "ecg_answer", view: st.view, i, text });
      if (!d) return;
      st.question = null; st.view = ""; st.note = "";
      if (d.attempt && !d.attempt.done) await next(); else { paint(); onChange(); }
    }
  });
  host.addEventListener("click", async (e) => {
    const t = e.target.closest("button, .ecg-zoom"); if (!t) return;
    const a = t.dataset.e;
    if (a === "next") { st.left = null; await next(); return; }
    if (a === "appeal") {
      const i = Number(t.dataset.i), r = st.attempt?.review?.[i]; if (!r) return;
      const reason = await askText(`You wrote “${r.text}”. The key is “${r.answer}”.\n\nTell the host why it should count (e.g. a spelling slip, another accepted name).`,
        { title: `Review ECG ${i + 1}?`, icon: "🙋", ok: "Send to the host", placeholder: "e.g. spelling mistake: I meant atrial fibrillation", max: 300 });
      if (reason === null || !String(reason).trim()) return;
      if (await send({ action: "ecg_appeal", i, reason: String(reason).trim() })) await showNotice("Sent. The host will review it; the result shows here.", { title: "Review requested", icon: "🙋" });
      return;
    }
    if (a === "zoom") { openZoom(); return; }
  });
  host.addEventListener("contextmenu", (e) => { if (e.target.closest(".ecg-card img")) e.preventDefault(); });

  return {
    load,
    available: () => !!(st.quiz || st.attempt),
    // An ECG is on the screen: nothing else may take the screen.
    inQuestion: () => !!st.question,
    // Started and not finished: the phone opens on this tab.
    inProgress: () => !!(st.attempt && !st.attempt.done),
    // The quiz is open and this person has not finished it.
    pending: () => !!(st.quiz?.phase === "open" && !st.attempt?.done),
    shown() { paint(); }
  };
}

/* ===================== HOST (admin panel) ===================== */
async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.9));
    return blob && blob.type === "image/webp" && (blob.size < file.size || scale < 1) ? blob : file;
  } catch { return file; }
}
const localInput = (t) => { if (!t) return ""; const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function createEcgAdmin({ api, mediaToken }) {
  const st = { data: null, tab: "setup", form: null, open: null, err: "", busy: false, dirty: false, board: false };
  let dlg = null, timer = null;

  async function load(keepForm) {
    try {
      st.data = await api("GET", null, "&ecg=1");
      if (!keepForm || !st.form) st.form = JSON.parse(JSON.stringify(st.data.ecg));
      st.err = "";
    } catch (e) { st.err = e.message; }
    paint();
  }
  async function post(body) {
    st.busy = true; st.err = ""; paint();
    try { st.data = await api("POST", body); return true; }
    catch (e) { st.err = e.message; return false; }
    finally { st.busy = false; paint(); }
  }
  async function upload(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPG, PNG or WebP image.");
    const blob = await shrinkImage(file);
    if (blob.size > 5 * 1024 * 1024) throw new Error("The image is larger than 5 MB even after resizing.");
    let r;
    try { r = await fetch(API + "/learning/media?scope=live-ecg", { method: "POST", headers: { Authorization: "Bearer " + (await mediaToken()), "Content-Type": blob.type }, body: blob }); }
    catch { throw new Error("Could not reach ACL media storage. Check your connection."); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) throw new Error(j.message || "The image could not be uploaded (" + (j.error || r.status) + ").");
    return j.url;
  }

  function statusLine() {
    const d = st.data, e = d?.ecg; if (!e) return "";
    if (!e.saved) return `<span class="ecg-pill">Not saved yet</span>`;
    if (!e.ready) return `<span class="ecg-pill is-warn">Not ready: needs a passcode, start and end time, and an image for every ECG</span>`;
    if (d.phase === "before") return `<span class="ecg-pill">Opens ${dayTime(e.opens_at)}</span>`;
    if (d.phase === "open") return `<span class="ecg-pill is-on">● Open now · closes ${timeOf(e.closes_at)}</span>`;
    return `<span class="ecg-pill is-off">Closed ${dayTime(e.closes_at)}</span>`;
  }
  function setupHtml() {
    const f = st.form; if (!f) return "<p>Loading…</p>";
    return `<div class="ecg-a-grid">
      <label>Title<input data-f="title" value="${esc(f.title)}" maxlength="80"></label>
      <label>Passcode <small>(tell it at the right time)</small><span class="ecg-a-row"><input data-f="passcode" value="${esc(f.passcode)}" maxlength="20" placeholder="e.g. HEART7"><button type="button" data-a="gen" title="Make a passcode">🎲</button></span></label>
      <label>Start<input type="datetime-local" data-f="opens_at" value="${localInput(f.opens_at)}"></label>
      <label>End<input type="datetime-local" data-f="closes_at" value="${localInput(f.closes_at)}"></label>
      <label>Time per person (minutes)<input type="number" min="1" max="120" data-f="limit_m" value="${Math.round(f.limit_s / 60)}"></label>
      <div class="ecg-a-quick"><button type="button" data-a="opennow">▶ Start now (1 hour)</button><button type="button" data-a="closenow" class="danger">⏹ End now</button></div></div>
      <p class="ecg-a-note">Anyone with the passcode can start any time between Start and End, and has the time per person (cut short at End). Correct answers and teaching points open on phones after End.</p>
      <div class="ecg-a-list">${f.questions.map((q, i) => `<article class="ecg-a-q">
        <div class="ecg-a-img">${q.image ? `<img src="${esc(q.image)}" alt="ECG ${i + 1}">` : `<span>No image yet</span>`}
          <label class="ecg-a-up">${q.image ? "Replace image" : "⬆ Upload ECG image"}<input type="file" accept="image/jpeg,image/png,image/webp" data-up="${i}" hidden></label></div>
        <div class="ecg-a-fields"><b>ECG ${i + 1}</b>
          <label>Question / hint <small>(shown above the ECG while answering, e.g. "55-year-old with palpitations. What is the rhythm?")</small><textarea data-q="${i}" data-k="stem" rows="2" maxlength="400" placeholder="Optional">${esc(q.stem || "")}</textarea></label>
          <label>Correct diagnosis<input data-q="${i}" data-k="answer" value="${esc(q.answer)}" maxlength="120"></label>
          <label>Also accept <small>(comma-separated; "a+b" = both words anywhere)</small><textarea data-q="${i}" data-k="accept" rows="2">${esc((q.accept || []).join(", "))}</textarea></label>
          <label>Teaching point <small>(shown after the quiz closes)</small><textarea data-q="${i}" data-k="teach" rows="2" maxlength="600">${esc(q.teach || "")}</textarea></label></div>
        <div class="ecg-a-move"><button type="button" data-mv="${i}:-1" ${i ? "" : "disabled"} title="Move up">↑</button><button type="button" data-mv="${i}:1" ${i < f.questions.length - 1 ? "" : "disabled"} title="Move down">↓</button><button type="button" data-del="${i}" title="Remove">✕</button></div></article>`).join("")}
      <button type="button" data-a="add" class="ecg-a-add">+ Add an ECG</button></div>`;
  }
  const rowStatus = (r) => (r.finished_at ? (r.answers.some((x) => x.timeout) ? "⏱ time up" : "✓ finished") : `ECG ${r.pos + 1} now`);
  const pendingOf = (r) => r.answers.filter((x) => x.appeal?.status === "pending").length;
  function resultsHtml() {
    const rows = st.data?.results || [], e = st.data?.ecg;
    if (!rows.length) return `<p class="ecg-a-note">Nobody has started yet.</p>`;
    const count = e?.questions?.length || 0;
    const done = rows.filter((r) => r.finished_at).length;
    const waiting = rows.reduce((s, r) => s + pendingOf(r), 0);
    return `${waiting ? `<p class="ecg-a-alert">🙋 <b>${waiting}</b> review request${waiting > 1 ? "s" : ""} waiting. Tap the name, read the reason, then Accept or Decline.</p>` : ""}<p class="ecg-a-note"><b>${rows.length}</b> started · <b>${done}</b> finished · average <b>${(rows.filter((r) => r.finished_at).reduce((s, r) => s + r.score, 0) / Math.max(1, done)).toFixed(1)}</b>/${count}. Tap a name to see the answers.</p>
      <table class="ecg-a-table"><thead><tr><th>#</th><th>Name</th><th>Score</th><th>Time</th><th>Left</th><th>Status</th></tr></thead><tbody>
      ${rows.map((r, n) => `<tr data-open="${r.guest_id}" class="${st.open === r.guest_id ? "is-open" : ""}"><td>${n + 1}</td><td>${esc(r.name)}${pendingOf(r) ? ` <span class="ecg-pill is-warn">🙋 ${pendingOf(r)} review</span>` : ""}</td><td><b>${r.score}</b>/${count}</td><td>${r.seconds !== null ? clock(r.seconds) : "–"}</td><td>${r.left_count || ""}</td><td>${rowStatus(r)}</td></tr>
        ${st.open === r.guest_id ? `<tr class="ecg-a-detail"><td colspan="6">${(e?.questions || []).map((q, i) => {
          const x = r.answers.find((y) => y.i === i);
          if (!x) return `<p><b>ECG ${i + 1}</b> · not reached yet</p>`;
          if (x.appeal) return `<p class="${x.ok ? "is-ok" : "is-bad"} ecg-a-appeal is-${esc(x.appeal.status)}"><b>ECG ${i + 1}</b> · “${esc(x.text)}” → ${x.ok ? "✓" : "✗"} <small>key: ${esc(q.answer)}</small><br>
            🙋 <b>${x.appeal.status === "pending" ? "Review requested" : x.appeal.status === "accepted" ? "Review accepted" : "Review declined"}:</b> “${esc(x.appeal.reason)}”${x.appeal.note ? ` <small>· your note: ${esc(x.appeal.note)}</small>` : ""}<br>
            <button type="button" class="primary" data-decide="${r.guest_id}:${i}:1">✓ Accept (count correct)</button><button type="button" class="danger" data-decide="${r.guest_id}:${i}:0">✗ Decline</button></p>`;
          return `<p class="${x.ok ? "is-ok" : "is-bad"}"><b>ECG ${i + 1}</b> · ${x.left ? "🚫 left the screen" : x.timeout ? "⏱ no answer (time)" : `“${esc(x.text)}”`} → ${x.ok ? "✓" : "✗"} <small>key: ${esc(q.answer)}${x.marked ? " · marked by you" : ""}${x.sec ? ` · ${x.sec}s` : ""}</small>
            ${!x.left && !x.timeout ? `<button type="button" data-mark="${r.guest_id}:${i}:${x.ok ? 0 : 1}">${x.ok ? "Mark wrong" : "Mark correct"}</button>` : ""}</p>`;
        }).join("")}<button type="button" class="danger" data-retake="${r.guest_id}">Let ${esc(r.name)} take it again</button></td></tr>` : ""}`).join("")}</tbody></table>`;
  }
  function boardHtml() {
    const rows = (st.data?.results || []).filter((r) => r.finished_at).slice(0, 10), count = st.data?.ecg?.questions?.length || 0;
    return `<div class="ecg-board"><span class="ecg-logo">${PULSE}</span><h2>${esc(st.data?.ecg?.title || "ECG Demystified Quiz")} · Top 10</h2><ol>${rows.map((r) => `<li><span>${esc(r.name)}</span><b>${r.score}/${count}</b><small>${clock(r.seconds)}</small></li>`).join("") || "<li><span>No finished attempts yet</span></li>"}</ol>
      <button type="button" data-a="boardoff">✕ Close</button></div>`;
  }
  function paint() {
    if (!dlg) return;
    const scroll = dlg.querySelector(".ecg-a-body")?.scrollTop || 0;
    const n = st.data?.results?.length || 0;
    dlg.innerHTML = st.board ? boardHtml() : `<div class="ecg-a-head"><span class="ecg-logo">${PULSE}</span><strong>ECG Demystified <small>· quiz</small></strong>${statusLine()}<span class="ecg-a-sp"></span>
      <button type="button" data-a="close" aria-label="Close">✕</button></div>
      <nav class="ecg-a-tabs"><button type="button" data-tab="setup" aria-pressed="${st.tab === "setup"}">Set-up</button><button type="button" data-tab="results" aria-pressed="${st.tab === "results"}">Results (${n})${(st.data?.results || []).reduce((s, r) => s + pendingOf(r), 0) ? ` · 🙋 ${(st.data.results).reduce((s, r) => s + pendingOf(r), 0)}` : ""}</button></nav>
      <div class="ecg-a-body">${st.err ? `<p class="ecg-error" role="alert">${esc(st.err)}</p>` : ""}${st.tab === "setup" ? setupHtml() : resultsHtml()}</div>
      <div class="ecg-a-foot">${st.tab === "setup" ? `<button type="button" class="primary" data-a="save" ${st.busy ? "disabled" : ""}>${st.busy ? "Saving…" : st.dirty ? "💾 Save changes" : "💾 Save"}</button>`
        : `<button type="button" data-a="csv">⬇ Export (Excel/CSV)</button><button type="button" data-a="board">📺 Top 10 on screen</button><button type="button" data-a="refresh">↻ Refresh</button>`}</div>`;
    const b = dlg.querySelector(".ecg-a-body"); if (b) b.scrollTop = scroll;
  }
  function readForm() {
    const f = st.form;
    dlg.querySelectorAll("[data-f]").forEach((el) => {
      const k = el.dataset.f;
      if (k === "opens_at" || k === "closes_at") f[k] = el.value ? new Date(el.value).getTime() : null;
      else if (k === "limit_m") f.limit_s = Math.round(Number(el.value || 0) * 60);
      else f[k] = el.value;
    });
    dlg.querySelectorAll("[data-q]").forEach((el) => {
      const q = f.questions[Number(el.dataset.q)]; if (!q) return;
      q[el.dataset.k] = el.dataset.k === "accept" ? el.value.split(/[\n,;]/).map((x) => x.trim()).filter(Boolean) : el.value;
    });
  }
  async function save() {
    readForm();
    const f = st.form;
    const ok = await post({ action: "ecg_save", title: f.title, passcode: f.passcode, opens_at: f.opens_at, closes_at: f.closes_at, limit_s: f.limit_s, questions: f.questions });
    if (ok) { st.form = JSON.parse(JSON.stringify(st.data.ecg)); st.dirty = false; paint(); }
    return ok;
  }
  function csv() {
    const e = st.data?.ecg, rows = st.data?.results || [];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Rank", "Name", "Score", "Out of", "Time (s)", "Left screen", "Started", "Finished", ...(e?.questions || []).flatMap((_, i) => [`ECG ${i + 1} answer`, `ECG ${i + 1} ✓`])];
    const lines = rows.map((r, n) => [n + 1, r.name, r.score, e?.questions?.length, r.seconds ?? "", r.left_count, new Date(r.started_at).toLocaleString(), r.finished_at ? new Date(r.finished_at).toLocaleString() : "",
      ...(e?.questions || []).flatMap((_, i) => { const x = r.answers.find((y) => y.i === i); return [x ? (x.left ? "(left the screen)" : x.timeout ? "(time)" : x.text) : "", x ? (x.ok ? 1 : 0) : ""]; })]);
    const blob = new Blob(["﻿" + [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (e?.title || "ECG Demystified quiz").replace(/[^\w -]+/g, "") + " results.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function bind() {
    dlg.addEventListener("input", (e) => { if (e.target.matches("[data-f], [data-q]")) st.dirty = true; });
    dlg.addEventListener("change", async (e) => {
      const i = e.target.dataset.up; if (i === undefined || !e.target.files?.[0]) return;
      readForm();
      const box = e.target.closest(".ecg-a-img"); box.classList.add("is-busy");
      try { st.form.questions[Number(i)].image = await upload(e.target.files[0]); st.dirty = true; st.err = ""; }
      catch (ex) { st.err = `ECG ${Number(i) + 1}: ${ex.message}`; }
      paint();
    });
    dlg.addEventListener("click", async (e) => {
      const t = e.target.closest("button, tr[data-open]"); if (!t) return;
      if (t.dataset.tab) { if (st.tab === "setup") readForm(); st.tab = t.dataset.tab; if (st.tab === "results") await load(true); else paint(); return; }
      if (t.dataset.open) { st.open = st.open === t.dataset.open ? null : t.dataset.open; paint(); return; }
      if (t.dataset.mv) { readForm(); const [i, d] = t.dataset.mv.split(":").map(Number); const q = st.form.questions; [q[i], q[i + d]] = [q[i + d], q[i]]; st.dirty = true; paint(); return; }
      if (t.dataset.del) {
        readForm(); const i = Number(t.dataset.del);
        if (!await askConfirm(`ECG ${i + 1} (${st.form.questions[i].answer || "no diagnosis"}) is removed when you save.`, { title: "Remove this ECG?", icon: "✕", ok: "Remove", danger: true })) return;
        st.form.questions.splice(i, 1); st.dirty = true; paint(); return;
      }
      if (t.dataset.decide) {
        const [g, i, ok] = t.dataset.decide.split(":");
        const note = await askText(ok === "1" ? "Optional note for the participant." : "Optional: tell the participant why (they see it on their phone).",
          { title: ok === "1" ? "Accept: count it correct" : "Decline the review", icon: "🙋", ok: ok === "1" ? "Accept" : "Decline", placeholder: "Optional", max: 300 });
        if (note === null) return;
        await post({ action: "ecg_mark", guest_id: g, i: Number(i), ok: ok === "1", note: String(note || "").trim() }); return;
      }
      if (t.dataset.mark) { const [g, i, ok] = t.dataset.mark.split(":"); await post({ action: "ecg_mark", guest_id: g, i: Number(i), ok: ok === "1" }); return; }
      if (t.dataset.retake) {
        const r = st.data.results.find((x) => x.guest_id === t.dataset.retake);
        if (!await askConfirm(`${r?.name || "This person"}'s attempt and answers are deleted, so they can start again with the passcode.`, { title: "Allow a new attempt?", icon: "🔁", ok: "Delete and allow", danger: true })) return;
        await post({ action: "ecg_reset_attempt", guest_id: t.dataset.retake }); st.open = null; return;
      }
      const a = t.dataset.a;
      if (a === "close") { if (st.dirty && !await askConfirm("Your changes are not saved.", { title: "Close without saving?", icon: "⚠", ok: "Close", danger: true })) return; close(); return; }
      if (a === "gen") { readForm(); st.form.passcode = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[b % 31]).join(""); st.dirty = true; paint(); return; }
      if (a === "add") { readForm(); st.form.questions.push({ image: "", stem: "", answer: "", accept: [], teach: "" }); st.dirty = true; paint(); dlg.querySelector(".ecg-a-body").scrollTop = 1e6; return; }
      if (a === "opennow") { readForm(); st.form.opens_at = Date.now(); if (!st.form.closes_at || st.form.closes_at <= Date.now()) st.form.closes_at = Date.now() + 3600e3; paint(); await save(); return; }
      if (a === "closenow") {
        if (!await askConfirm("Nobody can start any more, and anyone still answering is stopped now. Unanswered ECGs count as wrong. The review opens on phones.", { title: "End the ECG quiz now?", icon: "⏹", ok: "End now", danger: true })) return;
        readForm(); st.form.closes_at = Date.now(); if (!st.form.opens_at || st.form.opens_at >= st.form.closes_at) st.form.opens_at = st.form.closes_at - 60e3; paint(); await save(); return;
      }
      if (a === "save") { if (await save()) await showNotice(st.data.ecg.ready ? "Saved. Participants see it in the 📈 ECG Demystified tab." : "Saved as a draft. It appears on phones once it has a passcode, start and end, and every image.", { title: "ECG quiz saved", icon: "💾" }); return; }
      if (a === "refresh") { await load(true); return; }
      if (a === "csv") { csv(); return; }
      if (a === "board") { st.board = true; paint(); try { await dlg.requestFullscreen?.(); } catch {} return; }
      if (a === "boardoff") { st.board = false; if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); paint(); return; }
    });
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); if (st.board) { st.board = false; paint(); } });
  }
  function close() { clearInterval(timer); timer = null; dlg?.close(); dlg?.remove(); dlg = null; }

  return {
    async open() {
      if (dlg) return;
      dlg = document.createElement("dialog"); dlg.className = "ecg-admin";
      document.body.append(dlg); bind(); dlg.showModal();
      st.tab = "setup"; st.dirty = false; st.board = false; st.form = null;
      paint(); await load();
      // Live results while the panel is open.
      timer = setInterval(() => { if (st.tab === "results" || st.board) void load(true); }, 8000);
    }
  };
}
