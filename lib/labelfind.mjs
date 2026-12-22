// 그림 이름표 찾기 — 순수 함수 (화면·PDF 없이 node 에서도 시험할 수 있게 labeltape.mjs 에서 떼어냄)
// 좌표는 모두 쪽 비율(0..1): x·w 는 쪽 너비, y·h 는 쪽 높이 기준

/** 글자 조각들을 줄 단위로 합침 (같은 줄·가까우면 한 이름표), 그다음 줄바꿈으로 이어진 이름표를 한 덩어리로 */
/** opts.pair (기본 켜짐): 위아래로 붙은 영어·한글 이름을 한 이름표로 (같은 뜻 두 말을 테이프 하나로) */
/**
 * 글자 인식(Vision)이 옆에 붙은 두 이름표를 한 줄로 읽은 것 나누기 (11/16 국소해부학 그림 8-90: 'olfactory bulb' 오른쪽 조금 아래의
 * '안쪽위뒤코가지'를 'olfactory bulb 안쪽위뒤코가지' 한 조각으로 → 후각망울·안쪽위뒤코가지가 테이프 하나로 묶임).
 * 영어 뒤에 한글이 오고 조각 높이가 보통 줄의 1.35배를 넘으면(두 줄에 걸침) 영어·한글 경계에서 나누고,
 * 각 조각의 높이는 그림(ink)에서 그 가로 범위에 글자가 있는 줄로 다시 잡음 (그림이 없으면 영어 위·한글 아래로 어림)
 */
