// 파일 탭 (굿노트처럼): 위 막대에 열어 본 파일들이 탭으로 — 누르면 바로 그 파일로, × 로 닫기, 끌어서 순서 바꾸기
// 저장: localStorage 'docTabs' [{ path, name }] (최대 15개, 다시 열면 그대로). 탭을 바꾸면 판서는 이미 저장되어 있고, 마지막 본 쪽으로 열림
import { ls } from './lib/dom.mjs';
import { S, on, toast } from './core.mjs';
import { isClassMode } from './classmode.mjs';
import './shortcuts.mjs'; // 단축키 판(? · ⌘/)·보기 메뉴 동작

const KEY = 'docTabs';
const MAX = 15;
const box = () => document.getElementById('doc-tabs');
const base = (p) => String(p || '').split(/[\\/]/).pop().replace(/\.pdf$/i, '');
// 아이패드: 앱을 다시 설치·업데이트하면 앱 폴더 경로가 바뀌어서, 문서 폴더 기준 상대 경로로 저장
const IC = () => window.__iosCore;
const toStore = (p) => (IC() && IC().rel ? { rel: IC().rel(p) } : { path: p });
const fromStore = (t) => (t.rel != null && IC() && IC().abs ? IC().abs(t.rel) : t.path);
const loadTabs = () => { const a = ls.get(KEY, []); return Array.isArray(a) ? a.filter((t) => t && (t.path || t.rel != null)).map((t) => ({ path: fromStore(t), name: t.name })) : []; };
let tabs = IC() ? [] : loadTabs();
if (IC() && IC().ready) IC().ready.then(() => { tabs = loadTabs(); render(); }); // 아이패드: 문서 폴더 경로를 안 뒤에 읽기
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(tabs.map((t) => ({ ...toStore(t.path), name: t.name })))); } catch {} };
let switching = null, pendingTab = null, justDragged = false;
const nfc = (p) => String(p || '').normalize('NFC');

