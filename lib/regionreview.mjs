// 문제 상자 점검·고치기 (화면 없이 계산만 — 단위 시험 tests/regionreview.test.mjs)
//
// 문제 찾기는 어떤 책에서든 100% 맞을 수 없다 → 틀렸을 만한 곳을 앱이 먼저 짚어 주고, 몇 번 눌러 고칠 수 있게.
//   reviewRegions  : 확인할 곳 찾기 (번호 빠짐 · 같은 번호 · 상자 겹침 · 번호만 감싼 작은 상자)
//   renumberFrom   : 한 상자의 번호를 바꾸고(원하면) 뒤 상자들도 이어서 다시 매김
//   splitRegion    : 상자를 위아래 둘로
//   mergeWithNext  : 같은 쪽의 다음 상자와 하나로
// pages: 쪽별 상자 목록 [[{ id, x, y, w, h, n?, label?, sec? }]] (0~1 좌표, 읽는 차례로 들어 있음)

/** 번호 줄기에 드는 상자인가 — "3-1" 같은 딸린 문제·"서답형 2" 같은 이름표 붙은 것은 차례 점검에서 뺌 */
const plain = (r) => Number.isFinite(r.n) && !r.label;

/** 읽는 차례로 한 줄: [{ r, page, k(쪽 안 순서) }] */
export function flat(pages) {
  const out = [];
  pages.forEach((list, page) => (list || []).forEach((r, k) => out.push({ r, page, k })));
  return out;
}

/**
 * 확인할 곳. → [{ page, id, kind: 'gap' | 'dup' | 'overlap' | 'small', msg }]  (쪽 차례, 한 상자에 여러 개일 수 있음)
 *  gap     앞 번호에서 2~6 건너뜀 (그 사이 문제를 놓쳤을 수 있음). 7 이상 뛰면 다른 묶음으로 보고 넘어감
 *  dup     바로 앞과 같은 번호
 *  overlap 같은 쪽의 다른 상자와 많이 겹침 (작은 쪽 넓이의 30% 이상)
 *  small   번호만 감싼 듯한 작은 상자 (그 문서 상자 높이 가운데 값의 1/4 미만이고 폭도 좁음)
 *  guess   (12/11) 문제 찾기가 번호 글자를 못 읽고 모양·앞뒤 번호로 짐작한 상자 (r.unsure — 사람이 끌어 맞추거나 번호를 고치거나 '맞아요'를 누르면 지워짐)
 */
export function reviewRegions(pages) {
  const out = [];
  const all = flat(pages);
  // 차례
  let prev = null;
  for (const it of all) {
    if (!plain(it.r)) continue;
    if (prev) {
      const d = it.r.n - prev.r.n;
      if (d >= 2 && d <= 6) {
        const miss = d === 2 ? `${prev.r.n + 1}번` : `${prev.r.n + 1}~${it.r.n - 1}번`;
        out.push({ page: it.page, id: it.r.id, kind: 'gap', msg: `${prev.r.n}번 다음이 ${it.r.n}번 — ${miss}이 빠진 것 같아요` });
      } else if (d === 0 && (it.r.sec || '') === (prev.r.sec || '') && it.page - prev.page <= 1) {
        out.push({ page: it.page, id: it.r.id, kind: 'dup', msg: `${it.r.n}번이 두 번 잡혔어요` });
      }
    }
    prev = it;
  }
  // 겹침
  pages.forEach((list, page) => {
    const L = list || [];
    for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
      const p = L[a], q = L[b];
      const ix = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), iy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
      if (ix <= 0 || iy <= 0) continue;
      if ((ix * iy) / Math.min(p.w * p.h, q.w * q.h) >= 0.3) out.push({ page, id: q.id, kind: 'overlap', msg: `${name(p)}번 상자와 ${name(q)}번 상자가 겹쳐요` });
    }
  });
  // 작은 상자
  const hs = all.map((it) => it.r.h).sort((a, b) => a - b);
  const medH = hs.length ? hs[hs.length >> 1] : 0;
  if (hs.length >= 4) for (const it of all) {
    if (it.r.h < medH * 0.25 && it.r.h < 0.04 && it.r.w < 0.2) out.push({ page: it.page, id: it.r.id, kind: 'small', msg: `${name(it.r)}번 상자가 번호만 감싼 것 같아요` });
  }
  // 짐작한 번호 (조용히 틀리지 않게 — 손님이 수업 중에 처음 발견하는 일이 없도록)
  for (const it of all) if (it.r.unsure) out.push({ page: it.page, id: it.r.id, kind: 'guess', msg: `${name(it.r)}번은 번호 글자를 못 읽어 짐작했어요 — 맞는지 봐 주세요` });
  return out.sort((a, b) => a.page - b.page);
}
/** (12/11) 사람이 '번호가 맞아요'라고 확인 → 짐작 표시를 지움. → 바뀐 쪽 번호들 */
export function confirmRegion(pages, id) {
  for (let page = 0; page < pages.length; page++) { const r = (pages[page] || []).find((x) => x.id === id); if (r) { if (!r.unsure) return []; delete r.unsure; return [page]; } }
  return [];
}
const name = (r) => (r.label ? String(r.label) : Number.isFinite(r.n) ? String(r.n) : '?');

