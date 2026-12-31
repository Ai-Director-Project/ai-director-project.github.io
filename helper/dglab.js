// DG-LAB Coyote 3 route (17 Dec). The helper itself is the "socket server" the DG-LAB phone app connects to.
// he scans the QR once in the DG-LAB app (Socket Control); after that the helper plays waveform "..."
// on a loop, like a DJ, and Vesper only says which track, how strong, pause, zap or stop.
// Strengths are real Coyote levels, never above his own top (set in Planner; 0 = channel off) or the DG-LAB app's limit.
// Safety: VOIDLOCK stops and locks; nothing plays again until Unlock. No command from Planner for 15 min = stop.

import { logRoom } from "./activity.js";
import { screenDo } from "./screen.js";

// Built-in waveforms from DG-LAB's open-source pack (V3 format: 4 frequency bytes + 4 intensity bytes, 100 ms each)
export const TRACKS = {
  "breathing": ["0A0A0A0A00000000","0A0A0A0A14141414","0A0A0A0A28282828","0A0A0A0A3C3C3C3C","0A0A0A0A50505050","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000"],
  "tide": ["0A0A0A0A00000000","0B0B0B0B10101010","0D0D0D0D21212121","0E0E0E0E32323232","1010101042424242","1212121253535353","1313131364646464","151515155C5C5C5C","1616161654545454","181818184C4C4C4C","1A1A1A1A44444444","1A1A1A1A00000000","1B1B1B1B10101010","1D1D1D1D21212121","1E1E1E1E32323232","2020202042424242","2222222253535353","2323232364646464","252525255C5C5C5C","2626262654545454","282828284C4C4C4C","2A2A2A2A44444444","0A0A0A0A00000000"],
  "combo": ["0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A42424242","0A0A0A0A21212121","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A42424242","0A0A0A0A21212121","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A42424242","0A0A0A0A21212121","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000"],
  "quick-kneading": ["0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A00000000"],
  "kneading-crescendo": ["0A0A0A0A00000000","0A0A0A0A1C1C1C1C","0A0A0A0A00000000","0A0A0A0A34343434","0A0A0A0A00000000","0A0A0A0A49494949","0A0A0A0A00000000","0A0A0A0A57575757","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A1C1C1C1C","0A0A0A0A00000000","0A0A0A0A34343434","0A0A0A0A00000000","0A0A0A0A49494949","0A0A0A0A00000000","0A0A0A0A57575757","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A00000000"],
  "heartbeat-rhythm": ["7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A4B4B4B4B","0A0A0A0A53535353","0A0A0A0A5B5B5B5B","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A4B4B4B4B","0A0A0A0A53535353","0A0A0A0A5B5B5B5B","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000"],
  "compression": ["4A4A4A4A64646464","4545454564646464","4040404064646464","3B3B3B3B64646464","3636363664646464","3232323264646464","2D2D2D2D64646464","2828282864646464","2323232364646464","1E1E1E1E64646464","1A1A1A1A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464","0A0A0A0A64646464"],
  "rhythm-pace": ["0A0A0A0A00000000","0A0A0A0A14141414","0A0A0A0A28282828","0A0A0A0A3C3C3C3C","0A0A0A0A50505050","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A19191919","0A0A0A0A32323232","0A0A0A0A4B4B4B4B","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A21212121","0A0A0A0A42424242","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A32323232","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000"],
  "granular-friction": ["0A0A0A0A64646464","0B0B0B0B64646464","0D0D0D0D64646464","0F0F0F0F00000000","0F0F0F0F64646464","1111111164646464","1313131364646464","1414141400000000","1414141464646464","1616161664646464","1818181864646464","1A1A1A1A00000000","1A1A1A1A64646464","1C1C1C1C64646464","1D1D1D1D64646464","1F1F1F1F00000000","1F1F1F1F64646464","2121212164646464","2323232364646464","2525252500000000","2525252564646464","2626262664646464","2828282864646464","2A2A2A2A00000000","2A2A2A2A64646464","2C2C2C2C64646464","2E2E2E2E64646464","3030303000000000"],
  "gradual-bouncing": ["0A0A0A0A00000000","0A0A0A0A21212121","0B0B0B0B42424242","0C0C0C0C64646464","0C0C0C0C00000000","0D0D0D0D21212121","0E0E0E0E42424242","0F0F0F0F64646464","0F0F0F0F00000000","0F0F0F0F21212121","1010101042424242","1111111164646464","1111111100000000","1212121221212121","1313131342424242","1414141464646464","1414141400000000","1414141421212121","1515151542424242","1616161664646464","1616161600000000","1717171721212121","1818181842424242","1919191964646464","1919191900000000","1919191921212121","1A1A1A1A42424242","1B1B1B1B64646464","1B1B1B1B00000000","1C1C1C1C21212121","1D1D1D1D42424242","1E1E1E1E64646464","1E1E1E1E00000000","1E1E1E1E21212121","1F1F1F1F42424242","2020202064646464","2020202000000000","2121212121212121","2222222242424242","2323232364646464","2323232300000000","2323232321212121","2424242442424242","2525252564646464","2525252500000000","2626262621212121","2727272742424242","2828282864646464","0A0A0A0A00000000","0A0A0A0A00000000"],
  "wave-ripples": ["0A0A0A0A00000000","0A0A0A0A32323232","0A0A0A0A64646464","0A0A0A0A49494949","1111111100000000","1111111132323232","1111111164646464","1111111149494949","1919191900000000","1919191932323232","1919191964646464","1919191949494949","2121212100000000","2121212132323232","2121212164646464","2121212149494949","2828282800000000","2828282832323232","2828282864646464","2828282849494949","3030303000000000","3030303032323232","3030303064646464","3030303049494949","3838383800000000","3838383832323232","3838383864646464","3838383849494949","3F3F3F3F00000000","3F3F3F3F32323232","3F3F3F3F64646464","3F3F3F3F49494949","4747474700000000","4747474732323232","4747474764646464","4747474749494949","4F4F4F4F00000000","4F4F4F4F32323232","4F4F4F4F64646464","4F4F4F4F49494949","5656565600000000","5656565632323232","5656565664646464","5656565649494949","5E5E5E5E00000000","5E5E5E5E32323232","5E5E5E5E64646464","5E5E5E5E49494949","6464646400000000","6464646432323232","6464646464646464","6464646449494949","6666666600000000","6666666632323232","6666666664646464","6666666649494949","0A0A0A0A00000000"],
  "rain-washing": ["0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","0E0E0E0E21212121","0E0E0E0E42424242","0E0E0E0E64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","3A3A3A3A64646464","0A0A0A0A00000000","0A0A0A0A00000000","0A0A0A0A00000000"],
  "variable-speed-tapping": ["1818181864646464","1818181864646464","1818181864646464","1818181800000000","1818181800000000","1818181800000000","1818181800000000","1818181864646464","1818181864646464","1818181864646464","1818181800000000","1818181800000000","1818181800000000","1818181800000000","1818181864646464","1818181864646464","1818181864646464","1818181800000000","1818181800000000","1818181800000000","1818181800000000","1818181864646464","1818181864646464","1818181864646464","1818181800000000","1818181800000000","1818181800000000","1818181800000000","1818181864646464","1818181864646464","1818181864646464","1818181800000000","1818181800000000","1818181800000000","1818181800000000","1818181864646464","1818181864646464","1818181864646464","1818181800000000","1818181800000000","1818181800000000","1818181800000000","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","7070707064646464","0A0A0A0A00000000","0A0A0A0A00000000"],
  "signal-light": ["BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","BEBEBEBE64646464","0A0A0A0A00000000","1010101021212121","1717171742424242","1E1E1E1E64646464","0A0A0A0A00000000","1010101021212121","1717171742424242","1E1E1E1E64646464","0A0A0A0A00000000","1010101021212121","1717171742424242","1E1E1E1E64646464","0A0A0A0A00000000","1010101021212121","1717171742424242","1E1E1E1E64646464","0A0A0A0A00000000","1010101021212121","1717171742424242","1E1E1E1E64646464"],
  "teasing-1": ["0A0A0A0A00000000","0C0C0C0C19191919","0E0E0E0E32323232","101010104B4B4B4B","1212121264646464","1515151564646464","1717171764646464","1919191900000000","1B1B1B1B00000000","1E1E1E1E00000000","0A0A0A0A00000000","0C0C0C0C19191919","0E0E0E0E32323232","101010104B4B4B4B","1212121264646464","1515151564646464","1717171764646464","1919191900000000","1B1B1B1B00000000","1E1E1E1E00000000","0A0A0A0A00000000","0C0C0C0C19191919","0E0E0E0E32323232","101010104B4B4B4B","1212121264646464","1515151564646464","1717171764646464","1919191900000000","1B1B1B1B00000000","1E1E1E1E00000000","0A0A0A0A00000000","0C0C0C0C19191919","0E0E0E0E32323232","101010104B4B4B4B","1212121264646464","1515151564646464","1717171764646464","1919191900000000","1B1B1B1B00000000","1E1E1E1E00000000","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000","0A0A0A0A64646464","0A0A0A0A00000000"],
  "teasing-2": ["2525252500000000","222222220B0B0B0B","2020202016161616","1E1E1E1E21212121","1C1C1C1C2C2C2C2C","1919191937373737","1717171742424242","151515154D4D4D4D","1313131358585858","1111111164646464","2525252500000000","222222220B0B0B0B","2020202016161616","1E1E1E1E21212121","1C1C1C1C2C2C2C2C","1919191937373737","1717171742424242","151515154D4D4D4D","1313131358585858","1111111164646464","2525252500000000","222222220B0B0B0B","2020202016161616","1E1E1E1E21212121","1C1C1C1C2C2C2C2C","1919191937373737","1717171742424242","151515154D4D4D4D","1313131358585858","1111111164646464","2525252500000000","222222220B0B0B0B","2020202016161616","1E1E1E1E21212121","1C1C1C1C2C2C2C2C","1919191937373737","1717171742424242","151515154D4D4D4D","1313131358585858","1111111164646464","0A0A0A0A00000000","0B0B0B0B64646464","0B0B0B0B00000000","0C0C0C0C64646464","0C0C0C0C00000000","0D0D0D0D64646464","0D0D0D0D00000000","0E0E0E0E64646464","0E0E0E0E00000000","0F0F0F0F64646464","0F0F0F0F00000000","1010101064646464","1010101000000000","1111111164646464","1111111100000000","1212121264646464","1212121200000000","1313131364646464","1313131300000000","1414141464646464","1414141400000000","1515151564646464","1515151500000000","1616161664646464","1616161600000000","1717171764646464","1717171700000000","1818181864646464","1818181800000000","1919191964646464","1919191900000000","1A1A1A1A64646464","1A1A1A1A00000000","1B1B1B1B64646464","1B1B1B1B00000000","1C1C1C1C64646464","1C1C1C1C00000000","1D1D1D1D64646464","1D1D1D1D00000000","1E1E1E1E64646464","0A0A0A0A00000000","0A0A0A0A00000000"]
};

