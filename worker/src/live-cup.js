// Cardio Rescue Cup: an individual and a year-against-year competition inside a public live event.
//
// The Cup has its own join link. Registration (full name + year) gives a player code (2 letters + 2 digits).
// On cup day the host opens the entry: every player enters with first name + year + code, and only those
// who entered compete. Then the draw puts everyone in the pot of their year -> qualifying: each pot
// answers its own questions -> the best k of every pot go straight to the bracket, everyone else plays one
// play-off for the k seats left (32 = 7 pots x 4 + 4) -> knockout rounds down to the final. Every round is
// drawn between players of the same year, or the closest one.
//
// A stage runs as a "heat": players answer on their own phone, one question at a time, in their own order,
// with a time limit per question counted by the server. A sent answer is final. Reloading does not stop the clock.
// Most correct answers wins, then the least total time. No phone learns a result or a key before the heat is closed.

export const POTS = ["", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Intern 1", "Intern 2"];
export const STAGES = ["q", "p", "r32", "r16", "r8", "r4", "r2"];
const ROUNDS = ["r32", "r16", "r8", "r4", "r2"];
const DEFAULTS = {
  size: 32,
  q: { n: 10, s: 30 }, p: { n: 5, s: 30 }, r32: { n: 5, s: 30 }, r16: { n: 5, s: 30 }, r8: { n: 5, s: 30 }, r4: { n: 5, s: 30 }, r2: { n: 7, s: 30 }
};
const JOIN_MS = 60000;   // extra time to open the phone and press Start
const GRACE_MS = 2000;   // network delay allowed on top of a question's limit
const WIN_POINTS = 10;   // Year Cup points for a knockout win
const BEST = 5;          // Year Cup: the best five of each year count
const PLAYER_LIMIT = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_RE = /^https:\/\/pub-[a-z0-9]+\.r2\.dev\/uploads\/[A-Za-z0-9/_.-]+$/;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ", DIGITS = "23456789"; // no I/1, O/0
const CODE_TRIES = 10;   // wrong codes allowed per player and minute
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const nameKey = (v) => v.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{M}]+/gu, " ").trim();
const firstName = (v) => nameKey(String(v ?? "")).split(" ")[0] || "";
const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const pick = (chars, n) => Array.from({ length: n }, () => chars[random(chars.length)]).join("");
const shuffled = (n) => { const a = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = random(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function settingsOf(raw) {
  const out = { size: [8, 16, 32].includes(Number(raw?.size)) ? Number(raw.size) : DEFAULTS.size };
  for (const k of STAGES) {
    const n = Math.round(Number(raw?.[k]?.n)), s = Math.round(Number(raw?.[k]?.s));
    out[k] = { n: n >= 1 && n <= 40 ? n : DEFAULTS[k].n, s: s >= 5 && s <= 300 ? s : DEFAULTS[k].s };
  }
  return out;
}

// A full name: at least three names of two letters or more, written in any language.
export function fullName(value) {
  const name = clean(value, 80);
  const parts = name.split(" ").filter((w) => (w.match(/\p{L}/gu) || []).length >= 2);
  return parts.length >= 3 && !/[<>\d@]/.test(name) ? name : "";
}

const better = (a, b) => b.score - a.score || a.ms - b.ms || (a.name < b.name ? -1 : 1);

// Pairs the players for a round: same year first (best against lowest), a player left over meets the closest year.
// Players must carry { id, pot, seed } with seed 1 = best. With an odd number, the best seed goes through (p2 = null).
export function pairUp(players) {
  const list = [...players], pairs = [];
  if (list.length % 2) {
    const top = list.reduce((a, b) => (b.seed < a.seed ? b : a));
    list.splice(list.indexOf(top), 1);
    pairs.push([top, null]);
  }
  let carry = null;
  for (let pot = 1; pot <= 7; pot++) {
    const pool = list.filter((p) => p.pot === pot).sort((a, b) => a.seed - b.seed);
    if (carry && pool.length) { pairs.push([carry, pool.pop()]); carry = null; }
    if (pool.length % 2) carry = pool.pop();
    while (pool.length) pairs.push([pool.shift(), pool.pop()]);
  }
  return pairs;
}
export const roundFor = (n) => (n > 16 ? "r32" : n > 8 ? "r16" : n > 4 ? "r8" : n > 2 ? "r4" : "r2");

/* ---------------- loading and derived state ---------------- */
async function load(sql, eventId) {
  const [cup] = await sql`SELECT reg_open, drawn_at, settings, entry_open, join_code FROM public.live_cups WHERE event_id = ${eventId}`;
  const players = await sql`SELECT p.id::text AS id, p.guest_id::text AS guest_id, p.name, p.pot, p.code, p.registered_at, p.removed_at, p.entered_at, to_jsonb(g) ->> 'banned_at' AS banned_at
    FROM public.live_cup_players p LEFT JOIN public.live_event_guests g ON g.guest_id = p.guest_id WHERE p.event_id = ${eventId} ORDER BY p.registered_at, p.id`;
  const heats = await sql`SELECT id::text AS id, stage, pot, count, seconds, started_at, closes_at, closed_at FROM public.live_cup_heats WHERE event_id = ${eventId} ORDER BY started_at`;
  const matches = await sql`SELECT id::text AS id, stage, slot, p1::text AS p1, p2::text AS p2, winner::text AS winner, decided FROM public.live_cup_matches WHERE event_id = ${eventId} ORDER BY slot`;
  const attempts = heats.length ? await sql`SELECT a.heat_id::text AS heat_id, a.player_id::text AS player_id, a.pos, a.score, a.ms, a.finished_at
    FROM public.live_cup_attempts a JOIN public.live_cup_heats h ON h.id = a.heat_id WHERE h.event_id = ${eventId}` : [];
  return derive({ exists: !!cup, cup: cup || { reg_open: false, entry_open: false, join_code: null, drawn_at: null, settings: {} }, players, heats, matches, attempts });
}

function derive(d) {
  d.settings = settingsOf(d.cup.settings);
  d.byId = new Map(d.players.map((p) => [p.id, p]));
  d.active = d.players.filter((p) => !p.removed_at && !p.banned_at);
  d.here = d.active.filter((p) => p.entered_at); // entered on cup day: the ones who compete
  const field = d.cup.drawn_at ? d.here : d.active;
  d.heat = (stage, pot = 0) => d.heats.find((h) => h.stage === stage && h.pot === pot) || null;
  d.attemptsOf = (h) => (h ? d.attempts.filter((a) => a.heat_id === h.id) : []);
  // Ranking of a closed heat among these players: only those who took part.
  d.ranking = (h, players) => {
    const at = new Map(d.attemptsOf(h).map((a) => [a.player_id, a]));
    return players.filter((p) => at.has(p.id)).map((p) => ({ id: p.id, name: p.name, pot: p.pot, score: at.get(p.id).score, ms: at.get(p.id).ms })).sort(better);
  };
  const k = d.settings.size / 8;
  d.pots = [1, 2, 3, 4, 5, 6, 7].map((pot) => {
    const members = field.filter((p) => p.pot === pot), h = d.heat("q", pot);
    const rank = h?.closed_at ? d.ranking(h, members) : [];
    return { pot, members, heat: h, rank, direct: rank.slice(0, k) };
  });
  d.used = d.pots.filter((p) => p.members.length);
  d.qualified = d.used.length > 0 && d.used.every((p) => p.heat?.closed_at);
  d.direct = d.pots.flatMap((p) => p.direct);
  const directIds = new Set(d.direct.map((p) => p.id));
  d.seats = Math.max(0, d.settings.size - d.direct.length);
  d.playoffPlayers = d.qualified ? d.here.filter((p) => !directIds.has(p.id)) : [];
  const ph = d.heat("p");
  d.playoffRank = ph?.closed_at ? d.ranking(ph, d.playoffPlayers) : [];
  d.playoffIn = d.playoffRank.slice(0, d.seats);
  d.round = ROUNDS.filter((r) => d.matches.some((m) => m.stage === r)).pop() || null;
  d.roundMatches = d.round ? d.matches.filter((m) => m.stage === d.round) : [];
  const final = d.round === "r2" ? d.roundMatches[0] : null;
  d.champion = final?.winner ? d.byId.get(final.winner) : null;
  d.stage = d.champion ? "done" : d.round ? "knockout" : ph ? "playoff" : d.heats.length ? "qualifying" : d.cup.drawn_at ? "pots" : "registration";
  return d;
}

// Qualifying order over all years: pot rank first, then score, then time. Used as the seed in every round.
function seeds(d) {
  const all = d.pots.flatMap((p) => p.rank.map((r, i) => ({ ...r, place: i + 1 })));
  const direct = new Set(d.direct.map((p) => p.id));
  all.sort((a, b) => Number(direct.has(b.id)) - Number(direct.has(a.id)) || a.place - b.place || better(a, b));
  const map = new Map(all.map((p, i) => [p.id, i + 1]));
  d.playoffIn.forEach((p, i) => { if (!direct.has(p.id)) map.set(p.id, 5000 + i); });
  return map;
}

// Year Cup: the average percentage of the year's best five in qualifying, plus points for each knockout win.
function yearCup(d) {
  return d.used.map((p) => {
    const best = p.rank.slice(0, BEST), n = p.heat?.count || 1;
    const average = best.length ? Math.round(best.reduce((s, r) => s + (100 * r.score) / n, 0) / best.length) : 0;
    const wins = d.matches.filter((m) => m.winner && m.p2 && d.byId.get(m.winner)?.pot === p.pot).length;
    return { pot: p.pot, players: p.members.length, average, wins, points: average + wins * WIN_POINTS };
  }).sort((a, b) => b.points - a.points || b.average - a.average || a.pot - b.pot);
}

function matchView(d, m, live) {
  const h = d.heat(m.stage), at = new Map(d.attemptsOf(h).map((a) => [a.player_id, a]));
  const side = (id) => {
    if (!id) return null;
    const p = d.byId.get(id), a = at.get(id);
    return { id, name: p?.name || "Player", pot: p?.pot || 0, ...(h && (h.closed_at || live) ? { score: a?.score ?? 0, ms: a?.ms ?? 0, started: !!a } : {}), ...(live && a ? { pos: a.pos, done: !!a.finished_at } : {}) };
  };
  return { id: m.id, stage: m.stage, slot: m.slot, a: side(m.p1), b: side(m.p2), winner: m.winner, decided: m.decided };
}

const heatView = (h) => h && { id: h.id, stage: h.stage, pot: h.pot, count: h.count, seconds: h.seconds, started_at: ms(h.started_at), closes_at: ms(h.closes_at), closed: !!h.closed_at };

function common(d, live) {
  return {
    exists: d.exists, stage: d.stage, reg_open: d.stage === "registration" && d.cup.reg_open, settings: d.settings, seats: d.seats, direct_per_pot: d.settings.size / 8,
    total: d.active.length, arrived: d.here.length, entry_open: d.cup.entry_open, drawn: !!d.cup.drawn_at, round: d.round,
    matches: d.matches.map((m) => matchView(d, m, live)),
    champion: d.champion ? { name: d.champion.name, pot: d.champion.pot } : null,
    years: yearCup(d), now: Date.now()
  };
}

/* ---------------- running a heat ---------------- */
// Which players a heat is for.
function eligible(d, h) {
  if (h.stage === "q") return d.pots[h.pot - 1].members;
  if (h.stage === "p") return d.playoffPlayers;
  return d.matches.filter((m) => m.stage === h.stage && m.p2).flatMap((m) => [m.p1, m.p2]).map((id) => d.byId.get(id)).filter(Boolean);
}
// Which question set a player gets: the pot's own, or the set of the match (its lower year), or the shared one.
function setKey(d, h, player) {
  if (h.stage === "q") return String(h.pot);
  if (h.stage === "p") return "0";
  const m = d.matches.find((x) => x.stage === h.stage && (x.p1 === player.id || x.p2 === player.id));
  return String(m ? matchPot(d, m) : 0);
}
const matchPot = (d, m) => Math.min(d.byId.get(m.p1)?.pot || 7, d.byId.get(m.p2)?.pot || 7);
const heatOpen = (h, now) => h && !h.closed_at && now < ms(h.closes_at);

async function bankCounts(sql, eventId) {
  const rows = await sql`SELECT stage, pot, count(*)::int AS n FROM public.live_cup_questions WHERE event_id = ${eventId} GROUP BY stage, pot`;
  const out = {};
  for (const r of rows) (out[r.stage] ||= {})[r.pot] = r.n;
  return out;
}
async function takeSet(sql, eventId, stage, pot, n) {
  const rows = await sql`SELECT question, options, correct, image_url FROM public.live_cup_questions WHERE event_id = ${eventId} AND stage = ${stage} AND pot = ${pot} ORDER BY position, created_at LIMIT ${n}`;
  return rows.length === n ? rows.map((r) => ({ q: r.question, o: r.options, c: r.correct, img: r.image_url || null })) : null;
}

const stageName = (s) => ({ q: "Qualifying", p: "Play-off", r32: "Round of 32", r16: "Round of 16", r8: "Quarter-finals", r4: "Semi-finals", r2: "Final" })[s];

// Questions whose time has run out while the phone was away count as missed.
function advance(a, seconds, count, now) {
  let shown = ms(a.shown_at), pos = a.pos;
  const answers = [...a.answers], limit = seconds * 1000;
  while (pos < count && now > shown + limit + GRACE_MS) { answers.push({ s: null, ok: false, ms: limit }); pos++; shown += limit; }
  return { pos, shown, answers, moved: pos !== a.pos };
}
const totals = (answers) => ({ score: answers.filter((x) => x.ok).length, ms: answers.reduce((s, x) => s + x.ms, 0) });

async function readAttempt(sql, h, player) {
  const [a] = await sql`SELECT heat_id::text AS heat_id, player_id::text AS player_id, plan, pos, shown_at, answers, score, ms, finished_at
    FROM public.live_cup_attempts WHERE heat_id = ${h.id} AND player_id = ${player.id}`;
  return a || null;
}
// Saves the position only if nobody else moved it first (two taps, two tabs).
async function saveAttempt(sql, h, a, next, now) {
  const t = totals(next.answers), done = next.pos >= h.count;
  const [row] = await sql`UPDATE public.live_cup_attempts SET pos = ${next.pos}, shown_at = ${new Date(next.shown)}, answers = ${sql.json(next.answers)}, score = ${t.score}, ms = ${t.ms},
      finished_at = ${done ? new Date(now) : null}
    WHERE heat_id = ${h.id} AND player_id = ${a.player_id} AND pos = ${a.pos} AND finished_at IS NULL
      AND EXISTS (SELECT 1 FROM public.live_cup_heats x WHERE x.id = ${h.id} AND x.closed_at IS NULL)
    RETURNING heat_id::text AS heat_id, player_id::text AS player_id, plan, pos, shown_at, answers, score, ms, finished_at`;
  return row || null;
}
async function setOf(sql, h, key) {
  const [row] = await sql`SELECT coalesce(sets -> ${key}::text, sets -> '0') AS set FROM public.live_cup_heats WHERE id = ${h.id}`;
  return row?.set || [];
}

function questionView(h, a, set) {
  const step = a.plan[a.pos], q = set[step.q];
  return { i: a.pos, count: h.count, text: q.q, options: step.o.map((o) => q.o[o]), image: q.img, seconds: h.seconds, ends_at: ms(a.shown_at) + h.seconds * 1000 };
}

async function playView(sql, d, h, player, now) {
  let a = await readAttempt(sql, h, player);
  if (!a) return { started: false };
  if (!a.finished_at && heatOpen(h, now)) {
    const next = advance(a, h.seconds, h.count, now);
    if (next.moved) a = (await saveAttempt(sql, h, a, next, now)) || (await readAttempt(sql, h, player));
  }
  if (a.finished_at || !heatOpen(h, now)) return { started: true, done: true, answered: a.answers.length };
  return { started: true, done: false, question: questionView(h, a, await setOf(sql, h, setKey(d, h, player))) };
}

/* ---------------- participant (phone) ---------------- */
export async function cupGuest({ sql, origin, reply, body, event, guest, method }) {
  const fail = (code, message, status = 409) => reply({ error: code, message }, status, origin);
  const now = Date.now();
  let d;
  try { d = await load(sql, event.id); }
  catch (error) { if (method === "GET" && error?.code === "42P01") return reply({ ok: true, cup: null, now }, 200, origin); throw error; }
  const mine = () => (guest && d.active.find((p) => p.guest_id === guest.id)) || null;
  const action = String(body.action || "");

  if (method === "POST" && action === "cup_register") {
    if (!d.exists || d.stage !== "registration" || !d.cup.reg_open) return fail("closed", "Registration is closed.");
    if (mine()) return fail("already", "You are already registered.");
    const name = fullName(body.name), pot = Number(body.pot);
    if (!name) return fail("full_name", "Write your full name: at least 3 names.", 400);
    if (!Number.isInteger(pot) || pot < 1 || pot > 7) return fail("year_required", "Choose your year.", 400);
    if (d.active.length >= PLAYER_LIMIT) return fail("full", "The Cup is full.");
    for (let attempt = 0; ; attempt++) {
     const code = pick(LETTERS, 2) + pick(DIGITS, 2);
     try {
      // Registered only while the registration is still open, even if the draw starts at this very moment.
      const rows = await sql`INSERT INTO public.live_cup_players (event_id, guest_id, name, name_key, pot, code)
        SELECT ${event.id}, ${guest.id}, ${name}, ${nameKey(name)}, ${pot}, ${code} FROM public.live_cups c WHERE c.event_id = ${event.id} AND c.reg_open AND c.drawn_at IS NULL RETURNING id`;
      if (!rows.length) return fail("closed", "Registration is closed.");
      break;
     } catch (error) {
      if (error?.code !== "23505") throw error;
      if (/_code$/.test(error.constraint_name || "") && attempt < 20) continue; // another player has this code: draw a new one
      return fail("name_taken", "This name is already registered. If it is you, your player code is all you need. Lost it? Ask the organisers.");
     }
    }
  } else if (method === "POST" && action === "cup_enter") {
    // Cup day: first name + year + player code open the competition, on any phone.
    if (!d.exists || !d.cup.entry_open) return fail("entry_closed", "The entry is not open yet. Come back on cup day.");
    const first = firstName(body.name), pot = Number(body.pot), code = String(body.player_code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!first) return fail("first_name", "Write your first name.", 400);
    if (!Number.isInteger(pot) || pot < 1 || pot > 7) return fail("year_required", "Choose your year.", 400);
    if (!code) return fail("code_required", "Write your player code.", 400);
    const same = d.active.filter((p) => p.pot === pot && firstName(p.name) === first);
    // Codes are short, so each name takes only a few wrong tries per minute.
    const ids = same.map((p) => p.id);
    const [{ busy }] = ids.length ? await sql`SELECT coalesce(bool_or(code_fails >= ${CODE_TRIES} AND code_fail_at > now() - interval '1 minute'), false) AS busy FROM public.live_cup_players WHERE id = ANY(${ids}::uuid[])` : [{ busy: false }];
    if (busy) return fail("slow_down", "Too many wrong codes. Wait one minute and try again.", 429);
    const player = same.find((p) => p.code === code);
    if (!player) {
      if (ids.length) await sql`UPDATE public.live_cup_players SET code_fails = CASE WHEN code_fail_at > now() - interval '1 minute' THEN code_fails + 1 ELSE 1 END, code_fail_at = now() WHERE id = ANY(${ids}::uuid[])`;
      await new Promise((r) => setTimeout(r, 700));
      return fail("wrong_code", "First name, year and code do not match. Check them, or ask the organisers.", 404);
    }
    if (!player.entered_at && (d.pots[pot - 1].heat?.closed_at || d.heat("p") || d.matches.length)) return fail("too_late", `${POTS[pot]} has already finished qualifying.`);
    const other = mine();
    if (other && other.id !== player.id && other.entered_at) return fail("phone_busy", "This phone already plays for another competitor.");
    await sql.begin(async (tx) => {
      // The same phone may have registered a friend: it now belongs to whoever enters with it.
      if (other && other.id !== player.id) await tx`UPDATE public.live_cup_players SET guest_id = NULL WHERE id = ${other.id}`;
      await tx`UPDATE public.live_cup_players SET guest_id = ${guest.id}, entered_at = coalesce(entered_at, now()), code_fails = 0 WHERE id = ${player.id}`;
    });
  } else if (method === "POST" && (action === "cup_start" || action === "cup_answer")) {
    const player = mine(), h = d.heats.find((x) => x.id === String(body.heat || ""));
    if (!player || !h || !eligible(d, h).some((p) => p.id === player.id)) return fail("not_yours", "This round is not for you.", 403);
    if (!heatOpen(h, now)) return fail("closed", "This round has finished.");
    if (action === "cup_start") {
      const set = await setOf(sql, h, setKey(d, h, player));
      const plan = shuffled(h.count).map((q) => ({ q, o: shuffled(set[q].o.length) }));
      await sql`INSERT INTO public.live_cup_attempts (heat_id, player_id, plan, shown_at) VALUES (${h.id}, ${player.id}, ${sql.json(plan)}, ${new Date()}) ON CONFLICT DO NOTHING`;
    } else {
      const a = await readAttempt(sql, h, player);
      if (!a) return fail("not_started", "Press Start first.");
      const next = advance(a, h.seconds, h.count, now);
      // Out of time, or already answered from another tab: the answer is not counted, the next question is shown.
      if (!a.finished_at && !next.moved && Number(body.i) === a.pos) {
        const step = a.plan[a.pos], set = await setOf(sql, h, setKey(d, h, player)), chosen = step.o[Number(body.selected)];
        if (chosen === undefined) return fail("choose", "Choose an answer.", 400);
        next.answers.push({ s: chosen, ok: chosen === set[step.q].c, ms: Math.min(h.seconds * 1000, Math.max(0, now - ms(a.shown_at))) });
        next.pos++; next.shown = now; next.moved = true;
      }
      if (!a.finished_at && next.moved) await saveAttempt(sql, h, a, next, now);
    }
    // Only this player's next question: nothing else on the phone changed.
    return reply({ ok: true, play: { heat: heatView(h), ...(await playView(sql, d, h, player, Date.now())) }, now: Date.now() }, 200, origin);
  } else if (method === "POST") return fail("unsupported_action", "Unknown action.", 400);

  if (method === "POST") d = await load(sql, event.id);
  const player = mine(), out = common(d, false);
  out.pots = d.pots.map((p) => ({ pot: p.pot, players: p.members.length, closed: !!p.heat?.closed_at }));
  out.me = null; out.play = null; out.review = null;
  if (player) {
    const pot = d.pots[player.pot - 1], place = pot.rank.findIndex((r) => r.id === player.id) + 1;
    const playoffPlace = d.playoffRank.findIndex((r) => r.id === player.id) + 1;
    out.me = {
      id: player.id, name: player.name, pot: player.pot, code: player.code, entered: !!player.entered_at, place: place || null, played: place > 0,
      direct: pot.direct.some((r) => r.id === player.id), playoff: d.playoffPlayers.some((p) => p.id === player.id) && d.seats > 0,
      playoff_place: playoffPlace || null, playoff_in: d.playoffIn.some((r) => r.id === player.id)
    };
    out.pot_rank = pot.rank.slice(0, 10).map(({ id, name, score, ms: t }) => ({ id, name, score, ms: t }));
    out.pot_count = pot.heat?.count || 0;
    const h = d.heats.find((x) => heatOpen(x, now) && eligible(d, x).some((p) => p.id === player.id));
    if (h) out.play = { heat: heatView(h), ...(await playView(sql, d, h, player, now)) };
    // Their latest finished round, with the right answers, once it is closed for everyone.
    const last = !h && [...d.heats].reverse().find((x) => x.closed_at && d.attemptsOf(x).some((a) => a.player_id === player.id));
    if (last) {
      const a = await readAttempt(sql, last, player), set = await setOf(sql, last, setKey(d, last, player));
      out.review = { stage: last.stage, score: a.score, count: last.count, ms: a.ms,
        items: a.plan.map((step, i) => { const q = set[step.q], x = a.answers[i]; return { text: q.q, image: q.img, yours: x && x.s !== null ? q.o[x.s] : null, right: q.o[q.c], ok: !!x?.ok }; }) };
    }
  }
  return reply({ ok: true, cup: out, now: Date.now() }, 200, origin);
}

/* ---------------- host ---------------- */
function adminView(d, bank, ready = true) {
  const now = Date.now(), k = d.settings.size / 8;
  const live = d.heats.filter((h) => !h.closed_at);
  const directIds = new Set(d.direct.map((p) => p.id)), inIds = new Set(d.playoffIn.map((p) => p.id));
  const progress = (h, players) => {
    const at = new Map(d.attemptsOf(h).map((a) => [a.player_id, a]));
    return players.map((p) => { const a = at.get(p.id); return { id: p.id, name: p.name, pot: p.pot, started: !!a, pos: a?.pos || 0, score: a?.score || 0, ms: a?.ms || 0, done: !!a?.finished_at }; })
      .sort((a, b) => Number(b.started) - Number(a.started) || better(a, b));
  };
  return {
    ...common(d, true), ready, bank, registration_open: d.cup.reg_open, join_code: d.cup.join_code,
    pots: d.pots.map((p) => ({ pot: p.pot, players: p.members.length, names: p.members.map((m) => m.name), arrived: p.members.filter((m) => m.entered_at).length, here: p.members.map((m) => !!m.entered_at), heat: heatView(p.heat),
      rank: p.heat?.closed_at ? p.rank.map((r) => ({ ...r, direct: directIds.has(r.id) })) : p.heat ? progress(p.heat, p.members) : [] })),
    players: d.active.map((p) => ({ id: p.id, name: p.name, pot: p.pot, code: p.code, registered_at: ms(p.registered_at), entered_at: ms(p.entered_at) })),
    qualified: d.qualified,
    playoff: { heat: heatView(d.heat("p")), players: d.playoffPlayers.length,
      rank: d.heat("p") ? (d.heat("p").closed_at ? d.playoffRank.map((r) => ({ ...r, direct: inIds.has(r.id) })) : progress(d.heat("p"), d.playoffPlayers)) : [] },
    round_heat: d.round ? heatView(d.heat(d.round)) : null,
    round_done: !!d.round && d.roundMatches.every((m) => m.winner),
    live: live.map((h) => { const all = eligible(d, h), at = d.attemptsOf(h); return { ...heatView(h), players: all.length, started: at.length, finished: at.filter((a) => a.finished_at).length, over: now >= ms(h.closes_at) }; }),
    k
  };
}

async function notify(env, eventId) {
  if (!env.HALL_LIVE) return;
  try {
    const stub = env.HALL_LIVE.get(env.HALL_LIVE.idFromName("event-" + eventId));
    await stub.fetch("https://hall-live/broadcast", { method: "POST", body: JSON.stringify({ kind: "cup" }) });
  } catch (error) { console.error("cup broadcast failed", error?.message); }
}

async function closeHeat(sql, d, h) {
  await sql.begin(async (tx) => {
    const rows = await tx`UPDATE public.live_cup_heats SET closed_at = now() WHERE id = ${h.id} AND closed_at IS NULL RETURNING id`;
    if (!rows.length) return; // closed at the same moment from another host screen
    // Questions never reached count as missed with their full time, so an unfinished paper cannot win on speed.
    await tx`UPDATE public.live_cup_attempts SET ms = ms + (${h.count}::int - pos) * ${h.seconds * 1000}::int, finished_at = now() WHERE heat_id = ${h.id} AND finished_at IS NULL`;
    if (!ROUNDS.includes(h.stage)) return;
    const at = new Map((await tx`SELECT player_id::text AS player_id, score, ms FROM public.live_cup_attempts WHERE heat_id = ${h.id}`).map((a) => [a.player_id, a]));
    const seed = seeds(d);
    for (const m of d.matches.filter((x) => x.stage === h.stage && x.p2 && !x.winner)) {
      const a = at.get(m.p1), b = at.get(m.p2);
      const bySeed = (seed.get(m.p1) ?? 9999) <= (seed.get(m.p2) ?? 9999) ? m.p1 : m.p2;
      const [winner, decided] = !a && !b ? [bySeed, "seed"] : !b ? [m.p1, "walkover"] : !a ? [m.p2, "walkover"]
        : a.score !== b.score ? [a.score > b.score ? m.p1 : m.p2, "score"] : a.ms !== b.ms ? [a.ms < b.ms ? m.p1 : m.p2, "time"] : [bySeed, "seed"];
      await tx`UPDATE public.live_cup_matches SET winner = ${winner}, decided = ${decided} WHERE id = ${m.id}`;
    }
  });
}

function readQuestion(raw) {
  const question = clean(raw?.question, 1200), image = clean(raw?.image_url, 1000);
  const options = (Array.isArray(raw?.options) ? raw.options : []).map((o) => clean(o, 300)).filter(Boolean);
  const correct = Number(raw?.correct);
  if (!question) return { error: "Write the question." };
  if (options.length < 2 || options.length > 6) return { error: "Write 2 to 6 choices." };
  if (raw?.correct === null || raw?.correct === "" || !Number.isInteger(correct) || correct < 0 || correct >= options.length) return { error: "Mark the correct answer." };
  if (image && !IMAGE_RE.test(image)) return { error: "Upload the image again." };
  return { question, options, correct, image_url: image || null };
}

export async function cupAdmin({ sql, env, origin, reply, body, event, method, url }) {
  const fail = (code, message, status = 409) => reply({ error: code, message }, status, origin);
  const action = String(body.action || "");
  let d;
  try { d = await load(sql, event.id); }
  catch (error) { if (error?.code === "42P01") return fail("cup_not_ready", "Run sql/2026-12-25-live-cup.sql on Neon first.", 503); throw error; }

  // The Cup's own link is made the first time the host opens the Cup.
  if (!d.cup.join_code) {
    for (let attempt = 0; attempt < 8 && !d.cup.join_code; attempt++) {
      const code = pick(LETTERS, 6);
      const [clash] = await sql`SELECT 1 FROM public.live_events WHERE code = ${code} UNION ALL SELECT 1 FROM public.live_event_lectures WHERE code = ${code}`;
      if (clash) continue;
      try { await sql`INSERT INTO public.live_cups (event_id, reg_open, join_code) VALUES (${event.id}, false, ${code}) ON CONFLICT (event_id) DO UPDATE SET join_code = coalesce(live_cups.join_code, excluded.join_code)`; }
      catch (error) { if (error?.code === "23505") continue; throw error; }
      d = await load(sql, event.id);
    }
  }

  if (method === "GET" && url.searchParams.get("cup") === "questions") {
    const questions = await sql`SELECT id::text AS id, stage, pot, position, question, options, correct, image_url FROM public.live_cup_questions WHERE event_id = ${event.id} ORDER BY stage, pot, position, created_at`;
    return reply({ questions }, 200, origin);
  }

  if (method === "POST") {
    if (action === "cup_registration") {
      if (d.cup.drawn_at) return fail("drawn", "The draw is done. Undo the draw to register more players.");
      await sql`INSERT INTO public.live_cups (event_id, reg_open) VALUES (${event.id}, ${!!body.open}) ON CONFLICT (event_id) DO UPDATE SET reg_open = excluded.reg_open, updated_at = now()`;
    } else if (action === "cup_entry") {
      await sql`INSERT INTO public.live_cups (event_id, reg_open, entry_open) VALUES (${event.id}, false, ${!!body.open}) ON CONFLICT (event_id) DO UPDATE SET entry_open = excluded.entry_open, updated_at = now()`;
    } else if (action === "cup_settings") {
      if (d.heats.some((h) => h.stage !== "q") || d.matches.length) { if (settingsOf(body.settings).size !== d.settings.size) return fail("running", "The bracket size cannot change after the play-off has started."); }
      await sql`INSERT INTO public.live_cups (event_id, reg_open, settings) VALUES (${event.id}, false, ${sql.json(settingsOf(body.settings))}) ON CONFLICT (event_id) DO UPDATE SET settings = excluded.settings, updated_at = now()`;
    } else if (action === "cup_draw_pots") {
      if (d.cup.drawn_at) return fail("drawn", "The draw is already done.");
      if (d.here.length < 2) return fail("few", "At least 2 players must enter with their code first.");
      await sql`UPDATE public.live_cups SET drawn_at = now(), reg_open = false, updated_at = now() WHERE event_id = ${event.id}`;
    } else if (action === "cup_undo_draw") {
      if (d.heats.length) return fail("running", "Qualifying has started, so the draw can no longer be undone.");
      await sql`UPDATE public.live_cups SET drawn_at = NULL, reg_open = true, updated_at = now() WHERE event_id = ${event.id}`;
    } else if (action === "cup_player") {
      const p = d.active.find((x) => x.id === String(body.player_id || ""));
      if (!p) return fail("no_player", "This player is no longer registered.", 404);
      if (body.remove) {
        if (d.heat("p") || d.matches.length) return fail("running", "Players cannot be removed after the play-off has started.");
        await sql`UPDATE public.live_cup_players SET removed_at = now() WHERE id = ${p.id}`;
      } else {
        const name = fullName(body.name ?? p.name), pot = Number(body.pot ?? p.pot);
        if (!name) return fail("full_name", "Write the full name: at least 3 names.", 400);
        if (!Number.isInteger(pot) || pot < 1 || pot > 7) return fail("year_required", "Choose a year.", 400);
        if (pot !== p.pot && (d.heat("q", p.pot) || d.heat("q", pot) || d.matches.length)) return fail("running", "The year cannot change after one of the two pots has started.");
        try { await sql`UPDATE public.live_cup_players SET name = ${name}, name_key = ${nameKey(name)}, pot = ${pot} WHERE id = ${p.id}`; }
        catch (error) { if (error?.code === "23505") return fail("name_taken", "Another player already has this name."); throw error; }
      }
    } else if (action === "cup_save_question") {
      const q = readQuestion(body), stage = String(body.stage || ""), pot = Number(body.pot || 0);
      if (q.error) return fail("invalid_question", q.error, 400);
      if (!STAGES.includes(stage) || !Number.isInteger(pot) || pot < 0 || pot > 7 || (stage === "q" && !pot)) return fail("invalid_stage", "Choose the stage and year.", 400);
      if (body.id) {
        if (!UUID_RE.test(String(body.id))) return fail("invalid_question", "This question no longer exists.", 404);
        const rows = await sql`UPDATE public.live_cup_questions SET question = ${q.question}, options = ${sql.json(q.options)}, correct = ${q.correct}, image_url = ${q.image_url} WHERE id = ${body.id} AND event_id = ${event.id} RETURNING id`;
        if (!rows.length) return fail("invalid_question", "This question no longer exists.", 404);
      } else await sql`INSERT INTO public.live_cup_questions (event_id, stage, pot, position, question, options, correct, image_url)
        SELECT ${event.id}, ${stage}, ${pot}, coalesce(max(position), 0) + 1, ${q.question}, ${sql.json(q.options)}, ${q.correct}, ${q.image_url} FROM public.live_cup_questions WHERE event_id = ${event.id} AND stage = ${stage} AND pot = ${pot}`;
    } else if (action === "cup_add_questions") {
      // A pasted list: all of it is saved, or nothing.
      const stage = String(body.stage || ""), pot = Number(body.pot || 0), list = Array.isArray(body.questions) ? body.questions.slice(0, 60) : [];
      if (!STAGES.includes(stage) || !Number.isInteger(pot) || pot < 0 || pot > 7 || (stage === "q" && !pot)) return fail("invalid_stage", "Choose the stage and year.", 400);
      const ready = list.map(readQuestion), bad = ready.findIndex((q) => q.error);
      if (!list.length) return fail("no_questions", "No questions were found.", 400);
      if (bad >= 0) return fail("invalid_question", `Question ${bad + 1}: ${ready[bad].error}`, 400);
      await sql.begin(async (tx) => {
        const [{ at }] = await tx`SELECT coalesce(max(position), 0)::int AS at FROM public.live_cup_questions WHERE event_id = ${event.id} AND stage = ${stage} AND pot = ${pot}`;
        for (const [i, q] of ready.entries()) await tx`INSERT INTO public.live_cup_questions (event_id, stage, pot, position, question, options, correct, image_url) VALUES (${event.id}, ${stage}, ${pot}, ${at + i + 1}, ${q.question}, ${tx.json(q.options)}, ${q.correct}, ${q.image_url})`;
      });
    } else if (action === "cup_delete_question") {
      if (!UUID_RE.test(String(body.id || ""))) return fail("invalid_question", "This question no longer exists.", 404);
      await sql`DELETE FROM public.live_cup_questions WHERE id = ${body.id} AND event_id = ${event.id}`;
    } else if (action === "cup_start_heat") {
      const stage = String(body.stage || ""), cfg = d.settings[stage];
      if (!STAGES.includes(stage)) return fail("invalid_stage", "Choose a stage.", 400);
      if (!d.cup.drawn_at) return fail("not_drawn", "Make the draw first.");
      let runs = [];
      if (stage === "q") {
        const wanted = Array.isArray(body.pots) ? body.pots.map(Number) : [];
        const pots = d.used.filter((p) => wanted.includes(p.pot) && !p.heat);
        if (!pots.length) return fail("no_pot", "This pot has already played, or has no players.");
        runs = pots.map((p) => ({ pot: p.pot, need: [p.pot] }));
      } else if (stage === "p") {
        if (!d.qualified) return fail("not_yet", "Finish qualifying in every pot first.");
        if (d.heat("p") || d.matches.length) return fail("done", "The play-off has already been played.");
        if (!d.seats || !d.playoffPlayers.length) return fail("not_needed", "There are no seats or players for a play-off.");
        runs = [{ pot: 0, need: [0] }];
      } else {
        if (stage !== d.round) return fail("not_drawn", "Draw this round first.");
        if (d.heat(stage)) return fail("done", "This round has already been played.");
        const real = d.roundMatches.filter((m) => m.p2);
        runs = [{ pot: 0, need: [...new Set(real.map((m) => matchPot(d, m)))], shared: true }];
      }
      const ready = [];
      for (const run of runs) {
        const sets = {};
        for (const pot of run.need) {
          // A knockout match uses its year's own questions when there are enough, otherwise the shared ones.
          const own = await takeSet(sql, event.id, stage, pot, cfg.n);
          const set = own || (run.shared ? await takeSet(sql, event.id, stage, 0, cfg.n) : null);
          if (!set) return fail("few_questions", `${stageName(stage)}${stage === "q" ? " · " + POTS[pot] : ""} needs ${cfg.n} questions. Add them in the Questions tab, or ask fewer in Settings.`);
          sets[pot] = set;
        }
        ready.push({ pot: run.pot, sets });
      }
      const closes = new Date(Date.now() + cfg.n * cfg.s * 1000 + JOIN_MS);
      await sql.begin(async (tx) => {
        for (const r of ready) await tx`INSERT INTO public.live_cup_heats (event_id, stage, pot, count, seconds, sets, closes_at) VALUES (${event.id}, ${stage}, ${r.pot}, ${cfg.n}, ${cfg.s}, ${tx.json(r.sets)}, ${closes}) ON CONFLICT DO NOTHING`;
      });
    } else if (action === "cup_close_heat") {
      const list = d.heats.filter((h) => !h.closed_at && (body.heat ? h.id === body.heat : true));
      if (!list.length) return fail("closed", "This round is already closed.");
      for (const h of list) await closeHeat(sql, d, h);
    } else if (action === "cup_draw_round") {
      let entrants;
      if (!d.round) {
        if (!d.qualified) return fail("not_yet", "Finish qualifying in every pot first.");
        const ph = d.heat("p");
        if (ph && !ph.closed_at) return fail("not_yet", "Close the play-off first.");
        if (!ph && d.seats && d.playoffPlayers.length && !body.skip_playoff) return fail("playoff_first", "Play the play-off first.");
        entrants = [...d.direct, ...d.playoffIn];
      } else {
        if (d.round === "r2") return fail("done", "The final is the last match.");
        if (!d.roundMatches.every((m) => m.winner)) return fail("not_yet", "Finish this round first.");
        entrants = d.roundMatches.map((m) => d.byId.get(m.winner));
      }
      if (entrants.length < 2) return fail("few", "At least 2 qualified players are needed.");
      const seed = seeds(d), stage = roundFor(entrants.length);
      const pairs = pairUp(entrants.map((p) => ({ id: p.id, pot: p.pot, seed: seed.get(p.id) ?? 9999 })));
      await sql.begin(async (tx) => {
        for (const [i, [a, b]] of pairs.entries()) await tx`INSERT INTO public.live_cup_matches (event_id, stage, slot, p1, p2, winner, decided) VALUES (${event.id}, ${stage}, ${i + 1}, ${a.id}, ${b ? b.id : null}, ${b ? null : a.id}, ${b ? null : "bye"})`;
      });
    } else if (action === "cup_set_winner") {
      // The host decides a match, e.g. after a phone failure. Only in the current round, once it was played.
      const m = d.roundMatches.find((x) => x.id === String(body.match_id || ""));
      if (!m || !m.p2 || ![m.p1, m.p2].includes(String(body.winner || ""))) return fail("no_match", "This match cannot be changed.", 404);
      if (!d.heat(d.round)?.closed_at) return fail("not_yet", "Close the round first.");
      await sql`UPDATE public.live_cup_matches SET winner = ${body.winner}, decided = 'host' WHERE id = ${m.id}`;
    } else if (action === "cup_replay") {
      // Plays the latest stage again (e.g. the internet failed). Only its answers are deleted.
      const h = d.heats.find((x) => x.id === String(body.heat || ""));
      if (!h) return fail("no_heat", "This round no longer exists.", 404);
      const later = h.stage === "q" ? d.heat("p") || d.matches.length : h.stage === "p" ? d.matches.length : h.stage !== d.round;
      if (later) return fail("later", "The next stage has already been drawn, so this one cannot be replayed.");
      await sql.begin(async (tx) => {
        await tx`DELETE FROM public.live_cup_heats WHERE id = ${h.id}`;
        if (ROUNDS.includes(h.stage)) await tx`UPDATE public.live_cup_matches SET winner = NULL, decided = NULL WHERE event_id = ${event.id} AND stage = ${h.stage} AND p2 IS NOT NULL`;
      });
    } else if (action === "cup_reset") {
      // Back to registration: results and draws are deleted; the players, their codes and the questions stay.
      if (String(body.confirm || "").trim().toUpperCase() !== "RESET") return fail("confirm", "Type RESET to confirm.", 400);
      await sql.begin(async (tx) => {
        await tx`DELETE FROM public.live_cup_matches WHERE event_id = ${event.id}`;
        await tx`DELETE FROM public.live_cup_heats WHERE event_id = ${event.id}`;
        await tx`UPDATE public.live_cups SET drawn_at = NULL, reg_open = true, entry_open = false, updated_at = now() WHERE event_id = ${event.id}`;
        await tx`UPDATE public.live_cup_players SET entered_at = NULL WHERE event_id = ${event.id}`;
      });
    } else return fail("unsupported_action", "Unknown action.", 400);
    if (!/question/.test(action)) await notify(env, event.id);
    d = await load(sql, event.id);
  }
  return reply({ ok: true, cup: adminView(d, await bankCounts(sql, event.id)), now: Date.now() }, 200, origin);
}
