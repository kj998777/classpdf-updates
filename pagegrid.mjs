// 북마크 + 쪽 크게 보기 (11/19)
// - 북마크: 쪽마다 표시(S.ann[i].bm) — 필기와 같이 저장·동기화. 위 막대 단추·쪽 목록·쪽 메뉴·⌘D 로 켜고 끔
// - 쪽 크게 보기: 쪽 목록을 화면 가득 격자로 (크기 조절 · 전체/북마크/테이프 있는 쪽 · 터치 = 그 쪽으로 · 꾹 = 쪽 메뉴)
import { S, toast, annChanged, emit, on } from './core.mjs';
import { scrollToPage, previewUrl, ensurePreview, thumbBlob } from './viewer.mjs';
import { isClassMode, classGotoPage } from './classmode.mjs';
import { el } from './lib/dom.mjs';
import { withInk, onInkChange } from './thumbink.mjs';

// ---------- 북마크 ----------
export const isBm = (i) => !!(S.ann && S.ann[i] && S.ann[i].bm);
export const bmPages = () => (S.ann || []).map((a, i) => (a && a.bm ? i : -1)).filter((i) => i >= 0);
/** list 쪽들의 북마크를 켜고 끔 — 하나라도 꺼져 있으면 모두 켬, 모두 켜져 있으면 모두 끔 */
export function toggleBm(list) {
  if (!S.pdf || !S.ann) return;
  const idx = (Array.isArray(list) && list.length ? list : [S.current]).filter((i) => i >= 0 && i < S.ann.length);
  if (!idx.length) return;
  const onAll = idx.every(isBm);
  for (const i of idx) { if (onAll) delete S.ann[i].bm; else S.ann[i].bm = 1; }
  annChanged(idx);
  emit('bookmarks');
  const what = idx.length > 1 ? `${idx.length}쪽` : `${idx[0] + 1}쪽`;
  toast(onAll ? `${what} 북마크를 뺐어요` : `${what}을 북마크했어요`);
}
/** 다음·이전 북마크로 (dir 1 / -1). 없으면 알림 */
export function gotoBm(dir = 1) {
  const b = bmPages();
  if (!b.length) { toast('북마크한 쪽이 없어요 — 위 막대의 북마크 단추나 쪽 목록에서 꾹 눌러 추가해요'); return; }
  const cur = S.current | 0;
  const t = dir > 0 ? b.find((i) => i > cur) ?? b[0] : [...b].reverse().find((i) => i < cur) ?? b[b.length - 1];
  go(t);
}
const go = (i) => { if (isClassMode()) classGotoPage(i); else scrollToPage(i, true); };

// 위 막대 단추 켜짐 표시 (지금 쪽이 북마크면 채워진 모양)
function paintBtn() {
  for (const b of document.querySelectorAll('[data-act=bookmark]')) {
    const onNow = S.pdf ? isBm(S.current) : false;
    b.classList.toggle('on', onNow);
    b.setAttribute('aria-pressed', String(onNow));
  }
}
on('current', paintBtn); on('bookmarks', paintBtn); on('docloaded', paintBtn);

// ---------- 쪽 크게 보기 ----------
const SZ_KEY = 'pageGridSize';
const SIZES = [[150, '작게'], [220, '보통'], [320, '크게']];
let gridPath = null, root = null, grid = null, io = null, filter = 'all', urls = new Map(), q = [], busy = 0, gen = 0;
const sizeNow = () => { try { const v = +localStorage.getItem(SZ_KEY); return SIZES.some(([w]) => w === v) ? v : 220; } catch { return 220; } };
export const gridOpen = () => !!(root && !root.hidden);

