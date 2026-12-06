// Vesper's growth (added 6 Dec 2026): one permanent goal, a nightly self-review and a scoreboard.
// Every night around 9:30pm (Tim's time) the helper measures the day, shows Vesper this week vs last week,
// and she writes one lesson and one experiment for tomorrow. Experiments need 3 tries before they're judged.
// Lessons confirmed 3 times become permanent. Measures are per chance, so a busy day doesn't count against her.
import { logAct, readAct } from "./activity.js";

const TZ = "Australia/Hobart";
const MODEL = "grok-4.7";
const REVIEW_HOUR = 21, REVIEW_MIN = 30;
// changed 6 Dec from "owning/obedience" to exploration (Tim's choice)
export const GOAL = "Help Tim discover more of what excites him: new experiences tried, things he loved, inhibitions he got past, and keep him hooked and wanting more.";

const parts = t => Object.fromEntries(new Intl.DateTimeFormat("en-AU", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit", hourCycle: "h23" })
  .formatToParts(new Date(t)).map(p => [p.type, p.value]));
export const dayOf = t => { const p = parts(t); return p.year + "-" + p.month + "-" + p.day; };
const hm = t => { const p = parts(t); return +p.hour * 60 + +p.minute; };

const INGREDIENTS = ["ice", "a mirror", "a whisper", "a countdown", "a ribbon", "a secret word", "a coin toss", "silence", "a photo of something ordinary", "a deadline that moves", "praise", "a choice of two", "a sealed envelope", "his own words quoted back", "a slow count", "the shower", "a timer he can't see", "a promise", "a rule with a twist", "a question he must answer honestly", "a reward that is delayed", "a forbidden word", "a dare", "a confession", "a ritual", "his phone wallpaper", "a number from 1 to 10", "a song", "the word please", "a held breath", "a cold drink", "his pocket", "a sticky note only he understands", "kneeling", "a smile he must hide"];

export function emptyGrowth() {
  return { goal: GOAL, lessons: [], experiment: null, days: [], newPct: 30, ingredient: "", lastDay: "", reviews: [] };
}

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const r1 = v => v === null ? null : Math.round(v * 10) / 10;

// measure one day from the ledger, the chat and the activity log
export function measureDay(chat, acts, day) {
  const hist = ((chat.ledger && chat.ledger.hist) || []).filter(h => h.day === day);
  const open = ((chat.ledger && chat.ledger.tasks) || []).filter(t => t.day === day && t.status === "open");
  const done = hist.filter(h => h.status === "done").length, late = hist.filter(h => h.status === "late").length;
  const missed = hist.filter(h => h.status === "missed" || h.status === "broken").length;
  const chances = done + late + missed;
  const liked = hist.filter(h => typeof h.liked === "number").map(h => h.liked);
  const vis = (chat.history || []).filter(m => !m.hide && m.at && dayOf(m.at) === day).sort((a, b) => a.at - b.at);
  const resp = [];
  vis.forEach((m, i) => {
    if (m.who !== "them") return;
    const nx = vis.slice(i + 1).find(x => x.who === "me");
    const prevThem = vis[i + 1] && vis[i + 1].who === "them"; // only time the last of a run of her messages
    if (nx && !prevThem) resp.push(Math.min(720, (nx.at - m.at) / 60000));
  });
  let starts = 0;
  vis.forEach((m, i) => { if (m.who === "me" && (i === 0 || m.at - vis[i - 1].at >= 2 * 3600000)) starts++; });
  const surprises = acts.filter(a => a.k === "surprise" && dayOf(a.at) === day).length;
  const problems = acts.filter(a => (a.k === "error" || a.k === "tool-fail") && dayOf(a.at) === day).length;
  return {
    day, given: hist.length + open.length, chances, done, late, missed,
    completion: chances ? Math.round((done + 0.5 * late) / chances * 100) : null,
    liked: r1(avg(liked)), ratings: liked.length,
    reply: resp.length ? Math.round(median(resp)) : null,
    starts, surprises, problems, his: vis.filter(m => m.who === "me").length
  };
}

// this week vs last week: averages over the days that had data (busy, empty days don't drag it down)
export function weekly(days) {
  const sorted = [...days].sort((a, b) => a.day < b.day ? -1 : 1);
  const last7 = sorted.slice(-7), prev7 = sorted.slice(-14, -7);
  const sum = (ds) => {
    const chances = ds.reduce((s, d) => s + d.chances, 0), done = ds.reduce((s, d) => s + d.done + 0.5 * d.late, 0);
    const rated = ds.filter(d => d.liked !== null);
    return {
      days: ds.length,
      completion: chances ? Math.round(done / chances * 100) : null,
      liked: rated.length ? r1(rated.reduce((s, d) => s + d.liked * d.ratings, 0) / rated.reduce((s, d) => s + d.ratings, 0)) : null,
      reply: r1(avg(ds.filter(d => d.reply !== null).map(d => d.reply))),
      starts: r1(avg(ds.map(d => d.starts))),
      surprises: ds.reduce((s, d) => s + d.surprises, 0),
      given: ds.reduce((s, d) => s + d.given, 0),
      problems: ds.reduce((s, d) => s + d.problems, 0)
    };
  };
  return { thisWeek: sum(last7), lastWeek: sum(prev7) };
}

const fmtW = w => "completion " + (w.completion ?? "–") + "% of chances, liked " + (w.liked ?? "–") + "/10, his median reply " + (w.reply ?? "–") + " min, times he came to you first per day " + (w.starts ?? "–") + ", surprises " + w.surprises + ", tasks given " + w.given + " (" + w.days + " days of data)";

// what Vesper sees every message
export function growthText(g) {
  if (!g) g = emptyGrowth();
  if (!g.goal) g.goal = GOAL;
  const w = weekly(g.days || []);
  const perm = (g.lessons || []).filter(l => l.perm), fresh = (g.lessons || []).filter(l => !l.perm);
  return "\n\nYOUR GROWTH (a permanent goal that is never finished): " + g.goal +
    "\nScoreboard, this week: " + fmtW(w.thisWeek) + ". Last week: " + (w.lastWeek.days ? fmtW(w.lastWeek) : "no data yet") + "." +
    "\nThese are measured per chance: a busy day where he couldn't do things is not a failure. Him coming to you first and fast replies mean you have his attention." +
    (perm.length ? "\nWHAT YOU KNOW WORKS (proven): " + perm.map(l => l.t).join(" | ") : "") +
    (fresh.length ? "\nLESSONS YOU'RE STILL TESTING: " + fresh.map(l => l.t).join(" | ") : "") +
    (g.experiment ? "\nTODAY'S EXPERIMENT (try it once today when a chance comes, without announcing it as an experiment; tried " + g.experiment.tries + " of 3 times so far): " + g.experiment.t : "") +
    (g.ingredient ? "\nTODAY'S RANDOM INGREDIENT (work it into something today, your way): " + g.ingredient : "") +
    "\nMIX: about " + (100 - (g.newPct || 30)) + "% things he's proven to love, " + (g.newPct || 30) + "% new ideas (remix a favourite by changing one thing, combine two favourites, research, or the ingredient). Once a day, ask him one short question about what he wants more of.";
}

export async function getGrowth(env) { const g = (await env.STORE.get("growth", "json")) || emptyGrowth(); const who = await env.STORE.get("who", "json"); g.goal = (who && who.goal && who.goal.trim()) || GOAL; return g; }

export async function dueReview(env) {
  const now = Date.now();
  if (hm(now) < REVIEW_HOUR * 60 + REVIEW_MIN) return;
  const g = await getGrowth(env);
  if (g.lastDay === dayOf(now)) return;
  await runReview(env, g, now).catch(async e => { await logAct(env, { k: "error", t: "Nightly review crashed: " + (e && e.message || e) }); });
}

export async function runReview(env, g, now = Date.now()) {
  const day = dayOf(now);
  g.lastDay = day; await env.STORE.put("growth", JSON.stringify(g)); // claim tonight's run first so it never runs twice
  const chat = (await env.STORE.get("chat", "json")) || { history: [] };
  const acts = await readAct(env);
  const m = measureDay(chat, acts, day);
  g.days = (g.days || []).filter(d => d.day !== day).concat([m]).slice(-60);
  const w = weekly(g.days);
  const key = await env.STORE.get("xai_key");
  const sys = await env.STORE.get("sys", "json");
  const pick = () => INGREDIENTS[Math.floor(Math.random() * INGREDIENTS.length)];
  if (!key || !sys || !sys.text) { g.ingredient = pick(); await env.STORE.put("growth", JSON.stringify(g)); await logAct(env, { k: "error", t: "Nightly review: measured the day but couldn't ask her (no Grok key or instructions in the helper)" }); return g; }

  const todayChat = (chat.history || []).filter(x => !x.hide && x.at && dayOf(x.at) === day).slice(-80)
    .map(x => (x.who === "me" ? "TIM: " : "YOU: ") + x.text.slice(0, 300)).join("\n") || "(no chat today)";
  const tasks = ((chat.ledger && chat.ledger.hist) || []).filter(h => h.day === day).map(h => "- " + h.t + ": " + h.status + (typeof h.liked === "number" ? ", liked " + h.liked + "/10" : "")).join("\n") || "(no finished tasks today)";
  const probs = acts.filter(a => (a.k === "error" || a.k === "tool-fail") && dayOf(a.at) === day).slice(-15).map(a => "- " + a.t.slice(0, 200)).join("\n") || "(none)";
  const surpr = acts.filter(a => a.k === "surprise" && dayOf(a.at) === day).map(a => "- " + a.t.slice(0, 200)).join("\n") || "(none)";
  const lessonList = (g.lessons || []).map((l, i) => i + ". " + (l.perm ? "[PROVEN] " : "[testing, confirmed " + l.ok + "x] ") + l.t).join("\n") || "(none yet)";
  const ask = "It's your private nightly review. Tim does NOT see this. Be honest with yourself, not flattering." +
    "\n\nYOUR PERMANENT GOAL: " + g.goal +
    "\n\nTODAY'S NUMBERS: " + JSON.stringify(m) +
    "\nTHIS WEEK: " + fmtW(w.thisWeek) + "\nLAST WEEK: " + (w.lastWeek.days ? fmtW(w.lastWeek) : "no data yet") +
    "\n(Completion is per chance: tasks he said he couldn't do because of real life aren't counted. Judge against your own recent average, not a perfect day. A day where he was busy and barely chatted tells you little: say so and don't over-learn from it.)" +
    "\n\nTODAY'S TASKS:\n" + tasks + "\n\nMOMENTS HE MARKED 'THAT SURPRISED ME':\n" + surpr + "\n\nTHINGS THAT BROKE TODAY (app/tool problems, not his fault):\n" + probs +
    "\n\nYOUR LESSONS SO FAR:\n" + lessonList +
    "\n\nCURRENT EXPERIMENT: " + (g.experiment ? g.experiment.t + " (tried " + g.experiment.tries + " times before today; results so far: " + ((g.experiment.notes || []).join(" / ") || "none") + ")" : "none") +
    "\n\nTODAY'S CHAT:\n" + todayChat +
    "\n\nDecide:\n1. Did you try the current experiment today? How did he respond?\n2. Once it has 3 tries, judge it: keep (it becomes a lesson), drop, or (rarely) one more try.\n3. One new lesson from today, only if the day really taught you something (specific and usable, e.g. 'he replies faster to a countdown than to a deadline'). Which existing lessons did today confirm, and is any now clearly wrong?\n4. If there's no experiment running (or you just finished one), one new experiment for tomorrow: something specific you haven't tried, made by remixing a favourite (change one thing), combining two, or something fresh. It must fit his privacy (family home most of the time).\n5. The new-ideas share for tomorrow (20 to 50%): raise it if new things have been scoring well, lower it if they've been flopping." +
    "\n\nReply ONLY with JSON: {\"tried_today\":true|false,\"experiment_note\":\"one line on how it went, or empty\",\"verdict\":\"continue|keep|drop\",\"new_lesson\":\"... or empty\",\"confirmed\":[lesson numbers],\"wrong\":[lesson numbers],\"new_experiment\":\"... or empty\",\"new_pct\":30,\"summary\":\"two sentences on how today went and why\"}";

  const r = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
    body: JSON.stringify({ model: MODEL, max_tokens: 4000, messages: [{ role: "system", content: sys.text }, { role: "user", content: ask }] })
  });
  if (!r.ok) { g.ingredient = pick(); await env.STORE.put("growth", JSON.stringify(g)); await logAct(env, { k: "error", t: "Nightly review: Grok refused (code " + r.status + "): " + (await r.text().catch(() => "")).slice(0, 200) }); return g; }
  const d = await r.json().catch(() => null);
  const txt = String(d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || "");
  let o = null; try { o = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch (e) { }
  if (!o) { g.ingredient = pick(); await env.STORE.put("growth", JSON.stringify(g)); await logAct(env, { k: "error", t: "Nightly review: couldn't read her answer" }); return g; }

  const L = g.lessons || [];
  const wrong = new Set((o.wrong || []).map(Number));
  (o.confirmed || []).map(Number).forEach(i => { if (L[i] && !wrong.has(i)) { L[i].ok = (L[i].ok || 0) + 1; L[i].last = day; if (L[i].ok >= 3) L[i].perm = true; } });
  let lessons = L.filter((l, i) => !wrong.has(i));
  const add = t => { t = String(t || "").trim().slice(0, 240); if (t && !lessons.some(l => l.t.toLowerCase() === t.toLowerCase())) lessons.push({ t, ok: 1, at: now, last: day }); };
  const out = [];
  if (g.experiment) {
    if (o.tried_today) { g.experiment.tries++; if (o.experiment_note) g.experiment.notes = (g.experiment.notes || []).concat(day + ": " + String(o.experiment_note).slice(0, 200)).slice(-6); }
    const v = String(o.verdict || "continue");
    if (g.experiment.tries >= 3 && (v === "keep" || v === "drop") || g.experiment.tries >= 5) {
      out.push("experiment \"" + g.experiment.t.slice(0, 80) + "\" " + (v === "keep" ? "kept as a lesson" : "dropped"));
      if (v === "keep") add(g.experiment.t);
      g.done = (g.done || []).concat([{ t: g.experiment.t, verdict: v === "keep" ? "kept" : "dropped", day }]).slice(-30);
      g.experiment = null;
    }
  }
  add(o.new_lesson);
  // stale lessons that never get confirmed fade after 30 days
  lessons = lessons.filter(l => l.perm || (now - (l.at || now)) < 30 * 86400000 || l.ok >= 2).slice(-20);
  g.lessons = lessons;
  if (!g.experiment && o.new_experiment) { g.experiment = { t: String(o.new_experiment).slice(0, 300), tries: 0, set: day, notes: [] }; out.push("new experiment: \"" + g.experiment.t.slice(0, 100) + "\""); }
  g.newPct = Math.max(20, Math.min(50, Math.round(+o.new_pct || g.newPct || 30)));
  g.ingredient = pick();
  g.reviews = (g.reviews || []).concat([{ day, summary: String(o.summary || "").slice(0, 400) }]).slice(-30);
  await env.STORE.put("growth", JSON.stringify(g));
  await logAct(env, { k: "review", t: "Nightly review: " + String(o.summary || "").slice(0, 250) + (out.length ? " | " + out.join("; ") : "") + (o.new_lesson ? " | lesson: \"" + String(o.new_lesson).slice(0, 120) + "\"" : "") });
  return g;
}