export function splitMixed(items, ink = null) {
  const hs = items.map((t) => t.h).filter((h) => h > 0).sort((a, b) => a - b);
  const med = hs.length ? hs[hs.length >> 1] : 0;
  if (!med) return items;
  const out = [];
  for (const t0 of items) {
    // (12/09 AI2D): 옆으로 나란한 두 이름표('lysosome      ribosomes', 'Coronal hole    Chromosphere')를 글자 인식이 한 줄로 읽은 것 → 줄 안에 글자 높이의 1.4배 넘는 빈 틈이 있으면 거기서 나눔
    const wide = !globalThis.__LBL_NOWIDE && ink ? splitWideGap(t0, ink) : null;
    if (wide) { out.push(...wide); continue; }
    const t = t0;
    // 12/02: 이름표가 옆으로 나란히 놓인 줄을 글자 인식이 한 줄로 읽은 것 ('pronator teres m. flexor carpi radialis m. flexor carpi ulnaris m.' — 테이프 하나가 세 이름표를 덮음)
    //  → 줄임말(m.·n.·a.·v.·lig.)로 끝난 곳마다 나눔. 다만 근거가 있을 때만: 그 조각들 사이가 낱말 사이보다 훨씬 넓거나(글자 2.5자 넘게), 바로 윗줄에 한글 이름이 조각마다 따로 놓여 있음
    { const row = splitAbbrRow(t, items); if (row) { out.push(...row); continue; } }
    { const row = splitUnderKo(t, items); if (row) { out.push(...row); continue; } }
    const m = /^([A-Za-z][A-Za-z0-9 .,'’()/-]*?[A-Za-z.)])(\s+)([가-힣].*)$/.exec(String(t.str || ''));
    if (!m || !(t.h > med * 1.35) || (m[1].match(/[A-Za-z]/g) || []).length < 3 || (m[3].match(/[가-힣]/g) || []).length < 2) { out.push(t); continue; }
    // 12/03 (그란트 715쪽): 영어 두 줄·한글 두 줄이 나란한 한 이름표('Internal medullary / lamina and nuclei' 옆 '속섬유판 및 / 시상섬유판속핵')를
    //  글자 인식이 줄마다 '영어 한글'로 읽은 것 — 한글이 이어짐 말(및·와·과·의·,)로 끝나고 바로 아랫줄도 '영어 한글' 꼴이면 나누지 않음 (나누면 테이프 둘로 갈림)
    if (/(?:[의와과및,]|및\s*)$/.test(m[3].trim()) && items.some((k) => k !== t && /^[^가-힣]*[A-Za-z]{3}[^가-힣]*\s[가-힣]{2}/.test(k.str) && k.y > t.y + t.h * 0.3 && k.y - (t.y + t.h) < t.h * 0.6 && Math.min(k.x + k.w, t.x + t.w) - Math.max(k.x, t.x) > Math.min(k.w, t.w) * 0.5)) { out.push(t); continue; }
    const endA = m[1].length, startB = endA + m[2].length;
    const fx = (k, end) => {
      if (Array.isArray(t.wb) && t.wb.length) {
        const w = end ? t.wb.find(([, b]) => b === k) : t.wb.find(([a]) => a === k);
        if (w) return end ? w[3] : w[2];
      }
      let tot = 0, at = 0;
      for (let c = 0; c < t.str.length; c++) { if (c === k) at = tot; tot += chW(t.str[c]); }
      if (k >= t.str.length) at = tot;
      return tot ? at / tot : 0;
    };
    const xa = fx(endA, true), xb = fx(startB, false);
    const A = { ...t, str: m[1], w: t.w * xa, split: true }, B = { ...t, str: m[3], x: t.x + t.w * xb, w: t.w * (1 - xb), split: true };
    delete A.wb; delete B.wb;
    const bA = ink && inkBand(A, ink), bB = ink && inkBand(B, ink);
    if (bA && bB) { Object.assign(A, bA); Object.assign(B, bB); }
    else { A.h = Math.min(t.h, med); B.y = t.y + t.h - Math.min(t.h, med); B.h = Math.min(t.h, med); }
    out.push(A, B);
  }
  return out;
}
function splitWideGap(t, ink) {
  const str = String(t.str || '');
  if (!/\s/.test(str.trim()) || (str.match(/[\p{L}]/gu) || []).length < 6) return null;
  const { g, w, h, R } = ink; if (!g || !w || !h) return null;
  const X = (x) => Math.round((x - R.x0) / (R.x1 - R.x0) * w), Y = (y) => Math.round((y - R.y0) / (R.y1 - R.y0) * h);
  const x0 = Math.max(0, X(t.x)), x1 = Math.min(w - 1, X(t.x + t.w)), y0 = Math.max(0, Y(t.y)), y1 = Math.min(h - 1, Y(t.y + t.h));
  const hp = y1 - y0 + 1; if (x1 - x0 < hp * 3 || hp < 6) return null;
  // 바탕이 어두운 그림(글자보다 바탕이 어두움)은 안 봄 — 밝은 바탕 위 글자만
  let dark = 0, all = 0; for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { all++; if (g[y * w + x] < 150) dark++; }
  if (!all || dark / all > 0.35) return null;
  const col = []; for (let x = x0; x <= x1; x++) { let n = 0; for (let y = y0; y <= y1; y++) if (g[y * w + x] < 150) n++; col.push(n); }
  // 맨 앞·뒤 빈 곳은 빼고 안쪽에서 가장 긴 빈 틈
  let a = 0; while (a < col.length && !col[a]) a++; let b = col.length - 1; while (b > a && !col[b]) b--;
  let best = null, run = 0;
  for (let i = a; i <= b; i++) { if (!col[i]) { run++; if (!best || run > best.n) best = { n: run, end: i }; } else run = 0; }
  if (!best || best.n < hp * 1.4) return null;
  const cutX = (best.end - best.n / 2 + 0.5 - a) / Math.max(1, b - a); // 글자 있는 너비 안 비율
  // 글자 폭으로 어림한 자리에서 가장 가까운 띄어쓰기
  const tot = [...str].reduce((q, c) => q + chW(c), 0) || 1; let acc = 0, bestK = -1, bestD = Infinity;
  for (let k = 0; k < str.length; k++) { if (/\s/.test(str[k])) { const d = Math.abs(acc / tot - cutX); if (d < bestD) { bestD = d; bestK = k; } } acc += chW(str[k]); }
  if (bestK < 0 || bestD > 0.2) return null;
  const A = str.slice(0, bestK).trim(), B = str.slice(bestK).trim();
  if ((A.match(/[\p{L}]/gu) || []).length < 3 || (B.match(/[\p{L}]/gu) || []).length < 3) return null;
  const toX = (px) => R.x0 + (px / w) * (R.x1 - R.x0);
  const lx1 = toX(x0 + best.end - best.n + 1), rx0 = toX(x0 + best.end + 1), lx0 = toX(x0 + a), rx1 = toX(x0 + b + 1);
  const L = { ...t, str: A, x: lx0, w: lx1 - lx0, split: true, rowPart: true }, Rr = { ...t, str: B, x: rx0, w: rx1 - rx0, split: true, rowPart: true };
  delete L.wb; delete Rr.wb;
  return [L, Rr];
}
/** (12/09) 줄 l 에 제 지시선이 닿아 있나: 글자 상자 둘레(0.6줄 안)의 어두운 점에서 상자 밖으로 1.4줄 넘게 곧게 뻗는 가는 선이 있으면 true.
 *  옅은 회색 선(200 밑)도 봄. 선 둘레(선과 직각으로 0.3줄)가 밝아야 함 — 그림 덩어리·글자는 아님 */
export function hasLeader(l, ink, other = null, mid = false) {
  const { g, w, h, R } = ink || {}; if (!g || !w || !h) return false;
  const X = (x) => Math.round((x - R.x0) / (R.x1 - R.x0) * w), Y = (y) => Math.round((y - R.y0) / (R.y1 - R.y0) * h);
  const bx0 = X(l.x), bx1 = X(l.x + l.w), by0 = Y(l.y), by1 = Y(l.y + l.h), hp = Math.max(6, by1 - by0);
  const pad = Math.round(hp * 0.6), L = Math.round(hp * 1.4), side = Math.max(3, Math.round(hp * 0.3));
  const at = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= w || y >= h ? 255 : g[y * w + x]; };
  const dist = (x, y) => { const dx = x < bx0 ? bx0 - x : x > bx1 ? x - bx1 : 0, dy = y < by0 ? by0 - y : y > by1 ? y - by1 : 0; return Math.hypot(dx, dy); };
  // other(옆 줄)가 있으면 그 줄에 더 가까운 점에서 나가는 선은 그 줄의 지시선 — 이 줄 것으로 안 셈
  const ox0 = other ? X(other.x) : 0, ox1 = other ? X(other.x + other.w) : 0, oy0 = other ? Y(other.y) : 0, oy1 = other ? Y(other.y + other.h) : 0;
  const odist = (x, y) => { const dx = x < ox0 ? ox0 - x : x > ox1 ? x - ox1 : 0, dy = y < oy0 ? oy0 - y : y > oy1 ? y - oy1 : 0; return Math.hypot(dx, dy); };
  const DIRS = []; for (let k = 0; k < 72; k++) { const a = k * Math.PI / 36; DIRS.push([Math.cos(a), Math.sin(a)]); }
  const step = Math.max(1, Math.round(hp / 18));
  for (let y = by0 - pad; y <= by1 + pad; y += step) for (let x = bx0 - pad; x <= bx1 + pad; x += step) {
    const d0 = dist(x, y); if (d0 < 1 || d0 > pad || at(x, y) >= 200) continue;
    if (other && odist(x, y) <= d0 * 1.2) continue;
    if (mid && (x >= bx0 && x <= bx1 || Math.abs(y - (by0 + by1) / 2) > hp * 0.6)) continue; // 줄 옆(왼·오른쪽) 가운데 높이에서 나가는 선만
    for (const [ux, uy] of DIRS) {
      if (mid && Math.abs(uy) > 0.87) continue; // 옆 지시선은 옆·비스듬히(60° 안) — 세로 괄호·표 칸 선은 아님
      if (dist(x + ux * L, y + uy * L) < d0 + L * 0.6) continue; // 상자에서 멀어지는 쪽만
      let on = 0, open = 0, n = 0;
      for (let r = 0; r <= L; r += 1) {
        const px = x + ux * r, py = y + uy * r; n++;
        if (Math.min(at(px, py), at(px - uy, py + ux), at(px + uy, py - ux)) < 200) on++;
        if (r % 3 === 0) { if (at(px - uy * side, py + ux * side) >= 200 && at(px + uy * side, py - ux * side) >= 200) open++; }
      }
      if (on >= n * 0.9 && open >= (L / 3) * 0.7) return mid ? (x < bx0 ? 'L' : 'R') : true;
    }
  }
  return false;
}
function splitAbbrRow(t, items) {
  const str = String(t.str || '');
  if (/[가-힣]/.test(str) || str.length < 12) return null;
  const cuts = [];
  const re = /(?:^|\s)(?:m|n|a|v|mm|nn|aa|vv|lig)\.(\s+)(?!(?:and|or|of|to|for|with|in|on|from|through|into|within|between|at|via|under|over|near|around|traversing|passing|entering|leaving|piercing|crossing)\b)(?=[A-Za-z]{3})/gi;
  let m;
  while ((m = re.exec(str))) cuts.push([m.index + m[0].length - m[1].length, m.index + m[0].length]); // [앞 조각 끝, 뒤 조각 시작]
  if (!cuts.length) return null;
  const fx = (k, end) => {
    if (Array.isArray(t.wb) && t.wb.length) { const w = end ? t.wb.find(([, b]) => b === k) : t.wb.find(([a]) => a === k); if (w) return end ? w[3] : w[2]; }
    let tot = 0, at = 0;
    for (let c = 0; c < str.length; c++) { if (c === k) at = tot; tot += chW(str[c]); }
    if (k >= str.length) at = tot;
    return tot ? at / tot : 0;
  };
  const segs = []; let from = 0;
  for (const [e, st] of cuts) { segs.push([from, e]); from = st; }
  segs.push([from, str.length]);
  const parts = segs.map(([a, b]) => ({ ...t, str: str.slice(a, b).trim(), x: t.x + t.w * fx(a, false), w: t.w * (fx(b, true) - fx(a, false)), split: true, rowPart: true })).filter((p) => p.w > 0 && /[A-Za-z]{3}/.test(p.str));
  if (parts.length < 2) return null;
  for (const p of parts) delete p.wb;
  const chw = t.w / Math.max(1, str.length);
  const wide = parts.every((p, i) => i === 0 || p.x - (parts[i - 1].x + parts[i - 1].w) > chw * 2.5);
  const above = (p) => items.some((k) => k !== t && /[가-힣]{2}/.test(k.str) && !/[A-Za-z]{3}/.test(k.str) && t.y - (k.y + k.h) < t.h * 1.2 && t.y - (k.y + k.h) > -t.h * 0.6 && k.x + k.w / 2 > p.x - chw && k.x + k.w / 2 < p.x + p.w + chw);
  const koRow = parts.filter(above).length >= 2;
  return wide || koRow ? parts : null;
}
// 12/02 (처음 보는 강의 슬라이드): 나란한 두 이름표의 영어 줄을 글자 인식이 한 줄로 읽음 ('신경고랑  신경주름' 아래 'Neural groove Neural fold')
//  → 바로 위에 한글만 있는 조각이 둘 이상 나란히 있고 저마다 이 영어 줄 위에 있으면, 낱말을 가까운 한글 조각 쪽으로 나눔 (낱말 상자가 있을 때만)
function splitUnderKo(t, items) {
  const str = String(t.str || '');
  if (/[가-힣]/.test(str) || !Array.isArray(t.wb) || t.wb.length < 2 || !/[A-Za-z]{3}/.test(str)) return null;
  const ks = items.filter((k) => k !== t && /[가-힣]{2}/.test(k.str) && !/[A-Za-z]{2}/.test(k.str) && t.y - (k.y + k.h) < t.h * 1.0 && t.y - (k.y + k.h) > -t.h * 0.6 && k.x + k.w > t.x && k.x < t.x + t.w).sort((a, b) => a.x - b.x);
  if (ks.length < 2 || ks.length > 4) return null;
  for (let i = 1; i < ks.length; i++) if (ks[i].x - (ks[i - 1].x + ks[i - 1].w) < t.h * 0.5 || Math.abs(ks[i].y - ks[i - 1].y) > t.h * 0.5) return null; // 한글 조각끼리 떨어져 있고 같은 줄이어야
  const mids = ks.slice(1).map((k, i) => (ks[i].x + ks[i].w + k.x) / 2); // 한글 조각 사이의 가운데 = 나눌 자리
  const groups = ks.map(() => []);
  for (const w of t.wb) { const cx = t.x + t.w * (w[2] + w[3]) / 2; let g = 0; while (g < mids.length && cx > mids[g]) g++; groups[g].push(w); }
  if (groups.some((g) => !g.length)) return null;
  // 나뉜 자리의 낱말 틈이 다른 낱말 틈보다 넓어야 (한 이름이 우연히 두 한글 밑에 걸친 것이 아니게)
  const gaps = t.wb.slice(1).map((w, i) => w[2] - t.wb[i][3]);
  const cutGaps = []; let at = 0;
  for (let g = 0; g < groups.length - 1; g++) { at += groups[g].length; cutGaps.push(gaps[at - 1]); }
  const inner = gaps.filter((_, i) => !cutGaps.includes(gaps[i]));
  if (inner.length && Math.min(...cutGaps) < Math.max(...inner) * 0.9) return null;
  return groups.map((g) => { const a = g[0], b = g[g.length - 1]; const p = { ...t, str: str.slice(a[0], b[1]).trim(), x: t.x + t.w * a[2], w: t.w * (b[3] - a[2]), split: true, rowPart: true }; delete p.wb; return p; });
}
/** 조각 p 의 가로 범위 안에서 글자(어두운 점)가 있는 세로 띠 → {y, h} (쪽 비율) 또는 null. ink = { g(회색), w, h, R } */
export function inkBand(p, ink) {
  const { g, w, h, R } = ink;
  if (!g || !w || !h) return null;
  const X = (x) => Math.round((x - R.x0) / (R.x1 - R.x0) * w), Y = (y) => Math.round((y - R.y0) / (R.y1 - R.y0) * h);
  const x0 = Math.max(0, X(p.x)), x1 = Math.min(w - 1, X(p.x + p.w)), y0 = Math.max(0, Y(p.y)), y1 = Math.min(h - 1, Y(p.y + p.h));
  if (x1 - x0 < 3 || y1 - y0 < 3) return null;
  const need = Math.max(1, (x1 - x0) * 0.03);
  const rows = [];
  for (let y = y0; y <= y1; y++) { let n = 0; for (let x = x0; x <= x1; x++) if (g[y * w + x] < 150) n++; rows.push(n >= need ? n : 0); }
  // 가장 글자가 많은 이어진 띠 (2줄까지 빈 줄은 이어 봄)
  let best = null, cur = null, gapN = 0;
  rows.forEach((n, k) => {
    if (n) { if (!cur) cur = { a: k, b: k, s: 0 }; cur.b = k; cur.s += n; gapN = 0; }
    else if (cur && ++gapN > 2) { if (!best || cur.s > best.s) best = cur; cur = null; gapN = 0; }
  });
  if (cur && (!best || cur.s > best.s)) best = cur;
  if (!best || best.b - best.a < 2) return null;
  const toY = (row) => R.y0 + (row / h) * (R.y1 - R.y0);
  return { y: toY(y0 + best.a), h: toY(y0 + best.b + 1) - toY(y0 + best.a) };
}
export function mergeLabels(items, aspect = 1, opts = {}) {
  // x 는 쪽 너비, y·h 는 쪽 높이 기준 → 글자 높이를 너비 단위로 바꿔 비교 (aspect = 높이/너비)
  const a0 = dedupe(items.filter((t) => t.str && t.str.trim() && t.w > 0 && t.h > 0).map((t) => ({ ...t }))).sort((p, q) => p.y - q.y || p.x - q.x);
  // 12/02: 그림 위에 비스듬히 쓴 이름표('Superior parietal lobule' 을 45° 로) — 글자 인식 상자가 글자 길이에 견줘 네모나고 다른 줄보다 훨씬 높음.
  //  이런 조각은 다른 이름표와 묶지 않고 제 상자 그대로 한 장 (묶으면 그림 절반을 덮는 큰 테이프가 됐음)
  const hs0 = a0.map((t) => t.h).sort((p, q) => p - q), medH0 = hs0[hs0.length >> 1] || 0;
  const tilted = (t) => t.conf != null && t.h > medH0 * 1.8 && t.w / (t.h * aspect) < 2.5 && t.str.replace(/[^\p{L}]/gu, '').length >= 5;
  const rot = [];
  // 기울어진 글자가 두세 줄이면('Angular / gyrus', 'Superior / parietal / lobule') 상자끼리 크게 겹침 → 겹치는 것끼리 한 장 (12/02)
  for (const t of a0.filter(tilted).sort((p, q) => p.y - q.y)) {
    const m = rot.find((o) => {
      const iw = Math.min(o.x + o.w, t.x + t.w) - Math.max(o.x, t.x), ih = Math.min(o.y + o.h, t.y + t.h) - Math.max(o.y, t.y);
      return iw > 0 && ih > 0 && iw * ih > Math.min(o.w * o.h, t.w * t.h) * 0.3 && Math.max(o.lh, t.h) < Math.min(o.lh, t.h) * 1.6;
    });
    if (m) { const x0 = Math.min(m.x, t.x), y0 = Math.min(m.y, t.y), x1 = Math.max(m.x + m.w, t.x + t.w), y1 = Math.max(m.y + m.h, t.y + t.h); Object.assign(m, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, str: m.str + ' ' + t.str }); }
    else rot.push({ ...t, lh: t.h, rot: true });
  }
  const a = a0.filter((t) => !tilted(t));
  const lines = [];
  // 12/01 사용자('한국어랑 같이 있는 낱말이 가끔 하나로 안 묶임'): 한 줄에 '오금동맥  popliteal a.' 처럼 한글·영어가 글자 높이쯤(0.85~1.0) 떨어져 있으면 테이프 둘이 됐음
  //  (국소해부학 774쪽 점검: 그런 짝 28개가 모두 0.85~1.0, 짝이 아닌 것은 1.5 이상) → 한글만 + 영어만 조각이 나란하면 1.15 까지 한 이름표.
  // 차례는 그 쪽의 다른 이름표를 따름 (보통 한글 → 영어. 영어 → 한글 책이면 반대만)
  const pureKo = (s) => isKo(s) && !hasEn(s), pureEn = (s) => hasEn(s) && !isKo(s);
  const nKE = a.filter((t) => /^[^\p{L}]*[가-힣]{2,}[가-힣\s]*\s[A-Za-z]{3,}/u.test(t.str)).length, nEK = a.filter((t) => /^[^\p{L}]*[A-Za-z]{3,}[A-Za-z .,'()-]*\s[가-힣]{2,}/u.test(t.str)).length;
  const ekBook = nEK >= 3 && nEK > nKE * 2;
  // 짝이 위아래로 쌓인 그림에서 옆 이름표의 줄과 묶이지 않게: 그 조각 바로 위(아래)에 제 짝(다른 글자 줄)이 있으면 옆으로는 안 묶음
  const stacked = (p, dir, want) => a.some((q) => {
    if (q === p || !want(q.str)) return false;
    const lh = Math.min(p.h, q.h), gap = dir < 0 ? p.y - (q.y + q.h) : q.y - (p.y + p.h);
    return gap > -Math.max(p.h, q.h) * 0.45 && gap < lh * 0.8 && Math.abs((q.y + q.h / 2) - (p.y + p.h / 2)) > lh * 0.5 && Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 0;
  });
  const stackedOf = (p, dir, want) => a.find((q) => {
    if (q === p || !want(q.str)) return false;
    const lh = Math.min(p.h, q.h), gap = dir < 0 ? p.y - (q.y + q.h) : q.y - (p.y + p.h);
    return gap > -Math.max(p.h, q.h) * 0.45 && gap < lh * 0.8 && Math.abs((q.y + q.h / 2) - (p.y + p.h / 2)) > lh * 0.5 && Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 0;
  });
  const sidePair = (L, Rt) => {
    if (opts.pair === false || L.split || Rt.split) return false;
    const [K, E] = ekBook ? [Rt, L] : [L, Rt];
    if (!pureKo(K.str) || !pureEn(E.str)) return false;
    return !stacked(K, 1, pureEn) && !stacked(K, -1, pureEn) && !stacked(E, -1, pureKo) && !stacked(E, 1, pureKo);
  };
  for (const t of a) {
    const cy = t.y + t.h / 2;
    // 옆 조각과 한 줄로: 낱말 사이(글자 높이의 ~0.3)는 붙이고, 옆 이름표와의 틈(보통 글자 높이 0.5 이상)은 떼어 둠
    // 윗조각이 이어짐 표시(-, of, 의 …)로 끝나면 조금 더 너그럽게
    const m = lines.find((o) => {
      const H = Math.max(o.h, t.h), lim = H * aspect * (CONT.test(o.str) ? 1.2 : 0.7);
      if (!(Math.abs((o.y + o.h / 2) - cy) < H * 0.5)) return false;
      if (o.rowPart && t.rowPart) return false;
      // 12/02: 본문(큰 글자) 줄 옆의 이름표가 본문과 한 줄로 묶여 문단만 한 테이프가 됨 (국소 288쪽) → 글자 크기가 1.7배 넘게 다르면 옆으로 안 묶음
      if (t.conf != null && o.conf != null && Math.max(o.lh0 || o.h, t.h) > Math.min(o.lh0 || o.h, t.h) * 1.7 && Math.min(o.str.length, t.str.length) > 2) return false; // 한 줄로 읽힌 나란한 이름표를 나눈 조각끼리는 다시 안 붙임
      // 12/01 맥 글자 인식으로 53쪽 견줌: 짝이 위아래로 쌓인 그림에서 왼쪽 이름표의 영어 줄과 오른쪽 이름표의 한글 줄이 같은 높이로 나란하면
      // 'internal intercostal m. 바깥갈비사이근' 한 줄로 묶여 두 이름표가 뒤섞였음 → 영어 조각 위에 제 한글이, 한글 조각 아래에 제 영어가 있으면 옆으로 안 묶음
      { const [Lp, Rp] = t.x >= o.x ? [o, t] : [t, o]; if (opts.pair !== false && pureEn(Lp.str) && pureKo(Rp.str) && stacked(Lp, -1, pureKo) && stacked(Rp, 1, pureEn)) return false; }
      // 12/02: 나란한 두 이름표의 같은 높이 영어 줄('위턱뼈 코능선 / nasal crest of / maxilla' 옆 '입천장뼈 코능선 / nasal crest of / palatine bone')이
      //  'nasal crest of nasal crest of' 로 묶임 → 두 영어 조각 위에 저마다 다른 한글 줄이 있으면 다른 이름표
      { const [Lp, Rp] = t.x >= o.x ? [o, t] : [t, o];
        if (opts.pair !== false && pureEn(Lp.str) && pureEn(Rp.str)) { const ka = stackedOf(Lp, -1, pureKo), kb = stackedOf(Rp, -1, pureKo); if (ka && kb && ka !== kb && ka.x + ka.w < Rp.x + Rp.w * 0.3 && kb.x > Lp.x + Lp.w * 0.7) return false; } }
      // 12/02: 이름표가 옆으로 나란히 놓인 줄('pronator teres m.   flexor carpi radialis m.   flexor carpi ulnaris m.')이 한 테이프로 붙던 것 —
      //  왼쪽 영어 조각이 줄임말(m.·n.·a.)로 끝났으면 이름이 끝난 것, 낱말 사이보다 넓게(글자 높이 0.35 넘게) 떨어진 오른쪽 영어 조각은 다른 이름표
      { const [Lp, Rp] = t.x >= o.x ? [o, t] : [t, o], g = Rp.x - (Lp.x + Lp.w); if (g > H * aspect * 0.35 && ABBR_END.test(Lp.str.trim()) && hasEn(Rp.str) && /^[A-Za-z]/.test(Rp.str.trim()) && !/^(?:of|and|or|to|for|with|in|on)\b/i.test(Rp.str.trim())) return false; }
      // 12/03 (그란트 737쪽): 'Putamen' 바로 옆에 반 줄쯤 어긋나 붙은 굵은 'Lentiform' (그 아래 'nucleus' 가 제 줄 이음)이 'Putamen Lentiform' 으로 묶이던 것
      //  → 높이가 글자 높이 0.3 넘게 어긋나고, 오른쪽(또는 왼쪽) 조각만 바로 아래에 왼쪽 끝을 맞춘 소문자 이음 줄이 있으면 옆으로 안 묶음
      { const [Lp, Rp] = t.x >= o.x ? [o, t] : [t, o];
        if (Math.abs((o.y + o.h / 2) - cy) > H * 0.3 && !o.rowPart && !t.rowPart && /^[A-Za-z]{3,}$/.test(Lp.str.trim()) && /^[A-Za-z]{3,}$/.test(Rp.str.trim())) { // 낱말 하나짜리 영어 조각끼리만 (수식 줄 'lim … x→2' 은 그대로)
          const contOf = (P) => a.some((q) => q !== Lp && q !== Rp && /^[a-z]/.test(q.str.trim()) && Math.abs(q.x - P.x) < Math.max(P.h, q.h) * aspect * 0.6 && q.y > P.y + P.h * 0.5 && q.y - (P.y + P.h) < Math.min(P.h, q.h) * 0.8);
          if (contOf(Rp) !== contOf(Lp)) return false;
        } }
      // (12/09 AI2D 'lysosome  ribosomes'·'Coronal hole  Chromosphere'): 낱말 사이보다 넓게(0.45줄 넘게) 떨어진 두 조각이 저마다 제 지시선을 가지면 다른 이름표
      { const [Lp, Rp] = t.x >= o.x ? [o, t] : [t, o], g = Rp.x - (Lp.x + Lp.w);
        if (opts.ink && !globalThis.__LBL_NOLEAD && g > H * aspect * 0.45 && (Lp.str.match(/\p{L}/gu) || []).length >= 3 && (Rp.str.match(/\p{L}/gu) || []).length >= 3 && hasLeader(Lp, opts.ink, Rp) && hasLeader(Rp, opts.ink, Lp)) return false; }
      if (t.x - (o.x + o.w) < lim && t.x + t.w > o.x - lim) return true;
      { const [Lp, Rp] = t.x >= o.x ? [o, t] : [t, o], g = Rp.x - (Lp.x + Lp.w); if (g >= 0 && g < H * aspect * 1.15 && Math.abs((o.y + o.h / 2) - cy) < H * 0.35 && sidePair(Lp, Rp)) return true; }
      // 글자 인식이 한 이름표를 낱말 중간에서 두 조각으로 읽음 (11/22 'Posterior commun' + 'icating' — 틈이 글자 높이쯤이라 떼어져 테이프 둘)
      //  → 그림에서 두 조각 사이가 글자로 차 있으면(빈 칸이 낱말 사이보다 좁음) 한 이름표. 옆 이름표 사이는 비어 있음
      // 12/02: 낱말 중간에서 끊긴 조각은 같은 글자(영어끼리·한글끼리) — 한글 조각과 영어 조각 사이에 옆 이름표 글자가 걸친 것('체판' … 'ethmoid bone')은 잇지 않음
      if (pureKo(o.str) !== pureKo(t.str)) return false;
      return !!opts.ink && gapInked(t.x >= o.x ? o : t, t.x >= o.x ? t : o, opts.ink, H * aspect);
    });
    if (m) {
      const x0 = Math.min(m.x, t.x), y0 = Math.min(m.y, t.y), x1 = Math.max(m.x + m.w, t.x + t.w), y1 = Math.max(m.y + m.h, t.y + t.h);
      const str = t.x >= m.x ? m.str + ' ' + t.str : t.str + ' ' + m.str;
      Object.assign(m, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, str });
    } else { t.lh0 = t.h; lines.push(t); }
  }
  for (const l of lines) l.lh = l.h; // 한 줄 높이 (여러 줄로 합쳐도 기억)
  const parts = lines.flatMap(splitLeaders);
  return joinLines(parts.filter((l) => !isCaption(l, parts)), opts).concat(rot);
}
/**
 * 같은 줄의 두 조각 L(왼쪽)·Rt(오른쪽) 사이 틈이 그림에서 글자로 차 있는지 (ink = { g, w, h, R }, Hw = 글자 높이(너비 단위))
 * 틈이 글자 높이 3배 안 · 두 조각 높이가 겹치는 띠에서 어두운 칸이 있는 세로줄이 이어져 있음(가장 긴 빈 칸 < 글자 높이 0.45) ·
 * 어두운 칸이 띠의 위아래로 퍼져 있음(가로 지시선 하나가 아님)
 */
export function gapInked(L, Rt, ink, Hw) {
  const gap = Rt.x - (L.x + L.w);
  if (!ink || !ink.g || !(Hw > 0) || gap > Hw * 3) return false;
  if (gap <= 0) return true;
  const { g, w, h, R } = ink;
  const X = (x) => Math.round((x - R.x0) / (R.x1 - R.x0) * w), Y = (y) => Math.round((y - R.y0) / (R.y1 - R.y0) * h);
  const ya = Math.max(L.y, Rt.y), yb = Math.min(L.y + L.h, Rt.y + Rt.h);
  if (yb - ya < Math.min(L.h, Rt.h) * 0.4) return false;
  const x0 = Math.max(0, X(L.x + L.w)), x1 = Math.min(w - 1, X(Rt.x)), y0 = Math.max(0, Y(ya)), y1 = Math.min(h - 1, Y(yb));
  const rows = y1 - y0 + 1;
  if (x1 - x0 < 1 || rows < 4) return false;
  const pxPerW = w / (R.x1 - R.x0); // 너비 단위 1 = 몇 칸
  const need = Math.max(1, Math.round(rows * 0.06));
  const rowHit = new Uint8Array(rows);
  let run = 0, maxRun = 0, inked = 0;
  for (let x = x0; x <= x1; x++) {
    let n = 0;
    for (let y = y0; y <= y1; y++) if (g[y * w + x] < 150) { n++; rowHit[y - y0] = 1; }
    if (n >= need) { inked++; run = 0; } else { run++; if (run > maxRun) maxRun = run; }
  }
  const spread = rowHit.reduce((a, b) => a + b, 0) / rows;
  return maxRun / pxPerW < Hw * 0.45 && inked / (x1 - x0 + 1) > 0.3 && spread > 0.35;
}
/**
 * 한 줄에 '이름 ---- 내용' 처럼 두 이름표가 이어진 것을 나눔 (11/16 해부학 정리 자료: 'Superior orbital fissure---- Oculomotor nerve (III)',
 * 'Foramina of cribriform plate – Olfactory nerves(I)', 'Foramen cecum : emissary vein', 'Internal acoustic meatus - Facial nerve (VII)').
 * 나누는 곳: 점선(- . · … 가 3개 이상), 띄어 쓴 ':' 이나 '–'·'—', 양쪽에 낱말이 있는 띄어 쓴 '-'. 각 조각의 자리는 글자 폭으로 어림.
 */
const LEADER = /\s*(?:[-‐–—~.·…‥]\s*){3,}\s*|\s+[:：]\s+|\s+[–—]\s+|\s+[-‐]\s+(?=[A-Za-z가-힣])/g;
const chW = (c) => /[가-힣ㄱ-ㅎ①-⑳]/.test(c) ? 1 : /[A-Z]/.test(c) ? 0.66 : /[a-z0-9]/.test(c) ? (/[ilj1]/.test(c) ? 0.3 : 0.55) : /\s/.test(c) ? 0.3 : 0.35;
export function splitLeaders(l) {
  const str = l.str;
  const cuts = [];
  for (const m of str.matchAll(LEADER)) {
    const a = str.slice(0, m.index), b = str.slice(m.index + m[0].length);
    // 양쪽에 낱말(글자 3개 이상)이 있어야: 'C5 – T1' · 'x - 1' · '1 : 2' 같은 것은 그대로
    if ((a.match(/[A-Za-z가-힣]/g) || []).length < 3 || (b.match(/[A-Za-z가-힣]/g) || []).length < 3) continue;
    // 띄어 쓴 '-' 는 앞쪽에 이미 낱말이 둘 이상일 때만 ('Internal acoustic meatus - Facial'): 'C - fiber' 같은 짧은 것은 그대로
    if (/^\s+[-‐]\s+$/.test(m[0]) && a.trim().split(/\s+/).length < 2) continue;
    // 띄어 쓴 '–'·'-' 의 한쪽만 한글이면 같은 이름의 영어·한글 짝('Portal vein – 문맥')일 수 있어 그대로 (점선·':' 은 나눔)
    if (/^\s+[-‐–—]\s+$/.test(m[0]) && /[가-힣]/.test(a) !== /[가-힣]/.test(b)) continue;
    cuts.push([m.index, m.index + m[0].length]);
  }
  if (!cuts.length) return [l];
  const tot = [...str].reduce((t, c) => t + chW(c), 0) || 1;
  const at = (k) => l.x + l.w * ([...str.slice(0, k)].reduce((t, c) => t + chW(c), 0) / tot);
  const out = [];
  let from = 0;
  for (const [c0, c1] of [...cuts, [str.length, str.length]]) {
    const piece = str.slice(from, c0), lead = piece.length - piece.trimStart().length;
    const t = piece.trim();
    if (t) { const x0 = at(from + lead), x1 = at(from + lead + t.length); out.push({ ...l, str: t, x: x0, w: Math.max(x1 - x0, l.h * 0.5), split: true }); }
    from = c1;
  }
  return out.length ? out : [l];
}
/** 같은 글자가 거의 같은 자리에 두 번(테두리 글자·겹쳐 찍힌 글자) → 하나만 */
function dedupe(a) {
  const out = [];
  for (const t of a) {
    const k = t.str.trim();
    if (out.some((o) => o.str.trim() === k && Math.abs(o.x - t.x) < t.h * 0.6 && Math.abs(o.y - t.y) < t.h * 0.4)) continue;
    out.push(t);
  }
  return out;
}
/** 이름표가 아닌 글: 그림 번호·패널 제목('A. Anterior View', '그림 3-2', '(가)')·패널 글자 하나('A')
 *  패널 글자는 둘레 이름표보다 클 때만 (같은 크기의 A·B 는 문제 그림의 이름표일 수 있음) */
function isCaption(l, all) {
  const t = l.str.trim();
  if (/^(?:[A-H]\.\s*(?=[가-힣A-Z])|(?:Fig(?:ure)?\.?|FIGURE|Table|그림|표|사진|자료)\s*[\d<(\[]|[<(\[]\s*(?:그림|표|자료)\b|\((?:가|나|다|라|마)\)$)/i.test(t)) return true;
  const hs = all.map((o) => o.h).sort((p, q) => p - q), med = hs[hs.length >> 1] || l.h;
  if (/^[A-H]\.?$/.test(t) && all.length >= 4 && l.h > med * 1.15) return true;
  if (/^[A-Z]?[a-z]*\s*(?:[A-Z][a-z]+[/ ,]*)*\b(?:Views?|Sections?|Surfaces?)(?:,\s*[A-Z][a-z]+)?$/.test(t)) return true; // 'Inferior View', 'Sagittal Section'
  if (t.length <= 10 && /^(?:[A-H]\.\s*)?[가-힣\s]*(?:모습|단면)$/.test(t)) return true; // '뒤모습', 'E. 가쪽모습', '가로단면'
  return false;
}
/** 줄바꿈으로 이어진 이름표 합치기 — 세로로 쌓인 다른 이름표(위팔뼈/노뼈/자뼈, 1/2/3)는 따로 두도록 확실할 때만:
 *  바로 아랫줄 · 글자 크기 비슷 · 옆으로 겹침, 그리고
 *  ① 이어짐 표시가 있으면(윗줄이 '-'·'의/와/과/및/,' 나 영어 of·and 로 끝남) 줄 사이 < 글자 높이 0.6
 *  ② 표시가 없으면 줄 사이가 아주 좁을 때(< 글자 높이 0.25, 문단 줄바꿈 정도)만 — 영어는 아랫줄이 소문자로 시작할 때만
 *  숫자·기호만 있는 줄(번호 표시)은 합치지 않음 */
const CONT = /(?:[-‐\u00ad]|[의와과및,]|\b(?:of|and|the|to|for|with|in|on|from|through|into|between|de|des|du)|,)\s*$/i;
const bare = (t) => /^[\s\d.\-–()①-⑳ⓐ-ⓩa-zA-Z]?[\s\d.\-–()①-⑳]*$/.test(t) && !/[가-힣]{1}|[A-Za-z]{2}/.test(t);
const isKo = (t) => /[가-힣]/.test(t);
const isEn = (t) => /[A-Za-z]/.test(t) && !/[가-힣]/.test(t);
const hasEn = (t) => /[a-z]{2}|[A-Z][a-z]|[A-Za-z]{4,}/.test(t); // 영어 낱말이 있음 (한글과 한 줄에 있어도). 로마 숫자·약어('II', 'CN IX')는 아님
const tailCore = (t) => String(t).replace(/[\s/\\|>》〉_~—]+$/, ''); // 뒤에 붙은 지시선 조각('lateral head of /', 'superficial —')
const enTail = (t) => /[A-Za-z][A-Za-z.)）\],;\-‐\u00ad]*$/.test(tailCore(t)) && hasEn(t);
// 아랫줄이 윗줄 상자와 겹쳐도 되는 높이: 글자 인식(Vision)은 한글 줄 상자를 실제보다 1.5배쯤 높게 잡아 바로 아래 영어 줄을 0.3줄 넘게 덮음
// (12/01 맥 견줌: '깊은손가락굽힘근'(높이 17) 아래 'flexor digitorum'(12.7) 이 -0.32줄 → 다른 이름표로 떨어졌음). 아랫줄 가운데가 윗줄 가운데보다 반 줄 넘게 아래면 큰 쪽 높이의 0.45 까지 겹쳐도 아랫줄
const under = (u, n) => { const a = u.lh || u.h, b = n.lh || n.h, lo = Math.min(a, b), hi = Math.max(a, b); return (n.y + n.h / 2) - (u.y + u.h / 2) > lo * 0.5 ? Math.max(lo * 0.3, hi * 0.5) : lo * 0.3; }; // (12/02: 0.45 → 0.5 — 지시선이 글자를 가로지르면 두 줄 상자가 반 줄 가까이 겹침: 가슴막소매 / Pleural sleeve)
// (12/02: 글자 인식은 이름표 왼쪽 지시선 끝을 '- ' 로 읽는 일이 있음('Interventricular foramen' 아래 '- Lateral ventricle') → 인식 결과에서는 윗줄도 '-' 로 시작할 때만 목록)
const DASH0 = /^\s*[-‐–]\s*[A-Za-z가-힣]/;
// (12/15 처음 보는 AI2D 186장) 글자 인식이 이름표 끝에 붙은 지시선 조각을 '-'·'—' 로 읽음: '-Forewing', 'stigma-', 'Larynx-' (띄어쓰기 없이 글자에 바로 붙음)
//  → 그 줄은 그쪽(L/R)으로 제 지시선이 있는 이름표. 글자층(conf 없음)의 '-' 는 진짜 글자라 안 봄
const stubSide = (t) => t.conf == null || t.str.trim().length > 32 || t.str.trim().split(/\s+/).length > 5 ? '' : /^\s*[-‐–—~][A-Za-z가-힣]/.test(t.str) ? 'L' : /[A-Za-z가-힣)'’.,]\s*[-‐–—]\s*$/.test(t.str) ? 'R' : '';
const list0 = (n, last, lh) => DASH0.test(n.str) && Math.abs(n.x - last.x) < lh * 2.5 && !bare(last.str) && (n.conf == null || DASH0.test(last.str));
// 꾸미는 말 (뒤에 이름이 더 와야 하는 말 / 새 이름표를 시작하는 말)
const MOD = /^(?:anterior|posterior|medial|lateral|superior|inferior|middle|intermediate|deep|superficial|greater|lesser|great|small|large|long|short|common|internal|external|left|right|transverse|oblique|proximal|distal|dorsal|ventral|primary|secondary|general|special|upper|lower|major|minor|accessory|ascending|descending)$/i;
const HEAD = /^(?:nerves?|arter(?:y|ies)|veins?|muscles?|ligaments?|tendons?|bones?|fossa|process|tubercle|tuberosity|foramen|plate|canal|glands?|ducts?|nodes?|sinus|joints?|membrane|fascia|nucleus|nuclei|tract|ganglion|plexus|branch(?:es)?|surface|border|margin|head|neck|body|lobe|lobule|gyrus|sulcus|fissure|ventricles?|horn|roots?|zone|cord|matter|layer|folds?|tube|vesicles?|flexure|cortex|commissure|capsule|aqueduct|notch|groove|crest|spine|facet|cartilage|rate|range|[navm]\.|lig\.|nn\.|aa\.|vv\.|mm\.)$/i;
const ABBR = /^(?:m|n|a|v|mm|nn|aa|vv|lig|ligg|br|brr)\.$/i, ABBR_END = /(?:^|\s)(?:m|n|a|v|mm|nn|aa|vv|lig|ligg)\.$/i;
const KCONT = /[가-힣](?:는|은|한|된|던|할|될|을|를|에|에서|으로|만|하고|이며)$/;
const core = (t) => String(t).replace(/^[^\p{L}\p{N}(（\[]+/u, ''); // 앞의 지시선 조각('— 가장긴근', '> longus m.') 뺀 글 // 영어로 끝남 ('시각로 optic')
/**
 * 이 그림의 줄 간격 재기 (12/01 '처음 보는 문서도 스스로 맞추기'): 줄마다 바로 아랫줄까지의 틈(줄 높이 단위)을 모아
 * 좁은 무리(한 이름표 안의 줄바꿈)와 넓은 무리(다른 이름표) 사이의 가장 큰 빈 틈을 찾음 → 그 가운데가 이 그림의 '이어진 줄' 기준.
 * 무리가 둘로 뚜렷이 안 갈리면(줄이 적음·간격이 고름) null — 그때는 정해 둔 기준을 씀
 */
export function calibGaps(L) {
  const gs = [];
  for (const a of L) {
    if (bare(a.str)) continue;
    let ng = Infinity, nb = null;
    for (const b of L) {
      if (b === a || bare(b.str)) continue;
      const gp = b.y - (a.y + a.h);
      if (gp < -under(a, b) || Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) <= 0 || (b.y + b.h / 2) <= (a.y + a.h / 2)) continue;
      if (gp < ng) { ng = gp; nb = b; }
    }
    if (!nb) continue;
    const g = ng / Math.min(a.lh || a.h, nb.lh || nb.h);
    if (g <= 1.8) gs.push(Math.max(-0.3, g));
  }
  if (gs.length < 8) return null;
  gs.sort((p, q) => p - q);
  const k0 = Math.max(2, Math.floor(gs.length * 0.12));
  let best = null;
  for (let i = k0; i <= gs.length - k0; i++) {
    const jump = gs[i] - gs[i - 1];
    if (jump >= 0.18 && (!best || jump > best.jump)) best = { jump, t: (gs[i] + gs[i - 1]) / 2, lo: gs[i - 1], hi: gs[i], nLo: i, nHi: gs.length - i };
  }
  if (!best || best.t < 0.2 || best.t > 1.3) return null;
  return best;
}
const allCaps = (t) => { const c = String(t).replace(/[^A-Za-z]/g, ''); return c.length >= 4 && c === c.toUpperCase() && !/[가-힣]/.test(t); };
export function joinLines(lines, { pair: pairOn = true, ink = null, learn = null, calib = true } = {}) {
  const L = lines.slice().sort((p, q) => p.y - q.y || p.x - q.x);
  // 이 그림에서 잰 '이어진 줄' 기준 (없으면 정해 둔 숫자). 사용자가 이 문서에서 테이프를 합치거나 나눠 고친 틈(learn)이 있으면 그것이 먼저
  const cal = calib ? calibGaps(L) : null;
  let T = cal ? Math.min(0.85, Math.max(0.3, cal.t)) : null;
  // 이 그림의 영어 줄이 대개 소문자로 시작하는가 (한글 → 영어 책의 이름표는 소문자, 영어 책은 대문자로 시작)
  const enStarts = L.map((t) => (core(t.str).match(/^[^A-Za-z가-힣]*([A-Za-z])/) || [])[1]).filter(Boolean);
  const lowBook = enStarts.length >= 6 && enStarts.filter((c) => c >= 'a').length >= enStarts.length * 0.7;
  const lJoin = learn && learn.join > 0 ? Math.min(1.3, learn.join + 0.08) : 0, lSplit = learn && learn.split != null ? Math.max(0, learn.split - 0.08) : null;
  const used = new Set(), garbledJ = new Set();
  const out = [];
  // 이 그림의 짝 차례 (11/16 국소해부학 전체 점검): 한글 줄 바로 아래 영어 줄(한→영)과 영어 줄 바로 아래 한글 줄(영→한)의 줄 사이를 견줘
  // 짝인 쪽(사이가 좁은 쪽)은 사이가 조금 넓어도(그림마다 0.3~0.9줄) 짝으로, 반대쪽(위 이름표의 영어 + 아래 이름표의 한글)은 짝으로 안 봄
  const pg = { ke: 0.7, ek: 0.6 }; // 한글 아래 영어가 흔한 차례 — 짝이 적은 그림에서도 조금 너그럽게 (12/01: '자궁바깥구멍 / external os of uterus' 0.66줄)
  if (pairOn) {
    const KE = [], EK = [];
    const pureKo = (t) => isKo(t) && !hasEn(t), pureEn = (t) => isEn(t) && hasEn(t);
    for (const a of L) {
      const ka = pureKo(a.str), ea = pureEn(a.str);
      if (!ka && !ea) continue;
      const lh = a.lh || a.h;
      let nb = null, ng = Infinity;
      for (const b of L) {
        if (b === a) continue;
        const gp = b.y - (a.y + a.h);
        if (gp < -under(a, b) || gp > lh * 1.5 || Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) <= 0) continue;
        if (gp < ng) { ng = gp; nb = b; }
      }
      if (!nb) continue;
      const g = ng / Math.min(lh, nb.lh || nb.h);
      if (ka && pureEn(nb.str)) KE.push(g); else if (ea && pureKo(nb.str)) EK.push(g);
    }
    // 세로로 쌓인 줄 묶음의 맨 윗줄이 한글인가 영어인가 (사이가 고르게 쌓여 줄 사이로는 못 가를 때)
    let topK = 0, topE = 0;
    for (const a of L) {
      const lh = a.lh || a.h;
      if (L.some((b) => b !== a && a.y - (b.y + b.h) > -lh * 0.3 && a.y - (b.y + b.h) < lh * 1.5 && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0)) continue;
      if (pureKo(a.str) || /^[^\p{L}]*[가-힣]/u.test(a.str)) topK++; else if (pureEn(a.str)) topE++;
    }
    const q = (a, f) => a.slice().sort((p, r) => p - r)[Math.min(a.length - 1, Math.floor(a.length * f))];
    // 짝 쪽은 1줄 사이까지 (그림마다 0.3~0.9줄로 달라서) — 위에서부터 짝을 채우므로 다음 이름표 줄을 가져가지 않음.
    // 반대 차례는 거의 붙은 것만 (한글을 못 읽은 위 이름표의 영어 + 아래 이름표의 한글이 짝이 되지 않게: 'left atrium / 왼방실판막')
    if (KE.length >= 3 && (EK.length < 2 || q(KE, 0.5) + 0.2 < q(EK, 0.5))) { pg.ke = 1.0; pg.ek = 0.15; }
    else if (KE.length >= 3 && ((topK >= 3 && topK >= topE * 3) || (topK >= 1 && !topE))) { pg.ke = 1.0; pg.ek = 0.15; }
    else if (EK.length >= 3 && ((topE >= 3 && topE >= topK * 3) || (topE >= 1 && !topK))) { pg.ek = 1.0; pg.ke = 0.15; }
    else if (EK.length >= 3 && (KE.length < 2 || q(EK, 0.5) + 0.2 < q(KE, 0.5))) { pg.ek = 1.0; pg.ke = 0.15; }
  }
  for (let i = 0; i < L.length; i++) {
    if (used.has(i)) continue;
    const g = { ...L[i] };
    let last = L[i];
    // 이 이름표에 영어·한글이 이미 있나 — 한 줄에 둘 다 있는 '시각로 optic tract' 도 짝이 다 찬 것 (11/16 국소해부학 698쪽: 그런 줄이 촘촘히 쌓이면 다 한 테이프로 묶였음)
    const sc = { en: hasEn(g.str), ko: isKo(g.str) };
    let lastG = false; // 방금 붙인 줄이 '못 읽은 영어 줄'인가
    for (;;) {
      if (bare(last.str)) break;
      let best = -1;
      for (let j = 0; j < L.length; j++) {
        if (used.has(j) || j === i) continue;
        const n = L[j];
        const lh = Math.min(last.lh || last.h, n.lh || n.h), Lh = Math.max(last.lh || last.h, n.lh || n.h);
        const gap = n.y - (last.y + last.h);
        const ov = Math.min(last.x + last.w, n.x + n.w) - Math.max(last.x, n.x);
        if (bare(n.str)) {
          // 줄이 바뀌어 혼자 남은 줄임말 'm.'·'n.'·'a.' ('piriformis / m.') 은 바로 윗 영어 줄의 끝 (12/01 2차: 맥 글자 인식 견줌) — 왼쪽 끝이 맞고 반 줄 안
          if (ABBR.test(n.str.trim()) && ov > 0 && enTail(last.str) && !ABBR_END.test(last.str.trim()) && gap >= -under(last, n) && gap <= Lh * 0.5 && Math.abs(n.x - last.x) < Lh * 1.5 && (best < 0 || L[j].y < L[best].y)) best = j;
          continue;
        }
        if (ov <= 0) continue; // 옆으로 안 겹치면 다른 이름표
        // 12/02 (처음 보는 슬라이드): 옆으로 살짝만 걸친 줄은, 바로 위에 제대로 겹치는 다른 줄이 있으면 그 줄의 것
        //  ('백색질 / White matter' 가 옆 이름표 '앞정중틈새 / Ventral / median fissure' 의 끝줄을 가져감 — 겹침이 좁은 쪽 너비의 15% 미만)
        if (ov < Math.min(last.w, n.w) * 0.15 && L.some((u, k) => k !== j && u !== last && !bare(u.str) && u.y < n.y && n.y - (u.y + u.h) >= -under(u, n) && n.y - (u.y + u.h) <= Math.max(u.lh || u.h, n.lh || n.h) && Math.min(u.x + u.w, n.x + n.w) - Math.max(u.x, n.x) > Math.min(u.w, n.w) * 0.5)) continue;
        // 같은 뜻의 영어·한글 이름이 위아래로 붙어 있으면 한 이름표 = 테이프 하나로 둘 다 가림 (11/13: 'Teres major' 아래 '큰원근')
        // 짝은 영어 하나 + 한글 하나까지 — 이미 그 글자(영어/한글) 줄이 있는 이름표에 또 오면 다음 쌍의 시작 (쌍이 줄줄이 쌓인 그림)
        const nc = core(n.str);
        const nKo = /^[(（\[]*[가-힣]/.test(nc), nEn = isEn(n.str);
        const pairEK = pairOn && nKo && sc.en && !sc.ko && !isKo(last.str), pairKE = pairOn && nEn && sc.ko && !sc.en && !hasEn(last.str); // 바로 윗줄이 깨진 글자 조각이어도 짝은 그대로 (12/01)
        const pair = pairEK || pairKE;
        // (12/15 AI2D) 두 줄이 저마다 같은 쪽으로 지시선을 가지면 다른 이름표 — 지시선 조각을 '-' 로 읽은 줄은 그것으로, 아니면 그림에서 찾음 (목록·이어짐 표시보다 먼저)
        if (!globalThis.__LBL_NOSTUB && !pair) { const sl = stubSide(last), sn = stubSide(n);
          // 오른쪽 '-' 는 줄 끝 낱말 나눔('infundi- / bulum of the right ventricle-')일 수 있어, 두 줄 모두 세 낱말 이하의 짧은 이름표일 때만 지시선 조각으로 봄
          const w3 = (t) => t.str.trim().split(/\s+/).length <= 3;
          if (sl === 'R' && sn === 'R' && !(w3(last) && w3(n))) { /* 낱말 나눔일 수 있음 */ } else
          if (sl || sn || (globalThis.__LBL_LEAD2 && ink)) { const a = sl || (ink ? hasLeader(last, ink, n, true) : ''), b = sn || (ink ? hasLeader(n, ink, last, true) : ''); if (a && a === b) continue; } }
        // 12/02 (처음 보는 슬라이드의 아주 작은 글자): 한→영 그림에서 한글 줄 바로 아래의, 믿음이 가장 낮고 키 작은 짧은 조각은 '못 읽은 영어 줄'
        //  ('허파꼭대기' 아래 '200지'(=Apex), '내림대동맥의 고랑' 아래 'arO0Ve 0'(=Groove for)) → 내용과 상관없이 그 이름표의 영어 자리로
        if (pairOn && pg.ke >= 1 && sc.ko && !sc.en && !hasEn(last.str) && n.conf != null && n.conf <= 0.3 && n.h < (last.lh || last.h) * 0.75 && n.str.trim().length <= 14
          && gap >= -under(last, n) && gap <= Math.max(last.lh || last.h, n.h) * 0.5) { if (best < 0 || L[j].y < L[best].y) best = j; garbledJ.add(j); continue; }
        // 12/02 (처음 보는 슬라이드): 이 그림의 흔한 차례와 반대인 짝은, 그 줄에게 제 차례의 짝이 따로 있으면 맺지 않음
        //  (한→영 그림에서 '6 weeks' 아래 '운동신경모세포' — 그 밑에 제 영어 'Motor neuroblast' 가 있음. 'Dorsal median septum' 아래 '중심관 / Central canal' 도 같음)
        if (pair && ((pairEK && pg.ke >= 1) || (pairKE && pg.ek >= 1))) {
          const wantEn = pairEK; // 한→영 그림: 이 한글 줄 아래에 영어 줄이 있나 / 영→한 그림: 이 영어 줄 아래에 한글 줄이 있나
          const own = L.some((m, k) => k !== j && m !== last && !used.has(k) && (wantEn ? isEn(m.str) && hasEn(m.str) && !isKo(m.str) : isKo(m.str) && !hasEn(m.str)) && m.y - (n.y + n.h) >= -under(n, m) && m.y - (n.y + n.h) <= Math.min(n.lh || n.h, m.lh || m.h) * 1.0 && Math.min(m.x + m.w, n.x + n.w) - Math.max(m.x, n.x) > Math.min(m.w, n.w) * 0.3);
          if (own) continue;
        }
        // 12/02: 이어지는 줄의 첫 글자를 글자 인식이 대문자·숫자로 잘못 읽은 것('sphenoidal / SInus', 'sphenoid / Done'(bone), 'inferior articular / Surtace', 'Occipital / 10be'(lobe))
        //  → 한 낱말짜리 짧은 줄이 윗줄 바로 아래(0.4줄 안)에 왼쪽 끝을 맞춰 붙어 있고, 이 그림의 영어 줄이 대개 소문자로 시작하면(대문자 책이면 숫자로 시작한 것만) 이어진 줄
        const nt0 = n.str.trim();
        const odd = !pair && nEn && hasEn(last.str) && /^\S{2,8}$/.test(nt0) && !/^[a-z]/.test(nt0) && (/^\d/.test(nt0) || lowBook) && !ABBR_END.test(tailCore(last.str).trim()) && gap <= lh * 0.4 && (Math.abs(n.x - last.x) < Lh * 0.7 || Math.abs(n.x + n.w / 2 - last.x - last.w / 2) < Lh);
        if (odd && gap >= -under(last, n) && Lh / lh <= 1.9) { if (best < 0 || L[j].y < L[best].y) best = j; continue; }
        // 12/02 처음 보는 자료(강의 슬라이드 51쪽 · 그랜트 스캔)를 그림으로 보고 고친 것 — 여러 책에 통하는 것만:
        // ① 큰 영어 본문 줄 바로 아래의 작은 한글 이름표는 짝이 아님 (한글 상자는 같은 크기 영어보다 높게 잡히는데 영어 줄이 1.5배 넘게 높으면 글자 크기가 다른 글: '- Rostral/caudal neuropores' 아래 '신경관')
        //   (영→한 책(스넬)은 영어 아래 한글을 원래 작게 찍으므로 그런 그림에서는 2.2배부터)
        if (pairEK && n.conf != null && (last.lh || last.h) > n.h * (pg.ek >= 1 ? 2.2 : 1.5)) continue;
        // ② 모두 대문자인 두 줄이 바짝 붙어 있으면 한 이름표 ('MEDIAN / EMINENCE') ③ 꾸미는 말 한 낱말뿐인 윗줄은 혼자 이름이 못 됨 ('Superior / mesenteric vein' — 줄 사이 1줄까지)
        { const lt0 = last.str.trim(), al = Math.abs(n.x - last.x) < Lh * 0.7 || Math.abs(n.x + n.w - last.x - last.w) < Lh * 0.7 || Math.abs(n.x + n.w / 2 - last.x - last.w / 2) < Lh;
          const capsJoin = !pair && !sc.ko && nEn && isEn(lt0) && allCaps(nt0) && allCaps(lt0) && gap <= lh * 0.4;
          //   (윗줄이 차례 말·꾸미는 말 한 낱말이고 아랫줄이 이름 낱말 하나면 대문자로 읽혀도 이어진 줄: '넷째뇌실 / Fourth / Ventricle')
          const ORD = /^(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)$/i;
          const modTop = /^[A-Za-z]+$/.test(lt0) && (MOD.test(lt0) || ORD.test(lt0));
          const loneMod = !pair && nEn && hasEn(lt0) && modTop && gap <= lh * 1.0 && ((/^[a-z]/.test(nt0) && !(/^[a-z]+$/.test(nt0) && MOD.test(nt0))) || (/^[A-Za-z]+$/.test(nt0) && HEAD.test(nt0.toLowerCase())));
          // (12/15 AI2D: 'Outer / Core', 'Radiative / Zone', 'Semilunar / Valves') 낱말마다 대문자로 쓰는 그림에서 가운데 맞춰 바짝 붙은 두 줄은 한 이름표
          //  — 그 그림의 여러 낱말 줄 대부분이 낱말마다 대문자일 때만. 왼쪽 끝이 맞는 목록('Foreleg / Midleg')은 가운데만 맞는 게 아니라 따로
          let tcJoin = false;
          if (!globalThis.__LBL_NOTC && !pair && !sc.ko && nEn && isEn(lt0) && /^[A-Z][a-z]/.test(nt0) && /^[A-Z][a-z]/.test(lt0) && !allCaps(nt0) && gap <= lh * 0.45 && lt0.split(/\s+/).length <= 3 && nt0.split(/\s+/).length <= 2) {
            if (L.__tc == null) { const ml = L.filter((u) => u.conf != null && /^[A-Za-z][A-Za-z()'’-]*(?:\s+[A-Za-z()'’-]+)+$/.test(String(u.str).trim())); const tc = ml.filter((u) => String(u.str).trim().split(/\s+/).filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 3).every((w) => /^[(]?[A-Z]/.test(w))); L.__tc = ml.length >= 3 && tc.length >= ml.length * 0.6; }
            const cx = Math.abs(n.x + n.w / 2 - last.x - last.w / 2) < lh * 0.6, lx = Math.abs(n.x - last.x) < lh * 0.4;
            // 위나 아래에 같은 세로줄로 바짝 쌓인 다른 줄이 있으면 목록 ('Cytoplasm / Golgi Apparatus / Flagellum / …')
            const stack = (cx || lx) && L.some((u, k) => { if (k === j || u === last || u === n || bare(u.str)) return false; const up = u.y + u.h <= last.y + lh * 0.3, d = up ? last.y - (u.y + u.h) : u.y - (n.y + n.h), m = up ? last : n;
              if (!up && u.y < n.y + n.h - lh * 0.3) return false; return d > -lh * 0.3 && d < lh * 1.2 && (Math.abs(u.x + u.w / 2 - m.x - m.w / 2) < lh * 0.8 || Math.abs(u.x - m.x) < lh * 0.5); });
            tcJoin = L.__tc && cx && !stack && n.conf != null && last.conf != null; }
          if ((capsJoin || loneMod || tcJoin) && al && gap >= -under(last, n) && Lh / lh <= 1.9) { if (best < 0 || L[j].y < L[best].y) best = j; continue; } }
        // 글자 크기가 다르면 다른 이름표 — 다만 한글 아래 영어 짝은 글자 인식이 영어 줄을 낮게 잡는 일이 있어 1.9배까지 (11/16: '어깨위신경 / suprascapular n.')
        // 소문자로 이어지는 영어 줄도 1.9배까지: 'valve'·'m.' 처럼 키 큰 글자가 없는 줄은 글자 인식 상자가 윗줄('right atrioventricular')의 0.6배쯤으로 낮게 잡힘
        //  (12/01 2차: '오른방실판막 right atrioventricular | valve', '손가락폄근 extensor | digitorum m.' 이 이 때문에 갈렸음)
        // (12/02: 믿음이 가장 낮은 조각은 상자 높이가 제멋대로 — '치아인대 / Dantaigtd(=denticulate, 높이 0.4배) / ligament' → 그런 줄이 낀 짝·이어짐은 3배까지)
        if (Lh / lh > ((n.conf != null && n.conf <= 0.3) || (last.conf != null && last.conf <= 0.3) ? (pair || (nEn && (hasEn(last.str) || lastG)) ? 3.5 : 1.5) : pair || (nEn && hasEn(last.str) && /^[a-z(（\[]/.test(nc)) || (/[의와과및]\s*$/.test(last.str) && isKo(last.str) && hasEn(last.str) && /^[a-z]/.test(nc.trim()) && isKo(n.str) && hasEn(n.str)) ? 1.9 : 1.5)) continue; // (12/03: '영어 한글' 두 줄 짝 이름표 — 윗줄 상자가 두 줄 높이로 잡힘)
        // (한글 + 영어 짝이 된 뒤라도, 바로 앞 영어 줄에서 소문자로 이어지는 영어 줄은 같은 이름의 나머지: '목신경고리 위뿌리 / superior root of / ansa cervicalis')
        const enMore = nEn && (enTail(last.str) || lastG) && !nKo && (/^[a-z(（\[]/.test(nc) || CONT.test(tailCore(last.str))); // '(' : 'ramus / (ventral rami)'
        const cont0 = CONT.test(tailCore(last.str));
        if (!pair && !enMore && ((nKo && sc.ko && sc.en) || (nEn && sc.en && sc.ko))) continue;
        if (!pair && nKo && isEn(last.str)) continue;
        if (!pair && !enMore && nEn && isKo(last.str) && sc.en) continue;
        // 아랫줄이 한글로 시작해 영어까지 가진 완전한 이름표('뇌하수체 pituitary body')면, 윗줄이 이어짐 표시로 끝날 때만 붙임
        if (!pair && nKo && hasEn(n.str) && sc.en && !cont0) continue;
        // 짝이 다 찬 이름표 아래, 영어로 시작하지만 한글이 섞인 줄('adductor magnus m. 볼기근거친면' — 옆 이름표 한글이 한 줄로 붙은 것)도 새 이름표
        if (!pair && !cont0 && sc.ko && sc.en && !nKo && isKo(n.str)) continue;
        // 12/01 2차 (맥 글자 인식 견줌에서 '합쳐짐'): 촘촘히 쌓인 목록이 한 테이프로 붙던 것
        //  ① 윗 영어 줄이 줄임말로 끝났으면(…teres m. / …n. / …a.) 이름이 끝난 것 → 아래 소문자 영어 줄은 새 이름표 ('pronator teres m. / flexor carpi radialis m. / flexor carpi ulnaris m.',
        //     '눈확위신경 supraorbital n. / levator palpebrae superioris m.'). 괄호·of 로 시작하는 줄은 덧붙임이라 그대로
        //  ② 두 낱말 넘는 두 줄의 끝 낱말이 같으면 나란한 이름표 ('general somatic efferent / general visceral efferent')
        if (!pair && !cont0 && nEn && hasEn(last.str)) {
          const ls0 = tailCore(last.str).trim(), ns0 = nc.trim();
          if (ABBR_END.test(ls0) && /^[a-z]/.test(ns0) && !/^(?:of|for|to|and|or|with|in|on|from|through|into|within|between|at|via|under|over|near|around|traversing|passing|entering|leaving|piercing|crossing)\b/.test(ns0)) continue; // 12/02: 'axillary n. / traversing quadrangular space', 'facial n. / through stylomastoid foramen' 은 이어진 줄
          const lw0 = (ls0.match(/[A-Za-z]{4,}$/) || [''])[0].toLowerCase(), nl0 = (ns0.match(/[A-Za-z]{4,}$/) || [''])[0].toLowerCase();
          const en0 = isKo(last.str) ? last.str.replace(/^[^A-Za-z]*/, '') : ls0, f0 = (en0.match(/^[A-Za-z]+/) || [''])[0].toLowerCase(), f1 = (ns0.match(/^[A-Za-z]+/) || [''])[0].toLowerCase();
          if (lw0 && lw0 === nl0 && f0 && f0 === f1 && /\s/.test(ns0) && /\s/.test(en0)) continue; // 첫 낱말·끝 낱말이 모두 같은 나란한 꼴만 ('…of superior / laryngeal n. and superior' 는 이어진 줄)
        }
        const cont = CONT.test(tailCore(last.str));
        // 12/01 사용자('여러 줄에 걸친 낱말이 가끔 안 묶임'). 국소해부학 774쪽 점검: 줄바꿈으로 이어진 이름표의 줄 사이는 0.28~0.5줄('greater / trochanter',
        // 'extensor digitorum / longus m.', 'posterior cord / of brachial plexus'), 따로인 이름표는 0.5줄 이상 — 예전 기준 0.25 로는 이어진 것 30여 개가 다 떨어졌음.
        //  영어: 아랫줄이 소문자로 시작 → 0.5 까지. 아랫줄이 of·for 같은 말로 시작하거나 윗줄이 꾸미는 말(anterior·deep·greater…)로 끝나면 0.7 까지.
        //        다만 아랫줄이 꾸미는 말로 새로 시작하거나('lateral surface / medial surface') 두 줄의 끝 낱말이 같으면 따로인 이름표 → 예전 기준
        //  한글: 윗줄이 꾸미는 꼴·조사로 끝나면('목을 가누는 / 어린이의 척주굽이', '식도폐쇄를 동반한 / …') 0.6 까지
        let wrap = 0;
        if (!pair && !cont && !list0(n, last, lh)) {
          const ls = tailCore(last.str).trim(), nsr = nc.trim();
          if (nEn && isEn(last.str) && hasEn(last.str) && /^[a-z(（\[]/.test(nsr)) {
            const lw = (ls.match(/[A-Za-z]+\.?$/) || [''])[0].toLowerCase(), nw = (nsr.match(/^[(（\[]?([A-Za-z]+)/) || [])[1] || '', nl = (nsr.match(/[A-Za-z]+\.?$/) || [''])[0].toLowerCase();
            // (12/02 그랜트 스캔: 'Obturator fascia / forming / pudendal canal' — 아랫줄이 '~ing'·전치사로 시작하면 윗줄 이름에 딸린 말)
            if (/^(?:of|for|to|and|or|with|in|on|from|et|through|into|within|between|at|via|under|over|near|around|forming|traversing|passing|entering|leaving|piercing|crossing|covering|containing|supplying|draining|joining|lining|surrounding|overlying|underlying)$/.test(nw) || MOD.test(lw)) wrap = T != null ? Math.max(0.7, T) : 0.7;
            // 12/01 맥·TB3000 PDF 1,514개 견줌: 윗줄이 이미 이름으로 끝났으면(…nerve·fossa·n.) 아랫줄은 다른 이름표 ('Mandibular fossa / process', 'deep fibular n. / extensor expansion')
            else if (!MOD.test(nw) && !(lw && lw === nl) && !HEAD.test(lw)) wrap = T != null ? T : 0.5;
          } else if (nKo && isKo(last.str) && !hasEn(last.str) && !hasEn(n.str) && KCONT.test(ls)) wrap = T != null ? Math.max(0.6, T) : 0.6;
        }
        // 12/02: 그림 위에 가운데 맞춰 두 줄로 쓴 이름표('Lentiform / nucleus') — 왼쪽 끝은 어긋나고 가운데가 맞으면 줄 사이 0.75 까지
        // (12/03 그란트 737쪽: 왼쪽 끝까지 맞은 굵은 'Lentiform / nucleus' 도 — 한 낱말 소문자 이음 줄이라 목록일 수 없음)
        if (wrap > 0 && wrap < 0.75 && Math.abs(n.x + n.w / 2 - last.x - last.w / 2) < lh * 0.8 && (Math.abs(n.x - last.x) > lh * 0.4 || (last.lh || last.h) > n.h * 1.15) && !/\s/.test(n.str.trim()) && !/\s/.test(last.str.trim())) wrap = 0.75; // (왼쪽 끝이 맞으면 윗줄이 굵고 클 때만 — 'Cephalization / notochord / neocortex' 같은 한 낱말 목록은 따로)
        // (12/06 처음 보는 학교 자료 105개): 그림 위에 큰 글씨로 가운데 맞춰 두 줄로 쓴 이름표는 줄 사이가 0.5~0.9줄 ('Middle cerebellar / peduncle' 0.53, 'Central tegm / tract' 0.59, 'Vestibular / organ' 0.76)
        //  → 이름표가 대문자로 시작하는 그림에서, 소문자 한 낱말뿐인 아랫줄이 가운데나 한쪽 끝이 맞고 위아래에 같은 세로줄로 쌓인 다른 줄이 없으면(목록이 아니면) 0.9줄까지 이어진 줄
        if (wrap > 0 && wrap < 0.9 && !lowBook && /^[a-z]+\.?$/.test(n.str.trim()) && (Math.abs(n.x + n.w / 2 - last.x - last.w / 2) < lh * 0.8 || Math.abs(n.x + n.w - last.x - last.w) < lh * 0.7 || Math.abs(n.x - last.x) < lh * 0.4) && Lh / lh <= 1.3
          && !L.some((u, k) => {
            if (k === j || u === last || bare(u.str) || (u.conf != null && u.conf <= 0.3)) return false; // 가장 못 믿는 조각(손글씨·무늬를 읽은 것)은 이웃으로 안 침
            const uh = u.lh || u.h; if (uh < lh * 0.75 || uh > Lh * 1.33) return false;
            const up = u.y + u.h <= last.y + lh * 0.3, m = up ? last : n, d = up ? last.y - (u.y + u.h) : u.y - (n.y + n.h);
            if (!up && u.y < n.y + n.h - lh * 0.3) return false;
            // 같은 간격으로, 같은 왼쪽 끝이나 같은 가운데에 쌓인 줄 = 목록
            return Math.abs(d - gap) < lh * 0.3 && (Math.abs(u.x - m.x) < lh * 0.7 || Math.abs(u.x + u.w / 2 - m.x - m.w / 2) < lh * 0.8);
          })) wrap = 0.9;
        // (12/15 AI2D: 두 줄 이름표 둘이 위아래로 붙어 'oceanic ridge at / divergent boundary / trench at / convergent boundary' 한 테이프)
        //  글자 인식 줄의 소문자 이어짐은 윗줄과 왼쪽·가운데·오른쪽 끝 가운데 하나가 맞을 때만 (그림 위 이름표는 줄을 맞춰 씀)
        if (wrap > 0 && !globalThis.__LBL_NOALIGN && n.conf != null && last.conf != null) { const tol = Math.max(lh, n.lh || n.h);
          if (!(Math.abs(n.x - last.x) < tol || Math.abs(n.x + n.w / 2 - last.x - last.w / 2) < tol || Math.abs(n.x + n.w - last.x - last.w) < tol)) wrap = 0; }
        // '- 낱말' 로 시작하는 목록 줄은 바로 위 줄과 같은 목록 (같은 세로줄 · 줄 사이 좁음): 'Oculomotor nerve (III) / - Trochlear nerve (IV) / - …'
        const list = list0(n, last, lh);
        // 한글 이름 아래 영어 이름이 두 줄로 넘어간 것('중간코선반 / middle nasal / concha')도 짝처럼 너그럽게 (11/16 국소해부학 705쪽)
        const wrapEn = enMore && sc.ko;
        // 글자 인식이 가운뎃줄을 통째로 놓친 이름표 (12/01 맥 견줌: '긴엄지벌림근 / (abductor pollicis — 못 읽음) / longus m.' → 한글 줄과 'longus m.' 이 따로):
        // 한글 줄 아래 한 줄쯤 비어 있고 그 아래가 소문자 영어 줄(이어지는 줄)이며 왼쪽 끝이 맞고, 그림에서 그 빈 자리에 글자 한 줄 크기의 잉크 띠가 있으면 건너 이어 줌
        let bridge = false;
        if (ink && pairOn && nEn && sc.ko && !sc.en && !hasEn(last.str) && /^[a-z]/.test(nc.trim()) && gap > lh * 0.7 && gap < Lh * 1.9 && Math.abs(n.x - last.x) < Lh * 1.2) {
          const x0 = Math.min(last.x, n.x), x1 = Math.max(last.x + last.w, n.x + n.w);
          const b = inkBand({ x: x0, w: x1 - x0, y: last.y + last.h, h: gap }, ink);
          bridge = !!b && b.h > lh * 0.45 && b.h < Lh * 1.5;
        }
        if (bridge) { if (best < 0 || L[j].y < L[best].y) best = j; continue; }
        // 사용자가 이 문서에서 테이프를 합치거나 나눠 고친 틈이 있으면 그것이 먼저 (짝·목록은 그대로): 합친 틈까지는 잇고, 나눈 틈부터는 안 이음
        let lim = (wrapEn ? Lh : lh) * (list ? 0.9 : wrapEn ? 0.7 : pair ? (pairKE ? pg.ke : pg.ek) : cont ? 0.6 : Math.max(0.25, wrap));
        const taught = !pair && !list && lJoin > 0 && gap <= lh * lJoin && !(nKo && isEn(last.str));
        if (taught) lim = Math.max(lim, lh * lJoin);
        if (!pair && !list && lSplit != null) lim = Math.min(lim, lh * lSplit);
        if (gap < -under(last, n) || gap > lim) continue;
        // (12/09 AI2D: 'nucleolus / chromatin / nuclear pore' · 'petiole / axial bud / stipule' 처럼 줄마다 제 지시선이 달린 촘촘한 이름표가 한 테이프로 묶임)
        if (ink && !globalThis.__LBL_NOLEAD && !pair && !list && !taught && !cont && !/\b(?:or|in|at|by)\s*$/i.test(tailCore(last.str)) && !/^[(（\[]/.test(nc.trim()) && !(/^[A-Za-z]+\.?$/.test(nc.trim()) && (HEAD.test(nc.trim()) || /^(?:girdle|column|oblongata|apparatus|reticulum|crystals?|grains?|cell|bud|wall|zone|tissue|layer|sheath|bulb)$/i.test(nc.trim()))) && !MOD.test((tailCore(last.str).trim().match(/[A-Za-z]+$/) || [''])[0]) && (() => { const a = hasLeader(last, ink, n, true); return a && a === hasLeader(n, ink, last, true); })()) continue; // 두 줄 모두 같은 쪽 가운데 높이에서 제 지시선이 나감. 괄호 줄('rough ER / (endoplasmic reticulum)')·이어짐 말로 끝난 줄은 그대로 // 'concha' 처럼 키 큰 글자 없는 줄은 상자가 낮아서 큰 쪽 줄 높이로
        const nt = n.str.trim();
        // (12/07) 대문자로 시작해도, 한 낱말이고 그 낱말이 같은 그림의 다른 여러 낱말 이름표의 끝 낱말이면(그 그림의 머리 낱말 — 'Interstitial Nucl' 이 있으니 'Vestibular / Nucl') 이음 줄로 봄
        const headW = !globalThis.__LBL_NOHEAD && /^[A-Za-z]{3,}\.?$/.test(nt) && L.some((u) => u !== n && u !== last && /\s/.test(String(u.str).trim()) && (String(u.str).trim().split(/\s+/).pop() || '').replace(/\.$/, '').toLowerCase() === nt.replace(/\.$/, '').toLowerCase());
        if (!cont && !pair && !list && !taught && !headW && /^[A-Za-z]/.test(nt) && !/^[a-z]/.test(nt)) continue; // 대문자로 시작 = 새 이름표
        if (best < 0 || L[j].y < L[best].y) best = j;
      }
      // 사이에 다른 줄이 끼어 있으면 건너뛰어 붙이지 않음 (12/01 맥 글자 인식 견줌: '깊은손가락굽힘근 / flexor digitorum / profundus m.' 에서
      // 가운뎃줄이 조건에 안 맞자 셋째 줄이 먼저 붙어 '깊은손가락굽힘근 profundus m.' + 'flexor digitorum' 으로 갈렸음)
      if (best >= 0) {
        const n = L[best], c0 = last.y + last.h / 2, c1 = n.y + n.h / 2;
        if (L.some((k, j) => j !== best && j !== i && !used.has(j) && k !== last && !bare(k.str) && /[A-Za-z]{3}|[가-힣]{2}/.test(k.str) && k.y + k.h / 2 > c0 && k.y + k.h / 2 < c1 && Math.min(last.x + last.w, k.x + k.w) - Math.max(last.x, k.x) > 0 && Math.min(n.x + n.w, k.x + k.w) - Math.max(n.x, k.x) > 0)) best = -1;
      }
      if (best < 0) break;
      const n = L[best]; used.add(best);
      const hy = /[-‐]\s*$/.test(g.str);
      const x0 = Math.min(g.x, n.x), y0 = Math.min(g.y, n.y), x1 = Math.max(g.x + g.w, n.x + n.w), y1 = Math.max(g.y + g.h, n.y + n.h);
      // 한글 낱말이 중간에 끊긴 것(대퇴/이두근)은 붙이고, '…의 / 힘줄' 처럼 조사로 끝나면 띄움
      const glue = hy ? '' : /[가-힣]$/.test(g.str) && /^[가-힣]/.test(n.str) && !/[의와과및]$/.test(g.str) && !KCONT.test(g.str) ? '' : ' ';
      const rows = (g.rows || [{ x: g.x, y: g.y, w: g.w, h: g.h, str: g.str }]).concat([{ x: n.x, y: n.y, w: n.w, h: n.h, str: n.str.trim() }]); // 줄마다 자리 — 테이프를 다시 나눌 수 있게
      Object.assign(g, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, str: (hy ? g.str.replace(/[-‐]\s*$/, '') : g.str) + glue + n.str.trim(), lines: (g.lines || 1) + 1, rows });
      last = n;
      lastG = garbledJ.has(best);
      if (hasEn(n.str) || lastG) sc.en = true;
      if (isKo(n.str)) sc.ko = true;
    }
    out.push(g);
  }
  return out;
}

/** 글자층이 그림과 어긋난 정도 찾기 (11/09): 스캔 OCR PDF 는 숨은 글자층이 그림보다 한 줄쯤 어긋나 있는 일이 있음
 *  (국소해부학 그림 9-28: 이름표 한글 줄이 보이고 테이프는 그 아래 영어 줄만 덮음). 쪽 전체가 같은 만큼 밀려 있으므로
 *  상자 r 을 그린 회색 그림(gray, gw×gh)에서 낱말 상자들을 다 같이 위아래로 옮겨 보며 어두운 점(글자)이 가장 많이 들어오는 자리를 찾음.
 *  지금 자리보다 확실히 나을 때만 그 차이(쪽 높이 비율)를 돌려줌, 아니면 0 */
export function inkShift(items, gray, gw, gh, r) {
  const out = { dy: 0, s0: 0, best: 0, n: 0 };
  if (!items.length || !gray || gw < 4 || gh < 4) return out;
  const I = new Uint32Array((gw + 1) * (gh + 1));
  for (let y = 0; y < gh; y++) {
    let row = 0;
    for (let x = 0; x < gw; x++) { row += gray[y * gw + x] < 150 ? 1 : 0; I[(y + 1) * (gw + 1) + x + 1] = I[y * (gw + 1) + x + 1] + row; }
  }
  const sum = (x0, y0, x1, y1) => {
    x0 = Math.max(0, Math.min(gw, Math.round(x0))); x1 = Math.max(0, Math.min(gw, Math.round(x1)));
    y0 = Math.max(0, Math.min(gh, Math.round(y0))); y1 = Math.max(0, Math.min(gh, Math.round(y1)));
    return x1 <= x0 || y1 <= y0 ? 0 : I[y1 * (gw + 1) + x1] - I[y0 * (gw + 1) + x1] - I[y1 * (gw + 1) + x0] + I[y0 * (gw + 1) + x0];
  };
  const sx = gw / (r.x1 - r.x0), sy = gh / (r.y1 - r.y0);
  const bx = items.filter((t) => t.w > 0 && t.h > 0 && /\S/.test(t.str || '')).map((t) => ({ x0: (t.x - r.x0) * sx, x1: (t.x + t.w - r.x0) * sx, y0: (t.y - r.y0) * sy, h: t.h * sy }))
    .filter((b) => b.h >= 2 && b.x1 - b.x0 >= 2);
  if (bx.length < 3) return out;
  const hs = bx.map((b) => b.h).sort((p, q) => p - q), lh = hs[hs.length >> 1];
  // 그림 밖으로 나가는 자리는 셈에서 빼야 공평 → 넓이도 그림 안 부분만
  const at = (dy, per = null) => {
    let ink = 0, ar = 0;
    for (const b of bx) {
      const y0 = Math.max(0, b.y0 + dy), y1 = Math.min(gh, b.y0 + dy + b.h);
      if (y1 <= y0) continue;
      const bw = Math.min(gw, b.x1) - Math.max(0, b.x0), A = bw * (y1 - y0), in_ = sum(b.x0, y0, b.x1, y1);
      // (12/06) 글자 줄은 바로 위·아래가 비어 있음 → 상자 위·아래 얇은 띠(줄 높이의 15%)의 어두운 정도를 뺌.
      //  어두운 그림(조직 사진·해부 사진) 위에서는 띠도 똑같이 어두워 점수가 0 → 글자층이 제자리인데 진한 그림 쪽으로 끌려가지 않음
      const m = Math.max(1, b.h * 0.15), u0 = Math.max(0, y0 - m), d1 = Math.min(gh, y1 + m);
      const up = y0 > u0 ? sum(b.x0, u0, b.x1, y0) / Math.max(1, bw * (y0 - u0)) : 0, dn = d1 > y1 ? sum(b.x0, y1, b.x1, d1) / Math.max(1, bw * (d1 - y1)) : 0;
      const v = Math.max(0, in_ - Math.max(up, dn) * A); ink += v; ar += A; if (per) per.push(A > 0 ? v / A : 0);
    }
    return ar > 0 ? ink / ar : 0;
  };
  const s0 = at(0);
  let best = s0, bd = 0;
  const step = Math.max(1, lh / 8), lim = lh * 2.5;
  // (12/06) 글자는 획 사이가 비어 어두운 점이 절반을 넘지 않음 — 그보다 꽉 찬 자리는 글자가 아니라 어두운 그림(조직 사진 등)이라 후보에서 뺌
  //  (조직 사진 위 흰 이름표 상자: 글자층이 제자리인데 바로 위 진한 조직 쪽으로 한 줄 '맞춰' 7개가 모두 글자를 못 덮던 것)
  const SOLID = 0.55;
  for (let dy = -lim; dy <= lim + 1e-6; dy += step) { const v = at(dy); if (v <= SOLID && v > best + 1e-9) { best = v; bd = dy; } }
  // 찾은 자리 둘레를 1픽셀씩 다듬기
  for (let dy = bd - step; dy <= bd + step; dy += 1) { const v = at(dy); if (v <= SOLID && v > best + 1e-9) { best = v; bd = dy; } }
  Object.assign(out, { s0: +s0.toFixed(3), best: +best.toFixed(3), n: bx.length, lines: +(bd / lh).toFixed(2) });
  // (12/06) 사진 위에서는 점수가 들쭉날쭉해 우연히 더 높은 자리가 나옴 → 낱말 하나하나로 따짐:
  //  이미 낱말 열에 일곱이 글자 위에 있으면 제자리로 봄. 열에 셋도 글자 위에 없으면 옮기고, 그 사이면 옮긴 자리에서 낱말 열에 일곱 넘게 나아져야 옮김
  const p0 = [], p1 = []; at(0, p0); at(bd, p1);
  const on0 = p0.filter((v) => v >= 0.04).length / Math.max(1, p0.length);
  let up = 0, cmp = 0; for (let k = 0; k < Math.min(p0.length, p1.length); k++) { cmp++; if (p1[k] > p0[k] + 0.01) up++; }
  Object.assign(out, { on0: +on0.toFixed(2), up: cmp ? +(up / cmp).toFixed(2) : 0 });
  if (Math.abs(bd) >= lh * 0.3 && best > s0 * 1.25 && best - s0 > 0.02 && (on0 < 0.3 || (on0 < 0.7 && cmp && up / cmp >= 0.7))) out.dy = bd / sy;
  return out;
}
/** 이름표 → 테이프 획 (쪽 크기 W×H pt). 글자를 딱 덮는 두께 (예전 1.45배는 옆 이름표 테이프를 가렸음) */
/**
 * (12/03) 글자 인식 첫 판에서 기울어진 줄들의 기울기(그림 px 기준, 아래로 +°)를 묶어 많은 순으로 최대 k개.
 * 기울어진 이름표는 그림을 그만큼 돌려 다시 읽으면 더 많이·더 정확히 읽힘 (대뇌 그림: 'Precentral gyrus' 는 56° 돌려야 읽힘)
 */
export function tiltAngles(lines, cw, ch, k = 2) {
  const A = [];
  for (const t of lines) {
    if (!Array.isArray(t.q) || t.q.length !== 8 || (t.conf != null && t.conf < 0.25)) continue;
    const a = Math.atan2((t.q[3] - t.q[1]) * ch, (t.q[2] - t.q[0]) * cw) * 180 / Math.PI;
    if (Math.abs(a) >= 10 && Math.abs(a) <= 100) A.push(a);
  }
  const C = [];
  for (const a of A.sort((x, y) => x - y)) { const c = C.find((c) => Math.abs(c.m - a) <= 8); if (c) { c.s += a; c.n++; c.m = c.s / c.n; } else C.push({ s: a, n: 1, m: a }); }
  return C.sort((x, y) => y.n - x.n).slice(0, k).map((c) => +c.m.toFixed(1));
}
/** 돌린 그림(가로세로 D·배율 s, 글자 기울기 th° 만큼 거꾸로 돌림)에서 읽은 줄 → 원래 그림(W×H px) 0..1 자리 */
export function rotBackLines(lines, th, W, H, D, s = 1) {
  const r = th * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), Ds = D * s;
  const back = (x, y) => { const cx = (x * Ds) / s - D / 2, cy = (y * Ds) / s - D / 2; return [(cx * cs - cy * sn + W / 2) / W, (cx * sn + cy * cs + H / 2) / H]; };
  const out = [];
  for (const t of lines) {
    if (!Array.isArray(t.q) || t.q.length !== 8) continue;
    const q = []; for (let k = 0; k < 8; k += 2) q.push(...back(t.q[k], t.q[k + 1]));
    const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
    const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
    if (x1 < 0 || y1 < 0 || x0 > 1 || y0 > 1) continue;
    out.push({ str: t.str, conf: t.conf, x: x0, y: y0, w: x1 - x0, h: y1 - y0, q, pass: th });
  }
  return out;
}
/** 돌려 읽은 줄 중 첫 판에 없던 기울어진 줄만 더함 (가운데가 이미 읽은 줄 안에 있으면 같은 줄) */
export function mergeOcrPasses(base, extra, cw, ch) {
  const out = base.slice();
  const inside = (t, p) => {
    const px = (t.x + t.w / 2) * cw, py = (t.y + t.h / 2) * ch;
    if (Array.isArray(p.q) && p.q.length === 8) {
      const Q = [0, 2, 4, 6].map((k) => [p.q[k] * cw, p.q[k + 1] * ch]);
      const ux = Q[1][0] - Q[0][0], uy = Q[1][1] - Q[0][1], L = Math.hypot(ux, uy) || 1, vx = Q[3][0] - Q[0][0], vy = Q[3][1] - Q[0][1], hh = Math.hypot(vx, vy) || 1;
      const dx = px - Q[0][0], dy = py - Q[0][1], a = (dx * ux + dy * uy) / L, b = (dx * vx + dy * vy) / hh;
      return a > -hh * 0.2 && a < L + hh * 0.2 && b > hh * 0.15 && b < hh * 0.85; // 가운데가 그 줄 높이 안쪽 (바로 위·아래 붙은 짝 줄은 다른 줄)
    }
    return px >= p.x * cw && px <= (p.x + p.w) * cw && py >= p.y * ch && py <= (p.y + p.h) * ch;
  };
  let n = 0;
  for (const t of extra) {
    if (t.conf != null && t.conf < 0.25) continue;
    const a = Math.atan2((t.q[3] - t.q[1]) * ch, (t.q[2] - t.q[0]) * cw) * 180 / Math.PI;
    if (Math.abs(a) < 10 || Math.abs(a) > 100) continue; // 가로 줄은 첫 판이 이미 읽음
    if (out.some((p) => inside(t, p) || inside(p, t))) continue;
    out.push(t); n++;
  }
  return { lines: out, added: n };
}
/**
 * 기울어진 이름표 줄들 (q: 네 꼭짓점 쪽 0..1, rot: 기울기°) → 이름표. 같은 기울기(6° 안)로 나란히 붙은 두 줄(한글·영어 짝)은 하나로 (pair 일 때).
 * 돌려주는 이름표: { str, q(합친 네 꼭짓점), rot, x,y,w,h(감싸는 가로 상자) }
 */
export function tiltLabels(items, W, H, pair = true) {
  const P = (p) => [p[0] * W, p[1] * H];
  const geo = (t) => {
    const [tl, tr, br, bl] = t.qpx || t.q.map(P);
    const ux = tr[0] - tl[0], uy = tr[1] - tl[1], L = Math.hypot(ux, uy) || 1, u = [ux / L, uy / L], v = [-u[1], u[0]];
    const hh = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]);
    const c = [(tl[0] + br[0]) / 2, (tl[1] + br[1]) / 2];
    return { t, u, v, c, len: L, hh, pts: [tl, tr, br, bl] };
  };
  // 같은 줄 조각 잇기 (글자층은 낱말마다 조각): 같은 기울기, 줄에서 안 벗어나고, 사이가 한 글자 높이 안
  let G = items.map(geo);
  const box = (grp) => {
    const u = grp[0].u, v = grp[0].v, o = grp[0].c;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const g of grp) for (const p of g.pts) { const dx = p[0] - o[0], dy = p[1] - o[1], s1 = dx * u[0] + dy * u[1], s2 = dx * v[0] + dy * v[1]; a0 = Math.min(a0, s1); a1 = Math.max(a1, s1); b0 = Math.min(b0, s2); b1 = Math.max(b1, s2); }
    const pt = (s1, s2) => [o[0] + u[0] * s1 + v[0] * s2, o[1] + u[1] * s1 + v[1] * s2];
    return [pt(a0, b0), pt(a1, b0), pt(a1, b1), pt(a0, b1)];
  };
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) {
      const a = G[i], b = G[j];
      if (Math.abs(a.t.rot - b.t.rot) > 4) continue;
      const d = [b.c[0] - a.c[0], b.c[1] - a.c[1]];
      const across = Math.abs(d[0] * a.v[0] + d[1] * a.v[1]), along = Math.abs(d[0] * a.u[0] + d[1] * a.u[1]);
      const hh = Math.max(a.hh, b.hh);
      if (across < hh * 0.35 && along - (a.len + b.len) / 2 < hh * 1.0) {
        const q = box([a, b]);
        const t = { ...a.t, str: (d[0] * a.u[0] + d[1] * a.u[1] >= 0 ? [a.t.str, b.t.str] : [b.t.str, a.t.str]).join(' '), conf: Math.min(a.t.conf ?? 1, b.t.conf ?? 1), qpx: q };
        const g = geo(t); G.splice(j, 1); G[i] = g; changed = true; break outer;
      }
    }
  }
  // 여러 줄 이름표 묶기 (한글 한 줄 + 영어 한두 줄이 흔함). 한글 줄마다 한 무리로 시작하고, 영어 줄은 바로 옆(위·아래 한 줄 거리)에 붙은 무리 중
  //  가장 가까운 한글 줄의 무리로 — 겹쳐 쌓인 두 이름표('중간관자이랑/Middle…' 바로 밑 '아래관자이랑/Inferior…')가 한 테이프로 섞이던 것 (12/03 사용자 화면)
  const ko = (g) => /[가-힣]/.test(g.t.str);
  const near = (a, b) => {
    const short = Math.min(a.len, b.len) < 5 * Math.max(a.hh, b.hh); // 짧은 낱말은 기울기가 흔들림
    if (Math.abs(a.t.rot - b.t.rot) > (short ? 14 : 9)) return false;
    const d = [b.c[0] - a.c[0], b.c[1] - a.c[1]];
    const across = Math.abs(d[0] * a.v[0] + d[1] * a.v[1]), along = Math.abs(d[0] * a.u[0] + d[1] * a.u[1]);
    return across < Math.max(a.hh, b.hh) * 1.9 && across > Math.min(a.hh, b.hh) * 0.5 && along < (a.len + b.len) / 2;
  };
  const dist = (a, b) => Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]);
  const groups = [], gi = new Map();
  if (pair) {
    G.forEach((g, i) => { if (ko(g)) { gi.set(i, groups.length); groups.push([g]); } });
    for (let grew = true; grew;) {
      grew = false;
      // 아직 무리 없는 영어 줄 중 어느 무리의 줄에 붙는 것: 가장 가까운 한글 줄의 무리로 (가까운 것부터)
      const cand = [];
      G.forEach((g, i) => {
        if (gi.has(i)) return;
        for (let k = 0; k < groups.length; k++) {
          const grp = groups[k];
          if (grp.length >= 4 || !grp.some((m) => near(m, g))) continue;
          // 한글 줄 아래에 붙은 영어 줄이 보통 (이 책들은 한글 위·영어 아래) → 아래쪽이면 가까운 순, 위쪽이면 뒤로
          const K = grp[0], off = (g.c[0] - K.c[0]) * K.v[0] + (g.c[1] - K.c[1]) * K.v[1];
          cand.push({ i, k, d: off > 0 ? off : 1e6 + dist(K, g) });
        }
      });
      cand.sort((x, y) => x.d - y.d);
      const best = new Map();
      for (const c of cand) if (!best.has(c.i)) best.set(c.i, c);
      const pick = [...best.values()].sort((x, y) => x.d - y.d)[0];
      if (pick) { groups[pick.k].push(G[pick.i]); gi.set(pick.i, pick.k); grew = true; }
    }
  }
  // 한글 줄이 없는 영어 줄끼리: 이웃이면 4줄까지
  G.forEach((g, i) => {
    if (gi.has(i)) return;
    const grp = [g]; gi.set(i, groups.length); groups.push(grp);
    if (!pair) return;
    for (let grew = true; grew && grp.length < 4;) {
      grew = false;
      for (let j = 0; j < G.length && grp.length < 4; j++) if (!gi.has(j) && grp.some((m) => near(m, G[j]))) { grp.push(G[j]); gi.set(j, gi.get(i)); grew = true; }
    }
  });
  const out = [];
  for (const grp0 of groups) {
    // 줄 차례: 첫 줄(방향 기준)은 한글 줄, 그 밖에는 위에서 아래로
    const grp = grp0.slice().sort((a, b) => (ko(b) - ko(a)) || 0);
    // 첫 줄 방향으로 모든 꼭짓점을 재서 감싸는 기울어진 상자
    const u = grp[0].u, v = grp[0].v, o = grp[0].c;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const g of grp) for (const p of g.pts) { const dx = p[0] - o[0], dy = p[1] - o[1], s1 = dx * u[0] + dy * u[1], s2 = dx * v[0] + dy * v[1]; a0 = Math.min(a0, s1); a1 = Math.max(a1, s1); b0 = Math.min(b0, s2); b1 = Math.max(b1, s2); }
    const pt = (s1, s2) => [(o[0] + u[0] * s1 + v[0] * s2) / W, (o[1] + u[1] * s1 + v[1] * s2) / H];
    const q = [pt(a0, b0), pt(a1, b0), pt(a1, b1), pt(a0, b1)];
    const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    out.push({ str: grp.map((g) => g.t.str).join(' / '), q, rot: grp[0].t.rot, lineH: Math.min(...grp.map((g) => g.hh)) / H, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), conf: Math.min(...grp.map((g) => g.t.conf ?? 1)) });
  }
  return out;
}
export function labelToTape(t, W, H, { color, pat } = {}) {
  const diag = Math.hypot(W, H);
  if (t.q && t.rot != null) {
    // 기울어진 테이프: 왼쪽 가운데 → 오른쪽 가운데 선, 두께 = 기울어진 상자 높이 + 한 줄의 약 40% (가로 테이프와 같은 덤)
    const [tl, tr, br, bl] = t.q.map((p) => [p[0] * W, p[1] * H]);
    const L = [(tl[0] + bl[0]) / 2, (tl[1] + bl[1]) / 2], R = [(tr[0] + br[0]) / 2, (tr[1] + br[1]) / 2];
    const hh = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]), lh = (t.lineH || t.h) * H;
    const len = Math.hypot(R[0] - L[0], R[1] - L[1]) || 1, ux = (R[0] - L[0]) / len, uy = (R[1] - L[1]) / len, pad = lh * 0.05;
    const thick = hh + Math.min(hh, lh) * 0.42;
    const c01 = (v) => +Math.max(0, Math.min(1, v)).toFixed(5);
    return { tool: 'tape', color: color || '#f2c14e', pat: pat || 'stripe', shape: 'line', rot: Math.round(t.rot), w: +(thick / diag).toFixed(5), pts: [[c01((L[0] - ux * pad) / W), c01((L[1] - uy * pad) / H), 0.5], [c01((R[0] + ux * pad) / W), c01((R[1] + uy * pad) / H), 0.5]], label: String(t.str || '').slice(0, 40), __th: (hh + Math.min(hh, lh) * 0.16) / diag };
  }
  const hpx = t.h * H, lhpx = (t.lh || t.h) * H;
  const pad = (lhpx * 0.05) / W; // 끝은 둥근 끝(두께의 반)이 더 덮어 줌
  const cy = t.y + t.h / 2 + (t.lh || t.h) * 0.07; // 글자 상자는 밑줄(기준선)에서 끝나서 아래 꼬리(g·y·①)가 삐져나옴 → 조금 아래로
  const thick = hpx + lhpx * 0.42; // 위아래로 한 줄 높이의 약 20% 씩 더 (겹치면 fitTapes 가 줄임)
  const tape = { tool: 'tape', color: color || '#f2c14e', pat: pat || 'stripe', shape: 'line', w: +(thick / diag).toFixed(5), pts: [[Math.max(0, t.x - pad), cy, 0.5], [Math.min(1, t.x + t.w + pad), cy, 0.5]], label: t.str.slice(0, 40), __th: (hpx + lhpx * 0.16) / diag };
  // 여러 줄을 묶은 이름표: 줄마다 자리를 테이프 상자 안 비율로 기억 [왼, 오른, 가운데 높이, 두께, 글] → 잘못 묶였으면 '나누기'로 줄마다 테이프 (lib/tapefix.mjs)
  if (Array.isArray(t.rows) && t.rows.length >= 2) {
    const X0 = tape.pts[0][0], X1 = tape.pts[1][0], TH = thick / H, top = cy - TH / 2, r4 = (v) => +Math.max(0, Math.min(1, v)).toFixed(4);
    tape.parts = t.rows.map((r) => { const rh = r.h + ((t.lh || r.h) * 0.42); return [r4((r.x - pad - X0) / (X1 - X0)), r4((r.x + r.w + pad - X0) / (X1 - X0)), r4((r.y + r.h / 2 + (t.lh || r.h) * 0.07 - top) / TH), +Math.min(1, rh / TH).toFixed(4), String(r.str || '').slice(0, 40)]; });
  }
  return tape;
}
/** 새 테이프끼리 겹치면 두께를 줄여 서로 가리지 않게 + 작은 테이프를 위에 */
export function fitTapes(tapes, W, H) {
  const diag = Math.hypot(W, H);
  const box = (s) => { const hw = (s.w * diag) / 2; return { x0: s.pts[0][0] * W, x1: s.pts[1][0] * W, y0: s.pts[0][1] * H - hw, y1: s.pts[0][1] * H + hw, cy: s.pts[0][1] * H }; };
  for (let i = 0; i < tapes.length; i++) for (let j = i + 1; j < tapes.length; j++) {
    if (tapes[i].rot != null || tapes[j].rot != null) continue; // 기울어진 테이프는 두께를 줄이지 않음 (가로 상자로 겹침을 잴 수 없음)
    const a = box(tapes[i]), b = box(tapes[j]);
    if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) <= 0) continue; // 옆으로 안 겹침
    if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) <= 0) continue; // 위아래 안 겹침
    // 두 테이프 사이 경계를 가운데로: 위 테이프 아래끝·아래 테이프 위끝을 거기서 멈춤 (가운데 점은 그대로 두고 두께만)
    const [up, dn, su, sd] = a.cy <= b.cy ? [a, b, tapes[i], tapes[j]] : [b, a, tapes[j], tapes[i]];
    if (dn.cy - up.cy < Math.min(up.y1 - up.y0, dn.y1 - dn.y0) * 0.3) continue; // 같은 줄 옆 이름표: 끝끼리 조금 겹치는 건 괜찮음
    const mid = (up.y1 + dn.y0) / 2;
    const hu = Math.max(0.5, mid - up.cy), hd = Math.max(0.5, dn.cy - mid);
    // 글자는 꼭 덮음 (__th: 글자 높이 + 조금) — 그보다 가늘게는 안 줄임
    su.w = +Math.max(su.__th || 0, Math.min(su.w, (2 * hu) / diag)).toFixed(5);
    sd.w = +Math.max(sd.__th || 0, Math.min(sd.w, (2 * hd) / diag)).toFixed(5);
  }
  for (const t of tapes) delete t.__th;
  const area = (s) => Math.abs(s.pts[1][0] - s.pts[0][0]) * W * s.w;
  return tapes.slice().sort((p, q) => area(q) - area(p)); // 큰 것 먼저 → 작은 것이 위에
}


