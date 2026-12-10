// 테이프 합치기·나누기 (12/01) — 자동 이름표 가리기가 한 이름표를 둘로 가르거나 둘을 하나로 묶었을 때 고치는 길.
// 순수 함수 (화면 없이 시험). 좌표는 쪽 비율(0..1), asp = 쪽 높이/너비, 테이프 두께 w 는 쪽 대각선 비율.
const dg = (asp) => Math.hypot(1 / (asp || 1), 1); // 대각선 / 높이
/** 가로로 놓인 선 테이프의 상자: { x0, x1, top, bot } (세로는 쪽 높이 비율). 기울었거나 선 테이프가 아니면 null */
export function tapeBox(s, asp) {
  if (!s || s.tool !== 'tape' || s.shape !== 'line' || !Array.isArray(s.pts) || s.pts.length < 2) return null;
  const a = s.pts[0], b = s.pts[s.pts.length - 1];
  if (Math.abs(a[1] - b[1]) > 0.002) return null;
  const hy = (s.w * dg(asp)) / 2, cy = (a[1] + b[1]) / 2;
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), top: cy - hy, bot: cy + hy };
}
export const canMerge = (list, asp) => list.length >= 2 && list.every((s) => tapeBox(s, asp));
export const canSplit = (s, asp) => !!(tapeBox(s, asp) && Array.isArray(s.parts) && s.parts.length >= 2);
/** 테이프 조각들(부분 테이프가 있으면 그것까지 펼쳐서) → [{x0,x1,top,bot,label}] */
function rowsOf(s, asp) {
  const b = tapeBox(s, asp);
  if (!b) return [];
  if (Array.isArray(s.parts) && s.parts.length >= 2) {
    const W = b.x1 - b.x0, H = b.bot - b.top;
    return s.parts.map((p) => ({ x0: b.x0 + p[0] * W, x1: b.x0 + p[1] * W, top: b.top + (p[2] - p[3] / 2) * H, bot: b.top + (p[2] + p[3] / 2) * H, label: p[4] || '' }));
  }
  return [{ ...b, label: s.label || '' }];
}
const r4 = (v) => +v.toFixed(4);
/** 두 줄 사이 틈(글자 줄 높이 단위) — 테이프는 글자보다 위아래로 0.21줄씩 두꺼우므로 그만큼 되돌려 어림 */
export function rowGap(up, dn) {
  const lh = Math.min(up.bot - up.top, dn.bot - dn.top) / 1.42;
  if (!(lh > 0)) return null;
  return (dn.top - up.bot + 0.42 * lh) / lh;
}
/**
 * 여러 테이프 → 하나. 돌려주는 값 { tape, gap }: tape 는 맨 위 테이프의 색·무늬·복습 기록을 잇고, 원래 조각은 parts 로 기억(다시 나눌 수 있게).
 * gap = 위아래로 쌓인 조각 사이 틈 중 가장 큰 값(줄 높이 단위) — 이 문서의 '이어진 줄' 기준을 배우는 데 씀. 옆으로 나란하면 null
 */
export function mergeTapes(list, asp) {
  if (!canMerge(list, asp)) return null;
  const rows = list.flatMap((s) => rowsOf(s, asp)).sort((p, q) => (p.top + p.bot) / 2 - (q.top + q.bot) / 2 || p.x0 - q.x0);
  const x0 = Math.min(...rows.map((r) => r.x0)), x1 = Math.max(...rows.map((r) => r.x1)), top = Math.min(...rows.map((r) => r.top)), bot = Math.max(...rows.map((r) => r.bot));
  const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, bot - top), cy = (top + bot) / 2;
  const first = list.slice().sort((p, q) => tapeBox(p, asp).top - tapeBox(q, asp).top)[0];
  const tape = { ...first, shape: 'line', w: +(H / dg(asp)).toFixed(5), pts: [[x0, cy, 0.5], [x1, cy, 0.5]], label: rows.map((r) => r.label).filter(Boolean).join(' ').slice(0, 60),
    parts: rows.map((r) => [r4((r.x0 - x0) / W), r4((r.x1 - x0) / W), r4(((r.top + r.bot) / 2 - top) / H), r4((r.bot - r.top) / H), r.label.slice(0, 40)]) };
  let gap = null;
  for (let i = 1; i < rows.length; i++) {
    const up = rows[i - 1], dn = rows[i];
    if (Math.min(up.x1, dn.x1) - Math.max(up.x0, dn.x0) <= 0 || (dn.top + dn.bot) / 2 - (up.top + up.bot) / 2 < (up.bot - up.top) * 0.4) continue;
    const g = rowGap(up, dn);
    if (g != null && g > -0.5 && g < 1.6) gap = gap == null ? g : Math.max(gap, g);
  }
  return { tape, gap };
}
/** 합쳐진 테이프 → 원래 조각들. 돌려주는 값 { tapes, gap }: gap = 조각 사이 틈 중 가장 작은 값(이만큼 떨어진 줄은 다른 이름표) */
export function splitTape(s, asp, newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)) {
  if (!canSplit(s, asp)) return null;
  const rows = rowsOf(s, asp);
  const { parts, srs, label, ...base } = s;
  const tapes = rows.map((r, k) => ({ ...base, ...(k === 0 && srs ? { srs } : {}), ...(s.id ? { id: k === 0 ? s.id : newId() } : {}), w: +((r.bot - r.top) / dg(asp)).toFixed(5), pts: [[r.x0, (r.top + r.bot) / 2, 0.5], [r.x1, (r.top + r.bot) / 2, 0.5]], label: r.label }));
  let gap = null;
  const sorted = rows.slice().sort((p, q) => p.top - q.top);
  for (let i = 1; i < sorted.length; i++) {
    const up = sorted[i - 1], dn = sorted[i];
    if (Math.min(up.x1, dn.x1) - Math.max(up.x0, dn.x0) <= 0) continue;
    const g = rowGap(up, dn);
    if (g != null && g > -0.5 && g < 1.6) gap = gap == null ? g : Math.min(gap, g);
  }
  return { tapes, gap };
}
/** 고친 틈을 문서 기준에 반영: { join, split } — join 은 '이만큼 떨어져도 한 이름표', split 은 '이만큼 떨어지면 다른 이름표'. 서로 어긋나면 새로 배운 쪽이 이김 */
export function learnFix(cur, kind, gap) {
  const L = { ...(cur || {}) };
  if (gap == null || !isFinite(gap)) return L;
  const g = Math.max(0, Math.min(1.5, +gap.toFixed(2)));
  if (kind === 'join') { L.join = Math.max(L.join || 0, g); if (L.split != null && L.split <= L.join) delete L.split; }
  else { L.split = L.split == null ? g : Math.min(L.split, g); if (L.join != null && L.join >= L.split) delete L.join; }
  return L;
}
