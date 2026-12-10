// 정답지·빠른정답에서 문제 번호별 자리 찾기 (매쓰플랫 꼴). 글자 위치(0..1, 위 기준)만 보고 계산하는 순수 함수들
// items: [{str, x, y, w, h}] (lib/textitems.mjs normalizeItems)

const clean = (s) => String(s || '').replace(/[\x00-\x1f\s]/g, '');

/** 첫 쪽 머리말: 문제 수("50문제")와 범위("명제와 조건 ~ 함수의 합성") */
export function docHeader(items) {
  const top = (items || []).filter((it) => it.y < 0.22);
  let count = null;
  for (let i = 0; i < top.length; i++) {
    const s = clean(top[i].str);
    let m = /^(\d{1,4})문제$/.exec(s);
    if (m) { count = +m[1]; break; }
    if (/^\d{1,4}$/.test(s) && top[i + 1] && /^문제/.test(clean(top[i + 1].str)) && Math.abs(top[i + 1].y - top[i].y) < 0.01) { count = +s; break; }
  }
  let range = '';
  const tilde = top.find((it) => clean(it.str) === '~' || /~/.test(it.str));
  if (tilde) range = top.filter((it) => Math.abs(it.y - tilde.y) < 0.006).sort((a, b) => a.x - b.x).map((it) => clean(it.str)).join('');
  return { count, range };
}

/** 둘이 같은 학습지인가: 0 = 다름, 클수록 확실 */
export function headerMatch(a, b) {
  if (!a || !b) return 1;
  if (a.count && b.count && a.count !== b.count) return 0;
  if (a.range && b.range && a.range !== b.range) return 0;
  return 1 + (a.count && b.count ? 2 : 0) + (a.range && b.range ? 2 : 0);
}

/** 같은 줄에 붙은 숫자 조각("00" + "1")을 하나로 */
export function mergeDigits(items) {
  const list = (items || []).slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const out = [];
  for (const it of list) {
    const prev = out[out.length - 1];
    if (prev && /^\d+$/.test(clean(prev.str)) && /^\d+$/.test(clean(it.str)) && Math.abs(prev.y - it.y) < it.h * 0.3 && Math.abs(prev.h - it.h) < it.h * 0.2
      && it.x >= prev.x && it.x - (prev.x + (prev.w || 0)) < 0.008 && clean(prev.str).length + clean(it.str).length <= 4) {
      out[out.length - 1] = { ...prev, str: clean(prev.str) + clean(it.str), w: it.x + (it.w || 0) - prev.x };
    } else out.push(it);
  }
  return out;
}

/** 정답지: "04"(큰 번호) 오른쪽이나 바로 아래에 "정답"/"해설" 이 붙은 곳 */
export function answerAnchors(pages) {
  const out = [];
  pages.forEach((raw, page) => {
    const items = mergeDigits(raw);
    for (const it of items) {
      const s = clean(it.str);
      if (!/^\d{1,4}$/.test(s) || it.h < 0.016) continue;
      const isLab = (o) => o !== it && /^(정답|해설)/.test(clean(o.str));
      const lab = items.find((o) => isLab(o) && o.x > it.x && o.x < it.x + 0.15 && Math.abs((o.y + o.h / 2) - (it.y + it.h / 2)) < it.h)
        || items.find((o) => isLab(o) && Math.abs(o.x - it.x) < 0.02 && o.y > it.y + it.h * 0.5 && o.y - (it.y + it.h) < 0.03);
      if (!lab) continue;
      out.push({ n: +s, page, col: it.x < 0.5 ? 0 : 1, x: it.x, y: it.y, h: it.h });
    }
  });
  out.sort((a, b) => a.page - b.page || a.col - b.col || a.y - b.y);
  return out;
}

const COLX = [[0.03, 0.5], [0.5, 0.97]];
/** 각 쪽 글이 시작하는 높이 (머리말 아래) */
function pageTop(items, firstAnchorY) {
  const head = items.filter((it) => it.y < 0.07).reduce((m, it) => Math.max(m, it.y + it.h), 0);
  return Math.min(firstAnchorY != null ? firstAnchorY - 0.01 : 1, Math.max(0.04, head + 0.01));
}
/** 쪽 아래 끝 (쪽 번호 위) */
function pageBottom(items) {
  const foot = items.filter((it) => it.y > 0.9 && /^\d{1,3}$/.test(clean(it.str)));
  return foot.length ? Math.min(...foot.map((it) => it.y)) - 0.008 : 0.95;
}

