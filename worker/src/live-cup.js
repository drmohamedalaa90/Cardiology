// Cardio Rescue Cup: an individual and a year-against-year competition inside a public live event.
//
// The Cup has its own join link. Registration (full name + year) gives a player code (2 letters + 2 digits).
// On cup day the host opens the entry: every player enters with first name + year + code, and only those
// who entered compete. Then the draw puts everyone in one of five pots: A = years 1 and 2, B = year 3, C = year 4,
// D = year 5, E = the interns -> qualifying: the pots play one after the other -> the best k of every pot go straight
// to the bracket, and the play-off gives the seats left (32 = 5 pots x 6 + 2). A player keeps the name of the year
// everywhere: `player.pot` (and `pot` of any competitor) is the YEAR 1-7; `pots[].pot`, a qualifying heat and its
// questions carry the POT 1-5. The bracket is made by year: players of the same year meet first, then the closest
// years, from the youngest at the top to the interns at the bottom.
//
// The League runs quietly beside the Cup: every round is open to everybody who entered. Only the competitors of
// that round can win it, but each correct answer of anybody gives League points by the level of the round. It is
// shown to the players only when the host reveals it, after the final.
//
// A round runs as a "heat", and the host drives it from the big screen: every question opens for the whole hall at
// the same moment (it travels inside the live message, so nobody gets it earlier), and closes when its time is over.
// The state of the show is kept in the heat: sets.run = { v, phase, i, asked, opens, ends }.
//   ready -> q (question i; after `ends` the percentages) -> ... -> rev (answers reviewed) -> rank (result) -> closed
// A sent answer is final. Most correct answers wins, then the least time on them. No phone gets a key before the
// review, and no result before the host has shown it.
// Knockout: the round of 32 plays both matches of a year together, later rounds match by match. A draw goes to extra
// questions; from the third one, two right answers are separated by speed.
// The last obligatory question of the rounds of 16, 8 and 4 is a special one, and the final is one patient: see cup-special.js.

import { SPECIAL, secondsOf, keyOfText, readSpecial, toSet, toCase, publicSpecial, grade, sayOf, rightOf, revealOf, points } from "./cup-special.js";

