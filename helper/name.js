// His name is never in this public code. Texts carry {{N}} (or {{NN}} in capitals); the real one is in the private bundle (ledger.nm),
// copied to KV "nm" whenever it changes, and put in just before anything is sent or logged. Same idea in index.html (NM, nmFill).
export async function nmGet(env) { return (await env.STORE.get("nm", "json").catch(() => null)) || {}; }
export async function nmSet(env, merged, old) { const a = JSON.stringify((merged.ledger || {}).nm || null), b = JSON.stringify((old.ledger || {}).nm || null); if (a !== "null" && a !== b) await env.STORE.put("nm", a); }
export async function fill(env, t) { t = String(t == null ? "" : t); if (!t.includes("{{N")) return t; const n = String((await nmGet(env)).n || "").trim() || "the user"; return t.split("{{NN}}").join(n.toUpperCase()).split("{{N}}").join(n); }
export async function famTest(env) { const f = String((await nmGet(env)).f || "").split(",").map(x => x.trim()).filter(x => x.length > 1).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); return t => f.some(x => new RegExp("(^|[^\\p{L}])" + x + "($|[^\\p{L}])", "iu").test(t)); }
