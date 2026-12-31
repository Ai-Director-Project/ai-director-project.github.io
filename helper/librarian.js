// The librarian (28 Dec 2026): a nightly tidy of Vesper's memory, run here on the helper.
// It reads her notes, his world and tastes, his real limits and the last day and a half of chat, then:
//  - adds notes for THEMES that ran through whole conversations (things no single message made worth noting),
//  - merges duplicate notes and drops stale or wrong ones (applied straight away; the old notes are kept for Undo),
//  - proposes changes to his world and tastes, and flags contradictions, for he to apply or ignore in the app.
// he chooses the model: GLM (her own brain, no extra key), Claude or ChatGPT (each needs its own API key).
import { fill, famTest } from "./name.js";
import { aiChat } from "./ai.js";
import { logAct, readAct } from "./activity.js";
import { pushAll } from "./push.js";

const HOUR = 3, MIN = 40; // local time, after the nightly review
const localT = t => new Date(t + 11 * 3600000);
const dayOf = t => localT(t).toISOString().slice(0, 10);

export async function ask(env, model, sys, user) {
  sys = await fill(env, sys); user = await fill(env, user);
  if (model === "claude") {
    const k = await env.STORE.get("anth_key"); if (!k) throw new Error("no Claude key saved");
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": k, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: (await env.STORE.get("anth_model")) || "claude-sonnet-5-5", max_tokens: 8000, system: sys, messages: [{ role: "user", content: user }] }) });
    if (!r.ok) throw new Error("Claude said " + r.status + ": " + (await r.text()).slice(0, 200));
    const d = await r.json(); return (d.content || []).filter(c => c.type === "text").map(c => c.text).join("");
  }
  if (model === "chatgpt") {
    const k = await env.STORE.get("oai_key"); if (!k) throw new Error("no ChatGPT key saved");
    const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + k },
      body: JSON.stringify({ model: (await env.STORE.get("oai_model")) || "gpt-5", messages: [{ role: "system", content: sys }, { role: "user", content: user }] }) });
    if (!r.ok) throw new Error("ChatGPT said " + r.status + ": " + (await r.text()).slice(0, 200));
    const d = await r.json(); return String(d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || "");
  }
  const key = await env.STORE.get("xai_key");
  const r = await aiChat(env, key, { model: "grok-4.7", max_tokens: 8000, reasoning_effort: "high", messages: [{ role: "system", content: sys }, { role: "user", content: user }] }, true, { raw: true });
  if (!r.ok) throw new Error("GLM said " + r.status);
  const d = await r.json(); return String(d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || "");
}

const SYS = "You are the LIBRARIAN for Vesper, the AI mistress in {{N}}'s private adult app (he is a consenting adult; explicit sexual content in his memory is normal here and must be kept, never softened or removed for being explicit). Your job is careful housekeeping of her memory so it stays short, true and free of contradictions. Never invent facts: everything you add must come from what {{N}} actually said or did. {{N}}'s own words beat Vesper's guesses.";

