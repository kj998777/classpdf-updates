// 보관함 폴더 꾸미기 (11/21 '폴더 아이콘 더 많이, 디자인적으로 커스터마이징이 자유롭게')
// 모양 6가지 · 색(24색 + 직접 고르기 + 두 색 그라데이션) · 무늬 5가지 · 아이콘(이모지 260여 개 · 선 그림 36개 · 글자 · 사진) · 아이콘 크기
// 기록: library.json 의 looks[폴더] = { shape, c2, pat, isz } + 예전 그대로 colors[폴더](주 색) · icons[폴더](이모지 또는 's:그림' 't:글자' 'i:사진 경로')
// → 예전 앱이 읽어도 색·이모지는 그대로 보임
(function () {
  'use strict';
  const SHAPES = [
    ['folder', '폴더'], ['flat', '납작 폴더'], ['tile', '둥근 네모'], ['circle', '동그라미'], ['book', '공책'], ['stack', '종이 묶음'],
  ];
  const COLORS = [
    '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6',
    '#06b6d4', '#0ea5e9', '#3b82f6', '#4f7cff', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef',
    '#ec4899', '#f43f5e', '#b45309', '#78716c', '#64748b', '#334155', '#1f2937', '#e5e7eb',
  ];
  const PATS = [['', '없음'], ['dots', '점'], ['stripes', '줄'], ['grid', '격자'], ['diag', '빗금'], ['gingham', '체크'], ['hearts', '하트'], ['flowers', '꽃'], ['stars', '별'], ['waves', '물결'], ['leaves', '잎'], ['snow', '눈송이'], ['drops', '빗방울'], ['moons', '달'], ['sparks', '반짝']];
  // 다꾸 (12/07): 마스킹테이프 한 줄 · 귀퉁이 스티커 하나 — looks[폴더].tape / .stk
  const TAPES = [['', '없음'], ['pink', '분홍'], ['mint', '민트'], ['butter', '버터'], ['lilac', '라일락'], ['check', '체크'], ['dot', '도트']];
  // 테마 폴더 묶음 (12/08): 꾸미기 판 '테마' 탭에서 골라 씀, 설정 › 화면 '모든 폴더를 테마 디자인으로'를 켜면 꾸미지 않은 폴더 모두에
  const THEMES = [
    ['spring', '봄', { cols: ['#E9789A', '#F4A6C1', '#7DBB8A', '#E7B75C', '#B79BE8'], pat: 'flowers', stk: 'spring', tape: 'pink' }],
    ['summer', '여름', { cols: ['#2E9CC6', '#5CC3DD', '#1F7FA6', '#F2B84B', '#F27A5E'], pat: 'waves', stk: 'summer', tape: 'mint' }],
    ['autumn', '가을', { cols: ['#D97A2B', '#C24E36', '#D9A23A', '#8E5E3A', '#A8432F'], pat: 'leaves', stk: 'autumn', tape: 'butter' }],
    ['winter', '겨울', { cols: ['#5B86C4', '#86AED8', '#3E5E9E', '#8FA6C4', '#6B95BF'], pat: 'snow', stk: 'winter', tape: 'dot' }],
    ['rain', '장마', { cols: ['#4F7D8C', '#6C9AAB', '#3E6474', '#7FA39A', '#6F82A0'], pat: 'drops', stk: 'rain', tape: 'mint' }],
    ['dawn', '새벽', { cols: ['#6A56C8', '#9C86DD', '#44529A', '#D98AA6', '#E0A96A'], pat: 'moons', stk: 'dawn', tape: 'lilac' }],
    ['fire', '불꽃놀이', { cols: ['#D9517B', '#E8743C', '#E3B33C', '#7A4AB0', '#3A4E9A'], pat: 'sparks', stk: 'fire', tape: 'butter' }],
    ['inku', '잉쿠', { cols: ['#6657D6', '#9584EE', '#4C3FB0', '#E58BB0', '#4FB3A2'], pat: 'dots', stk: 'inku', tape: 'lilac' }],
    ['deco', '아르데코', { cols: ['#1E3B35', '#B8914A', '#0F2A25', '#8C6F3A', '#2F4F47'], pat: 'sparks', tape: 'butter' }],
    ['marble', '대리석', { cols: ['#8A7A62', '#B08D57', '#5E6B66', '#A39C90', '#3E3A34'], pat: 'diag', tape: 'butter' }],
    ['midnight', '천문대', { cols: ['#26346E', '#3B4C8F', '#5A6BAE', '#8C97BC', '#1A2350'], pat: 'stars', stk: 'dawn', tape: 'lilac' }],
    ['library', '도서관', { cols: ['#8C3B3B', '#4F7A5A', '#3E5C8A', '#B07A3A', '#7A4E7E'], pat: 'stripes', tape: 'check' }],
    ['cafe', '카페', { cols: ['#B96F3E', '#8A5A3C', '#D9A06A', '#6F9A6B', '#C9584A'], pat: 'gingham', tape: 'butter' }],
    ['space', '우주', { cols: ['#3A2C8A', '#6A4FD0', '#E0784E', '#2F6E8A', '#8A3B7A'], pat: 'stars', stk: 'fire', tape: 'lilac' }],
    ['jeju', '제주', { cols: ['#E07F1A', '#2A8FB3', '#3E7D4F', '#F2C230', '#4A4B52'], pat: 'waves', stk: 'summer', tape: 'butter' }],
    ['deepsea', '심해', { cols: ['#0B4A73', '#1E8FA8', '#C76BD1', '#2E8B6E', '#E8677D'], pat: 'drops', tape: 'mint' }],
    ['hanok', '한옥', { cols: ['#3D4349', '#8A5A35', '#6A3E2A', '#6E8FA0', '#B9A27A'], pat: 'grid', stk: 'rain', tape: 'check' }],
    ['camp', '캠핑', { cols: ['#2F5A4A', '#D9572C', '#E8A24F', '#3E6E8E', '#6A4A30'], pat: 'stars', stk: 'fire', tape: 'butter' }],
    ['vinyl', '합주실', { cols: ['#C8352B', '#2B1E36', '#C9A45C', '#5A2F3A', '#3E6E8E'], pat: 'stripes', tape: 'check' }],
    ['pixel', '픽셀', { cols: ['#6657D6', '#5BB06A', '#E8556A', '#F2B84B', '#2E9CC6'], pat: 'grid', stk: 'inku', tape: 'dot' }],
    ['neon', '네온', { cols: ['#D6307F', '#2FB8D6', '#6A3FC8', '#E3B33C', '#201445'], pat: 'sparks', tape: 'lilac' }],
    ['nordic', '북유럽', { cols: ['#A86E52', '#A9B49F', '#7F9C9A', '#C9A87E', '#5E5A54'], pat: 'diag', tape: 'butter' }],
    ['cream', '크림', { cols: ['#C0503A', '#D9A25A', '#8C9A6B', '#B5876A', '#D27C5A'], pat: 'dots', tape: 'butter' }],
    ['blossom', '벚꽃', { cols: ['#D0406F', '#E784A3', '#C9688A', '#E9A7B8', '#B85A86'], pat: 'hearts', tape: 'pink' }],
    ['sage', '세이지', { cols: ['#4A7856', '#7BA07F', '#5E8A6B', '#A3B98C', '#6F8F7A'], pat: 'leaves', tape: 'mint' }],
    ['lavender', '라벤더', { cols: ['#7355C8', '#9C86DD', '#8A6FD1', '#B6A1E8', '#6A5AB0'], pat: 'stars', tape: 'lilac' }],
    ['sky', '하늘', { cols: ['#2877B8', '#5A9FD6', '#3E8FC9', '#7CB8E0', '#2F6FA0'], pat: 'stripes', tape: 'mint' }],
    ['mocha', '모카', { cols: ['#8B5A3C', '#B07A52', '#6E4A33', '#C49A72', '#9C6A48'], pat: 'gingham', tape: 'butter' }],
    ['wongoji', '원고지', { cols: ['#B8402E', '#3F7A55', '#C9763A', '#8A5A3C', '#2F5D8C'], pat: 'grid', tape: 'check' }],
    ['blueprint', '청사진', { cols: ['#1B5FB5', '#3F7FCC', '#2C4F8A', '#5C93D6', '#1F4E8C'], pat: 'grid', tape: 'dot' }],
    ['chalk', '칠판', { cols: ['#1E6FD9', '#2BA37A', '#E0A030', '#D95B5B', '#8A63D2'], pat: 'dots', tape: 'mint' }],
    ['kraft', '크라프트', { cols: ['#7A5634', '#A07A4C', '#5E4228', '#B88E5C', '#4A3320'], pat: 'diag', tape: 'check' }],
    ['hanji', '한지와 먹', { cols: ['#3A3A3A', '#8A3B2E', '#5C6B4E', '#7A6A55', '#2F4A5E'], pat: 'flowers', tape: 'butter' }],
  ];
  const STICKERS = [['', '없음'], ['spring', '벚꽃'], ['autumn', '은행잎'], ['winter', '눈송이'], ['rain', '빗방울'], ['dawn', '달'], ['fire', '불꽃'], ['summer', '물결'], ['inku', '잉크']];
  const SIZES = [[0.75, '작게'], [1, '보통'], [1.3, '크게']];
  const EMOJI = [
    ['공부', '📚 📖 📘 📗 📙 📕 📓 📒 📔 📝 ✏️ ✒️ 🖊️ 🖍️ 📐 📏 🧮 🗂️ 📁 📌 📎 🔖 🏫 🎓 💯 ✅ ❓ ❗ 💡 🔍 🗒️ 📋 📊 📈 🧾 🗃️'],
    ['과학·의학', '🧪 🧬 🔬 🔭 ⚗️ 🧫 🩺 🫀 🫁 🧠 🦴 🦷 💊 💉 🩻 🩹 🧲 ⚛️ 🌡️ 🦠 👁️ 🫶'],
    ['자연', '🌍 🌏 🌙 ⭐️ 🌟 ☀️ ⛅️ 🌈 ❄️ 🔥 🌊 🌱 🌿 🍀 🌸 🌻 🌷 🌳 🍁 🍂 🌵 🍄 🪐 ☄️'],
    ['동물', '🐶 🐱 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐧 🐦 🦉 🐢 🐬 🐳 🦋 🐝 🐞 🦄 🐙'],
    ['음식', '🍎 🍊 🍋 🍉 🍇 🍓 🍑 🍒 🥑 🥕 🍞 🧀 🍕 🍔 🍜 🍣 🍩 🍪 🍰 ☕️ 🧋 🍵 🍫 🍦'],
    ['취미', '⚽️ 🏀 ⚾️ 🎾 🏐 🏓 🏸 🥊 🎮 🎲 🧩 🎨 🎬 🎤 🎧 🎵 🎸 🎹 🥁 🎻 📷 ✈️ 🚀 🚗 🚲 ⛺️ 🏖️ 🧶'],
    ['물건', '💼 💻 🖥️ 📱 ⌚️ ⏰ 📅 🗓️ ✉️ 📦 🎁 🔑 🔒 🛠️ ⚙️ 🧭 🏠 🏢 💰 💳 🧳 🕯️ 🪴 🛏️'],
    ['기호', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 ✨ ⚡️ 💥 💫 🔴 🟠 🟡 🟢 🔵 🟣 ⚫️ ⚪️ 🔶 🔷 ♾️ ☮️ 🔆 💠'],
    ['표정', '😀 😎 🤓 🥳 😴 🤯 🥰 😇 🤔 🫡 😤 🥶 👍 🙌 👏 💪 🙏 👀'],
  ].map(([n, s]) => [n, s.split(' ')]);
  // 선 그림 (24×24, 선 굵기 2, 둥근 끝) — 앱이 직접 그린 단순한 모양
  const C9 = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const SYM = {
    book: '<path d="M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2zM22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z"/>',
    pencil: '<path d="M15 4l5 5L9 20H4v-5zM13 6l5 5"/>',
    calc: '<path d="M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 18.5h.01M12 18.5h4"/>',
    sigma: '<path d="M18 5H6l6 7-6 7h12"/>',
    pi: '<path d="M4 7h16M9 7v12M15 7v9a3 3 0 0 0 3 3"/>',
    flask: '<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3M7 15h10"/>',
    atom: C9(12, 12, 1.5) + '<ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>',
    dna: '<path d="M7 3c0 4 10 5 10 9s-10 5-10 9M17 3c0 4-10 5-10 9s10 5 10 9M9 7h6M9 17h6"/>',
    steth: '<path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v2a5 5 0 0 0 10 0v-2"/>' + C9(20, 11, 2),
    heart: '<path d="M12 20s-7-4.5-9-9a4.5 4.5 0 0 1 9-3 4.5 4.5 0 0 1 9 3c-2 4.5-9 9-9 9z"/>',
    pill: '<path d="M10.5 20.5a5 5 0 0 1-7-7l6-6a5 5 0 0 1 7 7zM8.5 8.5l7 7"/>',
    globe: C9(12, 12, 9) + '<path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    music: '<path d="M9 18V5l11-2v13"/>' + C9(6, 18, 3) + C9(17, 16, 3),
    palette: '<path d="M12 3a9 9 0 0 0 0 18c1 0 1.5-.8 1.5-1.5 0-.6-.3-1-.3-1.6 0-.8.6-1.4 1.4-1.4H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5z"/>' + C9(7.5, 11, 1) + C9(9.5, 7, 1) + C9(14.5, 7, 1) + C9(17, 11, 1),
    star: '<path d="M12 3l2.8 5.8 6.2.8-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.8z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
    pin: '<path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/>' + C9(12, 9, 2.5),
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    clock: C9(12, 12, 9) + '<path d="M12 7v5l3 2"/>',
    cal: '<path d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4"/>',
    camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/>' + C9(12, 13, 4),
    code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
    chart: '<path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/>',
    leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15zM5 19l8-8"/>',
    sun: C9(12, 12, 4) + '<path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M10 17h4v4h-4z"/>',
    target: C9(12, 12, 9) + C9(12, 12, 5) + C9(12, 12, 1),
    check: C9(12, 12, 9) + '<path d="M8 12l3 3 5-6"/>',
    home: '<path d="M3 11l9-8 9 8M5 9v12h14V9M10 21v-6h4v6"/>',
    brief: '<path d="M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6"/>',
    coffee: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 4h-2M8 2v3M12 2v3"/>',
    plane: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
    lock: '<path d="M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V7a4 4 0 0 1 8 0v4"/>',
  };
  const svg = (k, cls) => `<svg class="${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SYM[k] || ''}</svg>`;

  // 밝은 색이면 아이콘·글자를 진하게
  function light(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return false;
    const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b > 186;
  }
  const kind = (ic) => !ic ? '' : /^[sti]:/.test(ic) ? ic[0] : 'e';
  const val = (ic) => (kind(ic) === 'e' ? ic : ic.slice(2));

  /** 아이콘 하나 (카드 앞·목록 줄) — size 는 px. iconUrl: 사진 경로 → 화면 주소 */
  function iconNode(ic, size, iconUrl) {
    const k = kind(ic); if (!k) return null;
    const s = document.createElement('span');
    s.className = 'flk-ic flk-ic-' + k;
    if (size) s.style.setProperty('--isz', size + 'px');
    if (k === 'e') s.textContent = ic;
    else if (k === 't') s.textContent = val(ic);
    else if (k === 's') s.innerHTML = svg(val(ic));
    else { const im = document.createElement('img'); im.alt = ''; im.src = iconUrl(val(ic)); s.appendChild(im); }
    return s;
  }

  /**
   * 폴더 표지. look = { shape, c1, c2, pat, ic, isz }, n = 문서 수, pages = 첫 쪽 그림 넣을 콜백(img 두 개) — '폴더' 모양에만
   * 반환: .lib-cover.lib-fic 요소
   */
  function cover(look, n, pages, iconUrl) {
    const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
    const shape = SHAPES.some((x) => x[0] === look.shape) ? look.shape : 'folder';
    const ic = el('div', `lib-cover lib-fic flk flk-${shape}` + (look.pat ? ' flk-p-' + look.pat : '') + (look.c2 ? ' flk-grad' : ''));
    ic.style.setProperty('--fc', look.c1);
    ic.style.setProperty('--fc2', look.c2 || look.c1);
    ic.style.setProperty('--fk', light(look.c1) ? 'rgba(0,0,0,.72)' : '#fff');
    ic.style.setProperty('--isc', String(look.isz || 1));
    const k = kind(look.ic);
    const photoBg = k === 'i' && shape !== 'folder' && shape !== 'flat';
    if (shape === 'folder') {
      ic.append(el('i', 'fb'), el('i', 'ft'));
      if (pages) pages.forEach((p, i) => { const pg = el('i', 'fp fp' + i); const img = el('img'); img.alt = ''; pg.appendChild(img); ic.appendChild(pg); p(img); });
      const front = el('i', 'ff');
      ic.appendChild(front);
    } else if (shape === 'flat') {
      ic.append(el('i', 'fb'), el('i', 'ft'), el('i', 'ff'));
    } else if (shape === 'stack') {
      ic.append(el('i', 'fs fs2'), el('i', 'fs fs1'), el('i', 'ff'));
    } else if (shape === 'book') {
      ic.append(el('i', 'ff'), el('i', 'fsp'), el('i', 'frg'));
    } else {
      ic.append(el('i', 'ff'));
    }
    const face = ic.querySelector('.ff');
    if (photoBg) {
      const im = el('img', 'flk-photo'); im.alt = ''; im.src = iconUrl(val(look.ic)); face.appendChild(im); ic.classList.add('has-photo');
    } else if (k) {
      const node = iconNode(look.ic, 0, iconUrl);
      node.classList.add('fe');
      ic.appendChild(node); ic.classList.add('has-ic');
    }
    if (look.tape && TAPES.some((x) => x[0] === look.tape)) ic.appendChild(el('i', 'flk-tape flk-tape-' + look.tape));
    if (look.stk && STICKERS.some((x) => x[0] === look.stk)) { const st = el('img', 'flk-stk'); st.alt = ''; st.draggable = false; st.src = 'season/' + look.stk + '-dot.svg'; ic.appendChild(st); }
    const cnt = el('span', 'fn'); cnt.textContent = n ? `${n}` : '빈 폴더';
    face.appendChild(cnt);
    return ic;
  }

  /** 꾸미기 판. cur: 지금 모양, name: 폴더 이름, save(look|null) — null 이면 기본으로 */
  function edit({ name, cur, n, iconUrl, savePhoto, save }) {
    const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
    const L = { shape: cur.shape || 'folder', c1: cur.c1, c2: cur.c2 || '', pat: cur.pat || '', ic: cur.ic || '', isz: cur.isz || 1, tape: cur.tape || '', stk: cur.stk || '' };
    const bg = el('div', 'flk-bg'), box = el('div', 'flk-box');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', `'${name}' 꾸미기`);
    const head = el('div', 'flk-head');
    const pv = el('div', 'flk-pv');
    const title = el('div', 'flk-title'); title.append(el('b', '', name), el('small', '', '모양 · 색 · 아이콘을 마음대로'));
    head.append(pv, title);
    const tabs = el('div', 'flk-tabs seg');
    const body = el('div', 'flk-body');
    const foot = el('div', 'flk-foot');
    const reset = el('button', 'btn', '기본으로'); reset.type = 'button';
    const done = el('button', 'btn primary', '완료'); done.type = 'button';
    foot.append(reset, done);
    box.append(head, tabs, body, foot);
    bg.appendChild(box);
    const paintPv = () => { pv.innerHTML = ''; pv.appendChild(cover(L, n, null, iconUrl)); };
    const close = () => { bg.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    document.addEventListener('keydown', esc, true);
    bg.onclick = (e) => { if (e.target === bg) close(); };
    reset.onclick = () => { close(); save(null); };
    done.onclick = () => { close(); save({ ...L }); };

    const sec = (t) => { const s = el('div', 'flk-sec'); s.appendChild(el('b', 'flk-h', t)); body.appendChild(s); return s; };
    const chips = (parent, items, isOn, pick, render) => {
      const row = el('div', 'flk-row');
      for (const it of items) {
        const b = el('button', 'flk-chip' + (isOn(it) ? ' on' : '')); b.type = 'button';
        render(b, it);
        b.onclick = () => { pick(it); row.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); paintPv(); };
        row.appendChild(b);
      }
      parent.appendChild(row); return row;
    };
    function shapeTab() {
      const s = sec('모양');
      const grid = el('div', 'flk-shapes'); s.appendChild(grid);
      for (const [k, label] of SHAPES) {
        const b = el('button', 'flk-shape' + (L.shape === k ? ' on' : '')); b.type = 'button';
        b.appendChild(cover({ ...L, shape: k }, n, null, iconUrl));
        b.appendChild(el('small', '', label));
        b.onclick = () => { L.shape = k; grid.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); paintPv(); };
        grid.appendChild(b);
      }
      const z = sec('아이콘 크기');
      chips(z, SIZES, (x) => Math.abs(x[0] - L.isz) < 0.01, (x) => { L.isz = x[0]; }, (b, x) => { b.textContent = x[1]; });
    }
    function colorTab() {
      const s = sec('색');
      const sw = el('div', 'flk-sw'); s.appendChild(sw);
      const mark = () => sw.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === L.c1));
      for (const c of COLORS) {
        const b = el('button'); b.type = 'button'; b.dataset.c = c; b.style.background = c; b.setAttribute('aria-label', c);
        b.onclick = () => { L.c1 = c; mark(); paintPv(); };
        sw.appendChild(b);
      }
      const own = el('label', 'flk-own'); const inp = el('input'); inp.type = 'color'; inp.value = /^#[0-9a-f]{6}$/i.test(L.c1) ? L.c1 : '#4f7cff';
      inp.oninput = () => { L.c1 = inp.value; mark(); paintPv(); };
      own.append(inp, el('span', '', '직접 고르기'));
      s.appendChild(own);
      mark();
      const g = sec('두 번째 색 (그라데이션)');
      const sw2 = el('div', 'flk-sw'); g.appendChild(sw2);
      const mark2 = () => sw2.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.c || '') === L.c2));
      const none = el('button', 'flk-none', '없음'); none.type = 'button'; none.dataset.c = ''; none.onclick = () => { L.c2 = ''; mark2(); paintPv(); }; sw2.appendChild(none);
      for (const c of COLORS) {
        const b = el('button'); b.type = 'button'; b.dataset.c = c; b.style.background = c; b.setAttribute('aria-label', c);
        b.onclick = () => { L.c2 = c; mark2(); paintPv(); };
        sw2.appendChild(b);
      }
      const own2 = el('label', 'flk-own'); const inp2 = el('input'); inp2.type = 'color'; inp2.value = /^#[0-9a-f]{6}$/i.test(L.c2) ? L.c2 : '#a855f7';
      inp2.oninput = () => { L.c2 = inp2.value; mark2(); paintPv(); };
      own2.append(inp2, el('span', '', '직접 고르기'));
      g.appendChild(own2);
      mark2();
      const p = sec('무늬');
      chips(p, PATS, (x) => x[0] === L.pat, (x) => { L.pat = x[0]; }, (b, x) => { b.textContent = x[1]; });
    }
    // 테마: 고르면 그 테마의 색·무늬·스티커(없으면 테이프)를 이 폴더에 한 번에 — 고친 뒤 '색'·'꾸밈' 탭에서 더 바꿀 수 있음
    function themeTab() {
      const now = (document.documentElement.dataset.skin || '');
      const list = THEMES.slice().sort((a, b) => (b[0] === now) - (a[0] === now)); // 지금 쓰는 테마를 맨 위로
      for (const [id, label, kit] of list) {
        const s = sec(label + (id === now ? ' · 지금 테마' : ''));
        const row = el('div', 'flk-throw'); s.appendChild(row);
        kit.cols.forEach((c, i) => {
          const lk = { shape: L.shape, c1: c, c2: '', pat: kit.pat, isz: L.isz, tape: kit.stk && i % 2 ? '' : kit.tape, stk: kit.stk && i % 2 ? kit.stk : '', ic: '' };
          const b = el('button', 'flk-thpick' + (L.c1 === c && L.pat === kit.pat ? ' on' : '')); b.type = 'button'; b.setAttribute('aria-label', `${label} 디자인 ${i + 1}`);
          b.appendChild(cover(lk, 0, null, iconUrl));
          b.onclick = () => { Object.assign(L, { c1: c, c2: '', pat: kit.pat, tape: lk.tape, stk: lk.stk }); row.parentElement.parentElement.querySelectorAll('.flk-thpick.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); paintPv(); };
          row.appendChild(b);
        });
      }
    }
    function decoTab() {
      const t = sec('마스킹테이프');
      chips(t, TAPES, (x) => x[0] === L.tape, (x) => { L.tape = x[0]; }, (b, x) => { if (x[0]) { const sw = el('i', 'flk-tape-sw flk-tape-' + x[0]); b.appendChild(sw); } b.append(x[1]); });
      const k = sec('스티커');
      chips(k, STICKERS, (x) => x[0] === L.stk, (x) => { L.stk = x[0]; }, (b, x) => { if (x[0]) { const im = el('img', 'flk-stk-sw'); im.alt = ''; im.src = 'season/' + x[0] + '-dot.svg'; b.appendChild(im); } b.append(x[1]); });
    }
    function iconTab() {
      const kinds = [['e', '이모지'], ['s', '그림'], ['t', '글자'], ['i', '사진']];
      let kk = kind(L.ic) || 'e';
      const sub = el('div', 'flk-kinds seg');
      const area = el('div', 'flk-icarea');
      body.append(sub, area);
      const none = el('button', 'flk-chip flk-noicon', '아이콘 없음'); none.type = 'button';
      none.onclick = () => { L.ic = ''; paintPv(); draw(); };
      const draw = () => {
        sub.innerHTML = '';
        for (const [k, label] of kinds) { const b = el('button', k === kk ? 'on' : '', label); b.type = 'button'; b.onclick = () => { kk = k; draw(); }; sub.appendChild(b); }
        area.innerHTML = '';
        if (kk === 'e') {
          for (const [cat, list] of EMOJI) {
            area.appendChild(el('b', 'flk-h', cat));
            const g = el('div', 'flk-emo');
            for (const e of list) { const b = el('button', L.ic === e ? 'on' : '', e); b.type = 'button'; b.onclick = () => { L.ic = e; g.parentElement.querySelectorAll('.flk-emo .on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); paintPv(); }; g.appendChild(b); }
            area.appendChild(g);
          }
        } else if (kk === 's') {
          const g = el('div', 'flk-sym');
          for (const k of Object.keys(SYM)) { const b = el('button', L.ic === 's:' + k ? 'on' : ''); b.type = 'button'; b.innerHTML = svg(k); b.setAttribute('aria-label', k); b.onclick = () => { L.ic = 's:' + k; g.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); paintPv(); }; g.appendChild(b); }
          area.appendChild(g);
        } else if (kk === 't') {
          const row = el('div', 'flk-txt');
          const inp = el('input'); inp.type = 'text'; inp.maxLength = 4; inp.placeholder = '예: 수학, A+, 1학기';
          inp.value = kind(L.ic) === 't' ? val(L.ic) : '';
          inp.oninput = () => { const v = inp.value.trim().slice(0, 4); L.ic = v ? 't:' + v : ''; paintPv(); };
          row.append(inp, el('small', '', '4글자까지'));
          area.appendChild(row);
          setTimeout(() => inp.focus(), 50);
        } else {
          const row = el('div', 'flk-txt');
          const pick = el('label', 'btn');
          const f = el('input'); f.type = 'file'; f.accept = 'image/*'; f.hidden = true;
          f.onchange = async () => {
            const file = f.files && f.files[0]; if (!file) return;
            pick.classList.add('busy');
            try { const rel = await savePhoto(file); if (rel) { L.ic = 'i:' + rel; paintPv(); } } finally { pick.classList.remove('busy'); }
          };
          pick.append(f, document.createTextNode(kind(L.ic) === 'i' ? '다른 사진 고르기…' : '사진 고르기…'));
          row.append(pick, el('small', '', '둥근 네모·동그라미·공책·종이 묶음은 사진이 표지 전체를 채워요'));
          area.appendChild(row);
        }
        area.appendChild(none);
      };
      draw();
    }
    const TABS = [['모양', shapeTab], ['색', colorTab], ['아이콘', iconTab], ['꾸밈', decoTab], ['테마', themeTab]];
    let tab = 0;
    const paintTabs = () => {
      tabs.innerHTML = '';
      TABS.forEach(([label], i) => { const b = el('button', i === tab ? 'on' : '', label); b.type = 'button'; b.onclick = () => { tab = i; paintTabs(); }; tabs.appendChild(b); });
      body.innerHTML = '';
      TABS[tab][1]();
      body.scrollTop = 0;
    };
    paintTabs(); paintPv();
    document.body.appendChild(bg);
    return bg;
  }

  window.__folderLook = { SHAPES, COLORS, EMOJI, SYM, THEMES, cover, edit, iconNode, kind, light };
})();
