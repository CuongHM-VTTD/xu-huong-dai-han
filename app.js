/* Giao diện và điều phối. */
(function () {
  const CK = window.CK;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } },
  };

  const S = {
    rows: [], index: null, idxRoc: null, scannedAt: null, universe: 'vn30',
    watch: store.get('ck_watch', []), snap: store.get('ck_snap', {}), changes: [],
    sort: { key: 'dd', dir: 1 }, limit: 250, chart: null, tf: 'W', detail: null, listing: null,
  };

  const STATE = {
    UP: { t: 'Xu hướng tăng', c: 'b-up' }, BASE: { t: 'Tích lũy / đảo chiều', c: 'b-info' },
    TOP: { t: 'Suy yếu', c: 'b-warn' }, DOWN: { t: 'Xu hướng giảm', c: 'b-down' },
  };
  const ACTION = {
    'MUA': 'b-up', 'MUA THĂM DÒ': 'b-up', 'NẮM GIỮ': 'b-info', 'THEO DÕI': 'b-gray', 'GIẢM': 'b-warn', 'CHƯA MUA': 'b-down',
  };
  const ACTIONS = ['MUA', 'MUA THĂM DÒ', 'NẮM GIỮ', 'THEO DÕI', 'GIẢM', 'CHƯA MUA'];
  const fixOld = (a) => (a === 'TRÁNH' ? 'CHƯA MUA' : a); // tương thích kết quả lưu từ bản cũ

  /* ---------- Định dạng ---------- */
  const pct = (x, d = 1) => (x == null || isNaN(x) ? '–' : (x * 100).toFixed(d) + '%');
  const spct = (x, d = 1) => (x == null || isNaN(x) ? '–' : (x > 0 ? '+' : '') + (x * 100).toFixed(d) + '%');
  const cls = (x) => (x == null || isNaN(x) ? 'mut' : x > 0 ? 'pos' : x < 0 ? 'neg' : 'mut');
  const num = (x, d = 1) => (x == null || isNaN(x) ? '–' : Number(x).toLocaleString('vi-VN', { maximumFractionDigits: d, minimumFractionDigits: d }));
  const dstr = (t) => { const d = new Date(t * 1000); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
  const badgeState = (s) => `<span class="b ${STATE[s].c}">${STATE[s].t}</span>`;
  const badgeAction = (a) => `<span class="b ${ACTION[a]}">${a}</span>`;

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

  async function scan(force) {
    const b1 = $('#btnScan'), b2 = $('#btnForce');
    b1.disabled = b2.disabled = true;
    try {
      S.universe = $('#universe').value;
      setProgress(0, 1, 'Đang lấy danh sách mã...');
      const uni = await getUniverse();
      if (!uni.length) { alert('Danh sách mã trống. Hãy thêm mã vào danh mục theo dõi (dấu ★) hoặc chọn phạm vi khác.'); return; }

      const idxRaw = await CK.fetchCandles('VNINDEX', { force });
      const idxBars = CK.toBars(idxRaw);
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
        if (done % 5 === 0 || done === uni.length) setProgress(done, uni.length, `Đang phân tích ${done}/${uni.length} mã...`);
      });

      setProgress(uni.length, uni.length, 'Đang lấy chỉ số cơ bản (P/E, ROE)...');
      const fund = await CK.fetchRatios(rows.map((r) => r.code), { force });
      for (const r of rows) r.fund = fund[r.code] || {};

      S.rows = rows; S.scannedAt = Date.now();
      computeChanges();
      store.set('ck_snap', S.snap);
      CK.idbSet('results', { ts: S.scannedAt, universe: S.universe, rows, index: S.index, idxRoc: S.idxRoc, changes: S.changes });
      renderAll();
      setProgress(1, 1, `Xong: ${rows.length} mã hợp lệ` + (skipped ? `, bỏ qua ${skipped} mã thiếu dữ liệu/ngừng giao dịch` : '') + (fail ? `, ${fail} mã lỗi mạng` : ''));
      setTimeout(() => { $('#progress').hidden = true; }, 5000);
    } catch (e) {
      setProgress(0, 1, 'Lỗi: ' + (e && e.message ? e.message : e) + '. Kiểm tra kết nối Internet rồi thử lại.');
    } finally {
      b1.disabled = b2.disabled = false;
    }
  }

  /* So sánh với lần quét ở phiên giao dịch trước để tạo cảnh báo. */
  function computeChanges() {
    const changes = [];
    for (const r of S.rows) {
      const cur = { state: r.state, action: r.action, date: r.lastDate };
      const prev = S.snap[r.code];
      let base = null;
      if (prev) base = prev.cur.date === r.lastDate ? prev.base : prev.cur;
      S.snap[r.code] = { cur, base };
      if (base && (base.state !== cur.state || base.action !== cur.action)) {
        changes.push({ code: r.code, from: base, to: cur });
      }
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
      ? `<div class="v">${badgeState(ix.state)}</div><div class="s">VN-Index ${num(ix.px, 0)} · ${spct(ix.distMa40)} so với MA40T · điểm ${ix.score}</div>`
      : '<div class="v">–</div>';
    el.innerHTML = `
      <div class="card"><div class="k">Bối cảnh thị trường</div>${regime}</div>
      <div class="card"><div class="k">Độ rộng: giá trên MA40 tuần</div><div class="v">${pct(above / n, 0)}</div><div class="s">${above}/${n} mã · ${pct(up / n, 0)} đang trong xu hướng tăng</div></div>
      <div class="card"><div class="k">Mã có tín hiệu mua</div><div class="v pos">${buy}</div><div class="s">MUA và MUA THĂM DÒ</div></div>
      <div class="card"><div class="k">Mã GIẢM / chưa mua</div><div class="v neg">${reduce}</div><div class="s">GIẢM và CHƯA MUA</div></div>
      <div class="card"><div class="k">Cập nhật</div><div class="v" style="font-size:16px">${new Date(S.scannedAt).toLocaleString('vi-VN')}</div><div class="s">Phiên dữ liệu mới nhất ${dstr(Math.max(...S.rows.map((r) => r.lastDate)))}</div></div>`;
  }

  /* ---------- Bảng bộ lọc ---------- */
  const COLS = [
    { k: 'code', t: 'Mã', l: 1, v: (r) => r.code, h: (r) => `<span class="star ${S.watch.includes(r.code) ? 'on' : ''}" data-star="${r.code}" title="Thêm/bớt danh mục theo dõi">${S.watch.includes(r.code) ? '★' : '☆'}</span> ${esc(r.code)}<small>${esc(r.floor)}</small>`, c: 'code l' },
    { k: 'px', t: 'Giá (nghìn đ)', v: (r) => r.px, h: (r) => num(r.px, 2) },
    { k: 'state', t: 'Xu hướng', l: 1, v: (r) => ['UP', 'BASE', 'TOP', 'DOWN'].indexOf(r.state), h: (r) => badgeState(r.state), c: 'l' },
    { k: 'score', t: 'Điểm (mô tả)', v: (r) => r.score, h: (r) => `<span class="scorebar"><i style="width:${r.score}%"></i></span>${r.score}` },
    { k: 'action', t: 'Hành động', l: 1, v: (r) => ACTIONS.indexOf(r.action), h: (r) => badgeAction(r.action), c: 'l' },
    { k: 'distMa40', t: 'So MA40T', v: (r) => r.distMa40, h: (r) => `<span class="${cls(r.distMa40)}">${spct(r.distMa40)}</span>` },
    { k: 'slope', t: 'Dốc MA40T', v: (r) => r.slope, h: (r) => `<span class="${cls(r.slope)}">${spct(r.slope)}</span>` },
    { k: 'roc', t: '12 tháng', v: (r) => r.roc, h: (r) => `<span class="${cls(r.roc)}">${spct(r.roc, 0)}</span>` },
    { k: 'rs', t: 'RS vs VNI', v: (r) => r.rs, h: (r) => `<span class="${cls(r.rs)}">${spct(r.rs, 0)}</span>` },
    { k: 'dd', t: 'Cách đỉnh 52T', v: (r) => r.dd, h: (r) => pct(r.dd, 0) },
    { k: 'adx', t: 'ADX', v: (r) => r.adx, h: (r) => num(r.adx, 0) },
    { k: 'avgVal', t: 'GTGD (tỷ)', v: (r) => r.avgVal, h: (r) => num(r.avgVal, 1) },
    { k: 'pe', t: 'P/E', v: (r) => (r.fund || {}).pe, h: (r) => num((r.fund || {}).pe, 1) },
    { k: 'roe', t: 'ROE', v: (r) => (r.fund || {}).roe, h: (r) => pct((r.fund || {}).roe, 0) },
    { k: 'sig', t: 'Tín hiệu', l: 1, v: (r) => r.signals.length, h: (r) => r.signals.map((s) => esc(s.label)).join('; ') || '<span class="mut">–</span>', c: 'l' },
  ];

  function readFilters() {
    const n = (id) => { const v = $(id).value; return v === '' ? null : Number(v); };
    return {
      q: $('#f-q').value.trim().toUpperCase(), state: $('#f-state').value, action: $('#f-action').value,
      score: n('#f-score') || 0, val: n('#f-val') || 0, roe: n('#f-roe'), pe: n('#f-pe'), dd: n('#f-dd'),
      rs: $('#f-rs').checked, watch: $('#f-watch').checked,
    };
  }

  function filteredRows() {
    const f = readFilters();
    const rows = S.rows.filter((r) => {
      const fu = r.fund || {};
      if (f.q && !r.code.includes(f.q)) return false;
      if (f.state && r.state !== f.state) return false;
      if (f.action && r.action !== f.action) return false;
      if (r.score < f.score) return false;
      if (r.avgVal < f.val) return false;
      if (f.rs && !(r.rs > 0)) return false;
      if (f.dd != null && !(r.dd * 100 <= f.dd)) return false;
      if (f.watch && !S.watch.includes(r.code)) return false;
      if (f.roe != null && !(fu.roe * 100 >= f.roe)) return false;
      if (f.pe != null && !(fu.pe > 0 && fu.pe <= f.pe)) return false;
      return true;
    });
    const col = COLS.find((c) => c.k === S.sort.key) || COLS[3];
    const dir = S.sort.dir;
    rows.sort((a, b) => {
      const x = col.v(a), y = col.v(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === 'string') return x.localeCompare(y) * dir;
      return (x - y) * dir;
    });
    return rows;
  }

  function renderTable() {
    const tbl = $('#tbl');
    if (!S.rows.length) {
      tbl.innerHTML = '';
      $('#count').innerHTML = '';
      tbl.parentElement.innerHTML = '<div class="empty"><b>Chưa có dữ liệu.</b><br>Chọn phạm vi rồi bấm "Quét thị trường". Lần đầu quét VN30 mất khoảng 10 giây; toàn sàn HOSE vài phút.</div><table id="tbl"></table>';
      return;
    }
    const rows = filteredRows();
    $('#count').textContent = `Hiển thị ${Math.min(rows.length, S.limit)}/${rows.length} mã khớp bộ lọc (trong ${S.rows.length} mã đã quét). Bấm tiêu đề cột để sắp xếp, bấm dòng để xem chi tiết.`;
    const head = COLS.map((c) => `<th class="${c.l ? 'l' : ''}" data-sort="${c.k}">${c.t}${S.sort.key === c.k ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('');
    const body = rows.slice(0, S.limit).map((r) =>
      `<tr data-code="${esc(r.code)}">${COLS.map((c) => `<td class="${c.c || ''}">${c.h(r)}</td>`).join('')}</tr>`).join('');
    const wrap = $('#tbl').parentElement;
    wrap.innerHTML = `<table id="tbl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` +
      (rows.length > S.limit ? `<div class="count"><button id="btnMore">Hiện thêm 250 mã</button></div>` : '');
  }

  /* ---------- Cảnh báo ---------- */
  function renderAlerts() {
    const el = $('#tab-alerts');
    if (!S.rows.length) { el.innerHTML = '<div class="panel empty"><b>Chưa có dữ liệu.</b><br>Hãy quét thị trường trước.</div>'; return; }
    const w = (c) => (S.watch.includes(c) ? 0 : 1);
    const chg = [...S.changes].sort((a, b) => w(a.code) - w(b.code));
    const sigRows = S.rows.filter((r) => r.signals.some((s) => (r.lastDate - s.date) / 86400 <= 7))
      .sort((a, b) => w(a.code) - w(b.code) || b.score - a.score);
    const sigLines = sigRows.map((r) => `<tr data-code="${esc(r.code)}"><td class="l code">${S.watch.includes(r.code) ? '★ ' : ''}${esc(r.code)}</td><td class="l">${badgeAction(r.action)}</td><td class="l">${r.signals.map((s) => esc(s.label)).join('; ')}</td><td>${r.score}</td></tr>`).join('');
    const chgLines = chg.map((c) => `<tr data-code="${esc(c.code)}"><td class="l code">${S.watch.includes(c.code) ? '★ ' : ''}${esc(c.code)}</td><td class="l">${STATE[c.from.state].t} → <b>${STATE[c.to.state].t}</b></td><td class="l">${c.from.action} → ${badgeAction(c.to.action)}</td></tr>`).join('');
    el.innerHTML = `<div class="twocol">
      <div class="panel sect"><h3>Đổi trạng thái so với phiên trước (${chg.length})</h3>
        ${chg.length ? `<div class="tablewrap"><table><thead><tr><th class="l">Mã</th><th class="l">Xu hướng</th><th class="l">Hành động</th></tr></thead><tbody>${chgLines}</tbody></table></div>`
        : `<div class="empty">${Object.values(S.snap).some((s) => s.base) ? 'Không có mã nào đổi trạng thái.' : 'Đây là lần quét đầu tiên. Quét lại ở phiên sau để thấy thay đổi.'}</div>`}
      </div>
      <div class="panel sect"><h3>Tín hiệu mới trong 7 ngày (${sigRows.length})</h3>
        ${sigRows.length ? `<div class="tablewrap"><table><thead><tr><th class="l">Mã</th><th class="l">Hành động</th><th class="l">Tín hiệu</th><th>Điểm</th></tr></thead><tbody>${sigLines}</tbody></table></div>` : '<div class="empty">Chưa có tín hiệu mới.</div>'}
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
    el.innerHTML = `<div class="panel empty">Đang tải ${esc(code)}...</div>`;
    let bars;
    try { bars = CK.toBars(await CK.fetchCandles(code)); } catch (e) { bars = null; }
    if (!bars) { el.innerHTML = `<div class="panel empty">Không tải được dữ liệu của <b>${esc(code)}</b>.</div>`; return; }
    const res = CK.analyze(bars, { idxRoc: S.idxRoc });
    const hist = CK.history(bars);
    if (!S.listing) { try { S.listing = await CK.fetchListing(); } catch (e) { S.listing = []; } }
    const info = S.listing.find((x) => x.code === code);
    const row = S.rows.find((r) => r.code === code);
    let fu = row && row.fund;
    if (!fu) { try { fu = (await CK.fetchRatios([code]))[code]; } catch (e) { fu = {}; } }
    fu = fu || {};
    if (S.detail !== code) return;

    const side = !res.state ? `<div class="panel box"><h3>Không đủ dữ liệu</h3><p>Mã này có dưới 1 năm dữ liệu giao dịch hoặc đã ngừng giao dịch, nên chưa phân loại xu hướng dài hạn.</p></div>` : `
      <div class="panel box"><h3>Nhận định</h3>
        <div>${badgeState(res.state)} ${badgeAction(res.action)}</div>
        <div class="kv" style="margin-top:10px"><span>Điểm mô tả xu hướng</span><span>${res.score}/100</span><span>Giá hiện tại</span><span>${num(res.px, 2)}</span>
        <span>MA10 tuần / MA40 tuần</span><span>${num(res.ma10, 2)} / ${num(res.ma40, 2)}</span>
        <span>Cắt lỗ động gợi ý</span><span>${res.stop != null ? num(res.stop, 2) + ' (' + spct(res.stop / res.px - 1) + ')' : '–'}</span>
        <span>Đỉnh / đáy 52 tuần</span><span>${num(res.high52, 2)} / ${num(res.low52, 2)}</span></div>
        <ul class="why">${whyList(res).map((t) => `<li>${t}</li>`).join('')}</ul>
      </div>
      <div class="panel box"><h3>Sức mạnh &amp; thanh khoản</h3><div class="kv">
        <span>Tăng 12 tháng</span><span class="${cls(res.roc)}">${spct(res.roc, 0)}</span>
        <span>So với VN-Index</span><span class="${cls(res.rs)}">${spct(res.rs, 0)}</span>
        <span>ADX tuần</span><span>${num(res.adx, 0)}</span>
        <span>Dốc MA40T (10 tuần)</span><span class="${cls(res.slope)}">${spct(res.slope)}</span>
        <span>GTGD TB 20 phiên</span><span>${num(res.avgVal, 1)} tỷ</span>
        <span>KL 5 phiên / TB 50</span><span>${res.volRatio != null ? 'x' + num(res.volRatio, 2) : '–'}</span></div></div>`;

    const tst = hist.test;
    const test = tst.years >= 1 ? `<div class="panel box"><h3>Kiểm chứng nhanh (${num(tst.years, 1)} năm)</h3><div class="kv">
        <span>Quy tắc theo xu hướng</span><span class="${cls(tst.strat)}">${spct(tst.strat, 0)}</span>
        <span>Mua và giữ</span><span class="${cls(tst.hold)}">${spct(tst.hold, 0)}</span>
        <span>Sụt giảm tối đa (quy tắc)</span><span>${pct(tst.stratDD, 0)}</span>
        <span>Sụt giảm tối đa (giữ)</span><span>${pct(tst.holdDD, 0)}</span>
        <span>Số lệnh đã đóng / thắng</span><span>${tst.trades} / ${tst.wins}</span></div>
        <div class="note">Quy tắc: mua khi nến tuần đóng trên MA40T và MA40T dốc lên, bán khi đóng dưới MA40T; đã trừ phí ước tính 0,35% mỗi vòng. Chỉ mang tính minh họa trên một mã, không đảm bảo tương lai.</div></div>` : '';

    const fund = `<div class="panel box"><h3>Cơ bản (tham khảo)</h3><div class="kv">
        <span>P/E</span><span>${num(fu.pe, 1)}</span><span>P/B</span><span>${num(fu.pb, 2)}</span>
        <span>ROE</span><span>${pct(fu.roe, 1)}</span><span>Tăng trưởng LNST 4 quý</span><span class="${cls(fu.npg)}">${spct(fu.npg, 0)}</span>
        <span>EPS 4 quý (đ)</span><span>${num(fu.eps, 0)}</span><span>Tỷ suất cổ tức</span><span>${pct(fu.dy, 1)}</span>
        <span>Vốn hóa</span><span>${fu.mcap ? num(fu.mcap / 1e9, 0) + ' tỷ' : '–'}</span><span>Beta</span><span>${num(fu.beta, 2)}</span></div></div>`;

    el.innerHTML = `<div class="detail">
      <div class="panel chartbox">
        <div class="charthead"><div><h2>${esc(code)} <span class="star ${S.watch.includes(code) ? 'on' : ''}" data-star="${esc(code)}">${S.watch.includes(code) ? '★' : '☆'}</span></h2>
          <div class="nm">${esc(info ? info.name : '')} ${info ? '· ' + esc(info.floor) : ''}</div></div>
          <div class="seg"><button data-tf="W" class="${S.tf === 'W' ? 'on' : ''}">Tuần</button><button data-tf="D" class="${S.tf === 'D' ? 'on' : ''}">Ngày</button></div></div>
        <div id="chart"></div>
        <div class="note">Đường xanh dương: MA10 tuần (ngày: MA50). Đường cam: MA40 tuần (ngày: MA200). Mũi tên xanh/đỏ: giá đóng cửa tuần cắt lên/xuống MA40T. Trục giá theo thang logarit. Đường đứt: mức cắt lỗ động.</div>
      </div>
      <div class="side">${side}${test}${fund}</div></div>`;
    drawChart(bars, res, hist);
  }

  function whyList(r) {
    const out = [];
    out.push(r.px > r.ma40 ? `Giá đang <b>trên</b> MA40 tuần ${spct(r.distMa40)}.` : `Giá đang <b>dưới</b> MA40 tuần ${spct(r.distMa40)}.`);
    out.push(r.slope > 0.01 ? `MA40 tuần dốc lên ${spct(r.slope)} trong 10 tuần.` : r.slope < -0.01 ? `MA40 tuần dốc xuống ${spct(r.slope)} trong 10 tuần.` : 'MA40 tuần gần như đi ngang.');
    if (r.rs != null) out.push(r.rs > 0 ? `Mạnh hơn VN-Index ${spct(r.rs, 0)} trong 12 tháng.` : `Yếu hơn VN-Index ${spct(Math.abs(r.rs), 0)} trong 12 tháng.`);
    out.push(`Cách đỉnh 52 tuần ${pct(r.dd, 0)}; ADX tuần ${num(r.adx, 0)} (${r.adx >= 25 ? 'xu hướng mạnh' : r.adx >= 20 ? 'xu hướng vừa' : 'xu hướng yếu / đi ngang'}).`);
    for (const s of r.signals) out.push(`Tín hiệu: <b>${esc(s.label)}</b> (${dstr(s.date)}).`);
    return out;
  }

  function drawChart(bars, res, hist) {
    const box = $('#chart');
    if (!box) return;
    if (S.chart) { try { S.chart.remove(); } catch (e) { /* đã huỷ */ } S.chart = null; }
    if (!window.LightweightCharts) { box.innerHTML = '<div class="empty">Không tải được thư viện biểu đồ (cần Internet).</div>'; return; }
    const c = themeColors();
    const chart = LightweightCharts.createChart(box, {
      autoSize: true,
      layout: { background: { type: 'solid', color: c.bg }, textColor: c.muted },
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
    if (res.stop != null) candle.createPriceLine({ price: res.stop, color: c.down, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Cắt lỗ động' });
    chart.timeScale().fitContent();
  }

  /* ---------- Điều hướng & sự kiện ---------- */
  function switchTab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    ['screen', 'alerts', 'detail', 'guide'].forEach((t) => { $('#tab-' + t).hidden = t !== name; });
    if (name === 'alerts') renderAlerts();
  }

  function toggleStar(code) {
    const i = S.watch.indexOf(code);
    if (i >= 0) S.watch.splice(i, 1); else S.watch.push(code);
    store.set('ck_watch', S.watch);
    renderTable();
    if (!$('#tab-alerts').hidden) renderAlerts();
    document.querySelectorAll(`#tab-detail [data-star="${code}"]`).forEach((s) => { s.classList.toggle('on', i < 0); s.textContent = i < 0 ? '★' : '☆'; });
  }

  const PRESETS = {
    buy: { state: 'UP', dd: 15, val: 5, roe: 12 },
    early: { state: 'BASE', dd: 20, val: 5 },
    risk: { state: '', action: 'GIẢM', val: 5, watch: true },
    clear: {},
  };
  function applyPreset(p) {
    const d = PRESETS[p] || {};
    $('#f-q').value = ''; $('#f-state').value = d.state || ''; $('#f-action').value = d.action || '';
    $('#f-score').value = d.score || 0; $('#f-val').value = d.val != null ? d.val : 5;
    $('#f-roe').value = d.roe != null ? d.roe : ''; $('#f-pe').value = ''; $('#f-dd').value = d.dd != null ? d.dd : '';
    $('#f-rs').checked = !!d.rs; $('#f-watch').checked = !!d.watch;
    S.limit = 250; renderTable();
  }

  function renderAll() { renderSummary(); renderTable(); renderAlerts(); }

  document.addEventListener('click', (e) => {
    const t = e.target;
    const star = t.closest('[data-star]');
    if (star) { e.stopPropagation(); toggleStar(star.dataset.star); return; }
    const th = t.closest('th[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      S.sort = S.sort.key === k ? { key: k, dir: -S.sort.dir } : { key: k, dir: COLS.find((c) => c.k === k).l ? 1 : -1 };
      renderTable(); return;
    }
    const tr = t.closest('tr[data-code]');
    if (tr) { showDetail(tr.dataset.code); return; }
    const tab = t.closest('#tabs button');
    if (tab) { switchTab(tab.dataset.tab); return; }
    const pre = t.closest('[data-preset]');
    if (pre) { applyPreset(pre.dataset.preset); return; }
    const tf = t.closest('[data-tf]');
    if (tf) { S.tf = tf.dataset.tf; if (S.detail) showDetail(S.detail); return; }
    if (t.id === 'btnMore') { S.limit += 250; renderTable(); }
  });
  ['#f-q', '#f-state', '#f-action', '#f-score', '#f-val', '#f-roe', '#f-pe', '#f-dd', '#f-rs', '#f-watch'].forEach((id) => {
    $(id).addEventListener('input', () => { S.limit = 250; renderTable(); });
  });
  $('#btnScan').addEventListener('click', () => scan(false));
  $('#btnForce').addEventListener('click', () => scan(true));
  $('#universe').addEventListener('change', () => { store.set('ck_universe', $('#universe').value); });

  /* ---------- Khởi động: nạp kết quả quét gần nhất ---------- */
  (async function init() {
    $('#universe').value = store.get('ck_universe', 'vn30');
    renderTable();
    const saved = await CK.idbGet('results');
    if (saved && saved.rows && saved.rows.length) {
      S.rows = saved.rows; S.index = saved.index; S.idxRoc = saved.idxRoc; S.scannedAt = saved.ts;
      S.changes = saved.changes || []; S.universe = saved.universe;
      S.rows.forEach((r) => { r.action = fixOld(r.action); });
      if (S.index) S.index.action = fixOld(S.index.action);
      S.changes.forEach((c) => { c.from.action = fixOld(c.from.action); c.to.action = fixOld(c.to.action); });
      Object.values(S.snap).forEach((v) => { if (v.cur) v.cur.action = fixOld(v.cur.action); if (v.base) v.base.action = fixOld(v.base.action); });
      if ($('#universe').querySelector(`option[value="${saved.universe}"]`)) $('#universe').value = saved.universe;
      renderAll();
    } else {
      renderAlerts();
    }
  })();
})();
