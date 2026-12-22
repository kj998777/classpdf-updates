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
        media.style.transition = 'none'; media.style.transformOrigin = `${(o.x - media.offsetLeft).toFixed(1)}px ${(o.y - media.offsetTop).toFixed(1)}px`; // (12/12) 그림 요소가 배너보다 크게 놓이므로 요소 기준으로
        media.style.transform = `rotate(${spring.a.toFixed(3)}deg) scale(1.03)`;
        if (Math.abs(spring.a) < 0.01 && Math.abs(spring.v) < 0.02) { spring.raf = 0; media.style.transform = ''; media.style.transformOrigin = ''; return; }
        spring.raf = requestAnimationFrame(step);
      };
      spring.raf = requestAnimationFrame(step);
    };
    const nudge = (dx = 0, dy = 3) => { try { media.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px) scale(1.01)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' }); } catch {} };

    const vt = () => (media && media.tagName === 'VIDEO' && media.currentTime) || 0; // (12/12) 영상 속 지금 시각 — 움직이는 물건(해파리·거북…)의 지금 자리
    const ctx = { vt, sk, box, media, layer, part, flutter, ripple, splash, glow, twinkle, cover, kick, nudge, toArt, toBox, u, M, rnd, pick, near, inBox, state: {} };
    let press = null;
    const api = {
      tilt: !S.noTilt,
      down(p) {
        if (reduce() && !S.calm) return false;
        const a = toArt(p); press = { p, a, t: performance.now(), lp: p, la: a, moved: false, long: 0 };
        if (S.long) press.long = setTimeout(() => { if (press && !press.moved && !press.held) { press.longFired = true; S.long(ctx, press.a, press.p); } }, 550);
        // (12/12) 숨은 놀이: 같은 물건을 빠르게 세 번 누르면 (테마마다 하나)
        const egg = EGGS[sk]; if (egg && egg.hit(ctx, a)) { const now = performance.now(), e = ctx.state.__egg || (ctx.state.__egg = { n: 0, t: 0 }); e.n = now - e.t < 650 ? e.n + 1 : 1; e.t = now; if (e.n === 3) { e.n = 0; try { egg.run(ctx, a, p); } catch {} } }
        if (S.grab && S.grab(ctx, a, p, press)) return true; // 물건 집기(귤·마시멜로…) — 집었으면 끌기 전용
        return S.down ? S.down(ctx, a, p, press) !== false : false;
      },
      move(p) {
        if (!press) return false;
        const a = toArt(p), dt = Math.max(8, performance.now() - (press.mt || press.t));
        const v = { x: (p.x - press.lp.x) / dt * 1000, y: (p.y - press.lp.y) / dt * 1000 };
        if (Math.hypot(p.x - press.p.x, p.y - press.p.y) > 8) { press.moved = true; clearTimeout(press.long); }
        const r = press.held && S.hold ? (S.hold(ctx, a, p, v, press), true) : S.move ? S.move(ctx, a, p, v, press) !== false : false;
        press.lp = p; press.la = a; press.mt = performance.now();
        return r;
      },
      up(p) { if (!press) return; clearTimeout(press.long); const pr = press; press = null; if (pr.held && S.drop) { S.drop(ctx, p ? toArt(p) : pr.la, p || pr.lp, pr); return; } if (S.up) S.up(ctx, p ? toArt(p) : pr.la, p || pr.lp, pr); },
      // (12/12 2차) 집거나 그리는 놀이 중엔 배너를 끄는 손가락이 스크롤로 넘어가지 않게 (원·세로 줄을 그리면 아이패드가 스크롤로 가져가 끊겼음)
      locked() { return !!((press && (press.held || press.lock)) || (S.lock && S.lock(ctx))); },
      stop() { if (ro) ro.disconnect(); cancelAnimationFrame(spring.raf); try { if (S.stop) S.stop(ctx); } catch {} layer.remove(); },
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

  // ================= 풍경 컬렉션 · 취향 컬렉션 (12/11, 12/12 새 놀이) — 그림 좌표는 scratchpad theme3/scenes3.py 와 같음 =================
  const rise = (c, x, y, o = {}) => c.part(o.cls || 'scn-bubl', x, y, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${(o.dx || 0) * 0.3}px,${-(o.up || 40) * 0.25}px) scale(1)`, opacity: o.op || 0.9, offset: 0.2 }, { transform: `translate(-50%,-50%) translate(${o.dx || c.rnd(-10, 10)}px,${-(o.up || 40)}px) scale(${o.s1 || 1.15})`, opacity: 0 }], { dur: o.dur || c.rnd(1200, 1900), delay: o.delay || 0, ease: 'cubic-bezier(.3,.5,.5,1)', size: o.size || 8, color: o.color, css: o.css });
  const steamAt = (c, x, y, col = 'rgba(255,255,255,.85)') => { for (let i = 0; i < 3; i++) c.part('scn-steam', x + (i - 1) * 6 * c.u(), y, [{ transform: 'translate(-50%,-100%) scale(.6,.4)', opacity: 0 }, { transform: `translate(-50%,-100%) translate(${c.rnd(-3, 3)}px,${-8 * c.u()}px)`, opacity: 0.8, offset: 0.35 }, { transform: `translate(-50%,-100%) translate(${c.rnd(-8, 8)}px,${-30 * c.u()}px) scale(1.3,1.4)`, opacity: 0 }], { dur: 1800, delay: i * 200, ease: 'ease-out', size: 8 * Math.max(0.8, c.u()), h: 22 * Math.max(0.8, c.u()), css: { background: `linear-gradient(rgba(255,255,255,0), ${col})` } }); };
  const heartPop = (c, x, y, col = '#FF8FA3') => c.part('scn-heart', x, y, [{ transform: 'translate(-50%,-50%) rotate(-45deg) scale(.3)', opacity: 0 }, { transform: 'translate(-50%,-50%) translateY(-12px) rotate(-45deg) scale(1)', opacity: 1, offset: 0.3 }, { transform: 'translate(-50%,-50%) translateY(-42px) rotate(-45deg) scale(.8)', opacity: 0 }], { dur: 1500, ease: 'ease-out', size: 9 * Math.max(0.8, c.u()), css: { background: col } });
  const sparksUp = (c, x, y, n, cols, o = {}) => { for (let i = 0; i < n; i++) { const cc = c.pick(cols), dx = c.rnd(-(o.w || 26), o.w || 26) * c.u(), up = c.rnd(o.lo || 40, o.hi || 90) * c.u(); c.part('scn-spark', x + c.rnd(-6, 6) * c.u(), y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${dx * 0.4}px,${-up * 0.5}px)`, opacity: 1, offset: 0.4 }, { transform: `translate(-50%,-50%) translate(${dx}px,${-up}px) scale(.3)`, opacity: 0 }], { dur: c.rnd(800, 1300), delay: i * (o.gap || 35), ease: 'ease-out', size: c.rnd(2.5, 4.5) * Math.max(0.8, c.u()), color: cc, css: { boxShadow: `0 0 6px ${cc}` } }); } };
  const textPop = (c, x, y, txt, o = {}) => c.part('scn-txt', x, y, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: 'translate(-50%,-50%) translateY(-10px) scale(1.1)', opacity: 1, offset: 0.2 }, { transform: 'translate(-50%,-50%) translateY(-14px) scale(1)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%,-50%) translateY(-30px) scale(1)', opacity: 0 }], { dur: o.dur || 1300, delay: o.delay || 0, ease: 'ease-out', html: `<b style="font-size:${(o.fs || 14) * Math.max(0.9, c.u())}px;color:${o.color || '#fff'};font-family:${o.font || 'inherit'}">${txt}</b>`, css: { width: 'auto', height: 'auto' } });
  // 그림 위에 한동안 머무는 그림 조각 (그림 좌표 x,y,w,h — 배너 크기가 바뀌어도 따라감)
  const sprite = (c, x, y, w, h, html, o = {}) => { const e = c.cover('scn-sprite ' + (o.cls || ''), x, y, w, h, o.css); e.innerHTML = html; requestAnimationFrame(() => e.classList.add('on')); if (o.frames) e.animate(o.frames, { duration: o.dur || 1000, iterations: o.iter || 1, easing: o.ease || 'ease-in-out', fill: 'forwards' }); if (o.life) setTimeout(() => { e.classList.remove('on'); setTimeout(() => e.remove(), 400); }, o.life); return e; };
  let UID = 0; const uid = (k) => k + '-' + (++UID) + '-' + Math.floor(Math.random() * 1e6); // 한 문서에 같은 id 가 여럿이면 WebKit 이 그라데이션을 못 찾아 검게 칠할 수 있음
  const bob = (t, D, A) => A * (1 - Math.cos(2 * Math.PI * (t % D) / D)) / 2; // SMIL 'values="0;A;0"' 의 부드러운 왕복과 거의 같음
  const bubble = (c, x, y, txt, o = {}) => sprite(c, x - 60, y - 34, 120, 30, `<svg viewBox="0 0 120 30"><rect x="1" y="1" width="118" height="22" rx="11" fill="#fff" stroke="${o.line || '#3E3F45'}" stroke-width="1.5"/><path d="M${o.tail || 70} 22 l6 7 l2 -7Z" fill="#fff" stroke="${o.line || '#3E3F45'}" stroke-width="1.5" stroke-linejoin="round"/><path d="M${(o.tail || 70) + 1} 21.5 h6" stroke="#fff" stroke-width="2"/><text x="60" y="16.5" text-anchor="middle" font-size="12" font-weight="700" fill="${o.ink || '#2E2F35'}" font-family="${o.font || 'inherit'}">${txt}</text></svg>`, { life: o.life || 2200, frames: [{ transform: 'translateY(6px) scale(.7)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.25 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], dur: 900 });

  // ---- 제주: 귤나무 A(660,118) B(780,104) · 바다 x820~ y150~176 · 돌하르방(1066,150) · 해(1040,48) · 유채꽃 x200~830 y~168
  const JTREE = [{ x: 660, y: 118, r: 46 }, { x: 780, y: 104, r: 52 }], HARU = { x: 1066, y: 150 }, JSUN = { x: 1040, y: 48 };
  const tangHtml = '<svg viewBox="-8 -9 16 17"><circle r="7" fill="#F29A2E"/><circle cx="-2.4" cy="-2.4" r="2" fill="#FFD08A"/><path d="M0 -7 q3 -2 6 -1 q-2 3 -6 1Z" fill="#3E7D4F"/></svg>';
  // (12/12) 귤: 떨어지면 돌담 위에 남아 있고(6개까지), 집어서 던질 수 있음 — 바다에 빠지면 첨벙 하고 둥둥 떠내려감
  const JFLOOR = 171, JSEA = 822;
  const fruits = (c) => c.state.fruits || (c.state.fruits = []);
  const fruitPlace = (c, f) => { const q = c.toBox(f.x, f.y), s = 13 * c.u(); f.el.style.width = f.el.style.height = s + 'px'; f.el.style.transform = `translate(${(q.x - s / 2).toFixed(1)}px,${(q.y - s / 2).toFixed(1)}px) rotate(${f.r.toFixed(0)}deg)`; };
  const fruitRun = (c) => {
    const st = c.state; if (st.fraf) return; let last = performance.now();
    const step = (t) => {
      const dt = Math.min(0.033, (t - last) / 1000); last = t; let busy = false;
      for (const f of fruits(c).slice()) {
        if (f.held) { busy = true; continue; }
        if (f.sea) { f.x += 14 * dt; f.y = 160 + Math.sin(t / 420 + f.ph) * 2.2; f.r += 10 * dt; f.age += dt; f.el.style.opacity = String(Math.max(0, 1 - Math.max(0, f.age - 4) / 2)); if (f.age > 6 || f.x > 1140) { f.el.remove(); fruits(c).splice(fruits(c).indexOf(f), 1); } else busy = true; fruitPlace(c, f); continue; }
        if (f.rest) continue;
        busy = true; f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.r += f.vx * dt * 4;
        if (f.x < 4 || f.x > 1124) { f.x = Math.max(4, Math.min(1124, f.x)); f.vx *= -0.5; }
        if (f.x > JSEA && f.y > 156) { f.sea = true; f.age = 0; f.ph = Math.random() * 6; const q = c.toBox(f.x, 160); c.ripple(q.x, q.y, { n: 2, w: 0.6 }); c.splash(q.x, q.y, { n: 6, color: '#E6F7FB', power: 0.7 }); }
        else if (f.y > JFLOOR && f.vy > 0) { f.y = JFLOOR; if (f.vy > 160) { f.vy *= -0.38; f.vx *= 0.7; } else { f.vy = 0; f.vx *= 0.86; if (Math.abs(f.vx) < 8) { f.vx = 0; f.rest = true; } } }
        fruitPlace(c, f);
      }
      st.fraf = busy ? requestAnimationFrame(step) : 0;
    };
    st.fraf = requestAnimationFrame(step);
  };
  const tangDrop = (c, t, i) => {
    const L = fruits(c); if (L.length >= 6) { const old = L.find((f) => !f.held) || L[0]; old.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = () => old.el.remove(); L.splice(L.indexOf(old), 1); }
    const el = document.createElement('i'); el.className = 'scn-fruit'; el.innerHTML = tangHtml; c.layer.appendChild(el);
    const f = { el, x: t.x + c.rnd(-t.r * 0.6, t.r * 0.6), y: t.y + c.rnd(-t.r * 0.2, t.r * 0.3), vx: c.rnd(-30, 30), vy: -c.rnd(0, 40), r: 0 };
    L.push(f); fruitPlace(c, f); setTimeout(() => fruitRun(c), i * 160);
  };
  const rapeseed = (c, x, y, n, o = {}) => { for (let i = 0; i < n; i++) c.flutter('scn-petal', x + c.rnd(-10, 10), y, { size: c.rnd(5, 7) * Math.max(0.8, c.u()), h: c.rnd(5, 7) * Math.max(0.8, c.u()), color: c.pick(['#F7D23E', '#FFE27A', '#F2C230']), up: c.rnd(20, 40) * c.u(), fall: c.rnd(10, 40) * c.u(), wind: (o.wind || 0) + c.rnd(-40, 40), delay: i * 50, dur: c.rnd(1600, 2400) }); };
  SCENES.jeju = {
    grab(c, a, p, pr) { const f = fruits(c).filter((f) => !f.sea).find((f) => Math.hypot(a.x - f.x, a.y - f.y) < 16); if (!f) return false; f.held = true; f.rest = false; pr.held = f; pr.trail = [{ a, t: performance.now() }]; f.el.classList.add('held'); return true; },
    hold(c, a, p, v, pr) { const f = pr.held; f.x = Math.max(4, Math.min(1124, a.x)); f.y = Math.min(JFLOOR, a.y); f.r += v.x * 0.004; fruitPlace(c, f); pr.trail.push({ a: { x: f.x, y: f.y }, t: performance.now() }); if (pr.trail.length > 6) pr.trail.shift(); },
    drop(c, a, p, pr) { const f = pr.held; f.held = false; f.el.classList.remove('held'); const t0 = pr.trail[0], t1 = pr.trail[pr.trail.length - 1], dt = Math.max(0.016, (t1.t - t0.t) / 1000); f.vx = Math.max(-900, Math.min(900, (t1.a.x - t0.a.x) / dt)); f.vy = Math.max(-900, Math.min(600, (t1.a.y - t0.a.y) / dt)); if (!pr.moved) { f.vy = -180; f.vx = c.rnd(-40, 40); } fruitRun(c); },
    stop(c) { cancelAnimationFrame(c.state.fraf || 0); },
    down(c, a, p) {
      const t = JTREE.find((t) => Math.hypot(a.x - t.x, (a.y - t.y) * 1.2) < t.r + 8);
      if (t) { c.kick(0.5 * (a.x < t.x ? -1 : 1), t.x, 176); const n = Math.random() < 0.4 ? 2 : 1; for (let i = 0; i < n; i++) tangDrop(c, t, i); const q = c.toBox(t.x, t.y - t.r * 0.6); for (let i = 0; i < 2; i++) c.flutter('scn-leafy', q.x + c.rnd(-20, 20), q.y, { size: 6 * Math.max(0.8, c.u()), h: 10 * Math.max(0.8, c.u()), color: c.pick(['#3E7D4F', '#4C8F5B']), fall: 70 * c.u(), wind: c.rnd(-30, 30), delay: 100 + i * 150 }); return; }
      if (inBox(a, HARU.x - 20, HARU.y - 30, HARU.x + 20, HARU.y + 28)) { c.nudge(0, 2); const q = c.toBox(HARU.x, HARU.y - 34); heartPop(c, q.x, q.y, '#F29A2E'); setTimeout(() => heartPop(c, q.x + 8 * c.u(), q.y - 4, '#FF8FA3'), 260); return; }
      if (near(a, JSUN, 36)) { const s = c.toBox(JSUN.x, JSUN.y); c.glow(s.x, s.y, 80 * c.u(), 'rgba(255,227,163,.95)', { dur: 1600 }); c.part('scn-rays', s.x, s.y, [{ transform: 'translate(-50%,-50%) rotate(0deg) scale(.7)', opacity: 0 }, { transform: 'translate(-50%,-50%) rotate(40deg) scale(1)', opacity: 0.9, offset: 0.3 }, { transform: 'translate(-50%,-50%) rotate(110deg) scale(1.15)', opacity: 0 }], { dur: 1800, size: 120 * c.u() }); return; }
      if (a.x > JSEA && a.y > 146 && a.y < 178) { c.ripple(p.x, p.y, { n: 3, w: 0.9 }); c.splash(p.x, p.y, { n: 8, color: '#E6F7FB' }); return; }
      if (a.y > 158 && a.y < 178 && a.x > 195 && a.x < 830) { rapeseed(c, p.x, p.y, 7); return; }
      if (a.y > 174) { c.nudge(0, 1); for (let i = 0; i < 5; i++) c.part('scn-sand', p.x, p.y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-18, 18)}px,${c.rnd(-14, -2)}px)`, opacity: 0 }], { dur: c.rnd(400, 650), ease: 'ease-out', size: c.rnd(2.5, 4), color: '#6B6C72' }); return; }
      gull(c, p, a.x < 900 ? 1 : -1);
    },
    move(c, a, p, v, pr) { // 바람: 끄는 쪽으로 유채 꽃잎·귤잎이 날림
      const now = performance.now(); if (now - (pr.pt || 0) < 70) return; pr.pt = now;
      c.flutter(Math.random() < 0.6 ? 'scn-petal' : 'scn-leafy', p.x, p.y, { size: 6 * Math.max(0.8, c.u()), h: 7 * Math.max(0.8, c.u()), color: c.pick(['#F7D23E', '#FFE27A', '#4C8F5B']), fall: c.rnd(10, 40) * c.u(), wind: v.x * 0.12 + c.rnd(-20, 20), dur: c.rnd(1300, 1900) });
      if (a.x > JSEA && a.y > 146 && a.y < 178 && Math.random() < 0.3) c.ripple(p.x, p.y, { n: 1, w: 0.7 });
    },
    long(c) { // 한바탕 바닷바람: 나무가 흔들리고 꽃잎이 화면을 가로질러, 바닥의 귤이 데굴데굴
      c.kick(1.4, 720, 176);
      for (let i = 0; i < 18; i++) { const q = c.toBox(c.rnd(600, 1100), c.rnd(60, 170)); c.flutter(i % 3 ? 'scn-petal' : 'scn-leafy', q.x, q.y, { size: 6 * Math.max(0.8, c.u()), h: 8 * Math.max(0.8, c.u()), color: c.pick(['#F7D23E', '#FFE27A', '#3E7D4F']), fall: c.rnd(20, 60) * c.u(), wind: -c.rnd(160, 320) * c.u(), delay: i * 60, dur: c.rnd(1600, 2400) }); }
      for (const f of fruits(c)) if (f.rest) { f.rest = false; f.vx = -c.rnd(80, 160); f.vy = -60; } fruitRun(c); tangDrop(c, JTREE[1], 3);
    },
  };

  // ---- 심해: 해파리 A(760,74) B(1010,58) — 위아래로 둥실(4·5초) · 거북(900,120) — 16초에 걸쳐 왼쪽 위로 갔다 옴 · 바닥 y>188
  const JELLY = [{ x: 760, y: 70, r: 26, col: 'rgba(244,167,216,.95)', D: 4 }, { x: 1010, y: 54, r: 22, col: 'rgba(168,228,244,.95)', D: 5 }];
  const jellyAt = (c, j) => ({ x: j.x, y: j.y - bob(c.vt(), j.D, 10) });
  const turtleAt = (c) => { const t = c.vt(); return { x: 900 - bob(t, 16, 30), y: 120 - bob(t, 16, 8) }; };
  const fishHtml = (col) => `<svg viewBox="-12 -6 24 12"><path d="M-10 0 q8 -6 16 0 q-8 6 -16 0Z" fill="${col}"/><path d="M5 0 l7 -5 v10Z" fill="${col}"/><circle cx="-6" cy="-1" r="1" fill="#06284A"/></svg>`;
  const FISHC = ['#FFC857', '#FFB13D', '#FFD97A', '#FF8A6E'];
  const bubbles = (c, x, y, n, o = {}) => { for (let i = 0; i < n; i++) rise(c, x + c.rnd(-8, 8) * c.u(), y, { up: c.rnd(o.lo || 40, o.hi || 90) * c.u(), size: c.rnd(o.s0 || 4, o.s1 || 9) * Math.max(0.8, c.u()), delay: i * c.rnd(60, 140), dur: c.rnd(1300, 2100) }); };
  // (12/12) 먹이 주기: 물 위(맨 위 띠)를 누르면 먹이가 가라앉고, 물고기들이 오른쪽에서 헤엄쳐 와 받아먹음
  const feed = (c, a) => {
    const n = 4, tx = a.x, ty = Math.min(150, a.y + 70);
    for (let i = 0; i < n; i++) { const x0 = tx + c.rnd(-16, 16), q0 = c.toBox(x0, Math.max(6, a.y)), q1 = c.toBox(x0 + c.rnd(-10, 10), ty + c.rnd(-10, 10)); c.part('scn-flake', q0.x, q0.y, [{ transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) rotate(40deg)', opacity: 1, offset: 0.1 }, { transform: `translate(-50%,-50%) translate(${(q1.x - q0.x) * 0.9}px,${(q1.y - q0.y) * 0.9}px) rotate(200deg)`, opacity: 1, offset: 0.85 }, { transform: `translate(-50%,-50%) translate(${q1.x - q0.x}px,${q1.y - q0.y}px) rotate(240deg) scale(.4)`, opacity: 0 }], { dur: 2600, delay: i * 120, ease: 'cubic-bezier(.3,.2,.6,1)', size: 4 * Math.max(0.8, c.u()), h: 3 * Math.max(0.8, c.u()) }); }
    const dst = c.toBox(tx, ty);
    for (let i = 0; i < 5; i++) {
      const from = c.toBox(1150 + c.rnd(0, 60), c.rnd(90, 190)), s = c.rnd(14, 19) * Math.max(0.8, c.u()), ex = dst.x + c.rnd(-14, 14) * c.u(), ey = dst.y + c.rnd(-10, 10) * c.u();
      c.part('scn-fish', from.x, from.y, [{ transform: 'translate(-50%,-50%)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${(ex - from.x) * 0.3}px,${(ey - from.y) * 0.2}px)`, opacity: 1, offset: 0.12 }, { transform: `translate(-50%,-50%) translate(${ex - from.x}px,${ey - from.y}px)`, opacity: 1, offset: 0.62 }, { transform: `translate(-50%,-50%) translate(${ex - from.x - 6}px,${ey - from.y + 3}px)`, opacity: 1, offset: 0.72 }, { transform: `translate(-50%,-50%) translate(${ex - from.x + 60 * c.u()}px,${ey - from.y - 20 * c.u()}px) scale(-1,1)`, opacity: 0 }], { dur: 3600, delay: 900 + i * 220, ease: 'cubic-bezier(.3,.1,.5,1)', size: s, h: s / 2, html: fishHtml(c.pick(FISHC)) });
    }
    setTimeout(() => { for (let i = 0; i < 3; i++) twinkle(c, dst.x + c.rnd(-16, 16) * c.u(), dst.y + c.rnd(-10, 10) * c.u(), '#FFE9B8', i); }, 2700);
  };
  const twinkle = (c, x, y, col, i = 0) => c.twinkle(x, y, { color: col, size: 6, delay: i * 90 });
  SCENES.deepsea = {
    down(c, a, p) {
      const j = JELLY.find((j) => { const q = jellyAt(c, j); return Math.hypot(a.x - q.x, a.y - q.y - 8) < j.r + 16; });
      if (j) { const jq = jellyAt(c, j), q = c.toBox(jq.x, jq.y - 6); c.glow(q.x, q.y, 70 * c.u(), j.col, { dur: 1500 }); setTimeout(() => c.glow(q.x, q.y, 50 * c.u(), j.col, { dur: 1100, peak: 0.6 }), 500); bubbles(c, q.x, q.y + 30 * c.u(), 3, { lo: 30, hi: 60 }); return; }
      const tq = turtleAt(c);
      if (Math.hypot(a.x - tq.x, (a.y - tq.y) * 1.4) < 42) { const q = c.toBox(tq.x - 34, tq.y - 6); c.nudge(-2, 0); bubbles(c, q.x, q.y, 5, { s0: 3, s1: 6, lo: 30, hi: 70 }); heartPop(c, q.x + 20 * c.u(), q.y - 10 * c.u(), '#7FC9A0'); return; }
      if (a.y < 34) { feed(c, a); return; }
      if (a.y > 188) { for (let i = 0; i < 6; i++) c.part('scn-sand', p.x, p.y, [{ transform: 'translate(-50%,-50%)', opacity: 0.9 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-24, 24)}px,${c.rnd(-20, -6)}px) scale(1.6)`, opacity: 0 }], { dur: c.rnd(700, 1100), ease: 'ease-out', size: c.rnd(3, 6), color: 'rgba(120,150,170,.6)' }); bubbles(c, p.x, p.y - 6, 3); return; }
      // 물고기들이 손끝에서 흩어짐
      for (let i = 0; i < 6; i++) { const an = c.rnd(0, 6.28), r = c.rnd(50, 110) * c.u(), dir = Math.cos(an) < 0 ? 1 : -1, s = c.rnd(14, 20) * Math.max(0.8, c.u()); c.part('scn-fish', p.x, p.y, [{ transform: `translate(-50%,-50%) scale(${dir},1)`, opacity: 0 }, { transform: `translate(-50%,-50%) translate(${Math.cos(an) * r * 0.25}px,${Math.sin(an) * r * 0.25}px) scale(${dir},1)`, opacity: 1, offset: 0.15 }, { transform: `translate(-50%,-50%) translate(${Math.cos(an) * r}px,${Math.sin(an) * r * 0.7}px) scale(${dir},1)`, opacity: 0 }], { dur: c.rnd(700, 1100), delay: i * 30, ease: 'cubic-bezier(.2,.7,.3,1)', size: s, h: s / 2, html: fishHtml(c.pick(FISHC)) }); }
      bubbles(c, p.x, p.y, 2);
    },
    move(c, a, p, v, pr) { // (12/12) 끄는 길에 빛나는 플랑크톤이 깜빡이며 남음
      const now = performance.now(); if (now - (pr.pt || 0) < 28) return; pr.pt = now;
      for (let i = 0; i < 2; i++) { const col = c.pick(['#7FF6FF', '#9CFFE0', '#B8C8FF']); c.part('scn-plank', p.x + c.rnd(-8, 8), p.y + c.rnd(-8, 8), [{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.12 }, { transform: 'translate(-50%,-50%) scale(.7)', opacity: 0.35, offset: 0.4 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0.9, offset: 0.6 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-10, 10)}px,${c.rnd(-16, -4)}px) scale(.4)`, opacity: 0 }], { dur: c.rnd(1800, 2600), ease: 'ease-in-out', size: c.rnd(2.5, 4.5), color: col, css: { boxShadow: `0 0 6px ${col}, 0 0 12px ${col}` } }); }
    },
    long(c) { for (let i = 0; i < 16; i++) { const q = c.toBox(c.rnd(560, 1110), 214); rise(c, q.x, q.y, { up: c.M.H * c.rnd(0.6, 1), size: c.rnd(8, 18) * Math.max(0.8, c.u()), delay: i * 70, dur: c.rnd(1800, 2600) }); } for (const j of JELLY) { const jq = jellyAt(c, j), q = c.toBox(jq.x, jq.y); c.glow(q.x, q.y, 90 * c.u(), j.col, { dur: 2000 }); } },
  };

  // ---- 한옥: 풍경(1090,64~108) · 창호 문 3칸 x760/842/924 (w76, y96~170) · 장독대 x585~725 y170~205 · 마당 y>200 · 처마 y<72
  const DOORS = [760, 842, 924];
  const chime = (c) => { const q = c.toBox(1090, 102); c.kick(0.5, 1090, 64); for (let i = 0; i < 3; i++) arcRing(c, q.x, q.y, 'rgba(255,255,255,.9)', { r: 22 + i * 10, s: 1.6, dur: 1200, delay: i * 180 }); c.twinkle(q.x, q.y - 6 * c.u(), { color: '#FFF3D2', size: 9 }); };
  const drip = (c, x, y0, i = 0) => { const q = c.toBox(x, y0), dy = c.toBox(0, 204).y - q.y; c.part('scn-raindrop', q.x, q.y, [{ transform: 'translate(-50%,-50%) scaleY(.6)', opacity: 0 }, { transform: 'translate(-50%,-50%) translateY(3px)', opacity: 1, offset: 0.25 }, { transform: `translate(-50%,-50%) translateY(${dy}px) scaleY(1.4)`, opacity: 0.9 }], { dur: 750, delay: i * 90, ease: 'cubic-bezier(.6,0,1,1)', size: 2.6 * Math.max(1, c.u()), h: 7 * Math.max(1, c.u()) }); setTimeout(() => { const g = c.toBox(x, 206); c.ripple(g.x, g.y, { n: 1, w: 0.5, color: 'rgba(234,241,243,.9)' }); }, 750 + i * 90); };
  // (12/12) 창호지 구멍: 문을 누르면 손가락으로 콕 — 작은 구멍이 나고 방 불빛이 새어 나옴(문마다 4개, 불 끄면 같이 어두워짐). 문을 두 번 빨리 누르면 그 방 불 끄기·켜기
  const poke = (c, d, a) => {
    const st = c.state, H = st.holes || (st.holes = {}), L = H[d] || (H[d] = []);
    if (L.length >= 4) { const o = L.shift(); o.remove(); }
    // 찢어진 가장자리: 반지름을 조금씩 흔든 다각형 + 바깥으로 삐져나온 한지 올(섬유)
    const n = 14, pts = [], fib = []; for (let i = 0; i < n; i++) { const an = (i / n) * Math.PI * 2, r = 3.4 + Math.random() * 1.6; pts.push(`${(Math.cos(an) * r).toFixed(2)},${(Math.sin(an) * r).toFixed(2)}`); if (i % 3 === 0) { const r2 = r + 1 + Math.random() * 1.6; fib.push(`M${(Math.cos(an) * r).toFixed(2)} ${(Math.sin(an) * r).toFixed(2)} L${(Math.cos(an + 0.15) * r2).toFixed(2)} ${(Math.sin(an + 0.15) * r2).toFixed(2)}`); } }
    const dark = !!(st.doors && st.doors[d] && st.doors[d].classList.contains('on'));
    const e = sprite(c, a.x - 12, a.y - 12, 24, 24, `<svg viewBox="-12 -12 24 24"><polygon points="${pts.join(' ')}" fill="#F3E3C0" stroke="none"/><polygon points="${pts.join(' ')}" fill="#FFF8E6" transform="scale(.72)" stroke="none"/><path d="${fib.join(' ')}" stroke="#E6D7B8" stroke-width=".7" stroke-linecap="round" fill="none"/></svg>`, { cls: 'scn-hole' + (dark ? ' dark' : ''), frames: [{ transform: 'scale(.2)' }, { transform: 'scale(1.12)', offset: 0.6 }, { transform: 'scale(1)' }], dur: 360 });
    L.push(e); c.nudge(0, 1);
  };
  SCENES.hanok = {
    init(c) { c.state.doors = {}; },
    down(c, a, p) {
      if (inBox(a, 1076, 60, 1104, 112)) { chime(c); return; }
      const d = DOORS.find((x) => inBox(a, x, 96, x + 76, 170));
      if (d != null) {
        const st = c.state, now = performance.now(), dbl = st.lastDoor === d && now - st.lastDoorT < 380; st.lastDoor = d; st.lastDoorT = now;
        if (!dbl) { poke(c, d, a); return; }
        const H = (st.holes || {})[d] || []; const last = H.pop(); if (last) last.remove(); // 두 번째 콕은 구멍 대신 불 끄기·켜기
        if (!st.doors[d]) st.doors[d] = c.cover('scn-dooroff', d, 96, 76, 74);
        const on = st.doors[d].classList.toggle('on'); for (const h of H) h.classList.toggle('dark', on);
        if (!on) { const g = c.toBox(d + 38, 133); c.glow(g.x, g.y, 60 * c.u(), 'rgba(255,226,160,.85)', { dur: 1200 }); }
        st.lastDoor = null; return;
      }
      if (inBox(a, 580, 160, 735, 206)) { const q = p; c.ripple(q.x, c.toBox(0, a.y < 185 ? 176 : 196).y, { n: 2, w: 0.45, color: 'rgba(234,241,243,.9)' }); c.splash(q.x, q.y, { n: 5, color: '#EAF1F3', power: 0.6 }); return; }
      if (a.y > 198) { c.ripple(p.x, c.toBox(0, 210).y, { n: 3, w: 0.9, color: 'rgba(234,241,243,.9)' }); c.splash(p.x, p.y, { n: 7, color: '#EAF1F3', power: 0.8 }); return; }
      if (a.y < 80 && a.x > 690) { for (let i = 0; i < 4; i++) drip(c, a.x + c.rnd(-30, 30), Math.min(72, 70 - Math.max(0, a.x - 1000) * 0.11), i); return; }
      for (let i = 0; i < 4; i++) c.part('scn-raindrop', p.x + c.rnd(-16, 16), p.y + c.rnd(-10, 10), [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0.9, offset: 0.2 }, { transform: `translate(-50%,-50%) translateY(${c.rnd(26, 50) * c.u()}px) scaleY(1.3)`, opacity: 0 }], { dur: c.rnd(900, 1400), delay: i * 60, ease: 'cubic-bezier(.6,0,.9,.6)', size: 3 * Math.max(1, c.u()), h: 6 * Math.max(1, c.u()) });
    },
    move(c, a, p, v, pr) { // 바람: 빗줄기가 기울고, 세게 끌면 처마 끝 풍경이 땡그랑
      const now = performance.now(); if (now - (pr.pt || 0) < 45) return; pr.pt = now;
      const ang = Math.max(-38, Math.min(38, -v.x * 0.03));
      for (let i = 0; i < 3; i++) { const x = p.x + c.rnd(-60, 60), y = c.rnd(-10, c.M.H * 0.4), L = c.M.H * c.rnd(0.6, 1); c.part('scn-streak', x, y, [{ transform: `rotate(${ang}deg) translateY(0)`, opacity: 0 }, { transform: `rotate(${ang}deg) translateY(${L * 0.3}px)`, opacity: 0.8, offset: 0.2 }, { transform: `rotate(${ang}deg) translateY(${L}px)`, opacity: 0 }], { dur: c.rnd(380, 560), size: 1.6, h: 14 * Math.max(1, c.u()), css: { background: 'linear-gradient(transparent, #EAF1F3)' } }); }
      if (Math.abs(v.x) > 900 && now - (pr.ch || 0) > 900) { pr.ch = now; chime(c); }
    },
    long(c) { // 방마다 불이 하나씩 켜짐 (끈 문이 있으면 다시 켜고)
      const st = c.state; DOORS.forEach((d, i) => setTimeout(() => { if (st.doors[d]) st.doors[d].classList.remove('on'); for (const h of (st.holes || {})[d] || []) h.classList.remove('dark'); const g = c.toBox(d + 38, 133); c.glow(g.x, g.y, 70 * c.u(), 'rgba(255,226,160,.9)', { dur: 1500 }); }, i * 260));
      setTimeout(() => chime(c), 800);
    },
  };

  // ---- 캠핑: 텐트(800,108~186) · 모닥불(940,150~192) · 머그(1011,172) · 통나무(1062,176) · 달(1080,40) · 줄전구 y~120~135 · 하늘 y<110
  // (12/12) 마시멜로 굽기: 통나무에 기대 둔 꼬챙이를 집어 불 가까이 대면 하얀색 → 노릇 → 갈색 → 까맣게. 놓으면 결과를 알려 줌
  // (12/12 2차) 손잡이를 쥐는 느낌: 손가락은 꼬챙이 손잡이, 마시멜로는 손가락보다 앞(왼쪽 위)에 — 손가락에 가리지 않고, 불에 대는 건 마시멜로 끝
  const FIRE = { x: 940, y: 164 };
  const MW = 64, MH = 20, GRIP = { x: 60, y: 16 }, TIP = { x: 10, y: 6 };
  const mallowHtml = (col, burnt) => `<svg viewBox="0 0 ${MW} ${MH}"><path d="M57 15.5 L16 7" stroke="#9A6A3C" stroke-width="1.8" stroke-linecap="round"/><path d="M54 15 L63 17" stroke="#6E4A2A" stroke-width="3.6" stroke-linecap="round"/><g transform="rotate(-11 10 6)"><rect x="2" y="0" width="16" height="12" rx="4.5" fill="${col}" stroke="${burnt ? '#120C0A' : '#E2D4BC'}" stroke-width="1"/><rect x="4" y="1.6" width="7" height="3" rx="1.5" fill="#fff" opacity="${burnt ? 0.08 : 0.55}"/></g></svg>`;
  const mallowCol = (t) => { const k = [[0, [250, 246, 238]], [1.6, [242, 196, 122]], [3.2, [168, 107, 50]], [4.6, [43, 34, 32]]]; let i = 0; while (i < k.length - 2 && t > k[i + 1][0]) i++; const [t0, c0] = k[i], [t1, c1] = k[i + 1], f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0))); return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',')})`; };
  const restStick = (c) => { const st = c.state; if (st.stick) return; st.stick = sprite(c, 1078 - GRIP.x, 182 - GRIP.y, MW, MH, mallowHtml('#FAF6EE'), { css: { transform: 'rotate(26deg)', transformOrigin: `${(GRIP.x / MW * 100).toFixed(1)}% ${(GRIP.y / MH * 100).toFixed(1)}%` } }); };
  const tipAt = (a, ang) => { const dx = TIP.x - GRIP.x, dy = TIP.y - GRIP.y, cs = Math.cos(ang), sn = Math.sin(ang); return { x: a.x + dx * cs - dy * sn, y: a.y + dx * sn + dy * cs }; };
  const mallowSay = (c, p, t) => { const k = t < 0.6 ? 0 : t < 1.6 ? 1 : t < 3.2 ? 2 : t < 4.6 ? 3 : 4; return [['아직 하얘요', '#FFFFFF'], ['조금 더 구워요', '#FFFFFF'], ['노릇노릇, 완벽해요!', '#FFE2A0'], ['살짝 탔어요', '#FFFFFF'], ['앗, 다 탔어요…', '#FFFFFF']][k]; };
  SCENES.camp = {
    init(c) { c.state.tent = null; setTimeout(() => restStick(c), 600); },
    grab(c, a, p, pr) {
      if (!inBox(a, 1014, 124, 1100, 200)) return false;
      const st = c.state; if (st.stick) { st.stick.remove(); st.stick = null; }
      const el = document.createElement('i'); el.className = 'scn-mallow'; c.layer.appendChild(el);
      pr.held = { el, t: 0, ang: 0, last: performance.now(), hint: false }; this.hold(c, a, p, { x: 0, y: 0 }, pr); return true;
    },
    hold(c, a, p, v, pr) {
      const m = pr.held, now = performance.now(), dt = Math.min(0.1, (now - m.last) / 1000); m.last = now;
      m.ang += (Math.max(-0.26, Math.min(0.26, -v.x / 4000)) - m.ang) * 0.25; // 끄는 쪽으로 살짝 기울었다 돌아옴
      const tip = tipAt(a, m.ang), d = Math.hypot(tip.x - FIRE.x, (tip.y - FIRE.y) * 1.2), heat = d < 22 ? 1.5 : d < 46 ? 1 : d < 72 ? 0.45 : 0; m.t += dt * heat;
      const u = c.u(), w = MW * u, h = MH * u;
      Object.assign(m.el.style, { width: w + 'px', height: h + 'px', transformOrigin: `${GRIP.x * u}px ${GRIP.y * u}px`, transform: `translate(${(p.x - GRIP.x * u).toFixed(1)}px,${(p.y - GRIP.y * u).toFixed(1)}px) rotate(${(m.ang * 57.3).toFixed(1)}deg)`, filter: heat ? `drop-shadow(0 0 ${(3 + 5 * heat) * u}px rgba(255,150,60,.85))` : 'none' });
      m.el.innerHTML = mallowHtml(mallowCol(m.t), m.t > 4.6);
      const tq = c.toBox(tip.x, tip.y);
      if (!m.hint && m.t > 1.7) { m.hint = true; textPop(c, tq.x, tq.y - 14 * u, '지금!', { fs: 12, color: '#FFE2A0', dur: 900 }); for (let i = 0; i < 4; i++) c.twinkle(tq.x + c.rnd(-10, 10), tq.y + c.rnd(-8, 6), { color: '#FFE2A0', size: 6, delay: i * 60 }); }
      if (heat > 0 && now - (m.sp || 0) > 120) {
        m.sp = now;
        if (m.t > 4.6) c.part('scn-spark', tq.x, tq.y - 4 * u, [{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-4, 4)}px,${-16 * u}px) scale(.3)`, opacity: 0 }], { dur: 500, size: 6 * u, color: '#FF7A2E', css: { boxShadow: '0 0 8px #FF9A2E' } }); // 마시멜로에 불이 붙음
        if (m.t > 3.6) c.part('scn-smoke', tq.x, tq.y - 6 * u, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0.55 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-6, 6)}px,${-28 * u}px) scale(1.8)`, opacity: 0 }], { dur: 1200, size: 8, css: { background: '#5A5A5A' } });
        else if (heat > 0.9) c.part('scn-spark', tq.x + c.rnd(-5, 5), tq.y + 4 * u, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translateY(${-14 * u}px) scale(.3)`, opacity: 0 }], { dur: 450, size: 2.5, color: '#FFD27A' });
      }
    },
    drop(c, a, p, pr) {
      const m = pr.held, u = c.u();
      if (!pr.moved) { m.el.remove(); restStick(c); bubble(c, 1050, 150, '쥐고 불 가까이!', { tail: 70, ink: '#5A3A28', line: '#A85A2C', life: 1800 }); return; }
      const tip = c.toBox(...Object.values(tipAt(a, m.ang))), [msg, col] = mallowSay(c, p, m.t);
      textPop(c, tip.x, tip.y - 16 * u, msg, { fs: 13, color: col, dur: 1800 });
      if (m.t >= 1.6 && m.t < 3.2) for (let i = 0; i < 8; i++) c.twinkle(tip.x + c.rnd(-18, 18), tip.y + c.rnd(-14, 8), { color: '#FFE2A0', size: 7, delay: i * 60 });
      m.el.style.filter = 'none';
      m.el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 1400, fill: 'forwards' }).onfinish = () => m.el.remove();
      setTimeout(() => restStick(c), 1600);
    },
    down(c, a, p) {
      if (inBox(a, 912, 140, 968, 196)) { const q = c.toBox(940, 168); c.glow(q.x, q.y, 90 * c.u(), 'rgba(255,170,80,.85)', { dur: 1300 }); sparksUp(c, q.x, q.y - 10 * c.u(), 16, ['#FFD27A', '#FF9A2E', '#FFE7A8']); c.nudge(0, 1); return; }
      if (inBox(a, 745, 110, 855, 188)) { // 텐트 불 끄기·켜기
        const st = c.state; if (!st.tent) st.tent = c.cover('scn-tentoff', 780, 132, 40, 54, { clipPath: 'polygon(50% 0, 100% 100%, 0 100%)' });
        const off = st.tent.classList.toggle('on'); if (!off) { const g = c.toBox(800, 165); c.glow(g.x, g.y, 50 * c.u(), 'rgba(255,226,160,.9)', { dur: 1100 }); } return;
      }
      if (inBox(a, 998, 160, 1026, 192)) { const q = c.toBox(1010, 166); steamAt(c, q.x, q.y); return; }
      if (near(a, { x: 1080, y: 40 }, 26)) { const s = c.toBox(1080, 40); c.glow(s.x, s.y, 60 * c.u(), 'rgba(247,235,200,.9)', { dur: 1500 }); return; }
      if (inBox(a, 680, 108, 1050, 140)) { for (let i = 0; i < 6; i++) { const q = c.toBox(a.x + (i - 3) * 30, a.y + c.rnd(-4, 4)); c.twinkle(q.x, q.y, { color: '#FFE7A8', size: 8, delay: Math.abs(i - 3) * 90 }); } return; }
      if (a.y < 110) { comet(c, p.x, p.y, c.rnd(150, 165), c.rnd(160, 280) * c.u()); for (let i = 0; i < 2; i++) c.twinkle(p.x + c.rnd(-14, 14), p.y + c.rnd(-10, 10), { delay: i * 100, color: '#FFFFFF', size: 6 }); return; }
      for (let i = 0; i < 5; i++) c.part('scn-mote', p.x, p.y, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-20, 20)}px,${c.rnd(-20, 0)}px)`, opacity: 1, offset: 0.4 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-40, 40)}px,${c.rnd(-50, -10)}px) scale(.5)`, opacity: 0 }], { dur: c.rnd(1400, 2200), delay: i * 120, ease: 'ease-in-out', size: 4, css: { background: '#E8FF8A', boxShadow: '0 0 7px #E8FF8A' } });
    },
    move(c, a, p, v, pr) { // 반딧불이가 손끝을 따라옴
      const now = performance.now(); if (now - (pr.pt || 0) < 80) return; pr.pt = now;
      c.part('scn-mote', p.x, p.y, [{ transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-10, 10)}px,${c.rnd(-10, 4)}px)`, opacity: 1, offset: 0.3 }, { transform: `translate(-50%,-50%) translate(${-v.x * 0.05 + c.rnd(-16, 16)}px,${c.rnd(-26, -6)}px) scale(.6)`, opacity: 0 }], { dur: c.rnd(1200, 1800), ease: 'ease-out', size: 4, css: { background: '#E8FF8A', boxShadow: '0 0 7px #E8FF8A' } });
    },
    long(c) { const q = c.toBox(940, 160); c.glow(q.x, q.y, 140 * c.u(), 'rgba(255,170,80,.8)', { dur: 2000 }); sparksUp(c, q.x, q.y, 34, ['#FFD27A', '#FF9A2E', '#FFE7A8', '#F2552C'], { w: 50, lo: 60, hi: 150, gap: 25 }); },
  };

  // ---- 합주실: LP(1012,168) · 기타(660~730, 26~200) · 앰프(820~916,110~198) · 마이크(770~810, 72~198) · 조명(870,0~24)
  const NOTE_COL = ['#FFC857', '#F2A3C0', '#9FD8E8', '#C9A45C'];
  const noteHtml = (col) => `<svg viewBox="-6 -20 18 22"><path d="M0 0 v-16 l10 -3 v14" stroke="${col}" stroke-width="2" fill="none"/><ellipse cx="-2" cy="0" rx="4" ry="3" fill="${col}"/><ellipse cx="8" cy="-3" rx="4" ry="3" fill="${col}"/></svg>`;
  const notes = (c, x, y, n, o = {}) => { for (let i = 0; i < n; i++) { const s = c.rnd(12, 17) * Math.max(0.8, c.u()), dx = c.rnd(-40, 40) * c.u() + (o.dx || 0), up = c.rnd(30, 70) * c.u(); c.part('scn-note', x, y, [{ transform: 'translate(-50%,-50%) scale(.4) rotate(-10deg)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${dx * 0.3}px,${-up * 0.4}px) scale(1) rotate(8deg)`, opacity: 1, offset: 0.3 }, { transform: `translate(-50%,-50%) translate(${dx}px,${-up}px) scale(.9) rotate(-8deg)`, opacity: 0 }], { dur: c.rnd(1200, 1700), delay: i * 110, ease: 'ease-out', size: s, h: s * 1.2, html: noteHtml(c.pick(NOTE_COL)) }); } };
  // (12/12) LP 를 손가락으로 돌리면(스크래치) 판 위 빛줄기가 손가락을 따라 돌고, 방향을 바꿀 때마다 '찌익!' / 앰프를 누르면 레벨 미터가 춤춤
  const LP = { x: 1012, y: 168, ry: 0.32 };
  const lpAng = (a) => Math.atan2((a.y - LP.y) / LP.ry, a.x - LP.x);
  const VU = '<svg viewBox="0 0 84 50" preserveAspectRatio="none">' + [0, 1, 2, 3, 4, 5, 6].map((i) => { const x = 4 + i * 11.5, d = (0.35 + (i % 3) * 0.12).toFixed(2); return `<rect x="${x}" width="8" y="10" height="40" fill="url(#vu)"><animate attributeName="y" values="38;${8 + (i * 7) % 20};30;${4 + (i * 5) % 14};38" dur="${d}s" repeatCount="indefinite"/><animate attributeName="height" values="12;${42 - (i * 7) % 20};20;${46 - (i * 5) % 14};12" dur="${d}s" repeatCount="indefinite"/></rect>`; }).join('') + '<defs><linearGradient id="vu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF6A5A"/><stop offset=".35" stop-color="#FFD25A"/><stop offset="1" stop-color="#6AE0A0"/></linearGradient></defs></svg>';
  // (12/12 2차) 기타: 그림은 rotate(-12, 700, 200). 줄 = 너트(700-2.4+k·0.96, 44) → 브리지(700-3.6+k·1.44, 184)
  const guitarLocal = (a) => { const an = 12 * Math.PI / 180, dx = a.x - 700, dy = a.y - 200; return { x: 700 + dx * Math.cos(an) - dy * Math.sin(an), y: 200 + dx * Math.sin(an) + dy * Math.cos(an) }; };
  const pluck = (c, py) => {
    const amps = [3.2, -2.6, 2.1, -1.7, 1.3, -1, 0.7, -0.45, 0.25, 0];
    const lines = [0, 1, 2, 3, 4, 5].map((k) => { const x0 = 697.6 + k * 0.96, x1 = 696.4 + k * 1.44, xm = x0 + (x1 - x0) * (py - 44) / 140, A = 1 - k * 0.08; const vals = amps.map((m) => `M${x0} 44 Q${(xm + m * A * 2).toFixed(2)} ${py} ${x1} 184`).join(';'); return `<path d="M${x0} 44 L${x1} 184" stroke="#FFF6E8" stroke-width="${(0.8 - k * 0.07).toFixed(2)}" fill="none" opacity=".95"><animate attributeName="d" values="${vals}" dur="${0.75 + k * 0.05}s" fill="freeze" begin="${(k * 0.018).toFixed(3)}s"/></path>`; }).join('');
    sprite(c, 640, 0, 120, 210, `<svg viewBox="640 0 120 210"><g transform="rotate(-12 700 200)">${lines}</g></svg>`, { life: 1000 });
  };
  SCENES.vinyl = {
    grab(c, a, p, pr) { if (!inBox(a, 948, 140, 1076, 198)) return false; pr.held = { ang: lpAng(a), acc: 0, dir: 0, sheen: sprite(c, LP.x - 56, LP.y - 30, 112, 36, '<svg viewBox="-56 -18 112 36"><g transform="scale(1 .32)"><g class="lpr"><path d="M-46 -10 A47 47 0 0 1 -6 -46" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".45"/><path d="M46 10 A47 47 0 0 1 6 46" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".25"/></g></g></svg>') }; return true; },
    hold(c, a, p, v, pr) {
      const h = pr.held, an = lpAng(a); let d = an - h.ang; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; h.ang = an; h.acc += d;
      const g = h.sheen.querySelector('.lpr'); if (g) g.setAttribute('transform', `rotate(${(h.acc * 180 / Math.PI).toFixed(1)})`);
      const dir = Math.sign(d); if (Math.abs(d) > 0.04 && dir && h.dir && dir !== h.dir) { const q = c.toBox(LP.x + 30, LP.y - 28); textPop(c, q.x, q.y, c.pick(['찌익!', '찍-', '위키위키']), { fs: 13, color: '#FFE9D6', font: '"Season BlackHan", inherit', dur: 800 }); c.nudge(dir * 2, 0); }
      if (Math.abs(d) > 0.04) h.dir = dir;
      if (Math.abs(h.acc - (h.lastN || 0)) > 1.2) { h.lastN = h.acc; const q = c.toBox(LP.x, LP.y - 20); notes(c, q.x, q.y, 1, { dx: dir * 20 }); }
    },
    drop(c, a, p, pr) { const h = pr.held; h.sheen.classList.remove('on'); setTimeout(() => h.sheen.remove(), 400); if (!pr.moved) { c.nudge(3, 0); const q = c.toBox(LP.x, LP.y); arcRing(c, q.x, q.y - 4 * c.u(), 'rgba(232,85,106,.9)', { r: 50, s: 1.3, dur: 700 }); notes(c, q.x, q.y - 20 * c.u(), 4); } },
    down(c, a, p) {
      const gl = guitarLocal(a);
      if (gl.x > 668 && gl.x < 732 && gl.y > 10 && gl.y < 202) { // 기타: 누른 높이에서 줄을 튕긴 듯 여섯 줄이 떨림 (줄 자리는 배너 그림과 같은 식) + 음표
        pluck(c, Math.max(60, Math.min(170, gl.y)));
        const q = c.toBox(a.x, a.y); notes(c, q.x + 16 * c.u(), q.y - 20 * c.u(), 3, { dx: 30 }); c.nudge(1, 0); return;
      }
      if (inBox(a, 816, 106, 920, 200)) { const q = c.toBox(868, 165); c.nudge(0, 2); for (let i = 0; i < 3; i++) c.ripple(q.x, q.y, { n: 1, w: 0.7 + i * 0.35, flat: 1, dur: 700, color: 'rgba(255,200,120,.8)' }); const st = c.state; if (!st.vu) { const g = uid('vu'); st.vu = sprite(c, 826, 138, 84, 50, VU.replace(/url\(#vu\)/g, `url(#${g})`).replace('id="vu"', `id="${g}"`), { life: 3200 }); setTimeout(() => { st.vu = null; }, 3600); } return; }
      if (inBox(a, 766, 66, 814, 200)) { const q = c.toBox(800, 80); for (let i = 0; i < 3; i++) arcRing(c, q.x, q.y, 'rgba(255,255,255,.85)', { r: 18 + i * 10, s: 1.5, dur: 900, delay: i * 150 }); return; }
      if (a.y < 60) { const q = c.toBox(870, 24); c.glow(q.x, q.y + 60 * c.u(), 140 * c.u(), c.pick(['rgba(255,184,107,.7)', 'rgba(242,163,192,.7)', 'rgba(159,216,232,.7)']), { dur: 1500 }); return; }
      notes(c, p.x, p.y, 3);
    },
    move(c, a, p, v, pr) { const now = performance.now(); if (now - (pr.pt || 0) < 130) return; pr.pt = now; notes(c, p.x, p.y, 1, { dx: -v.x * 0.03 }); },
    long(c) { // 무대 조명: 방이 어두워지고 색 조명이 훑고 지나감
      const st = c.state; if (!st.veil) st.veil = c.cover('scn-veil', 0, 0, 1, 1); st.veil.classList.add('on');
      const cols = ['rgba(255,184,107,.75)', 'rgba(242,100,160,.7)', 'rgba(110,200,255,.7)'];
      for (let i = 0; i < 6; i++) setTimeout(() => { const q = c.toBox(620 + i * 90, 120); c.glow(q.x, q.y, 120 * c.u(), cols[i % 3], { dur: 1300 }); }, i * 220);
      setTimeout(() => { const q = c.toBox(1012, 160); notes(c, q.x, q.y, 6); }, 600);
      setTimeout(() => st.veil.classList.remove('on'), 1900);
    },
  };

  // ---- 픽셀: 잉쿠(806~851,137~196) · 보석 (900,92)(962,76)(1018,92) · 블록 (880~952 / 1000~1048, y112~136) · 깃발(1086~1114,100~180) · 하트·LV 칸(위 오른쪽)
  const GEMS = [{ x: 900, y: 92, c: '#5CE0C8' }, { x: 962, y: 76, c: '#FF7AA8' }, { x: 1018, y: 92, c: '#FFD34A' }];
  const PXF = '"Season Galmuri", monospace';
  const pxBurst = (c, x, y, n, cols, o = {}) => { for (let i = 0; i < n; i++) { const dx = c.rnd(-1, 1) * (o.w || 40) * c.u(), up = c.rnd(20, o.up || 50) * c.u(), s = (o.s || 5) * Math.max(0.8, c.u()); c.part('scn-px', x, y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${dx * 0.5}px,${-up}px)`, opacity: 1, offset: 0.4, easing: 'ease-in' }, { transform: `translate(-50%,-50%) translate(${dx}px,${up * 0.6}px)`, opacity: 0 }], { dur: c.rnd(600, 900), delay: i * 15, ease: 'ease-out', size: s, color: c.pick(cols) }); } };
  // (12/12) 동전 모으기: 블록을 깨면 동전, 보석은 동전 3개 — 위 칸에 쌓이고(이 기기에 기억), 10개마다 레벨이 하나씩 오름
  const DIG = { 0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'], L: ['100', '100', '100', '100', '111'], V: ['101', '101', '101', '101', '010'], ' ': ['000', '000', '000', '000', '000'] };
  const pxText = (str, x0, y0, col) => { let o = '', x = x0; for (const ch of str) { const g = DIG[ch]; if (g) g.forEach((row, r) => [...row].forEach((v, k) => { if (v === '1') o += `<rect x="${x + k * 3}" y="${y0 + r * 3}" width="3" height="3" fill="${col}"/>`; })); x += 13; } return o; };
  const coinsGet = () => { try { return +localStorage.getItem('pxCoins') || 0; } catch { return 0; } };
  const coinsSet = (n) => { try { localStorage.setItem('pxCoins', String(n)); } catch {} };
  const hud = (c) => {
    const st = c.state, n = coinsGet(), lv = 7 + Math.floor(n / 10);
    const html = `<svg viewBox="0 0 202 24" shape-rendering="crispEdges"><rect x="-4" y="-2" width="${24 + String(n % 1000).length * 13}" height="22" fill="#1E1E2E" opacity=".75"/><rect x="0" y="3" width="12" height="10" fill="#FFD34A"/><rect x="2" y="1" width="8" height="14" fill="#FFD34A"/><rect x="4" y="4" width="2" height="8" fill="#E0A82A"/>${pxText(String(n % 1000), 17, 1, '#FFFFFF')}<rect x="130" y="0" width="72" height="22" fill="#1E1E2E"/>${pxText('LV ' + lv, 138, 4, '#FFE27A')}</svg>`;
    if (!st.hud) st.hud = sprite(c, 916, 10, 202, 24, html, { cls: 'scn-hud' }); else st.hud.innerHTML = html;
  };
  const addCoins = (c, k, q) => {
    const n0 = coinsGet(), n1 = n0 + k; coinsSet(n1); hud(c); const h = c.toBox(930, 16);
    for (let i = 0; i < k; i++) c.part('scn-px', q.x, q.y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(${(h.x - q.x) * 0.3}px,${-24 * c.u()}px)`, opacity: 1, offset: 0.3 }, { transform: `translate(-50%,-50%) translate(${h.x - q.x}px,${h.y - q.y}px) scale(.6)`, opacity: 0.4 }], { dur: 700, delay: i * 90, ease: 'cubic-bezier(.4,0,.8,.6)', size: 7 * Math.max(0.8, c.u()), color: '#FFD34A', css: { boxShadow: 'inset -2px -2px 0 #E0A82A' } });
    if (Math.floor(n1 / 10) > Math.floor(n0 / 10)) setTimeout(() => { const l = c.toBox(1082, 40); textPop(c, l.x - 40 * c.u(), l.y + 10 * c.u(), '레벨 업!', { font: PXF, color: '#FFE27A', fs: 16, dur: 1800 }); pxBurst(c, l.x, l.y, 14, ['#FFD34A', '#5CE0C8', '#FF7AA8', '#FFFFFF'], { w: 50, up: 40 }); }, 650);
  };

  // (12/12 2차) 픽셀 미니게임 '잉쿠 달리기': 깃발을 누르거나 꾹 누르면 시작. 누르면 점프(공중에서 한 번 더), 블록은 넘고 날아오는 지우개는 그냥 지나가게(뛰면 부딪힘).
  // 동전은 모아서 위 칸 동전에 더해짐. 최고 점수는 이 기기에 기억. 끝나면 누르면 다시, 꾹 누르면 나가기(가만두면 10초 뒤 저절로)
  const GRD = 180, INKP = ['00111100', '01111110', '11111111', '11w11w11', '11111111', '01111110'];
  const bestGet = () => { try { return +localStorage.getItem('pxBest') || 0; } catch { return 0; } };
  const bestSet = (n) => { try { localStorage.setItem('pxBest', String(n)); } catch {} };
  const gfont = (n) => `700 ${n}px "Season Galmuri", monospace`;
  const gtext = (g, txt, x, y, n, col, al = 'left') => { g.font = gfont(n); g.textAlign = al; g.textBaseline = 'top'; g.fillStyle = '#2A2470'; g.fillText(txt, x + 2, y + 2); g.fillStyle = col; g.fillText(txt, x, y); };
  const gameStart = (c) => {
    const st = c.state; if (st.game) return;
    const cv = document.createElement('canvas'); cv.className = 'scn-game'; c.layer.appendChild(cv);
    c.box.classList.add('ss-game'); try { c.media.pause && c.media.pause(); } catch {}
    try { document.fonts && document.fonts.load(gfont(16)); } catch {}
    const bg = new Image(); bg.src = 'season/pixel-game.svg';
    const G = st.game = { cv, bg, mode: 'ready', modeAt: performance.now(), last: performance.now(), raf: 0, best: bestGet() };
    const reset = () => Object.assign(G, { y: GRD - 21, vy: 0, jumps: 0, obs: [], coins: [], fx: [], speed: 300, dist: 0, got: 0, tnext: 1.1, cnext: 0.7, run: 0, newBest: false });
    G.reset = reset; reset();
    const loop = (now) => {
      const dt = Math.min(0.033, (now - G.last) / 1000); G.last = now;
      const M = c.M; if (!M.W) { G.raf = requestAnimationFrame(loop); return; }
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(M.W * dpr), H = Math.round(M.H * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.imageSmoothingEnabled = false;
      g.setTransform(dpr * M.k, 0, 0, dpr * M.k, dpr * M.left, dpr * M.top);
      const vx0 = Math.max(0, -M.left / M.k), px = vx0 + 70;
      if (G.bg.complete && G.bg.naturalWidth) g.drawImage(G.bg, 0, 0, 1128, 220); else { g.fillStyle = '#7EC8F0'; g.fillRect(0, 0, 1128, 220); }
      if (G.mode === 'run') {
        G.run += dt; G.speed = Math.min(640, 300 + G.run * 9); const dx = G.speed * dt; G.dist += dx;
        G.vy += 1750 * dt; G.y += G.vy * dt; if (G.y >= GRD - 21) { G.y = GRD - 21; G.vy = 0; G.jumps = 0; }
        G.tnext -= dt; if (G.tnext <= 0) { const r = Math.random(), kind = G.run > 6 && r < 0.22 ? 'bird' : r < 0.62 ? 'block' : 'tall'; G.obs.push(kind === 'bird' ? { k: kind, x: 1150, y: 120, w: 26, h: 14 } : kind === 'tall' ? { k: kind, x: 1150, y: GRD - 40, w: 20, h: 40 } : { k: kind, x: 1150, y: GRD - 22, w: 22, h: 22 }); G.tnext = Math.max(260 / G.speed + 0.3, (0.55 + Math.random() * 0.8) * (420 / G.speed + 0.35)); }
        G.cnext -= dt; if (G.cnext <= 0) { const y0 = 104 + Math.random() * 40, n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) G.coins.push({ x: 1150 + i * 22, y: y0 - Math.sin(i / Math.max(1, n - 1) * Math.PI) * 14 }); G.cnext = 1.4 + Math.random() * 1.6; }
        for (const o of G.obs) o.x -= dx * (o.k === 'bird' ? 1.25 : 1); for (const k of G.coins) k.x -= dx;
        G.obs = G.obs.filter((o) => o.x > vx0 - 40); G.coins = G.coins.filter((k) => k.x > vx0 - 30 && !k.got);
        const P = { x: px - 12, y: G.y, w: 24, h: 21 };
        for (const k of G.coins) if (Math.abs(k.x - (P.x + 12)) < 15 && Math.abs(k.y - (P.y + 10)) < 16) { k.got = true; G.got++; G.fx.push({ x: k.x, y: k.y, t: 0, s: '+1' }); }
        for (const o of G.obs) if (P.x + 3 < o.x + o.w && P.x + P.w - 3 > o.x && P.y + 3 < o.y + o.h && P.y + P.h - 2 > o.y) { G.mode = 'over'; G.modeAt = now; const sc = Math.floor(G.dist / 20) + G.got * 5; G.score = sc; if (sc > G.best) { G.best = sc; G.newBest = true; bestSet(sc); } if (G.got) { coinsSet(coinsGet() + G.got); } c.nudge(3, 0); break; }
      }
      // 그리기: 동전 · 장애물 · 잉쿠 · 점수
      for (const k of G.coins) { g.fillStyle = '#FFD34A'; g.fillRect(k.x - 5, k.y - 7, 10, 14); g.fillRect(k.x - 7, k.y - 5, 14, 10); g.fillStyle = '#E0A82A'; g.fillRect(k.x - 1, k.y - 4, 2, 8); }
      for (const o of G.obs) {
        if (o.k === 'bird') { g.fillStyle = '#F2A3C0'; g.fillRect(o.x, o.y, o.w, o.h); g.fillStyle = '#6E7BA3'; g.fillRect(o.x + o.w - 8, o.y, 8, o.h); g.fillStyle = '#FFFFFF'; g.fillRect(o.x + 3, o.y + 3, 6, 3); }
        else { for (let yy = o.y; yy < o.y + o.h - 1; yy += 20) { const hh = Math.min(20, o.y + o.h - yy); g.fillStyle = '#8C6FE0'; g.fillRect(o.x, yy, o.w, hh); g.fillStyle = '#A88CF5'; g.fillRect(o.x + 2, yy + 2, o.w - 4, hh - 4); g.fillStyle = '#E9E1FF'; g.fillRect(o.x + o.w / 2 - 1, yy + 5, 2, hh - 10); } }
      }
      const s = 3, ix = px - 12, iy = Math.round(G.y), step = G.mode === 'run' && G.y >= GRD - 22 ? Math.floor(now / 110) % 2 : 0;
      INKP.forEach((row, j) => [...row].forEach((v, i2) => { if (v === '0') return; g.fillStyle = v === 'w' ? '#FFFFFF' : '#6657D6'; g.fillRect(ix + i2 * s, iy + j * s, s, s); if (v === 'w') { g.fillStyle = '#17183A'; g.fillRect(ix + i2 * s + 1, iy + j * s + 1, 2, 2); } }));
      g.fillStyle = '#5345C0'; for (let l = 0; l < 4; l++) g.fillRect(ix + 2 + l * 6 + (l % 2 === step ? 1 : -1), iy + 18, 3, 3 + (l % 2 === step ? 1 : 0));
      if (G.mode === 'over') { g.fillStyle = '#FF7AA8'; g.fillRect(ix + 6, iy + 12, 12, 2); }
      for (const f of G.fx) { f.t += dt; gtext(g, f.s, f.x, f.y - 10 - f.t * 30, 12, '#FFE27A'); } G.fx = G.fx.filter((f) => f.t < 0.7);
      const sc = G.mode === 'over' ? G.score : Math.floor(G.dist / 20) + G.got * 5;
      gtext(g, String(sc), vx0 + 16, 12, 18, '#FFFFFF'); gtext(g, '최고 ' + G.best, 1112, 12, 12, '#FFE27A', 'right');
      const mid = (vx0 + 1128) / 2;
      if (G.mode === 'ready') { gtext(g, '잉쿠 달리기', mid, 62, 22, '#FFE27A', 'center'); gtext(g, '누르면 시작 · 누르면 점프 · 공중에서 한 번 더', mid, 96, 11, '#FFFFFF', 'center'); gtext(g, '지우개는 뛰지 말고 그냥 지나가요', mid, 114, 11, '#FFFFFF', 'center'); }
      if (G.mode === 'over') { gtext(g, '게임 끝', mid, 54, 22, '#FFFFFF', 'center'); gtext(g, (G.newBest ? '새 기록! ' : '') + '점수 ' + G.score + (G.got ? ' · 동전 ' + G.got : ''), mid, 86, 13, G.newBest ? '#FFE27A' : '#FFFFFF', 'center'); gtext(g, '다시 하려면 누르기 · 꾹 누르면 나가기', mid, 108, 11, '#FFFFFF', 'center'); }
      if (G.mode !== 'run' && now - G.modeAt > 10000) { gameEnd(c); return; }
      G.raf = requestAnimationFrame(loop);
    };
    G.raf = requestAnimationFrame(loop);
  };
  const gameTap = (c) => {
    const G = c.state.game, now = performance.now(); if (!G) return;
    if (G.mode === 'ready') { G.mode = 'run'; G.modeAt = now; return; }
    if (G.mode === 'over') { if (now - G.modeAt > 600) { G.reset(); G.mode = 'run'; G.modeAt = now; } return; }
    if (G.jumps < 2) { G.vy = G.jumps ? -470 : -560; G.jumps++; }
  };
  const gameEnd = (c) => {
    const st = c.state, G = st.game; if (!G) return; cancelAnimationFrame(G.raf); st.game = null;
    G.cv.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = () => G.cv.remove();
    c.box.classList.remove('ss-game'); try { const pr = c.media.play && c.media.play(); if (pr && pr.catch) pr.catch(() => {}); } catch {}
    if (coinsGet() > 0) hud(c);
  };
  SCENES.pixel = {
    lock: (c) => !!c.state.game,
    stop(c) { const G = c.state.game; if (G) cancelAnimationFrame(G.raf); },
    init(c) { if (coinsGet() > 0) hud(c); },
    down(c, a, p) {
      if (c.state.game) { gameTap(c); return; }
      const g = GEMS.find((g) => Math.hypot(a.x - g.x, a.y - g.y) < 18);
      if (g) { const q = c.toBox(g.x, g.y); c.part('scn-px', q.x, q.y, [{ transform: 'translate(-50%,-50%) scale(1.6)', opacity: 1 }, { transform: `translate(-50%,-50%) translate(0,${-20 * c.u()}px) scale(2)`, opacity: 1, offset: 0.3 }, { transform: `translate(-50%,-50%) translate(0,${-30 * c.u()}px) scale(.8)`, opacity: 0 }], { dur: 700, ease: 'ease-out', size: 8 * Math.max(0.8, c.u()), color: g.c }); textPop(c, q.x, q.y - 10 * c.u(), '+3', { font: PXF, color: g.c, fs: 13 }); addCoins(c, 3, q); return; }
      if (inBox(a, 878, 110, 954, 138) || inBox(a, 998, 110, 1050, 138)) { const bx = Math.floor((a.x - (a.x < 960 ? 880 : 1000)) / 24) * 24 + (a.x < 960 ? 880 : 1000) + 12, q = c.toBox(bx, 124); c.nudge(0, -2); pxBurst(c, q.x, q.y, 10, ['#8C6FE0', '#A88CF5', '#E9E1FF'], { w: 46, up: 46 }); addCoins(c, 1, c.toBox(bx, 108)); return; }
      if (inBox(a, 796, 130, 860, 200)) { const q = c.toBox(828, 132); c.nudge(0, -4); textPop(c, q.x, q.y - 10 * c.u(), '!', { font: PXF, color: '#FFD34A', fs: 18, dur: 900 }); if (!c.state.told) { c.state.told = true; bubble(c, 880, 128, '깃발을 눌러 봐!', { tail: 40, ink: '#2A2470', line: '#6657D6', life: 2200 }); } pxBurst(c, c.toBox(828, 180).x, c.toBox(828, 180).y, 6, ['#FFFFFF', '#CFEFD3'], { w: 30, up: 14, s: 4 }); return; }
      if (inBox(a, 1078, 94, 1122, 186)) { const q = c.toBox(1100, 100); pxBurst(c, q.x, q.y, 10, ['#FFD34A', '#5CE0C8', '#FF7AA8', '#FFFFFF'], { w: 40, up: 40 }); gameStart(c); return; }
      if (inBox(a, 970, 6, 1122, 34)) { hud(c); const q = c.toBox(1080, 20); pxBurst(c, q.x, q.y + 10 * c.u(), 6, ['#E8556A', '#FFFFFF'], { w: 30, up: 16, s: 4 }); return; }
      if (a.y > 178) { pxBurst(c, p.x, p.y, 7, ['#D98A48', '#C67B3C', '#6FD07A'], { w: 30, up: 30, s: 4 }); return; }
      for (let i = 0; i < 4; i++) c.part('scn-px', p.x + c.rnd(-18, 18), p.y + c.rnd(-12, 12), [{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.3 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.6 }, { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }], { dur: 700, delay: i * 90, ease: 'steps(4)', size: 6 * Math.max(0.8, c.u()), color: c.pick(['#FFFFFF', '#FFE27A']) });
    },
    move(c, a, p, v, pr) { if (c.state.game) return; const now = performance.now(); if (now - (pr.pt || 0) < 50) return; pr.pt = now; c.part('scn-px', p.x, p.y, [{ transform: 'translate(-50%,-50%)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 }], { dur: 500, ease: 'steps(3)', size: 6 * Math.max(0.8, c.u()), color: c.pick(['#FFD34A', '#5CE0C8', '#FF7AA8']) }); },
    long(c) { if (c.state.game) { if (c.state.game.mode !== 'run') gameEnd(c); return; } gameStart(c); return; /* 예전 꾹: 축하 */ const q = c.toBox(960, 60); textPop(c, q.x, q.y, '레벨 업!', { font: PXF, color: '#FFE27A', fs: 22, dur: 2000 }); for (let k = 0; k < 3; k++) setTimeout(() => { const r = c.toBox(c.rnd(640, 1100), c.rnd(30, 110)); pxBurst(c, r.x, r.y, 14, ['#FFD34A', '#5CE0C8', '#FF7AA8', '#8C6FE0', '#FFFFFF'], { w: 70, up: 60 }); }, k * 260); },
  };

  // ---- 네온: 간판 A(694~810,44~88) · B(968~1002,30~122) · 화살표(850~920,140~152) · 빌딩 y40~184 · 젖은 길 y>184 · 달(1090,30)
  // (12/12) 네온 글씨 쓰기: 빈 하늘·빌딩 위를 끌면 손가락 길이 빛나는 네온 선으로 남았다가, 놓으면 지직 깜빡이고 꺼짐 (색은 분홍 → 하늘 → 노랑 차례로)
  const NEONC = ['#FF4FA3', '#4FE6FF', '#FFE27A', '#B98CFF'];
  const neonStart = (c, p) => {
    const st = c.state, col = NEONC[(st.nc = ((st.nc || 0) + 1)) % NEONC.length];
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'scn-paint'); svg.setAttribute('width', c.M.W); svg.setAttribute('height', c.M.H);
    svg.style.filter = `drop-shadow(0 0 3px ${col}) drop-shadow(0 0 9px ${col})`;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', '#FFFFFF'); path.setAttribute('stroke-width', Math.max(2.4, 3 * c.u())); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    const halo = path.cloneNode(); halo.setAttribute('stroke', col); halo.setAttribute('stroke-width', Math.max(5, 7 * c.u())); halo.setAttribute('opacity', '.7');
    svg.append(halo, path); c.layer.appendChild(svg);
    return { svg, path, halo, col, d: `M${p.x.toFixed(1)} ${p.y.toFixed(1)}`, n: 0, len: 0, lx: p.x, ly: p.y, pts: [[p.x, p.y]] };
  };
  // (12/12 2차) 그린 선이 고리처럼 닫히면: 동그라미에 가까우면 반듯한 네온 고리로 딱 맞춰져 켜지고(반짝이 + 지직), 다른 닫힌 모양은 안이 은은하게 차오름
  const neonShape = (c, n) => {
    const P = n.pts; if (P.length < 12 || n.len < 120) return false;
    const [x0, y0] = P[0], [x1, y1] = P[P.length - 1];
    let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9, cx = 0, cy = 0; for (const [x, y] of P) { mnx = Math.min(mnx, x); mny = Math.min(mny, y); mxx = Math.max(mxx, x); mxy = Math.max(mxy, y); cx += x; cy += y; }
    const diag = Math.hypot(mxx - mnx, mxy - mny); if (Math.hypot(x1 - x0, y1 - y0) > Math.max(34, diag * 0.32) || diag < 40) return false;
    cx /= P.length; cy /= P.length; const rs = P.map(([x, y]) => Math.hypot(x - cx, y - cy)), R = rs.reduce((a, b) => a + b, 0) / rs.length, sd = Math.sqrt(rs.reduce((a, r) => a + (r - R) * (r - R), 0) / rs.length);
    const NS = 'http://www.w3.org/2000/svg', svg = n.svg;
    if (sd / R < 0.2) { // 동그라미 → 반듯한 고리
      n.path.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }); n.halo.animate([{ opacity: 0.7 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
      const mk = (stroke, w, op) => { const e = document.createElementNS(NS, 'circle'); e.setAttribute('cx', cx); e.setAttribute('cy', cy); e.setAttribute('r', R); e.setAttribute('fill', 'none'); e.setAttribute('stroke', stroke); e.setAttribute('stroke-width', w); e.setAttribute('opacity', op); svg.appendChild(e); return e; };
      const halo = mk(n.col, Math.max(6, 8 * c.u()), '.75'), core = mk('#FFFFFF', Math.max(2.6, 3.2 * c.u()), '1'), inner = mk(n.col, Math.max(1.5, 2 * c.u()), '.55'); inner.setAttribute('r', R * 0.78);
      for (const e of [halo, core, inner]) { e.style.transformOrigin = `${cx}px ${cy}px`; e.animate([{ transform: 'scale(.86)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'backwards' }); }
      for (let i = 0; i < 12; i++) { const an = (i / 12) * Math.PI * 2; c.twinkle(cx + Math.cos(an) * R, cy + Math.sin(an) * R, { color: i % 2 ? '#FFFFFF' : n.col, size: 8, delay: 200 + i * 40 }); }
      textPop(c, cx, cy, '딩!', { fs: 15, color: '#FFFFFF', font: '"Season Orbit", inherit', dur: 1100, delay: 250 });
      svg.animate([{ opacity: 1 }, { opacity: 1, offset: 0.72 }, { opacity: 0.2, offset: 0.76 }, { opacity: 1, offset: 0.8 }, { opacity: 0.15, offset: 0.86 }, { opacity: 0.9, offset: 0.9 }, { opacity: 0 }], { duration: 5200 }).onfinish = () => svg.remove();
      return true;
    }
    // 그 밖의 닫힌 모양: 안이 은은하게 차오르는 간판
    const fill = n.halo.cloneNode(); fill.setAttribute('d', n.d + ' Z'); fill.setAttribute('fill', n.col); fill.setAttribute('stroke', 'none'); fill.setAttribute('opacity', '0'); svg.insertBefore(fill, svg.firstChild);
    fill.animate([{ opacity: 0 }, { opacity: 0.32 }], { duration: 500, fill: 'forwards' });
    svg.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0.2, offset: 0.74 }, { opacity: 0.9, offset: 0.8 }, { opacity: 0 }], { duration: 4200 }).onfinish = () => svg.remove();
    return true;
  };
  SCENES.neon = {
    down(c, a, p, pr) {
      if (inBox(a, 688, 38, 816, 94) || inBox(a, 962, 24, 1008, 128)) { // 간판: 지직 깜빡였다 더 밝게
        const A = a.x < 900, q = c.toBox(A ? 752 : 985, A ? 66 : 76), col = A ? 'rgba(255,79,163,.9)' : 'rgba(79,230,255,.9)';
        const st = c.state; const key = A ? 'na' : 'nb'; if (!st[key]) st[key] = c.cover('scn-neonoff', A ? 690 : 964, A ? 40 : 26, A ? 124 : 42, A ? 52 : 100);
        st[key].animate([{ opacity: 0 }, { opacity: 0.9 }, { opacity: 0.1 }, { opacity: 0.85 }, { opacity: 0 }], { duration: 520, easing: 'steps(5)' });
        setTimeout(() => c.glow(q.x, q.y, (A ? 110 : 80) * c.u(), col, { dur: 1300 }), 520); pr.done = true; return;
      }
      if (inBox(a, 844, 134, 926, 158)) { const q = c.toBox(930, 146); for (let i = 0; i < 6; i++) c.twinkle(q.x + i * 14 * c.u(), q.y, { color: '#FFE27A', size: 8, delay: i * 70 }); pr.done = true; return; }
      if (a.y > 184) { c.ripple(p.x, p.y, { n: 3, w: 0.9, color: c.pick(['rgba(255,79,163,.9)', 'rgba(79,230,255,.9)', 'rgba(184,168,255,.9)']) }); c.splash(p.x, p.y, { n: 6, color: '#C8C0FF', power: 0.7 }); pr.done = true; return; }
      if (near(a, { x: 1090, y: 30 }, 22)) { const s = c.toBox(1090, 30); c.glow(s.x, s.y, 50 * c.u(), 'rgba(242,233,255,.9)', { dur: 1400 }); pr.done = true; return; }
      // 빌딩·하늘: 손을 떼었을 때 끌지 않았으면 창문 불/별똥별, 끌었으면 네온 글씨 (up 에서) — 그리는 동안 스크롤 막음
      pr.lock = true;
    },
    move(c, a, p, v, pr) {
      if (pr.done) return;
      if (!pr.neon) { if (Math.hypot(p.x - pr.p.x, p.y - pr.p.y) < 8) return; pr.neon = neonStart(c, pr.p); }
      const n = pr.neon, dl = Math.hypot(p.x - n.lx, p.y - n.ly); if (dl < 3) return; n.len += dl; n.lx = p.x; n.ly = p.y;
      n.d += ` L${p.x.toFixed(1)} ${p.y.toFixed(1)}`; n.path.setAttribute('d', n.d); n.halo.setAttribute('d', n.d); n.pts.push([p.x, p.y]);
      if (n.len > 2600) { pr.done = true; this.up(c, a, p, pr); }
    },
    up(c, a, p, pr) {
      if (pr.neon && neonShape(c, pr.neon)) { pr.neon = null; return; }
      if (pr.neon) { const s = pr.neon.svg; pr.neon = null; s.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0.15, offset: 0.5 }, { opacity: 0.9, offset: 0.55 }, { opacity: 0.2, offset: 0.62 }, { opacity: 0.8, offset: 0.7 }, { opacity: 0 }], { duration: 3200, easing: 'linear' }).onfinish = () => s.remove(); return; }
      if (pr.done || pr.moved) return;
      if (a.y > 40) { // 빌딩: 누른 자리 창문에 불이 켜짐 (잠시 뒤 꺼짐)
        const cx = Math.round(a.x / 10) * 10, cy = Math.round(a.y / 12) * 12, q = c.toBox(cx, cy), col = c.pick(['#FFE2A0', '#FFD27A', '#A8E8FF', '#FFB8E0']);
        c.part('scn-win2', q.x, q.y, [{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { dur: 4200, size: 5 * c.u(), h: 6 * c.u(), color: col, css: { boxShadow: `0 0 6px ${col}` } }); c.glow(q.x, q.y, 18 * c.u(), 'rgba(255,226,160,.7)', { dur: 900 }); return;
      }
      comet(c, p.x, p.y, c.rnd(150, 165), c.rnd(140, 240) * c.u(), '#F2E9FF');
    },
    long(c) { // 정전: 도시가 꺼졌다가 창문이 하나씩 다시 켜짐
      const st = c.state; if (!st.veil) st.veil = c.cover('scn-veil', 0, 0, 1, 1); st.veil.classList.add('on');
      setTimeout(() => { st.veil.classList.remove('on'); for (let i = 0; i < 18; i++) { const q = c.toBox(c.rnd(560, 1120), c.rnd(60, 175)); c.twinkle(q.x, q.y, { color: c.pick(['#FFE2A0', '#A8E8FF', '#FFB8E0']), size: 7, delay: i * 50 }); } const s = c.toBox(752, 66); c.glow(s.x, s.y, 120 * c.u(), 'rgba(255,79,163,.9)', { dur: 1400 }); }, 1100);
    },
  };

  // ---- 북유럽: 커튼(596~668, 6~206) · 창(640~804, 18~150) · 팜파스(850~950, 10~95) · 거울(1000,56) · 초(1060,140~176) · 머그(1027,168)
  // (12/12) 커튼 치기: 커튼을 옆으로 끌면 린넨 커튼이 창을 가리며 방이 포근하게 어두워짐(촛불만 또렷). 반쯤 넘기면 다 치고, 다시 끌면 걷힘
  const fluff = (c, x, y, n, o = {}) => { for (let i = 0; i < n; i++) c.flutter('scn-mote', x + c.rnd(-10, 10), y, { size: c.rnd(3, 5), color: '#F3E9D2', up: c.rnd(10, 30) * c.u(), fall: c.rnd(20, 60) * c.u(), wind: (o.wind || 0) + c.rnd(-50, 50), delay: i * 80, dur: c.rnd(2200, 3200), flip: false, spin: 0 }); };
  // (12/12 3차 '커튼이 아직 부자연스러움') 커튼 한 장을 통째로 다시 그림: 왼쪽 끝은 봉에 고정, 오른쪽 끝을 끌면 주름 간격이 넓어지며 펼쳐짐(모일 땐 주름이 깊고 촘촘),
  // 밑단이 움직임보다 늦게 따라와 살랑(용수철), 창 앞을 가린 부분은 바깥 빛이 린넨에 비쳐 밝고 창살 그림자가 은은히. 다 걷히면 덧그림을 치우고 영상 속 커튼으로 돌아감
  const CUR = { x0: 596, y0: 7, h: 199, open: 70, closed: 216, win0: 640, win1: 804 };
  const curtainSvg = (W, sway, id) => {
    const f = Math.max(0, Math.min(1, (W - CUR.open) / (CUR.closed - CUR.open))), N = 9, H = CUR.h, A = 1.2 + 2.4 * (1 - f), sw = sway * 26;
    const bx = (x) => x + sw * (0.35 + 0.65 * x / W); // 밑단은 흔들림만큼 밀림 (봉 쪽 왼쪽 끝은 덜)
    let hem = ''; for (let k = N; k >= 0; k--) { const x = W * k / N; hem += ` L${bx(x).toFixed(1)} ${(H + (k % 2 ? A : -A * 0.4)).toFixed(1)}`; }
    const outline = `M0 0 H${W.toFixed(1)} Q${(W + sw * 0.5).toFixed(1)} ${H * 0.55} ${bx(W).toFixed(1)} ${H}${hem.replace(/^ L/, ' L')} Q${(sw * 0.15).toFixed(1)} ${H * 0.55} 0 0Z`;
    const sh = (0.1 + 0.24 * (1 - f)).toFixed(2), hl = (0.25 + 0.2 * (1 - f)).toFixed(2), gap = W / N;
    let folds = ''; for (let k = 1; k < N; k++) { const x = gap * k, bend = (k % 2 ? 1 : -1) * (1.5 + 2 * (1 - f)); folds += `<path d="M${x.toFixed(1)} 2 Q${(x + bend + sw * 0.3).toFixed(1)} ${H * 0.5} ${bx(x).toFixed(1)} ${H - 1}" stroke="#B9AA90" stroke-opacity="${sh}" stroke-width="${(gap * 0.42).toFixed(1)}" fill="none"/><path d="M${(x + gap * 0.32).toFixed(1)} 2 Q${(x + gap * 0.32 + bend * 0.6 + sw * 0.3).toFixed(1)} ${H * 0.5} ${bx(x + gap * 0.32).toFixed(1)} ${H - 1}" stroke="#FFFFFF" stroke-opacity="${hl}" stroke-width="${(gap * 0.16).toFixed(1)}" fill="none"/>`; }
    const w0 = CUR.win0 - CUR.x0, w1 = Math.min(W, CUR.win1 - CUR.x0), lit = w1 > w0 ? `<rect x="${w0 - 10}" y="0" width="${(w1 - w0 + 20).toFixed(1)}" height="160" fill="url(#${id}l)"/>${W > 722 - CUR.x0 + 4 ? `<path d="M${722 - CUR.x0} 12 V142" stroke="#8E8576" stroke-opacity=".06" stroke-width="3"/>` : ''}` : '';
    let rings = ''; for (let k = 0; k <= N; k++) rings += `<circle cx="${(gap * k).toFixed(1)}" cy="-1" r="2.3" fill="none" stroke="#A8916E" stroke-width="1.2"/>`;
    return `<svg viewBox="-6 -6 ${(W + 40).toFixed(1)} ${H + 14}" preserveAspectRatio="none"><defs><clipPath id="${id}"><path d="${outline}"/></clipPath><radialGradient id="${id}l" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#FFFBF0" stop-opacity=".42"/><stop offset=".7" stop-color="#FFFBF0" stop-opacity=".22"/><stop offset="1" stop-color="#FFFBF0" stop-opacity="0"/></radialGradient><linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#E9E0D1"/><stop offset=".55" stop-color="#F1EADF"/><stop offset="1" stop-color="#E4DACB"/></linearGradient></defs><path d="${outline}" fill="url(#${id}g)"/><g clip-path="url(#${id})">${folds}${lit}</g><path d="${outline}" fill="none" stroke="#CDBFA8" stroke-width=".8"/>${rings}</svg>`;
  };
  const curtainRun = (c) => {
    const st = c.state, K = st.cur; if (K.raf) return; let last = performance.now();
    const step = (t) => {
      const dt = Math.min(0.033, (t - last) / 1000); last = t;
      if (K.held) { K.vw = (K.target - K.w) * 18; K.w += (K.target - K.w) * Math.min(1, dt * 18); K.sv += (-(K.sway - K.drag) * 120 - K.sv * 9) * dt; K.sway += K.sv * dt; }
      else { K.vw += (-(K.w - K.target) * 90 - K.vw * 13) * dt; K.w += K.vw * dt; K.sv += (-(K.sway) * 110 - K.sv * 5.5) * dt + (-K.vw * 0.004) * dt * 60; K.sway += K.sv * dt; }
      K.sway = Math.max(-0.5, Math.min(0.5, K.sway));
      const u = c.u(), W = Math.max(CUR.open - 2, Math.min(CUR.closed + 6, K.w)), f = Math.max(0, Math.min(1, (W - CUR.open) / (CUR.closed - CUR.open)));
      K.el.innerHTML = curtainSvg(W, K.sway, K.id);
      Object.assign(K.el.style, { left: c.toBox(CUR.x0 - 6, 0).x + 'px', top: c.toBox(0, CUR.y0 - 6).y + 'px', width: (W + 40) * u + 'px', height: (CUR.h + 14) * u + 'px' });
      K.dim.style.opacity = String(f * 0.8);
      const settled = !K.held && Math.abs(K.w - K.target) < 0.4 && Math.abs(K.vw) < 2 && Math.abs(K.sway) < 0.004 && Math.abs(K.sv) < 0.02;
      if (settled && K.target <= CUR.open) { K.el.remove(); K.dim.remove(); st.cur = null; return; } // 다 걷힘 → 영상 속 커튼으로
      K.raf = settled ? 0 : requestAnimationFrame(step);
    };
    K.raf = requestAnimationFrame(step);
  };
  const curtainGet = (c) => {
    const st = c.state; if (st.cur) return st.cur;
    const dim = c.cover('scn-cozy on', 0, 0, 1128, 220); dim.style.opacity = '0'; dim.style.transition = 'none';
    const el = document.createElement('i'); el.className = 'scn-curtain2'; c.layer.appendChild(el);
    return (st.cur = { el, dim, id: uid('cur'), w: CUR.open, vw: 0, target: CUR.open, sway: 0, sv: 0, drag: 0, held: false, raf: 0 });
  };
  const curtainW = (c) => (c.state.cur ? c.state.cur.target : CUR.open);
  SCENES.nordic = {
    grab(c, a, p, pr) {
      const w = curtainW(c), right = CUR.x0 + w; if (!inBox(a, CUR.x0 - 6, 4, right + 12, 212)) return false;
      const K = curtainGet(c); K.held = true; pr.held = { w0: K.target, x0: a.x, t0: performance.now() }; curtainRun(c); return true;
    },
    hold(c, a, p, v, pr) { const K = c.state.cur; if (!K) return; K.target = Math.max(CUR.open - 4, Math.min(CUR.closed + 4, pr.held.w0 + (a.x - pr.held.x0))); K.drag = Math.max(-0.4, Math.min(0.4, -v.x / 2200)); curtainRun(c); },
    drop(c, a, p, pr) {
      const K = c.state.cur; if (!K) return; K.held = false; K.drag = 0;
      if (!pr.moved) { // 누르기: 닫혀 있으면 걷고, 열려 있으면 살랑 흔들리기만
        if (pr.held.w0 > CUR.open + 10) K.target = CUR.open; else { K.sv += 1.2; const q = c.toBox(632, 100); c.part('scn-sheen', q.x - 30 * c.u(), q.y, [{ transform: 'translate(-50%,-50%) translateX(0)', opacity: 0 }, { transform: `translate(-50%,-50%) translateX(${30 * c.u()}px)`, opacity: 0.6, offset: 0.5 }, { transform: `translate(-50%,-50%) translateX(${60 * c.u()}px)`, opacity: 0 }], { dur: 1100, ease: 'ease-in-out', size: 20 * c.u(), h: 190 * c.u() }); }
        curtainRun(c); return;
      }
      const span = CUR.closed - CUR.open, f = (K.target - CUR.open) / span, wasClosed = pr.held.w0 > CUR.open + span / 2;
      const closing = wasClosed ? f > 0.7 : f > 0.3; K.target = closing ? CUR.closed : CUR.open; K.vw = Math.max(-900, Math.min(900, K.vw)); curtainRun(c);
      if (closing && !wasClosed) { const q = c.toBox(1060, 140); setTimeout(() => c.glow(q.x, q.y, 80 * c.u(), 'rgba(255,200,112,.9)', { dur: 1800 }), 350); }
      if (!closing && wasClosed) { const q = c.toBox(740, 70); setTimeout(() => c.glow(q.x, q.y, 120 * c.u(), 'rgba(255,246,228,.9)', { dur: 1600 }), 300); }
    },
    stop(c) { const K = c.state.cur; if (K) cancelAnimationFrame(K.raf); },
    down(c, a, p) {
      if (inBox(a, 1046, 120, 1074, 180)) { const q = c.toBox(1060, 140); c.glow(q.x, q.y, 70 * c.u(), 'rgba(255,200,112,.9)', { dur: 1600 }); setTimeout(() => c.glow(q.x, q.y, 50 * c.u(), 'rgba(255,200,112,.8)', { dur: 1000, peak: 0.6 }), 600); return; }
      if (inBox(a, 850, 4, 950, 96)) { const q = c.toBox(a.x, a.y); fluff(c, q.x, q.y, 6); return; }
      if (Math.hypot(a.x - 1000, a.y - 56) < 32) { const q = c.toBox(1000, 56); c.part('scn-sheen', q.x - 24 * c.u(), q.y, [{ transform: 'translate(-50%,-50%) rotate(30deg) translateX(0)', opacity: 0 }, { transform: `translate(-50%,-50%) rotate(30deg) translateX(${24 * c.u()}px)`, opacity: 0.9, offset: 0.5 }, { transform: `translate(-50%,-50%) rotate(30deg) translateX(${48 * c.u()}px)`, opacity: 0 }], { dur: 900, ease: 'ease-in-out', size: 10 * c.u(), h: 60 * c.u() }); return; }
      if (inBox(a, 1012, 156, 1046, 180)) { const q = c.toBox(1027, 160); steamAt(c, q.x, q.y, 'rgba(200,190,170,.7)'); return; }
      if (inBox(a, 636, 14, 808, 154)) { const q = c.toBox(740, 70); c.glow(q.x, q.y, 120 * c.u(), 'rgba(255,246,228,.9)', { dur: 1600 }); return; }
      for (let i = 0; i < 4; i++) c.part('scn-mote', p.x, p.y, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-16, 16)}px,${c.rnd(-16, 4)}px)`, opacity: 0.9, offset: 0.4 }, { transform: `translate(-50%,-50%) translate(${c.rnd(-30, 30)}px,${c.rnd(-40, -6)}px) scale(.5)`, opacity: 0 }], { dur: c.rnd(1600, 2400), delay: i * 120, ease: 'ease-in-out', size: 3.5, css: { background: '#FFF1D6', boxShadow: '0 0 5px rgba(255,241,214,.9)' } });
    },
    move(c, a, p, v, pr) { const now = performance.now(); if (now - (pr.pt || 0) < 90) return; pr.pt = now; c.flutter('scn-mote', p.x, p.y, { size: c.rnd(2.5, 4), color: '#F7E6C4', up: c.rnd(6, 20) * c.u(), fall: c.rnd(10, 40) * c.u(), wind: v.x * 0.06 + c.rnd(-20, 20), dur: c.rnd(1600, 2400), flip: false, spin: 0 }); },
    long(c) { const q = c.toBox(900, 110); c.glow(q.x, q.y, 260 * c.u(), 'rgba(255,214,150,.55)', { dur: 2400, peak: 0.8 }); const f = c.toBox(900, 30); fluff(c, f.x, f.y, 10, { wind: -60 }); },
  };

  // ================= (12/12) 숨은 놀이 — 같은 물건을 빠르게 세 번 =================
  const SVGS = {
    shades: '<svg viewBox="0 0 60 22"><path d="M2 6 h56" stroke="#1A1A1A" stroke-width="2.4"/><path d="M6 6 h20 q0 12 -10 12 q-10 0 -10 -12Z M34 6 h20 q0 12 -10 12 q-10 0 -10 -12Z" fill="#1A1A1A"/><path d="M10 9 l6 0" stroke="#fff" stroke-width="1.6" opacity=".7"/></svg>',
    cat: '<svg viewBox="0 0 50 34"><path d="M8 30 q-2 -16 14 -18 q18 -2 22 10 q2 8 -4 8Z" fill="#3B3036"/><path d="M36 14 l2 -9 l5 7 Z M44 16 l5 -7 l1 9Z" fill="#3B3036"/><circle cx="41" cy="20" r="7" fill="#3B3036"/><path d="M38 19 q1.5 -1.5 3 0 M43 19 q1.5 -1.5 3 0" stroke="#F6D58C" stroke-width="1.2" fill="none"/><path d="M8 30 q-6 -2 -6 -9 q0 -4 3 -5" stroke="#3B3036" stroke-width="3.4" fill="none" stroke-linecap="round"><animate attributeName="d" values="M8 30 q-6 -2 -6 -9 q0 -4 3 -5;M8 30 q-7 0 -7 -7 q0 -5 -2 -7;M8 30 q-6 -2 -6 -9 q0 -4 3 -5" dur="1.6s" repeatCount="indefinite"/></path></svg>',
    snowman: '<svg viewBox="0 0 40 60"><circle cx="20" cy="46" r="13" fill="#fff" stroke="#C9D6EE"/><circle cx="20" cy="26" r="9.5" fill="#fff" stroke="#C9D6EE"/><circle cx="20" cy="11" r="7.5" fill="#fff" stroke="#C9D6EE"/><circle cx="17.5" cy="10" r="1" fill="#2B2B2B"/><circle cx="22.5" cy="10" r="1" fill="#2B2B2B"/><path d="M20 12.5 l6 1.5 l-6 1Z" fill="#F2913A"/><path d="M12 19 h16 v3 h-16Z" fill="#D9517B"/><circle cx="20" cy="26" r="1" fill="#2B2B2B"/><circle cx="20" cy="31" r="1" fill="#2B2B2B"/><path d="M11 25 l-8 -6 M29 25 l8 -6" stroke="#6B4A31" stroke-width="1.6" stroke-linecap="round"/></svg>',
    rainbow: '<svg viewBox="0 0 400 120" preserveAspectRatio="none">' + ['#FF6B6B', '#FFA94D', '#FFE066', '#69DB7C', '#4DABF7', '#9775FA'].map((col, i) => `<path d="M${10 + i * 9} 120 A${190 - i * 9} ${110 - i * 9} 0 0 1 ${390 - i * 9} 120" stroke="${col}" stroke-width="9" fill="none" opacity=".75"/>`).join('') + '</svg>',
    sunrise: '<svg viewBox="0 0 100 60" preserveAspectRatio="none"><defs><radialGradient id="sr" cx=".5" cy="1" r=".9"><stop offset="0" stop-color="#FFE08A"/><stop offset=".35" stop-color="#FFB36B" stop-opacity=".9"/><stop offset=".7" stop-color="#F48FB1" stop-opacity=".5"/><stop offset="1" stop-color="#F48FB1" stop-opacity="0"/></radialGradient></defs><rect width="100" height="60" fill="url(#sr)"/><circle cx="50" cy="62" r="12" fill="#FFF3C4"/></svg>',
    moth: '<svg viewBox="-10 -8 20 16"><g><path d="M0 0 q-8 -9 -9 -1 q1 5 9 1Z M0 0 q8 -9 9 -1 q-1 5 -9 1Z" fill="#E8DCC0" stroke="#B9A57E" stroke-width=".6"><animateTransform attributeName="transform" type="scale" values="1 1;0.3 1;1 1" dur=".18s" repeatCount="indefinite"/></path><ellipse rx="1.4" ry="4" fill="#9C8A64"/></g></svg>',
    ufo: '<svg viewBox="-30 -14 60 60"><path d="M-10 0 l-14 40 h48 l-14 -40Z" fill="#B8FFD8" opacity=".35"/><ellipse cy="0" rx="26" ry="7" fill="#9AA6C8"/><ellipse cy="-4" rx="11" ry="8" fill="#BFF3FF" opacity=".9"/><circle cx="-14" cy="1" r="1.8" fill="#FFE27A"><animate attributeName="opacity" values="1;.2;1" dur=".5s" repeatCount="indefinite"/></circle><circle cx="0" cy="3" r="1.8" fill="#FF8FA3"><animate attributeName="opacity" values=".2;1;.2" dur=".5s" repeatCount="indefinite"/></circle><circle cx="14" cy="1" r="1.8" fill="#7FF6FF"><animate attributeName="opacity" values="1;.2;1" dur=".5s" repeatCount="indefinite"/></circle></svg>',
    peek: '<svg viewBox="0 0 40 26"><path d="M4 26 q0 -16 16 -18 q16 2 16 18Z" fill="#E8A24F"/><path d="M8 12 l2 -9 l6 6Z M32 12 l-2 -9 l-6 6Z" fill="#E8A24F"/><path d="M14 16 q2 -2 4 0 M22 16 q2 -2 4 0" stroke="#3B2A1A" stroke-width="1.4" fill="none"/><path d="M19 19 l1 1 l1 -1" stroke="#3B2A1A" stroke-width="1" fill="none"/><path d="M6 20 h-6 M6 22 l-5 2 M34 20 h6 M34 22 l5 2" stroke="#3B2A1A" stroke-width=".7"/></svg>',
    bear: '<svg viewBox="-20 -10 40 22"><ellipse rx="18" ry="8" fill="#C79A6B"/><ellipse rx="14" ry="6" fill="#F3E2CC" opacity=".9"/><circle cx="-6" cy="-4" r="2.6" fill="#F3E2CC"/><circle cx="6" cy="-4" r="2.6" fill="#F3E2CC"/><circle cx="-3" cy="-0.5" r=".9" fill="#7A5236"/><circle cx="3" cy="-0.5" r=".9" fill="#7A5236"/><ellipse cy="2" rx="2" ry="1.3" fill="#7A5236"/></svg>',
    alien: '<svg viewBox="0 0 30 34"><path d="M8 34 v-8 q7 -4 14 0 v8Z" fill="#7CE08A"/><ellipse cx="15" cy="16" rx="9" ry="10" fill="#7CE08A"/><ellipse cx="11" cy="15" rx="2.6" ry="3.6" fill="#1A1A2E"/><ellipse cx="19" cy="15" rx="2.6" ry="3.6" fill="#1A1A2E"/><path d="M11 4 l-2 -4 M19 4 l2 -4" stroke="#7CE08A" stroke-width="1.6"/><circle cx="9" cy="0.5" r="1.6" fill="#FFE27A"/><circle cx="21" cy="0.5" r="1.6" fill="#FFE27A"/><path d="M24 27 l5 -7" stroke="#7CE08A" stroke-width="3" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" values="-20 24 27;25 24 27;-20 24 27" dur=".6s" repeatCount="indefinite"/></path></svg>',
  };
  const heartShape = (c, cx, cy, r, cols, n = 28, cls = 'scn-spark') => { for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2, hx = 16 * Math.pow(Math.sin(t), 3), hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)), col = c.pick(cols); c.part(cls, cx, cy, [{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 }, { transform: `translate(-50%,-50%) translate(${hx * r / 16}px,${hy * r / 16}px) scale(1)`, opacity: 1, offset: 0.35 }, { transform: `translate(-50%,-50%) translate(${hx * r / 16}px,${hy * r / 16 + 8}px) scale(.8)`, opacity: 1, offset: 0.75 }, { transform: `translate(-50%,-50%) translate(${hx * r / 16}px,${hy * r / 16 + 22}px) scale(.3)`, opacity: 0 }], { dur: 2400, delay: i * 12, ease: 'cubic-bezier(.2,.8,.3,1)', size: 5 * Math.max(0.8, c.u()), color: col, css: { boxShadow: `0 0 6px ${col}`, borderRadius: '50%' } }); } };
  const EGGS = {
    spring: { hit: (c, a) => a.x > 560 && a.y < 190, run(c, a, p) { heartShape(c, p.x, p.y - 20 * c.u(), 46 * c.u(), ['#FFFFFF', '#FFE3EA', '#F9B9CB'], 30, 'scn-petal'); } },
    summer: { hit: (c, a) => near(a, SUN, 40), run(c) { sprite(c, SUN.x - 30, SUN.y - 12, 60, 22, SVGS.shades, { life: 5200, frames: [{ transform: 'translateY(-40px) rotate(-12deg)', opacity: 0 }, { transform: 'translateY(2px) rotate(3deg)', opacity: 1, offset: 0.7 }, { transform: 'translateY(0) rotate(0deg)', opacity: 1 }], dur: 700 }); } },
    autumn: { hit: (c, a) => inBox(a, 958, 148, 1044, 190), run(c) { sprite(c, 974, 142, 50, 34, SVGS.cat, { life: 7000, frames: [{ transform: 'translateY(10px) scale(.6)', opacity: 0 }, { transform: 'translateY(0) scale(1)', opacity: 1 }], dur: 600 }); } },
    winter: { hit: (c, a) => a.y > 186, run(c, a) { const x = Math.max(560, Math.min(1100, a.x)); sprite(c, x - 20, 156, 40, 60, SVGS.snowman, { life: 9000, frames: [{ transform: 'scale(.2,.1)', transformOrigin: '50% 100%', opacity: 0 }, { transform: 'scale(1,1)', transformOrigin: '50% 100%', opacity: 1 }], dur: 900, ease: 'cubic-bezier(.3,1.5,.5,1)' }); } },
    rain: { hit: (c, a) => a.y < 80, run(c) { sprite(c, 560, 20, 560, 150, SVGS.rainbow, { life: 6000, frames: [{ clipPath: 'inset(0 100% 0 0)', opacity: 0.2 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], dur: 1400, ease: 'ease-out' }); } },
    dawn: { hit: (c, a) => inBox(a, 650, 25, 905, 152), run(c) { const g = uid('sr'); sprite(c, 652, 26, 250, 124, SVGS.sunrise.replace('url(#sr)', `url(#${g})`).replace('id="sr"', `id="${g}"`), { life: 6000, frames: [{ transform: 'translateY(30%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 0.9 }], dur: 2400, ease: 'ease-out' }); const q = c.toBox(777, 80); textPop(c, q.x, q.y, '해가 떴어요', { fs: 14, color: '#FFF3C4', dur: 2600, delay: 1200 }); } },
    fire: { hit: (c, a) => inBox(a, 0, 115, 175, 220), run(c) { const q = c.toBox(800, 80); heartShape(c, q.x, q.y, 56 * c.u(), ['#FF8FA3', '#FFD27A', '#FF5C8A'], 34); } },
    deco: { hit: (c, a) => Math.hypot(a.x - 900, a.y - 214) < 70, run(c) { for (let i = 0; i < 40; i++) { const x = c.rnd(0, c.M.W); c.flutter('scn-gold', x, -10, { size: c.rnd(4, 7), h: c.rnd(6, 10), fall: c.M.H + 20, wind: c.rnd(-40, 40), delay: i * 45, dur: c.rnd(2200, 3200) }); } } },
    marble: { hit: (c, a) => inBox(a, 896, 40, 1048, 200), run(c) { const g = c.toBox(940, 92), r = 34 * c.u(); c.part('scn-moth', g.x, g.y, Array.from({ length: 13 }, (_, i) => { const t = i / 12, an = t * Math.PI * 4; return { transform: `translate(-50%,-50%) translate(${(Math.cos(an) * r + Math.sin(an * 2.3) * 6).toFixed(1)}px,${(Math.sin(an) * r * 0.55 + Math.cos(an * 1.7) * 5).toFixed(1)}px)`, opacity: i === 0 || i === 12 ? 0 : 1, offset: t }; }), { dur: 5200, size: 16 * Math.max(0.8, c.u()), h: 13 * Math.max(0.8, c.u()), html: SVGS.moth }); } },
    midnight: { hit: (c, a) => inBox(a, 1020, 116, 1108, 204), run(c) { const s = 40 * Math.max(0.8, c.u()); c.part('scn-ufo', -s, c.M.H * 0.22, [{ transform: 'translate(0,0)', opacity: 1 }, { transform: `translate(${c.M.W * 0.4}px,${c.M.H * 0.1}px)`, offset: 0.35 }, { transform: `translate(${c.M.W * 0.45}px,${c.M.H * 0.12}px)`, offset: 0.6 }, { transform: `translate(${c.M.W + s * 2}px,-${c.M.H * 0.1}px)`, opacity: 1 }], { dur: 5200, ease: 'ease-in-out', size: s, h: s, html: SVGS.ufo }); } },
    library: { hit: (c, a) => inBox(a, 748, 0, 804, 220), run(c) { sprite(c, 940, 50, 40, 26, SVGS.peek, { life: 4200, frames: [{ transform: 'translateY(26px)', clipPath: 'inset(0 0 100% 0)' }, { transform: 'translateY(0)', clipPath: 'inset(0 0 0 0)' }], dur: 700, ease: 'cubic-bezier(.3,1.4,.5,1)' }); } },
    cafe: { hit: (c, a) => inBox(a, 830, 128, 905, 192), run(c) { sprite(c, 842, 134, 36, 18, SVGS.bear, { life: 6000, frames: [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], dur: 600 }); } },
    space: { hit: (c, a) => Math.hypot(a.x - 930, a.y - 118) < 60, run(c) { sprite(c, 915, 58, 30, 34, SVGS.alien, { life: 5000, frames: [{ transform: 'translateY(30px)', clipPath: 'inset(0 0 100% 0)' }, { transform: 'translateY(0)', clipPath: 'inset(0 0 0 0)' }], dur: 800, ease: 'cubic-bezier(.3,1.4,.5,1)' }); } },
    jeju: { hit: (c, a) => inBox(a, HARU.x - 20, HARU.y - 30, HARU.x + 20, HARU.y + 28), run(c) { bubble(c, HARU.x - 40, HARU.y - 34, '혼저 옵서예!', { tail: 92, life: 2600 }); } },
    deepsea: { hit: (c, a) => { const t = turtleAt(c); return Math.hypot(a.x - t.x, (a.y - t.y) * 1.4) < 42; }, run(c) { const t = turtleAt(c), q = c.toBox(t.x - 34, t.y - 8); heartShape(c, q.x, q.y - 26 * c.u(), 22 * c.u(), ['#BFF3FF', '#7FF6FF'], 18, 'scn-bubl'); } },
    hanok: { hit: (c, a) => inBox(a, 580, 160, 735, 206), run(c) { const q = c.toBox(650, 150); bubble(c, 650, 150, '장 익어 가요', { tail: 60, ink: '#5A3A28', line: '#6A3E2A' }); for (let i = 0; i < 3; i++) steamAt(c, q.x + (i - 1) * 30 * c.u(), q.y + 20 * c.u(), 'rgba(255,255,255,.6)'); } },
    camp: { hit: (c, a) => inBox(a, 745, 110, 855, 188), run(c) { const q = c.toBox(800, 150); textPop(c, q.x, q.y - 40 * c.u(), 'Zzz…', { fs: 14, color: '#FFE2A0', dur: 2400 }); setTimeout(() => textPop(c, q.x + 16 * c.u(), q.y - 56 * c.u(), 'Zzz…', { fs: 11, color: '#FFE2A0', dur: 2200 }), 700); } },
    vinyl: { hit: (c, a) => inBox(a, 766, 66, 814, 200), run(c) { const q = c.toBox(800, 60); textPop(c, q.x, q.y, '원, 투, 쓰리, 포!', { fs: 15, color: '#FFE9D6', font: '"Season BlackHan", inherit', dur: 1800 }); setTimeout(() => SCENES.vinyl.long(c), 900); } },
    pixel: { hit: (c, a) => !c.state.game && inBox(a, 796, 130, 860, 200), run(c) { const q = c.toBox(828, 120); textPop(c, q.x, q.y, '비밀 동전!', { font: PXF, color: '#FFE27A', fs: 14, dur: 1600 }); addCoins(c, 5, q); } },
    neon: { hit: (c, a) => near(a, { x: 1090, y: 30 }, 22), run(c) { const q = c.toBox(900, 70); heartShape(c, q.x, q.y, 40 * c.u(), ['#FF4FA3', '#4FE6FF'], 30); } },
    nordic: { hit: (c, a) => inBox(a, 1046, 120, 1074, 180), run(c) { const q = c.toBox(1060, 140); bubble(c, 1050, 120, '휘게, 포근해요', { tail: 70, ink: '#5E5A54', line: '#C9A87E' }); c.glow(q.x, q.y, 200 * c.u(), 'rgba(255,200,112,.6)', { dur: 2600 }); } },
  };

  window.__sceneLive = live;
  window.__sceneSkins = Object.keys(SCENES);
})();