export const POTS = ["", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Intern 1", "Intern 2"];
export const STAGES = ["q", "p", "r32", "r16", "r8", "r4", "r2"];
const ROUNDS = ["r32", "r16", "r8", "r4", "r2"];
const DEFAULTS = {
  size: 32,
  // n questions, s seconds each, l = level: League points for each correct answer
  q: { n: 10, s: 30, l: 1 }, p: { n: 5, s: 30, l: 1 }, r32: { n: 5, s: 30, l: 1 }, r16: { n: 5, s: 30, l: 2 }, r8: { n: 5, s: 30, l: 3 }, r4: { n: 5, s: 60, l: 5 }, r2: { n: 7, s: 60, l: 5 }
};
const LEVELS = [1, 2, 3, 5];               // easy, intermediate, hard, expert
export const POT_OF = [0, 1, 1, 2, 3, 4, 5, 5]; // year -> pot
const POT_COUNT = 5, POT_NAMES = ["", "Pot A", "Pot B", "Pot C", "Pot D", "Pot E"];
const DIRECT = { 8: 1, 16: 3, 32: 6 };          // the best of every pot who go straight to a bracket of this size
const OPENERS = 3;       // the final: ordinary questions before its patient
const LEAD_MS = 3000;    // "get ready": the question travels to every phone before it opens
const RULES_MS = 7000;   // a special question first shows its rules
const GRACE_MS = 1500;   // network delay allowed on top of a question's limit
const SPEED_FROM = 3;    // the extra question from which speed decides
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
    const n = Math.round(Number(raw?.[k]?.n)), s = Math.round(Number(raw?.[k]?.s)), l = Number(raw?.[k]?.l);
    out[k] = { n: n >= 1 && n <= 40 ? n : DEFAULTS[k].n, s: s >= 5 && s <= 300 ? s : DEFAULTS[k].s, l: LEVELS.includes(l) ? l : DEFAULTS[k].l, ...(SPECIAL[k] ? { x: raw?.[k]?.x !== false } : {}), ...(SPECIAL[k] === "case" ? { e: Number.isInteger(raw?.[k]?.e) && raw[k].e >= 0 && raw[k].e <= 10 ? raw[k].e : OPENERS } : {}) };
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

// The first knockout round. `players` = [{ id, year, seed }]: they are lined up by year, youngest first, and neighbours
// play each other: inside a year the best against the last, and the one left over against the next year. Free passes of
// a bracket that is not full go to the best seeds. The matches keep the order of the years, so later rounds stay close.
export function firstRound(players, size) {
  const slots = size / 2, bySeed = [...players].sort((a, b) => a.seed - b.seed), passes = Math.min(players.length, Math.max(0, size - players.length));
  const alone = players.length <= slots ? bySeed : bySeed.slice(0, passes), rest = bySeed.filter((p) => !alone.includes(p)), line = [];
  for (const year of [...new Set(rest.map((p) => p.year))].sort((a, b) => a - b)) {
    const list = rest.filter((p) => p.year === year);
    if (line.length % 2) line.push(...list.splice(Math.floor(list.length / 2), 1));
    while (list.length) { line.push(list.shift()); if (list.length) line.push(list.pop()); }
  }
  const units = alone.map((p) => [p]); for (let i = 0; i < line.length; i += 2) units.push([line[i], line[i + 1]]);
  units.sort((a, b) => a[0].year - b[0].year || a.at(-1).year - b.at(-1).year);
  const pairs = Array(slots).fill(null).map(() => [null, null]);
  units.forEach(([a, b], i) => { pairs[Math.floor((i * slots) / units.length)] = [a.id, b?.id || null]; });
  return seat(pairs);
}
// Winners of slots 1 and 2 meet in slot 1 of the next round, 3 and 4 in slot 2, and so on.
export function nextRound(matches) {
  const won = new Map(matches.map((m) => [m.slot, m.winner])), pairs = [];
  for (let s = 1; s <= Math.max(...won.keys()); s += 2) pairs.push([won.get(s) || null, won.get(s + 1) || null]);
  return seat(pairs);
}
// An empty side means the other one goes through; an empty match does not exist.
const seat = (pairs) => pairs.map(([a, b], i) => ({ slot: i + 1, p1: a || b, p2: a ? b : null })).filter((m) => m.p1);

/* ---------------- loading and derived state ---------------- */
// Every phone asks after every change, so nothing is read twice: one small query returns a stamp of the whole
// state, and the full rows are fetched only when the stamp is new. Answers of closed rounds never change.
// clock_timestamp() in these queries keeps a connection pooler from answering them out of its own cache.
const states = new Map();
async function stampOf(sql, eventId) {
  const [row] = await sql`SELECT md5(concat_ws('|',
    (SELECT c::text FROM public.live_cups c WHERE c.event_id = ${eventId}),
    (SELECT string_agg(p::text || coalesce(to_jsonb(g) ->> 'banned_at', ''), ',' ORDER BY p.id) FROM public.live_cup_players p LEFT JOIN public.live_event_guests g ON g.guest_id = p.guest_id WHERE p.event_id = ${eventId}),
    (SELECT string_agg(h.id::text || coalesce(h.closed_at::text, '') || coalesce(h.sets ->> 'run', ''), ',' ORDER BY h.id) FROM public.live_cup_heats h WHERE h.event_id = ${eventId}),
    (SELECT string_agg(m::text, ',' ORDER BY m.id) FROM public.live_cup_matches m WHERE m.event_id = ${eventId}))) AS stamp, clock_timestamp() AS at`;
  return row.stamp;
}
async function load(sql, eventId) {
  const stamp = await stampOf(sql, eventId);
  let state = states.get(eventId);
  if (state?.stamp !== stamp) {
    const [cup] = await sql`SELECT reg_open, drawn_at, settings, entry_open, join_code FROM public.live_cups WHERE event_id = ${eventId} AND clock_timestamp() IS NOT NULL`;
    const players = await sql`SELECT p.id::text AS id, p.guest_id::text AS guest_id, p.name, p.pot, p.code, p.registered_at, p.removed_at, p.entered_at, to_jsonb(g) ->> 'banned_at' AS banned_at
      FROM public.live_cup_players p LEFT JOIN public.live_event_guests g ON g.guest_id = p.guest_id WHERE p.event_id = ${eventId} AND clock_timestamp() IS NOT NULL ORDER BY p.registered_at, p.id`;
    const heats = await sql`SELECT id::text AS id, stage, pot, count, seconds, started_at, closed_at, sets -> 'run' AS run FROM public.live_cup_heats WHERE event_id = ${eventId} AND clock_timestamp() IS NOT NULL ORDER BY started_at`;
    const matches = await sql`SELECT id::text AS id, stage, slot, p1::text AS p1, p2::text AS p2, winner::text AS winner, decided FROM public.live_cup_matches WHERE event_id = ${eventId} AND clock_timestamp() IS NOT NULL ORDER BY slot`;
    const closed = heats.filter((h) => h.closed_at).map((h) => h.id);
    const raw = { exists: !!cup, cup: cup || { reg_open: false, entry_open: false, join_code: null, drawn_at: null, settings: {} }, players, heats, matches, attempts: await attemptsIn(sql, closed) };
    state = { stamp, raw, d: derive({ ...raw }), league: null };
    if (states.size > 20) states.clear();
    states.set(eventId, state);
  }
  state.d.state = state;
  return state.d;
}
const attemptsIn = async (sql, heats) => (heats.length ? sql`SELECT heat_id::text AS heat_id, player_id::text AS player_id, pos, score, ms, finished_at FROM public.live_cup_attempts WHERE heat_id = ANY(${heats}::uuid[]) AND clock_timestamp() IS NOT NULL` : []);

// The League: all closed rounds. Points first, then correct answers, then the time spent on the correct ones.
async function league(sql, eventId, d) {
  if (d.state.league) return d.state.league;
  const levels = Object.fromEntries(STAGES.map((s) => [s, d.settings[s].l]));
  const rows = await sql`WITH x AS (
      SELECT a.player_id, (${sql.json(levels)}::jsonb ->> h.stage)::int AS level, (e ->> 's') IS NOT NULL AS tried, (e ->> 'ok')::boolean AS ok, (e ->> 'ms')::int AS ms
      FROM public.live_cup_attempts a JOIN public.live_cup_heats h ON h.id = a.heat_id CROSS JOIN LATERAL jsonb_array_elements(a.answers) e
      WHERE h.event_id = ${eventId} AND h.closed_at IS NOT NULL)
    SELECT player_id::text AS id, level, (count(*) FILTER (WHERE tried))::int AS tried, (count(*) FILTER (WHERE ok))::int AS correct, coalesce(sum(ms) FILTER (WHERE ok), 0)::int AS ms FROM x GROUP BY player_id, level`;
  const by = new Map();
  for (const p of d.here) by.set(p.id, { id: p.id, name: p.name, pot: p.pot, points: 0, correct: 0, tried: 0, ms: 0, levels: Object.fromEntries(LEVELS.map((l) => [l, [0, 0]])) });
  for (const r of rows) {
    const p = by.get(r.id); if (!p) continue;
    p.points += r.correct * r.level; p.correct += r.correct; p.tried += r.tried; p.ms += r.ms; p.levels[r.level] = [r.correct, r.tried];
  }
  const list = [...by.values()].sort((a, b) => b.points - a.points || b.correct - a.correct || a.ms - b.ms || (a.name < b.name ? -1 : 1));
  return (d.state.league = list.map((p, i) => ({ rank: i + 1, ...p })));
}

const rankOf = (attempts, players) => {
  const at = new Map(attempts.map((a) => [a.player_id, a]));
  return players.filter((p) => at.has(p.id)).map((p) => ({ id: p.id, name: p.name, pot: p.pot, score: at.get(p.id).score, ms: at.get(p.id).ms })).sort(better);
};
// What is played together in a knockout round: two matches in the round of 32, then one match.
const unitOf = (stage, slot) => (stage === "r32" ? Math.ceil(slot / 2) : slot);
const unitsIn = (stage) => (stage === "r32" ? 8 : ROUNDS.includes(stage) ? Number(stage.slice(1)) / 2 : 1);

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
    return rankOf(d.attemptsOf(h), players);
  };
  d.open = d.heats.find((h) => !h.closed_at) || null;
  d.unit = (stage, unit) => d.matches.filter((m) => m.stage === stage && m.p2 && unitOf(stage, m.slot) === unit);
  const k = DIRECT[d.settings.size], ph = d.heat("p");
  // Everybody answers every pot's qualifying, so a pot without its own round is compared by all of them together.
  const played = d.heats.filter((h) => h.stage === "q" && h.closed_at), asked = played.reduce((n, h) => n + h.count, 0), all = new Map();
  for (const h of played) for (const a of d.attemptsOf(h)) { const x = all.get(a.player_id) || { score: 0, ms: 0 }; x.score += a.score; x.ms += a.ms; all.set(a.player_id, x); }
  const overall = (p) => { const x = all.get(p.id) || { score: 0, ms: 0 }, n = asked ? d.settings.q.n / asked : 0; return { id: p.id, name: p.name, pot: p.pot, score: x.score * n, ms: Math.round(x.ms * n), percent: asked ? (100 * x.score) / asked : 0 }; };
  // Once the play-off or the bracket exists, a latecomer cannot take a place any more.
  const inBracket = new Set(d.matches.flatMap((m) => [m.p1, m.p2]));
  const inTime = (p) => (ph ? ms(p.entered_at) <= ms(ph.started_at) : !d.matches.length || inBracket.has(p.id));
  d.pots = Array.from({ length: POT_COUNT }, (_, i) => i + 1).map((pot) => {
    const members = field.filter((p) => POT_OF[p.pot] === pot), h = d.heat("q", pot);
    // A pot with no more players than direct places does not play qualifying: all of them go through.
    const own = members.filter(inTime), through = !!d.cup.drawn_at && members.length > 0 && !h && own.length <= k;
    const rank = h?.closed_at ? d.ranking(h, members) : through ? own.map(overall).sort(better) : [];
    return { pot, members, heat: h, through, rank, direct: rank.slice(0, k) };
  });
  d.used = d.pots.filter((p) => p.members.length);
  d.qualified = d.used.length > 0 && d.used.every((p) => p.through || p.heat?.closed_at);
  d.direct = d.pots.flatMap((p) => p.direct);
  const directIds = new Set(d.direct.map((p) => p.id));
  d.seats = Math.max(0, d.settings.size - d.direct.length);
  d.playoffPlayers = d.qualified ? d.here.filter((p) => !directIds.has(p.id)) : [];
  d.playoffRank = ph?.closed_at ? d.ranking(ph, d.playoffPlayers) : [];
  d.playoffIn = d.playoffRank.slice(0, d.seats);
  d.round = ROUNDS.filter((r) => d.matches.some((m) => m.stage === r)).pop() || null;
  d.roundMatches = d.round ? d.matches.filter((m) => m.stage === d.round) : [];
  d.nextUnit = d.round ? Math.min(...d.roundMatches.filter((m) => m.p2 && !m.winner && !d.heat(d.round, unitOf(d.round, m.slot))).map((m) => unitOf(d.round, m.slot)), 99) : 99;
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
  return [1, 2, 3, 4, 5, 6, 7].filter((year) => d.pots[POT_OF[year] - 1].members.some((m) => m.pot === year)).map((year) => {
    const p = d.pots[POT_OF[year] - 1], best = p.rank.filter((r) => r.pot === year).slice(0, BEST), n = p.heat?.count || 1;
    const average = best.length ? Math.round(best.reduce((s, r) => s + (p.through ? r.percent : (100 * r.score) / n), 0) / best.length) : 0;
    const wins = d.matches.filter((m) => m.winner && m.p2 && d.byId.get(m.winner)?.pot === year).length;
    return { pot: year, players: p.members.filter((m) => m.pot === year).length, average, wins, points: average + wins * WIN_POINTS };
  }).sort((a, b) => b.points - a.points || b.average - a.average || a.pot - b.pot);
}

