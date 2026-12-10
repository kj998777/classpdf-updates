// 글자 검색: 문제 번호 칸에 글자를 넣고 Enter → 문서에서 그 글자를 찾아 그 자리로 (Enter 다음 · ⇧Enter 이전)
// 띄어쓰기·대소문자 무시. 지금 쪽부터 찾기 시작해 첫 결과로 바로 가고, 나머지 쪽은 뒤에서 마저 찾음
import { S, $, toast, pageText, on } from './core.mjs';
import { touchOnly } from './lib/keys.mjs';
import { ND, ndView } from './nativedoc.mjs';
import { scrollToPage, setObjsHook, pageScrollY, getViewDir } from './viewer.mjs';
import { isClassMode, classGotoPage } from './classmode.mjs';
import { peekTexts, ocrPagesList, canOcr } from './scanread.mjs';
import { pickEngine } from './ocrlocal.mjs';
import { findInItems, snippetOf } from './lib/textsearch.mjs';
import { realTextCounts } from './lib/detect.mjs';

const texts = { v: -1, map: new Map(), disk: null }; // 쪽 → 글자 칸 (disk: 전에 글자 인식해 저장해 둔 쪽들)
let st = null; // { q, v, hits:[{page,rects}], idx, done, empty, ocr }
// 저장해 둔 글자 인식(디스크)은 디스크 파일과 쪽 번호가 같을 때만 — 쪽을 지우거나 옮긴 뒤(저장 전)엔 옛 쪽 번호라 엉뚱한 쪽으로 감 (11/25 검토)
const diskOk = () => !!S.path && S.nativeV === S.docVersion;

const norm = (s) => String(s || '').normalize('NFC').toLowerCase();

async function diskTexts() {
  if (texts.v !== S.docVersion) { texts.v = S.docVersion; texts.map = new Map(); texts.disk = null; } // 다른 문서의 저장본을 돌려주지 않게
  if (texts.disk) return texts.disk;
  let d = {};
  try { if (diskOk() && window.native && window.native.textCacheGet) d = (await window.native.textCacheGet(S.path)) || {}; } catch {}
  if (texts.v === S.docVersion) texts.disk = d;
  return d;
}

/** 쪽 글자 칸. PDF 글자 → 없으면 저장해 둔 글자 인식 결과 → 그래도 없으면 null (글자 인식 필요) */
async function itemsOf(i, { allowNull = false } = {}) {
  if (texts.v !== S.docVersion) { texts.v = S.docVersion; texts.map = new Map(); texts.disk = null; }
  if (texts.map.has(i)) return texts.map.get(i);
  let items = [];
  // 가져오며 다시 그린 노트(_twin): 원본 PDF 에서 옮겨 둔 글자를 먼저 (이 PDF 의 글자층은 한글이 깨져 있음)
  const d0 = await diskTexts();
  if (d0 && d0._twin && Array.isArray(d0[i]) && d0[i].length) { texts.map.set(i, d0[i]); return d0[i]; }
  try { items = await pageText(await S.pdf.getPage(i + 1)); } catch {}
  if (items.length && items.length <= 4 && (await stampOnly(i, items))) items = []; // 쪽마다 찍힌 필기 앱 워터마크뿐인 스캔본 → 글자 없는 쪽으로
  if (!items.length) {
    const t = peekTexts(); // 문제 찾기 때 글자 인식해 둔 것
    if (t && t[i] && t[i].items && t[i].items.length) items = t[i].items;
    else { const d = await diskTexts(); if (d[i]) items = d[i]; else if (allowNull) return null; }
  }
  texts.map.set(i, items);
  return items;
}