function build() {
  root = el('div', 'pgrid'); root.id = 'pagegrid'; root.hidden = true;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', '쪽 크게 보기');
  const head = el('div', 'pg-h');
  head.append(el('b', 'pg-t', '쪽'), el('span', 'pg-n'));
  const filt = el('div', 'pg-seg pg-filter');
  for (const [k, l] of [['all', '전체'], ['bm', '북마크'], ['tape', '테이프 있는 쪽']]) {
    const b = el('button', '', l); b.type = 'button'; b.dataset.f = k;
    b.onclick = () => { filter = k; draw(); };
    filt.appendChild(b);
  }
  const size = el('div', 'pg-seg pg-size');
  for (const [w, l] of SIZES) {
    const b = el('button', '', l); b.type = 'button'; b.dataset.w = String(w);
    b.onclick = () => { try { localStorage.setItem(SZ_KEY, String(w)); } catch {} draw(); };
    size.appendChild(b);
  }
  const x = el('button', 'pg-x'); x.type = 'button'; x.setAttribute('aria-label', '닫기 (Esc)'); x.title = '닫기 (Esc)';
  x.innerHTML = '<svg><use href="#i-close"/></svg>';
  x.onclick = closeGrid;
  head.append(el('span', 'pg-sp'), filt, size, x);
  grid = el('div', 'pg-grid');
  root.append(head, grid);
  document.body.appendChild(root);
  // 터치 = 그 쪽으로, 리본 = 북마크 켜고 끄기, 꾹·오른쪽 클릭 = 쪽 메뉴
  grid.addEventListener('click', (e) => {
    if (held) { held = false; return; }
    const card = e.target.closest('.pg-card'); if (!card) return;
    const i = +card.dataset.i;
    if (e.target.closest('.pg-bm')) { e.stopPropagation(); toggleBm([i]); return; }
    closeGrid(); go(i);
  });
  let t = 0, start = null, held = false;
  const cancel = () => { clearTimeout(t); start = null; };
  grid.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const card = e.target.closest('.pg-card'); if (!card || e.target.closest('.pg-bm')) return;
    held = false; start = { x: e.clientX, y: e.clientY, i: +card.dataset.i, card };
    clearTimeout(t);
    t = setTimeout(() => { if (!start) return; held = true; const s = start; cancel(); menuAt(s.i, s.x, s.y, s.card); }, 450);
  });
  grid.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) grid.addEventListener(ev, cancel);
  grid.addEventListener('contextmenu', (e) => { const card = e.target.closest('.pg-card'); if (!card) return; e.preventDefault(); cancel(); menuAt(+card.dataset.i, e.clientX, e.clientY, card); });
  document.addEventListener('keydown', (e) => { if (!gridOpen()) return; if (e.key === 'Escape' && !document.querySelector('.pa-menu, .pa-pop')) { e.preventDefault(); e.stopPropagation(); closeGrid(); } }, true);
}
function menuAt(i, x, y, card) {
  const P = window.__pageadd;
  if (P && P.openPageMenu) P.openPageMenu(i, { x, y }, card);
}
const hasTape = (i) => (S.ann[i] && (S.ann[i].strokes || []).some((s) => s && s.tool === 'tape'));