/** 탭 하나 실제로 열기. 데스크탑은 메인이 정하게(다른 창에 이미 열려 있으면 그 창을 앞으로 — B2), 아이패드·direct 는 이 창에서 바로 */
async function openOne(p, direct) {
  const ok = window.native && window.native.exists ? await window.native.exists(p).catch(() => true) : true;
  if (ok === false) { toast(`'${base(p)}' 파일이 없어요 (옮겼거나 지웠나요?) — 탭을 닫았어요`, true, 3500); tabs = tabs.filter((t) => t.path !== p); save(); render(); return; }
  const app = window.__app;
  if (!app || !app.openPath) return;
  if (direct || !window.native || window.native.platform === 'ios' || !window.native.openPaths) { await app.openPath(p); return; }
  await window.native.openPaths([p]);
  // 메인이 이 창에 'open-path' 를 보냈으면 그 열기가 끝날 때까지 기다림 (다른 창이 앞으로 왔으면 곧 끝)
  for (let k = 0; k < 15; k++) {
    const o = app.lastOpen && app.lastOpen();
    if (o && nfc(o.p) === nfc(p)) { await o.pr; return; }
    if (S.path && nfc(S.path) === nfc(p)) return;
    await new Promise((r) => setTimeout(r, 20));
  }
}
/** 탭 열기. 바꾸는 중에 또 누르면 기억해 두었다가 끝난 뒤 마지막 것을 엶 (B6) */
function openTab(p, direct = false) {
  if (!p) return Promise.resolve();
  if (switching) { pendingTab = p; return switching; }
  if (p === S.path) return Promise.resolve();
  pendingTab = p;
  switching = (async () => {
    try {
      while (pendingTab) {
        const next = pendingTab;
        pendingTab = null;
        if (next !== S.path) await openOne(next, direct);
      }
    } catch (e) { console.error(e); }
  })().finally(() => { switching = null; pendingTab = null; render(); });
  return switching;
}
// 닫은 탭 기억 (⌘⇧T·토스트 '되돌리기' 로 되살림) — 이 창에서만, 최근 20개
const closed = [];
const PLAT = () => (window.native && window.native.platform) || '';
const MAC = () => PLAT() === 'darwin' || PLAT() === 'ios'; // 글자 표기 (아이패드 키보드도 ⌘)
const KEY_REOPEN = () => (MAC() ? '⌘⇧T' : 'Ctrl+Shift+T');
/** 탭 닫기. undo: 닫은 뒤 '되돌리기' 단추 달린 토스트 */
export async function closeTab(p, { undo = false } = {}) {
  if (pendingTab === p) pendingTab = null;
  if (switching) await switching.catch(() => {}); // 바꾸는 중이면 끝난 뒤에 닫음 (예전엔 그냥 무시됐음)
  const i = tabs.findIndex((t) => t.path === p);
  if (i < 0) return false;
  try { if (window.__app && window.__app.viewMem && p !== S.path) window.__app.viewMem.delete(p); } catch {} // 닫은 탭의 되돌리기·바이트 기억은 버림 (메모리)
  if (p === S.path) {
    // 지금 탭: 옆 탭으로 먼저 옮긴 뒤(편집 저장 묻기에서 취소하면 그대로) 닫음 — 이 창에서 바로 엶
    const nb = tabs[i + 1] || tabs[i - 1];
    if (nb) { await openTab(nb.path, true); if (S.path === p) return false; }
    // 마지막 탭: 문서를 닫고 첫 화면(최근 문서)으로 — 편집 저장 묻기에서 취소하면 그대로
    else if (window.__app && window.__app.closeDoc) { if ((await window.__app.closeDoc()) === false) return false; }
  }
  const k = tabs.findIndex((t) => t.path === p);
  if (k < 0) return false;
  const [gone] = tabs.splice(k, 1);
  closed.push({ path: gone.path, name: gone.name, idx: k });
  if (closed.length > 20) closed.shift();
  save();
  render();
  if (undo) undoToast(gone);
  return true;
}
function undoToast(t) {
  toast(`'${t.name || base(t.path)}' 탭을 닫았어요 · ${KEY_REOPEN()}`, false, 4500);
  const el = document.getElementById('toast');
  if (!el) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'ex-reveal dtab-undo'; b.textContent = '되돌리기';
  b.onclick = () => { el.classList.remove('show'); reopenTab(); };
  el.append(' ', b);
  el.style.pointerEvents = 'auto';
  setTimeout(() => { el.style.pointerEvents = ''; }, 4500);
}
/** 마지막으로 닫은 탭 되살리기 (원래 자리에 넣고 엶) */
export function reopenTab() {
  while (closed.length) {
    const c = closed.pop();
    if (!tabs.some((t) => t.path === c.path)) {
      tabs.splice(Math.min(c.idx, tabs.length), 0, { path: c.path, name: c.name || base(c.path) });
      while (tabs.length > MAX) { const k = tabs.findIndex((t) => t.path !== S.path && t.path !== c.path); tabs.splice(k, 1); }
      save(); render();
    }
    return openTab(c.path);
  }
  toast('되살릴 닫은 탭이 없어요', false, 1500);
  return Promise.resolve();
}
/** ⌘W: 지금 탭 닫기 → 'tab'. 탭이 하나뿐이거나 없거나 수업 모드면 'window' (메인이 창을 닫음) */
export async function closeCurrent() {
  if (isClassMode() || !S.path || tabs.length <= 1 || !tabs.some((t) => t.path === S.path)) return 'window';
  await closeTab(S.path, { undo: true });
  return 'tab';
}
/** n번째(0부터) 탭으로. -1 은 마지막 */
function gotoTab(n) {
  if (!tabs.length) return;
  const t = n < 0 ? tabs[tabs.length - 1] : tabs[n];
  if (t) openTab(t.path);
}
function stepTab(d) {
  if (!tabs.length) return;
  const i = tabs.findIndex((t) => t.path === S.path);
  const n = tabs[(i + d + tabs.length) % tabs.length];
  if (n) openTab(n.path);
}
/** 다른 이름으로 저장: 탭도 새 이름으로 */
export function renameTab(from, to) {
  const t = tabs.find((q) => q.path === from);
  if (t) { t.path = to; t.name = base(to); } else tabs.push({ path: to, name: base(to) });
  lastActive = to; save(); setTimeout(render, 0);
}

