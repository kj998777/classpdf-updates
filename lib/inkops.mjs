// 판서 → 그리기 명령(벡터). 아이패드 네이티브 문서 화면(DocView.swift)이 어떤 배율에서도 선명하게 그릴 수 있게,
// 획을 '채우기·선·글자' 명령으로 바꿔 넘김. 같은 명령을 캔버스에 그리는 drawOps 도 있어 (테스트·데스크톱 대조)
//
// 명령 (좌표는 map 으로 바꾼 px — 네이티브에선 쪽 기준 pt):
//   { k:'f', p:[x0,y0,x1,y1,…], c:'#rrggbb', a:1, q:1, clip?:[…] }  채우기 (q=1: 꼭짓점 사이를 2차 곡선으로 둥글게 — 펜 외곽선)
//   { k:'s', p:[…], c, a, w, cap:'r'|'b', join:'r'|'m', close:0|1, dash?:[a,b], q?:1, clip?:[…] }  선 (q=1: 중점을 지나는 2차 곡선 — 형광펜)
//   { k:'t', x, y, s:'정답', c, size }  글자 (가림막 이름표)
//   op.l = 'h' 면 형광펜 층(multiply) 에, 없으면 펜 층에
//   op.n = [고리마다 점 수] 면 p 는 닫힌 고리 여러 개(테이프 영역 — 구멍은 반대 방향), op.cn 은 clip 의 고리 나눔
import { tapeOutline, tapeRegion, penDiscs, inkOrder, arrowHead, ORDER } from './ink.mjs';

// +v.toFixed(2) 과 똑같은 값(-0 까지)을 빠르게 (11/25 성능: 아이패드에서 문서를 열 때 모든 쪽 판서를 명령으로 바꾸는 시간의 60%가 toFixed 였음)
// 100배 한 값이 반올림 경계(.5)에서 1e-7 넘게 떨어져 있으면 곱셈 오차(1e9 아래에서 6e-8 이하)로 쪽이 바뀌지 않으므로 바로 n/100 (나눗셈은 가장 가까운 값 = 글자를 읽은 값),
// 경계에 가깝거나 아주 큰 값·NaN 은 toFixed 그대로. 3,300만 개 값(무작위·k/200±작은 값·음수·-0)으로 Object.is 대조함
export const fix2 = (v) => {
  const y = Math.abs(v) * 100;
  if (!(y < 1e9)) return +v.toFixed(2);
  const n0 = Math.floor(y), f = y - n0;
  if (f > 0.4999999 && f < 0.5000001) return +v.toFixed(2);
  const n = f > 0.5 ? n0 + 1 : n0;
  return v < 0 ? -(n / 100) : n / 100;
};
const flat = (P) => { const out = new Array(P.length * 2); for (let i = 0; i < P.length; i++) { out[i * 2] = fix2(P[i][0]); out[i * 2 + 1] = fix2(P[i][1]); } return out; };

