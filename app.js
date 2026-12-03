/* Giao diện và điều phối: lọc cơ bản, lọc kỹ thuật, cảnh báo, chi tiết. */
(function () {
  const CK = window.CK;
  const $ = (s) => document.querySelector(s);
  const L = CK.L;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } },
  };

  const S = {
    rows: [], index: null, idxRoc: null, scannedAt: null, universe: 'vn30',
    watch: store.get('ck_watch', []), snap: store.get('ck_snap', {}), changes: [],
    sort: { fund: { key: 'mcap', dir: -1 }, tech: { key: 'dd', dir: 1 } }, limit: { fund: 250, tech: 250 },
    chart: null, last: null, tf: 'W', detail: null, listing: null, combo: null, quick: null, sectors: [], sectorPE: {},
    presets: { fund: new Set(), tech: new Set() },
  };

  const STATE = {
    UP: { t: L('Xu hướng tăng', 'Uptrend'), c: 'b-up' }, BASE: { t: L('Tích lũy / đảo chiều', 'Basing / reversal'), c: 'b-info' },
    TOP: { t: L('Suy yếu', 'Weakening'), c: 'b-warn' }, DOWN: { t: L('Xu hướng giảm', 'Downtrend'), c: 'b-down' },
  };
  const ACTION = {
    'MUA': 'b-up', 'MUA THĂM DÒ': 'b-up', 'NẮM GIỮ': 'b-info', 'THEO DÕI': 'b-gray', 'GIẢM': 'b-warn', 'CHƯA MUA': 'b-down',
  };
  const ACTIONS = ['MUA', 'MUA THĂM DÒ', 'NẮM GIỮ', 'THEO DÕI', 'GIẢM', 'CHƯA MUA'];
  const fixOld = (a) => (a === 'TRÁNH' ? 'CHƯA MUA' : a);
  // Giá trị nội bộ giữ tiếng Việt, chỉ dịch khi hiển thị
  const ACT_EN = { 'MUA': 'BUY', 'MUA THĂM DÒ': 'PROBE BUY', 'NẮM GIỮ': 'HOLD', 'THEO DÕI': 'WATCH', 'GIẢM': 'REDUCE', 'CHƯA MUA': 'NOT YET' };
  const actText = (a) => L(a, ACT_EN[a] || a);
  const secName = (s) => L(s, (CK.sectorEn && CK.sectorEn[s]) || s);
  const bn = L(' tỷ', ' bn');

  // Mức độ ủng hộ của kiểm chứng trên HOSE (xem tab Phương pháp)
  const EVID = {
    BASE: L('Bằng chứng yếu: lợi nhuận vượt trội trung bình nhỏ, tỷ lệ thắng dưới 50%, khối lượng không cải thiện kết quả', 'Weak evidence: small average excess return, win rate under 50%, volume did not improve results'),
    VCP_BREAK: L('Mẫu quá nhỏ (vài chục tín hiệu), chưa kết luận', 'Sample too small (a few dozen signals) to conclude'),
    VCP_SETUP: L('Chưa thấy lợi thế sau 26 tuần (+1,8% / +0,3%)', 'No edge seen after 26 weeks (+1.8% / +0.3%)'),
    DOUBLE: L('Mẫu nhỏ, kết quả không ổn định giữa hai giai đoạn', 'Small sample, unstable between the two periods'),
    FLAG: L('Mẫu nhỏ, có khối lượng xác nhận cho kết quả âm', 'Small sample; volume-confirmed cases were negative'),
    BREAKDOWN: L('Cảnh báo có cơ sở ở nhóm khối lượng thường (−3,2% / −2,5% sau 26 tuần), không ổn định ở nhóm khối lượng lớn', 'Reasonable warning at normal volume (−3.2% / −2.5% after 26 weeks), unstable at high volume'),
  };

  /* ---------- Định dạng ---------- */
  const pct = (x, d = 1) => (x == null || isNaN(x) ? '–' : (x * 100).toFixed(d).replace('.', L(',', '.')) + '%');
  const spct = (x, d = 1) => (x == null || isNaN(x) ? '–' : (x > 0 ? '+' : '') + (x * 100).toFixed(d).replace('.', L(',', '.')) + '%');
  const cls = (x) => (x == null || isNaN(x) ? 'mut' : x > 0 ? 'pos' : x < 0 ? 'neg' : 'mut');
  const num = (x, d = 1) => (x == null || isNaN(x) ? '–' : Number(x).toLocaleString(CK.locale, { maximumFractionDigits: d, minimumFractionDigits: d }));
  const dstr = (t) => { const d = new Date(t * 1000); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
  const badgeState = (s) => `<span class="b ${STATE[s].c}">${STATE[s].t}</span>`;
  const badgeAction = (a) => `<span class="b ${ACTION[a] || 'b-gray'}">${esc(actText(a))}</span>`;
  const fu = (r) => r.fund || {};
  const ind = (r) => r.ind || {};
  const pats = (r) => r.patterns || [];
  const star = (code) => `<span class="star ${S.watch.includes(code) ? 'on' : ''}" data-star="${esc(code)}" title="${L('Thêm/bớt danh mục theo dõi', 'Add/remove from watchlist')}">${S.watch.includes(code) ? '★' : '☆'}</span>`;
  const patBadge = (p) => {
    const c = p.bias === 'bear' ? 'b-down' : p.status === 'forming' ? 'b-info' : 'b-up';
    const kl = p.status === 'forming' ? '' : `<span class="tag ${p.volOk ? 'ok' : ''}" title="${L(`Khối lượng tuần = ${num(p.volx, 1)} lần trung bình 10 tuần trước`, `Weekly volume = ${num(p.volx, 1)}× the prior 10-week average`)}">${p.volOk ? L('KL xác nhận', 'Vol. confirmed') : L('KL thấp', 'Low vol.')}</span>`;
    return `<span class="pat" title="${esc(CK.patInfo(p.info) + ' · ' + (EVID[p.type] || ''))}"><span class="b ${c}">${esc(CK.label(p.label))}${p.age ? L(' (tuần trước)', ' (last week)') : ''}</span>${kl}</span>`;
  };

  /* ---------- Quét thị trường ---------- */
  async function getUniverse() {
    const u = $('#universe').value;
    if (u === 'vn30') return CK.VN30.map((c) => ({ code: c, floor: 'HOSE' }));
    if (u === 'watch') return S.watch.map((c) => ({ code: c, floor: '' }));
    const list = await CK.fetchListing();
    return list.filter((x) => u === 'all' || x.floor === u);
  }

  function setProgress(done, total, text) {
    const p = $('#progress');
    p.hidden = false;
    p.querySelector('.bar').style.width = (total ? (done / total) * 100 : 0) + '%';
    p.querySelector('span').textContent = text;
  }

  function computeSectorStats() {
    const by = {};
    for (const r of S.rows) { const pe = fu(r).pe; if (pe > 0 && pe < 200 && r.sector) (by[r.sector] = by[r.sector] || []).push(pe); }
    S.sectorPE = {};
    for (const k in by) { const a = by[k].sort((x, y) => x - y); if (a.length >= 3) S.sectorPE[k] = a[Math.floor(a.length / 2)]; }
    S.sectors = [...new Set(S.rows.map((r) => r.sector).filter(Boolean))].sort((a, b) => secName(a).localeCompare(secName(b), CK.lang));
  }

  async function scan(force) {
    const b1 = $('#btnScan'), b2 = $('#btnForce');
    b1.disabled = b2.disabled = true;
    try {
      S.universe = $('#universe').value;
      setProgress(0, 1, L('Đang lấy danh sách mã...', 'Loading symbol list...'));
      const uni = await getUniverse();
      if (!uni.length) { alert(L('Danh sách mã trống. Hãy thêm mã vào danh mục theo dõi (dấu ★) hoặc chọn phạm vi khác.', 'The list is empty. Add stocks to the watchlist (★) or pick another universe.')); return; }

      const idxBars = CK.toBars(await CK.fetchCandles('VNINDEX', { force }));
      S.idxRoc = CK.roc(idxBars);
      S.index = idxBars ? CK.analyze(idxBars, { idxRoc: S.idxRoc }) : null;

      const rows = []; let done = 0, fail = 0, skipped = 0;
      await CK.pool(uni, 8, async (u) => {
        try {
          const bars = CK.toBars(await CK.fetchCandles(u.code, { force }));
          const r = bars && CK.analyze(bars, { idxRoc: S.idxRoc });
          if (r && r.state) { r.code = u.code; r.floor = u.floor; rows.push(r); } else skipped++;
        } catch (e) { fail++; }
        done++;
        if (done % 5 === 0 || done === uni.length) setProgress(done, uni.length, L(`Đang phân tích ${done}/${uni.length} mã...`, `Analysing ${done}/${uni.length} stocks...`));
      });

      setProgress(uni.length, uni.length, L('Đang lấy chỉ số cơ bản và phân ngành...', 'Loading fundamentals and sectors...'));
      const [fund, sectors] = await Promise.all([CK.fetchRatios(rows.map((r) => r.code), { force }), CK.fetchSectors().catch(() => ({}))]);
      for (const r of rows) { r.fund = fund[r.code] || {}; r.sector = sectors[r.code] || 'Khác'; }

      S.rows = rows; S.scannedAt = Date.now();
      computeSectorStats();
      computeChanges();
      store.set('ck_snap', S.snap);
      CK.idbSet('results2', { ts: S.scannedAt, universe: S.universe, rows, index: S.index, idxRoc: S.idxRoc, changes: S.changes });
      renderAll();
      setProgress(1, 1, L(`Xong: ${rows.length} mã hợp lệ`, `Done: ${rows.length} stocks`) + (skipped ? L(`, bỏ qua ${skipped} mã thiếu dữ liệu/ngừng giao dịch`, `, skipped ${skipped} with missing data or halted`) : '') + (fail ? L(`, ${fail} mã lỗi mạng`, `, ${fail} network errors`) : ''));
      setTimeout(() => { $('#progress').hidden = true; }, 5000);
    } catch (e) {
      setProgress(0, 1, L('Lỗi: ', 'Error: ') + (e && e.message ? e.message : e) + L('. Kiểm tra kết nối Internet rồi thử lại.', '. Check your Internet connection and retry.'));
    } finally {
      b1.disabled = b2.disabled = false;
    }
  }

  function computeChanges() {
    const changes = [];
    for (const r of S.rows) {
      const cur = { state: r.state, action: r.action, date: r.lastDate };
      const prev = S.snap[r.code];
      let base = null;
      if (prev) base = prev.cur.date === r.lastDate ? prev.base : prev.cur;
      S.snap[r.code] = { cur, base };
      if (base && (base.state !== cur.state || base.action !== cur.action)) changes.push({ code: r.code, from: base, to: cur });
    }
    S.changes = changes;
  }

  /* ---------- Tóm tắt ---------- */
  function renderSummary() {
    const el = $('#summary');
    if (!S.rows.length) { el.innerHTML = ''; return; }
    const n = S.rows.length;
    const cnt = (f) => S.rows.filter(f).length;
    const up = cnt((r) => r.state === 'UP'), above = cnt((r) => r.px > r.ma40);
    const buy = cnt((r) => r.action === 'MUA' || r.action === 'MUA THĂM DÒ');
    const reduce = cnt((r) => r.action === 'GIẢM' || r.action === 'CHƯA MUA');
    const ix = S.index;
    const regime = ix && ix.state
      ? `<div class="v">${badgeState(ix.state)}</div><div class="s">VN-Index ${num(ix.px, 0)} · ${spct(ix.distMa40)} ${L('so với MA40T · điểm', 'vs 40W MA · score')} ${ix.score}</div>`
      : '<div class="v">–</div>';
    const card = (key, title, body, go) => `<div class="card" role="button" tabindex="0" data-card="${key}"><div class="k">${title}</div>${body}<div class="go">${go} →</div></div>`;
    el.innerHTML =
      card('index', L('Bối cảnh thị trường', 'Market backdrop'), regime, L('Xem biểu đồ VN-Index', 'View VN-Index chart')) +
      card('above', L('Độ rộng: giá trên MA40 tuần', 'Breadth: above 40-week MA'), `<div class="v">${pct(above / n, 0)}</div><div class="s">${above}/${n} ${L('mã', 'stocks')} · ${pct(up / n, 0)} ${L('đang trong xu hướng tăng', 'in an uptrend')}</div>`, L(`Xem ${above} mã`, `View ${above} stocks`)) +
      card('buy', L('Mã có tín hiệu mua', 'Buy signals'), `<div class="v pos">${buy}</div><div class="s">${L('MUA và MUA THĂM DÒ', 'BUY and PROBE BUY')}</div>`, L('Xem danh sách', 'View list')) +
      card('reduce', L('Mã GIẢM / chưa mua', 'Reduce / not yet'), `<div class="v neg">${reduce}</div><div class="s">${L('GIẢM và CHƯA MUA', 'REDUCE and NOT YET')}</div>`, L('Xem danh sách', 'View list')) +
      card('rescan', L('Cập nhật', 'Updated'), `<div class="v" style="font-size:16px">${new Date(S.scannedAt).toLocaleString(L('vi-VN', 'en-GB'))}</div><div class="s">${L('Phiên dữ liệu mới nhất', 'Latest session')} ${dstr(Math.max(...S.rows.map((r) => r.lastDate)))}</div>`, L('Quét lại', 'Scan again'));
  }

  /* ---------- Bấm thẻ tóm tắt ---------- */
  const QUICK = {
    above: { label: L('Giá trên MA40 tuần', 'Price above 40-week MA'), test: (r) => r.px > r.ma40 },
    buy: { label: L('Mã có tín hiệu mua', 'Buy signals'), test: (r) => r.action === 'MUA' || r.action === 'MUA THĂM DÒ' },
    reduce: { label: L('Mã GIẢM / chưa mua', 'Reduce / not yet'), test: (r) => r.action === 'GIẢM' || r.action === 'CHƯA MUA' },
  };

  function renderQuick() {
    const chip = $('#quick-chip');
    chip.hidden = !S.quick;
    if (S.quick) chip.innerHTML = `${L('Đang xem:', 'Showing:')} ${QUICK[S.quick].label} <button id="btnQuickClear">${L('Bỏ', 'Clear')}</button>`;
  }

  function openCard(key) {
    if (key === 'index') { showDetail('VNINDEX'); return; }
    if (key === 'rescan') { if (!$('#btnScan').disabled) scan(false); return; }
    // Xóa mọi bộ lọc khác (kể cả ngưỡng thanh khoản) để số mã khớp đúng với thẻ
    setF($('#tf-box'), TF, {});
    const val = document.querySelector('#tf-box [data-f="val"]');
    if (val) val.value = '';
    S.presets.tech.clear();
    S.combo = null; S.quick = key; S.limit.tech = 250;
    renderCombo(); renderQuick(); renderTable('tech'); switchTab('tech');
    $('#tabs').scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------- Cấu hình bộ lọc ---------- */
  const numF = (k, t, test, extra = {}) => ({ k, t, type: 'num', test, ...extra });
  const FF = [
    { k: 'q', t: L('Mã', 'Symbol'), type: 'text', ph: L('VD: FPT', 'e.g. FPT'), test: (r, v) => r.code.includes(v.toUpperCase()) },
    { k: 'sector', t: L('Ngành', 'Sector'), type: 'select', opts: () => [['', L('Tất cả', 'All')], ...S.sectors.map((s) => [s, secName(s)])], test: (r, v) => r.sector === v },
    numF('val', L('GTGD TB 20 phiên ≥ (tỷ)', '20-day avg value ≥ (VND bn)'), (r, v) => r.avgVal >= v, { def: 5 }),
    numF('mcap', L('Vốn hóa ≥ (tỷ)', 'Market cap ≥ (VND bn)'), (r, v) => fu(r).mcap / 1e9 >= v),
    numF('pe', 'P/E ≤', (r, v) => fu(r).pe > 0 && fu(r).pe <= v),
    { k: 'peSec', t: L('P/E thấp hơn trung vị ngành', 'P/E below sector median'), type: 'check', test: (r) => { const m = S.sectorPE[r.sector]; return fu(r).pe > 0 && m != null && fu(r).pe < m; } },
    numF('pb', 'P/B ≤', (r, v) => fu(r).pb > 0 && fu(r).pb <= v),
    numF('roe', 'ROE ≥ (%)', (r, v) => fu(r).roe * 100 >= v),
    numF('roa', 'ROA ≥ (%)', (r, v) => fu(r).roa * 100 >= v),
    numF('npg', L('Tăng trưởng LN ròng 4 quý ≥ (%)', '4Q net profit growth ≥ (%)'), (r, v) => fu(r).npg * 100 >= v),
    numF('revg', L('Tăng trưởng doanh thu 4 quý ≥ (%)', '4Q revenue growth ≥ (%)'), (r, v) => fu(r).revg * 100 >= v),
    numF('gm', L('Biên lợi nhuận gộp ≥ (%)', 'Gross margin ≥ (%)'), (r, v) => fu(r).gm * 100 >= v),
    numF('nm', L('Biên lợi nhuận ròng ≥ (%)', 'Net margin ≥ (%)'), (r, v) => fu(r).nm * 100 >= v),
    numF('de', L('Nợ vay / vốn chủ ≤ (lần)', 'Debt / equity ≤ (×)'), (r, v) => fu(r).de <= v),
    numF('debtEbitda', L('Nợ vay / EBITDA ≤ (lần)', 'Debt / EBITDA ≤ (×)'), (r, v) => fu(r).debtEbitda <= v),
    numF('cur', L('Thanh toán hiện tại ≥ (lần)', 'Current ratio ≥ (×)'), (r, v) => fu(r).cur >= v),
    numF('cfo', L('Dòng tiền KD / doanh thu ≥ (%)', 'Operating cash flow / revenue ≥ (%)'), (r, v) => fu(r).cfo * 100 >= v),
    numF('dy', L('Tỷ suất cổ tức ≥ (%)', 'Dividend yield ≥ (%)'), (r, v) => fu(r).dy * 100 >= v),
    { k: 'watch', t: L('Chỉ danh mục theo dõi', 'Watchlist only'), type: 'check', test: (r) => S.watch.includes(r.code) },
  ];

  const bullPat = (r, volOnly) => pats(r).filter((p) => p.bias === 'bull' && (!volOnly || p.status === 'forming' || p.volOk));
  const TF = [
    { k: 'q', t: L('Mã', 'Symbol'), type: 'text', ph: L('VD: FPT', 'e.g. FPT'), test: (r, v) => r.code.includes(v.toUpperCase()) },
    { k: 'state', t: L('Xu hướng', 'Trend'), type: 'select', opts: () => [['', L('Tất cả', 'All')], ...['UP', 'BASE', 'TOP', 'DOWN'].map((k) => [k, STATE[k].t])], test: (r, v) => r.state === v },
    { k: 'action', t: L('Hành động', 'Action'), type: 'select', opts: () => [['', L('Tất cả', 'All')], ...ACTIONS.map((a) => [a, actText(a)])], test: (r, v) => r.action === v },
    numF('dd', L('Cách đỉnh 52 tuần ≤ (%)', 'Below 52-week high ≤ (%)'), (r, v) => r.dd * 100 <= v),
    numF('rsiMin', 'RSI(14) ≥', (r, v) => ind(r).rsi >= v),
    numF('rsiMax', 'RSI(14) ≤', (r, v) => ind(r).rsi <= v),
    { k: 'macd', t: 'MACD', type: 'select', opts: () => [['', L('Bất kỳ', 'Any')], ['pos', 'Histogram > 0'], ['up', L('Cắt lên (5 phiên)', 'Bullish cross (5 days)')], ['down', L('Cắt xuống (5 phiên)', 'Bearish cross (5 days)')]], test: (r, v) => (v === 'pos' ? ind(r).macdHist > 0 : ind(r).macdCross === v) },
    { k: 'ma', t: L('MA ngày', 'Daily MA'), type: 'select', opts: () => [['', L('Bất kỳ', 'Any')], ['above200', L('Giá trên MA200', 'Price above MA200')], ['golden', L('Cắt vàng MA50/200 (20 phiên)', 'Golden cross (20 days)')], ['death', L('Cắt tử MA50/200 (20 phiên)', 'Death cross (20 days)')]], test: (r, v) => (v === 'above200' ? r.px > ind(r).ma200 : ind(r).golden === v) },
    numF('volx', L('KL 5 phiên / TB 50 ≥ (lần)', '5-day / 50-day volume ≥ (×)'), (r, v) => ind(r).volx5 >= v),
    { k: 'pattern', t: L('Mẫu hình', 'Pattern'), type: 'select', opts: () => [['', L('Tất cả', 'All')], ['ANY_BULL', L('Có mẫu hình tăng', 'Any bullish pattern')], ['BASE', L('Bứt phá nền giá', 'Base breakout')], ['VCP_SETUP', L('Nền thu hẹp: đang hình thành', 'VCP forming')], ['VCP_BREAK', L('Nền thu hẹp: bứt phá', 'VCP breakout')], ['DOUBLE', L('Hai đáy', 'Double bottom')], ['FLAG', L('Cờ', 'Flag')], ['BREAKDOWN', L('Gãy nền (cảnh báo)', 'Breakdown (warning)')]],
      test: (r, v, all) => (v === 'ANY_BULL' ? bullPat(r, all.patVol).length > 0 : pats(r).some((p) => p.type === v && (!all.patVol || p.status === 'forming' || p.volOk))) },
    { k: 'patVol', t: L('Mẫu hình phải có KL xác nhận', 'Pattern needs volume confirmation'), type: 'check', test: () => true },
    numF('val', L('GTGD TB 20 phiên ≥ (tỷ)', '20-day avg value ≥ (VND bn)'), (r, v) => r.avgVal >= v, { def: 5 }),
    { k: 'watch', t: L('Chỉ danh mục theo dõi', 'Watchlist only'), type: 'check', test: (r) => S.watch.includes(r.code) },
  ];

  // Phương án lọc dựng sẵn: bật/tắt được nhiều phương án cùng lúc
  const FUND_PRESETS = {
    quality: { label: L('Chất lượng, ít nợ', 'Quality, low debt'), d: L('ROE ≥ 15%, nợ vay/vốn chủ ≤ 1, lợi nhuận tăng ≥ 10%, vốn hóa ≥ 1.000 tỷ', 'ROE ≥ 15%, debt/equity ≤ 1, profit growth ≥ 10%, market cap ≥ VND 1,000 bn'), v: { roe: 15, de: 1, npg: 10, mcap: 1000 } },
    value: { label: L('Giá hợp lý', 'Fair value'), d: L('P/E ≤ 15, P/B ≤ 2,5, ROE ≥ 12%', 'P/E ≤ 15, P/B ≤ 2.5, ROE ≥ 12%'), v: { pe: 15, pb: 2.5, roe: 12 } },
    growth: { label: L('Tăng trưởng', 'Growth'), d: L('doanh thu tăng ≥ 15%, lợi nhuận tăng ≥ 20%, ROE ≥ 12%', 'revenue growth ≥ 15%, profit growth ≥ 20%, ROE ≥ 12%'), v: { revg: 15, npg: 20, roe: 12 } },
    dividend: { label: L('Cổ tức', 'Dividend'), d: L('tỷ suất cổ tức ≥ 5%, nợ vay/vốn chủ ≤ 1,5', 'dividend yield ≥ 5%, debt/equity ≤ 1.5'), v: { dy: 5, de: 1.5 } },
  };
  const TECH_PRESETS = {
    nearhigh: { label: L('Xu hướng tăng, sát đỉnh', 'Uptrend near high'), d: L('xu hướng tăng, cách đỉnh ≤ 10%', 'uptrend, ≤ 10% below high'), v: { state: 'UP', dd: 10 } },
    pullback: { label: L('Điều chỉnh trong xu hướng tăng', 'Pullback in uptrend'), d: L('xu hướng tăng, RSI ≤ 50, cách đỉnh ≤ 20%', 'uptrend, RSI ≤ 50, ≤ 20% below high'), v: { state: 'UP', rsiMax: 50, dd: 20 } },
    base: { label: L('Bứt phá nền giá', 'Base breakout'), d: L('có mẫu bứt phá nền giá', 'has a base breakout'), v: { pattern: 'BASE' } },
    vcp: { label: L('Nền thu hẹp đang hình thành', 'VCP forming'), d: L('nền thu hẹp đang hình thành', 'VCP forming'), v: { pattern: 'VCP_SETUP' } },
    breakdown: { label: L('Cảnh báo gãy nền', 'Breakdown warning'), d: L('có mẫu gãy nền', 'has a breakdown'), v: { pattern: 'BREAKDOWN' } },
  };
  const PRESETS = { fund: FUND_PRESETS, tech: TECH_PRESETS };

  // Phải thỏa mọi phương án đã chọn; riêng các phương án mẫu hình chỉ cần khớp một trong số đó
  function presetMatch(kind, r, vals) {
    const keys = [...S.presets[kind]];
    if (!keys.length) return true;
    const defs = PRESETS[kind], cfg = KIND[kind].cfg;
    const ok = (key) => Object.entries(defs[key].v).every(([k, v]) => cfg.find((f) => f.k === k).test(r, v, vals));
    const patKeys = keys.filter((k) => defs[k].v.pattern);
    return keys.filter((k) => !defs[k].v.pattern).every(ok) && (!patKeys.length || patKeys.some(ok));
  }

  function syncPresets(kind) {
    document.querySelectorAll(`button[data-preset][data-kind="${kind}"]`).forEach((b) => {
      if (b.dataset.preset === 'clear') return;
      const on = S.presets[kind].has(b.dataset.preset);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  // Ô lọc hiện sẵn trên thanh; các ô còn lại gập trong "Bộ lọc nâng cao"
  const MAIN = { fund: ['q', 'sector', 'val', 'mcap', 'pe', 'roe'], tech: ['q', 'state', 'action', 'pattern', 'dd', 'val'] };
  const SHORT = { val: L('GTGD ≥ tỷ', 'Value ≥ bn'), mcap: L('Vốn hóa ≥ tỷ', 'Mkt cap ≥ bn'), roe: 'ROE ≥ %', dd: L('Cách đỉnh ≤ %', 'Off high ≤ %'), patVol: L('Mẫu hình có KL xác nhận', 'Volume-confirmed patterns') };
  const NOTE = {
    fund: L('Ngân hàng, chứng khoán, bảo hiểm không có một số chỉ số (nợ vay, biên gộp) nên bị loại khi lọc theo chỉ số đó.', 'Banks, brokers and insurers lack some metrics (debt, gross margin) and drop out when you filter on them.'),
    tech: L('Rê chuột vào mẫu hình trong bảng để xem mức bằng chứng từ kiểm chứng.', 'Hover a pattern in the table to see how much the backtest supports it.'),
  };
  const fieldHtml = (f, main) => {
    const label = main && SHORT[f.k] ? SHORT[f.k] : f.t;
    if (f.type === 'select') return `<label class="f">${label}<select data-f="${f.k}">${f.opts().map((o) => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('')}</select></label>`;
    if (f.type === 'check') return `<label class="f chk"><input type="checkbox" data-f="${f.k}"> ${label}</label>`;
    return `<label class="f">${label}<input type="${f.type === 'text' ? 'search' : 'number'}" data-f="${f.k}" step="any" ${f.ph ? `placeholder="${f.ph}"` : ''} ${f.def != null ? `value="${f.def}"` : ''}></label>`;
  };
  function renderFilterBox(box, cfg, kind) {
    const main = MAIN[kind].map((k) => cfg.find((f) => f.k === k));
    const adv = cfg.filter((f) => !MAIN[kind].includes(f.k));
    box.innerHTML = `<div class="fbar">${main.map((f) => fieldHtml(f, true)).join('')}</div>
      <div class="fadv" hidden>${adv.map((f) => fieldHtml(f, false)).join('')}<div class="fnote">${NOTE[kind]}</div></div>`;
  }

  // Cập nhật nút "nâng cao" và nhãn các điều kiện đang áp dụng nhưng bị gập
  function updateAdv(kind) {
    const K = KIND[kind], box = $(K.box), presets = $(K.presets);
    const adv = box.querySelector('.fadv');
    if (!adv || !presets) return;
    const vals = readF(box, K.cfg);
    const active = K.cfg.filter((f) => !MAIN[kind].includes(f.k) && vals[f.k] != null);
    const open = !adv.hidden;
    const btn = presets.querySelector('.advbtn');
    btn.textContent = `${L('Bộ lọc nâng cao', 'More filters')}${active.length ? ` (${active.length})` : ''} ${open ? '▴' : '▾'}`;
    btn.setAttribute('aria-expanded', String(open));
    presets.querySelectorAll('.fchip').forEach((c) => c.remove());
    if (open) return;
    for (const f of active) {
      let text = f.t;
      if (f.type === 'select') text += ': ' + box.querySelector(`[data-f="${f.k}"]`).selectedOptions[0].textContent;
      else if (f.type !== 'check') text += ' ' + vals[f.k];
      btn.insertAdjacentHTML('afterend', `<button class="fchip" data-clearf="${f.k}" data-kind="${kind}" title="${L('Bỏ điều kiện này', 'Remove this condition')}">${esc(text)} ×</button>`);
    }
  }
  function readF(box, cfg) {
    const v = {};
    for (const f of cfg) {
      const el = box.querySelector(`[data-f="${f.k}"]`);
      if (!el) { v[f.k] = null; continue; }
      if (f.type === 'check') v[f.k] = el.checked ? true : null;
      else if (f.type === 'select' || f.type === 'text') v[f.k] = el.value === '' ? null : el.value;
      else v[f.k] = el.value === '' ? null : Number(el.value);
    }
    return v;
  }
  function setF(box, cfg, vals) {
    for (const f of cfg) {
      const el = box.querySelector(`[data-f="${f.k}"]`);
      if (!el) continue;
      const x = vals[f.k];
      if (f.type === 'check') el.checked = !!x;
      else el.value = x != null ? x : f.def != null ? f.def : '';
    }
  }
  function renderPresets(el, presets, kind) {
    el.innerHTML = `<button class="advbtn" data-adv="${kind}">${L('Bộ lọc nâng cao', 'More filters')} ▾</button>` +
      Object.entries(presets).map(([k, p]) => `<button data-preset="${k}" data-kind="${kind}" aria-pressed="false" title="${esc(p.d)}">${p.label}</button>`).join('') +
      `<button data-preset="clear" data-kind="${kind}">${L('Xóa lọc', 'Clear')}</button>`;
  }

  /* ---------- Cột bảng ---------- */
  const mcapBn = (r) => (fu(r).mcap ? fu(r).mcap / 1e9 : null);
  const COLS_FUND = [
    { k: 'code', t: L('Mã', 'Symbol'), l: 1, v: (r) => r.code, h: (r) => `${star(r.code)} ${esc(r.code)}<small>${esc(r.floor)}</small>`, c: 'code l' },
    { k: 'sector', t: L('Ngành', 'Sector'), l: 1, v: (r) => secName(r.sector || ''), h: (r) => esc(r.sector ? secName(r.sector) : '–'), c: 'l' },
    { k: 'mcap', t: L('Vốn hóa (tỷ)', 'Mkt cap (bn)'), v: mcapBn, h: (r) => num(mcapBn(r), 0) },
    { k: 'pe', t: 'P/E', v: (r) => fu(r).pe, h: (r) => num(fu(r).pe, 1) },
    { k: 'pb', t: 'P/B', v: (r) => fu(r).pb, h: (r) => num(fu(r).pb, 2) },
    { k: 'roe', t: 'ROE', v: (r) => fu(r).roe, h: (r) => pct(fu(r).roe, 1) },
    { k: 'npg', t: L('LN ròng 4Q', 'Net profit 4Q'), v: (r) => fu(r).npg, h: (r) => `<span class="${cls(fu(r).npg)}">${spct(fu(r).npg, 0)}</span>` },
    { k: 'revg', t: L('Doanh thu 4Q', 'Revenue 4Q'), v: (r) => fu(r).revg, h: (r) => `<span class="${cls(fu(r).revg)}">${spct(fu(r).revg, 0)}</span>` },
    { k: 'gm', t: L('Biên gộp', 'Gross mgn'), v: (r) => fu(r).gm, h: (r) => pct(fu(r).gm, 0) },
    { k: 'nm', t: L('Biên ròng', 'Net mgn'), v: (r) => fu(r).nm, h: (r) => pct(fu(r).nm, 0) },
    { k: 'de', t: L('Nợ/Vốn chủ', 'Debt/Equity'), v: (r) => fu(r).de, h: (r) => num(fu(r).de, 2) },
    { k: 'debtEbitda', t: L('Nợ/EBITDA', 'Debt/EBITDA'), v: (r) => fu(r).debtEbitda, h: (r) => num(fu(r).debtEbitda, 1) },
    { k: 'dy', t: L('Cổ tức', 'Div. yield'), v: (r) => fu(r).dy, h: (r) => pct(fu(r).dy, 1) },
    { k: 'avgVal', t: L('GTGD (tỷ)', 'Value (bn)'), v: (r) => r.avgVal, h: (r) => num(r.avgVal, 1) },
    { k: 'state', t: L('Xu hướng', 'Trend'), l: 1, v: (r) => ['UP', 'BASE', 'TOP', 'DOWN'].indexOf(r.state), h: (r) => badgeState(r.state), c: 'l' },
  ];
  const macdText = (r) => { const i = ind(r); if (i.macdHist == null) return '–'; const cr = i.macdCross === 'up' ? L(' ↑cắt', ' ↑cross') : i.macdCross === 'down' ? L(' ↓cắt', ' ↓cross') : ''; return `<span class="${cls(i.macdHist)}">${i.macdHist > 0 ? '+' : '−'}</span>${cr}`; };
  const maText = (r) => { const i = ind(r); const a = i.ma200 != null ? (r.px > i.ma200 ? '>MA200' : '<MA200') : '–'; const g = i.golden === 'golden' ? L(' · cắt vàng', ' · golden') : i.golden === 'death' ? L(' · cắt tử', ' · death') : ''; return a + g; };
  const COLS_TECH = [
    { k: 'code', t: L('Mã', 'Symbol'), l: 1, v: (r) => r.code, h: (r) => `${star(r.code)} ${esc(r.code)}<small>${esc(r.floor)}</small>`, c: 'code l' },
    { k: 'px', t: L('Giá (nghìn đ)', "Price ('000 VND)"), v: (r) => r.px, h: (r) => num(r.px, 2) },
    { k: 'state', t: L('Xu hướng', 'Trend'), l: 1, v: (r) => ['UP', 'BASE', 'TOP', 'DOWN'].indexOf(r.state), h: (r) => badgeState(r.state), c: 'l' },
    { k: 'action', t: L('Hành động', 'Action'), l: 1, v: (r) => ACTIONS.indexOf(r.action), h: (r) => badgeAction(r.action), c: 'l' },
    { k: 'dd', t: L('Cách đỉnh 52T', 'Off 52W high'), v: (r) => r.dd, h: (r) => pct(r.dd, 0) },
    { k: 'rsi', t: 'RSI', v: (r) => ind(r).rsi, h: (r) => num(ind(r).rsi, 0) },
    { k: 'macd', t: 'MACD', v: (r) => ind(r).macdHist, h: macdText },
    { k: 'ma', t: L('MA ngày', 'Daily MA'), l: 1, v: (r) => (ind(r).ma200 != null ? r.px / ind(r).ma200 : null), h: maText, c: 'l' },
    { k: 'volx', t: L('KL 5p/TB50', 'Vol 5/50'), v: (r) => ind(r).volx5, h: (r) => (ind(r).volx5 != null ? '×' + num(ind(r).volx5, 2) : '–') },
    { k: 'avgVal', t: L('GTGD (tỷ)', 'Value (bn)'), v: (r) => r.avgVal, h: (r) => num(r.avgVal, 1) },
    { k: 'pat', t: L('Mẫu hình', 'Patterns'), l: 1, v: (r) => pats(r).length, h: (r) => (pats(r).length ? pats(r).map(patBadge).join('') : '<span class="mut">–</span>'), c: 'l wrap' },
    { k: 'sig', t: L('Tín hiệu xu hướng', 'Trend signals'), l: 1, v: (r) => r.signals.length, h: (r) => r.signals.map((s) => esc(CK.label(s.label))).join('; ') || '<span class="mut">–</span>', c: 'l wrap' },
  ];

  /* ---------- Bảng ---------- */
  const KIND = {
    fund: { cols: COLS_FUND, cfg: FF, box: '#ff-box', count: '#ff-count', wrap: '#ff-table', presets: '#ff-presets' },
    tech: { cols: COLS_TECH, cfg: TF, box: '#tf-box', count: '#tf-count', wrap: '#tf-table', presets: '#tf-presets' },
  };

  function filteredRows(kind) {
    const K = KIND[kind];
    const vals = readF($(K.box), K.cfg);
    let rows = S.rows.filter((r) => K.cfg.every((f) => vals[f.k] == null || f.test(r, vals[f.k], vals)) && presetMatch(kind, r, vals));
    if (kind === 'tech' && S.combo) rows = rows.filter((r) => S.combo.has(r.code));
    if (kind === 'tech' && S.quick) rows = rows.filter(QUICK[S.quick].test);
    const col = K.cols.find((c) => c.k === S.sort[kind].key) || K.cols[0];
    const dir = S.sort[kind].dir;
    rows.sort((a, b) => {
      const x = col.v(a), y = col.v(b);
      if (x == null || x !== x) return (y == null || y !== y) ? 0 : 1;
      if (y == null || y !== y) return -1;
      if (typeof x === 'string') return x.localeCompare(y, 'vi') * dir;
      return (x - y) * dir;
    });
    return rows;
  }

  function renderTable(kind) {
    const K = KIND[kind];
    const wrap = $(K.wrap);
    updateAdv(kind);
    syncPresets(kind);
    if (!S.rows.length) {
      $(K.count).textContent = '';
      wrap.innerHTML = L('<div class="empty"><b>Chưa có dữ liệu.</b><br>Chọn phạm vi rồi bấm "Quét thị trường". Lần đầu quét VN30 mất khoảng 10 giây; toàn sàn HOSE vài phút.</div>', '<div class="empty"><b>No data yet.</b><br>Pick a universe and press "Scan market". A first VN30 scan takes about 10 seconds; all of HOSE a few minutes.</div>');
      return;
    }
    const rows = filteredRows(kind);
    const lim = S.limit[kind];
    const picked = [...S.presets[kind]].map((k) => PRESETS[kind][k]);
    const patText = picked.filter((p) => p.v.pattern).map((p) => p.d).join(L(' hoặc ', ' or '));
    const chosen = [...picked.filter((p) => !p.v.pattern).map((p) => p.d), ...(patText ? [patText] : [])];
    $(K.count).textContent = L(`Hiển thị ${Math.min(rows.length, lim)}/${rows.length} mã khớp bộ lọc (trong ${S.rows.length} mã đã quét). `, `Showing ${Math.min(rows.length, lim)}/${rows.length} matches (of ${S.rows.length} scanned). `) +
      (chosen.length ? `${L('Đang chọn:', 'Selected:')} ${chosen.join(' + ')}.` : L('Bấm tiêu đề cột để sắp xếp, bấm dòng để xem chi tiết.', 'Click a column header to sort, a row for details.'));
    const sk = S.sort[kind];
    const head = K.cols.map((c) => `<th class="${c.l ? 'l' : ''}" data-sort="${c.k}" data-kind="${kind}">${c.t}${sk.key === c.k ? (sk.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('');
    const body = rows.slice(0, lim).map((r) => `<tr data-code="${esc(r.code)}">${K.cols.map((c) => `<td class="${c.c || ''}">${c.h(r)}</td>`).join('')}</tr>`).join('');
    wrap.innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` +
      (rows.length > lim ? `<div class="count"><button data-more="${kind}">${L('Hiện thêm 250 mã', 'Show 250 more')}</button></div>` : '');
  }

  function renderCombo() {
    const chip = $('#combo-chip');
    chip.hidden = !S.combo;
    if (S.combo) chip.innerHTML = `${L(`Đang lọc trong ${S.combo.size} mã từ bộ lọc cơ bản`, `Limited to ${S.combo.size} stocks from the fundamental screen`)} <button id="btnComboClear">${L('Bỏ', 'Clear')}</button>`;
  }

  /* ---------- Cảnh báo ---------- */
  function renderAlerts() {
    const el = $('#tab-alerts');
    if (!S.rows.length) { el.innerHTML = L('<div class="panel empty"><b>Chưa có dữ liệu.</b><br>Hãy quét thị trường trước.</div>', '<div class="panel empty"><b>No data yet.</b><br>Scan the market first.</div>'); return; }
    const w = (c) => (S.watch.includes(c) ? 0 : 1);
    const chg = [...S.changes].sort((a, b) => w(a.code) - w(b.code));
    const recentPat = (r) => pats(r).filter((p) => p.status !== 'forming');
    const sigRows = S.rows.filter((r) => r.signals.some((s) => (r.lastDate - s.date) / 86400 <= 7) || recentPat(r).length)
      .sort((a, b) => w(a.code) - w(b.code) || b.score - a.score);
    const sigLines = sigRows.map((r) => `<tr data-code="${esc(r.code)}"><td class="l code">${S.watch.includes(r.code) ? '★ ' : ''}${esc(r.code)}</td><td class="l">${badgeAction(r.action)}</td><td class="l wrap">${[...r.signals.filter((s) => (r.lastDate - s.date) / 86400 <= 7).map((s) => esc(CK.label(s.label))), ...recentPat(r).map(patBadge)].join('; ')}</td></tr>`).join('');
    const chgLines = chg.map((c) => `<tr data-code="${esc(c.code)}"><td class="l code">${S.watch.includes(c.code) ? '★ ' : ''}${esc(c.code)}</td><td class="l">${STATE[c.from.state].t} → <b>${STATE[c.to.state].t}</b></td><td class="l">${esc(actText(c.from.action))} → ${badgeAction(c.to.action)}</td></tr>`).join('');
    el.innerHTML = `<div class="twocol">
      <div class="panel sect"><h3>${L('Đổi trạng thái so với phiên trước', 'Changes since the previous session')} (${chg.length})</h3>
        ${chg.length ? `<div class="tablewrap"><table><thead><tr><th class="l">${L('Mã', 'Symbol')}</th><th class="l">${L('Xu hướng', 'Trend')}</th><th class="l">${L('Hành động', 'Action')}</th></tr></thead><tbody>${chgLines}</tbody></table></div>`
        : `<div class="empty">${Object.values(S.snap).some((s) => s.base) ? L('Không có mã nào đổi trạng thái.', 'No stock changed state.') : L('Đây là lần quét đầu tiên. Quét lại ở phiên sau để thấy thay đổi.', 'This is the first scan. Scan again after the next session to see changes.')}</div>`}
      </div>
      <div class="panel sect"><h3>${L('Tín hiệu và mẫu hình mới', 'New signals and patterns')} (${sigRows.length})</h3>
        ${sigRows.length ? `<div class="tablewrap"><table><thead><tr><th class="l">${L('Mã', 'Symbol')}</th><th class="l">${L('Hành động', 'Action')}</th><th class="l">${L('Tín hiệu', 'Signal')}</th></tr></thead><tbody>${sigLines}</tbody></table></div>` : `<div class="empty">${L('Chưa có tín hiệu mới.', 'No new signals.')}</div>`}
      </div></div>`;
    const badge = $('#alertBadge');
    const n = S.watch.length ? chg.filter((c) => S.watch.includes(c.code)).length : chg.length;
    badge.hidden = !n; badge.textContent = n;
  }

  /* ---------- Chi tiết ---------- */
  function themeColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = (v) => cs.getPropertyValue(v).trim();
    return { bg: g('--panel'), text: g('--text'), muted: g('--muted'), line: g('--line'), up: g('--up'), down: g('--down'), accent: g('--accent'), warn: g('--warn') };
  }

  async function showDetail(code) {
    S.detail = code;
    switchTab('detail');
    const el = $('#tab-detail');
    el.innerHTML = `<div class="panel empty">${L('Đang tải', 'Loading')} ${esc(code)}...</div>`;
    let bars;
    try { bars = CK.toBars(await CK.fetchCandles(code)); } catch (e) { bars = null; }
    if (!bars) { el.innerHTML = `<div class="panel empty">${L('Không tải được dữ liệu của', 'Could not load data for')} <b>${esc(code)}</b>.</div>`; return; }
    const res = CK.analyze(bars, { idxRoc: S.idxRoc });
    const isIndex = code === 'VNINDEX';
    if (isIndex && res.state) { res.rs = null; res.signals = res.signals.filter((s) => s.type !== 'STOP'); }
    const hist = CK.history(bars);
    if (!S.listing) { try { S.listing = await CK.fetchListing(); } catch (e) { S.listing = []; } }
    const info = S.listing.find((x) => x.code === code);
    const row = S.rows.find((r) => r.code === code);
    let f = row && row.fund;
    if (!f && !isIndex) { try { f = (await CK.fetchRatios([code]))[code]; } catch (e) { f = {}; } }
    f = f || {};
    if (S.detail !== code) return;

    const pl = res.patterns || [];
    const patBox = `<div class="panel box"><h3>${L('Chỉ báo và mẫu hình', 'Indicators and patterns')}</h3><div class="kv">
        <span>RSI(14)</span><span>${num(res.ind && res.ind.rsi, 0)}</span>
        <span>MACD histogram</span><span class="${cls(res.ind && res.ind.macdHist)}">${res.ind && res.ind.macdHist != null ? (res.ind.macdHist > 0 ? L('dương', 'positive') : L('âm', 'negative')) : '–'}${res.ind && res.ind.macdCross ? (res.ind.macdCross === 'up' ? L(', vừa cắt lên', ', just crossed up') : L(', vừa cắt xuống', ', just crossed down')) : ''}</span>
        <span>${L('MA50 / MA200 ngày', 'Daily MA50 / MA200')}</span><span>${num(res.ind && res.ind.ma50, 2)} / ${num(res.ind && res.ind.ma200, 2)}</span>
        <span>${L('KL 5 phiên / TB 50', 'Volume 5d / 50d')}</span><span>${res.ind && res.ind.volx5 != null ? '×' + num(res.ind.volx5, 2) : '–'}</span></div>
        ${pl.length ? `<ul class="why">${pl.map((p) => `<li><b>${esc(CK.label(p.label))}</b>${p.age ? L(' (tuần trước)', ' (last week)') : ''}: ${esc(CK.patInfo(p.info))}. ${p.status === 'forming' ? '' : p.volOk ? L('Có xác nhận khối lượng. ', 'Volume confirmed. ') : L('Khối lượng thấp. ', 'Low volume. ')}<span class="mut">${esc(EVID[p.type] || '')}</span></li>`).join('')}</ul>` : `<div class="note">${L('Hiện chưa có mẫu hình nào được nhận diện.', 'No pattern detected at the moment.')}</div>`}</div>`;

    const side = !res.state ? `<div class="panel box"><h3>${L('Không đủ dữ liệu', 'Not enough data')}</h3><p>${L('Mã này có dưới 1 năm dữ liệu giao dịch hoặc đã ngừng giao dịch, nên chưa phân loại xu hướng dài hạn.', 'Less than a year of data, or trading has stopped, so no long-term trend is assigned.')}</p></div>` : `
      <div class="panel box"><h3>${L('Nhận định', 'Assessment')}</h3>
        <div>${badgeState(res.state)} ${badgeAction(res.action)}</div>
        <div class="kv" style="margin-top:10px"><span>${L('Điểm mô tả xu hướng', 'Descriptive trend score')}</span><span>${res.score}/100</span><span>${L('Giá hiện tại', 'Last price')}</span><span>${num(res.px, 2)}</span>
        <span>${L('MA10 tuần / MA40 tuần', '10-week / 40-week MA')}</span><span>${num(res.ma10, 2)} / ${num(res.ma40, 2)}</span>
        <span>${L('Cắt lỗ động gợi ý', 'Suggested trailing stop')}</span><span>${res.stop != null ? num(res.stop, 2) + ' (' + spct(res.stop / res.px - 1) + ')' : '–'}</span>
        <span>${L('Đỉnh / đáy 52 tuần', '52-week high / low')}</span><span>${num(res.high52, 2)} / ${num(res.low52, 2)}</span></div>
        <ul class="why">${whyList(res).map((t) => `<li>${t}</li>`).join('')}</ul>
      </div>${patBox}
      <div class="panel box"><h3>${L('Sức mạnh &amp; thanh khoản', 'Strength &amp; liquidity')}</h3><div class="kv">
        <span>${L('Tăng 12 tháng', '12-month change')}</span><span class="${cls(res.roc)}">${spct(res.roc, 0)}</span>
        <span>${L('So với VN-Index', 'vs VN-Index')}</span><span class="${cls(res.rs)}">${spct(res.rs, 0)}</span>
        <span>${L('ADX tuần', 'Weekly ADX')}</span><span>${num(res.adx, 0)}</span>
        <span>${L('Dốc MA40T (10 tuần)', '40W MA slope (10 weeks)')}</span><span class="${cls(res.slope)}">${spct(res.slope)}</span>
        <span>${L('GTGD TB 20 phiên', '20-day avg value')}</span><span>${num(res.avgVal, 1)}${bn}</span></div></div>`;

    const tst = hist.test;
    const test = tst.years >= 1 ? `<div class="panel box"><h3>${L('Kiểm chứng nhanh', 'Quick backtest')} (${num(tst.years, 1)} ${L('năm', 'years')})</h3><div class="kv">
        <span>${L('Quy tắc theo xu hướng', 'Trend rule')}</span><span class="${cls(tst.strat)}">${spct(tst.strat, 0)}</span>
        <span>${L('Mua và giữ', 'Buy and hold')}</span><span class="${cls(tst.hold)}">${spct(tst.hold, 0)}</span>
        <span>${L('Sụt giảm tối đa (quy tắc)', 'Max drawdown (rule)')}</span><span>${pct(tst.stratDD, 0)}</span>
        <span>${L('Sụt giảm tối đa (giữ)', 'Max drawdown (hold)')}</span><span>${pct(tst.holdDD, 0)}</span>
        <span>${L('Số lệnh đã đóng / thắng', 'Closed trades / winners')}</span><span>${tst.trades} / ${tst.wins}</span></div>
        <div class="note">${L('Quy tắc: mua khi nến tuần đóng trên MA40T và MA40T dốc lên, bán khi đóng dưới MA40T; đã trừ phí ước tính 0,35% mỗi vòng. Chỉ mang tính minh họa trên một mã, không đảm bảo tương lai.', 'Rule: buy when a weekly close is above a rising 40W MA, sell on a close below it; 0.35% estimated cost per round trip. Illustrative for one stock only; no guarantee.')}</div></div>` : '';

    const fund = `<div class="panel box"><h3>${L('Cơ bản (tham khảo)', 'Fundamentals (reference)')}</h3><div class="kv">
        <span>${L('Ngành', 'Sector')}</span><span>${esc(row && row.sector ? secName(row.sector) : '–')}</span>
        <span>${L('Vốn hóa', 'Market cap')}</span><span>${f.mcap ? num(f.mcap / 1e9, 0) + bn : '–'}</span>
        <span>P/E · P/B</span><span>${num(f.pe, 1)} · ${num(f.pb, 2)}</span>
        <span>ROE · ROA</span><span>${pct(f.roe, 1)} · ${pct(f.roa, 1)}</span>
        <span>${L('LN ròng 4Q · Doanh thu 4Q', 'Net profit 4Q · Revenue 4Q')}</span><span>${spct(f.npg, 0)} · ${spct(f.revg, 0)}</span>
        <span>${L('Biên gộp · Biên ròng', 'Gross · Net margin')}</span><span>${pct(f.gm, 0)} · ${pct(f.nm, 0)}</span>
        <span>${L('Nợ vay/Vốn chủ · Nợ vay/EBITDA', 'Debt/Equity · Debt/EBITDA')}</span><span>${num(f.de, 2)} · ${num(f.debtEbitda, 1)}</span>
        <span>${L('Tỷ suất cổ tức · EPS 4Q (đ)', 'Dividend yield · EPS 4Q (VND)')}</span><span>${pct(f.dy, 1)} · ${num(f.eps, 0)}</span>
        <span>Beta</span><span>${num(f.beta, 2)}</span></div></div>`;

    el.innerHTML = `<div class="detail">
      <div class="panel chartbox">
        <div class="charthead"><div><h2>${esc(code)} ${isIndex ? '' : star(code)}</h2>
          <div class="nm">${isIndex ? L('Chỉ số thị trường sàn HOSE', 'HOSE market index') : `${esc(info ? L(info.name, info.nameEn || info.name) : '')} ${info ? '· ' + esc(info.floor) : ''}`}</div></div>
          <div class="seg"><button data-tf="W" class="${S.tf === 'W' ? 'on' : ''}">${L('Tuần', 'Weekly')}</button><button data-tf="D" class="${S.tf === 'D' ? 'on' : ''}">${L('Ngày', 'Daily')}</button></div></div>
        <div id="chart"></div>
        <div class="note">${L('Đường xanh/tím: MA10 tuần (ngày: MA50). Đường cam: MA40 tuần (ngày: MA200). Mũi tên xanh/đỏ: giá đóng cửa tuần cắt lên/xuống MA40T. Trục giá theo thang logarit. Đường đứt: mức cắt lỗ động.', 'Blue/purple line: 10-week MA (daily: MA50). Orange line: 40-week MA (daily: MA200). Green/red arrows: weekly close crossing above/below the 40W MA. Log price scale. Dashed line: trailing stop.')}</div>
      </div>
      <div class="side">${side}${test}${isIndex ? '' : fund}</div></div>`;
    if (isIndex) {
      // Chỉ số không có hành động mua/bán, thanh khoản theo giá hay mức cắt lỗ
      el.querySelectorAll('.side .box').forEach((b) => { if (b.querySelector('h3').textContent.startsWith(L('Sức mạnh', 'Strength'))) b.remove(); });
      const act = el.querySelector('.side .box .b + .b'); if (act) act.remove();
      el.querySelectorAll('.side .kv span').forEach((s) => { if (s.textContent === L('Cắt lỗ động gợi ý', 'Suggested trailing stop')) { s.nextElementSibling.remove(); s.remove(); } });
      res.stop = null;
    }
    S.last = [bars, res, hist];
    drawChart(bars, res, hist);
  }

  function whyList(r) {
    const out = [];
    out.push(`${r.px > r.ma40 ? L('Giá đang <b>trên</b> MA40 tuần', 'Price is <b>above</b> the 40-week MA by') : L('Giá đang <b>dưới</b> MA40 tuần', 'Price is <b>below</b> the 40-week MA by')} ${spct(r.distMa40)}.`);
    out.push(r.slope > 0.01 ? L(`MA40 tuần dốc lên ${spct(r.slope)} trong 10 tuần.`, `40-week MA rose ${spct(r.slope)} over 10 weeks.`) : r.slope < -0.01 ? L(`MA40 tuần dốc xuống ${spct(r.slope)} trong 10 tuần.`, `40-week MA fell ${spct(r.slope)} over 10 weeks.`) : L('MA40 tuần gần như đi ngang.', '40-week MA is roughly flat.'));
    if (r.rs != null) out.push(r.rs > 0 ? L(`Mạnh hơn VN-Index ${spct(r.rs, 0)} trong 12 tháng.`, `Beat VN-Index by ${spct(r.rs, 0)} over 12 months.`) : L(`Yếu hơn VN-Index ${spct(Math.abs(r.rs), 0)} trong 12 tháng.`, `Lagged VN-Index by ${spct(Math.abs(r.rs), 0)} over 12 months.`));
    out.push(`${L('Cách đỉnh 52 tuần', 'Below 52-week high by')} ${pct(r.dd, 0)}; ${L('ADX tuần', 'weekly ADX')} ${num(r.adx, 0)} (${r.adx >= 25 ? L('xu hướng mạnh', 'strong trend') : r.adx >= 20 ? L('xu hướng vừa', 'moderate trend') : L('xu hướng yếu / đi ngang', 'weak / sideways')}).`);
    for (const s of r.signals) out.push(`${L('Tín hiệu', 'Signal')}: <b>${esc(CK.label(s.label))}</b> (${dstr(s.date)}).`);
    return out;
  }

  function drawChart(bars, res, hist) {
    const box = $('#chart');
    if (!box) return;
    if (S.chart) { try { S.chart.remove(); } catch (e) { /* đã huỷ */ } S.chart = null; }
    if (!window.LightweightCharts) { box.innerHTML = `<div class="empty">${L('Không tải được thư viện biểu đồ (cần Internet).', 'Chart library failed to load (Internet required).')}</div>`; return; }
    const c = themeColors();
    const chart = LightweightCharts.createChart(box, {
      autoSize: true,
      layout: { background: { type: 'solid', color: c.bg }, textColor: c.muted, fontSize: 13 },
      grid: { vertLines: { color: c.line }, horzLines: { color: c.line } },
      rightPriceScale: { borderColor: c.line, mode: 1, scaleMargins: { top: 0.06, bottom: 0.24 } }, timeScale: { borderColor: c.line },
      crosshair: { mode: 0 },
    });
    S.chart = chart;
    const candle = chart.addCandlestickSeries({ upColor: c.up, downColor: c.down, borderUpColor: c.up, borderDownColor: c.down, wickUpColor: c.up, wickDownColor: c.down });
    const weekly = S.tf === 'W';
    const series = weekly ? hist.weekly : bars;
    candle.setData(series.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })));
    const line = (arr, src, color) => {
      const s = chart.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
      s.setData(src.map((b, i) => ({ time: b.time, value: arr[i] })).filter((d) => d.value != null));
    };
    if (weekly) { line(hist.ma10, series, c.accent); line(hist.ma40, series, c.warn); }
    else { line(hist.ma50d, series, c.accent); line(hist.ma200d, series, c.warn); }
    const vol = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(series.map((b, i) => ({ time: b.time, value: b.volume, color: (i > 0 && b.close >= series[i - 1].close ? c.up : c.down) + '66' })));
    if (weekly) {
      candle.setMarkers(hist.events.map((e) => e.type === 'up'
        ? { time: e.time, position: 'belowBar', color: c.up, shape: 'arrowUp' }
        : { time: e.time, position: 'aboveBar', color: c.down, shape: 'arrowDown' }));
    }
    if (res.stop != null) candle.createPriceLine({ price: res.stop, color: c.down, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: L('Cắt lỗ động', 'Trailing stop') });
    chart.timeScale().fitContent();
  }

  /* ---------- Điều hướng & sự kiện ---------- */
  const TABS = ['fund', 'tech', 'alerts', 'detail', 'guide'];
  function switchTab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    TABS.forEach((t) => { $('#tab-' + t).hidden = t !== name; });
    if (name === 'alerts') renderAlerts();
  }

  function toggleStar(code) {
    const i = S.watch.indexOf(code);
    if (i >= 0) S.watch.splice(i, 1); else S.watch.push(code);
    store.set('ck_watch', S.watch);
    renderTable('fund'); renderTable('tech');
    if (!$('#tab-alerts').hidden) renderAlerts();
    document.querySelectorAll(`#tab-detail [data-star="${code}"]`).forEach((s) => { s.classList.toggle('on', i < 0); s.textContent = i < 0 ? '★' : '☆'; });
  }

  function applyPreset(kind, key) {
    const K = KIND[kind];
    if (key === 'clear') {
      S.presets[kind].clear();
      setF($(K.box), K.cfg, {});
      if (kind === 'tech') { S.quick = null; renderQuick(); }
    } else if (!S.presets[kind].delete(key)) {
      S.presets[kind].add(key);
    }
    S.limit[kind] = 250;
    renderTable(kind);
  }

  function renderAll() {
    renderFilterOptions();
    renderSummary(); renderTable('fund'); renderTable('tech'); renderAlerts(); renderCombo();
  }
  // Cập nhật danh sách ngành mà không mất giá trị đang chọn
  function renderFilterOptions() {
    const sel = document.querySelector('#ff-box [data-f="sector"]');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = FF[1].opts().map((o) => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('');
    sel.value = S.sectors.includes(cur) ? cur : '';
  }

  document.addEventListener('click', (e) => {
    const t = e.target;
    const st = t.closest('[data-star]');
    if (st) { e.stopPropagation(); toggleStar(st.dataset.star); return; }
    const th = t.closest('th[data-sort]');
    if (th) {
      const kind = th.dataset.kind, k = th.dataset.sort, cur = S.sort[kind];
      const col = KIND[kind].cols.find((c) => c.k === k);
      S.sort[kind] = cur.key === k ? { key: k, dir: -cur.dir } : { key: k, dir: col.l ? 1 : -1 };
      renderTable(kind); return;
    }
    const tr = t.closest('tr[data-code]');
    if (tr) { showDetail(tr.dataset.code); return; }
    const tab = t.closest('#tabs button');
    if (tab) { switchTab(tab.dataset.tab); return; }
    const advBtn = t.closest('[data-adv]');
    if (advBtn) {
      const kind = advBtn.dataset.adv, adv = $(KIND[kind].box).querySelector('.fadv');
      adv.hidden = !adv.hidden; updateAdv(kind); return;
    }
    const chipF = t.closest('[data-clearf]');
    if (chipF) {
      const kind = chipF.dataset.kind, el = $(KIND[kind].box).querySelector(`[data-f="${chipF.dataset.clearf}"]`);
      if (el.type === 'checkbox') el.checked = false; else el.value = '';
      S.limit[kind] = 250; renderTable(kind); return;
    }
    const pre = t.closest('[data-preset]');
    if (pre) { applyPreset(pre.dataset.kind, pre.dataset.preset); return; }
    const tf = t.closest('[data-tf]');
    if (tf) { S.tf = tf.dataset.tf; if (S.detail) showDetail(S.detail); return; }
    const more = t.closest('[data-more]');
    if (more) { S.limit[more.dataset.more] += 250; renderTable(more.dataset.more); return; }
    const langBtn = t.closest('[data-lang]');
    if (langBtn) { if (langBtn.dataset.lang !== CK.lang) { saveUi(); CK.setLang(langBtn.dataset.lang); } return; }
    const themeBtn = t.closest('[data-theme-set]');
    if (themeBtn) { CK.setTheme(themeBtn.dataset.themeSet); if (S.chart && S.last) drawChart(...S.last); return; }
    if (t.id === 'btnToTech') {
      if (!S.rows.length) return;
      const rows = filteredRows('fund');
      S.combo = new Set(rows.map((r) => r.code));
      S.quick = null; renderQuick();
      renderCombo(); renderTable('tech'); switchTab('tech'); return;
    }
    if (t.id === 'btnComboClear') { S.combo = null; renderCombo(); renderTable('tech'); return; }
    if (t.id === 'btnQuickClear') { applyPreset('tech', 'clear'); return; }
    const card = t.closest('[data-card]');
    if (card) openCard(card.dataset.card);
  });
  document.addEventListener('keydown', (e) => {
    const card = e.target.closest && e.target.closest('[data-card]');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openCard(card.dataset.card); }
  });
  $('#btnScan').addEventListener('click', () => scan(false));
  $('#btnForce').addEventListener('click', () => scan(true));
  $('#universe').addEventListener('change', () => { store.set('ck_universe', $('#universe').value); });

  /* ---------- Giữ nguyên màn hình khi đổi ngôn ngữ (trang tải lại) ---------- */
  function saveUi() {
    const fields = {};
    for (const kind of ['fund', 'tech']) {
      fields[kind] = {};
      $(KIND[kind].box).querySelectorAll('[data-f]').forEach((el) => { fields[kind][el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; });
    }
    const tabBtn = document.querySelector('#tabs button.on');
    const ui = {
      fields, tab: tabBtn ? tabBtn.dataset.tab : 'fund', detail: S.detail, tf: S.tf, quick: S.quick, sort: S.sort,
      combo: S.combo ? [...S.combo] : null, presets: { fund: [...S.presets.fund], tech: [...S.presets.tech] },
      adv: { fund: !$('#ff-box .fadv').hidden, tech: !$('#tf-box .fadv').hidden },
    };
    try { sessionStorage.setItem('ck_ui', JSON.stringify(ui)); } catch (e) { /* bỏ qua */ }
  }
  function restoreUi() {
    let ui = null;
    try { ui = JSON.parse(sessionStorage.getItem('ck_ui')); sessionStorage.removeItem('ck_ui'); } catch (e) { /* bỏ qua */ }
    if (!ui) return;
    for (const kind of ['fund', 'tech']) {
      $(KIND[kind].box).querySelectorAll('[data-f]').forEach((el) => {
        const v = ui.fields[kind][el.dataset.f];
        if (el.type === 'checkbox') el.checked = !!v; else if (v != null) el.value = v;
      });
      S.presets[kind] = new Set(ui.presets[kind]);
      $(KIND[kind].box).querySelector('.fadv').hidden = !ui.adv[kind];
    }
    Object.assign(S, { tf: ui.tf, quick: ui.quick, sort: ui.sort, combo: ui.combo ? new Set(ui.combo) : null });
    renderTable('fund'); renderTable('tech'); renderCombo(); renderQuick();
    if (ui.tab === 'detail' && ui.detail) showDetail(ui.detail); else switchTab(ui.tab);
  }

  /* ---------- Khởi động ---------- */
  (async function init() {
    CK.applyStatic();
    renderFilterBox($('#ff-box'), FF, 'fund'); renderFilterBox($('#tf-box'), TF, 'tech');
    renderPresets($('#ff-presets'), FUND_PRESETS, 'fund'); renderPresets($('#tf-presets'), TECH_PRESETS, 'tech');
    for (const kind of ['fund', 'tech']) {
      $(KIND[kind].box).addEventListener('input', () => { S.limit[kind] = 250; renderTable(kind); });
    }
    $('#universe').value = store.get('ck_universe', 'vn30');
    renderTable('fund'); renderTable('tech');
    const saved = await CK.idbGet('results2');
    if (saved && saved.rows && saved.rows.length && saved.rows[0].ind) {
      S.rows = saved.rows; S.index = saved.index; S.idxRoc = saved.idxRoc; S.scannedAt = saved.ts;
      S.changes = saved.changes || []; S.universe = saved.universe;
      S.rows.forEach((r) => { r.action = fixOld(r.action); });
      if (S.index) S.index.action = fixOld(S.index.action);
      S.changes.forEach((c) => { c.from.action = fixOld(c.from.action); c.to.action = fixOld(c.to.action); });
      Object.values(S.snap).forEach((v) => { if (v.cur) v.cur.action = fixOld(v.cur.action); if (v.base) v.base.action = fixOld(v.base.action); });
      if ($('#universe').querySelector(`option[value="${saved.universe}"]`)) $('#universe').value = saved.universe;
      try { await CK.fetchSectors(); } catch (e) { /* tên ngành giữ tiếng Việt */ }
      computeSectorStats();
      renderAll();
    } else {
      renderAlerts();
    }
    restoreUi();
  })();
})();