function render() {
  const b = box();
  if (!b) return;
  b.replaceChildren();
  b.hidden = !tabs.length;
  b.classList.toggle('multi', tabs.length > 1); // 아이패드: 둘 이상이면 위 막대 아래 따로 한 줄 (ios.css)
  for (const t of tabs) {
    const on = t.path === S.path;
    const it = document.createElement('div');
    it.className = 'dtab' + (on ? ' on' : '');
    it.setAttribute('role', 'tab'); it.setAttribute('aria-selected', on ? 'true' : 'false');
    it.title = t.path;
    it.dataset.path = t.path;
    const n = document.createElement('span'); n.className = 'dtab-n'; n.dataset.noi18n = ''; n.textContent = t.name || base(t.path);
    const x = document.createElement('button'); x.type = 'button'; x.className = 'dtab-x btn xs icon'; x.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>'; x.setAttribute('aria-label', (t.name || base(t.path)) + ' 탭 닫기');
    x.title = '탭 닫기 (' + (MAC() ? '⌘W' : 'Ctrl+W') + ' · 가운데 클릭)';
    x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(t.path, { undo: true }); });
    it.append(n, x);
    it.addEventListener('click', () => { if (!justDragged) openTab(t.path); });
    // 가운데 클릭으로 닫기 (브라우저처럼) — 가운데 단추 누를 때 자동 스크롤이 켜지지 않게
    it.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    it.addEventListener('auxclick', (e) => { if (e.button !== 1) return; e.preventDefault(); e.stopPropagation(); closeTab(t.path, { undo: true }); });
    dragSort(it, t);
    b.appendChild(it);
  }
  // 아이패드 탭 줄 접기·펴기 (ios.css): 접으면 얇은 줄('열어 둔 파일 N개')만 남고 본문이 그만큼 넓어짐. 기억함(localStorage 'tabsFold')
  if (tabs.length > 1 && document.documentElement.classList.contains('ios')) {
    const folded = isFolded();
    b.classList.toggle('folded', folded);
    const f = document.createElement('button'); f.type = 'button'; f.className = 'dtab-fold';
    f.setAttribute('aria-expanded', folded ? 'false' : 'true');
    f.setAttribute('aria-label', folded ? '탭 줄 펴기' : '탭 줄 접기'); f.title = folded ? '탭 줄 펴기' : '탭 줄 접기';
    const cur = tabs.find((t) => t.path === S.path);
    const lab = document.createElement('span'); lab.className = 'dtab-fold-l'; lab.textContent = `열어 둔 파일 ${tabs.length}개` + (cur ? ` · ${cur.name || base(cur.path)}` : '');
    f.innerHTML = `<svg aria-hidden="true"><use href="#${folded ? 'i-down' : 'i-up'}"/></svg>`;
    f.prepend(lab);
    f.addEventListener('click', (e) => { e.stopPropagation(); setFolded(!isFolded()); render(); });
    b.appendChild(f);
  } else b.classList.remove('folded');
  setupStrip(b);
  requestAnimationFrame(() => { showCurrent(b); edges(b); });
}
const FOLD = 'tabsFold';
const isFolded = () => { try { return localStorage.getItem(FOLD) === '1'; } catch { return false; } };
const setFolded = (v) => { try { localStorage.setItem(FOLD, v ? '1' : '0'); } catch {} };