/* LIVE PATTERNS: with vary above 0 a track is only the starting point. Speed, feel (frequency), depth and swell each drift to a new
   setting every 10-30 s, now and then a loop ends in a short silence or a stutter, and a second track can take turns with it, so it
   never quite repeats. Intensity stays 0-100 of the level that is set: this can never make the level higher. vary 0 = the plain loop. */
const rnd = (a, b) => a + Math.random() * (b - a), hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).toUpperCase().padStart(2, "0");
export function liveWave(q, n) {
  const V = Math.max(0, Math.min(1, +q.vary || 0)), P = q.lv = q.lv || { sp: 1, fq: 1, lo: 0, sw: 1, t: { sp: 1, fq: 1, lo: 0, sw: 1 }, left: 0, p: 0, alt: 0, gap: 0, rep: 0 }, out = [];
  const pick = { sp: () => Math.exp(rnd(-0.55, 0.5) * V), fq: () => Math.exp(rnd(-0.7, 0.9) * V), lo: () => rnd(0, 25) * V, sw: () => 1 - rnd(0, 0.35) * V };
  while (out.length < n) {
    if (P.left-- <= 0) { P.left = Math.round(rnd(100, 300)); const k = Object.keys(pick).sort(() => Math.random() - 0.5).slice(0, 2); for (const x of k) P.t[x] = pick[x](); }
    for (const k in P.t) P[k] += (P.t[k] - P[k]) * 0.03;
    if (P.gap > 0) { P.gap--; out.push("0A0A0A0A00000000"); continue; }
    const w = TRACKS[P.alt && TRACKS[q.mix] ? q.mix : q.track], a = Math.floor(P.p), b = Math.max(a + 1, Math.floor(P.p + P.sp));
    let I = 0; for (let i = a; i < b && i < w.length; i++) I = Math.max(I, parseInt(w[i].slice(8, 10), 16));   // the strongest step in the stretch, so a hit is never skipped
    const F = parseInt(w[Math.min(a, w.length - 1)].slice(0, 2), 16);
    out.push(hex2(Math.max(10, Math.min(240, F * P.fq))).repeat(4) + hex2(Math.min(100, (P.lo + I * (1 - P.lo / 100)) * P.sw)).repeat(4));
    P.p += P.sp;
    if (P.p >= w.length) {
      const r = Math.random(); P.p = 0;
      if (!P.rep && r < 0.1 * V) { P.rep = 1; P.p = Math.max(0, w.length - Math.round(rnd(3, 7))); }
      else { P.rep = 0; if (r > 1 - 0.12 * V) P.gap = Math.round(rnd(3, 10)); if (TRACKS[q.mix]) P.alt = P.alt ? 0 : 1; }
    }
  }
  return out;
}

