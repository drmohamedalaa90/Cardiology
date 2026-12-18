// CardioCoin Challenge: a 15-question prize ladder played inside a public live event.
//
// Episodes: the host starts an episode (with its own timers). Attendees register once per episode.
// Each competitor in the episode: speed question (registered players who have not played yet in this
// episode) -> ready (fastest correct answer is the contestant) -> playing (questions 1..15) -> won / lost / walked.
// Questions come from a star bank: 0 = speed question, questions 1-3 use 1 star, 4-6 two stars ... 13-15 five stars.
// A random unused question of the right difficulty is drawn; a question is used once per event.
// Fans: every registered attendee except the contestant answers each question on their phone before the fans
// timer runs out (or the contestant locks). Fans' answers are also the attendee vote: when the contestant asks
// the attendees, fans who have not answered get the vote timer to answer. One point per correct answer;
// ties are broken by the total answer time. The episode ends with the competitors ranked by CardioCoins
// and the top fans (1st, 2nd, 3rd).
// Helps, once each per competitor: fifty, audience, friend (a registered attendee), expert (the host's tip),
// switch (another question of the same difficulty).
// The correct answer never leaves the server before it is revealed.

export const LADDER = [100, 200, 300, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 750000, 1000000];
export const CHECKPOINTS = [5, 10];
export const starsFor = (level) => Math.min(5, Math.max(1, Math.ceil(level / 3)));
const HELPS = ["fifty", "audience", "friend", "expert", "switch"];
const DONE = ["won", "lost", "walked", "ended"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const sureOf = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null; };
const secs = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 5 && n <= 600 ? n : d; };

// Prize kept if the contestant answers wrongly at this level: the last checkpoint passed.
const safePrize = (level) => (level > 10 ? LADDER[9] : level > 5 ? LADDER[4] : 0);
// Prize already won before answering this level (what walking away keeps).
const bankedPrize = (level) => (level > 1 ? LADDER[level - 2] : 0);
function prizeOf(g) {
  if (g.status === "won") return LADDER[14];
  if (g.status === "lost") return safePrize(g.level);
  // After a correct answer the coins of that level are won: playing on or withdrawing keeps them.
  if (["playing", "walked", "ended"].includes(g.status) && g.answer_state === "correct") return LADDER[g.level - 1];
  if (["walked", "ended", "playing"].includes(g.status)) return bankedPrize(g.level);
  return 0;
}

async function currentEpisode(sql, eventId) {
  const [e] = await sql`SELECT * FROM public.live_game_episodes WHERE event_id = ${eventId} AND is_current ORDER BY number DESC LIMIT 1`;
  return e || null;
}
async function currentGame(sql, ep) {
  if (!ep) return null;
  const [g] = await sql`SELECT * FROM public.live_games WHERE episode_id = ${ep.id} AND is_current ORDER BY created_at DESC LIMIT 1`;
  return g || null;
}

// Fans leaderboard of an episode: only questions already revealed count.
async function fanBoard(sql, ep) {
  return sql`
    SELECT a.guest_id::text AS id, gu.name, count(*) FILTER (WHERE a.correct)::int AS points,
           coalesce(sum(a.ms) FILTER (WHERE a.correct), 0)::int AS ms, count(*)::int AS answered
    FROM public.live_game_fan_answers a
    JOIN public.live_games g ON g.id = a.game_id
    JOIN public.live_event_guests gu ON gu.guest_id = a.guest_id
    WHERE g.episode_id = ${ep.id} AND g.scored_questions @> to_jsonb(a.question_id::text) AND (to_jsonb(gu) ->> 'banned_at') IS NULL
    GROUP BY a.guest_id, gu.name
    ORDER BY points DESC, ms ASC, gu.name`;
}

// The state every screen may see: { episode, game }.
async function publicState(sql, ep, g) {
  if (!ep) return null;
  const players = await sql`
    SELECT p.guest_id::text AS id, gu.name FROM public.live_episode_players p
    JOIN public.live_event_guests gu ON gu.guest_id = p.guest_id
    WHERE p.episode_id = ${ep.id} AND (to_jsonb(gu) ->> 'banned_at') IS NULL ORDER BY p.registered_at`;
  const games = await sql`
    SELECT g.id::text AS id, g.status, g.level, g.answer_state, g.contestant_id::text AS contestant_id, gu.name
    FROM public.live_games g LEFT JOIN public.live_event_guests gu ON gu.guest_id = g.contestant_id
    WHERE g.episode_id = ${ep.id} AND g.contestant_id IS NOT NULL ORDER BY g.created_at`;
  const standings = games.map((x) => ({ game_id: x.id, id: x.contestant_id, name: x.name || "Player", prize: prizeOf(x), status: x.status }))
    .sort((a, b) => b.prize - a.prize);
  const board = await fanBoard(sql, ep);
  const episode = {
    id: ep.id, number: ep.number, status: ep.status, screen: ep.screen,
    timers: { speed: ep.speed_s, fan: ep.fan_s, vote: ep.vote_s },
    players, standings, fans: board.filter((f) => f.points > 0).slice(0, 10)
  };
  return { episode, game: await publicGame(sql, g, players, games) };
}

