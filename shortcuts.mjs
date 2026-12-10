// 단축키 판: '?' 또는 ⌘/ 로 열고, 다시 누르거나 Esc·바깥 누르면 닫힘. 지금 모드(수업 모드면 수업 키) 위주
// 맥 '보기'·'편집' 메뉴가 부르는 동작도 여기(window.__menu.run) — 메인은 executeJavaScript 로 이름만 보냄
import { S, toast } from './core.mjs';
import { isClassMode } from './classmode.mjs';
import { setViewDir, getViewDir } from './viewer.mjs';
import { findStep, focusFind } from './jump.mjs';

const MAC = () => !!(window.native && (window.native.platform === 'darwin' || window.native.platform === 'ios')); // 아이패드 키보드도 ⌘
/** 'Mod+Shift+Z' → 맥 '⌘⇧Z' / 윈도우 'Ctrl+Shift+Z' */
export function keyLabel(s) {
  if (!MAC()) return s.replace(/Mod\+/g, 'Ctrl+').replace(/Alt\+/g, 'Alt+');
  return s.replace(/Mod\+/g, '⌘').replace(/Ctrl\+/g, '⌃').replace(/Shift\+/g, '⇧').replace(/Alt\+/g, '⌥').replace(/Enter/g, '↩');
}

// [키, 하는 일] — app.mjs keydown·tabs.mjs·jump.mjs 의 실제 키와 맞춤
const NORMAL = [
  ['도구', [
    ['P', '펜'], ['H', '형광펜'], ['Y', '함수 그리기'], ['U', '테이프'], ['E', '지우개'], ['S', '올가미 (필기 고르기)'],
    ['V', '선택 (가림막 열기·옮기기)'], ['L', '레이저'], ['K', '기화펜'], ['C', '가림막 그리기'], ['R', '문제 영역'],
  ]],
  ['펜·필기', [
    ['1 ~ 8', '즐겨찾는 색 (펜·형광펜·함수·테이프)'], ['[  ]', '굵기 · 지우개 크기'], ['J', '보기 메모'],
    ['Mod+C / Mod+V', '고른 필기 복사 / 붙여넣기'], ['Delete', '고른 필기 지우기'], ['Esc', '고르기 풀기'],
  ]],
  ['보기·넘기기', [
    ['Mod+=  /  Mod+-', '확대 / 축소'], ['Mod+0', '화면 맞춤'], ['스페이스 / Shift+스페이스', '한 화면 아래 / 위'],
    ['PageDown / PageUp', '다음 / 이전'], ['상태 줄 쪽 번호 누르기', '쪽 번호 넣어 가기'],
  ]],
  ['찾기', [
    ['Mod+F', '찾기 칸 (번호·쪽·글자)'], ['Enter / Shift+Enter', '다음 / 이전'], ['Mod+G / Mod+Shift+G', '다음 / 이전 결과'], ['Esc', '찾기 지우기'],
  ]],
  ['문서', [
    ['Mod+Z', '되돌리기'], ['Mod+Shift+Z', '다시 실행'], ['Mod+S', '저장'], ['Mod+D', '북마크'], ['Mod+P', '인쇄'], ['Mod+O', '열기'], ['Mod+N', '새 노트'], ['Mod+Enter  /  F5', '수업 모드'],
  ]],
  ['탭', [
    ['Mod+1 ~ Mod+8', 'n번째 탭'], ['Mod+9', '마지막 탭'], ['Ctrl+Tab / Ctrl+Shift+Tab', '다음 / 이전 탭'], ['Mod+Shift+]  /  [', '다음 / 이전 탭'],
    ['Mod+W', '탭 닫기'], ['Mod+Shift+T', '닫은 탭 되살리기'], ['가운데 클릭', '탭 닫기'],
  ]],
];
const CLASS = [
  ['넘기기', [
    ['→ ↓ 스페이스 Enter PageDown', '다음'], ['← ↑ PageUp', '이전'], ['Home / End', '처음 / 끝'], ['O', '전체 문제 한눈에'], ['G  /  Mod+F', '번호로 가기'], ['M', '문제별 ↔ 쪽별'], ['0', '맞춤'],
  ]],
  ['도구', [
    ['P H Y U', '펜 · 형광펜 · 함수 · 테이프'], ['E', '지우개'], ['S', '올가미'], ['V', '손 (가림막 열기)'], ['L', '레이저'], ['K', '기화펜'], ['1 ~ 8', '즐겨찾는 색'], ['[  ]', '굵기'],
  ]],
  ['화면', [
    ['C', '가림막·테이프 모두 열기/닫기'], ['B', '빈 칠판'], ['D', '칠판 모드'], ['N', '문제 옆 백지'], ['F', '이어 보기'], ['T', '도구 막대 접기/펴기'], ['Mod+Z / Mod+Shift+Z', '되돌리기 / 다시 실행'], ['Esc', '수업 모드 끝내기'],
  ]],
];