function matchView(d, m) {
  const h = d.heat(m.stage, unitOf(m.stage, m.slot)), res = h?.closed_at && h.run?.res?.[m.id];
  const side = (id, i) => { const p = d.byId.get(id); return id ? { id, name: p?.name || "Player", pot: p?.pot || 0, ...(res ? { score: res[i] } : {}) } : null; };
  return { id: m.id, stage: m.stage, slot: m.slot, unit: unitOf(m.stage, m.slot), a: side(m.p1, 0), b: side(m.p2, 1), winner: m.winner, decided: m.decided, extras: res?.[2] || 0 };
}

const heatView = (h) => h && { id: h.id, stage: h.stage, pot: h.pot, count: h.count, seconds: h.seconds, closed: !!h.closed_at };

function common(d) {
  return {
    exists: d.exists, stage: d.stage, reg_open: d.stage === "registration" && d.cup.reg_open, settings: d.settings, seats: d.seats, direct_per_pot: DIRECT[d.settings.size],
    total: d.active.length, arrived: d.here.length, entry_open: d.cup.entry_open, drawn: !!d.cup.drawn_at, round: d.round,
    matches: d.matches.map((m) => matchView(d, m)),
    champion: d.champion ? { name: d.champion.name, pot: d.champion.pot } : null,
    league_shown: !!(d.champion && d.cup.settings?.league_shown),
    years: yearCup(d), now: Date.now()
  };
}

/* ---------------- running a heat ---------------- */
// Everybody who entered may answer any round; these are the ones the round is decided between.
function racers(d, h) {
  if (h.stage === "q") return d.pots[h.pot - 1].members;
  if (h.stage === "p") return d.playoffPlayers;
  return d.unit(h.stage, h.pot).flatMap((m) => [m.p1, m.p2]).map((id) => d.byId.get(id)).filter(Boolean);
}
const shut = (h, now) => h.run.phase !== "q" || now > h.run.ends + GRACE_MS;
const finished = (h, now) => (shut(h, now) ? h.run.asked : h.run.asked - 1); // questions whose time is over

// The score of a match after `closed` questions, and its winner once there is one. Extra questions count only until
// the match is decided. The question still running adds to the live score but never decides.
export function tally(m, count, by, closed, running = false) {
  const A = by.get(m.p1) || [], B = by.get(m.p2) || [], at = (list, q) => list.find((x) => x.q === q);
  let a = 0, b = 0, winner = null, decided = null, extras = 0;
  const add = (q) => { const x = at(A, q), y = at(B, q), [i, j] = points(x, y); a += i; b += j; return [x?.ok && x, y?.ok && y]; };
  for (let q = 0; q < Math.min(count, closed); q++) add(q);
  if (closed >= count) {
    if (a !== b) { winner = a > b ? m.p1 : m.p2; decided = "score"; }
    else if (!A.length !== !B.length) { winner = A.length ? m.p1 : m.p2; decided = "walkover"; }
    else if (!A.length) decided = "absent";
    else for (let q = count; q < closed && !winner; q++) {
      const [x, y] = add(q); extras++;
      if (!x !== !y) { winner = x ? m.p1 : m.p2; decided = "extra"; }
      else if (x && extras >= SPEED_FROM && x.ms !== y.ms) { winner = x.ms < y.ms ? m.p1 : m.p2; decided = "speed"; }
    }
  }
  if (!decided && running) add(closed);
  return { a, b, winner, decided, extras };
}

async function bankCounts(sql, eventId) {
  const rows = await sql`SELECT stage, CASE WHEN jsonb_typeof(options) = 'array' THEN pot::text ELSE 'x' END AS pot, count(*)::int AS n FROM public.live_cup_questions WHERE event_id = ${eventId} GROUP BY 1, 2`; // x = the special ones
  const out = {};
  for (const r of rows) (out[r.stage] ||= {})[r.pot] = r.n;
  return out;
}
// Each question is used once in the whole Cup: everybody has seen it.
const fresh = (sql, eventId) => sql`NOT EXISTS (SELECT 1 FROM public.live_cup_heats h CROSS JOIN LATERAL jsonb_array_elements(h.sets -> '0') e WHERE h.event_id = ${eventId} AND (e ->> 'id' = q.id::text OR (jsonb_typeof(q.options) = 'array' AND lower(e ->> 'q') = lower(q.question) AND coalesce(e ->> 'img', '') = coalesce(q.image_url, ''))))`;
// The same question (or the same special one) somewhere in this Cup.
const repeated = async (sql, eventId, q) => (await sql`SELECT 1 FROM public.live_cup_questions WHERE event_id = ${eventId} AND lower(question) = lower(${q.question}) AND coalesce(image_url, '') = coalesce(${q.image_url}::text, '')
  AND (jsonb_typeof(options) = 'array' AND ${Array.isArray(q.options)} OR options = ${sql.json(q.options)}::jsonb) LIMIT 1`).length > 0;
