// The Director on the helper (26 Dec 2026): writes Vesper's scenes in the background, so the library fills
// while the app is closed. The app uploads the Director's brief (his memory, play list, cards, tracks, rules)
// and the scene settings (types, shapes, twists, visuals, format) as "dirbrief"; this file deals the ingredients,
// asks the reasoning model for a draft and a critique pass, checks the result (mild start, Coyote steps,
// no devices in discreet scenes) and stores it in the library ("lib"). The app takes scenes from here.
import { raiseAlert, getLessons } from "./librarian.js";
import { aiChat } from "./ai.js";
import { logAct } from "./activity.js";
import { famTest } from "./name.js";

const GAP = 4 * 60000;          // at most one scene every 4 minutes
const AUTO = false;                             // 30 Dec: no stocking up while things keep changing; scenes are only written when he taps "Write one now". true = keep the library full again
const PHOTO_OLD = /made (you|him|me) do|(kept|her|my|your|old) (photo|picture|collection)|photos? (from|in) (her|my|your|the) collection|flash(es|ed|ing)? (up )?(a |one |some |his |her |my )*(photo|picture)/i;   // discreet days only (30 Dec), same as index.html
const PER_DAY = 12, TRIES_DAY = 16;             // and at most 30 a day (cost guard)

export async function getLib(env) {
  const L = (await env.STORE.get("lib", "json")) || {};
  if (L.v !== 6) return { v: 6 };   // v3 to v6 (30 Dec): scenes written before the arousal rules are thrown away
  delete L.shower;   // 30 Dec: that window is gone
  return L;
}
const pick = (arr, avoid) => { const p = arr.filter(x => !avoid.includes(x)); const a = p.length ? p : arr; return a[Math.floor(Math.random() * a.length)]; };

// what does the physical work (mirrors dirEngines, dirEnding and dirTrim in index.html)
const engines = (es, ts) => { const o = ["his own hand", "his own hand, with porn she controls", "his own hand, with porn she controls", "his own hand, with porn she controls"]; if (es) o.push("Coyote e-stim with porn she controls, his hand to finish if he needs it", "Coyote e-stim with porn she controls, his hand to finish if he needs it"); ts.forEach(t => o.push(t + " (Lovense) on top of his own hand")); return o; };
const ending = () => { const r = Math.random(); return r < 0.7 ? "release" : r < 0.9 ? "denial" : "ruined"; };
function trim(g, lastPush, lastDeal) {
  if (g.kind === "dday") return g;
  g.ending = ending();
  if (g.kind !== "shower" && g.ending !== "denial") { const P = ["humiliation, in her words","a little pain (something he owns, small and markless)","both, lightly: her words and a little pain","praise and filthy talk instead of pain"]; g.push = pick(P.slice(0, 3).concat(P), [lastPush]); g.deal = pick(["negotiation", "negotiation", "she pushes", "she names it"], [lastDeal]); }
  if (!/porn/.test(g.device) || !/^porn/.test(g.visual)) g.visual = "";
  const x = ["curious", "track", "twist"].filter(k => g[k]), keep = x.length ? x[Math.floor(Math.random() * x.length)] : "";
  x.forEach(k => { if (k !== keep) g[k] = ""; }); return g;
}

