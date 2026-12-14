// CardioCoin Challenge: a 15-question prize ladder played inside a public live event.
//
// Flow: registration (attendees tap "Register") -> qualifier (speed question, registered only)
//       -> ready (fastest correct answer is the contestant) -> playing (levels 1..15) -> won / lost / walked.
// Helps, once each: fifty (remove two wrong answers), audience (registered attendees vote),
//       friend (a registered attendee answers on their phone), expert (the admin types a tip),
//       switch (a spare question of the same level replaces the current one).
// The correct answer never leaves the server before it is revealed.

export const LADDER = [100, 200, 300, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 750000, 1000000];
export const CHECKPOINTS = [5, 10];
const HELPS = ["fifty", "audience", "friend", "expert", "switch"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// Prize kept if the contestant answers wrongly at this level: the last checkpoint passed.
const safePrize = (level) => (level > 10 ? LADDER[9] : level > 5 ? LADDER[4] : 0);
// Prize already won before answering this level (what walking away keeps).
const bankedPrize = (level) => (level > 1 ? LADDER[level - 2] : 0);

async function currentGame(sql, eventId) {
  const [g] = await sql`SELECT * FROM public.live_games WHERE event_id = ${eventId} AND is_current ORDER BY created_at DESC LIMIT 1`;
  return g || null;
}

// The state every screen may see.
async function publicGame(sql, g) {
  if (!g) return null;
  const players = await sql`
    SELECT p.guest_id::text AS id, g.name, p.speed_answer, p.speed_ms, p.speed_correct
    FROM public.live_game_players p JOIN public.live_event_guests g ON g.guest_id = p.guest_id
    WHERE p.game_id = ${g.id} ORDER BY p.registered_at`;
  const contestant = g.contestant_id ? players.find((p) => p.id === String(g.contestant_id)) || null : null;
  let question = null, correct = null;
  if (g.question_id && ["qualifier", "ready", "playing", "won", "lost", "walked"].includes(g.status)) {
    const [q] = await sql`SELECT id::text AS id, level, question, options, correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
    if (q) {
      const removed = Array.isArray(g.removed) ? g.removed.map(Number) : [];
      question = { id: q.id, level: q.level, text: q.question, options: q.options.map((o, i) => (removed.includes(i) ? null : o)) };
      const revealed = g.status === "qualifier" ? false
        : g.status === "ready" ? q.level === 0
        : ["correct", "wrong"].includes(g.answer_state) || ["lost", "walked"].includes(g.status);
      if (revealed) correct = q.correct;
    }
  }
  const help = { ...(g.help || {}) };
  if (help.type === "audience") {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.live_game_votes WHERE game_id = ${g.id} AND question_id = ${g.question_id}`;
    help.votes = n;
  }
  const answered = g.status === "qualifier" ? players.filter((p) => p.speed_answer !== null).length : null;
  // Speed ranking appears only after the speed question is closed.
  const ranking = g.status === "qualifier" || g.status === "registration" ? null
    : players.filter((p) => p.speed_correct).sort((a, b) => a.speed_ms - b.speed_ms).slice(0, 5).map((p) => ({ name: p.name, ms: p.speed_ms }));
  let prize = null;
  if (g.status === "won") prize = LADDER[14];
  else if (g.status === "lost") prize = safePrize(g.level);
  else if (g.status === "walked") prize = bankedPrize(g.level);
  else if (g.answer_state === "correct") prize = LADDER[g.level - 1];
  return {
    id: g.id, status: g.status, level: g.level, answer: g.answer, answer_state: g.answer_state, correct, prize,
    banked: g.answer_state === "correct" ? LADDER[g.level - 1] : bankedPrize(g.level),
    contestant: contestant ? { id: contestant.id, name: contestant.name } : null,
    players: players.map((p) => ({ id: p.id, name: p.name })),
    answered, ranking, question, lifelines: g.lifelines || {}, help,
    opened_at: g.opened_at ? new Date(g.opened_at).getTime() : null
  };
}

async function push(env, eventId, game) {
  if (!env.HALL_LIVE) return;
  try {
    const stub = env.HALL_LIVE.get(env.HALL_LIVE.idFromName("event-" + eventId));
    await stub.fetch("https://hall-live/broadcast", { method: "POST", body: JSON.stringify({ kind: "game", game }) });
  } catch (error) {
    console.error("game broadcast failed", error?.message);
  }
}

async function publish(sql, env, eventId) {
  const game = await publicGame(sql, await currentGame(sql, eventId));
  await push(env, eventId, game);
  return game;
}

async function nextQuestion(sql, g, level, exclude = []) {
  const used = [...(Array.isArray(g.used_questions) ? g.used_questions : []), ...exclude].map(String);
  const rows = await sql`SELECT id::text AS id FROM public.live_game_questions WHERE event_id = ${g.event_id} AND level = ${level} ORDER BY created_at`;
  return rows.find((r) => !used.includes(r.id)) || null;
}

/* ---------- attendee (guest) side: /public/live-event, action game_* ---------- */
export async function gameGuest({ sql, env, origin, reply, body, event, guest, method }) {
  const g = await currentGame(sql, event.id);
  const meRow = g ? (await sql`SELECT speed_answer FROM public.live_game_players WHERE game_id = ${g.id} AND guest_id = ${guest.id}`)[0] : null;
  const me = () => ({ id: guest.id, registered: !!meRow, speed_answered: meRow ? meRow.speed_answer !== null : false });
  if (method === "GET") return reply({ game: await publicGame(sql, g), me: me() }, 200, origin);
  if (!g) return reply({ error: "no_game", message: "No game is running." }, 409, origin);
  const action = String(body.action || "");
  const isContestant = String(g.contestant_id || "") === guest.id;
  const fail = (error, message, status = 409) => reply({ error, message }, status, origin);

  if (action === "game_register") {
    if (g.status !== "registration") return fail("registration_closed", "Registration is closed.");
    await sql`INSERT INTO public.live_game_players (game_id, guest_id) VALUES (${g.id}, ${guest.id}) ON CONFLICT DO NOTHING`;
  } else if (action === "game_speed") {
    if (g.status !== "qualifier") return fail("speed_closed", "The speed question is closed.");
    if (!meRow) return fail("not_registered", "Only registered players answer the speed question.", 403);
    const selected = Number(body.selected);
    if (!Number.isInteger(selected) || selected < 0 || selected > 3) return fail("invalid_choice", "Choose an answer.", 400);
    const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
    await sql`UPDATE public.live_game_players SET speed_answer = ${selected}, speed_correct = ${q ? q.correct === selected : false},
        speed_ms = greatest(0, least(2147483647, floor(extract(epoch FROM (now() - ${g.opened_at}::timestamptz)) * 1000)))::int
      WHERE game_id = ${g.id} AND guest_id = ${guest.id} AND speed_answer IS NULL`;
  } else if (action === "game_lock") {
    if (!isContestant) return fail("not_contestant", "Only the player in the hot seat answers.", 403);
    if (g.status !== "playing" || g.answer_state !== "open") return fail("not_open", "This question is not open.");
    const selected = Number(body.selected);
    const removed = (g.removed || []).map(Number);
    if (!Number.isInteger(selected) || selected < 0 || selected > 3 || removed.includes(selected)) return fail("invalid_choice", "Choose an answer.", 400);
    await sql`UPDATE public.live_games SET answer = ${selected}, answer_state = 'locked', updated_at = now() WHERE id = ${g.id} AND answer_state = 'open'`;
  } else if (action === "game_walk") {
    if (!isContestant) return fail("not_contestant", "Only the player in the hot seat can stop.", 403);
    if (g.status !== "playing" || g.answer_state !== "open") return fail("not_open", "You can stop only before locking an answer.");
    await sql`UPDATE public.live_games SET status = 'walked', updated_at = now() WHERE id = ${g.id}`;
  } else if (action === "game_help") {
    if (!isContestant) return fail("not_contestant", "Only the player in the hot seat uses helps.", 403);
    if (g.status !== "playing" || g.answer_state !== "open") return fail("not_open", "Helps are used before locking an answer.");
    const type = String(body.type || "");
    if (!HELPS.includes(type)) return fail("invalid_help", "Unknown help.", 400);
    if ((g.lifelines || {})[type]) return fail("help_used", "This help was already used.");
    if (g.help?.type && !g.help.done) return fail("help_running", "Finish the current help first.");
    const lifelines = { ...(g.lifelines || {}), [type]: true };
    const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
    if (!q) return fail("no_question", "No question on screen.");
    if (type === "fifty") {
      const wrong = [0, 1, 2, 3].filter((i) => i !== q.correct);
      const rnd = crypto.getRandomValues(new Uint8Array(1))[0];
      const keep = wrong[rnd % 3];
      const removed = wrong.filter((i) => i !== keep);
      await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, removed = ${sql.json(removed)}, help = ${sql.json({ type, done: true })}, updated_at = now() WHERE id = ${g.id}`;
    } else if (type === "audience") {
      await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type, open: true })}, updated_at = now() WHERE id = ${g.id}`;
    } else if (type === "friend") {
      const friendId = String(body.friend_id || "");
      if (!UUID_RE.test(friendId) || friendId === guest.id) return fail("invalid_friend", "Choose a friend from the registered players.", 400);
      const [f] = await sql`SELECT g.name FROM public.live_game_players p JOIN public.live_event_guests g ON g.guest_id = p.guest_id WHERE p.game_id = ${g.id} AND p.guest_id = ${friendId}`;
      if (!f) return fail("invalid_friend", "Your friend must be one of the registered players.", 400);
      await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type, friend_id: friendId, friend_name: f.name })}, updated_at = now() WHERE id = ${g.id}`;
    } else if (type === "expert") {
      await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, help = ${sql.json({ type })}, updated_at = now() WHERE id = ${g.id}`;
    } else if (type === "switch") {
      const next = await nextQuestion(sql, g, g.level, [String(g.question_id)]);
      if (!next) return fail("no_spare", "There is no spare question for this level.");
      const used = [...(g.used_questions || []), next.id];
      await sql`UPDATE public.live_games SET lifelines = ${sql.json(lifelines)}, question_id = ${next.id}, used_questions = ${sql.json(used)},
          removed = '[]'::jsonb, help = ${sql.json({ type, done: true })}, updated_at = now() WHERE id = ${g.id}`;
    }
  } else if (action === "game_vote") {
    if (g.help?.type !== "audience" || !g.help.open) return fail("vote_closed", "Voting is closed.");
    if (!meRow) return fail("not_registered", "Only registered players vote.", 403);
    if (isContestant) return fail("not_allowed", "The player in the hot seat does not vote.", 403);
    const selected = Number(body.selected);
    if (!Number.isInteger(selected) || selected < 0 || selected > 3) return fail("invalid_choice", "Choose an answer.", 400);
    await sql`INSERT INTO public.live_game_votes (game_id, question_id, guest_id, selected) VALUES (${g.id}, ${g.question_id}, ${guest.id}, ${selected}) ON CONFLICT DO NOTHING`;
  } else if (action === "game_friend") {
    if (g.help?.type !== "friend" || g.help.friend_id !== guest.id || g.help.done) return fail("not_friend", "You are not the friend for this question.", 403);
    const selected = Number(body.selected);
    if (!Number.isInteger(selected) || selected < 0 || selected > 3) return fail("invalid_choice", "Choose an answer.", 400);
    await sql`UPDATE public.live_games SET help = ${sql.json({ ...g.help, answer: selected, note: clean(body.note, 140), done: true })}, updated_at = now() WHERE id = ${g.id}`;
  } else return fail("unsupported_action", "Unknown action.", 400);

  const game = await publish(sql, env, event.id);
  const [r] = await sql`SELECT speed_answer FROM public.live_game_players WHERE game_id = ${g.id} AND guest_id = ${guest.id}`;
  return reply({ ok: true, game, me: { id: guest.id, registered: !!r, speed_answered: r ? r.speed_answer !== null : false } }, 200, origin);
}

