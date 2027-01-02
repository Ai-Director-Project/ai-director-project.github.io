// ==UserScript==
// @name         Planner remote
// @namespace    planner
// @version      1.2.0
// @description  Lets Planner control the clip on this page and show words over it.
// @match        *://spankbang.com/*
// @match        *://*.spankbang.com/*
// @match        *://*.eporner.com/*
// @match        *://*.xvideos.com/*
// @match        *://*.xnxx.com/*
// @match        *://*.xhamster.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @connect      home-helper.quiet-harbour-planner7.workers.dev
// @updateURL    https://ai-director-project.github.io/remote.user.js
// @downloadURL  https://ai-director-project.github.io/remote.user.js
// ==/UserScript==
(function () {
  'use strict';
  const API = 'https://home-helper.quiet-harbour-planner7.workers.dev';
  let token = GM_getValue('token', ''), since = 0, note = '', wordsT = 0, stopped = false;
  const post = (path, body) => new Promise(ok => GM_xmlhttpRequest({ method: 'POST', url: API + path, headers: { 'Content-Type': 'application/json' }, data: JSON.stringify(body), timeout: 25000,
    onload: r => { try { ok(JSON.parse(r.responseText)); } catch (e) { ok(null); } }, onerror: () => ok(null), ontimeout: () => ok(null) }));
  // the main clip: the biggest video that is really on the page
  const clip = () => [...document.querySelectorAll('video')].map(v => { const r = v.getBoundingClientRect(); return { v, a: r.width * r.height }; }).filter(x => x.a > 40000).sort((p, q) => q.a - p.a).map(x => x.v)[0] || null;
  const state = () => { const v = clip(); if (!v) return null;
    return { site: location.hostname, title: document.title.replace(/\s*[-|]\s*(SpankBang|EPORNER|XVIDEOS|XNXX|xHamster).*$/i, ''), t: v.currentTime || 0, dur: isFinite(v.duration) ? v.duration : 0, paused: v.paused, dark: dark.style.display === 'block', note }; };

  // black: hides the picture (not the sound) for a while; always comes back by itself
  const dark = document.createElement('div'); let darkT = 0;
  dark.style.cssText = 'position:fixed;display:none;background:#000;z-index:2147483646;pointer-events:none';
  const black = s => { clearTimeout(darkT); dark.style.display = s ? 'block' : 'none'; if (s) { place(); darkT = setTimeout(() => { dark.style.display = 'none'; tell(); }, s * 1000); } };
  // quiet while she speaks: his own volume always comes back, after a minute at the latest
  let vol = null, volT = 0;
  const quiet = on => { const v = clip(); clearTimeout(volT); if (on && v && vol === null) { vol = { v, x: v.volume }; v.volume = Math.min(v.volume, v.volume * 0.15); } if (on) volT = setTimeout(() => quiet(false), 60000); else if (vol) { vol.v.volume = vol.x; vol = null; } };

  // words over the picture; in full screen they have to sit inside whatever is full screen
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:6%;right:6%;bottom:16%;z-index:2147483647;pointer-events:none;text-align:center;color:#fff;font:600 28px/1.35 system-ui,sans-serif;text-shadow:0 2px 6px #000,0 0 18px #000;opacity:0;transition:opacity .5s;white-space:pre-wrap';
  const place = () => { const f = document.fullscreenElement, home = f && f.tagName !== 'VIDEO' ? f : document.body; if (home && box.parentNode !== home) { home.appendChild(dark); home.appendChild(box); }
    const v = clip(), r = v && v.getBoundingClientRect(); if (r) { dark.style.left = r.left + 'px'; dark.style.top = r.top + 'px'; dark.style.width = r.width + 'px'; dark.style.height = r.height + 'px'; }
    if (!r || f) { box.style.left = box.style.right = '6%'; box.style.bottom = '16%'; return; }
    box.style.left = Math.max(8, r.left + r.width * 0.05) + 'px'; box.style.right = Math.max(8, innerWidth - r.right + r.width * 0.05) + 'px';
    box.style.bottom = Math.max(40, innerHeight - r.bottom + r.height * 0.16) + 'px'; };
  setInterval(() => { if (box.style.opacity === '1' || dark.style.display === 'block') place(); }, 300);
  const words = (t, ms) => { place(); box.textContent = t; box.style.opacity = t ? '1' : '0'; clearTimeout(wordsT); if (t) wordsT = setTimeout(() => { box.style.opacity = '0'; }, ms || Math.min(25000, 5000 + t.length * 60)); };
  document.addEventListener('fullscreenchange', place);

  const run = async c => { const v = clip();
    if (c.a === 'say') words(c.text, c.n > 0 ? Math.max(3, Math.min(40, c.n)) * 1000 : 0);
    else if (c.a === 'clear') words('');
    else if (c.a === 'black') { black(c.n || 20); if (c.text) words(c.text); }
    else if (c.a === 'light') black(0);
    else if (c.a === 'quiet') quiet(true);
    else if (c.a === 'loud') quiet(false);
    else if (!v) note = 'no clip on the page';
    else if (c.a === 'pause') { held = Date.now(); tapper(false); v.pause(); note = ''; }
    else if (c.a === 'skip') { const end = isFinite(v.duration) ? v.duration - 2 : 1e9; v.currentTime = Math.max(0, Math.min(end, v.currentTime + c.n)); note = ''; }
    else if (c.a === 'play') { try { await v.play(); note = ''; held = 0; tapper(false); } catch (e) { if (e && e.name === 'NotAllowedError') { note = 'the browser wants him to tap play himself'; tapper(true); } else note = 'the clip would not start'; } } };
  // Firefox sometimes only starts a clip after a tap: then one big button over the picture, which goes away by itself
  let tapB = null;
  function tapper(on) { if (!on) { if (tapB) tapB.remove(); tapB = null; return; } if (tapB) return;
    tapB = document.createElement('button'); tapB.textContent = 'Tap to go on';
    tapB.style.cssText = 'position:fixed;left:50%;top:45%;transform:translate(-50%,-50%);z-index:2147483647;padding:22px 34px;border:0;border-radius:40px;background:#4a6fd0;color:#fff;font:600 24px system-ui,sans-serif;box-shadow:0 3px 16px #000';
    tapB.onclick = e => { e.stopPropagation(); const v = clip(); if (v) v.play().then(() => { note = ''; held = 0; tapper(false); tell(); }).catch(() => {}); };
    const f = document.fullscreenElement; (f && f.tagName !== 'VIDEO' ? f : document.body).appendChild(tapB); }

  // the page he used last owns the remote; paused by her, it keeps listening for a while even when it is out of sight
  const me = Math.random().toString(36).slice(2); let held = 0;
  const mine = () => { if (!document.hidden && clip()) { if (GM_getValue('owner', '') !== me) GM_setValue('owner', me); return true; } return GM_getValue('owner', '') === me; };
  let looping = false;
  async function loop() { if (looping) return; looping = true;
    while (token && !stopped) {
      const own = mine(); if (document.hidden && !(clip() && !clip().paused) && !(own && Date.now() - held < 2700000)) { await new Promise(r => setTimeout(r, 2000)); continue; }
      const s = state(); if (!s) { await new Promise(r => setTimeout(r, 3000)); continue; }
      const d = await post('/screen/poll', { token, since, state: s, wait: true });
      if (d && d.error === 'not linked') { token = ''; GM_deleteValue('token'); button(); break; }
      if (!d || d.error) { await new Promise(r => setTimeout(r, 5000)); continue; }
      since = d.since || since; for (const c of d.cmds || []) await run(c);
      if ((d.cmds || []).length) { const n = state(); if (n) await post('/screen/poll', { token, since, state: n }); } }
    looping = false; }
  // he pressed play or pause himself: tell Planner straight away
  const tell = () => { if (!token || !since) return; const s = state(); if (s) post('/screen/poll', { token, since, state: s }); };
  ['play', 'pause'].forEach(e => document.addEventListener(e, ev => { if (ev.target === clip()) { if (e === 'play') { tapper(false); note = ''; held = 0; } setTimeout(tell, 150); } }, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && mine()) tell(); });
  window.addEventListener('pagehide', () => { stopped = true; });
  window.addEventListener('pageshow', () => { if (stopped) { stopped = false; since = 0; loop(); } });

  async function link() { const code = prompt('Type the 6 numbers Planner is showing'); if (!code) return;
    const d = await post('/screen/pair', { code: code.replace(/\D/g, '') });
    if (d && d.token) { token = d.token; since = 0; GM_setValue('token', token); button(); words('Linked', 4000); loop(); }
    else alert('Not linked: ' + (d && d.error || 'no answer') + '. Get a new code in Planner and try again.'); }
  let btn = null;
  function button() { if (token) { if (btn) btn.remove(); btn = null; return; } if (btn) return;
    btn = document.createElement('button'); btn.textContent = 'Link Planner';
    btn.style.cssText = 'position:fixed;left:14px;bottom:90px;z-index:2147483647;padding:14px 20px;border:0;border-radius:24px;background:#4a6fd0;color:#fff;font:600 18px system-ui,sans-serif;box-shadow:0 3px 12px #000';
    btn.onclick = link; document.body.appendChild(btn); }
  GM_registerMenuCommand('Link or relink Planner', link);
  button(); loop();
})();
