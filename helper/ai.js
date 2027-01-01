// Her "brain" (added 9 Dec 2026). GLM 5.4 (through OpenRouter) is the default when an OpenRouter key is stored;
// Grok is the fallback, and the brain he picks in the app ("brain" = "grok") switches everything back to Grok.
// Callers pass an xAI-style chat request; it is translated for GLM here.
export const GLM = "z-ai/glm-5.4";
// only hosts whose terms don't bar adult content (checked 9 Dec 2026): never Z.ai's own servers
export const GLM_HOSTS = { only: ["primeintellect", "baseten"], allow_fallbacks: false };
import { fill } from "./name.js";
import { addGrok, ticks } from "./money.js";
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const XAI_URL = "https://api.x.ai/v1/chat/completions";

export async function brainInfo(env) {
  const or = await env.STORE.get("or_key");
  const brain = (await env.STORE.get("brain")) || "grok";
  return { or, brain, glm: !!or && brain === "glm" };
}

// think = a careful/planning call; otherwise a quick chat call
export function toGlm(body, think) {
  const b = { ...body };
  const eff = "high"; // he prefers quality over speed (9 Dec)
  delete b.reasoning_effort;
  b.model = GLM;
  if (b.temperature == null) b.temperature = 0.7;
  if (b.top_p == null) b.top_p = 0.9;
  b.reasoning = { effort: eff };
  b.max_tokens = think ? Math.max(+b.max_tokens || 0, 12000) : 8000;
  b.provider = GLM_HOSTS;
  return b;
}

// unusable = empty, or garbled (looping sentences, stray Chinese/Cyrillic, runaway length)
export function garbled(t) {
  t = String(t || "");
  if (/[\u3000-\u9fff\u0400-\u04ff]/.test(t) || t.length > 3500) return true;
  const c = {}; let rep = 0;
  t.split(/[.!?\n]+/).map(x => x.trim().toLowerCase()).filter(x => x.length > 6).forEach(x => { c[x] = (c[x] || 0) + 1; if (c[x] > 1) rep++; });
  return rep >= 3;
}
const usable = d => {
  const m = d && d.choices && d.choices[0] && d.choices[0].message;
  if (!m) return false;
  const tc = Array.isArray(m.tool_calls) && m.tool_calls.length > 0, t = String(m.content || "");
  return t.trim() ? !garbled(t) : tc;
};

// OpenRouter says the credit has run out: money.js tells he (noted at most every 10 minutes)
async function out402(env) { try { if (Date.now() - (+(await env.STORE.get("or402")) || 0) > 600000) await env.STORE.put("or402", String(Date.now())); } catch (e) { } }

// one GLM answer (two tries), or null if it couldn't give a usable one
async function tryGlm(info, env, body, think, opts) {
  const gb = JSON.stringify(toGlm(body, think));
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(OR_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + info.or, "X-Title": "Planner" }, body: gb });
      if (r.ok) {
        const d = await r.json().catch(() => null);
        if (opts.raw ? !!(d && d.choices && d.choices[0] && String(d.choices[0].message && d.choices[0].message.content || "").trim()) : usable(d)) {
          const m = d.choices[0].message; delete m.reasoning; delete m.reasoning_details;
          return new Response(JSON.stringify(d), { status: 200, headers: { "Content-Type": "application/json" } });
        }
      } else { if (r.status === 402) await out402(env); if (r.status !== 429 && r.status < 500) break; }
    } catch (e) { }
  }
  return null;
}
// Grok refused because its credit has run out (not a wrong key or a plain "slow down")
async function grokBroke(r) {
  if (r.ok || ![400, 401, 402, 403, 429].includes(r.status)) return false;
  if (r.status === 402) return true;
  try { return /credits?\b|spending limit|balance|billing|payment/i.test(await r.clone().text()); } catch (e) { return false; }
}

// Returns a fetch Response. Tries GLM (with one retry if it comes back empty), then Grok if GLM fails.
// 1 Jan 2027: with Grok as her brain it works the other way too: if Grok's credit has run out, GLM answers (never for pictures, which it can't see).
// opts.raw: long structured replies (the Director's scenes) skip the garbled check, which would reject anything over 3,500 characters
export async function aiChat(env, xaiKey, body, think, opts = {}) {
  body = JSON.parse(await fill(env, JSON.stringify(body)));
  const info = await brainInfo(env);
  if (info.glm) {
    const g = await tryGlm(info, env, body, think, opts); if (g) return g;
    if (!xaiKey) return new Response(JSON.stringify({ error: "GLM failed and no Grok key" }), { status: 502 });
  }
  const r = await fetch(XAI_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + xaiKey }, body: JSON.stringify(body) });
  if (r.ok) try { await addGrok(env, ticks(await r.clone().json())); } catch (e) { }
  else if (!info.glm && info.or && !JSON.stringify(body).includes('"image_url"') && await grokBroke(r)) {
    const g = await tryGlm(info, env, body, think, opts); if (g) return g;
  }
  return r;
}

// Used by the app's /ai route: a request already in GLM form, sent with the stored OpenRouter key.
export async function proxyGlm(env, text) {
  const or = await env.STORE.get("or_key");
  try { const o = JSON.parse(text); o.provider = GLM_HOSTS; text = JSON.stringify(o); } catch (e) { }
  if (!or) return new Response(JSON.stringify({ error: "no OpenRouter key stored" }), { status: 400 });
  const r = await fetch(OR_URL, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + or, "X-Title": "Planner" }, body: text });
  if (r.status === 402) await out402(env);
  return r;
}
