/* Bộ phân tích xu hướng dài hạn (khung tuần, tham chiếu phân tích 4 giai đoạn + theo xu hướng). */
(function () {
  const CK = (window.CK = window.CK || {});

  /* ---------- Chỉ báo ---------- */
  function sma(a, n) {
    const out = new Array(a.length).fill(null);
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      s += a[i];
      if (i >= n) s -= a[i - n];
      if (i >= n - 1) out[i] = s / n;
    }
    return out;
  }

  function atr(bars, n) {
    const out = new Array(bars.length).fill(null);
    if (bars.length <= n) return out;
    const tr = [null];
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i], pc = bars[i - 1].close;
      tr.push(Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)));
    }
    let a = 0;
    for (let i = 1; i <= n; i++) a += tr[i];
    a /= n;
    out[n] = a;
    for (let i = n + 1; i < bars.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
    return out;
  }

  function adx(bars, n) {
    const L = bars.length, out = new Array(L).fill(null);
    if (L < 2 * n + 2) return out;
    const tr = [], pdm = [], mdm = [];
    for (let i = 1; i < L; i++) {
      const b = bars[i], p = bars[i - 1];
      const up = b.high - p.high, dn = p.low - b.low;
      pdm.push(up > dn && up > 0 ? up : 0);
      mdm.push(dn > up && dn > 0 ? dn : 0);
      tr.push(Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)));
    }
    let t = 0, p = 0, m = 0;
    for (let j = 0; j < n; j++) { t += tr[j]; p += pdm[j]; m += mdm[j]; }
    const dx = [];
    for (let j = n - 1; j < tr.length; j++) {
      if (j > n - 1) { t = t - t / n + tr[j]; p = p - p / n + pdm[j]; m = m - m / n + mdm[j]; }
      const pdi = (100 * p) / t, mdi = (100 * m) / t;
      dx.push({ i: j + 1, v: (100 * Math.abs(pdi - mdi)) / (pdi + mdi || 1) });
    }
    if (dx.length < n) return out;
    let a = 0;
    for (let k = 0; k < n; k++) a += dx[k].v;
    a /= n;
    out[dx[n - 1].i] = a;
    for (let k = n; k < dx.length; k++) { a = (a * (n - 1) + dx[k].v) / n; out[dx[k].i] = a; }
    return out;
  }

  /* Gộp nến ngày thành nến tuần (tuần bắt đầu thứ Hai, tính theo UTC). */
  function toWeekly(d) {
    const out = [];
    let cur = null, key = null;
    for (const b of d) {
      const day = Math.floor(b.time / 86400);
      const wk = day - ((day + 3) % 7);
      if (wk !== key) {
        if (cur) out.push(cur);
        key = wk;
        cur = { time: wk * 86400, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume };
      } else {
        cur.high = Math.max(cur.high, b.high);
        cur.low = Math.min(cur.low, b.low);
        cur.close = b.close;
        cur.volume += b.volume;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const maxOf = (arr, from, to) => { let m = -Infinity; for (let i = from; i <= to; i++) if (arr[i] > m) m = arr[i]; return m; };
  const minOf = (arr, from, to) => { let m = Infinity; for (let i = from; i <= to; i++) if (arr[i] < m) m = arr[i]; return m; };
  const mean = (arr, from, to) => { let s = 0; for (let i = from; i <= to; i++) s += arr[i]; return s / (to - from + 1); };

  CK.roc = (bars, look = 250) => {
    if (!bars || bars.length < 60) return null;
    const i0 = Math.max(0, bars.length - 1 - look);
    return bars[bars.length - 1].close / bars[i0].close - 1;
  };

  /* Sự kiện cắt MA40 tuần trên toàn lịch sử. */
  function crossEvents(w, ma40) {
    const ev = [];
    for (let k = 41; k < w.length; k++) {
      if (ma40[k] == null || ma40[k - 1] == null) continue;
      const was = w[k - 1].close > ma40[k - 1], now = w[k].close > ma40[k];
      if (!was && now) ev.push({ type: 'up', time: w[k].time, price: w[k].close });
      else if (was && !now) ev.push({ type: 'down', time: w[k].time, price: w[k].close });
    }
    return ev;
  }

  /* ---------- Phân tích một mã ---------- */
  CK.analyze = function (daily, ctx = {}) {
    if (!daily || daily.length < 60) return { insufficient: true };
    const last = daily[daily.length - 1];
    if (Date.now() / 1000 - last.time > 12 * 86400) return { stale: true };

    const w = toWeekly(daily);
    if (w.length < 52) return { insufficient: true };

    const wc = w.map((b) => b.close);
    const ma10 = sma(wc, 10), ma40 = sma(wc, 40);
    const n = w.length - 1, px = last.close;
    const slope = ma40[n] / ma40[n - 10] - 1; // độ dốc MA40 tuần trong 10 tuần
    const above = px > ma40[n];
    const rising = slope > 0.01, falling = slope < -0.01;

    let state;
    if (above && rising) state = 'UP';
    else if (above) state = 'BASE';
    else if (!falling) state = 'TOP';
    else state = 'DOWN';

    const adxV = adx(w, 14)[n];
    const atrW = atr(w, 14)[n];

    const dn = daily.length - 1;
    const closes = daily.map((b) => b.close);
    const highs = daily.map((b) => b.high);
    const lows = daily.map((b) => b.low);
    const vols = daily.map((b) => b.volume);
    const i250 = Math.max(0, dn - 249);
    const high52 = maxOf(highs, i250, dn), low52 = minOf(lows, i250, dn);
    const roc = CK.roc(daily);
    const rs = ctx.idxRoc != null && roc != null ? roc - ctx.idxRoc : null;
    const dd = 1 - px / high52;
    const avgVal = (mean(closes.map((c, i) => c * vols[i]), Math.max(0, dn - 19), dn) * 1000) / 1e9; // tỷ đồng/phiên
    const v50 = mean(vols, Math.max(0, dn - 49), dn);
    const volRatio = v50 > 0 ? mean(vols, Math.max(0, dn - 4), dn) / v50 : null;

    // Mức cắt lỗ động: đỉnh đóng cửa 26 tuần trừ 3 lần ATR tuần
    const hh = maxOf(wc, Math.max(0, n - 25), n);
    const stop = atrW != null ? hh - 3 * atrW : null;

    /* ---- Tín hiệu ---- */
    const signals = [];
    const events = crossEvents(w, ma40);
    const lastUp = [...events].reverse().find((e) => e.type === 'up');
    const lastDown = [...events].reverse().find((e) => e.type === 'down');
    const ageDays = (t) => Math.round((last.time - t) / 86400);

    const crossUp = lastUp && ageDays(lastUp.time) <= 56 && state !== 'DOWN' && state !== 'TOP' ? lastUp : null;
    if (crossUp) signals.push({ type: 'CROSS_UP', label: 'Vượt MA40 tuần', date: crossUp.time });
    if (lastDown && ageDays(lastDown.time) <= 56 && (state === 'DOWN' || state === 'TOP'))
      signals.push({ type: 'CROSS_DOWN', label: 'Thủng MA40 tuần', date: lastDown.time });

    let breakout = null;
    for (let i = dn; i >= Math.max(dn - 9, 130); i--) {
      const from = Math.max(0, i - 250);
      const prevMax = maxOf(closes, from, i - 1);
      const avgV = mean(vols, Math.max(0, i - 20), i - 1);
      if (closes[i] > prevMax && vols[i] > 1.3 * avgV) { breakout = { time: daily[i].time }; break; }
    }
    if (breakout) signals.push({ type: 'BREAKOUT', label: 'Bứt phá đỉnh 52 tuần kèm khối lượng', date: breakout.time });

    const pullback = state === 'UP' && ma10[n] && px / ma10[n] - 1 >= -0.04 && px / ma10[n] - 1 <= 0.03 && dd >= 0.03 && dd <= 0.15;
    if (pullback) signals.push({ type: 'PULLBACK', label: 'Điều chỉnh về MA10 tuần trong xu hướng tăng', date: last.time });

    const brokeStop = stop != null && px < stop;
    if (brokeStop) signals.push({ type: 'STOP', label: 'Thủng mức cắt lỗ động', date: last.time });

    /* ---- Hành động gợi ý ---- */
    let action;
    if (state === 'DOWN') action = 'CHƯA MUA';
    else if (state === 'TOP' || brokeStop) action = 'GIẢM';
    else if (state === 'UP') action = breakout || pullback ? 'MUA' : 'NẮM GIỮ';
    else action = breakout || crossUp ? 'MUA THĂM DÒ' : 'THEO DÕI';

    /* ---- Điểm xu hướng 0-100 ---- */
    const a = above ? 1 : 0;
    const b = clamp((slope + 0.05) / 0.15, 0, 1);
    const c = ma10[n] > ma40[n] ? 1 : 0;
    const d = roc == null ? 0 : clamp((roc + 0.1) / 0.5, 0, 1);
    const e = rs == null ? 0.5 : clamp((rs + 0.2) / 0.6, 0, 1);
    const f = 1 - clamp(dd / 0.3, 0, 1);
    const g = adxV == null ? 0 : clamp((adxV - 15) / 20, 0, 1) * a;
    const score = Math.round(20 * a + 20 * b + 10 * c + 15 * d + 15 * e + 10 * f + 10 * g);

    /* ---- Chỉ báo và mẫu hình ---- */
    const ind = CK.indicators ? CK.indicators(daily) : {};
    const patterns = [];
    if (CK.patterns) {
      const seen = new Set();
      for (const age of [0, 1]) {
        for (const p of CK.patterns.detect(w, ma40, n - age)) {
          if (seen.has(p.type)) continue;
          seen.add(p.type); patterns.push({ ...p, age });
        }
      }
    }

    return {
      ind, patterns,
      state, action, score, px, lastDate: last.time,
      ma10: ma10[n], ma40: ma40[n], slope, adx: adxV, roc, rs, dd, high52, low52,
      avgVal, volRatio, stop, signals,
      distMa40: px / ma40[n] - 1,
    };
  };

  /* ---------- Dữ liệu vẽ biểu đồ + kiểm chứng nhanh ---------- */
  CK.history = function (daily) {
    const w = toWeekly(daily);
    const wc = w.map((b) => b.close);
    const ma10 = sma(wc, 10), ma40 = sma(wc, 40);
    const events = crossEvents(w, ma40);
    const dc = daily.map((b) => b.close);

    // Kiểm chứng nhanh: giữ cổ phiếu khi đóng tuần > MA40 và MA40 dốc lên, thoát khi đóng tuần < MA40.
    const COST = 0.0035; // phí + thuế ước tính cho mỗi vòng mua-bán
    let eq = 1, bh = 1, inPos = false, trades = 0, wins = 0, entry = 1;
    let peak = 1, maxDD = 0, bhPeak = 1, bhDD = 0, startIdx = -1;
    for (let k = 51; k < w.length; k++) {
      if (startIdx < 0) startIdx = k - 1;
      const ret = w[k].close / w[k - 1].close - 1;
      if (inPos) eq *= 1 + ret;
      bh *= 1 + ret;
      // quyết định cho tuần kế tiếp dựa trên nến tuần k đã đóng
      const slope = ma40[k] / ma40[k - 10] - 1;
      const wantIn = w[k].close > ma40[k] && slope > 0;
      if (!inPos && wantIn) { inPos = true; entry = eq; eq *= 1 - COST / 2; }
      else if (inPos && w[k].close < ma40[k]) {
        inPos = false; eq *= 1 - COST / 2; trades++;
        if (eq > entry) wins++;
      }
      peak = Math.max(peak, eq); maxDD = Math.max(maxDD, 1 - eq / peak);
      bhPeak = Math.max(bhPeak, bh); bhDD = Math.max(bhDD, 1 - bh / bhPeak);
    }
    const years = startIdx >= 0 ? (w[w.length - 1].time - w[startIdx].time) / (365 * 86400) : 0;
    return {
      weekly: w, ma10, ma40, events, ma50d: sma(dc, 50), ma200d: sma(dc, 200),
      test: { strat: eq - 1, hold: bh - 1, stratDD: maxDD, holdDD: bhDD, trades, wins, years, inPos },
    };
  };

  CK.sma = sma;
  CK.atr = atr;
  CK.adx = adx;
  CK.toWeekly = toWeekly;
})();
