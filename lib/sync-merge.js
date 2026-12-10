// 판서 동기화 병합 (순수 함수 — 맥·윈도우·아이패드가 같이 씀)
// 세 갈래 병합: 지난번 맞춘 상태(base)와 비교해서
//   - 한쪽에서만 새로 생긴 것 → 넣음
//   - 한쪽에서 지운 것(base 에 있었는데 없음) → 다른 쪽이 그사이 고치지 않았으면 지움
//   - 양쪽이 다르게 고친 것 → 이쪽(local) 것
// 획은 내용 자체가 이름(지문) — 지우개로 일부 지우면 "지우고 새 획"이 됨. 가림막·문제 영역은 id, 메모는 문제 id.
// 지문: 순수 JS 해시 두 개(cyrb53 변형)를 이어 붙임 — Node·브라우저(아이패드 앱) 어디서나 같은 값
function cyrb(str, seed) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const h = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return cyrb(s, 1) + cyrb(s, 7); };

// 쪽 하나의 판서 → 항목 목록 [{ k, list, v }] (list: 'strokes' | 'covers' | 'regions' | 'pads:<키>' | 'margins:<키>' | 'memos')
function flatten(page) {
  const out = [];
  if (!page) return out;
  const strokes = (arr, list) => {
    const seen = new Map();
    for (const s of arr || []) {
      let k = 's' + h(s);
      // 똑같은 획이 두 번이면 둘 다 살림
      const n = (seen.get(k) || 0) + 1; seen.set(k, n);
      if (n > 1) k += '#' + n;
      out.push({ k: list + '|' + k, list, v: s });
    }
  };
  strokes(page.strokes, 'strokes');
  for (const c of page.covers || []) out.push({ k: 'covers|' + (c.id || h(c)), list: 'covers', v: c });
  for (const r of page.regions || []) out.push({ k: 'regions|' + (r.id || h(r)), list: 'regions', v: r });
  for (const [key, arr] of Object.entries(page.pads || {})) strokes(arr, 'pads:' + key);
  for (const [key, arr] of Object.entries(page.margins || {})) strokes(arr, 'margins:' + key);
  for (const [key, text] of Object.entries(page.memos || {})) out.push({ k: 'memos|' + key, list: 'memos', key, v: text });
  // 북마크 (11/20): 항목으로 넣어야 한쪽에서 켜고 끈 것이 세 갈래 병합으로 다른 기기에 감 (예전엔 '다른 칸'이라 켠 쪽만 이기고, 끈 것은 안 갔음)
  if (page.bm) out.push({ k: 'bm|1', list: 'bm', v: 1 });
  return out;
}
function unflatten(items) {
  const p = { strokes: [], covers: [], regions: [] };
  for (const it of items) {
    if (it.list === 'strokes' || it.list === 'covers' || it.list === 'regions') p[it.list].push(it.v);
    else if (it.list === 'bm') p.bm = 1;
    else if (it.list === 'memos') { p.memos ||= {}; p.memos[it.key ?? it.k.slice(6)] = it.v; }
    else {
      const [kind, ...rest] = it.list.split(':');
      const key = rest.join(':');
      p[kind] ||= {};
      (p[kind][key] ||= []).push(it.v);
    }
  }
  return p;
}

/** 쪽마다 { 항목 키: 내용 지문 } — 다음 병합의 base 로 저장 */
function baseOf(pages) {
  return (pages || []).map((pg) => { const o = {}; for (const it of flatten(pg)) o[it.k] = h(it.v); return o; });
}

/**
 * local, remote: 쪽 배열 (판서 저장 형식의 pages). base: baseOf() 결과 (처음이면 null)
 * 돌려줌: { pages, changedLocal, changedRemote } — local/remote 와 달라졌는지
 */
function mergePages(local, remote, base) {
  local = local || []; remote = remote || [];
  const n = Math.max(local.length, remote.length);
  const out = [];
  let changedLocal = false, changedRemote = false;
  for (let i = 0; i < n; i++) {
    const L = flatten(local[i]), R = flatten(remote[i]);
    const B = (base && base[i]) || {};
    const Lm = new Map(L.map((x) => [x.k, x])), Rm = new Map(R.map((x) => [x.k, x]));
    const keep = new Map();
    // 이쪽 순서대로, 저쪽에만 있는 건 저쪽 순서대로 뒤에
    for (const it of L) {
      const r = Rm.get(it.k);
      const b = B[it.k];
      if (r) {
        const lh = h(it.v), rh = h(r.v);
        keep.set(it.k, lh === rh || lh !== b ? it : r); // 같거나 이쪽이 고쳤으면 이쪽, 이쪽은 그대로고 저쪽이 고쳤으면 저쪽
      } else if (b === undefined) keep.set(it.k, it); // 이쪽에서 새로 생김
      else if (h(it.v) !== b) keep.set(it.k, it); // 저쪽은 지웠지만 이쪽이 그사이 고침 → 살림
      // else: 저쪽에서 지움 → 버림
    }
    for (const it of R) {
      if (keep.has(it.k) || Lm.has(it.k)) continue;
      const b = B[it.k];
      if (b === undefined) keep.set(it.k, it); // 저쪽에서 새로 생김
      else if (h(it.v) !== b) keep.set(it.k, it); // 이쪽은 지웠지만 저쪽이 그사이 고침 → 살림
      // else: 이쪽에서 지움 → 버림
    }
    const items = [...keep.values()];
    const merged = unflatten(items);
    // 원래 쪽에 있던 다른 칸(앞으로 생길 것)은 이쪽 것 유지
    const extra = {};
    for (const src of [remote[i] || {}, local[i] || {}]) for (const [k, v] of Object.entries(src)) if (!['strokes', 'covers', 'regions', 'pads', 'margins', 'memos', 'bm'].includes(k)) extra[k] = v;
    const page = { ...extra, ...merged };
    out.push(page);
    const sig = (arr) => arr.map((x) => x.k + '=' + h(x.v)).sort().join(',');
    const ms = sig(items);
    if (ms !== sig(L)) changedLocal = true;
    if (ms !== sig(R)) changedRemote = true;
  }
  return { pages: out, changedLocal, changedRemote };
}

const api = { mergePages, baseOf, flatten, unflatten, hashOf: h };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else if (typeof window !== 'undefined') window.SyncMerge = api;
