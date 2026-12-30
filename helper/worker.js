// After Dark helper: keeps the chat in sync between devices and can hold the Grok key.
// No secrets live in this file. The first device to set a sync code claims it; it is kept in Cloudflare storage.
import { fill, nmSet } from "./name.js";
import { vaultRoute, vaultStream } from "./vault.js";
import { vapidKeys, pushAll, duePush } from "./push.js";
import { dueWake, wakeDue } from "./wake.js";
import { logAct, readAct, READ_HASH, sha256 } from "./activity.js";
import { dueReview, runReview, getGrowth, weekly, growthText } from "./growth.js";
import { lgMerge, lgSame, dailyCopy, copyRoute } from "./ledger.js";
import { getNb, nbText, nbWrite, nbRead, nbDelete } from "./notebook.js";
import { newsText } from "./news.js";
import { proxyGlm } from "./ai.js";
import { dueMoney, moneyRoute } from "./money.js";
import { dueDirector, dirRoute, getLib, getCourses } from "./director.js";
import { dueLibrarian, libRoute, dueAlert, getLessons } from "./librarian.js";
const ORIGIN = "https://ai-director-project.github.io";
// Make.com main scenario ("Grok Director - VOIDLOCK and phone interface")
const MAIN_HOOK = "https://hook.eu1.make.com/e06iqpjn3y05qtidxbhamyi26tnt4wdb";
const BOX_HOOK = "https://hook.eu1.make.com/nl9ritif9ia3f6ydluv7rw4yroxu258w";
// Both scenarios need a secret for anything but STOP, VOIDLOCK and status. It is pasted into the app once
// ("Private device code") and kept only in Cloudflare storage. Never write it in this public file.
const OPEN_ACTIONS = /^(GEMINI_STOP|HUSH_STOP|TENERA_STOP|VOIDLOCK|SAFETY_STATUS)$/;

// Shared chat: messages from every device (and later from Vesper waking on her own), matched by id, in time order.
// "cleared" is when the chat was last wiped (new session); anything older is dropped everywhere.
export function mergeChat(a, b) {
  const cleared = Math.max(+a.cleared || 0, +b.cleared || 0);
  const map = new Map();
  for (const m of [...(a.history || []), ...(Array.isArray(b.history) ? b.history : [])]) {
    if (!m || typeof m !== "object" || typeof m.id !== "string" || typeof m.text !== "string") continue;
    if ((+m.at || 0) < cleared) continue;
    const o = map.get(m.id);
    map.set(m.id, o ? { ...o, ...m, dg: !!(o.dg || m.dg) || undefined } : m);
  }
  const history = [...map.values()]
    .sort((x, y) => (x.at || 0) - (y.at || 0) || (x.id < y.id ? -1 : 1))
    .slice(-200);
  // the same Vesper reply arriving twice (e.g. two devices answering the same thing) is kept but hidden
  const norm = x => String(x || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const seen = [];
  for (const m of history) {
    if (m.who !== "them" || m.hide) continue;
    const t = norm(m.text); if (t.length < 20) continue;
    if (seen.some(x => x.t === t && (+m.at || 0) - x.at < 30 * 60000)) { m.hide = true; m.dup = true; continue; }
    seen.push({ t, at: +m.at || 0 });
  }
  return { history, cleared };
}

export { DgRelay } from "./dglab.js";
const dg = env => env.DGRELAY.get(env.DGRELAY.idFromName("coyote"));
const scrCall = async (env, path, body) => (await env.DGRELAY.get(env.DGRELAY.idFromName("screen")).fetch("https://scr" + path, { method: "POST", body: JSON.stringify(body) })).json();
const dgCall = async (env, path, body) => (await dg(env).fetch("https://dg" + path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })).json();

