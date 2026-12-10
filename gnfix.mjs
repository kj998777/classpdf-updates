// 굿노트 테이프 다시 가져오기 뒤 정리 (12/02)
// 예전 방식은 굿노트 테이프를 '굵은 펜 획'으로 들여왔고(12/02 낮 한때는 두 배 굵은 테이프로), 같은 PDF 는 동기화가 같은 문서로 보고 필기를 합쳐서
// 새로 가져온 테이프 밑에 옛 펜 획·옛 굵은 테이프가 같이 남음(테이프를 떼면 색 띠가 그대로 보임) → 새 테이프와 같은 줄을 따라가는 옛 것만 지움.
import { S, on, annChanged } from './core.mjs';

const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const along = (x, t, asp, tol) => x.pts.every((q) => { const p = [q[0], q[1] * asp]; let m = Infinity; for (let i = 1; i < t.pts.length && m > tol; i++) m = Math.min(m, segD(p, [t.pts[i - 1][0], t.pts[i - 1][1] * asp], [t.pts[i][0], t.pts[i][1] * asp])); return m <= tol; });
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

/** 한 쪽의 획들에서 옛 그림자 획을 뺀 것 (바뀐 게 없으면 같은 배열) */
export function dropGnShadows(strokes, asp = 1) {
  const tapes = strokes.filter((s) => s && s.tool === 'tape' && typeof s.id === 'string' && s.id.startsWith('gn') && s.pts && s.pts.length >= 2);
  if (!tapes.length) return strokes;
  const diagN = Math.hypot(1, asp), seen = new Set(), minW = (t) => t.w;
  const out = strokes.filter((x) => {
    if (!x || !x.pts || !x.pts.length) return true;
    if (x.tool === 'tape' && typeof x.id === 'string' && x.id.startsWith('gn')) {
      if (seen.has(x.id)) return false; // 같은 테이프가 두 번
      // 두 배 굵기로 들어왔던 옛 테이프: 같은 줄에 더 가는 새 테이프가 있으면 지움
      if (tapes.some((t) => t !== x && same(t.color, x.color) && x.w > minW(t) * 1.5 && along(x, t, asp, t.w * diagN * 0.6))) return false;
      seen.add(x.id); return true;
    }
    if (x.tool !== 'pen' || x.pts.length < 2) return true;
    return !tapes.some((t) => same(t.color, x.color) && x.w > t.w * 0.4 && x.w < t.w * 2.4 && along(x, t, asp, t.w * diagN * 0.6));
  });
  return out.length === strokes.length ? strokes : out;
}
function sweep() {
  if (!S.pdf || !S.ann || !S.ann.length) return;
  const ch = [];
  S.ann.forEach((a, i) => { if (!a || !a.strokes || !a.strokes.length || !S.sizes[i]) return; const n = dropGnShadows(a.strokes, S.sizes[i].h / S.sizes[i].w); if (n !== a.strokes) { a.strokes = n; ch.push(i); } });
  if (ch.length) annChanged(ch);
}
on('docloaded', () => setTimeout(sweep, 400));
on('synced', () => setTimeout(sweep, 50));
