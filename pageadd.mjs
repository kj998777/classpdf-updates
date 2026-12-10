// 쪽 추가 창 + 쪽 목록 꾹 누르기 메뉴 (11/18)
// - '쪽 추가' 단추: 종이(같은 종이·무지·줄·모눈…·내 양식) · 크기(지금 쪽과 같게·A4…, 세로/가로) · 종이 색 · 넣을 곳(뒤·앞·맨 끝) · 장 수
//   고른 것은 다음에도 그대로 (localStorage 'addPageOpts', 장 수는 늘 1부터)
// - 쪽 목록: 꾹 누르기(손가락·펜슬) · 오른쪽 클릭 → 복제 · 쪽 추가… · 회전 · 내보내기 · 삭제
import { S, on } from './core.mjs';
import { KINDS, SIZES, BGS } from './lib/paper.mjs';
import { el, ls } from './lib/dom.mjs';
import { listTemplates } from './newnote.mjs';
import { refreshMarks } from './sidebar.mjs';

const KEY = 'addPageOpts';
const DEF = { kind: 'same', tpl: '', size: 'same', orient: 'p', bg: 'white', where: 'after' };
const load = () => ({ ...DEF, ...ls.get(KEY, {}) });
const keep = (o) => { try { const { n, ...rest } = o; localStorage.setItem(KEY, JSON.stringify(rest)); } catch {} };
const BG_NAMES = { white: '흰색', cream: '크림', dark: '어둡게' };
const app = () => window.__app;

// ---------- 쪽 추가 창 ----------
let pop = null, offDown = null;
export function closeAddPage() {
  if (pop) { pop.remove(); pop = null; }
  if (offDown) { document.removeEventListener('pointerdown', offDown, true); document.removeEventListener('keydown', offDown, true); offDown = null; }
}