// The basics of arousal, checked by code (30 Dec). The same function is in index.html: change both.
export function arousalCheck(sc, kind) {
  const p = [], bs = sc.beats || [], sh = kind === "shower", day = kind === "pday";
  if (kind === "dday") return p;
  const down = /count(s|ing|ed)?[ -]?(him |you )?down\b|countdown/i, order = /\b(come|comes|cum|cums|finish|finishes|orgasm) (now|on (my|her|the|your) (command|count|order|word)|when (I|she) (say|says|count|counts|reach|reaches|hit|hits))/i;
  let prev = null;
  bs.forEach((b, i) => {
    const y = b.body || {}, n = "beat " + (i + 1), txt = b.name + " " + b.say + " " + b.do;
    if (String(y.how || "").length < 8) p.push(n + " doesn't say what is physically touching or stimulating him, and how");
    if (i === 0 && b.close > 4) p.push("it starts with him already close to coming");
    if (!sh && !day && prev !== null && b.close - prev > 4) p.push(n + " jumps from " + prev + " to " + b.close + " out of 10 close; nobody climbs that fast");
    if ((down.test(txt) || order.test(txt)) && b.close < 8) p.push(n + " counts him down or orders him to come when he is only " + b.close + " out of 10 close");
    if (!day && i > 0 && y.source === "none" && b.minutes > 10 && i < bs.length - 1) p.push(n + " leaves him with no stimulation for " + b.minutes + " minutes");
    prev = b.close;
  });
  const st = bs.filter(b => b.body && b.body.source !== "none"), last = st[st.length - 1];
  if (!last) { p.push("nothing ever stimulates him"); return p; }
  if (sc.ending === "release") {
    if (last.close < 8) p.push("he is meant to come, but by the last stimulating beat he is only " + last.close + " out of 10 close");
    if (last.minutes < (sh ? 2 : 4)) p.push("the finishing beat is too short; he needs steady, unbroken stimulation");
    if (st.reduce((a, b) => a + b.minutes, 0) < (sh ? 5 : 15)) p.push("too few minutes of real stimulation in total for him to come");
    const q = st[st.length - 2]; if (q && q.body.source !== last.body.source && !sh) p.push("it changes what is stimulating him right at the end; the last two stimulating beats must use the same source");
  }
  return p;
}

// it must be about HIM: counts details really copied from his own information. Same function in index.html.
export function usesCheck(sc, own, kind) {
  const nm = t => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), hay = " " + nm(own) + " ", need = kind === "dday" || kind === "shower" ? 2 : 4, th = kind !== "dday" && String(sc.theme || "").length < 15 ? ["it has no theme tying the porn, the threat and the price together"] : [];
  if (hay.length < 600) return th;
  const ok = new Set((sc.uses || []).map(u => nm(u.quote)).filter(q => q.length >= 10 && hay.includes(q)));
  return ok.size >= need ? th : th.concat(["it is generic: only " + ok.size + " real details from his own notes, tastes, interest cards, rated tasks or past scenes are used, and it needs at least " + need + ". Weave them into what happens, and list each in uses with its exact words copied from his information"]);
}
// things that can't be used together (his own cards, sent with the brief). Same function in index.html: change both
export function clashCheck(sc, C) {
  C = Array.isArray(C) ? C : []; if (!C.some(x => x.no.length)) return [];
  const cnt = {}; C.forEach(x => x.k.forEach(w => cnt[w] = (cnt[w] || 0) + 1));
  const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), has = (x, t) => x.k.some(w => cnt[w] === 1 && new RegExp("(^|[^a-z0-9])" + esc(w) + "(e?s)?($|[^a-z0-9])").test(t));
  const GONE = /\b(off|out|remov\w*|without|no|not|never|instead|swap\w*|unlock\w*|away|later|put aside|key|keys)\b|n.t\b/, ON = /\b(on|in|into|inside|wear\w*|insert\w*|slid\w*|lock\w*|put\w*|push\w*|fit\w*)\b/, ALL = /\b(tak|pull|slid|slip)\w* (it|them|everything|the \w+) (off|out)\b/;
  const worn = new Map(), bad = [];
  (sc.beats || []).forEach((b, i) => {
    const d = b.device || {}, used = new Map(), gone = new Set(), S = String(b.do || "").toLowerCase().replace(/[\u2018\u2019]/g, "'").split(/[.;!?\n]+/);
    if (d.type === "toy" && d.toy) { const t = String(d.toy).toLowerCase(), x = C.find(y => y.n.toLowerCase() === t) || C.find(y => has(y, t)); if (x) used.set(x, t); }
    S.forEach(t => { if (ALL.test(t)) worn.forEach((v, x) => gone.add(x)); C.forEach(x => { if (!has(x, t)) return; if (GONE.test(t)) gone.add(x); else { used.set(x, (used.get(x) || "") + " " + t); if (x.st && ON.test(t)) worn.set(x, t); } }); });
    gone.forEach(x => { used.delete(x); worn.delete(x); });
    const now = new Map([...worn, ...used]);
    now.forEach((t, x) => x.no.forEach(n => {
      const ca = n.toLowerCase() === "coyote a", y = ca ? null : C.find(z => z.n.toLowerCase() === n.toLowerCase());
      if (ca ? !(d.type === "coyote" && +d.a > 0) : !(y && now.has(y))) return;
      if (!used.size && !ca) return;
      const all = t + " " + (ca ? S.join(" ") : now.get(y)); if (x.un.some(w => all.includes(w))) return;
      const m = "beat " + (i + 1) + " uses " + x.n + " and " + (ca ? "the Coyote on his penis (channel A)" : y.n) + " at the same time, which is impossible. Drop one, or have him take the first one off in an earlier beat and say so";
      if (!bad.includes(m)) bad.push(m);
    }));
  });
  return bad.slice(0, 4);
}
const NOT = /countdown/i;   // never a scene's main idea

