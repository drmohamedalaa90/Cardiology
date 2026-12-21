// Live questions in the Visitors' Hall of a special course (members sign in with ACL).
// The engine is shared with public live events: see acl-live-core.js.
import { supabaseClient } from "./supabase-client.js";
import { startLive } from "./acl-live-core.js?v=20261221b";

const API = "https://acl-neon-api.drmohamedalaa90.workers.dev";
const courseId = new URLSearchParams(location.search).get("course") || "";

async function tokens() {
  const list = [];
  for (const t of [sessionStorage.getItem("aclLegacyToken"), localStorage.getItem("aclLegacyToken")]) if (t && !list.includes(t)) list.push(t);
  try {
    const s = (await supabaseClient.auth.getSession())?.data?.session;
    const t = s?.access_token || s?.accessToken;
    if (t && !list.includes(t)) list.push(t);
  } catch {}
  return list;
}

async function api(method, body, query = "") {
  const list = await tokens();
  if (!list.length) throw Object.assign(new Error("Please sign in to ACL first."), { code: "signed_out" });
  for (const token of list) {
    let r;
    try {
      r = await fetch(API + "/learning/hall-poll" + (method === "GET" ? "?module=" + encodeURIComponent(courseId) + query : ""), {
        method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: method === "POST" ? JSON.stringify({ module_id: courseId, ...body }) : undefined
      });
    } catch {
      throw Object.assign(new Error("Could not connect to ACL. Check your internet connection."), { code: "offline" });
    }
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 || data.linked === false) continue;
    if (!r.ok) throw Object.assign(new Error(data.message || "Something went wrong (HTTP " + r.status + ")."), { code: data.error || "http_" + r.status });
    return data;
  }
  throw Object.assign(new Error("Your sign-in has expired. Please sign in again."), { code: "signed_out" });
}

function mountAdminEntry(openConsole) {
  const summary = document.querySelector("#scpHallSection > summary");
  if (!summary || document.getElementById("hlpOpenConsole")) return;
  const b = document.createElement("button");
  b.id = "hlpOpenConsole"; b.type = "button"; b.className = "hlp-hall-btn"; b.textContent = "🗳 Live questions";
  b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openConsole(); });
  summary.insertBefore(b, document.getElementById("scpResetAsked") || null);
}

async function init() {
  if (!/^basic-special-[a-z0-9-]{20,80}$/.test(courseId)) return;
  try {
    await startLive({ api, key: courseId, mediaToken: async () => (await tokens())[0] || "", mountAdminEntry, sessionWord: "SESSION",
      headerLinks: '<a class="hlp-head-link" href="live-admin.html">🌐 Public events</a>' });
  } catch (e) {
    // Not unlocked yet, or signed out: stay quiet. Temporary network trouble: try again later.
    if (e.code === "offline") setTimeout(init, 30000);
  }
}
void init();
