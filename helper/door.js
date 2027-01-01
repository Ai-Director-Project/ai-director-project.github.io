// CLAUDE'S WAY IN (30 Dec): a private, read-only door he switches on in Settings. Off by default, and off again by itself after a day.
// It reads a fixed list of things and nothing else: never the chat, photos, clips, keys or codes, and it has no way to reach the Coyote,
// toys or key box. It can't change anything either: it can only leave a suggestion, which waits in the app until he taps Allow or No.
// It may also ask Grok or GLM for a test script (31 Dec), at most WRITES a day; the text goes back to Claude and is saved nowhere.
// The key itself is never in this public code, only its SHA-256. A new Claude chat makes a new key and replaces the hash.
import { sha256, logAct, readAct } from "./activity.js";
import { getLib } from "./director.js";
import { GLM, GLM_HOSTS } from "./ai.js";
import { addGrok, ticks } from "./money.js";
import { tidyScript, saveScript } from "./play.js";
const DOOR_HASH = "dced60adb34c98572140200e465511d07d109be18e7ce86bf03b1e537cbffcaa";
const DAY = 24 * 3600000, FIELDS = { real: "My limits", pat: "What gets me there", world: "Your world", tastes: "Your tastes", coy: "My Coyote notes", toyc: "My toys" };
const state = async env => (await env.STORE.get("door", "json")) || {}, sugs = async env => (await env.STORE.get("doorsug", "json")) || [];
const isOn = d => +d.until > Date.now();
const words = c => { const L = c.ledger || {}, m = L.comp || {}; return { real: String(L.real || ""), pat: String(L.pat || ""), toyc: String(L.toyc || ""), world: String(m.world || ""), tastes: String(m.tastes || ""), coy: String((c.toys || {}).coy || "") }; };
// anything that could be a one-time code or a key is blanked out of the activity list
const hide = t => { t = String(t || "").replace(/[A-Za-z0-9_-]{24,}/g, "[hidden]"); return /\b(box|safe|lock|code|codes|pin|seal|passcode)\b/i.test(t) ? t.replace(/\d{4,}/g, "[hidden]") : t; };
const READ = {
  scripts: async env => { const L = await getLib(env), o = {}; for (const k in L) if (Array.isArray(L[k])) o[k] = L[k]; return o; },
  words: async env => words((await env.STORE.get("chat", "json")) || {}),
  notes: async env => (((await env.STORE.get("mem", "json")) || {}).notes || []).map(n => ({ t: n.t, d: n.d, u: n.u })),
  activity: async (env, u) => { const c = Date.now() - Math.min(30, Math.max(1, +u.searchParams.get("days") || 2)) * DAY; return (await readAct(env)).filter(x => x.at >= c).map(x => ({ at: x.at, k: x.k, s: x.s, t: hide(x.t) })); },
  notebook: async env => (((await env.STORE.get("notebook", "json")) || {}).pages || []).map(p => ({ id: p.id, title: p.title, upd: p.upd, text: p.text, old: (p.old || []).length })),
  costs: async env => { const m = (await env.STORE.get("money", "json")) || {}; return { days: m.days || {}, bal: m.bal || null, use: m.use, rate: m.rate }; },
};

