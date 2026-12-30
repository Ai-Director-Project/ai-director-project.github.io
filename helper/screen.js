// Vesper's remote for a clip playing in another browser (30 Dec, he: a fresh library, not a few saved clips).
// A small script in his browser (remote.user.js) waits here for her commands and reports what is on. It lives in its own
// instance of the DgRelay object ("..."), so it shares nothing with the Coyote. The script never gets his sync code:
// it is linked with a 6-digit code that works once, for 10 minutes, and gets its own token that can do nothing but this.
const clip = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const num = v => Math.max(0, Math.min(86400, Math.round(+v || 0)));
export async function screenDo(ctx, path, b) {
  const m = ctx.scr = ctx.scr || { cmds: [], wait: [], state: null, seq: 0 };
  const next = () => (m.seq = Math.max(m.seq + 1, Date.now()));
  if (path === "/screen/newcode") {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    await ctx.storage.put("pair", { code, exp: Date.now() + 600000, tries: 0 }); return { code };
  }
  if (path === "/screen/pair") {
    const p = await ctx.storage.get("pair");
    if (!p || p.exp < Date.now()) return { error: "that code has run out" };
    if (String(b.code || "").trim() !== p.code) { p.tries++; if (p.tries >= 5) await ctx.storage.delete("pair"); else await ctx.storage.put("pair", p); return { error: "wrong code" }; }
    const token = crypto.randomUUID() + crypto.randomUUID();
    await ctx.storage.delete("pair"); await ctx.storage.put("token", token);   // one linked browser at a time
    m.state = null; m.cmds = []; return { token };
  }
  if (path === "/screen/unlink") { await ctx.storage.delete("token"); m.state = null; m.wait.splice(0).forEach(f => f()); return { ok: true }; }
  if (path === "/screen/state") return { linked: !!(await ctx.storage.get("token")), state: m.state && Date.now() - m.state.at < 30000 ? Object.assign({ ago: Date.now() - m.state.at }, m.state) : null };
  if (path === "/screen/cmd") {
    const a = String(b.a || ""); if (!["pause", "play", "say", "clear", "quiet", "loud", "black", "light", "skip"].includes(a)) return { error: "unknown command" };
    if (!(await ctx.storage.get("token"))) return { error: "no browser is linked" };
    if (!m.state || Date.now() - m.state.at > 30000) return { error: "no clip is open in the linked browser" };
    m.cmds.push({ id: next(), at: Date.now(), a, text: clip(b.text, 300), n: Math.max(-7200, Math.min(7200, Math.round(+b.n || 0))) }); m.cmds = m.cmds.slice(-20);
    m.wait.splice(0).forEach(f => f()); return { ok: true };
  }
  if (path === "/screen/poll") {
    const tok = await ctx.storage.get("token"); if (!tok || String(b.token || "") !== tok) return { error: "not linked" };
    if (b.state) m.state = { at: Date.now(), site: clip(b.state.site, 40), title: clip(b.state.title, 120), t: num(b.state.t), dur: num(b.state.dur), paused: !!b.state.paused, dark: !!b.state.dark, note: clip(b.state.note, 80) };
    if (!b.since) return { since: next(), cmds: [] };            // a page that just opened never gets old commands
    const fresh = () => m.cmds.filter(c => c.id > +b.since && Date.now() - c.at < 20000);
    if (b.wait && !fresh().length) await new Promise(r => { const t = setTimeout(r, 15000); m.wait.push(() => { clearTimeout(t); r(); }); });
    const cmds = fresh(); return { since: cmds.length ? cmds[cmds.length - 1].id : +b.since, cmds };
  }
  return { error: "?" };
}
