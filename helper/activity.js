import { fill } from "./name.js";
// Activity log (added 6 Dec 2026): a readable record of what Vesper and the app did, so problems can be traced.
// Keeps about 30 days (at most 1500 entries).
// Cloudflare allows 1,000 saves a day in STORE (free plan). On 30 Dec the log alone used most of them, and then nothing could be saved.
// So lines now wait in their own small object ("log", which has its own allowance) and go into STORE together, every 10 minutes at most.
const KEY = "activity", MAX = 1500, KEEP = 30 * 86400000;

export async function logAct(env, items) {
  if (!Array.isArray(items)) items = [items];
  items = items.filter(Boolean).map(x => ({ at: +x.at || Date.now(), k: String(x.k || "note").slice(0, 20), t: String(x.t || "").slice(0, 600), s: String(x.s || "helper").slice(0, 10) }));
  if (!items.length) return;
  for (const x of items) if (x.t.includes("{{N")) x.t = await fill(env, x.t);
  try { if (env.DGRELAY) { await wait(env, "add", { items }); return; } } catch (e) { }
  try { await intoStore(env, items); } catch (e) { console.log("activity log failed", e && e.message); }
}
const wait = async (env, what, body) => (await env.DGRELAY.get(env.DGRELAY.idFromName("log")).fetch("https://log/alog/" + what, { method: "POST", body: JSON.stringify(body || {}) })).json();
const join = (a, b) => { const cut = Date.now() - KEEP; return a.concat(b).filter(x => x.at >= cut).sort((x, y) => x.at - y.at).slice(-MAX); };
async function intoStore(env, items) { await env.STORE.put(KEY, JSON.stringify(join((await env.STORE.get(KEY, "json")) || [], items))); }

// every minute (cron): move the waiting lines over when it's time. If STORE refuses, they stay waiting and it tries again in 10 minutes.
export async function dueLog(env, now = Date.now()) {
  if (!env.DGRELAY) return;
  const w = await wait(env, "take", { now }).catch(() => null); if (!w || !w.items || !w.items.length) return;
  try { await intoStore(env, w.items); } catch (e) { console.log("activity log kept waiting", e && e.message); return; }
  await wait(env, "done", { n: w.items.length }).catch(() => { });
}
// the waiting room itself; runs inside the "log" object (see dglab.js)
export async function logRoom(ctx, path, b) {
  const q = (await ctx.storage.get("q")) || [];
  if (path === "/alog/add") { await ctx.storage.put("q", q.concat(Array.isArray(b.items) ? b.items : []).slice(-1200)); return { ok: true }; }
  if (path === "/alog/peek") return { items: q };
  if (path === "/alog/take") {
    const last = (await ctx.storage.get("t")) || 0; if (!q.length || b.now - last < 600000) return { items: [] };
    await ctx.storage.put("t", b.now); return { items: q };
  }
  if (path === "/alog/done") { await ctx.storage.put("q", q.slice(+b.n || 0)); return { ok: true }; }
  return { ok: false };
}

export async function readAct(env) {
  const a = (await env.STORE.get(KEY, "json")) || []; if (!env.DGRELAY) return a;
  const w = await wait(env, "peek").catch(() => null); return w && w.items && w.items.length ? join(a, w.items) : a;
}

export async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
