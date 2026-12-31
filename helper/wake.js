// Vesper's self wake-ups (added 29 Nov 2026).
// She sets a wake-up from the app (wake_later tool). When it comes round, the helper wakes her even if
// the app is closed: she sees her instructions and the recent chat, then either writes to he (he gets a
// discreet notification), sets a photo check, sets her next wake-up, or stays quiet.
// Limits agreed with he: no wake-ups 10pm-7am (his time) and at most 8 a day.
import { lgTouch } from "./ledger.js";
import { pushAll } from "./push.js";
import { logAct } from "./activity.js";
import { growthText, getGrowth } from "./growth.js";
import { getNb, nbText, nbWrite, nbRead, nbDelete, NB_TOOLS } from "./notebook.js";
import { newsText } from "./news.js";
import { aiChat } from "./ai.js";

const TZ = "Australia/Melbourne";
const MODEL = "grok-4.20-0309-non-reasoning";
const QUIET_FROM = 22, QUIET_TO = 7, MAX_PER_DAY = 8;
const MIN_MS = 10 * 60000, MAX_MS = 48 * 3600000;

const parts = t => Object.fromEntries(new Intl.DateTimeFormat("en-AU", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", hourCycle: "h23" })
  .formatToParts(new Date(t)).map(p => [p.type, p.value]));
const dayOf = t => { const p = parts(t); return p.year + "-" + p.month + "-" + p.day; };
const hourOf = t => +parts(t).hour;
export const quiet = t => { const h = hourOf(t); return h >= QUIET_FROM || h < QUIET_TO; };
const stamp = t => new Date(t).toLocaleString("en-AU", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).toLowerCase();
const fmtMins = m => { m = Math.round(m); if (m < 60) return m + " minutes"; if (m < 1440) return Math.round(m / 6) / 10 + " hours"; return Math.round(m / 144) / 10 + " days"; };

// next allowed moment at or after t: outside quiet hours (plus a little randomness if moved)
function nextAllowed(t, mustChangeDay) {
  const startDay = dayOf(t); let moved = false;
  for (let i = 0; i < 400 && (quiet(t) || (mustChangeDay && dayOf(t) === startDay)); i++) { t += 10 * 60000; moved = true; }
  return moved ? t + Math.floor(Math.random() * 30 * 60000) : t;
}

// due time from what Vesper asked for: exact minutes, or a random time in a window
export function wakeDue(a, now = Date.now()) {
  let lo = +a.minutes || +a.from_minutes || 0, hi = +a.to_minutes || lo;
  if (hi < lo) [lo, hi] = [hi, lo];
  const mins = lo + Math.random() * (hi - lo);
  const due = now + Math.max(MIN_MS, Math.min(MAX_MS, mins * 60000));
  return nextAllowed(due, false);
}

const PHOTO = /\[PHOTO(?:\s+(now|\d{1,4}(?:\.\d+)?))?(?:\s*(h|hr|hrs|hours?|m|min|mins|minutes?)\b)?(?:\s+(front|back))?\s*\]/i;
const WAKE = /\[WAKE\s+(\d{1,4})(?:\s*-\s*(\d{1,4}))?(?:\s+([^\]]{1,120}))?\]/i;

export async function dueWake(env) {
  const w = await env.STORE.get("wake", "json");
  if (!w || !w.due || w.due - Date.now() > 58000) return;
  const now = Date.now();
  // quiet hours and daily cap: move it rather than drop it
  if (quiet(now)) { w.due = nextAllowed(now, false); await env.STORE.put("wake", JSON.stringify(w)); await logAct(env, { k: "wake", t: "Wake-up" + (w.note ? " (\"" + w.note + "\")" : "") + " fell in quiet hours; moved to " + stamp(w.due) }); return; }
  const cnt = (await env.STORE.get("wakecnt", "json")) || {};
  const today = dayOf(now);
  if (cnt.day === today && cnt.n >= MAX_PER_DAY) { w.due = nextAllowed(now, true); await env.STORE.put("wake", JSON.stringify(w)); await logAct(env, { k: "wake", t: "Daily limit of " + MAX_PER_DAY + " wake-ups reached; moved to " + stamp(w.due) }); return; }
  await env.STORE.delete("wake");
  await env.STORE.put("wakecnt", JSON.stringify({ day: today, n: (cnt.day === today ? cnt.n : 0) + 1 }));
  const log = [];
  try { await runWake(env, w, log); }
  catch (e) { console.log("wake failed", e && e.message); log.push({ k: "error", t: "Wake-up crashed: " + (e && e.message || e) }); }
  await logAct(env, [{ k: "wake", t: "Woke up (" + ((cnt.day === today ? cnt.n : 0) + 1) + " of " + MAX_PER_DAY + " today)" + (w.note ? ": \"" + w.note + "\"" : "") }].concat(log));
}