const plain = (sql) => sql`jsonb_typeof(q.options) = 'array'`;
const plainPer = (cfg, stage) => (cfg.x && SPECIAL[stage] === "case" ? cfg.e : cfg.n - (cfg.x ? 1 : 0)); // ordinary questions of a match, without its special one
const asSet = (rows) => rows.map((r) => ({ id: r.id, q: r.question, o: r.options, c: r.correct, img: r.image_url || null }));
async function takeSet(sql, eventId, stage, pot, n) {
  const rows = await sql`SELECT q.id::text AS id, q.question, q.options, q.correct, q.image_url FROM public.live_cup_questions q WHERE q.event_id = ${eventId} AND q.stage = ${stage} AND q.pot = ${pot} AND ${plain(sql)} AND ${fresh(sql, eventId)} ORDER BY q.position, q.created_at LIMIT ${n}`;
  return rows.length === n ? asSet(rows) : null;
}
async function takeSpecial(sql, eventId, stage) {
  const [row] = await sql`SELECT q.id::text AS id, q.question, q.options FROM public.live_cup_questions q WHERE q.event_id = ${eventId} AND q.stage = ${stage} AND q.options ->> 'k' = ${SPECIAL[stage]} AND ${fresh(sql, eventId)} ORDER BY q.position, q.created_at LIMIT 1`;
  return row ? toSet(row, shuffled) : null;
}
const takeCase = async (sql, eventId) => toCase(await sql`SELECT q.id::text AS id, q.question, q.options, q.correct FROM public.live_cup_questions q WHERE q.event_id = ${eventId} AND q.stage = 'r2' AND q.options ->> 'k' = 'case' ORDER BY q.position, q.created_at LIMIT 12`);
// An extra question comes from the end of the round's own list, but never one that a later match still needs;
// then from what earlier rounds left over.
async function takeExtra(sql, d, eventId, h) {
  const left = new Set(d.roundMatches.filter((m) => m.p2 && !m.winner && !d.heat(h.stage, unitOf(h.stage, m.slot))).map((m) => unitOf(h.stage, m.slot))).size;
  const own = await sql`SELECT q.id::text AS id, q.question, q.options, q.correct, q.image_url FROM public.live_cup_questions q WHERE q.event_id = ${eventId} AND q.stage = ${h.stage} AND q.pot = 0 AND ${plain(sql)} AND ${fresh(sql, eventId)} ORDER BY q.position DESC, q.created_at DESC OFFSET 0 LIMIT ${left * plainPer(d.settings[h.stage], h.stage) + 1}`;
  if (own.length > left * plainPer(d.settings[h.stage], h.stage)) return asSet(own)[0];
  for (const stage of STAGES.slice(1, STAGES.indexOf(h.stage)).reverse()) {
    const [row] = await sql`SELECT q.id::text AS id, q.question, q.options, q.correct, q.image_url FROM public.live_cup_questions q WHERE q.event_id = ${eventId} AND q.stage = ${stage} AND q.pot = 0 AND ${plain(sql)} AND ${fresh(sql, eventId)} ORDER BY q.position DESC LIMIT 1`;
    if (row) return asSet([row])[0];
  }
  return null;
}

const stageName = (s) => ({ q: "Qualifying", p: "Play-off", r32: "Round of 32", r16: "Round of 16", r8: "Quarter-finals", r4: "Semi-finals", r2: "Final" })[s];

const readAnswers = async (sql, h, player) => (await sql`SELECT answers FROM public.live_cup_attempts WHERE heat_id = ${h.id} AND player_id = ${player.id} AND clock_timestamp() IS NOT NULL`)[0]?.answers || [];
// A heat's questions never change (extra ones are added at the end), so each list is read once.
const setCache = new Map();
async function setOf(sql, h) {
  const at = h.id + ":" + Math.max(h.count, h.run?.asked || 0);
  if (!setCache.has(at)) {
    const [row] = await sql`SELECT sets -> '0' AS set FROM public.live_cup_heats WHERE id = ${h.id} AND clock_timestamp() IS NOT NULL`;
    if (!row?.set) return [];
    if (setCache.size > 60) setCache.clear();
    setCache.set(at, row.set);
  }
  return setCache.get(at);
}

const entriesAt = (sql, h, i) => sql`SELECT a.player_id::text AS id, e FROM public.live_cup_attempts a CROSS JOIN LATERAL jsonb_array_elements(a.answers) e WHERE a.heat_id = ${h.id} AND (e ->> 'q')::int = ${i} AND clock_timestamp() IS NOT NULL`;

