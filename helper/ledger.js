// The shared bundle (limits, What gets me there, ratings, tracks, tasks...) merged PART BY PART (30 Dec 2026).
// Before, whichever device saved last replaced the whole bundle, so a tablet with an old copy wiped newer words on the phone.
// The same functions are in index.html: change both.
const LG_META = ["at", "ft", "clr"], LG_LOG = { coyfb: 160, reacts: 80, scenes: 60, fb: 60, judged: 40, finHist: 12 }, LG_WORDS = ["real", "pat", "toyc"], LG_MADE = ["comp", "tracks", "ints", "lib", "tab", "live", "how"];
function lgJ(v) { return v === undefined ? "" : JSON.stringify(v); }
function lgBlank(v) { if (v === null || v === undefined || v === "" || v === false || v === 0) return true; if (typeof v === "object") return Object.values(v).every(lgBlank); return typeof v === "string" ? !v.trim() : false; }
function lgAt(v) { let m = 0; if (v && typeof v === "object") for (const k in v) { const x = v[k]; if (x && typeof x === "object") m = Math.max(m, lgAt(x)); else if ((k === "at" || k === "set" || k === "id") && +x > 1e12 && +x < 1e13) m = Math.max(m, +x); } return m; }
/* when each part was last really changed. A bundle from before this existed gets one guess per part, once. */
function lgStamp(L) { if (!L || L.ft) return L; const ft = {}; for (const k in L) if (!LG_META.includes(k)) ft[k] = lgBlank(L[k]) ? 1 : LG_MADE.includes(k) ? Math.min(+L.at || 1, lgAt(L[k]) || 1) : (+L.at || 1); return Object.assign({}, L, { ft }); }
function lgUnion(a, b, cap) { const m = new Map(); a.concat(b).forEach(x => m.set(x && x.id ? "i" + x.id : lgJ(x), x)); return [...m.values()].sort((p, q) => ((+(p && p.at) || 0) - (+(q && q.at) || 0)) || (lgJ(p) < lgJ(q) ? -1 : 1)).slice(-Math.max(cap, a.length, b.length)); }
/* merge two bundles part by part: a = what is held here, b = what came in. The newer change to THAT PART wins, whichever bundle is newer. */
function lgMerge(a, b) {
  if (!b || typeof b !== "object") return a || null; if (!a || typeof a !== "object") return lgStamp(b);
  if (a.ft && !b.ft) {   /* an app that hasn't updated yet: it can't say what it changed, so only fill gaps and take where he is right now */
    const o = Object.assign({}, a, { ft: Object.assign({}, a.ft) }), n = (+b.at || 0) > (+a.at || 0);
    for (const k in b) if (!LG_META.includes(k) && ((lgBlank(o[k]) && !lgBlank(b[k]) && !LG_WORDS.includes(k)) || (n && (k === "sit" || k === "today")))) { o[k] = b[k]; o.ft[k] = +b.at || 1; } o.at = Math.max(+a.at || 0, +b.at || 0); return o; }
  if (!a.ft) a = lgStamp(a); if (!b.ft) b = lgStamp(b);
  const o = { at: Math.max(+a.at || 0, +b.at || 0), ft: {} }, clr = {};
  LG_WORDS.forEach(k => { const c = Math.max(+(a.clr || {})[k] || 0, +(b.clr || {})[k] || 0); if (c) clr[k] = c; }); if (Object.keys(clr).length) o.clr = clr;
  [...new Set(Object.keys(a).concat(Object.keys(b)))].sort().forEach(k => {
    if (LG_META.includes(k)) return; const fa = +a.ft[k] || 0, fb = +b.ft[k] || 0; let win = fb > fa ? b : a;
    if (fa === fb && lgBlank(a[k]) && !lgBlank(b[k])) win = b;
    /* his own words: an empty box never beats a full one unless he cleared it himself */
    if (LG_WORDS.includes(k) && lgBlank(win[k])) { const other = win === a ? b : a; if (!lgBlank(other[k]) && (+clr[k] || 0) <= (+other.ft[k] || 0)) { o[k] = other[k]; o.ft[k] = +other.ft[k] || 1; return; } }
    let v = win[k];
    if (LG_LOG[k] && Array.isArray(a[k]) && Array.isArray(b[k])) v = win === a ? lgUnion(b[k], a[k], LG_LOG[k]) : lgUnion(a[k], b[k], LG_LOG[k]);
    if (k === "ints" && a[k] && b[k] && a[k].a && b[k].a) { const lose = win === a ? b : a; v = Object.assign({}, win[k], { a: Object.assign({}, lose[k].a, win[k].a) }); }
    if (v !== undefined) o[k] = v; o.ft[k] = Math.max(fa, fb);
  });
  return o;
}
function lgSame(a, b) { const f = x => lgJ(Object.keys(x || {}).filter(k => k !== "at").sort().map(k => [k, k === "ft" ? Object.keys(x.ft || {}).sort().map(y => [y, x.ft[y]]) : x[k]])); return f(a) === f(b); }
export { lgMerge, lgSame, lgStamp, lgBlank };
// mark one part as changed by the helper itself
export function lgTouch(L, k) { L.at = Date.now(); if (L.ft) L.ft[k] = L.at; }

/* ---- daily copies, kept 14 days, on this private helper only ---- */
const day = () => new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Melbourne" });
const words = v => String(v || "").trim();
export async function dailyCopy(env, old, merged) {
  const d = day(); if (old.bk === d || !old.ledger) { merged.bk = old.bk; return; }
  merged.bk = d;
  try {
    const mem = (await env.STORE.get("mem", "json")) || {}, L = old.ledger, notes = mem.notes || [];
    const info = { at: Date.now(), limits: !!words(L.real), pat: !!words(L.pat), coy: words(old.toys && old.toys.coy).length, notes: notes.length, scenes: (L.scenes || []).length, ints: Object.keys((L.ints && L.ints.a) || {}).length };
    await env.STORE.put("bk:" + d, JSON.stringify({ day: d, at: info.at, ledger: L, toys: old.toys || null, plan: old.plan || null, cage: old.cage || null, persona: old.persona || "", notes, mem: mem.f || [] }), { expirationTtl: 15 * 86400, metadata: info });
  } catch (e) { merged.bk = old.bk; }
}
export async function copyRoute(req, env, url, reply) {
  if (url.pathname !== "/copies" || req.method !== "GET") return null;
  const d = url.searchParams.get("day");
  if (d) { if (!/^\d{4}-\d\d-\d\d$/.test(d)) return reply({ error: "bad day" }, 400); const x = await env.STORE.get("bk:" + d, "json"); return x ? reply(x) : reply({ error: "not found" }, 404); }
  const l = await env.STORE.list({ prefix: "bk:" }); return reply({ days: l.keys.map(k => ({ day: k.name.slice(3), info: k.metadata || {} })).reverse() });
}