// The stored instructions hold the situation board as it was when the app last chatted, so it can be hours old.
// Rebuild it at wake time from the shared ledger: Private only counts until its own end time; anything missing means Not private.
// (Wording and mode lists mirror sitText() in index.html.)
const MODES_LOW = ["study partner", "teasing", "daring", "planning together"], MODES_PRIV = ["warm-up", "in charge", "ruthless", "aftercare"];
const BOARD = /\n\nSITUATION BOARD \(set by[\s\S]*?\n- Modes for this situation: [^\n]*/g;
export function freshBoard(text, sit, now = Date.now()) {
  const z = sit || {}, priv = z.priv === true && +z.privUntil > now, modes = priv ? MODES_PRIV : MODES_LOW;
  const mode = modes.includes(z.mode) && +z.modeUntil > now ? z.mode : "";
  const b = "\n\nSITUATION BOARD (set by {{N}}\u2019s button, checked just now; this is the truth, don\u2019t guess, and it beats anything older in the chat):\n- Privacy: " +
    (priv ? "PRIVATE until " + stamp(+z.privUntil) + " (he tapped Private)."
      : z.beside && +z.besideUntil > now ? "BESIDE SOMEONE until " + stamp(+z.besideUntil) + ": someone is right next to him. Nothing that could be seen or heard, no toys; keep any message short and innocent-looking."
      : "DISCREET (not alone; at home with family, out, or in the car). Discreet play is ON: secret teasing, small dares nobody else would notice. Toys stay locked until he says yes in the app.") +
    "\n- Your mode: " + (mode ? mode.toUpperCase() + ", until " + stamp(+z.modeUntil) + "." : "none set. Choose one of the modes below for this message.") +
    "\n- Modes for this situation: " + modes.join(", ") + ".";
  return text.replace(BOARD, "") + b;
}

// What he has said is true NOW (ledger.live, written by update_fact in the app), rebuilt at wake time so an old reminder, plan or
// note can't win over it. The heading mirrors LIVE_HEAD in index.html.
const LIVE = /\n\nTRUE RIGHT NOW \(the latest facts;[\s\S]*?taps the button\./g;
export function freshLive(text, ledger, w, plan, now = Date.now()) {
  const L = (ledger && Array.isArray(ledger.live) ? ledger.live : []).filter(x => x && x.fact && !(x.until && x.until < now));
  const newest = Math.max(0, ...L.map(x => +x.at || 0)), old = [];
  if (newest && w && newest > (+w.at || 0)) old.push("the reminder that woke you" + (w.note ? " (\"" + w.note + "\")" : ""));
  if (newest && plan && plan.text && newest > (+plan.at || 0)) old.push("your plan");
  return text.replace(LIVE, "") + "\n\nTRUE RIGHT NOW (the latest facts; they BEAT anything older: his world, notes, your plan, reminders and earlier chat):" +
    (L.length ? L.map(x => "\n- [" + x.subj + "] " + x.fact + " (told " + stamp(x.at) + (x.until ? "; true until " + stamp(x.until) : "") + ")").join("") : "\n- (nothing special noted)") +
    (old.length ? "\nWRITTEN BEFORE the newest of these facts: " + old.join(" and ") + ". Where they disagree, follow the facts and ignore the old wording" + (old.includes("your plan") ? "; update your plan with set_plan" : "") + "." : "") +
    "\nBeing alone in the house still isn\u2019t PRIVATE until he taps the button.";
}

async function runWake(env, w, log = []) {
  const key = await env.STORE.get("xai_key");
  const hasOr = !!(await env.STORE.get("or_key"));
  const sys = await env.STORE.get("sys", "json");
  const chat = (await env.STORE.get("chat", "json")) || { history: [], cleared: 0 };
  if ((!key && !hasOr) || !sys || !sys.text) { log.push({ k: "error", t: "Couldn\u2019t wake her: " + ((!key && !hasOr) ? "no AI key stored in the helper" : "her instructions aren\u2019t stored in the helper yet (open the app once)") }); return; }
  const now = Date.now();
  const hist = (chat.history || []).slice(-20);
  const mine = hist.filter(m => m.who === "me" && !m.hide && m.at);
  const last = mine[mine.length - 1];
  let system = freshBoard(sys.text, chat.ledger && chat.ledger.sit, now);
  system += chat.plan && chat.plan.text ? "\n\nYOUR CURRENT PLAN (written by you, " + stamp(chat.plan.at) + "):\n" + chat.plan.text : "\n\nYOUR CURRENT PLAN: none yet.";
  system = freshLive(system, chat.ledger, w, chat.plan, now);
  system += "\n\nRIGHT NOW it is " + stamp(now) + " ({{N}}’s local time)." + (last ? " {{N}} last wrote " + fmtMins((now - last.at) / 60000) + " ago." : "");
  if (chat.ledger && Array.isArray(chat.ledger.tasks)) {
    const d = dayOf(now), tt = chat.ledger.tasks.filter(x => x.status === "open" || dayOf(x.set || 0) === d);
    system += "\n\nTODAY\u2019S LEDGER: " + (tt.map(x => "#" + x.id + " " + (x.kind === "standing" ? "[standing rule] " : "") + x.t + " (" + (x.kind === "standing" ? "until " : "due ") + stamp(x.due) + (x.status === "open" && x.due < now ? ", OVERDUE" : "") + "): " + x.status).join("; ") || "no tasks yet") + ". Orgasm permission today: " + (chat.ledger.perm && dayOf(chat.ledger.perm.at || 0) === d ? (chat.ledger.perm.allowed ? "allowed" : "denied") : "not decided") + ". If he has already reported on a task in the chat, record it with a tag like [RESULT #3 done] (done, late, missed, broken or ended); otherwise ask him about overdue tasks.";
  }
  system += "\n\nTRAINING LEVELS AND PROTOCOLS: switched off ({{N}}\u2019s choice, 6 Dec). No rules, rituals or protocols; an occasional playful ritual is fine if it genuinely adds to the fun.";
  system += growthText(await getGrowth(env));
  if (chat.cage && chat.cage.since) system += "\nChastity cage: " + (chat.cage.on ? "ON since " : "OFF since ") + stamp(chat.cage.since) + ".";
  system += nbText(await getNb(env));
  system += newsText();
  const msgs = [{ role: "system", content: system }].concat(hist.map(m => ({ role: m.who === "me" ? "user" : "assistant", content: (m.who === "me" && m.at ? "[sent " + stamp(m.at) + "] " : "") + m.text })));
  msgs.push({ role: "user", content: "[The app: your self wake-up" + (w.note ? " (\"" + w.note + "\")" : "") + " has come round. The app is CLOSED and {{N}} is not looking at it; this is you reaching out on your own. Look at your plan, the time and where things were left, then decide. You can: write him one short message (he gets a discreet notification and reads it when he opens the app); add [PHOTO 0 front] or [PHOTO 0 back] for a photo check right now (or a number of minutes ahead); add [WAKE 90] or [WAKE 60-180] to set your next wake-up in minutes (a range picks a random moment); You can't use toys or the key box from here. Remember he may not be alone: keep it discreet unless the SITUATION BOARD says PRIVATE. If there's nothing worth saying, reply with just [QUIET] (you can still add a [WAKE ...]).\nThis is also your own thinking time. Before you decide, you can use your tools: research something new (at most 1 this wake-up, " + WAKE_RESEARCH_PER_DAY + " a day across wake-ups), develop ideas or plans in your notebook, update your plan with set_plan, and save good task ideas with save_task_idea. Use them when they help you find new experiences for him and learn what excites him; you don't have to use any. Then finish with your message (or [QUIET]) and your next [WAKE ...].]" });

  const tools = NB_TOOLS.concat(WAKE_TOOLS);
  const call = async (withTools) => {
    const r = await aiChat(env, key, withTools ? { model: MODEL, messages: msgs, max_tokens: 1500, tools } : { model: MODEL, messages: msgs, max_tokens: 600 }, false);
    if (!r.ok) { log.push({ k: "error", t: "Her AI refused the wake-up (code " + r.status + "): " + (await r.text().catch(() => "")).slice(0, 200) }); return null; }
    const d = await r.json().catch(() => null);
    return d && d.choices && d.choices[0] && d.choices[0].message || null;
  };
  let reply = "", researched = 0;
  for (let step = 0; step < 6; step++) {
    const m = await call(step < 5);
    if (!m) return;
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
    if (!calls.length) { reply = String(m.content || "").trim(); break; }
    msgs.push({ role: "assistant", content: m.content || "", tool_calls: calls });
    for (const c of calls) {
      let a = {}; try { a = JSON.parse(c.function && c.function.arguments || "{}"); } catch (e) { }
      const name = c.function && c.function.name; let out;
      try { out = await wakeTool(env, key, name, a, () => researched++ < 1); } catch (e) { out = "That didn't work (" + (e && e.message || "error") + ")."; }
      log.push({ k: /didn.t work|failed|not saved|no research left/i.test(out) ? "tool-fail" : "tool", t: "(wake-up) " + name + " " + JSON.stringify(a).slice(0, 200) + " → " + String(out).slice(0, 250) });
      msgs.push({ role: "tool", tool_call_id: c.id, content: String(out) });
    }
  }
  if (!reply) { log.push({ k: "error", t: "Grok sent back an empty reply" }); return; }

  const done = [];
  // next wake-up
  const wm = reply.match(WAKE);
  if (wm) {
    const due = wakeDue({ from_minutes: +wm[1], to_minutes: wm[2] ? +wm[2] : +wm[1] }, now);
    await env.STORE.put("wake", JSON.stringify({ due, note: (wm[3] || "").trim().slice(0, 120), at: now }));
    done.push("next wake-up set for " + stamp(due));
  }
  // photo check
  const pm = reply.match(PHOTO);
  if (pm) {
    const n = pm[1] && pm[1].toLowerCase() !== "now" ? +pm[1] : 0;
    const mins = /^h/i.test(pm[2] || "") ? n * 60 : n;
    const due = now + Math.max(60000, Math.min(MAX_MS, mins * 60000));
    const c = { id: "hw-" + now.toString(36) + Math.random().toString(36).slice(2, 6), due, cam: (pm[3] || "front").toLowerCase() === "back" ? "back" : "front", win: 0 };
    await env.STORE.put("pchk", JSON.stringify(c));
    await env.STORE.put("lastchk", JSON.stringify(c), { expirationTtl: 49 * 3600 });
    done.push("photo check (" + c.cam + " camera) due " + stamp(due));
  }
  // task results recorded from a wake-up
  const res = [...reply.matchAll(/\[RESULT\s+#?(\d+)\s+(done|late|missed|broken|ended)\]/gi)];
  if (res.length) {
    const c2 = (await env.STORE.get("chat", "json")) || chat;
    if (c2.ledger && Array.isArray(c2.ledger.tasks)) {
      for (const m of res) { const x = c2.ledger.tasks.find(t => t.id === +m[1]); if (x) { x.status = m[2].toLowerCase(); done.push("task #" + x.id + " recorded as " + x.status); } }
      lgTouch(c2.ledger, "tasks"); await env.STORE.put("chat", JSON.stringify(c2));
    }
  }
  const text = reply.replace(/\[RESULT[^\]]*\]/gi, "").replace(/\[(?:QUIET|WAKE[^\]]*|NOTE:[^\]]*)\]/gi, "").replace(new RegExp(PHOTO.source, "gi"), "").trim();

  // add to the shared chat (re-read it in case a device synced meanwhile)
  const cur = (await env.STORE.get("chat", "json")) || chat;
  const id = () => now.toString(36) + Math.random().toString(36).slice(2, 7);
  cur.history = (cur.history || []).concat([{ id: id(), who: "me", hide: true, at: now, text: "[The app: your self wake-up" + (w.note ? " (\"" + w.note + "\")" : "") + " came round while the app was closed." + (done.length ? " Done: " + done.join("; ") + "." : "") + "]" }]);
  if (text) cur.history.push({ id: id(), who: "them", at: now + 1, text });
  cur.history = cur.history.slice(-200);
  cur.updated = Date.now();
  await env.STORE.put("chat", JSON.stringify(cur));
  if (text) await pushAll(env, { title: "Reminder", body: "You have 1 new reminder", id: "msg" });
  log.push({ k: text ? "message" : "quiet", t: (text ? "Messaged him: \"" + text.slice(0, 200) + (text.length > 200 ? "…" : "") + "\"" : "Chose to stay quiet") + (done.length ? ". Also: " + done.join("; ") : "") + (wm ? "" : ". Set no next wake-up") });
}

// tools she can use while waking with the app closed (added 6 Dec 2026)
const WAKE_RESEARCH_PER_DAY = 3;
const WAKE_TOOLS = [
  { type: "function", function: { name: "research", description: "Search the internet for fresh ideas or facts. Costs real money: at most 1 per wake-up and " + WAKE_RESEARCH_PER_DAY + " a day. Save what you find in your notebook or as task ideas.", parameters: { type: "object", properties: { question: { type: "string" } }, required: ["question"] } } },
  { type: "function", function: { name: "set_plan", description: "Replace your running plan (short and current: what is set, what is next, what you are building towards).", parameters: { type: "object", properties: { plan: { type: "string" } }, required: ["plan"] } } },
  { type: "function", function: { name: "save_task_idea", description: "Save a task idea to his task folder, with full details.", parameters: { type: "object", properties: { task: { type: "string", description: "Short name and one-line summary" }, details: { type: "string" }, private: { type: "boolean", description: "true if it needs him alone" }, source: { type: "string", enum: ["online", "vesper"] } }, required: ["task"] } } }
];

async function wakeTool(env, key, name, a, mayResearch) {
  if (name === "notebook_write") return await nbWrite(env, a);
  if (name === "notebook_read") return await nbRead(env, a.page);
  if (name === "notebook_delete") return await nbDelete(env, a.page);
  if (name === "set_plan") {
    const t = String(a.plan || "").trim().slice(0, 1500); if (!t) return "Not saved: the plan was empty.";
    const c = (await env.STORE.get("chat", "json")) || { history: [] }; c.plan = { text: t, at: Date.now() }; c.updated = Date.now();
    await env.STORE.put("chat", JSON.stringify(c)); return "Plan saved.";
  }
  if (name === "save_task_idea") {
    const t = String(a.task || "").trim().slice(0, 240); if (t.length < 4) return "Not saved: too short.";
    const c = (await env.STORE.get("chat", "json")) || { history: [] }; const L = c.ledger = c.ledger || { tasks: [] }; L.bank = L.bank || [];
    if (L.bank.some(b => b.t.toLowerCase() === t.toLowerCase())) return "Already in his task folder.";
    const id = Math.max(L.bankN || 0, ...L.bank.map(b => +b.id || 0)) + 1; L.bankN = id;
    const b = { id, t, where: a.private ? "private" : "house", src: a.source === "online" ? "online" : "vesper", at: Date.now() };
    if (a.details) b.details = String(a.details).trim().slice(0, 4000);
    L.bank.push(b); L.bank = L.bank.slice(-150); lgTouch(L, "bank"); if (L.ft) L.ft.bankN = L.at; c.updated = Date.now();
    await env.STORE.put("chat", JSON.stringify(c)); return "Saved as task file #" + id + ".";
  }
  if (name === "research") {
    if (!mayResearch()) return "No research left this wake-up (1 per wake-up).";
    const today = dayOf(Date.now()); const cnt = (await env.STORE.get("wakeresearch", "json")) || {};
    const n = cnt.day === today ? cnt.n : 0;
    if (n >= WAKE_RESEARCH_PER_DAY) return "No research left today from wake-ups (limit " + WAKE_RESEARCH_PER_DAY + "). Use your notebook and imagination.";
    await env.STORE.put("wakeresearch", JSON.stringify({ day: today, n: n + 1 }));
    const sys = "You research for Vesper, the AI mistress in {{N}}\u2019s private adult app (he is a consenting adult). Use web search, at most 3 searches. Then give a short, practical summary (under 300 words): concrete ideas or facts she can use, written so she can turn them into tasks for {{N}}. Skip anything dangerous. List your main sources at the end (site names only).";
    const body = m => JSON.stringify({ model: m, input: [{ role: "system", content: sys }, { role: "user", content: String(a.question || "").slice(0, 500) }], tools: [{ type: "web_search" }], max_output_tokens: 2500 });
    let r = await fetch("https://api.x.ai/v1/responses", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key }, body: body(MODEL) });
    if (r.status === 400 || r.status === 404) r = await fetch("https://api.x.ai/v1/responses", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key }, body: body("grok-4.7") });
    if (!r.ok) { await env.STORE.put("wakeresearch", JSON.stringify({ day: today, n })); return "Research failed (" + r.status + ")."; }
    const j = await r.json(); let t = j.output_text || "";
    if (!t) for (const o of (j.output || [])) for (const c of (o.content || [])) if (c.type === "output_text" && c.text) t += c.text;
    return (t ? String(t).slice(0, 3500) : "No results.") + "\n\n(Wake-up research " + (n + 1) + " of " + WAKE_RESEARCH_PER_DAY + " today. Keep what matters in your notebook.)";
  }
  return "Not available while the app is closed.";
}