async function publicGame(sql, g, players, games) {
  if (!g) return null;
  const contestant = g.contestant_id ? players.find((p) => p.id === String(g.contestant_id)) || { id: String(g.contestant_id), name: "Player" } : null;
  const played = games.filter((x) => x.id !== String(g.id)).map((x) => x.contestant_id);
  let question = null, correct = null;
  if (g.question_id) {
    const [q] = await sql`SELECT id::text AS id, stars, question, options, correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
    if (q) {
      const removed = Array.isArray(g.removed) ? g.removed.map(Number) : [];
      question = { id: q.id, stars: q.stars, text: q.question, options: q.options.map((o, i) => (removed.includes(i) ? null : o)) };
      const revealed = g.status === "qualifier" ? false
        : g.status === "ready" ? q.stars === 0
        : ["correct", "wrong"].includes(g.answer_state) || ["lost", "walked", "won"].includes(g.status);
      if (revealed) correct = q.correct;
    }
  }
  const help = { ...(g.help || {}) };
  let fans = null;
  if (g.status !== "qualifier" && g.status !== "ready" && g.question_id) {
    const [f] = await sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE correct)::int AS c FROM public.live_game_fan_answers WHERE game_id = ${g.id} AND question_id = ${g.question_id}`;
    fans = { answered: f.n, correct: correct === null ? null : f.c, total: Math.max(0, players.filter((p) => p.id !== String(g.contestant_id)).length) };
    // How the fans answered, per choice: shown only once the right answer is revealed, so it never gives the answer away.
    if (correct !== null) {
      const rows = await sql`SELECT selected, count(*)::int AS n FROM public.live_game_fan_answers WHERE game_id = ${g.id} AND question_id = ${g.question_id} GROUP BY selected`;
      fans.split = [0, 1, 2, 3].map((i) => rows.find((r) => r.selected === i)?.n || 0);
    }
    if (help.type === "audience" && help.open) help.votes = f.n;
  }
  let answered = null, ranking = null;
  if (g.status === "qualifier" || g.status === "ready") {
    const rows = await sql`SELECT p.guest_id::text AS id, gu.name, p.speed_ms, p.speed_correct FROM public.live_game_players p
      JOIN public.live_event_guests gu ON gu.guest_id = p.guest_id WHERE p.game_id = ${g.id} AND p.speed_answer IS NOT NULL AND (to_jsonb(gu) ->> 'banned_at') IS NULL`;
    answered = rows.length;
    // Speed ranking appears only after the speed question is closed.
    if (g.status === "ready") ranking = rows.filter((p) => p.speed_correct && !played.includes(p.id)).sort((a, b) => a.speed_ms - b.speed_ms).slice(0, 5).map((p) => ({ name: p.name, ms: p.speed_ms }));
  }
  return {
    id: g.id, status: g.status, level: g.level, stars: g.status === "playing" || DONE.includes(g.status) ? starsFor(g.level) : 0,
    answer: g.answer, answer_state: g.answer_state, correct,
    prize: DONE.includes(g.status) || g.answer_state === "correct" ? prizeOf(g) : null,
    banked: g.answer_state === "correct" ? LADDER[g.level - 1] : bankedPrize(g.level),
    contestant: contestant ? { id: contestant.id, name: contestant.name } : null,
    played, answered, ranking, question, fans, lifelines: g.lifelines || {}, help,
    opened_at: ms(g.opened_at), closes_at: ms(g.closes_at)
  };
}

async function push(env, eventId, state) {
  if (!env.HALL_LIVE) return;
  try {
    const stub = env.HALL_LIVE.get(env.HALL_LIVE.idFromName("event-" + eventId));
    await stub.fetch("https://hall-live/broadcast", { method: "POST", body: JSON.stringify({ kind: "game", game: state }) });
  } catch (error) {
    console.error("game broadcast failed", error?.message);
  }
}
async function publish(sql, env, eventId) {
  const ep = await currentEpisode(sql, eventId);
  const state = await publicState(sql, ep, await currentGame(sql, ep));
  await push(env, eventId, state);
  return state;
}

// A random question of this difficulty that no game of the event has used yet.
async function pickQuestion(sql, eventId, stars, exclude = []) {
  const usedRows = await sql`SELECT used_questions FROM public.live_games WHERE event_id = ${eventId}`;
  const used = new Set([...usedRows.flatMap((r) => (Array.isArray(r.used_questions) ? r.used_questions : [])), ...exclude].map(String));
  const rows = await sql`SELECT id::text AS id FROM public.live_game_questions WHERE event_id = ${eventId} AND stars = ${stars}`;
  const free = rows.filter((r) => !used.has(r.id));
  if (!free.length) return null;
  return free[crypto.getRandomValues(new Uint32Array(1))[0] % free.length];
}
const starWord = (s) => (s === 0 ? "speed" : "★".repeat(s));

