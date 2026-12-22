// 문제 찾기 — 쪽 그림(픽셀)에서: 2단 판단, 덩어리 나누기, 번호 자리 → 문제 상자, 스캔본의 번호 모양 찾기
import { FOOTER_Y, HEADER_Y, clusterX } from './candidates.mjs';

const NUM_RE = /^(?:\d{1,3}|\d{1,3}[.)]|[([]\d{1,3}[)\]])$/;

export function buildInk(gray, w, h, thr = 185) {
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = gray[i] < thr ? 1 : 0;
  return ink;
}

/** 열(세로줄)별로 잉크가 있는 행 비율 */
function columnDensity(ink, w, h, y0, y1) {
  const dens = new Float32Array(w);
  const rows = Math.max(1, y1 - y0);
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) c += ink[y * w + x];
    dens[x] = c / rows;
  }
  return dens;
}

/** 가운데 부근의 세로 빈 띠(또는 얇은 구분선)를 찾아 2단 분할 x 좌표(px) 반환, 없으면 null */
/** 가로로 r px 번진 잉크 (글자 줄이 꽉 찬 띠처럼 보이게) */
function dilateRows(ink, w, h, r) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (ink[row + x]) last = x; if (x - last <= r) out[row + x] = 1; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (ink[row + x]) last = x; if (last - x <= r) out[row + x] = 1; }
  }
  return out;
}

export function findColumnSplit(ink, w, h) {
  const y0 = Math.floor(h * 0.12), y1 = Math.floor(h * 0.95);
  const raw = columnDensity(ink, w, h, y0, y1);
  const R = Math.max(2, Math.round(w * 0.008));
  const dens = columnDensity(dilateRows(ink, w, h, R), w, h, y0, y1);
  const lo = Math.floor(w * 0.3), hi = Math.ceil(w * 0.7);
  const gap = new Uint8Array(w);
  const dividers = [];
  for (let x = lo; x < hi; x++) gap[x] = dens[x] < 0.012 ? 1 : 0;
  // 얇은 세로 구분선(잉크가 많지만 폭 ≤ 4px)은 빈 띠로 취급
  for (let x = lo; x < hi; x++) {
    if (raw[x] < 0.4) continue;
    let r = x;
    while (r < hi && raw[r] >= 0.4) r++;
    if (r - x <= 4 && raw[x - 1] < 0.1 && raw[r] < 0.1) {
      for (let k = Math.max(lo, x - R - 1); k < Math.min(hi, r + R + 1); k++) {
        // 구분선 때문에 번진 부분만 빈 띠로 (실제 글자가 있으면 그대로)
        if (k >= x && k < r) gap[k] = 1;
        else if (raw[k] < 0.03) gap[k] = 1;
      }
      dividers.push((x + r - 1) / 2);
    }
    x = r;
  }
  let best = null;
  for (let x = lo; x < hi; x++) {
    if (!gap[x]) continue;
    let r = x;
    while (r < hi && gap[r]) r++;
    if (!best || r - x > best.len) best = { start: x, len: r - x };
    x = r;
  }
  if (!best || best.len < w * 0.012) return null;
  // 단 양쪽 모두 내용이 있어야 2단
  const leftInk = dens.slice(0, best.start).some((d) => d > 0.03);
  const rightInk = dens.slice(best.start + best.len).some((d) => d > 0.03);
  if (!leftInk || !rightInk) return null;
  const end = best.start + best.len;
  const div = dividers.find((d) => d >= best.start && d < end);
  if (div !== undefined) return Math.round(div);
  // 띠 안에서 완전히 빈 부분의 가운데 (번호 같은 성긴 잉크에 끌려가지 않도록)
  let clean = null;
  for (let x = best.start; x < end; x++) {
    if (dens[x] >= 0.005) continue;
    let r = x;
    while (r < end && dens[r] < 0.005) r++;
    if (!clean || r - x > clean.len) clean = { start: x, len: r - x };
    x = r;
  }
  const c = clean || best;
  return Math.round(c.start + c.len / 2);
}

/** 단 안에서 잉크가 있는 행 목록 (가로선처럼 단 전체를 가로지르는 줄은 제외) */
function rowInk(ink, w, x0, x1, h) {
  const rows = new Uint8Array(h);
  const span = x1 - x0;
  for (let y = 0; y < h; y++) {
    let c = 0;
    for (let x = x0; x < x1; x++) c += ink[y * w + x];
    rows[y] = c > 0 && c < span * 0.85 ? 1 : 0;
  }
  return rows;
}

