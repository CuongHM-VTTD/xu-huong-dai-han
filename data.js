/* Lớp dữ liệu: lấy giá, danh sách mã, chỉ số cơ bản từ VNDirect (miễn phí, cho phép gọi từ trình duyệt). */
(function () {
  const CK = (window.CK = window.CK || {});

  const API = {
    chart: 'https://dchart-api.vndirect.com.vn/dchart/history',
    list: 'https://api-finfo.vndirect.com.vn/v4/stocks',
    ratios: 'https://api-finfo.vndirect.com.vn/v4/ratios/latest',
    industry: 'https://api-finfo.vndirect.com.vn/v4/industry_classification',
  };

  // Rổ VN30 mặc định (có thể thay đổi theo kỳ cơ cấu; dùng "Danh mục theo dõi" để tự chọn mã).
  CK.VN30 = ['ACB', 'BCM', 'BID', 'BVH', 'CTG', 'FPT', 'GAS', 'GVR', 'HDB', 'HPG', 'MBB', 'MSN', 'MWG', 'PLX', 'POW',
    'SAB', 'SHB', 'SSB', 'SSI', 'STB', 'TCB', 'TPB', 'VCB', 'VHM', 'VIB', 'VIC', 'VJC', 'VNM', 'VPB', 'VRE'];

  /* ---------- IndexedDB (bộ nhớ đệm) ---------- */
  const dbp = new Promise((resolve) => {
    try {
      const rq = indexedDB.open('ck-trend', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
    } catch (e) { resolve(null); }
  });
  CK.idbGet = async (k) => {
    const db = await dbp; if (!db) return null;
    return new Promise((res) => {
      try {
        const rq = db.transaction('kv').objectStore('kv').get(k);
        rq.onsuccess = () => res(rq.result === undefined ? null : rq.result);
        rq.onerror = () => res(null);
      } catch (e) { res(null); }
    });
  };
  CK.idbSet = async (k, v) => {
    const db = await dbp; if (!db) return;
    return new Promise((res) => {
      try {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = () => res(); tx.onerror = () => res();
      } catch (e) { res(); }
    });
  };

  /* ---------- Tiện ích ---------- */
  async function fetchJson(url, tries = 3) {
    for (let a = 0; a < tries; a++) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 20000);
      try {
        const r = await fetch(url, { signal: ac.signal });
        clearTimeout(timer);
        if (r.status === 429 || r.status >= 500) throw new Error('HTTP ' + r.status);
        if (!r.ok) return null;
        return await r.json();
      } catch (e) {
        clearTimeout(timer);
        if (a === tries - 1) throw e;
        await new Promise((r) => setTimeout(r, 600 * (a + 1)));
      }
    }
  }

  CK.pool = async (items, n, fn) => {
    let i = 0;
    const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) { const it = items[i++]; await fn(it); }
    });
    await Promise.all(workers);
  };

  CK.toBars = (raw) => {
    if (!raw || !raw.t) return null;
    const out = new Array(raw.t.length);
    for (let i = 0; i < raw.t.length; i++) {
      out[i] = { time: raw.t[i], open: raw.o[i], high: raw.h[i], low: raw.l[i], close: raw.c[i], volume: raw.v[i] };
    }
    return out;
  };

  /* ---------- Giá lịch sử (nến ngày, ~4 năm) ---------- */
  const CANDLE_TTL = 4 * 3600 * 1000;
  CK.fetchCandles = async (sym, opt = {}) => {
    const years = opt.years || 4.2;
    const key = 'c:' + sym + (opt.years ? ':' + opt.years : '');
    const cached = await CK.idbGet(key);
    if (!opt.force && cached && Date.now() - cached.ts < (opt.years ? 12 * 3600 * 1000 : CANDLE_TTL)) return cached.raw;
    const to = Math.floor(Date.now() / 1000) + 86400;
    const from = to - Math.round(years * 365 * 86400);
    const r = await fetchJson(`${API.chart}?symbol=${encodeURIComponent(sym)}&resolution=D&from=${from}&to=${to}`);
    if (!r || r.s !== 'ok' || !r.t || !r.t.length) return cached ? cached.raw : null;
    const raw = { t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v };
    CK.idbSet(key, { ts: Date.now(), raw });
    return raw;
  };

  /* ---------- Danh sách mã niêm yết ---------- */
  CK.fetchListing = async (opt = {}) => {
    const cached = await CK.idbGet('listing2');
    if (!opt.force && cached && Date.now() - cached.ts < 24 * 3600 * 1000) return cached.list;
    const r = await fetchJson(`${API.list}?q=type:STOCK~status:listed~floor:HOSE,HNX,UPCOM&size=3000&fields=code,floor,companyName,companyNameEng`);
    const list = ((r && r.data) || []).filter((x) => /^[A-Z0-9]{3,4}$/.test(x.code))
      .map((x) => ({ code: x.code, floor: x.floor, name: x.companyName, nameEn: x.companyNameEng }));
    if (list.length) CK.idbSet('listing2', { ts: Date.now(), list });
    return list.length ? list : (cached ? cached.list : []);
  };

  /* ---------- Chỉ số cơ bản (P/E, ROE, ...) ---------- */
  const RATIO_ITEMS = {
    51006: 'pe', 51012: 'pb', 51011: 'ps', 52002: 'roe', 52001: 'roa', 52005: 'npg', 53030: 'revg', 52021: 'nm', 53006: 'gm',
    54018: 'de', 56030: 'debtEbitda', 55001: 'cur', 53060: 'cfo', 65006: 'icr', 51033: 'dy', 53043: 'payout',
    53007: 'eps', 51003: 'mcap', 51007: 'beta', 57052: 'foreign', 51023: 'bvps',
  };
  CK.fetchRatios = async (codes, opt = {}) => {
    const cached = (await CK.idbGet('ratios2')) || { ts: 0, map: {} };
    const fresh = Date.now() - cached.ts < 12 * 3600 * 1000;
    const map = opt.force || !fresh ? {} : cached.map;
    const need = codes.filter((c) => !map[c]);
    const chunks = [];
    for (let i = 0; i < need.length; i += 30) chunks.push(need.slice(i, i + 30));
    await CK.pool(chunks, 3, async (chunk) => {
      try {
        const url = `${API.ratios}?filter=code:${chunk.join(',')}&where=itemCode:${Object.keys(RATIO_ITEMS).join(',')}&order=reportDate&size=1000&fields=code,itemCode,value`;
        const r = await fetchJson(url);
        for (const c of chunk) map[c] = map[c] || {};
        for (const d of (r && r.data) || []) {
          const k = RATIO_ITEMS[d.itemCode];
          if (k && map[d.code]) map[d.code][k] = d.value;
        }
      } catch (e) { /* bỏ qua lô lỗi */ }
    });
    CK.idbSet('ratios2', { ts: fresh && !opt.force ? cached.ts : Date.now(), map });
    return map;
  };

  /* ---------- Phân ngành (ICB cấp 2, 19 nhóm) ---------- */
  // Trả về { mã: tên ngành tiếng Việt }; CK.sectorEn đổi tên tiếng Việt sang tiếng Anh
  CK.sectorEn = { 'Khác': 'Other' };
  CK.fetchSectors = async () => {
    const use = (c) => { Object.assign(CK.sectorEn, c.en || {}); return c.map; };
    const cached = await CK.idbGet('sectors2');
    if (cached && Date.now() - cached.ts < 7 * 24 * 3600 * 1000) return use(cached);
    const r = await fetchJson(`${API.industry}?q=industryLevel:2&size=100&fields=industryCode,vietnameseName,englishName,codeList`);
    const map = {}, en = {};
    for (const d of (r && r.data) || []) {
      let name = String(d.englishName || '').trim();
      if (name && name === name.toUpperCase()) name = name.charAt(0) + name.slice(1).toLowerCase();
      en[d.vietnameseName] = name || d.vietnameseName;
      for (const c of String(d.codeList || '').split(',')) { const code = c.trim(); if (code) map[code] = d.vietnameseName; }
    }
    if (!Object.keys(map).length) return cached ? use(cached) : {};
    CK.idbSet('sectors2', { ts: Date.now(), map, en });
    return use({ map, en });
  };
})();