/** 획 하나 → 명령들. map:(nx,ny)→[px,py], diagPx: 쪽 대각선(px) (굵기 기준) */
export function strokeOps(s, map, diagPx) {
  const pts = s.pts;
  if (!pts || !pts.length) return [];
  if (s.tool === 'img') return imgOps(s, map);
  const col = s.color || '#000';
  if (s.tool === 'tape') return tapeOps(s, map, diagPx);
  if (s.tool === 'hl') {
    const P = pts.map((p) => map(p[0], p[1]));
    if (P.length === 1) P.push([P[0][0] + 0.1, P[0][1]]);
    const over = ORDER.hlOver; // 글씨 위에 덮기: 형광펜 층(곱하기) 대신 펜 층에 보통으로
    return [{ k: 's', ...(over ? {} : { l: 'h' }), p: flat(P), c: col, a: over ? 0.45 : 0.38, w: +Math.max(1, s.w * diagPx).toFixed(2), cap: s.shape || s.cap === 'b' ? 'b' : 'r', join: s.cap === 'b' ? 'm' : 'r', q: s.shape ? 0 : 1 }];
  }
  if (s.shape && pts.length > 1) {
    const P = pts.map((p) => map(p[0], p[1]));
    const o = [{ k: 's', p: flat(P), c: col, a: 1, w: +Math.max(0.6, s.w * diagPx).toFixed(2), cap: 'r', join: s.shape === 'fn' ? 'r' : 'm', close: s.shape !== 'line' && s.shape !== 'fn' ? 1 : 0, ...(s.pen === 'dash' ? { dash: [+Math.max(2, s.w * diagPx * 1.6).toFixed(1), +Math.max(3, s.w * diagPx * 2.4).toFixed(1)] } : {}) }];
    if (s.pen === 'arrow' && (s.shape === 'line' || s.shape === 'fn')) { const hd = arrowHead(P, Math.max(0.8, s.w * diagPx)); if (hd) o.push({ k: 'f', p: flat(hd), c: col, a: 1 }); }
    return o;
  }
  // 점선 펜: 같은 굵기의 둥근 점선
  if (s.pen === 'dash') {
    const P = pts.map((p) => map(p[0], p[1]));
    if (P.length === 1) P.push([P[0][0] + 0.1, P[0][1]]);
    const w = Math.max(0.8, s.w * diagPx);
    return [{ k: 's', p: flat(P), c: col, a: 1, w: +w.toFixed(2), cap: 'r', join: 'r', q: 1, dash: [+Math.max(2, w * 1.6).toFixed(1), +Math.max(3, w * 2.4).toFixed(1)] }];
  }
  // 펜: 점마다 원 + 사다리꼴 (쓰는 동안 보인 선과 같은 계산)
  const { P, R } = penDiscs(s, map, diagPx);
  if (!P.length) return [];
  const out = [{ k: 'v', p: flat(P), r: R.map(fix2), c: col, a: s.pen === 'pencil' ? 0.72 : 1 }];
  if (s.pen === 'arrow') { const hd = arrowHead(P, Math.max(0.8, s.w * diagPx)); if (hd) out.push({ k: 'f', p: flat(hd), c: col, a: 1 }); }
  return out;
}

/** 사진 테이프: id → 그림(브라우저 Image, 다 읽힌 것). 앱이 시작할 때 INK.tapeImgs 로 채움 */
export const TAPE_IMG = new Map();