function draw(kind, B, chat) {
  const L = chat.ledger || {}, K = B.kinds[kind], priv = K.where === "private";
  const scenes = L.scenes || [], used = scenes.slice(-6).map(x => x.ing || {});
  const play = (L.pl && L.pl.p) || {}, recentK = used.map(u => u.kinks || []).flat();
  // Novelty-aware (28 Dec, he: "..."): the first time something is used,
  // or when he marks a rating "good because it was new", the rating only half counts (pulled towards neutral 6);
  // "want it again" counts in full plus a little. So one new thrill doesn't turn into "do it all the time".
  const liked = n => { const all = scenes.filter(x => x.ing && (x.ing.kinks || []).includes(n)), r = all.filter(x => typeof x.rating === "number");
    if (!r.length) return 6;
    const adj = r.map(x => { const v = x.rating; if (x.g === "new") return 6 + (v - 6) * 0.3; if (x.g === "again") return Math.min(10, v + 1); return x === all[0] ? 6 + (v - 6) * 0.5 : v; });
    return adj.reduce((a, v) => a + v, 0) / adj.length; };
  const y = Object.keys(play).filter(n => play[n] === "y" && !NOT.test(n) && !recentK.includes(n)), m = Object.keys(play).filter(n => play[n] === "m" && !recentK.includes(n));
  const w = []; y.forEach(n => { for (let i = 0; i < Math.max(1, Math.round(liked(n) / 2)); i++) w.push(n); });
  const kinks = []; for (let i = 0; i < (kind === "dday" ? 2 : 1) && w.length; i++) { const k = w[Math.floor(Math.random() * w.length)]; kinks.push(k); for (let j = w.length - 1; j >= 0; j--) if (w[j] === k) w.splice(j, 1); }
  const curious = kind !== "short" && m.length && Math.random() < 0.5 ? m[Math.floor(Math.random() * m.length)] : "";
  const T = Array.isArray(L.tracks) ? L.tracks : [];
  const cand = T.filter(t => priv ? t.stage !== "learn" : t.stage === "learn" || t.stage === "plan").sort((a, b) => (a.at || 0) - (b.at || 0));
  const track = cand.length && Math.random() < 0.7 ? cand[0].name : "";
  let device = "nothing anyone could notice: under his clothes, on his phone, in his head";
  const E = priv ? engines(B.estim, ((chat.toys && chat.toys.list) || []).filter(t => t.conn && t.n !== "Key safe").map(t => t.n)) : kind === "shower" ? ["his own hand, silently"] : [];
  if (E.length) device = pick(E, used.slice(-1).map(u => u.device));
  const visual = Math.random() < 1 / 3 ? pick(priv ? (B.visP || []).filter(t => !PHOTO_OLD.test(t)) : B.visD, used.map(u => u.visual)) : "";
  const ia = (L.ints && L.ints.a) || {}, card = Object.keys(ia).filter(n => ia[n].card && play[n] !== "n" && !recentK.includes(n) && !NOT.test(n));
  if (kind !== "dday" && card.length && Math.random() < 0.5) kinks[0] = pick(card, []);
  const usedS = used.flatMap(u => u.seeds || []), seeds = (B.seeds || []).filter(t => !usedS.includes(t) && !(priv && PHOTO_OLD.test(t))).sort(() => Math.random() - 0.5).slice(0, 5);
  return trim({ kind, kinks, seeds, curious, track, device, visual, shape: pick(B.shapes, used.map(u => u.shape)), twist: pick((B.twists || []).filter(t => !PHOTO_OLD.test(t)), used.map(u => u.twist)) }, (used[used.length - 1] || {}).push, (used[used.length - 1] || {}).deal);
}