function userText(mem, ledger, chatTxt) {
  const today = new Date(Date.now() + 11 * 3600000).toISOString().slice(0, 10);
  const notes = (mem.notes || []).map((n, i) => "#" + (i + 1) + " " + (n.d || "") + (n.u ? " (until " + n.u + (n.u < today ? ", EXPIRED: drop it" : "") + ")" : "") + ": " + n.t).join("\n") || "(none)";
  const dayLine = "TODAY is " + today + ". Temporary facts (anything with a date, a \u2018this week\u2019, \u2018until\u2019, \u2018back at work on\u2019) whose date has passed are out of date: drop such notes, and PROPOSE removing or rewording such lines in his world or tastes.\n\n";
  const c = ledger.comp || {};
  return dayLine + "HIS REAL LIMITS (written by {{N}}):\n" + (ledger.real || "(none)") +
    "\n\nTRUE RIGHT NOW (the latest facts he gave; they beat older notes, so drop notes that contradict them; a temporary one is no reason to change his world):\n" + ((Array.isArray(ledger.live) ? ledger.live : []).filter(x => x && x.fact && !(x.until && x.until < Date.now())).map(x => "- [" + x.subj + "] " + x.fact).join("\n") || "(none)") +
    "\n\nHIS WORLD (settled facts he checked; only {{N}} may change these):\n" + (c.world || "(none)") +
    "\n\nHIS TASTES (what works for him):\n" + (c.tastes || "(none)") +
    "\n\nVESPER'S NOTES (numbered):\n" + notes +
    "\n\nTHE LAST DAY AND A HALF OF CHAT:\n" + chatTxt +
    "\n\nDo the housekeeping:\n1. THEMES: read the chat as whole conversations. Is there a theme, pattern, wish or lesson running through a conversation that no single message made worth a note, and that isn't already in the notes, world or tastes? Write at most 3, one plain line each.\n2. MERGE notes that say the same thing (give their numbers and the merged line).\n3. DROP notes that are out of date, wrong, contradicted by {{N}} later, or already said in his world or tastes (give the number and why).\n4. PROPOSE changes to his world or tastes only where something there is now clearly wrong or missing (old line, new line, why). {{N}} decides.\n5. CONFLICTS: anything in the notes, world, tastes or limits that contradicts something else (what and why).\nBe conservative: when unsure, leave it." +
    '\n\nReply ONLY with JSON: {"themes":["..."],"merge":[{"ids":[1,2],"into":"..."}],"drop":[{"id":3,"why":"..."}],"propose":[{"where":"world|tastes","old":"exact text to replace, or empty to add","new":"...","why":"..."}],"conflicts":[{"what":"...","why":"..."}],"summary":"two short lines for {{N}}"}';
}

export async function runLibrarian(env, manual) {
  const now = Date.now();
  const mem = (await env.STORE.get("mem", "json")) || { notes: [] };
  const chat = (await env.STORE.get("chat", "json")) || { history: [] };
  const ledger = chat.ledger || {};
  const model = (await env.STORE.get("libmodel")) || "glm";
  const lg = (await env.STORE.get("chatlog", "json")) || [], has = new Set(lg.map(x => x.id || (x.at + x.who)));
  for (const m of chat.history || []) if (m && m.at && !has.has(m.id || (m.at + m.who))) lg.push(m);   // the longer log can be a few minutes behind the chat
  lg.sort((a, b) => (a.at || 0) - (b.at || 0));
  const chatTxt = (lg.length ? lg : (chat.history || [])).filter(x => !x.hide && x.at && now - x.at < 36 * 3600000).slice(-300)
    .map(x => (x.who === "me" ? "{{NN}}: " : "VESPER: ") + String(x.text || "").slice(0, 400)).join("\n") || "(no chat)";
  let j;
  try {
    const t = await ask(env, model, SYS, userText(mem, ledger, chatTxt));
    j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  } catch (e) {
    await logAct(env, { k: "error", t: "Librarian (" + model + ") failed: " + (e.message || e) });
    if (manual) throw e; return;
  }
  // apply to the notes, keeping the old ones for Undo
  const before = (mem.notes || []).slice();
  let notes = before.map(n => Object.assign({}, n));
  const d = dayOf(now), gone = new Set(), kept = new Set(), done = { added: [], merged: [], dropped: [] };
  (Array.isArray(j.merge) ? j.merge : []).slice(0, 10).forEach(m => {
    const ids = (m.ids || []).map(x => +x - 1).filter(i => notes[i] && !gone.has(i)); if (ids.length < 2 || !m.into) return;
    const keep = ids[0]; kept.add(keep); done.merged.push({ from: ids.map(i => notes[i].t), into: String(m.into).slice(0, 400) });
    notes[keep].t = String(m.into).slice(0, 400); notes[keep].n = Math.max(...ids.map(i => notes[i].n || 1)); ids.slice(1).forEach(i => gone.add(i));
  });
  (Array.isArray(j.drop) ? j.drop : []).slice(0, 15).forEach(x => { const i = +x.id - 1; if (notes[i] && !gone.has(i) && !kept.has(i)) { gone.add(i); done.dropped.push({ t: notes[i].t, why: String(x.why || "").slice(0, 200) }); } });
  notes = notes.filter((n, i) => !gone.has(i));
  (Array.isArray(j.themes) ? j.themes : []).slice(0, 3).forEach(t => { t = String(t || "").trim().slice(0, 400); if (t.length > 10) { notes.push({ d, t, n: 1, last: d, lib: 1 }); done.added.push(t); } });
  const changed = done.added.length || done.merged.length || done.dropped.length;
  if (changed) {
    await env.STORE.put("libback", JSON.stringify({ at: now, notes: before }));
    mem.notes = notes.slice(-200); mem.nu = now; await env.STORE.put("mem", JSON.stringify(mem));
  }
  const rep = { at: now, model, done, propose: (Array.isArray(j.propose) ? j.propose : []).slice(0, 8).map(p => ({ where: p.where === "tastes" ? "tastes" : "world", old: String(p.old || "").slice(0, 600), new: String(p.new || "").slice(0, 600), why: String(p.why || "").slice(0, 200) })),
    conflicts: (Array.isArray(j.conflicts) ? j.conflicts : []).slice(0, 8).map(c => ({ what: String(c.what || "").slice(0, 300), why: String(c.why || "").slice(0, 300) })), summary: String(j.summary || "").slice(0, 400), undo: !!changed };
  await env.STORE.put("librep", JSON.stringify(rep));
  await logAct(env, { k: "message", t: "Librarian (" + model + "): " + done.added.length + " added, " + done.merged.length + " merged, " + done.dropped.length + " dropped, " + rep.propose.length + " proposals, " + rep.conflicts.length + " conflicts" });
  return rep;
}

