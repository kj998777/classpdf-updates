// 왼쪽 썸네일: 선택(Ctrl/Shift), 클릭 시 이동, 끌어서 순서 변경
import { S, $, $$, on } from './core.mjs';
import { scrollToPage, previewUrl, ensurePreview, thumbBlob } from './viewer.mjs';
import { ND } from './nativedoc.mjs';
import { perfCount } from './lib/dom.mjs';
import { withInk, inkSig, onInkChange } from './thumbink.mjs';

const box = $('#thumbs');
const THUMB_W = 132;
let io = null;
let anchor = null; // ⇧클릭 기준점 (없으면 지금 쪽)
let handlers = {};

export function setupSidebar(h) { handlers = h; }

export function buildThumbs() {
  box.innerHTML = '';
  if (io) io.disconnect();
  for (const u of tUrls.values()) URL.revokeObjectURL(u);
  tUrls.clear(); tQ.length = 0;
  markCur = -1; markSel = new Set(); // 칸을 새로 만들었으니 표시 기억도 처음부터
  io = new IntersectionObserver((entries) => {
    for (const e of entries) { e.target._vis = e.isIntersecting; if (e.isIntersecting) { fillThumb(e.target); drawThumb(e.target); } }
  }, { root: box, rootMargin: '300px 0px' });
  S.sizes.forEach((s, i) => {
    // 칸은 빈 div 하나(높이만) — 그림·번호는 보일 때 fillThumb 가 만듦 (1,000쪽 문서 DOM 줄이기, P19)
    const t = document.createElement('div');
    t.className = 'thumb';
    t.dataset.i = i;
    t.draggable = true;
    if (S.ann[i] && S.ann[i].bm) t.classList.add('bm'); // 북마크 (11/19)
    t._h = Math.round((THUMB_W * s.h) / s.w);
    t.style.minHeight = t._h + THUMB_N_H + THUMB_PAD + 'px';
    t._drawn = false;
    box.appendChild(t);
    io.observe(t);
  });
  refreshMarks();
}
const THUMB_N_H = 19; // 번호 줄 높이(.thumb .n: 12px 글자 + 위 4px)
const THUMB_PAD = 8; // .thumb 안쪽 여백 위아래 4px (고른 쪽 바탕이 보이게 — styles.css #thumbs)
/** 썸네일 칸 안쪽(그림·번호)을 만듦 */
function fillThumb(t) {
  if (t.firstChild) return;
  // 미리보기 그림(압축된 것)을 그대로 씀 — 썸네일마다 캔버스를 따로 들지 않음
  const c = document.createElement('img');
  c.className = 'thumb-img';
  c.alt = ''; c.draggable = false; c.decoding = 'async';
  c.style.width = THUMB_W + 'px';
  c.style.height = t._h + 'px';
  t.appendChild(c);
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = +t.dataset.i + 1;
  t.appendChild(n);
}
// 썸네일 리스너는 쪽마다가 아니라 box 한 곳에 위임 (P19)
const thumbOf = (e) => { const t = e.target.closest && e.target.closest('.thumb'); return t && t.parentNode === box ? t : null; };
box.addEventListener('click', (e) => { const t = thumbOf(e); if (t) onClick(e, +t.dataset.i); });
box.addEventListener('dragstart', (e) => { const t = thumbOf(e); if (t) onDragStart(e, +t.dataset.i); });
box.addEventListener('dragover', (e) => { const t = thumbOf(e); if (t) onDragOver(e, t); });
box.addEventListener('dragleave', (e) => { const t = thumbOf(e); if (t) t.classList.remove('drop-before', 'drop-after'); });
box.addEventListener('drop', (e) => { const t = thumbOf(e); if (t) onDrop(e, t, +t.dataset.i); });

