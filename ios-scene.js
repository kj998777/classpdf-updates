// 계절 배너 속 물건과 놀기 (12/10 사용자 '다른 애니메이션들 상호작용도 잉쿠처럼 디테일하게')
// 누른 자리가 그림의 무엇인지(가지·나무·창문·가로등·바다·하늘…) 보고 그것에 맞게 반응. 배너 그림(영상)은 그대로 두고 위에 한 겹 더 그림.
//  봄    : 가지를 끌면 가지가 출렁이며(용수철) 꽃잎이 흩날림 · 꽃을 누르면 그 꽃에서 꽃잎이 팔랑팔랑 · 꾹 누르면 꽃바람
//  여름  : 바다를 누르면 물보라·물결, 끌면 물살 · 해를 누르면 반짝 · 하늘을 누르면 갈매기가 날아감 · 모래를 누르면 발자국
//  가을  : 나무를 누르면 그 나무에서 은행잎이 떨어짐 · 땅을 끌면 낙엽이 바람에 휘날림 · 벤치에 잎 하나 내려앉음
//  겨울  : 창문을 누르면 불이 꺼졌다 켜짐 · 집을 누르면 굴뚝 연기 · 나무를 누르면 눈이 털려 떨어짐 · 하늘을 끌면 눈보라 · 달이 빛남
//  장마  : 가로등을 누르면 꺼졌다 켜짐 · 물웅덩이·길을 누르면 물결과 튀는 물 · 우산을 누르면 빗물이 털림 · 하늘을 끌면 빗줄기가 바람에 기울어짐
//  새벽  : 스탠드를 누르면 방 불이 꺼졌다 켜짐 · 머그잔을 누르면 김이 모락 · 창문을 누르면 별똥별 · 책을 누르면 종이가 날림 · 종이를 누르면 연필 낙서
//  불꽃  : 하늘을 누르면 그 자리로 폭죽이 올라가 터짐(물에 비침) · 끌면 불꽃놀이 막대 · 꾹 누르면 연달아 · 두 사람을 누르면 하트
// 그림 좌표는 배너 원본(1128×220) 기준 — 배너는 오른쪽 맞춤으로 꽉 채워 보여 주므로 같은 방식으로 화면 좌표로 바꿈.
(function () {
  const ART = { w: 1128, h: 220 };
  const reduce = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const near = (p, q, r) => Math.hypot(p.x - q.x, p.y - q.y) <= r;
  const inBox = (p, x0, y0, x1, y1) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;

  function live(box, media, sk) {
    const S = SCENES[sk]; if (!S || !box.animate) return null;
    const layer = document.createElement('div'); layer.className = 'scn'; box.appendChild(layer);
    let alive = 0;
    const M = { k: 1, left: 0, top: 0, W: 0, H: 0 };
    const layout = () => { const W = box.clientWidth, H = box.clientHeight; if (!W) return; M.W = W; M.H = H; M.k = Math.max(W / ART.w, H / ART.h); M.left = W - ART.w * M.k; M.top = (H - ART.h * M.k) / 2; for (const e of layer.querySelectorAll('.scn-cover')) if (e.__pl) e.__pl(); };
    layout();
    let ro = null; if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(layout); ro.observe(box); }
    const toArt = (p) => ({ x: (p.x - M.left) / M.k, y: (p.y - M.top) / M.k });
    const toBox = (x, y) => ({ x: M.left + x * M.k, y: M.top + y * M.k });
    const u = () => M.k; // 그림 1단위 = 화면 px

    // ---------- 조각 하나: 만들고 움직이고 끝나면 지움 ----------
    const part = (cls, x, y, frames, opt = {}) => {
      if (alive >= 80) return null;
      const e = document.createElement(opt.tag || 'i'); e.className = 'scn-p ' + cls;
      if (opt.html) e.innerHTML = opt.html;
      e.style.left = x + 'px'; e.style.top = y + 'px';
      if (opt.size) { e.style.width = opt.size + 'px'; e.style.height = (opt.h || opt.size) + 'px'; }
      if (opt.color) e.style.background = opt.color;
      if (opt.css) Object.assign(e.style, opt.css);
      layer.appendChild(e); alive++;
      const an = e.animate(frames, { duration: opt.dur || 1000, delay: opt.delay || 0, easing: opt.ease || 'linear', fill: 'backwards' });
      const done = () => { e.remove(); alive--; }; an.onfinish = done; an.oncancel = done;
      return e;
    };
    // 팔랑팔랑 떨어지기 (꽃잎·잎·눈): 좌우로 흔들리며, 뒤집히듯(가로 폭이 줄었다 늘었다), 바람(wind px)만큼 밀려감
    const flutter = (cls, x, y, o = {}) => {
      const D = o.dur || rnd(2200, 3400), fall = (o.fall != null ? o.fall : M.H - y + 24), wind = o.wind || 0, A = o.amp != null ? o.amp : rnd(8, 18) * Math.max(0.6, u());
      const f = rnd(1.2, 2.2), ph = rnd(0, 6.28), spin = o.spin != null ? o.spin : rnd(-260, 260), r0 = rnd(0, 360), flip = o.flip !== false;
      const fr = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, ease = t * (0.35 + 0.65 * t) ; // 처음엔 천천히
        const xx = wind * t + A * Math.sin(t * Math.PI * 2 * f + ph) - A * Math.sin(ph) + (o.vx || 0) * (1 - (1 - t) * (1 - t)) ;
        const yy = fall * (o.up ? t : (0.15 * t + 0.85 * ease)) - (o.up || 0) * Math.sin(Math.min(1, t * 2.2) * Math.PI / 2) * (1 - t);
        const sx = flip ? Math.max(0.2, Math.abs(Math.cos(t * Math.PI * 2 * f * 0.8 + ph))) : 1;
        fr.push({ transform: `translate(-50%,-50%) translate(${xx.toFixed(1)}px,${yy.toFixed(1)}px) rotate(${(r0 + spin * t).toFixed(0)}deg) scale(${(sx * (o.s || 1)).toFixed(2)},${(o.s || 1).toFixed(2)})`, opacity: i === 0 ? 0 : t > 0.82 ? (1 - t) / 0.18 : 1, offset: t });
      }
      return part(cls, x, y, fr, { dur: D, delay: o.delay || 0, size: o.size, h: o.h, color: o.color, html: o.html, tag: o.tag });
    };
    // 물결: 납작한 고리가 퍼짐 (원근감)
    const ripple = (x, y, o = {}) => {
      const n = o.n || 2;
      for (let i = 0; i < n; i++) part('scn-ring', x, y, [{ transform: 'translate(-50%,-50%) scale(.15,.06)', opacity: 0.9 }, { transform: `translate(-50%,-50%) scale(${(o.w || 1) * (1 + i * 0.45)},${(o.w || 1) * (1 + i * 0.45) * (o.flat || 0.34)})`, opacity: 0 }], { dur: (o.dur || 900) + i * 280, delay: i * 160, ease: 'cubic-bezier(.2,.6,.4,1)', size: 60 * u(), css: o.color ? { borderColor: o.color } : null });
    };
    // 튀는 방울: 위로 솟았다 떨어짐
    const splash = (x, y, o = {}) => {
      const n = o.n || 8;
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + rnd(-1.05, 1.05), sp = rnd(26, 52) * u() * (o.power || 1), dx = Math.cos(a) * sp, up = -Math.sin(a) * sp;
        const fr = []; for (let j = 0; j <= 8; j++) { const t = j / 8; fr.push({ transform: `translate(-50%,-50%) translate(${(dx * t).toFixed(1)}px,${(-up * t * 2 + up * 2 * t * t + (o.drop || 10) * u() * t * t).toFixed(1)}px) scale(${1 - t * 0.5})`, opacity: t > 0.75 ? (1 - t) * 4 : 1, offset: t }); }
        part('scn-drop', x, y, fr, { dur: rnd(520, 760), size: rnd(3, 6) * Math.max(0.8, u()), color: o.color });
      }
    };
    const glow = (x, y, r, color, o = {}) => part('scn-glow', x, y, [{ transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.15)', opacity: o.peak || 0.9, offset: 0.3 }, { transform: 'translate(-50%,-50%) scale(1.4)', opacity: 0 }], { dur: o.dur || 1400, ease: 'ease-out', size: r * 2, css: { background: `radial-gradient(circle, ${color} 0%, transparent 68%)` } });
    const twinkle = (x, y, o = {}) => part('scn-star', x, y, [{ transform: 'translate(-50%,-50%) scale(0) rotate(0deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1) rotate(45deg)', opacity: 1, offset: 0.4 }, { transform: 'translate(-50%,-50%) scale(0) rotate(90deg)', opacity: 0 }], { dur: o.dur || 900, delay: o.delay || 0, size: (o.size || 9) * Math.max(0.8, u()), color: o.color });
    // 그림 한 자리를 덮는 판 (불 끄기 등)
    const cover = (cls, x, y, w, h, css) => { const e = document.createElement('i'); e.className = 'scn-cover ' + cls; Object.assign(e.style, css || {}); layer.appendChild(e); const pl = () => { const a = toBox(x, y); e.style.left = a.x + 'px'; e.style.top = a.y + 'px'; e.style.width = w * u() + 'px'; e.style.height = h * u() + 'px'; }; pl(); e.__pl = pl; return e; };
    // 배너 그림 전체를 살짝 흔들기 (용수철) — 봄 가지처럼 그림의 한 점을 축으로
    const spring = { a: 0, v: 0, raf: 0, ox: 0, oy: 0 };
    const kick = (imp, ox, oy) => {
      if (reduce()) return;
      spring.v += imp; spring.ox = ox; spring.oy = oy;
      if (spring.raf) return;
      let last = performance.now();
      const step = (t) => {
        const dt = Math.min(0.033, (t - last) / 1000); last = t;
        spring.v += (-spring.a * 90 - spring.v * 4.2) * dt; spring.a += spring.v * dt;
        const o = toBox(spring.ox, spring.oy);
        media.style.transition = 'none'; media.style.transformOrigin = `${o.x}px ${o.y}px`;
        media.style.transform = `rotate(${spring.a.toFixed(3)}deg) scale(1.03)`;
        if (Math.abs(spring.a) < 0.01 && Math.abs(spring.v) < 0.02) { spring.raf = 0; media.style.transform = ''; media.style.transformOrigin = ''; return; }
        spring.raf = requestAnimationFrame(step);
      };
      spring.raf = requestAnimationFrame(step);
    };
    const nudge = (dx = 0, dy = 3) => { try { media.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px) scale(1.01)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' }); } catch {} };

    const ctx = { box, media, layer, part, flutter, ripple, splash, glow, twinkle, cover, kick, nudge, toArt, toBox, u, M, rnd, pick, near, inBox, state: {} };
    let press = null;
    const api = {
      tilt: !S.noTilt,
      down(p) {
        if (reduce() && !S.calm) return false;
        const a = toArt(p); press = { p, a, t: performance.now(), lp: p, la: a, moved: false, long: 0 };
        if (S.long) press.long = setTimeout(() => { if (press && !press.moved) { press.longFired = true; S.long(ctx, press.a, press.p); } }, 550);
        return S.down ? S.down(ctx, a, p, press) !== false : false;
      },
      move(p) {
        if (!press) return false;
        const a = toArt(p), dt = Math.max(8, performance.now() - (press.mt || press.t));
        const v = { x: (p.x - press.lp.x) / dt * 1000, y: (p.y - press.lp.y) / dt * 1000 };
        if (Math.hypot(p.x - press.p.x, p.y - press.p.y) > 8) { press.moved = true; clearTimeout(press.long); }
        const r = S.move ? S.move(ctx, a, p, v, press) !== false : false;
        press.lp = p; press.la = a; press.mt = performance.now();
        return r;
      },
      up(p) { if (!press) return; clearTimeout(press.long); const pr = press; press = null; if (S.up) S.up(ctx, p ? toArt(p) : pr.la, p || pr.lp, pr); },
      stop() { if (ro) ro.disconnect(); cancelAnimationFrame(spring.raf); layer.remove(); },
    };
    if (S.init) S.init(ctx);
    return api;
  }

  // ---------- 장면마다 ----------
  const SCENES = {};
  // 봄: 벚꽃 가지 (가지 뿌리 = 오른쪽 위 1128,20)
  const BLOSSOM = [[632, 107], [614, 98], [654, 76], [682, 92], [699, 66], [771, 60], [809, 42], [822, 62], [829, 43], [886, 59], [896, 46], [874, 58], [938, 46], [957, 45], [1020, 30], [996, 22], [1064, 36], [1061, 16], [834, 165], [808, 152], [855, 122], [922, 111], [950, 65], [943, 82], [713, 14], [743, 7], [768, 7], [764, 27], [781, 8], [809, 25], [1093, 147], [1088, 163], [1083, 106], [1063, 110], [1067, 66], [617, 161], [607, 173], [642, 159], [691, 106], [696, 116], [1106, 43], [974, 87], [938, 151], [913, 138]].map(([x, y]) => ({ x, y }));
  const PETAL = ['#FFFFFF', '#FFE3EA', '#FFF1F4', '#F9B9CB'];
  const petalAt = (c, b, n, o = {}) => { for (let i = 0; i < n; i++) { const q = c.toBox(b.x + c.rnd(-8, 8), b.y + c.rnd(-6, 6)); c.flutter('scn-petal', q.x, q.y, { size: c.rnd(7, 11) * Math.max(0.7, c.u()), h: c.rnd(9, 13) * Math.max(0.7, c.u()), color: c.pick(PETAL), wind: (o.wind || 0) + c.rnd(-30, 30), vx: o.vx || 0, delay: i * c.rnd(30, 90), dur: c.rnd(2600, 3800) }); } };
  const nearBlossoms = (a, r) => BLOSSOM.filter((b) => near(a, b, r));
  SCENES.spring = {
    noTilt: true,
    down(c, a) {
      const hit = nearBlossoms(a, 34);
      c.kick((a.x < 900 ? 1 : 0.5) * (a.y < 110 ? 1.6 : 1.1) * (Math.random() < 0.5 ? -1 : 1), 1128, 20);
      if (hit.length) { petalAt(c, hit[0], 4); if (hit[1]) petalAt(c, hit[1], 2); }
      else { const nb = nearBlossoms(a, 90)[0]; if (nb) petalAt(c, nb, 2); else { const q = c.toBox(a.x, a.y); for (let i = 0; i < 3; i++) c.flutter('scn-petal', q.x, q.y - 10, { size: 8, h: 10, color: c.pick(PETAL), wind: c.rnd(-40, 40), delay: i * 80 }); } }
    },
    move(c, a, p, v, pr) {
      // 끄는 속도만큼 가지가 출렁이고, 손가락 근처 꽃에서 꽃잎이 바람 방향으로
      c.kick(Math.max(-2.5, Math.min(2.5, -v.x / 900)), 1128, 20);
      const now = performance.now();
      if (now - (pr.pt || 0) > 70) { pr.pt = now; const nb = nearBlossoms(a, 40); if (nb.length) petalAt(c, c.pick(nb), 1, { wind: Math.max(-160, Math.min(160, v.x * 0.12)), vx: v.x * 0.05 }); }
    },
    long(c, a) { // 꽃바람: 가지 전체에서 꽃잎이 한꺼번에
      c.kick(3.2, 1128, 20);
      for (let i = 0; i < 22; i++) { const b = c.pick(BLOSSOM); setTimeout(() => petalAt(c, b, 1, { wind: c.rnd(-260, -120) }), i * 45); }
    },
  };
  // 여름: 바다(물결)·해·하늘·모래·배·튜브
  const SUN = { x: 1040, y: 52 }, BOAT = { x: 568, y: 115 }, RING = { x: 870, y: 203 };
  const isSand = (a) => a.y > 186 + Math.max(0, (900 - a.x) * 0.25) || (a.x > 650 && a.y > 196);
  const gull = (c, q, dir) => {
    const s = Math.max(0.8, c.u()) * 1.15;
    const html = `<svg viewBox="-14 -8 28 14"><g class="scn-wing"><path d="M-12 0 q6 -9 12 0 q6 -9 12 0" fill="none" stroke="#2C6E86" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
    const dx = dir * c.rnd(260, 420) * s, dy = -c.rnd(30, 70) * s;
    c.part('scn-gull', q.x, q.y, [{ transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${dx * 0.15}px,${dy * 0.3}px) scale(1)`, opacity: 1, offset: 0.12 }, { transform: `translate(-50%,-50%) translate(${dx * 0.6}px,${dy * 0.7}px) scale(.9)`, opacity: 1, offset: 0.7 }, { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(.7)`, opacity: 0 }], { dur: c.rnd(2400, 3200), ease: 'cubic-bezier(.3,.1,.6,1)', size: 28 * s, h: 14 * s, html, css: { borderRadius: 0 } });
  };
  SCENES.summer = {
    down(c, a, p) {
      const q = p;
      if (near(a, SUN, 40)) { const s = c.toBox(SUN.x, SUN.y); c.glow(s.x, s.y, 80 * c.u(), 'rgba(255,224,131,.95)', { dur: 1600 }); c.part('scn-rays', s.x, s.y, [{ transform: 'translate(-50%,-50%) rotate(0deg) scale(.7)', opacity: 0 }, { transform: 'translate(-50%,-50%) rotate(40deg) scale(1)', opacity: 0.9, offset: 0.3 }, { transform: 'translate(-50%,-50%) rotate(110deg) scale(1.15)', opacity: 0 }], { dur: 1700, ease: 'ease-out', size: 130 * c.u() }); return; }
      if (near(a, BOAT, 26)) { const b = c.toBox(BOAT.x, BOAT.y + 18); c.ripple(b.x, b.y, { n: 3, w: 1.3 }); c.splash(b.x - 14 * c.u(), b.y, { n: 5, color: '#FFFFFF', power: 0.7 }); return; }
      if (near(a, RING, 20)) { const b = c.toBox(RING.x, RING.y); c.ripple(b.x, b.y, { n: 2, w: 0.9 }); c.splash(b.x, b.y - 4, { n: 6, color: '#FFFFFF', power: 0.8 }); c.nudge(0, 2); return; }
      if (a.y < 118) { gull(c, q, a.x < 820 ? 1 : -1); return; }
      if (isSand(a)) { // 모래: 폭 파이고 발자국 둘
        for (let i = 0; i < 7; i++) c.part('scn-sand', q.x, q.y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-22, 22)}px,${c.rnd(-18, -4)}px)`, opacity: 0 }], { dur: c.rnd(450, 700), ease: 'ease-out', size: c.rnd(3, 5) });
        for (let i = 0; i < 2; i++) c.part('scn-foot', q.x + (i ? 9 : -5) * c.u(), q.y + (i ? -8 : 4) * c.u(), [{ opacity: 0 }, { opacity: 0.55, offset: 0.1 }, { opacity: 0.55, offset: 0.7 }, { opacity: 0 }], { dur: 2600, delay: i * 220, size: 7 * c.u(), h: 11 * c.u() });
        return;
      }
      c.ripple(q.x, q.y, { n: 3 }); c.splash(q.x, q.y, { n: 9, color: '#FFFFFF' });
    },
    move(c, a, p, v, pr) {
      const now = performance.now(); if (now - (pr.pt || 0) < 55) return; pr.pt = now;
      if (a.y >= 118 && !isSand(a)) { c.part('scn-foam', p.x, p.y, [{ transform: 'translate(-50%,-50%) scale(.6)', opacity: 0.9 }, { transform: `translate(-50%,-50%) translate(${-v.x * 0.04}px,4px) scale(1.6,1.1)`, opacity: 0 }], { dur: 900, ease: 'ease-out', size: 14 * Math.max(0.8, c.u()), h: 6 * Math.max(0.8, c.u()) }); if (Math.random() < 0.3) c.ripple(p.x, p.y, { n: 1, w: 0.7 }); }
      else if (a.y < 118 && Math.random() < 0.08) gull(c, p, v.x >= 0 ? 1 : -1);
    },
  };
  // 가을: 은행나무 다섯 그루 · 땅 · 벤치
  const TREES = [{ x: 642, y: 95, r: 40 }, { x: 735, y: 90, r: 50 }, { x: 840, y: 92, r: 48 }, { x: 912, y: 105, r: 34 }, { x: 1090, y: 80, r: 48 }];
  const LEAF = ['#F2B33D', '#E8962A', '#D9702A', '#F6C85A', '#C9542A'];
  const leafHtml = (col) => `<svg viewBox="-12 -12 24 26"><path d="M0 11 C-1 5 -2 3 -11 -2 C-10 -9 -4 -12 -0.5 -7 C3 -12 10 -9 11 -2 C2 3 1 5 0 11Z" fill="${col}"/><path d="M0 11 L0 15" stroke="#9A5A1E" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  const leafFall = (c, x, y, o = {}) => { const s = c.rnd(11, 16) * Math.max(0.7, c.u()); c.flutter('scn-leaf', x, y, { size: s, h: s * 1.08, html: leafHtml(c.pick(LEAF)), wind: o.wind != null ? o.wind : c.rnd(-50, 50), delay: o.delay || 0, dur: o.dur || c.rnd(2300, 3300), up: o.up, fall: o.fall, vx: o.vx, spin: c.rnd(-320, 320), tag: 'i' }); };
  SCENES.autumn = {
    down(c, a, p) {
      const t = TREES.find((t) => near(a, t, t.r + 8));
      if (t) { // 그 나무 잎이 우수수
        c.nudge(c.rnd(-2, 2), 1.5);
        const n = 7 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) { const an = c.rnd(0, 6.28), rr = c.rnd(0.2, 0.95) * t.r; const q = c.toBox(t.x + Math.cos(an) * rr, t.y + Math.sin(an) * rr * 0.8); leafFall(c, q.x, q.y, { delay: i * c.rnd(40, 110) }); }
        return;
      }
      if (inBox(a, 962, 150, 1042, 186)) { const q = c.toBox(1000, 120); leafFall(c, q.x, q.y, { fall: 46 * c.u(), wind: 10, dur: 2600 }); return; } // 벤치에 한 잎
      if (a.y > 175) { for (let i = 0; i < 6; i++) leafFall(c, p.x + c.rnd(-14, 14), p.y, { up: c.rnd(40, 80) * c.u(), fall: c.rnd(-10, 20), wind: c.rnd(-60, 60), dur: c.rnd(1300, 1900), delay: i * 30 }); return; }
      for (let i = 0; i < 4; i++) leafFall(c, p.x, p.y, { wind: c.rnd(80, 200) * (a.x < 850 ? 1 : -1), delay: i * 70 });
    },
    move(c, a, p, v, pr) { // 바람: 끄는 방향으로 잎이 휘날림
      const now = performance.now(); if (now - (pr.pt || 0) < 60) return; pr.pt = now;
      leafFall(c, p.x, p.y, { wind: Math.max(-260, Math.min(260, v.x * 0.25)), vx: v.x * 0.06, up: a.y > 170 ? c.rnd(20, 50) * c.u() : 0, dur: c.rnd(1500, 2300) });
    },
  };
  // 겨울: 창문·집·굴뚝·달·소나무
  const WIN = { x: 854, y: 150, w: 26, h: 26 }, CHIM = { x: 911, y: 88 }, MOON = { x: 1010, y: 36 };
  const PINES = [{ x: 618, y: 132, r: 22 }, { x: 668, y: 128, r: 28 }, { x: 718, y: 120, r: 34 }, { x: 765, y: 138, r: 22 }, { x: 1058, y: 125, r: 30 }, { x: 1097, y: 142, r: 20 }];
  const snow = (c, x, y, o = {}) => c.flutter('scn-snow', x, y, { size: c.rnd(3, 6) * Math.max(0.8, c.u()), amp: c.rnd(4, 10), flip: false, spin: 0, wind: o.wind != null ? o.wind : c.rnd(-30, 30), dur: o.dur || c.rnd(2000, 3200), delay: o.delay || 0, fall: o.fall, up: o.up, vx: o.vx });
  SCENES.winter = {
    init(c) { c.state.off = false; },
    down(c, a, p) {
      if (inBox(a, WIN.x - 6, WIN.y - 6, WIN.x + WIN.w + 6, WIN.y + WIN.h + 6)) { // 창문 불 끄기·켜기
        const st = c.state;
        if (!st.cov) st.cov = c.cover('scn-win', WIN.x - 2, WIN.y - 2, WIN.w + 4, WIN.h + 4, { background: '#1E2742', borderRadius: '3px' });
        st.off = !st.off; st.cov.classList.toggle('on', st.off);
        if (!st.off) { const g = c.toBox(WIN.x + 13, WIN.y + 13); c.glow(g.x, g.y, 46 * c.u(), 'rgba(255,217,138,.9)', { dur: 1200 }); }
        return;
      }
      if (inBox(a, 830, 92, 945, 192)) { // 집·굴뚝: 연기가 퐁퐁
        const q = c.toBox(CHIM.x, CHIM.y);
        for (let i = 0; i < 4; i++) c.part('scn-smoke', q.x, q.y, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${4 * c.u()}px,${-14 * c.u()}px) scale(.9)`, opacity: 0.65, offset: 0.25 }, { transform: `translate(-50%,-50%) translate(${c.rnd(14, 26) * c.u()}px,${-52 * c.u()}px) scale(2.2)`, opacity: 0 }], { dur: 2000, delay: i * 260, ease: 'ease-out', size: 10 * c.u() });
        return;
      }
      if (near(a, MOON, 32)) { const m = c.toBox(MOON.x, MOON.y); c.glow(m.x, m.y, 70 * c.u(), 'rgba(243,235,210,.85)', { dur: 1800 }); for (let i = 0; i < 6; i++) { const an = c.rnd(0, 6.28), rr = c.rnd(36, 60) * c.u(); c.twinkle(m.x + Math.cos(an) * rr, m.y + Math.sin(an) * rr * 0.7, { delay: i * 120, color: '#F3EBD2' }); } return; }
      const t = PINES.find((t) => near(a, t, t.r));
      if (t) { c.nudge(c.rnd(-1.5, 1.5), 1); for (let i = 0; i < 12; i++) { const q = c.toBox(t.x + c.rnd(-t.r * 0.6, t.r * 0.6), t.y - t.r * c.rnd(0.1, 0.9)); snow(c, q.x, q.y, { fall: c.rnd(30, 60) * c.u() + (190 - t.y) * c.u() * 0.5, dur: c.rnd(900, 1500), wind: c.rnd(-12, 12), delay: i * 25 }); } return; }
      if (a.y > 182) { for (let i = 0; i < 10; i++) snow(c, p.x, p.y, { up: c.rnd(20, 45) * c.u(), fall: c.rnd(0, 12), wind: c.rnd(-40, 40), dur: c.rnd(800, 1200), delay: i * 15 }); return; }
      for (let i = 0; i < 8; i++) { const an = (i / 8) * 6.28; snow(c, p.x + Math.cos(an) * 6, p.y + Math.sin(an) * 6, { wind: Math.cos(an) * 50, fall: c.rnd(40, 90) * c.u(), dur: c.rnd(1400, 2200) }); }
    },
    move(c, a, p, v, pr) { // 눈보라: 손가락 따라 눈송이가 휘몰아침
      const now = performance.now(); if (now - (pr.pt || 0) < 45) return; pr.pt = now;
      for (let i = 0; i < 2; i++) snow(c, p.x + c.rnd(-12, 12), p.y + c.rnd(-10, 10), { wind: Math.max(-240, Math.min(240, v.x * 0.22)), vx: v.x * 0.05, fall: c.rnd(30, 80) * c.u(), dur: c.rnd(1200, 2000) });
    },
  };
  // 장마: 가로등·우산·물웅덩이·길
  const LAMP = { x: 728, y: 85 }, UMB = { x: 960, y: 128 }, PUD = [{ x: 650, y: 207 }, { x: 820, y: 207 }, { x: 1050, y: 207 }];
  SCENES.rain = {
    init(c) { c.state.off = false; },
    down(c, a, p) {
      if (near(a, LAMP, 30) || inBox(a, 698, 85, 710, 205)) { // 가로등 끄기·켜기 (깜빡이며)
        const st = c.state;
        if (!st.cov) st.cov = c.cover('scn-lampoff', LAMP.x - 27, LAMP.y - 27, 54, 54, { borderRadius: '50%' });
        st.off = !st.off;
        const l = c.toBox(LAMP.x, LAMP.y);
        if (st.off) { st.cov.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0.3 }, { opacity: 1 }], { duration: 420, fill: 'forwards' }); }
        else { st.cov.animate([{ opacity: 1 }, { opacity: 0.2 }, { opacity: 0.8 }, { opacity: 0 }], { duration: 520, fill: 'forwards' }); c.glow(l.x, l.y, 60 * c.u(), 'rgba(255,232,150,.9)', { dur: 1300 }); }
        return;
      }
      if (inBox(a, 900, 106, 1020, 150)) { // 우산: 빗물이 가장자리에서 후드득
        c.nudge(0, 1);
        for (let i = 0; i < 12; i++) { const x = c.rnd(905, 1015), q = c.toBox(x, 147); c.part('scn-raindrop', q.x, q.y, [{ transform: 'translate(-50%,-50%) translateY(0) scaleY(.6)', opacity: 0 }, { transform: 'translate(-50%,-50%) translateY(4px) scaleY(1)', opacity: 1, offset: 0.15 }, { transform: `translate(-50%,-50%) translate(${(x < 960 ? -1 : 1) * c.rnd(4, 14)}px, ${c.rnd(40, 60) * c.u()}px) scaleY(1.4)`, opacity: 0 }], { dur: c.rnd(500, 750), delay: i * 30, ease: 'cubic-bezier(.5,0,.9,.6)', size: 2.4 * Math.max(1, c.u()), h: 8 * Math.max(1, c.u()) }); }
        return;
      }
      if (a.y > 185) { const pd = PUD.find((d) => Math.abs(a.x - d.x) < 40); const q = pd ? c.toBox(pd.x, pd.y) : p; c.ripple(q.x, q.y, { n: 3, w: pd ? 1.1 : 0.8, color: 'rgba(227,237,239,.9)' }); c.splash(q.x, q.y, { n: 7, color: '#E3EDEF', power: 0.8 }); return; }
      // 하늘·건물: 그 자리에 빗방울이 맺혀 흘러내림
      for (let i = 0; i < 5; i++) c.part('scn-raindrop', p.x + c.rnd(-16, 16), p.y + c.rnd(-10, 10), [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0.9, offset: 0.2 }, { transform: `translate(-50%,-50%) translateY(${c.rnd(26, 50) * c.u()}px) scaleY(1.3)`, opacity: 0 }], { dur: c.rnd(900, 1400), delay: i * 60, ease: 'cubic-bezier(.6,0,.9,.6)', size: 3 * Math.max(1, c.u()), h: 6 * Math.max(1, c.u()) });
    },
    move(c, a, p, v, pr) { // 바람: 빗줄기가 끄는 쪽으로 기울어 쏟아짐
      const now = performance.now(); if (now - (pr.pt || 0) < 40) return; pr.pt = now;
      const ang = Math.max(-38, Math.min(38, -v.x * 0.03));
      for (let i = 0; i < 3; i++) {
        const x = p.x + c.rnd(-60, 60), y = c.rnd(-10, c.M.H * 0.4), L = c.M.H * c.rnd(0.6, 1);
        c.part('scn-streak', x, y, [{ transform: `rotate(${ang}deg) translateY(0)`, opacity: 0 }, { transform: `rotate(${ang}deg) translateY(${L * 0.3}px)`, opacity: 0.8, offset: 0.2 }, { transform: `rotate(${ang}deg) translateY(${L}px)`, opacity: 0 }], { dur: c.rnd(380, 560), size: 1.6, h: 14 * Math.max(1, c.u()) });
      }
    },
  };
  // 새벽: 스탠드·머그잔·창문·책·종이
  const DLAMP = { x: 1045, y: 95 }, MUG = { x: 1092, y: 172 }, PAPER = { x: 950, y: 180 };
  SCENES.dawn = {
    init(c) { c.state.dark = false; },
    down(c, a, p) {
      if (near(a, DLAMP, 28) || inBox(a, 990, 80, 1070, 186) && a.x > 990 + (186 - a.y) * 0.2 && a.x < 1075) { // 스탠드: 방 불 끄기·켜기 (창밖 하늘만 밝게 남음)
        const st = c.state;
        if (!st.veil) st.veil = c.cover('scn-veil', 650, 25, 250, 130, { borderRadius: '6px' }); // 창문만 남기고 어둡게 (둘레 그림자)
        st.dark = !st.dark; st.veil.classList.toggle('on', st.dark);
        if (!st.dark) { const l = c.toBox(DLAMP.x, DLAMP.y); c.glow(l.x, l.y + 30 * c.u(), 90 * c.u(), 'rgba(255,230,168,.8)', { dur: 1100 }); }
        else { for (let i = 0; i < 7; i++) { const q = c.toBox(c.rnd(665, 885), c.rnd(32, 80)); c.twinkle(q.x, q.y, { delay: 200 + i * 140, color: '#FFFFFF', dur: 1400 }); } }
        return;
      }
      if (near(a, MUG, 18)) { const q = c.toBox(MUG.x - 4, MUG.y - 16); for (let i = 0; i < 3; i++) c.part('scn-steam', q.x + (i - 1) * 6 * c.u(), q.y, [{ transform: 'translate(-50%,-100%) scale(.6,.4)', opacity: 0 }, { transform: `translate(-50%,-100%) translate(${c.rnd(-3, 3)}px,${-10 * c.u()}px) scale(1,1)`, opacity: 0.8, offset: 0.35 }, { transform: `translate(-50%,-100%) translate(${c.rnd(-8, 8)}px,${-34 * c.u()}px) scale(1.3,1.4)`, opacity: 0 }], { dur: 1800, delay: i * 220, ease: 'ease-out', size: 8 * c.u(), h: 22 * c.u() }); return; }
      if (inBox(a, 650, 25, 900, 155)) { // 창문: 별똥별
        const s = c.toBox(c.rnd(700, 860), c.rnd(30, 60)), dx = -c.rnd(60, 110) * c.u(), dy = c.rnd(26, 44) * c.u();
        c.part('scn-meteor', s.x, s.y, [{ transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) translateX(0) scaleX(.2)`, opacity: 0 }, { transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) translateX(${Math.hypot(dx, dy) * 0.5}px) scaleX(1)`, opacity: 1, offset: 0.4 }, { transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) translateX(${Math.hypot(dx, dy)}px) scaleX(.4)`, opacity: 0 }], { dur: 800, ease: 'ease-in', size: 34 * c.u(), h: 2 });
        c.twinkle(p.x, p.y, { color: '#FFFFFF' }); return;
      }
      if (inBox(a, 515, 135, 620, 188)) { // 책: 종이가 팔랑
        for (let i = 0; i < 4; i++) { const q = c.toBox(c.rnd(530, 600), 142); c.flutter('scn-sheet', q.x, q.y, { size: 9 * c.u(), h: 12 * c.u(), up: c.rnd(30, 55) * c.u(), fall: c.rnd(10, 40) * c.u(), wind: c.rnd(-50, 50), dur: c.rnd(1400, 2000), delay: i * 90 }); }
        c.nudge(0, 1.5); return;
      }
      if (near(a, PAPER, 34)) { // 종이: 연필 낙서가 쓱
        const q = c.toBox(PAPER.x - 30, PAPER.y - 4), w = 46 * c.u();
        const html = `<svg viewBox="0 0 46 10"><path d="M1 7 q4 -7 7 -1 t7 0 t7 -1 t7 1 t7 -2 t7 1" fill="none" stroke="#6A56C8" stroke-width="1.6" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" from="1" to="0" dur="0.7s" fill="freeze"/></path></svg>`;
        c.part('scn-scribble', q.x, q.y, [{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { dur: 2600, size: w, h: 10 * c.u(), html, css: { borderRadius: 0 } });
        return;
      }
      for (let i = 0; i < 3; i++) c.twinkle(p.x + c.rnd(-18, 18), p.y + c.rnd(-12, 12), { delay: i * 120, color: '#FBC98E' });
    },
    move(c, a, p, v, pr) { const now = performance.now(); if (now - (pr.pt || 0) < 80) return; pr.pt = now; c.twinkle(p.x, p.y, { color: '#B9B2E0', size: 7 }); },
  };
  // 불꽃놀이: 누른 자리로 폭죽 · 끌면 불꽃 막대 · 꾹 누르면 연달아 · 두 사람에게 하트
  const FW = ['#FF8FA3', '#FFD98A', '#9FD8FF', '#C6A6FF', '#8FF0C8'];
  const firework = (c, x, y, o = {}) => {
    const base = c.M.H * 0.8, col = o.col || c.pick(FW), col2 = c.pick(FW), up = Math.max(30, base - y);
    // 올라가는 불씨 + 꼬리
    c.part('scn-rocket', x, base, [{ transform: 'translate(-50%,-50%) translateY(0)', opacity: 1 }, { transform: `translate(-50%,-50%) translateY(${-up}px)`, opacity: 1, offset: 0.95 }, { transform: `translate(-50%,-50%) translateY(${-up}px)`, opacity: 0 }], { dur: 520, ease: 'cubic-bezier(.2,.6,.4,1)', size: 4, color: col });
    c.part('scn-trail', x, base, [{ transform: 'translate(-50%,0) scaleY(0)', opacity: 0.7 }, { transform: `translate(-50%,0) translateY(${-up}px) scaleY(1)`, opacity: 0.5, offset: 0.9 }, { transform: `translate(-50%,0) translateY(${-up}px) scaleY(0)`, opacity: 0 }], { dur: 560, ease: 'cubic-bezier(.2,.6,.4,1)', size: 2, h: 26, css: { background: `linear-gradient(${col}, transparent)` } });
    setTimeout(() => {
      c.glow(x, y, 46 * Math.max(0.8, c.u()), 'rgba(255,255,255,.95)', { dur: 500, peak: 1 });
      const n = o.n || 18, R = (o.r || c.rnd(42, 64)) * Math.max(0.7, c.u());
      for (let i = 0; i < n; i++) {
        const an = (i / n) * 6.28 + c.rnd(-0.08, 0.08), r = R * c.rnd(0.85, 1.05), cc = i % 3 === 0 ? col2 : col;
        const fr = []; for (let j = 0; j <= 8; j++) { const t = j / 8, e = 1 - Math.pow(1 - t, 3); fr.push({ transform: `translate(-50%,-50%) translate(${(Math.cos(an) * r * e).toFixed(1)}px,${(Math.sin(an) * r * e + 18 * t * t * Math.max(0.8, c.u())).toFixed(1)}px) scale(${1 - t * 0.6})`, opacity: t < 0.6 ? 1 : (1 - t) / 0.4 * (j % 2 ? 0.6 : 1), offset: t }); }
        c.part('scn-spark', x, y, fr, { dur: c.rnd(1200, 1600), size: c.rnd(3, 5), color: cc, css: { boxShadow: `0 0 6px ${cc}` } });
      }
      for (let i = 0; i < 6; i++) c.twinkle(x + c.rnd(-R, R), y + c.rnd(-R * 0.6, R), { delay: 500 + i * 90, color: '#FFFFFF', size: 6 });
      // 물에 비친 빛
      const wy = c.M.H * 0.86;
      for (let i = 0; i < 3; i++) c.part('scn-refl', x, wy + i * 6 * Math.max(0.8, c.u()), [{ transform: 'translate(-50%,-50%) scaleX(.3)', opacity: 0 }, { transform: 'translate(-50%,-50%) scaleX(1)', opacity: 0.7 - i * 0.18, offset: 0.25 }, { transform: 'translate(-50%,-50%) scaleX(.8)', opacity: 0 }], { dur: 1400, delay: i * 60, size: (44 - i * 10) * Math.max(0.8, c.u()), h: 3, color: col });
    }, 500);
  };
  SCENES.fire = {
    down(c, a, p) {
      if (a.x < 180 && a.y > 115) { for (let i = 0; i < 5; i++) c.part('scn-heart', p.x + c.rnd(-16, 16), p.y - 10, [{ transform: 'translate(-50%,-50%) rotate(-45deg) scale(.3)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-8, 8)}px,-14px) rotate(-45deg) scale(1)`, opacity: 1, offset: 0.3 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-20, 20)}px,-50px) rotate(-45deg) scale(.8)`, opacity: 0 }], { dur: 1300, delay: i * 90, ease: 'ease-out', size: 9 }); return; }
      if (a.y > 172) { c.ripple(p.x, p.y, { n: 2, color: c.pick(FW) }); return; }
    },
    up(c, a, p, pr) {
      if (pr.longFired || pr.moved) return;
      if (a.x < 180 && a.y > 115) return;
      if (a.y <= 172) firework(c, p.x, p.y);
    },
    move(c, a, p, v, pr) { // 불꽃 막대: 손끝에서 작은 불티
      const now = performance.now(); if (now - (pr.pt || 0) < 35) return; pr.pt = now;
      for (let i = 0; i < 2; i++) { const an = c.rnd(0, 6.28), r = c.rnd(8, 22), cc = c.pick(['#FFE9B8', '#FFD36E', '#FFFFFF']); c.part('scn-spark', p.x, p.y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${Math.cos(an) * r}px,${Math.sin(an) * r + 10}px) scale(.3)`, opacity: 0 }], { dur: c.rnd(380, 600), size: 3, color: cc, css: { boxShadow: `0 0 5px ${cc}` } }); }
    },
    long(c) { // 연달아 다섯 발
      for (let i = 0; i < 5; i++) setTimeout(() => firework(c, c.M.W * c.rnd(0.45, 0.95), c.M.H * c.rnd(0.18, 0.5)), i * 260);
    },
  };

  // ================= 시그니처·이야기 컬렉션 (12/10) =================
  const trail = (c, p, v, pr, cls, col, gap = 45) => { // 끄는 길에 작은 반짝이
    const now = performance.now(); if (now - (pr.pt || 0) < gap) return; pr.pt = now;
    c.twinkle(p.x + c.rnd(-6, 6), p.y + c.rnd(-6, 6), { color: col, size: c.rnd(5, 9), dur: c.rnd(700, 1000) });
  };
  const arcRing = (c, x, y, col, o = {}) => c.part('scn-arc', x, y, [{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.95 }, { transform: `translate(-50%,-50%) scale(${o.s || 1})`, opacity: 0 }], { dur: o.dur || 1100, delay: o.delay || 0, ease: 'cubic-bezier(.2,.6,.4,1)', size: (o.r || 80) * c.u() * 2, h: (o.r || 80) * c.u(), css: { borderColor: col } });
  const comet = (c, x, y, ang, len, col = '#FFFFFF', dur = 900) => c.part('scn-meteor', x, y, [{ transform: `rotate(${ang}deg) translateX(0) scaleX(.2)`, opacity: 0 }, { transform: `rotate(${ang}deg) translateX(${len * 0.45}px) scaleX(1)`, opacity: 1, offset: 0.35 }, { transform: `rotate(${ang}deg) translateX(${len}px) scaleX(.3)`, opacity: 0 }], { dur, ease: 'ease-in', size: 46 * Math.max(0.8, c.u()), h: 2, css: { background: `linear-gradient(90deg, transparent, ${col})` } });
  const sheet = (c, x, y, o = {}) => c.flutter('scn-sheet', x, y, { size: 9 * Math.max(0.8, c.u()), h: 12 * Math.max(0.8, c.u()), up: o.up != null ? o.up : c.rnd(26, 50) * c.u(), fall: o.fall != null ? o.fall : c.rnd(30, 70) * c.u(), wind: o.wind != null ? o.wind : c.rnd(-60, 60), dur: o.dur || c.rnd(1500, 2300), delay: o.delay || 0, color: o.color });
  const dimToggle = (c, cls, x, y, w, h, css) => { const st = c.state; if (!st.dim) st.dim = c.cover(cls, x, y, w, h, css); st.off = !st.off; st.dim.classList.toggle('on', st.off); return st.off; };
  // 아르데코: 부채(900,214) · 위 테두리 · 기둥
  SCENES.deco = {
    down(c, a, p) {
      const g = c.toBox(900, 214);
      if (Math.hypot(a.x - 900, a.y - 214) < 70) { // 부채 가운데: 빛이 왼쪽에서 오른쪽으로 부채살을 따라 켜짐
        c.glow(g.x, g.y - 20 * c.u(), 120 * c.u(), 'rgba(232,207,149,.85)', { dur: 1600 });
        for (let i = 0; i <= 12; i++) { const an = Math.PI + i * Math.PI / 12, r = 150 * c.u(); c.twinkle(g.x + Math.cos(an) * r, g.y + Math.sin(an) * r, { delay: i * 70, color: '#FFF3D2', size: 10 }); }
        arcRing(c, g.x, g.y, 'rgba(232,207,149,.9)', { r: 110, s: 1.5, dur: 1300 }); return;
      }
      if (Math.hypot(a.x - 900, a.y - 214) < 205 && a.y < 214) { // 부채살 위: 그 살을 따라 빛이 달려 나감
        const an = Math.atan2(a.y - 214, a.x - 900);
        for (let i = 0; i < 6; i++) { const r = (66 + i * 24) * c.u(); c.twinkle(g.x + Math.cos(an) * r, g.y + Math.sin(an) * r, { delay: i * 60, color: '#FFF3D2', size: 8 }); }
        return;
      }
      arcRing(c, p.x, p.y + 20 * c.u(), 'rgba(201,164,92,.9)', { r: 30, s: 1.4 });
      for (let i = 0; i < 5; i++) c.twinkle(p.x + c.rnd(-24, 24), p.y + c.rnd(-18, 18), { delay: i * 80, color: '#E8CF95' });
    },
    move(c, a, p, v, pr) { // 금박 조각이 흩날림
      const now = performance.now(); if (now - (pr.pt || 0) < 50) return; pr.pt = now;
      const s = c.rnd(4, 7) * Math.max(0.8, c.u());
      c.flutter('scn-gold', p.x, p.y, { size: s, h: s * 0.8, wind: Math.max(-160, Math.min(160, v.x * 0.15)), fall: c.rnd(30, 70) * c.u(), dur: c.rnd(1300, 2000), amp: c.rnd(4, 10) });
    },
    long(c) { // 샴페인 거품: 금빛 방울이 바닥에서 보글보글
      for (let i = 0; i < 18; i++) { const x = c.M.W * c.rnd(0.45, 0.98), y = c.M.H; c.part('scn-bub', x, y, [{ transform: 'translate(-50%,-50%) translate(0,0) scale(.5)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-6, 6)}px,${-c.M.H * 0.3}px) scale(1)`, opacity: 0.9, offset: 0.3 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-14, 14)}px,${-c.M.H * c.rnd(0.7, 1)}px) scale(1.2)`, opacity: 0 }], { dur: c.rnd(1600, 2600), delay: i * 70, ease: 'cubic-bezier(.3,.2,.6,1)', size: c.rnd(4, 9) }); }
    },
  };
  // 대리석: 스탠드(931,86)·만년필·잉크병·유칼립투스
  SCENES.marble = {
    init(c) { c.state.off = false; },
    down(c, a, p) {
      if (inBox(a, 900, 44, 1050, 198) && (a.x > 990 || a.y < 100)) { // 스탠드: 불 끄기·켜기
        const off = dimToggle(c, 'scn-marbleoff', 0, 0, 1128, 220);
        if (!off) { const l = c.toBox(931, 100); c.glow(l.x, l.y + 30 * c.u(), 110 * c.u(), 'rgba(255,231,176,.9)', { dur: 1300 }); }
        return;
      }
      if (inBox(a, 730, 160, 912, 198)) { // 만년필·잉크병: 잉크 한 방울 → 노트에 펜글씨
        const n = c.toBox(744, 184);
        c.part('scn-ink', n.x, n.y, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.3 }, { transform: `translate(-50%,-50%) translateY(${10 * c.u()}px) scale(.8,1.2)`, opacity: 0 }], { dur: 700, ease: 'ease-in', size: 5 * Math.max(1, c.u()) });
        const q = c.toBox(780, 176), w = 60 * c.u();
        const html = `<svg viewBox="0 0 60 12"><path d="M2 9 c4 -8 8 -8 9 -2 s5 4 8 -3 s4 -4 6 2 s6 3 9 -4 c2 -4 6 -2 5 3 s6 2 10 -3" fill="none" stroke="#22314A" stroke-width="1.5" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" from="1" to="0" dur="0.9s" begin="0.25s" fill="freeze"/></path></svg>`;
        c.part('scn-scribble', q.x, q.y, [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { dur: 3200, size: w, h: 12 * c.u(), html, css: { borderRadius: 0 } });
        return;
      }
      if (inBox(a, 660, 60, 706, 198)) { for (let i = 0; i < 2; i++) { const q = c.toBox(682 + c.rnd(-10, 10), c.rnd(80, 120)); c.flutter('scn-leafy', q.x, q.y, { size: 9 * Math.max(0.8, c.u()), h: 6 * Math.max(0.8, c.u()), color: c.pick(['#8FA89A', '#7E998A', '#A3B9AC']), fall: (196 - 100) * c.u(), wind: c.rnd(-30, 30), delay: i * 200, css: null }); } return; }
      // 대리석 결 위: 빛이 비스듬히 스침
      c.part('scn-sheen', p.x, p.y, [{ transform: 'translate(-50%,-50%) rotate(-24deg) translateX(-60px) scaleX(.3)', opacity: 0 }, { transform: 'translate(-50%,-50%) rotate(-24deg) translateX(0) scaleX(1)', opacity: 0.8, offset: 0.4 }, { transform: 'translate(-50%,-50%) rotate(-24deg) translateX(60px) scaleX(.3)', opacity: 0 }], { dur: 900, ease: 'ease-out', size: 120 * Math.max(0.8, c.u()), h: 14 });
      for (let i = 0; i < 3; i++) c.twinkle(p.x + c.rnd(-20, 20), p.y + c.rnd(-12, 12), { delay: i * 90, color: '#E9D3A2', size: 7 });
    },
    move(c, a, p, v, pr) { trail(c, p, v, pr, 'gold', '#D9BE86', 55); },
  };
  // 천문대: 별 잇기 · 혼천의 · 달 · 망원경
  SCENES.midnight = {
    init(c) { c.state.last = null; },
    down(c, a, p) {
      const st = c.state;
      if (Math.hypot(a.x - 930, a.y - 100) < 66) { // 혼천의: 빛나며 작은 별들이 궤도를 돎
        const g = c.toBox(930, 100); c.glow(g.x, g.y, 110 * c.u(), 'rgba(201,211,232,.7)', { dur: 1600 });
        for (let i = 0; i < 8; i++) { const an0 = (i / 8) * 360; c.part('scn-orbit', g.x, g.y, [{ transform: `translate(-50%,-50%) rotate(${an0}deg) translateX(${62 * c.u()}px) scale(.3)`, opacity: 0 }, { transform: `translate(-50%,-50%) rotate(${an0 + 120}deg) translateX(${62 * c.u()}px) scale(1)`, opacity: 1, offset: 0.4 }, { transform: `translate(-50%,-50%) rotate(${an0 + 260}deg) translateX(${70 * c.u()}px) scale(.4)`, opacity: 0 }], { dur: 1800, ease: 'cubic-bezier(.3,.1,.5,1)', size: 4 }); }
        return;
      }
      if (Math.hypot(a.x - 640, a.y - 42) < 28) { const m = c.toBox(640, 42); c.glow(m.x, m.y, 60 * c.u(), 'rgba(215,222,238,.85)', { dur: 1500 }); return; }
      if (inBox(a, 1024, 120, 1100, 200)) { const t = c.toBox(1086, 126); comet(c, t.x, t.y, -150, 260 * c.u()); return; }
      // 별 찍기: 누른 자리에 별이 뜨고, 6초 안에 또 누르면 둘을 선으로 이음 (별자리 만들기)
      c.twinkle(p.x, p.y, { color: '#FFFFFF', size: 14, dur: 1400 });
      c.part('scn-dotstar', p.x, p.y, [{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.1 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.8 }, { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 }], { dur: 6500, size: 5 });
      const now = performance.now();
      if (st.last && now - st.last.t < 6000) {
        const dx = p.x - st.last.x, dy = p.y - st.last.y, L = Math.hypot(dx, dy);
        if (L > 6) c.part('scn-link', st.last.x, st.last.y, [{ transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) scaleX(0)`, opacity: 0.9 }, { transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) scaleX(1)`, opacity: 0.9, offset: 0.08 }, { transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) scaleX(1)`, opacity: 0.8, offset: 0.8 }, { transform: `rotate(${Math.atan2(dy, dx) * 57.3}deg) scaleX(1)`, opacity: 0 }], { dur: 6500, size: L, h: 1.2 });
      }
      st.last = { x: p.x, y: p.y, t: now };
    },
    move(c, a, p, v, pr) { trail(c, p, v, pr, 'star', '#FFFFFF', 40); },
    long(c) { for (let i = 0; i < 7; i++) setTimeout(() => comet(c, c.M.W * c.rnd(0.5, 1), c.M.H * c.rnd(0, 0.35), c.rnd(150, 165), c.rnd(160, 300) * c.u()), i * 180); },
  };
  // 도서관: 걸린 등 · 책장 · 사다리
  SCENES.library = {
    down(c, a, p) {
      for (const x of [690, 1000]) if (Math.hypot(a.x - x, a.y - 56) < 24) { const l = c.toBox(x, 60); c.glow(l.x, l.y + 30 * c.u(), 120 * c.u(), 'rgba(255,201,120,.8)', { dur: 1500 }); for (let i = 0; i < 6; i++) c.part('scn-mote', l.x + c.rnd(-40, 40) * c.u(), l.y + c.rnd(10, 60) * c.u(), [{ opacity: 0, transform: 'translate(-50%,-50%)' }, { opacity: 0.9, offset: 0.3, transform: 'translate(-50%,-50%) translateY(-4px)' }, { opacity: 0, transform: `translate(-50%,-50%) translate(${c.rnd(-10, 10)}px,-16px)` }], { dur: c.rnd(1400, 2200), delay: i * 90, size: 2.4 }); return; }
      if (inBox(a, 750, 16, 800, 218)) { c.nudge(1, 0); for (let i = 0; i < 6; i++) c.part('scn-mote', p.x + c.rnd(-10, 10), p.y, [{ opacity: 0, transform: 'translate(-50%,-50%)' }, { opacity: 0.8, offset: 0.2, transform: 'translate(-50%,-50%)' }, { opacity: 0, transform: `translate(-50%,-50%) translate(${c.rnd(-8, 8)}px,${c.rnd(20, 40)}px)` }], { dur: 1200, delay: i * 40, size: 2.2 }); return; }
      if (inBox(a, 560, 18, 1128, 200)) { // 책장: 종이가 팔랑 날리고 먼지가 폴폴
        for (let i = 0; i < 3; i++) sheet(c, p.x + c.rnd(-8, 8), p.y, { delay: i * 120, color: '#F7EEDC' });
        for (let i = 0; i < 6; i++) c.part('scn-mote', p.x + c.rnd(-14, 14), p.y + c.rnd(-6, 6), [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.5)' }, { opacity: 0.9, offset: 0.25, transform: 'translate(-50%,-50%) scale(1)' }, { opacity: 0, transform: `translate(-50%,-50%) translate(${c.rnd(-18, 18)}px,${c.rnd(-20, -6)}px)` }], { dur: c.rnd(1000, 1600), delay: i * 50, size: 2.4 });
        return;
      }
      for (let i = 0; i < 4; i++) c.twinkle(p.x + c.rnd(-20, 20), p.y + c.rnd(-14, 14), { delay: i * 90, color: '#FFE2A8', size: 7 });
    },
    move(c, a, p, v, pr) { const now = performance.now(); if (now - (pr.pt || 0) < 50) return; pr.pt = now; c.part('scn-mote', p.x, p.y, [{ opacity: 0.9, transform: 'translate(-50%,-50%)' }, { opacity: 0, transform: `translate(-50%,-50%) translate(${-v.x * 0.03 + c.rnd(-6, 6)}px,${c.rnd(-14, -4)}px)` }], { dur: c.rnd(800, 1300), size: c.rnd(2, 3.4) }); },
    long(c) { for (let i = 0; i < 16; i++) { const q = c.toBox(c.rnd(580, 1110), c.rnd(30, 180)); sheet(c, q.x, q.y, { delay: i * 70, wind: c.rnd(-160, -60), color: '#F7EEDC' }); } },
  };
  // 카페: 라떼 · 크루아상 · 창 · 화분 · 칠판
  SCENES.cafe = {
    down(c, a, p) {
      if (inBox(a, 830, 132, 900, 190)) { // 라떼: 김이 모락 + 하트가 몽글
        const q = c.toBox(860, 138);
        for (let i = 0; i < 3; i++) c.part('scn-steam', q.x + (i - 1) * 7 * c.u(), q.y, [{ transform: 'translate(-50%,-100%) scale(.6,.4)', opacity: 0 }, { transform: `translate(-50%,-100%) translate(${c.rnd(-3, 3)}px,${-10 * c.u()}px) scale(1,1)`, opacity: 0.85, offset: 0.35 }, { transform: `translate(-50%,-100%) translate(${c.rnd(-8, 8)}px,${-36 * c.u()}px) scale(1.3,1.4)`, opacity: 0 }], { dur: 1900, delay: i * 200, ease: 'ease-out', size: 9 * c.u(), h: 24 * c.u(), css: { background: 'linear-gradient(rgba(255,255,255,0), rgba(255,255,255,.85))' } });
        c.part('scn-heart', q.x, q.y - 6, [{ transform: 'translate(-50%,-50%) rotate(-45deg) scale(.3)', opacity: 0 }, { transform: 'translate(-50%,-50%) translateY(-14px) rotate(-45deg) scale(1)', opacity: 1, offset: 0.3 }, { transform: 'translate(-50%,-50%) translateY(-48px) rotate(-45deg) scale(.8)', opacity: 0 }], { dur: 1600, delay: 300, ease: 'ease-out', size: 9, css: { background: '#E58BA0' } });
        return;
      }
      if (inBox(a, 922, 150, 1002, 186)) { for (let i = 0; i < 9; i++) c.splash(p.x, p.y, { n: 1, color: c.pick(['#D98C3A', '#B9732E', '#ECB25E']), power: 0.7, drop: 16 }); c.nudge(0, 1); return; }
      if (inBox(a, 1046, 100, 1096, 186)) { for (let i = 0; i < 2; i++) { const q = c.toBox(1070 + c.rnd(-14, 14), 132); c.flutter('scn-leafy', q.x, q.y, { size: 7 * Math.max(0.8, c.u()), h: 12 * Math.max(0.8, c.u()), color: c.pick(['#6F9A6B', '#86AE7C']), fall: 48 * c.u(), wind: c.rnd(-30, 30), delay: i * 180 }); } return; }
      if (inBox(a, 556, 66, 620, 148)) { const q = c.toBox(566, 92), w = 44 * c.u(); const html = `<svg viewBox="0 0 44 22"><path d="M2 6 h12 M2 12 q6 -5 10 0 t10 0 M2 18 h8 m4 0 h10" fill="none" stroke="#F3E2CC" stroke-width="1.6" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" from="1" to="0" dur="0.8s" fill="freeze"/></path></svg>`; c.part('scn-scribble', q.x, q.y, [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { dur: 2800, size: w, h: 22 * c.u(), html, css: { borderRadius: 0 } }); return; }
      if (inBox(a, 640, 20, 1010, 150)) { // 창밖: 새가 휙
        const s = Math.max(0.8, c.u()) * 1.1, dir = a.x < 825 ? 1 : -1;
        const html = `<svg viewBox="-14 -8 28 14"><g class="scn-wing"><path d="M-12 0 q6 -9 12 0 q6 -9 12 0" fill="none" stroke="#6B4A3A" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
        c.part('scn-gull', p.x, p.y, [{ transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${dir * 40 * s}px,-10px) scale(1)`, opacity: 1, offset: 0.15 }, { transform: `translate(-50%,-50%) translate(${dir * 240 * s}px,-50px) scale(.8)`, opacity: 0 }], { dur: 2200, size: 26 * s, h: 13 * s, html, css: { borderRadius: 0 } });
        return;
      }
      for (let i = 0; i < 4; i++) c.twinkle(p.x + c.rnd(-18, 18), p.y + c.rnd(-12, 12), { delay: i * 90, color: '#FFFFFF', size: 7 });
    },
    move(c, a, p, v, pr) { // 커피 향: 구불구불한 김이 손끝을 따라
      const now = performance.now(); if (now - (pr.pt || 0) < 90) return; pr.pt = now;
      c.part('scn-steam', p.x, p.y, [{ transform: 'translate(-50%,-100%) scale(.5,.4)', opacity: 0 }, { transform: 'translate(-50%,-100%) translateY(-6px) scale(1,1)', opacity: 0.7, offset: 0.35 }, { transform: `translate(-50%,-100%) translate(${-v.x * 0.02}px,-26px) scale(1.2,1.3)`, opacity: 0 }], { dur: 1300, size: 8, h: 20, css: { background: 'linear-gradient(rgba(201,168,138,0), rgba(201,168,138,.6))' } });
    },
  };
  // 우주: 로켓 · 고리 행성 · 작은 별 · 혜성
  SCENES.space = {
    down(c, a, p) {
      if (Math.hypot(a.x - 1062, a.y - 96) < 34) { // 로켓: 분사!
        c.nudge(-2, -2);
        const e = c.toBox(1062 + Math.sin(35 * Math.PI / 180) * 18, 96 + Math.cos(35 * Math.PI / 180) * 18);
        for (let i = 0; i < 14; i++) { const an = (145 + c.rnd(-18, 18)) * Math.PI / 180, r = c.rnd(20, 46) * c.u(), cc = c.pick(['#FFC857', '#FF8A5E', '#FFE9B8']); c.part('scn-spark', e.x, e.y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${-Math.cos(an) * r}px,${Math.sin(an) * r}px) scale(.3)`, opacity: 0 }], { dur: c.rnd(400, 700), delay: i * 18, size: c.rnd(3, 6), color: cc, css: { boxShadow: `0 0 6px ${cc}` } }); }
        return;
      }
      if (Math.hypot(a.x - 930, a.y - 118) < 60) { // 고리 행성: 고리가 반짝, 작은 달이 한 바퀴
        const g = c.toBox(930, 118);
        for (let i = 0; i < 10; i++) { const an = (i / 10) * 6.28; c.twinkle(g.x + Math.cos(an) * 84 * c.u(), g.y + Math.sin(an) * 18 * c.u() - Math.cos(an) * 20 * c.u() * 0.25, { delay: i * 70, color: '#FFE9C8', size: 8 }); }
        c.part('scn-orbit', g.x, g.y, [0, 90, 180, 270, 360].map((d, i) => ({ transform: `translate(-50%,-50%) rotate(-14deg) translate(${Math.cos(d * Math.PI / 180) * 96 * c.u()}px,${Math.sin(d * Math.PI / 180) * 22 * c.u()}px)`, opacity: i === 0 || i === 4 ? 0 : 1, offset: i / 4 })), { dur: 1800, size: 7, css: { background: '#B8C4E8' } });
        return;
      }
      if (Math.hypot(a.x - 700, a.y - 54) < 22) { const g = c.toBox(700, 54); c.glow(g.x, g.y, 50 * c.u(), 'rgba(111,194,214,.9)', { dur: 1300 }); return; }
      comet(c, p.x, p.y, c.rnd(140, 160), c.rnd(180, 300) * c.u());
      for (let i = 0; i < 3; i++) c.twinkle(p.x + c.rnd(-16, 16), p.y + c.rnd(-12, 12), { delay: i * 100, color: '#FFFFFF', size: 7 });
    },
    move(c, a, p, v, pr) { trail(c, p, v, pr, 'star', '#FFFFFF', 40); },
    long(c) { // 워프: 별들이 가운데서 쭉 뻗어 나감
      const cx = c.M.W * 0.72, cy = c.M.H * 0.5;
      for (let i = 0; i < 26; i++) { const an = c.rnd(0, 360); c.part('scn-warp', cx, cy, [{ transform: `rotate(${an}deg) translateX(10px) scaleX(.1)`, opacity: 0 }, { transform: `rotate(${an}deg) translateX(${c.M.W * 0.2}px) scaleX(1)`, opacity: 0.9, offset: 0.5 }, { transform: `rotate(${an}deg) translateX(${c.M.W * 0.5}px) scaleX(.4)`, opacity: 0 }], { dur: 700, delay: i * 25, ease: 'cubic-bezier(.5,0,.9,.5)', size: 40, h: 1.6 }); }
    },
  };

  window.__sceneLive = live;
  window.__sceneSkins = Object.keys(SCENES);
})();