// 글자층에 한글이 하나도 없는 문서인가 (11/16): 한글 글꼴 대응이 깨진 'OCR 판' PDF 는 영어·숫자만 글자로 남음 → 한글로 찾으면 글자 인식으로
const noKo = { v: -1, p: null };
function hangulless() {
  if (noKo.v === S.docVersion && noKo.p) return noKo.p;
  noKo.v = S.docVersion;
  noKo.p = (async () => {
    const N = S.sizes.length, step = Math.max(1, Math.floor(N / 30));
    let chars = 0;
    for (let i = 0; i < N; i += step) {
      let t = '';
      try { t = (await pageText(await S.pdf.getPage(i + 1))).map((o) => o.str).join(''); } catch {} // (itemsOf 를 쓰면 빈 쪽이 '글자 없음'으로 기억돼 스캔 검색이 글자 인식을 안 함)
      if (/[가-힣]/.test(t)) return false;
      chars += t.replace(/\s+/g, '').length;
    }
    return chars >= 300;
  })();
  return noKo.p;
}
// 글자층의 한글이 깨진 문서인가 (11/16): 굿노트 노트를 가져오며 쪽을 다시 그린 'OCR 판'처럼 글자층에 글은 있는데 엉뚱한 글자인 경우.
// 글자층으로 한글을 못 찾았을 때만, 글자가 든 쪽 하나를 글자 인식해 견줌 — 인식한 한글 두 글자 묶음 중 글자층에도 있는 것이 30% 미만이면 깨짐.
// 결과는 글자 인식 저장본(_kobad)에 남겨 다음부터 바로 (인식한 그 쪽 글자도 저장)
const koBad = { v: -1, p: null, val: null };
async function koKnown() {
  if (koBad.v !== S.docVersion) { koBad.v = S.docVersion; koBad.p = null; koBad.val = null; }
  if (koBad.val != null) return koBad.val;
  const d = await diskTexts();
  if (d && d._twin && koBad.v === S.docVersion) { koBad.val = false; return false; } // 찾기는 옮겨 둔 원본 글자로 → 글자 인식 필요 없음
  if (d && d._kobad != null && koBad.v === S.docVersion) { koBad.val = !!d._kobad; return koBad.val; }
  return null;
}
const hanPairs = (t) => { const out = []; for (let k = 0; k + 1 < t.length; k++) if (/[가-힣]/.test(t[k]) && /[가-힣]/.test(t[k + 1])) out.push(t[k] + t[k + 1]); return out; };
function koLayerBroken() {
  if (koBad.v !== S.docVersion) { koBad.v = S.docVersion; koBad.p = null; koBad.val = null; }
  if (koBad.p) return koBad.p;
  const v = S.docVersion;
  koBad.p = (async () => {
    const known = await koKnown(); if (known != null) return known;
    const N = S.sizes.length, start = Math.max(0, Math.min(N - 1, S.current || 0));
    let tries = 0, bad = null;
    for (let k = 0; k < Math.min(N, 16) && tries < 2 && bad == null; k++) {
      const i = (start + k) % N;
      let layer = '';
      try { layer = (await pageText(await S.pdf.getPage(i + 1))).map((o) => o.str).join('').replace(/\s+/g, ''); } catch {}
      if (layer.length < 40) continue; // 글자층이 거의 없는 쪽은 견줄 게 없음
      tries++;
      const res = nativeOcr() && S.path ? await window.native.ocrPdfPages(S.path, [i]).catch(() => null) || await ocrPagesList([i]) : await ocrPagesList([i]);
      const items = res && res[0] ? res[0] : [];
      const pairs = hanPairs(items.map((o) => o.str).join('').replace(/\s+/g, ''));
      if (pairs.length < 12) continue; // 인식한 한글이 적은 쪽(그림·영어 쪽)
      const hit = pairs.filter((b) => layer.includes(b)).length / pairs.length;
      bad = hit < 0.3;
      if (S.docVersion === v) {
        if (diskOk() && window.native && window.native.textCachePut) window.native.textCachePut(S.path, { [i]: slim(items) }).catch(() => {});
        if (texts.disk) texts.disk[i] = slim(items);
      }
    }
    if (bad == null) bad = false;
    if (S.docVersion === v) {
      koBad.val = bad;
      if (diskOk() && window.native && window.native.textCachePut) window.native.textCachePut(S.path, { _kobad: bad ? 1 : 0 }).catch(() => {});
      if (texts.disk) texts.disk._kobad = bad ? 1 : 0;
    }
    return bad;
  })();
  return koBad.p;
}
/** 이 문서 글자층의 한글을 믿을 수 없나 (한글이 아예 없거나 엉뚱한 글자) — 단어 가리기 등도 씀 (11/16). 처음 한 번은 한 쪽 글자 인식 */
export async function koLayerUnreliable() {
  if (!S.pdf || !canOcr()) return false;
  { const d = await diskTexts(); if (d && d._twin) return true; } // 글자층 자체는 깨져 있음 (이름표 가리기 등은 글자 인식으로)
  if (await hangulless()) return true;
  const k = await koKnown();
  if (k != null) return k;
  return koLayerBroken();
}
// 스캔본: 같은 책의 글자 있는 판(OCR본)에서 글자를 빌려 옴 (문서마다 한 번)
const twin = { v: -1, p: null };
function tryTwin() {
  if (twin.v === S.docVersion && twin.p) return twin.p;
  twin.v = S.docVersion;
  const v = S.docVersion;
  twin.p = (async () => {
    if (!S.path || !window.native || !window.native.textTwin) return null;
    const r = await window.native.textTwin(S.path, S.sizes.length).catch(() => null);
    if (r && texts.v === v) texts.disk = null; // 다시 읽게
    return r;
  })();
  return twin.p;
}
// 맥 기본 엔진으로 쪽을 그려 바로 Vision — 설정이 '잉크오버 자체'면 안 씀
const nativeOcr = () => !!(window.native && window.native.ocrPdfPages && window.native.platform === 'darwin') && pickEngine() === 'device' && diskOk(); // 디스크 파일을 읽으므로 쪽 편집 전일 때만

