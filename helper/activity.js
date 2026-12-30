import { fill } from "./name.js";
// Activity log (added 6 Dec 2026): a readable record of what Vesper and the app did, so problems can be traced.
// Keeps about 30 days (at most 1500 entries). Each turn or wake-up is written in one go to save storage writes.
const KEY = "activity", MAX = 1500, KEEP = 30 * 86400000;
// SHA-256 of a read-only token Claude uses to read the log (the token itself is not stored here).
export const READ_HASH = "e4895affab4012b4e4c4c06954ccbeae9a030b5bed6383dc1368e829c88abe0e";

export async function logAct(env, items) {
  if (!Array.isArray(items)) items = [items];
  items = items.filter(Boolean).map(x => ({ at: +x.at || Date.now(), k: String(x.k || "note").slice(0, 20), t: String(x.t || "").slice(0, 600), s: String(x.s || "helper").slice(0, 10) }));
  if (!items.length) return;
  for (const x of items) if (x.t.includes("{{N")) x.t = await fill(env, x.t);
  try {
    const a = (await env.STORE.get(KEY, "json")) || [];
    const cut = Date.now() - KEEP;
    const all = a.concat(items).filter(x => x.at >= cut).sort((x, y) => x.at - y.at).slice(-MAX);
    await env.STORE.put(KEY, JSON.stringify(all));
  } catch (e) { console.log("activity log failed", e && e.message); }
}

export async function readAct(env) { return (await env.STORE.get(KEY, "json")) || []; }

export async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
