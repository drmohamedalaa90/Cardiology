// Live questions in a special course's Visitors' Hall.
//
// HTTP  /learning/hall-poll  — the admin prepares, sends and reveals questions; members answer.
// WS    /live/hall           — every open course page keeps one WebSocket to a Durable Object
//                              per course, which pushes the question state the moment it changes.
//                              Pages fall back to slow polling only if the socket drops.
import { DurableObject } from "cloudflare:workers";
import { SignJWT, jwtVerify } from "jose";
import { gameGuest, gameAdmin } from "./live-game.js";
import { ecgGuest, ecgAdmin } from "./live-ecg.js";
import { cupGuest, cupAdmin } from "./live-cup.js";

const MODULE_RE = /^basic-special-[a-z0-9-]{20,80}$/;
// Live channels: a special course, or a public live event ("event-<uuid>").
const SCOPE_RE = /^(basic-special-[a-z0-9-]{20,80}|event-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_RE = /^https:\/\/pub-[a-z0-9]+\.r2\.dev\/uploads\/[A-Za-z0-9/_.-]+$/;
const LIST_KINDS = { fast: 10, all: 500, correct: 500 };

function cleanText(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

// What every member's screen may see. The correct answer and the vote counts stay
// on the server until the admin reveals them.
export function publicPoll(p) {
  if (!p) return null;
  const correct = Array.isArray(p.correct) ? p.correct.map(Number) : [];
  return {
    id: p.id,
    session_number: p.session_number,
    question: p.question,
    options: p.options,
    image_url: p.image_url || null,
    status: p.status,
    reveal: p.reveal,
    display: p.display,
    responders: Number(p.responders || 0),
    counts: p.reveal !== "none" ? p.counts : null,
    correct: p.reveal === "answer" ? correct : null,
    has_correct: correct.length > 0,
    time_limit: p.time_limit_s || null,
    difficulty: p.difficulty || null,
    // The hint can be opened while answering; the explanation only once the answer is revealed.
    hint: p.hint || null,
    explanation: p.reveal === "answer" ? (p.explanation || null) : null,
    // Countdown end (ms since epoch) while answers are open; "now" lets screens correct their clock.
    closes_at: p.status === "open" && p.closes_at ? new Date(p.closes_at).getTime() : null,
    now: Date.now()
  };
}

async function currentPoll(sql, moduleId) {
  const [p] = await sql`
    SELECT p.id, p.session_number, p.question, p.options, p.correct, p.image_url, p.status, p.reveal, p.display, p.time_limit_s, p.closes_at,
      p.explanation, p.hint, p.difficulty,
      (SELECT count(*)::int FROM public.hall_poll_responses r WHERE r.poll_id = p.id) AS responders,
      (SELECT coalesce(jsonb_agg(x.c ORDER BY x.i), '[]'::jsonb) FROM (
         SELECT g.i, (SELECT count(*)::int FROM public.hall_poll_responses r WHERE r.poll_id = p.id AND r.selected = g.i) AS c
         FROM generate_series(0, jsonb_array_length(p.options) - 1) AS g(i)) x) AS counts
    FROM public.hall_polls p WHERE p.module_id = ${moduleId} AND p.is_current LIMIT 1`;
  return p || null;
}

async function broadcast(env, moduleId, poll, kind = "state") {
  if (!env.HALL_LIVE) return;
  try {
    const stub = env.HALL_LIVE.get(env.HALL_LIVE.idFromName(moduleId));
    await stub.fetch("https://hall-live/broadcast", { method: "POST", body: JSON.stringify({ kind, poll: publicPoll(poll) }) });
  } catch (error) {
    console.error("hall broadcast failed", error?.message);
  }
}

function ticketKey(env) {
  return new TextEncoder().encode(env.AUTH_SESSION_SECRET);
}

// WebSocket entry: checked before any database connection is opened.
export async function handleHallSocket(request, env, url, allowedOrigins) {
  if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return new Response("Expected WebSocket", { status: 426 });
  if (!allowedOrigins.has(request.headers.get("Origin") || "")) return new Response("Forbidden", { status: 403 });
  const moduleId = url.searchParams.get("module") || "", ticket = url.searchParams.get("ticket") || "";
  if (!SCOPE_RE.test(moduleId) || !env.HALL_LIVE || !env.AUTH_SESSION_SECRET) return new Response("Bad request", { status: 400 });
  try {
    const { payload } = await jwtVerify(ticket, ticketKey(env), { issuer: "acl-neon-api", audience: "acl-hall-live", algorithms: ["HS256"] });
    if (payload.mod !== moduleId) throw new Error("wrong course");
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  return env.HALL_LIVE.get(env.HALL_LIVE.idFromName(moduleId)).fetch(request);
}

export async function handleHallPoll({ request, url, sql, links, env, origin, reply, isAdmin }) {
  const userId = String(links[0].profile_id);
  let body = {};
  if (request.method === "POST") {
    try {
      body = await request.json();
    } catch {
      return reply({ error: "invalid_json" }, 400, origin);
    }
  }
  const moduleId = String(request.method === "GET" ? url.searchParams.get("module") || "" : body.module_id || "");
  if (!MODULE_RE.test(moduleId)) return reply({ error: "invalid_course" }, 400, origin);
  const admin = await isAdmin();
  let seat = null;
  if (!admin) {
    [seat] = await sql`SELECT seat_number FROM public.special_course_seats WHERE module_id = ${moduleId} AND user_id = ${userId}`;
    if (!seat) return reply({ error: "not_enrolled", message: "Unlock this course first to join the live questions." }, 403, origin);
  }
  return livePollCore({
    request, url, sql, env, origin, reply, body, moduleId, admin, userId,
    sessions: () => sql`
        SELECT (payload->>'session_number')::int AS session_number, payload->>'title' AS title
        FROM public.special_course_sessions WHERE payload->>'module_id' = ${moduleId}
        ORDER BY coalesce((payload->>'display_order')::int, (payload->>'session_number')::int)`
  });
}

// Everything after "who is calling": shared by course halls and public live events.
// moduleId is the channel (course id or "event-<uuid>"); userId is a profile id or a guest id.
export async function livePollCore({ request, url, sql, env, origin, reply, body, moduleId, admin, userId, sessions, extra = {}, onlySession = null }) {
  const adminOnly = () => reply({ error: "admin_required", message: "Only the admin can do this." }, 403, origin);
  const pollOfCourse = async (id) => {
    if (!UUID_RE.test(String(id || ""))) return null;
    const [p] = await sql`SELECT * FROM public.hall_polls WHERE id = ${id} AND module_id = ${moduleId}`;
    return p || null;
  };

  if (request.method === "GET") {
    const list = url.searchParams.get("list");
    if (list) {
      if (!admin) return adminOnly();
      if (!LIST_KINDS[list]) return reply({ error: "invalid_list" }, 400, origin);
      const poll = await pollOfCourse(url.searchParams.get("poll"));
      if (!poll) return reply({ error: "question_not_found" }, 404, origin);
      const hasCorrect = Array.isArray(poll.correct) && poll.correct.length > 0;
      const onlyCorrect = list === "correct" || (list === "fast" && hasCorrect);
      const listRows = (correctOnly) => sql`
        SELECT r.selected, r.is_correct, r.response_ms, coalesce(nullif(g.name, ''), nullif(p.payload->>'full_name', ''), 'Participant') AS name, s.seat_number
        FROM public.hall_poll_responses r
        LEFT JOIN public.profiles p ON p.id = r.user_id
        LEFT JOIN public.live_event_guests g ON g.guest_id::text = r.user_id
        LEFT JOIN public.special_course_seats s ON s.module_id = ${moduleId} AND s.user_id = r.user_id
        WHERE r.poll_id = ${poll.id} AND (${!correctOnly} OR r.is_correct) AND (g.guest_id IS NULL OR (to_jsonb(g) ->> 'banned_at') IS NULL)
        ORDER BY r.response_ms, r.responded_at LIMIT ${LIST_KINDS[list]}`;
      // "Fastest" lists only correct answers when the question has a key; nobody right means an empty list.
      const rows = await listRows(onlyCorrect);
      return reply({ list, has_correct: hasCorrect, rows }, 200, origin);
    }
    if (url.searchParams.get("bank")) {
      if (!admin) return adminOnly();
      const sessionList = await sessions();
      const polls = await sql`
        SELECT p.id, p.session_number, p.question, p.options, p.correct, p.image_url, p.status, p.reveal, p.is_current, p.display_order, p.time_limit_s,
          p.explanation, p.hint, p.difficulty,
          (SELECT count(*)::int FROM public.hall_poll_responses r WHERE r.poll_id = p.id) AS responders,
          (SELECT count(*)::int FROM public.hall_poll_responses r WHERE r.poll_id = p.id AND r.is_correct) AS correct_count
        FROM public.hall_polls p WHERE p.module_id = ${moduleId}
        ORDER BY p.session_number, p.display_order, p.created_at`;
      return reply({ sessions: sessionList, polls, ...extra }, 200, origin);
    }
    let poll = await currentPoll(sql, moduleId);
    // A phone that joined with a lecture's code only sees that lecture's questions.
    if (onlySession && poll && poll.session_number !== onlySession) poll = null;
    let me = null;
    if (poll && !admin) {
      const [r] = await sql`SELECT selected, response_ms FROM public.hall_poll_responses WHERE poll_id = ${poll.id} AND user_id = ${userId}`;
      if (r) me = { selected: r.selected, response_ms: r.response_ms };
    }
    return reply({ admin, poll: publicPoll(poll), me, key: admin && poll ? poll.correct : undefined, ...extra }, 200, origin);
  }

  const action = String(body.action || "");
  if (action === "ticket") {
    if (!env.HALL_LIVE || !env.AUTH_SESSION_SECRET) return reply({ error: "live_not_configured" }, 503, origin);
    const ticket = await new SignJWT({ mod: moduleId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("acl-neon-api").setAudience("acl-hall-live").setIssuedAt().setExpirationTime("2m").sign(ticketKey(env));
    return reply({ ws_url: `wss://${url.host}/live/hall?module=${encodeURIComponent(moduleId)}&ticket=${encodeURIComponent(ticket)}` }, 200, origin);
  }

  if (action === "answer") {
    if (admin) return reply({ error: "admins_do_not_answer", message: "Admins run the question; participants answer it." }, 400, origin);
    const poll = await pollOfCourse(body.poll_id);
    if (!poll || !poll.is_current || (onlySession && poll.session_number !== onlySession)) return reply({ error: "question_not_live", message: "This question is no longer on screen." }, 409, origin);
    if (poll.status !== "open") return reply({ error: "answers_closed", message: "Answers are closed for this question." }, 409, origin);
    // One second of grace for answers sent as the countdown reaches zero.
    if (poll.closes_at && new Date(poll.closes_at).getTime() + 1000 < Date.now()) return reply({ error: "answers_closed", message: "Time is up for this question." }, 409, origin);
    const selected = Number(body.selected);
    if (!Number.isInteger(selected) || selected < 0 || selected >= poll.options.length) return reply({ error: "invalid_choice" }, 400, origin);
    const correct = Array.isArray(poll.correct) ? poll.correct.map(Number) : [];
    const isCorrect = correct.length ? correct.includes(selected) : null;
    const inserted = await sql`
      INSERT INTO public.hall_poll_responses (poll_id, user_id, selected, is_correct, response_ms)
      VALUES (${poll.id}, ${userId}, ${selected}, ${isCorrect},
              (SELECT greatest(0, least(2147483647, floor(extract(epoch FROM (now() - coalesce(opened_at, now()))) * 1000)))::int FROM public.hall_polls WHERE id = ${poll.id}))
      ON CONFLICT (poll_id, user_id) DO NOTHING
      RETURNING selected, response_ms`;
    if (!inserted.length) {
      const [mine] = await sql`SELECT selected, response_ms FROM public.hall_poll_responses WHERE poll_id = ${poll.id} AND user_id = ${userId}`;
      return reply({ ok: true, already: true, me: mine }, 200, origin);
    }
    await broadcast(env, moduleId, await currentPoll(sql, moduleId), "count");
    return reply({ ok: true, me: inserted[0] }, 200, origin);
  }

  if (!admin) return adminOnly();

  if (action === "save") {
    const question = cleanText(body.question, 600);
    const options = Array.isArray(body.options) ? body.options.map((o) => cleanText(o, 200)).filter(Boolean) : [];
    const sessionNumber = Number(body.session_number);
    const correct = Array.isArray(body.correct) ? [...new Set(body.correct.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < options.length).slice(0, 1) : [];
    const imageUrl = body.image_url ? String(body.image_url) : null;
    const limitRaw = Number(body.time_limit || 0);
    if (!Number.isFinite(limitRaw) || limitRaw < 0 || limitRaw > 3600 || (limitRaw > 0 && limitRaw < 5)) return reply({ error: "invalid_timer", message: "Set the timer between 5 seconds and 60 minutes, or leave it empty." }, 400, origin);
    const timeLimit = limitRaw ? Math.round(limitRaw) : null;
    const explanation = cleanText(body.explanation, 2000) || null;
    const hint = cleanText(body.hint, 300) || null;
    const difficulty = ["easy", "medium", "hard"].includes(body.difficulty) ? body.difficulty : null;
    if (!question) return reply({ error: "question_required", message: "Write the question first." }, 400, origin);
    if (options.length < 2 || options.length > 6) return reply({ error: "choices_required", message: "Give between 2 and 6 choices." }, 400, origin);
    if (!Number.isInteger(sessionNumber) || sessionNumber < 1 || sessionNumber > 50) return reply({ error: "session_required", message: "Choose a session." }, 400, origin);
    if (imageUrl && !IMAGE_RE.test(imageUrl)) return reply({ error: "invalid_image", message: "Upload the image again." }, 400, origin);
    let saved;
    if (body.id) {
      const existing = await pollOfCourse(body.id);
      if (!existing) return reply({ error: "question_not_found" }, 404, origin);
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.hall_poll_responses WHERE poll_id = ${existing.id}`;
      if (n > 0 && options.length !== existing.options.length)
        return reply({ error: "choices_locked", message: "Members already answered this question, so the number of choices cannot change." }, 409, origin);
      [saved] = await sql`
        UPDATE public.hall_polls SET session_number = ${sessionNumber}, question = ${question}, options = ${sql.json(options)},
          correct = ${sql.json(correct)}, image_url = ${imageUrl}, time_limit_s = ${timeLimit},
          explanation = ${explanation}, hint = ${hint}, difficulty = ${difficulty}, updated_at = now()
        WHERE id = ${existing.id} RETURNING id, is_current`;
      // Re-mark existing answers if the admin corrected the answer key.
      await sql`UPDATE public.hall_poll_responses SET is_correct = CASE WHEN ${correct.length} = 0 THEN NULL ELSE ${sql.json(correct)}::jsonb @> to_jsonb(selected) END WHERE poll_id = ${saved.id}`;
      if (saved.is_current) await broadcast(env, moduleId, await currentPoll(sql, moduleId));
    } else {
      [saved] = await sql`
        INSERT INTO public.hall_polls (module_id, session_number, question, options, correct, image_url, time_limit_s, explanation, hint, difficulty, display_order, created_by)
        VALUES (${moduleId}, ${sessionNumber}, ${question}, ${sql.json(options)}, ${sql.json(correct)}, ${imageUrl}, ${timeLimit}, ${explanation}, ${hint}, ${difficulty},
          (SELECT coalesce(max(display_order), 0) + 1 FROM public.hall_polls WHERE module_id = ${moduleId} AND session_number = ${sessionNumber}), ${userId})
        RETURNING id`;
    }
    return reply({ ok: true, id: saved.id }, 200, origin);
  }

  if (action === "delete") {
    const poll = await pollOfCourse(body.id);
    if (!poll) return reply({ error: "question_not_found" }, 404, origin);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.hall_poll_responses WHERE poll_id = ${poll.id}`;
    if (n > 0 || poll.is_current) return reply({ error: "question_has_answers", message: "This question has been used, so it stays in the session history." }, 409, origin);
    await sql`DELETE FROM public.hall_polls WHERE id = ${poll.id} AND module_id = ${moduleId}`;
    return reply({ ok: true }, 200, origin);
  }

  if (action === "send") {
    // reopen=false puts a finished question back on screen with its saved results, without accepting answers.
    const poll = await pollOfCourse(body.id);
    if (!poll) return reply({ error: "question_not_found" }, 404, origin);
    const reopen = body.reopen !== false;
    await sql.begin(async (tx) => {
      await tx`UPDATE public.hall_polls SET is_current = false, display = 'none',
                 status = CASE WHEN status = 'open' THEN 'closed' ELSE status END, updated_at = now()
               WHERE module_id = ${moduleId} AND is_current AND id <> ${poll.id}`;
      await tx`UPDATE public.hall_polls SET is_current = true, display = 'none', updated_at = now(),
                 status = ${reopen ? "open" : "closed"}, reveal = ${reopen ? "none" : "results"},
                 closes_at = CASE WHEN ${reopen} AND time_limit_s IS NOT NULL THEN now() + make_interval(secs => time_limit_s) ELSE NULL END,
                 opened_at = CASE WHEN EXISTS (SELECT 1 FROM public.hall_poll_responses r WHERE r.poll_id = ${poll.id})
                                  THEN coalesce(opened_at, now()) ELSE now() END
               WHERE id = ${poll.id}`;
    });
    await broadcast(env, moduleId, await currentPoll(sql, moduleId));
    return reply({ ok: true }, 200, origin);
  }

  if (action === "control") {
    const poll = await pollOfCourse(body.id);
    if (!poll || !poll.is_current) return reply({ error: "question_not_live", message: "This question is no longer on screen." }, 409, origin);
    const op = String(body.op || "");
    const hasCorrect = Array.isArray(poll.correct) && poll.correct.length > 0;
    if (op === "close") await sql`UPDATE public.hall_polls SET status = 'closed', closes_at = NULL, updated_at = now() WHERE id = ${poll.id}`;
    // Reopening restarts the question's own countdown, if it has one.
    else if (op === "open") await sql`UPDATE public.hall_polls SET status = 'open', reveal = 'none', updated_at = now(),
        closes_at = CASE WHEN time_limit_s IS NOT NULL THEN now() + make_interval(secs => time_limit_s) ELSE NULL END WHERE id = ${poll.id}`;
    else if (op === "timer") {
      // Start, change or stop the countdown while answers are open (seconds = 0 stops it).
      if (poll.status !== "open") return reply({ error: "answers_closed", message: "Reopen answers first." }, 409, origin);
      const secs = Number(body.seconds);
      if (!Number.isInteger(secs) || secs < 0 || secs > 3600) return reply({ error: "invalid_timer" }, 400, origin);
      if (body.add) await sql`UPDATE public.hall_polls SET closes_at = greatest(coalesce(closes_at, now()), now()) + make_interval(secs => ${secs}), updated_at = now() WHERE id = ${poll.id}`;
      else await sql`UPDATE public.hall_polls SET closes_at = CASE WHEN ${secs} > 0 THEN now() + make_interval(secs => ${secs}) ELSE NULL END, updated_at = now() WHERE id = ${poll.id}`;
    }
    else if (op === "results") await sql`UPDATE public.hall_polls SET status = 'closed', closes_at = NULL, reveal = 'results', updated_at = now() WHERE id = ${poll.id}`;
    else if (op === "answer") {
      if (!hasCorrect) return reply({ error: "no_correct_answer", message: "This question has no correct answer set. Edit it to mark one." }, 400, origin);
      await sql`UPDATE public.hall_polls SET status = 'closed', closes_at = NULL, reveal = 'answer', updated_at = now() WHERE id = ${poll.id}`;
    } else if (op === "hide") await sql`UPDATE public.hall_polls SET reveal = 'none', updated_at = now() WHERE id = ${poll.id}`;
    else if (op === "display") {
      const display = String(body.display || "none");
      if (!["none", "fast", "all", "correct"].includes(display)) return reply({ error: "invalid_display" }, 400, origin);
      if (display === "correct" && !hasCorrect) return reply({ error: "no_correct_answer", message: "This question has no correct answer set." }, 400, origin);
      await sql`UPDATE public.hall_polls SET display = ${display}, updated_at = now() WHERE id = ${poll.id}`;
    } else if (op === "end") {
      await sql`UPDATE public.hall_polls SET is_current = false, display = 'none', status = 'closed', closes_at = NULL, updated_at = now() WHERE id = ${poll.id}`;
      await broadcast(env, moduleId, null);
      return reply({ ok: true }, 200, origin);
    } else return reply({ error: "invalid_operation" }, 400, origin);
    await broadcast(env, moduleId, await currentPoll(sql, moduleId));
    return reply({ ok: true }, 200, origin);
  }

  return reply({ error: "unsupported_action" }, 400, origin);
}

// The stored state may be old: give screens the current server time for their countdown.
const stamp = (state) => (state?.poll ? { ...state, poll: { ...state.poll, now: Date.now() } } : state);

// One instance per course. It holds the open sockets (hibernating while idle) and the last state.
export class HallLive extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.pending = null;
    this.timer = null;
    // Keep-alive pings are answered without waking the object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if ((request.headers.get("Upgrade") || "").toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      const last = await this.ctx.storage.get("last");
      server.send(JSON.stringify(stamp(last || { kind: "state", poll: null })));
      const game = await this.ctx.storage.get("game");
      if (game) server.send(JSON.stringify({ kind: "game", game, now: Date.now() }));
      const cup = await this.ctx.storage.get("cup");
      if (cup) server.send(JSON.stringify({ kind: "cup", play: cup, now: Date.now() }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (request.method === "POST" && url.pathname === "/broadcast") {
      const message = await request.json();
      if (message.kind === "game") {
        // CardioCoin Challenge state: stored apart from the live question and sent at once.
        if (message.game) await this.ctx.storage.put("game", message.game); else await this.ctx.storage.delete("game");
        const text = JSON.stringify({ kind: "game", game: message.game ?? null, now: Date.now() });
        for (const ws of this.ctx.getWebSockets()) { try { ws.send(text); } catch {} }
        return new Response("ok");
      }
      if (message.kind === "cup") {
        // Cardio Rescue Cup: the open question itself, so every phone gets it at the same moment; without one it is
        // only a nudge and each phone asks for its own state.
        if (message.play) await this.ctx.storage.put("cup", message.play); else await this.ctx.storage.delete("cup");
        const text = JSON.stringify({ kind: "cup", play: message.play ?? null, now: Date.now() });
        for (const ws of this.ctx.getWebSockets()) { try { ws.send(text); } catch {} }
        return new Response("ok");
      }
      const state = { kind: "state", poll: message.poll ?? null };
      await this.ctx.storage.put("last", state);
      if (message.kind === "count") {
        // Many members answer at once: send the responder count at most every 600 ms.
        this.pending = state;
        if (!this.timer) this.timer = setTimeout(() => {
          this.timer = null;
          const next = this.pending;
          this.pending = null;
          if (next) this.send(next);
        }, 600);
      } else {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.pending = null;
        this.send(state);
      }
      return new Response("ok");
    }
    return new Response("Not found", { status: 404 });
  }

  send(state) {
    const text = JSON.stringify(stamp(state));
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(text);
      } catch {}
    }
  }

  webSocketMessage() {}

  webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1000 : code, "closed");
    } catch {}
  }

  webSocketError() {}
}

/* ---------------- Public live events (guests join with a name, no ACL login) ---------------- */
const CODE_RE = /^[A-Z2-9]{6}$/;
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GUEST_LIMIT = 2000;
const eventSessions = () => Array.from({ length: 20 }, (_, i) => ({ session_number: i + 1, title: "Lecture " + (i + 1) }));
// Which tab participants' phones open on: lecture (Lectures), ecg (Quizzes), game (CardioCoin).
const EVENT_VIEWS = ["lecture", "ecg", "game"];
const eventView = (v) => (EVENT_VIEWS.includes(v) ? v : "ecg");
const publicEvent = (e) => e && { id: e.id, code: e.code, title: e.title, is_open: e.is_open, default_view: eventView(e.default_view), lecture: e.lecture || null, cup: !!e.cup };

// Each lecture has its own join code (created the first time the host opens the lecture).
async function lectureCode(sql, eventId, session) {
  const [have] = await sql`SELECT code FROM public.live_event_lectures WHERE event_id = ${eventId} AND session_number = ${session}`;
  if (have) return have.code;
  for (let attempt = 0; attempt < 8; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const code = Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
    const [clash] = await sql`SELECT 1 FROM public.live_events WHERE code = ${code}`;
    if (clash) continue;
    const rows = await sql`INSERT INTO public.live_event_lectures (event_id, session_number, code) VALUES (${eventId}, ${session}, ${code})
      ON CONFLICT DO NOTHING RETURNING code`;
    if (rows.length) return rows[0].code;
    const [now] = await sql`SELECT code FROM public.live_event_lectures WHERE event_id = ${eventId} AND session_number = ${session}`;
    if (now) return now.code; // created at the same moment by another host screen
  }
  return null;
}

// A guest checks in to the lecture the host has on (live_events.current_session) whenever their
// phone joins, opens, wakes up or answers. Quietly skipped before the check-in SQL is run.
async function checkIn(sql, event, guestId) {
  const session = Number(event.lecture || event.current_session);
  if (!Number.isInteger(session) || session < 1 || session > 50) return;
  try {
    await sql`INSERT INTO public.live_event_checkins (event_id, session_number, guest_id) VALUES (${event.id}, ${session}, ${guestId}) ON CONFLICT DO NOTHING`;
  } catch {}
}

async function guestFromRequest(request, env, sql, event) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/);
  if (!match || !env.AUTH_SESSION_SECRET) return null;
  try {
    const { payload } = await jwtVerify(match[1], ticketKey(env), { issuer: "acl-neon-api", audience: "acl-live-guest", algorithms: ["HS256"] });
    if (payload.ev !== event.id || !UUID_RE.test(String(payload.sub || ""))) return null;
    const [g] = await sql`SELECT g.guest_id::text AS id, g.name, to_jsonb(g) ->> 'banned_at' AS banned_at FROM public.live_event_guests g WHERE g.guest_id = ${payload.sub} AND g.event_id = ${event.id}`;
    return g || null;
  } catch {
    return null;
  }
}

