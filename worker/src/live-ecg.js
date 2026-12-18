// ECG Demystified quiz inside a public live event (live.html).
//
// Self-paced: each participant starts when they like between the start and end time, with the
// passcode the host gives out, and has a personal time limit (never past the end time).
// Strict rules, enforced here and not only in the page:
//  - one ECG at a time, in order; a submitted answer can never be changed or revisited;
//  - every ECG is bound to the one screen that first showed it (a random "view" id kept only in
//    the page's memory). Leaving the screen, reloading, or opening it on another device counts
//    that ECG as wrong and moves on;
//  - the correct diagnoses are never sent to a phone before the quiz closes.
import { normalizeDiagnosis, suggestDiagnosis } from "./diagnosis-match.js";

const IMAGE_RE = /^https:\/\/pub-[a-z0-9]+\.r2\.dev\/uploads\/[A-Za-z0-9/_.-]+$/;
const VIEW_RE = /^[A-Za-z0-9_-]{12,64}$/;
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const normCode = (v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");

// Starting set, shown to the host until they save their own (images are uploaded by the host).
export const ECG_DEFAULTS = [
  { answer: "Atrial fibrillation", accept: ["atrial fibrillation", "af", "afib", "a fib", "fibrillation+atrial"],
    teach: "Irregularly irregular rhythm with no discernible P waves and a chaotic fibrillatory baseline; the ventricular rate varies from beat to beat." },
  { answer: "Mobitz type II (second-degree AV block)", accept: ["mobitz ii", "mobitz 2", "mobitz type ii", "mobitz type 2", "second degree+type ii", "second degree+type 2", "2nd degree+type ii", "2nd degree+type 2", "2nd degree+mobitz ii", "2nd degree+mobitz 2"],
    teach: "Constant PR interval in the conducted beats with sudden non-conducted P waves. Usually infranodal (often with a wide QRS): high risk of complete heart block, so pacing is usually indicated." },
  { answer: "Anterolateral STEMI", accept: ["anterolateral+stemi", "anterolateral+st elevation", "anterolateral+infarction", "anterolateral+mi", "anterior+lateral+stemi", "anterior+lateral+st elevation"],
    teach: "ST elevation in the anterior (V2–V4) and lateral (V5–V6, I, aVL) leads with reciprocal inferior ST depression; usually an LAD occlusion. Activate the cath lab for immediate reperfusion." },
  { answer: "AVNRT", accept: ["avnrt", "av nodal+reentrant", "av nodal+reentry", "atrioventricular nodal+reentrant", "atrioventricular nodal+reentry", "av node+reentrant", "av node+reentry"],
    teach: "Regular narrow-complex tachycardia (often 150–250 bpm) with P waves hidden in or just after the QRS (pseudo-r′ in V1, pseudo-S in the inferior leads). Terminates with vagal manoeuvres or adenosine." },
  { answer: "Left bundle branch block (LBBB)", accept: ["lbbb", "left bundle branch block", "left bundle+block", "left bbb"],
    teach: "QRS ≥ 120 ms, broad notched R in I, aVL, V5–V6, deep S in V1, no septal q waves laterally, and ST-T changes opposite to the main QRS direction." }
].map((q) => ({ image: "", ...q }));

const phaseOf = (quiz, now) => (!quiz?.opens_at || !quiz?.closes_at ? "draft" : now < ms(quiz.opens_at) ? "before" : now < ms(quiz.closes_at) ? "open" : "closed");
const readyOf = (quiz) => !!(quiz && quiz.passcode && quiz.opens_at && quiz.closes_at && quiz.questions?.length && quiz.questions.every((q) => q.image && q.answer));
const keysOf = (q) => [q.answer, ...(Array.isArray(q.accept) ? q.accept : [])];
// Stricter than the shared matcher: abbreviations must be exact (AVRT is not AVNRT), and a
// qualifier that changes the diagnosis ("incomplete LBBB") must also be in the key.
const QUALIFIERS = ["incomplete", "partial", "pseudo", "old", "previous", "possible", "probable", "rule out"];
function gradeText(text, q) {
  const r = suggestDiagnosis(text, keysOf(q));
  if (r.suggested !== "correct") return false;
  if (r.typo && /^[a-z0-9]{2,7}$/.test(normalizeDiagnosis(r.matched).replace(/\s+/g, ""))) return false;
  const typed = " " + normalizeDiagnosis(text) + " ", key = " " + keysOf(q).map(normalizeDiagnosis).join(" ") + " ";
  return !QUALIFIERS.some((w) => typed.includes(" " + w + " ") && !key.includes(" " + w + " "));
}
export { gradeText };

async function loadQuiz(sql, eventId) {
  const [quiz] = await sql`SELECT title, passcode, opens_at, closes_at, limit_s, questions, updated_at FROM public.live_ecg_quizzes WHERE event_id = ${eventId}`;
  return quiz || null;
}

// Each person's end: their own time limit, but never after the quiz's end time (which the host may move).
const endOf = (a, quiz) => Math.min(ms(a.deadline), ms(quiz.closes_at) || Infinity);

// Time is up for this attempt: every ECG not answered counts as wrong.
async function finalizeIfLate(sql, eventId, a, quiz, now) {
  if (!a || a.finished_at || now < endOf(a, quiz)) return a;
  const answers = [...(a.answers || [])];
  for (let i = answers.length; i < quiz.questions.length; i++) answers.push({ i, text: "", ok: false, timeout: true });
  const [row] = await sql`UPDATE public.live_ecg_attempts SET answers = ${sql.json(answers)}, pos = ${quiz.questions.length}, view = NULL, shown_at = NULL,
      finished_at = ${new Date(endOf(a, quiz))}, score = ${answers.filter((x) => x.ok).length}
    WHERE event_id = ${eventId} AND guest_id = ${a.guest_id} AND finished_at IS NULL RETURNING *`;
  return row || a;
}

async function loadAttempt(sql, eventId, guestId) {
  const [a] = await sql`SELECT guest_id::text AS guest_id, started_at, deadline, pos, view, shown_at, answers, finished_at, score, left_count
    FROM public.live_ecg_attempts WHERE event_id = ${eventId} AND guest_id = ${guestId}`;
  return a || null;
}

function publicQuiz(quiz, now) {
  const phase = phaseOf(quiz, now);
  if (!quiz || phase === "draft" || !readyOf(quiz)) return null;
  return { title: quiz.title, opens_at: ms(quiz.opens_at), closes_at: ms(quiz.closes_at), limit_s: quiz.limit_s, count: quiz.questions.length, phase };
}

function publicAttempt(a, quiz, now) {
  if (!a) return null;
  const closed = phaseOf(quiz, now) === "closed";
  const answers = a.answers || [];
  const out = {
    started_at: ms(a.started_at), deadline: endOf(a, quiz), pos: a.pos, count: quiz.questions.length,
    done: !!a.finished_at, finished_at: ms(a.finished_at), answered: answers.length, left_count: a.left_count,
    // The last ECG was lost by leaving the screen (so the phone can say which one).
    last_left: answers.length && answers[answers.length - 1].left ? answers[answers.length - 1].i : null
  };
  if (a.finished_at) out.score = a.score;
  // The full review (with the correct diagnoses) only once the quiz has closed for everyone.
  if (a.finished_at && closed) out.review = quiz.questions.map((q, i) => {
    const x = answers.find((r) => r.i === i) || {};
    return { image: q.image, stem: q.stem || "", answer: q.answer, teach: q.teach || "", text: x.text || "", ok: !!x.ok, left: !!x.left, timeout: !!x.timeout,
      // A typed answer marked wrong can be sent to the host for a manual review (e.g. a spelling slip).
      can_appeal: !x.ok && !x.left && !x.timeout && !!x.text && !x.appeal,
      appeal: x.appeal ? { status: x.appeal.status, reason: x.appeal.reason, note: x.appeal.note || "" } : null };
  });
  return out;
}

const stateFor = (quiz, a, now, extra = {}) => ({ ok: true, ecg: publicQuiz(quiz, now), attempt: publicAttempt(a, quiz, now), now, ...extra });

// Counts the ECG on screen as wrong because its screen was left; moves to the next one.
async function markLeft(sql, eventId, a, quiz, reason) {
  const answers = [...(a.answers || []), { i: a.pos, text: "", ok: false, left: true, reason, at: Date.now() }];
  const last = a.pos + 1 >= quiz.questions.length;
  const [row] = await sql`UPDATE public.live_ecg_attempts SET answers = ${sql.json(answers)}, pos = pos + 1, view = NULL, shown_at = NULL,
      left_count = left_count + 1, finished_at = CASE WHEN ${last} THEN now() ELSE NULL END
    WHERE event_id = ${eventId} AND guest_id = ${a.guest_id} AND pos = ${a.pos} AND finished_at IS NULL RETURNING guest_id::text AS guest_id, *`;
  return row || null;
}

/* ---------------- participant (phone) ---------------- */
export async function ecgGuest({ sql, origin, reply, body, event, guest, method }) {
  const fail = (code, message, status = 409) => reply({ error: code, message }, status, origin);
  const now = Date.now();
  const quiz = await loadQuiz(sql, event.id);
  let a = await loadAttempt(sql, event.id, guest.id);
  if (quiz && a) a = await finalizeIfLate(sql, event.id, a, quiz, now);
  if (method === "GET") return reply(stateFor(quiz, a, now), 200, origin);

  const action = String(body.action || "");
  if (!quiz || !readyOf(quiz)) return fail("no_quiz", "There is no ECG quiz in this event yet.", 404);
  const view = String(body.view || "");

  if (action === "ecg_start") {
    if (a) return reply(stateFor(quiz, a, now), 200, origin);
    const phase = phaseOf(quiz, now);
    if (phase === "before") return fail("not_open", "The ECG quiz has not started yet.");
    if (phase !== "open") return fail("closed", "The ECG quiz has closed.");
    if (normCode(body.passcode) !== normCode(quiz.passcode)) {
      await new Promise((r) => setTimeout(r, 1200)); // slows down guessing
      return fail("wrong_passcode", "Wrong passcode. Ask the host for the passcode.", 403);
    }
    const deadline = new Date(Math.min(now + quiz.limit_s * 1000, ms(quiz.closes_at)));
    await sql`INSERT INTO public.live_ecg_attempts (event_id, guest_id, deadline) VALUES (${event.id}, ${guest.id}, ${deadline}) ON CONFLICT DO NOTHING`;
    return reply(stateFor(quiz, await loadAttempt(sql, event.id, guest.id), now), 200, origin);
  }

  if (!a) return fail("not_started", "Start the quiz with the passcode first.");

  if (action === "ecg_appeal") {
    // After the quiz closes, a typed answer marked wrong can be sent to the host with a reason.
    if (!a.finished_at || phaseOf(quiz, now) !== "closed") return fail("not_yet", "You can ask for a review once the quiz has closed.");
    const i = Number(body.i), reason = clean(body.reason, 300);
    if (!reason) return fail("reason_required", "Write why your answer should count.", 400);
    const x = (a.answers || []).find((r) => r.i === i);
    if (!x || x.ok || x.left || x.timeout || !x.text) return fail("not_allowed", "Only a typed answer marked wrong can be reviewed.");
    if (x.appeal) return fail("already_sent", "You already asked for a review of this ECG.");
    const answers = a.answers.map((r) => (r.i === i ? { ...r, appeal: { reason, at: now, status: "pending" } } : r));
    const [row] = await sql`UPDATE public.live_ecg_attempts SET answers = ${sql.json(answers)}
      WHERE event_id = ${event.id} AND guest_id = ${guest.id} RETURNING guest_id::text AS guest_id, *`;
    return reply(stateFor(quiz, row || a, now, { appealed: true }), 200, origin);
  }

  if (a.finished_at) return reply(stateFor(quiz, a, now, { finished: true }), 200, origin);
  if (!VIEW_RE.test(view)) return fail("invalid_view", "Please reload the page.", 400);

  if (action === "ecg_view") {
    // The same screen asking again (e.g. a retry): show the same ECG.
    let leftBefore = false;
    if (a.view !== view && a.shown_at) {
      // This ECG was already shown on another screen (page reloaded, left, another device): wrong.
      a = await markLeft(sql, event.id, a, quiz, "reopened");
      if (!a) return fail("busy", "Please try again.");
      leftBefore = true;
      if (a.finished_at) return reply(stateFor(quiz, a, now, { left_before: true }), 200, origin);
    }
    if (a.view !== view) {
      const [row] = await sql`UPDATE public.live_ecg_attempts SET view = ${view}, shown_at = now()
        WHERE event_id = ${event.id} AND guest_id = ${guest.id} AND pos = ${a.pos} AND finished_at IS NULL AND shown_at IS NULL
        RETURNING guest_id::text AS guest_id, *`;
      if (!row) return fail("busy", "Please try again.");
      a = row;
    }
    const q = quiz.questions[a.pos];
    return reply(stateFor(quiz, a, now, { question: { i: a.pos, image: q.image, stem: q.stem || "" }, left_before: leftBefore }), 200, origin);
  }

  if (action === "ecg_left") {
    if (a.view !== view) return reply(stateFor(quiz, a, now), 200, origin);
    const row = await markLeft(sql, event.id, a, quiz, String(body.reason || "hidden").slice(0, 20));
    return reply(stateFor(quiz, row || a, now, { left: true }), 200, origin);
  }

  if (action === "ecg_answer") {
    if (a.view !== view || Number(body.i) !== a.pos) return fail("stale", "This ECG is no longer on your screen.");
    const text = clean(body.text, 200);
    if (!text) return fail("answer_required", "Type your diagnosis.", 400);
    const q = quiz.questions[a.pos];
    const ok = gradeText(text, q);
    const answers = [...(a.answers || []), { i: a.pos, text, ok, auto: ok, sec: Math.round((now - ms(a.shown_at)) / 1000), at: now }];
    const last = a.pos + 1 >= quiz.questions.length;
    const [row] = await sql`UPDATE public.live_ecg_attempts SET answers = ${sql.json(answers)}, pos = pos + 1, view = NULL, shown_at = NULL,
        score = score + ${ok ? 1 : 0}, finished_at = CASE WHEN ${last} THEN now() ELSE NULL END
      WHERE event_id = ${event.id} AND guest_id = ${guest.id} AND pos = ${a.pos} AND view = ${view} AND finished_at IS NULL
      RETURNING guest_id::text AS guest_id, *`;
    if (!row) return fail("stale", "This ECG is no longer on your screen.");
    return reply(stateFor(quiz, row, now, { saved: true }), 200, origin);
  }
  return fail("unsupported_action", "Unknown action.", 400);
}

/* ---------------- host (admin) ---------------- */
function adminQuiz(quiz) {
  if (!quiz) return { saved: false, title: "ECG Demystified Quiz", passcode: "", opens_at: null, closes_at: null, limit_s: 600, questions: ECG_DEFAULTS };
  return { saved: true, title: quiz.title, passcode: quiz.passcode, opens_at: ms(quiz.opens_at), closes_at: ms(quiz.closes_at), limit_s: quiz.limit_s, questions: quiz.questions, ready: readyOf(quiz) };
}

async function results(sql, eventId, quiz, now) {
  if (!quiz) return [];
  const rows = await sql`SELECT a.guest_id::text AS guest_id, g.name, a.started_at, a.deadline, a.pos, a.view, a.shown_at, a.answers, a.finished_at, a.score, a.left_count
    FROM public.live_ecg_attempts a JOIN public.live_event_guests g ON g.guest_id = a.guest_id WHERE a.event_id = ${eventId} AND (to_jsonb(g) ->> 'banned_at') IS NULL`;
  const out = [];
  for (let r of rows) {
    r = await finalizeIfLate(sql, eventId, r, quiz, now);
    const name = rows.find((x) => x.guest_id === r.guest_id)?.name || r.name;
    out.push({ guest_id: r.guest_id, name, started_at: ms(r.started_at), finished_at: ms(r.finished_at), pos: r.pos,
      score: r.score, left_count: r.left_count, answers: r.answers || [],
      deadline: endOf(r, quiz), seconds: r.finished_at ? Math.round((ms(r.finished_at) - ms(r.started_at)) / 1000) : null });
  }
  // Best score first, then the fastest.
  return out.sort((x, y) => (y.score - x.score) || ((x.seconds ?? 1e9) - (y.seconds ?? 1e9)));
}

// Adding accepted answers re-grades the answers already given: a wrong answer the key now
// accepts becomes correct. It only ever adds points (a correct answer is never taken away
// automatically). Left alone: answers the host decided by hand ("Mark correct" / a review
// decision), left-the-screen and timeout answers. Returns how many verdicts changed.
function regradeAnswers(answers, quiz) {
  let changed = 0;
  const out = (answers || []).map((x) => {
    const q = quiz.questions[x.i];
    if (!q || x.ok || x.marked || x.left || x.timeout || !String(x.text || "").trim()) return x;
    const ok = gradeText(x.text, q);
    if (!ok) return x;
    changed++;
    const appeal = ok && x.appeal && x.appeal.status === "pending" ? { ...x.appeal, status: "accepted", note: x.appeal.note || "Accepted after the answer key was updated.", decided_at: Date.now() } : x.appeal;
    return { ...x, ok, auto: ok, regraded: true, ...(appeal ? { appeal } : {}) };
  });
  return { answers: out, changed };
}
async function regradeAll(sql, eventId, quiz) {
  if (!quiz) return 0;
  const rows = await sql`SELECT guest_id::text AS guest_id, answers FROM public.live_ecg_attempts WHERE event_id = ${eventId}`;
  let total = 0;
  for (const r of rows) {
    const { answers, changed } = regradeAnswers(r.answers, quiz);
    if (!changed) continue;
    // Only if no answer arrived meanwhile (a running attempt); otherwise the next save re-grades it.
    const done = await sql`UPDATE public.live_ecg_attempts SET answers = ${sql.json(answers)}, score = ${answers.filter((x) => x.ok).length}
      WHERE event_id = ${eventId} AND guest_id::text = ${r.guest_id} AND jsonb_array_length(answers) = ${answers.length} RETURNING guest_id`;
    if (done.length) total += changed;
  }
  return total;
}
export { regradeAnswers };

export async function ecgAdmin({ sql, origin, reply, body, event, method }) {
  const fail = (code, message, status = 400) => reply({ error: code, message }, status, origin);
  const now = Date.now();
  const action = String(body.action || "");
  let quiz = await loadQuiz(sql, event.id);

  if (method === "POST" && action === "ecg_save") {
    const title = clean(body.title, 80) || "ECG Demystified Quiz";
    const passcode = clean(body.passcode, 20);
    const opens = body.opens_at ? new Date(Number(body.opens_at)) : null, closes = body.closes_at ? new Date(Number(body.closes_at)) : null;
    const limit = Math.round(Number(body.limit_s));
    if ((opens && isNaN(opens)) || (closes && isNaN(closes))) return fail("invalid_time", "Check the start and end time.");
    if (opens && closes && closes <= opens) return fail("invalid_time", "The end time must be after the start time.");
    if (!Number.isFinite(limit) || limit < 60 || limit > 7200) return fail("invalid_limit", "The time limit must be between 1 and 120 minutes.");
    const list = Array.isArray(body.questions) ? body.questions.slice(0, 30) : [];
    if (!list.length) return fail("no_questions", "Add at least one ECG.");
    const questions = [];
    for (const [n, q] of list.entries()) {
      const answer = clean(q?.answer, 120);
      const image = clean(q?.image, 1000);
      if (!answer) return fail("answer_required", `ECG ${n + 1}: write the correct diagnosis.`);
      if (image && !IMAGE_RE.test(image)) return fail("invalid_image", `ECG ${n + 1}: upload the image again.`);
      const accept = (Array.isArray(q?.accept) ? q.accept : String(q?.accept || "").split(/[\n,;]/)).map((k) => clean(k, 120)).filter(Boolean).slice(0, 40);
      // stem: the question shown above the ECG (e.g. the clinical scenario), a hint for the candidate.
      questions.push({ image, stem: clean(q?.stem, 400), answer, accept, teach: clean(q?.teach, 600) });
    }
    if (quiz && phaseOf(quiz, now) === "open") {
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.live_ecg_attempts WHERE event_id = ${event.id}`;
      if (n && questions.length !== quiz.questions.length) return fail("quiz_running", "People are taking the quiz: you can edit the ECGs, but not add or remove them now.", 409);
    }
    await sql`INSERT INTO public.live_ecg_quizzes (event_id, title, passcode, opens_at, closes_at, limit_s, questions)
      VALUES (${event.id}, ${title}, ${passcode}, ${opens}, ${closes}, ${limit}, ${sql.json(questions)})
      ON CONFLICT (event_id) DO UPDATE SET title = excluded.title, passcode = excluded.passcode, opens_at = excluded.opens_at, closes_at = excluded.closes_at,
        limit_s = excluded.limit_s, questions = excluded.questions, updated_at = now()`;
    quiz = await loadQuiz(sql, event.id);
    await regradeAll(sql, event.id, quiz);
  } else if (method === "POST" && action === "ecg_mark") {
    // The host overrides the automatic verdict of one typed diagnosis.
    const guestId = String(body.guest_id || ""), i = Number(body.i);
    const [a] = await sql`SELECT answers FROM public.live_ecg_attempts WHERE event_id = ${event.id} AND guest_id::text = ${guestId}`;
    if (!a) return fail("no_attempt", "This attempt no longer exists.", 404);
    // Deciding a review request: correct = accepted, wrong = declined (with an optional note for the participant).
    const note = clean(body.note, 300);
    const answers = (a.answers || []).map((x) => (x.i === i && !x.left && !x.timeout ? { ...x, ok: !!body.ok, marked: true,
      ...(x.appeal ? { appeal: { ...x.appeal, status: body.ok ? "accepted" : "declined", note: note || x.appeal.note || "", decided_at: now } } : {}) } : x));
    await sql`UPDATE public.live_ecg_attempts SET answers = ${sql.json(answers)}, score = ${answers.filter((x) => x.ok).length}
      WHERE event_id = ${event.id} AND guest_id::text = ${guestId}`;
  } else if (method === "POST" && action === "ecg_reset_attempt") {
    // Lets one participant take the quiz again (e.g. their phone died). Removes only their attempt.
    const guestId = String(body.guest_id || "");
    await sql`DELETE FROM public.live_ecg_attempts WHERE event_id = ${event.id} AND guest_id::text = ${guestId}`;
  } else if (method === "POST" && action) return fail("unsupported_action", "Unknown action.");

  return reply({ ok: true, ecg: adminQuiz(quiz), phase: phaseOf(quiz, now), results: await results(sql, event.id, quiz, now), now }, 200, origin);
}
