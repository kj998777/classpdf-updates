// 화면 테마: 자동(기기 설정 따라) · 밝게 · 어둡게 — 설정 › 화면 테마. 첫 그림 전에 정해야 번쩍이지 않아서 head 에서 바로 (모듈 아님)
(function () {
  'use strict';
  const KEY = 'theme';
  const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
  const get = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; } };
  const resolve = (m) => (m === 'auto' ? (mq && mq.matches ? 'light' : 'dark') : m);
  let cur = null;
  // 강조색: localStorage 'accent' (#rrggbb). 밝게·어둡게에 맞춰 밝기를 고쳐서 글자가 잘 보이게
  const ACC = 'accent';
  const getAccent = () => { try { const v = localStorage.getItem(ACC); return /^#[0-9a-f]{6}$/i.test(v || '') ? v : null; } catch { return null; } };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function accentVars(h, theme) {
    let c = rgb(h);
    if (theme === 'light') { for (let i = 0; i < 20 && lum(c) > 0.2; i++) c = mix(c, [0, 0, 0], 0.08); } // 흰 바탕에서 보이게 진하게
    else { for (let i = 0; i < 20 && lum(c) < 0.3; i++) c = mix(c, [255, 255, 255], 0.08); } // 어두운 바탕에서 보이게 밝게
    const L = lum(c);
    const on = L > 0.4 ? hex(mix(c, [0, 0, 0], 0.82)) : '#FFFFFF';
    const c2 = theme === 'light' ? mix(c, [0, 0, 0], 0.12) : mix(c, [0, 0, 0], 0.1);
    return { '--accent': hex(c), '--accent-2': hex(c2), '--on-accent': on, '--accent-soft': hex(c) + (theme === 'light' ? '1F' : '29') };
  }
  function applyAccent(r) {
    const st = document.documentElement.style, h = getAccent();
    for (const k of ['--accent', '--accent-2', '--on-accent', '--accent-soft']) st.removeProperty(k);
    if (h) for (const [k, v] of Object.entries(accentVars(h, r))) st.setProperty(k, v);
  }
  function setAccent(h) {
    try { if (h && /^#[0-9a-f]{6}$/i.test(h)) localStorage.setItem(ACC, h); else localStorage.removeItem(ACC); } catch {}
    applyAccent(cur);
    try { window.dispatchEvent(new CustomEvent('themechange', { detail: cur })); } catch {}
  }
  // 꾸미기 테마 (12/07): html[data-skin] — styles.css 맨 아래. 기본('칠판')은 속성 없음
  const SKIN = 'skin', SKINS = ['cream', 'blossom', 'sage', 'lavender', 'sky', 'mocha', 'wongoji', 'blueprint', 'chalk', 'kraft', 'hanji', 'spring', 'summer', 'autumn', 'winter', 'rain', 'dawn', 'fire', 'inku', 'deco', 'marble', 'midnight', 'library', 'cafe', 'space', 'jeju', 'deepsea', 'hanok', 'camp', 'vinyl', 'pixel', 'neon', 'nordic']; // 가운데 다섯은 '문구 컬렉션', 뒤 여덟은 '계절 컬렉션'(삽화 배너) + 잉쿠
  const getSkin = () => { try { const v = localStorage.getItem(SKIN); return SKINS.includes(v) ? v : ''; } catch { return ''; } };
  function paintMeta() {
    const meta = document.querySelector('meta[name=theme-color]');
    if (!meta) return;
    let c = '';
    try { c = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim(); } catch {}
    meta.content = c || (cur === 'light' ? '#FFFFFF' : '#17191C');
  }
  // 홈 화면 앱 아이콘 (아이패드, 12/07): 꾸미기 테마 색 + 밝게·어둡게.
  //  화면 테마가 '자동'이면 밝게·어둡게 그림이 함께 든 묶음(AppIcon-<테마>) → 홈 화면 모드를 iOS 가 따라감.
  //  '밝게'·'어둡게'로 정해 두었으면 그 그림만 든 묶음(AppIcon-<테마>-light/-dark). 바꿀 때 iOS 가 알림을 한 번 띄워서, 설정을 바꾼 순간에만 부름
  // (12/08) 한 번에 하나씩: 테마를 빠르게 여러 번 바꾸면 요청이 겹쳐 서로 취소됐음 → 마지막 것만, 앞의 것이 끝난 뒤에.
  //  '밝게/어둡게 전용' 묶음이 실패하면 밝게·어둡게가 함께 든 묶음(AppIcon-<테마>)으로 한 번 더 — 이땐 홈 화면 모드를 iOS 가 따라감
  let iconWant = null, iconBusy = false;
  function syncIcon() {
    try {
      const P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ClassPDF;
      if (!P || !P.setAppIcon) return;
      const NOICON = ['wongoji', 'blueprint', 'chalk', 'kraft', 'hanji']; // 계절 컬렉션 8종은 12/08 부터 제 아이콘이 있음 (색 + 테마 무늬)
      const sk0 = getSkin(), sk = NOICON.includes(sk0) ? '' : sk0, m = get();
      const auto = sk ? 'AppIcon-' + sk : '';
      iconWant = { name: m === 'auto' ? auto : 'AppIcon-' + (sk || 'default') + '-' + m, alt: auto };
      if (iconBusy) return;
      iconBusy = true;
      const say = (t) => { try { if (window.__diagLog) window.__diagLog('[아이콘] ' + t); } catch {} };
      const put = (name) => P.setAppIcon({ name }).then((r) => r || { ok: false, error: '?' }).catch((e) => ({ ok: false, error: (e && e.message) || '오류' }));
      (async () => {
        try {
          while (iconWant) {
            await new Promise((r) => setTimeout(r, 700));
            const w = iconWant; iconWant = null;
            let r = await put(w.name);
            say(`${w.name || '기본'} → ${r.ok ? (r.same ? '이미 그 아이콘' : '바꿈') : '실패: ' + r.error}`);
            if (!r.ok && w.alt !== w.name && !iconWant) { r = await put(w.alt); say(`대신 ${w.alt || '기본'} → ${r.ok ? (r.same ? '이미 그 아이콘' : '바꿈') : '실패: ' + r.error}`); }
          }
        } finally { iconBusy = false; }
      })();
    } catch { iconBusy = false; }
  }
  // 켤 때 한 번: 고른 테마와 홈 아이콘이 다르면 맞춤 (업데이트로 새 아이콘이 생긴 테마 · 지난번에 바꾸다 실패한 경우). 같으면 네이티브가 아무것도 안 함
  setTimeout(() => { try { syncIcon(); } catch {} }, 2500);
  function applySkin() { const v = getSkin(); if (v) document.documentElement.dataset.skin = v; else delete document.documentElement.dataset.skin; }
  function setSkin(v) {
    try { if (SKINS.includes(v)) localStorage.setItem(SKIN, v); else localStorage.removeItem(SKIN); } catch {}
    try { localStorage.removeItem(ACC); } catch {} // 테마마다 어울리는 강조색이 있어서, 직접 고른 색은 비움 (다시 고르면 됨)
    applySkin(); applyAccent(cur); paintMeta();
    syncIcon();
    try { window.dispatchEvent(new CustomEvent('themechange', { detail: cur })); } catch {}
  }
  applySkin();
  function apply() {
    const r = resolve(get());
    if (r === cur) return;
    cur = r;
    document.documentElement.dataset.theme = r;
    applyAccent(r);
    paintMeta();
    try { window.dispatchEvent(new CustomEvent('themechange', { detail: r })); } catch {}
  }
  function set(m) {
    try { if (m === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, m); } catch {}
    apply();
    syncIcon();
  }
  if (mq) { if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply); }
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(); if (e.key === ACC) applyAccent(cur); if (e.key === SKIN) { applySkin(); paintMeta(); try { window.dispatchEvent(new CustomEvent('themechange', { detail: cur })); } catch {} } }); // 다른 창에서 바꿔도
  apply();
  // 글자 크기 (설정 › 화면): 창·설정 창·도구 설정 창·메뉴 글자를 함께 키움 — html[data-fs]
  const FS = 'uiFs';
  const getFs = () => { try { const v = localStorage.getItem(FS); return ['s', 'm', 'l', 'xl'].includes(v) ? v : 'm'; } catch { return 'm'; } };
  const setFs = (v) => { try { localStorage.setItem(FS, v); } catch {} document.documentElement.dataset.fs = v; window.dispatchEvent(new Event('resize')); };
  document.documentElement.dataset.fs = getFs();
  window.addEventListener('storage', (e) => { if (e.key === FS) { document.documentElement.dataset.fs = getFs(); window.dispatchEvent(new Event('resize')); } }); // 다른 창에서 바꿔도
  window.__theme = { get, set, resolved: () => cur, accent: getAccent, setAccent, accentVars, fs: getFs, setFs, skin: getSkin, setSkin, skins: SKINS };
})();
