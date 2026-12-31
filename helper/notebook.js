// Vesper's notebook (added 6 Dec 2026): her own pages for research, ideas, drafts and half-formed plans.
// She sees the list of titles every message and opens a page only when she needs it. he can read it in Settings.
const KEY = "notebook", MAX_PAGES = 60, MAX_TEXT = 8000;

export async function getNb(env) { return (await env.STORE.get(KEY, "json")) || { n: 0, pages: [] }; }
const find = (nb, ref) => {
  const s = String(ref ?? "").trim().replace(/^#/, "");
  if (/^\d+$/.test(s)) return nb.pages.find(p => p.id === +s);
  const l = s.toLowerCase();
  return nb.pages.find(p => p.title.toLowerCase() === l) || nb.pages.find(p => p.title.toLowerCase().includes(l));
};

// the last few versions of a page, so a slip can be put back (1 Jan)
const keepOld = p => { if (p.text && p.text.length > 40) p.old = [{ text: p.text, at: p.upd }].concat(p.old || []).slice(0, 3); };

export async function nbWrite(env, a) {
  const nb = await getNb(env);
  const title = String(a.title || "").trim().slice(0, 100), text = String(a.text || "").trim();
  if (!title) return "Not saved: give the page a title.";
  if (!text) return "Not saved: the page was empty.";
  let p = find(nb, a.page ?? title);
  if (p && String(a.page ?? title).trim()) {
    if (a.mode !== "append" && p.text.length > 200 && text.length < 40 && text.length < p.text.length / 5) return "Not saved: that would wipe page #" + p.id + " (" + p.text.length + " characters) and leave only \"" + text + "\". The page is unchanged. Send the whole new text, use mode append to add to it, or notebook_delete to remove it.";
    if (a.mode !== "append" || p.text.length + text.length > MAX_TEXT) keepOld(p);
    p.text = (a.mode === "append" ? (p.text + "\n\n" + text) : text).slice(-MAX_TEXT);
    if (a.title && !/^\d+$/.test(String(a.page ?? ""))) p.title = title;
    p.upd = Date.now();
  } else {
    p = { id: ++nb.n, title, text: text.slice(0, MAX_TEXT), at: Date.now(), upd: Date.now() };
    nb.pages.push(p);
    if (nb.pages.length > MAX_PAGES) { nb.pages.sort((x, y) => x.upd - y.upd); nb.pages = nb.pages.slice(-MAX_PAGES); }
  }
  await env.STORE.put(KEY, JSON.stringify(nb));
  return "Saved to notebook page #" + p.id + " \"" + p.title + "\" (" + p.text.length + " characters" + (p.text.length >= MAX_TEXT ? ", full: oldest text trimmed" : "") + ").";
}

export async function nbRead(env, ref) {
  const nb = await getNb(env); const p = find(nb, ref);
  if (!p) return "No notebook page matching \"" + ref + "\". Pages: " + (nb.pages.map(x => "#" + x.id + " " + x.title).join("; ") || "none");
  p.read = Date.now(); await env.STORE.put(KEY, JSON.stringify(nb));
  return "NOTEBOOK PAGE #" + p.id + ": " + p.title + " (last changed " + new Date(p.upd).toISOString().slice(0, 10) + ")\n\n" + p.text;
}

export async function nbDelete(env, ref) {
  const nb = await getNb(env); const p = find(nb, ref);
  if (!p) return "No notebook page matching \"" + ref + "\".";
  nb.pages = nb.pages.filter(x => x !== p); nb.bin = [p].concat(nb.bin || []).slice(0, 5); await env.STORE.put(KEY, JSON.stringify(nb));
  return "Deleted notebook page #" + p.id + " \"" + p.title + "\".";
}

// he puts an earlier version back (from the page's own old versions, or a copy his phone kept)
export async function nbRestore(env, b) {
  const nb = await getNb(env), id = +b.page, text = String(b.text || "").trim().slice(0, MAX_TEXT);
  if (!text) return "Nothing to put back.";
  let p = nb.pages.find(x => x.id === id);
  if (p) { keepOld(p); p.text = text; if (b.title) p.title = String(b.title).slice(0, 100); p.upd = Date.now(); }
  else { p = { id, title: String(b.title || "Page " + id).slice(0, 100), text, at: Date.now(), upd: Date.now() }; nb.pages.push(p); nb.n = Math.max(nb.n, id); nb.bin = (nb.bin || []).filter(x => x.id !== id); }
  await env.STORE.put(KEY, JSON.stringify(nb));
  return "Put back page #" + p.id + " \"" + p.title + "\" (" + p.text.length + " characters).";
}

export function nbText(nb) {
  const P = (nb && nb.pages) || [];
  return "\n\nYOUR NOTEBOOK (private pages for research, ideas, drafts and plans you're developing; {{N}} can read it but it's yours): " +
    (P.length ? P.slice().sort((a, b) => b.upd - a.upd).map(p => "#" + p.id + " " + p.title + " (" + p.text.length + " chars)").join("; ") : "empty") +
    ". Open a page with notebook_read, write with notebook_write (mode append to add to a page), tidy up with notebook_delete. Use it to think: keep research, half-formed ideas and longer plans here, not in the chat.";
}

export const NB_TOOLS = [
  { type: "function", function: { name: "notebook_write", description: "Write a page in your private notebook (research findings, ideas, drafts, longer plans). Same title or page number = replace that page; mode append adds to the end of it.", parameters: { type: "object", properties: { title: { type: "string" }, text: { type: "string" }, mode: { type: "string", enum: ["replace", "append"] }, page: { type: "string", description: "Optional page number to update" } }, required: ["title", "text"] } } },
  { type: "function", function: { name: "notebook_read", description: "Open a notebook page by number or title.", parameters: { type: "object", properties: { page: { type: "string" } }, required: ["page"] } } },
  { type: "function", function: { name: "notebook_delete", description: "Delete a notebook page you no longer need.", parameters: { type: "object", properties: { page: { type: "string" } }, required: ["page"] } } }
];