// What everybody may know about the running round. This same object goes out in the live message.
async function playView(sql, d, h) {
  const r = h.run, set = await setOf(sql, h), out = { heat: heatView(h), special: set.some((q) => q.m) ? "case" : set[h.count - 1]?.k || null, phase: r.phase, v: r.v, i: r.i, asked: r.asked, extra: Math.max(0, r.i - h.count + 1), opens: r.opens, ends: r.ends,
    who: h.stage === "q" ? { pot: h.pot } : h.stage === "p" ? { playoff: true } : { ids: racers(d, h).map((p) => p.id) } };
  if (r.phase === "q" || r.phase === "rev") {
    const q = set[r.i];
    if (q) out.question = { text: q.q, options: q.o, image: q.img, ...(q.k ? publicSpecial(q) : {}), ...(q.m ? { monitor: q.m, double: q.w === 2, first: !set[r.i - 1]?.m } : {}) };
    if (q && r.phase === "rev") out.key = q.k ? revealOf(q) : q.c;
    // A special answer is judged here only (the host may have accepted a spelling), so the phones are told who was right.
    if (q?.k && r.phase === "rev") out.right = (await entriesAt(sql, h, r.i)).filter((x) => x.e.ok).map((x) => x.id);
  }
  return out;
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
    // Latecomers may still join the play-off and the League: derive() gives them no direct place then.
    const other = mine();
    if (other && other.id !== player.id && other.entered_at) return fail("phone_busy", "This phone already plays for another competitor.");
    await sql.begin(async (tx) => {
      // The same phone may have registered a friend: it now belongs to whoever enters with it.
      if (other && other.id !== player.id) await tx`UPDATE public.live_cup_players SET guest_id = NULL WHERE id = ${other.id}`;
      await tx`UPDATE public.live_cup_players SET guest_id = ${guest.id}, entered_at = coalesce(entered_at, now()), code_fails = 0 WHERE id = ${player.id}`;
    });
  } else if (method === "POST" && action === "cup_answer") {
    const player = mine(), h = d.open, i = Number(body.i);
    if (!player?.entered_at || !h || h.id !== String(body.heat || "")) return fail("closed", "This round has finished.");
    const { phase, i: at, opens, ends } = h.run;
    if (phase !== "q" || i !== at || now > ends + GRACE_MS) return fail("late", "Time is over for this question.");
    if (now < opens) return fail("early", "The question is not open yet.");
    const q = (await setOf(sql, h))[i], s = Number(body.selected), time = Math.min(ends - opens, now - opens), special = q?.k ? grade(q, body.selected, time) : null;
    if (q?.k ? !special : body.selected === null || !Number.isInteger(s) || !q?.o[s]) return fail("choose", q?.k ? "Write your answer first." : "Choose an answer.", 400);
    const ok = special ? special.ok : s === q.c, entry = [special ? { q: i, ...special, ms: time, k: q.k } : { q: i, s, ok, ms: time, ...(q.w ? { w: q.w } : {}) }];
    // One row per player; the same question is never added twice, and only while it is the open one.
    const [saved] = await sql`INSERT INTO public.live_cup_attempts AS a (heat_id, player_id, plan, pos, answers, score, ms)
      SELECT ${h.id}, ${player.id}, '[]'::jsonb, 1, ${sql.json(entry)}::jsonb, ${ok ? 1 : 0}, ${ok ? time : 0} FROM public.live_cup_heats x WHERE x.id = ${h.id} AND x.closed_at IS NULL AND (x.sets -> 'run' ->> 'i')::int = ${i} AND x.sets -> 'run' ->> 'phase' = 'q'
      ON CONFLICT (heat_id, player_id) DO UPDATE SET answers = a.answers || excluded.answers, score = a.score + excluded.score, ms = a.ms + excluded.ms, pos = a.pos + 1
        WHERE NOT a.answers @> ${sql.json([{ q: i }])}::jsonb RETURNING answers`;
    const mineNow = (saved?.answers || (await readAnswers(sql, h, player))).find((x) => x.q === i);
    if (!mineNow) return fail("late", "Time is over for this question.");
    return reply({ ok: true, saved: { heat: h.id, i, s: mineNow.s, ms: mineNow.ms }, now: Date.now() }, 200, origin);
  } else if (method === "POST") return fail("unsupported_action", "Unknown action.", 400);

  if (method === "POST") d = await load(sql, event.id);
  const player = mine(), out = common(d);
  out.pots = d.pots.map((p) => ({ pot: p.pot, players: p.members.length, through: p.through, closed: !!p.heat?.closed_at }));
  out.me = null; out.play = null; out.review = null;
  if (player) {
    const pot = d.pots[POT_OF[player.pot] - 1], place = pot.through ? 0 : pot.rank.findIndex((r) => r.id === player.id) + 1;
    const playoffPlace = d.playoffRank.findIndex((r) => r.id === player.id) + 1;
    out.me = {
      id: player.id, name: player.name, pot: player.pot, code: player.code, entered: !!player.entered_at, place: place || null, played: place > 0,
      direct: pot.direct.some((r) => r.id === player.id), through: pot.through, playoff: d.playoffPlayers.some((p) => p.id === player.id) && d.seats > 0,
      playoff_place: playoffPlace || null, playoff_in: d.playoffIn.some((r) => r.id === player.id)
    };
    out.pot_rank = (pot.through ? [] : pot.rank).slice(0, 10).map(({ id, name, pot: year, score, ms: t }) => ({ id, name, pot: year, score, ms: t }));
    out.pot_count = pot.heat?.count || 0;
    const h = player.entered_at && d.open;
    if (h) out.play = { ...(await playView(sql, d, h)), mine: Object.fromEntries((await readAnswers(sql, h, player)).map((x) => [x.q, x.s])) };
    // Their latest finished round, with the right answers.
    const last = !h && [...d.heats].reverse().find((x) => x.closed_at && d.attemptsOf(x).some((a) => a.player_id === player.id));
    if (last) {
      const own = new Map((await readAnswers(sql, last, player)).map((x) => [x.q, x])), items = (await setOf(sql, last)).slice(0, last.run?.asked || last.count);
      out.review = { stage: last.stage, score: [...own.values()].filter((x) => x.ok).length, count: items.length,
        items: items.map((q, i) => { const x = own.get(i); return { text: q.q, image: q.img, yours: x ? sayOf(q, x.s) : null, right: rightOf(q), ok: !!x?.ok }; }) };
    }
  }
  if (out.league_shown) { const all = await league(sql, event.id, d); out.league = { players: all.length, top: all.slice(0, 10).map(({ id, rank, name, pot, points, correct, tried }) => ({ id, rank, name, pot, points, correct, tried })), me: (player && all.find((r) => r.id === player.id)) || null }; }
  return reply({ ok: true, cup: out, now: Date.now() }, 200, origin);
}

/* ---------------- host ---------------- */
// The running round as the big screen shows it. The key travels only for the review.
async function showView(sql, d, eventId) {
  const h = d.open; if (!h) return null;
  const now = Date.now(), r = h.run, out = await playView(sql, d, h), closed = finished(h, now), over = shut(h, now), ko = ROUNDS.includes(h.stage);
  const race = racers(d, h), ids = race.map((p) => p.id);
  const [live] = await sql`SELECT clock_timestamp() AS at,
      (SELECT jsonb_object_agg(k, n) FROM (SELECT e ->> 's' AS k, count(*)::int AS n FROM public.live_cup_attempts a CROSS JOIN LATERAL jsonb_array_elements(a.answers) e WHERE a.heat_id = ${h.id} AND (e ->> 'q')::int = ${r.i} GROUP BY 1) x) AS counts,
      (SELECT count(*)::int FROM public.live_cup_attempts a WHERE a.heat_id = ${h.id} AND a.player_id = ANY(${ids}::uuid[]) AND a.answers @> ${sql.json([{ q: r.i }])}::jsonb) AS racers,
      (SELECT jsonb_object_agg(a.player_id::text, a.answers) FROM public.live_cup_attempts a WHERE a.heat_id = ${h.id} AND a.player_id = ANY(${ko ? ids : []}::uuid[])) AS answers`;
  const counts = (out.question?.options || []).map((_, i) => live.counts?.[i] || 0);
  Object.assign(out, { over, players: race.map((p) => ({ id: p.id, name: p.name, pot: p.pot })), everyone: d.here.length, answered: Object.values(live.counts || {}).reduce((a, b) => a + b, 0), racers_answered: live.racers, counts: over ? counts : null, grace: GRACE_MS });
  // After the time of a special question: the right answer, what the two players wrote, and what else the hall wrote.
  if (out.question?.kind && over) {
    const all = await entriesAt(sql, h, r.i), q = (await setOf(sql, h))[r.i], mine = new Set(ids), rest = new Map();
    for (const { id, e } of all) if (!mine.has(id) && q.k === "who" && (!e.ok || e.m)) { const k = keyOfText(e.s), x = rest.get(k) || { text: e.s, n: 0, ok: e.ok }; x.n++; rest.set(k, x); }
    out.reveal = { key: revealOf(q), right: all.filter((x) => x.e.ok).length, said: Object.fromEntries(all.filter((x) => mine.has(x.id)).map(({ id, e }) => [id, { text: sayOf(q, e.s), s: e.s, ok: e.ok, ms: e.ms, d: e.d, p: e.p, m: !!e.m }])), others: [...rest.values()].sort((a, b) => b.n - a.n).slice(0, 14) };
  }
  // The final: once the time is over, the right decision and what happened to the patient.
  if (out.question?.monitor && over) { const q = (await setOf(sql, h))[r.i]; out.next = { key: q.c, then: q.t, monitor: q.am || q.m }; }
  if (ko) {
    const by = new Map(Object.entries(live.answers || {})), seed = seeds(d);
    out.matches = d.unit(h.stage, h.pot).map((m) => {
      const t = tally(m, h.count, by, closed, !over), v = matchView(d, m), sent = (id) => r.phase === "q" && (by.get(id) || []).some((x) => x.q === r.i);
      if (closed >= h.count && t.decided === "absent") { t.winner = first(seed, m); t.decided = "seed"; }
      return { ...v, a: { ...v.a, score: t.a, sent: sent(m.p1) }, b: { ...v.b, score: t.b, sent: sent(m.p2) }, winner: t.winner, decided: t.decided, extras: t.extras };
    });
    out.drawn = closed >= h.count ? out.matches.filter((m) => !m.winner).length : 0;
    if (out.drawn && over && r.phase === "q") { out.next_extra = r.asked - h.count + 1; out.spare = !!(await takeExtra(sql, d, eventId, h)); }
    if (r.phase === "rank") for (const m of out.matches) if (!m.winner) { m.winner = first(seed, m.a.id, m.b.id); m.decided = "seed"; }
  } else if (r.phase === "rank") out.rank = rankOf(await attemptsIn(sql, [h.id]), race);
  return out;
}
const first = (seed, m, other) => { const [a, b] = other ? [m, other] : [m.p1, m.p2]; return (seed.get(a) ?? 9999) <= (seed.get(b) ?? 9999) ? a : b; };