/* ---------- episode planner: the host's chosen questions per competitor ---------- */
// Before the plans table exists every plan lookup is empty, so the game still runs on random questions.
const noPlans = (e) => { if (String(e?.code) === "42P01") return true; throw e; };
// The competitor number in the hot seat now (or next): finished competitors of the episode + 1.
async function slotOf(sql, ep) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.live_games WHERE episode_id = ${ep.id} AND contestant_id IS NOT NULL AND status IN ('won', 'lost', 'walked', 'ended')`;
  return n + 1;
}
async function planOf(sql, eventId, ep, slot) {
  try {
    const [p] = await sql`SELECT * FROM public.live_game_plans WHERE event_id = ${eventId} AND episode_number = ${ep.number} AND slot = ${slot}`;
    return p || null;
  } catch (e) { noPlans(e); return null; }
}
// Questions kept for competitors who have not played yet (the current one included): random draws leave them alone.
async function reserved(sql, eventId, ep, slot) {
  try {
    const rows = await sql`SELECT speed_question_id::text AS s, questions FROM public.live_game_plans
      WHERE event_id = ${eventId} AND (episode_number > ${ep.number} OR (episode_number = ${ep.number} AND slot >= ${slot}))`;
    return rows.flatMap((r) => [r.s, ...(Array.isArray(r.questions) ? r.questions : [])]).filter(Boolean).map(String);
  } catch (e) { noPlans(e); return []; }
}
// The planned question for this step if it is still in the bank and unused, otherwise a random free one.
async function nextQuestion(sql, eventId, ep, stars, level, exclude = []) {
  const slot = await slotOf(sql, ep);
  const plan = await planOf(sql, eventId, ep, slot);
  const want = plan ? (level === 0 ? plan.speed_question_id : (Array.isArray(plan.questions) ? plan.questions[level - 1] : null)) : null;
  if (want && UUID_RE.test(String(want)) && !exclude.map(String).includes(String(want))) {
    const [q] = await sql`SELECT id::text AS id FROM public.live_game_questions WHERE id = ${String(want)} AND event_id = ${eventId}`;
    const [u] = q ? await sql`SELECT 1 AS x FROM public.live_games WHERE event_id = ${eventId} AND used_questions @> to_jsonb(${q.id}::text) LIMIT 1` : [];
    if (q && !u) return q;
  }
  return pickQuestion(sql, eventId, stars, [...exclude, ...(await reserved(sql, eventId, ep, slot))]);
}

// Withdraw: the competitor stops and keeps the coins already won. Allowed while a question is open
// (before locking: keeps the previous level) or right after a correct answer (keeps this level).
async function walkAway(sql, g) {
  if (g?.status !== "playing" || !["open", "correct"].includes(g.answer_state)) return ["not_open", "Withdraw before locking an answer, or after a correct answer."];
  const scored = (g.scored_questions || []).map(String);
  if (g.answer_state === "open" && g.question_id && !scored.includes(String(g.question_id))) scored.push(String(g.question_id));
  await sql`UPDATE public.live_games SET status = 'walked', help = '{}'::jsonb, closes_at = NULL,
      scored_questions = ${sql.json(scored)}, updated_at = now() WHERE id = ${g.id} AND status = 'playing'`;
  return null;
}

async function closeVote(sql, g) {
  const rows = await sql`SELECT selected, count(*)::int AS n FROM public.live_game_fan_answers WHERE game_id = ${g.id} AND question_id = ${g.question_id} GROUP BY selected`;
  const counts = [0, 1, 2, 3].map((i) => rows.find((r) => r.selected === i)?.n || 0);
  return { type: "audience", open: false, done: true, counts };
}

/* ---------- attendee (guest) side: /public/live-event, action game_* ---------- */
async function meFor(sql, ep, g, guestId) {
  if (!ep) return { id: guestId, registered: false };
  const [reg] = await sql`SELECT 1 AS x FROM public.live_episode_players WHERE episode_id = ${ep.id} AND guest_id = ${guestId}`;
  const me = { id: guestId, registered: !!reg, speed_answered: false, fan_answer: null, fan_correct: null, points: 0, rank: null };
  if (g) {
    const [s] = await sql`SELECT speed_answer FROM public.live_game_players WHERE game_id = ${g.id} AND guest_id = ${guestId}`;
    me.speed_answered = !!s && s.speed_answer !== null;
    if (g.question_id) {
      const [a] = await sql`SELECT selected, correct FROM public.live_game_fan_answers WHERE game_id = ${g.id} AND question_id = ${g.question_id} AND guest_id = ${guestId}`;
      if (a) {
        me.fan_answer = a.selected;
        const revealed = (g.scored_questions || []).map(String).includes(String(g.question_id));
        if (revealed) me.fan_correct = a.correct;
      }
    }
  }
  const board = await fanBoard(sql, ep);
  const i = board.findIndex((f) => f.id === guestId);
  if (i >= 0) { me.points = board[i].points; me.rank = board[i].points > 0 ? i + 1 : null; }
  return me;
}

// One help for the competitor in the hot seat, from their phone or by the host on the stage.
// Returns null when done, or [error, message, status] to send back.
async function useHelp(sql, ep, event, g, type, friendId, stageName = "") {
  if (!g || g.status !== "playing" || g.answer_state !== "open") return ["not_open", "Helps are used before locking an answer."];
  if (!HELPS.includes(type)) return ["invalid_help", "Unknown help.", 400];
  if ((g.lifelines || {})[type]) return ["help_used", "This help was already used."];
  if (g.help?.type && !g.help.done) return ["help_running", "Finish the current help first."];
  const lifelines = { ...(g.lifelines || {}), [type]: true };
  const [q] = await sql`SELECT correct, stars FROM public.live_game_questions WHERE id = ${g.question_id}`;
  if (!q) return ["no_question", "No question on screen."];
  if (type === "fifty") {
    const wrong = [0, 1, 2, 3].filter((i) => i !== q.correct);
    const keep = wrong[crypto.getRandomValues(new Uint8Array(1))[0] % 3];
    const removed = wrong.filter((i) => i !== keep);
    await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, removed = ${sql.json(removed)}, help = ${sql.json({ type, done: true })}, updated_at = now() WHERE id = ${g.id}`;
  } else if (type === "audience") {
    // Fans who already answered are counted; the others get the vote timer to answer.
    await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type, open: true })},
        closes_at = now() + make_interval(secs => ${ep.vote_s}), updated_at = now() WHERE id = ${g.id}`;
  } else if (type === "friend" && friendId === "stage") {
    // A friend standing on the stage (no phone needed): the host types their answer.
    const name = clean(stageName, 40);
    if (!name) return ["invalid_friend", "Write the friend's name.", 400];
    await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type, on_stage: true, friend_name: name, at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
  } else if (type === "friend") {
    if (!UUID_RE.test(friendId) || friendId === String(g.contestant_id)) return ["invalid_friend", "Choose a friend from the registered players.", 400];
    const [f] = await sql`SELECT gu.name FROM public.live_episode_players p JOIN public.live_event_guests gu ON gu.guest_id = p.guest_id WHERE p.episode_id = ${ep.id} AND p.guest_id = ${friendId}`;
    if (!f) return ["invalid_friend", "The friend must be one of the registered players.", 400];
    await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type, friend_id: friendId, friend_name: f.name, at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
  } else if (type === "expert") {
    await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type, at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
  } else if (type === "switch") {
    const next = await pickQuestion(sql, event.id, q.stars, [String(g.question_id), ...(await reserved(sql, event.id, ep, await slotOf(sql, ep)))]);
    if (!next) return ["no_spare", `There is no other ${starWord(q.stars)} question left in the bank.`];
    await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, question_id = ${next.id}, used_questions = ${sql.json([...(g.used_questions || []), next.id])},
        removed = '[]'::jsonb, help = ${sql.json({ type, done: true })}, opened_at = now(), closes_at = now() + make_interval(secs => ${ep.fan_s}), updated_at = now() WHERE id = ${g.id}`;
  }
  return null;
}

