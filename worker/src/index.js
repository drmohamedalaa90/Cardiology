// acl-neon-api — Cloudflare Worker source.
// Recovered from the deployed Worker on 2026-12-12 (live bundle app section sha256 af9172e1…).
// Secrets come from Worker settings only: DATABASE_URL / ACL_DB (Hyperdrive), AUTH_SESSION_SECRET.
import bcrypt from "bcryptjs";
import postgres from "postgres";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import { handleHallPoll, handleHallSocket, handleEventPublic, handleEventAdmin, HallLive } from "./hall-live.js";
import { handleDataGate, DATA_PREFIX } from "./data-gate.js";
var AUTH_BASE = "https://ep-mute-sky-zantnre1.neonauth.c-2.eu-west-2.aws.neon.tech/neondb/auth";
var jwks = createRemoteJWKSet(new URL(AUTH_BASE + "/.well-known/jwks.json"));
var ALLOWED_ORIGINS = new Set(["https://drmohamedalaa90.github.io", "https://acl-google-test.pages.dev"]);
// Quiz Room quizzes. "halfway" is the original course quiz (existing rows default to it).
var QUIZ_KINDS = {
  halfway: { kind: "mcq", title: "Halfway Quiz" },
  "final-ecg": { kind: "diagnosis", title: "Final Quiz \u00b7 ECG Diagnosis" },
  "final-mcq": { kind: "mcq", title: "Final Quiz \u00b7 MCQ" },
  "test-ecg": { kind: "diagnosis", title: "Test Quiz \u00b7 ECG Diagnosis" }
};
var MEDIA_PUBLIC_BASE = "https://pub-d3558230972a47369859250efa93e757.r2.dev/";
var MEDIA_MAX_BYTES = 5 * 1024 * 1024;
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
var OPPOSITE_PREFIXES = [["hyper", "hypo"], ["tachy", "brady"], ["supra", "infra"]];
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
var NEGATIONS = new Set(["no", "not", "without", "absent", "excluded", "non"]);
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
function headers(origin) {
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" };
  if (ALLOWED_ORIGINS.has(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Credentials"] = "true";
  }
  return h;
}
function reply(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}
function decodeQuizJson(value, fallback) {
  let decoded = value;
  for (let i = 0; i < 3 && typeof decoded === "string"; i++) {
    try {
      decoded = JSON.parse(decoded);
    } catch {
      return fallback;
    }
  }
  return Array.isArray(fallback) ? Array.isArray(decoded) ? decoded : fallback : decoded && typeof decoded === "object" && !Array.isArray(decoded) ? decoded : fallback;
}
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (url.pathname === "/live/hall") return handleHallSocket(request, env, url, ALLOWED_ORIGINS);
    if (url.pathname.startsWith(DATA_PREFIX)) return handleDataGate(request, url, ALLOWED_ORIGINS);
    if (request.method === "OPTIONS") {
      if (!ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          ...headers(origin),
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "600"
        }
      });
    }
    if (request.method === "POST" && !["/auth/legacy-login", "/auth/recovery/redeem", "/auth/recovery/admin", "/learning/course/edit", "/learning/native-quiz", "/learning/ecg-lab", "/learning/media", "/learning/special-courses", "/learning/hall-poll", "/learning/live-event", "/public/live-event"].includes(url.pathname)) return reply({ error: "method_not_allowed" }, 405, origin);
    if (request.method !== "GET" && request.method !== "POST") return reply({ error: "method_not_allowed" }, 405, origin);
    if (request.method === "POST" && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "origin_forbidden" }, 403, origin);
    if (url.pathname !== "/health" && url.pathname !== "/auth/me" && url.pathname !== "/admin/students" && url.pathname !== "/admin/learning-summary" && url.pathname !== "/ecg/hall" && url.pathname !== "/ecg/rooms" && url.pathname !== "/auth/legacy-login" && url.pathname !== "/auth/recovery/redeem" && url.pathname !== "/auth/recovery/admin" && url.pathname !== "/learning/course" && url.pathname !== "/learning/modules" && url.pathname !== "/learning/attempts" && url.pathname !== "/learning/special-courses" && url.pathname !== "/learning/forum" && url.pathname !== "/learning/course/edit" && url.pathname !== "/learning/native-quiz" && url.pathname !== "/learning/ecg-lab" && url.pathname !== "/learning/media" && url.pathname !== "/learning/hall-poll" && url.pathname !== "/learning/live-event" && url.pathname !== "/public/live-event")
      return reply({ error: "not_found" }, 404, origin);
    const connectionString = env.DATABASE_URL || env.ACL_DB?.connectionString;
    if (!connectionString) return reply({ error: "database_not_configured" }, 503, origin);
    const sql = postgres(connectionString, { max: 1, connect_timeout: 8 });
    try {
      // Public live events: guests join with a name and need no ACL account.
      if (url.pathname === "/public/live-event") return await handleEventPublic({ request, url, sql, env, origin, reply });
      if (url.pathname === "/health") {
        const result = await sql`SELECT 1 AS ok`;
        const [data] = await sql`SELECT
          (SELECT COUNT(*)::int FROM public.profiles) AS profiles,
          (SELECT COUNT(*)::int FROM public.modules) AS modules,
          (SELECT COUNT(*)::int FROM public.special_course_seats) AS hall_seats,
          (SELECT COUNT(*)::int FROM public.ecg_attendance_records) AS attendance_records`;
        const [auth] = await sql`
          SELECT
            (SELECT COUNT(*)::int FROM public.acl_auth_links) AS linked_accounts,
            (SELECT COUNT(*)::int FROM public.profiles) AS total_profiles
        `;
        return reply({
          connected: result[0].ok === 1,
          data,
          authentication: auth.linked_accounts > 0 && auth.linked_accounts === auth.total_profiles ? "linked" : "migration_pending",
          linked_accounts: auth.linked_accounts,
          unlinked_profiles: auth.total_profiles - auth.linked_accounts
        }, 200, origin);
      }
      if(url.pathname==="/auth/recovery/redeem"){
        if(request.method!=="POST")return reply({error:"method_not_allowed"},405,origin);
        let body;try{body=await request.json()}catch{return reply({error:"invalid_request"},400,origin)}
        const token=String(body?.token||"");
        const password=typeof body?.newPassword==="string"?body.newPassword:"";
        if(!/^[a-zA-Z0-9_-]{40,80}$/.test(token))return reply({error:"invalid_or_expired_link"},400,origin);
        if(password.length<12||new TextEncoder().encode(password).length>72||!/[A-Za-z]/.test(password)||!/[0-9]/.test(password))return reply({error:"password_requirements"},400,origin);
        const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
        const tokenHash=Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,"0")).join("");
        const hashed=await bcrypt.hash(password,12);
        const updated=await sql`
          WITH consumed AS (
            UPDATE acl_migration.password_reset_tokens
            SET used_at=now()
            WHERE token_hash=${tokenHash} AND used_at IS NULL AND expires_at>now()
              AND EXISTS(SELECT 1 FROM acl_migration.member_identity_map m
                WHERE m.legacy_user_id=password_reset_tokens.legacy_user_id AND m.account_status='active')
            RETURNING legacy_user_id
          )
          UPDATE acl_migration.legacy_password_credentials c
          SET encrypted_password=${hashed}
          FROM consumed WHERE c.legacy_user_id=consumed.legacy_user_id
          RETURNING c.legacy_user_id::text AS profile_id
        `;
        if(updated.length!==1)return reply({error:"invalid_or_expired_link"},400,origin);
        await sql`UPDATE acl_migration.password_reset_tokens SET used_at=now()
          WHERE legacy_user_id=${updated[0].profile_id}::uuid AND used_at IS NULL`;
        return reply({ok:true},200,origin);
      }
      if (url.pathname === "/auth/legacy-login") {
        if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405, origin);
        if (!env.AUTH_SESSION_SECRET || env.AUTH_SESSION_SECRET.length < 32)
          return reply({ error: "auth_not_configured" }, 503, origin);
        const contentLength = Number(request.headers.get("content-length") || "0");
        if (contentLength > 4096) return reply({ error: "invalid_request" }, 413, origin);
        let body;
        try {
          body = await request.json();
        } catch {
          return reply({ error: "invalid_request" }, 400, origin);
        }
        const identifier = typeof body?.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
        const password = typeof body?.password === "string" ? body.password : "";
        if (!identifier || identifier.length > 254 || password.length < 1 || password.length > 1024)
          return reply({ error: "invalid_credentials" }, 401, origin);
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + ":" + identifier));
        const key = Array.from(new Uint8Array(digest), (b2) => b2.toString(16).padStart(2, "0")).join("");
        const [limit] = await sql`
          SELECT failures, locked_until FROM acl_migration.login_attempt_limits WHERE attempt_key = ${key}
        `;
        if (limit?.locked_until && new Date(limit.locked_until) > new Date())
          return reply({ error: "temporarily_locked" }, 429, origin);
        const accounts = await sql`
          SELECT m.legacy_user_id::text AS legacy_id, m.account_status,
                 p.id AS profile_id, p.payload->>'full_name' AS full_name,
                 p.payload->>'role' AS role, c.encrypted_password
          FROM acl_migration.member_identity_map m
          JOIN acl_migration.legacy_password_credentials c ON c.legacy_user_id = m.legacy_user_id
          JOIN public.profiles p ON p.id = m.legacy_user_id::text
          WHERE lower(m.email) = ${identifier} OR lower(m.username) = ${identifier}
          LIMIT 2
        `;
        const dummyHash = "$2b$10$abcdefghijklmnopqrstuuJvQLX9B75tbkDXZJTFbXUJQDBqbJvN.";
        const candidate = accounts.length === 1 ? accounts[0] : null;
        const valid = await bcrypt.compare(password, candidate?.encrypted_password || dummyHash);
        if (!valid || !candidate || candidate.account_status && candidate.account_status !== "active") {
          await sql`
            INSERT INTO acl_migration.login_attempt_limits (attempt_key, failures, window_start, locked_until)
            VALUES (${key}, 1, now(), NULL)
            ON CONFLICT (attempt_key) DO UPDATE SET
              failures = CASE WHEN acl_migration.login_attempt_limits.window_start < now() - interval '15 minutes'
                THEN 1 ELSE acl_migration.login_attempt_limits.failures + 1 END,
              window_start = CASE WHEN acl_migration.login_attempt_limits.window_start < now() - interval '15 minutes'
                THEN now() ELSE acl_migration.login_attempt_limits.window_start END,
              locked_until = CASE WHEN acl_migration.login_attempt_limits.window_start >= now() - interval '15 minutes'
                AND acl_migration.login_attempt_limits.failures >= 4
                THEN now() + interval '15 minutes' ELSE NULL END
          `;
          return reply({ error: "invalid_credentials" }, 401, origin);
        }
        await sql`DELETE FROM acl_migration.login_attempt_limits WHERE attempt_key = ${key}`;
        const remember = body.remember === true;
        const seconds = remember ? 30 * 86400 : 12 * 3600;
        const token = await new SignJWT({ acl_profile_id: candidate.profile_id, auth_method: "legacy", ...(remember ? { remember: true } : {}) }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer("acl-neon-api").setAudience("acl-web").setSubject(candidate.legacy_id).setIssuedAt().setExpirationTime(Math.floor(Date.now() / 1e3) + seconds).sign(new TextEncoder().encode(env.AUTH_SESSION_SECRET));
        return reply({
          authenticated: true,
          token,
          expires_in: seconds,
          profile: { id: candidate.profile_id, full_name: candidate.full_name, role: candidate.role }
        }, 200, origin);
      }
      const match = /^Bearer (.+)$/i.exec(request.headers.get("Authorization") || "");
      if (!match) return reply({ authenticated: false }, 401, origin);
      let payload, legacyProfileId = null;
      try {
        ({ payload } = await jwtVerify(match[1], jwks, {
          issuer: new URL(AUTH_BASE).origin,
          algorithms: ["EdDSA"]
        }));
      } catch {
        if (!env.AUTH_SESSION_SECRET || env.AUTH_SESSION_SECRET.length < 32)
          return reply({ authenticated: false }, 401, origin);
        try {
          ({ payload } = await jwtVerify(match[1], new TextEncoder().encode(env.AUTH_SESSION_SECRET), {
            issuer: "acl-neon-api",
            audience: "acl-web",
            algorithms: ["HS256"]
          }));
          if (payload.auth_method !== "legacy" || payload.acl_profile_id !== payload.sub)
            return reply({ authenticated: false }, 401, origin);
          legacyProfileId = payload.sub;
        } catch {
          return reply({ authenticated: false }, 401, origin);
        }
      }
      const authUserId = payload.sub;
      if (!authUserId || !/^[0-9a-f-]{36}$/i.test(authUserId)) return reply({ authenticated: false }, 401, origin);
      const links = legacyProfileId ? await sql`
        SELECT p.id AS profile_id, p.payload->>'full_name' AS full_name, p.payload->>'role' AS role
        FROM public.profiles p WHERE p.id = ${legacyProfileId} LIMIT 1
      ` : await sql`
        SELECT l.profile_id, p.payload->>'full_name' AS full_name, p.payload->>'role' AS role
        FROM public.acl_auth_links l JOIN public.profiles p ON p.id = l.profile_id
        WHERE l.auth_user_id = ${authUserId}::uuid LIMIT 1
      `;
      if (!links.length) return reply({ authenticated: true, linked: false }, 200, origin);
      
      if(url.pathname==="/auth/recovery/admin"){
        const profileId=String(links[0].profile_id);
        const [owner]=await sql`SELECT 1 FROM acl_migration.member_identity_map
          WHERE legacy_user_id::text=${profileId} AND lower(email)='drmohamedalaa90@gmail.com' AND account_status='active'`;
        if(links[0].role!=="admin"||!owner)return reply({error:"forbidden"},403,origin);
        if(request.method==="GET"){
          const requests=await sql`SELECT r.request_id,m.email,m.full_name,r.requested_at FROM acl_migration.password_reset_requests r
            JOIN acl_migration.member_identity_map m ON m.legacy_user_id=r.legacy_user_id
            WHERE r.handled_at IS NULL ORDER BY r.requested_at DESC LIMIT 100`;
          return reply({ok:true,requests},200,origin);
        }
        let body;try{body=await request.json()}catch{return reply({error:"invalid_request"},400,origin)}
        const identifier=typeof body?.identifier==="string"?body.identifier.trim().toLowerCase():"";
        if(!identifier||identifier.length>254)return reply({error:"invalid_identifier"},400,origin);
        const member=await sql`SELECT legacy_user_id::text id,email,full_name FROM acl_migration.member_identity_map
          WHERE (lower(email)=${identifier} OR lower(username)=${identifier}) AND account_status='active' LIMIT 2`;
        if(member.length!==1)return reply({error:"account_not_found"},404,origin);
        const random=crypto.getRandomValues(new Uint8Array(32));
        const token=btoa(String.fromCharCode(...random)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
        const hashedBytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
        const tokenHash=Array.from(new Uint8Array(hashedBytes),x=>x.toString(16).padStart(2,"0")).join("");
        await sql`INSERT INTO acl_migration.password_reset_tokens(token_hash,legacy_user_id,issued_by,expires_at)
          VALUES(${tokenHash},${member[0].id}::uuid,${profileId}::uuid,now()+interval '30 minutes')`;
        await sql`UPDATE acl_migration.password_reset_requests SET handled_at=now()
          WHERE legacy_user_id=${member[0].id}::uuid AND handled_at IS NULL`;
        return reply({ok:true,email:member[0].email,member:member[0].full_name,
          link:"https://drmohamedalaa90.github.io/Cardiology/reset-password.html#token="+encodeURIComponent(token),
          expires_in_minutes:30},200,origin);
      }
      if (url.pathname === "/learning/ecg-lab") {
        const courseId=url.searchParams.get("course")||"";
        if(!/^basic-special-[a-z0-9-]{20,80}$/.test(courseId))return reply({error:"invalid_course"},400,origin);
        const profileId=String(links[0].profile_id);
        const [owner]=await sql`SELECT 1 FROM acl_migration.member_identity_map WHERE legacy_user_id::text=${profileId} AND lower(email)='drmohamedalaa90@gmail.com' LIMIT 1`;
        const admin=links[0].role==="admin" && !!owner;
        const [retrySetting]=await sql`SELECT content->>'retry_allowed' AS value FROM public.acl_ecg_lab_cases WHERE course_id=${courseId} AND case_number=1 LIMIT 1`;
        const retryAllowed=retrySetting?.value!=="false";
        const allCaseKeys=await sql`SELECT case_number,jsonb_build_object('questions',content->'questions','answer_key',content->'answer_key') AS content FROM public.acl_ecg_lab_cases WHERE course_id=${courseId}`;
        const caseByNum=new Map(allCaseKeys.map(r=>[Number(r.case_number),r.content]));
        const isCorrectValue=(q,k,v)=>{
          if(q.type==="number")return v!==undefined&&v!==""&&k?.min!==undefined&&k?.max!==undefined&&Number(v)>=Number(k.min)&&Number(v)<=Number(k.max);
          if(Array.isArray(k))return Array.isArray(v)&&k.length===v.length&&k.every(x=>v.some(y=>String(x)===String(y)));
          return typeof k==="string"&&String(k)===String(v);
        };
        const gradeAttempt=(caseNum,answers)=>{
          const content=caseByNum.get(Number(caseNum))||{},questions=content.questions||[],key=content.answer_key||{};
          if(!questions.length||!answers||typeof answers!=="object")return null;
          const byId=new Map(questions.map(q=>[q.id,q]));
          const eligible=(q,depth=0)=>{
            if(depth>50)return false;
            const parent=byId.get(q.parent);
            if(!parent)return true;
            if(!eligible(parent,depth+1))return false;
            const pAnswer=answers[parent.id];
            if(pAnswer===undefined)return false;
            // Follow the same pathway as the candidate's parent-to-child questions.
            if(!isCorrectValue(parent,key[parent.id],pAnswer))return false;
            if(!q.trigger)return true;
            const permitted=String(q.trigger).split("|").map(x=>x.trim());
            return (Array.isArray(pAnswer)?pAnswer:[pAnswer]).some(v=>permitted.includes(String(v)));
          };
          let total=0,score=0;
          for(const q of questions){
            const k=key[q.id];
            if(k===null||k===undefined||k==="")continue;
            if(!eligible(q))continue;
            total++;
            if(isCorrectValue(q,k,answers[q.id]))score++;
          }
          return total>0?{score,total}:null;
        };
        const gradedRow=r=>{
          const recalculated=gradeAttempt(r.case_number,r.answers);
          return recalculated?{...r,score:recalculated.score,total:recalculated.total,original_score:r.score,original_total:r.total,review:r.answers?._admin_review||null,final_diagnosis:r.answers?._final_diagnosis||"",extra_notes:r.answers?._extra_notes||""}:r;
        };
        const completedHistory=await sql`SELECT case_number,answers,score,total FROM public.acl_ecg_lab_attempt_history WHERE course_id=${courseId} AND profile_id=${profileId}`;
        const passed=completedHistory.filter(r=>{const g=gradeAttempt(r.case_number,r.answers);return g?g.score===g.total&&g.total>0:Number(r.score)===Number(r.total)&&Number(r.total)>0});
        const unlocked=[1];for(let i=1;i<10;i++){if(passed.some(x=>Number(x.case_number)===i))unlocked.push(i+1);else break}
        if(request.method==="POST"){
          let feedbackBody=null;try{feedbackBody=await request.clone().json()}catch{}
          if(feedbackBody?.action==="submit_feedback"){
            const comment=String(feedbackBody.comment||"").trim();
            if(comment.length<3||comment.length>2000)return reply({error:"invalid_feedback"},400,origin);
            const created=await sql`INSERT INTO public.acl_ecg_lab_feedback(course_id,profile_id,comment) VALUES (${courseId},${profileId},${comment}) RETURNING feedback_id,created_at`;
            return reply({ok:true,feedback:created[0]},200,origin);
          }
        }
        if(request.method==="POST" && admin){
          let manage;try{manage=await request.clone().json()}catch{}
          if(manage?.action==="admin_set_retry_policy"){
            if(typeof manage.retry_allowed!=="boolean")return reply({error:"invalid_retry_setting"},400,origin);
            const updated=await sql`UPDATE public.acl_ecg_lab_cases SET content=content || ${sql.json({retry_allowed:manage.retry_allowed})},updated_at=now() WHERE course_id=${courseId} AND case_number=1 RETURNING case_number`;
            if(!updated.length)return reply({error:"ecg_case_not_configured"},409,origin);
            return reply({ok:true,retry_allowed:manage.retry_allowed},200,origin);
          }
          if(manage?.action==="admin_review_diagnosis"){
            const attemptId=Number(manage.attempt_id),status=String(manage.status||"");
            const feedback=String(manage.feedback||"").trim();
            if(!Number.isSafeInteger(attemptId)||attemptId<1||!["validated","needs_revision","pending"].includes(status)||feedback.length>2000)return reply({error:"invalid_review"},400,origin);
            const review={status,feedback,reviewed_at:new Date().toISOString(),reviewed_by:profileId};
            const updated=await sql`UPDATE public.acl_ecg_lab_attempt_history
              SET answers=answers || ${sql.json({_admin_review:review})}
              WHERE course_id=${courseId} AND attempt_id=${attemptId}
              RETURNING attempt_id`;
            if(!updated.length)return reply({error:"attempt_not_found"},404,origin);
            return reply({ok:true,review},200,origin);
          }
          if(manage?.action==="admin_list_feedback"){
            const rows=await sql`SELECT f.feedback_id,f.profile_id,COALESCE(p.payload->>'full_name','Member') AS member_name,f.comment,f.created_at FROM public.acl_ecg_lab_feedback f LEFT JOIN public.profiles p ON p.id=f.profile_id::text WHERE f.course_id=${courseId} ORDER BY f.created_at DESC LIMIT 500`;
            return reply({ok:true,feedback:rows},200,origin);
          }
          if(manage?.action==="admin_list_attempts"){
            const history=await sql`SELECT h.attempt_id,h.profile_id,p.payload->>'full_name' AS member_name,h.case_number,h.mode,h.started_at,h.completed_at,h.duration_seconds,h.score,h.total,h.answers,h.step_details,h.commentary FROM public.acl_ecg_lab_attempt_history h LEFT JOIN public.profiles p ON p.id=h.profile_id WHERE h.course_id=${courseId} ORDER BY h.completed_at DESC LIMIT 500`;
            return reply({ok:true,attempts:history.map(gradedRow)},200,origin);
          }
          if(manage?.action==="admin_reset_attempts"){
            const target=String(manage.profile_id||"");
            if(target!=="all"&&!/^[0-9a-f-]{36}$/i.test(target))return reply({error:"invalid_member"},400,origin);
            if(manage.confirm!=="RESET ECG TRIAL ATTEMPTS")return reply({error:"confirmation_required"},400,origin);
            if(target==="all"){
              const history=await sql`DELETE FROM public.acl_ecg_lab_attempt_history WHERE course_id=${courseId} RETURNING attempt_id`;
              await sql`DELETE FROM public.acl_ecg_lab_attempts WHERE course_id=${courseId}`;
              return reply({ok:true,deleted:history.length},200,origin);
            }
            const history=await sql`DELETE FROM public.acl_ecg_lab_attempt_history WHERE course_id=${courseId} AND profile_id=${target} RETURNING attempt_id`;
            await sql`DELETE FROM public.acl_ecg_lab_attempts WHERE course_id=${courseId} AND profile_id=${target}`;
            return reply({ok:true,deleted:history.length},200,origin);
          }
        }
        if(request.method==="GET"){
          const rows=admin ? await sql`SELECT case_number,content,published,updated_at FROM public.acl_ecg_lab_cases WHERE course_id=${courseId} ORDER BY case_number` : await sql`SELECT case_number,content,published,updated_at FROM public.acl_ecg_lab_cases WHERE course_id=${courseId} AND published=true ORDER BY case_number`;
          const attempts=await sql`SELECT attempt_id,case_number,mode,started_at,completed_at,score,total,answers,step_details,commentary,duration_seconds FROM public.acl_ecg_lab_attempt_history WHERE course_id=${courseId} AND profile_id=${profileId} ORDER BY completed_at DESC LIMIT 200`;
          return reply({admin,retry_allowed:retryAllowed,unlocked,cases:rows.map(r=>({case_number:r.case_number,...r.content,published:r.published,updated_at:r.updated_at})),attempts:attempts.map(gradedRow)},200,origin);
        }
        let body;try{body=await request.json()}catch{return reply({error:"invalid_json"},400,origin)}
        if(body?.action==="save_image"){
          if(!admin)return reply({error:"forbidden"},403,origin);
          const n=Number(body.case_number),img=body.image_data;
          if(!Number.isInteger(n)||n<1||n>10||typeof img!=="string"||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)||img.length>2500000)return reply({error:"invalid_image"},400,origin);
          const [saved]=await sql`INSERT INTO public.acl_ecg_lab_cases(course_id,case_number,content,published,updated_at) VALUES (${courseId},${n},${sql.json({image_data:img,questions:[],answer_key:{}})},false,now()) ON CONFLICT(course_id,case_number) DO UPDATE SET content=acl_ecg_lab_cases.content || ${sql.json({image_data:img})},updated_at=now() RETURNING case_number`;
          return reply({ok:true,case_number:saved.case_number},200,origin);
        }
        if(body?.action==="submit_attempt"){
          if(!retryAllowed&&!admin){
            const existing=await sql`SELECT 1 FROM public.acl_ecg_lab_attempt_history WHERE course_id=${courseId} AND profile_id=${profileId} AND case_number=${Number(body.case_number)} LIMIT 1`;
            if(existing.length)return reply({error:"reattempt_disabled",message:"Only one attempt is allowed for this ECG. Contact the administrator."},409,origin);
          }
          const n=Number(body.case_number),mode=body.mode;
          if(!Number.isInteger(n)||n<1||n>10||!["practice","test"].includes(mode))return reply({error:"invalid_attempt"},400,origin);
          if(!unlocked.includes(n))return reply({error:"ecg_locked"},403,origin);
          const [ecg]=await sql`SELECT content FROM public.acl_ecg_lab_cases WHERE course_id=${courseId} AND case_number=${n} AND (published=true OR ${admin}) LIMIT 1`;
          if(!ecg)return reply({error:"ecg_not_available"},404,origin);
          const answers=body.answers;
          if(!answers||typeof answers!=="object"||Array.isArray(answers)||JSON.stringify(answers).length>20000)return reply({error:"invalid_answers"},400,origin);
          const grading=gradeAttempt(n,answers);
          if(!grading)return reply({error:"no_questions"},400,origin);
          let {total,score}=grading;
          const finalDiagnosis=String(answers._final_diagnosis||"").trim();
          const notes=String(answers._extra_notes||"");
          if(finalDiagnosis.length<2||finalDiagnosis.length>1500||notes.length>2500)return reply({error:"final_diagnosis_required"},400,origin);
          if(total<1)return reply({error:"no_questions"},400,origin);
          // Scores are calculated from configured answer keys; untrusted client mistake counts cannot change the grade.
          const duration=Math.max(0,Math.min(86400,Math.floor(Number(body.duration_seconds)||0)));
          const startedAt=new Date(Date.now()-duration*1000).toISOString();
          const stepDetails=Array.isArray(body.step_details)?body.step_details.slice(0,100):[];
          const commentary=Array.isArray(body.commentary)?body.commentary.slice(0,100):[];
          if(JSON.stringify(stepDetails).length>40000||JSON.stringify(commentary).length>40000)return reply({error:"report_too_large"},413,origin);
          const [recorded]=await sql`INSERT INTO public.acl_ecg_lab_attempt_history (course_id,profile_id,case_number,mode,started_at,completed_at,answers,step_details,commentary,duration_seconds,score,total) VALUES (${courseId},${profileId},${n},${mode},${startedAt},now(),${sql.json(answers)},${sql.json(stepDetails)},${sql.json(commentary)},${duration},${score},${total}) RETURNING attempt_id`;
          await sql`INSERT INTO public.acl_ecg_lab_attempts (course_id,profile_id,case_number,mode,started_at,completed_at,answers,score,total) VALUES (${courseId},${profileId},${n},${mode},${startedAt},now(),${sql.json({...answers,_duration_seconds:duration})},${score},${total}) ON CONFLICT (course_id,profile_id,case_number,mode) DO UPDATE SET started_at=EXCLUDED.started_at,completed_at=EXCLUDED.completed_at,answers=EXCLUDED.answers,score=EXCLUDED.score,total=EXCLUDED.total`;
          return reply({ok:true,score,total,passed:score===total,unlocked_next:score===total&&n<10?n+1:null,duration_seconds:duration},200,origin);
        }
        if(!admin)return reply({error:"forbidden"},403,origin);
        if(body?.action!=="save_case")return reply({error:"invalid_action"},400,origin);
        const n=Number(body.case_number);
        if(!Number.isInteger(n)||n<1||n>10)return reply({error:"invalid_case_number"},400,origin);
        const content=body.content;
        if(!content||typeof content!=="object"||!Array.isArray(content.questions)||content.questions.length>100||!content.answer_key||typeof content.answer_key!=="object")return reply({error:"invalid_content"},400,origin);
        if(JSON.stringify(content).length>120000)return reply({error:"content_too_large"},413,origin);
        const [saved]=await sql`INSERT INTO public.acl_ecg_lab_cases (course_id,case_number,content,published,updated_at) VALUES (${courseId},${n},${sql.json(content)},false,now()) ON CONFLICT(course_id,case_number) DO UPDATE SET content=acl_ecg_lab_cases.content || EXCLUDED.content,updated_at=now() RETURNING case_number,updated_at`;
        return reply({ok:true,case_number:saved.case_number,updated_at:saved.updated_at},200,origin);
      }
      if (url.pathname === "/learning/media") {
        // Administrator-only image upload. Files go to the R2 bucket and are served from its
        // public r2.dev domain with long-lived caching, so images never travel through Neon.
        if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405, origin);
        const uploaderId = String(links[0].profile_id);
        const [mediaOwner] = await sql`SELECT 1 FROM acl_migration.member_identity_map WHERE legacy_user_id::text=${uploaderId} AND lower(email)='drmohamedalaa90@gmail.com' LIMIT 1`;
        if (links[0].role !== "admin" || !mediaOwner) return reply({ error: "admin_required" }, 403, origin);
        if (!env.ACL_MEDIA) return reply({ error: "media_storage_not_configured" }, 503, origin);
        const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
        if (!ext) return reply({ error: "unsupported_image_type" }, 415, origin);
        if (Number(request.headers.get("content-length") || 0) > MEDIA_MAX_BYTES) return reply({ error: "image_too_large" }, 413, origin);
        const bytes = await request.arrayBuffer();
        if (!bytes.byteLength || bytes.byteLength > MEDIA_MAX_BYTES) return reply({ error: "image_too_large" }, 413, origin);
        const scope = (url.searchParams.get("scope") || "quiz").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "quiz";
        const key = `uploads/${scope}/${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
        await env.ACL_MEDIA.put(key, bytes, { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" } });
        return reply({ ok: true, url: MEDIA_PUBLIC_BASE + key, bytes: bytes.byteLength }, 200, origin);
      }
      if (url.pathname === "/learning/native-quiz") {
        const courseId = url.searchParams.get("course") || "";
        if (!/^basic-special-[a-z0-9-]{20,80}$/.test(courseId)) return reply({ error: "invalid_course" }, 400, origin);
        const quizParam = url.searchParams.get("quiz") || "halfway";
        if (quizParam !== "overview" && !QUIZ_KINDS[quizParam]) return reply({ error: "invalid_quiz" }, 400, origin);
        const profileId = links[0].profile_id;
        const [studioOwner] = await sql`
          SELECT 1 AS allowed FROM acl_migration.member_identity_map
          WHERE legacy_user_id::text=${profileId}
            AND lower(email)='drmohamedalaa90@gmail.com' LIMIT 1
        `;
        const admin = links[0].role === "admin" && !!studioOwner;
        const [course] = await sql`SELECT id FROM public.modules WHERE id=${courseId} AND payload->>'is_special_course'='true' LIMIT 1`;
        if (!course) return reply({ error: "course_not_found" }, 404, origin);
        if (quizParam === "overview") {
          // One small request for the Quiz Room card: status of every quiz plus the member's own result.
          const quizRows = await sql`SELECT quiz_key, settings FROM public.acl_native_quizzes WHERE course_id=${courseId}`;
          const mine = await sql`SELECT quiz_key, score, total, points, review_status, completed_at, terminated FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND profile_id=${profileId}`;
          const quizzes = Object.keys(QUIZ_KINDS).map((key) => {
            const row = quizRows.find((r) => r.quiz_key === key);
            const s = decodeQuizJson(row?.settings, {});
            const a = mine.find((r) => r.quiz_key === key);
            const pending = QUIZ_KINDS[key].kind === "diagnosis" && a && a.review_status !== "final";
            return {
              key, kind: QUIZ_KINDS[key].kind, title: s.title || QUIZ_KINDS[key].title, configured: !!row,
              published: !!s.published, started: !!s.started, closed: !!s.closed, ended_at: s.ended_at || null,
              attempt: a ? { score: pending ? null : a.score, total: a.total, points: pending ? null : a.points, review_status: a.review_status || null, completed_at: a.completed_at, terminated: a.terminated } : null
            };
          });
          return reply({ admin, quizzes }, 200, origin);
        }
        const quizKey = quizParam;
        const isDiagnosis = QUIZ_KINDS[quizKey].kind === "diagnosis";
        const [quizRoom] = await sql`SELECT payload FROM public.special_course_sessions WHERE payload->>'module_id'=${courseId} AND (payload->>'session_number'='5' OR payload->>'title' ILIKE '%Quiz Room%') LIMIT 1`;
        const roomLocked = quizRoom?.payload?.is_locked !== false;
        if (request.method === "POST") {
          let body;
          try {
            body = await request.json();
          } catch {
            return reply({ error: "invalid_json" }, 400, origin);
          }
          if (body?.action === "join") {
            if (admin) return reply({ error: "admin_preview_only" }, 403, origin);
            const [ready] = await sql`SELECT settings FROM public.acl_native_quizzes WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
            const readySettings = decodeQuizJson(ready?.settings, {});
            if (readySettings.closed) return reply({ error: "quiz_closed" }, 403, origin);
            if (!readySettings.published) return reply({ error: "quiz_not_released" }, 403, origin);
            const [prior] = await sql`SELECT 1 FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId}`;
            if (prior) return reply({ error: "attempt_already_completed" }, 409, origin);
            await sql`INSERT INTO public.acl_native_quiz_sessions(course_id,quiz_key,profile_id) VALUES (${courseId},${quizKey},${profileId}) ON CONFLICT(course_id,quiz_key,profile_id) DO NOTHING`;
            return reply({ success: true }, 200, origin);
          }
          if (body?.action === "start_all") {
            if (!admin) return reply({ error: "admin_required" }, 403, origin);
            const [quiz2] = await sql`SELECT settings FROM public.acl_native_quizzes WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
            if (!quiz2) return reply({ error: "quiz_not_configured" }, 409, origin);
            const settings2 = decodeQuizJson(quiz2.settings, {});
            if (settings2.closed) return reply({ error: "quiz_closed" }, 409, origin);
            if (settings2.started) return reply({ error: "quiz_already_started" }, 409, origin);
            if (!settings2.published) return reply({ error: "publish_quiz_first" }, 409, origin);
            const [waiting] = await sql`SELECT count(*)::int AS count FROM public.acl_native_quiz_sessions WHERE course_id=${courseId} AND quiz_key=${quizKey} AND terminated=false`;
            if (!waiting?.count) return reply({ error: "no_candidates_in_waiting_room" }, 409, origin);
            settings2.started = true;
            settings2.started_at = (/* @__PURE__ */ new Date()).toISOString();
            await sql.begin(async (tx) => {
              await tx`UPDATE public.acl_native_quizzes SET settings=${sql.json(settings2)},updated_at=now() WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
              await tx`UPDATE public.acl_native_quiz_sessions SET started_at=now() WHERE course_id=${courseId} AND quiz_key=${quizKey} AND terminated=false`;
            });
            return reply({ success: true, started_at: settings2.started_at }, 200, origin);
          }
          if (body?.action === "start") {
            if (admin) return reply({ error: "admin_preview_only" }, 403, origin);
            const [ready] = await sql`SELECT settings FROM public.acl_native_quizzes WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
            const readySettings = decodeQuizJson(ready?.settings, {});
            if (readySettings.closed) return reply({ error: "quiz_closed" }, 403, origin);
            if (!readySettings.published) return reply({ error: "quiz_not_released" }, 403, origin);
            if (!readySettings.started) return reply({ error: "waiting_for_administrator" }, 409, origin);
            const prior = await sql`SELECT 1 FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId}`;
            if (prior.length) return reply({ error: "attempt_already_completed" }, 409, origin);
            const [session2] = await sql`INSERT INTO public.acl_native_quiz_sessions(course_id,quiz_key,profile_id) VALUES (${courseId},${quizKey},${profileId}) ON CONFLICT(course_id,quiz_key,profile_id) DO UPDATE SET course_id=excluded.course_id RETURNING started_at,incidents,terminated`;
            if (session2.terminated) return reply({ error: "quiz_terminated" }, 403, origin);
            return reply({ success: true, started_at: session2.started_at, incidents: Array.isArray(session2.incidents) ? session2.incidents.length : 0 }, 200, origin);
          }
          if (body?.action === "incident") {
            if (admin) return reply({ error: "admin_preview_only" }, 403, origin);
            const kind = String(body.kind || "screen_change").slice(0, 60);
            if (!["tab_hidden", "window_blur", "fullscreen_exit"].includes(kind)) return reply({ error: "invalid_incident" }, 400, origin);
            const [session2] = await sql`UPDATE public.acl_native_quiz_sessions SET incidents=incidents||jsonb_build_array(jsonb_build_object('kind',${kind}::text,'at',now())),terminated=(jsonb_array_length(incidents)+1>=4) WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId} AND terminated=false RETURNING incidents,terminated,jsonb_array_length(incidents) AS incident_count`;
            if (!session2) return reply({ error: "session_not_active" }, 409, origin);
            const count = Number(session2.incident_count) || 0;
            if (session2.terminated) {
              const [record] = await sql`SELECT started_at FROM public.acl_native_quiz_sessions WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId}`;
              const duration = Math.max(0, Math.round((Date.now() - new Date(record.started_at).getTime()) / 1e3));
              await sql`INSERT INTO public.acl_native_quiz_attempts(course_id,quiz_key,profile_id,answers,score,total,violations,started_at,duration_seconds,correct_count,terminated,mistakes,points,review_status)
                VALUES (${courseId},${quizKey},${profileId},'[]'::jsonb,0,0,${sql.json(session2.incidents)},${record.started_at},${duration},0,true,'[]'::jsonb,0,${isDiagnosis ? "final" : null})
                ON CONFLICT DO NOTHING`;
            }
            return reply({ count, terminated: session2.terminated, penalty: count >= 3 ? 4 : count >= 2 ? 1 : 0 }, 200, origin);
          }
          if (body?.action === "reset_attempt") {
            if (!admin) return reply({ error: "admin_required" }, 403, origin);
            const target = String(body.profile_id || "");
            if (!target || target.length > 150) return reply({ error: "invalid_member" }, 400, origin);
            const [known] = await sql`SELECT 1 FROM public.profiles WHERE id=${target}`;
            if (!known) return reply({ error: "member_not_found" }, 404, origin);
            await sql.begin(async (tx) => {
              await tx`DELETE FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${target}`;
              await tx`DELETE FROM public.acl_native_quiz_sessions WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${target}`;
            });
            return reply({ success: true }, 200, origin);
          }
          if (body?.action === "reset_all") {
            if (!admin) return reply({ error: "admin_required" }, 403, origin);
            if (body.confirm !== "RESET ALL ATTEMPTS") return reply({ error: "confirmation_required" }, 400, origin);
            await sql.begin(async (tx) => {
              await tx`DELETE FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
              await tx`DELETE FROM public.acl_native_quiz_sessions WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
            });
            return reply({ success: true }, 200, origin);
          }
          if (body?.action === "save") {
            if (!admin) return reply({ error: "admin_required" }, 403, origin);
            const settings2 = body.settings, questions2 = body.questions;
            if (!settings2 || typeof settings2 !== "object" || Array.isArray(settings2) || !Array.isArray(questions2) || questions2.length > 300 || JSON.stringify(body).length > 5e5) return reply({ error: "invalid_quiz" }, 400, origin);
            const badImage = (v) => v !== undefined && v !== null && (typeof v !== "string" || v.length > 1e3);
            const invalid = isDiagnosis
              ? questions2.some((q) => typeof q?.text !== "string" || q.text.length > 5e3 || badImage(q.image) || typeof q.model_answer !== "string" || q.model_answer.length > 2e3 || !Array.isArray(q.keywords) || q.keywords.length > 40 || q.keywords.some((k) => typeof k !== "string" || k.length > 120) || typeof (q.explanation ?? "") !== "string" || String(q.explanation ?? "").length > 5e3)
              : questions2.some((q) => typeof q?.text !== "string" || q.text.length > 5e3 || badImage(q.image) || !Array.isArray(q.answers) || q.answers.length !== 4 || q.answers.some((a) => badImage(a?.image)) || !Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3);
            if (invalid) return reply({ error: "invalid_questions" }, 400, origin);
            if (settings2.title !== undefined && (typeof settings2.title !== "string" || settings2.title.length > 120)) return reply({ error: "invalid_title" }, 400, origin);
            await sql`INSERT INTO public.acl_native_quizzes(course_id,quiz_key,settings,questions) VALUES (${courseId},${quizKey},${sql.json(settings2)},${sql.json(questions2)}) ON CONFLICT(course_id,quiz_key) DO UPDATE SET settings=excluded.settings,questions=excluded.questions,updated_at=now()`;
            return reply({ success: true }, 200, origin);
          }
          if (body?.action === "review_attempt") {
            // Administrator confirms or overrides the suggested verdict for each ECG diagnosis.
            if (!admin) return reply({ error: "admin_required" }, 403, origin);
            if (!isDiagnosis) return reply({ error: "review_not_applicable" }, 400, origin);
            const target = String(body.profile_id || "");
            if (!target || target.length > 150) return reply({ error: "invalid_member" }, 400, origin);
            const [row] = await sql`SELECT answers, review, violations, terminated FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${target}`;
            if (!row) return reply({ error: "attempt_not_found" }, 404, origin);
            const given = Array.isArray(row.answers) ? row.answers : [];
            const items = body.items;
            if (!Array.isArray(items) || items.length !== given.length || items.some((it) => !["correct", "partial", "wrong"].includes(it?.verdict) || typeof (it.comment ?? "") !== "string" || String(it.comment ?? "").length > 1e3)) return reply({ error: "invalid_review" }, 400, origin);
            const previous = row.review && Array.isArray(row.review.items) ? row.review.items : [];
            const reviewed = items.map((it, i) => ({ suggested: previous[i]?.suggested || null, matched: previous[i]?.matched || null, typo: !!previous[i]?.typo, verdict: it.verdict, comment: String(it.comment ?? "").trim() }));
            const raw = reviewed.reduce((sum, it) => sum + (it.verdict === "correct" ? 1 : it.verdict === "partial" ? 0.5 : 0), 0);
            const incidents = Array.isArray(row.violations) ? row.violations.length : 0, rulePenalty = incidents >= 3 ? 4 : incidents >= 2 ? 1 : 0;
            // The administrator may waive the screen-change penalty (e.g. a notification, not cheating).
            const waived = body.waive_penalty === true && rulePenalty > 0, penalty = waived ? 0 : rulePenalty;
            const points = row.terminated ? 0 : Math.max(0, raw - penalty);
            const correct = reviewed.filter((it) => it.verdict === "correct").length;
            const review = { ...(row.review || {}), items: reviewed, penalty, rule_penalty: rulePenalty, waived, incidents, raw, reviewed_at: (/* @__PURE__ */ new Date()).toISOString(), reviewed_by: profileId };
            await sql`UPDATE public.acl_native_quiz_attempts SET review=${sql.json(review)}, review_status='final', points=${points}, score=${Math.floor(points)}, correct_count=${correct} WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${target}`;
            return reply({ success: true, points, total: given.length, correct, raw, penalty, waived }, 200, origin);
          }
          if (body?.action === "submit") {
            const [quiz2] = await sql`SELECT settings,questions FROM public.acl_native_quizzes WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
            const settings2 = decodeQuizJson(quiz2?.settings, {}), allQuestions = decodeQuizJson(quiz2?.questions, []);
            if (settings2.closed) return reply({ error: "quiz_closed" }, 403, origin);
            if (!settings2.published) return reply({ error: "quiz_not_released" }, 403, origin);
            if (!settings2.started) return reply({ error: "waiting_for_administrator" }, 403, origin);
            const [session2] = await sql`SELECT started_at,incidents,terminated FROM public.acl_native_quiz_sessions WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId}`;
            if (!session2) return reply({ error: "quiz_not_started" }, 403, origin);
            const questions2 = allQuestions.slice(0, Math.min(300, Math.max(1, Number(settings2.count) || 10)));
            const answers = body.answers;
            const count = session2.incidents.length, penalty = count >= 3 ? 4 : count >= 2 ? 1 : 0;
            const duration = Math.max(0, Math.round((Date.now() - new Date(session2.started_at).getTime()) / 1e3));
            if (isDiagnosis) {
              if (!Array.isArray(answers) || answers.length !== questions2.length || answers.some((x) => typeof x !== "string" || x.length > 1500)) return reply({ error: "invalid_answers" }, 400, origin);
              const typed = answers.map((x) => x.trim());
              const items = questions2.map((q, i) => ({ ...suggestDiagnosis(typed[i], q.keywords), verdict: null, comment: "" }));
              const suggestedCorrect = items.filter((it) => it.suggested === "correct").length;
              const review = { items, penalty, submitted_at: (/* @__PURE__ */ new Date()).toISOString() };
              const saved = await sql`INSERT INTO public.acl_native_quiz_attempts(course_id,quiz_key,profile_id,answers,score,total,violations,started_at,duration_seconds,correct_count,terminated,mistakes,review,review_status,points)
                VALUES (${courseId},${quizKey},${profileId},${sql.json(typed)},0,${questions2.length},${sql.json(session2.incidents)},${session2.started_at},${duration},${suggestedCorrect},${session2.terminated},'[]'::jsonb,${sql.json(review)},'pending',NULL)
                ON CONFLICT DO NOTHING RETURNING total`;
              if (!saved.length) return reply({ error: "attempt_already_completed" }, 409, origin);
              return reply({ success: true, pending_review: true, total: questions2.length, terminated: session2.terminated, duration_seconds: duration, violations: count }, 200, origin);
            }
            if (!Array.isArray(answers) || answers.length !== questions2.length || answers.some((x) => !Number.isInteger(x) || x < -1 || x > 3)) return reply({ error: "invalid_answers" }, 400, origin);
            const correct = questions2.reduce((sum, q, i) => sum + Number(answers[i] === q.correct), 0);
            const mistakes = questions2.map((q, i) => answers[i] === q.correct ? null : { question: i + 1, question_text: q.text, selected: answers[i], correct: q.correct }).filter(Boolean);
            const score = session2.terminated ? 0 : Math.max(0, correct - penalty);
            const saved = await sql`INSERT INTO public.acl_native_quiz_attempts(course_id,quiz_key,profile_id,answers,score,total,violations,started_at,duration_seconds,correct_count,terminated,mistakes,points)
              VALUES (${courseId},${quizKey},${profileId},${sql.json(answers)},${score},${questions2.length},${sql.json(session2.incidents)},${session2.started_at},${duration},${correct},${session2.terminated},${sql.json(mistakes)},${score})
              ON CONFLICT DO NOTHING RETURNING score,total`;
            if (!saved.length) return reply({ error: "attempt_already_completed" }, 409, origin);
            return reply({ success: true, score, total: questions2.length, correct, penalty, terminated: session2.terminated, duration_seconds: duration, violations: count }, 200, origin);
          }
          return reply({ error: "invalid_action" }, 400, origin);
        }
        const [quiz] = await sql`SELECT settings,questions FROM public.acl_native_quizzes WHERE course_id=${courseId} AND quiz_key=${quizKey}`;
        const [attempt] = await sql`SELECT score,total,points,review_status,review,completed_at,duration_seconds,terminated,correct_count,jsonb_array_length(coalesce(violations,'[]'::jsonb)) AS incidents FROM public.acl_native_quiz_attempts WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId}`;
        const [session] = await sql`SELECT started_at,incidents,terminated FROM public.acl_native_quiz_sessions WHERE course_id=${courseId} AND quiz_key=${quizKey} AND profile_id=${profileId}`;
        const defaults = quizKey === "test-ecg" ? { count: 1, seconds: 300 } : isDiagnosis ? { count: 15, seconds: 180 } : quizKey === "halfway" ? { count: 10, seconds: 60 } : { count: 15, seconds: 60 };
        const settings = { ...defaults, published: false, order: "manual", title: QUIZ_KINDS[quizKey].title, ...decodeQuizJson(quiz?.settings, {}) };
        const questions = decodeQuizJson(quiz?.questions, []);
        const kind = QUIZ_KINDS[quizKey].kind;
        if (admin) {
          const results = await sql`SELECT a.profile_id,coalesce(p.payload->>'full_name',p.payload->>'display_name','ACL Member') AS name,a.score,a.total,a.points,a.review_status,a.review,a.correct_count,a.duration_seconds,a.terminated,a.violations,a.mistakes,a.answers,a.started_at,a.completed_at
            FROM public.acl_native_quiz_attempts a LEFT JOIN public.profiles p ON p.id=a.profile_id
            WHERE a.course_id=${courseId} AND a.quiz_key=${quizKey} ORDER BY a.terminated ASC,a.score DESC,a.duration_seconds ASC NULLS LAST,a.completed_at ASC`;
          const ongoing = await sql`SELECT s.profile_id,coalesce(p.payload->>'full_name',p.payload->>'display_name','ACL Member') AS name,s.started_at,s.incidents,s.terminated
            FROM public.acl_native_quiz_sessions s LEFT JOIN public.profiles p ON p.id=s.profile_id
            WHERE s.course_id=${courseId} AND s.quiz_key=${quizKey} AND NOT EXISTS(SELECT 1 FROM public.acl_native_quiz_attempts a WHERE a.course_id=s.course_id AND a.quiz_key=s.quiz_key AND a.profile_id=s.profile_id) ORDER BY s.started_at DESC`;
          return reply({ admin: true, quiz: quizKey, kind, room_locked: roomLocked, settings, questions, attempt: attempt || null, results, ongoing }, 200, origin);
        }
        const publicAttempt = (a) => {
          if (!a) return null;
          const pending = kind === "diagnosis" && a.review_status !== "final";
          const out = { score: pending ? null : a.score, total: a.total, points: pending ? null : a.points, review_status: a.review_status || null, completed_at: a.completed_at, duration_seconds: a.duration_seconds, terminated: a.terminated };
          if (kind === "diagnosis" && !pending) out.feedback = (a.review?.items || []).map((it) => ({ verdict: it.verdict, comment: it.comment || "" }));
          // How the score was reached, so "Correct" next to "0 / 1" is never unexplained.
          if (!pending) {
            const incidents = Number(a.incidents) || 0;
            const raw = kind === "diagnosis" ? (a.review?.items || []).reduce((sum, it) => sum + (it.verdict === "correct" ? 1 : it.verdict === "partial" ? 0.5 : 0), 0) : Number(a.correct_count) || 0;
            const rulePenalty = incidents >= 3 ? 4 : incidents >= 2 ? 1 : 0;
            const waived = kind === "diagnosis" && a.review?.waived === true;
            out.breakdown = { raw, incidents, penalty: a.terminated ? null : waived ? 0 : rulePenalty, waived };
          }
          return out;
        };
        const stripped = (q) => {
          if (kind === "diagnosis") {
            const { model_answer, keywords, explanation, ...rest } = q;
            return rest;
          }
          const { correct, explanation, ...rest } = q;
          return rest;
        };
        const sessionInfo = session ? { started_at: session.started_at, incidents: session.incidents.length, terminated: session.terminated } : null;
        const base = { admin: false, quiz: quizKey, kind, room_locked: roomLocked, attempt: publicAttempt(attempt) };
        if (settings.closed) return reply({ ...base, closed: true, settings: { published: false, closed: true, title: settings.title, ecg_locked: settings.ecg_locked === true }, questions: [] }, 200, origin);
        if (!settings.published) return reply({ ...base, settings: { published: false, title: settings.title, ecg_locked: settings.ecg_locked === true }, questions: [] }, 200, origin);
        if (!settings.started) return reply({ ...base, waiting_room: true, settings: { published: true, started: false, title: settings.title, seconds: settings.seconds, count: settings.count, ecg_locked: settings.ecg_locked === true }, questions: [], session: sessionInfo }, 200, origin);
        return reply({ ...base, room_locked: roomLocked && !settings.started, settings, questions: questions.slice(0, Math.max(1, Number(settings.count) || 10)).map(stripped), session: sessionInfo }, 200, origin);
      }
      if (url.pathname === "/learning/course/edit") {
        if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405, origin);
        if (links[0].role !== "admin") return reply({ error: "admin_required" }, 403, origin);
        const rawLength = Number(request.headers.get("content-length") || 0);
        if (rawLength > 65536) return reply({ error: "request_too_large" }, 413, origin);
        let body;
        try {
          body = await request.json();
        } catch {
          return reply({ error: "invalid_json" }, 400, origin);
        }
        const courseId = body?.module_id, action = body?.action, args = body?.args || {};
        if (typeof courseId !== "string" || !/^basic-special-[a-z0-9-]{20,80}$/.test(courseId)) return reply({ error: "invalid_course" }, 400, origin);
        if (!["save_session", "save_item", "delete_session", "delete_item"].includes(action)) return reply({ error: "unsupported_action" }, 400, origin);
        const course = await sql`SELECT id FROM public.modules WHERE id=${courseId} AND payload->>'is_special_course'='true' LIMIT 1`;
        if (!course.length) return reply({ error: "course_not_found" }, 404, origin);
        const isSession = action.endsWith("session"), table2 = isSession ? "special_course_sessions" : "special_course_content";
        const id = typeof args.id === "string" ? args.id : null;
        if (action.startsWith("delete_")) {
          if (!id) return reply({ error: "missing_id" }, 400, origin);
          if (isSession) {
            const children = await sql`SELECT COUNT(*)::int AS count FROM public.special_course_content WHERE payload->>'session_id'=${id} AND payload->>'module_id'=${courseId}`;
            if (children[0].count > 0) return reply({ error: "room_not_empty" }, 409, origin);
            await sql`DELETE FROM public.special_course_sessions WHERE id=${id} AND payload->>'module_id'=${courseId}`;
          } else {
            await sql`DELETE FROM public.special_course_content WHERE id=${id} AND payload->>'module_id'=${courseId}`;
          }
          return reply({ success: true }, 200, origin);
        }
        const fields = isSession ? ["title", "session_number", "display_order", "is_active", "is_locked"] : ["title", "subtitle", "url", "session_id", "item_type", "display_order", "is_active", "cover_image_url"];
        const patch = {};
        for (const field of fields) if (Object.prototype.hasOwnProperty.call(args, field)) patch[field] = args[field];
        if (isSession) {
          if (typeof patch.title !== "string" || !patch.title.trim() || !Number.isInteger(Number(patch.session_number)) || Number(patch.session_number) < 1) return reply({ error: "invalid_session" }, 400, origin);
        } else {
          if (typeof patch.title !== "string" || !patch.title.trim() || typeof patch.session_id !== "string") return reply({ error: "invalid_item" }, 400, origin);
          const parent = await sql`SELECT id FROM public.special_course_sessions WHERE id=${patch.session_id} AND payload->>'module_id'=${courseId}`;
          if (!parent.length) return reply({ error: "invalid_session" }, 400, origin);
          if (patch.url && typeof patch.url === "string" && patch.url !== "#" && !/^https:\/\//i.test(patch.url)) return reply({ error: "invalid_url" }, 400, origin);
        }
        if (patch.title.length > 250) return reply({ error: "title_too_long" }, 400, origin);
        if (id) {
          const rows = isSession ? await sql`UPDATE public.special_course_sessions SET payload=payload||${JSON.stringify({ ...patch, updated_at: (new Date()).toISOString() })}::jsonb WHERE id=${id} AND payload->>'module_id'=${courseId} RETURNING payload` : await sql`UPDATE public.special_course_content SET payload=payload||${JSON.stringify({ ...patch, updated_at: (new Date()).toISOString() })}::jsonb WHERE id=${id} AND payload->>'module_id'=${courseId} RETURNING payload`;
          if (!rows.length) return reply({ error: "record_not_found" }, 404, origin);
          return reply({ success: true, item: rows[0].payload }, 200, origin);
        }
        const newId = crypto.randomUUID(), payload2 = { ...patch, id: newId, module_id: courseId, created_at: (new Date()).toISOString(), updated_at: (new Date()).toISOString() };
        if (isSession) await sql`INSERT INTO public.special_course_sessions(id,payload) VALUES (${newId},${JSON.stringify(payload2)}::jsonb)`;
        else await sql`INSERT INTO public.special_course_content(id,payload) VALUES (${newId},${JSON.stringify(payload2)}::jsonb)`;
        return reply({ success: true, item: payload2 }, 200, origin);
      }
      if (url.pathname === "/learning/forum") {
        const moduleId = url.searchParams.get("module") || "";
        if (!moduleId || moduleId.length > 150) return reply({ error: "invalid_module" }, 400, origin);
        const qs = await sql`SELECT payload FROM public.module_forum_questions WHERE payload->>'module_id'=${moduleId} ORDER BY payload->>'created_at' DESC`;
        const ids2 = qs.map((x) => x.payload.id);
        const answers = ids2.length ? await sql`SELECT payload FROM public.module_forum_answers WHERE payload->>'question_id'=ANY(${ids2}) ORDER BY payload->>'created_at'` : [];
        const likes = await sql`SELECT payload FROM public.module_forum_answer_likes`;
        const authors = [...new Set([...qs, ...answers].map((x) => x.payload.author_id).filter(Boolean))];
        const profiles = authors.length ? await sql`SELECT id,payload FROM public.profiles WHERE id=ANY(${authors})` : [];
        const names = new Map(profiles.map((x) => [x.id, x.payload]));
        const authorFor = ((p) => {
          const profile = names.get(p.author_id) || {};
          return { name: profile.display_name || profile.full_name || "ACL Member", anonymous: !!p.is_anonymous, admin: profile.role === "admin" };
        });
        return reply({ is_admin: links[0].role === "admin", questions: qs.map((x) => ({
          id: x.payload.id,
          body: x.payload.body,
          created_at: x.payload.created_at,
          author: authorFor(x.payload),
          answers: answers.filter((a) => a.payload.question_id === x.payload.id).map((a) => ({
            id: a.payload.id,
            body: a.payload.body,
            created_at: a.payload.created_at,
            author: authorFor(a.payload),
            verified: !!a.payload.is_admin_verified,
            likes: likes.filter((l) => l.payload.answer_id === a.payload.id).length,
            liked_by_me: false
          }))
        })) }, 200, origin);
      }
      if (url.pathname === "/learning/course") {
        const courseId = url.searchParams.get("course");
        if (!courseId || !/^basic-special-[a-z0-9-]{20,80}$/.test(courseId))
          return reply({ error: "invalid_course" }, 400, origin);
        const courses = await sql`SELECT payload FROM public.modules WHERE id=${courseId} AND payload->>'is_special_course'='true' LIMIT 1`;
        if (!courses.length) return reply({ error: "course_not_found" }, 404, origin);
        const sessions = await sql`SELECT CASE WHEN jsonb_typeof(payload)='array' THEN payload->0 ELSE payload END AS payload FROM public.special_course_sessions WHERE (CASE WHEN jsonb_typeof(payload)='array' THEN payload->0 ELSE payload END)->>'module_id'=${courseId} ORDER BY (CASE WHEN jsonb_typeof(payload)='array' THEN payload->0 ELSE payload END)->>'display_order'`;
        const items = await sql`SELECT CASE WHEN jsonb_typeof(payload)='array' THEN payload->0 ELSE payload END AS payload FROM public.special_course_content WHERE (CASE WHEN jsonb_typeof(payload)='array' THEN payload->0 ELSE payload END)->>'module_id'=${courseId} ORDER BY (CASE WHEN jsonb_typeof(payload)='array' THEN payload->0 ELSE payload END)->>'display_order'`;
        const seats = await sql`SELECT s.user_id,s.seat_number,s.payload,p.payload AS profile
          FROM public.special_course_seats s LEFT JOIN public.profiles p ON p.id=s.user_id
          WHERE s.module_id=${courseId} ORDER BY s.seat_number`;
        const attendance = await sql`SELECT user_id,attendance_slot,payload FROM public.ecg_attendance_records WHERE module_id=${courseId}`;
        const reviews = await sql`SELECT user_id,attendance_slot,status FROM public.ecg_attendance_reviews WHERE module_id=${courseId}`;
        const reviewByUser = new Map();
        for (const review of reviews) {
          if (!reviewByUser.has(review.user_id)) reviewByUser.set(review.user_id, new Map());
          reviewByUser.get(review.user_id).set(Number(review.attendance_slot), review.status);
        }
        const roomBySlot = new Map(sessions.map((row) => [Number(row.payload.session_number), row.payload]));
        const attendanceByUser = new Map();
        for (const entry of attendance) {
          if (!attendanceByUser.has(entry.user_id)) attendanceByUser.set(entry.user_id, new Map());
          attendanceByUser.get(entry.user_id).set(Number(entry.attendance_slot), entry.payload);
        }
        const statusFor = ((record, room) => {
          if (!record) return room?.lecture_ended_at ? "red" : null;
          if (room?.lecture_started_at && record.checked_at && new Date(record.checked_at) > new Date(room.lecture_started_at)) return "orange";
          if (record.checked_out_at && (!room?.lecture_ended_at || new Date(record.checked_out_at) < new Date(room.lecture_ended_at))) return "orange";
          if (room?.lecture_ended_at && !record.checked_out_at) return "orange";
          return "green";
        });
        const memberRows = seats.map((seat) => ({
          seat_number: seat.seat_number,
          user_id: seat.user_id,
          name: seat.profile?.display_name || seat.profile?.full_name || seat.profile?.name || "ACL Member",
          gender: seat.payload?.gender || seat.profile?.gender || null,
          is_you: seat.user_id === links[0].profile_id,
          stars: Number(seat.payload?.stars || 0),
          asked: !!seat.payload?.asked_at,
          suspended: !!seat.payload?.suspended_at,
          attendance: [1, 2, 3, 4].map((slot) => {
            const record = attendanceByUser.get(seat.user_id)?.get(slot);
            const room = roomBySlot.get(slot);
            return {
              slot,
              status: reviewByUser.get(seat.user_id)?.get(slot) || record?.status || statusFor(record, room),
              checked_in_at: record?.checked_at || null,
              checked_out_at: record?.checked_out_at || null
            };
          })
        }));
        return reply({
          course: { ...courses[0].payload, logo_url: courses[0].payload.special_logo_url },
          sessions: sessions.map((row) => row.payload),
          items: items.map((row) => row.payload),
          candidate_name: links[0].full_name || "ACL Member",
          admin: links[0].role === "admin",
          hall: { capacity: 200, occupied: memberRows.length, members: memberRows, rooms: sessions.map((row) => row.payload), admin: links[0].role === "admin" }
        }, 200, origin);
      }
      if (url.pathname === "/learning/modules") {
        const rows = await sql`SELECT payload FROM public.modules WHERE payload->>'edition' = 'basic' ORDER BY payload->>'title'`;
        return reply({ modules: rows.map((r) => r.payload).filter((m) => m.is_special_course !== true) }, 200, origin);
      }
      if (url.pathname === "/learning/attempts") {
        const rows = await sql`SELECT payload FROM public.quiz_attempts WHERE payload->>'user_id' = ${links[0].profile_id} LIMIT 1000`;
        return reply({ attempts: rows.map((r) => r.payload) }, 200, origin);
      }
      if (url.pathname === "/learning/hall-poll") {
        // Live questions in the Visitors' Hall (see hall-live.js).
        let adminCache = null;
        const isAdmin = async () => {
          if (adminCache === null) {
            const [owner] = await sql`SELECT 1 FROM acl_migration.member_identity_map WHERE legacy_user_id::text=${String(links[0].profile_id)} AND lower(email)='drmohamedalaa90@gmail.com' LIMIT 1`;
            adminCache = links[0].role === "admin" && !!owner;
          }
          return adminCache;
        };
        return await handleHallPoll({ request, url, sql, links, env, origin, reply, isAdmin });
      }
      if (url.pathname === "/learning/live-event") {
        const [owner] = await sql`SELECT 1 FROM acl_migration.member_identity_map WHERE legacy_user_id::text=${String(links[0].profile_id)} AND lower(email)='drmohamedalaa90@gmail.com' LIMIT 1`;
        const isAdmin = async () => links[0].role === "admin" && !!owner;
        return await handleEventAdmin({ request, url, sql, env, origin, reply, links, isAdmin });
      }
      if (url.pathname === "/learning/special-courses" && request.method === "POST") {
        // Members unlock a special course with its passcode and receive a unique theater seat.
        let body;
        try {
          body = await request.json();
        } catch {
          return reply({ error: "invalid_json" }, 400, origin);
        }
        if (body?.action !== "unlock") return reply({ error: "unsupported_action" }, 400, origin);
        const moduleId = String(body.module_id || ""), passcode = String(body.passcode ?? ""), gender = String(body.gender || "").toLowerCase();
        if (!/^basic-special-[a-z0-9-]{20,80}$/.test(moduleId)) return reply({ error: "invalid_course" }, 400, origin);
        if (!["male", "female"].includes(gender)) return reply({ error: "choose_gender", message: "Choose male or female first." }, 400, origin);
        if (passcode.length > 100) return reply({ error: "incorrect_passcode", message: "Incorrect passcode" }, 403, origin);
        const [courseRow] = await sql`SELECT payload FROM public.modules WHERE id=${moduleId} AND payload->>'is_special_course'='true' AND payload->>'status'='published' AND coalesce(payload->>'is_active','true')<>'false' LIMIT 1`;
        if (!courseRow) return reply({ error: "course_not_available", message: "This special course is not available." }, 404, origin);
        const course = courseRow.payload, userId = String(links[0].profile_id);
        if (course.passcode_required !== false && course.passcode_hash) {
          const ok = await bcrypt.compare(passcode, String(course.passcode_hash).replace(/^\$2b\$/, "$2a$")).catch(() => false);
          if (!ok) return reply({ error: "incorrect_passcode", message: "Incorrect passcode" }, 403, origin);
        }
        const SEAT_CAPACITY = 200;
        const seat = await sql.begin(async (tx) => {
          await tx`SELECT pg_advisory_xact_lock(hashtext(${"acl-seat:" + moduleId}))`;
          const [existing] = await tx`SELECT seat_number FROM public.special_course_seats WHERE module_id=${moduleId} AND user_id=${userId}`;
          if (existing) {
            await tx`UPDATE public.special_course_seats SET payload=payload||${sql.json({ gender })} WHERE module_id=${moduleId} AND user_id=${userId}`;
            return existing.seat_number;
          }
          const [next] = await tx`SELECT coalesce(max(seat_number),0)+1 AS n FROM public.special_course_seats WHERE module_id=${moduleId}`;
          if (next.n > SEAT_CAPACITY) return null;
          const payload = { module_id: moduleId, user_id: userId, seat_number: next.n, gender, stars: 0, assigned_at: (/* @__PURE__ */ new Date()).toISOString() };
          await tx`INSERT INTO public.special_course_seats(module_id,user_id,seat_number,payload) VALUES (${moduleId},${userId},${next.n},${sql.json(payload)})`;
          return next.n;
        });
        if (!seat) return reply({ error: "course_full", message: "All 200 seats in this course are taken." }, 409, origin);
        return reply({ ok: true, seat_number: seat, gender, launch_path: course.launch_path || "basic-special-course.html?edition=basic&course=" + moduleId }, 200, origin);
      }
      if (url.pathname === "/learning/special-courses") {
        const courses = await sql`SELECT payload FROM public.modules WHERE payload->>'edition'='basic' AND payload->>'is_special_course'='true'`;
        const seats = await sql`SELECT module_id,seat_number FROM public.special_course_seats WHERE user_id=${links[0].profile_id}`;
        return reply({ courses: courses.map((row) => {
          const course = row.payload;
          const seat = seats.find((item) => item.module_id === course.id);
          return { ...course, released: course.status === "published", has_access: !!seat || links[0].role === "admin", seat_number: seat?.seat_number || null, logo_url: course.special_logo_url || null };
        }) }, 200, origin);
      }
      if (url.pathname === "/ecg/rooms") {
        const rooms = await sql`SELECT payload FROM public.special_course_sessions ORDER BY payload->>'created_at' NULLS LAST`;
        return reply({ rooms: rooms.map((r) => r.payload) }, 200, origin);
      }
      if (url.pathname === "/ecg/hall") {
        const seats = await sql`
          SELECT s.seat_number, s.user_id, p.payload->>'full_name' AS full_name,
                 p.payload->>'display_name' AS display_name
          FROM public.special_course_seats s
          LEFT JOIN public.profiles p ON p.id = s.user_id
          ORDER BY s.seat_number
        `;
        return reply({ capacity: 200, occupied: seats.length, seats }, 200, origin);
      }
      if (url.pathname === "/admin/students") {
        if (links[0].role !== "admin") return reply({ error: "forbidden" }, 403, origin);
        const students = await sql`
          SELECT id, payload->>'full_name' AS full_name,
                 payload->>'academic_year' AS academic_year,
                 payload->>'role' AS role,
                 payload->>'xp' AS xp,
                 payload->>'account_status' AS account_status,
                 payload->>'username' AS username,
                 payload->>'email' AS email,
                 payload->>'phone_e164' AS phone_e164,
                 payload->>'institution' AS institution,
                 payload->>'avatar_url' AS avatar_url,
                 payload->>'created_at' AS created_at,
                 payload->>'updated_at' AS updated_at,
                 payload->>'last_seen_at' AS last_seen_at
          FROM public.profiles ORDER BY payload->>'full_name' LIMIT 500
        `;
        return reply({ students, count: students.length }, 200, origin);
      }
      if (url.pathname === "/admin/learning-summary") {
        if (links[0].role !== "admin") return reply({ error: "forbidden" }, 403, origin);
        const [summary] = await sql`
          SELECT
          (SELECT COUNT(*)::int FROM public.profiles) AS profiles,
          (SELECT COUNT(*)::int FROM public.quiz_attempts) AS quiz_attempts,
          (SELECT COUNT(*)::int FROM public.ecg_attendance_records) AS attendance_records,
          (SELECT COUNT(*)::int FROM public.special_course_seats) AS hall_seats
        `;
        return reply({ summary }, 200, origin);
      }
      // Sliding sign-in: a remembered password sign-in older than a day is renewed for another
      // 30 days whenever the member uses ACL, as long as the account is still active.
      let refreshed_token, expires_in;
      const remembered = payload.remember === true || Number(payload.exp || 0) - Number(payload.iat || 0) > 86400;
      if (legacyProfileId && remembered && Number(payload.iat || 0) < Math.floor(Date.now() / 1e3) - 86400) {
        const [active] = await sql`SELECT 1 FROM acl_migration.member_identity_map
          WHERE legacy_user_id::text = ${legacyProfileId} AND coalesce(account_status, 'active') = 'active' LIMIT 1`;
        if (active) {
          expires_in = 30 * 86400;
          refreshed_token = await new SignJWT({ acl_profile_id: legacyProfileId, auth_method: "legacy", remember: true }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer("acl-neon-api").setAudience("acl-web").setSubject(legacyProfileId).setIssuedAt().setExpirationTime(Math.floor(Date.now() / 1e3) + expires_in).sign(new TextEncoder().encode(env.AUTH_SESSION_SECRET));
        }
      }
      return reply({
        authenticated: true,
        linked: true,
        ...(refreshed_token ? { refreshed_token, expires_in } : {}),
        profile: {
          id: links[0].profile_id,
          full_name: links[0].full_name,
          role: links[0].role
        }
      }, 200, origin);
    } catch (error) {
      console.error("ACL API error", error?.message);
      const code = error?.code || "";
      const category = ["42P01", "42703", "3F000"].includes(code) ? "schema_mismatch" : ["28P01", "28000"].includes(code) ? "database_auth_failed" : ["3D000"].includes(code) ? "database_not_found" : ["ENOTFOUND", "ETIMEDOUT", "ECONNREFUSED", "CONNECT_TIMEOUT"].includes(code) ? "database_unreachable" : "database_error";
      return reply({ error: "internal_error", category, code: /^[A-Z0-9]{5}$/.test(code) ? code : void 0 }, 500, origin);
    } finally {
      await sql.end();
    }
  }
};
export { HallLive };
export default index_default;
