// 살아 있는 잉쿠 (12/10 사용자 '잉쿠 건들면 표정 변하고, 들었다 놨다, 위치도 옮기고 — 다양한 상호작용')
// 잉쿠 테마 보관함 배너 위에서만. 배경은 멈춘 그림(season/inku-bg.svg), 잉쿠만 따로 그려 움직임.
//  · 톡 누르기: 폴짝 뛰며 표정이 바뀌고 한마디 (웃음 → 윙크 → 깜짝 → 깔깔 …)
//  · 두 번 톡: 먹물 '찍!'
//  · 꾹 누르거나 끌기: 들어 올림(다리 대롱대롱) → 손가락 따라 어디든 · 놓으면 떨어져 통통 튀고 그 자리에 섬(기억)
//  · 던지기: 빠르게 밀며 놓으면 날아가 벽에 튕김 — 세게 떨어지면 어질어질
//  · 들고 좌우로 비비기: 간지러워서 깔깔 + 하트
//  · 배너 다른 곳을 누르면 그쪽을 쳐다봄 · 40초 가만두면 졸다가 잠 (누르면 깸)
// 12/10 밤 (사용자 '상호작용·대사·감정 더 디테일하게'):
//  · 누른 자리마다 다른 반응: 머리 위(쓰담) · 볼(뿌!) · 눈(찡긋) · 입(냠?) · 연필(끄적) · 다리(간지럼)
//  · 머리 위를 누른 채 문지르면 쓰다듬기 — 눈 감고 하트, 기울며 기대옴
//  · 너무 자주 콕콕 → 💢 토라져 고개 돌림 → 곧 '장난이에요' · 세게 두 번 던지면 울먹 → 삐짐(톡 하면 '흥') → 쓰다듬으면 풀림
//  · 들고 위아래로 흔들기 → 어질 · 높이 오래 들기 → 무서워서 다리 버둥 · 살짝 내려놓으면 '착지!'
//  · 혼자 있을 때: 두리번 · 휘파람(♪) · 하품 · 곰곰(?) · 연필 끄적 · 손 흔들기 — 가끔만 말함
//  · 처음 만날 때 시간·요일·오랜만·만난 횟수·특별한 날에 맞춘 인사, 자면서 잠꼬대, 깰 때 투정
//  · 친밀도(inkuAff): 쓰다듬기·간지럼으로 오르고 세게 던지면 조금 내려감 → 높으면 하트눈·다정한 말이 늘어남
//  · 같은 말 되풀이 없이(섞어 뽑기), 감정마다 말풍선 색
// 성능: 둥실 움직임은 바깥 상자 transform(합성만), 팔 흔들기·눈 깜빡임은 작은 그림 안에서만 — 스크롤하는 동안·화면 밖이면 멈춤
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const VB = { x: -125, y: -95, w: 275, h: 230 }; // 잉쿠 그림 좌표 (머리 가운데 = 0,0)
  const ART = { w: 1128, h: 220, cx: 880, cy: 112, s: 0.62 }; // 배너 그림 안 잉쿠 자리
  const INK = '#1A2147', BODY = '#7B6CF0', DEEP = '#6455DA', DEEP2 = '#5446C4', LIGHT = '#A99DFF', CHEEK = '#FF8FA3';
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const reduce = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- 그림 ----------
  const legs = () => {
    const L = [[-70, 62, DEEP2, 1], [-30, 74, DEEP2, 1], [14, 76, DEEP, -1], [58, 70, DEEP, -1]];
    return L.map(([x, y, c, d]) => `<path d="M${x} ${y} q${2 * d} 26 ${-6 * d} 44 q${-10 * d} 14 ${-24 * d} 6 q${-10 * d} -8 ${-2 * d} -16" fill="none" stroke="${c}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${x - d}" cy="${y + 20}" r="4" fill="${LIGHT}"/><circle cx="${x - 6 * d}" cy="${y + 37}" r="3.5" fill="${LIGHT}"/>`).join('');
  };
  const arm = `<path d="M72 50 q28 -3 40 -30" fill="none" stroke="${DEEP}" stroke-width="26" stroke-linecap="round"/><g transform="translate(118 18) rotate(20) scale(0.8)"><rect x="-7" y="-70" width="14" height="70" rx="2" fill="#FFC94A"/><rect x="-7" y="-70" width="14" height="12" fill="#FF8FA3"/><rect x="-7" y="-58" width="14" height="5" fill="#C9CEDD"/><path d="M-7 0 L0 16 L7 0Z" fill="#F3D9B1"/><path d="M-2.6 10 L0 16 L2.6 10Z" fill="${INK}"/></g>`;
  const HEAD = 'M-98 10 A98 92 0 1 1 98 10 C 98 60, 60 86, 0 86 C -60 86,-98 60,-98 10Z';
  const head = (id) => `<clipPath id="${id}"><path d="${HEAD}"/></clipPath><path d="${HEAD}" fill="${BODY}"/><g clip-path="url(#${id})"><ellipse cx="40" cy="-28" rx="118" ry="112" fill="${BODY}"/><ellipse cx="-150" cy="40" rx="92" ry="120" fill="${DEEP}" opacity="0.55"/><ellipse cx="0" cy="118" rx="120" ry="46" fill="${DEEP}" opacity="0.6"/><ellipse cx="46" cy="-58" rx="30" ry="16" fill="#FFFFFF" opacity="0.16" transform="rotate(20 46 -58)"/></g><circle cx="-58" cy="-50" r="7" fill="${LIGHT}" opacity="0.6"/><circle cx="-40" cy="-66" r="4.5" fill="${LIGHT}" opacity="0.6"/>`;
  const EYE = [[-27.6, 14], [46, 14]];
  const cheeks = (o = 0.75, big = 1) => `<ellipse cx="-49" cy="42" rx="${12 * big}" ry="${8 * big}" fill="${CHEEK}" opacity="${o}"/><ellipse cx="71" cy="42" rx="${12 * big}" ry="${8 * big}" fill="${CHEEK}" opacity="${o}"/>`;
  const st = (w = 5) => `fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
  const openEye = ([x, y], dx = 0, dy = 0, big = 1, pr = 1) => `<ellipse cx="${x}" cy="${y}" rx="${16 * big}" ry="${19 * big}" fill="#fff"/><ellipse cx="${x + 0.8 + dx}" cy="${y + 2 + dy}" rx="${9.6 * pr}" ry="${12.5 * pr}" fill="${INK}"/><circle cx="${x + 4.3 + dx * 0.8}" cy="${y - 5.3 + dy * 0.8}" r="${3.2 * Math.max(pr, 0.7)}" fill="#fff"/>`;
  const smile = `<path d="M-1 38 q10 12 20 0" fill="${INK}"/>`;
  const happyEye = ([x, y]) => `<path d="M${x - 13.4} ${y + 4} q13.4 -16 26.8 0" ${st()}/>`;
  // 눈썹: angry(가운데로 내려옴) · worry(가운데가 올라감) · up(동그랗게 올라감)
  const brows = (k) => {
    const L = { angry: 'M-43 -16 L-15 -6', worry: 'M-43 -8 L-15 -17', up: 'M-42 -12 q14 -10 28 0' }[k];
    const Rr = { angry: 'M33 -6 L61 -16', worry: 'M33 -17 L61 -8', up: 'M32 -12 q14 -10 28 0' }[k];
    return `<path d="${L}" ${st(5)}/><path d="${Rr}" ${st(5)}/>`;
  };
  const heartEye = ([x, y]) => `<path d="M${x} ${y + 12} C${x - 20} ${y - 1} ${x - 11} ${y - 18} ${x} ${y - 7} C${x + 11} ${y - 18} ${x + 20} ${y - 1} ${x} ${y + 12}Z" fill="#FF5C7A"/><circle cx="${x - 5}" cy="${y - 5}" r="2.6" fill="#fff" opacity=".9"/>`;
  const tears = () => EYE.map(([x, y], i) => `<path d="M${x + (i ? 8 : -8)} ${y + 20} q-5.5 9 0 14 q5.5 -5 0 -14z" fill="#7FD3FF"/>`).join('');
  const halfLid = ([x, y]) => `<rect x="${x - 19}" y="${y - 23}" width="38" height="18" fill="${BODY}"/><path d="M${x - 16} ${y - 5} h32" ${st(4.5)}/>`;
  const squeeze = ([x, y], i) => `<path d="M${x - 13} ${y + 3} q13 ${i ? -7 : -7} 26 0" ${st(5)}/><path d="M${x + (i ? 13 : -13)} ${y + 3} l${i ? 5 : -5} -5" ${st(3.5)}/>`;
  const FACES = {
    // ---- 12/10 밤: 감정 더 ----
    love: () => heartEye(EYE[0]) + heartEye(EYE[1]) + cheeks(1, 1.2) + `<path d="M-5 35 q14 20 28 0z" fill="${INK}"/><ellipse cx="9" cy="44" rx="6" ry="3.2" fill="${CHEEK}"/>`,
    pout: () => brows('angry') + openEye(EYE[0], 2, 1, 0.92, 0.8) + openEye(EYE[1], -2, 1, 0.92, 0.8) + cheeks(1, 1.45) + `<path d="M1 46 l8 -6 l8 6" ${st(4.5)}/>`,
    angry: () => openEye(EYE[0], 2, 2, 1, 0.8) + openEye(EYE[1], -2, 2, 1, 0.8) + halfLid(EYE[0]) + halfLid(EYE[1]) + brows('angry') + cheeks(1, 1.3) + `<path d="M-3 45 q4 -4 8 0 t8 0 t8 0" ${st(4)}/>`,
    teary: () => brows('worry') + openEye(EYE[0], 0, 3, 1.05, 1.08) + openEye(EYE[1], 0, 3, 1.05, 1.08) + tears() + cheeks(0.85) + `<path d="M-1 47 q10 -9 20 0" ${st(4.5)}/>`,
    sad: () => brows('worry') + openEye(EYE[0], 0, 4) + openEye(EYE[1], 0, 4) + cheeks(0.6) + `<path d="M0 46 q9 -7 18 0" ${st(4)}/>`,
    proud: () => brows('up') + happyEye(EYE[0]) + happyEye(EYE[1]) + cheeks(0.9) + `<path d="M-4 40 q13 10 26 -4" ${st(4.5)}/>`,
    whistle: () => EYE.map(([x, y]) => `<path d="M${x - 13} ${y + 2} q13 -10 26 0" ${st(4.5)}/>`).join('') + cheeks(0.8, 1.1) + `<ellipse cx="19" cy="42" rx="4.5" ry="5.5" fill="${INK}"/>`,
    yawn: () => EYE.map(squeeze).join('') + cheeks(0.7) + `<ellipse cx="9" cy="45" rx="11" ry="14" fill="${INK}"/><ellipse cx="9" cy="53" rx="6.5" ry="4" fill="${CHEEK}"/>`,
    think: () => openEye(EYE[0], 3, -5) + `<path d="M${EYE[1][0] - 13} ${EYE[1][1] + 1} h26" ${st(4.5)}/>` + `<path d="M-42 -14 q14 -8 28 -2" ${st(5)}/>` + cheeks(0.7) + `<path d="M10 42 q7 -3 13 2" ${st(4)}/>`,
    wince: () => brows('worry') + EYE.map(squeeze).join('') + cheeks(0.9) + `<ellipse cx="9" cy="44" rx="4" ry="5" fill="${INK}"/>`,
    determined: () => brows('angry') + openEye(EYE[0], 0, 0, 1, 1.05) + openEye(EYE[1], 0, 0, 1, 1.05) + cheeks(0.85) + `<path d="M-4 39 q13 9 26 0" ${st(4.5)}/>`,
    normal: (dx = 0, dy = 0) => openEye(EYE[0], dx, dy) + openEye(EYE[1], dx, dy) + cheeks() + smile,
    happy: () => happyEye(EYE[0]) + happyEye(EYE[1]) + cheeks(0.95) + `<path d="M-5 35 q14 22 28 0z" fill="${INK}"/><ellipse cx="9" cy="45" rx="6" ry="3.4" fill="${CHEEK}"/>`,
    wink: () => openEye(EYE[0]) + happyEye(EYE[1]) + cheeks(0.9) + `<path d="M-1 38 q10 12 20 0" fill="${INK}"/><path d="M12 43 q5 8 9 0" fill="${CHEEK}"/>`,
    surprised: () => openEye(EYE[0], 0, 0, 1.12, 0.62) + openEye(EYE[1], 0, 0, 1.12, 0.62) + cheeks(0.55) + `<ellipse cx="9" cy="44" rx="6.5" ry="8.5" fill="${INK}"/>`,
    laugh: () => `<path d="M-39 5 l14 9 l-14 9" ${st(5.5)}/><path d="M57 5 l-14 9 l14 9" ${st(5.5)}/>` + cheeks(1, 1.15) + `<path d="M-7 33 h32 q0 19 -16 19 q-16 0 -16 -19z" fill="${INK}"/><ellipse cx="9" cy="47" rx="7" ry="3.6" fill="${CHEEK}"/>`,
    dizzy: () => EYE.map(([x, y]) => `<path d="M${x} ${y} m-11 0 a11 11 0 1 1 11 11 a7 7 0 1 1 -7 -7 a3.5 3.5 0 1 1 3.5 3.5" ${st(4)}/>`).join('') + cheeks(0.6) + `<path d="M-7 43 q4 -6 8 0 t8 0 t8 0" ${st(4)}/>`,
    sleepy: () => EYE.map(([x, y]) => `<path d="M${x - 13} ${y + 3} q13 9 26 0" ${st(4.5)}/>`).join('') + cheeks(0.7) + `<ellipse cx="9" cy="43" rx="3.6" ry="4.2" fill="${INK}"/>`,
    stretch: () => `<path d="M-40 6 l13 8 l-13 8" ${st(5.5)}/><path d="M58 6 l-13 8 l13 8" ${st(5.5)}/>` + cheeks(1, 1.35) + `<ellipse cx="9" cy="44" rx="12" ry="5.5" fill="${INK}"/>`,
    squish: () => openEye(EYE[0], 0, 0, 0.9, 0.85) + openEye(EYE[1], 0, 0, 0.9, 0.85) + cheeks(1, 1.25) + `<ellipse cx="9" cy="42" rx="4.5" ry="3.4" fill="${INK}"/>`,
    shy: () => EYE.map(([x, y]) => `<path d="M${x - 12} ${y + 2} q12 -12 24 0" ${st(4.5)}/>`).join('') + cheeks(1, 1.3) + `<path d="M1 40 q8 7 16 0" ${st(4)}/>`,
  };
  const lids = () => EYE.map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="17.5" ry="20.5" fill="${BODY}"/><path d="M${x - 16} ${y + 3} q16 10 32 0" ${st(4.5)}/>`).join('');

  let uid = 0;
  function build() {
    const id = 'ikh' + (++uid);
    const wrap = document.createElement('div'); wrap.className = 'ik';
    // 원래 배너 그림과 같은 짜임: 다리(조금 둥실) · 몸(팔·머리·얼굴 — 더 둥실) / 팔은 어깨(72,50)를 축으로 흔듦
    // CSS 변형의 축은 그림 맨 바깥 좌표 기준이라, 움직이는 묶음은 바깥 변형 없이 바로 svg 아래에 둠
    wrap.innerHTML = `<div class="ik-shadow"></div><div class="ik-sq"><svg viewBox="${VB.x} ${VB.y} ${VB.w} ${VB.h}" aria-hidden="true">`
      + `<g class="ik-legs">${legs()}</g>`
      + `<g class="ik-body"><g class="ik-armpos"><g class="ik-arm">${arm}</g></g><g class="ik-stretch">${head(id)}<g class="ik-face"></g><g class="ik-lids">${lids()}</g></g></g></svg></div>`
      + `<div class="ik-say" hidden></div><div class="ik-hit" role="button" aria-label="잉쿠 — 눌러 보거나 들어서 옮겨 보세요"></div>`;
    return wrap;
  }

  // ---------- 살아 있는 잉쿠 하나 ----------
  let cur = null; // 지금 화면의 잉쿠 (보관함을 다시 그리면 새것으로)
  function live(box, opt = {}) {
    if (cur) cur.stop();
    const w = build(); box.appendChild(w);
    // 원래 그림처럼 바닥(남색 물결)이 잉쿠 다리 끝을 덮도록 바닥만 한 겹 더 (배경 그림과 같은 맞춤: 오른쪽 기준으로 꽉 채움)
    const ground = document.createElementNS(NS, 'svg'); ground.setAttribute('class', 'ik-ground'); ground.setAttribute('viewBox', `0 0 ${ART.w} ${ART.h}`); ground.setAttribute('preserveAspectRatio', 'xMaxYMid slice'); ground.setAttribute('aria-hidden', 'true');
    ground.innerHTML = '<path d="M0 196 C 160 180, 320 206, 520 192 S 860 178, 1128 194 L1128 220 L0 220Z" fill="#2B3A75"/>';
    box.appendChild(ground);
    const q = (s) => w.querySelector(s);
    const stretchG = q('.ik-stretch'), armPos = q('.ik-armpos');
    const sq = q('.ik-sq'), face = q('.ik-face'), say = q('.ik-say'), hit = q('.ik-hit'), shadow = q('.ik-shadow');
    const burst = opt.burst || (() => {});
    const R = { W: 0, H: 0, u: 1, floor: 0, x: 0, y: 0, fx: ls.get('inkuSpot', null) };
    let mood = 'normal', moodT = 0, held = null, fly = 0, alive = true, idleT = 0, sleeping = false, zT = 0, sayT = 0, lastTap = 0, tapN = 0, lookT = 0;
    let actT = 0, annoyed = false, sulk = 0, tapTimes = [], hardTimes = [], sleptAt = 0, lastAff = 0;
    const aff = (d) => { // 친밀도 0~100 (기기에 기억)
      if (d) { const now = Date.now(); if (d > 0 && now - lastAff < 2500 && d < 3) return ls.get('inkuAff', 20); lastAff = now; ls.set('inkuAff', Math.max(0, Math.min(100, ls.get('inkuAff', 20) + d))); }
      return ls.get('inkuAff', 20);
    };
    const setFace = (m, ms, ...a) => {
      mood = m; face.innerHTML = FACES[m](...a); w.dataset.mood = m;
      clearTimeout(moodT); if (ms) moodT = setTimeout(() => { if (alive && !held && !sleeping) setFace('normal'); }, ms);
    };
    const talk = (t, ms = 1600, tone = '') => {
      if (!t) return;
      say.textContent = t; say.hidden = false; say.dataset.tone = tone; sideSay(); say.classList.remove('out'); void say.offsetWidth; say.classList.add('in');
      clearTimeout(sayT); sayT = setTimeout(() => { say.classList.remove('in'); say.classList.add('out'); sayT = setTimeout(() => { say.hidden = true; }, 220); }, ms);
    };
    // 배너 크기 → 잉쿠 크기·바닥 (배너 그림은 오른쪽 맞춤으로 꽉 채움 = object-fit: cover; object-position: right center)
    const layout = () => {
      const r = { width: box.clientWidth, height: box.clientHeight }; if (!r.width) return; // 화면 들어올 때 커지는 움직임(transform) 중에 재면 작게 잡혀 자리가 어긋났음
      const k = Math.max(r.width / ART.w, r.height / ART.h), left = r.width - ART.w * k, top = (r.height - ART.h * k) / 2;
      R.W = r.width; R.H = r.height; R.u = ART.s * k; R.floor = top + ART.cy * k;
      w.style.width = VB.w * R.u + 'px'; w.style.height = VB.h * R.u + 'px';
      w.style.setProperty('--u', R.u.toFixed(3) + 'px');
      const homeX = left + ART.cx * k;
      if (!held && !fly) { R.x = clampX(R.fx != null ? R.fx * R.W : homeX); R.y = R.floor; place(); }
    };
    const clampX = (x) => Math.max(70 * R.u, Math.min(R.W - 70 * R.u, x));
    // 말풍선: 잉쿠가 높이 있으면 배너 위로 잘리니 옆에 (오른쪽 끝이면 왼쪽에)
    const sideSay = () => { const top = R.y + VB.y * R.u; const side = top < 34; say.classList.toggle('side', side); say.classList.toggle('left', side && R.x > R.W * 0.62); };
    const place = () => {
      w.style.transform = `translate3d(${(R.x + VB.x * R.u).toFixed(1)}px, ${(R.y + VB.y * R.u).toFixed(1)}px, 0) rotate(${(R.tilt || 0).toFixed(1)}deg)`; // 들고 움직이면 손에 매달린 듯 기울어짐
      const lift = Math.max(0, R.floor - R.y); // 떠 있는 높이만큼 그림자가 작아지고 흐려짐
      const s = Math.max(0.35, 1 - lift / (R.H * 1.2));
      shadow.style.transform = `translate3d(0, ${lift.toFixed(1)}px, 0) scale(${s.toFixed(2)})`; shadow.style.opacity = lift > 3 ? (0.24 * s * Math.min(1, lift / 30)).toFixed(2) : '0'; // 원래 그림엔 그림자가 없음 — 떠 있을 때만
    };
    const poke = () => { // 아무 손길 → 졸음 타이머 다시
      const h = new Date().getHours(); clearTimeout(idleT); idleT = setTimeout(doze, h >= 23 || h < 5 ? 22000 : 40000); // 밤늦게는 더 빨리 졸음
      if (sleeping) wake(); else schedule();
    };
    const doze = () => {
      if (!alive || held || fly || !w.isConnected) return;
      if (document.hidden || w.classList.contains('ik-off')) { idleT = setTimeout(doze, 10000); return; }
      clearTimeout(actT);
      // 자기 전 하품 한 번
      setFace('yawn'); talk(pick('yawn'), 1300, 'sleep');
      setTimeout(() => {
        if (!alive || held || fly) return;
        sleeping = true; sleptAt = Date.now(); w.classList.add('ik-sleep'); setFace('sleepy');
        let n = 0;
        const z = () => { if (!sleeping || !alive) return; zzz(); if (++n % 7 === 0 && Math.random() < 0.6) talk(pick('sleeptalk'), 1800, 'sleep'); zT = setTimeout(z, 1800); }; zT = setTimeout(z, 600);
      }, 1500);
    };
    const wake = () => {
      sleeping = false; clearTimeout(zT); w.classList.remove('ik-sleep');
      const short = Date.now() - sleptAt < 8000; // 막 잠들었는데 깨우면 투정
      if (short) { setFace('pout', 1400); talk('5분만 더…', 1400, 'sleep'); } else { setFace('surprised', 900); talk(pick('wake')); }
      schedule();
    };
    const zzz = () => {
      const z = document.createElement('i'); z.className = 'ik-z'; z.textContent = 'z';
      z.style.left = (R.x + 40 * R.u) + 'px'; z.style.top = (R.y - 80 * R.u) + 'px'; box.appendChild(z);
      const an = z.animate([{ transform: 'translate(0,0) scale(.6)', opacity: 0 }, { transform: 'translate(8px,-14px) scale(1)', opacity: 1, offset: 0.3 }, { transform: 'translate(22px,-40px) scale(1.2)', opacity: 0 }], { duration: 1700, easing: 'ease-out' });
      an.onfinish = an.oncancel = () => z.remove();
    };
    const hearts = (n = 5) => {
      for (let i = 0; i < n; i++) {
        const h = document.createElement('i'); h.className = 'ik-heart';
        h.style.left = (R.x + (Math.random() * 120 - 60) * R.u) + 'px'; h.style.top = (R.y - 70 * R.u) + 'px'; box.appendChild(h);
        const dx = (Math.random() * 2 - 1) * 26, an = h.animate([{ transform: 'translate(-50%,-50%) rotate(-45deg) scale(.3)', opacity: 0 }, { transform: `translate(calc(-50% + ${dx * 0.5}px), calc(-50% - 14px)) rotate(-45deg) scale(1)`, opacity: 1, offset: 0.3 }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% - 46px)) rotate(-45deg) scale(.9)`, opacity: 0 }], { duration: 1100 + i * 90, delay: i * 70, easing: 'ease-out', fill: 'backwards' });
        an.onfinish = an.oncancel = () => h.remove();
      }
    };
    const hop = (hgt = 22) => {
      if (reduce() || !sq.animate) return;
      sq.animate([
        { transform: 'translateY(0) scale(1,1)', easing: 'ease-out' }, { transform: 'translateY(0) scale(1.05,.94)', offset: 0.12, easing: 'cubic-bezier(.2,.7,.4,1)' },
        { transform: `translateY(${-hgt * R.u * 1.3}px) scale(.97,1.04)`, offset: 0.48, easing: 'cubic-bezier(.5,0,.8,.4)' },
        { transform: 'translateY(0) scale(1.06,.93)', offset: 0.84, easing: 'ease-out' }, { transform: 'translateY(0) scale(1,1)' },
      ], { duration: 560 });
    };
    const squash = (k = 1) => {
      if (reduce() || !sq.animate) return;
      k = Math.min(0.8, k); sq.animate([{ transform: `scale(${1 + 0.12 * k},${1 - 0.15 * k})` }, { transform: `scale(${1 - 0.04 * k},${1 + 0.05 * k})`, offset: 0.45 }, { transform: 'scale(1,1)' }], { duration: 360, easing: 'ease-out' });
    };
    // ---------- 말: 상황별 묶음 · 섞어 뽑기(같은 말 바로 되풀이 안 함) ----------
    const SAY = {
      tap: ['안녕하세요!', '오늘도 같이 필기해요', '먹물 충전 완료!', '헤헤', '문제 번호는 제가 찾을게요', '조금만 더 힘내요!', '불렀어요?', '네, 여기 있어요!', '오늘 몇 쪽 했어요?', '틀린 문제는 다시 보면 내 거예요', '물 한 잔 마시고 해요', '오늘 필기 예뻐요'],
      close: ['제일 좋아하는 선생님!', '같이 있으면 든든해요', '오늘도 와 줘서 고마워요', '우리 꽤 친해졌죠?'],
      top: ['헤헤, 쓰담쓰담', '기분 좋아요~', '더 해 주세요!', '머리 위가 따뜻해요'],
      cheek: ['뿌!', '볼은 말랑하죠?', '꾹 누르면 바람 빠져요~', '히잉'],
      eye: ['앗, 눈은 안 돼요!', '눈 따가워요~', '깜짝이야!'],
      mouth: ['냠? 먹을 거예요?', '배고파요…', '먹물 맛이 나요'],
      pencil: ['연필 빌려 드릴까요?', '이거 제 보물이에요', '끄적끄적~', '필기는 제가 할게요!'],
      legs: ['간지러워요!', '히히히', '다리는 네 개예요'],
      pet: ['기분 좋아요~', '더 해 주세요', '스르르…', '선생님 손 따뜻해요'],
      lift: ['앗, 높다!', '어디 가요?', '와, 하늘을 나는 기분!', '살살 들어 주세요'],
      scared: ['무서워요… 내려 주세요', '너무 높아요!', '다리가 후들후들'],
      shake: ['흔들지 마요~', '어지러워요오', '먹물이 출렁출렁'],
      soft: ['착지!', '사뿐!', '10점 만점에 10점!'],
      hard: ['어질어질…', '별이 보여요…', '쿵!'],
      hurt: ['아야… 살살 해 주세요', '조금 아파요…'],
      sulk: ['흥', '삐졌어요', '쓰다듬어 주면 풀릴지도…'],
      forgive: ['헤헤, 괜찮아요!', '다 풀렸어요', '역시 다정해요'],
      annoyed: ['그만 콕콕해요!', '으으, 잠깐만요!', '정신없어요~'],
      calm: ['…헤헤, 화 안 났어요', '장난이에요~', '다시 웃을게요'],
      tickle: ['간지러워요!', '하하하 그만요!', '히히히히'],
      think: ['다음 문제는 뭘까…', '오늘은 미분 할까요?', '복습은 다음 날이 제일 좋대요', '흠흠…', '오답 노트 쓸 시간!'],
      wave: ['여기요~', '심심해요', '저 보고 있어요?', '같이 놀아요'],
      yawn: ['하암~', '살짝 졸려요'],
      sleeptalk: ['음냐… 미분…', '쿨… 테이프 복습…', '쌔근쌔근', '…정답은 3번…'],
      wake: ['앗, 안 잤어요!', '음… 꿈에서 문제 풀었어요', '잠깐 눈 감고 있었어요'],
    };
    const bag = {};
    const pick = (k) => {
      let b = bag[k];
      if (!b || !b.length) { b = bag[k] = SAY[k].slice().sort(() => Math.random() - 0.5); if (b.length > 1 && b[b.length - 1] === bag[k + '_l']) b.unshift(b.pop()); }
      return (bag[k + '_l'] = b.pop());
    };
    // ---------- 감정 표시(머리 옆 작은 그림): 💢 · 땀 · ♪ · ? · ! · 반짝 ----------
    const FX = {
      anger: `<svg viewBox="-12 -12 24 24"><path d="M-9 -3 q5 0 6 -6 M3 -9 q1 6 6 6 M9 3 q-6 1 -6 6 M-3 9 q-1 -6 -6 -6" fill="none" stroke="#FF4D5E" stroke-width="3.2" stroke-linecap="round"/></svg>`,
      sweat: `<svg viewBox="-12 -12 24 24"><path d="M0 -10 q-8 11 -6 16 a6.4 6.4 0 0 0 12 0 q2 -5 -6 -16z" fill="#7FD3FF"/><path d="M-2 3 a3 3 0 0 0 2 4" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`,
      note: `<b>♪</b>`, note2: `<b>♫</b>`, q: `<b>?</b>`, bang: `<b>!</b>`,
      spark: `<svg viewBox="-12 -12 24 24"><path d="M0 -11 L2.6 -2.6 L11 0 L2.6 2.6 L0 11 L-2.6 2.6 L-11 0 L-2.6 -2.6Z" fill="#FFC94A"/></svg>`,
    };
    const fx = (k, o = {}) => {
      if (!alive) return;
      const e = document.createElement('i'); e.className = 'ik-fx ik-fx-' + k; e.innerHTML = FX[k];
      const x = R.x + (o.dx != null ? o.dx : 78) * R.u, y = R.y + (o.dy != null ? o.dy : -78) * R.u;
      e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.setProperty('--s', Math.max(0.7, R.u / ART.s).toFixed(2)); box.appendChild(e);
      const up = o.rise || 0, dur = o.ms || 1300;
      const an = reduce() || !e.animate ? null : e.animate([
        { transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 },
        { transform: `translate(-50%,-50%) translate(0,${-up * 0.3}px) scale(1.15)`, opacity: 1, offset: 0.18 },
        { transform: `translate(-50%,-50%) translate(${o.drift || 0}px,${-up * 0.6}px) scale(1)`, opacity: 1, offset: 0.7 },
        { transform: `translate(-50%,-50%) translate(${(o.drift || 0) * 1.4}px,${-up}px) scale(.9)`, opacity: 0 },
      ], { duration: dur, delay: o.delay || 0, easing: 'ease-out', fill: 'backwards' });
      if (an) an.onfinish = an.oncancel = () => e.remove(); else setTimeout(() => e.remove(), dur);
    };
    const notes = (n = 3) => { for (let i = 0; i < n; i++) fx(i % 2 ? 'note2' : 'note', { dx: 40 + i * 12, dy: 10 - i * 8, rise: 40, drift: 14 + i * 4, delay: i * 420, ms: 1500 }); };
    // 고개 돌려 토라짐 (잠깐 좌우 뒤집힘)
    const huff = () => { if (reduce() || !sq.animate) return; sq.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(-1)', offset: 0.12 }, { transform: 'scaleX(-1)', offset: 0.85 }, { transform: 'scaleX(1)' }], { duration: 1500, easing: 'ease-in-out' }); };
    const kick = () => { w.classList.remove('ik-kick'); void w.offsetWidth; w.classList.add('ik-kick'); setTimeout(() => w.classList.remove('ik-kick'), 700); };
    const scribble = () => { w.classList.remove('ik-scrib'); void w.offsetWidth; w.classList.add('ik-scrib'); setTimeout(() => w.classList.remove('ik-scrib'), 1300); for (let i = 0; i < 3; i++) setTimeout(() => burst(R.x + (120 + i * 8) * R.u, R.y - (34 - i * 6) * R.u), 250 + i * 260); };
    // 누른 자리: 잉쿠 그림 좌표로 (머리 가운데 = 0,0)
    const region = (p) => {
      const x = (p.x - R.x) / R.u, y = (p.y - R.y) / R.u;
      if (x > 86 && y < 44) return 'pencil';
      if (y > 64) return 'legs';
      for (const [ex, ey] of EYE) if (Math.hypot(x - ex, y - ey) < 20) return 'eye';
      if (Math.hypot(x + 49, y - 42) < 21 || Math.hypot(x - 71, y - 42) < 21) return 'cheek';
      if (Math.abs(x - 9) < 19 && y > 28 && y < 58) return 'mouth';
      if (y < -38) return 'top';
      return 'body';
    };
    const forgive = () => { sulk = 0; setFace('love', 1800); hearts(4); talk(pick('forgive'), 1500, 'warm'); aff(2); };
    const MOODS = ['happy', 'wink', 'surprised', 'laugh', 'shy', 'proud'];
    let tapK = 0;
    const tap = (p) => {
      const now = Date.now();
      // 콕콕 너무 자주 → 토라짐
      tapTimes = tapTimes.filter((t) => now - t < 4000); tapTimes.push(now);
      if (annoyed) { squash(0.3); return; }
      if (tapTimes.length >= 7) {
        annoyed = true; tapTimes = []; lastTap = 0;
        setFace('angry'); fx('anger'); talk(pick('annoyed'), 1500, 'grump'); huff();
        setTimeout(() => { if (!alive) return; annoyed = false; if (!held && !sleeping) { setFace('happy', 1600); talk(pick('calm'), 1500); } }, 3400);
        return;
      }
      if (sulk && now > sulk) sulk = 0;
      if (sulk) { setFace('pout', 1500); fx('anger', { dx: 70, dy: -72 }); talk(pick('sulk'), 1400, 'grump'); huff(); return; }
      if (now - lastTap < 330) { // 두 번 톡: 먹물 찍!
        tapN++; lastTap = 0;
        setFace('wink', 1300); talk('찍!', 900);
        for (let i = 0; i < 2; i++) burst(R.x + (i ? 50 : -40) * R.u, R.y - 10 * R.u);
        hop(10); return;
      }
      lastTap = now;
      const rg = p ? region(p) : 'body';
      if (rg === 'top') { setFace(aff() > 55 ? 'love' : 'happy', 1600); squash(0.35); hearts(2); talk(pick('top'), 1500, 'warm'); aff(1); return; }
      if (rg === 'cheek') { setFace(Math.random() < 0.5 ? 'squish' : 'shy', 1300); squash(0.6); talk(pick('cheek'), 1100); return; }
      if (rg === 'eye') { setFace('wince', 1100); fx('sweat', { dx: -70, dy: -60 }); talk(pick('eye'), 1200); return; }
      if (rg === 'mouth') { setFace(Math.random() < 0.5 ? 'surprised' : 'think', 1500); if (Math.random() < 0.5) fx('q'); talk(pick('mouth'), 1400); return; }
      if (rg === 'pencil') { setFace('proud', 1700); scribble(); talk(pick('pencil'), 1500); return; }
      if (rg === 'legs') { setFace('laugh', 1400); kick(); talk(pick('legs'), 1200); aff(1); return; }
      const close = aff() > 60 && Math.random() < 0.35;
      const m = close ? 'love' : MOODS[tapK % MOODS.length]; tapK++;
      setFace(m, 1700); hop(); burst(R.x, R.y - 60 * R.u);
      if (m === 'proud') fx('spark');
      talk(close ? pick('close') : pick('tap'), 1600, close ? 'warm' : '');
      aff(1);
    };
    // 들기·옮기기·던지기
    const pt = (e) => { const r = box.getBoundingClientRect(), sx = r.width ? box.clientWidth / r.width : 1, sy = r.height ? box.clientHeight / r.height : 1; return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy, t: performance.now() }; }; // (12/12) 배너 안 px
    const lift = () => {
      if (!held || held.up) return;
      held.up = true; w.classList.add('ik-held'); clearTimeout(moodT);
      clearTimeout(actT);
      if (sulk) { setFace('pout'); talk('흥, 내려 줘요', 1100, 'grump'); } else { setFace('surprised'); if (Math.random() < 0.6) talk(pick('lift'), 1100); }
      held.upAt = performance.now(); held.y0 = R.y;
      if (!reduce() && sq.animate) sq.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(.96,1.05)' }, { transform: 'scale(1,1.02)' }], { duration: 240, easing: 'ease-out', fill: 'forwards' }); // 집어 올리면 살짝 늘어남
    };
    // ---------- 두 손가락으로 양쪽에서 당기면 볼이 쭉 (12/10 사용자 '양쪽에서 당기면 볼이 늘어나는 것') ----------
    // 늘어나는 쪽(손가락 사이가 가로로 더 벌어져 있으면 가로)으로 늘고 다른 쪽은 그만큼 줄어 부피는 그대로. 놓으면 말랑하게 출렁이며 돌아옴
    let wob = 0;
    const setStretch = (sx, sy) => {
      stretchG.style.transform = `scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
      armPos.style.transform = `translate(${(72 * (sx - 1)).toFixed(1)}px, ${(50 * (sy - 1)).toFixed(1)}px)`;
    };
    const rubber = (r) => (r >= 1 ? 1 + 0.9 * Math.log1p((r - 1) * 1.3) / 1.3 : 1 - 0.55 * (1 - r)); // 당길수록 덜 늘어남(고무줄)
    const startStretch = (e) => {
      const p = pt(e), h = held;
      clearTimeout(h.timer); cancelAnimationFrame(wob);
      const a = h.last || h.p0;
      h.st = { id: e.pointerId, a: { x: a.x, y: a.y }, b: p, dx0: Math.abs(p.x - a.x), dy0: Math.abs(p.y - a.y), said: '', k: 1 };
      h.st.axis = h.st.dx0 >= h.st.dy0 ? 'x' : 'y';
      w.classList.add('ik-pull');
      try { (e.currentTarget === hit ? hit : box).setPointerCapture(e.pointerId); } catch {}
    };
    const moveStretch = (e) => {
      const h = held, st = h.st, p = pt(e);
      if (e.pointerId === st.id) st.b = p; else st.a = p;
      const d0 = Math.max(24, st.axis === 'x' ? st.dx0 : st.dy0), d = Math.abs(st.axis === 'x' ? st.b.x - st.a.x : st.b.y - st.a.y);
      const k = Math.max(0.62, Math.min(1.85, rubber(d / d0))); st.k = k;
      const o = 1 / Math.sqrt(k);
      if (st.axis === 'x') setStretch(k, o); else setStretch(o, k);
      const want = k > 1.18 ? 'stretch' : k < 0.86 ? 'squish' : '';
      if (want && mood !== want) { setFace(want); if (st.said !== want) { st.said = want; talk(want === 'stretch' ? (Math.random() < 0.5 ? '으아, 늘어나요!' : '볼 아파요~') : '뿌우…', 1200); if (want === 'stretch') fx('sweat', { dx: -80, dy: -70 }); } }
      if (!want && (mood === 'stretch' || mood === 'squish')) setFace('surprised');
    };
    const endStretch = () => {
      const h = held, st = h && h.st; if (!st) return;
      h.st = null; h.done = true; w.classList.remove('ik-pull');
      // 말랑 출렁: 늘어난 만큼에서 시작해 1 로 (용수철)
      let k = st.k, v = 0, last = performance.now();
      const ax = st.axis;
      const step = (t) => {
        const dt = Math.min(0.033, (t - last) / 1000); last = t;
        v += (-(k - 1) * 420 - v * 11) * dt; k += v * dt;
        const o = 1 / Math.sqrt(Math.max(0.3, k));
        if (ax === 'x') setStretch(k, o); else setStretch(o, k);
        if (Math.abs(k - 1) < 0.004 && Math.abs(v) < 0.05) { stretchG.style.transform = ''; armPos.style.transform = ''; wob = 0; return; }
        wob = requestAnimationFrame(step);
      };
      if (reduce()) { stretchG.style.transform = ''; armPos.style.transform = ''; } else wob = requestAnimationFrame(step);
      const big = Math.abs(st.k - 1) > 0.25;
      setFace(big ? 'shy' : 'happy', 1600); if (big) talk(Math.random() < 0.5 ? '말랑말랑해요' : '원래대로 돌아왔어요!', 1300);
    };
    // 두 번째 손가락은 잉쿠 둘레(배너 어디든)에 닿아도 됨
    box.addEventListener('pointerdown', (e) => {
      if (!held || held.st || held.done || e.pointerId === held.id) return;
      e.stopPropagation(); startStretch(e);
    }, true);
    box.addEventListener('pointermove', (e) => { if (held && held.st && (e.pointerId === held.st.id || e.pointerId === held.id)) { e.stopPropagation(); moveStretch(e); } }, true);
    const up2 = (e) => {
      if (!held) return;
      if (held.st && (e.pointerId === held.st.id || e.pointerId === held.id)) {
        const other = e.pointerId === held.id ? held.st.id : held.id;
        endStretch(); held.id = other; // 남은 손가락이 떨어질 때 끝냄
        return;
      }
      if (held.done && e.pointerId === held.id) { const h = held; held = null; clearTimeout(h.timer); if (h.up) { w.classList.remove('ik-held'); drop(0, 0); } }
    };
    box.addEventListener('pointerup', up2, true); box.addEventListener('pointercancel', up2, true);
    hit.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || held) return;
      e.stopPropagation(); // 배너의 '톡 터지기'와 겹치지 않게
      cancelAnimationFrame(fly); fly = 0;
      const woke = sleeping; poke(); // 자고 있었으면 이 손길은 깨우기만
      const p = pt(e);
      held = { woke, id: e.pointerId, p0: p, ox: p.x - R.x, oy: p.y - R.y, pts: [p], up: false, rev: [], dir: 0, lastX: p.x, tickled: false, vrev: [], vdir: 0, lastY: p.y, rg: region(p), pet: 0, petN: 0 };
      try { hit.setPointerCapture(e.pointerId); } catch {}
      clearTimeout(actT);
      // 머리 위를 누르면 '쓰다듬기' 자리: 꾹(0.45초) 누르거나 위로 끌어야 들림. 다른 곳은 0.2초 꾹이면 들기
      held.timer = setTimeout(lift, held.rg === 'top' ? 450 : 200);
    });
    hit.addEventListener('pointermove', (e) => {
      if (!held || e.pointerId !== held.id || held.st) return;
      const p = pt(e); held.last = p;
      if (held.done) return; // 볼 늘리기를 끝낸 뒤 남은 손가락은 아무것도 안 함
      if (!held.up && held.rg === 'top' && !(p.y - held.p0.y < -26)) {
        // 쓰다듬기: 옆으로 문지른 거리만큼
        const dx = Math.abs(p.x - held.lastX); held.lastX = p.x;
        if (Math.hypot(p.x - held.p0.x, p.y - held.p0.y) > 8 && !held.pet) { held.pet = 1; clearTimeout(held.timer); setFace(sulk ? 'pout' : 'happy'); }
        if (held.pet) {
          held.pet += dx;
          R.tilt = Math.max(-7, Math.min(7, (p.x - held.p0.x) * 0.08)); place(); // 손 쪽으로 기대옴
          if (held.pet > 150 * (held.petN + 1)) {
            held.petN++; hearts(2); aff(2);
            if (sulk && held.petN >= 2) forgive();
            else if (!sulk) { if (held.petN === 2 && aff() > 45) setFace('love'); if (held.petN === 1 || held.petN % 3 === 0) talk(pick('pet'), 1300, 'warm'); }
          }
        }
        return;
      }
      if (!held.up && Math.hypot(p.x - held.p0.x, p.y - held.p0.y) > 7) lift();
      if (!held.up) return;
      R.x = Math.max(20 * R.u, Math.min(R.W - 20 * R.u, p.x - held.ox));
      R.y = Math.max(86 * R.u, Math.min(R.floor, p.y - held.oy)); // 머리가 배너 위로 잘리지 않게
      const pv = held.pts[held.pts.length - 1], vx = (p.x - pv.x) / Math.max(8, p.t - pv.t) * 1000;
      R.tilt = (R.tilt || 0) + (Math.max(-16, Math.min(16, -vx * 0.012)) - (R.tilt || 0)) * 0.35; // 가는 쪽 반대로 살짝 뒤처짐
      place(); if (!say.hidden) sideSay();
      held.pts.push(p); if (held.pts.length > 8) held.pts.shift();
      // 좌우로 비비기 → 간지럼
      const dx = p.x - held.lastX;
      if (Math.abs(dx) > 3) { const d = Math.sign(dx); if (held.dir && d !== held.dir) held.rev.push(p.t); held.dir = d; held.lastX = p.x; }
      held.rev = held.rev.filter((t) => p.t - t < 900);
      if (held.rev.length >= 4 && !held.tickled) { held.tickled = true; setFace('laugh'); talk(pick('tickle'), 1200); hearts(); aff(3); setTimeout(() => { if (held) held.tickled = false; }, 1400); }
      // 위아래로 흔들기 → 어질
      const dy = p.y - held.lastY;
      if (Math.abs(dy) > 4) { const d = Math.sign(dy); if (held.vdir && d !== held.vdir) held.vrev.push(p.t); held.vdir = d; held.lastY = p.y; }
      held.vrev = held.vrev.filter((t) => p.t - t < 900);
      if (held.vrev.length >= 4 && !held.shook && !held.tickled) { held.shook = true; setFace('dizzy'); fx('sweat', { dx: -78, dy: -66 }); talk(pick('shake'), 1300); setTimeout(() => { if (held) held.shook = false; }, 1600); }
      // 높이 오래 들고 있으면 무서워함
      const high = R.floor - R.y > R.H * 0.35;
      if (high && !held.highAt) held.highAt = p.t; else if (!high) { held.highAt = 0; if (held.scared) { held.scared = false; w.classList.remove('ik-scared'); setFace('surprised'); } }
      if (held.highAt && p.t - held.highAt > 2200 && !held.scared) { held.scared = true; w.classList.add('ik-scared'); setFace('teary'); talk(pick('scared'), 1600, 'sad'); }
    });
    const up = (e) => {
      if (!held || (e && e.pointerId !== held.id)) return;
      if (held.st) return; // 늘리는 중 (up2 가 처리)
      const h = held; held = null; clearTimeout(h.timer);
      if (h.done) { if (h.up) { w.classList.remove('ik-held'); drop(0, 0); } return; }
      if (!h.up) {
        if (h.pet) { // 쓰다듬기 끝
          R.tilt = 0; w.style.transition = 'transform .3s ease-out'; place(); setTimeout(() => { w.style.transition = ''; }, 320);
          if (sulk) { if (h.petN >= 1) forgive(); else setFace('pout', 1200); }
          else setFace(h.petN >= 2 && aff() > 45 ? 'love' : 'happy', 1600);
          schedule(); return;
        }
        if (!h.woke) tap(h.p0);
        schedule(); return;
      }
      w.classList.remove('ik-held', 'ik-scared');
      h.dropFrom = R.floor - R.y;
      if (sq.getAnimations) for (const a of sq.getAnimations()) a.cancel();
      // 마지막 0.1초 움직임으로 던지는 속도
      const a = h.pts.find((x) => h.pts[h.pts.length - 1].t - x.t < 110) || h.pts[0], b = h.pts[h.pts.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
      const sp = Math.hypot(vx, vy), MAX = 2600; if (sp > MAX) { vx *= MAX / sp; vy *= MAX / sp; }
      drop(vx, vy, h);
    };
    hit.addEventListener('pointerup', up); hit.addEventListener('pointercancel', up); hit.addEventListener('lostpointercapture', up);
    const drop = (vx, vy, h) => {
      const sp0 = Math.hypot(vx, vy), from = h && h.dropFrom != null ? h.dropFrom : 0;
      const done = (hard) => {
        fly = 0; R.y = R.floor; R.tilt = 0; w.style.transition = 'transform .25s cubic-bezier(.3,1.5,.5,1)'; place(); setTimeout(() => { w.style.transition = ''; }, 260);
        R.fx = R.x / R.W; ls.set('inkuSpot', R.fx);
        const now = Date.now();
        if (hard) {
          hardTimes = hardTimes.filter((t) => now - t < 30000); hardTimes.push(now); aff(-2);
          if (hardTimes.length >= 2) { // 세게 두 번 → 울먹, 한동안 삐짐(쓰다듬으면 풀림)
            hardTimes = []; setFace('teary', 2600); talk(pick('hurt'), 1800, 'sad'); fx('sweat', { dx: -78, dy: -66 });
            sulk = now + 25000; setTimeout(() => { if (alive && sulk && Date.now() > sulk - 200) { sulk = 0; } }, 25200);
            setTimeout(() => { if (alive && sulk && !held && mood !== 'pout') setFace('pout', 2200); }, 2700);
          } else { setFace('dizzy', 2000); talk(pick('hard'), 1500); fx('spark', { dx: -10, dy: -110, rise: 10 }); }
        } else if (sulk) { setFace('pout', 1300); }
        else if (sp0 < 250 && from < R.H * 0.25 && Math.random() < 0.5) { setFace('proud', 1400); talk(pick('soft'), 1100); fx('spark'); }
        else { setFace(Math.random() < 0.5 ? 'happy' : 'wink', 1100); }
        schedule();
      };
      if (reduce()) { R.x = clampX(R.x); done(false); return; }
      const G = 3000 * (R.u / ART.s); // 배너 크기에 맞춘 중력 (화면 픽셀/초²)
      let last = performance.now(), bumps = 0, hard = false, t0 = last;
      const step = (t) => {
        const dt = Math.min(0.033, (t - last) / 1000); last = t;
        vy += G * dt; R.x += vx * dt; R.y += vy * dt;
        const lo = 55 * R.u, hi = R.W - 55 * R.u;
        if (R.x < lo) { R.x = lo; vx = Math.abs(vx) * 0.55; squash(0.5); if (Math.abs(vx) > 500) hard = true; }
        if (R.x > hi) { R.x = hi; vx = -Math.abs(vx) * 0.55; squash(0.5); if (Math.abs(vx) > 500) hard = true; }
        if (R.y < 86 * R.u) { R.y = 86 * R.u; vy = Math.abs(vy) * 0.3; }
        if (R.y >= R.floor) {
          R.y = R.floor;
          if (vy > 1300) hard = true;
          if (vy > 420 && bumps < 4) { squash(Math.min(1.2, vy / 1600)); vy = -vy * 0.36; vx *= 0.75; bumps++; }
          else { squash(Math.min(1, vy / 1400) * 0.8); R.x = clampX(R.x); done(hard || bumps >= 3); return; }
        }
        R.tilt = (R.tilt || 0) * 0.85 + Math.max(-14, Math.min(14, vx * 0.008)) * 0.15;
        place();
        if (t - t0 > 5000) { R.x = clampX(R.x); done(false); return; }
        fly = requestAnimationFrame(step);
      };
      fly = requestAnimationFrame(step);
    };
    // 배너 다른 곳을 누르면 그쪽을 봄
    const look = (bx, by) => {
      if (held || sleeping || fly) { poke(); return; }
      poke();
      if (mood !== 'normal') return;
      const dx = bx - R.x, dy = by - (R.y - 10 * R.u), d = Math.hypot(dx, dy) || 1;
      setFace('normal', 0, (dx / d) * 4.5, (dy / d) * 4);
      clearTimeout(lookT); lookT = setTimeout(() => { if (mood === 'normal' && !held) setFace('normal'); }, 1400);
    };
    // ---------- 혼자 있을 때 (9~18초마다 하나, 말은 가끔) ----------
    const IDLE = ['look', 'look', 'whistle', 'think', 'wave', 'scribble', 'yawn'];
    const free = () => alive && w.isConnected && !held && !fly && !sleeping && !annoyed && mood === 'normal' && !document.hidden && !w.classList.contains('ik-off') && !w.classList.contains('ik-quiet');
    const schedule = () => { clearTimeout(actT); if (alive && !reduce()) actT = setTimeout(idleAct, 9000 + Math.random() * 9000); };
    const idleAct = () => {
      if (!free()) { schedule(); return; }
      const h = new Date().getHours(), late = h >= 22 || h < 5;
      let k = IDLE[Math.floor(Math.random() * IDLE.length)];
      if (k === 'yawn' && !late && Math.random() < 0.6) k = 'look';
      const chat = Math.random() < 0.4;
      if (k === 'look') { // 두리번
        const seq = [[-5, 0], [5, -1], [0, 0]];
        seq.forEach(([dx, dy], i) => setTimeout(() => { if (free() || (mood === 'normal' && !held && i)) face.innerHTML = FACES.normal(dx, dy); }, i * 750));
      } else if (k === 'whistle') { setFace('whistle', 2600); notes(3); }
      else if (k === 'think') { setFace('think', 2400); fx('q', { rise: 12 }); if (chat) talk(pick('think'), 1900); }
      else if (k === 'wave') { setFace('happy', 1600); w.classList.add('ik-hi'); setTimeout(() => w.classList.remove('ik-hi'), 1600); if (chat) talk(pick('wave'), 1400); }
      else if (k === 'scribble') { setFace('determined', 1800); scribble(); }
      else if (k === 'yawn') { setFace('yawn', 1500); if (chat) talk(pick('yawn'), 1200, 'sleep'); }
      schedule();
    };
    // ---------- 인사: 시간·요일·오랜만·만난 횟수·특별한 날 ----------
    const greet = () => {
      const now = Date.now(), last = ls.get('inkuLast', 0), meet = ls.get('inkuMeet', 0);
      ls.set('inkuLast', now);
      if (!ls.get('inkuTouchHint', false)) return; // 처음엔 '저를 눌러 보세요!'만
      const show = (t, f = 'happy', tone = '', ms = 2000) => setTimeout(() => { if (!alive || held || sleeping) return; setFace(f, 1800); hop(14); if (f === 'love') hearts(3); talk(t, ms, tone); }, 900);
      if (now - last < 10 * 60 * 1000) { // 문서 보고 돌아옴
        if (now - last > 60 * 1000 && Math.random() < 0.5) show(Math.random() < 0.5 ? '다녀오셨어요?' : '수고했어요!', 'happy', 'warm', 1500);
        return;
      }
      const n = meet + 1; ls.set('inkuMeet', n);
      const d = new Date(), h = d.getHours(), mo = d.getMonth() + 1, day = d.getDate(), wk = d.getDay();
      if (mo === 12 && (day === 24 || day === 25)) return show('메리 크리스마스!', 'love', 'warm');
      if (mo === 1 && day === 1) return show('새해 복 많이 받아요!', 'love', 'warm');
      if ([10, 30, 50, 100, 200, 365, 500].includes(n)) return show(`벌써 ${n}번째 만남이에요!`, 'love', 'warm');
      if (last && now - last > 3 * 864e5) return show('오랜만이에요! 보고 싶었어요', 'love', 'warm');
      if (h >= 2 && h < 5) return show('이 시간엔 자야 해요…', 'sleepy', 'sleep');
      if ((wk === 0 || wk === 6) && h < 18 && Math.random() < 0.5) return show('주말에도 공부해요? 멋져요', 'proud');
      if (h >= 5 && h < 11) return show('좋은 아침이에요!');
      if (h >= 11 && h < 14) return show('점심은 먹었어요?');
      if (h >= 14 && h < 18) return show('오후도 힘내요!');
      if (h >= 18 && h < 22) return show('저녁 공부 시작!', 'determined');
      return show('늦게까지 대단해요', 'proud');
    };
    // 트랙패드·마우스로 가리키면 눈으로 따라봄 (누르지 않아도)
    let eyeT = 0, eyeAt = 0;
    box.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || held || sleeping || fly || mood !== 'normal') return;
      const now = performance.now(); if (now - eyeAt < 60) return; eyeAt = now;
      const p = pt(e), dx = p.x - R.x, dy = p.y - (R.y - 10 * R.u), d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / (120 * R.u));
      face.innerHTML = FACES.normal((dx / d) * 4.5 * k, (dy / d) * 4 * k);
      clearTimeout(eyeT); eyeT = setTimeout(() => { if (mood === 'normal' && !held) face.innerHTML = FACES.normal(); }, 1500);
    });
    // 화면 밖·앱 내림·스크롤 중엔 움직임 멈춤
    let io = null;
    if (typeof IntersectionObserver !== 'undefined') { io = new IntersectionObserver((es) => { for (const e of es) w.classList.toggle('ik-off', !e.isIntersecting); }); io.observe(box); }
    let qT = 0;
    const onScroll = (e) => { if (!e.target || e.target.nodeType !== 1 || !e.target.contains(box)) return; w.classList.add('ik-quiet'); clearTimeout(qT); qT = setTimeout(() => w.classList.remove('ik-quiet'), 400); };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => layout()); ro.observe(box); } else addEventListener('resize', layout);
    const api = {
      el: w, look,
      stop() { alive = false; ls.set('inkuLast', Date.now()); clearTimeout(actT); clearTimeout(eyeT); ground.remove(); clearTimeout(idleT); clearTimeout(zT); clearTimeout(moodT); clearTimeout(sayT); cancelAnimationFrame(fly); if (io) io.disconnect(); if (ro) ro.disconnect(); document.removeEventListener('scroll', onScroll, { capture: true }); if (cur === api) cur = null; },
      state: () => ({ mood, held: !!held, sleeping, x: R.x, y: R.y, floor: R.floor, fx: R.fx, u: R.u, aff: aff(), sulk: !!sulk, annoyed }),
      // 시험용: 감정·혼자 놀기 바로 해 보기
      test: { face: (m) => setFace(m), idle: (k) => { const o = Math.random; Math.random = () => IDLE.indexOf(k) / IDLE.length + 0.001; try { idleAct(); } finally { Math.random = o; } }, tap: (ax, ay) => tap({ x: R.x + ax * R.u, y: R.y + ay * R.u }), greet },
    };
    cur = api;
    setFace('normal'); layout(); poke(); greet(); schedule();
    if (reduce()) w.classList.add('ik-still');
    // 처음 한 번: 만질 수 있다고 알려 줌
    if (!ls.get('inkuTouchHint', false)) setTimeout(() => { if (alive && w.isConnected) { ls.set('inkuTouchHint', true); talk('저를 눌러 보세요!', 2400); } }, 1200);
    // 보관함을 다시 그려 배너가 빠지면 정리
    const gone = setInterval(() => { if (!w.isConnected) { clearInterval(gone); api.stop(); } }, 4000);
    return api;
  }
  window.__inkuLive = live;
  window.__inku = () => cur;
})();