const IDLE_MS = 15 * 60000;   // no word from Planner this long while playing = stop
const AHEAD_MS = 6000;        // keep about 6 s of waveform queued in the app (its queue holds 50 s max)
const BLIP_MS = 6000;         // reconnected faster than this = a blip, play goes on; longer = it stays at 0 until he says go
const ZAP_WAVE = "0A0A0A0A64646464";
const CH = { A: 1, B: 2 };

export class DgRelay {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.s = null; }

  async load() {
    if (!this.s) this.s = (await this.ctx.storage.get("s")) || {};
    const s = this.s;
    s.ch = s.ch || { A: {}, B: {} };
    s.capA = s.capA ?? 20; s.capB = s.capB ?? 20;   // ?? not ||: a top of 0 means the channel is off (30 Dec: 0 was turning back into 30)
    if (s.drop && !s.drop.done && Date.now() - s.drop.at > BLIP_MS) this.settle();
    return s;
  }
  // The phone's link dropped (30 Dec, he: "..."). Remember what was playing so Vesper can be told and go back to it,
  // and put everything at 0, so nothing starts again by itself when the phone reconnects.
  dropped() {
    const s = this.s; if (s.drop && !s.drop.back) return;
    const now = Date.now(), q = c => s.ch[c], on = c => !s.paused && q(c).track && (q(c).target || q(c).cur);
    const playing = !!(on("A") || on("B")); if (!playing && !(s.lastCmd && now - s.lastCmd < IDLE_MS)) return;
    s.drop = { at: now, playing, a: q("A").target || 0, b: q("B").target || 0, ta: q("A").track || "", tb: q("B").track || "", done: false, back: 0 };
  }
  settle() {
    const s = this.s; s.drop.done = true; s.paused = false;
    for (const c of ["A", "B"]) Object.assign(s.ch[c], { level: 0, target: 0, cur: 0, track: "", vary: 0, mix: "", zapUntil: 0, rampMs: 0, qUntil: 0 });
  }
  async save() { await this.ctx.storage.put("s", this.s); }
  app() { return this.ctx.getWebSockets("app").find(w => w.deserializeAttachment()?.bound) || null; }

  send(obj) {
    const ws = this.app(); if (!ws) return false;
    try { ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }
  msg(text) { const s = this.s; return this.send({ type: "msg", clientId: s.ctrlId, targetId: s.appId, message: text }); }

  // effective top strength for a channel: his cap, never above the app's own limit
  top(c) {
    const s = this.s, cap = c === "A" ? s.capA : s.capB;
    const lim = c === "A" ? s.limA : s.limB;
    return Math.max(0, Math.min(200, cap, lim == null ? cap : lim));
  }
  setStrength(c, v) {
    v = Math.max(0, Math.min(this.top(c), Math.round(v)));
    this.s.ch[c].cur = v; this.s.sentAt = Date.now();
    this.msg("strength-" + CH[c] + "+2+" + v);
  }
  async clear(c) { this.msg("clear-" + CH[c]); this.s.ch[c].qUntil = 0; await new Promise(r => setTimeout(r, 150)); }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/alog/")) return new Response(JSON.stringify(await logRoom(this.ctx, url.pathname, await req.json().catch(() => ({})))), { headers: { "Content-Type": "application/json" } });   // the activity log's waiting room: its own object, nothing to do with the Coyote
    if (url.pathname.startsWith("/screen/")) return new Response(JSON.stringify(await screenDo(this.ctx, url.pathname, await req.json().catch(() => ({})))), { headers: { "Content-Type": "application/json" } });   // her clip remote: a separate instance, nothing to do with the Coyote
    const s = await this.load();
    if (!s.ctrlId) { s.ctrlId = crypto.randomUUID(); await this.save(); }

    // the DG-LAB app connecting
    if (req.headers.get("Upgrade") === "websocket") {
      const last = url.pathname.split("/").filter(Boolean).pop() || "";
      if (last && last !== s.ctrlId) return new Response("not found", { status: 404 });
      const pair = new WebSocketPair();
      const appId = crypto.randomUUID();
      this.ctx.acceptWebSocket(pair[1], ["app"]);
      pair[1].serializeAttachment({ appId, bound: false });
      pair[1].send(JSON.stringify({ type: "bind", clientId: appId, message: "targetId", targetId: "" }));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const out = r => new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json" } });

    if (url.pathname === "/status") return out(this.status());
    if (url.pathname === "/newcode") {
      for (const w of this.ctx.getWebSockets("app")) try { w.close(1000, "new code"); } catch (e) {}
      s.ctrlId = crypto.randomUUID(); s.bound = false; s.appId = "";
      await this.save(); return out(this.status());
    }
    if (url.pathname === "/caps") {
      const n = v => Math.max(0, Math.min(200, Math.round(+v || 0)));
      // a changed top keeps the level that's playing, or brings it straight down if it's now above the top (it never goes up)
      const was = {}; for (const c of ["A", "B"]) was[c] = Math.round((s.ch[c].level || 0) / 100 * this.top(c));
      if (body.capA != null) s.capA = n(body.capA);
      if (body.capB != null) s.capB = n(body.capB);
      for (const c of ["A", "B"]) { const q = s.ch[c], t = this.top(c), to = Math.min(was[c], t); q.level = t ? to / t * 100 : 0; q.target = to; if ((q.cur || 0) > t) { q.rampMs = 0; q.zapUntil = 0; this.setStrength(c, to); } }
      await this.save(); return out(this.status());
    }
    if (url.pathname === "/cmd") { const r = await this.cmd(body); await this.save(); await this.arm(); return out(r); }
    return new Response("?", { status: 404 });
  }

  status() {
    const s = this.s, live = !!this.app();
    const ch = c => ({ track: s.ch[c].track || "", vary: s.ch[c].vary || 0, mix: s.ch[c].mix || "", level: s.ch[c].level || 0, strength: s.ch[c].cur || 0, lv: Math.round((s.ch[c].level || 0) / 100 * this.top(c)), top: this.top(c) });
    return { ctrlId: s.ctrlId, connected: live, locked: !!s.locked, paused: !!s.paused,
      capA: s.capA, capB: s.capB, limA: s.limA ?? null, limB: s.limB ?? null, appA: s.appA ?? null, appB: s.appB ?? null, appOk: (s.strAt || 0) > (s.sentAt || 0),   // appOk: the phone reported its level after our last change (e.g. he turned a dial)
     
      drop: s.drop && s.drop.done ? s.drop : null, A: ch("A"), B: ch("B"), feedback: s.fb || null, tracks: Object.keys(TRACKS), last: s.last || "" };
  }

  async cmd(b) {
    const s = this.s, now = Date.now(), act = String(b.action || "");
    // 30 Dec (he): real Coyote levels, not percentages. The app sends unit "level"; an app not updated yet still sends percent.
    const pct = v => Math.max(0, Math.min(100, +v || 0)), lvl = b.unit === "level";
    const toPct = (v, c) => { if (!lvl) return pct(v); const t = this.top(c); return t ? Math.max(0, Math.min(t, Math.round(+v || 0))) / t * 100 : 0; };
    if (act === "unlock") { s.locked = false; s.last = "unlock"; return { ok: true, state: this.status() }; }
    if (act === "voidlock" || act === "stop") {
      if (act === "voidlock") s.locked = true;
      for (const c of ["A", "B"]) { s.ch[c].level = 0; s.ch[c].target = 0; s.ch[c].track = ""; s.ch[c].vary = 0; s.ch[c].mix = ""; s.ch[c].zapUntil = 0; if (this.app()) { this.setStrength(c, 0); await this.clear(c); } else s.ch[c].cur = 0; }
      s.paused = false; s.last = act; return { ok: true, state: this.status() };
    }
    if (act === "ping") return { ok: true, state: this.status() };
    if (s.locked) return { ok: false, error: "locked by VOIDLOCK" };
    if (!this.app()) return { ok: false, error: "the DG-LAB app isn't connected (open Socket Control and scan the code)" };
    s.lastCmd = now; if (s.drop && s.drop.done && ["set", "zap", "spank", "resume"].includes(act)) s.drop = null;

    if (act === "pause") { s.paused = true; for (const c of ["A", "B"]) await this.clear(c); s.last = "pause"; return { ok: true, state: this.status() }; }
    if (act === "resume") { s.paused = false; s.last = "resume"; return { ok: true, state: this.status() }; }

    if (act === "set") {
      const ramp = Math.max(0, Math.min(30, +b.ramp || 0));
      for (const c of ["A", "B"]) {
        const k = c.toLowerCase(), q = s.ch[c];
        const tr = b["track" + c] ?? b.track;
        if (tr != null) {
          const name = String(tr).toLowerCase().trim().replace(/\s+/g, "-");
          if (name === "" || name === "off") q.track = "";
          else if (TRACKS[name]) { if (q.track !== name) { q.track = name; q.pos = 0; await this.clear(c); } }
          else return { ok: false, error: "unknown track " + tr + ". Tracks: " + Object.keys(TRACKS).join(", ") };
        }
        if (tr != null) { q.vary = 0; q.mix = ""; if (q.lv) { q.lv.p = 0; q.lv.alt = 0; q.lv.gap = 0; } }   // a plainly chosen track plays plainly
        if (b.vary != null && q.track) { const v = Math.max(0, Math.min(1, +b.vary || 0)); if (tr == null && (q.vary || 0) - v >= 0.3) await this.clear(c); q.vary = v; if (b.mix != null) q.mix = TRACKS[b.mix] && b.mix !== q.track ? b.mix : ""; }
        if (b[k] != null) {
          q.level = toPct(b[k], c);
          q.target = Math.round(q.level / 100 * this.top(c));
          q.rampFrom = q.cur || 0; q.rampAt = now; q.rampMs = ramp * 1000;
          if (!ramp) this.setStrength(c, q.target);
        }
        if (q.track && !q.cur && !q.target) { /* track chosen but level 0: silent until a level is set */ }
      }
      s.paused = false; s.last = "set"; await this.feed(now);
      return { ok: true, state: this.status() };
    }

    if (act === "zap") {
      const secs = Math.max(0.2, Math.min(5, +b.secs || 1));
      const chs = b.ch === "both" ? ["A", "B"] : [b.ch === "b" || b.ch === "B" ? "B" : "A"];
      for (const c of chs) {
        const q = s.ch[c];
        await this.clear(c);
        const n = Math.round(secs * 10);
        this.msg("pulse-" + c + ":" + JSON.stringify(Array(n).fill(ZAP_WAVE)));
        this.setStrength(c, toPct(b.level, c) / 100 * this.top(c));
        q.zapUntil = now + secs * 1000; q.qUntil = q.zapUntil;
      }
      s.last = "zap"; return { ok: true, state: this.status() };
    }
    if (act === "spank") {
      // a counted set of sharp hits, timed exactly by the app's own queue (100 ms steps)
      const count = Math.max(1, Math.min(30, Math.round(+b.count || 5)));
      let gap = Math.max(1, Math.min(10, +b.gap || 2));
      if (count * gap > 45) gap = Math.max(1, Math.floor(45 / count * 10) / 10);   // the app queue holds 50 s
      const first = pct(b.level), step = Math.max(0, Math.min(10, +b.step || 0));
      const chs = b.ch === "both" ? ["A", "B"] : [b.ch === "b" || b.ch === "B" ? "B" : "A"];
      for (const c of chs) {
        const q = s.ch[c], top = this.top(c);
        const strs = []; for (let i = 0; i < count; i++) strs.push(lvl ? Math.max(0, Math.min(top, Math.round((+b.level || 0) + step * i))) : Math.round(Math.min(100, first + step * i) / 100 * top));
        const max = Math.max(...strs);
        if (!max) continue;
        const items = [], slots = Math.round(gap * 10);
        const hx = v => Math.max(0, Math.min(100, Math.round(v))).toString(16).toUpperCase().padStart(2, "0");
        for (const st of strs) {
          const I = st / max * 100;
          items.push("0A0A0A0A" + hx(I).repeat(4), "0A0A0A0A" + hx(I).repeat(4), "0A0A0A0A" + hx(I / 2).repeat(4));
          for (let k = 3; k < slots; k++) items.push("0A0A0A0A00000000");
        }
        await this.clear(c);
        this.setStrength(c, max);
        for (let i = 0; i < items.length; i += 80) this.msg("pulse-" + c + ":" + JSON.stringify(items.slice(i, i + 80)));
        q.zapUntil = now + items.length * 100 + 300; q.qUntil = q.zapUntil;
      }
      s.last = "spank"; return { ok: true, count, gap, state: this.status() };
    }
    return { ok: false, error: "unknown action" };
  }

  // top up each playing channel's queue so the track keeps looping
  async feed(now) {
    const s = this.s; if (s.paused || s.locked) return;
    for (const c of ["A", "B"]) {
      const q = s.ch[c], wave = TRACKS[q.track];
      if (!wave || (q.zapUntil && now < q.zapUntil)) continue;
      const from = Math.max(q.qUntil || 0, now);
      let need = Math.ceil((now + AHEAD_MS - from) / 100);
      if (need <= 0) continue;
      need = Math.min(need, 80);
      let items = [];
      if (q.vary) items = liveWave(q, need);
      else { let p = q.pos || 0; for (let i = 0; i < need; i++) { items.push(wave[p % wave.length]); p++; } q.pos = p % wave.length; }
      q.qUntil = from + need * 100;
      this.msg("pulse-" + c + ":" + JSON.stringify(items));
    }
  }

  async tick() {
    const s = await this.load(), now = Date.now();
    if (!this.app()) return;
    const playing = !s.paused && (s.ch.A.track || s.ch.B.track || s.ch.A.cur || s.ch.B.cur);
    if (playing && s.lastCmd && now - s.lastCmd > IDLE_MS) { await this.cmd({ action: "stop" }); s.last = "idle stop"; await this.save(); return; }
    let busy = false;
    for (const c of ["A", "B"]) {
      const q = s.ch[c];
      const hit = !!(q.zapUntil && now >= q.zapUntil);
      if (hit) { q.zapUntil = 0; if (!q.rampMs) this.setStrength(c, q.target || 0); }   // a hit that ends while a level is still easing up goes back to the easing, not straight to the top of it
      else if (q.zapUntil) { busy = true; continue; }
      if (q.rampMs && (hit || q.cur !== q.target)) {
        const f = Math.min(1, (now - q.rampAt) / q.rampMs);
        this.setStrength(c, q.rampFrom + (q.target - q.rampFrom) * f);
        if (f < 1) busy = true; else q.rampMs = 0;
      }
    }
    await this.feed(now);
    if (!s.hbAt || now - s.hbAt > 50000) { s.hbAt = now; this.send({ type: "heartbeat", clientId: s.appId, targetId: "", message: "200" }); }
    await this.save();
    await this.arm(busy);
  }

  async arm(busy) {
    const s = this.s; if (!this.app()) return;
    const playing = !s.paused && !s.locked && (s.ch.A.track || s.ch.B.track);
    const ms = busy || s.ch.A.rampMs || s.ch.B.rampMs || s.ch.A.zapUntil || s.ch.B.zapUntil ? 1000 : playing ? 3000 : 50000;
    const cur = await this.ctx.storage.getAlarm();
    const at = Date.now() + ms;
    if (!cur || cur > at) await this.ctx.storage.setAlarm(at);
  }
  async alarm() { await this.tick(); }

  async webSocketMessage(ws, raw) {
    const s = await this.load();
    let d; try { d = JSON.parse(raw); } catch (e) { return; }
    const att = ws.deserializeAttachment() || {};
    if (d.type === "bind" && d.message === "DGLAB") {
      if (d.clientId !== s.ctrlId || d.targetId !== att.appId) { ws.send(JSON.stringify({ type: "bind", clientId: d.clientId, targetId: d.targetId, message: "401" })); return; }
      if (this.app() && this.app() !== ws) { this.dropped(); if (s.drop && !s.drop.done) this.settle(); }   // the old link was dead without telling us
      for (const w of this.ctx.getWebSockets("app")) if (w !== ws) try { w.serializeAttachment({ bound: false }); w.close(1000, "replaced"); } catch (e) {}
      att.bound = true; ws.serializeAttachment(att);
      s.appId = att.appId; s.bound = true; s.boundAt = Date.now();
      ws.send(JSON.stringify({ type: "bind", clientId: s.ctrlId, targetId: s.appId, message: "200" }));
      if (s.drop && !s.drop.done) s.drop = null;
      else if (s.drop) { s.drop.back = Date.now(); s.appA = s.appB = null; for (const c of ["A", "B"]) { this.setStrength(c, 0); await this.clear(c); } }
      await this.save(); await this.arm(); return;
    }
    if (!att.bound) return;
    const m = String(d.message || "");
    let r;
    if ((r = m.match(/^strength-(\d+)\+(\d+)\+(\d+)\+(\d+)/))) { s.appA = +r[1]; s.appB = +r[2]; s.limA = +r[3]; s.limB = +r[4]; s.strAt = Date.now(); }
    else if ((r = m.match(/^feedback-(\d+)/))) s.fb = { n: +r[1], at: Date.now() };
    await this.save();
  }
  async webSocketClose(ws) {
    const s = await this.load();
    if (!(ws.deserializeAttachment() || {}).bound) return;
    ws.serializeAttachment({ bound: false });   // an old link closing late must not count as the new one dropping
    if (!this.app()) { s.bound = false; this.dropped(); await this.save(); }
  }
  async webSocketError(ws) { await this.webSocketClose(ws); }
}