let panel = null;
export const keysOpen = () => !!panel;
export function closeKeys() { if (panel) { const p = panel; panel = null; if (p.open) p.close(); p.remove(); } }
export function toggleKeys() {
  if (panel) return closeKeys();
  const cls = isClassMode();
  const groups = cls ? CLASS : NORMAL;
  const p = document.createElement('dialog');
  p.id = 'keys-panel'; p.className = 'keys-panel dlg w760'; p.autofocus = true; p.setAttribute('aria-label', '단축키');
  const h = document.createElement('div'); h.className = 'keys-head dlg-h';
  const t = document.createElement('b'); t.textContent = cls ? '수업 모드 단축키' : '단축키';
  const s = document.createElement('small'); s.textContent = `? 또는 ${keyLabel('Mod+/')} 다시 누르거나 Esc 로 닫기`;
  const x = document.createElement('button'); x.type = 'button'; x.className = 'keys-x btn icon sm'; x.innerHTML = '<svg><use href="#i-close"/></svg>'; x.title = '닫기 (Esc)'; x.setAttribute('aria-label', '닫기'); x.onclick = closeKeys;
  h.append(t, s, x);
  const grid = document.createElement('div'); grid.className = 'keys-grid dlg-b';
  for (const [name, rows] of groups) {
    const sec = document.createElement('section');
    const hh = document.createElement('h4'); hh.textContent = name; sec.appendChild(hh);
    for (const [k, what] of rows) {
      const r = document.createElement('div'); r.className = 'keys-row';
      const kk = document.createElement('kbd'); kk.textContent = keyLabel(k);
      const ww = document.createElement('span'); ww.textContent = what;
      r.append(kk, ww); sec.appendChild(r);
    }
    grid.appendChild(sec);
  }
  p.append(h, grid);
  p.addEventListener('pointerdown', (e) => { if (e.target === p) closeKeys(); }); // 창 바깥(뒤 어둡게) 누르면 닫힘
  p.addEventListener('cancel', (e) => { e.preventDefault(); closeKeys(); });
  p.addEventListener('close', () => { if (panel === p) { panel = null; p.remove(); } });
  document.body.appendChild(p);
  panel = p;
  p.showModal();
}

const typing = (t) => t && t.matches && (t.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
// 붙잡기(capture): 판이 떠 있을 때 Esc 가 수업 모드를 끝내거나 고르기를 풀지 않게
addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const slash = (e.metaKey || e.ctrlKey) && !e.altKey && (e.code === 'Slash' || e.key === '/' || e.key === '?');
  const q = !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '?' && !typing(e.target);
  if (panel && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeKeys(); return; }
  if (!slash && !q) return;
  if (!slash && !panel && document.querySelector('dialog[open]')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  toggleKeys();
}, true);

// 맥: 다시 실행 툴팁 ⌘⇧Z (윈도우는 Ctrl+Y 그대로)
if (window.native && window.native.platform === 'darwin') { const r = document.querySelector('#toolbar [data-act=redo]'); if (r) r.title = '다시 실행 (⌘⇧Z)'; }

/** 맥 메뉴 '보기'·'편집'·'파일' 의 동작 (메인 main.js 메뉴가 이름으로 부름) */
const MENU = {
  closeTab: () => (window.__tabs && window.__tabs.closeCurrent ? window.__tabs.closeCurrent() : 'window'),
  reopenTab: () => { window.__tabs && window.__tabs.reopen && window.__tabs.reopen(); },
  zoomIn: () => window.__app && window.__app.actions['zoom-in'](),
  zoomOut: () => window.__app && window.__app.actions['zoom-out'](),
  zoomFit: () => window.__app && window.__app.actions['zoom-fit'](),
  dir: () => {
    if (!S.pdf || isClassMode()) return;
    const d = getViewDir() === 'h' ? 'v' : 'h';
    setViewDir(d);
    toast(d === 'h' ? '옆으로 넘기기 (이번만 — 늘 쓰려면 설정)' : '아래로 내리기 (이번만 — 늘 쓰려면 설정)', false, 2200);
  },
  side: () => {
    const hide = !document.body.classList.contains('no-side');
    document.body.classList.toggle('no-side', hide);
    window.dispatchEvent(new Event('resize'));
  },
  keys: () => toggleKeys(),
  find: () => focusFind(),
  findNext: () => findStep(1),
  findPrev: () => findStep(-1),
};
window.__menu = { run: (name) => (MENU[name] ? MENU[name]() : undefined), keys: { open: keysOpen, toggle: toggleKeys, close: closeKeys } };