function adminView(d, bank, on) {
  const directIds = new Set(d.direct.map((p) => p.id)), inIds = new Set(d.playoffIn.map((p) => p.id));
  return {
    ...common(d), bank, on, registration_open: d.cup.reg_open, join_code: d.cup.join_code,
    pots: d.pots.map((p) => ({ pot: p.pot, players: p.members.length, names: p.members.map((m) => m.name), years: p.members.map((m) => m.pot), arrived: p.members.filter((m) => m.entered_at).length, here: p.members.map((m) => !!m.entered_at), heat: heatView(p.heat), through: p.through,
      rank: (p.through ? [] : p.rank).map((r) => ({ ...r, direct: directIds.has(r.id) })) })),
    players: d.active.map((p) => ({ id: p.id, name: p.name, pot: p.pot, code: p.code, registered_at: ms(p.registered_at), entered_at: ms(p.entered_at) })),
    qualified: d.qualified,
    playoff: { heat: heatView(d.heat("p")), players: d.playoffPlayers.length, rank: d.playoffRank.map((r) => ({ ...r, direct: inIds.has(r.id) })) },
    next_unit: d.nextUnit < 99 ? d.nextUnit : null, round_heats: d.round ? d.heats.filter((h) => h.stage === d.round).map(heatView) : [],
    round_done: !!d.round && d.roundMatches.every((m) => m.winner),
    units: Object.fromEntries(ROUNDS.map((s) => [s, unitsIn(s)]))
  };
}

async function notify(env, eventId, play = null) {
  if (!env.HALL_LIVE) return;
  try {
    const stub = env.HALL_LIVE.get(env.HALL_LIVE.idFromName("event-" + eventId));
    await stub.fetch("https://hall-live/broadcast", { method: "POST", body: JSON.stringify({ kind: "cup", play }) });
  } catch (error) { console.error("cup broadcast failed", error?.message); }
}

async function closeHeat(sql, d, h) {
  await sql.begin(async (tx) => {
    const res = {}, won = [];
    if (ROUNDS.includes(h.stage)) {
      const seed = seeds(d), by = new Map((await tx`SELECT player_id::text AS id, answers FROM public.live_cup_attempts WHERE heat_id = ${h.id}`).map((a) => [a.id, a.answers]));
      for (const m of d.unit(h.stage, h.pot)) {
        const t = tally(m, h.count, by, h.run.asked);
        res[m.id] = [t.a, t.b, t.extras];
        won.push([m.id, t.winner || first(seed, m), t.winner ? t.decided : "seed"]);
      }
    }
    const rows = await tx`UPDATE public.live_cup_heats SET closed_at = now(), sets = jsonb_set(sets, '{run}', ${tx.json({ ...h.run, v: h.run.v + 1, phase: "done", res })}::jsonb) WHERE id = ${h.id} AND closed_at IS NULL RETURNING id`;
    if (!rows.length) return; // closed at the same moment from another host screen
    await tx`UPDATE public.live_cup_attempts SET finished_at = now() WHERE heat_id = ${h.id} AND finished_at IS NULL`;
    for (const [id, winner, decided] of won) await tx`UPDATE public.live_cup_matches SET winner = ${winner}, decided = ${decided} WHERE id = ${id} AND winner IS NULL`;
  });
}

// One step of the show. `v` is the step the host's screen was showing, so a double click never skips a question.
async function step(sql, d, eventId, h, what, force) {
  const r = h.run, now = Date.now(), over = shut(h, now), ko = ROUNDS.includes(h.stage), last = r.asked >= h.count, no = (code, message) => ({ code, message });
  const set = await setOf(sql, h), open = (i) => { const sp = set[i]?.k, opens = now + (sp || (set[i]?.m && (!set[i - 1]?.m || set[i].w)) ? RULES_MS : LEAD_MS); return { phase: "q", i, asked: i + 1, opens, ends: opens + (sp ? secondsOf(set[i]) : h.seconds) * 1000 }; };
  let to = null, extra = null;
  if (r.phase === "q" && !over && what !== "stop") return no("still_open", "This question is still open.");
  const drawn = async () => {
    const by = new Map((await sql`SELECT player_id::text AS id, answers FROM public.live_cup_attempts WHERE heat_id = ${h.id} AND clock_timestamp() IS NOT NULL`).map((a) => [a.id, a.answers]));
    return d.unit(h.stage, h.pot).some((m) => !tally(m, h.count, by, r.asked).decided);
  };
  if (what === "stop") { if (r.phase !== "q" || over) return null; to = { ends: Math.min(r.ends, Math.max(now, r.opens)) }; }
  else if (what === "next") {
    if (r.phase === "ready") to = open(0);
    else if (r.phase === "q" && !last) to = open(r.asked);
    else if (r.phase === "rev" && r.i + 1 < r.asked) to = { i: r.i + 1 };
    else return no("last", "That was the last question.");
  } else if (what === "back") { if (r.phase !== "rev" || !r.i) return null; to = { i: r.i - 1 }; }
  else if (!last) return no("not_yet", "Play all the questions first.");
  else if (what === "extra") {
    if (!ko || r.phase !== "q" || !(await drawn())) return no("no_draw", "No match is level.");
    extra = await takeExtra(sql, d, eventId, h);
    if (!extra) return no("no_spare", "There is no spare question left for this round. Add one in the Questions tab.");
    to = open(r.asked);
  } else if (what === "review" || what === "rank") {
    if (ko && !force && (await drawn())) return no("draw", "A match is still level: play an extra question.");
    to = what === "review" ? { phase: "rev", i: 0 } : { phase: "rank" };
  } else return no("unsupported_action", "Unknown step.");
  const run = { ...r, ...to, v: r.v + 1 };
  await sql`UPDATE public.live_cup_heats SET sets = jsonb_set(jsonb_set(sets, '{0}', (sets -> '0') || ${sql.json(extra ? [extra] : [])}::jsonb), '{run}', ${sql.json(run)}::jsonb) WHERE id = ${h.id} AND closed_at IS NULL AND (sets -> 'run' ->> 'v')::int = ${r.v}`;
  return null;
}

