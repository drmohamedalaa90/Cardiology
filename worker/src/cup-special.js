// The special question that closes the obligatory questions of a knockout match:
//   round of 16  who   - clues from hard to easy, the answer is typed; full name or a standard abbreviation
//   round of 8   order - put the steps in the right order; all of them must be right
//   round of 4   near  - the number closest to the right one; exactly right counts double
//   final        case  - all its questions follow one patient, with a monitor; the last decision counts double
// Who am I: 4 points while only the first of four clues is shown, one less with every new clue; both players can score.
// Arrange and closest number: one point for one player; when both are right, the faster one gets it.
// It is kept in live_cup_questions with an object in `options` instead of the list of choices.
export const SPECIAL = { r16: "who", r8: "order", r4: "near", r2: "case" };
const CLUE_MS = 6000, LAST_MS = 12000; // the last clue stays longer: it is still being typed
const LIMIT = { order: 45, near: 30 };
export const secondsOf = (q) => (q.k === "who" ? ((q.o.length - 1) * CLUE_MS + LAST_MS) / 1000 : LIMIT[q.k]);

/* ---------- typed answers ---------- */
const ROMAN = { i: "1", ii: "2", iii: "3", iv: "4" };
// "Mobitz Type-II" -> ["mobitz", "type", "2"]
const wordsOf = (v) => String(v ?? "").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/β/g, "beta ").replace(/(?<=(?:^|[^\p{L}])\p{L})\.(?=\p{L}(?:[^\p{L}]|$))/gu, "").replace(/(\p{L})(\d)/gu, "$1 $2").replace(/(\d)(\p{L})/gu, "$1 $2").replace(/[^\p{L}\d]+/gu, " ").trim().split(" ").filter(Boolean).map((w) => ROMAN[w] || w);
export const keyOfText = (v) => wordsOf(v).join("");
const numbers = (v) => wordsOf(v).filter((w) => /^\d+$/.test(w)).join();
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
// A small spelling mistake in a long word is accepted. A short abbreviation must be exact (STEMI is not NSTEMI), and
// so must a number (Mobitz I is not Mobitz II).
export function accepted(answers, text) {
  const t = keyOfText(text); if (!t) return false;
  return answers.some((a) => { const k = keyOfText(a), slack = k.length >= 10 ? 2 : k.length >= 8 ? 1 : 0; return k === t || (slack > 0 && Math.abs(k.length - t.length) <= slack && numbers(a) === numbers(text) && distance(k, t) <= slack); });
}