// ---------- 사진·스티커 (획 모양: { tool:'img', src:'data:image/…', iid, pts:[왼위, 오른위, 오른아래, 왼아래] }) ----------
// 사진 자료(src)는 획 안에 같이 저장 → 동기화·되돌리기·백업·복사가 그대로 따라감. iid 는 자료의 지문(같은 사진은 한 번만 읽음)
/** iid → 브라우저 그림 / iid → 자료 (네이티브에 보낼 때) */
export const DOC_IMG = new Map(), DOC_SRC = new Map();
/** 사진이 다 읽히면 부를 것 (판서 다시 그리기) — app 이 정함 */
export const DOC_IMG_HOOK = { loaded: null };
export function srcId(src) {
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  const n = src.length, step = Math.max(1, Math.floor(n / 4096)); // 큰 자료는 고르게 4천 글자쯤만 (길이도 같이)
  for (let i = 0; i < n; i += step) { const c = src.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822507); }
  return 'p' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + n.toString(36);
}
export const imgIdOf = (s) => s.iid || (s.iid = srcId(s.src || ''));
/** 그림 준비 (없으면 읽기 시작) — 다 읽혔으면 그림, 아니면 null */
export function docImg(s) {
  const id = imgIdOf(s);
  if (s.src && !DOC_SRC.has(id)) DOC_SRC.set(id, s.src);
  let im = DOC_IMG.get(id);
  if (!im && s.src && typeof Image !== 'undefined') {
    im = new Image();
    im.decoding = 'async';
    im.onload = () => { if (DOC_IMG_HOOK.loaded) DOC_IMG_HOOK.loaded(id); };
    im.src = s.src;
    DOC_IMG.set(id, im);
  }
  return im && im.complete && im.naturalWidth ? im : null;
}
/** 네 꼭짓점 → 그리기 명령: r = [왼위 x,y, 오른위 x,y, 왼아래 x,y] (그림을 이 평행사변형에 맞춰 그림 — 옮기기·크기·돌리기 그대로) */
function imgOps(s, map) {
  const P = s.pts.map((p) => map(p[0], p[1]));
  if (P.length < 4) return [];
  const id = imgIdOf(s);
  if (s.src && !DOC_SRC.has(id)) DOC_SRC.set(id, s.src);
  const r = [P[0][0], P[0][1], P[1][0], P[1][1], P[3][0], P[3][1]].map((v) => +v.toFixed(2));
  return [{ k: 'i', l: 'g', img: id, r, ...(s.op != null && s.op < 1 ? { a: s.op } : {}) }]; // l:'g' = 네이티브 사진 층 (쪽 바로 위, 형광펜 아래)
}
/** 테이프 무늬 */
export const TAPE_PATTERNS = [['stripe', '사선'], ['plain', '민무늬'], ['dots', '물방울'], ['grid', '격자'], ['wave', '물결']];
/** 테이프 → 명령. 펜처럼 그린 길을 일정한 굵기로 채우고(붙음) 무늬를 그 안에, 뗀 것은 옅은 바탕 + 점선 테두리 */
export function tapeOps(s, map, diagPx, colOverride) {
  const out = tapeOps0(s, map, diagPx, colOverride);
  // 테이프 불투명도 (붙인 테이프만): 아래 글씨가 살짝 비치게
  const ta = s.open ? 1 : +s.ta || 1;
  if (ta < 1) for (const o of out) o.a = +((o.a == null ? 1 : o.a) * ta).toFixed(3);
  return out;
}
function tapeOps0(s, map, diagPx, colOverride) {
  if (!s.pts || !s.pts.length) return [];
  // 지나간 길의 합집합 경계 (겹쳐 칠해도 바깥 테두리만, 겹친 곳에 구멍 없음). 못 구하면 예전 외곽선 한 장
  let loops = null;
  try { loops = tapeRegion(s, map, diagPx); } catch { loops = null; }
  let fp, n = null, poly;
  if (loops && loops.length) { poly = loops.flat(); fp = flat(poly); n = loops.map((L) => L.length); }
  else { poly = tapeOutline(s, map, diagPx); if (poly.length < 3) return []; fp = flat(poly); }
  const w = Math.max(3, s.w * diagPx);
  const col = colOverride || s.color || '#f2c14e';
  const shape = n ? { n } : { q: 1 };
  const clipOf = n ? { clip: fp, cn: n } : { clip: fp };
  if (s.open) {
    return [
      { k: 'f', p: fp, c: col, a: 0.16, ...shape },
      { k: 's', p: fp, c: col, a: 0.75, w: +Math.max(1, w * 0.05).toFixed(2), cap: 'b', join: 'r', close: 1, ...(n ? { n } : {}), dash: [+Math.max(3, w * 0.18).toFixed(1), +Math.max(3, w * 0.14).toFixed(1)] },
    ];
  }
  const out = [{ k: 'f', p: fp, c: col, a: 1, ...shape }];
  const pat = s.pat || 'stripe';
  if (pat === 'plain') return out;
  if (pat.startsWith('img:')) {
    // 사진 테이프: 사진을 테이프 굵기 높이로 바둑판처럼 채움 (사진이 없는 기기에선 평균색 바탕만)
    out.push({ k: 'i', img: pat.slice(4), h: +w.toFixed(2), ...clipOf });
    return out;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const W = x1 - x0, H = y1 - y0;
  if (pat === 'stripe') {
    const step = Math.max(5, w * 0.5), L = [];
    for (let d = -H; d < W + step; d += step) L.push([x0 + d, y1], [x0 + d + H, y0]);
    out.push({ k: 'm', p: flat(L), c: '#ffffff', a: 0.3, w: +Math.max(1.2, w * 0.14).toFixed(2), ...clipOf });
  } else if (pat === 'grid') {
    const step = Math.max(5, w * 0.34), L = [];
    for (let x = x0 + step / 2; x < x1; x += step) L.push([x, y0], [x, y1]);
    for (let y = y0 + step / 2; y < y1; y += step) L.push([x0, y], [x1, y]);
    out.push({ k: 'm', p: flat(L), c: '#ffffff', a: 0.35, w: +Math.max(1, w * 0.05).toFixed(2), ...clipOf });
  } else if (pat === 'dots' || pat === 'wave') {
    // 길을 따라 무늬를 놓음 (테이프 방향을 따라 돎)
    const P = s.pts.map((p) => map(p[0], p[1]));
    const sp = Math.max(5, w * (pat === 'dots' ? 0.36 : 0.5));
    const L = [];
    let carry = 0, k = 0;
    for (let i = 1; i < P.length; i++) {
      const [ax, ay] = P[i - 1], [bx, by] = P[i];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-6) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
      let t = carry;
      for (; t < len; t += sp) {
        const cx = ax + ux * t, cy = ay + uy * t;
        if (pat === 'dots') {
          const row = k++ % 2 ? sp / 2 : 0;
          for (let o = -w / 2 + sp / 2 - row; o < w / 2; o += sp) { const x = cx + nx * o, y = cy + ny * o; L.push([x, y], [x + ux * 0.01, y + uy * 0.01]); }
        } else {
          // 물결: 가로지르는 짧은 곡선 대신 지그재그 두 줄
          for (const o of [-w * 0.18, w * 0.18]) { const a = o + w * 0.08, b = o - w * 0.08; L.push([cx + nx * a, cy + ny * a], [cx + ux * sp / 2 + nx * b, cy + uy * sp / 2 + ny * b]); L.push([cx + ux * sp / 2 + nx * b, cy + uy * sp / 2 + ny * b], [cx + ux * sp + nx * a, cy + uy * sp + ny * a]); }
        }
      }
      carry = t - len;
    }
    if (L.length) out.push(pat === 'dots'
      ? { k: 'm', p: flat(L), c: '#ffffff', a: 0.55, w: +Math.max(1.6, w * 0.15).toFixed(2), cap: 'r', ...clipOf }
      : { k: 'm', p: flat(L), c: '#ffffff', a: 0.45, w: +Math.max(1.2, w * 0.07).toFixed(2), cap: 'r', ...clipOf });
  }
  return out;
}