// /public/live-event — no ACL account needed. GET ?code=  ·  POST join / answer / ticket.
export async function handleEventPublic({ request, url, sql, env, origin, reply }) {
  let body = {};
  if (request.method === "POST") {
    if (Number(request.headers.get("content-length") || "0") > 4096) return reply({ error: "invalid_request" }, 413, origin);
    try { body = await request.json(); } catch { return reply({ error: "invalid_json" }, 400, origin); }
  }
  const code = String((request.method === "GET" ? url.searchParams.get("code") : body.code) || "").trim().toUpperCase();
  if (!CODE_RE.test(code)) return reply({ error: "invalid_code", message: "Check the event code." }, 400, origin);
  let [event] = await sql`SELECT e.id::text AS id, e.code, e.title, e.is_open, to_jsonb(e) ->> 'default_view' AS default_view, to_jsonb(e) ->> 'current_session' AS current_session FROM public.live_events e WHERE e.code = ${code}`;
  if (!event) {
    // A lecture's own code: the same event, limited to that lecture.
    try {
      [event] = await sql`SELECT e.id::text AS id, l.code, e.title, e.is_open, to_jsonb(e) ->> 'default_view' AS default_view, l.session_number AS lecture
        FROM public.live_event_lectures l JOIN public.live_events e ON e.id = l.event_id WHERE l.code = ${code}`;
    } catch {}
  }
  if (!event) {
    // The Cup's own code: opens only the Cup, and is not a lecture check-in.
    try {
      [event] = await sql`SELECT e.id::text AS id, c.join_code AS code, e.title, e.is_open, to_jsonb(e) ->> 'default_view' AS default_view, true AS cup
        FROM public.live_cups c JOIN public.live_events e ON e.id = c.event_id WHERE c.join_code = ${code}`;
    } catch {}
  }
  if (!event) return reply({ error: "event_not_found", message: "No live event has this code." }, 404, origin);
  if (body.action === "join") {
    if (!event.is_open && !event.cup) return reply({ error: "event_closed", message: "This event is closed." }, 403, origin);
    const name = cleanText(body.name, 40);
    if (name.length < 2) return reply({ error: "name_required", message: "Write your name (at least 2 letters)." }, 400, origin);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.live_event_guests WHERE event_id = ${event.id}`;
    if (n >= GUEST_LIMIT) return reply({ error: "event_full", message: "This event is full." }, 403, origin);
    const [g] = await sql`INSERT INTO public.live_event_guests (event_id, name) VALUES (${event.id}, ${name}) RETURNING guest_id::text AS id`;
    const token = await new SignJWT({ ev: event.id }).setProtectedHeader({ alg: "HS256" }).setSubject(g.id)
      .setIssuer("acl-neon-api").setAudience("acl-live-guest").setIssuedAt().setExpirationTime("2d").sign(ticketKey(env));
    await checkIn(sql, event, g.id);
    return reply({ ok: true, token, name, event: publicEvent(event) }, 200, origin);
  }
  const guest = await guestFromRequest(request, env, sql, event);
  if (guest?.banned_at) return reply({ error: "banned", message: "The host removed you from this event." }, 403, origin);
  if (!guest) {
    // The Cup page can be read before registering.
    if (request.method === "GET" && event.cup && url.searchParams.get("cup")) return cupGuest({ sql, origin, reply, body, event, guest: null, method: "GET" });
    if (request.method === "GET") return reply({ event: publicEvent(event), joined: false }, 200, origin);
    return reply({ error: "join_first", message: "Join the event with your name first." }, 401, origin);
  }
  if ((request.method === "GET" && url.searchParams.get("game")) || String(body.action || "").startsWith("game_"))
    return gameGuest({ sql, env, origin, reply, body, event, guest, method: request.method });
  if ((request.method === "GET" && url.searchParams.get("ecg")) || String(body.action || "").startsWith("ecg_"))
    return ecgGuest({ sql, origin, reply, body, event, guest, method: request.method });
  if ((request.method === "GET" && url.searchParams.get("cup")) || String(body.action || "").startsWith("cup_"))
    return cupGuest({ sql, origin, reply, body, event, guest, method: request.method });
  if (request.method === "POST" && !["answer", "ticket"].includes(body.action)) return reply({ error: "unsupported_action" }, 400, origin);
  if (request.method === "GET" || body.action === "answer") await checkIn(sql, event, guest.id);
  return livePollCore({ request, url, sql, env, origin, reply, body, moduleId: "event-" + event.id, admin: false, userId: guest.id,
    sessions: async () => eventSessions(), extra: { event: publicEvent(event), joined: true, name: guest.name }, onlySession: event.lecture || null });
}

// /learning/live-event — the ACL admin creates events and runs their questions.
export async function handleEventAdmin({ request, url, sql, env, origin, reply, links, isAdmin }) {
  if (!(await isAdmin())) return reply({ error: "admin_required", message: "Only the ACL admin can manage live events." }, 403, origin);
  let body = {};
  if (request.method === "POST") {
    try { body = await request.json(); } catch { return reply({ error: "invalid_json" }, 400, origin); }
  }
  const eventId = String((request.method === "GET" ? url.searchParams.get("event") : body.event_id) || "");
  if (!eventId) {
    if (request.method === "GET") {
      const events = await sql`
        SELECT e.id::text AS id, e.code, e.title, e.is_open, e.created_at, to_jsonb(e) ->> 'default_view' AS default_view,
          (SELECT count(*)::int FROM public.live_event_guests g WHERE g.event_id = e.id AND (to_jsonb(g) ->> 'banned_at') IS NULL) AS guests,
          (SELECT count(*)::int FROM public.hall_polls p WHERE p.module_id = 'event-' || e.id::text) AS questions
        FROM public.live_events e ORDER BY e.created_at DESC LIMIT 200`;
      return reply({ events }, 200, origin);
    }
    if (body.action === "create_event") {
      const title = cleanText(body.title, 120);
      if (!title) return reply({ error: "title_required", message: "Give the event a title." }, 400, origin);
      for (let attempt = 0; attempt < 8; attempt++) {
        const bytes = crypto.getRandomValues(new Uint8Array(6));
        const code = Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
        const rows = await sql`INSERT INTO public.live_events (code, title, created_by) VALUES (${code}, ${title}, ${String(links[0].profile_id)})
          ON CONFLICT (code) DO NOTHING RETURNING id::text AS id, code, title, is_open`;
        if (rows.length) return reply({ ok: true, event: rows[0] }, 200, origin);
      }
      return reply({ error: "code_failed", message: "Please try again." }, 500, origin);
    }
    return reply({ error: "event_required" }, 400, origin);
  }
  if (!UUID_RE.test(eventId)) return reply({ error: "invalid_event" }, 400, origin);
  const [event] = await sql`SELECT e.id::text AS id, e.code, e.title, e.is_open, to_jsonb(e) ->> 'default_view' AS default_view, to_jsonb(e) ->> 'current_session' AS current_session FROM public.live_events e WHERE e.id = ${eventId}`;
  if (!event) return reply({ error: "event_not_found", message: "This event no longer exists." }, 404, origin);
  if (body.action === "update_event") {
    const title = body.title !== undefined ? cleanText(body.title, 120) : event.title;
    if (!title) return reply({ error: "title_required", message: "Give the event a title." }, 400, origin);
    const isOpen = body.is_open !== undefined ? !!body.is_open : event.is_open;
    await sql`UPDATE public.live_events SET title = ${title}, is_open = ${isOpen} WHERE id = ${event.id}`;
    if (body.default_view !== undefined) {
      if (!EVENT_VIEWS.includes(body.default_view)) return reply({ error: "invalid_view", message: "Choose Lectures, Quizzes or CardioCoin." }, 400, origin);
      await sql`UPDATE public.live_events SET default_view = ${body.default_view} WHERE id = ${event.id}`;
    }
    return reply({ ok: true }, 200, origin);
  }
  if (body.action === "delete_event") {
    // Removes the event with everything in it (participants, questions and votes, CardioCoin, ECG quiz).
    // The host must type the event code, so a stray click can never delete one.
    if (String(body.confirm_code || "").trim().toUpperCase() !== event.code) return reply({ error: "confirm_code", message: "Type the event code exactly to delete it." }, 400, origin);
    await sql.begin(async (tx) => {
      await tx`DELETE FROM public.hall_polls WHERE module_id = ${"event-" + event.id}`;
      await tx`DELETE FROM public.live_events WHERE id = ${event.id}`;
    });
    return reply({ ok: true, deleted: event.id }, 200, origin);
  }
  // The lecture the host has on: phones that open now check in to it.
  if (body.action === "set_session") {
    const session = Number(body.session_number);
    if (!Number.isInteger(session) || session < 1 || session > 50) return reply({ error: "invalid_session" }, 400, origin);
    try { await sql`UPDATE public.live_events SET current_session = ${session} WHERE id = ${event.id}`; }
    catch { return reply({ error: "checkins_not_ready", message: "Run sql/2026-12-21-live-lecture-checkins.sql on Neon first." }, 503, origin); }
    let code = null;
    try { code = await lectureCode(sql, event.id, session); } catch {}
    return reply({ ok: true, current_session: session, lecture_code: code }, 200, origin);
  }
  // Who checked in to one lecture (newest first), for that lecture's joining screen.
  if (request.method === "GET" && url.searchParams.get("checkins")) {
    const session = Number(url.searchParams.get("checkins"));
    if (!Number.isInteger(session) || session < 1 || session > 50) return reply({ error: "invalid_session" }, 400, origin);
    try {
      const rows = await sql`SELECT g.guest_id::text AS id, g.name, c.checked_in_at
        FROM public.live_event_checkins c JOIN public.live_event_guests g ON g.guest_id = c.guest_id
        WHERE c.event_id = ${event.id} AND c.session_number = ${session} AND (to_jsonb(g) ->> 'banned_at') IS NULL
        ORDER BY c.checked_in_at DESC LIMIT 2000`;
      return reply({ session_number: session, checkins: rows, ready: true }, 200, origin);
    } catch {
      return reply({ session_number: session, checkins: [], ready: false }, 200, origin);
    }
  }
  // Participants: the host sees everyone who joined and can ban a fake name (or lift the ban).
  if (request.method === "GET" && url.searchParams.get("guests")) {
    const guests = await sql`SELECT g.guest_id::text AS id, g.name, g.joined_at, to_jsonb(g) ->> 'banned_at' AS banned_at
      FROM public.live_event_guests g WHERE g.event_id = ${event.id} ORDER BY g.joined_at DESC LIMIT 2000`;
    return reply({ guests: guests.map((g) => ({ ...g, banned: !!g.banned_at })) }, 200, origin);
  }
  if (body.action === "ban_guest") {
    const guestId = String(body.guest_id || "");
    if (!UUID_RE.test(guestId)) return reply({ error: "invalid_guest" }, 400, origin);
    const rows = body.banned === false
      ? await sql`UPDATE public.live_event_guests SET banned_at = NULL WHERE guest_id = ${guestId} AND event_id = ${event.id} RETURNING guest_id`
      : await sql`UPDATE public.live_event_guests SET banned_at = coalesce(banned_at, now()) WHERE guest_id = ${guestId} AND event_id = ${event.id} RETURNING guest_id`;
    if (!rows.length) return reply({ error: "guest_not_found", message: "This participant is no longer in the event." }, 404, origin);
    return reply({ ok: true, banned: body.banned !== false }, 200, origin);
  }
  if ((request.method === "GET" && url.searchParams.get("game")) || String(body.action || "").startsWith("game_"))
    return gameAdmin({ sql, env, origin, reply, body, event, method: request.method });
  if ((request.method === "GET" && url.searchParams.get("ecg")) || String(body.action || "").startsWith("ecg_"))
    return ecgAdmin({ sql, origin, reply, body, event, method: request.method });
  if ((request.method === "GET" && url.searchParams.get("cup")) || String(body.action || "").startsWith("cup_"))
    return cupAdmin({ sql, env, origin, reply, body, event, method: request.method, url });
  const [{ guests }] = await sql`SELECT count(*)::int AS guests FROM public.live_event_guests g WHERE g.event_id = ${event.id} AND (to_jsonb(g) ->> 'banned_at') IS NULL`;
  return livePollCore({ request, url, sql, env, origin, reply, body, moduleId: "event-" + event.id, admin: true, userId: String(links[0].profile_id),
    sessions: async () => eventSessions(), extra: { event: publicEvent(event), guests } });
}