function inkBBox(ink, w, x0, x1, y0, y1) {
  let minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (ink[y * w + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  return maxX < 0 ? null : { minX, maxX, minY, maxY };
}

/** 단의 왼쪽 글자 시작 x (행별 첫 잉크 위치들의 하위 10%) */
function leftEdge(ink, w, x0, x1, h) {
  const starts = [];
  for (let y = 0; y < h; y++) {
    for (let x = x0; x < x1; x++) if (ink[y * w + x]) { starts.push(x); break; }
  }
  if (!starts.length) return x0;
  starts.sort((a, b) => a - b);
  return starts[Math.floor(starts.length * 0.1)];
}

/**
 * gray: Uint8Array 밝기(0..255), w,h: 이미지 크기(px)
 * texts: [{str, x, y, h}] — 정규화 좌표, y 는 글자 윗변
 */
export function detectRegions(gray, w, h, texts = []) {
  const ink = buildInk(gray, w, h);
  const split = findColumnSplit(ink, w, h);
  const cm = Math.ceil(w * 0.008); // 가운데 구분선 제외 여백
  const cols = split ? [[0, split - cm], [split + cm, w]] : [[0, w]];
  const regions = [];
  const padY = Math.round(h * 0.006);
  const bottomLimit = Math.floor(h * 0.965);

  for (const [cx0, cx1] of cols) {
    const box = inkBBox(ink, w, cx0, cx1, 0, h);
    if (!box) continue;
    const edge = leftEdge(ink, w, cx0, cx1, h);
    const tol = w * 0.025;
    // 문제 번호 후보: 단의 왼쪽 끝에 붙은 숫자
    let anchors = texts
      .filter((t) => NUM_RE.test(String(t.str).trim()))
      .map((t) => ({ px: t.x * w, py: t.y * h, ph: t.h * h, n: parseInt(String(t.str).replace(/\D/g, ''), 10) }))
      .filter((a) => a.px >= cx0 && a.px < cx1 && Math.abs(a.px - edge) <= tol && a.py < bottomLimit)
      .sort((a, b) => a.py - b.py);
    // 같은 줄 중복 제거
    anchors = anchors.filter((a, i) => i === 0 || a.py - anchors[i - 1].py > h * 0.02);
    // 번호가 커지는 순서만 남김(쪽번호·보기 숫자 등 걸러냄)
    if (anchors.length > 1) {
      const kept = [anchors[0]];
      for (const a of anchors.slice(1)) if (a.n > kept[kept.length - 1].n) kept.push(a);
      anchors = kept;
    }

    let spans = [];
    if (anchors.length) {
      // 내용 아래 끝(쪽번호 제외용으로 하단 3.5% 무시)
      const content = inkBBox(ink, w, cx0, cx1, 0, bottomLimit) || box;
      anchors.forEach((a, i) => {
        const top = Math.max(0, Math.round(a.py) - padY);
        const next = anchors[i + 1];
        const bottom = next ? Math.round(next.py) - padY : Math.min(bottomLimit, content.maxY + Math.round(h * 0.04));
        spans.push([top, bottom]);
      });
    } else {
      // 빈 줄 간격으로 나누기
      const rows = rowInk(ink, w, cx0, cx1, h);
      const minGap = Math.round(h * 0.03);
      let blocks = [];
      let y = 0;
      while (y < bottomLimit) {
        while (y < bottomLimit && !rows[y]) y++;
        if (y >= bottomLimit) break;
        let end = y, blank = 0;
        let k = y;
        while (k < bottomLimit) {
          if (rows[k]) { end = k; blank = 0; } else if (++blank >= minGap) break;
          k++;
        }
        blocks.push([y, end + 1]);
        y = k + 1;
      }
      // 너무 얇은 덩어리(번호만 있는 줄, 떨어진 보기 줄 등)는 더 가까운 이웃 덩어리와 합침
      const merged = [];
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b[1] - b[0] < h * 0.02) {
          const prev = merged[merged.length - 1];
          const next = blocks[i + 1];
          const gPrev = prev ? b[0] - prev[1] : Infinity;
          const gNext = next ? next[0] - b[1] : Infinity;
          if (prev && gPrev <= gNext) { prev[1] = b[1]; continue; }
          if (next) { blocks[i + 1] = [b[0], next[1]]; continue; }
        }
        merged.push([...b]);
      }
      spans = merged.map(([a, b], i) => [
        Math.max(0, a - padY),
        merged[i + 1] ? merged[i + 1][0] - padY : Math.min(bottomLimit, b + Math.round(h * 0.04)),
      ]);
    }

    for (const [top, bottom] of spans) {
      if (bottom - top < h * 0.015) continue;
      const bb = inkBBox(ink, w, cx0, cx1, top, bottom);
      if (!bb) continue;
      const x0 = Math.max(cx0, bb.minX - Math.round(w * 0.01));
      const x1 = Math.min(cx1, bb.maxX + Math.round(w * 0.01));
      regions.push({ x: x0 / w, y: top / h, w: (x1 - x0) / w, h: (bottom - top) / h });
    }
  }
  return regions.map((r) => ({
    x: +r.x.toFixed(4), y: +r.y.toFixed(4), w: +r.w.toFixed(4), h: +r.h.toFixed(4),
  }));
}

// =====================================================================
// 새 문제 인식 (2026-10-24): "진짜 문제 번호"만 고르고, 상자는 문제 내용 끝까지만
// =====================================================================

/** 행별 잉크 여부 (x0..x1 사이), 단 전체를 가로지르는 줄(구분선)은 제외 */
function rowsWithInk(ink, w, x0, x1, y0, y1) {
  const rows = new Uint8Array(Math.max(0, y1 - y0));
  const span = x1 - x0;
  for (let y = y0; y < y1; y++) {
    let c = 0;
    for (let x = x0; x < x1; x++) c += ink[y * w + x];
    rows[y - y0] = c > 0 && c < span * 0.85 ? 1 : 0;
  }
  return rows;
}

/**
 * 한 페이지의 문제 상자. anchors: findProblemAnchors 결과 중 이 페이지 것
 * gray: 밝기 이미지(w×h)
 */
