// How the pages reach the member database.
// Neon's data service leaves out a header browsers need on many answers, so requests go through the
// ACL server (worker/src/data-gate.js), which always sends it.
// - Reading: ACL server; if it cannot be reached, straight to Neon.
// - Saving: ACL server only and never sent twice, so nothing is saved double.
// - The checks an open course room repeats every 1.5 s: straight to Neon first, ACL server as backup.
//   Hundreds of phones repeating them would use up the server's daily allowance.
const REPEATED = new Set(["rpc/acl_special_course_hall", "rpc/acl_course_vote_state"]);
const DIRECT_TRIES = 3;
const DATA_GATE = "https://acl-neon-api.drmohamedalaa90.workers.dev/data";

export function createDataFetch({ directUrl, gateUrl = DATA_GATE, send = (...args) => fetch(...args) }) {
  return async function dataFetch(input, init = {}) {
    const address = String(input?.url || input);
    if (!address.startsWith(directUrl + "/")) return send(input, init);
    const rest = address.slice(directUrl.length + 1);
    const viaGate = gateUrl + "/" + rest;
    const aborted = () => init.signal?.aborted;

    if (REPEATED.has(rest.split("?")[0])) {
      for (let i = 0; i < DIRECT_TRIES; i++) {
        try { return await send(address, init); } catch (error) { if (aborted()) throw error; }
      }
      return send(viaGate, init);
    }

    const reading = ["GET", "HEAD"].includes(String(init.method || "GET").toUpperCase());
    if (!reading) return send(viaGate, init);
    try {
      const answer = await send(viaGate, init);
      if (answer.status !== 502) return answer;
    } catch (error) { if (aborted()) throw error; }
    return send(address, init);
  };
}
