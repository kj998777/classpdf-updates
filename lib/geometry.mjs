// 판서 데이터 모델과 좌표 변환 (순수 함수 — UI 와 무관)
//
// 모든 좌표는 "화면에 보이는 방향의 페이지" 기준 0..1 정규화 좌표 (왼쪽 위 원점, y 아래로).
// 선 굵기 w 는 페이지 대각선 길이에 대한 비율 → 회전·확대에도 굵기가 일정.
//
// pageAnn = { strokes: [{tool:'pen'|'hl', color:'#rrggbb', w, pts:[[x,y],...]}],
//             covers:  [{id, x, y, w, h, open:false}],
//             regions: [{id, x, y, w, h}] }

export const emptyPageAnn = () => ({ strokes: [], covers: [], regions: [] });

export function normalizeAnn(pages, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = (pages && pages[i]) || {};
    out.push({
      strokes: Array.isArray(p.strokes) ? p.strokes : [],
      covers: Array.isArray(p.covers) ? p.covers : [],
      regions: Array.isArray(p.regions) ? p.regions : [],
      ...(p.pads && typeof p.pads === 'object' ? { pads: p.pads } : {}), // 수업 모드 "옆 백지" 판서 (문제별)
      ...(p.margins && typeof p.margins === 'object' ? { margins: p.margins } : {}), // 수업 모드 문제 둘레(회색 칸) 판서 (문제별)
      ...(p.memos && typeof p.memos === 'object' ? { memos: p.memos } : {}), // 수업 모드 선생님 메모 (문제별, 학생 화면엔 안 보임)
      ...(p.bm ? { bm: 1 } : {}), // 북마크 (11/19)
    });
  }
  return out;
}

const rotPt = ([x, y]) => [1 - y, x]; // 시계방향 90°
const rotRect = (r) => ({ ...r, x: 1 - (r.y + r.h), y: r.x, w: r.h, h: r.w });

/** 페이지를 시계방향 deg(90 배수) 만큼 돌렸을 때 판서도 같이 돌림 */
export function rotatePageAnn(pa, deg) {
  let n = (((deg / 90) % 4) + 4) % 4;
  let cur = pa;
  while (n-- > 0) {
    cur = {
      strokes: cur.strokes.map((s) => ({ ...s, pts: s.pts.map(rotPt) })),
      covers: cur.covers.map(rotRect),
      regions: cur.regions.map(rotRect),
      ...(cur.pads ? { pads: cur.pads } : {}),
      ...(cur.margins ? { margins: cur.margins } : {}),
      ...(cur.memos ? { memos: cur.memos } : {}), // 11/20: 돌리면 메모·북마크가 사라지던 것
      ...(cur.bm ? { bm: 1 } : {}),
    };
  }
  return cur;
}

/** 점 p 와 선분 ab 사이 거리 (같은 단위) */
export function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx, cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * 지우개: (x,y) 정규화 좌표 근처 tol(정규화, 가로 기준) 안에 닿는 획의 인덱스 목록.
 * aspect = 페이지 높이/너비 — y 거리를 x 단위로 맞추기 위해 사용
 */
export function hitStrokes(strokes, x, y, tol, aspect = 1) {
  const hits = [];
  strokes.forEach((s, i) => {
    const pts = s.pts;
    if (pts.length === 1) {
      if (Math.hypot(pts[0][0] - x, (pts[0][1] - y) * aspect) <= tol) hits.push(i);
      return;
    }
    for (let k = 1; k < pts.length; k++) {
      const d = distToSeg(x, y * aspect, pts[k - 1][0], pts[k - 1][1] * aspect, pts[k][0], pts[k][1] * aspect);
      if (d <= tol) { hits.push(i); return; }
    }
  });
  return hits;
}

/** 직사각형 안에 점이 있는지 */
export const inRect = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** 정규화 사각형을 0..1 안으로 자르고 최소 크기 보장 */
export function clampRect(r, min = 0.01) {
  let { x, y, w, h } = r;
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  x = Math.max(0, Math.min(1 - min, x));
  y = Math.max(0, Math.min(1 - min, y));
  w = Math.max(min, Math.min(1 - x, w));
  h = Math.max(min, Math.min(1 - y, h));
  return { ...r, x, y, w, h };
}

/** "1-3, 5, 8-10" → [0,1,2,4,7,8,9] (0 기반), 범위 밖은 제외 */
export function parsePageRange(text, count) {
  const out = new Set();
  for (const part of String(text).split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:\s*[-~]\s*(\d+))?$/);
    if (!m) continue;
    let a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
    if (a > b) [a, b] = [b, a];
    for (let i = a; i <= b; i++) if (i >= 1 && i <= count) out.add(i - 1);
  }
  return [...out].sort((p, q) => p - q);
}

/** 배열 재배치: order[i] = 새 위치 i 에 올 기존 인덱스 */
export const reorder = (arr, order) => order.map((i) => arr[i]);

/** 선택된 인덱스들을 target 위치(기존 인덱스 기준, 그 앞)로 옮기는 순서 계산 */
export function moveOrder(count, selected, target) {
  const sel = [...new Set(selected)].sort((a, b) => a - b);
  const rest = [];
  for (let i = 0; i < count; i++) if (!sel.includes(i)) rest.push(i);
  let insertAt = rest.findIndex((i) => i >= target);
  if (insertAt < 0) insertAt = rest.length;
  return [...rest.slice(0, insertAt), ...sel, ...rest.slice(insertAt)];
}