export async function gameGuest({ sql, env, origin, reply, body, event, guest, method }) {
  const ep = await currentEpisode(sql, event.id);
  let g = await currentGame(sql, ep);
  if (method === "GET") return reply({ game: await publicState(sql, ep, g), me: await meFor(sql, ep, g, guest.id), now: Date.now() }, 200, origin);
  const fail = (error, message, status = 409) => reply({ error, message }, status, origin);
  if (!ep || ep.status !== "open") return fail("no_game", "No CardioCoin episode is running.");
  const action = String(body.action || "");
  const [reg] = await sql`SELECT 1 AS x FROM public.live_episode_players WHERE episode_id = ${ep.id} AND guest_id = ${guest.id}`;
  const isContestant = !!g && String(g.contestant_id || "") === guest.id;
  const timeLeft = () => (g?.closes_at ? ms(g.closes_at) + 1000 - Date.now() : -1);
  const choice = () => {
    const selected = Number(body.selected);
    const removed = (g?.removed || []).map(Number);
    return Number.isInteger(selected) && selected >= 0 && selected <= 3 && !removed.includes(selected) ? selected : null;
  };
  let quiet = false; // fan and speed answers do not broadcast: the host screen refreshes its counts itself.

  if (action === "game_register") {
    await sql`INSERT INTO public.live_episode_players (episode_id, guest_id) VALUES (${ep.id}, ${guest.id}) ON CONFLICT DO NOTHING`;
  } else if (action === "game_speed") {
    if (!g || g.status !== "qualifier" || timeLeft() < 0) return fail("speed_closed", "The speed question is closed.");
    if (!reg) return fail("not_registered", "Register first to answer the speed question.", 403);
    const selected = choice();
    if (selected === null) return fail("invalid_choice", "Choose an answer.", 400);
    const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
    await sql`INSERT INTO public.live_game_players (game_id, guest_id, speed_answer, speed_correct, speed_ms)
      VALUES (${g.id}, ${guest.id}, ${selected}, ${q ? q.correct === selected : false},
        greatest(0, least(2147483647, floor(extract(epoch FROM (now() - ${g.opened_at}::timestamptz)) * 1000)))::int)
      ON CONFLICT (game_id, guest_id) DO NOTHING`;
    quiet = true;
  } else if (action === "game_fan" || action === "game_vote") {
    if (!g || g.status !== "playing" || g.answer_state !== "open" || timeLeft() < 0) return fail("fans_closed", "Time is up for this question.");
    if (!reg) return fail("not_registered", "Register first to play as a fan.", 403);
    if (isContestant) return fail("not_allowed", "The player in the hot seat answers with the Final answer button.", 403);
    const selected = choice();
    if (selected === null) return fail("invalid_choice", "Choose an answer.", 400);
    const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
    await sql`INSERT INTO public.live_game_fan_answers (game_id, question_id, guest_id, selected, correct, ms)
      VALUES (${g.id}, ${g.question_id}, ${guest.id}, ${selected}, ${q ? q.correct === selected : false},
        greatest(0, least(2147483647, floor(extract(epoch FROM (now() - ${g.opened_at}::timestamptz)) * 1000)))::int)
      ON CONFLICT DO NOTHING`;
    quiet = true;
  } else if (action === "game_lock") {
    if (!isContestant) return fail("not_contestant", "Only the player in the hot seat answers.", 403);
    if (g.status !== "playing" || g.answer_state !== "open") return fail("not_open", "This question is not open.");
    const selected = choice();
    if (selected === null) return fail("invalid_choice", "Choose an answer.", 400);
    const help = g.help?.type === "audience" && g.help.open ? await closeVote(sql, g) : g.help || {};
    await sql`UPDATE public.live_games SET answer = ${selected}, answer_state = 'locked', help = ${sql.json(help)},
        closes_at = CASE WHEN closes_at IS NULL OR closes_at > now() - interval '2 seconds' THEN now() - interval '2 seconds' ELSE closes_at END, updated_at = now()
      WHERE id = ${g.id} AND answer_state = 'open'`;
  } else if (action === "game_walk") {
    if (!isContestant) return fail("not_contestant", "Only the player in the hot seat can stop.", 403);
    const err = await walkAway(sql, g);
    if (err) return fail(...err);
  } else if (action === "game_help") {
    if (!isContestant) return fail("not_contestant", "Only the player in the hot seat uses helps.", 403);
    const err = await useHelp(sql, ep, event, g, String(body.type || ""), String(body.friend_id || ""));
    if (err) return fail(...err);
  } else if (action === "game_friend") {
    if (!g || g.help?.type !== "friend" || g.help.friend_id !== guest.id || g.help.done) return fail("not_friend", "You are not the friend for this question.", 403);
    const selected = choice();
    if (selected === null) return fail("invalid_choice", "Choose an answer.", 400);
    await sql`UPDATE public.live_games SET help = ${sql.json({ ...g.help, answer: selected, sure: sureOf(body.sure), note: clean(body.note, 140), done: true, answered_at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
  } else return fail("unsupported_action", "Unknown action.", 400);

  g = await currentGame(sql, ep);
  const state = quiet ? null : await publish(sql, env, event.id);
  return reply({ ok: true, ...(state ? { game: state } : {}), me: await meFor(sql, ep, g, guest.id), now: Date.now() }, 200, origin);
}

/* ---------- admin side: /learning/live-event, action game_* or GET &game=1 ---------- */
export async function gameAdmin({ sql, env, origin, reply, body, event, method }) {
  const fail = (error, message, status = 409) => reply({ error, message }, status, origin);
  let ep = await currentEpisode(sql, event.id);
  let g = await currentGame(sql, ep);
  const adminView = async () => {
    const state = await publicState(sql, ep, g);
    let key = null, audience = null;
    if (g?.question_id) {
      const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
      key = q ? q.correct : null;
      if (g.status === "playing") {
        const rows = await sql`SELECT selected, count(*)::int AS n FROM public.live_game_fan_answers WHERE game_id = ${g.id} AND question_id = ${g.question_id} GROUP BY selected`;
        audience = [0, 1, 2, 3].map((i) => rows.find((r) => r.selected === i)?.n || 0);
      }
    }
    const usedRows = await sql`SELECT used_questions FROM public.live_games WHERE event_id = ${event.id}`;
    const used = new Set(usedRows.flatMap((r) => (Array.isArray(r.used_questions) ? r.used_questions : [])).map(String));
    const questions = (await sql`SELECT id::text AS id, stars, question, options, correct FROM public.live_game_questions WHERE event_id = ${event.id} ORDER BY stars, created_at`)
      .map((q) => ({ ...q, used: used.has(q.id) }));
    const episodes = await sql`SELECT id::text AS id, number, status FROM public.live_game_episodes WHERE event_id = ${event.id} ORDER BY number DESC LIMIT 20`;
    let fans = null;
    if (ep) fans = (await fanBoard(sql, ep)).slice(0, 10);
    let plans = [];
    try {
      plans = await sql`SELECT id::text AS id, episode_number, slot, speed_question_id::text AS speed, questions FROM public.live_game_plans WHERE event_id = ${event.id} ORDER BY episode_number, slot`;
    } catch (e) { noPlans(e); plans = null; }
    // Which planned competitor plays now (or next) in the current episode.
    const slot = ep && ep.status === "open" ? { episode: ep.number, slot: await slotOf(sql, ep) } : null;
    return { game: state, key, audience, questions, episodes, fans, plans, slot, now: Date.now() };
  };
  if (method === "GET") return reply(await adminView(), 200, origin);
  const action = String(body.action || "");
  const readQuestion = (item) => {
    const question = clean(item.question, 600);
    const options = Array.isArray(item.options) ? item.options.map((o) => clean(o, 200)) : [];
    const correct = Number(item.correct);
    if (!question) return "Write the question.";
    if (options.length !== 4 || options.some((o) => !o)) return "Game questions need exactly 4 choices.";
    if (!Number.isInteger(correct) || correct < 0 || correct > 3) return "Mark the correct answer.";
    return { question, options, correct };
  };
  const readStars = () => { const s = Number(body.stars); return Number.isInteger(s) && s >= 0 && s <= 5 ? s : null; };

  // ----- question bank -----
  if (action === "game_q_save" || action === "game_q_bulk" || action === "game_q_delete") {
    if (action === "game_q_delete") {
      if (!UUID_RE.test(String(body.id || ""))) return fail("invalid_question", "Unknown question.", 400);
      if (g && String(g.question_id) === String(body.id) && !DONE.includes(g.status)) return fail("question_on_screen", "This question is on screen now.");
      await sql`DELETE FROM public.live_game_questions WHERE id = ${body.id} AND event_id = ${event.id}`;
    } else {
      const stars = readStars();
      if (stars === null) return fail("invalid_stars", "Choose the difficulty.", 400);
      const items = action === "game_q_bulk" ? (Array.isArray(body.items) ? body.items.slice(0, 60) : []) : [body];
      if (!items.length) return fail("no_questions", "Paste at least one question.", 400);
      const parsed = items.map(readQuestion);
      const bad = parsed.findIndex((p) => typeof p === "string");
      if (bad >= 0) return fail("invalid_question", (items.length > 1 ? `Question ${bad + 1}: ` : "") + parsed[bad], 400);
      if (action === "game_q_save" && body.id) {
        if (!UUID_RE.test(String(body.id))) return fail("invalid_question", "Unknown question.", 400);
        const p = parsed[0];
        await sql`UPDATE public.live_game_questions SET stars = ${stars}, question = ${p.question}, options = ${sql.json(p.options)}, correct = ${p.correct}
          WHERE id = ${body.id} AND event_id = ${event.id}`;
      } else {
        for (const p of parsed) {
          await sql`INSERT INTO public.live_game_questions (event_id, stars, question, options, correct) VALUES (${event.id}, ${stars}, ${p.question}, ${sql.json(p.options)}, ${p.correct})`;
        }
      }
    }
    return reply({ ok: true, ...(await adminView()) }, 200, origin);
  }

  // ----- episode planner -----
  if (action === "game_plan_save" || action === "game_plan_delete") {
    const epNo = Number(body.episode_number), slot = Number(body.slot);
    if (!Number.isInteger(epNo) || epNo < 1 || epNo > 99 || !Number.isInteger(slot) || slot < 1 || slot > 30) return fail("invalid_plan", "Choose the episode and competitor.", 400);
    try {
      if (action === "game_plan_delete") {
        await sql`DELETE FROM public.live_game_plans WHERE event_id = ${event.id} AND episode_number = ${epNo} AND slot = ${slot}`;
      } else {
        const id = (v) => (v && UUID_RE.test(String(v)) ? String(v) : null);
        const speed = id(body.speed_question_id);
        const list = Array.from({ length: 15 }, (_, i) => id(Array.isArray(body.questions) ? body.questions[i] : null));
        const ids = [speed, ...list].filter(Boolean);
        if (new Set(ids).size !== ids.length) return fail("duplicate_question", "The same question is chosen twice for this competitor.", 400);
        if (ids.length) {
          const found = await sql`SELECT id::text AS id FROM public.live_game_questions WHERE event_id = ${event.id} AND id = ANY(${ids}::uuid[])`;
          if (found.length !== ids.length) return fail("unknown_question", "A chosen question is no longer in the question bank. Reload and choose again.", 400);
          const others = await sql`SELECT episode_number, slot, speed_question_id::text AS s, questions FROM public.live_game_plans
            WHERE event_id = ${event.id} AND NOT (episode_number = ${epNo} AND slot = ${slot})`;
          for (const o of others) {
            const theirs = new Set([o.s, ...(Array.isArray(o.questions) ? o.questions : [])].filter(Boolean).map(String));
            if (ids.some((x) => theirs.has(x))) return fail("question_planned", `A chosen question is already planned for Episode ${o.episode_number} · Competitor ${o.slot}.`);
          }
        }
        await sql`INSERT INTO public.live_game_plans (event_id, episode_number, slot, speed_question_id, questions)
          VALUES (${event.id}, ${epNo}, ${slot}, ${speed}, ${sql.json(list)})
          ON CONFLICT (event_id, episode_number, slot) DO UPDATE SET speed_question_id = EXCLUDED.speed_question_id, questions = EXCLUDED.questions, updated_at = now()`;
      }
    } catch (e) {
      if (noPlans(e)) return fail("planner_unavailable", "The episode planner is not set up on the database yet.", 503);
    }
    return reply({ ok: true, ...(await adminView()) }, 200, origin);
  }

  // ----- episodes -----
  if (action === "game_episode_new") {
    const [{ n }] = await sql`SELECT coalesce(max(number), 0)::int AS n FROM public.live_game_episodes WHERE event_id = ${event.id}`;
    await sql.begin(async (tx) => {
      await tx`UPDATE public.live_game_episodes SET is_current = false WHERE event_id = ${event.id} AND is_current`;
      await tx`INSERT INTO public.live_game_episodes (event_id, number, speed_s, fan_s, vote_s)
        VALUES (${event.id}, ${n + 1}, ${secs(body.speed_s, 20)}, ${secs(body.fan_s, 30)}, ${secs(body.vote_s, 20)})`;
    });
  } else if (action === "game_episode_resume") {
    const id = String(body.id || "");
    if (!UUID_RE.test(id)) return fail("invalid_episode", "Unknown episode.", 400);
    await sql.begin(async (tx) => {
      await tx`UPDATE public.live_game_episodes SET is_current = false WHERE event_id = ${event.id} AND is_current`;
      await tx`UPDATE public.live_game_episodes SET is_current = true WHERE id = ${id} AND event_id = ${event.id}`;
    });
  } else if (action === "game_close") {
    await sql`UPDATE public.live_game_episodes SET is_current = false WHERE event_id = ${event.id} AND is_current`;
    await push(env, event.id, null);
    ep = null; g = null;
    return reply({ ok: true, ...(await adminView()) }, 200, origin);
  } else {
    if (!ep) return fail("no_episode", "Start an episode first.");
    if (action === "game_episode_settings") {
      await sql`UPDATE public.live_game_episodes SET speed_s = ${secs(body.speed_s, ep.speed_s)}, fan_s = ${secs(body.fan_s, ep.fan_s)}, vote_s = ${secs(body.vote_s, ep.vote_s)} WHERE id = ${ep.id}`;
    } else if (action === "game_screen") {
      const screen = body.screen === "standings" ? "standings" : "game";
      await sql`UPDATE public.live_game_episodes SET screen = ${screen} WHERE id = ${ep.id}`;
    } else if (action === "game_episode_reset") {
      // Start this episode over (e.g. after a rehearsal): its competitors, results, fan answers and votes are removed,
      // the questions it used go back to the bank, registered players stay. Other episodes are not touched.
      if (Number(body.episode_number) !== ep.number) return fail("wrong_episode", "The episode on screen has changed. Reload and try again.");
      await sql.begin(async (tx) => {
        await tx`DELETE FROM public.live_games WHERE episode_id = ${ep.id}`;
        await tx`UPDATE public.live_game_episodes SET status = 'open', screen = 'game', ended_at = NULL WHERE id = ${ep.id}`;
      });
      g = null;
    } else if (action === "game_players_clear" || action === "game_player_remove") {
      // Remove registrations (e.g. rehearsal names before the real show). Not while a competitor is playing.
      // Only the sign-up for this episode is removed: the attendee can register again from their phone.
      if (Number(body.episode_number) !== ep.number) return fail("wrong_episode", "The episode on screen has changed. Reload and try again.");
      if (g && !DONE.includes(g.status)) return fail("game_running", "Finish the current competitor (or reset the episode) first.");
      if (action === "game_players_clear") {
        await sql`DELETE FROM public.live_episode_players WHERE episode_id = ${ep.id}`;
      } else {
        const id = String(body.guest_id || "");
        if (!UUID_RE.test(id)) return fail("invalid_player", "Unknown player.", 400);
        await sql`DELETE FROM public.live_episode_players WHERE episode_id = ${ep.id} AND guest_id = ${id}`;
      }
    } else if (action === "game_episode_end") {
      if (g && !DONE.includes(g.status)) {
        // A competitor still playing keeps what is already banked.
        await sql`UPDATE public.live_games SET status = CASE WHEN contestant_id IS NULL OR status IN ('qualifier', 'ready') THEN 'ended' ELSE 'walked' END,
            closes_at = NULL, help = '{}'::jsonb, updated_at = now() WHERE id = ${g.id}`;
      }
      await sql`UPDATE public.live_game_episodes SET status = 'ended', screen = 'standings', ended_at = now() WHERE id = ${ep.id}`;
    } else {
      if (ep.status !== "open") return fail("episode_ended", "This episode has ended. Start a new episode.");
      const played = (await sql`SELECT contestant_id::text AS id FROM public.live_games WHERE episode_id = ${ep.id} AND contestant_id IS NOT NULL AND id <> ${g?.id || "00000000-0000-0000-0000-000000000000"}`).map((r) => r.id);
      const fresh = !g || DONE.includes(g.status);
      if (ep.screen !== "game") await sql`UPDATE public.live_game_episodes SET screen = 'game' WHERE id = ${ep.id}`;

      if (action === "game_speed_start") {
        if (g && ["playing"].includes(g.status)) return fail("wrong_step", "Finish the current competitor first.");
        const q = await nextQuestion(sql, event.id, ep, 0, 0);
        if (!q) return fail("no_speed_question", "Add a speed question (⚡) to the question bank first.");
        const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.live_episode_players WHERE episode_id = ${ep.id}`;
        if (n - played.length <= 0) return fail("no_players", "Nobody new has registered yet.");
        await sql.begin(async (tx) => {
          await tx`UPDATE public.live_games SET is_current = false, updated_at = now() WHERE episode_id = ${ep.id} AND is_current`;
          await tx`INSERT INTO public.live_games (event_id, episode_id, status, question_id, used_questions, opened_at, closes_at)
            VALUES (${event.id}, ${ep.id}, 'qualifier', ${q.id}, ${sql.json([q.id])}, now(), now() + make_interval(secs => ${ep.speed_s}))`;
        });
      } else if (action === "game_contestant") {
        const id = String(body.guest_id || "");
        const [p] = UUID_RE.test(id) ? await sql`SELECT 1 AS x FROM public.live_episode_players WHERE episode_id = ${ep.id} AND guest_id = ${id}` : [];
        if (!p) return fail("not_registered", "Choose one of the registered players.", 400);
        if (fresh) {
          await sql.begin(async (tx) => {
            await tx`UPDATE public.live_games SET is_current = false, updated_at = now() WHERE episode_id = ${ep.id} AND is_current`;
            await tx`INSERT INTO public.live_games (event_id, episode_id, status, contestant_id) VALUES (${event.id}, ${ep.id}, 'ready', ${id})`;
          });
        } else if (["qualifier", "ready"].includes(g.status)) {
          await sql`UPDATE public.live_games SET contestant_id = ${id}, status = 'ready', closes_at = NULL, help = '{}'::jsonb, updated_at = now() WHERE id = ${g.id}`;
        } else return fail("wrong_step", "The contestant is chosen before the game starts.");
      } else {
        if (!g || fresh) return fail("no_game", "Start the speed question for the next competitor.");
        if (action === "game_welcome") {
          // The welcome intro on every screen: the competitor's name, the road to 1,000,000 and the helps.
          if (g.status !== "ready" || !g.contestant_id) return fail("wrong_step", "Choose the competitor first.");
          await sql`UPDATE public.live_games SET help = ${sql.json({ type: "welcome", at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_speed_close") {
          if (g.status !== "qualifier") return fail("wrong_step", "The speed question is not running.");
          const rows = await sql`SELECT guest_id::text AS id FROM public.live_game_players WHERE game_id = ${g.id} AND speed_correct ORDER BY speed_ms`;
          const best = rows.find((r) => !played.includes(r.id));
          await sql`UPDATE public.live_games SET status = 'ready', contestant_id = ${best ? best.id : null}, closes_at = NULL, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_next") {
          if (!g.contestant_id) return fail("no_contestant", "Choose the contestant first.");
          let level;
          if (g.status === "ready") level = 1;
          else if (g.status === "playing" && g.answer_state === "correct") level = g.level + 1;
          else return fail("wrong_step", "Reveal the answer before the next question.");
          if (level > 15) return fail("finished", "The ladder is complete.");
          const stars = starsFor(level);
          const q = await nextQuestion(sql, event.id, ep, stars, level);
          if (!q) return fail("no_question", `No unused ${starWord(stars)} question left. Add more to the question bank.`);
          await sql`UPDATE public.live_games SET status = 'playing', level = ${level}, question_id = ${q.id}, used_questions = ${sql.json([...(g.used_questions || []), q.id])},
              removed = '[]'::jsonb, help = '{}'::jsonb, answer = NULL, answer_state = 'open', opened_at = now(),
              closes_at = now() + make_interval(secs => ${ep.fan_s}), updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_lock") {
          // The host can lock the answer for the contestant (e.g. they said it aloud).
          const selected = Number(body.selected);
          if (g.status !== "playing" || g.answer_state !== "open") return fail("not_open", "This question is not open.");
          if (!Number.isInteger(selected) || selected < 0 || selected > 3 || (g.removed || []).map(Number).includes(selected)) return fail("invalid_choice", "Choose an answer.", 400);
          const help = g.help?.type === "audience" && g.help.open ? await closeVote(sql, g) : g.help || {};
          await sql`UPDATE public.live_games SET answer = ${selected}, answer_state = 'locked', help = ${sql.json(help)},
              closes_at = CASE WHEN closes_at IS NULL OR closes_at > now() - interval '2 seconds' THEN now() - interval '2 seconds' ELSE closes_at END, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_walk") {
          // The competitor withdraws (said it aloud): they keep the coins already won.
          const err = await walkAway(sql, g);
          if (err) return fail(...err);
        } else if (action === "game_help") {
          // The host uses a help for the competitor (they asked for it aloud).
          const err = await useHelp(sql, ep, event, g, String(body.type || ""), String(body.friend_id || ""), body.friend_name);
          if (err) return fail(...err);
        } else if (action === "game_friend_answer") {
          // The host enters the answer of a friend on the stage (or of a friend without a phone).
          if (g.help?.type !== "friend" || g.help.done) return fail("no_friend", "No friend is on the line.");
          const selected = Number(body.selected);
          if (!Number.isInteger(selected) || selected < 0 || selected > 3 || (g.removed || []).map(Number).includes(selected)) return fail("invalid_choice", "Choose the friend's answer.", 400);
          await sql`UPDATE public.live_games SET help = ${sql.json({ ...g.help, answer: selected, sure: sureOf(body.sure), note: clean(body.note, 140), done: true, answered_at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_reveal") {
          if (g.status !== "playing" || g.answer_state !== "locked") return fail("not_locked", "Wait for the final answer.");
          const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
          const right = q && q.correct === g.answer;
          const status = right ? (g.level === 15 ? "won" : "playing") : "lost";
          await sql`UPDATE public.live_games SET answer_state = ${right ? "correct" : "wrong"}, status = ${status}, help = '{}'::jsonb, closes_at = NULL,
              scored_questions = ${sql.json([...(g.scored_questions || []), String(g.question_id)])}, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_audience_close") {
          if (g.help?.type !== "audience" || !g.help.open) return fail("no_vote", "No vote is running.");
          // Showing the vote also ends the fans' answering time for this question.
          await sql`UPDATE public.live_games SET help = ${sql.json(await closeVote(sql, g))},
              closes_at = CASE WHEN closes_at IS NULL OR closes_at > now() - interval '2 seconds' THEN now() - interval '2 seconds' ELSE closes_at END, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_expert") {
          if (g.help?.type !== "expert") return fail("no_expert", "The expert help is not in use.");
          const tip = clean(body.tip, 280);
          const pick = body.answer === null || body.answer === undefined || body.answer === "" ? NaN : Number(body.answer);
          const answer = Number.isInteger(pick) && pick >= 0 && pick <= 3 ? pick : null;
          if (!tip && answer === null) return fail("tip_required", "Write the expert's reply or choose a letter.", 400);
          await sql`UPDATE public.live_games SET help = ${sql.json({ ...g.help, type: "expert", tip, answer, done: true, answered_at: Date.now() })}, updated_at = now() WHERE id = ${g.id}`;
        } else if (action === "game_help_clear") {
          await sql`UPDATE public.live_games SET help = '{}'::jsonb, updated_at = now() WHERE id = ${g.id} AND (help->>'open') IS DISTINCT FROM 'true'`;
        } else return fail("unsupported_action", "Unknown action.", 400);
      }
    }
  }
  await publish(sql, env, event.id);
  ep = await currentEpisode(sql, event.id);
  g = await currentGame(sql, ep);
  return reply({ ok: true, ...(await adminView()) }, 200, origin);
}
