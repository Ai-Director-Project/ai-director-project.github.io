// THE VAULT IN CLOUDFLARE R2 (29 Dec): one private copy of his vault clips, pictures and Vesper's face clips, so the
// phone and the tablet have the same vault. Bucket "planner-vault" (binding VAULT). Every route sits behind the X-Code
// check in worker.js. The list of items (labels, moods, order) lives in KV "vaultidx", merged item by item (newest wins),
// deleted items kept as tombstones for 30 days so the other device deletes its copy too.
// Big clips go up in 20 MB parts (the free plan refuses requests over 100 MB).
const LIMIT = 9.5 * 1024 ** 3;   // stop before the 10 GB free allowance
const safeId = id => /^[a-z0-9_-]{2,40}$/i.test(id || "") ? id : "";

function mergeIdx(a, b) {
  const m = new Map();
  for (const x of (a || []).concat(b || [])) {
    if (!x || !safeId(x.id)) continue;
    const o = m.get(x.id);
    if (!o || (+x.u || 0) >= (+o.u || 0)) m.set(x.id, x);
  }
  const cut = Date.now() - 30 * 86400000;
  return [...m.values()].filter(x => !(x.del && (+x.u || 0) < cut)).sort((p, q) => (+p.at || 0) - (+q.at || 0));
}

async function usage(env) {
  let total = 0, n = 0, cursor;
  do { const r = await env.VAULT.list({ cursor, limit: 1000 }); for (const o of r.objects) { total += o.size; n++; } cursor = r.truncated ? r.cursor : undefined; } while (cursor);
  return { bytes: total, files: n, limit: LIMIT };
}

// STREAMING (29 Dec): an hour-long clip is ~3 GB, too big to copy onto every device. The app asks for a short-lived link
// (behind the code), and the phone's video player streams from it in pieces (Range requests), so nothing big is stored.
// The link works for 6 hours and only for that one clip.
export async function vaultStream(req, env, cors) {
  const url = new URL(req.url), id = safeId(url.searchParams.get("id")), t = url.searchParams.get("t") || "";
  if (!env.VAULT || !id || t.length < 20) return new Response("no", { status: 403, headers: cors });
  const ok = await env.STORE.get("vtok:" + t);
  if (ok !== id) return new Response("expired", { status: 403, headers: cors });
  const head = await env.VAULT.head(id);
  if (!head) return new Response("not found", { status: 404, headers: cors });
  const size = head.size, type = head.httpMetadata && head.httpMetadata.contentType || "video/mp4";
  const base = { ...cors, "Accept-Ranges": "bytes", "Content-Type": type, "Cache-Control": "private, max-age=3600" };
  if (req.method === "HEAD") return new Response(null, { headers: { ...base, "Content-Length": String(size) } });
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("Range") || "");
  if (!m) { const o = await env.VAULT.get(id); return new Response(o.body, { headers: { ...base, "Content-Length": String(size) } }); }
  let start = m[1] === "" ? Math.max(0, size - (+m[2] || 0)) : +m[1], end = m[1] === "" ? size - 1 : (m[2] === "" ? size - 1 : Math.min(+m[2], size - 1));
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, "Content-Range": "bytes */" + size } });
  const o = await env.VAULT.get(id, { range: { offset: start, length: end - start + 1 } });
  return new Response(o.body, { status: 206, headers: { ...base, "Content-Length": String(end - start + 1), "Content-Range": "bytes " + start + "-" + end + "/" + size } });
}

export async function vaultRoute(path, req, env, reply, cors) {
  if (!env.VAULT) return reply({ error: "vault storage not connected" }, 503);
  const url = new URL(req.url);
  if (path === "/vault/index" && req.method === "GET") return reply({ items: (await env.STORE.get("vaultidx", "json")) || [] });
  if (path === "/vault/index" && req.method === "PUT") {
    const body = await req.json().catch(() => ({}));
    const items = mergeIdx((await env.STORE.get("vaultidx", "json")) || [], Array.isArray(body.items) ? body.items : []);
    await env.STORE.put("vaultidx", JSON.stringify(items));
    for (const x of items) if (x.del) await env.VAULT.delete(x.id).catch(() => { });
    return reply({ items });
  }
  if (path === "/vault/usage" && req.method === "GET") return reply(await usage(env));
  const id = safeId(url.searchParams.get("id"));
  if (!id) return reply({ error: "bad id" }, 400);
  if (path === "/vault/head" && req.method === "GET") { const h = await env.VAULT.head(id); return h ? reply({ size: h.size }) : reply({ error: "not found" }, 404); }
  if (path === "/vault/link" && req.method === "GET") {
    const t = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
    await env.STORE.put("vtok:" + t, id, { expirationTtl: 6 * 3600 });
    return reply({ url: url.origin + "/vault/stream?id=" + id + "&t=" + t });
  }
  if (path === "/vault/file" && req.method === "GET") {
    const o = await env.VAULT.get(id);
    if (!o) return reply({ error: "not found" }, 404);
    return new Response(o.body, { headers: { ...cors, "Content-Type": o.httpMetadata && o.httpMetadata.contentType || "application/octet-stream", "Content-Length": String(o.size) } });
  }
  if (path === "/vault/up/start" && req.method === "POST") {
    const size = +url.searchParams.get("size") || 0, u = await usage(env);
    if (u.bytes + size > LIMIT) return reply({ error: "full", usage: u }, 507);
    const mp = await env.VAULT.createMultipartUpload(id, { httpMetadata: { contentType: url.searchParams.get("type") || "application/octet-stream" } });
    return reply({ uploadId: mp.uploadId });
  }
  if (path === "/vault/up/part" && req.method === "PUT") {
    const mp = env.VAULT.resumeMultipartUpload(id, url.searchParams.get("u") || "");
    const part = await mp.uploadPart(+url.searchParams.get("n") || 1, req.body);
    return reply({ partNumber: part.partNumber, etag: part.etag });
  }
  if (path === "/vault/up/done" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const mp = env.VAULT.resumeMultipartUpload(id, body.uploadId || "");
    await mp.complete(body.parts || []);
    return reply({ ok: true });
  }
  if (path === "/vault/up/abort" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    try { await env.VAULT.resumeMultipartUpload(id, body.uploadId || "").abort(); } catch (e) { }
    return reply({ ok: true });
  }
  return reply({ error: "unknown vault route" }, 404);
}