function userText(ing, B) {
  const K = B.kinds[ing.kind];
  return "Write ONE scene.\nTYPE: " + K.label + (K.where === "discreet" ? " (he is NOT alone: everything silent and invisible to anyone around him; no toys or devices at all, not even behind a locked door, since they can be heard; a quiet task behind a locked bathroom door is fine" + (K.shower ? "" : ", but no orgasm scene") + ")" : " (he is Private)") + ". " +
    (K.shower ? "He has about 10 minutes alone in the shower while the house is busy, with only what he could carry in his pocket (follow HIS REAL LIMITS exactly). Silent, nothing left behind, nothing to explain afterwards. A quick, quiet build with his hand is fine; if ten minutes isn\u2019t enough for him that day, it ends as a good tease. " : K.day && K.where === "discreet" ? "It is a normal day with his wife and family around him. Give 3-5 MISSIONS he can really do in a normal day, each with a real check: learn something and report back (research a technique, a device, a kink), set something up or prepare (his phone, his FetLife profile, gear ready for the next private window), a real-life kindness or service for his wife (flowers, a treat, a job done for her). Missions move his interest tracks forward. Beat names say the mission plainly. " : K.day ? "It runs across a whole day: spread the beats from morning to night, put the time of day in each beat\u2019s name, and give each beat\u2019s minutes as how long that part takes. " : "Length about " + Math.round(K.min[0] / 6) / 10 + "-" + Math.round(K.min[1] / 6) / 10 + " hours. ") +
    K.beats[0] + "-" + K.beats[1] + " beats.\n" + (ing.kind === "dday" ? "INGREDIENTS (build the scene around these):\n- kinks: " : "MAIN IDEA (one thing, done properly): ") + (ing.kinks.join(", ") || "your choice from his Into it list") +
    (ing.curious ? "\n- extra, only if it fits: one thing he is only CURIOUS about, introduced gently: " + ing.curious : "") + (ing.track ? "\n- " + (ing.kind === "dday" ? "" : "extra, only if it fits: ") + "interest track to move forward: " + ing.track : "") +
    "\n- " + (ing.kind === "dday" ? "device" : "WHAT DOES THE PHYSICAL WORK") + ": " + ing.device + (ing.visual ? "\n- visual: " + ing.visual : "") + "\n- story shape: " + ing.shape + (ing.twist ? "\n- " + (ing.kind === "dday" ? "" : "extra, only in the build, never near the end: ") + "twist: " + ing.twist : "") +
    (ing.seeds && ing.seeds.length ? "\n- ABOUT HIM (picked from his own information; build on at least two of these, and find more of your own in it):\n" + ing.seeds.map(t => "   \u2022 " + t).join("\n") : "") +
    (K.where === "private" ? "\n- NOT IN PRIVATE SCENES: bringing back her kept photos of him, or any line about looking at what she made him do. He has had it too often; it belongs to discreet days now. Give her fresh lines every time, made for this scene." : "\n- SUITS A DISCREET DAY, now and then: one of her kept photos of him with a line about what she got him to do, only when nobody else can see his screen.") +
    (ing.push ? "\n- THE PRICE of permission to come (hangs over him early, tasted lightly in the build, paid from 8 out of 10 on top of unbroken touch): " + ing.push + (ing.deal ? "\n- HOW THE PRICE IS SETTLED: " + ing.deal : "") : "") + (ing.kind === "dday" ? "" : "\n- ONE SMALL NEW THING compared with his last scenes, in the build: the extra above if it fits, otherwise your own idea") +
    (ing.ending ? "\n- ENDING: " + ing.ending + (ing.ending === "release" ? " (he really comes; plan the stimulation so that is likely)" : "") : "") + "\n\n" + B.fmt;
}