/** 가림막 → 명령 (닫힘: 회색 상자 + 사선 + '정답', 열림: 점선 테두리만). r:{x,y,w,h} 정규화, map 은 쪽 좌표 → px */
export function coverOps(c, map, chalk) {
  const [x0, y0] = map(c.x, c.y), [x1, y1] = map(c.x + c.w, c.y + c.h);
  const W = x1 - x0, H = y1 - y0;
  if (W <= 0 || H <= 0) return [];
  const box = [x0, y0, x1, y0, x1, y1, x0, y1];
  if (c.open) return [{ k: 's', p: box, c: chalk ? '#3d5a8f' : '#6d9eff', a: 0.6, w: 1.5, cap: 'b', join: 'm', close: 1, dash: [5, 4] }];
  const out = [{ k: 'f', p: box, c: chalk ? '#141414' : '#d9dde3', a: 1 }, { k: 's', p: box, c: chalk ? '#333333' : '#9aa3b2', a: 1, w: 1, cap: 'b', join: 'm', close: 1 }];
  if (!chalk) {
    // 45° 줄무늬 (CSS repeating-linear-gradient 8px/16px 와 비슷하게)
    const lines = [];
    for (let d = -H; d < W + H; d += 16) lines.push([x0 + d, y1], [x0 + d + H, y0]);
    out.push({ k: 'm', p: flat(lines), c: '#000000', a: 0.04, w: 8, clip: box });
  }
  if (W > 30 && H > 14) out.push({ k: 't', x: +((x0 + x1) / 2).toFixed(1), y: +((y0 + y1) / 2).toFixed(1), s: '정답', c: chalk ? '#5c5c5c' : '#66707e', size: 12 });
  return out;
}

