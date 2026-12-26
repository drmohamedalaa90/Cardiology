// Member data gate: passes the pages' database requests to the Neon Data API.
// Why: the Data API leaves out the CORS header on many answers, and browsers then block them.
// The member's own token is passed on untouched, so Neon still decides who may see or change what.
// One fixed destination, a short list of headers, no cookies, nothing logged.
const DATA_API = "https://ep-mute-sky-zantnre1.apirest.c-2.eu-west-2.aws.neon.tech/neondb/rest/v1";
export const DATA_PREFIX = "/data/";
const METHODS = new Set(["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE"]);
const NAME = /^(rpc\/)?[A-Za-z_][A-Za-z0-9_]{0,80}$/;
const SEND = ["authorization", "accept", "accept-profile", "content-profile", "content-type", "prefer", "range", "range-unit", "x-client-info", "x-neon-client-info"];
const RETURN = ["content-type", "content-range", "preference-applied", "retry-after"];
const MAX_BODY = 12 * 1024 * 1024;

function cors(origin) {
  return { "Access-Control-Allow-Origin": origin, "Cache-Control": "no-store", "Vary": "Origin" };
}
function refuse(status, message, origin) {
  // Same shape as a database error, so the pages show it like any other.
  return new Response(JSON.stringify({ message, code: "ACL_GATE", details: null, hint: null }), {
    status, headers: { ...(origin ? cors(origin) : {}), "Content-Type": "application/json" }
  });
}

export async function handleDataGate(request, url, allowedOrigins, send = fetch) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigins.has(origin)) return refuse(403, "This website may not use the ACL data service.", "");
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      ...cors(origin),
      "Access-Control-Allow-Methods": [...METHODS].join(", "),
      "Access-Control-Allow-Headers": [...SEND, "apikey"].join(", "),
      "Access-Control-Max-Age": "7200"
    } });
  }
  if (!METHODS.has(request.method)) return refuse(405, "Method not allowed.", origin);
  const name = url.pathname.startsWith(DATA_PREFIX) ? url.pathname.slice(DATA_PREFIX.length) : "";
  if (!NAME.test(name)) return refuse(404, "Unknown data address.", origin);
  if (!/^Bearer \S+$/.test(request.headers.get("Authorization") || "")) return refuse(401, "Please sign in again.", origin);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return refuse(413, "This request is too large.", origin);

  const headers = new Headers();
  for (const key of SEND) { const value = request.headers.get(key); if (value) headers.set(key, value); }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  let answer;
  try {
    const body = hasBody ? await request.arrayBuffer() : undefined;
    if (body && body.byteLength > MAX_BODY) return refuse(413, "This request is too large.", origin);
    answer = await send(`${DATA_API}/${name}${url.search}`, {
      method: request.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(25000)
    });
  } catch {
    return refuse(502, "The data service did not answer. Please try again.", origin);
  }
  if (answer.status >= 300 && answer.status < 400) return refuse(502, "The data service gave an unexpected answer.", origin);
  const out = new Headers({ ...cors(origin), "Access-Control-Expose-Headers": "content-range, preference-applied, retry-after" });
  for (const key of RETURN) { const value = answer.headers.get(key); if (value) out.set(key, value); }
  return new Response(answer.body, { status: answer.status, headers: out });
}