// same checks as dirFix() in index.html: mild start, Coyote first level 15% or less and +10% at most per beat, no devices in discreet scenes
export function fixScene(sc, kind, B) {
  const K = B.kinds[kind];
  let bs = Array.isArray(sc.beats) ? sc.beats.filter(b => b && b.do).slice(0, K.beats[1] + 1) : [];
  if (bs.length < 2) throw new Error("too few beats");
  let lastA = null, lastB = null;
  bs = bs.map((b, i) => {
    const o = { name: String(b.name || "Beat " + (i + 1)).slice(0, 160), intensity: Math.max(1, Math.min(5, Math.round(+b.intensity || 1))), minutes: Math.max(1, Math.min(600, Math.round(+b.minutes || 5))), say: String(b.say || "").slice(0, 1500), do: String(b.do).slice(0, 1500), body: { source: ["hand", "estim", "toy", "none"].includes((b.body || {}).source) ? b.body.source : "none", how: String((b.body || {}).how || "").slice(0, 400), porn: !!(b.body || {}).porn }, close: Math.max(0, Math.min(10, Math.round(+b.close || 0))), check: String(b.check || "").slice(0, 200), gate: String(b.gate || "").slice(0, 500), fallback: String(b.fallback || "").slice(0, 600), hidden: !!b.hidden, device: { type: "none" } };
    if (i === 0) o.intensity = Math.min(o.intensity, 2);
    const d = b.device || {};
    if (K.where === "private" && d.type === "coyote") {
      let a = Math.max(0, Math.min(100, Math.round(+d.a || 0))), c = Math.max(0, Math.min(100, Math.round(+d.b || 0)));
      a = lastA === null ? Math.min(a, 15) : Math.min(a, lastA + 10); c = lastB === null ? Math.min(c, 15) : Math.min(c, lastB + 10); lastA = a; lastB = c;
      o.device = { type: "coyote", a, b: c, track: String(d.track || "").slice(0, 40) };
    } else if (K.where === "private" && d.type === "toy" && d.toy) o.device = { type: "toy", toy: String(d.toy).slice(0, 40), level: Math.max(0, Math.min(20, Math.round(+d.level || 5))) };
    return o;
  });
  return { id: Date.now() + Math.floor(Math.random() * 1000), kind, title: String(sc.title || "Untitled").slice(0, 80), teaser: String(sc.teaser || "").slice(0, 240), prep: String(sc.prep || "").slice(0, 600), minutes: Math.round(+sc.minutes || bs.reduce((a, b) => a + b.minutes, 0)), fv: B.fv || 0, theme: String(sc.theme || "").slice(0, 300), wants: String(sc.wants || "").slice(0, 400), settles: String(sc.settles || "").slice(0, 400), uses: (Array.isArray(sc.uses) ? sc.uses : []).filter(u => u && u.quote).slice(0, 10).map(u => ({ quote: String(u.quote).slice(0, 200), how: String(u.how || "").slice(0, 240) })), ending: ["release", "denial", "ruined"].includes(sc.ending) ? sc.ending : "release", beats: bs, finish: String(sc.finish || "").slice(0, 1000), aftercare: String(sc.aftercare || "").slice(0, 600), made: Date.now(), by: "helper" };
}

async function call(env, key, sys, user) {
  const r = await aiChat(env, key, { model: "grok-4.7", max_tokens: 8000, reasoning_effort: "high", messages: [{ role: "system", content: sys }, { role: "user", content: user }] }, true, { raw: true });
  if (!r.ok) throw new Error("status " + r.status);
  const d = await r.json(); const t = String(d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || "");
  return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
}