/**
 * 상자 id 의 번호를 n 으로. chain 이면 뒤따르는 상자들도 이어서 (원래 1씩 커지며 이어지던 데까지 — 다음 묶음이 1 부터 다시 시작하면 거기서 멈춤).
 * pages 를 그 자리에서 고침. → 바뀐 쪽 번호들
 */
export function renumberFrom(pages, id, n, chain = false) {
  const all = flat(pages);
  const i = all.findIndex((it) => it.r.id === id);
  if (i < 0 || !Number.isFinite(n) || n < 1) return [];
  const changed = new Set([all[i].page]);
  const old = all[i].r.n;
  all[i].r.n = n; delete all[i].r.label; delete all[i].r.unsure;
  if (!chain) return [...changed];
  let prevOld = old, cur = n;
  for (let k = i + 1; k < all.length; k++) {
    const r = all[k].r;
    if (!plain(r)) { if (r.label) continue; break; }
    // 원래 번호가 앞에서 1~6 커지는 동안만 한 묶음 (빠진 번호가 있던 자리는 메워서 이어 붙임)
    if (Number.isFinite(prevOld) && !(r.n - prevOld >= 0 && r.n - prevOld <= 6)) break;
    prevOld = r.n;
    r.n = ++cur; delete r.unsure; // 사람이 이어 매긴 번호
    changed.add(all[k].page);
  }
  return [...changed];
}

/**
 * 상자를 위아래 둘로 (at: 쪽 기준 y, 상자 안쪽 15~85% 로 맞춤). 아래 상자는 번호 +1, 뒤 상자들도 이어서 밀림.
 * newId: 새 상자의 id. → 바뀐 쪽 번호들 (못 나누면 [])
 */
export function splitRegion(pages, id, at, newId) {
  for (let page = 0; page < pages.length; page++) {
    const L = pages[page] || [];
    const k = L.findIndex((r) => r.id === id);
    if (k < 0) continue;
    const r = L[k];
    if (r.h < 0.03) return [];
    const y = Math.min(r.y + r.h * 0.85, Math.max(r.y + r.h * 0.15, Number.isFinite(at) ? at : r.y + r.h / 2));
    const lower = { ...r, id: newId, y, h: r.y + r.h - y };
    delete lower.label;
    r.h = y - r.y;
    L.splice(k + 1, 0, lower);
    if (plain(r)) return [...new Set([page, ...renumberFrom(pages, newId, r.n + 1, true)])];
    delete lower.n;
    return [page];
  }
  return [];
}

/** 같은 쪽의 다음 상자와 하나로 (번호는 이 상자 것). 다음 상자가 없으면 []. → 바뀐 쪽 번호들 */
export function mergeWithNext(pages, id) {
  for (let page = 0; page < pages.length; page++) {
    const L = pages[page] || [];
    const k = L.findIndex((r) => r.id === id);
    if (k < 0) continue;
    const a = L[k], b = L[k + 1];
    if (!b) return [];
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
    Object.assign(a, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    L.splice(k + 1, 1);
    return [page];
  }
  return [];
}