/* ---------- admin side: /learning/live-event, action game_* or GET &game=1 ---------- */
export async function gameAdmin({ sql, env, origin, reply, body, event, method }) {
  const fail = (error, message, status = 409) => reply({ error, message }, status, origin);
  const questions = () => sql`SELECT id::text AS id, level, question, options, correct, created_at FROM public.live_game_questions WHERE event_id = ${event.id} ORDER BY level, created_at`;
  let g = await currentGame(sql, event.id);
  const adminView = async () => {
    const game = await publicGame(sql, g);
    let key = null;
    if (g?.question_id) {
      const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
      key = q ? q.correct : null;
    }
    let audience = null;
    if (g?.help?.type === "audience") {
      const rows = await sql`SELECT selected, count(*)::int AS n FROM public.live_game_votes WHERE game_id = ${g.id} AND question_id = ${g.question_id} GROUP BY selected`;
      audience = [0, 1, 2, 3].map((i) => rows.find((r) => r.selected === i)?.n || 0);
    }
    return { game, key, audience, used: g?.used_questions || [], questions: await questions() };
  };
  if (method === "GET") return reply(await adminView(), 200, origin);
  const action = String(body.action || "");

  if (action === "game_q_save") {
    const level = Number(body.level);
    const question = clean(body.question, 600);
    const options = Array.isArray(body.options) ? body.options.map((o) => clean(o, 200)) : [];
    const correct = Number(body.correct);
    if (!Number.isInteger(level) || level < 0 || level > 15) return fail("invalid_level", "Choose a level.", 400);
    if (!question) return fail("question_required", "Write the question.", 400);
    if (options.length !== 4 || options.some((o) => !o)) return fail("four_choices", "Game questions need exactly 4 choices.", 400);
    if (!Number.isInteger(correct) || correct < 0 || correct > 3) return fail("key_required", "Tick the correct answer.", 400);
    if (body.id) {
      if (!UUID_RE.test(String(body.id))) return fail("invalid_question", "Unknown question.", 400);
      await sql`UPDATE public.live_game_questions SET level = ${level}, question = ${question}, options = ${sql.json(options)}, correct = ${correct}
        WHERE id = ${body.id} AND event_id = ${event.id}`;
    } else {
      await sql`INSERT INTO public.live_game_questions (event_id, level, question, options, correct) VALUES (${event.id}, ${level}, ${question}, ${sql.json(options)}, ${correct})`;
    }
    return reply({ ok: true, ...(await adminView()) }, 200, origin);
  }
  if (action === "game_q_delete") {
    if (!UUID_RE.test(String(body.id || ""))) return fail("invalid_question", "Unknown question.", 400);
    if (g && String(g.question_id) === String(body.id)) return fail("question_on_screen", "This question is on screen now.");
    await sql`DELETE FROM public.live_game_questions WHERE id = ${body.id} AND event_id = ${event.id}`;
    return reply({ ok: true, ...(await adminView()) }, 200, origin);
  }
  if (action === "game_new") {
    await sql.begin(async (tx) => {
      await tx`UPDATE public.live_games SET is_current = false, updated_at = now() WHERE event_id = ${event.id} AND is_current`;
      await tx`INSERT INTO public.live_games (event_id) VALUES (${event.id})`;
    });
  } else if (action === "game_close") {
    await sql`UPDATE public.live_games SET is_current = false, updated_at = now() WHERE event_id = ${event.id} AND is_current`;
    await push(env, event.id, null);
    g = null;
    return reply({ ok: true, ...(await adminView()) }, 200, origin);
  } else {
    if (!g) return fail("no_game", "Start a new game first.");
    if (action === "game_registration") {
      await sql`UPDATE public.live_games SET status = 'registration', question_id = NULL, updated_at = now() WHERE id = ${g.id} AND status IN ('registration', 'qualifier', 'ready')`;
    } else if (action === "game_speed_start") {
      if (!["registration", "ready"].includes(g.status)) return fail("wrong_step", "The speed question runs before the game.");
      const q = await nextQuestion(sql, g, 0);
      if (!q) return fail("no_speed_question", "Add a speed question (level 0) in the game questions first.");
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM public.live_game_players WHERE game_id = ${g.id}`;
      if (!n) return fail("no_players", "Nobody has registered yet.");
      await sql`UPDATE public.live_game_players SET speed_answer = NULL, speed_ms = NULL, speed_correct = NULL WHERE game_id = ${g.id}`;
      await sql`UPDATE public.live_games SET status = 'qualifier', question_id = ${q.id}, used_questions = ${sql.json([...(g.used_questions || []), q.id])},
          contestant_id = NULL, opened_at = now(), updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_speed_close") {
      if (g.status !== "qualifier") return fail("wrong_step", "The speed question is not running.");
      const [best] = await sql`SELECT guest_id::text AS id FROM public.live_game_players WHERE game_id = ${g.id} AND speed_correct ORDER BY speed_ms LIMIT 1`;
      await sql`UPDATE public.live_games SET status = 'ready', contestant_id = ${best ? best.id : null}, updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_contestant") {
      const id = String(body.guest_id || "");
      const [p] = UUID_RE.test(id) ? await sql`SELECT 1 FROM public.live_game_players WHERE game_id = ${g.id} AND guest_id = ${id}` : [];
      if (!p) return fail("not_registered", "Choose one of the registered players.", 400);
      if (!["registration", "ready", "qualifier"].includes(g.status)) return fail("wrong_step", "The contestant is chosen before the game starts.");
      await sql`UPDATE public.live_games SET contestant_id = ${id}, status = 'ready', updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_next") {
      if (!g.contestant_id) return fail("no_contestant", "Choose the contestant first.");
      let level;
      if (g.status === "ready") level = 1;
      else if (g.status === "playing" && g.answer_state === "correct") level = g.level + 1;
      else return fail("wrong_step", "Reveal the answer before the next question.");
      if (level > 15) return fail("finished", "The ladder is complete.");
      const q = await nextQuestion(sql, g, level);
      if (!q) return fail("no_question", `Add a question for level ${level} first.`);
      await sql`UPDATE public.live_games SET status = 'playing', level = ${level}, question_id = ${q.id}, used_questions = ${sql.json([...(g.used_questions || []), q.id])},
          removed = '[]'::jsonb, help = '{}'::jsonb, answer = NULL, answer_state = 'open', opened_at = now(), updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_lock") {
      // The admin can lock the answer for the contestant (e.g. they said it aloud).
      const selected = Number(body.selected);
      if (g.status !== "playing" || g.answer_state !== "open") return fail("not_open", "This question is not open.");
      if (!Number.isInteger(selected) || selected < 0 || selected > 3 || (g.removed || []).map(Number).includes(selected)) return fail("invalid_choice", "Choose an answer.", 400);
      await sql`UPDATE public.live_games SET answer = ${selected}, answer_state = 'locked', updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_reveal") {
      if (g.status !== "playing" || g.answer_state !== "locked") return fail("not_locked", "Wait for the final answer.");
      const [q] = await sql`SELECT correct FROM public.live_game_questions WHERE id = ${g.question_id}`;
      const right = q && q.correct === g.answer;
      const status = right ? (g.level === 15 ? "won" : "playing") : "lost";
      await sql`UPDATE public.live_games SET answer_state = ${right ? "correct" : "wrong"}, status = ${status}, help = '{}'::jsonb, updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_audience_close") {
      if (g.help?.type !== "audience") return fail("no_vote", "No vote is running.");
      const rows = await sql`SELECT selected, count(*)::int AS n FROM public.live_game_votes WHERE game_id = ${g.id} AND question_id = ${g.question_id} GROUP BY selected`;
      const counts = [0, 1, 2, 3].map((i) => rows.find((r) => r.selected === i)?.n || 0);
      await sql`UPDATE public.live_games SET help = ${sql.json({ type: "audience", open: false, done: true, counts })}, updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_expert") {
      if (g.help?.type !== "expert") return fail("no_expert", "The expert help is not in use.");
      const tip = clean(body.tip, 280);
      if (!tip) return fail("tip_required", "Write the expert's tip.", 400);
      await sql`UPDATE public.live_games SET help = ${sql.json({ type: "expert", tip, done: true })}, updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_help_clear") {
      await sql`UPDATE public.live_games SET help = '{}'::jsonb, updated_at = now() WHERE id = ${g.id}`;
    } else if (action === "game_end") {
      await sql`UPDATE public.live_games SET status = 'ended', updated_at = now() WHERE id = ${g.id}`;
    } else return fail("unsupported_action", "Unknown action.", 400);
  }
  await publish(sql, env, event.id);
  g = await currentGame(sql, event.id);
  return reply({ ok: true, ...(await adminView()) }, 200, origin);
}