// COURSES (27 Dec): the "bondage university" idea. Each subject has a final exam (the end goal, however far-fetched)
// and a syllabus written backwards from it: 10-20 classes from the smallest first step, each building on the last.
export async function getCourses(env) { return (await env.STORE.get("courses", "json")) || {}; }
async function writeCourse(env, key, B, chat, req, sys) {
  const L = chat.ledger || {}, T = Array.isArray(L.tracks) ? L.tracks : [];
  const have = await getCourses(env);
  const ask = req.subject ? "Write the course for this subject: " + req.subject + "." : "Choose the subject for the next course yourself: the one from his interest tracks or Into it list that would give him the most, and that has no course yet (existing courses: " + (Object.keys(have).join(", ") || "none") + "; his tracks: " + (T.map(t => t.name).join(", ") || "none") + ").";
  const user = ask + (req.note ? "\nTim's note: " + req.note : "") + (req.subject && have[req.subject] ? "\nThe current course, to rewrite (keep classes he has passed): " + JSON.stringify(have[req.subject]) : "") +
    "\n\n" + (B.course || "") + "\n" + (B.courseFmt || "");
  const draft = await call(env, key, sys, user);
  let fin = draft;
  try { fin = await call(env, key, sys, "Here is your draft course:\n" + JSON.stringify(draft) + "\n\nCheck it hard against his REAL LIMITS and the real-life practice: is the first class truly tiny, does every class build on the one before, is every class doable where it says, are the safety classes in place, is anything there that would be noticed at home? Fix it.\n" + (B.courseFmt || "")); } catch (e) { }
  const subj = String(fin.subject || req.subject || "Course").slice(0, 60);
  const cls = (Array.isArray(fin.classes) ? fin.classes : []).filter(c => c && c.what).slice(0, 24).map((c, i) => ({ n: i + 1, title: String(c.title || "Class " + (i + 1)).slice(0, 120), what: String(c.what).slice(0, 1200), where: c.where === "anytime" ? "anytime" : ["private", "shower"].includes(c.where) ? "private" : "anytime", minutes: Math.max(1, Math.min(600, Math.round(+c.minutes || 5))), days: Math.max(1, Math.min(30, Math.round(+c.window_days || 3))), check: ["photo", "report", "rating", "buy"].includes(c.check) ? c.check : "report", safety: String(c.safety || "").slice(0, 400), status: "locked" }));
  if (cls.length < 3) throw new Error("too few classes");
  const old = have[subj];
  if (old && Array.isArray(old.classes)) { const passed = old.classes.filter(c => c.status === "passed"); if (passed.length) cls.splice(0, Math.min(passed.length, cls.length - 1), ...passed); cls.forEach((c, i) => c.n = i + 1); }
  have[subj] = { subject: subj, exam: String(fin.exam || "").slice(0, 600), why: String(fin.why || "").slice(0, 400), classes: cls, approved: false, made: Date.now(), cur: 0 };
  await env.STORE.put("courses", JSON.stringify(have));
  await logAct(env, { k: "message", t: "Director wrote a course: " + subj + " (" + cls.length + " classes), waiting for {{N}}'s approval" });
}

function need(L, B, chat, now) {
  const z = (chat.ledger && chat.ledger.sit) || {}, priv = z.priv === true && +z.privUntil > now;
  const td = chat.ledger && chat.ledger.today, free = td && td.day === new Date(now + 11 * 3600000).toISOString().slice(0, 10) && td.kind === "free";
  const order = priv || free ? ["pday", "short", "medium", "dday"] : ["dday", "short", "medium", "pday"];
  return order.find(k => B.kinds[k] && (L[k] || []).length < B.kinds[k].n) || "";
}