export function regionsFromAnchors(gray, w, h, anchors, opts = {}) {
  if (!anchors || !anchors.length) return [];
  // (12/02) 같은 줄에 나란히 있는 문제("0102 평행하다.   0103 수직이다."): 오른쪽 것은 따로 단으로 보지 않고(세로로 긴 띠가 됐음), 왼쪽 문제의 상자를 그 자리에서 좌우로 나눔
  const mateOf = new Map();
  for (const b of anchors) {
    const a = anchors.filter((q) => q !== b && Math.abs(q.y - b.y) < 0.012 && q.x < b.x - 0.06 && (q.x > 0.45) === (b.x > 0.45)).sort((p, q) => q.x - p.x)[0];
    if (a) mateOf.set(b, a);
  }
  if (mateOf.size) {
    const main = anchors.filter((a) => !mateOf.has(a));
    const out2 = regionsFromAnchors(gray, w, h, main, opts);
    for (const b of [...mateOf.keys()].sort((p, q) => p.x - q.x)) {
      // 그 줄에서 b 자리를 덮고 있는 상자(이미 나뉜 것 포함)를 b 자리에서 좌우로 나눔
      const R = out2.filter((r) => r.y <= b.y + 0.004 && r.y + r.h > b.y && r.x < b.x && r.x + r.w > b.x + 0.01).sort((p, q) => q.x - p.x)[0];
      if (!R) continue;
      const right = R.x + R.w, cut = b.x - 0.012;
      // (12/11) 나눌 상자 왼쪽 끝이 b 바로 옆이면(폭이 0 이하가 되던 것 — 쎈 919) 나누지 않고 b 상자만 따로
      if (cut - 0.004 - R.x < 0.03) continue;
      out2.push({ x: +cut.toFixed(4), y: R.y, w: +(right - cut).toFixed(4), h: R.h, n: b.n, ...(b.label ? { label: b.label } : {}), ...(b.sec ? { sec: b.sec } : {}) });
      R.w = +(cut - 0.004 - R.x).toFixed(4);
    }
    return out2;
  }
  const ink = opts.scanned ? despeckle(buildInk(gray, w, h, 200), w, h, Math.max(3, Math.round((w * h) / 400000))) : buildInk(gray, w, h);
  const div = verticalDivider(ink, w, h);
  const split = div ?? findColumnSplit(ink, w, h);
  if (div !== null) { // 구분선과 그 옆 번진 부분까지 지움
    const r = Math.max(3, Math.round(w * 0.004));
    for (let x = Math.max(0, div - r); x <= Math.min(w - 1, div + r); x++) for (let y = 0; y < h; y++) ink[y * w + x] = 0;
  }
  // 단 사이 세로 구분선처럼 페이지를 길게 가로지르는 세로줄은 지움 (상자가 줄 따라 끝까지 내려가지 않게)
  {
    const y0 = Math.floor(h * 0.1), y1 = Math.floor(h * 0.9);
    for (let x = 0; x < w; x++) {
      let c = 0;
      for (let y = y0; y < y1; y++) c += ink[y * w + x];
      if (c > (y1 - y0) * 0.45) for (let y = 0; y < h; y++) ink[y * w + x] = 0;
    }
  }
  // (12/11) 단 나누기: 번호를 찾은 길마다 col 뜻이 다름 — 글자 번호는 그 쪽 후보 x 묶음 차례(오른쪽 단만 있으면 0), 띠 다시 읽기·모양 채우기는 왼/오(0/1),
  //  번호 차례 빈칸 메우기(gapFill)는 col 이 없음 → 섞이면 왼쪽 7 과 오른쪽 8·9 가 한 단이 되어 8 상자가 왼쪽에 생기고 9 는 사라졌음(올림포스 06).
  //  나중에 채운 번호는 같은 쪽 반의 가까운(가로 0.04 안) 글자 번호의 단을 따르고, 없으면 자기만의 단. 단 차례는 왼쪽 끝 x 순서로
  const base = anchors.filter((a) => a.col != null && !a.filled && !a.gap && !a.guessed);
  const colOf = new Map();
  for (const a of anchors) {
    if (base.includes(a)) { colOf.set(a, 'c' + a.col); continue; }
    const near = base.filter((b) => (b.x > 0.45) === (a.x > 0.45) && Math.abs(b.x - a.x) < 0.04).sort((p, q) => Math.abs(p.x - a.x) - Math.abs(q.x - a.x))[0];
    colOf.set(a, near ? 'c' + near.col : 'f' + (a.x > 0.45 ? 1 : 0));
  }
  // 같은 반의 채운 번호끼리('f0')가 글자 번호 단(가로 0.04 안)과 겹치지 않으니 그대로 한 단
  const cols = new Map();
  for (const a of anchors) { const k = colOf.get(a); if (!cols.has(k)) cols.set(k, []); cols.get(k).push(a); }
  const colKeys = [...cols.keys()].sort((a, b) => Math.min(...cols.get(a).map((q) => q.x)) - Math.min(...cols.get(b).map((q) => q.x)));
  const colLeftX = colKeys.map((k) => Math.min(...cols.get(k).map((a) => a.x)));
  const pad = Math.round(h * 0.006);
  const out = [];
  colKeys.forEach((k, ci) => {
    const list = cols.get(k).sort((a, b) => a.y - b.y);
    const left = colLeftX[ci];
    let x0 = Math.max(0, Math.floor((left - 0.015) * w));
    // 오른쪽 끝 = 다음 단의 왼쪽. 단, 바로 옆(8% 이내)에서 시작하는 '단'은 같은 단 안의 들여쓴 번호(필수 예제 11 아래의 11-1 · 11-2)이지
    // 옆 단이 아님 — 그걸 경계로 삼으면 상자가 번호만 감싼 가는 띠가 됨
    const nextLeft = colLeftX.slice(ci + 1).find((x) => x > left + 0.08);
    let x1 = nextLeft != null ? Math.floor((nextLeft - 0.015) * w) : Math.floor(w * 0.975);
    // 단 나눔이 번호 바로 오른쪽(3% 이내)이면 여백을 잘못 잡은 것 → 무시. 번호 왼쪽이면 그 단의 왼쪽 끝(구분선 제외)
    if (split && left * w < split && split - left * w > w * 0.03 && x1 > split) x1 = split - Math.ceil(w * 0.006);
    if (split && left * w > split) x0 = Math.max(x0, split + Math.ceil(w * 0.006));
    // 각 문제의 위쪽: 번호 바로 위에 붙은 작은 글(출처 표시 등)까지 포함
    // 각 문제의 위쪽: 번호 바로 위에 붙은 "작은" 글(매쓰플랫 출처 표시 등)만 포함. 머리말·큰 제목은 제외
    const tops = list.map((a) => {
      const top0 = Math.max(0, Math.floor(a.y * h) - pad);
      const base = Math.max(Math.floor(h * HEADER_Y), top0 - Math.round(h * 0.03));
      const rows = rowsWithInk(ink, w, x0, x1, base, top0);
      const ahPx = a.h * h;
      let r = rows.length - 1;
      let lead = 0;
      while (r >= 0 && !rows[r] && lead <= Math.round(h * 0.01)) { r--; lead++; }
      if (r < 0 || !rows[r] || lead > Math.round(h * 0.01)) return Math.max(0, top0 - Math.round(h * 0.003));
      const blockEnd = r;
      let gap = 0;
      while (r >= 0) { if (rows[r]) gap = 0; else if (++gap > 2) break; r--; }
      const blockStart = r + gap + 1;
      const blockH = blockEnd - blockStart + 1;
      const clearAbove = r < 0 ? base > Math.floor(h * HEADER_Y) + 2 : true;
      // (12/02) 그 작은 글이 번호 쪽에 '확실히' 더 붙어 있을 때만: 위쪽 빈칸이 번호까지의 빈칸의 1.8배 이상.
      // 앞 문제의 마지막 보기 줄("④ 1  ⑤ 2")이 다음 문제 상자로 넘어가던 것 — 줄 간격이 비슷하면 앞 문제의 줄
      let gA = 0; for (let q = blockStart - 1; q >= 0 && !rows[q]; q--) gA++;
      const attached = blockStart - 1 - gA < 0 || gA >= Math.max(3, lead * 1.8);
      if (blockH <= ahPx * 0.75 && clearAbove && attached) return Math.max(0, base + blockStart - Math.round(h * 0.003));
      return Math.max(0, top0 - Math.round(h * 0.003));
    });
    // (12/02) 글자(글자층·글자 인식)를 알면: 문제 사이에 낀 '묶음 지시문'과 '소제목'을 가려 상자 경계를 맞춤
    //  · "[0004~0006] 다음 두 점 사이의 거리를 구하시오." → 뒤 문제(0004)의 것: 뒤 상자를 거기서 시작, 앞 상자는 그 위에서 끝
    //  · "01-2 선분의 내분점" · "유형 02 같은 거리에 있는 점" → 어느 문제 것도 아님: 앞 상자를 그 위에서 끝
    const cuts = list.map(() => Infinity);
    if (opts.items && opts.items.length) {
      const colX0 = x0 / w - 0.01, colX1 = x1 / w;
      const isAnchor = (t) => anchors.some((b) => Math.abs(b.y - t.y) < 0.012 && Math.abs(b.x - t.x) < 0.03);
      const STEM = /^\s*[\[(［|lI1]?\s*[01]\d{3}\s*[~∼～\-–]\s*[01]\d{3}|^\s*[\[(［]\s*\d{1,4}\s*[~∼～\-–]\s*\d{1,4}\s*[\])］]/, HEAD = /^\s*(유형|개념|테마|THEME|Theme|STEP|Step|Day|DAY)\s*\d{1,2}(?!\d)|^\s*0\d\s*[-–]\s*\d{1,2}\s*$|^\s*0\d\s*[-–]\s*\d{1,2}\s+[가-힣]/; // (소제목 번호는 0 을 채운 꼴만 — "① -5" 를 "1-5" 로 읽은 보기 줄을 소제목으로 보고 상자를 그 위에서 끊던 것)
      // (12/11) "(x−2)f(x) = x²+a" 를 글자 인식이 "(2-2)f(2)…" 로 읽으면 '[2-2] 묶음 지시문' 으로 보여 앞 문제 상자를 끊고 뒤 상자를 끌어올리던 것
      //  → 괄호 범위는 앞 번호 < 뒤 번호이고 괄호 뒤가 끝이거나 한글일 때만 (수식 괄호 제외)
      const isStem = (str) => {
        if (!STEM.test(str)) return false;
        const m = /^\s*[\[(［]\s*(\d{1,4})\s*[~∼～\-–]\s*(\d{1,4})\s*[\])］](.*)$/.exec(str);
        if (!m) return true;
        return +m[1] < +m[2] && /^\s*($|[가-힣※])/.test(m[3]);
      };
      const lines = opts.items.filter((t) => t.x >= colX0 && t.x < colX1 && t.x < left + 0.06 && !isAnchor(t) && (isStem(t.str) || HEAD.test(t.str)))
        .map((t) => ({ y: t.y, stem: isStem(t.str) })).sort((p, q) => p.y - q.y);
      for (const L of lines) {
        const yPx = Math.floor(L.y * h) - pad;
        // 이 줄 바로 위의 문제(앞 상자)와 바로 아래 문제(뒤 상자)
        let i = -1; for (let k = 0; k < list.length; k++) if (list[k].y < L.y - 0.004) i = k;
        if (i >= 0) cuts[i] = Math.min(cuts[i], yPx);
        if (L.stem && i + 1 < list.length && list[i + 1].y - L.y < 0.12 && !lines.some((M) => !M.stem && M.y > L.y && M.y < list[i + 1].y)) tops[i + 1] = Math.min(tops[i + 1], yPx);
      }
    }
    list.forEach((a, i) => {
      const top = tops[i];
      let limit = i + 1 < list.length ? tops[i + 1] - 1 : Math.floor(h * FOOTER_Y);
      if (cuts[i] < limit && cuts[i] > Math.floor(a.y * h) + a.h * h) limit = cuts[i];
      // 같은 단 안의 들여쓴 번호(위 nextLeft 설명)가 아래에 있으면 거기까지만
      for (const b of anchors) if (colOf.get(b) !== colOf.get(a) && Math.abs(b.x - a.x) <= 0.08 && b.y > a.y + 0.01) limit = Math.min(limit, Math.floor(b.y * h) - pad - Math.round(h * 0.004));
      const rows = rowsWithInk(ink, w, x0, x1, top, limit);
      // 위에서부터 내용 덩어리를 따라가다 큰 빈칸(풀이 공간)이 나오면 거기서 끝
      const bigGap = Math.round(h * 0.07);
      let first = -1, last = -1, gap = 0;
      for (let r = 0; r < rows.length; r++) {
        if (rows[r]) { if (first < 0) first = r; last = r; gap = 0; }
        else if (first >= 0 && ++gap > bigGap && last - first > a.h * h * 1.6) {
          // (12/02) 큰 빈칸 아래에 보기 한두 줄(① … ⑤)만 따로 떨어져 있는 문제: 빈칸 뒤 덩어리가 낮고(3줄 이하) 그 뒤로는 끝까지 비어 있으면 거기까지
          let s2 = r; while (s2 < rows.length && !rows[s2]) s2++;
          if (s2 >= rows.length) break;
          let e2 = s2, g2 = 0, q = s2;
          for (; q < rows.length; q++) { if (rows[q]) { e2 = q; g2 = 0; } else if (++g2 > Math.round(h * 0.02)) break; }
          let rest = false; for (let q2 = q; q2 < rows.length; q2++) if (rows[q2]) { rest = true; break; }
          if (!rest && e2 - s2 <= a.h * h * 4.5 && s2 - last <= h * 0.2) last = e2;
          break;
        }
      }
      if (last < 0) return;
      const bottom = Math.min(limit, top + last + pad + 1);
      // 가로 범위는 실제 잉크에 맞춤
      let minX = x1, maxX = x0;
      for (let y = top; y < bottom; y++) for (let x = x0; x < x1; x++) if (ink[y * w + x]) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
      if (maxX <= minX) return;
      const bx0 = Math.max(0, minX - Math.round(w * 0.008)), bx1 = Math.min(w, maxX + Math.round(w * 0.008));
      out.push({ x: bx0 / w, y: top / h, w: (bx1 - bx0) / w, h: (bottom - top) / h, n: a.n, ...(a.label ? { label: a.label } : {}), ...(a.sec ? { sec: a.sec } : {}) });
    });
  });
  return out.map((r) => ({ x: +r.x.toFixed(4), y: +r.y.toFixed(4), w: +r.w.toFixed(4), h: +r.h.toFixed(4), n: r.n, ...(r.label ? { label: r.label } : {}), ...(r.sec ? { sec: r.sec } : {}) }));
}

// =====================================================================
// 스캔본(글자 정보 없음) 문제 인식: 단 왼쪽 끝에 딱 붙은 작은 덩어리(문제 번호)만 찾기
// 평가원·사설 모의고사 형식: 문제 번호만 단 왼쪽 끝에 붙고 본문·보기는 들여쓰기
// =====================================================================

/** 작은 얼룩(스캔 먼지) 지우기: 넓이 minArea 미만 연결 덩어리 제거 */
export function despeckle(ink, w, h, minArea = 10) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!ink[i] || seen[i]) continue;
    let sp = 0, n = 0;
    stack[sp++] = i;
    seen[i] = 1;
    const comp = [];
    while (sp) {
      const p = stack[--sp];
      comp.push(p);
      n++;
      const x = p % w, y = (p - x) / w;
      if (x > 0 && ink[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && ink[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && ink[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && ink[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
      if (n > minArea) { // 큰 덩어리는 끝까지 볼 필요 없음 (seen 표시만 계속)
        while (sp) {
          const q = stack[--sp];
          const qx = q % w, qy = (q - qx) / w;
          if (qx > 0 && ink[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack[sp++] = q - 1; }
          if (qx < w - 1 && ink[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack[sp++] = q + 1; }
          if (qy > 0 && ink[q - w] && !seen[q - w]) { seen[q - w] = 1; stack[sp++] = q - w; }
          if (qy < h - 1 && ink[q + w] && !seen[q + w]) { seen[q + w] = 1; stack[sp++] = q + w; }
        }
        break;
      }
    }
    if (n <= minArea) for (const p of comp) ink[p] = 0;
  }
  return ink;
}

/** 위쪽 머리말 아래 가로줄 위치(없으면 위 7%) */
function headerBottom(ink, w, h) {
  for (let y = Math.floor(h * 0.03); y < Math.floor(h * 0.25); y++) {
    let c = 0;
    for (let x = 0; x < w; x++) c += ink[y * w + x];
    if (c > w * 0.55) {
      let y2 = y;
      while (y2 < h && (() => { let k = 0; for (let x = 0; x < w; x++) k += ink[y2 * w + x]; return k > w * 0.3; })()) y2++;
      return y2 + 1;
    }
  }
  return Math.floor(h * 0.07);
}

/**
 * 스캔 페이지 한 장의 문제 번호 후보. 반환 [{x,y,h,w,col}] (정규화) — n 은 문서 순서로 나중에 매김
 * gray: 밝기 이미지
 */
/** 페이지 높이 절반 가까이 이어진 세로줄(구분선·스캔 자국)을 지움 */
function maskLongVerticals(ink, w, h) {
  const y0 = Math.floor(h * 0.1), y1 = Math.floor(h * 0.9);
  const kill = [];
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) c += ink[y * w + x];
    if (c > (y1 - y0) * 0.4) kill.push(x);
  }
  for (const x of kill) for (let d = -2; d <= 2; d++) { const xx = x + d; if (xx >= 0 && xx < w) for (let y = 0; y < h; y++) ink[y * w + xx] = 0; }
}

/** 가운데 세로 구분선(페이지 높이 절반 이상 이어진 세로줄) 위치 */
function verticalDivider(ink, w, h) {
  let best = -1, bestC = 0;
  const y0 = Math.floor(h * 0.1), y1 = Math.floor(h * 0.95);
  for (let x = Math.floor(w * 0.3); x < Math.ceil(w * 0.7); x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) c += ink[y * w + x] | ink[y * w + x + 1];
    if (c > bestC) { bestC = c; best = x; }
  }
  return bestC > (y1 - y0) * 0.45 ? best : null;
}

export function scannedAnchors(gray, w, h, opts = {}) {
  const ink = despeckle(buildInk(gray, w, h, 200), w, h, Math.max(3, Math.round((w * h) / 400000)));
  const top = headerBottom(ink, w, h);
  const bottom = Math.floor(h * 0.935);
  const split = verticalDivider(ink, w, h) ?? findColumnSplit(ink, w, h);
  maskLongVerticals(ink, w, h);
  const cm = Math.ceil(w * 0.008);
  const cols = split ? [[0, split - cm], [split + cm, w]] : [[0, w]];
  const out = [];
  cols.forEach(([cx0, cx1], ci) => {
    // 줄(띠) 나누기
    const bands = [];
    let y = top;
    while (y < bottom) {
      let has = false;
      for (let x = cx0; x < cx1 && !has; x++) if (ink[y * w + x]) has = true;
      if (!has) { y++; continue; }
      const y0 = y;
      let gap = 0;
      while (y < bottom) {
        let any = false;
        for (let x = cx0; x < cx1 && !any; x++) if (ink[y * w + x]) any = true;
        if (any) gap = 0; else if (++gap > Math.max(2, Math.round(h * 0.002))) break;
        y++;
      }
      bands.push([y0, y - gap]);
    }
    // 각 줄의 왼쪽 끝
    const lefts = bands.map(([a, b]) => {
      let m = cx1;
      for (let yy = a; yy <= b; yy++) for (let x = cx0; x < m; x++) if (ink[yy * w + x]) { m = x; break; }
      return m;
    });
    if (!lefts.length) return;
    // 단 왼쪽 끝 = 글자 높이인 줄들의 가장 왼쪽 (문제 번호 줄은 몇 개뿐이라 백분위로 하면 놓침)
    const textLefts = bands.map(([a, b], k) => (b - a + 1 >= h * 0.004 ? lefts[k] : Infinity));
    const margin = Math.min(...textLefts);
    if (!isFinite(margin)) return;
    const tol = Math.round(w * 0.006);
    // 줄 사이 간격: 문제 번호는 새 덩어리의 첫 줄 (위가 넉넉히 비어 있음). 본문을 들여쓰지 않는 학습지에서 본문 줄을 번호로 오인하지 않게
    const gaps = bands.map(([a], k) => (k ? a - bands[k - 1][1] : Infinity));
    const fin = gaps.filter(isFinite).sort((p, q) => p - q);
    const lineGap = fin.length ? fin[Math.floor(fin.length * 0.3)] : 0;
    const blockGap = Math.max(lineGap * 1.6, h * 0.01);
    bands.forEach(([a0, b0], k) => {
      let a = a0, b = b0;
      if (lefts[k] > margin + tol) return; // 들여쓴 줄
      if (opts.blockGap && gaps[k] < blockGap) return; // 문단 중간 줄
      // 번호 글자 자체의 위아래 (여러 줄이 한 띠로 붙어도 번호 높이만 봄)
      {
        const xEnd = Math.min(cx1, lefts[k] + Math.round(w * 0.05));
        let ra = -1, rb = -1;
        for (let yy = a; yy <= b; yy++) {
          let any = false;
          for (let xx = lefts[k]; xx < xEnd && !any; xx++) if (ink[yy * w + xx]) any = true;
          if (any) { if (ra < 0) ra = yy; rb = yy; } else if (ra >= 0 && yy - rb > Math.max(2, Math.round(h * 0.003))) break;
        }
        if (ra < 0) return;
        a = ra; b = rb;
      }
      const bh = b - a + 1;
      if (bh < h * 0.004 || bh > h * 0.03) return; // 글자 한 줄 높이가 아님
      // 왼쪽 첫 덩어리(번호+점)의 폭: 첫 빈 열이 나올 때까지
      let x = lefts[k], blank = 0, end = x;
      const maxGap = Math.round(w * 0.006);
      while (x < cx1) {
        let any = false;
        for (let yy = a; yy <= b && !any; yy++) if (ink[yy * w + x]) any = true;
        if (any) { end = x; blank = 0; } else if (++blank > maxGap) break;
        x++;
      }
      if (end - lefts[k] + 1 < w * 0.004) return;
      const cand = opts.candidates && end - lefts[k] + 1 <= w * 0.07;
      if (opts.candidates && !cand) return;
      // 번호 끝의 점 "." : 오른쪽 끝 몇 칸이 줄 아래쪽에만 있고 위쪽은 비어 있어야 함
      const topLim = a + Math.floor(bh * 0.5);
      const colTop = (x) => { for (let yy = a; yy < topLim; yy++) if (ink[yy * w + x]) return true; return false; };
      const colAny = (x) => { for (let yy = a; yy <= b; yy++) if (ink[yy * w + x]) return true; return false; };
      // 숫자 뒤 어딘가에 "아래쪽에만 있는 작은 덩어리"(점)가 있으면 번호
      let found = false;
      const minDigitW = Math.round(w * 0.005);
      const dotLimit = Math.min(end, lefts[k] + Math.round(w * 0.045));
      let dotEnd = end;
      for (let x = lefts[k] + minDigitW; x <= dotLimit && !found; x++) {
        if (!(colAny(x) && !colTop(x))) continue;
        let x2 = x;
        while (x2 + 1 <= end && colAny(x2 + 1) && !colTop(x2 + 1)) x2++;
        const dw = x2 - x + 1;
        if (dw <= w * 0.007) {
          let dy0 = b, dy1 = a;
          for (let yy = a; yy <= b; yy++) for (let xx = x; xx <= x2; xx++) if (ink[yy * w + xx]) { if (yy < dy0) dy0 = yy; if (yy > dy1) dy1 = yy; }
          if (dy1 - dy0 + 1 <= bh * 0.4 && dy0 >= a + bh * 0.5) { found = true; dotEnd = x2; }
        }
        x = x2;
      }
      // 글자 읽기(OCR) 후보: 줄 맨 앞 덩어리 + 모양 판정(dot)
      const restAfter = (x0) => { for (let yy = a; yy <= b; yy++) for (let xx = x0; xx < Math.min(cx1, x0 + w * 0.25); xx++) if (ink[yy * w + xx]) return true; return false; };
      if (cand) {
        const rest = restAfter((found ? dotEnd : end) + 2);
        out.push({ x: lefts[k] / w, y: a / h, h: bh / h, w: ((found ? dotEnd : end) - lefts[k] + 1) / w, col: ci, rest, dot: found && rest, dotShape: found, gap: gaps[k] / h, sectionStart: top > h * 0.11 });
        return;
      }
      if (!found) return;
      const numW = dotEnd - lefts[k] + 1;
      // 번호 바로 앞 칸들(점 앞)은 숫자처럼 위아래로 꽉 차 있어야 함 (상자 테두리·기호 제외)
      // 번호 뒤에 본문이 이어져야 함 (같은 줄 오른쪽에 잉크)
      let rest = false;
      for (let yy = a; yy <= b && !rest; yy++) for (let xx = dotEnd + 2; xx < Math.min(cx1, dotEnd + w * 0.25) && !rest; xx++) if (ink[yy * w + xx]) rest = true;
      if (!rest) return;
      out.push({ x: lefts[k] / w, y: a / h, h: bh / h, w: numW / w, col: ci, sectionStart: top > h * 0.11 });
    });
  });
  return out;
}

/** 스캔본 문서 전체: 읽는 순서대로 1,2,3… 번호 매김 */
export function numberScannedAnchors(perPage) {
  // 큰 제목("제 2 교시 / 수학 영역(…)")이 있는 쪽 = 새 과목 시작.
  // 수능 형식처럼 첫 과목(공통) 다음 과목들은 첫 과목 끝 번호 다음부터 다시 셈 (공통 1~22 → 선택 23~)
  let n = 0, firstCount = null, sections = 0;
  // 큰 제목 쪽이 있는 문서면, 그 앞 쪽(표지 등)의 후보는 버림
  const firstSection = perPage.findIndex((l) => l.some((a) => a.sectionStart));
  return perPage.map((list, pi) => {
    if (firstSection > 0 && pi < firstSection) return [];
    const sorted = list.slice().sort((a, b) => a.col - b.col || a.y - b.y);
    if (sorted.length && sorted[0].sectionStart) {
      sections++;
      if (sections === 2) firstCount = n;
      if (sections >= 2) n = firstCount;
    }
    return sorted.map((a) => ({ ...a, n: ++n }));
  });
}

/**
 * 글자 인식이 놓친 번호 채우기: 이어진 번호 사이가 비면(2 다음 4), 그 사이에 있는 "숫자+점" 모양 덩어리(scannedAnchors)로 채움.
 * anchors: 페이지별 [{x,y,h,w,n}] (findProblemAnchors 결과), shapes: Map(page → scannedAnchors 결과)
 * 빈 개수와 모양 후보 개수가 딱 맞을 때만 채움. 맨 앞(1번부터)도 같은 방식.
 */
export function fillAnchorGaps(anchors, shapes, texts = null) {
  const key = (p, a) => [p, a.x > 0.45 ? 1 : 0, a.y];
  const cmp = (A, B) => A[0] - B[0] || A[1] - B[1] || A[2] - B[2];
  const flat = [];
  anchors.forEach((l, p) => l.forEach((a) => flat.push({ p, a, k: key(p, a) })));
  flat.sort((u, v) => cmp(u.k, v.k));
  const cands = [];
  for (const [p, list] of shapes) for (const a of list) {
    const dup = (anchors[p] || []).some((b) => Math.abs(b.y - a.y) < 0.012 && Math.abs(b.x - a.x) < 0.04);
    if (dup) continue;
    // 글자 인식이 그 자리를 숫자 아닌 글(머리말, ① 보기 등)로 읽었으면 번호가 아님
    const cy = a.y + a.h / 2;
    const items = texts && texts[p] ? texts[p].items || [] : [];
    const other = items.some((t) => cy >= t.y - 0.003 && cy <= t.y + t.h + 0.003 && Math.abs(t.x - a.x) < 0.02 && !/^\s*\d/.test(t.str));
    if (!other) cands.push({ p, a, k: key(p, a) });
  }
  // 글자 인식이 "숫자." 로 읽었지만 번호 줄기에 못 낀 줄(12. 를 2. 로 읽은 것 등)도 후보
  if (texts) texts.forEach((t, p) => (t.items || []).forEach((it) => {
    if (!/^\s*\d{1,3}\s*[.)]/.test(it.str)) return;
    const a = { x: it.x, y: it.y, h: it.h, w: 0.02, read: parseInt(/\d+/.exec(it.str)[0], 10) };
    if ((anchors[p] || []).some((b) => Math.abs(b.y - a.y) < 0.012 && Math.abs(b.x - a.x) < 0.04)) return;
    if (cands.some((c) => c.p === p && Math.abs(c.a.y - a.y) < 0.012 && Math.abs(c.a.x - a.x) < 0.04)) return;
    // 그 단의 다른 번호들과 같은 왼쪽 끝일 때만
    const sameCol = (anchors[p] || []).concat(...anchors).some((b) => Math.abs(b.x - a.x) < 0.025);
    if (sameCol) cands.push({ p, a, k: key(p, a) });
  }));
  cands.sort((u, v) => cmp(u.k, v.k));
  const out = anchors.map((l) => l.slice());
  // 글자로 읽은 후보는 읽은 숫자가 채울 번호의 끝자리와 맞아야 (12 → "2." 는 OK, ㄹ → "2." 가 14번 자리엔 안 됨)
  const fits = (c, n) => c.a.read == null || String(n).endsWith(String(c.a.read));
  const add = (c, n) => out[c.p].push({ x: c.a.x, y: c.a.y, h: c.a.h, w: c.a.w, col: c.a.x > 0.45 ? 1 : 0, n, filled: true });
  const between = (lo, hi) => cands.filter((c) => (!lo || cmp(c.k, lo.k) > 0) && (!hi || cmp(c.k, hi.k) < 0));
  // 빈 번호 수와 후보 수가 딱 맞을 때만 채움. 안 맞으면 글자로 읽은 후보(다른 번호가 적힌 줄)를 빼고 그림 모양 후보만으로 한 번 더
  // (문제 안에 원래 시험의 번호 "17." 이 한 번 더 적힌 시험지 — 입학테스트, 12/02)
  const choose = (list, miss, first) => {
    if (list.length === miss && list.every((c, j) => fits(c, first + j))) return list;
    const sh = list.filter((c) => c.a.read == null);
    return sh.length === miss && sh.length < list.length ? sh : null;
  };
  // 맨 앞: 첫 번호가 2~4 이면 같은 쪽·앞 쪽의 후보로 1.. 채움
  if (flat.length && flat[0].a.n > 1 && flat[0].a.n <= 4) {
    const miss = flat[0].a.n - 1;
    const list = choose(between(null, flat[0]).filter((c) => c.p >= flat[0].p - 1), miss, 1);
    if (list) list.forEach((c, i) => add(c, i + 1));
  }
  for (let i = 0; i + 1 < flat.length; i++) {
    const lo = flat[i], hi = flat[i + 1];
    const miss = hi.a.n - lo.a.n - 1;
    if (miss < 1 || miss > 4 || hi.p - lo.p > 2) continue;
    const list = choose(between(lo, hi), miss, lo.a.n + 1);
    if (list) list.forEach((c, j) => add(c, lo.a.n + 1 + j));
  }
  for (const l of out) { l.sort((a, b) => (a.x > 0.45) - (b.x > 0.45) || a.y - b.y); clusterX(l, 0.03); }
  return out;
}