// The host accepts a typed answer that was refused, or takes that back. Everybody who wrote the same is treated the
// same. Only before the match goes on, so a decided match never changes.
async function mark(sql, h, body) {
  const r = h.run, q = (await setOf(sql, h))[r.i], ok = !!body.ok, text = keyOfText(body.text);
  if (q?.k !== "who" || Number(body.i) !== r.i || r.phase !== "q" || !shut(h, Date.now()) || r.asked !== h.count) return "This can be changed only right after the question, before the match goes on.";
  const ids = (await entriesAt(sql, h, r.i)).filter(({ e }) => keyOfText(e.s) === text && e.ok !== ok && (ok || e.m)).map((x) => x.id);
  if (!ids.length) return null;
  await sql.begin(async (tx) => {
    const rows = await tx`UPDATE public.live_cup_heats SET sets = jsonb_set(sets, '{run}', ${tx.json({ ...r, v: r.v + 1 })}::jsonb) WHERE id = ${h.id} AND closed_at IS NULL AND (sets -> 'run' ->> 'v')::int = ${r.v} RETURNING id`;
    if (rows.length) await tx`UPDATE public.live_cup_attempts a SET answers = x.list, score = x.score, ms = x.ms FROM (
        SELECT b.player_id, jsonb_agg(n.e ORDER BY n.o) AS list, (count(*) FILTER (WHERE (n.e ->> 'ok')::boolean))::int AS score, coalesce(sum((n.e ->> 'ms')::int) FILTER (WHERE (n.e ->> 'ok')::boolean), 0)::int AS ms
        FROM public.live_cup_attempts b CROSS JOIN LATERAL (SELECT CASE WHEN (t.e ->> 'q')::int = ${r.i} THEN t.e || ${tx.json({ ok, m: ok })}::jsonb ELSE t.e END AS e, t.o FROM jsonb_array_elements(b.answers) WITH ORDINALITY t(e, o)) n
        WHERE b.heat_id = ${h.id} AND b.player_id = ANY(${ids}::uuid[]) GROUP BY b.player_id) x WHERE a.heat_id = ${h.id} AND a.player_id = x.player_id`;
  });
  return null;
}