// 아이패드(네이티브 문서 화면): 쪽 그림은 네이티브가 그리므로, 쪽 띠는 작은 그림을 하나씩만 (넘기는 동안 큰 그림을 수백 장 그리며 화면과 다투지 않게)
const tUrls = new Map(); // 'docVersion:쪽' → objectURL
const tQ = [];
let tBusy = 0;
// 두 줄로, 가장 최근에 보이게 된 칸부터 (11/16): 큰 PDF 를 빨리 넘기면 지나간 칸이 앞을 막아 지금 보이는 칸이 한참 늦게 나오던 것.
// 기기 쪽은 한 번 그린 썸네일을 저장해 둬서 두 번째부터는 바로 옴
const T_LANES = 2;
const tFlight = new Set(); // 그리는 중인 쪽 (두 줄이 같은 쪽을 두 번 그리지 않게)
async function pumpThumbs() {
  if (tBusy >= T_LANES) return;
  tBusy++;
  try {
    while (tQ.length) {
      const t = tQ.pop(); // 나중에 들어온(지금 보이는) 칸부터
      if (!t._vis || !t.isConnected || !S.pdf) { t._drawn = false; continue; } // 지나간 썸네일은 건너뜀
      const i = +t.dataset.i, v = S.docVersion, key = v + ':' + i;
      let url = tUrls.get(key);
      if (!url) {
        if (tFlight.has(key)) { t._drawn = false; tQ.unshift(t); if (tQ.every((x) => tFlight.has(S.docVersion + ':' + x.dataset.i))) break; continue; } // 다른 줄이 그리는 중 → 뒤로
        tFlight.add(key);
        let b;
        try { b = await thumbBlob(i, THUMB_W * Math.min(2, window.devicePixelRatio || 1)).catch(() => null); } finally { tFlight.delete(key); }
        if (v !== S.docVersion) continue;
        if (!b) { t._drawn = false; const u = previewUrl(i) || (await ensurePreview(i)); if (u) paintThumb(t, u); continue; }
        url = URL.createObjectURL(b); tUrls.set(key, url);
      }
      paintThumb(t, url);
    }
  } finally { tBusy--; if (!tBusy) prefetchSoon(); }
}
// 쉬는 동안 보이는 칸 앞뒤 썸네일을 미리 (아이패드, 11/16) — 하나씩, 쪽 목록이 열려 있고 그릴 칸이 없을 때만. 기기가 저장해 두므로 다음 넘김은 바로
let preT = 0, preV = -1, preDone = new Set();
function prefetchSoon() {
  clearTimeout(preT);
  if (!ND()) return;
  preT = setTimeout(async () => {
    if (!S.pdf || tBusy || tQ.length || box.offsetParent === null) return;
    if (preV !== S.docVersion) { preV = S.docVersion; preDone = new Set(); }
    const vis = [...box.children].filter((t) => t._vis).map((t) => +t.dataset.i);
    if (!vis.length) return;
    const lo = Math.min(...vis), hi = Math.max(...vis), N = S.sizes.length, v = S.docVersion;
    const order = [];
    for (let d = 1; d <= 40; d++) { if (hi + d < N) order.push(hi + d); if (lo - d >= 0 && (d <= 15 || hi + d >= N)) order.push(lo - d); }
    for (const i of order) {
      if (tBusy || tQ.length || v !== S.docVersion || box.offsetParent === null) return; // 사용자가 다시 넘기면 그만 (다음 쉴 때 이어서)
      const key = v + ':' + i;
      if (tUrls.has(key) || preDone.has(key)) continue;
      preDone.add(key);
      const b = await thumbBlob(i, THUMB_W * Math.min(2, window.devicePixelRatio || 1)).catch(() => null);
      if (b && v === S.docVersion && !tUrls.has(key)) { tUrls.set(key, URL.createObjectURL(b)); const t = box.children[i]; if (t && t._vis && t.firstChild) paintThumb(t, tUrls.get(key)); }
    }
  }, 1500);
}
async function drawThumb(t) {
  if (t._drawn || !S.pdf) return;
  t._drawn = true;
  if (ND()) { tQ.push(t); pumpThumbs(); return pumpThumbs(); } // 두 줄 다 깨움
  const i = +t.dataset.i;
  const v = S.docVersion;
  // 보기 화면이 만들어 둔 미리보기 그림을 그대로 씀 (같은 쪽을 두 번 그리지 않음)
  const url = previewUrl(i) || (await ensurePreview(i));
  if (v !== S.docVersion) return;
  if (!url) { t._drawn = false; return; }
  paintThumb(t, url);
}

// 쪽 그림 위에 그 쪽 필기도 같이 (11/19) — 필기가 있는 쪽은 덧그린 그림이 준비되면 그것으로
function paintThumb(t, url) {
  const c = $('img', t);
  if (!c) return;
  t._base = url;
  const i = +t.dataset.i;
  if (!inkSig(i)) { if (c.getAttribute('src') !== url) c.src = url; return; }
  withInk(i, url).then((u) => { if (t._base !== url || !t.isConnected) return; if (c.getAttribute('src') !== u) c.src = u; });
}
// 필기가 바뀌면 보이는 썸네일만 다시 (쓰는 동안은 기다렸다가 한 번에)
onInkChange((pages) => {
  const list = pages ? pages.map((i) => box.children[i]).filter(Boolean) : [...box.children];
  for (const t of list) if (t._vis && t._base) paintThumb(t, t._base);
});

on('preview', (i) => {
  const t = box.children[i];
  const url = previewUrl(i);
  if (t && url && t.firstChild) { t._drawn = true; paintThumb(t, url); } // 안 만든 칸은 보일 때 그림
});
// 안 보이는 창에서 미리보기를 버렸으면 썸네일도 다시 그리게
on('previews-dropped', () => {
  for (const t of box.children) {
    const url = previewUrl(+t.dataset.i), c = $('img', t);
    if (!url && c) { c.removeAttribute('src'); t._drawn = false; }
  }
  io && box.querySelectorAll('.thumb').forEach((t) => { io.unobserve(t); io.observe(t); });
});