/* ---------- one question ---------- */
const tidy = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const lines = (v, max) => (Array.isArray(v) ? v : []).map((x) => tidy(x, max)).filter(Boolean);
// The patient's monitor, written as "rhythm | heart rate | blood pressure | oxygen"; a dash = nothing measured.
export const RHYTHMS = ["sinus", "tall t", "st elevation", "af", "vt", "vf", "block", "flat"];
function readMonitor(v) {
  const [rh = "", hr = "", bp = "", sp = ""] = String(v ?? "").split("|").map((x) => tidy(x, 20)), n = (x) => (/^\d{1,3}$/.test(x) ? Number(x) : 0);
  return RHYTHMS.includes(rh.toLowerCase()) ? { rh: rh.toLowerCase(), hr: n(hr), bp: /\d/.test(bp) ? bp : "", sp: n(sp) } : null;
}
// What the host wrote -> { question, options } as it is kept, or { error }.
export function readSpecial(raw) {
  const question = tidy(raw.question, 600), of = (options) => ({ question: question || "Who am I?", options: { k: raw.kind, ...options }, correct: 0, image_url: null });
  if (raw.kind === "who") {
    const clues = lines(raw.clues, 200), answers = lines(raw.answers, 80).filter(keyOfText);
    return clues.length < 2 || clues.length > 5 ? { error: "Write 2 to 5 clues." } : !answers.length || answers.length > 30 ? { error: "Write 1 to 30 accepted answers." } : of({ clues, answers });
  }
  if (!question) return { error: "Write the question." };
  if (raw.kind === "order") {
    const steps = lines(raw.steps, 120);
    return steps.length < 3 || steps.length > 6 || new Set(steps).size !== steps.length ? { error: "Write 3 to 6 different steps, in the right order." } : of({ steps });
  }
  if (raw.kind === "case") {
    const written = lines(raw.choices, 200), right = written.findIndex((x) => /[✓*]$/.test(x)), choices = written.map((x) => x.replace(/\s*[✓*]$/, "")), m = readMonitor(raw.monitor), am = tidy(raw.after, 80) ? readMonitor(raw.after) : null;
    if (choices.length < 2 || choices.length > 6) return { error: "Write 2 to 6 choices." };
    if (right < 0 || written.filter((x) => /[✓*]$/.test(x)).length > 1) return { error: "Put ✓ (or *) at the end of the one right choice." };
    if (!m || (tidy(raw.after, 80) && !am)) return { error: `Write the monitor as: rhythm | heart rate | blood pressure | oxygen. The rhythm is one of: ${RHYTHMS.join(", ")}.` };
    return { ...of({ choices, m, am, then: tidy(raw.then, 300) }), correct: right };
  }
  if (raw.kind === "near") {
    const [n, lo, hi, step] = [raw.number, raw.lo, raw.hi, raw.step].map((x) => (x === "" || x === null || x === undefined ? NaN : Number(x)));
    if (![n, lo, hi, step].every(Number.isInteger) || step < 1 || n < lo || n > hi || hi - lo < step * 4 || (hi - lo) / step > 2000) return { error: "Write the right number, and the lowest and highest number on the phones (whole numbers)." };
    if ((n - lo) % step || (hi - lo) % step) return { error: `With steps of ${step} the phones cannot reach ${(n - lo) % step ? n : hi}.` };
    return of({ n, lo, hi, step, unit: tidy(raw.unit, 20), ...(tidy(raw.top, 20) ? { top: tidy(raw.top, 20) } : {}) });
  }
  return { error: "Unknown kind of question." };
}
// As it is copied into a round. The steps are mixed, and never already in the right order.
export function toSet(r, shuffled) {
  const x = r.options, q = { id: r.id, q: r.question, k: x.k, img: null };
  if (x.k === "who") return { ...q, o: x.clues, c: x.answers };
  if (x.k === "near") return { ...q, o: [], c: x.n, r: { lo: x.lo, hi: x.hi, step: x.step, unit: x.unit, top: x.top } };
  let mix; do mix = shuffled(x.steps.length); while (mix.every((v, i) => v === i));
  return { ...q, o: mix.map((i) => x.steps[i]), c: x.steps.map((_, i) => mix.indexOf(i)) };
}
// The whole story of the final. Each decision is an ordinary question with a monitor (m), and what happened next (t).
export const toCase = (rows) => rows.map((r, i) => ({ id: r.id, q: r.question, o: r.options.choices, c: r.correct, img: null, m: r.options.m, am: r.options.am || null, t: r.options.then || "", ...(i === rows.length - 1 ? { w: 2 } : {}) }));
// What the phones and the big screen may know while it runs.
export const publicSpecial = (q) => ({ kind: q.k, ...(q.k === "who" ? { every: CLUE_MS } : q.k === "near" ? q.r : {}) });
const worth = (q, ms) => Math.max(1, q.o.length - Math.floor(ms / CLUE_MS));
export function grade(q, raw, ms = 0) {
  if (q.k === "who") { const s = tidy(raw, 60); return typeof raw === "string" && keyOfText(s) ? { s, ok: accepted(q.c, s), p: worth(q, ms) } : null; }
  if (q.k === "order") return Array.isArray(raw) && raw.length === q.o.length && new Set(raw).size === raw.length && raw.every((i) => Number.isInteger(i) && i >= 0 && i < q.o.length) ? { s: raw, ok: raw.every((v, i) => v === q.c[i]) } : null;
  return Number.isInteger(raw) && raw >= q.r.lo && raw <= q.r.hi ? { s: raw, ok: raw === q.c, d: Math.abs(raw - q.c) } : null;
}
const amount = (q, n) => (q.r.top && n === q.r.hi ? q.r.top : n) + (q.r.unit && !(q.r.top && n === q.r.hi) ? " " + q.r.unit : "");
export const sayOf = (q, s) => (!q.k ? q.o[s] : q.k === "who" ? s : q.k === "near" ? amount(q, s) : s.map((i) => q.o[i]).join(" → "));
export const rightOf = (q) => sayOf(q, q.k === "who" ? q.c[0] : q.c);
export const revealOf = (q) => (q.k === "who" ? q.c[0] : q.k === "near" ? q.c : q.c.map((i) => q.o[i]));

// The points of one question in a match, from the two saved answers (undefined = no answer).
export function points(x, y) {
  const kind = x?.k || y?.k, one = (e) => (e?.ok ? e.w || 1 : 0); // w: the last decision of the final
  if (kind === "who") return [x?.ok ? x.p : 0, y?.ok ? y.p : 0];
  if (kind === "near") {
    const value = (e) => (e ? (e.ok ? 2 : 1) : 0);
    if (!x || !y || (x.ok && y.ok)) return [value(x), value(y)];
    const gap = x.d - y.d || x.ms - y.ms;
    return gap ? (gap < 0 ? [value(x), 0] : [0, value(y)]) : [1, 1];
  }
  if (kind && x?.ok && y?.ok && x.ms !== y.ms) return x.ms < y.ms ? [1, 0] : [0, 1];
  return [one(x), one(y)];
}