/** 글자 인식 결과에서 그림 선·무늬를 글자로 잘못 읽은 것 빼기 (어느 과목 그림이든 같은 기준)
 *  - 글자·숫자가 하나도 없는 것 ('|', '—', '•', '↓')
 *  - 한 글자짜리인데 자신 없음, 또는 가로세로가 글자 같지 않음 (세로로 길쭉한 선 조각)
 *  - 두세 글자인데 아주 자신 없음
 *  conf 가 없으면(맥 Vision 옛 결과) 글자 모양만 봄 */
/** 글자 인식이 덧붙인 잡티 떼기 (12/02 그림을 보며 견줌): 지시선 끝 점을 읽은 앞머리 '•'·'~', 영어 낱말 끝에 붙은 엉뚱한 한글 한 자('gyrus옓', 'ramus옓') */
const KEND = '은는이가을를의에도로과와형성군층막판근뼈핵엽관샘절체';
export function tidyOcr(str) {
  let s = String(str || '').replace(/^\s*[•·∙◦▪■~»›]+\s*/, '');
  s = s.replace(/^[-‐–—_]+(?=[가-힣]{2})/, '');
  if (/^0f$/i.test(s.trim())) s = 'of'; // 'Head / 0f / caudate' // 지시선 끝을 읽은 '-체판'·'-나비굴' (띄어 쓴 '- 항목' 은 목록 표시라 둠)
  s = s.replace(/([A-Za-z]{3,}[.)]?)([가-힣])$/, (m, a, k) => (KEND.includes(k) ? m : a));
  return s;
}
export function cleanOcr(items, aspect = 1) {
  // (12/07 밤 점검: 그란트·스넬 12-08 'Parietooccipital / sulcus' 의 아랫줄을 'SuICuS' 로 읽어 '대문자로 시작 = 새 이름표'에 걸려 두 테이프로 갈림)
  //  한 낱말이고 믿음이 낮으며(0.5 밑) 소문자 뒤에 대문자가 끼어 있으면(SuICuS — 글씨가 작아 대소문자를 못 가린 것) 소문자 낱말로 봄. 같은 낱말이 다른 조각에 소문자로 있을 때만.
  const lowWords = new Set(); for (const t of items) for (const w of String(t.str || '').split(/[^A-Za-z]+/)) if (/^[a-z]{4,}$/.test(w)) lowWords.add(w);
  const fixCase = (t) => { const s = String(t.str || '').trim(); if (globalThis.__LBL_NOCASE || (t.conf != null && t.conf > 0.5) || !/^[A-Za-z]{4,}$/.test(s) || !/[a-z][A-Z]/.test(s)) return t; const lw = s.toLowerCase(), alt = lw.replace(/i/g, 'l'); const hit = lowWords.has(lw) ? lw : lowWords.has(alt) ? alt : null; return hit ? { ...t, str: hit, wb: null } : t; };
  return items.map(fixCase).map((t) => { const s = tidyOcr(t.str); return s === t.str ? t : { ...t, str: s, wb: null }; }).filter((t) => {
    const s = (t.str || '').trim();
    if (!/[\p{L}\p{N}①-⑳㉠-㉭ⓐ-ⓩ]/u.test(s)) return false;
    const c = t.conf == null ? 1 : t.conf;
    const core = s.replace(/[^\p{L}\p{N}①-⑳㉠-㉭ⓐ-ⓩ]/gu, '');
    const wh = (t.w / Math.max(1e-9, t.h)) / aspect; // 너비/높이 (같은 단위)
    // 12/02: 한 글자 한글 이름표('벽' 아래 'Walls')는 바로 아래에 영어 줄이 있으면 믿음이 낮아도 둠
    const koOne = core.length === 1 && /[가-힣]/.test(core) && c >= 0.25 && items.some((k) => k !== t && /^[A-Za-z][A-Za-z ]{2,}$/.test(String(k.str || '').trim()) && k.y - (t.y + t.h) > -t.h * 0.5 && k.y - (t.y + t.h) < t.h * 0.8 && Math.min(k.x + k.w, t.x + t.w) - Math.max(k.x, t.x) > 0 && Math.abs(k.x + k.w / 2 - t.x - t.w / 2) < Math.max(k.w, t.w) * 0.6);
    if (core.length === 1 && !koOne && (c < 0.6 || wh > 3 || wh < 0.25)) return false;
    // 12/02 (처음 보는 자료): 그림 칸 표시 'A'·'B'·'(C)' 같은 로마자 한 글자는 이름표가 아님 — 가릴 것이 없는 테이프만 늘어남 (글자 인식 결과만; 숫자는 번호 이름표일 수 있어 둠)
    if (t.conf != null && /^[A-Za-z]$/.test(core)) return false;
    // (12/09 AI2D 과학 도해 300장): 그림 아래 저작권·출처 줄('©1999 Addison Wesley Longman, Inc.')은 이름표가 아님
    if (!globalThis.__LBL_NOCRED && /©|\(c\)\s*\d{4}|copyright|all rights reserved/i.test(s)) return false;
    // (12/15 처음 보는 AI2D) 출처·누리집 줄('Source: Biology, 2004.', 'www.infovisual.info', '2001 Sinauer Associates, Inc.', 'https://en.wikipedia.org/…')도 이름표가 아님
    if (!globalThis.__LBL_NOCRED && (/^\s*(?:source|credit|courtesy|image|photo|adapted from)s?\s*:/i.test(s) || /\bwww\.|https?:\/\/|\b[\w-]{2,}\.(?:com|org|net|edu|info|gov)\b/i.test(s) || (/\b(?:19|20)\d{2}\b/.test(s) && /\b(?:inc|ltd|press|associates|britannica|pearson|mcgraw|wiley|sinauer|cummings|addison|longman|elsevier|springer)\b/i.test(s)))) return false;
    // (12/09) 작은 동그라미·타원 그림(세포 속 알갱이)을 'o'·'0' 한 글자로 읽은 것 (글자 인식 결과만)
    if (!globalThis.__LBL_NOCRED && t.conf != null && /^[oO0○◯〇]$/.test(core)) return false;
    // 12/02: 가장 낮은 믿음 단계(0.3)도 받게 되면서 짧은 한글 이름표('볏돌기')가 여기서 빠졌음 → 한글 2자 이상만으로 된 것은 둠
    // (12/06) 'N 6'·'C7' 같은 '글자+숫자' 짧은 이름표: 같은 그림에 같은 꼴(같은 글자 + 다른 숫자)을 제대로 읽은 것('N 3'·'N 8')이 있으면 믿음이 낮아도 둠
    const code = (/^([A-Z]{1,2}) ?\d{1,2}$/.exec(s) || [])[1];
    const codeKin = !!code && c >= 0.25 && items.some((k) => k !== t && (k.conf == null || k.conf >= 0.45) && new RegExp('^' + code + ' ?\\d{1,2}$').test(String(k.str || '').trim()));
    if (core.length <= 3 && c < 0.45 && !koOne && !codeKin && !(c >= 0.25 && /^(?:[가-힣]{2,3}|of|and|the)$/.test(core))) return false;
    // 그림 무늬를 글자로 읽은 것 (11/16 국소해부학 그림 8-90: 벌집뼈 체판 구멍 □□□□ → 'ㅁㅁㅁㅁ'·'0000'·'口口口')
    //  네모·동그라미 꼴 글자만 · 같은 글자 3번 이상 되풀이(로마 숫자 III 는 이름표) · 낱자모만
    if (core.length >= 2 && /^[口日田回目囗□■▢▣◻◼ㅁㅇㅂㅍ0oOQD〇○◯]+$/u.test(core)) return false;
    if (/^(.)\1{2,}$/u.test(core) && !/^[IVX]+$/.test(core)) return false;
    if (core.length >= 2 && /^[ㄱ-ㅎㅏ-ㅣ]+$/.test(core)) return false;
    return true;
  });
}