// 탭 줄 옆으로 넘기기: 넘치면 양 끝 흐리게(ovl/ovr), 마우스 휠(세로)도 옆으로, 지금 탭은 늘 보이게
function edges(b) {
  const max = b.scrollWidth - b.clientWidth;
  b.classList.toggle('ovl', max > 1 && b.scrollLeft > 1);
  b.classList.toggle('ovr', max > 1 && b.scrollLeft < max - 1);
}
function showCurrent(b) {
  const cur = b.querySelector('.dtab.on');
  if (!cur || b.scrollWidth <= b.clientWidth) return;
  const pad = 28, l = cur.offsetLeft, r = l + cur.offsetWidth; // 흐린 끝에 걸리지 않게 조금 더
  const fold = b.querySelector('.dtab-fold'), padR = pad + (fold && getComputedStyle(fold).position === 'sticky' ? fold.offsetWidth + 8 : 0); // 오른쪽 끝에 붙은 접기 단추 뒤로 숨지 않게
  if (l - pad < b.scrollLeft) b.scrollLeft = Math.max(0, l - pad);
  else if (r + padR > b.scrollLeft + b.clientWidth) b.scrollLeft = r + padR - b.clientWidth;
}
function setupStrip(b) {
  if (b._strip) return;
  b._strip = true;
  // offsetLeft 기준 자리는 CSS(.doc-tabs position: relative) — 예전엔 여기서 인라인으로 넣어서 아이패드 탭 줄(absolute)을 덮었음
  b.addEventListener('scroll', () => edges(b), { passive: true });
  b.addEventListener('wheel', (e) => {
    if (b.scrollWidth <= b.clientWidth || e.ctrlKey) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    b.scrollLeft += e.deltaMode === 1 ? d * 32 : d;
  }, { passive: false });
  new ResizeObserver(() => { edges(b); showCurrent(b); }).observe(b);
}

// 끌어서 순서 바꾸기 (마우스·손가락)
function dragSort(it, t) {
  it.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('.dtab-x') || document.body.classList.contains('lego-edit')) return;
    const sx = e.clientX;
    let moved = false;
    // 손가락·펜슬: 밀면 탭 줄이 옆으로 넘어가고, 꾹(0.35초) 누른 뒤 끌어야 순서 바꾸기
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    let armed = !touch, hold = 0;
    const noScroll = (ev) => { if (armed && ev.cancelable) ev.preventDefault(); };
    if (touch) {
      hold = setTimeout(() => { armed = true; it.classList.add('lift'); }, 350);
      it.addEventListener('touchmove', noScroll, { passive: false });
    }
    const mv = (ev) => {
      if (!armed) { if (Math.abs(ev.clientX - sx) > 8) { clearTimeout(hold); end(); } return; }
      if (!moved && Math.abs(ev.clientX - sx) < 8) return;
      moved = true;
      it.classList.add('drag');
      const bx = box(), br = bx.getBoundingClientRect(); // 끝으로 끌면 탭 줄도 따라 넘어감
      if (ev.clientX < br.left + 28) bx.scrollLeft -= 14; else if (ev.clientX > br.right - 28) bx.scrollLeft += 14;
      const sib = [...box().querySelectorAll('.dtab')].find((c) => c !== it && (() => { const r = c.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right; })());
      if (sib) {
        const r = sib.getBoundingClientRect();
        if (ev.clientX < r.left + r.width / 2) sib.before(it); else sib.after(it);
      }
    };
    const end = () => {
      clearTimeout(hold);
      removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
      it.removeEventListener('touchmove', noScroll);
      it.classList.remove('drag', 'lift');
    };
    const up = (ev) => {
      end();
      if (moved) {
        const order = [...box().querySelectorAll('.dtab')].map((c) => c.dataset.path);
        tabs.sort((a, b) => order.indexOf(a.path) - order.indexOf(b.path));
        save();
        if (!(ev && ev.type === 'pointercancel')) { justDragged = true; setTimeout(() => { justDragged = false; }, 0); } // 끈 뒤 바로 오는 클릭은 무시 (스크롤로 취소됐으면 클릭이 안 오니 그대로)
      }
    };
    addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  });
}

// 한꺼번에 연 파일들의 순서 (가, 나, 다 를 열면 지금 탭 옆에 가, 나, 다 순서로 — 메인은 마지막 파일을 먼저 열고 나머지를 탭으로 보냄)
// run: 지금 탭(anchor) 옆에 이번에 넣은 탭들. fresh: 방금 열려서 새로 생긴 탭 (곧 오는 나머지는 그 앞에)
let lastActive = null, run = null, fresh = null;
const RUN_MS = 4000;
/** anchor 바로 옆, 이번에 넣은 탭들 뒤 자리 */
function afterRun(anchor) {
  const cur = tabs.findIndex((t) => t.path === anchor);
  if (cur < 0) return tabs.length;
  let pos = cur + 1;
  if (run && run.anchor === anchor && Date.now() - run.t < RUN_MS) while (pos < tabs.length && run.list.includes(tabs[pos].path)) pos++;
  return pos;
}

