/* Chỉ báo kỹ thuật và nhận diện mẫu hình theo quy tắc giá + khối lượng (nến tuần). */
(function () {
  const CK = (window.CK = window.CK || {});

  const meanR = (a, i, j) => { let s = 0; for (let k = i; k <= j; k++) s += a[k]; return s / (j - i + 1); };
  const maxH = (w, i, j) => { let m = -Infinity; for (let k = i; k <= j; k++) if (w[k].high > m) m = w[k].high; return m; };
  const minL = (w, i, j) => { let m = Infinity; for (let k = i; k <= j; k++) if (w[k].low < m) m = w[k].low; return m; };
  const maxC = (w, i, j) => { let m = -Infinity; for (let k = i; k <= j; k++) if (w[k].close > m) m = w[k].close; return m; };
  const meanVol = (w, i, j) => { let s = 0; for (let k = i; k <= j; k++) s += w[k].volume; return s / (j - i + 1); };

  /* ---------- Các mẫu hình ---------- */
  // 1) Bứt phá nền giá: đi ngang 8-30 tuần, biên độ nền <= 30%, đóng cửa tuần vượt đỉnh đóng cửa của nền
  function base(w, ma, i, volx) {
    const cur = w[i], prev = w[i - 1];
    if (!(cur.close > ma[i])) return null;
    for (const L of [30, 26, 20, 16, 12, 8]) {
      const a = i - L, b = i - 1;
      const hi = maxH(w, a, b), lo = minL(w, a, b), depth = 1 - lo / hi;
      if (depth > 0.30) continue;
      const pivot = maxC(w, a, b);
      if (cur.close > pivot && prev.close <= pivot) {
        return { type: 'BASE', label: 'Bứt phá nền giá', bias: 'bull', status: 'breakout', volOk: volx >= 1.5, volx, info: `nền ${L} tuần, biên độ ${(depth * 100).toFixed(0)}%` };
      }
    }
    return null;
  }

  // 2) Nền thu hẹp (VCP): ba nhịp liên tiếp biên độ co dần, khối lượng cạn dần
  function vcp(w, ma, i, volx) {
    const cur = w[i], prev = w[i - 1];
    if (!(cur.close > ma[i])) return null;
    const rng = (a, b) => { const h = maxH(w, a, b), l = minL(w, a, b); return (h - l) / h; };
    const r1 = rng(i - 15, i - 11), r2 = rng(i - 10, i - 6), r3 = rng(i - 5, i - 1);
    if (!(r1 >= 0.10 && r2 <= 0.8 * r1 && r3 <= 0.8 * r2 && r3 <= 0.12)) return null;
    if (meanVol(w, i - 5, i - 1) > 0.8 * meanVol(w, i - 15, i - 11)) return null;
    const top = maxH(w, i - 10, i - 1);
    const struct = maxH(w, i - 15, i - 1);
    if (cur.close < 0.85 * struct) return null;
    if (cur.close > top && prev.close <= top) {
      return { type: 'VCP_BREAK', label: 'Nền thu hẹp: bứt phá', bias: 'bull', status: 'breakout', volOk: volx >= 1.4, volx, info: `biên độ ${(r1 * 100).toFixed(0)}% → ${(r2 * 100).toFixed(0)}% → ${(r3 * 100).toFixed(0)}%` };
    }
    if (cur.close <= top) {
      return { type: 'VCP_SETUP', label: 'Nền thu hẹp: đang hình thành', bias: 'bull', status: 'forming', volOk: true, volx, info: `biên độ ${(r1 * 100).toFixed(0)}% → ${(r2 * 100).toFixed(0)}% → ${(r3 * 100).toFixed(0)}%, mốc bứt phá ${top.toFixed(2)}` };
    }
    return null;
  }

  // 3) Hai đáy: hai đáy cách nhau 4-16 tuần, chênh <= 4%, sau nhịp giảm >= 20%, đáy sau khối lượng nhỏ hơn, đóng cửa vượt đỉnh giữa
  function doubleBottom(w, ma, i, volx) {
    const cur = w[i], prev = w[i - 1];
    const isPL = (j) => {
      if (j < 2 || j + 2 > i) return false;
      for (let k = j - 2; k <= j + 2; k++) if (k !== j && w[k].low < w[j].low) return false;
      return true;
    };
    for (let j2 = i - 2; j2 >= i - 14; j2--) {
      if (!isPL(j2)) continue;
      for (let j1 = j2 - 4; j1 >= Math.max(2, j2 - 16); j1--) {
        if (!isPL(j1)) continue;
        const l1 = w[j1].low, l2 = w[j2].low;
        if (Math.abs(l2 / l1 - 1) > 0.04) continue;
        const neck = maxH(w, j1, j2);
        if (neck / Math.max(l1, l2) < 1.10) continue;
        if (maxC(w, Math.max(0, j1 - 20), j1) < 1.2 * l1) continue;
        const v1 = meanVol(w, j1 - 1, j1 + 1), v2 = meanVol(w, j2 - 1, j2 + 1);
        if (v2 > v1) continue;
        if (cur.close > neck && prev.close <= neck) {
          return { type: 'DOUBLE', label: 'Hai đáy: vượt đỉnh giữa', bias: 'bull', status: 'breakout', volOk: volx >= 1.3, volx, info: `đáy ${l1.toFixed(2)} / ${l2.toFixed(2)}, đỉnh giữa ${neck.toFixed(2)}` };
        }
      }
      break; // chỉ xét đáy gần nhất
    }
    return null;
  }

  // 4) Cờ: sau nhịp tăng >= 30% trong ~8 tuần, nghỉ 1-5 tuần biên độ hẹp, khối lượng co, rồi vượt cờ
  function flag(w, ma, i, volx) {
    const cur = w[i];
    if (!(cur.close > ma[i])) return null;
    for (let p = i - 2; p >= i - 6; p--) {
      const peak = w[p].high;
      if (maxH(w, p - 8, i - 1) > peak) continue;
      const lowPole = minL(w, p - 8, p), run = peak / lowPole - 1;
      if (run < 0.30) continue;
      const fh = maxH(w, p + 1, i - 1), fl = minL(w, p + 1, i - 1);
      if (fl < peak - 0.5 * (peak - lowPole)) continue;
      if ((fh - fl) / fh > 0.15) continue;
      if (meanVol(w, p + 1, i - 1) > 0.8 * meanVol(w, p - 8, p)) continue;
      if (cur.close > fh) {
        return { type: 'FLAG', label: 'Cờ sau nhịp tăng mạnh: bứt phá', bias: 'bull', status: 'breakout', volOk: volx >= 1.3, volx, info: `nhịp tăng ${(run * 100).toFixed(0)}%, cờ ${i - 1 - p} tuần` };
      }
    }
    return null;
  }

  // 5) Gãy nền (cảnh báo): đã từng sát đỉnh, giảm >= 5% trong tuần, thủng đáy 12 tuần
  function breakdown(w, ma, i, volx) {
    const cur = w[i], prev = w[i - 1];
    const sup = minL(w, i - 12, i - 1);
    const weekRet = cur.close / prev.close - 1;
    const hi26 = maxH(w, i - 26, i - 1), hi52 = maxH(w, Math.max(0, i - 51), i - 1);
    if (cur.close < sup && prev.close >= sup && weekRet <= -0.05 && hi26 >= 0.85 * hi52) {
      return { type: 'BREAKDOWN', label: 'Gãy nền (cảnh báo)', bias: 'bear', status: 'breakdown', volOk: volx >= 1.5, volx, info: `thủng đáy 12 tuần ${sup.toFixed(2)}, tuần ${(weekRet * 100).toFixed(0)}%` };
    }
    return null;
  }

  /* Nhận diện tại tuần i, chỉ dùng dữ liệu đến tuần i. */
  CK.patterns = {
    detect(w, ma, i) {
      const out = [];
      if (i < 45 || ma[i] == null) return out;
      const av = meanVol(w, i - 10, i - 1);
      if (!(av > 0)) return out;
      const volx = w[i].volume / av;
      for (const f of [base, vcp, doubleBottom, flag, breakdown]) {
        const r = f(w, ma, i, volx);
        if (r) out.push(r);
      }
      return out;
    },
  };

  /* ---------- Chỉ báo kỹ thuật theo nến ngày ---------- */
  function ema(a, n) {
    const out = new Array(a.length), k = 2 / (n + 1);
    let e = a[0];
    for (let i = 0; i < a.length; i++) { e = i === 0 ? a[0] : a[i] * k + e * (1 - k); out[i] = e; }
    return out;
  }

  CK.indicators = function (daily) {
    const n = daily.length, c = daily.map((b) => b.close), v = daily.map((b) => b.volume);
    const res = { rsi: null, macdHist: null, macdCross: null, ma50: null, ma200: null, golden: null, volx5: null };
    if (n < 60) return res;
    // RSI 14 (Wilder)
    let g = 0, l = 0;
    for (let i = 1; i <= 14; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= 14; l /= 14;
    for (let i = 15; i < n; i++) {
      const d = c[i] - c[i - 1];
      g = (g * 13 + (d > 0 ? d : 0)) / 14; l = (l * 13 + (d < 0 ? -d : 0)) / 14;
    }
    res.rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    // MACD 12-26-9
    const e12 = ema(c, 12), e26 = ema(c, 26), macd = e12.map((x, i) => x - e26[i]), sig = ema(macd, 9);
    res.macdHist = macd[n - 1] - sig[n - 1];
    for (let k = n - 1; k >= n - 5; k--) {
      if (macd[k - 1] <= sig[k - 1] && macd[k] > sig[k]) { res.macdCross = 'up'; break; }
      if (macd[k - 1] >= sig[k - 1] && macd[k] < sig[k]) { res.macdCross = 'down'; break; }
    }
    // MA50 / MA200
    const m50 = CK.sma(c, 50), m200 = CK.sma(c, 200);
    res.ma50 = m50[n - 1]; res.ma200 = m200[n - 1];
    if (m200[n - 1] != null) {
      for (let k = n - 1; k >= n - 20; k--) {
        if (m50[k - 1] != null && m200[k - 1] != null) {
          if (m50[k - 1] <= m200[k - 1] && m50[k] > m200[k]) { res.golden = 'golden'; break; }
          if (m50[k - 1] >= m200[k - 1] && m50[k] < m200[k]) { res.golden = 'death'; break; }
        }
      }
    }
    const v5 = meanR(v, n - 5, n - 1), v50 = meanR(v, n - 50, n - 1);
    res.volx5 = v50 > 0 ? v5 / v50 : null;
    return res;
  };
})();