export default {
  async scheduled(event, env, ctx) {
    if (env.STORE) ctx.waitUntil(Promise.all([duePush(env), dueWake(env), dueReview(env), dueDirector(env), dueLibrarian(env), dueAlert(env), dueMoney(env)]));
  },
  async fetch(req, env, ctx) {
    // the DG-LAB phone app connects here by websocket (address from the QR code); the relay checks the code
    if (req.headers.get("Upgrade") === "websocket") {
      if (!env.DGRELAY) return new Response("not set up", { status: 503 });
      return dg(env).fetch(req);
    }
    const cors = {
      "Access-Control-Allow-Origin": ORIGIN,
      "Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Code, Range",
      "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
      "Access-Control-Max-Age": "86400"
    };
    const reply = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (!env.STORE) return reply({ error: "storage not connected" }, 500);
    const path = new URL(req.url).pathname;
    const saved = await env.STORE.get("code");
    const sent = req.headers.get("X-Code") || "";

    if (path === "/" || path === "/ping") return reply({ ok: true, claimed: !!saved });
    if (path === "/push/key") return reply({ key: (await vapidKeys(env)).pub });

    if (path === "/claim" && req.method === "POST") {
      if (sent.length < 8) return reply({ error: "code too short" }, 400);
      if (saved && saved !== sent) return reply({ error: "already claimed" }, 403);
      if (!saved) await env.STORE.put("code", sent);
      return reply({ ok: true });
    }

    if (path === "/join" && req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const pair = await env.STORE.get("pair", "json");
      if (!pair || Date.now() > pair.exp) return reply({ error: "expired" }, 410);
      if (String(body.pin || "") !== pair.pin) {
        pair.tries = (pair.tries || 0) + 1;
        if (pair.tries >= 5) await env.STORE.delete("pair"); else await env.STORE.put("pair", JSON.stringify(pair));
        return reply({ error: "wrong numbers" }, 403);
      }
      await env.STORE.delete("pair");
      return reply({ code: saved });
    }

    // Toy commands from the app (replaces the old Make "Toy bridge" scenario, to stay within Make's free plan).
    // Only toy actions get through; the reset (re-arm after VOIDLOCK) can never be sent this way.
    if (path === "/toy" && (req.method === "POST" || req.method === "GET")) {
      const url = new URL(req.url);
      const form = req.method === "POST" ? await req.formData().catch(() => null) : null;
      const get = k => String((form && form.get(k)) ?? url.searchParams.get(k) ?? "");
      const action = get("action");
      if (!/^(GEMINI_VIBRATE|GEMINI_PATTERN|GEMINI_PRESET|GEMINI_STOP|HUSH_VIBRATE|HUSH_PATTERN|HUSH_STOP|TENERA_VIBRATE|TENERA_PATTERN|TENERA_STOP|VOIDLOCK|GEMINI_CONNECT|SAFETY_STATUS)$/.test(action))
        return new Response("Accepted", { headers: { ...cors, "Content-Type": "text/plain" } });
      // stopping never needs a code; starting anything does
      if (!OPEN_ACTIONS.test(action) && (!saved || sent !== saved))
        return new Response('{"success":false,"message":"this device needs connecting to the helper"}', { status: 401, headers: { ...cors, "Content-Type": "application/json" } });
      const out = {};
      if (!OPEN_ACTIONS.test(action)) out.key = ((await env.STORE.get("links", "json")) || {}).toy || "";
      for (const k of ["action", "confirmation", "intensity", "duration_s", "strengths", "interval_ms", "name", "request_id"]) out[k] = get(k);
      let text;
      try {
        const r = await fetch(MAIN_HOOK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(out) });
        text = await r.text();
      } catch (e) { text = '{"success":false,"message":"could not reach Make"}'; }
      return new Response(text, { headers: { ...cors, "Access-Control-Allow-Origin": "*", "Content-Type": "text/plain" } });
    }

    // activity log, read-only for Claude with its own token (?t=...), so the sync code never has to be shared
    if (path === "/activity/view" && req.method === "GET") {
      const t = new URL(req.url).searchParams.get("t") || "";
      if (!t || (await sha256(t)) !== READ_HASH) return reply({ error: "wrong token" }, 401);
      const days = Math.min(30, Math.max(1, +new URL(req.url).searchParams.get("days") || 7));
      const cut = Date.now() - days * 86400000;
      // &what=night: the librarian's and night check's reports, lessons and specialist states (no chat text, no keys)
      if (new URL(req.url).searchParams.get("what") === "night") {
        const g = async k => await env.STORE.get(k, "json");
        return reply({ librep: await g("librep"), libstate: await g("libstate"), nightrep: await g("nightrep"), lessons: await g("lessons"), dirstate: await g("dirstate"), alert: await g("alert"), libmodel: await env.STORE.get("libmodel"),
          dirCheck: await (async () => { const B = await g("dirbrief"), c = (await g("chat")) || {}, L = (await g("lib")) || {}, cnt = {};
            for (const k of Object.keys(L)) if (Array.isArray(L[k])) cnt[k] = L[k].length;
            const r = c.ledger && c.ledger.run; return { brief: !!(B && B.brief && B.kinds), kinds: B && B.kinds ? Object.keys(B.kinds).map(k => k + " " + (B.kinds[k].n || "")) : [], lib: cnt, running: r ? { title: r.scene && r.scene.title, beat: r.cur, started: r.started } : null }; })() });
      }
      return reply((await readAct(env)).filter(x => x.at >= cut));
    }

    // a clip streamed by the phone's video player: it can't send the code header, so it carries a 6-hour link token instead
    if (path === "/vault/stream" && (req.method === "GET" || req.method === "HEAD")) return vaultStream(req, env, cors);
    // her clip remote (screen.js): the browser script has its own token, so these two come before the code check
    if ((path === "/screen/pair" || path === "/screen/poll") && req.method === "POST") return reply(await scrCall(env, path, await req.json().catch(() => ({}))));
    if (!saved || sent !== saved) return reply({ error: "wrong code" }, 401);
    if (/^\/screen\/(newcode|state|cmd|unlink)$/.test(path) && req.method === "POST") return reply(await scrCall(env, path, await req.json().catch(() => ({}))));

    // credit left and daily cost (money.js)
    if (path.startsWith("/money")) { const r = await moneyRoute(path, req, env, reply); if (r) return r; }
    // the Director's scene library (director.js)
    if (path.startsWith("/librarian")) { const r = await libRoute(path, req, env, reply); if (r) return r; }
    if (path.startsWith("/dir/") || path === "/lib" || path.startsWith("/lib/") || path.startsWith("/course/")) { const r = await dirRoute(path, req, env, reply); if (r) return r; }

    // private device code: "vesper1.<toy secret>.<key box secret>"; can be written and checked, never read back
    if (path === "/links" && req.method === "PUT") {
      const b = await req.json().catch(() => ({}));
      const m = String(b.code || "").trim().match(/^vesper1\.([A-Za-z0-9]{24,64})\.([A-Za-z0-9]{24,64})$/);
      if (!m) return reply({ error: "That code isn't complete. Copy all of it and try again." }, 400);
      await env.STORE.put("links", JSON.stringify({ toy: m[1], box: m[2], at: Date.now() }));
      return reply({ ok: true, set: true });
    }
    if (path === "/links" && req.method === "GET") return reply({ set: !!((await env.STORE.get("links", "json")) || {}).toy });
    if (path === "/box" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const key = ((await env.STORE.get("links", "json")) || {}).box;
      if (!key) return reply({ error: "private device code not saved yet" });
      try {
        const r = await fetch(BOX_HOOK, { method: "POST", body: new URLSearchParams({ key, action: b.action === "open" ? "open" : "code" }) });
        return reply(JSON.parse(await r.text()));
      } catch (e) { return reply({ error: "could not reach the lock service" }); }
    }
    // his own Unlock button after VOIDLOCK (Vesper's tools can't reach this)
    if (path === "/unlock" && req.method === "POST") {
      const key = ((await env.STORE.get("links", "json")) || {}).toy || "";
      try { await fetch(MAIN_HOOK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "RESET", key }) }); }
      catch (e) { return reply({ ok: false }); }
      return reply({ ok: true });
    }

    // Coyote 3 via XToys (17 Dec): the helper passes Vesper's e-stim commands to his XToys "..." script.
    // Levels are a percentage of the limits he sets inside XToys; the script also clamps, ramps and locks on VOIDLOCK.
    if (path === "/xtoys" && req.method === "PUT") {
      const b = await req.json().catch(() => ({}));
      const id = String(b.id || "").trim();
      if (!id) { await env.STORE.delete("xtoys"); return reply({ ok: true, set: false }); }
      if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) return reply({ error: "That doesn't look like an XToys webhook ID" }, 400);
      await env.STORE.put("xtoys", JSON.stringify({ id, at: Date.now() }));
      return reply({ ok: true, set: true });
    }
    if (path === "/xtoys" && req.method === "GET") {
      const x = await env.STORE.get("xtoys", "json");
      return reply({ set: !!(x && x.id), state: (await env.STORE.get("estim", "json")) || null });
    }
    // DG-LAB route (phone): pairing code, caps, status
    if (path === "/dglab" && req.method === "GET") {
      if (!env.DGRELAY) return reply({ error: "relay not deployed yet" }, 503);
      const st = await dgCall(env, "/status");
      st.qr = "https://www.dungeon-lab.com/app-download.php#DGLAB-SOCKET#wss://" + new URL(req.url).host + "/" + st.ctrlId;
      st.route = (await env.STORE.get("estimRoute")) || "dglab";
      return reply(st);
    }
    if (path === "/dglab/caps" && req.method === "POST") return reply(await dgCall(env, "/caps", await req.json().catch(() => ({}))));
    if (path === "/dglab/newcode" && req.method === "POST") return reply(await dgCall(env, "/newcode", {}));
    if (path === "/estim/route" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const r = b.route === "dglab" ? "dglab" : "xtoys";
      const old = (await env.STORE.get("estimRoute")) || "dglab";
      if (r !== old) { await estimStop(env, old); await env.STORE.put("estimRoute", r); }
      return reply({ ok: true, route: r });
    }

    // fetch a finished xAI video for the app (28 Dec): the video link may not allow the phone to download it directly
    if (path.startsWith("/vault/")) return vaultRoute(path, req, env, reply, cors);
    if (path === "/vidfetch" && req.method === "GET") {
      const u = new URL(req.url).searchParams.get("u") || "";
      let h = ""; try { h = new URL(u).hostname; } catch (e) { }
      if (!/^https:/.test(u) || !/(^|\.)x\.ai$|xai|grok/i.test(h)) return reply({ error: "not an xAI video link" }, 400);
      const r = await fetch(u); if (!r.ok) return reply({ error: "fetch " + r.status }, 502);
      return new Response(r.body, { headers: { "Content-Type": r.headers.get("Content-Type") || "video/mp4", "Access-Control-Allow-Origin": "*" } });
    }
    if (path === "/estim" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const act = String(b.action || "");
      const route = (await env.STORE.get("estimRoute")) || "dglab";
      const src = String(b.src || "app").slice(0, 10);
      // stop, VOIDLOCK and unlock always go to BOTH routes
      if (["stop", "voidlock", "unlock"].includes(act)) {
        const [x, d] = await Promise.all([estimXtoys(env, b), env.DGRELAY ? dgCall(env, "/cmd", { action: act }).catch(e => ({ ok: false })) : { ok: false }]);
        const ok = !!(x.ok || d.ok);
        await logAct(env, { k: ok ? "estim" : "estim-fail", t: act + " (both routes)", s: src });
        return reply({ ok, route, xtoys: x, dglab: d, state: route === "dglab" ? d.state : x.state });
      }
      if (route === "dglab") {
        if (!env.DGRELAY) return reply({ ok: false, error: "relay not deployed yet" });
        const d = await dgCall(env, "/cmd", b).catch(e => ({ ok: false, error: "relay error" }));
        const t = { ...b }; delete t.src;
        if (act !== "ping" && src !== "drv") await logAct(env, { k: d.ok ? "estim" : "estim-fail", t: "DG-LAB " + JSON.stringify(t) + (d.ok ? "" : " (" + d.error + ")"), s: src });
        return reply({ ...d, route });
      }
      const x = await estimXtoys(env, b);
      if (x.error === "not set up") return reply({ ok: false, error: "not set up" });
      if (act !== "ping" && src !== "drv") await logAct(env, { k: x.ok ? "estim" : "estim-fail", t: JSON.stringify(x.msg || b) + (x.ok ? "" : " (XToys answered " + x.status + ")"), s: src });
      return reply({ ...x, route });
    }

    if (path === "/pair" && req.method === "POST") {
      const pin = String(100000 + Math.floor(Math.random() * 900000));
      await env.STORE.put("pair", JSON.stringify({ pin, exp: Date.now() + 10 * 60000, tries: 0 }));
      return reply({ pin });
    }

    { const cp = await copyRoute(req, env, new URL(req.url), reply); if (cp) return cp; }
    if (path === "/chat" && req.method === "GET") {
      const data = await env.STORE.get("chat", "json");
      return reply(data || { history: [], updated: 0 });
    }
    if (path === "/chat" && req.method === "PUT") {
      // each device sends its chat; the helper merges it with what it holds and sends the result back
      const body = await req.json().catch(() => ({}));
      const old = (await env.STORE.get("chat", "json")) || { history: [], cleared: 0 };
      const merged = mergeChat(old, body);
      merged.persona = typeof body.persona === "string" && body.persona.trim() ? body.persona.slice(0, 100000) : old.persona;
      // chastity cage record: newest wins
      const bc = body.cage && typeof body.cage === "object" ? body.cage : null;
      merged.cage = bc && (+bc.at || 0) > (+(old.cage && old.cage.at) || 0)
        ? { on: !!bc.on, since: +bc.since || 0, at: +bc.at || 0, log: Array.isArray(bc.log) ? bc.log.slice(-30).map(x => ({ on: +x.on || 0, off: +x.off || 0 })) : [] }
        : old.cage;
      // Vesper's running plan: newest wins
      const bp = body.plan && typeof body.plan === "object" ? body.plan : null;
      merged.plan = bp && typeof bp.text === "string" && (+bp.at || 0) > (+(old.plan && old.plan.at) || 0)
        ? { text: bp.text.slice(0, 1500), at: +bp.at || 0 }
        : old.plan;
      // toy list with his notes (and the Coyote note): newest wins
      const bt = body.toys && typeof body.toys === "object" && Array.isArray(body.toys.list) ? body.toys : null;
      merged.toys = bt && (+bt.at || 0) > (+(old.toys && old.toys.at) || 0)
        ? { at: +bt.at, coy: String(bt.coy || "").slice(0, 8000), list: bt.list.slice(0, 100).filter(t => t && typeof t.n === "string").map(t => ({ n: t.n.slice(0, 80), online: !!t.online, wear: !!t.wear, conn: !!t.conn, note: String(t.note || "").slice(0, 800), disc: !!t.disc, dmax: Math.max(1, Math.min(20, Math.round(+t.dmax || 5))) })), cd: !!bt.cd, cm: Math.max(1, Math.min(100, Math.round(+bt.cm || 30))) }
        : old.toys;
      // the Coyote notes have their own time, so ticking a toy on another device can't bring back old notes
      if (bt || old.toys) {
        const ot = old.toys || {}, oc = +ot.ca || (ot.coy ? +ot.at || 0 : 0), nc = bt ? ("ca" in bt ? +bt.ca || 0 : ("ca" in ot ? 0 : +bt.at || 0)) : 0;
        const take = bt && nc > oc, coy = take ? String(bt.coy || "").slice(0, 8000) : String(ot.coy || ""), ca = Math.max(oc, nc);
        if (merged.toys && (merged.toys.coy !== coy || merged.toys.ca !== ca)) merged.toys = { ...merged.toys, coy, ca };
      }
      const bl = body.ledger && typeof body.ledger === "object" ? body.ledger : null;
      const ml = bl ? lgMerge(old.ledger, bl) : old.ledger;   // part by part, see ledger.js
      merged.ledger = ml && old.ledger && lgSame(ml, old.ledger) ? old.ledger : ml;
      const same = JSON.stringify(merged.history) === JSON.stringify(old.history || []) && merged.cleared === (old.cleared || 0) && merged.persona === old.persona && merged.cage === old.cage && merged.plan === old.plan && merged.ledger === old.ledger && merged.toys === old.toys;
      if (!same) { await nmSet(env, merged, old); await dailyCopy(env, old, merged); merged.updated = Date.now(); await env.STORE.put("chat", JSON.stringify(merged));
        // longer log for the librarian (28 Dec): the chat itself keeps only 60 messages, so a busy evening's start was lost
        // before the nightly read. Keep visible messages for 48 hours (max 600), deduplicated by time + speaker.
        try {
          const lg = (await env.STORE.get("chatlog", "json")) || [], seen = new Set(lg.map(m => m.id || (m.at + m.who))), cut = Date.now() - 48 * 3600000;
          for (const m of merged.history || []) if (m && !m.hide && m.at && !seen.has(m.id || (m.at + m.who))) { lg.push({ id: m.id, at: m.at, who: m.who, text: String(m.text || "").slice(0, 1500) }); seen.add(m.id || (m.at + m.who)); }
          const keep = lg.filter(m => m.at > cut).sort((a, b) => a.at - b.at).slice(-600);
          await env.STORE.put("chatlog", JSON.stringify(keep));
        } catch (e) { }
      }
      else merged.updated = old.updated || 0;
      return reply({ history: merged.history, cleared: merged.cleared, updated: merged.updated, cage: merged.cage || null, plan: merged.plan || null, ledger: merged.ledger || null, toys: merged.toys || null, wake: (await env.STORE.get("wake", "json")) || null, growthText: growthText(await getGrowth(env)), who: (await env.STORE.get("who", "json")) || null, notebookText: nbText(await getNb(env)), newsText: newsText(), chk: (await env.STORE.get("lastchk", "json")) || null, lib: await getLib(env), courses: await getCourses(env), lessons: await getLessons(env) });
    }
    // Vesper's instructions, kept so the helper can wake her while the app is closed
    if (path === "/sys" && req.method === "PUT") {
      const b = await req.json().catch(() => ({}));
      if (typeof b.text !== "string" || !b.text.trim()) return reply({ error: "empty" }, 400);
      await env.STORE.put("sys", JSON.stringify({ text: b.text.slice(0, 300000), at: Date.now() }));
      return reply({ ok: true });
    }
    // her self wake-up: set (minutes, or from_minutes/to_minutes for a random time) or cancel (minutes 0)
    if (path === "/wake" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      if (!(+b.minutes || +b.from_minutes || +b.to_minutes)) { await env.STORE.delete("wake"); return reply({ ok: true, wake: null }); }
      const w = { due: wakeDue(b), note: String(b.note || "").slice(0, 120), at: Date.now() };
      await env.STORE.put("wake", JSON.stringify(w));
      return reply({ ok: true, wake: w });
    }
    // who she is: character, purpose and growth goal, shared between devices (edited in Settings)
    if (path === "/who" && req.method === "GET") return reply((await env.STORE.get("who", "json")) || {});
    if (path === "/who" && req.method === "POST") {
      const b = await req.json().catch(() => ({})); const cur = (await env.STORE.get("who", "json")) || {};
      if (+b.at > (+cur.at || 0)) await env.STORE.put("who", JSON.stringify({ persona: String(b.persona || "").slice(0, 6000), purpose: String(b.purpose || "").slice(0, 8000), goal: String(b.goal || "").slice(0, 500), at: +b.at }));
      return reply({ ok: true });
    }
    // Vesper's notebook (notebook.js)
    if (path === "/notebook" && req.method === "GET") return reply(await getNb(env));
    if (path === "/notebook" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const out = b.op === "read" ? await nbRead(env, b.page) : b.op === "delete" ? await nbDelete(env, b.page) : await nbWrite(env, b);
      if (b.op === "delete" && b.by === "him") await logAct(env, { k: "notebook", t: "{{N}} " + out.toLowerCase(), s: "app" });
      return reply({ out, notebookText: nbText(await getNb(env)) });
    }
    // Vesper's growth: scoreboard, lessons, experiment (see growth.js)
    if (path === "/growth" && req.method === "GET") { const g = await getGrowth(env); return reply({ ...g, week: weekly(g.days || []) }); }
    if (path === "/growth/review" && req.method === "POST") { const g = await getGrowth(env); const out = await runReview(env, g); return reply({ ...out, week: weekly(out.days || []) }); }
    if (path === "/growth/edit" && req.method === "POST") {
      const b = await req.json().catch(() => ({})); const g = await getGrowth(env);
      if (Number.isInteger(b.drop) && g.lessons[b.drop]) { await logAct(env, { k: "growth", t: "{{N}} removed lesson: \"" + g.lessons[b.drop].t.slice(0, 150) + "\"", s: "app" }); g.lessons.splice(b.drop, 1); }
      if (b.dropExperiment && g.experiment) { await logAct(env, { k: "growth", t: "{{N}} cancelled the experiment: \"" + g.experiment.t.slice(0, 150) + "\"", s: "app" }); g.experiment = null; }
      if (typeof b.addLesson === "string" && b.addLesson.trim()) { g.lessons.push({ t: b.addLesson.trim().slice(0, 240), ok: 3, perm: true, at: Date.now(), by: "him" }); await logAct(env, { k: "growth", t: "{{N}} added a lesson: \"" + b.addLesson.trim().slice(0, 150) + "\"", s: "app" }); }
      await env.STORE.put("growth", JSON.stringify(g)); return reply({ ...g, week: weekly(g.days || []) });
    }
    if (path === "/activity" && req.method === "GET") return reply(await readAct(env));
    if (path === "/activity" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const items = Array.isArray(b.items) ? b.items.slice(0, 60).map(x => ({ ...x, s: "app" + (b.dev ? ":" + String(b.dev).slice(0, 6) : "") })) : [];
      await logAct(env, items);
      return reply({ ok: true });
    }
    if (path === "/wake" && req.method === "GET") return reply((await env.STORE.get("wake", "json")) || {});
    if (path === "/mem" && req.method === "GET") {
      const data = await env.STORE.get("mem", "json");
      return reply(data || { n: 0, f: [], gone: [] });
    }
    if (path === "/mem" && req.method === "PUT") {
      const body = await req.json();
      if (!body || !Array.isArray(body.f)) return reply({ error: "bad memory" }, 400);
      await env.STORE.put("mem", JSON.stringify({
        n: +body.n || 0,
        f: body.f.slice(0, 5000),
        gone: Array.isArray(body.gone) ? body.gone.slice(-3000) : [],
        p: typeof body.p === "string" ? body.p.slice(0, 200000) : "",
        pu: +body.pu || 0,
        ret: +body.ret || 0,
        notes: Array.isArray(body.notes) ? body.notes.slice(-200) : [],
        nu: +body.nu || 0
      }));
      return reply({ ok: true });
    }
    if (path === "/key" && req.method === "PUT") {
      const body = await req.json();
      if (!body.key || !String(body.key).startsWith("xai-")) return reply({ error: "not an xAI key" }, 400);
      await env.STORE.put("xai_key", String(body.key));
      return reply({ ok: true });
    }
    // her brain (9 Dec): OpenRouter key for GLM, and which brain is chosen ("glm" or "grok")
    if (path === "/orkey" && req.method === "PUT") {
      const body = await req.json().catch(() => ({}));
      if (!body.key || !String(body.key).startsWith("sk-or-")) return reply({ error: "not an OpenRouter key" }, 400);
      await env.STORE.put("or_key", String(body.key));
      return reply({ ok: true });
    }
    if (path === "/brain" && req.method === "PUT") {
      const body = await req.json().catch(() => ({}));
      await env.STORE.put("brain", body.brain === "grok" ? "grok" : "glm");
      return reply({ ok: true });
    }
    if (path === "/brain" && req.method === "GET") {
      return reply({ brain: (await env.STORE.get("brain")) || "grok", or: !!(await env.STORE.get("or_key")) });
    }
    if (path === "/ai" && req.method === "POST") {
      const r = await proxyGlm(env, await req.text());
      return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
    }
    if (path === "/key" && req.method === "GET") {
      return reply({ stored: !!(await env.STORE.get("xai_key")) });
    }
    if (path === "/grok" && req.method === "POST") {
      const key = await env.STORE.get("xai_key");
      if (!key) return reply({ error: "no key stored" }, 400);
      const r = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
        body: await fill(env, await req.text())
      });
      return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
    }
    // phone notifications for photo checks
    if (path === "/push/sub" && req.method === "PUT") {
      const b = await req.json().catch(() => ({}));
      const s = b.sub;
      if (!s || typeof s.endpoint !== "string" || !s.endpoint.startsWith("https://") || !s.keys || !s.keys.p256dh || !s.keys.auth) return reply({ error: "bad subscription" }, 400);
      const subs = ((await env.STORE.get("subs", "json")) || []).filter(x => x.endpoint !== s.endpoint && (!b.dev || x.dev !== b.dev || x.id !== b.id));
      subs.push({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, dev: String(b.dev || "").slice(0, 40), id: String(b.id || "").slice(0, 40), at: Date.now() });
      await env.STORE.put("subs", JSON.stringify(subs.slice(-10)));
      return reply({ ok: true, subs: subs.length });
    }
    if (path === "/push/unsub" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const subs = ((await env.STORE.get("subs", "json")) || []).filter(x => x.endpoint !== b.endpoint && (!b.id || x.id !== b.id));
      await env.STORE.put("subs", JSON.stringify(subs));
      return reply({ ok: true, subs: subs.length });
    }
    if (path === "/push/test" && req.method === "POST") {
      const sent = await pushAll(env, { title: "Reminder", body: "\u2705 Notifications are working", id: "test" });
      return reply({ ok: true, sent });
    }
    if (path === "/push/check" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const due = +b.due || 0;
      if (!b.id || !due || due < Date.now() - 60000 || due > Date.now() + 48 * 3600000 + 120000) return reply({ error: "bad check" }, 400);
      const c = { id: String(b.id).slice(0, 40), due, cam: b.cam === "back" ? "back" : "front", win: +b.win || 0 };
      await env.STORE.put("pchk", JSON.stringify(c));
      await env.STORE.put("lastchk", JSON.stringify(c), { expirationTtl: 49 * 3600 });
      const subs = (await env.STORE.get("subs", "json")) || [];
      return reply({ ok: true, subs: subs.length, devs: subs.map(x => x.dev) });
    }
    if (path === "/push/check" && req.method === "GET") {
      return reply((await env.STORE.get("lastchk", "json")) || {});
    }
    if (path === "/push/cancel" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const c = await env.STORE.get("pchk", "json");
      if (c && (!b.id || c.id === b.id)) await env.STORE.delete("pchk");
      const l = await env.STORE.get("lastchk", "json");
      if (l && (!b.id || l.id === b.id)) await env.STORE.delete("lastchk");
      return reply({ ok: true });
    }

    // Vesper's photo collection (check-in photos she chose to keep)
    if (path === "/photos" && req.method === "GET") {
      return reply((await env.STORE.get("phidx", "json")) || []);
    }
    if (path === "/photos" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      if (typeof b.data !== "string" || !b.data.startsWith("data:image/") || b.data.length > 8000000) return reply({ error: "bad photo" }, 400);
      const idx = (await env.STORE.get("phidx", "json")) || [];
      if (idx.length >= 300) return reply({ error: "collection full" }, 400);
      const n = idx.reduce((m, x) => Math.max(m, x.n), 0) + 1;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await env.STORE.put("ph:" + id, b.data);
      const e = { n, id, cap: String(b.cap || "").slice(0, 120), at: +b.at || Date.now(), cam: b.cam === "back" ? "back" : "front" };
      idx.push(e);
      await env.STORE.put("phidx", JSON.stringify(idx));
      return reply(e);
    }
    if (path === "/photos/bg" && req.method === "GET") {
      return reply((await env.STORE.get("herbg", "json")) || {});
    }
    if (path === "/photos/bg" && req.method === "PUT") {
      const b = await req.json().catch(() => ({}));
      await env.STORE.put("herbg", JSON.stringify({ n: +b.n || 0, until: +b.until || 0, at: Date.now() }));
      return reply({ ok: true });
    }
    const pm = path.match(/^\/photos\/(\d{1,4})$/);
    if (pm && req.method === "GET") {
      const e = ((await env.STORE.get("phidx", "json")) || []).find(x => x.n === +pm[1]);
      const data = e && (await env.STORE.get("ph:" + e.id));
      if (!data) return reply({ error: "no such photo" }, 404);
      return reply({ ...e, data });
    }
    if (path === "/photos/drop" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const idx = (await env.STORE.get("phidx", "json")) || [];
      const e = idx.find(x => x.n === +b.n);
      if (!e) return reply({ error: "no such photo" }, 404);
      await env.STORE.delete("ph:" + e.id);
      await env.STORE.put("phidx", JSON.stringify(idx.filter(x => x !== e)));
      return reply({ ok: true });
    }

    // copy everything to a newly connected device (kept 30 minutes)
    const bm = path.match(/^\/bundle\/(meta|p\/(\d{1,3}))$/);
    if (bm && req.method === "PUT") {
      await env.STORE.put("bundle:" + (bm[2] || "meta"), await req.text(), { expirationTtl: 1800 });
      return reply({ ok: true });
    }
    if (bm && req.method === "GET") {
      const v = await env.STORE.get("bundle:" + (bm[2] || "meta"));
      if (v === null) return reply({ error: "none" }, 404);
      return new Response(v, { headers: { ...cors, "Content-Type": "application/json" } });
    }
    return reply({ error: "not found" }, 404);
  }
};