function draw() {
  if (!root || !S.pdf) return;
  gen++;
  if (io) io.disconnect();
  q.length = 0;
  const W = sizeNow();
  root.style.setProperty('--pg-w', W + 'px');
  for (const b of root.querySelectorAll('.pg-filter button')) b.classList.toggle('on', b.dataset.f === filter);
  for (const b of root.querySelectorAll('.pg-size button')) b.classList.toggle('on', +b.dataset.w === W);
  const N = S.sizes.length;
  const list = [];
  for (let i = 0; i < N; i++) if (filter === 'all' || (filter === 'bm' && isBm(i)) || (filter === 'tape' && hasTape(i))) list.push(i);
  root.querySelector('.pg-n').textContent = filter === 'all' ? `${N}쪽` : `${list.length} / ${N}쪽`;
  const frag = document.createDocumentFragment();
  // 화면에서 멀어진 칸은 그림을 내려놓음 (11/23): 774쪽을 다 훑으면 풀린 그림이 칸마다 ~1MB 씩 수백 MB 쌓였음 — 다시 보이면 기억해 둔 주소로 바로
  io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      const c = en.target, im = c.querySelector('img');
      c._vis = en.isIntersecting;
      if (en.isIntersecting) { if (c._shown && im && !im.getAttribute('src')) im.src = c._shown; want(c); }
      else if (c._shown && im) im.removeAttribute('src');
    }
  }, { root: grid, rootMargin: '150% 0px' }); // 위아래 한 화면 반은 미리 그려 둠 (11/23 저녁: 400px 는 넘길 때 빈칸이 보여 답답했음)
  for (const i of list) {
    const s = S.sizes[i];
    const card = el('div', 'pg-card' + (i === S.current ? ' cur' : '') + (isBm(i) ? ' bm' : ''));
    card.dataset.i = String(i);
    card.tabIndex = 0;
    const img = el('img', 'pg-img'); img.alt = ''; img.draggable = false; img.decoding = 'async';
    // 기억해 둔 주소가 그새 풀렸으면(필기 미리보기 600장 넘어 지워짐) 빈칸으로 남지 않게 다시 그려 달라고 함 (11/25 검토)
    img.addEventListener('error', () => { if (!img.getAttribute('src') || (card._err = (card._err || 0) + 1) > 2) return; card._shown = null; card._asked = false; img.removeAttribute('src'); if (card._vis) want(card); });
    img.style.aspectRatio = `${s.w} / ${s.h}`;
    const rb = el('button', 'pg-bm'); rb.type = 'button'; rb.title = '북마크'; rb.setAttribute('aria-label', `${i + 1}쪽 북마크`);
    rb.innerHTML = '<svg><use href="#i-bookmark"/></svg>';
    const n = el('span', 'pg-num', String(i + 1));
    card.append(img, rb, n);
    frag.appendChild(card);
  }
  grid.replaceChildren(frag);
  if (!list.length) grid.appendChild(el('div', 'pg-empty', filter === 'bm' ? '북마크한 쪽이 없어요 — 쪽 왼쪽 위 리본을 누르면 북마크돼요' : '테이프로 가린 쪽이 없어요'));
  for (const c of grid.children) if (c.classList.contains('pg-card')) io.observe(c);
  // 지금 쪽이 보이게
  const cur = grid.querySelector('.pg-card.cur');
  if (cur) requestAnimationFrame(() => cur.scrollIntoView({ block: 'center' }));
}
function want(card) {
  if (card._asked) return;
  card._asked = true;
  q.push(card); pump();
}
// 기다리는 칸 중 화면 한가운데에 가장 가까운 것부터 (11/23 저녁: 예전엔 마지막에 들어온 것부터라 처음 열면 화면 아래 미리 그릴 칸부터 그렸음)
function nextCard() {
  const r = grid.getBoundingClientRect(), mid = (r.top + r.bottom) / 2;
  let bi = q.length - 1, bd = Infinity;
  for (let k = 0; k < q.length; k++) {
    const c = q[k]; if (!c.isConnected) { bi = k; bd = -1; break; }
    const b = c.getBoundingClientRect(), d = Math.abs((b.top + b.bottom) / 2 - mid);
    if (d < bd) { bd = d; bi = k; }
  }
  return q.splice(bi, 1)[0];
}
// 쪽 그림: 기기가 그려 주면(맥·아이패드) 그 크기로, 아니면 보기 화면 미리보기 그림
async function pump() {
  if (busy >= 4) return; // 저장해 둔 쪽 그림은 바로 오므로 넷까지 (기기 그리기 줄은 따로 둘)
  busy++;
  const g = gen;
  try {
    while (q.length && g === gen) {
      const card = nextCard();
      if (!card.isConnected) continue;
      // 빨리 넘겨 이미 지나간 쪽은 그리지 않음 (11/23: 국소해부학 OCR판을 쭉 넘기다 기기가 지나간 쪽까지 줄줄이 그리다 앱이 꺼짐) — 다시 보이면 그때 다시 요청
      if (!card._vis) { card._asked = false; continue; }
      const i = +card.dataset.i, W = sizeNow(), key = `${S.docVersion}:${i}:${W}`;
      let url = urls.get(key);
      if (!url) {
        const b = await thumbBlob(i, Math.round(W * Math.min(2, window.devicePixelRatio || 1))).catch(() => null);
        if (g !== gen) break;
        if (b) { url = URL.createObjectURL(b); urls.set(key, url); }
        else url = previewUrl(i) || (await ensurePreview(i).catch(() => null));
      }
      if (url && card.isConnected) {
        card._base = url;
        const u = await withInk(i, url); // 필기도 같이 (11/19)
        if (card.isConnected && card._base === url) { card._shown = u; if (card._vis) card.querySelector('img').src = u; }
      }
    }
  } finally {
    busy--;
    if (g !== gen && q.length) pump(); // 다시 그리기(크기·거르기·쪽 편집)로 옛 차례가 끊겼으면 새 칸들을 이어서 — 안 그러면 처음 보이는 칸이 빈칸으로 남음
  }
}
export function openGrid() {
  if (!S.pdf) return;
  if (!root) build();
  root.hidden = false;
  gridPath = S.path;
  document.body.classList.add('pg-open');
  draw();
  window.dispatchEvent(new Event('lego-layout')); // 아이패드 손가락 분배 다시
}
export function closeGrid() {
  if (!root || root.hidden) return;
  root.hidden = true;
  document.body.classList.remove('pg-open');
  gen++; q.length = 0; if (io) io.disconnect();
  window.dispatchEvent(new Event('lego-layout'));
}
export function toggleGrid() { if (gridOpen()) closeGrid(); else openGrid(); }
// 북마크·쪽이 바뀌면 열려 있는 격자도 고침
on('bookmarks', () => {
  if (!gridOpen()) return;
  if (filter === 'bm') return draw();
  for (const c of grid.querySelectorAll('.pg-card')) c.classList.toggle('bm', isBm(+c.dataset.i));
});
// 필기가 바뀌면 열려 있는 격자의 그 쪽 그림도 다시
onInkChange((pages) => {
  if (!gridOpen()) return;
  for (const c of grid.querySelectorAll('.pg-card')) {
    const i = +c.dataset.i;
    if (!c._base || (pages && !pages.includes(i))) continue;
    const base = c._base;
    withInk(i, base).then((u) => { if (c.isConnected && c._base === base) { c._shown = u; if (c._vis) c.querySelector('img').src = u; } });
  }
});
// 쪽 편집(복제·삭제·순서)도 문서를 다시 읽음 → 같은 문서면 격자를 다시 그림, 다른 문서면 닫음
on('docloaded', () => { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); if (gridOpen()) { if (S.path === gridPath) draw(); else closeGrid(); } });
if (typeof window !== 'undefined') window.__pagegrid = { open: openGrid, close: closeGrid, toggle: toggleGrid, isOpen: gridOpen, toggleBm, bmPages, gotoBm };
