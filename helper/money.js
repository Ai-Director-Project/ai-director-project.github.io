// WHAT IT COSTS (30 Dec, he: show the credit left and what yesterday used, in Australian dollars, and say when it runs out).
// OpenRouter only gives the account balance to a management key (which could also create and delete keys), so we don't use one:
// he types the balance shown on OpenRouter after a top-up, and this counts down from there using the normal key's own
// all-time usage (GET /key). Grok's chat cost comes from the exact cost xAI puts in each reply (its balance can't be read).
// Everything is kept in US dollars in KV "money"; only the display is converted.
import { pushAll } from "./push.js";
import { logAct } from "./activity.js";
const LOW = 2;   // US dollars
// "run out" means GLM was refused for credit in the last hour, and since any balance typed in. A top-up clears it by itself (31 Dec:
// it used to stay on until a balance was typed, so the app kept saying GLM had run out while it was answering).
const isOut = (m, at, now) => at > Math.max(m.bal ? m.bal.at : 0, now - 3600000);
const day = t => new Date(t).toLocaleDateString("en-CA", { timeZone: "Australia/Melbourne" });
const load = async env => (await env.STORE.get("money", "json")) || { days: {} };
const save = (env, m) => { const k = Object.keys(m.days).sort(); while (k.length > 40) delete m.days[k.shift()]; return env.STORE.put("money", JSON.stringify(m)); };

export function left(m) { return m.bal && typeof m.use === "number" ? Math.max(0, m.bal.usd - Math.max(0, m.use - m.bal.use)) : null; }

async function refresh(env, m, now) {
  const or = await env.STORE.get("or_key"); m.at = now; m.err = "";
  if (or) try {
    const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: "Bearer " + or }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error("OpenRouter said " + r.status);
    const u = +(await r.json()).data.usage; if (!isFinite(u)) throw new Error("no usage figure");
    const d = day(now), t = m.days[d] || (m.days[d] = {});
    // the first reading of a new day (within half an hour of midnight) closes yesterday and opens today
    if (typeof t.s !== "number") {
      const p = m.days[day(now - 86400000)], ok = typeof m.use === "number" && now - m.useAt < 3 * 3600000;
      if (ok && p && typeof p.s === "number") p.e = u;
      t.s = ok || typeof m.use !== "number" ? u : m.use; if (!ok) t.part = 1;
    }
    t.e = u; m.use = u; m.useAt = now;
  } catch (e) { m.err = String(e.message || e).slice(0, 80); }
  if (!m.rateAt || now - m.rateAt > 20 * 3600000) try {
    const j = await (await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD", { signal: AbortSignal.timeout(8000) })).json();
    if (j.rates && j.rates.AUD > 0.8 && j.rates.AUD < 3) { m.rate = j.rates.AUD; m.rateAt = now; }
  } catch (e) { }
}

export async function dueMoney(env, now = Date.now()) {
  const m = await load(env), nd = day(now) !== day(m.at || 0);
  if (!nd && now - (m.at || 0) < 30 * 60000) return;
  await refresh(env, m, now);
  const l = left(m), h = +new Date(now).toLocaleString("en-AU", { timeZone: "Australia/Melbourne", hour: "2-digit", hour12: false }), o402 = +(await env.STORE.get("or402")) || 0;
  const out = isOut(m, o402, now), lvl = out || (l !== null && l < 0.15) ? "empty" : l !== null && l < LOW ? "low" : "";
  if (!lvl && m.told === "empty" && m.use > (m.toldUse || 0)) m.told = "";   // working again since: the next time it runs out is news
  if (lvl && m.told !== lvl && !(lvl === "low" && m.told === "empty") && h >= 8 && h < 21) {
    m.told = lvl; m.toldUse = m.use || 0;
    const amt = l === null ? "" : " (about " + (m.rate ? "A$" + (l * m.rate).toFixed(2) : "US$" + l.toFixed(2)) + " left)";
    try { await pushAll(env, { title: "Planner", body: lvl === "empty" ? "Credit has run out" + (out ? "" : amt) : "Credit is getting low" + amt, id: "credit" }); await logAct(env, { k: "message", t: "Told {{N}}: credit " + lvl + amt }); } catch (e) { }
  }
  await save(env, m);
}

// Grok's cost for one reply (ticks: 10,000,000,000 to a US dollar)
export const ticks = j => { const t = j && j.usage && +j.usage.cost_in_usd_ticks; return t > 0 ? t / 1e10 : 0; };
export async function addGrok(env, usd, d = day(Date.now())) { if (!(usd > 0 && usd < 50) || !/^\d{4}-\d\d-\d\d$/.test(d)) return; const m = await load(env), t = m.days[d] || (m.days[d] = {}); t.g = (t.g || 0) + usd; await save(env, m); }

export async function moneyRoute(path, req, env, reply) {
  if (path === "/money/balance" && req.method === "POST") {
    const usd = +(await req.json().catch(() => ({}))).usd; if (!(usd >= 0 && usd < 10000)) return reply({ error: "not an amount" }, 400);
    const m = await load(env), now = Date.now(); await refresh(env, m, now);
    if (m.err || typeof m.use !== "number") return reply({ error: m.err || "no OpenRouter key on the helper" }, 502);
    m.bal = { usd, use: m.use, at: now }; m.told = ""; await save(env, m);
  } else if (path === "/money/grok" && req.method === "POST") {
    const b = await req.json().catch(() => ({})); for (const [d, v] of Object.entries(b.days || {}).slice(0, 5)) await addGrok(env, +v, d);
  } else if (!(path === "/money" && req.method === "GET")) return null;
  const m = await load(env), now = Date.now(), y = day(now - 86400000), view = d => { const t = m.days[d]; return t ? { glm: typeof t.s === "number" ? Math.max(0, t.e - t.s) : null, grok: t.g || 0, part: !!t.part } : null; };
  return reply({ left: left(m), rate: m.rate || 0, today: view(day(now)), yest: view(y), yday: y, at: m.useAt || 0, err: m.err || "", out: isOut(m, +(await env.STORE.get("or402")) || 0, now) });
}