function readQuestion(raw) {
  if (raw?.kind) return readSpecial(raw);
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
  if (method === "GET" && url.searchParams.get("cup") === "league") return reply({ league: await league(sql, event.id, d) }, 200, origin);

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
      await sql`INSERT INTO public.live_cups (event_id, reg_open, settings) VALUES (${event.id}, false, ${sql.json({ ...settingsOf(body.settings), ...(d.cup.settings?.league_shown ? { league_shown: true } : {}) })}) ON CONFLICT (event_id) DO UPDATE SET settings = excluded.settings, updated_at = now()`;
    } else if (action === "cup_league") {
      // The League stays secret until the Cup has its champion.
      if (!d.champion) return fail("not_yet", "The League is revealed after the final.");
      await sql`UPDATE public.live_cups SET settings = settings || ${sql.json({ league_shown: !!body.show })}, updated_at = now() WHERE event_id = ${event.id}`;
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
        if (pot !== p.pot && (d.heat("q", POT_OF[p.pot]) || d.heat("q", POT_OF[pot]) || d.heat("p") || d.matches.length)) return fail("running", "The year cannot change after one of the two pots or the play-off has started.");
        try { await sql`UPDATE public.live_cup_players SET name = ${name}, name_key = ${nameKey(name)}, pot = ${pot} WHERE id = ${p.id}`; }
        catch (error) { if (error?.code === "23505") return fail("name_taken", "Another player already has this name."); throw error; }
      }
    } else if (action === "cup_save_question") {
      const q = readQuestion(body), stage = String(body.stage || ""), pot = Number(body.pot || 0);
      if (q.error) return fail("invalid_question", q.error, 400);
      if (!STAGES.includes(stage) || !Number.isInteger(pot) || (stage === "q" ? pot < 1 || pot > POT_COUNT : pot !== 0) || (body.kind && (pot || SPECIAL[stage] !== body.kind))) return fail("invalid_stage", "Choose the round.", 400);
      if (body.id) {
        if (!UUID_RE.test(String(body.id))) return fail("invalid_question", "This question no longer exists.", 404);
        const rows = await sql`UPDATE public.live_cup_questions SET question = ${q.question}, options = ${sql.json(q.options)}, correct = ${q.correct}, image_url = ${q.image_url} WHERE id = ${body.id} AND event_id = ${event.id} RETURNING id`;
        if (!rows.length) return fail("invalid_question", "This question no longer exists.", 404);
      } else if (await repeated(sql, event.id, q)) return fail("repeated", "This question is already in the Cup.");
      else await sql`INSERT INTO public.live_cup_questions (event_id, stage, pot, position, question, options, correct, image_url)
        SELECT ${event.id}, ${stage}, ${pot}, coalesce(max(position), 0) + 1, ${q.question}, ${sql.json(q.options)}, ${q.correct}, ${q.image_url} FROM public.live_cup_questions WHERE event_id = ${event.id} AND stage = ${stage} AND pot = ${pot}`;
    } else if (action === "cup_add_questions") {
      // A pasted list: all of it is saved, or nothing. A question the Cup already has, in any round, is left out.
      const stage = String(body.stage || ""), pot = Number(body.pot || 0), list = Array.isArray(body.questions) ? body.questions.slice(0, 60) : [];
      if (!STAGES.includes(stage) || !Number.isInteger(pot) || (stage === "q" ? pot < 1 || pot > POT_COUNT : pot !== 0) || list.some((q) => q?.kind && (pot || SPECIAL[stage] !== q.kind))) return fail("invalid_stage", "Choose the round.", 400);
      const ready = list.map(readQuestion), bad = ready.findIndex((q) => q.error);
      if (!list.length) return fail("no_questions", "No questions were found.", 400);
      if (bad >= 0) return fail("invalid_question", `Question ${bad + 1}: ${ready[bad].error}`, 400);
      await sql.begin(async (tx) => {
        const [{ at }] = await tx`SELECT coalesce(max(position), 0)::int AS at FROM public.live_cup_questions WHERE event_id = ${event.id} AND stage = ${stage} AND pot = ${pot}`;
        for (const [i, q] of ready.entries()) if (!await repeated(tx, event.id, q)) await tx`INSERT INTO public.live_cup_questions (event_id, stage, pot, position, question, options, correct, image_url) VALUES (${event.id}, ${stage}, ${pot}, ${at + i + 1}, ${q.question}, ${tx.json(q.options)}, ${q.correct}, ${q.image_url})`;
      });
    } else if (action === "cup_delete_question") {
      if (!UUID_RE.test(String(body.id || ""))) return fail("invalid_question", "This question no longer exists.", 404);
      await sql`DELETE FROM public.live_cup_questions WHERE id = ${body.id} AND event_id = ${event.id}`;
    } else if (action === "cup_start_heat") {
      const stage = String(body.stage || ""), cfg = d.settings[stage];
      if (!STAGES.includes(stage)) return fail("invalid_stage", "Choose a stage.", 400);
      if (!d.cup.drawn_at) return fail("not_drawn", "Make the draw first.");
      // Everybody answers every round, so only one can be on.
      if (d.heats.some((h) => !h.closed_at)) return fail("running", "Show the results of the current round first.");
      let unit = 0, pots = [0];
      if (stage === "q") {
        const wanted = Array.isArray(body.pots) ? body.pots.map(Number) : [], pot = d.used.find((p) => wanted.includes(p.pot) && !p.heat && !p.through);
        if (!pot) return fail("no_pot", "This pot has already played, goes straight through, or has no players.");
        unit = pot.pot; pots = [unit];
      } else if (stage === "p") {
        if (!d.qualified) return fail("not_yet", "Finish qualifying in every pot first.");
        if (d.heat("p") || d.matches.length) return fail("done", "The play-off has already been played.");
        if (!d.seats || !d.playoffPlayers.length) return fail("not_needed", "There are no seats or players for a play-off.");
      } else {
        if (stage !== d.round) return fail("not_drawn", "Draw this round first.");
        unit = Number(body.unit) || d.nextUnit;
        if (!d.unit(stage, unit).some((m) => !m.winner) || d.heat(stage, unit)) return fail("done", "This match has already been played.");
      }
      let set = null; const n = plainPer(cfg, stage), story = cfg.x && SPECIAL[stage] === "case" ? await takeCase(sql, event.id) : null, special = cfg.x && !story ? await takeSpecial(sql, event.id, stage) : null;
      if (story && story.length < 3) return fail("few_questions", "The final follows one patient: add at least 3 decisions of “Save the patient” in the Questions tab, or switch it off in Settings.");
      if (cfg.x && !story && !special) return fail("few_questions", `${stageName(stage)}: every match needs its own ${{ who: "“Who am I?”", order: "“Arrange”", near: "“Closest number”" }[SPECIAL[stage]]} question. Add one in the Questions tab, or switch it off in Settings.`);
      for (const pot of pots) set ||= await takeSet(sql, event.id, stage, pot, n);
      if (set && story) set = [...set, ...story];
      if (set && special) set = [...set, special];
      if (!set) return fail("few_questions", `${stageName(stage)}${stage === "q" ? " · " + POT_NAMES[unit] : ""} needs ${n} new questions${ROUNDS.includes(stage) ? " for every match" : ""}. Add them in the Questions tab, or ask fewer in Settings.`);
      const run = { v: 1, phase: "ready", i: 0, asked: 0, opens: 0, ends: 0 };
      await sql`INSERT INTO public.live_cup_heats (event_id, stage, pot, count, seconds, sets, closes_at) VALUES (${event.id}, ${stage}, ${unit}, ${set.length}, ${cfg.s}, ${sql.json({ 0: set, run })}, now() + interval '1 day') ON CONFLICT DO NOTHING`;
    } else if (action === "cup_step") {
      const h = d.open;
      if (!h || h.id !== String(body.heat || "")) return fail("closed", "This round is already closed.");
      if (Number(body.v) === h.run.v) { const no = await step(sql, d, event.id, h, String(body.to || ""), !!body.force); if (no) return fail(no.code, no.message); }
    } else if (action === "cup_mark") {
      const h = d.open;
      if (!h || h.id !== String(body.heat || "")) return fail("closed", "This round is already closed.");
      const no = await mark(sql, h, body); if (no) return fail("not_now", no);
    } else if (action === "cup_close_heat") {
      const h = d.open;
      if (!h) return fail("closed", "This round is already closed.");
      if (h.run.phase !== "rank") return fail("not_yet", "Show the result first.");
      await closeHeat(sql, d, h);
    } else if (action === "cup_draw_round") {
      let stage, list;
      if (!d.round) {
        if (!d.qualified) return fail("not_yet", "Finish qualifying in every pot first.");
        const ph = d.heat("p");
        if (ph && !ph.closed_at) return fail("not_yet", "Close the play-off first.");
        if (!ph && d.seats && d.playoffPlayers.length && !body.skip_playoff) return fail("playoff_first", "Play the play-off first.");
        if (d.direct.length + d.playoffIn.length < 2) return fail("few", "At least 2 qualified players are needed.");
        stage = "r" + d.settings.size;
        const seed = seeds(d); list = firstRound([...d.direct, ...d.playoffIn].map((p) => ({ id: p.id, year: p.pot, seed: seed.get(p.id) })), d.settings.size);
      } else {
        if (d.round === "r2") return fail("done", "The final is the last match.");
        if (!d.roundMatches.every((m) => m.winner)) return fail("not_yet", "Finish this round first.");
        stage = ROUNDS[ROUNDS.indexOf(d.round) + 1]; list = nextRound(d.roundMatches);
      }
      await sql.begin(async (tx) => {
        for (const m of list) await tx`INSERT INTO public.live_cup_matches (event_id, stage, slot, p1, p2, winner, decided) VALUES (${event.id}, ${stage}, ${m.slot}, ${m.p1}, ${m.p2}, ${m.p2 ? null : m.p1}, ${m.p2 ? null : "bye"})`;
      });
    } else if (action === "cup_set_winner") {
      // The host decides a match, e.g. after a phone failure. Only in the current round, once it was played.
      const m = d.roundMatches.find((x) => x.id === String(body.match_id || ""));
      if (!m || !m.p2 || ![m.p1, m.p2].includes(String(body.winner || ""))) return fail("no_match", "This match cannot be changed.", 404);
      if (!d.heat(d.round, unitOf(d.round, m.slot))?.closed_at) return fail("not_yet", "Close the round first.");
      await sql`UPDATE public.live_cup_matches SET winner = ${body.winner}, decided = 'host' WHERE id = ${m.id}`;
    } else if (action === "cup_replay") {
      // Plays a round of the current stage again (e.g. the internet failed). Only its answers are deleted.
      const h = d.heats.find((x) => x.id === String(body.heat || ""));
      if (!h) return fail("no_heat", "This round no longer exists.", 404);
      const later = h.stage === "q" ? d.heat("p") || d.matches.length : h.stage === "p" ? d.matches.length : h.stage !== d.round;
      if (later) return fail("later", "The next stage has already been drawn, so this one cannot be replayed.");
      await sql.begin(async (tx) => {
        await tx`DELETE FROM public.live_cup_heats WHERE id = ${h.id}`;
        if (ROUNDS.includes(h.stage)) await tx`UPDATE public.live_cup_matches SET winner = NULL, decided = NULL WHERE event_id = ${event.id} AND id = ANY(${d.unit(h.stage, h.pot).map((m) => m.id)}::uuid[])`;
      });
    } else if (action === "cup_reset") {
      // Back to registration: results and draws are deleted; the players, their codes and the questions stay.
      if (String(body.confirm || "").trim().toUpperCase() !== "RESET") return fail("confirm", "Type RESET to confirm.", 400);
      await sql.begin(async (tx) => {
        await tx`DELETE FROM public.live_cup_matches WHERE event_id = ${event.id}`;
        await tx`DELETE FROM public.live_cup_heats WHERE event_id = ${event.id}`;
        await tx`UPDATE public.live_cups SET drawn_at = NULL, reg_open = true, entry_open = false, settings = settings - 'league_shown', updated_at = now() WHERE event_id = ${event.id}`;
        await tx`UPDATE public.live_cup_players SET entered_at = NULL WHERE event_id = ${event.id}`;
      });
    } else return fail("unsupported_action", "Unknown action.", 400);
    d = await load(sql, event.id);
    if (!/question/.test(action)) await notify(env, event.id, d.open ? await playView(sql, d, d.open) : null);
  }
  return reply({ ok: true, cup: adminView(d, await bankCounts(sql, event.id), await showView(sql, d, event.id)), now: Date.now() }, 200, origin);
}