// 쪽을 넘길 때마다 칸 전부(1,000쪽이면 1,000칸)를 돌지 않게, 직전 표시를 기억해 바뀐 칸만 고침
let markCur = -1, markSel = new Set();
const markSet = (i, cls, on) => { const t = box.children[i]; if (t) { t.classList.toggle(cls, on); perfCount('mark'); } };
export function refreshMarks() {
  if (markCur !== S.current) {
    if (markCur >= 0) markSet(markCur, 'current', false);
    markSet(S.current, 'current', true);
    markCur = S.current;
  }
  const sel = S.selected;
  for (const i of markSel) if (!sel.has(i)) markSet(i, 'selected', false);
  for (const i of sel) if (!markSel.has(i)) markSet(i, 'selected', true);
  markSel = new Set(sel);
  sideLabels();
  paintPick();
}

on('current', () => {
  refreshMarks();
  const t = box.children[S.current];
  if (t) {
    const r = t.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) t.scrollIntoView({ block: 'nearest' });
  }
});

// 보통 클릭은 그 쪽으로 가기만 (고른 쪽은 비움 — 예전엔 누른 쪽이 '고름'으로 남아 나중에 삭제·회전이 엉뚱한 쪽에 됐음)
// ⌘/Ctrl 클릭: 하나씩 더하고 빼기 · ⇧클릭: 기준점(마지막 ⌘클릭, 없으면 지금 쪽)부터 그 쪽까지
function onClick(e, i) {
  if (pick && !e.shiftKey) {
    if (S.selected.has(i)) S.selected.delete(i); else S.selected.add(i);
    anchor = i;
  } else if (e.ctrlKey || e.metaKey) {
    if (S.selected.has(i)) S.selected.delete(i); else S.selected.add(i);
    anchor = i;
  } else if (e.shiftKey) {
    const a0 = anchor != null && anchor < S.sizes.length ? anchor : S.current;
    const [a, b] = [Math.min(a0, i), Math.max(a0, i)];
    S.selected = new Set();
    for (let k = a; k <= b; k++) S.selected.add(k);
  } else {
    S.selected = new Set();
    anchor = null;
    scrollToPage(i);
  }
  refreshMarks();
}
on('docloaded', () => { anchor = null; });
on('bookmarks', () => { for (const t of box.children) t.classList.toggle('bm', !!(S.ann[+t.dataset.i] && S.ann[+t.dataset.i].bm)); paintPick(); });

// 쪽 목록 단추 툴팁에 '무엇에' 하는지 (고른 쪽이 없으면 지금 쪽)
const pagesText = (idx) => (idx.length === 1 ? `${idx[0] + 1}쪽` : idx.length <= 4 ? idx.map((i) => i + 1).join('·') + '쪽' : `${idx.length}쪽 (${idx[0] + 1}~${idx[idx.length - 1] + 1}쪽 중)`);
const BASE_TITLES = {};
function sideLabels() {
  if (!S.pdf) return;
  const idx = targetPages();
  const what = pagesText(idx);
  for (const [act, t] of Object.entries(BASE_TITLES)) {
    const b = document.querySelector(`#sidebar .side-tools [data-act=${act}]`);
    if (b) b.title = `${what} ${t}`;
  }
}
on('docloaded', () => setTimeout(sideLabels, 0));
// 삭제: 무엇을 지우는지 먼저 묻기 ('3·4쪽 삭제할까요?') — 고르기 막대·쪽 메뉴에서
export async function askDelete() {
  if (!S.pdf || !window.__app || !window.__app.pageOps) return;
  const idx = targetPages();
  const ask = window.native && window.native.confirm;
  if (ask) {
    const z = window.native.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z';
    const r = await ask({ message: `${pagesText(idx)}을 삭제할까요?`, detail: `${idx.length > 1 ? `고른 ${idx.length}쪽을 지워요. ` : ''}되돌리기(${z})로 다시 살릴 수 있어요.`, buttons: [`${idx.length}쪽 삭제`, '취소'] }).catch(() => 1);
    if (r !== 0) return;
  }
  window.__app.pageOps.delete();
}