/** anchor 옆에 쪽 추가 창. at: {x,y} 를 주면 그 자리에 (쪽 목록 메뉴에서) · where 를 주면 넣을 곳을 그걸로 시작 */
export async function openAddPage(anchor, { at, where } = {}) {
  const again = pop && pop._anchor === anchor && !at;
  closeAddPage();
  if (again || !S.pdf) return;
  const o = { ...load(), n: 1, ...(where ? { where } : {}) };
  const tpls = await listTemplates().catch(() => []);
  if (o.kind === 'tpl' && !tpls.some((t) => t.name === o.tpl)) { o.kind = 'same'; o.tpl = ''; }
  const me = el('div', 'rfix pa-pop'); me._anchor = anchor; me.setAttribute('role', 'dialog'); me.setAttribute('aria-label', '쪽 추가');
  pop = me;
  const chip = (label, on, fn, extra = '') => { const b = el('button', 'pa-chip' + (on ? ' on' : '') + extra, label); b.type = 'button'; b.setAttribute('aria-pressed', String(!!on)); b.onclick = () => { fn(); build(); }; return b; };
  const row = (title, kids, cls = '') => { const r = el('div', 'pa-row' + cls); r.append(el('div', 'pa-t', title)); const c = el('div', 'pa-chips'); c.append(...kids); r.append(c); return r; };
  const build = () => {
    me.replaceChildren();
    me.append(el('div', 'rfix-head', '쪽 추가'));
    // 종이
    const kinds = [chip('같은 종이', o.kind === 'same', () => { o.kind = 'same'; })];
    for (const [k, name] of KINDS) kinds.push(chip(name, o.kind === k, () => { o.kind = k; }));
    for (const t of tpls) kinds.push(chip(t.name, o.kind === 'tpl' && o.tpl === t.name, () => { o.kind = 'tpl'; o.tpl = t.name; }, ' tpl'));
    me.append(row('종이', kinds));
    // 크기 · 방향 (내 양식은 양식 크기 그대로)
    if (o.kind !== 'tpl') {
      const sizes = [chip('지금 쪽과 같게', o.size === 'same', () => { o.size = 'same'; })];
      for (const [k, name] of SIZES) sizes.push(chip(name, o.size === k, () => { o.size = k; }));
      me.append(row('크기', sizes));
      if (o.size !== 'same') me.append(row('방향', [chip('세로', o.orient !== 'l', () => { o.orient = 'p'; }), chip('가로', o.orient === 'l', () => { o.orient = 'l'; })]));
    }
    // 종이 색 (같은 종이·내 양식은 그대로)
    if (o.kind !== 'same' && o.kind !== 'tpl') me.append(row('종이 색', Object.keys(BGS).map((k) => chip(BG_NAMES[k] || k, o.bg === k, () => { o.bg = k; }))));
    // 넣을 곳
    const pg = (S.current | 0) + 1;
    me.append(row('넣을 곳', [
      chip(`${pg}쪽 뒤`, o.where === 'after', () => { o.where = 'after'; }),
      chip(`${pg}쪽 앞`, o.where === 'before', () => { o.where = 'before'; }),
      chip('맨 끝', o.where === 'end', () => { o.where = 'end'; }),
    ]));
    // 장 수
    const cnt = el('div', 'pa-cnt');
    const minus = el('button', 'pa-chip', '−'); minus.type = 'button'; minus.setAttribute('aria-label', '한 장 덜');
    const num = el('input', 'pa-n'); Object.assign(num, { type: 'number', min: 1, max: 50, value: o.n, inputMode: 'numeric' }); num.setAttribute('aria-label', '장 수');
    const plus = el('button', 'pa-chip', '+'); plus.type = 'button'; plus.setAttribute('aria-label', '한 장 더');
    const setN = (v) => { o.n = Math.max(1, Math.min(50, v | 0 || 1)); num.value = o.n; go.textContent = o.n > 1 ? `${o.n}쪽 넣기` : '넣기'; };
    minus.onclick = () => setN(o.n - 1); plus.onclick = () => setN(o.n + 1);
    num.onchange = () => setN(+num.value);
    num.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); setN(+num.value); go.click(); } if (e.key === 'Escape') closeAddPage(); });
    cnt.append(minus, num, plus, el('span', 'pa-unit', '장'));
    const r = el('div', 'pa-row'); r.append(el('div', 'pa-t', '장 수'), cnt); me.append(r);
    const go = el('button', 'rfix-btn pri pa-go', '넣기'); go.type = 'button';
    go.onclick = async () => {
      const opts = { ...o };
      keep(opts); closeAddPage();
      const A = app(); if (A && A.pageOps && A.pageOps.addWith) await A.pageOps.addWith(opts);
    };
    setN(o.n);
    me.append(go);
    // 다른 PDF 뒤에 합치기 (11/20: 쪽 목록 도구 칸에서 이리로)
    const ap = el('button', 'pa-link', '다른 PDF를 뒤에 합치기…'); ap.type = 'button'; ap.dataset.pa = 'append';
    ap.onclick = async () => { closeAddPage(); const A = app(); if (A && A.pageOps && A.pageOps.append) await A.pageOps.append(); };
    me.append(ap);
    place();
  };
  const place = () => {
    if (!me.isConnected) return;
    const w = me.offsetWidth, h = me.offsetHeight;
    let x, y;
    if (at) { x = at.x + 12; y = at.y + 12; } else { const r = anchor.getBoundingClientRect(); x = r.left + r.width / 2 - w / 2; y = r.bottom + 8; if (y + h > innerHeight - 8) y = r.top - h - 8; }
    me.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px';
    me.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  };
  document.body.appendChild(me);
  build();
  offDown = (e) => {
    if (e.type === 'keydown') { if (e.key === 'Escape') { e.stopPropagation(); closeAddPage(); } else if (e.key === 'Enter' && !e.target.closest('input')) { e.preventDefault(); const g = me.querySelector('.pa-go'); if (g) g.click(); } return; }
    if (!me.contains(e.target) && !(anchor && anchor.contains && anchor.contains(e.target))) closeAddPage();
  };
  setTimeout(() => { if (pop === me) { document.addEventListener('pointerdown', offDown, true); document.addEventListener('keydown', offDown, true); } }, 0);
}

// ---------- 쪽 목록 메뉴 (꾹 누르기 · 오른쪽 클릭) ----------
let menu = null, menuOff = null, menuAt = 0;
export function closePageMenu() {
  if (menu) { menu.remove(); menu = null; }
  if (menuOff) { document.removeEventListener('pointerdown', menuOff, true); document.removeEventListener('keydown', menuOff, true); menuOff = null; }
}

on('docloaded', closePageMenu); on('docclosed', closePageMenu); // 메뉴를 띄운 채 탭을 바꾸면(⌘1) 옛 쪽 번호로 새 문서를 복제·삭제하던 것