/** 여러 획 → 명령 (형광펜 먼저, 펜, 테이프는 맨 위) */
export function strokesOps(strokes, map, diagPx) {
  const out = [];
  for (const s of inkOrder(strokes)) out.push(...strokeOps(s, map, diagPx));
  return out;
}

// ---------- 캔버스에 명령 그리기 (네이티브와 같은 규칙) ----------
function pathOf(ctx, p, q, close, loops) {
  const n = p.length / 2;
  ctx.beginPath();
  if (!n) return;
  if (loops && loops.length) {
    // 닫힌 고리 여러 개 (테이프 영역)
    let i = 0;
    for (const m of loops) { ctx.moveTo(p[i * 2], p[i * 2 + 1]); for (let k = 1; k < m; k++) ctx.lineTo(p[(i + k) * 2], p[(i + k) * 2 + 1]); ctx.closePath(); i += m; }
    return;
  }
  if (q === 1 && close) {
    // 펜 외곽선: 꼭짓점 사이를 2차 곡선으로 (drawStroke 와 같게)
    ctx.moveTo(p[0], p[1]);
    for (let i = 1; i < n; i++) {
      const x0 = p[i * 2], y0 = p[i * 2 + 1], j = (i + 1) % n, x1 = p[j * 2], y1 = p[j * 2 + 1];
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    }
    ctx.closePath();
    return;
  }
  ctx.moveTo(p[0], p[1]);
  if (q === 1) {
    // 형광펜: 중점을 지나는 2차 곡선
    for (let i = 1; i < n - 1; i++) { const mx = (p[i * 2] + p[i * 2 + 2]) / 2, my = (p[i * 2 + 1] + p[i * 2 + 3]) / 2; ctx.quadraticCurveTo(p[i * 2], p[i * 2 + 1], mx, my); }
    if (n > 1) ctx.lineTo(p[n * 2 - 2], p[n * 2 - 1]);
  } else for (let i = 1; i < n; i++) ctx.lineTo(p[i * 2], p[i * 2 + 1]);
  if (close) ctx.closePath();
}
/** 원 + 사다리꼴 (모두 같은 방향으로 감아 겹쳐도 구멍 없이 채워짐) — InkPreview.path 와 같음 */
// 채우기(fill) 전용 — 열린 조각은 fill 이 알아서 닫으므로 closePath 를 안 부름 (그림은 같고 3000획 쪽 520→330ms, 11/25)
export function discPath(ctx, p, R) {
  const n = p.length / 2;
  if (!n) return;
  // 11/25 성능: 마디마다 만들던 작은 배열(꼭짓점 4개·뒤집기)을 없앰 — 같은 순서·같은 식으로 같은 경로 (3000획 쪽에서 GC·할당 몫)
  const TAU = Math.PI * 2;
  ctx.moveTo(p[0] + R[0], p[1]); ctx.arc(p[0], p[1], R[0], 0, TAU, false);
  for (let i = 0; i + 1 < n; i++) {
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[i * 2 + 2], by = p[i * 2 + 3], ra = R[i], rb = R[i + 1];
    ctx.moveTo(bx + rb, by); ctx.arc(bx, by, rb, 0, TAU, false);
    const d = Math.hypot(bx - ax, by - ay);
    if (d < 0.01) continue;
    const nx = -(by - ay) / d, ny = (bx - ax) / d;
    const x0 = ax + nx * ra, y0 = ay + ny * ra, x1 = bx + nx * rb, y1 = by + ny * rb, x2 = bx - nx * rb, y2 = by - ny * rb, x3 = ax - nx * ra, y3 = ay - ny * ra;
    const A = 0 + (x0 * y1 - x1 * y0) + (x1 * y2 - x2 * y1) + (x2 * y3 - x3 * y2) + (x3 * y0 - x0 * y3); // 넓이 부호 (예전과 같은 더하는 순서)
    if (A < 0) { ctx.moveTo(x3, y3); ctx.lineTo(x2, y2); ctx.lineTo(x1, y1); ctx.lineTo(x0, y0); }
    else { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); }
  }
}
export function drawOps(ctx, ops) {
  for (const o of ops) {
    ctx.save();
    ctx.globalAlpha = o.a == null ? 1 : o.a;
    if (o.l === 'h') ctx.globalCompositeOperation = 'multiply';
    if (o.clip) { pathOf(ctx, o.clip, 0, 1, o.cn); ctx.clip(); }
    if (o.k === 'f') { ctx.fillStyle = o.c; pathOf(ctx, o.p, o.q, 1, o.n); ctx.fill(); }
    else if (o.k === 's') {
      ctx.strokeStyle = o.c; ctx.lineWidth = o.w; ctx.lineCap = o.cap === 'b' ? 'butt' : 'round'; ctx.lineJoin = o.join === 'm' ? 'miter' : 'round'; ctx.miterLimit = 10;
      if (o.dash) ctx.setLineDash(o.dash);
      pathOf(ctx, o.p, o.q, o.close, o.n); ctx.stroke();
    } else if (o.k === 'm') {
      // 여러 선분 (p = x0,y0,x1,y1 쌍)
      ctx.strokeStyle = o.c; ctx.lineWidth = o.w; ctx.lineCap = o.cap === 'r' ? 'round' : 'butt';
      ctx.beginPath();
      for (let i = 0; i + 3 < o.p.length; i += 4) { ctx.moveTo(o.p[i], o.p[i + 1]); ctx.lineTo(o.p[i + 2], o.p[i + 3]); }
      ctx.stroke();
    } else if (o.k === 'v') {
      ctx.fillStyle = o.c;
      ctx.beginPath();
      discPath(ctx, o.p, o.r);
      ctx.fill('nonzero');
    } else if (o.k === 'i' && o.r) {
      // 사진·스티커: 왼위 → 오른위 / 왼아래 를 축으로 (평행사변형)
      const [x0, y0, x1, y1, x3, y3] = o.r;
      const im = DOC_IMG.get(o.img);
      ctx.transform(x1 - x0, y1 - y0, x3 - x0, y3 - y0, x0, y0);
      if (im && im.complete && im.naturalWidth) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im, 0, 0, 1, 1); }
      else { ctx.fillStyle = 'rgba(128,128,128,0.12)'; ctx.fillRect(0, 0, 1, 1); if (!im && DOC_SRC.has(o.img)) docImg({ iid: o.img, src: DOC_SRC.get(o.img) }); }
    } else if (o.k === 'i') {
      const im = TAPE_IMG.get(o.img);
      if (im && im.naturalWidth) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i + 1 < o.clip.length; i += 2) { x0 = Math.min(x0, o.clip[i]); x1 = Math.max(x1, o.clip[i]); y0 = Math.min(y0, o.clip[i + 1]); y1 = Math.max(y1, o.clip[i + 1]); }
        const th = o.h, tw = (im.naturalWidth / im.naturalHeight) * th;
        for (let y = y0; y < y1; y += th) for (let x = x0; x < x1; x += tw) ctx.drawImage(im, x, y, tw + 0.5, th + 0.5);
      }
    } else if (o.k === 't') {
      ctx.fillStyle = o.c; ctx.font = `600 ${o.size}px -apple-system, "Apple SD Gothic Neo", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(o.s, o.x, o.y);
    }
    ctx.restore();
  }
}
