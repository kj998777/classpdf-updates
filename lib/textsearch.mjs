// 글자 검색 (화면과 무관한 부분): 쪽의 글자 칸에서 띄어쓰기·대소문자 무시하고 찾기
export const norm = (s) => String(s || '').normalize('NFC').toLowerCase();
// 보통 글자(ASCII 33~126)는 정규식 없이 바로 — 글자마다 정규식을 돌리던 것이 찾기 시간의 1/4 (11/25)
const isSpace = (c) => { const n = c.charCodeAt(0); return n > 32 && n < 127 ? false : /\s/.test(c); };

/** 한 쪽의 글자 칸들 → 띄어쓰기 뺀 글자줄 + 글자마다 (칸, 칸 안 위치) */
export function indexItems(items) {
  let s = '';
  const at = [];
  items.forEach((it, k) => {
    const str = norm(it.str);
    for (let c = 0; c < str.length; c++) {
      if (isSpace(str[c])) continue;
      s += str[c];
      at.push([k, c, str.length]);
    }
  });
  return { s, at };
}

/** 글자 폭 어림 누적값: out[i] = 앞 i 글자의 폭 합 (한글·한자 1 · 대문자 0.68 · 소문자·숫자 0.55 · 띄어쓰기·문장부호 0.32) */
export function charWidths(str) {
  const out = [0];
  for (const ch of str) {
    const c = ch.codePointAt(0);
    const wd = c >= 0x1100 && (c <= 0x11ff || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60)) ? 1
      : /\s/.test(ch) ? 0.32 : /[A-Z]/.test(ch) ? 0.68 : /[a-z0-9]/.test(ch) ? 0.55 : /[①-⑳㉠-㉻]/.test(ch) ? 1 : 0.4;
    for (let u = 0; u < ch.length; u++) out.push(out[out.length - 1] + (u ? 0 : wd)); // 서로게이트 쌍은 한 글자
  }
  return out;
}

/** 칸 안 글자 경계 c 의 가로 자리(칸 폭 비율). 기기 글자 인식이 준 낱말 자리(wb)가 있으면 그 낱말 안에서만 어림 */
export function xAt(it, c, cw, tot) {
  if (Array.isArray(it.wb) && it.wb.length) {
    for (const [a, b, x0, x1] of it.wb) {
      if (c < a) return x0; // 낱말 사이(띄어쓰기·괄호) → 다음 낱말 앞
      if (c <= b) return x0 + (x1 - x0) * ((cw[c] - cw[a]) / ((cw[b] - cw[a]) || 1));
    }
    return it.wb[it.wb.length - 1][3];
  }
  return cw[c] / tot;
}

/** 한 쪽에서 q(띄어쓰기 뺀 것) 찾기 → [{rects:[{x,y,w,h}]}] */
export function findInItems(items, q) {
  const { s, at } = indexItems(items);
  const out = [];
  if (!q) return out;
  let from = 0;
  for (;;) {
    const j = s.indexOf(q, from);
    if (j < 0) break;
    from = j + q.length;
    // 칸별로 묶어 상자 (같은 줄이면 합침)
    const parts = new Map();
    for (let m = j; m < j + q.length; m++) {
      const [k, c, len] = at[m];
      const p = parts.get(k) || { k, c0: c, c1: c, len };
      p.c0 = Math.min(p.c0, c); p.c1 = Math.max(p.c1, c);
      parts.set(k, p);
    }
    const rects = [];
    for (const p of parts.values()) {
      const it = items[p.k];
      const w = it.w || 0;
      // 칸 안 글자 자리: 글자 폭을 어림해 나눔 (한글은 넓고 영어·숫자·띄어쓰기는 좁음 — 글자 수로 똑같이 나누면 한영 섞인 줄에서 표시가 밀림)
      const cw = charWidths(norm(it.str)), tot = cw[cw.length - 1] || 1;
      const x0 = it.x + w * xAt(it, p.c0, cw, tot), x1 = it.x + w * xAt(it, p.c1 + 1, cw, tot);
      const r = { x: x0, y: it.y, w: Math.max(0.004, x1 - x0), h: it.h || 0.012 };
      const same = rects.find((o) => Math.abs(o.y - r.y) < r.h * 0.6);
      if (same) { const X = Math.min(same.x, r.x), R = Math.max(same.x + same.w, r.x + r.w); same.x = X; same.w = R - X; same.h = Math.max(same.h, r.h); }
      else rects.push(r);
    }
    out.push({ rects, k: at[j][0] });
  }
  return out;
}


/**
 * 결과 목록에 보여 줄 한 줄: 찾은 글이 든 줄(같은 높이의 칸들)을 이어 붙이고 앞뒤를 잘라 { pre, hit, post }
 * items: 쪽의 글자 칸, k: 찾은 글이 시작하는 칸, q: 띄어쓰기 뺀 찾는 말, span: 앞뒤로 보여 줄 글자 수
 */
export function snippetOf(items, k, q, span = 14) {
  const it = items[k];
  if (!it) return { pre: '', hit: q, post: '' };
  const cy = it.y + (it.h || 0) / 2, tol = Math.max(it.h || 0.012, 0.006) * 0.7;
  const line = items.map((o, i) => ({ o, i })).filter(({ o }) => o.str && Math.abs(o.y + (o.h || 0) / 2 - cy) < tol).sort((a, b) => a.o.x - b.o.x);
  let text = '', start = -1, prevEnd = null;
  for (const { o, i } of line) {
    if (prevEnd != null && o.x - prevEnd > (o.h || 0.012) * 0.25 && !/\s$/.test(text) && !/^\s/.test(o.str)) text += ' ';
    if (i === k) start = text.length;
    text += o.str;
    prevEnd = o.x + (o.w || 0);
  }
  text = text.normalize('NFC');
  // 찾은 자리: 그 칸이 시작하는 곳부터 띄어쓰기를 건너뛰며 q 를 맞춤 (칸 안 중간에서 시작할 수도 있음)
  const low = text.toLowerCase();
  let a = -1, b = -1;
  for (let s0 = Math.max(0, start); s0 < low.length && a < 0; s0++) {
    if (isSpace(low[s0])) continue;
    let m = 0, c = s0;
    while (c < low.length && m < q.length) { if (isSpace(low[c])) { c++; continue; } if (low[c] !== q[m]) break; m++; c++; }
    if (m === q.length) { a = s0; b = c; }
  }
  if (a < 0) return { pre: '', hit: text.trim().slice(0, span * 2 + q.length) || q, post: '', loose: true };
  const pre = text.slice(Math.max(0, a - span), a), post = text.slice(b, b + span * 2);
  return { pre: (a - span > 0 ? '…' : '') + pre.replace(/^\s+/, ''), hit: text.slice(a, b), post: post.replace(/\s+$/, '') + (b + span * 2 < text.length ? '…' : '') };
}
