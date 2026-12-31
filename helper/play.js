// WRITTEN SESSIONS (31 Dec): the private scripts, his booked time and the list of things to get ready. The app performs them (index.html,
// "THE SCRIPT PLAYER"). The words live only in storage, never in this public code. Notifications are always the same plain reminder.
import { pushAll } from "./push.js";
import { logAct } from "./activity.js";
import { quiet } from "./wake.js";
const all = async env => (await env.STORE.get("scripts", "json")) || [];
const sess = async env => { const s = await env.STORE.get("sess", "json"); return s && s.end + 2 * 3600000 > Date.now() ? s : null; };
const L = (a, n) => (Array.isArray(a) ? a : []).map(x => String(x).slice(0, 160)).filter(Boolean).slice(0, n);
export function tidyScript(b) {
  const text = String(b.text || "").trim(), title = String(b.title || "").trim().slice(0, 80);
  if (!title || text.length < 200 || text.length > 60000) return null;
  return { id: String(b.id || title.toLowerCase().replace(/[^a-z0-9]+/g, "-")).slice(0, 40), title, mins: Math.max(5, Math.min(240, Math.round(+b.mins || 60))), plug: !!b.plug, text, gist: String(b.gist || "").slice(0, 600), tease: String(b.tease || "").slice(0, 1200), kit: L(b.kit, 20), decoy: L(b.decoy, 6), at: Date.now() };
}
export async function saveScript(env, s) { const A = await all(env), o = A.find(x => x.id === s.id); await env.STORE.put("scripts", JSON.stringify(A.filter(x => x.id !== s.id).concat([Object.assign({ last: o && o.last || 0 }, s)]).slice(-20))); }
const show = async env => ({ list: (await all(env)).map(({ id, title, mins, kit, plug, last, tease }) => ({ id, title, mins, kit, plug: !!plug, last: last || 0, tease: tease || "" })), sess: await sess(env) });

export async function playRoute(path, req, env, reply) {
  if (path === "/play" && req.method === "GET") return reply(await show(env));
  if (path === "/play/text" && req.method === "GET") { const id = new URL(req.url).searchParams.get("id"), s = (await all(env)).find(x => x.id === id); return s ? reply({ id: s.id, title: s.title, mins: s.mins, gist: s.gist, text: s.text }) : reply({ error: "not found" }, 404); }
  if (req.method !== "POST") return null;
  const b = await req.json().catch(() => ({}));
  if (path === "/play/book") {
    const now = Date.now(), start = +b.start, end = +b.end, len = (end - start) / 60000;
    if (!(start > now) || !(len >= 20) || len > 480 || start > now + 8 * 86400000) return reply({ error: "that time doesn't work" });
    // the one he hasn't had for longest, that fits with a little time to set up
    const fit = (await all(env)).filter(s => s.mins + 10 <= len).sort((x, y) => (x.last || 0) - (y.last || 0))[0];
    if (!fit) return reply({ error: "no written session fits in " + Math.round(len) + " minutes" });
    const kit = fit.kit.map(t => ({ t, ok: false }));
    if (fit.decoy.length && Math.random() < 0.4) kit.splice(Math.floor(Math.random() * (kit.length + 1)), 0, { t: fit.decoy[Math.floor(Math.random() * fit.decoy.length)], ok: false });
    const s = { id: now, sid: fit.id, start, end, eve: Math.max(now, Math.min(+b.eve || now, start)), am: +b.am > now && +b.am < start && !quiet(+b.am) ? +b.am : 0, kit, sent: {} };
    await env.STORE.put("sess", JSON.stringify(s)); await logAct(env, { k: "note", t: "Written session booked", s: "app" }); return reply(await show(env));
  }
  if (path === "/play/cancel") { await env.STORE.delete("sess"); return reply(await show(env)); }
  if (path === "/play/tick") { const s = await sess(env), i = +b.i; if (!s || !s.kit[i]) return reply({ sess: s }); s.kit[i].ok = b.ok === true; await env.STORE.put("sess", JSON.stringify(s)); return reply({ sess: s }); }
  if (path === "/play/done") { const A = await all(env), x = A.find(q => q.id === b.id); if (x) { x.last = Date.now(); await env.STORE.put("scripts", JSON.stringify(A)); } const s = await sess(env); if (s && s.sid === b.id && s.start < Date.now() + 3600000) await env.STORE.delete("sess"); return reply({ ok: true }); }
  if (path === "/play/drop") { await env.STORE.put("scripts", JSON.stringify((await all(env)).filter(x => x.id !== b.id))); return reply(await show(env)); }
  return null;
}

// once a minute: the evening list, an hour before, and the start. Never between 10pm and 7am; a missed evening one goes out in the morning
export async function dueSess(env, now = Date.now()) {
  const s = await env.STORE.get("sess", "json"); if (!s || quiet(now)) return;
  if (s.end < now) { if (s.end + 86400000 < now) await env.STORE.delete("sess"); return; }
  const k = now >= s.start ? "go" : s.am && now >= s.am ? "am" : now >= s.eve ? "eve" : ""; if (!k || s.sent[k]) return;
  if (k === "eve" && s.start - now < 300000) return;
  s.sent[k] = now; await env.STORE.put("sess", JSON.stringify(s));
  await pushAll(env, { title: "Reminder", body: "You have 1 new reminder", id: "" });
}
