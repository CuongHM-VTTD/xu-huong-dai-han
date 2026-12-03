/* Ngôn ngữ (Việt / Anh) và nền (sáng / tối). Tải trước các file khác. */
(function () {
  const CK = (window.CK = window.CK || {});
  const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ } };

  CK.lang = read('ck_lang') === 'en' ? 'en' : 'vi';
  CK.L = (vi, en) => (CK.lang === 'en' ? en : vi);
  CK.locale = CK.lang === 'en' ? 'en-US' : 'vi-VN';
  document.documentElement.lang = CK.lang;

  // Nhãn tín hiệu, mẫu hình được lưu bằng tiếng Việt trong dữ liệu; dịch khi hiển thị
  const LABELS = {
    'Vượt MA40 tuần': 'Crossed above 40-week MA',
    'Thủng MA40 tuần': 'Broke below 40-week MA',
    'Bứt phá đỉnh 52 tuần kèm khối lượng': '52-week high breakout on volume',
    'Điều chỉnh về MA10 tuần trong xu hướng tăng': 'Pullback to 10-week MA in uptrend',
    'Thủng mức cắt lỗ động': 'Broke trailing stop',
    'Bứt phá nền giá': 'Base breakout',
    'Nền thu hẹp: bứt phá': 'VCP breakout',
    'Nền thu hẹp: đang hình thành': 'VCP forming',
    'Hai đáy: vượt đỉnh giữa': 'Double bottom breakout',
    'Cờ sau nhịp tăng mạnh: bứt phá': 'Flag breakout',
    'Gãy nền (cảnh báo)': 'Breakdown (warning)',
  };
  CK.label = (s) => (CK.lang === 'en' && LABELS[s]) || s;

  const INFO = [
    [/^nền (\d+) tuần, biên độ (\S+)$/, '$1-week base, $2 range'],
    [/^biên độ (.+?), mốc bứt phá (\S+)$/, 'ranges $1, breakout level $2'],
    [/^biên độ (.+)$/, 'ranges $1'],
    [/^đáy (.+?), đỉnh giữa (\S+)$/, 'lows $1, neckline $2'],
    [/^nhịp tăng (\S+), cờ (\d+) tuần$/, '$1 pole, $2-week flag'],
    [/^thủng đáy 12 tuần (\S+), tuần (\S+)$/, 'broke 12-week low $1, week $2'],
  ];
  CK.patInfo = (s) => {
    if (CK.lang !== 'en') return s;
    for (const [re, to] of INFO) if (re.test(s)) return s.replace(re, to);
    return s;
  };

  /* Chữ tĩnh trong HTML: phần tử có data-en được thay khi chọn tiếng Anh */
  CK.applyStatic = () => {
    const en = CK.lang === 'en';
    if (en) {
      document.querySelectorAll('[data-en]').forEach((el) => { el.innerHTML = el.dataset.en; });
      document.querySelectorAll('[data-en-title]').forEach((el) => { el.title = el.dataset.enTitle; });
    }
    document.querySelectorAll('[data-doc]').forEach((el) => { el.hidden = el.dataset.doc !== CK.lang; });
    document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === CK.lang));
    syncTheme();
  };

  /* Nền sáng / tối (giá trị ban đầu được đặt bằng đoạn script trong <head>) */
  const syncTheme = () => {
    const th = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.classList.toggle('on', b.dataset.themeSet === th));
  };
  CK.setTheme = (th) => { document.documentElement.dataset.theme = th; save('ck_theme', th); syncTheme(); };
  CK.setLang = (lang) => { save('ck_lang', lang); location.reload(); };
})();