export async function dueDirector(env) {
  const now = Date.now();
  const st = (await env.STORE.get("dirstate", "json")) || { last: 0, day: "", n: 0, lock: 0 };
  // money brake (30 Dec): every try costs, so failures count too, and after a failure it waits longer each time (up to 6 hours)
  const wait = Math.min(6 * 3600000, GAP * Math.pow(4, Math.min(6, st.fails || 0)));
  if (now - st.last < (st.force ? GAP : wait) || (st.lock && now - st.lock < 12 * 60000)) return;
  const day = new Date(now + 11 * 3600000).toISOString().slice(0, 10);
  if (st.day !== day) { st.day = day; st.n = 0; st.tries = 0; }
  if (st.n >= PER_DAY || (st.tries || 0) >= TRIES_DAY) return;
  const B = await env.STORE.get("dirbrief", "json");
  if (!B || !B.brief || !B.kinds || !(B.fv >= 4)) return;   // no fv: an old brief without the arousal rules; wait for the app to send a new one
  const chat = (await env.STORE.get("chat", "json")) || {};
  // never write while a scene is being performed; but a run older than 20 hours is abandoned, not performed (29 Dec)
  if (chat.ledger && chat.ledger.run && now - (+chat.ledger.run.started || 0) < 20 * 3600000) return;
  let L = await getLib(env);
  if (st.course) {
    const req = st.course; const key0 = await env.STORE.get("xai_key"); st.course = null; st.lock = now; st.last = now; await env.STORE.put("dirstate", JSON.stringify(st));
    const sys0 = B.brief + (B.practice ? "\n\n" + B.practice : "") + "\n\nRIGHT NOW it is " + new Date(now).toLocaleString("en-AU", { timeZone: "Australia/Melbourne", weekday: "long", day: "numeric", month: "long" }) + ".";
    try { await writeCourse(env, key0, B, chat, req, sys0); } catch (e) { await logAct(env, { k: "error", t: "Director course failed (" + (e.message || "?") + ")" }); }
    finally { st.lock = 0; await env.STORE.put("dirstate", JSON.stringify(st)); }
    return;
  }
  const forced = B.kinds[st.force] ? st.force : st.force === "any" ? need(L, B, chat, now) || "short" : "";
  const kind = forced || (AUTO ? need(L, B, chat, now) : "");
  if (!kind) return;
  st.force = ""; st.tries = (st.tries || 0) + 1;
  const key = await env.STORE.get("xai_key");
  st.lock = now; st.last = now; await env.STORE.put("dirstate", JSON.stringify(st));
  const ing = draw(kind, B, chat);
  const les = (await getLessons(env)).filter(x => x.for !== "vesper").map(x => "- " + x.t).join("\n");
  const sys = B.brief + (B.practice ? "\n\n" + B.practice : "") + (les ? "\n\nLESSONS LEARNED from how past scenes and courses actually went with {{N}} (use them; they never override his real limits or the safety rules):\n" + les : "") + "\n\nRIGHT NOW it is " + new Date(now).toLocaleString("en-AU", { timeZone: "Australia/Melbourne", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) + " ({{N}}\u2019s local time).";
  try {
    // nobody in his family is ever named in a scene (names come from the private settings). Same rule as famHit in index.html
    const fam = await famTest(env), famHit = sc => { sc.uses = (sc.uses || []).filter(u => !fam(JSON.stringify(u))); return fam(JSON.stringify(sc)) ? ["it names someone in his family: take every mention of them out, everywhere. Say only when the house is empty or busy"] : []; };
    const draft = await call(env, key, sys, userText(ing, B));
    let fin = draft;
    try { fin = await call(env, key, sys, "Here is your draft scene:\n" + JSON.stringify(draft) + "\n\n" + B.critique + "\n" + B.fmt); } catch (e) { }
    let sc = fixScene(fin, kind, B), bad = famHit(sc).concat(arousalCheck(sc, kind), usesCheck(sc, B.own, kind), clashCheck(sc, B.clash));
    if (bad.length) {
      sc = fixScene(await call(env, key, sys, "This scene has these problems:\n- " + bad.join("\n- ") + "\n\nThe scene:\n" + JSON.stringify(fin) + "\n\nFix every one of these honestly (change what happens, not just the numbers) and return the whole scene.\n" + B.fmt), kind, B);
      bad = famHit(sc).concat(arousalCheck(sc, kind), usesCheck(sc, B.own, kind), clashCheck(sc, B.clash)); if (bad.length) throw new Error("scene rejected: " + bad[0]);
    }
    sc.ing = ing;
    L = await getLib(env); L[kind] = (L[kind] || []).concat([sc]); await env.STORE.put("lib", JSON.stringify(L));
    st.n++; st.fails = 0; st.ok = { at: Date.now(), kind, title: sc.title, ms: Date.now() - now }; await logAct(env, { k: "message", t: "Director wrote a " + kind + " scene: " + sc.title });
  } catch (e) {
    st.err = { at: Date.now(), kind, why: String(e.message || "?").slice(0, 200) }; st.fails = (st.fails || 0) + 1;
    if (st.fails === 3) await raiseAlert(env, "The Director failed 3 times in a row (" + st.err.why + ")");
    await logAct(env, { k: "error", t: "Director failed (" + (e.message || "?") + ")" });
  } finally {
    st.lock = 0; await env.STORE.put("dirstate", JSON.stringify(st));
  }
}

// routes (after the code check): brief upload, add a scene written on the phone, take one to perform, throw one away
export async function dirRoute(path, req, env, reply) {
  // what the specialists are doing (28 Dec): one look for the diagnostics panel
  if (path === "/dir/status" && req.method === "GET") {
    const st = (await env.STORE.get("dirstate", "json")) || {}, L = await getLib(env), cnt = {};
    for (const k of Object.keys(L)) if (Array.isArray(L[k])) cnt[k] = L[k].length;
    const rep = (await env.STORE.get("librep", "json")) || null, ls = (await env.STORE.get("libstate", "json")) || {};
    return reply({ now: Date.now(), dir: { last: st.last || 0, busy: !!(st.lock && Date.now() - st.lock < 12 * 60000), today: st.n || 0, day: st.day || "", ok: st.ok || null, err: st.err || null, course: st.course || null, force: st.force || "" }, lib: cnt,
      librarian: { model: (await env.STORE.get("libmodel")) || "glm", last: rep ? { at: rep.at, model: rep.model, added: (rep.done && rep.done.added || []).length, merged: (rep.done && rep.done.merged || []).length, dropped: (rep.done && rep.done.dropped || []).length, propose: (rep.propose || []).length } : null, err: ls.err || null } });
  }
  if (path === "/dir/brief" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    if (!b || typeof b.brief !== "string" || !b.kinds) return reply({ error: "bad brief" }, 400);
    await env.STORE.put("dirbrief", JSON.stringify({ fv: +b.fv || 0, clash: (Array.isArray(b.clash) ? b.clash : []).slice(0, 80).filter(x => x && x.n && Array.isArray(x.k) && Array.isArray(x.no) && Array.isArray(x.un)), seeds: (Array.isArray(b.seeds) ? b.seeds : []).slice(0, 150).map(t => String(t).slice(0, 240)), own: String(b.own || "").slice(0, 60000), brief: b.brief.slice(0, 120000), estim: !!b.estim, kinds: b.kinds, shapes: b.shapes || [], twists: b.twists || [], visP: b.visP || [], visD: b.visD || [], fmt: String(b.fmt || ""), critique: String(b.critique || ""), practice: String(b.practice || "").slice(0, 20000), course: String(b.course || "").slice(0, 8000), courseFmt: String(b.courseFmt || "").slice(0, 4000), at: Date.now() }));
    return reply({ ok: true });
  }
  if (path === "/lib" && req.method === "GET") return reply(await getLib(env));
  if (path === "/lib/add" && req.method === "POST") {
    const b = await req.json().catch(() => ({})); const L = await getLib(env);
    if (!b.scene || !b.kind || !Array.isArray(b.scene.beats) || !(b.scene.fv >= 4)) return reply({ error: "bad scene" }, 400);
    L[b.kind] = (L[b.kind] || []).concat([b.scene]); await env.STORE.put("lib", JSON.stringify(L)); return reply(L);
  }
  if ((path === "/lib/take" || path === "/lib/drop") && req.method === "POST") {
    const b = await req.json().catch(() => ({})); const L = await getLib(env); let got = null;
    Object.keys(L).filter(k => Array.isArray(L[k])).forEach(k => { const i = L[k].findIndex(x => String(x.id) === String(b.id)); if (i >= 0) got = L[k].splice(i, 1)[0]; });
    if (got) await env.STORE.put("lib", JSON.stringify(L));
    return reply({ scene: got, lib: L });
  }
  if (path === "/course/plan" && req.method === "POST") { const b = await req.json().catch(() => ({})); const st = (await env.STORE.get("dirstate", "json")) || {}; st.course = { subject: String(b.subject || "").slice(0, 60), note: String(b.note || "").slice(0, 600) }; st.last = 0; await env.STORE.put("dirstate", JSON.stringify(st)); return reply({ ok: true }); }
  if (path === "/course/save" && req.method === "POST") { const b = await req.json().catch(() => ({})); const C = await getCourses(env); if (!b.subject) return reply({ error: "no subject" }, 400); if (b.remove) delete C[b.subject]; else if (b.course && Array.isArray(b.course.classes)) C[b.subject] = b.course; await env.STORE.put("courses", JSON.stringify(C)); return reply(C); }
  if (path === "/dir/now" && req.method === "POST") { const b = await req.json().catch(() => ({})); const st = (await env.STORE.get("dirstate", "json")) || {}; st.last = 0; st.force = String(b.kind || "any"); await env.STORE.put("dirstate", JSON.stringify(st)); return reply({ ok: true }); }
  return null;
}