// 쪽마다 똑같이 찍힌 글(워터마크)만 있는 쪽인가: 이웃 쪽 몇 장과 견줘 봄
const stampMemo = new Map();
async function stampOnly(i, items) {
  const key = S.docVersion + ':' + i;
  if (stampMemo.has(key)) return stampMemo.get(key);
  if (stampMemo.size > 4000) stampMemo.clear();
  const N = S.sizes.length, around = [];
  for (let d = 1; around.length < 5 && d <= 6; d++) for (const j of [i - d, i + d]) if (j >= 0 && j < N && around.length < 5) around.push(j);
  const pages = [{ items }];
  for (const j of around) { try { pages.push({ items: await pageText(await S.pdf.getPage(j + 1)) }); } catch { pages.push({ items: [] }); } }
  const r = pages.length >= 4 && realTextCounts(pages)[0] === 0;
  stampMemo.set(key, r);
  return r;
}

const slim = (items) => items.map((o) => ({ str: o.str, x: +o.x.toFixed(4), y: +o.y.toFixed(4), w: +(o.w || 0).toFixed(4), h: +(o.h || 0).toFixed(4), ...(o.wb ? { wb: o.wb } : {}) }));

/** 검색 칸을 누르면 뒤에서 글자를 미리 읽어 둠 (첫 검색을 빠르게) */
let warming = -1;
export function warmTexts() {
  if (!S.pdf || warming === S.docVersion) return;
  const v = (warming = S.docVersion), N = S.sizes.length, start = S.current || 0;
  let k = 0;
  const step = async () => {
    if (warming !== v || S.docVersion !== v || k >= N) return;
    for (let n = 0; n < 4 && k < N; n++, k++) {
      const it = await itemsOf((start + k) % N, { allowNull: true });
      if (it === null) { await tryTwin(); const again = await itemsOf((start + k) % N, { allowNull: true }); if (again === null) return; } // 스캔본: 글자 인식은 검색할 때만
    }
    (window.requestIdleCallback || ((f) => setTimeout(f, 30)))(step);
  };
  step();
}

function clearMarks() { document.querySelectorAll('.shl').forEach((e) => e.remove()); }
// 쪽 칸(.objs)이 새로 생기면 그 쪽 결과도 표시 (보이는 쪽 모두)
setObjsHook((i) => { if (st && st.v === S.docVersion && st.hits.some((h) => h.page === i)) markOne(i); });
// 다른 문서로 바꾸거나 쪽을 고치면 옛 결과는 버림 (옛 쪽 번호로 엉뚱한 쪽에 표시·이동하던 것)
on('docloaded', () => { if (st && st.v !== S.docVersion) clearSearch(); });

/** 한 쪽의 결과 표시를 새로 (지금 결과는 .on) */
function markOne(page, els = document.querySelectorAll('#pages .page'), list = null) {
  const el = els[page];
  const objs = el && el.querySelector('.objs');
  if (!objs) return;
  objs.querySelectorAll('.shl').forEach((e) => e.remove());
  if (!st) return;
  const cur = st.hits[st.idx];
  for (const h of list || st.hits.filter((x) => x.page === page)) {
    const on = h === cur;
    for (const r of h.rects) {
      const d = document.createElement('div');
      d.className = 'shl' + (on ? ' on' : '');
      Object.assign(d.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
      objs.appendChild(d);
    }
  }
}
/** 결과가 있는 쪽 모두 표시 (칸이 아직 없는 쪽은 생길 때 setObjsHook 이) */
function markPage() {
  clearMarks();
  if (!st) return;
  const by = new Map();
  for (const h of st.hits) { const a = by.get(h.page); if (a) a.push(h); else by.set(h.page, [h]); }
  const els = document.querySelectorAll('#pages .page');
  for (const [p, list] of by) markOne(p, els, list);
}

// 찾기 칸 아래 '7/10 ▲▼' (결과가 있는 동안 계속 보임)
function counter() {
  let c = document.getElementById('find-count');
  if (c) return c;
  const lab = document.querySelector('#toolbar .jump');
  if (!lab) return null;
  c = document.createElement('span');
  c.id = 'find-count'; c.className = 'find-count pop'; c.hidden = true;
  const n = document.createElement('span'); n.className = 'fc-n';
  const up = document.createElement('button'); up.type = 'button'; up.className = 'fc-b btn xs icon'; up.innerHTML = '<svg aria-hidden="true"><use href="#i-up"/></svg>'; up.setAttribute('aria-label', '이전 결과'); up.title = '이전 결과 (⇧Enter · ⌘⇧G)';
  const dn = document.createElement('button'); dn.type = 'button'; dn.className = 'fc-b btn xs icon'; dn.innerHTML = '<svg aria-hidden="true"><use href="#i-down"/></svg>'; dn.setAttribute('aria-label', '다음 결과'); dn.title = '다음 결과 (Enter · ⌘G)';
  for (const [b, d] of [[up, -1], [dn, 1]]) {
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // 찾기 칸 초점 그대로
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); searchStep(d); });
  }
  c.append(n, up, dn);
  lab.appendChild(c);
  return c;
}
function showCount() {
  const c = counter();
  if (!c) return;
  if (!st || (!st.hits.length && st.done)) { c.hidden = true; return; }
  c.hidden = false;
  const fn = c.querySelector('.fc-n');
  // 쪽 수가 아니라 찾은 곳 수 (11/16: '4/144'를 144쪽으로 오해) → '4/144곳'
  fn.textContent = st.hits.length ? `${st.idx + 1}/${st.hits.length}곳${st.done ? '' : '+'}` : '찾는 중…';
  fn.title = st.hits.length ? `찾은 곳 ${st.hits.length}곳${st.done ? '' : ' (아직 찾는 중)'} 중 ${st.idx + 1}번째 · ${st.hits[st.idx].page + 1}쪽` : '';
}
/** 지금 글자 찾기의 다음·이전 결과 (⌘G·▲▼). 찾기 중이 아니면 false */
export function searchStep(dir = 1) {
  if (!st || st.v !== S.docVersion) return false;
  return textSearch(st.raw, dir);
}