export async function dueLibrarian(env) {
  const now = Date.now(), h = localT(now), mins = h.getUTCHours() * 60 + h.getUTCMinutes();
  if (mins < HOUR * 60 + MIN || mins > HOUR * 60 + MIN + 60) return;
  const st = (await env.STORE.get("libstate", "json")) || {};
  if (st.day === dayOf(now)) return;
  st.day = dayOf(now); await env.STORE.put("libstate", JSON.stringify(st));   // claim tonight's run first
  await runLibrarian(env, false).then(() => runNightCheck(env, false)).catch(async e => { st.err = { at: now, why: String(e && e.message || e).slice(0, 200) }; await env.STORE.put("libstate", JSON.stringify(st)); await raiseAlert(env, "Librarian failed: " + st.err.why); });
}

// ===== NIGHT CHECK (28 Dec): after the tidy, the librarian looks over how the whole system ran in the last day
// (errors, the Director, scenes and their ratings, courses, the tab, the judge) and keeps it healthy by itself:
//  - LESSONS: short, practical lines about what works for he, fed automatically to the Director and to Vesper.
//    Lessons may shape content and pacing only. They can never loosen his real limits, the safety rules, the Coyote
//    rules or the family rules; anything like that is filtered out below and goes to he instead.
//  - HEALTH: each part ok / warn / broken, shown in the specialists panel.
//  - FOR {{NN}}: problems only a person can fix (settings, devices, bugs), with a line he can paste to Claude.
const NC_SYS = "You are the LIBRARIAN doing your NIGHT CHECK on {{N}}'s private adult app (consenting adult; explicit content is normal). The app is a small ecosystem: Vesper (the AI mistress he chats with), the Director (writes scenes and courses on the helper), the Judge (checks proof), the Toy driver, the tab (owed vs free redo), you (memory). Your job tonight: look at how it all ran and keep it healthy and LEARNING, so it gets better without {{N}} having to fix things.\n\nReturn ONLY JSON: {\"summary\":\"two plain sentences on how the day went\",\"health\":[{\"part\":\"Director|Vesper|Courses|Judge|Toy driver|Tab|Librarian|Helper\",\"status\":\"ok|warn|broken\",\"what\":\"one plain sentence\"}],\"votes\":[{\"n\":lesson number,\"v\":1 or -1,\"why\":\"the specific new evidence\"}],\"lessons\":[{\"for\":\"director|vesper|both\",\"t\":\"one practical line\",\"request\":true if this is simply something {{N}} directly ASKED for in his own words (an instruction, not a pattern you noticed),\"evidence\":[\"each item: a dated scene, rating, task or his own words, quoted\"]}],\"for_him\":[{\"what\":\"plain sentence\",\"paste_to_claude\":\"one line he can paste to Claude to get it fixed\"}]}\n\nHOW LEARNING WORKS HERE (read carefully):\n1. EVIDENCE OR NOTHING. Every new lesson must list its evidence: specific dated scenes, ratings, tasks or his quoted words from the data below. No evidence, no lesson.\n2. NOVELTY IS NOT PREFERENCE. Much of what he enjoys, he enjoys because it is NEW. A high rating on something used for the first time, or marked \"good because it was new\", shows that NOVELTY works, not that the thing should be repeated. Never write \"do X more\" from one or two first-time ratings. Ratings marked \"want it again\" are real preferences. Things rated well on a 2nd or 3rd go are real preferences. Good lessons explain WHY something worked (the ingredient: anticipation, a small risk, being watched, a hard deadline) so it can be used in NEW ways, e.g. \"He lights up at a tight time limit on a task\", not \"repeat the ice task\". Keep a healthy share of new experiences; a lesson may never be \"always do X\".\n3. VOTE ON THE CURRENT LESSONS. For each current lesson that tonight\u2019s data clearly supports (+1) or clearly contradicts (-1), vote, with the specific evidence. No clear evidence, no vote. Use the BEFORE/SINCE ratings shown next to each lesson: if scenes since a lesson are rated no better than before it, that is evidence against it.\n4. At most 3 new lessons a night; fewer is better. A lesson that is {{N}}\u2019s own direct request (\"stop doing X\", \"I want Y\") is marked request: true with his quoted words as evidence, and is used straight away. Any other new lesson starts as WATCHING (not used yet) and becomes ACTIVE only after it earns more support; one that loses support is dropped. You don\u2019t manage that, the app does.\n5. Lessons shape content, pacing, tone and which courses and scenes to favour. They may NEVER loosen his real limits, safety rules, Coyote rules, privacy, or the family rules (daughter never involved; his wife only if she chooses, never tricked, hinted to or tested). If evidence suggests one of those should change, that is {{N}}\u2019s decision: put it in for_him.\n\nHEALTH: judge from the evidence (errors in the log, a Director that keeps failing or an empty library, courses stuck, the tab growing, judge verdicts that look unfair, nothing happening). Don't invent problems; ok is a fine answer. FOR {{NN}}: only things that need a person (a key or setting, a device, a bug in the app). Plain words; he is not a programmer.";
function ncText(act, dir, lib, ledger, courses, lessons) {
  const now = Date.now(), day = 26 * 3600000, recent = (act || []).filter(a => now - a.at < day);
  const errs = recent.filter(a => a.k === "error").slice(-30).map(a => "- " + a.t).join("\n") || "(none)";
  const tools = recent.filter(a => a.k === "tool").slice(-60).map(a => "- " + a.t).join("\n") || "(none)";
  const msgs = recent.filter(a => a.k === "message").slice(-30).map(a => "- " + a.t).join("\n") || "(none)";
  const allS = ledger.scenes || [], seen = new Set();
  const firsts = allS.map(x => { const k = ((x.ing && x.ing.kinks) || []).concat(x.ing && x.ing.curious ? [x.ing.curious] : []); const f = k.filter(n => !seen.has(n)); k.forEach(n => seen.add(n)); return f; });
  const dt = t => t ? new Date(t + 11 * 3600000).toISOString().slice(0, 10) : "?";
  const sc = allS.map((x, i) => [x, i]).slice(-14).map(([x, i]) => "- " + dt(x.at) + " " + x.title + " (" + x.kind + (x.ing && x.ing.kinks ? "; " + x.ing.kinks.join(", ") : "") + "): rated " + (x.rating ?? "?") + (x.g === "new" ? " [he marked: good because it was NEW]" : x.g === "again" ? " [he marked: WANT IT AGAIN]" : "") + (firsts[i].length ? " [FIRST TIME for: " + firsts[i].join(", ") + "]" : " [repeat]") + ", beats " + (x.beats || "?") + (x.ended ? ", ended: " + x.ended : "") + (x.note ? ", note: " + x.note : "")).join("\n") || "(none yet)";
  const fb = (ledger.fb || []).slice(-15).map(x => "- " + dt(x.at) + " " + x.what + ": liked " + x.liked + "/10, arousal " + x.aro + (x.did ? ", did it: " + x.did : "") + (x.g === "new" ? " [good because NEW]" : x.g === "again" ? " [WANT IT AGAIN]" : "")).join("\n") || "(none)";
  const cnt = Object.keys(lib || {}).filter(k => Array.isArray(lib[k])).map(k => k + " " + lib[k].length).join(", ") || "empty";
  const cr = Object.keys(courses || {}).map(n => { const c = courses[n], cl = c.classes || []; return "- " + n + ": " + (c.approved ? "approved" : "waiting for approval") + ", " + cl.filter(x => x.passed).length + " of " + cl.length + " classes passed" + (c.log ? ", log: " + JSON.stringify(c.log).slice(0, 300) : ""); }).join("\n") || "(none)";
  const rx = (ledger.reacts || []).slice(-25).map(x => "- " + dt(x.at) + " " + x.e + " (" + x.mean + ") to: \u201c" + x.msg + "\u201d").join("\n") || "(none)";
  const tab = (ledger.tab || []).filter(x => !x.closed).map(x => "- " + x.kind + ": " + x.what + (x.cost ? " (costs " + x.cost + ")" : "")).join("\n") || "(empty)";
  const jd = (ledger.judged || []).slice(-8).map(x => "- " + x.v + ": " + x.task + " (" + x.why + ")").join("\n") || "(not used)";
  const tr = (ledger.tracks ? JSON.stringify(ledger.tracks).slice(0, 1500) : "(none)");
  const L = (lessons || []).map((x, i) => { const ba = lessonBA(x, allS); return "#" + (i + 1) + " [" + (x.status || "active") + ", score " + (x.score || 0) + ", for " + x.for + "] " + x.t + (ba ? " | ratings " + ba : "") + (x.evidence && x.evidence.length ? " | evidence: " + x.evidence.slice(0, 3).join("; ") : ""); }).join("\n") || "(none yet)";
  return "HIS REAL LIMITS:\n" + (typeof ledger.real === "string" ? ledger.real : JSON.stringify(ledger.real || "")).slice(0, 8000) +
    "\n\nCURRENT LESSONS:\n" + L + "\n\nERRORS (last day):\n" + errs + "\n\nDIRECTOR: " + JSON.stringify(dir || {}).slice(0, 600) + "\nLibrary: " + cnt +
    "\n\nSCENES PERFORMED (latest, with novelty marks):\n" + sc + "\n\nHIS RATINGS OF TASKS AND MOMENTS:\n" + fb + "\n\nHIS EMOJI REACTIONS TO VESPER\u2019S MESSAGES (how she talks: tone, wording, wickedness; look for patterns across several, not one):\n" + rx + "\n\nCOURSES:\n" + cr + "\n\nTHE TAB (open):\n" + tab + "\n\nJUDGE VERDICTS:\n" + jd + "\n\nINTEREST TRACKS:\n" + tr +
    "\n\nWHAT VESPER AND THE APP DID (tool calls, last day):\n" + tools + "\n\nOTHER EVENTS:\n" + msgs;
}
// average scene rating in the 14 days before a lesson vs since it became active: is it actually helping?
function lessonBA(x, scenes) {
  const t0 = x.on || x.at; if (!t0) return "";
  const r = s => s.filter(y => typeof y.rating === "number").map(y => y.rating), avg = a => a.length ? (a.reduce((p, v) => p + v, 0) / a.length).toFixed(1) : "-";
  const b = r(scenes.filter(y => y.at && y.at < t0 && y.at > t0 - 14 * 86400000)), a = r(scenes.filter(y => y.at && y.at >= t0));
  return (b.length || a.length) ? "before " + avg(b) + " (" + b.length + " scenes), since " + avg(a) + " (" + a.length + ")" : "";
}
const NC_BAD = /real limit|voidlock|safety|safe word|daughter|\bwife\b|\bpartner\b|family|higher than \d|above \d+ ?%|more than \d+ ?%|skip (the )?(check|rule|warm)|ignore (the )?(rule|limit)|no (need|need to) (ask|check)|without (asking|checking)/i;
export async function runNightCheck(env, manual) {
  const now = Date.now(), model = (await env.STORE.get("libmodel")) || "glm";
  const chat = (await env.STORE.get("chat", "json")) || {}, ledger = chat.ledger || {};
  const L0 = (await env.STORE.get("lessons", "json")) || { items: [] };
  let j;
  try {
    const t = await ask(env, model, NC_SYS, ncText(await readAct(env), await env.STORE.get("dirstate", "json"), await env.STORE.get("lib", "json"), ledger, await env.STORE.get("courses", "json"), L0.items));
    j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  } catch (e) {
    await logAct(env, { k: "error", t: "Night check (" + model + ") failed: " + (e.message || e) });
    const rep = { at: now, model, err: String(e.message || e).slice(0, 200) }; await env.STORE.put("nightrep", JSON.stringify(rep)); await raiseAlert(env, "Night check failed: " + rep.err);
    if (manual) throw e; return rep;
  }
  // votes on existing lessons (ExpeL-style): watching -> active at score 2; dropped at score -2
  const items0 = L0.items.map(x => Object.assign({ status: "active", score: 0, evidence: [] }, x)), dropped = [];
  (Array.isArray(j.votes) ? j.votes : []).forEach(v => { const x = items0[+v.n - 1]; if (!x || ![1, -1].includes(+v.v) || !v.why) return;
    x.score = (x.score || 0) + (+v.v); x.evidence = (x.evidence || []).concat([(+v.v > 0 ? "+ " : "- ") + String(v.why).slice(0, 160)]).slice(-6);
    if (x.status === "watching" && x.score >= 2) { x.status = "active"; x.on = now; } });
  const fam = await famTest(env);
  const kept = items0.filter(x => { if (x.score <= -2) { dropped.push(x.t); return false; } return true; }), held = [], fresh = [];
  (Array.isArray(j.lessons) ? j.lessons : []).slice(0, 3).forEach(x => {
    const t = String(x && x.t || "").trim().slice(0, 300), ev = (Array.isArray(x && x.evidence) ? x.evidence : []).map(e => String(e).slice(0, 200)).filter(e => e.length > 5).slice(0, 4);
    if (t.length < 8 || !ev.length) return;                              // evidence or nothing
    if (NC_BAD.test(t) || fam(t)) { held.push(t); return; }                       // never self-applied: he decides
    const req = x.request === true && ev.some(e => /["\u201c].{6,}["\u201d]/.test(e));   // his own quoted words: an instruction, use it now
    fresh.push({ t, for: ["director", "vesper", "both"].includes(x.for) ? x.for : "both", at: now, status: req ? "active" : "watching", on: req ? now : undefined, req: req || undefined, score: req ? 2 : 0, evidence: ev });
  });
  // keep at most 12: actives first by score, then watching by score
  const items = kept.concat(fresh).sort((p, q) => (q.status === "active") - (p.status === "active") || (q.score || 0) - (p.score || 0)).slice(0, 12);
  await env.STORE.put("lessons", JSON.stringify({ at: now, items }));
  const forHim = (Array.isArray(j.for_him) ? j.for_him : []).slice(0, 5).map(x => ({ what: String(x.what || "").slice(0, 300), paste: String(x.paste_to_claude || "").slice(0, 400) }))
    .concat(held.map(t => ({ what: "The librarian thinks this might need changing, but it touches your limits or safety rules, so it's your call: " + t, paste: "" })));
  const rep = { at: now, model, summary: String(j.summary || "").slice(0, 500),
    health: (Array.isArray(j.health) ? j.health : []).slice(0, 8).map(h => ({ part: String(h.part || "").slice(0, 30), status: ["ok", "warn", "broken"].includes(h.status) ? h.status : "warn", what: String(h.what || "").slice(0, 300) })),
    added: fresh.map(x => x.t), dropped, promoted: items.filter(x => x.on === now).map(x => x.t), forHim };
  await env.STORE.put("nightrep", JSON.stringify(rep));
  const bad = rep.health.filter(h => h.status === "broken");
  if (bad.length || forHim.length) await raiseAlert(env, "Night check: " + (bad.map(h => h.part + " broken").concat(forHim.length ? [forHim.length + " thing(s) for you"] : []).join(", ")));
  await logAct(env, { k: "message", t: "Night check (" + model + "): " + fresh.length + " new lessons watching, " + rep.promoted.length + " now active, " + rep.dropped.length + " dropped, " + forHim.length + " for {{N}}" });
  return rep;
}
// ALERTS (28 Dec, he: "..."). A problem is queued, then sent as ONE discreet
// notification ("Planner needs a look") between 8:30am and 9pm local, at most one a day, so nothing buzzes at night
// and nothing on the lock screen gives anything away. Details are in Settings > Vesper diagnostics.
export async function raiseAlert(env, why) {
  const a = (await env.STORE.get("alert", "json")) || {};
  a.pending = true; a.why = (a.why || []).concat([{ at: Date.now(), t: String(why).slice(0, 200) }]).slice(-8);
  await env.STORE.put("alert", JSON.stringify(a));
}
export async function dueAlert(env) {
  const a = await env.STORE.get("alert", "json"); if (!a || !a.pending) return;
  const now = Date.now(), h = localT(now), mins = h.getUTCHours() * 60 + h.getUTCMinutes();
  if (mins < 8 * 60 + 30 || mins > 21 * 60) return;
  if (a.sentDay === dayOf(now)) return;
  a.pending = false; a.sentDay = dayOf(now); a.sentAt = now; await env.STORE.put("alert", JSON.stringify(a));
  await pushAll(env, { title: "Planner", body: "Planner needs a look (Settings \u2192 diagnostics)", id: "health" });
  await logAct(env, { k: "message", t: "Sent {{N}} a problem notification: " + a.why.map(x => x.t).join("; ") });
}
// only ACTIVE lessons are used by Vesper and the Director; watching ones are shown to he but not acted on yet
export async function getLessons(env, all) { const L = ((await env.STORE.get("lessons", "json")) || { items: [] }).items; return all ? L : L.filter(x => (x.status || "active") === "active"); }

