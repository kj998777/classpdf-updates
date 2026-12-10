// 입력 처리용 묶음 (lib/ink.mjs 재내보내기 + 필압 보존 단순화)
export { recognizeShape, straighten, eraseAt, lassoSelect, transformStrokes, strokesBounds, hitStroke, rotateStrokes, shapeGeom, geomPts, geomHandles, geomDrag, geomRotate, geomCenter } from '../lib/ink.mjs';

/** 거의 같은 점 제거 (필압 값은 유지), 소수 5자리로 */
export function simplifyKeepPressure(pts, eps = 0.00015) {
  if (pts.length < 3) return pts.map(round);
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(pts[i][0] - l[0], pts[i][1] - l[1]) >= eps) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out.map(round);
}
function round(p) {
  const q = [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
  if (p.length > 2 && p[2] !== 0.5) q.push(Math.round(p[2] * 100) / 100);
  return q;
}

/**
 * 도형으로 바뀐 뒤 펜을 떼지 않고 움직이면 크기·방향 조절 (굿노트처럼)
 * 기준점 A: 선은 시작점, 닫힌 도형은 가운데. 도형이 된 순간의 펜 위치 P0 → 지금 펜 P 로
 * 늘인 만큼(|AP|/|AP0|) 키움. 선만 돌린 만큼(각 AP − 각 AP0) 방향도 바꿈 —
 * 사각형·원·삼각형 같은 닫힌 도형은 처음 조절 때 돌지 않음 (돌리기는 올가미로 다시 골라서).
 * 계산은 가로·세로 비율을 맞춘 좌표에서.
 */
export function shapeAdjuster(pts, shape, p0, aspect = 1) {
  const iso = pts.map(([x, y]) => [x, y * aspect]);
  const line = shape === 'line';
  let A;
  if (line) A = iso[0];
  else { let sx = 0, sy = 0; for (const [x, y] of iso) { sx += x; sy += y; } A = [sx / iso.length, sy / iso.length]; }
  const P0 = [p0[0], p0[1] * aspect];
  const v0 = [P0[0] - A[0], P0[1] - A[1]];
  const L0 = Math.hypot(v0[0], v0[1]);
  const a0 = Math.atan2(v0[1], v0[0]);
  return (p) => {
    if (L0 < 1e-4) return pts;
    const v = [p[0] - A[0], p[1] * aspect - A[1]];
    let L = Math.hypot(v[0], v[1]);
    let ang = Math.atan2(v[1], v[0]);
    // 선은 가로·세로·45°에 가까우면(3° 안) 딱 맞춤
    if (line) { const step = Math.PI / 4, k = Math.round(ang / step); if (Math.abs(ang - k * step) < (3 * Math.PI) / 180) ang = k * step; }
    const s = Math.max(0.05, L / L0), th = line ? ang - a0 : 0;
    const c = Math.cos(th) * s, sn = Math.sin(th) * s;
    return iso.map(([x, y]) => { const dx = x - A[0], dy = y - A[1]; return [A[0] + dx * c - dy * sn, (A[1] + dx * sn + dy * c) / aspect]; });
  };
}

/**
 * 펜슬·손가락으로 '바깥 톡' 해 창(펜 설정·사진 판·선택)을 닫았으면 그 포인터는 닫기만 — 점이 찍히지 않게.
 * 보기 화면 pointerdown(viewer)·아이패드 네이티브 claim(ios-native) 이 window.__penSwallow 를 봄
 */
export function swallowPointer(e) {
  if (typeof window === 'undefined' || !e || e.pointerType === 'mouse') return;
  window.__penSwallow = { id: e.pointerId, t: performance.now() };
}
/** 이 포인터가 방금 바깥 톡으로 창을 닫은 것인지 (1초 안, 같은 번호) */
export function isSwallowed(e) {
  const w = typeof window !== 'undefined' && window.__penSwallow;
  return !!(w && e && w.id === e.pointerId && performance.now() - w.t < 1000);
}