// ---------- 고르기 (11/20) ----------
// 쪽 목록 [고르기] → 쪽을 터치할 때마다 고름/뺌 (아이패드엔 Ctrl·Shift 가 없어서). 아래 막대로 고른 쪽만 필기 지우기·내보내기·북마크·복제·회전·삭제
let pick = false, pickPath = null;
const side = document.getElementById('sidebar');
const pickBar = side && side.querySelector('.side-pick');
export const pickOn = () => pick;
export function setPick(on) {
  on = !!on && !!S.pdf;
  if (on === pick) return paintPick();
  pick = on; pickPath = on ? S.path : null;
  if (!on) { S.selected = new Set(); anchor = null; }
  else if (S.selected.size === 0 && S.pdf) { S.selected = new Set(); }
  side.classList.toggle('pick', pick);
  if (pickBar) pickBar.hidden = !pick;
  for (const b of side.querySelectorAll('.side-tools [data-act=pick]')) { b.classList.toggle('on', pick); b.setAttribute('aria-pressed', String(pick)); }
  refreshMarks();
  window.dispatchEvent(new Event('lego-layout')); // 아이패드 손가락 분배 다시
}
function paintPick() {
  if (!pickBar || !pick) return;
  const n = [...S.selected].filter((i) => i < S.sizes.length).length;
  pickBar.querySelector('.sp-n').textContent = `${n}쪽 고름`; // 안내('쪽을 고르세요')는 아이패드 옆 칸에서 잘렸음 — 0쪽부터 셈
  const all = n && n === S.sizes.length;
  const ab = pickBar.querySelector('.sp-all'); ab.textContent = all ? '해제' : '모두'; // '모두 빼기'는 아이패드 옆 칸에서 '2쪽 고름'을 잘라 먹었음
  for (const b of pickBar.querySelectorAll('.sp-a')) b.disabled = !n;
  const bm = pickBar.querySelector('[data-pa=bookmark] span');
  if (bm) bm.textContent = n && [...S.selected].every((i) => S.ann[i] && S.ann[i].bm) ? '북마크 빼기' : '북마크';
}
if (pickBar) {
  pickBar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('sp-done')) return setPick(false);
    if (b.classList.contains('sp-all')) {
      const all = S.selected.size === S.sizes.length;
      S.selected = all ? new Set() : new Set(S.sizes.map((_, i) => i));
      return refreshMarks();
    }
    const act = b.dataset.pa;
    if (!act || !S.selected.size) return;
    const ops = window.__app && window.__app.pageOps;
    if (act === 'clearink') return window.__clearInk && window.__clearInk.ask('sel');
    if (act === 'delete') return askDelete();
    if (ops && ops[act]) ops[act]();
  });
}
side && side.querySelector('.side-tools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'pick') { e.stopPropagation(); setPick(!pick); }
  else if (b.dataset.act === 'addpage') { e.stopPropagation(); if (S.pdf && window.__pageadd) window.__pageadd.openAddPage(b); }
});
// 다른 문서를 열면 고르기를 끔 (쪽 편집 뒤 다시 읽는 건 그대로)
on('docloaded', () => { if (pick && S.path !== pickPath) setPick(false); else paintPick(); });
document.addEventListener('keydown', (e) => { if (pick && e.key === 'Escape' && !(e.target && e.target.closest && e.target.closest('input, textarea, [contenteditable]')) && !document.querySelector('dialog[open], .pa-pop, .pa-menu')) { setPick(false); } });
window.__side = { askDelete, setPick, pickOn, refresh: () => refreshMarks() };
// 쪽 목록을 끄거나(\\) 수업 모드로 들어가면 고르기도 끝냄 — 안 보이는 채로 고른 쪽이 남아 다른 동작이 그 쪽에 되지 않게
new MutationObserver(() => { if (pick && (document.body.classList.contains('no-side') || document.body.classList.contains('cm-pages'))) setPick(false); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

let dragList = [];
function onDragStart(e, i) {
  dragList = S.selected.has(i) ? [...S.selected] : [i];
  if (!S.selected.has(i)) { S.selected = new Set([i]); refreshMarks(); }
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/x-page', String(i));
}
function onDragOver(e, t) {
  if (!dragList.length) return;
  e.preventDefault();
  const r = t.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  t.classList.toggle('drop-after', after);
  t.classList.toggle('drop-before', !after);
}
function onDrop(e, t, i) {
  e.preventDefault();
  e.stopPropagation();
  const after = t.classList.contains('drop-after');
  t.classList.remove('drop-before', 'drop-after');
  if (!dragList.length) return;
  const target = after ? i + 1 : i;
  const list = dragList;
  dragList = [];
  handlers.move && handlers.move(list, target);
}
box.addEventListener('dragend', () => { dragList = []; $$('.thumb', box).forEach((t) => t.classList.remove('drop-before', 'drop-after')); });

/** 편집 대상 페이지: 선택이 있으면 선택, 없으면 현재 페이지 */
export function targetPages() {
  const sel = [...S.selected].filter((i) => i < S.sizes.length).sort((a, b) => a - b);
  return sel.length ? sel : [S.current];
}
