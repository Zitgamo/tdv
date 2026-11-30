const st={market:"vn",interval:"1m",sig:{swing:5,swing2:50,luxConf:false,trailPad:0.2,planCost:0,htfBias:false}};
const IV = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 };
function calcMS(bs, L, big, conf) {
  const n = bs.length, ev = []; if (n < L + 2) return ev;
  big = big == null ? ((st && st.sig && st.sig.swing2) || 50) : big;
  /* v37: lọc Confluence đúng code LuxAlgo (chỉ cấu trúc nội bộ):
     bullishBar = high - max(close,open) > min(close, open - low); bearishBar = ... < ...
     + ta.crossover so với mức của nến TRƯỚC (level[1]) như Pine */
  if (conf == null) conf = !!(st && st.sig && st.sig.luxConf);
  const lg = luxLegs(bs, L), sw = L < big ? luxLegs(bs, big) : null; let bias = 0; const cf = conf && !!sw;
  for (let i = 1; i < n; i++) {
    const H = lg.hs[i], Lw = lg.ls[i], c = bs[i].close, c1 = bs[i - 1].close, b = bs[i];
    const ph1 = lg.hs[i - 1] ? lg.hs[i - 1].p : NaN, pl1 = lg.ls[i - 1] ? lg.ls[i - 1].p : NaN;
    const uw = b.high - Math.max(b.close, b.open), lw = Math.min(b.close, b.open - b.low);
    const bullOK = !cf || uw > lw, bearOK = !cf || uw < lw;
    if (H && !H.x && c > H.p && c1 <= ph1 && bullOK && !(sw && sw.hs[i] && sw.hs[i].p === H.p)) { ev.push({ i, from: H.i, p: H.p, up: true, type: bias === -1 ? 'CHoCH' : 'BOS' }); H.x = true; bias = 1; }
    if (Lw && !Lw.x && c < Lw.p && c1 >= pl1 && bearOK && !(sw && sw.ls[i] && sw.ls[i].p === Lw.p)) { ev.push({ i, from: Lw.i, p: Lw.p, up: false, type: bias === 1 ? 'CHoCH' : 'BOS' }); Lw.x = true; bias = -1; }
  }
  return ev;
}
function luxLegs(bs, L) {   // returns per-bar current pivot high/low (as LuxAlgo tracks them)
  const n = bs.length, hs = new Array(n), ls = new Array(n); let leg = 0, H = null, Lw = null;
  for (let i = 0; i < n; i++) {
    if (i >= L) { let mh = -Infinity, ml = Infinity; for (let j = i - L + 1; j <= i; j++) { if (bs[j].high > mh) mh = bs[j].high; if (bs[j].low < ml) ml = bs[j].low; }
      const prev = leg, c = i - L; if (bs[c].high > mh) leg = 0; else if (bs[c].low < ml) leg = 1;
      if (leg !== prev) { if (leg === 0) H = { p: bs[c].high, i: c, x: false }; else Lw = { p: bs[c].low, i: c, x: false }; } }
    hs[i] = H; ls[i] = Lw;
  }
  return { hs, ls };
}
function breakOrigin(bs, ev) {   // the low (up break) / high (down break) between the broken swing and the break bar
  let k = -1, m = ev.up ? Infinity : -Infinity;
  for (let j = ev.from; j <= ev.i; j++) { if (ev.up ? bs[j].low < m : bs[j].high > m) { m = ev.up ? bs[j].low : bs[j].high; k = j; } }
  return k < 0 ? null : { p: m, i: k, ev };
}
function tickOf(bs) {   // bước giá ước từ số chữ số thập phân của 200 giá đóng gần nhất
  let d = 0; for (const b of bs.slice(-200)) { const t = String(b.close), m = /e-(\d+)/.exec(t), f = m ? +m[1] : (t.split('.')[1] || '').length; if (f > d) d = f; }
  return Math.pow(10, -Math.min(d, 10));
}
function sweepOf(bs, e) {   // đáy (đỉnh) tạo phá có thấp (cao) hơn mọi đáy (đỉnh) của 30 nến trước nó không
  const o = breakOrigin(bs, e); if (!o) return null; const d = e.up ? 1 : -1;
  let ext = d > 0 ? Infinity : -Infinity; for (let q = Math.max(0, o.i - 30); q < o.i; q++) ext = d > 0 ? Math.min(ext, bs[q].low) : Math.max(ext, bs[q].high);
  return { o, ext, swept: isFinite(ext) && (d > 0 ? o.p < ext : o.p > ext) };
}
function planFor(bs, e, padK, cut, tk) {   // dựng 1 kế hoạch từ 1 sự kiện cấu trúc e; cut = nến có setup mới hơn (lệnh chờ bị thay); tk = bước giá
  const n = bs.length, d = e.up ? 1 : -1, a = atrAt(bs, e.i), last = bs[n - 1].close;
  const w = sweepOf(bs, e); if (!w) return null; const o = w.o, ext = w.ext;
  if (e.type !== 'CHoCH') return { kind: 'bos', e, a, last };
  if (!w.swept) return { kind: 'choch', e, a, last, o, ext };
  if (cut == null) cut = Infinity; const th = (tk || 0) * 0.999;
  const sl = o.p - d * padK * a, lim = e.p, R = Math.abs(lim - sl), tp = lim + d * 2 * R, c0 = bs[e.i].close, tg0 = c0 + d * 2 * Math.abs(c0 - sl);
  let state = 'wait', fi = -1, xi = -1;
  for (let k = e.i + 1; k < n; k++) { const b = bs[k];
    if (state === 'wait') {
      if (k - e.i > 20) { state = 'expired'; xi = k; break; }
      // v38: limit chỉ tính khớp khi giá XUYÊN QUA mức ít nhất 1 bước giá (chạm đúng mức ngoài đời thường không khớp)
      if (d > 0 ? b.low <= lim - th : b.high >= lim + th) { state = 'filled'; fi = k; if (d > 0 ? b.low <= sl : b.high >= sl) { state = 'sl'; xi = k; break; } continue; }
      if (d > 0 ? b.high >= tg0 : b.low <= tg0) { state = 'ran'; xi = k; break; }
      if (k >= cut) { state = 'replaced'; xi = k; break; }
    } else {
      if (d > 0 ? b.low <= sl : b.high >= sl) { state = 'sl'; xi = k; break; }
      if (d > 0 ? b.high >= tp : b.low <= tp) { state = 'tp'; xi = k; break; }
    } }
  return { kind: 'setup', e, a, o, ext, sl, lim, tp, R, tg0, tk: tk || 0, state, fi, xi, left: Math.max(0, 20 - (n - 1 - e.i)), dist: (last - lim) * d / (a || 1), last };
}
function atrAt(bs, i) { let a = null; for (let q = Math.max(1, i - 200); q <= i; q++) { const b = bs[q], pc = bs[q - 1].close, tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)); a = a == null ? tr : (a * 13 + tr) / 14; } return a || 0; }
function planCostFor(price, atr, mk) { mk = mk || st.market; const c = +st.sig.planCost || 0; if (c > 0) return c; if (mk === 'vn') return 0.5; if (mk === 'futures' || mk === 'spot') return price * 0.0007; return 0.1 * atr; }
const HTFS = { '1m': ['5m', '15m'], '5m': ['15m', '1h'], '15m': ['1h', '4h'] };
const HTFC = { bs: null, n: 0, t: 0, iv: '', v: null };
function htfBias(bs, iv) {   // → { tfs, per: [mảng bias theo từng khung], all: mảng bias chung (1 / −1 / 0 = lệch hoặc chưa rõ) }
  const tfs = HTFS[iv]; if (!tfs || !bs.length) return null;
  if (HTFC.bs === bs && HTFC.n === bs.length && HTFC.t === bs[bs.length - 1].time && HTFC.iv === iv) return HTFC.v;
  const n = bs.length, per = tfs.map(tf => {
    const sec = IV[tf], h = []; let key = null;
    for (let i = 0; i < n; i++) { const b = bs[i], k = Math.floor(b.time / sec);
      if (k === key) { const x = h[h.length - 1]; x.high = Math.max(x.high, b.high); x.low = Math.min(x.low, b.low); x.close = b.close; x.last = i; }
      else { h.push({ time: k * sec, open: b.open, high: b.high, low: b.low, close: b.close, last: i }); key = k; } }
    const ev = calcMS(h, 5, 50, false), out = new Int8Array(n); let j = 0, k = 0, cur = 0;
    for (let i = 0; i < n; i++) { while (j < h.length && h[j].last < i) { while (k < ev.length && ev[k].i <= j) { cur = ev[k].up ? 1 : -1; k++; } j++; } out[i] = cur; }
    return out; });
  const all = new Int8Array(n); for (let i = 0; i < n; i++) { const v = per[0][i]; all[i] = v && per.every(a => a[i] === v) ? v : 0; }
  const v = { tfs, per, all }; Object.assign(HTFC, { bs, n, t: bs[n - 1].time, iv, v }); return v;
}
const htfOn = () => !!(st.sig.htfBias && HTFS[st.interval]);
function htfOK(bs, e) { if (!htfOn()) return true; const H = htfBias(bs, st.interval); return !!H && H.all[e.i] === (e.up ? 1 : -1); }
function planSeq(bs, evs, padK, from, tk) {
  const S = []; for (const e of evs) { if (e.i < from || e.type !== 'CHoCH') continue; const w = sweepOf(bs, e); if (w && w.swept && htfOK(bs, e)) S.push(e); }
  const trades = [], seen = new Map(); let busy = -1, act = null;
  for (let q = 0; q < S.length; q++) { const e = S[q]; if (e.i <= busy) continue; act = null;
    const P = planFor(bs, e, padK, q + 1 < S.length ? S[q + 1].i : Infinity, tk); if (!P || !(P.R > 0)) continue; seen.set(e, P);
    if (P.fi >= 0) { trades.push(P); if (P.state === 'filled') { act = P; break; } busy = P.xi; }
    else if (P.state === 'wait') act = P; }
  return { S, trades, seen, act };
}
function planBacktest(bs, padK, mk) {
  const n = bs.length, A = []; let s0 = 0;
  for (let i = 0; i < n; i++) { const b = bs[i], pc = i ? bs[i - 1].close : b.close, tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)); s0 = i < 14 ? (s0 * i + tr) / (i + 1) : (s0 * 13 + tr) / 14; A.push(s0); }
  const evs = calcMS(bs, st.sig.swing || 5), run = mkt => { const res = []; let busy = -1;
    for (const e of evs) { if (e.i <= busy || e.type !== 'CHoCH') continue; const o = breakOrigin(bs, e); if (!o) continue; const d = e.up ? 1 : -1;
      let ext = d > 0 ? Infinity : -Infinity; for (let q = Math.max(0, o.i - 30); q < o.i; q++) ext = d > 0 ? Math.min(ext, bs[q].low) : Math.max(ext, bs[q].high);
      if (!(isFinite(ext) && (d > 0 ? o.p < ext : o.p > ext))) continue;
      const a = A[e.i], sl = o.p - d * padK * a; let en, ei = -1;
      if (mkt) { en = bs[e.i].close; ei = e.i + 1; } else { const c0 = bs[e.i].close, tg = c0 + d * 2 * Math.abs(c0 - sl);
        for (let k = e.i + 1; k < Math.min(n, e.i + 21); k++) { if (d > 0 ? bs[k].low <= e.p : bs[k].high >= e.p) { ei = k; break; } if (d > 0 ? bs[k].high >= tg : bs[k].low <= tg) break; }
        if (ei < 0) continue; en = e.p; }
      const R = Math.abs(en - sl); if (!(R > 0)) continue; const tp = en + d * 2 * R; let out = null, k;
      for (k = ei; k < n; k++) { if (d > 0 ? bs[k].low <= sl : bs[k].high >= sl) { out = sl; break; } if ((mkt || k > ei) && (d > 0 ? bs[k].high >= tp : bs[k].low <= tp)) { out = tp; break; } }
      if (out === null) { k = n - 1; out = bs[k].close; } busy = k; const c = planCostFor(en, a, mk); res.push({ i: ei, p: d * (out - en) - c, r: (d * (out - en) - c) / R }); }
    return res; };
  const pf = a => { const g = a.filter(z => z.p > 0).reduce((x, z) => x + z.p, 0), l = -a.filter(z => z.p <= 0).reduce((x, z) => x + z.p, 0); return l > 0 ? g / l : (g > 0 ? 99 : 0); };
  const tk = tickOf(bs), M = run(true);
  const L = planSeq(bs, evs, padK, 0, tk).trades.map(P => { const d = P.e.up ? 1 : -1, out = P.state === 'sl' ? P.sl : P.state === 'tp' ? P.tp : bs[n - 1].close, c = planCostFor(P.lim, P.a, mk); return { i: P.fi, d, R: P.R, c, p: d * (out - P.lim) - c, r: (d * (out - P.lim) - c) / P.R }; });
  // v38: mốc so sánh — 200 lần vào NGẪU NHIÊN, cùng số lệnh, cùng chiều, cùng cỡ SL, cùng TP 2R và phí; lấy PF ở phân vị 90
  const rnd = (z => () => (z = (z * 1664525 + 1013904223) >>> 0) / 4294967296)(12345), sims = [];
  if (L.length >= 10 && n > 100) for (let z = 0; z < 200; z++) { const a = [];
    for (const t of L) { const i0 = 20 + Math.floor(rnd() * (n - 40)), d = t.d, en = bs[i0].close, sl = en - d * t.R, tp = en + d * 2 * t.R; let out = bs[n - 1].close;
      for (let k = i0 + 1; k < n; k++) { if (d > 0 ? bs[k].low <= sl : bs[k].high >= sl) { out = sl; break; } if (d > 0 ? bs[k].high >= tp : bs[k].low <= tp) { out = tp; break; } }
      a.push({ p: d * (out - en) - t.c }); }
    sims.push(pf(a)); }
  sims.sort((x, y) => x - y); const rp90 = sims.length ? sims[Math.floor(sims.length * 0.9)] : null, h = Math.floor(L.length / 2);
  return { n: L.length, wr: L.length ? L.filter(z => z.p > 0).length / L.length : 0, avgR: L.length ? L.reduce((x, z) => x + z.r, 0) / L.length : 0, pf: pf(L), pf1: pf(L.slice(0, h)), pf2: pf(L.slice(h)), rp90, tick: tk, mN: M.length, mPf: pf(M),
    from: bs[0].time, to: bs[n - 1].time, bars: n, cost: planCostFor(bs[n - 1].close, A[n - 1], mk), at: Date.now() };
}
function planVerdict(T) {
  if (!T) return { cls: '', txt: 'CHƯA TEST mã này' };
  if (T.n < 100) return { cls: '', txt: `CHƯA ĐỦ MẪU (${T.n} lệnh < 100)` };
  if (T.pf >= 1.3 && T.pf1 > 1 && T.pf2 > 1 && T.rp90 != null && T.pf > T.rp90) return { cls: 'ok', txt: 'CÓ LỢI THẾ trên dữ liệu đã test' };
  return { cls: 'bad', txt: 'KHÔNG CÓ LỢI THẾ trên mã này → không dùng setup' };
}