// ---- Coyote helpers ----
async function estimStop(env, route) {
  if (route === "dglab") { if (env.DGRELAY) await dgCall(env, "/cmd", { action: "stop" }).catch(() => {}); }
  else await estimXtoys(env, { action: "stop" });
}

// send one command to his XToys "..." script
async function estimXtoys(env, b) {
  const x = await env.STORE.get("xtoys", "json");
  if (!x || !x.id) return { ok: false, error: "not set up" };
  const n = (v, lo, hi, d) => { v = +v; return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const act = String(b.action || "");
  let msg;
  if (act === "set") msg = { action: "set", a: Math.round(n(b.a, 0, 100, 0)), b: Math.round(n(b.b, 0, 100, 0)), ramp: n(b.ramp, 0, 30, 0) };
  else if (act === "zap") msg = { action: "zap", ch: ["a", "b", "both"].includes(b.ch) ? b.ch : "a", level: Math.round(n(b.level, 0, 100, 0)), secs: n(b.secs, 0.2, 5, 1) };
  else if (act === "pause") msg = { action: "set", a: 0, b: 0, ramp: 0 };
  else if (act === "spank") return { ok: false, error: "spanking only works on the DG-LAB route (phone)" };
  else if (["stop", "voidlock", "unlock", "ping"].includes(act)) msg = { action: act };
  else return { ok: false, error: "XToys can't do " + act };
  let ok = false, status = 0;
  try {
    const r = await fetch("https://webhook.xtoys.app/" + encodeURIComponent(x.id), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(msg) });
    status = r.status; ok = r.ok;
  } catch (e) { status = 0; }
  const st = (await env.STORE.get("estim", "json")) || { a: 0, b: 0 };
  if (ok) {
    if (msg.action === "set") { st.a = msg.a; st.b = msg.b; }
    if (msg.action === "stop" || msg.action === "voidlock") { st.a = 0; st.b = 0; }
    if (msg.action === "voidlock") st.locked = true;
    if (msg.action === "unlock") st.locked = false;
    st.at = Date.now(); st.last = msg.action;
    await env.STORE.put("estim", JSON.stringify(st));
  }
  return { ok, status, msg, state: st };
}
