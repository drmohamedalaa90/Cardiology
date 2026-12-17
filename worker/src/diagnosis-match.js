// Typed-diagnosis matching (same rules as the Quiz Room ECG quizzes in index.js).
function normalizeDiagnosis(value) {
  return String(value || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
// Damerau-Levenshtein (optimal string alignment) distance, capped for speed.
function editDistance(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return d[a.length][b.length];
}
// One typo allowed in words of 5+ letters, two in words of 10+. Short words and
// abbreviations (AF, WPW, LBBB, Mobitz I/II) must be exact. Clinically opposite
// prefixes (hyper/hypo, brady/tachy) never count as typos of each other.
const OPPOSITE_PREFIXES = [["hyper", "hypo"], ["tachy", "brady"], ["supra", "infra"]];
function wordsClose(typed, accepted) {
  if (typed === accepted) return true;
  if (accepted.length < 5 || /\d/.test(accepted)) return false;
  if (typed[0] !== accepted[0]) return false;
  for (const [x, y] of OPPOSITE_PREFIXES) {
    if ((typed.startsWith(x) && accepted.startsWith(y)) || (typed.startsWith(y) && accepted.startsWith(x))) return false;
  }
  const cap = accepted.length >= 10 ? 2 : 1;
  return editDistance(typed, accepted, cap) <= cap;
}
const NEGATIONS = new Set(["no", "not", "without", "absent", "excluded", "non"]);
// A finding preceded by a negation ("no STEMI", "not AF") is never a match.
function matchPart(words, part) {
  const pw = part.split(" ");
  const free = (i) => i === 0 || !NEGATIONS.has(words[i - 1]);
  for (let i = 0; i + pw.length <= words.length; i++) {
    if (free(i) && pw.every((w, k) => words[i + k] === w)) return "exact";
  }
  // Run-together or split words ("stelevation", "wolff parkinson white" vs "wolffparkinsonwhite"): whole words only.
  const target = pw.join("");
  for (let i = 0; i < words.length; i++) {
    for (let n = 1; n <= 4 && i + n <= words.length; n++) if (free(i) && words.slice(i, i + n).join("") === target) return "exact";
  }
  for (let i = 0; i + pw.length <= words.length; i++) {
    if (free(i) && pw.every((w, k) => wordsClose(words[i + k], w))) return "typo";
  }
  return null;
}
// Suggests a verdict for a typed diagnosis. Each accepted entry matches when all of its
// "+"-separated parts appear (in any order), allowing small typos. The admin confirms.
function suggestDiagnosis(answer, keywords) {
  const norm = normalizeDiagnosis(answer);
  if (!norm) return { suggested: "wrong", matched: null, typo: false };
  const words = norm.split(" ");
  let typoHit = null;
  for (const entry of Array.isArray(keywords) ? keywords : []) {
    const parts = String(entry).split("+").map(normalizeDiagnosis).filter(Boolean);
    if (!parts.length) continue;
    const results = parts.map((p) => matchPart(words, p));
    if (results.every((r) => r === "exact")) return { suggested: "correct", matched: String(entry).slice(0, 120), typo: false };
    if (!typoHit && results.every(Boolean)) typoHit = String(entry).slice(0, 120);
  }
  if (typoHit) return { suggested: "correct", matched: typoHit, typo: true };
  return { suggested: "check", matched: null, typo: false };
}
export { normalizeDiagnosis, suggestDiagnosis };