// 문서를 열면 탭에 (없으면 지금 탭 옆에 새로)
on('docloaded', () => {
  const p = S.path;
  if (!p) return render();
  if (!tabs.some((t) => t.path === p)) {
    tabs.splice(afterRun(lastActive), 0, { path: p, name: base(p) });
    fresh = { path: p, t: Date.now() };
    run = null;
    while (tabs.length > MAX) { const k = tabs.findIndex((t) => t.path !== p); tabs.splice(k, 1); }
    save();
  } else {
    const t = tabs.find((q) => q.path === p); if (t.name !== base(p)) { t.name = base(p); save(); }
    if (p !== lastActive) { fresh = null; run = null; }
  }
  lastActive = p;
  render();
});
render();

// 키보드: Ctrl+Tab / Ctrl+Shift+Tab 다음·이전 탭 · ⌘1~8 n번째 · ⌘9 마지막 · ⌘⇧[ ] 이전·다음 · ⌘⇧T 닫은 탭 되살리기
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || e.altKey) return;
  if (!(e.ctrlKey || e.metaKey) || isClassMode()) return; // 수업 모드: 숫자는 색
  if (document.querySelector('dialog[open]')) return;
  const code = e.code || '';
  const key = (e.key || '').toLowerCase();
  if (e.ctrlKey && !e.metaKey && e.key === 'Tab') { e.preventDefault(); return stepTab(e.shiftKey ? -1 : 1); }
  if (e.shiftKey && (code === 'KeyT' || key === 't')) { e.preventDefault(); reopenTab(); return; }
  if (!tabs.length) return;
  const dg = /^Digit([1-9])$/.exec(code) || /^Numpad([1-9])$/.exec(code) || (!e.shiftKey && /^([1-9])$/.exec(e.key || ''));
  if (dg && !e.shiftKey) { e.preventDefault(); return gotoTab(dg[1] === '9' ? -1 : +dg[1] - 1); }
  if (e.shiftKey && (code === 'BracketLeft' || code === 'BracketRight' || e.key === '{' || e.key === '}')) {
    e.preventDefault();
    return stepTab(code === 'BracketLeft' || e.key === '{' ? -1 : 1);
  }
  // ⌘W: 맥은 메뉴가 받음. 윈도우 Ctrl+W·아이패드 키보드 ⌘W 는 여기서 (탭이 하나뿐이면 그대로)
  if (PLAT() !== 'darwin' && !e.shiftKey && (code === 'KeyW' || key === 'w') && tabs.length > 1 && S.path) { e.preventDefault(); closeCurrent(); }
});

/** 열지 않고 탭에만 넣기 (여러 파일을 한꺼번에 열 때 나머지·다른 창에서 모아 올 때) */
export function addTabs(paths) {
  let added = 0;
  // 방금 새로 열린 탭(메인이 마지막 파일을 먼저 엶)이면 그 앞에, 아니면 지금 탭 옆·이번에 넣은 탭들 뒤에 → 연 순서대로
  const fr = fresh && fresh.path === S.path && Date.now() - fresh.t < RUN_MS ? fresh.path : null;
  const anchor = lastActive || S.path;
  if (!fr && !(run && run.anchor === anchor && Date.now() - run.t < RUN_MS)) run = { anchor, list: [], t: Date.now() };
  for (const p of paths || []) {
    if (!p || tabs.some((t) => t.path === p)) continue;
    let pos;
    if (fr) pos = tabs.findIndex((t) => t.path === fr);
    else { pos = afterRun(anchor); run.list.push(p); run.t = Date.now(); }
    tabs.splice(pos < 0 ? tabs.length : pos, 0, { path: p, name: base(p) });
    added++;
  }
  if (!added) return;
  while (tabs.length > MAX) { const k = tabs.findIndex((t) => t.path !== S.path); tabs.splice(k, 1); }
  save(); render();
}
if (window.native && window.native.onTabsAdd) window.native.onTabsAdd((paths) => addTabs(paths));
window.__tabs = { list: () => tabs.map((t) => ({ ...t })), open: openTab, close: closeTab, render, rename: renameTab, add: addTabs, closeCurrent, reopen: reopenTab, closedCount: () => closed.length };