const WRITES = 10;
// one test script from one writer. Spaces are sent while it thinks, so the line isn't cut on a long wait
async function writeTest(env, who, sys, user) {
  const glm = who === "glm", key = await env.STORE.get(glm ? "or_key" : "xai_key");
  if (!key) return { error: "no key for " + who };
  const body = { model: glm ? GLM : "grok-4.7", max_tokens: 16000, temperature: 0.9, messages: [{ role: "system", content: sys }, { role: "user", content: user }], ...(glm ? { provider: GLM_HOSTS, reasoning: { effort: "high" } } : { reasoning_effort: "high" }) };
  const r = await fetch(glm ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.x.ai/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => null); if (!r.ok) return { error: who + " said " + r.status, more: JSON.stringify(d).slice(0, 300) };
  if (!glm) await addGrok(env, ticks(d));
  const c = (d && d.choices && d.choices[0]) || {};
  return { who, model: d.model, text: String((c.message && c.message.content) || ""), end: c.finish_reason, usd: glm ? +(d.usage && d.usage.cost) || null : ticks(d) };
}
// Claude's side: needs the key AND the switch. Called before the code check.
export async function doorOut(path, req, env, reply, ctx) {
  const key = req.headers.get("X-Door") || "";
  if (!key || (await sha256(key)) !== DOOR_HASH) return reply({ error: "wrong key" }, 401);
  const d = await state(env);
  if (!isOn(d)) return reply({ error: "switched off" }, 403);
  const u = new URL(req.url);
  if (path === "/door/read" && req.method === "GET") {
    const w = u.searchParams.get("what") || "";
    if (!Object.hasOwn(READ, w)) return reply({ error: "can read: " + Object.keys(READ).join(", ") }, 400);
    const out = await READ[w](env, u);
    d.read = [{ at: Date.now(), w }].concat(d.read || []).slice(0, 20); try { await env.STORE.put("door", JSON.stringify(d)); } catch (e) { }
    await logAct(env, { k: "note", t: "Claude read: " + w, s: "claude" });
    return reply({ until: d.until, what: w, data: out });
  }
  if (path === "/door/write" && req.method === "POST") {
    const b = await req.json().catch(() => ({})), day = new Date().toISOString().slice(0, 10), n = d.wd === day ? +d.wn || 0 : 0;
    if (!["glm", "grok"].includes(b.who) || !b.sys || !b.user || String(b.sys).length + String(b.user).length > 40000) return reply({ error: "needs who (glm or grok), sys and user" }, 400);
    if (n >= WRITES) return reply({ error: WRITES + " test scripts already today" }, 429);
    d.wd = day; d.wn = n + 1; await env.STORE.put("door", JSON.stringify(d)); await logAct(env, { k: "note", t: "Claude asked " + b.who + " for a test script (" + (n + 1) + " of " + WRITES + " today)", s: "claude" });
    const { readable, writable } = new TransformStream(), w = writable.getWriter(), e = new TextEncoder(), tick = setInterval(() => { w.write(e.encode(" ")).catch(() => { }); }, 8000);
    const go = (async () => { let o; try { o = await writeTest(env, b.who, String(b.sys), String(b.user)); } catch (x) { o = { error: String(x.message || x).slice(0, 200) }; } clearInterval(tick); await w.write(e.encode(JSON.stringify(o))); await w.close(); })();
    if (ctx) ctx.waitUntil(go.catch(() => { }));
    return new Response(readable, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  if (path === "/door/suggest" && req.method === "POST") {
    const b = await req.json().catch(() => ({})), S = await sugs(env), why = String(b.why || "").slice(0, 400);
    if (S.length >= 10) return reply({ error: "10 suggestions are already waiting" }, 409);
    let s;
    if (b.kind === "text" && Object.hasOwn(FIELDS, b.field)) {
      const t = String(b.text || "").trim(); if (!t) return reply({ error: "an empty text can't be suggested" }, 400);
      const most = b.field === "toyc" ? 16000 : 8000; if (t.length > most) return reply({ error: "too long: " + t.length + " of " + most }, 400);
      s = { kind: "text", field: b.field, title: FIELDS[b.field], text: t, old: words((await env.STORE.get("chat", "json")) || {})[b.field] };
    } else if (b.kind === "drop" && Array.isArray(b.ids)) {
      const L = await getLib(env), all = Object.keys(L).filter(k => Array.isArray(L[k])).flatMap(k => L[k]), ids = [...new Set(b.ids.map(String))], hit = ids.map(i => all.find(x => String(x.id) === i));
      if (!hit.length || hit.some(x => !x)) return reply({ error: "some of those scripts don't exist" }, 400);
      s = { kind: "drop", title: "Delete " + hit.length + " script" + (hit.length > 1 ? "s" : ""), items: hit.map(x => ({ id: String(x.id), t: String(x.title || "") })) };
    } else if (b.kind === "script") {   // a written session for the Scripts page; it is only saved there once he taps Allow
      const x = tidyScript(b); if (!x) return reply({ error: "a script needs a title and its text" }, 400);
      s = { kind: "script", title: "Add \u201C" + x.title + "\u201D", about: "About " + x.mins + " minutes.", script: x };
    } else return reply({ error: "kind must be text (field: " + Object.keys(FIELDS).join(", ") + "), drop (ids) or script (title, text, mins, kit)" }, 400);
    s.id = crypto.randomUUID(); s.at = Date.now(); s.why = why;
    await env.STORE.put("doorsug", JSON.stringify(S.concat([s]))); await logAct(env, { k: "note", t: "Claude suggested: " + s.title, s: "claude" });
    return reply({ ok: true, id: s.id, waiting: S.length + 1 });
  }
  if (path === "/door/suggest" && req.method === "GET") return reply({ waiting: (await sugs(env)).map(s => ({ id: s.id, title: s.title, at: s.at })), answered: d.ans || [] });
  return reply({ error: "not found" }, 404);
}

// his side, from the app (after the code check): the switch, and Allow / No
export async function doorApp(path, req, env, reply) {
  const show = async d => reply({ on: isOn(d), until: isOn(d) ? d.until : 0, read: (d.read || []).slice(0, 5), sug: (await sugs(env)).map(({ script, ...s }) => s) });
  if (path === "/door" && req.method === "GET") return show(await state(env));
  if (path === "/door/set" && req.method === "POST") {
    const b = await req.json().catch(() => ({})), d = await state(env); d.until = b.on === true ? Date.now() + DAY : 0;
    await env.STORE.put("door", JSON.stringify(d)); await logAct(env, { k: "note", t: "Claude's way in switched " + (b.on === true ? "on for a day" : "off") }); return show(d);
  }
  if (path === "/door/answer" && req.method === "POST") {
    const b = await req.json().catch(() => ({})), S = await sugs(env), s = S.find(x => x.id === b.id), d = await state(env);
    if (s) { if (b.yes === true && s.kind === "script") await saveScript(env, s.script);
      await env.STORE.put("doorsug", JSON.stringify(S.filter(x => x !== s))); d.ans = [{ id: s.id, title: s.title, yes: b.yes === true, at: Date.now() }].concat(d.ans || []).slice(0, 20); await env.STORE.put("door", JSON.stringify(d));
      await logAct(env, { k: "note", t: (b.yes === true ? "Allowed" : "Said no to") + " Claude's suggestion: " + s.title }); }
    return show(d);
  }
  return null;
}