/**
 * 영어·한글이 짝으로 붙은 그림인데 한쪽 줄을 글자 인식이 못 읽어 영어(또는 한글)만 있는 이름표 (11/14: 'Olfactory tract' 아래 '후각로', 'Olive' 아래 '올리브' 가 안 가려짐).
 * 그 그림의 이름표 대부분이 영어+한글 짝일 때만, 혼자인 이름표 바로 아래(한글만 있으면 위)에 글자 한 줄 크기의 잉크 띠가 그림에 있으면 그 띠까지 이름표를 넓힘.
 * labels: mergeLabels 결과(쪽 비율), others: 인식된 모든 글자 조각(그 띠가 다른 이름표면 안 넓힘), gray: 상자 R 을 그린 회색 그림(gw×gh)
 * 넓힌 이름표에는 inkPair: true. 돌려주는 값은 넓힌 개수.
 */
export function extendPairsByInk(labels, others, gray, gw, gh, R, dbg) {
  const why = (l, m) => { if (dbg) dbg(l.str + ' — ' + m); };
  if (!labels || labels.length < 3 || !gray || gw < 8 || gh < 8) return 0;
  const both = (t) => /[가-힣]/.test(t) && /[A-Za-z]{2}/.test(t);
  const nPair = labels.filter((l) => both(l.str)).length;
  if (nPair < 2 || nPair < labels.length * 0.4) return 0;
  // 짝이 한 줄에 나란히('시각로 optic tract')인 그림이면 위아래로 넓힐 까닭이 없음 — 넓히면 옆 줄 이름표까지 덮음 (11/16 국소해부학 698쪽)
  if (labels.filter((l) => both(l.str) && (l.lines || 1) >= 2).length < nPair * 0.5) return 0;
  const sx = gw / (R.x1 - R.x0), sy = gh / (R.y1 - R.y0);
  // 이 그림의 짝 차례: 짝이 다 찬 이름표가 한글로 시작하는 쪽이 많으면 한→영
  const koFirst = labels.filter((l) => both(l.str) && /^[^A-Za-z]*[가-힣]/.test(l.str)).length > nPair * 0.6;
  let n = 0;
  for (const l of labels) {
    if (both(l.str) || (l.lines || 1) > 2) continue;
    const ko = /[가-힣]/.test(l.str), en = /[A-Za-z]{2}/.test(l.str);
    if (ko === en) continue;
    const dir = (en ? 1 : -1) * (koFirst ? -1 : 1); // 영→한 그림: 영어만 → 아래에서 한글 줄, 한글만 → 위에서 영어 줄. 한→영 그림(12/02: 전엔 이쪽을 안 봐서 한글 아래의 못 읽은 영어 줄을 못 덮었음)은 반대
    const lh = (l.lh || l.h / (l.lines || 1)) * sy;
    if (lh < 5) { why(l, 'lh ' + lh); continue; }
    // 줄 찾기는 이름표 너비 안에서만 (옆의 사진·지시선이 끼지 않게)
    const X0 = Math.max(0, Math.round((l.x - R.x0) * sx)), X1 = Math.min(gw, Math.round((l.x + l.w - R.x0) * sx));
    const top = Math.round((l.y - R.y0) * sy), bot = Math.round((l.y + l.h - R.y0) * sy);
    if (X1 - X0 < 4 || top < 0 || bot > gh) continue;
    // 바탕 밝기: 이름표 줄 띠의 밝은 쪽 (사진 위의 흰 글자 같은 어두운 바탕은 안 다룸)
    const samp = [];
    for (let y = Math.max(0, top); y < Math.min(gh, bot); y += 2) for (let x = X0; x < X1; x += 3) samp.push(gray[y * gw + x]);
    samp.sort((a, b) => a - b);
    const bg = samp[Math.floor(samp.length * 0.8)] || 0;
    if (bg < 150) { why(l, 'bg ' + bg); continue; }
    const dark = (x, y) => gray[y * gw + x] < bg - 45;
    const rowInk = (y) => { let c = 0; for (let x = X0; x < X1; x++) if (dark(x, y)) c++; return c; };
    // 이름표 끝에서 바깥쪽으로: 빈 줄(틈) → 잉크 띠 → 빈 줄
    let y = dir > 0 ? bot : top - 1, gap = 0;
    const inb = (v) => v >= 0 && v < gh;
    while (inb(y) && rowInk(y) >= 2 && gap < lh * 0.35) { y += dir; gap++; } // 이름표 글자의 끝자락(상자가 조금 작게 잡힌 경우) 지나감
    // (12/02 처음 보는 슬라이드: 한글 아래의 아주 작은 영어 줄 — 한글 상자는 높게 잡혀 영어 띠가 그 0.2~0.4배뿐이고, 그 앞에 지시선 같은 얇은 띠(1~3px)가 먼저 걸리기도 함
    //   → 한→영 그림의 한글 이름표는 띠 높이 0.2배(4px 이상)부터, 너무 얇은 띠는 한 번 건너뛰고 다음 띠를 봄)
    const minRun = koFirst && ko ? Math.max(4, lh * 0.2) : lh * 0.5;
    const maxRun = koFirst && ko ? 2.8 : 1.8; // 한글 아래 작은 영어가 두세 줄('Diaphragmatic / surface (forms / base of lung)')
    const maxBlank = koFirst && en ? 0.9 : 0.7; // 한→영 그림의 영어만 있는 이름표: 위의 한글 줄까지는 틈이 조금 더 큼 (영어 상자가 바짝 잡혀서)
    let blank = 0, b0 = 0, run = 0, tries = 0, okBand = false;
    for (;;) {
      while (inb(y) && rowInk(y) < 2 && blank <= lh * maxBlank) { y += dir; blank++; }
      if (!inb(y) || blank > lh * maxBlank) break;
      b0 = y; run = 0;
      while (inb(y) && run <= lh * maxRun) { if (rowInk(y) < 2) { let z = 0; while (inb(y + dir * z) && z < lh * 0.18 && rowInk(y + dir * z) < 2) z++; if (z >= lh * 0.18 || !inb(y + dir * z)) break; } y += dir; run++; }
      if (run >= minRun && run <= lh * maxRun) { okBand = true; break; }
      if (run < minRun && run <= Math.max(3, lh * 0.35) && koFirst && tries++ < 1) { blank = 0; continue; } // 얇은 띠(지시선) 하나는 건너뜀 — 건너뛴 뒤의 빈 틈은 다시 셈
      break;
    }
    if (!okBand) { why(l, (blank > lh * maxBlank || !inb(y) ? 'no band, blank ' + blank : 'run ' + run) + ' lh ' + lh.toFixed(1)); continue; } // 지시선(얇음)·그림(두꺼움) 아님
    const by0 = dir > 0 ? b0 : y + 1, by1 = dir > 0 ? y : b0 + 1;
    // 띠 안 잉크의 가로 범위·짙기
    let ix0 = -1, ix1 = -1, cnt = 0;
    const colInk = (x) => { let c = 0; for (let yy = by0; yy < by1; yy++) if (dark(x, yy)) c++; return c; };
    for (let x = X0; x < X1; x++) { const c = colInk(x); if (c) { if (ix0 < 0) ix0 = x; ix1 = x; cnt += c; } }
    if (ix0 >= 0) {
      // 이름표보다 옆으로 더 나간 글자: 빈 틈(글자 높이의 0.6)이 나올 때까지 따라감, 최대 글자 높이 4배
      for (const d of [-1, 1]) {
        let x = d < 0 ? ix0 - 1 : ix1 + 1, gapx = 0, steps = 0;
        while (x >= 0 && x < gw && gapx < lh * 0.6 && steps < lh * 4) { const c = colInk(x); if (c) { gapx = 0; cnt += c; if (d < 0) ix0 = x; else ix1 = x; } else gapx++; x += d; steps++; }
        if (steps >= lh * 4) { ix0 = -1; break; } // 끝없이 이어짐 = 본문 줄·긴 선
      }
    }
    if (ix0 < 0 || ix1 - ix0 < lh * 0.8) { why(l, 'narrow'); continue; }
    const dens = cnt / ((ix1 - ix0 + 1) * (by1 - by0));
    if (dens < 0.05 || dens > 0.6) { why(l, 'dens ' + dens.toFixed(2)); continue; }
    // 그 띠가 이미 인식된 다른 글자면(다른 이름표) 건드리지 않음
    const px0 = R.x0 + ix0 / sx, px1 = R.x0 + (ix1 + 1) / sx, py0 = R.y0 + by0 / sy, py1 = R.y0 + by1 / sy;
    if ((others || []).some((o) => { const cx = o.x + o.w / 2, cy = o.y + o.h / 2; return cy > py0 && cy < py1 && cx > px0 - 0.005 && cx < px1 + 0.005 && !(cy > l.y && cy < l.y + l.h); })) { why(l, 'other item'); continue; }
    const nx0 = Math.min(l.x, px0), nx1 = Math.max(l.x + l.w, px1), ny0 = Math.min(l.y, py0), ny1 = Math.max(l.y + l.h, py1);
    Object.assign(l, { x: nx0, y: ny0, w: nx1 - nx0, h: ny1 - ny0, lines: (l.lines || 1) + 1, inkPair: true });
    n++;
  }
  // 12/02 저녁 (아주 작은 글씨 슬라이드): 한→영 그림에서 한글+영어가 다 있는 이름표 바로 아래에 못 읽은 끝줄이 더 있으면('심장자국 / Cardiac / impression' 의 셋째 줄)
  //  그 줄까지 덮음 — 끝줄 높이의 0.45배 안에 바짝 붙어 있고(다음 이름표는 더 떨어져 있음), 글자 띠 꼴이며, 이미 읽힌 다른 조각이 아닐 때만. 두 줄까지
  if (koFirst) for (const l of labels) {
    if (!(both(l.str) || l.inkPair) || (l.lines || 1) > 4) continue; // (그림으로 영어 줄을 찾아 덮은 한글 이름표도)
    const rows = l.rows || [], lastRow = rows[rows.length - 1];
    const eh = (l.inkPair ? (l.h / (l.lines || 2)) * 0.7 : lastRow ? lastRow.h : l.h / (l.lines || 2)) * sy; // 끝줄(영어) 높이 px
    if (eh < 6) continue;
    for (let rep = 0; rep < 2; rep++) {
      const X0 = Math.max(0, Math.round((l.x - R.x0) * sx)), X1 = Math.min(gw, Math.round((l.x + l.w - R.x0) * sx));
      const top = Math.round((l.y - R.y0) * sy), bot = Math.round((l.y + l.h - R.y0) * sy);
      if (X1 - X0 < 4 || top < 0 || bot >= gh) break;
      const samp = [];
      for (let y = Math.max(0, top); y < Math.min(gh, bot); y += 2) for (let x = X0; x < X1; x += 3) samp.push(gray[y * gw + x]);
      samp.sort((a, b) => a - b);
      const bg = samp[Math.floor(samp.length * 0.8)] || 0;
      if (bg < 150) break;
      const dark = (x, y) => gray[y * gw + x] < bg - 45;
      const rowInk = (y) => { let c = 0; for (let x = X0; x < X1; x++) if (dark(x, y)) c++; return c; };
      let y = bot, skip = 0;
      while (y < gh && rowInk(y) >= 2 && skip < eh * 0.35) { y++; skip++; } // 끝줄 글자의 아래 자락
      let blank = 0;
      while (y < gh && rowInk(y) < 2 && blank <= eh * 0.45) { y++; blank++; }
      if (y >= gh || blank > eh * 0.45 || (blank < 1 && skip >= eh * 0.35)) break;
      const b0 = y; let run = 0;
      while (y < gh && run <= eh * 1.4) { if (rowInk(y) < 2) break; y++; run++; }
      if (run < Math.max(4, eh * 0.45) || run > eh * 1.4) break;
      let ix0 = -1, ix1 = -1, cnt = 0;
      for (let x = X0; x < X1; x++) { let c = 0; for (let yy = b0; yy < y; yy++) if (dark(x, yy)) c++; if (c) { if (ix0 < 0) ix0 = x; ix1 = x; cnt += c; } }
      if (ix0 < 0 || ix1 - ix0 < eh * 1.5) break; // 글자 띠는 옆으로 어느 정도 길어야 (점·지시선 끝 아님)
      const dens = cnt / ((ix1 - ix0 + 1) * (y - b0));
      if (dens < 0.08 || dens > 0.6) break;
      const py0 = R.y0 + b0 / sy, py1 = R.y0 + y / sy, px0 = R.x0 + ix0 / sx, px1 = R.x0 + (ix1 + 1) / sx;
      if ((others || []).some((o) => { const cx = o.x + o.w / 2, cy = o.y + o.h / 2; return cy > py0 && cy < py1 && cx > px0 - 0.005 && cx < px1 + 0.005; })) break;
      if (labels.some((o) => o !== l && o.y < py1 && o.y + o.h > py0 && o.x < px1 && o.x + o.w > px0)) break; // 다른 이름표 자리
      why(l, 'tail line +' + (rep + 1));
      l.h = py1 - l.y; l.lines = (l.lines || 1) + 1; l.inkTail = true; n++;
    }
  }
  return n;
}