/** 번호 → 잘라 낼 칸들 [{page, x0, x1, y0, y1}] (해설이 다음 단·다음 쪽으로 이어지면 두 칸 이상) */
export function answerBlocks(pages, anchors = answerAnchors(pages)) {
  const map = new Map();
  const colOrder = []; // 읽는 순서의 단들
  for (let p = 0; p < pages.length; p++) for (const c of [0, 1]) colOrder.push({ page: p, col: c });
  const anchorsIn = (page, col) => anchors.filter((a) => a.page === page && a.col === col);
  const tops = pages.map((items, p) => pageTop(items, p === 0 ? Math.min(...anchors.filter((a) => a.page === 0).map((a) => a.y), 1) : null));
  const bots = pages.map(pageBottom);
  anchors.forEach((a, k) => {
    if (map.has(a.n)) return;
    const next = anchors[k + 1];
    const [x0, x1] = COLX[a.col];
    const parts = [];
    if (next && next.page === a.page && next.col === a.col) {
      parts.push({ page: a.page, x0, x1, y0: a.y - 0.01, y1: next.y - 0.012 });
    } else {
      parts.push({ page: a.page, x0, x1, y0: a.y - 0.01, y1: bots[a.page] });
      // 다음 번호까지 사이에 있는 단들은 이 해설이 이어진 것
      if (next) {
        let ci = colOrder.findIndex((c) => c.page === a.page && c.col === a.col) + 1;
        for (; ci < colOrder.length; ci++) {
          const c = colOrder[ci];
          const [cx0, cx1] = COLX[c.col];
          const top = c.page === 0 ? tops[0] : tops[c.page];
          if (c.page === next.page && c.col === next.col) {
            if (next.y - top > 0.06) parts.push({ page: c.page, x0: cx0, x1: cx1, y0: top, y1: next.y - 0.012 });
            break;
          }
          if (anchorsIn(c.page, c.col).length) break; // 번호가 있는 단이면 이어진 게 아님
          parts.push({ page: c.page, x0: cx0, x1: cx1, y0: top, y1: bots[c.page] });
        }
      }
    }
    map.set(a.n, parts.filter((r) => r.y1 - r.y0 > 0.01));
  });
  return map;
}

/** 빠른정답 표: 번호 → 그 칸 {page, x0, x1, y0, y1} */
export function quickCells(pages) {
  const map = new Map();
  pages.forEach((items, page) => {
    const label = items.find((it) => /빠른정답/.test(clean(it.str)));
    const y0min = label ? label.y + label.h : 0.2;
    const nums = items.filter((it) => /^\d{1,3}$/.test(clean(it.str)) && it.y > y0min && it.y < 0.93 && it.h < 0.02);
    if (nums.length < 2) return;
    // 줄 묶기
    const rows = [];
    for (const it of nums.slice().sort((a, b) => a.y - b.y)) {
      const r = rows.find((r) => Math.abs(r.y - it.y) < 0.006);
      if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    rows.forEach((r) => r.items.sort((a, b) => a.x - b.x));
    const gaps = [];
    for (const r of rows) for (let i = 1; i < r.items.length; i++) gaps.push(r.items[i].x - r.items[i - 1].x);
    gaps.sort((a, b) => a - b);
    const cellW = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0.14;
    const rowGaps = rows.slice(1).map((r, i) => r.y - rows[i].y).sort((a, b) => a - b);
    const rowH = rowGaps.length ? rowGaps[Math.floor(rowGaps.length / 2)] : 0.028;
    rows.forEach((r, ri) => {
      const nextY = rows[ri + 1] ? rows[ri + 1].y : r.y + rowH;
      r.items.forEach((it, i) => {
        const n = +clean(it.str);
        if (map.has(n)) return;
        const right = r.items[i + 1] ? Math.min(r.items[i + 1].x, it.x + cellW * 1.2) : it.x + cellW;
        map.set(n, { page, x0: it.x - 0.006, x1: right - 0.004, y0: it.y - 0.008, y1: nextY - 0.004 });
      });
    });
  });
  return map;
}

/** 쪽 하나가 정답 쪽인가: 'quick'(빠른정답 표) | 'answer'(번호+정답/해설) | null */
export function answerPageKind(items) {
  if (!items || !items.length) return null;
  if (items.some((it) => /빠른정답/.test(clean(it.str)) && it.y < 0.3)) return 'quick';
  if (answerAnchors([items]).length) return 'answer';
  return null;
}
