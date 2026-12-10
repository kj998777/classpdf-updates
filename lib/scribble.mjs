// 낙서로 지우기 (굿노트처럼): 쓴 글씨 위를 지그재그로 박박 그으면 그 아래 획이 지워짐
// 판단: 한 획이 주된 방향으로 여러 번 오가고(꺾임 5번 이상), 오간 길이가 폭의 5배 이상이고,
//       그 아래에 대부분 덮인 획이 하나라도 있을 때만 (빈 곳에 그은 지그재그·빗금은 그대로 필기)
// 좌표: 정규화(0..1), aspect = 쪽 높이/너비 (거리 계산은 너비 단위로 맞춤)

/** 낙서면 덮인 획을 뺀 새 목록, 아니면 null */
export function scribbleErase(strokes, s, aspect = 1) {
  if (!isScribble(s, aspect)) return null;
  const t = scribbleTargets(s, strokes, aspect);
  if (!t.length) return null;
  const k = new Set(t);
  return { strokes: strokes.filter((_, i) => !k.has(i)), n: t.length };
}
/** 지그재그(낙서) 획인지 */
export function isScribble(s, aspect = 1) {
  if (!s || s.tool !== 'pen' || s.shape || !s.pts || s.pts.length < 14) return false;
  const P = s.pts.map(([x, y]) => [x, y * aspect]);
  // 주된 방향 (점들의 분산이 가장 큰 방향)
  let mx = 0, my = 0;
  for (const [x, y] of P) { mx += x; my += y; }
  mx /= P.length; my /= P.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of P) { const dx = x - mx, dy = y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(th), uy = Math.sin(th);
  const proj = P.map(([x, y]) => (x - mx) * ux + (y - my) * uy);
  let lo = Infinity, hi = -Infinity;
  for (const v of proj) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo;
  if (span < 0.008) return false; // 너무 작음 (점·짧은 획)
  // 꺾임 수: 주된 방향으로 span 의 25% 이상 갔다가 돌아오면 한 번
  const step = span * 0.25;
  let dir = 0, ext = proj[0], turns = 0, travel = 0;
  const start = proj[0];
  for (let i = 1; i < proj.length; i++) {
    const v = proj[i];
    travel += Math.abs(v - proj[i - 1]);
    if (dir === 0) { if (v - start > step) { dir = 1; ext = v; } else if (start - v > step) { dir = -1; ext = v; } continue; }
    if (dir > 0) { if (v > ext) ext = v; else if (ext - v > step) { turns++; dir = -1; ext = v; } }
    else { if (v < ext) ext = v; else if (v - ext > step) { turns++; dir = 1; ext = v; } }
  }
  return turns >= 5 && travel >= span * 5;
}

/** 낙서 획 sc 가 덮은 획들의 번호 (펜·형광펜·도형 획만 — 테이프·사진·스티커는 안 지움) */
export function scribbleTargets(sc, strokes, aspect = 1) {
  const P = sc.pts.map(([x, y]) => [x, y * aspect]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const pad = Math.max(0.004, (sc.w || 0.002) * 2);
  // 낙서가 지나간 띠: 점에서 낙서 선까지 거리가 r 이하이면 덮임 (지그재그 사이 빈틈도 덮이게 넉넉히)
  const r = Math.max(pad, Math.min(x1 - x0, y1 - y0) * 0.35);
  const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1e-12; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  const near = (p) => { if (p[0] < x0 - r || p[0] > x1 + r || p[1] < y0 - r || p[1] > y1 + r) return false; for (let i = 1; i < P.length; i++) if (segD(p, P[i - 1], P[i]) <= r) return true; return false; };
  const out = [];
  strokes.forEach((s, i) => {
    if (!s || s === sc || s.tool === 'tape' || s.tool === 'img' || !s.pts || !s.pts.length) return;
    const Q = s.pts.map(([x, y]) => [x, y * aspect]);
    // 획 상자가 낙서 상자와 안 겹치면 건너뜀
    let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
    for (const [x, y] of Q) { if (x < a0) a0 = x; if (y < b0) b0 = y; if (x > a1) a1 = x; if (y > b1) b1 = y; }
    if (a1 < x0 - r || a0 > x1 + r || b1 < y0 - r || b0 > y1 + r) return;
    let inN = 0;
    for (const p of Q) if (near(p)) inN++;
    if (inN / Q.length >= 0.6) out.push(i); // 획의 60% 이상이 낙서 아래
  });
  return out;
}