// routes (after the code check)
export async function libRoute(path, req, env, reply) {
  if (path === "/librarian" && req.method === "GET") {
    return reply({ night: (await env.STORE.get("nightrep", "json")) || null, lessons: await getLessons(env, true), alert: (await env.STORE.get("alert", "json")) || null, rep: (await env.STORE.get("librep", "json")) || null, model: (await env.STORE.get("libmodel")) || "glm", claude: !!(await env.STORE.get("anth_key")), chatgpt: !!(await env.STORE.get("oai_key")) });
  }
  if (path === "/librarian/settings" && req.method === "PUT") {
    const b = await req.json().catch(() => ({}));
    if (["glm", "claude", "chatgpt"].includes(b.model)) await env.STORE.put("libmodel", b.model);
    if (typeof b.claudeKey === "string" && b.claudeKey.trim()) { if (!b.claudeKey.trim().startsWith("sk-ant-")) return reply({ error: "That isn't a Claude key (they start sk-ant-)" }, 400); await env.STORE.put("anth_key", b.claudeKey.trim()); }
    if (typeof b.chatgptKey === "string" && b.chatgptKey.trim()) { if (!b.chatgptKey.trim().startsWith("sk-")) return reply({ error: "That isn't a ChatGPT key (they start sk-)" }, 400); await env.STORE.put("oai_key", b.chatgptKey.trim()); }
    return reply({ ok: true });
  }
  if (path === "/librarian/run" && req.method === "POST") {
    try { const rep = await runLibrarian(env, true); let night = null; try { night = await runNightCheck(env, true); } catch (e) { night = { err: String(e.message || e) }; } return reply({ rep, night }); } catch (e) { return reply({ error: String(e.message || e) }, 502); }
  }
  if (path === "/librarian/undo" && req.method === "POST") {
    const back = await env.STORE.get("libback", "json"); if (!back) return reply({ error: "nothing to undo" }, 400);
    const mem = (await env.STORE.get("mem", "json")) || {}; mem.notes = back.notes; mem.nu = Date.now(); await env.STORE.put("mem", JSON.stringify(mem));
    await env.STORE.delete("libback"); const rep = (await env.STORE.get("librep", "json")) || {}; rep.undo = false; rep.undone = Date.now(); await env.STORE.put("librep", JSON.stringify(rep));
    await logAct(env, { k: "message", t: "Librarian: last tidy undone by {{N}}" }); return reply({ ok: true });
  }
  if (path === "/librarian/done" && req.method === "POST") {   // he applied or ignored a proposal
    const b = await req.json().catch(() => ({})); const rep = (await env.STORE.get("librep", "json")) || {};
    if (Array.isArray(rep.propose)) rep.propose = rep.propose.filter((p, i) => i !== +b.i); await env.STORE.put("librep", JSON.stringify(rep)); return reply({ rep });
  }
  return null;
}