/** i 쪽 메뉴. 그 쪽이 고른 쪽들 가운데 하나면 고른 쪽 전부에, 아니면 그 쪽만 */
export function openPageMenu(i, at, thumb) {
  closePageMenu(); closeAddPage();
  if (!S.pdf || !(i >= 0 && i < S.sizes.length)) return;
  // 고르기 중(쪽 목록 [고르기])이면 꾹 누른 쪽도 고른 쪽에 더함 (고른 것을 지우지 않게)
  const picking = !!(window.__side && window.__side.pickOn());
  if (picking && !S.selected.has(i)) { S.selected.add(i); refreshMarks(); }
  const multi = S.selected.has(i) && S.selected.size > 1;
  if (!multi && !picking) { S.selected = new Set([i]); S.current = i; refreshMarks(); }
  const list = multi ? [...S.selected].filter((x) => x < S.sizes.length).sort((a, b) => a - b) : [i];
  const what = list.length > 1 ? `고른 ${list.length}쪽` : `${i + 1}쪽`;
  const A = app(); const ops = A && A.pageOps;
  if (!ops) return;
  const m = el('div', 'rfix pa-menu'); m.setAttribute('role', 'menu');
  m.append(el('div', 'rfix-head', what));
  const item = (label, fn, cls = '') => { const b = el('button', 'rfix-btn' + cls, label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.onclick = () => { closePageMenu(); fn(); }; m.append(b); return b; };
  item('복제', () => ops.duplicate(list)).dataset.pm = 'duplicate';
  const bmOn = list.every((x) => S.ann[x] && S.ann[x].bm);
  item(bmOn ? '북마크 빼기' : '북마크', () => ops.bookmark(list)).dataset.pm = 'bookmark';
  item('쪽 추가…', () => { S.current = list[list.length - 1]; openAddPage(thumb || document.body, { at, where: 'after' }); }).dataset.pm = 'add';
  item('시계방향 회전', () => ops.rotate()).dataset.pm = 'rotate';
  item('내보내기 (새 PDF)', () => ops.extract()).dataset.pm = 'extract';
  // 삭제는 쪽 목록 삭제 단추와 같은 확인 창을 거침
  item('삭제…', () => { const ask = window.__side && window.__side.askDelete; if (ask) ask(); else ops.delete(); }, ' pa-danger').dataset.pm = 'delete';
  document.body.appendChild(m);
  menu = m; menuAt = Date.now();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.x + 12)) + 'px';
  m.style.top = Math.max(8, Math.min(innerHeight - h - 8, at.y + 12)) + 'px';
  menuOff = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !m.contains(e.target)) closePageMenu(); };
  setTimeout(() => { if (menu === m) { document.addEventListener('pointerdown', menuOff, true); document.addEventListener('keydown', menuOff, true); } }, 0);
}

/** 쪽 목록에 꾹 누르기·오른쪽 클릭 걸기 (한 번) */
export function setupPageMenu() {
  const box = document.getElementById('thumbs');
  if (!box || box._pm) return;
  box._pm = true;
  const HOLD = 450, SLOP = 8;
  let t = 0, start = null, fired = false;
  const cancel = () => { clearTimeout(t); t = 0; start = null; };
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return; // 마우스는 오른쪽 클릭
    const th = e.target.closest('.thumb'); if (!th) return;
    fired = false; start = { x: e.clientX, y: e.clientY, i: +th.dataset.i, th };
    clearTimeout(t);
    t = setTimeout(() => { if (!start) return; fired = true; const s = start; cancel(); if (navigator.vibrate) try { navigator.vibrate(10); } catch {} openPageMenu(s.i, { x: s.x, y: s.y }, s.th); }, HOLD);
  });
  box.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) box.addEventListener(ev, cancel);
  // 꾹 누른 뒤 손을 떼면 오는 클릭은 쪽 넘기기로 쓰지 않음
  box.addEventListener('click', (e) => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
  // 메뉴가 떠 있는 동안 끌기(순서 바꾸기)는 시작하지 않음 — 아이패드는 꾹 누르면 끌기도 같이 시작하려 함
  box.addEventListener('dragstart', (e) => { cancel(); if (menu && Date.now() - menuAt < 1500) { e.preventDefault(); e.stopPropagation(); } }, true);
  box.addEventListener('contextmenu', (e) => {
    const th = e.target.closest('.thumb'); if (!th) return;
    e.preventDefault(); cancel();
    openPageMenu(+th.dataset.i, { x: e.clientX, y: e.clientY }, th);
  });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupPageMenu); else setupPageMenu();
}
if (typeof window !== 'undefined') window.__pageadd = { openAddPage, closeAddPage, openPageMenu, closePageMenu, opts: load };