function show() {
  const h = st.hits[st.idx];
  if (!h) return;
  if (isClassMode()) classGotoPage(h.page);
  else {
    const el = document.querySelectorAll('#pages .page')[h.page];
    // 옆으로 넘기기(가로 보기)는 쪽을 가운데로 — 위아래로만 움직이면 쪽이 안 바뀜 (11/19: 검색 결과를 눌러도 그 쪽으로 안 감)
    if (el && getViewDir() === 'h') { scrollToPage(h.page, true); }
    else if (el) {
      const r = h.rects[0];
      const viewer = $('#viewer');
      if (ND()) ndView({ y: Math.max(0, el.offsetTop + r.y * el.offsetHeight - (viewer.clientHeight * 0.3) / Math.max(0.1, S.zoom / (el.offsetWidth / S.sizes[h.page].w || 1))), animated: true });
      else {
        const top = pageScrollY(h.page, r.y) - viewer.clientHeight * 0.3;
        viewer.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
      S.current = h.page;
    } else scrollToPage(h.page, true);
    // 처음엔 결과 있는 쪽 모두, 그다음부터는 바뀐 두 쪽만 (.on 옮기기)
    if (st.markedV !== S.docVersion) { markPage(); st.markedV = S.docVersion; }
    else { if (st.lastPage != null && st.lastPage !== h.page) markOne(st.lastPage); markOne(h.page); }
    st.lastPage = h.page;
  }
  listCur();
  status();
}

function status() {
  if (!st) return;
  showCount();
  const n = st.hits.length;
  const more = st.done ? '' : st.ocr ? ` (글자 인식하며 더 찾는 중… ${st.ocrDone}/${st.ocr}쪽)` : ' (더 찾는 중…)';
  const h = st.hits[st.idx];
  const empty = st.done && st.empty === S.sizes.length ? ' — 글자 인식으로도 글자를 읽지 못했어요' : '';
  if (!n) { if (st.done) toast(`'${st.raw}' 를 찾지 못했어요${empty}`, true, 4000); return; }
  toast(touchOnly() ? `'${st.raw}' ${st.idx + 1}/${n}${more} · ${h.page + 1}쪽` : `'${st.raw}' ${st.idx + 1}/${n}${more} · ${h.page + 1}쪽 · Enter 다음 · ⇧Enter 이전 · Esc 지우기`, false, 3500);
}

/** 글자 검색 시작 또는 다음/이전 (dir: 1 / -1) */
export async function textSearch(raw, dir = 1) {
  if (!S.pdf) return false;
  const q = norm(raw).replace(/\s+/g, '');
  if (!q) return false;
  if (st && st.q === q && st.v === S.docVersion) {
    if (!st.hits.length) { status(); return st.done ? false : 2; }
    st.idx = (st.idx + dir + st.hits.length) % st.hits.length;
    show();
    return 2;
  }
  const me = { q, raw: String(raw).trim(), v: S.docVersion, hits: [], idx: 0, done: false, empty: 0, ocr: 0, ocrDone: 0, ocrSeen: new Set() };
  st = me;
  clearMarks();
  listSoon();
  const N = S.sizes.length, start = Math.max(0, Math.min(N - 1, S.current || 0));
  const ocrOk = canOcr();
  const ko = ocrOk && /[가-힣]/.test(me.raw);
  const twinDoc = !!((await diskTexts()) || {})._twin; // 가져오며 원본 글자를 옮겨 둔 노트 → 그 글자로 찾음
  const koOcr = ko && !twinDoc && (await hangulless());
  const koAll = ko && !koOcr && (await koKnown()) === true; // 글자층 한글이 깨진 문서: 모든 쪽을 글자 인식(저장본)으로
  if (koOcr) toast(`'${me.raw}' 찾는 중… 이 PDF는 글자에 한글이 없어 글자 인식으로 찾아요 (처음 한 번만 걸려요)`, false, 4000);
  if (koAll) toast(`'${me.raw}' 찾는 중… 이 PDF는 글자층의 한글이 깨져 있어 글자 인식으로 찾아요 (처음 한 번만 걸려요)`, false, 4000);
  let shown = false;
  toast(`'${me.raw}' 찾는 중…`, false, 1500);
  const take = (i, items) => {
    if (!items.length) me.empty++;
    const found = findInItems(items, q).map((h) => ({ page: i, rects: h.rects, snip: snippetOf(items, h.k, q) }));
    if (!found.length) return;
    // 이 쪽 결과만 정렬해 쪽 순서 자리에 끼움 — 예전엔 쪽마다 모든 결과를 다시 정렬(1000쪽·3만 곳이면 1초) (11/25, 순서는 같음)
    const first = found[0];
    found.sort((a, b) => a.rects[0].y - b.rects[0].y || a.rects[0].x - b.rects[0].x);
    let at = me.hits.length;
    if (at && me.hits[at - 1].page > i) { let lo = 0, hi = at; while (lo < hi) { const m = (lo + hi) >> 1; if (me.hits[m].page > i) hi = m; else lo = m + 1; } at = lo; }
    if (at === me.hits.length) me.hits.push(...found); else me.hits.splice(at, 0, ...found);
    if (!shown) { shown = true; me.idx = at + found.indexOf(first); show(); }
    else { if (at <= me.idx) me.idx += found.length; if (st === me && !isClassMode()) markOne(i); } // 지금 보고 있는 결과를 그대로 가리킴 · 뒤에서 더 찾은 쪽도 표시
    if (st === me) listSoon();
  };
  // 글자 없는 쪽은 4쪽씩 모아 맥 글자 인식 → 결과는 저장해 두고 다음부터 바로
  let queue = [];
  const flush = async () => {
    if (!queue.length) return;
    const list = queue; queue = [];
    if (!shown) toast(`'${me.raw}' 찾는 중… 글자가 없는 쪽을 글자 인식하는 중 (${me.ocrDone + list.length}쪽째, 처음 한 번만 걸려요)`, false, 4000);
    const res = nativeOcr() && S.path ? await window.native.ocrPdfPages(S.path, list).catch(() => null) || await ocrPagesList(list) : await ocrPagesList(list);
    if (S.docVersion !== me.v) return; // 인식하는 동안 문서가 바뀜 — 다른 문서 저장본에 쓰지 않음
    const save = {};
    list.forEach((i, k) => {
      const items = res && res[k] ? res[k] : [];
      if (!koAll) texts.map.set(i, items); // 깨진 글자층 문서: 영어 검색은 글자층 그대로 쓰게 인식 결과는 저장본에만
      me.ocrSeen.add(i);
      if (res) save[i] = slim(items);
      if (st === me) take(i, items);
    });
    me.ocrDone += list.length;
    if (res && diskOk() && window.native.textCachePut) window.native.textCachePut(S.path, save).catch(() => {});
    if (texts.disk) Object.assign(texts.disk, save);
  };
  // 지금 쪽부터 끝까지, 그다음 처음부터 지금 쪽 앞까지
  for (let k = 0; k < N; k++) {
    if (st !== me || S.docVersion !== me.v) return false;
    const i = (start + k) % N;
    let items = await itemsOf(i, { allowNull: ocrOk });
    // 한글이 없는 글자층: 글자 인식해 둔 것(저장본)이 있으면 그것, 없으면 글자 인식 (한글이 든 쪽 = 이미 인식한 쪽은 그대로)
    if (koOcr && items && items.length && !items.some((o) => /[가-힣]/.test(o.str))) { const d = await diskTexts(); items = d[i] && d[i].length ? d[i] : null; }
    if (koAll && items && items.length && !me.ocrSeen.has(i)) { const d = await diskTexts(); items = d[i] && d[i].length ? d[i] : null; }
    if (items === null && !me.twinTried && !koOcr) {
      me.twinTried = true;
      if (!shown) toast(`'${me.raw}' 찾는 중… 글자가 없는 PDF라 같은 책의 OCR본이 있는지 보는 중`, false, 4000);
      const r = await tryTwin();
      if (st !== me || S.docVersion !== me.v) return false;
      if (r) toast(`'${me.raw}' 찾는 중… 같은 책 "${r.twin}"의 글자로 찾아요`, false, 2500);
      items = await itemsOf(i, { allowNull: ocrOk });
    }
    if (items === null) { me.ocr++; queue.push(i); if (queue.length >= 4) await flush(); continue; }
    take(i, items);
    if (k % 25 === 24) { await new Promise((r) => setTimeout(r, 0)); if (shown) status(); }
  }
  if (st === me) await flush();
  // 글자층으로 한글을 하나도 못 찾음 → 글자층 한글이 깨진 문서인지 한 쪽 글자 인식으로 확인, 깨졌으면 글자 인식으로 다시 찾기
  if (st === me && !me.hits.length && ko && !koOcr && !koAll) {
    toast(`'${me.raw}' — 글자층에서 못 찾아 글자가 제대로 들었는지 확인하는 중…`, false, 3000);
    const broken = await koLayerBroken();
    if (st !== me || S.docVersion !== me.v) return false;
    if (broken) { st = null; return textSearch(raw, dir); }
  }
  me.done = true;
  if (st === me) { status(); listSoon(); }
  return me.hits.length ? 2 : false;
}

export function clearSearch() { st = null; clearMarks(); showCount(); listClose(); }

// ───────── 결과 목록: 옆 칸의 '검색' 탭 (11/13) ─────────
// 글자를 찾으면 옆 칸(쪽 목록 자리)에 [쪽 | 검색 N] 탭이 생기고, 검색 탭에 같은 문서 안의 결과가 모두 줄로 뜸 (쪽 번호 + 앞뒤 글).
// 줄을 누르면 그 자리로. 찾기를 지우면(Esc) 탭도 사라지고 쪽 목록으로 돌아감.
const LIST_MAX = 600; // 한 번에 그리는 줄 수 (더 있으면 '더 보기')
let listT = 0, listShown = LIST_MAX, listMode = 'find', listOpened = false, listFor = null;
function listEls() {
  const side = document.getElementById('sidebar');
  if (!side) return null;
  // 탭 줄은 index.html 에 늘 있음 ([쪽 | 녹음 | 검색], 누르기는 recside.mjs) — 검색 탭 단추만 보이고 숨김
  const tabs = document.getElementById('side-tabs');
  let list = document.getElementById('find-list');
  if (!tabs) return null;
  if (!list) {
    list = document.createElement('div');
    list.id = 'find-list'; list.setAttribute('role', 'tabpanel'); list.setAttribute('aria-label', '검색 결과'); list.hidden = true;
    list.addEventListener('click', (e) => {
      const more = e.target.closest('.fl-more');
      if (more) { listShown += LIST_MAX; listDraw(); return; }
      const r = e.target.closest('.fl-row');
      if (!r || !st) return;
      const k = +r.dataset.k;
      if (!st.hits[k]) return;
      st.idx = k; show();
    });
    side.appendChild(list);
  }
  return { side, tabs, list };
}
function listTab(mode) {
  const E = listEls();
  if (!E) return;
  listMode = mode;
  const find = mode === 'find' && !!st;
  E.side.classList.toggle('find-mode', find);
  E.list.hidden = !find;
  if (window.__sideTab && (find || E.tabs.querySelector('.stab.on[data-tab=find]'))) window.__sideTab(find ? 'find' : 'pages');
  if (find) listCur(true);
}
window.__findTab = listTab;
function listSoon() { clearTimeout(listT); listT = setTimeout(listDraw, st && st.hits.length < 40 ? 30 : 180); }
function listDraw() {
  const E = listEls();
  if (!E) return;
  if (!st) return listClose();
  if (listFor !== st) { // 새로 찾기 시작: 검색 탭으로, 옆 칸이 꺼져 있으면 켬 (찾기를 지우면 다시 끔)
    listFor = st; listShown = LIST_MAX; listMode = 'find';
    if (document.body.classList.contains('no-side') && !isClassMode()) { document.body.classList.remove('no-side'); listOpened = true; window.dispatchEvent(new Event('resize')); }
  }
  E.tabs.hidden = false;
  { const fb = E.tabs.querySelector('[data-tab=find]'); if (fb) fb.hidden = false; }
  const n = st.hits.length;
  E.tabs.querySelector('.stab-n').textContent = n ? `${n}${st.done ? '' : '+'}` : st.done ? '0' : '…';
  const frag = document.createDocumentFragment();
  const head = document.createElement('div');
  head.className = 'fl-head';
  head.textContent = n ? `'${st.raw}' ${n}곳${st.done ? '' : ' · 더 찾는 중…'}` : st.done ? `'${st.raw}' 를 찾지 못했어요` : `'${st.raw}' 찾는 중…`;
  frag.appendChild(head);
  let lastPage = -1;
  const lim = Math.min(n, listShown);
  for (let k = 0; k < lim; k++) {
    const h = st.hits[k];
    if (h.page !== lastPage) { lastPage = h.page; const p = document.createElement('div'); p.className = 'fl-page'; p.textContent = `${h.page + 1}쪽`; frag.appendChild(p); }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'fl-row' + (k === st.idx ? ' on' : ''); b.dataset.k = k;
    const sn = h.snip || { pre: '', hit: st.raw, post: '' };
    const m = document.createElement('mark'); m.textContent = sn.hit;
    b.append(sn.pre, m, sn.post);
    b.dataset.noi18n = ''; // 찾은 글(문서 내용)은 번역하지 않음
    b.setAttribute('aria-label', `${window.__i18n && window.__i18n.isEn ? 'p.' + (h.page + 1) : h.page + 1 + '쪽'}: ${sn.pre}${sn.hit}${sn.post}`);
    frag.appendChild(b);
  }
  if (n > lim) { const more = document.createElement('button'); more.type = 'button'; more.className = 'fl-more btn sm'; more.textContent = `더 보기 (${n - lim}곳 남음)`; frag.appendChild(more); }
  const top = E.list.scrollTop;
  E.list.replaceChildren(frag);
  E.list.scrollTop = top;
  listTab(listMode);
}
/** 목록에서 지금 결과 줄 표시 (jump: 탭을 켤 때는 바로 그 줄로) */
function listCur(jump = false) {
  const list = document.getElementById('find-list');
  if (!list || !st) return;
  if (st.idx >= listShown) { listShown = st.idx + LIST_MAX; listDraw(); return; }
  const was = list.querySelector('.fl-row.on'), now = list.querySelector(`.fl-row[data-k="${st.idx}"]`);
  if (was && was !== now) was.classList.remove('on');
  if (now) {
    now.classList.add('on');
    if (!list.hidden) { const r = now.getBoundingClientRect(), b = list.getBoundingClientRect(); if (jump || r.top < b.top + 30 || r.bottom > b.bottom - 8) now.scrollIntoView({ block: jump ? 'center' : 'nearest' }); }
  }
}
function listClose() {
  clearTimeout(listT);
  listFor = null;
  const tabs = document.getElementById('side-tabs'), list = document.getElementById('find-list'), side = document.getElementById('sidebar');
  const wasFind = !!(side && side.classList.contains('find-mode'));
  if (tabs) { const fb = tabs.querySelector('[data-tab=find]'); if (fb) fb.hidden = true; tabs.hidden = !S.pdf; }
  if (list) { list.hidden = true; list.replaceChildren(); }
  if (side) side.classList.remove('find-mode');
  if (wasFind && window.__sideTab) window.__sideTab('pages');
  if (listOpened) { listOpened = false; document.body.classList.add('no-side'); window.dispatchEvent(new Event('resize')); }
}
window.__find = { state: () => (st ? { q: st.raw, n: st.hits.length, idx: st.idx, done: st.done } : null) };
export function searchActive() { return !!st; }

// ───────── 글자 인식(OCR) 처리 단추 (11/16) ─────────
// 스캔본·글자층이 깨진 PDF의 글자를 미리 읽어 저장본(textcache)에 둠 → 찾기·글자 검색이 바로.
// 화면을 막지 않고 뒤에서 돌며, 왼쪽 아래 작은 막대에 몇 쪽째인지와 [멈추기]. 이미 읽은 쪽은 건너뜀(멈췄다 다시 눌러도 이어서)
let ocrJob = null;
function ocrChip() {
  let c = document.getElementById('ocr-chip');
  if (!c) {
    c = document.createElement('div'); c.id = 'ocr-chip'; c.className = 'pop ocr-chip'; c.setAttribute('role', 'status');
    const t = document.createElement('span'); t.className = 'oc-t';
    const bar = document.createElement('i'); bar.className = 'oc-bar';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm'; b.textContent = '멈추기';
    b.onclick = () => { if (ocrJob) ocrJob.stop = true; b.disabled = true; b.textContent = '멈추는 중…'; };
    c.append(t, b, bar);
    document.body.appendChild(c);
  } else { const b = c.querySelector('button'); if (b) { b.disabled = false; b.textContent = '멈추기'; } } // 멈춘 뒤 1.5초 안에 다시 시작하면 남아 있던 칩의 단추가 '멈추는 중…'으로 막혀 새 일을 못 멈추던 것
  return c;
}
export async function ocrWholeDoc() {
  if (!S.pdf) return;
  if (ocrJob) { toast('글자 인식이 이미 돌고 있어요 — 왼쪽 아래에서 멈출 수 있어요', false, 2500); return; }
  const N = S.sizes.length, v = S.docVersion;
  const r = await window.native.confirm({
    message: '글자 인식(OCR)을 할까요?',
    detail: '쪽 그림에서 글자를 읽어 저장해 두면 글자 찾기가 바로 돼요. 스캔본이나 글자가 깨진 PDF에 쓰세요.\n화면은 그대로 쓸 수 있고, 왼쪽 아래에서 멈출 수 있어요. 멈춘 뒤 다시 누르면 이어서 해요.',
    buttons: [`현재 쪽 (${S.current + 1}쪽)`, `모든 쪽 (${N}쪽)`, '취소'],
  });
  if (r == null || r === 2 || S.docVersion !== v) return;
  const start = Math.max(0, Math.min(N - 1, S.current || 0));
  const pages = r === 0 ? [start] : Array.from({ length: N }, (_, k) => (start + k) % N);
  const job = (ocrJob = { stop: false });
  const chip = ocrChip(), txt = chip.querySelector('.oc-t'), bar = chip.querySelector('.oc-bar');
  const say = (m, f) => { txt.textContent = m; if (f != null) bar.style.width = Math.round(f * 100) + '%'; };
  try {
    say('글자층 살펴보는 중…', 0);
    // 글자층이 믿을 만한가: 한글이 아예 없거나(깨진 OCR 판) 엉뚱한 글자면 모든 쪽을, 아니면 글자 없는 쪽만 읽음
    const noKo = await hangulless();
    const broken = noKo || (await koLayerBroken());
    if (S.docVersion !== v) return;
    const d = await diskTexts();
    const todo = [];
    for (const i of pages) {
      if (d[i] && d[i].length) continue; // 이미 읽어 둠
      if (broken) { todo.push(i); continue; }
      let items = [];
      try { items = await pageText(await S.pdf.getPage(i + 1)); } catch {}
      if (!items.length || (items.length <= 4 && (await stampOnly(i, items)))) todo.push(i);
    }
    if (!todo.length) {
      toast(!broken && pages.some((i) => !(d[i] && d[i].length)) ? '이 PDF는 글자가 제대로 들어 있어 글자 인식이 필요 없어요' : '이미 글자 인식해 둔 쪽이에요 — 찾기가 바로 돼요', false, 3500);
      return;
    }
    let done = 0;
    const t0 = Date.now();
    for (let k = 0; k < todo.length; k += 4) {
      if (job.stop || S.docVersion !== v) break;
      const list = todo.slice(k, k + 4);
      const left = done ? Math.round(((Date.now() - t0) / done) * (todo.length - done) / 1000) : 0;
      say(`글자 인식 ${done}/${todo.length}쪽${left > 60 ? ` · 약 ${Math.ceil(left / 60)}분 남음` : left ? ` · 약 ${left}초 남음` : ''}`, done / todo.length);
      const res = nativeOcr() && S.path ? await window.native.ocrPdfPages(S.path, list).catch(() => null) || await ocrPagesList(list) : await ocrPagesList(list);
      if (!res || S.docVersion !== v) break;
      const save = {};
      list.forEach((i, j) => { save[i] = slim(res[j] || []); });
      if (diskOk() && window.native && window.native.textCachePut) await window.native.textCachePut(S.path, save).catch(() => {});
      const dd = texts.v === v ? texts.disk : null; if (dd && dd !== d) Object.assign(dd, save);
      Object.assign(d, save);
      // 글자 없는 쪽(스캔)은 검색이 바로 쓰게 기억에도 (글자층이 깨진 문서는 저장본으로만 — 영어 검색은 글자층 그대로)
      if (!broken && texts.v === v) list.forEach((i) => texts.map.set(i, save[i]));
      done += list.length;
      await new Promise((ok) => setTimeout(ok, 0));
    }
    if (S.docVersion !== v) return;
    say(`글자 인식 ${done}/${todo.length}쪽`, done / todo.length);
    toast(done >= todo.length ? `글자 인식 끝 — ${done}쪽을 읽었어요. 이제 찾기가 바로 돼요` : `글자 인식 멈춤 — ${done}/${todo.length}쪽. 다시 누르면 이어서 해요`, false, 4000);
  } finally {
    ocrJob = null;
    setTimeout(() => { if (!ocrJob) { const c = document.getElementById('ocr-chip'); if (c) c.remove(); } }, 1500);
  }
}
