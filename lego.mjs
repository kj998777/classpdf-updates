import { dropper } from './lib/legodrop.mjs';
import { toast } from './core.mjs';
import { el, ls } from './lib/dom.mjs';
// 레고식 도구 막대: 위 막대(#toolbar)와 도구 칸(#toolpill)의 단추를 블록으로 보고
// 끌어서 순서·자리(위 막대 ↔ 도구 칸 ↔ 서랍)를 바꾸고, 블록마다 크기를, 도구 칸은 자리(떠 있게·위·아래·왼쪽·오른쪽)와 크기를 정함.
// 저장: localStorage 'lego' { v, pos, scale, align, fx, fy, zones:{bar,pill,tray}, size:{id:배율} }
// 단추를 옮겨도 같은 요소라 data-act·data-tool 로 거는 동작은 그대로 (문서 전체에서 받음)

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'lego';
const POS = [['float', '떠 있게'], ['top', '위'], ['bottom', '아래'], ['left', '왼쪽'], ['right', '오른쪽']];
const SCALES = [[0.85, '작게'], [1, '보통'], [1.2, '크게'], [1.45, '아주 크게']];
const BSIZES = [[1, '보통'], [1.3, '크게'], [1.6, '아주 크게']];
const ALIGNS = [['start', '앞쪽'], ['center', '가운데'], ['end', '뒤쪽']];
const LOCKED = new Set(['settings']);
const NODOC = new Set(['open', 'newnote', 'collect', 'merge', 'recordings', 'settings']); // 문서 없이도 되는 단추 (styles.css body.no-doc 과 같게) // 서랍에 못 넣음 (못 찾으면 되돌릴 길이 없어서)
const NAMES = {
  side: '쪽 목록', open: '열기', newnote: '새 노트', addpage: '쪽 추가', bookmark: '북마크', pagegrid: '쪽 크게 보기', photo: '사진·스티커', link: '링크 버튼', merge: '창 모으기', collect: '모음함', save: '저장', export: '내보내기', capture: '영역 캡처', undo: '되돌리기', redo: '다시 실행',
  'tool-select': '선택', 'tool-pen': '펜', 'tool-eraser': '지우개', 'tool-lasso': '올가미', 'tool-laser': '레이저', 'tool-vanish': '기화펜', 'tool-cover': '가림막', 'tool-region': '문제 영역',
  swatches: '색·굵기', noterec: '녹음', 'covers-toggle': '테이프 모두 떼기', study: '테이프 복습', labeltape: '그림 이름표 가리기', ocr: '글자 인식 (OCR)', clearpage: '쪽 필기 지우기', jump: '찾기', memo: '문제 메모', detect: '문제 찾기',
  'print-a4': 'A4 인쇄', 'print-b4': 'B4 인쇄', print: '인쇄', recordings: '수업 녹화', settings: '설정', present: '발표 화면', classmode: '수업 모드',
  title: '문서 제목', tabs: '문서 탭', more: '더 보기 (간소화)', spacer: '빈칸', spacer2: '빈칸 2', sep1: '구분선', sep2: '구분선 2', sep3: '구분선 3', sep4: '구분선 4', sep5: '구분선 5',
};
// 기본 기능 (11/09): 그림 이름표 가리기 · 쪽 필기 지우기 · 내보내기 — 서랍(⋯)이 아니라 막대에 늘 보이게
export const BASIC = ['labeltape', 'clearpage', 'export', 'capture']; // 영역 캡처(11/30)
export const SIMPLE_KEEP = ['side', 'open', 'title', 'tabs', 'spacer', 'jump', ...BASIC, 'undo', 'redo', 'tool-pen', 'tool-eraser', 'tool-lasso', 'tool-laser', 'swatches', 'settings', 'classmode', 'link', 'more'];
const DIRS = [['h', '가로'], ['v', '세로']];
const ROWS = [[1, '1줄'], [2, '2줄'], [3, '3줄']];
const GAPS = [['auto', '자동 (남는 자리 나눔)'], ['12', '좁게'], ['24', '보통'], ['48', '넓게']];
const SPANS = [['', '1칸'], ['w', '가로 2칸'], ['h', '세로 2칸'], ['q', '2×2']];
const TOOLS = ['tool-select', 'tool-pen', 'tool-eraser', 'tool-lasso', 'tool-laser', 'tool-vanish', 'tool-region']; // (12/14) 가림막 그리기 도구는 뺌 — 테이프와 헷갈려서. 예전에 그린 가림막은 그대로 보이고 열림
// 기본 위 막대 (2026-11 정리): 열기 · 새 노트 · 모음함 │ 탭(남는 자리 전부) │ 찾기 칸 · 인쇄 · ⋯ · 설정 · [수업 모드]
// 저장·창 모으기·문제 메모·발표 화면은 필요할 때만 보이는 단추라 자리만 둠. 이미 꾸며 저장한 배치(localStorage 'lego')는 그대로
export const BAR_A = ['side', 'open', 'newnote', 'collect', 'merge', 'save', 'sep3', 'title', 'tabs', 'spacer', 'sep5', 'jump', 'memo', ...BASIC, 'print', 'more', 'settings', 'present']; // 수업 모드 단추는 기본으로 안 꺼냄 (12/01 사용자) — 도구 목록(더 보기·꾸미기)에서 꺼내야 보임. F5·메뉴로는 그대로 들어감
// 기본은 ⋯ 메뉴 안 (서랍에 두고 ⋯ 에서 보임 — 꾸미기로 막대·도구 칸에 꺼내 쓰기)
export const MORE_A = ['noterec', 'detect', 'covers-toggle', 'study'];
// 기본 막대에서 뺀 단추 (블록은 그대로 — 저장된 사용자 배치에 있으면 보임): 이름표 가리기는 테이프 팝오버에서,
// A4·B4 바로 인쇄는 인쇄 단추 꾹 누르기·오른쪽 클릭 메뉴에서, 수업 녹화는 ⋯·맥 메뉴에서
export const TRAY_A = ['classmode', 'print-a4', 'print-b4', 'recordings', 'ocr', 'bookmark', 'pagegrid']; // 북마크·쪽 크게 보기(11/19)는 ⋯ 안에 — 쪽 목록 위 단추·⌘D 로도
// 간소화가 아니어도 서랍에 있으면 ⋯ 안에 보이는 단추
const MORE_EXTRA = [...MORE_A, 'recordings'];
export const PILL_A = ['undo', 'redo', 'addpage', 'photo', 'link', 'sep1', ...TOOLS, 'sep2', 'swatches'];
export const PRESETS = {
  A: { label: 'A 칠판 — 위에 떠 있게', dir: 'h', simple: false, keep: SIMPLE_KEEP, pos: 'float', scale: 1, align: 'center', fx: 0.5, fy: 0, zones: { bar: BAR_A, pill: PILL_A, tray: ['spacer2', 'sep4', ...MORE_A, ...TRAY_A] }, size: {} },
  B: { label: 'B 종이 — 왼쪽 세로', dir: 'v', simple: false, keep: SIMPLE_KEEP, pos: 'left', scale: 1.1, align: 'start', fx: 0.5, fy: 0, zones: { bar: BAR_A, pill: [...TOOLS, 'sep2', 'swatches', 'spacer2', 'undo', 'redo', 'photo'], tray: ['sep1', 'sep4', ...MORE_A, ...TRAY_A] }, size: {} },
  C: { label: 'C 교단 — 아래 큰 막대', dir: 'h', simple: false, keep: SIMPLE_KEEP, pos: 'bottom', scale: 1.25, align: 'center', fx: 0.5, fy: 0, zones: { bar: BAR_A, pill: ['undo', 'redo', 'sep1', 'tool-pen', 'tool-eraser', 'tool-lasso', 'sep2', 'tool-laser', 'tool-vanish', 'tool-region', 'tool-select', 'sep4', 'swatches', 'spacer2', 'noterec', 'photo'], tray: [...MORE_A.filter((x) => x !== 'noterec'), ...TRAY_A] }, size: { 'tool-pen': 1.3 } },
};
// 간단 (11/15): 처음엔 단추 몇 개만 — 펜·지우개·색 │ 되돌리기 · 더 보기. 나머지는 '더 보기' 안에 이름과 함께 (거기서 끌어 꺼냄)
// (11/15 밤: 쪽 추가·내보내기는 위 막대에 기본으로)
const BAR_S0 = ['side', 'open', 'merge', 'save', 'sep3', 'title', 'tabs', 'spacer', 'sep5', 'jump', 'memo', 'settings', 'present', 'classmode'];
// 11/18: 새 노트·모음함은 위 막대에 — 서랍(⋯)에 두면 문서 없는 첫 화면에선 ⋯ 가 안 보여 꺼낼 길이 없었음 (맥: 연결 폴더 목록을 못 찾음)
export const BAR_S = ['side', 'open', 'newnote', 'collect', 'merge', 'save', 'sep3', 'title', 'tabs', 'spacer', 'sep5', 'jump', 'memo', 'addpage', 'export', 'capture', 'settings', 'present'];
export const PILL_S = ['tool-pen', 'tool-eraser', 'swatches', 'sep1', 'undo', 'link', 'more']; // 링크 버튼(12/02)
const trayFor = (bar0, pill0) => Object.keys(NAMES).filter((id) => !bar0.includes(id) && !pill0.includes(id) && !LOCKED.has(id));
PRESETS.S = { label: '간단 — 단추 몇 개만', dir: 'h', simple: false, keep: SIMPLE_KEEP, pos: 'float', scale: 1, align: 'center', fx: 0.5, fy: 0, zones: { bar: BAR_S, pill: PILL_S, tray: trayFor(BAR_S, PILL_S) }, size: {} };
// 묶음: 도구 칸에 둘 단추만 다름 (위 막대는 간단 모양 그대로)
export const KITS = [
  ['S', '기본', PILL_S],
  ['class', '수업용', ['tool-pen', 'tool-eraser', 'tool-laser', 'swatches', 'sep1', 'undo', 'more']],
  ['study', '공부용', ['tool-pen', 'tool-eraser', 'tool-lasso', 'swatches', 'sep1', 'undo', 'redo', 'more']],
  ['mark', '채점용', ['tool-pen', 'tool-eraser', 'tool-select', 'swatches', 'sep1', 'undo', 'redo', 'more']],
];
/** 처음 쓰는 사람의 기본 모양: 간단(S). 자동 시험은 예전 기본(A) — 시험들이 모든 단추가 보이는 배치를 전제로 함 (window.__legoDefault 로 바꿈) */
const DEF = () => { let k = null; try { k = localStorage.getItem('lego-default'); } catch {} return PRESETS[k] ? k : window.native && window.native.test === true ? 'A' : 'S'; }; // (=== true: 아이패드의 native 는 없는 항목에도 함수를 돌려줘서 시험 중으로 잘못 봤음 → 예전 모양으로 초기화됐음)
const clone = (o) => JSON.parse(JSON.stringify(o));
/** 어떤 모양이든 '도구 더 보기' 단추는 도구 칸 끝에 (A·B·C 모양은 위 막대에 두고 있었음 — 초기화하면 위로 올라가던 것, 11/15) */
function morePill(c) {
  if (!c.zones || !Array.isArray(c.zones.pill) || c.zones.pill.includes('more')) return c;
  for (const z of Object.keys(c.zones)) if (Array.isArray(c.zones[z])) c.zones[z] = c.zones[z].filter((id) => id !== 'more');
  c.zones.pill.push('more');
  return c;
}
// 겉모양(도구 칸) · 블록 꾸미기 · 묶음 · 더 만든 도구 칸
const LOOK0 = { alpha: 1, radius: 28, shadow: 'soft', border: true, blur: true, label: false };
const BCOLORS = ['', '#e5383b', '#ff8a00', '#f2c14e', '#22b07d', '#1fa8c9', '#2f6fe0', '#9b6bff', '#f0577f'];
const XPOS = [['left', '왼쪽 가장자리'], ['right', '오른쪽 가장자리'], ['bottom', '아래 가운데'], ['float', '떠 있게']];

// ---------- 블록 찾기 (원래 HTML 은 그대로 두고 표시만 붙임) ----------
const bar = $('#toolbar');
const BLK = {};
function tagBlocks() {
  if (!bar) return;
  for (const b of $$('[data-act]', bar)) if (!b.dataset.blk) b.dataset.blk = b.dataset.act;
  for (const t of $$('.tool[data-tool]', bar)) t.dataset.blk = 'tool-' + t.dataset.tool;
  const sw = $('#swatches'); if (sw) sw.dataset.blk = 'swatches';
  const jl = $('label.jump', bar); if (jl) jl.dataset.blk = 'jump';
  // 묶음(.group)·구분선·빈칸은 풀어서 블록 하나하나로
  for (const g of $$(':scope > .group:not(#swatches)', bar)) { g.replaceWith(...g.children); }
  $$(':scope > .sep, :scope > .spacer', bar).forEach((x) => x.remove());
  const mk = (id, cls) => { const e = el('div', cls); e.dataset.blk = id; e.setAttribute('aria-hidden', 'true'); return e; };
  bar.append(mk('spacer', 'spacer lego-spacer'), mk('spacer2', 'spacer lego-spacer'));
  for (const i of [1, 2, 3, 4, 5]) bar.append(mk('sep' + i, 'sep'));
  const more = el('button', 'tb btn icon lego-more'); more.type = 'button'; more.dataset.blk = 'more'; more.title = '도구 더 보기 — 막대에 없는 도구·기능 (끌어서 막대에 고정)'; more.setAttribute('aria-label', '도구 더 보기');
  more.innerHTML = '<svg aria-hidden="true"><use href="#i-apps"/></svg>';
  more.addEventListener('click', () => { if (editing) return; if ($('#lego-more-menu')) closeMore(); else moreMenu(more); });
  bar.append(more);
  // 도구 단추가 켜지고 꺼질 때(.active)·숨겨질 때(lego-off) ⋯ 표시를 맞춤 (11/09)
  { const mo = new MutationObserver(syncMoreTool); for (const t of $$('.tool[data-tool]', bar)) mo.observe(t, { attributes: true, attributeFilter: ['class'] }); }
  const tabs = el('div', 'doc-tabs'); tabs.dataset.blk = 'tabs'; tabs.id = 'doc-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '열어 둔 문서');
  bar.append(tabs);
  const t = el('div', 'doc-title'); t.dataset.blk = 'title';
  t.append(el('b', '', ''), el('small', '', ''));
  t.firstChild.id = 'dt-name'; t.firstChild.dataset.noi18n = ''; t.lastChild.id = 'dt-page';
  bar.append(t);
  for (const b of $$('[data-blk]', bar)) BLK[b.dataset.blk] = b;
}

// ---------- 도구 칸 · 서랍 ----------
const pill = el('div', 'lego-zone'); pill.id = 'toolpill';
const grip = el('button', 'lego-grip'); grip.type = 'button'; grip.title = '끌어서 옮기기 · 누르면 도구 막대 꾸미기';
grip.setAttribute('aria-label', '도구 칸 옮기기·꾸미기');
grip.innerHTML = '<svg aria-hidden="true"><use href="#i-grip"/></svg>';
pill.appendChild(grip);
if (bar) bar.classList.add('lego-zone');
const panel = el('div', 'lego-panel pop wide'); panel.hidden = true;
const tray = el('div', 'lego-zone lego-tray'); tray.id = 'lego-tray';

let stored = false; // 저장된(꾸민) 배치가 있음
let C = load();
function load(src) {
  let c = null;
  if (src) c = clone(src); // 묶음에 남겨 둔 모양 (11/16) — 저장된 배치와 같은 이행 규칙을 거침
  else c = ls.get(KEY, null);
  const d = clone(PRESETS.A);
  const extra = { look: { ...LOOK0 }, bs: {}, groups: {}, extra: [] };
  stored = !!(c && c.v === 1);
  // 처음 쓰는 사람: 도구 막대 묶음 '기본'이 골라진 모양으로 시작 (11/18 — 처음 설정 고르기 창은 없앰)
  if (!c || c.v !== 1) return { v: 1, ...morePill(clone(PRESETS[DEF()])), ...extra, moreV: 1, simpleV: 1, barV2: 1, nodocV: 1, capV: 1, clsV: 1, linkV: 1, ...(DEF() === 'S' ? { kit: 'S' } : {}) };
  // 쪽 목록 단추(11/09 새로 생김): 간소화로 고른 단추 목록에도 한 번 넣어 줌 (안 넣으면 숨은 채로 생김)
  if (Array.isArray(c.keep) && !c.keep.includes('side') && !c.sideV) c.keep = ['side', ...c.keep];
  c.sideV = 1;
  // 기본 기능(이름표 가리기·쪽 필기 지우기·내보내기, 11/09): 서랍에 있던 것만 한 번 막대(인쇄 앞)로 꺼냄 — 이미 꺼내 둔 자리는 그대로
  if (!c.basicV && c.zones && Array.isArray(c.zones.bar)) {
    const tr = Array.isArray(c.zones.tray) ? c.zones.tray : [];
    const out = BASIC.filter((id) => tr.includes(id));
    if (out.length) {
      c.zones.tray = tr.filter((id) => !out.includes(id));
      const bar0 = c.zones.bar, at = ['print', 'more', 'settings'].map((x) => bar0.indexOf(x)).find((i) => i >= 0);
      bar0.splice(at == null ? bar0.length : at, 0, ...out);
    }
    if (Array.isArray(c.keep)) c.keep = [...new Set([...c.keep, ...BASIC])];
  }
  // 간단 모양으로 한 번 (11/15): 예전 기본(단추가 다 나와 있는 배치)을 쓰던 기기도 처음부터 간단 모양 + 더 보기 판으로 시작.
  // 자리(떠 있게·위·아래)·크기·겉모양은 그대로 두고 단추 놓인 곳만 바꿈. 그 뒤에 꾸민 것은 그대로 (자동 시험은 예전 배치 유지)
  const mig3 = !c.simpleV && DEF() === 'S';
  if (mig3) {
    c.zones = clone(PRESETS.S.zones); c.simple = false; c.groups = {}; c.extra = []; c.rows = 1; c.dir = c.dir === 'v' ? 'v' : 'h';
    delete c.span; c.moreV = 1;
  }
  c.simpleV = 1;
  // 간단 모양의 위 막대를 그대로 쓰는 중이면 쪽 추가·내보내기를 한 번 꺼내 줌 (기본이 바뀜, 11/15 밤)
  const mig4 = !c.barV2 && c.zones && Array.isArray(c.zones.bar) && c.zones.bar.join(',') === BAR_S0.join(',');
  if (mig4) {
    for (const z of Object.keys(c.zones)) if (z !== 'bar' && Array.isArray(c.zones[z])) c.zones[z] = c.zones[z].filter((id) => id !== 'addpage' && id !== 'export');
    c.zones.bar = BAR_S.slice();
  }
  c.barV2 = 1;
  // 새 노트·모음함(문서 없이 쓰는 단추)이 서랍에 들어가 있거나 아예 없으면 한 번 위 막대 '열기' 뒤로 꺼냄 (11/18)
  // — 간단 모양으로 바꿀 때(11/15) 서랍으로 들어가, 첫 화면에서 모음함(연결 폴더)을 못 찾았음. 도구 칸 등 다른 자리에 둔 건 그대로
  let mig5 = false;
  if (!c.nodocV && c.zones && Array.isArray(c.zones.bar)) {
    const elsewhere = (id) => Object.keys(c.zones).some((z) => z !== 'tray' && Array.isArray(c.zones[z]) && c.zones[z].includes(id))
      || Object.values(c.groups || {}).some((g) => Array.isArray(g.items) && g.items.includes(id));
    const out = ['newnote', 'collect'].filter((id) => !elsewhere(id));
    if (out.length) {
      if (Array.isArray(c.zones.tray)) c.zones.tray = c.zones.tray.filter((id) => !out.includes(id));
      const at = c.zones.bar.indexOf('open');
      c.zones.bar.splice(at < 0 ? 0 : at + 1, 0, ...out);
      if (Array.isArray(c.keep)) c.keep = [...new Set([...c.keep, ...out])];
      mig5 = true;
    }
    // 위 막대에 있는데 서랍에도 남은 것(위 이행에서 막대만 바뀐 경우)은 서랍에서 뺌
    const tr = Array.isArray(c.zones.tray) ? c.zones.tray : [];
    if (tr.some((id) => (id === 'newnote' || id === 'collect') && c.zones.bar.includes(id))) { c.zones.tray = tr.filter((id) => !((id === 'newnote' || id === 'collect') && c.zones.bar.includes(id))); mig5 = true; }
  }
  c.nodocV = 1;
  // 더 보기 단추(11/15): 위 막대·서랍에 있던 것을 도구 칸 끝으로 한 번 옮김 — 도구를 넣고 빼는 곳이라 도구 옆에. 다시 옮기면 그대로
  const mig2 = !c.moreV && c.zones && Array.isArray(c.zones.pill) && !c.zones.pill.includes('more');
  if (mig2) {
    for (const z of Object.keys(c.zones)) if (Array.isArray(c.zones[z])) c.zones[z] = c.zones[z].filter((id) => id !== 'more');
    for (const g of Object.values(c.groups || {})) if (Array.isArray(g.items)) g.items = g.items.filter((id) => id !== 'more');
    c.zones.pill.push('more');
    if (Array.isArray(c.keep) && !c.keep.includes('more')) c.keep.push('more');
  }
  c.moreV = 1;
  // 영역 캡처(11/30): 이미 꾸며 저장한 배치에는 없는 단추 → 한 번 위 막대 '내보내기' 뒤에 (내보내기가 막대에 없으면 서랍 그대로)
  let mig6 = false;
  if (!c.capV && c.zones && Array.isArray(c.zones.bar)) {
    const placed = Object.keys(c.zones).some((z) => z !== 'tray' && Array.isArray(c.zones[z]) && c.zones[z].includes('capture'))
      || Object.values(c.groups || {}).some((g) => Array.isArray(g.items) && g.items.includes('capture'));
    const at = c.zones.bar.indexOf('export');
    if (!placed && at >= 0) {
      if (Array.isArray(c.zones.tray)) c.zones.tray = c.zones.tray.filter((id) => id !== 'capture');
      c.zones.bar.splice(at + 1, 0, 'capture');
      if (Array.isArray(c.keep) && !c.keep.includes('capture')) c.keep.push('capture');
      mig6 = true;
    }
  }
  c.capV = 1;
  // 링크 버튼(12/02): 이미 저장한 배치에는 없는 단추 → 한 번 '사진·스티커' 바로 뒤에 (사진 단추가 서랍에 있으면 서랍 그대로)
  let mig8 = false;
  if (!c.linkV && c.zones) {
    const has = Object.values(c.zones).some((z) => Array.isArray(z) && z.includes('link')) || Object.values(c.groups || {}).some((g) => Array.isArray(g.items) && g.items.includes('link'));
    if (!has) for (const [zn, z] of Object.entries(c.zones)) { if (zn === 'tray' || !Array.isArray(z)) continue; const at = z.indexOf('photo'); if (at >= 0) { z.splice(at + 1, 0, 'link'); mig8 = true; break; } }
    // 사진 단추가 막대에 없는 배치(간단 등): 떠 있는 막대의 '더 보기' 앞(없으면 맨 뒤)에
    if (!has && !mig8 && Array.isArray(c.zones.pill)) { const m = c.zones.pill.indexOf('more'); c.zones.pill.splice(m >= 0 ? m : c.zones.pill.length, 0, 'link'); mig8 = true; }
    if (mig8) { if (Array.isArray(c.zones.tray)) c.zones.tray = c.zones.tray.filter((id) => id !== 'link'); if (Array.isArray(c.keep) && !c.keep.includes('link')) c.keep.push('link'); }
  }
  c.linkV = 1;
  // 수업 모드 단추(12/01 사용자: '기본으로 꺼내 두지 말고 도구 목록에서 꺼내야만 보이게'): 이미 저장한 배치에서도 한 번 서랍으로 넣음. 그 뒤 다시 꺼내면 그대로
  let mig7 = false;
  if (!c.clsV && c.zones) {
    for (const z of Object.keys(c.zones)) if (z !== 'tray' && Array.isArray(c.zones[z]) && c.zones[z].includes('classmode')) { c.zones[z] = c.zones[z].filter((id) => id !== 'classmode'); mig7 = true; }
    for (const g of Object.values(c.groups || {})) if (Array.isArray(g.items) && g.items.includes('classmode')) { g.items = g.items.filter((id) => id !== 'classmode'); mig7 = true; }
    if (!Array.isArray(c.zones.tray)) c.zones.tray = [];
    if (!c.zones.tray.includes('classmode')) { c.zones.tray.push('classmode'); mig7 = true; }
  }
  c.clsV = 1;
  const mig = !c.basicV || mig2 || mig3 || mig4 || mig5 || mig6 || mig7 || mig8;
  c.basicV = 1;
  if (mig) try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} // 한 번만 — 다시 서랍에 넣으면 그대로
  return { v: 1, ...d, ...extra, ...c, zones: { ...d.zones, ...(c.zones || {}) }, size: c.size || {}, look: { ...LOOK0, ...(c.look || {}) }, bs: c.bs || {}, groups: c.groups || {}, extra: c.extra || [] };
}
function save() { stored = true; try { localStorage.setItem(KEY, JSON.stringify(C)); } catch {} }

/** 설정대로 블록을 자리에 놓기 */
function place() {
  const seen = new Set();
  // 블록들을 zone 끝에 차례대로. 이미 제자리(같은 부모·같은 다음 칸)인 블록은 옮기지 않음
  // (appendChild 로 다시 옮기면 안의 찾기 칸 등의 포커스가 풀려 아이패드 키보드가 닫힘)
  const put = (zone, ids) => {
    const list = [];
    for (const id of ids) {
      const b = BLK[id];
      if (!b || seen.has(id)) continue;
      seen.add(id);
      list.push(b);
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i], next = list[i + 1] || null;
      if (b.parentNode === zone && b.nextElementSibling === next) continue;
      zone.insertBefore(b, next);
    }
  };
  ensureGroups();
  ensureX();
  // 묶음 안 단추는 묶음 보관함(숨김)에
  for (const [gid, g] of Object.entries(C.groups || {})) put(holders[gid], g.items || []);
  put(bar, C.zones.bar || []);
  put(pill, C.zones.pill || []);
  for (const x of C.extra || []) put(XP[x.id], C.zones[x.id] || []);
  put(tray, (C.zones.tray || []).filter((id) => !LOCKED.has(id)));
  // 설정에 없는 블록(새로 생긴 단추 등)은 기본 자리로
  const def = PRESETS.A.zones;
  for (const id of Object.keys(BLK)) {
    if (seen.has(id)) continue;
    // 새로 생긴 구분선·빈칸(예: sep5)은 저장된 배치에 끼어들지 않게 서랍으로
    if (stored && /^sep|^spacer/.test(id)) { tray.appendChild(BLK[id]); continue; }
    const list = def.pill.includes(id) ? def.pill : def.tray.includes(id) ? def.tray : BAR_A;
    const z = list === def.pill ? pill : list === def.tray ? tray : bar;
    // 기본 순서에서 바로 앞 단추 뒤에 (예: 새 기화펜 → 레이저 뒤). 앞 단추가 다른 칸에 있으면 끝에
    const k = list.indexOf(id);
    const prev = k > 0 ? BLK[list[k - 1]] : null;
    if (prev && prev.parentElement === z) prev.after(BLK[id]); else if (k === 0) z.prepend(BLK[id]); else z.appendChild(BLK[id]);
  }
  pill.prepend(grip);
  for (const [id, b] of Object.entries(BLK)) {
    const s = +C.size[id] || 1; // 격자 안에서도 크기 (칸이 따라 커짐) — 모양(칸 수)과 따로
    if (b.classList.contains('spacer')) b.dataset.gap = (C.gap || {})[id] || 'auto';
    if (s !== 1) b.style.zoom = String(s); else b.style.removeProperty('zoom');
    b.classList.toggle('lego-big', s > 1);
    b.classList.toggle('lego-off', !!C.simple && !(C.keep || SIMPLE_KEEP).includes(id));
    const sp = (C.span || {})[id] || '';
    b.classList.toggle('sp-w', sp === 'w'); b.classList.toggle('sp-h', sp === 'h'); b.classList.toggle('sp-q', sp === 'q');
  }
  document.body.classList.toggle('lego-simple', !!C.simple);
  document.body.classList.toggle('lego-moreextra', moreExtra().length > 0 || (BLK.more && BLK.more.parentElement === pill)); // 간소화가 아니어도 ⋯ 보이기 (도구 칸에 꺼내 둔 '더 보기' 포함)
  for (const z of Object.values(XP)) { const g = z.querySelector('.lego-xgrip'); if (g) z.prepend(g); }
  styleBlocks();
  applyLook();
  for (const gid of Object.keys(C.groups || {})) refreshGroup(gid);
  moreSig = '#'; syncMoreTool();
}
/** 간소화 모드: 숨긴 단추를 ⋯ 안에서 */
// '더 보기' 판 (11/15): 지금 막대에 없는 단추를 이름과 함께 종류별로. 터치 = 실행, 끌기 = 막대에 고정, 막대 단추를 이 판으로 끌면 뺌
const CATS = [
  ['필기', ['tool-select', 'tool-pen', 'tool-eraser', 'tool-lasso', 'tool-laser', 'tool-vanish', 'undo', 'redo', 'photo', 'link', 'clearpage']],
  ['문제 · 복습', ['detect', 'tool-region', 'covers-toggle', 'labeltape', 'study', 'memo']],
  ['문서', ['open', 'newnote', 'addpage', 'bookmark', 'pagegrid', 'collect', 'merge', 'save', 'export', 'capture', 'print', 'print-a4', 'print-b4', 'ocr', 'side']],
];
const kitNow = () => { const cur = (C.zones.pill || []).filter((id) => BLK[id]).join(','); const k = KITS.find(([, , l]) => l.filter((id) => BLK[id]).join(',') === cur); return k && !C.simple ? k[0] : null; };
// 묶음마다 고친 모양을 따로 기억 (11/16: 수업용 → 기본으로 돌아오면 기본에서 고쳐 둔 배치가 초기화되던 것)
//  바꿀 때 지금 모양을 지금 묶음 이름으로 남기고, 갈 묶음에 남긴 모양이 있으면 그것을, 없으면 처음 모양을.
//  예전 배치(묶음 이름 없이 고친 것)는 '기본'으로 봄
const KITS_KEY = 'lego-kits';
const kitStore = () => ls.get(KITS_KEY, {}) || {};
const kitSave = (x) => { try { localStorage.setItem(KITS_KEY, JSON.stringify(x)); } catch {} };
const kitCur = () => (C.kit && KITS.some((x) => x[0] === C.kit) ? C.kit : kitNow() || 'S');
function kitFresh(k) {
  const kit = KITS.find((x) => x[0] === k); if (!kit) return;
  preset('S');
  if (k !== 'S') { C.zones.pill = kit[2].slice(); C.zones.tray = trayFor(BAR_S, kit[2]); place(); layout(); }
  C.kit = k; save();
}
function applyKit(k) {
  if (!KITS.some((x) => x[0] === k)) return;
  readZones();
  const cur = kitCur();
  if (cur === k) return;
  const st = kitStore();
  st[cur] = clone({ ...C, kit: cur });
  if (st[k] && st[k].v === 1 && st[k].zones) useConfig(load(st[k])); else kitFresh(k);
  C.kit = k; save();
  kitSave(st);
}
/** 지금 묶음을 처음 모양으로 (남겨 둔 모양도 지움) */
function resetKit() {
  const cur = kitCur(), st = kitStore();
  delete st[cur]; kitSave(st);
  if (cur === 'S') { preset(DEF()); C.kit = 'S'; save(); } else kitFresh(cur);
  toast(`'${(KITS.find((x) => x[0] === cur) || [, '기본'])[1]}' 묶음을 처음 모양으로 되돌렸어요`, false, 2000);
}
let moreAnchor = null;
function moreMenu(anchor) {
  closeMore();
  moreAnchor = anchor;
  const items = Object.entries(BLK).filter(([id, b]) => (b.classList.contains('lego-off') || b.parentElement === tray) && b.matches('button') && !b.hidden && id !== 'more');
  // 문서가 없을 땐 문서 없이 되는 것만 (수업 녹화 등)
  const noDoc = document.body.classList.contains('no-doc');
  const shown = noDoc ? items.filter(([id]) => NODOC.has(id)) : items;
  const m = el('div', 'lego-menu lego-more2 pop'); m.id = 'lego-more-menu'; m.setAttribute('role', 'menu');
  if (!noDoc) {
    const head = el('div', 'lm-head');
    head.appendChild(el('span', 'lm-lbl', '묶음'));
    const cur = kitCur();
    for (const [k, label] of KITS) { const b = el('button', 'btn sm lm-kit' + (cur === k ? ' on' : ''), label); b.type = 'button'; b.dataset.kit = k; b.setAttribute('aria-pressed', String(cur === k)); b.onclick = () => { applyKit(k); moreMenu(BLK.more); }; head.appendChild(b); }
    const rs = el('button', 'btn sm lm-reset', '이 묶음 처음대로'); rs.type = 'button'; rs.title = '지금 묶음을 처음 모양으로 (다른 묶음에서 고친 모양은 그대로)'; rs.onclick = () => { resetKit(); moreMenu(BLK.more); };
    head.appendChild(rs);
    m.appendChild(head);
  }
  if (!shown.length) m.appendChild(el('div', 'lego-menu-empty', '숨긴 단추가 없어요'));
  const left = new Map(shown);
  const groups = CATS.map(([name, ids]) => [name, ids.filter((id) => left.has(id))]);
  for (const [, ids] of groups) for (const id of ids) left.delete(id);
  groups.push(['그 밖', [...left.keys()]]);
  for (const [name, ids] of groups) {
    if (!ids.length) continue;
    m.appendChild(el('div', 'lm-lbl', name));
    const g = el('div', 'lm-grid');
    for (const id of ids) {
      const b = BLK[id];
      const it = el('button', 'lego-menu-it lm-tile btn sm'); it.type = 'button'; it.dataset.blk = id; it.setAttribute('role', 'menuitem');
      if (id.startsWith('tool-') && b.classList.contains('active')) { it.classList.add('on'); it.setAttribute('aria-current', 'true'); } // 지금 쓰는 도구
      const ic = b.querySelector('svg'); if (ic) it.appendChild(ic.cloneNode(true));
      it.appendChild(el('span', '', blockName(id)));
      // 숫자 배지(오늘 복습할 것·찾은 문제 수)도
      const bd = b.querySelector('.badge:not([hidden])'), n = (bd && bd.textContent.trim()) || b.dataset.n || '';
      if (n && n !== '0') it.appendChild(el('span', 'tag', n));
      it.onclick = () => { if (it.dataset.dragged) return; closeMore(); b.click(); };
      it.title = '터치: 실행 · 끌기: 막대에 고정';
      if (!noDoc) it.addEventListener('pointerdown', (e) => tileDown(e, it, id));
      g.appendChild(it);
    }
    m.appendChild(g);
  }
  if (!noDoc) {
    const foot = el('div', 'lm-foot');
    foot.appendChild(el('span', 'lm-hint', '칸을 끌어 막대에 놓으면 고정돼요. 막대의 단추는 꾹 누른 뒤 끌면 옮겨지고, 이 판이나 ⋯ 단추에 놓으면 빠져요.'));
    const ed = el('button', 'lego-menu-edit btn sm', '자세히 꾸미기…'); ed.type = 'button'; ed.onclick = () => { closeMore(); edit(true); };
    foot.appendChild(ed);
    m.appendChild(foot);
  }
  document.body.appendChild(m);
  placeMore(m, anchor);
  setTimeout(() => document.addEventListener('pointerdown', outMore, true), 0);
  window.dispatchEvent(new Event('lego-layout'));
}
/** 판 자리: 단추가 든 막대(도구 칸·위 막대) 바로 아래 — 막대를 가리지 않게. 아래가 모자라면 위, 그래도 안 되면 옆 */
function placeMore(m, anchor) {
  const r = anchor.getBoundingClientRect(), z = (zoneOf(anchor) || anchor).getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight, gap = 8;
  const clampX = (x) => Math.max(8, Math.min(innerWidth - w - 8, x));
  let top, left = clampX(r.left + r.width / 2 - w / 2);
  if (z.height > z.width * 1.5) { // 세로 막대: 옆에
    left = z.left + z.width / 2 < innerWidth / 2 ? Math.min(innerWidth - w - 8, z.right + gap) : Math.max(8, z.left - gap - w);
    top = Math.max(8, Math.min(innerHeight - h - 8, r.top));
  } else if (innerHeight - z.bottom - gap - 8 >= h || z.top - gap - 8 < h) top = Math.min(Math.max(8, innerHeight - h - 8), z.bottom + gap);
  else top = z.top - gap - h;
  m.style.top = Math.max(8, top) + 'px'; m.style.left = left + 'px';
}
/** 끄는 동안
 *  - 판의 칸을 막대로: 판은 잠깐 숨김(막대가 다 보이게)
 *  - 막대의 단추를: 판이 열려 있으면 판 자체가 '넣는 곳'(판에 놓으면 막대에서 빠져 판으로), 닫혀 있으면 ⋯ 단추와 아래 '빼기' 자리가 넣는 곳 (11/16)
 *  끝나면 판을 다시 */
function quickDrag(blk, sx, sy, size, fromBar) {
  const m = $('#lego-more-menu'), wasOpen = !!m;
  if (pendingClose) { removeEventListener('click', pendingClose, true); pendingClose = null; } // 끌기는 '바깥 터치'이 아님
  if (m && !fromBar) m.classList.add('lm-away'); // 지우지 않고 숨김 — 끄는 손가락이 판의 칸에서 시작했을 수 있음 (지우면 터치가 끊김)
  if (m && fromBar) { m.classList.add('lm-drop'); m.dataset.dropMsg = '여기에 놓으면 막대에서 빠져 이 판에 들어가요'; }
  window.dispatchEvent(new Event('lego-dragstart'));
  let out = null;
  const moreBtn = BLK.more && zoneOf(BLK.more) && blk !== BLK.more ? BLK.more : null;
  if (fromBar && !m) { out = el('div', 'lego-dropout pop', '여기나 ⋯ 단추에 놓으면 막대에서 빠져요'); document.body.appendChild(out); }
  if (fromBar && moreBtn) moreBtn.classList.add('lego-droptarget');
  document.body.classList.add('lego-quick');
  const inR = (r, x, y, p = 0) => x >= r.left - p && x <= r.right + p && y >= r.top - p && y <= r.bottom + p;
  const intoMore = (x, y) => {
    if (!fromBar) return false;
    if (m && m.isConnected && inR(m.getBoundingClientRect(), x, y)) return true;
    if (moreBtn && inR(moreBtn.getBoundingClientRect(), x, y, 6)) return true;
    return !!out && y > out.getBoundingClientRect().top - 12;
  };
  const over = (ev) => {
    const on = intoMore(ev.clientX, ev.clientY);
    if (out) out.classList.toggle('on', on);
    if (m) m.classList.toggle('on', on);
    if (moreBtn) moreBtn.classList.toggle('on-drop', on);
  };
  addEventListener('pointermove', over, true);
  startDrag({ clientX: sx, clientY: sy }, blk, size, (x, y) => {
    removeEventListener('pointermove', over, true);
    document.body.classList.remove('lego-quick');
    const put = intoMore(x, y);
    if (out) out.remove();
    if (m) m.classList.remove('lm-drop', 'on');
    if (moreBtn) moreBtn.classList.remove('lego-droptarget', 'on-drop');
    if (put) {
      if (C.simple && C.keep) C.keep = C.keep.filter((k) => k !== blk.dataset.blk);
      tray.appendChild(blk); readZones(); save(); measure();
      toast(`'${blockName(blk.dataset.blk)}' 단추를 ⋯ 판에 넣었어요`, false, 1800);
    }
    if (wasOpen) moreMenu(moreAnchor || BLK.more);
  }, (x, y) => intoMore(x, y));
}
/** 판의 칸을 끌면: 그 단추를 막대로 (8px 넘게 움직이면 끌기 — 그 전엔 터치) */
function tileDown(e, it, id) {
  if (e.button > 0) return;
  const sx = e.clientX, sy = e.clientY, b = BLK[id];
  const mv = (ev) => {
    if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
    stop();
    it.dataset.dragged = '1'; it.classList.add('lego-dragging');
    if (C.simple) { C.keep = [...new Set([...(C.keep || SIMPLE_KEEP), id])]; b.classList.remove('lego-off'); }
    const r = it.getBoundingClientRect();
    quickDrag(b, sx, sy, { width: Math.min(r.width, 56), height: Math.min(r.height, 48) }, false);
    mv2(ev);
  };
  const mv2 = (ev) => dispatchEvent(new PointerEvent('pointermove', { clientX: ev.clientX, clientY: ev.clientY, bubbles: true }));
  const stop = () => { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', stop, true); removeEventListener('pointercancel', stop, true); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', stop, true); addEventListener('pointercancel', stop, true);
}
// 막대의 단추 옮기기 (꾸미기 화면 밖에서): 꾹 누른 뒤(0.35초) 끌면 옮겨짐 — 판이 열려 있으면 바로 끌림. 아래 '빼기' 자리에 놓으면 막대에서 빠짐
// 되돌리기·다시 실행은 꾹 누르면 계속 되돌리는 단추라 판이 열렸을 때만 끌림
const HOLD_MOVE = 350;
document.addEventListener('pointerdown', (e) => {
  if (editing || e.button > 0) return;
  const blk = e.target.closest && e.target.closest('[data-blk]');
  if (!blk || !zoneOf(blk) || blk.closest('#lego-more-menu, #lego-tray') || blk.dataset.blk === 'more' || LOCKED.has(blk.dataset.blk) || /^(title|tabs|jump|spacer\d?|sep\d)$/.test(blk.dataset.blk)) return;
  if (e.target.closest('input, .doc-tab')) return;
  const open = !!$('#lego-more-menu');
  if (!open && /^(undo|redo)$/.test(blk.dataset.blk)) return;
  const sx = e.clientX, sy = e.clientY;
  let armed = open, tm = 0;
  if (open) liftArmed = true; // 판이 열려 있으면 바로 끌림 → 도구 칸이 밀리지 않게
  if (!open) tm = setTimeout(() => { armed = true; liftArmed = true; blk.classList.add('lego-lift'); }, HOLD_MOVE);
  const mv = (ev) => {
    const d = Math.hypot(ev.clientX - sx, ev.clientY - sy);
    if (d < 8) return;
    if (!armed) return stop(); // 누르자마자 움직임 = 옮기려는 게 아님
    if (!open && d < 16) return; // 꾹 누른 손가락이 조금 흔들린 것은 끌기가 아님 (펜·지우개 설정 창을 여는 꾹 누르기와 겹침)
    stop();
    const eat = (c) => { c.preventDefault(); c.stopImmediatePropagation(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), 600);
    quickDrag(blk, sx, sy, null, true);
    dispatchEvent(new PointerEvent('pointermove', { clientX: ev.clientX, clientY: ev.clientY, bubbles: true }));
  };
  const stop = () => { clearTimeout(tm); liftArmed = false; blk.classList.remove('lego-lift'); removeEventListener('pointermove', mv, true); removeEventListener('pointerup', stop, true); removeEventListener('pointercancel', stop, true); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', stop, true); addEventListener('pointercancel', stop, true);
}, true);
// 도구 칸은 손가락으로 옆으로 밀 수 있음(touch-action pan-x) — 꾹 눌러 뜬 단추를 끌 땐 밀리지 않게 첫 움직임을 막음 (아이패드는 첫 touchmove 로 스크롤을 정함)
let liftArmed = false;
// (문서 전체가 아니라 도구 칸에만 — 문서 전체에 막을 수 있는 touchmove 를 걸면 아이패드가 모든 스크롤마다 웹 응답을 기다림)
// 마우스 휠(위아래)로도 넘친 도구 칸을 옆으로 (트랙패드 가로 밀기는 그대로)
if (pill) pill.addEventListener('wheel', (e) => {
  if (pill.classList.contains('v') || e.ctrlKey || pill.scrollWidth <= pill.clientWidth + 1) return;
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  const max = pill.scrollWidth - pill.clientWidth;
  if ((e.deltaY > 0 && pill.scrollLeft >= max - 1) || (e.deltaY < 0 && pill.scrollLeft <= 0)) return; // 끝에 닿으면 쪽 스크롤로 (viewer.mjs)
  e.preventDefault();
  pill.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 40 : 1);
}, { passive: false });
if (pill) pill.addEventListener('touchmove', (e) => { if (liftArmed || document.body.classList.contains('lego-quick')) e.preventDefault(); }, { passive: false });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#lego-more-menu')) closeMore(); });
// 꾸미는 중 Esc = 완료 (11/17: Esc 로 안 끝나 수업 모드에 들어가도 꾸미기 판이 남던 것) — 판 안의 고르기 창 등이 먼저 받으면(멈춤) 그대로
addEventListener('keydown', (e) => { if (e.key === 'Escape' && editing && !e.defaultPrevented && !document.querySelector('dialog[open]')) edit(false); });
window.addEventListener('classmode-enter', () => { if (editing) edit(false); });
/** 지금 켜진 도구가 막대에 안 보이면(⋯ 안·서랍) ⋯ 단추를 그 도구 아이콘으로 켜 둠 — 어떤 도구를 쓰는 중인지 늘 보이게 (11/09)
 *  묶음 안 도구는 묶음 단추가 대신 켜지므로 여기선 안 봄 */
let moreSig = '';
function syncMoreTool() {
  const more = BLK.more;
  if (!more) return;
  let act = null;
  for (const [id, b] of Object.entries(BLK)) {
    if (!id.startsWith('tool-') || !b.classList.contains('active')) continue;
    if (b.closest('.lego-ghold, .lego-gpop')) { act = null; break; } // 묶음 단추가 보여 줌
    if (b.classList.contains('lego-off') || b.parentElement === tray || (b.parentElement && b.parentElement.hidden)) { act = [id, b]; break; }
  }
  const sig = act ? act[0] + '|' + ((act[1].querySelector('use') || {}).getAttribute ? act[1].querySelector('use').getAttribute('href') : '') : '';
  if (sig === moreSig) return;
  moreSig = sig;
  const u = more.querySelector('use');
  more.classList.toggle('active', !!act);
  more.classList.toggle('lego-more-tool', !!act);
  document.body.classList.toggle('lego-moretool', !!act); // 간소화가 아니어도 ⋯ 보이기
  let tri = more.querySelector('.lg-more');
  if (act) {
    const iu = act[1].querySelector('use');
    if (u && iu) u.setAttribute('href', iu.getAttribute('href'));
    if (!tri) { tri = el('i', 'lg-more'); more.appendChild(tri); }
    const name = blockName(act[0]);
    more.title = `지금 도구: ${name} — ⋯ 더 보기`; more.setAttribute('aria-label', `더 보기 (지금 도구 ${name})`);
  } else {
    if (u) u.setAttribute('href', '#i-apps');
    if (tri) tri.remove();
    more.title = '도구 더 보기 — 막대에 없는 도구·기능 (끌어서 막대에 고정)'; more.setAttribute('aria-label', '도구 더 보기');
  }
}
/** 서랍에 있어도 ⋯ 안에 보일 단추 (수업 녹화 등) */
function moreExtra() { return MORE_EXTRA.filter((id) => BLK[id] && BLK[id].parentElement === tray && !BLK[id].hidden); }
function outMore(e) { const m = $('#lego-more-menu'); if (!m || m.contains(e.target)) return; if (!editing && zoneOf(e.target)) { const t = e.target.closest('[data-blk]'); if (t && t.dataset.blk === 'more') return; if (pendingClose) removeEventListener('click', pendingClose, true); pendingClose = () => { pendingClose = null; closeMore(); }; addEventListener('click', pendingClose, { capture: true, once: true }); return; } closeMore(); }
let pendingClose = null; // 막대 단추를 눌렀을 때: 터치가면 판 닫음, 끌기면 안 닫음
function closeMore() { const m = $('#lego-more-menu'); if (m) m.remove(); document.removeEventListener('pointerdown', outMore, true); }
/** 숨은 단추(⋯·서랍 안)를 막대로 꺼냄 — 간소화면 보이는 목록에, 아니면 서랍에서 도구 칸(도구)·위 막대(그 밖) 끝으로 */
export function pinBlock(id) {
  if (!BLK[id]) return false;
  if (C.simple) C.keep = [...new Set([...(C.keep || SIMPLE_KEEP), id])];
  readZones();
  const inTray = (C.zones.tray || []).includes(id);
  if (inTray || !C.simple) {
    for (const z of Object.keys(C.zones)) C.zones[z] = (C.zones[z] || []).filter((x) => x !== id);
    const isTool = id.startsWith('tool-');
    const zone = isTool ? 'pill' : 'bar';
    const L = C.zones[zone] || (C.zones[zone] = []);
    // 도구는 마지막 도구 뒤, 위 막대 단추는 ⋯·설정 앞
    const k = isTool ? L.reduce((a, x, i) => (x.startsWith('tool-') ? i + 1 : a), L.length) : Math.max(0, ['more', 'settings', 'present', 'classmode'].map((x) => L.indexOf(x)).filter((i) => i >= 0).reduce((a, i) => Math.min(a, i), L.length));
    L.splice(k, 0, id);
  }
  stored = true;
  save(); place(); measure();
  return true;
}
/** 지금 막대에 안 보이는(⋯·서랍 안) 단추인가 */
export function isHidden(id) { const b = BLK[id]; return !!b && (b.classList.contains('lego-off') || b.parentElement === tray); }
export const blockName = (id) => { const b = BLK[id]; if (!b) return id; const sp = b.querySelector(':scope > span:not(.lego-name)'); return (sp && sp.textContent.trim()) || NAMES[id] || (b.title || id).split(/ [—(]/)[0]; };
export function setSimple(v) { C.simple = !!v; save(); place(); measure(); if (editing) renderPanel(); }
function readZones() {
  const ids = (z) => $$(':scope > [data-blk]', z).map((b) => b.dataset.blk);
  C.zones = { bar: ids(bar), pill: ids(pill), tray: ids(tray) };
  for (const x of C.extra || []) if (XP[x.id]) C.zones[x.id] = ids(XP[x.id]);
  for (const [gid, g] of Object.entries(C.groups || {})) if (holders[gid]) g.items = ids(holders[gid]);
}

// ---------- 도구 칸 자리·크기 ----------
const root = document.documentElement;
function layout() {
  const pos = C.pos;
  const vert = pos === 'left' || pos === 'right' || (pos === 'float' && C.dir === 'v');
  const rows = Math.max(1, Math.min(3, +C.rows || 1));
  pill.className = 'lego-zone pos-' + pos + (vert ? ' v' : '') + ' al-' + (C.align || 'center') + (rows > 1 ? ' grid' + (C.pack === false ? ' nopack' : '') : '');
  pill.style.setProperty('--rows', String(rows));
  pill.style.zoom = String(C.scale || 1);
  pill.style.left = pill.style.top = '';
  if (pos !== 'float') pill.style.maxWidth = '';
  document.body.classList.toggle('pill-float', pos === 'float');
  layoutX();
  measure();
}
let mt = 0;
// 비워 둘 자리 기억: 칸 자리·방향·크기·단추 수·창 폭이 같으면 가장 컸던 값을 씀 (이것들이 바뀌면 다시 잼)
let stick = { k: '', pt: 0, pb: 0, pl: 0, pr: 0, fpt: 0 };
const stickKey = () => { const v = document.getElementById('viewer'); return [C.pos, C.dir, C.scale, C.rows, (C.zones.pill || []).length, innerWidth, innerHeight, v ? v.clientWidth : 0].join('|'); };
function measure() {
  cancelAnimationFrame(mt);
  mt = requestAnimationFrame(() => {
    let changedTb = false;
    // 위 막대: 큰 블록이 있으면 막대도 그만큼 (--tbh)
    if (bar && bar.offsetHeight && root.style.getPropertyValue('--tbh') !== bar.offsetHeight + 'px') { root.style.setProperty('--tbh', bar.offsetHeight + 'px'); changedTb = true; }
    const vis = pill.offsetParent !== null && !pill.hidden;
    const z = C.scale || 1;
    const r = pill.getBoundingClientRect();
    const w = vis ? Math.round(r.width) : 0, h = vis ? Math.round(r.height) : 0;
    // 도구를 바꿀 때 칸이 한 줄↔두 줄로 바뀌어도(펜을 고르면 색·굵기가 더 나옴) 비워 둔 자리는 줄이지 않음 (11/19 — 쪽 크기가 계속 바뀌던 것)
    const k = stickKey();
    if (stick.k !== k) stick = { k, pt: 0, pb: 0, pl: 0, pr: 0, fpt: 0 };
    const keep = (side, v) => { if (!vis) return 0; stick[side] = Math.max(stick[side], v); return stick[side]; };
    const want = { pt: C.pos === 'top' ? keep('pt', h) : 0, pb: C.pos === 'bottom' ? keep('pb', h) : 0, pl: C.pos === 'left' ? keep('pl', w) : 0, pr: C.pos === 'right' ? keep('pr', w) : 0 };
    let changed = false;
    for (const [k, v] of Object.entries(want)) {
      const s = v + 'px';
      if (root.style.getPropertyValue('--' + k) !== s) { root.style.setProperty('--' + k, s); changed = true; }
    }
    if (C.pos === 'float' && vis) placeFloat(w, h, z); else floatPad();
    // 한 줄에 다 안 들어가 옆으로 밀어 보는 중이면 가장자리를 흐리게 (11/19)
    pill.classList.toggle('ovf', vis && !pill.classList.contains('v') && pill.scrollWidth > pill.clientWidth + 1);
    placeXs();
    // 꾸미기 창이 위 막대·도구 칸을 덮지 않게 (덮으면 그 단추를 끌 수 없음)
    if (editing) {
      let top = bar ? bar.getBoundingClientRect().bottom : 56;
      const pr = pill.getBoundingClientRect();
      if (vis && pr.top < innerHeight / 2) top = Math.max(top, pr.bottom);
      panel.style.maxHeight = Math.max(240, innerHeight - 40 - top - 14) + 'px';
    }
    if (changed || changedTb) window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('lego-layout'));
  });
}
// 떠 있는 칸이 움직일 수 있는 가로 범위: 보기 칸(#viewer) 안 — 창 전체 기준이면 왼쪽 쪽 목록 단추를 덮었음. 칸이 보기 칸보다 넓으면 창 전체
function floatArea(w, h) {
  const tbh = parseFloat(getComputedStyle(root).getPropertyValue('--tbh')) || 56;
  const top0 = tbh + 10, availH = innerHeight - 28 - h - top0 - 10;
  const v = document.getElementById('viewer');
  const vr = v && v.offsetParent !== null ? v.getBoundingClientRect() : null;
  if (vr && vr.width - w - 16 >= 0) return { x0: vr.left + 8, availW: vr.width - w - 16, top0, availH };
  return { x0: 8, availW: innerWidth - w - 16, top0, availH };
}
function placeFloat(w, h, z) {
  // 보기 칸(쪽 목록 오른쪽)보다 넓으면 두 줄로 접어 보기 칸 안에 둠 — 세로 화면에서 쪽 목록을 켜면 칸이 창 전체로 퍼져 쪽 목록 위 단추를 가렸음
  const v = document.getElementById('viewer');
  const vr = v && v.offsetParent !== null ? v.getBoundingClientRect() : null;
  if (vr && vr.width > 120 && C.dir !== 'v') {
    const mw = Math.floor((vr.width - 16) / z);
    const cur = parseFloat(pill.style.maxWidth) || 0;
    if (w > vr.width - 16 + 1 && cur !== mw) { pill.style.maxWidth = mw + 'px'; return; } // 줄어든 뒤 ResizeObserver 가 다시 부름
    if (cur && cur !== mw && w <= vr.width - 16) { pill.style.maxWidth = mw + 'px'; } // 보기 칸이 넓어지면 한도도 따라 (한 줄로 펴질 수 있게)
  } else if (pill.style.maxWidth) pill.style.maxWidth = '';
  const { x0, availW, top0, availH } = floatArea(w, h);
  const x = x0 + Math.max(0, availW) * Math.min(1, Math.max(0, C.fx ?? 0.5));
  const y = top0 + Math.max(0, availH) * Math.min(1, Math.max(0, C.fy ?? 0));
  // zoom 이 걸린 요소의 left/top 은 zoom 배율 안 좌표
  pill.style.left = (x / z) + 'px';
  pill.style.top = (y / z) + 'px';
  floatPad();
}
// 떠 있는 칸이 보기 칸 위쪽을 덮으면 첫 쪽 머리가 그 아래에서 시작하게 여백(--fpt, styles.css W3a) — 쪽 맨 위 48px 가 늘 가려지던 것
function floatPad() {
  let pad = 0;
  const v = document.getElementById('viewer');
  if (C.pos === 'float' && v && v.offsetParent !== null && pill.offsetParent !== null && !pill.hidden) {
    const pr = pill.getBoundingClientRect(), vr = v.getBoundingClientRect();
    if (pr.height && pr.top < vr.top + vr.height / 3 && pr.bottom > vr.top && pr.right > vr.left && pr.left < vr.right) pad = Math.max(0, Math.round(pr.bottom + 8 - vr.top - 24));
    // 떠 있는 칸도 한 줄↔두 줄로 바뀔 때 여백을 줄이지 않음 (11/19)
    const k = stickKey();
    if (stick.k !== k) stick = { k, pt: 0, pb: 0, pl: 0, pr: 0, fpt: 0 };
    pad = stick.fpt = Math.max(stick.fpt, pad);
  }
  const s = pad + 'px';
  if (root.style.getPropertyValue('--fpt') !== s) root.style.setProperty('--fpt', s);
  // 아이패드(네이티브 문서 화면)는 첫 쪽 머리가 떠 있는 칸 밑에서 시작 → 첫 쪽 북마크 단추만 그만큼 내림 (11/20)
  let ov = 0;
  if (C.pos === 'float' && v && pill.offsetParent !== null && !pill.hidden) { const pr = pill.getBoundingClientRect(), vr = v.getBoundingClientRect(); if (pr.top < vr.top + 40 && pr.bottom > vr.top && pr.left < vr.left + 80) ov = Math.max(0, Math.round(pr.bottom - vr.top + 2)); }
  const o2 = ov + 'px';
  if (root.style.getPropertyValue('--pill-ov') !== o2) root.style.setProperty('--pill-ov', o2);
}
new ResizeObserver(() => measure()).observe(pill);
if (bar) new ResizeObserver(() => measure()).observe(bar); // 위 막대 높이가 바뀌면(제목·큰 블록·안전 여백) 본문 자리도 바로
addEventListener('resize', () => { if (C.pos === 'float') measure(); });
// 쪽 목록을 열고 닫아 보기 칸 폭이 바뀌면 떠 있는 칸 자리도 (보기 칸 안에 머물게)
{ const v = document.getElementById('viewer'); if (v) new ResizeObserver(() => { if (C.pos !== 'float' || pill.offsetParent === null || pill.hidden) return; const r = pill.getBoundingClientRect(); placeFloat(Math.round(r.width), Math.round(r.height), C.scale || 1); }).observe(v); }

// 떠 있는 칸 끌어 옮기기 / 손잡이 터치 → 꾸미기
grip.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  e.preventDefault(); e.stopPropagation();
  const r0 = pill.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
  let moved = false;
  const mv = (ev) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true;
    if (C.pos !== 'float') return;
    const { x0, availW, top0, availH } = floatArea(r0.width, r0.height);
    C.fx = availW > 0 ? Math.min(1, Math.max(0, (r0.left + dx - x0) / availW)) : 0.5;
    C.fy = availH > 0 ? Math.min(1, Math.max(0, (r0.top + dy - top0) / availH)) : 0;
    placeFloat(r0.width, r0.height, C.scale || 1);
  };
  const up = () => {
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    if (moved) { save(); window.dispatchEvent(new Event('lego-layout')); } else edit(!editing);
  };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
});

// ---------- 꾸미기 ----------
let editing = false, picked = null;
function seg(items, cur, pick) {
  const s = el('div', 'seg sm');
  for (const [v, l] of items) { const b = el('button', String(v) === String(cur) ? 'on' : '', l); b.type = 'button'; b.dataset.v = String(v); b.onclick = () => pick(v); s.appendChild(b); }
  return s;
}
function row(label, ctl) { const r = el('div', 'lego-row'); r.append(el('span', 'lego-lbl', label), ctl); return r; }
let tab = 'place';
function renderPanel() {
  panel.replaceChildren();
  const h = el('div', 'lego-h');
  h.append(el('b', '', '도구 막대 꾸미기'), el('small', '', '단추를 끌어서 순서·자리를 바꿔요 (위 막대 ↔ 도구 칸 ↔ 서랍) · 터치하면 그 단추 꾸미기'));
  const done = el('button', 'btn filled lego-done', '완료'); done.type = 'button'; done.onclick = () => edit(false);
  h.appendChild(done);
  panel.appendChild(h);
  // 탭: 자리·모양 / 겉모양 / 세트
  const tabs = el('div', 'seg sm lego-tabs');
  for (const [k, l] of [['place', '자리·모양'], ['look', '겉모양'], ['sets', '세트']]) {
    const b = el('button', tab === k ? 'on' : '', l); b.type = 'button'; b.dataset.tab = k;
    b.onclick = () => { tab = k; renderPanel(); };
    tabs.appendChild(b);
  }
  panel.appendChild(tabs);
  shapeRow();
  // 서랍은 늘 위쪽에 (끌어 넣을 곳이 창 아래로 밀려 안 보이지 않게)
  const tw = el('div', 'lego-traywrap');
  tw.appendChild(el('span', 'lego-lbl', '서랍 — 안 쓰는 단추 (끌어서 다시 꺼내기)'));
  tw.appendChild(tray);
  panel.appendChild(tw);
  if (picked && BLK[picked]) panel.appendChild(pickedPanel());
  if (tab === 'place') placePanel();
  else if (tab === 'look') lookPanel();
  else setsPanel();
  const foot = el('div', 'lego-foot');
  const reset = el('button', 'btn sm outline', '처음 모양으로'); reset.type = 'button'; reset.onclick = () => preset(DEF());
  foot.appendChild(reset);
  panel.appendChild(foot);
}
/** '모양' 줄: 간소화 · 단추 이름 · 설정 창 간단히 (설정 창에 있던 '쉬운 보기'·'간소화 모드'를 여기로) */
function shapeRow() {
  const box = el('div', 'seg sm lego-shape');
  const W = window.__starter;
  const items = [
    ['simple', '간소화 (자주 쓰는 단추만)', () => !!C.simple, (v) => setSimple(v)],
    ['label', '단추 이름 보이기', () => !!(C.look && C.look.label), (v) => { C.look = { ...LOOK0, ...(C.look || {}), label: !!v }; save(); applyLook(); styleBlocks(); measure(); }],
  ];
  if (W) items.push(['easy', '설정 창 간단히 (자주 안 쓰는 설정 숨김)', () => !!W.easy(), (v) => W.setEasy(v)]);
  for (const [k, l, get, set] of items) {
    const b = el('button', 'lego-tg' + (get() ? ' on' : ''), l); b.type = 'button'; b.dataset.shape = k;
    b.setAttribute('aria-pressed', String(!!get()));
    b.onclick = () => { set(!get()); renderPanel(); };
    box.appendChild(b);
  }
  panel.appendChild(row('모양', box));
}
function placePanel() {
  panel.appendChild(row('도구 칸 자리', seg(POS, C.pos, (v) => { C.pos = v; save(); layout(); renderPanel(); })));
  const curDir = (C.pos === 'left' || C.pos === 'right' || (C.pos === 'float' && C.dir === 'v')) ? 'v' : 'h';
  panel.appendChild(row('도구 칸 방향', seg(DIRS, curDir, (v) => {
    C.dir = v;
    if (v === 'v' && (C.pos === 'top' || C.pos === 'bottom')) C.pos = 'left';
    if (v === 'h' && (C.pos === 'left' || C.pos === 'right')) C.pos = 'top';
    save(); layout(); renderPanel();
  })));
  panel.appendChild(row(curDir === 'v' ? '도구 칸 칸 수' : '도구 칸 줄 수', seg(ROWS, +C.rows || 1, (v) => { C.rows = v; save(); layout(); renderPanel(); })));
  if ((+C.rows || 1) > 1) panel.appendChild(row('빈 칸 메우기', seg([[true, '자동 — 뒤 단추가 채움'], [false, '놓은 자리 그대로']], C.pack !== false, (v) => { C.pack = v; save(); layout(); renderPanel(); })));
  panel.appendChild(row('도구 칸 크기', seg(SCALES, C.scale, (v) => { C.scale = v; save(); layout(); renderPanel(); })));
  if (C.pos !== 'float') panel.appendChild(row('도구 칸 정렬', seg(ALIGNS, C.align || 'center', (v) => { C.align = v; save(); layout(); renderPanel(); })));
  const ps = el('div', 'seg sm');
  for (const [k, p] of Object.entries(PRESETS)) { const b = el('button', '', p.label); b.type = 'button'; b.dataset.preset = k; b.onclick = () => preset(k); ps.appendChild(b); }
  panel.appendChild(row('모양 고르기', ps));
  // 도구 칸 더 만들기
  const xs = el('div', 'lego-xs');
  for (const x of C.extra || []) {
    const it = el('div', 'lego-xrow');
    it.append(el('b', '', x.name || '도구 칸 ' + x.id.slice(1)), seg(XPOS, x.pos, (v) => { x.pos = v; save(); layoutX(); measure(); renderPanel(); }), seg(DIRS, x.dir || 'v', (v) => { x.dir = v; save(); layoutX(); measure(); renderPanel(); }));
    const del = el('button', 'btn sm danger lego-x', '삭제'); del.type = 'button'; del.dataset.x = x.id; del.onclick = () => removeX(x.id);
    it.appendChild(del);
    xs.appendChild(it);
  }
  const add = el('button', 'btn sm outline lego-totray lego-addx'); add.innerHTML = '<svg aria-hidden="true"><use href="#i-plus"/></svg>도구 칸 더 만들기'; add.type = 'button'; add.onclick = addX;
  xs.appendChild(add);
  panel.appendChild(row('도구 칸 더', xs));
}
function lookPanel() {
  const L = C.look;
  const set = (k) => (v) => { L[k] = v; save(); applyLook(); styleBlocks(); measure(); renderPanel(); };
  panel.appendChild(row('비침 (투명도)', seg([[1, '불투명'], [0.85, '조금 비침'], [0.65, '많이 비침'], [0.45, '아주 많이']], L.alpha, set('alpha'))));
  panel.appendChild(row('모서리', seg([[6, '각지게'], [16, '조금 둥글게'], [28, '동글게']], L.radius, set('radius'))));
  panel.appendChild(row('그림자', seg([['none', '없음'], ['soft', '은은하게'], ['strong', '진하게']], L.shadow, set('shadow'))));
  panel.appendChild(row('테두리', seg([[true, '있음'], [false, '없음']], L.border, set('border'))));
  panel.appendChild(row('유리처럼 흐림', seg([[true, '켜기'], [false, '끄기']], L.blur, set('blur'))));
  panel.appendChild(el('p', 'lego-tip', '단추 하나만 색·아이콘·이름표를 바꾸려면 그 단추를 터치 누르세요.'));
}
// ---------- 세트 (지금 모양 저장·불러오기, 모드 1/2 와 연결) ----------
const SETS_KEY = 'legoSets';
function sets() { return { items: {}, for: {}, ...ls.get(SETS_KEY, {}) }; }
function saveSets(x) { try { localStorage.setItem(SETS_KEY, JSON.stringify(x)); } catch {} }
export function saveSet(name) {
  name = String(name || '').trim().slice(0, 30);
  if (!name) return false;
  readZones();
  const x = sets();
  let cm = null; try { cm = localStorage.getItem('legoCm'); } catch {}
  x.items[name] = { lego: clone(C), cm, at: Date.now() };
  saveSets(x);
  return true;
}
/** 막대 모양 통째로 바꾸기 (세트 불러오기·입문 프리셋) */
export function applyConfig(cfg) {
  closeGroup(true);
  C = { v: 1, ...clone(PRESETS.A), look: { ...LOOK0 }, bs: {}, groups: {}, extra: [], ...clone(cfg) };
  if (!C.moreV) { morePill(C); C.moreV = 1; } // 예전에 저장한 세트: 더 보기 단추를 도구 칸 끝으로
  C.look = { ...LOOK0, ...(C.look || {}) };
  save();
  // 지운 칸·묶음의 요소 정리
  for (const id of Object.keys(XP)) if (!C.extra.some((x) => x.id === id)) { XP[id].remove(); delete XP[id]; }
  for (const gid of Object.keys(holders)) if (!C.groups[gid]) { for (const k of [...holders[gid].children]) tray.appendChild(k); holders[gid].remove(); delete holders[gid]; if (BLK[gid]) { BLK[gid].remove(); delete BLK[gid]; } }
  picked = null; place(); layout(); if (editing) renderPanel(); markPicked();
  return true;
}
export function loadSet(name) {
  const it = sets().items[name];
  if (!it) return false;
  applyConfig(it.lego);
  if (it.cm != null) { try { localStorage.setItem('legoCm', it.cm); } catch {} if (window.__cmLego && window.__cmLego.reload) window.__cmLego.reload(); }
  return true;
}
function setsPanel() {
  const x = sets();
  const names = Object.keys(x.items).sort((a, b) => x.items[b].at - x.items[a].at);
  const list = el('div', 'lego-sets');
  if (!names.length) list.appendChild(el('span', 'lego-tip', '저장한 세트가 없어요 — 아래에 이름을 적고 저장하세요'));
  for (const n of names) {
    const it = el('div', 'lego-set');
    const b = el('button', 'lego-set-load', n); b.type = 'button'; b.dataset.set = n; b.title = '이 모양으로 바꾸기'; b.onclick = () => { loadSet(n); };
    const d = el('button', 'lego-set-del'); d.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>'; d.type = 'button'; d.title = '세트 삭제'; d.setAttribute('aria-label', n + ' 삭제');
    d.onclick = () => { const y = sets(); delete y.items[n]; for (const k of Object.keys(y.for)) if (y.for[k] === n) delete y.for[k]; saveSets(y); renderPanel(); };
    it.append(b, d); list.appendChild(it);
  }
  panel.appendChild(row('저장한 세트', list));
  const inp = el('input', 'field lego-set-name'); inp.type = 'text'; inp.placeholder = '이름 (예: 수업, 시험 공부, 발표)'; inp.maxLength = 30;
  const sv = el('button', 'btn sm outline lego-totray', '지금 모양 저장'); sv.type = 'button';
  const doSave = () => { if (saveSet(inp.value)) { renderPanel(); } else inp.focus(); };
  sv.onclick = doSave; inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doSave(); } e.stopPropagation(); };
  const sr = el('div', 'lego-set-new'); sr.append(inp, sv);
  panel.appendChild(row('새 세트', sr));
}

// ---------- 고른 단추 하나 꾸미기 ----------
function pickedPanel() {
  const r = el('div', 'lego-pick');
  const B = BLK[picked];
  const isGap = B.classList.contains('spacer');
  const isGroup = !!(C.groups || {})[picked];
  const inGrid = (+C.rows || 1) > 1 && B.parentElement === pill;
  if (isGap && !inGrid) r.append(el('b', '', '빈칸 크기'), seg(GAPS, (C.gap || {})[picked] || 'auto', (v) => { C.gap = C.gap || {}; if (v === 'auto') delete C.gap[picked]; else C.gap[picked] = v; save(); place(); measure(); renderPanel(); }));
  else if (!isGap) r.append(el('b', '', `'${nameOf(picked)}' 크기`), seg(BSIZES, C.size[picked] || 1, (v) => { if (v === 1) delete C.size[picked]; else C.size[picked] = v; save(); place(); measure(); renderPanel(); }));
  else r.append(el('b', '', `'${nameOf(picked)}'`));
  if (inGrid) r.append(el('b', '', '모양'), seg(SPANS, (C.span || {})[picked] || '', (v) => { C.span = C.span || {}; if (v) C.span[picked] = v; else delete C.span[picked]; save(); place(); measure(); renderPanel(); }));
  if (!isGap && B.matches('button, .tool, [data-act]') && !/^sep/.test(picked)) {
    const st = C.bs[picked] || {};
    const upd = (k, v) => { const o = { ...(C.bs[picked] || {}) }; if (v === '' || v == null) delete o[k]; else o[k] = v; if (Object.keys(o).length) C.bs[picked] = o; else delete C.bs[picked]; save(); styleBlocks(); measure(); renderPanel(); };
    const cs = el('div', 'lego-colors');
    for (const c of BCOLORS) {
      const b = el('button', 'lego-csw' + ((st.c || '') === c ? ' on' : '')); b.type = 'button'; b.dataset.c = c || 'none';
      b.title = c ? c : '기본 색'; b.setAttribute('aria-label', c ? '색 ' + c : '기본 색');
      if (c) b.style.background = c; else b.textContent = '기본';
      b.onclick = () => upd('c', c);
      cs.appendChild(b);
    }
    r.append(el('b', '', '아이콘 색'), cs);
    r.append(el('b', '', '아이콘 모양'), seg([['', '기본'], ['fill', '채움'], ['text', '글자로']], st.icon || '', (v) => upd('icon', v)));
    r.append(el('b', '', '이름표'), seg([['', '전체 설정대로'], ['on', '보이기'], ['off', '숨기기']], st.label || '', (v) => upd('label', v)));
  }
  if (isGroup) {
    const g = C.groups[picked];
    const nm = el('input', 'field lego-set-name'); nm.value = g.name || ''; nm.placeholder = '묶음 이름'; nm.maxLength = 20;
    nm.onkeydown = (e) => e.stopPropagation();
    nm.onchange = () => { g.name = nm.value.trim() || '묶음'; save(); refreshGroup(picked); };
    r.append(el('b', '', '묶음 이름'), nm);
    const kids = el('div', 'lego-gkids');
    for (const id of g.items || []) {
      const k = el('button', 'chip lego-gkid'); k.type = 'button'; k.textContent = nameOf(id) + ' ↑'; k.title = '묶음에서 꺼내기'; k.dataset.kid = id;
      k.onclick = () => ungroupOne(picked, id);
      kids.appendChild(k);
    }
    r.append(el('b', '', '안에 든 단추 (누르면 꺼냄)'), kids);
    const u = el('button', 'btn sm outline lego-totray', '묶음 풀기'); u.type = 'button'; u.onclick = () => dissolveGroup(picked);
    r.appendChild(u);
  } else if (!isGap && !LOCKED.has(picked) && !/^sep|^spacer/.test(picked) && picked !== 'more' && picked !== 'title') {
    const gs = el('div', 'seg sm lego-togroup');
    const nb = el('button', '', '새 묶음'); nb.type = 'button'; nb.onclick = () => { const gid = newGroup(picked); picked = gid; markPicked(); renderPanel(); };
    gs.appendChild(nb);
    for (const [gid, g] of Object.entries(C.groups || {})) { const b = el('button', '', g.name || '묶음'); b.type = 'button'; b.dataset.g = gid; b.onclick = () => { addToGroup(gid, picked); picked = gid; markPicked(); renderPanel(); }; gs.appendChild(b); }
    r.append(el('b', '', '묶음에 넣기 (누르면 펼쳐지는 단추)'), gs);
  }
  if (C.simple && picked !== 'more') {
    const keep = C.keep || SIMPLE_KEEP, on2 = keep.includes(picked);
    const k = el('button', 'btn sm outline lego-totray' + (on2 ? ' on' : ''), on2 ? '간소화 때도 보임' : '간소화 때 숨김'); k.type = 'button';
    k.onclick = () => { C.keep = on2 ? keep.filter((x) => x !== picked) : [...keep, picked]; save(); place(); measure(); renderPanel(); };
    r.appendChild(k);
  }
  if (!LOCKED.has(picked) && B.parentElement !== tray) {
    const t = el('button', 'btn sm outline lego-totray', isGroup ? '묶음째 서랍에 넣기' : '서랍에 넣기'); t.type = 'button';
    t.onclick = () => { tray.appendChild(BLK[picked]); readZones(); save(); picked = null; measure(); renderPanel(); markPicked(); };
    r.appendChild(t);
  }
  return r;
}
function dissolveQuiet(gid) { const b = BLK[gid], h = holders[gid]; if (b && h) for (const q of [...h.children]) b.before(q); if (b) b.remove(); if (h) h.remove(); delete BLK[gid]; delete holders[gid]; }
const nameOf = (id) => (C.groups && C.groups[id] ? C.groups[id].name || '묶음' : NAMES[id] || ((BLK[id] && BLK[id].title) || id).split(/ [—(]/)[0]);

// ---------- 겉모양 ----------
function applyLook() {
  const L = C.look || LOOK0;
  const s = root.style;
  s.setProperty('--lg-a', String(L.alpha ?? 1));
  // 값은 토큰으로: 모서리 동글게(28) = 알약, 조금 둥글게 = r-lg, 각지게 = r-sm · 그림자 은은하게 = e2, 진하게 = e3
  const r = +(L.radius ?? 28);
  s.setProperty('--lg-r', r >= 28 ? 'var(--r-full)' : r >= 16 ? 'var(--r-lg)' : 'var(--r-sm)');
  s.setProperty('--lg-sh', L.shadow === 'none' ? '0 0 0 0 transparent' : L.shadow === 'strong' ? 'var(--e3)' : 'var(--e2)');
  // 테두리 = 선 대신 머리카락 고리 한 겹 (어둡게 --edge, 밝게 옅은 검은 고리 — styles.css UI-B 의 --lg-ring)
  s.setProperty('--lg-bd', L.border === false ? '0 0 0 0 transparent' : 'var(--lg-ring)');
  s.setProperty('--lg-blur', L.blur === false ? 'none' : 'blur(12px)');
  document.body.classList.toggle('lego-labels', !!L.label);
}
// ---------- 블록 하나: 색·아이콘 모양·이름표 ----------
function styleBlocks() {
  for (const [id, b] of Object.entries(BLK)) {
    const st = (C.bs || {})[id] || {};
    if (st.c) b.style.setProperty('--blk-c', st.c); else b.style.removeProperty('--blk-c');
    b.classList.toggle('bs-c', !!st.c);
    b.classList.toggle('bs-fill', st.icon === 'fill');
    b.classList.toggle('bs-text', st.icon === 'text');
    b.classList.toggle('bs-label', st.label === 'on');
    b.classList.toggle('bs-nolabel', st.label === 'off');
    // 이름표(글자) — 이미 글자가 보이는 단추(복습·수업 모드 등)는 안 붙임
    if (b.matches('button') && !b.querySelector('.lego-name') && !/^sep|^spacer/.test(id) && id !== 'more') {
      const hasText = [...b.childNodes].some((n) => (n.nodeType === 3 && n.textContent.trim()) || (n.nodeType === 1 && n.tagName === 'SPAN' && !n.classList.contains('badge') && n.textContent.trim()));
      if (!hasText) { const n = el('span', 'lego-name', nameOf(id)); n.setAttribute('aria-hidden', 'true'); b.appendChild(n); }
    }
    const n = b.querySelector('.lego-name'); if (n && C.groups[id]) n.textContent = nameOf(id);
  }
}

// ---------- 묶음 (누르면 펼쳐지는 단추) ----------
const holders = {};
let gpop = null;
function groupEl(gid) {
  if (BLK[gid]) return BLK[gid];
  const b = el('button', 'tb btn icon lego-group'); b.type = 'button'; b.dataset.blk = gid;
  b.append(el('span', 'lg-ic'), el('i', 'lg-more'));
  b.addEventListener('click', (e) => { if (editing) return; e.stopPropagation(); if (gpop && gpop.dataset.g === gid) closeGroup(true); else openGroup(gid); });
  BLK[gid] = b;
  const h = el('div', 'lego-zone lego-ghold'); h.hidden = true; h.dataset.g = gid;
  holders[gid] = h; document.body.appendChild(h);
  // 안의 도구가 켜지면 묶음 단추도 켜진 것처럼 (그리고 그 도구 아이콘으로)
  new MutationObserver(() => refreshGroup(gid)).observe(h, { attributes: true, attributeFilter: ['class'], subtree: true });
  return b;
}
function ensureGroups() { for (const gid of Object.keys(C.groups || {})) groupEl(gid); }
function refreshGroup(gid) {
  const b = BLK[gid], g = (C.groups || {})[gid], h = holders[gid];
  if (!b || !g) return;
  const kids = (g.items || []).map((id) => BLK[id]).filter(Boolean);
  const act = kids.find((k) => k.classList.contains('active'));
  const rep = act || BLK[g.last] || kids[0];
  const ic = b.querySelector('.lg-ic');
  const svg = rep && rep.querySelector('svg');
  const sig = (rep ? rep.dataset.blk : '') + '|' + (svg ? svg.innerHTML.length : 0);
  if (ic.dataset.sig !== sig) { ic.dataset.sig = sig; if (svg) ic.replaceChildren(svg.cloneNode(true)); else ic.innerHTML = '<svg aria-hidden="true"><use href="#i-apps"/></svg>'; }
  b.classList.toggle('active', !!act);
  b.title = `${g.name || '묶음'} — ${kids.map((k) => nameOf(k.dataset.blk)).join(' · ')}`;
  b.setAttribute('aria-label', b.title);
  void h;
}
function openGroup(gid) {
  closeGroup(true);
  const b = BLK[gid], h = holders[gid];
  if (!b || !h) return;
  gpop = el('div', 'lego-zone lego-gpop'); gpop.dataset.g = gid;
  for (const k of [...h.children]) gpop.appendChild(k);
  document.body.appendChild(gpop);
  const r = b.getBoundingClientRect(), pw = gpop.offsetWidth, ph = gpop.offsetHeight;
  const below = r.bottom + 8 + ph < innerHeight - 30;
  const vert = !!b.closest('.v');
  let x = vert ? (r.right + 8 + pw < innerWidth ? r.right + 8 : r.left - pw - 8) : r.left + r.width / 2 - pw / 2;
  let y = vert ? r.top : below ? r.bottom + 8 : r.top - ph - 8;
  gpop.style.left = Math.max(8, Math.min(innerWidth - pw - 8, x)) + 'px';
  gpop.style.top = Math.max(8, Math.min(innerHeight - ph - 8, y)) + 'px';
  // 안의 단추를 누르면: 그 동작을 한 뒤 닫힘 (마지막에 쓴 것을 대표 아이콘으로)
  gpop.addEventListener('click', (e) => { const k = e.target.closest('[data-blk]'); if (!k) return; if (e.target.closest('input, select, textarea, label.jump, #swatches')) return; /* 찾기 칸 등은 열어 둔 채 (닫으면 키보드도 닫힘) */ C.groups[gid].last = k.dataset.blk; save(); setTimeout(closeGroup, 0); });
  setTimeout(() => document.addEventListener('pointerdown', outGroup, true), 0);
  window.dispatchEvent(new Event('lego-layout'));
}
function outGroup(e) { if (gpop && !gpop.contains(e.target) && !e.target.closest('.lego-group')) closeGroup(true); }
function closeGroup(force) {
  if (!gpop) return;
  // 묶음 안 글 칸(찾기 등)에 쓰는 중이면, 옮기면 포커스·키보드가 풀리니 포커스가 빠진 뒤에 닫음
  // (바깥을 눌러 닫을 땐 force — 그땐 키보드도 닫히는 게 맞음)
  const a = document.activeElement;
  if (force !== true && a && gpop.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) {
    const g = gpop;
    if (!g.dataset.waitClose) {
      g.dataset.waitClose = '1';
      g.addEventListener('focusout', () => setTimeout(() => { if (gpop === g && !g.contains(document.activeElement)) closeGroup(); else if (g.isConnected) delete g.dataset.waitClose; }, 0), { once: true });
    }
    return;
  }
  const gid = gpop.dataset.g, h = holders[gid];
  if (h) for (const k of [...gpop.children]) h.appendChild(k);
  gpop.remove(); gpop = null;
  document.removeEventListener('pointerdown', outGroup, true);
  refreshGroup(gid);
  window.dispatchEvent(new Event('lego-layout'));
}
function newGroup(firstId) {
  readZones();
  let n = 1; while (C.groups['grp' + n]) n++;
  const gid = 'grp' + n;
  C.groups[gid] = { name: '묶음 ' + n, items: [] };
  const b = groupEl(gid);
  const f = BLK[firstId];
  f.before(b);
  holders[gid].appendChild(f);
  readZones(); save(); styleBlocks(); refreshGroup(gid); measure();
  return gid;
}
function addToGroup(gid, id) {
  if (!holders[gid] || !BLK[id] || id === gid) return;
  holders[gid].appendChild(BLK[id]);
  readZones(); save(); refreshGroup(gid); measure();
}
function ungroupOne(gid, id) {
  const b = BLK[gid];
  if (!b || !BLK[id]) return;
  b.after(BLK[id]);
  readZones();
  if (!(C.groups[gid].items || []).length) return dissolveGroup(gid);
  save(); refreshGroup(gid); measure(); renderPanel();
}
function dissolveGroup(gid) {
  const b = BLK[gid], h = holders[gid];
  if (b && h) for (const k of [...h.children]) b.before(k);
  if (b) b.remove();
  if (h) h.remove();
  delete BLK[gid]; delete holders[gid]; delete C.groups[gid];
  picked = null;
  readZones(); save(); markPicked(); measure(); renderPanel();
}

// ---------- 도구 칸 더 만들기 (가장자리·떠 있게) ----------
const XP = {};
function ensureX() {
  for (const x of C.extra || []) {
    if (XP[x.id]) continue;
    const z = el('div', 'lego-zone lego-xpill'); z.id = 'lego-' + x.id; z.dataset.x = x.id;
    const g = el('button', 'lego-grip lego-xgrip'); g.type = 'button'; g.innerHTML = grip.innerHTML; g.title = '끌어서 옮기기 (떠 있게) · 누르면 꾸미기';
    g.setAttribute('aria-label', '이 도구 칸 옮기기');
    z.appendChild(g);
    xGrip(g, x.id);
    document.body.appendChild(z);
    XP[x.id] = z;
  }
}
function layoutX() {
  for (const x of C.extra || []) {
    const z = XP[x.id]; if (!z) continue;
    const vert = x.pos === 'left' || x.pos === 'right' ? x.dir !== 'h' : x.dir === 'v';
    z.className = 'lego-zone lego-xpill pos-' + x.pos + (vert ? ' v' : '') + (z.querySelector('[data-blk]') ? '' : ' empty');
    z.style.zoom = String(C.scale || 1);
  }
  placeXs();
}
function placeXs() {
  for (const x of C.extra || []) {
    const z = XP[x.id]; if (!z) continue;
    if (x.pos !== 'float') { z.style.left = z.style.top = ''; continue; }
    const zz = C.scale || 1, r = z.getBoundingClientRect();
    const tbh = parseFloat(getComputedStyle(root).getPropertyValue('--tbh')) || 56;
    const top0 = tbh + 10, availW = innerWidth - r.width - 16, availH = innerHeight - 28 - r.height - top0 - 10;
    z.style.left = (8 + Math.max(0, availW) * Math.min(1, Math.max(0, x.fx ?? 0.9))) / zz + 'px';
    z.style.top = (top0 + Math.max(0, availH) * Math.min(1, Math.max(0, x.fy ?? 0.4))) / zz + 'px';
  }
}
function xGrip(g, id) {
  g.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    const x = (C.extra || []).find((q) => q.id === id); if (!x) return;
    const z = XP[id], r0 = z.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    let moved = false;
    const mv = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) { moved = true; if (x.pos !== 'float') { x.pos = 'float'; layoutX(); } }
      const tbh = parseFloat(getComputedStyle(root).getPropertyValue('--tbh')) || 56;
      const top0 = tbh + 10, availW = innerWidth - r0.width - 16, availH = innerHeight - 28 - r0.height - top0 - 10;
      x.fx = availW > 0 ? Math.min(1, Math.max(0, (r0.left + dx - 8) / availW)) : 0.5;
      x.fy = availH > 0 ? Math.min(1, Math.max(0, (r0.top + dy - top0) / availH)) : 0;
      placeXs();
    };
    const up = () => {
      removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
      if (moved) { save(); window.dispatchEvent(new Event('lego-layout')); if (editing) renderPanel(); } else { if (!editing) edit(true); tab = 'place'; renderPanel(); }
    };
    addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  });
}
function addX() {
  readZones();
  let n = 1; while ((C.extra || []).some((x) => x.id === 'x' + n)) n++;
  C.extra = [...(C.extra || []), { id: 'x' + n, pos: 'right', dir: 'v', fx: 0.95, fy: 0.4 }];
  C.zones['x' + n] = [];
  save(); place(); layoutX(); measure(); renderPanel();
}
function removeX(id) {
  readZones();
  const z = XP[id];
  if (z) { for (const k of [...z.querySelectorAll(':scope > [data-blk]')]) tray.appendChild(k); z.remove(); delete XP[id]; }
  C.extra = (C.extra || []).filter((x) => x.id !== id);
  delete C.zones[id];
  readZones(); save(); measure(); renderPanel();
}
function teardown() {
  for (const gid of Object.keys(C.groups || {})) dissolveQuiet(gid);
  for (const x of C.extra || []) { const z = XP[x.id]; if (z) { for (const q of [...z.querySelectorAll(':scope > [data-blk]')]) tray.appendChild(q); z.remove(); delete XP[x.id]; } }
}
/** 남겨 둔 모양(설정 통째)으로 바꾸기 */
function useConfig(cfg) {
  teardown();
  C = cfg;
  save(); picked = null; place(); layout(); renderPanel(); markPicked();
}
function preset(k) {
  const keepFx = { fx: C.fx, fy: C.fy };
  const keep = { look: C.look, bs: C.bs }; // 겉모양·블록 색은 모양을 바꿔도 그대로 (처음 모양으로 = A 는 다 지움)
  teardown();
  C = { v: 1, ...morePill(clone(PRESETS[k])), look: { ...LOOK0 }, bs: {}, groups: {}, extra: [], moreV: 1, simpleV: 1, barV2: 1, nodocV: 1 };
  if (k !== 'A' && k !== 'S') Object.assign(C, keep);
  if ((k === 'A' || k === 'S') && C.pos === 'float') Object.assign(C, { fx: 0.5, fy: 0 }); else Object.assign(C, keepFx);
  delete C.label;
  save(); picked = null; place(); layout(); renderPanel(); markPicked();
}
function markPicked() { for (const b of Object.values(BLK)) b.classList.toggle('lego-picked', b.dataset.blk === picked); }
export function edit(on) {
  closeGroup(true);
  editing = !!on;
  document.body.classList.toggle('lego-edit', editing);
  panel.hidden = !editing;
  picked = null; markPicked();
  if (editing) { renderPanel(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
  else { readZones(); save(); }
  measure();
  window.dispatchEvent(new Event('lego-layout'));
}

// 꾸미는 동안엔 단추가 눌리지 않고 끌림
const zoneOf = (n) => n && n.closest && n.closest('#toolbar, #toolpill, #lego-tray, .lego-xpill');
document.addEventListener('click', (e) => {
  if (!editing) return;
  const z = zoneOf(e.target);
  if (z && !e.target.closest('.lego-grip')) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
document.addEventListener('pointerdown', (e) => {
  if (!editing || e.button > 0) return;
  const blk = e.target.closest && e.target.closest('[data-blk]');
  if (!blk || !zoneOf(blk)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  startDrag(e, blk);
}, true);

function startDrag(e, blk, size = null, after = null, hold = null) {
  drop.reset();
  const sx = e.clientX, sy = e.clientY;
  let ghost = null, lx = sx, ly = sy;
  const r = size || blk.getBoundingClientRect();
  const mv = (ev) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      ghost = blk.cloneNode(true);
      ghost.removeAttribute('id'); $$('[id]', ghost).forEach((x) => x.removeAttribute('id'));
      ghost.classList.add('lego-ghost');
      Object.assign(ghost.style, { width: r.width + 'px', height: r.height + 'px' });
      document.body.appendChild(ghost);
      blk.classList.add('lego-dragging');
    }
    lx = ev.clientX; ly = ev.clientY;
    ghost.style.transform = `translate(${ev.clientX - r.width / 2}px, ${ev.clientY - r.height / 2}px)`;
    if (hold && hold(ev.clientX, ev.clientY)) return; // ⋯ 판·⋯ 단추 위: 막대 안 단추들은 그대로
    if (dropAt(blk, ev.clientX, ev.clientY)) measure();
  };
  const up = () => {
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    if (ghost) { ghost.remove(); blk.classList.remove('lego-dragging'); readZones(); save(); measure(); }
    else if (editing) { picked = picked === blk.dataset.blk ? null : blk.dataset.blk; markPicked(); }
    renderPanel();
    if (after) after(lx, ly);
  };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}
/** 끄는 중: 손가락 아래 칸에, 가장 가까운 블록 앞/뒤로 바로 끼움 (lib/legodrop.mjs — 떨림 방지·부드럽게 비켜나기) */
const drop = dropper(() => [
  { el: tray, kind: 'row', pad: 8, accept: (b) => !LOCKED.has(b.dataset.blk) },
  { el: pill, kind: pill.classList.contains('grid') ? 'grid' : pill.classList.contains('v') ? 'col' : 'row', vfirst: pill.classList.contains('v'), pad: 14 },
  ...(C.extra || []).map((x) => ({ el: XP[x.id], kind: XP[x.id] && XP[x.id].classList.contains('v') ? 'col' : 'row', pad: 14 })),
  { el: bar, kind: 'row', pad: 6 },
]);
function dropAt(blk, x, y) {
  const moved = drop.move(blk, x, y);
  if (moved && grip.parentElement === pill && pill.firstElementChild !== grip) pill.prepend(grip);
  // ⋯ 단추는 도구 칸 끝에 고정 — 끄는 단추가 그 뒤로 가면 ⋯ 가 비켜나 '⋯ 에 놓기'가 안 됨 (11/16)
  const mb = BLK.more;
  if (moved && !editing && mb && mb !== blk && mb.parentElement === pill && blk.parentElement === pill && pill.lastElementChild !== mb) pill.appendChild(mb);
  if (moved) for (const z of Object.values(XP)) { const g = z.querySelector('.lego-xgrip'); if (g && z.firstElementChild !== g) z.prepend(g); z.classList.toggle('empty', !z.querySelector('[data-blk]')); }
  return moved;
}

// ---------- 문서 제목 ----------
export function setDocTitle(name, page) {
  const n = $('#dt-name'), p = $('#dt-page');
  if (n) { n.textContent = name || ''; n.title = name || ''; }
  if (p && p.textContent !== (page || '')) {
    p.textContent = page || '';
    // 제목 칸이 쪽 번호만큼은 넓게 (styles.css --dt-page-w): 옆 블록 위로 삐져나오지 않게
    requestAnimationFrame(() => { const w = p.scrollWidth; if (w && p.parentElement) p.parentElement.style.setProperty('--dt-page-w', w + 'px'); });
  }
}

// ---------- 시작 ----------
tagBlocks();
if (bar) bar.after(pill);
document.body.appendChild(panel);
renderPanel(); // 서랍이 늘 문서 안에 있게 (숨긴 단추도 querySelector 로 찾을 수 있게)
place();
layout();
window.__lego = { edit, get editing() { return editing; }, setSimple, pinBlock, isHidden, blockName, saveSet, loadSet, applyConfig, openGroup: (g) => openGroup(g), closeGroup, newGroup: (id) => newGroup(id), addX: () => addX(), applyLook, get: () => clone(C), set: (c) => { C = { ...C, ...c }; save(); place(); layout(); }, preset, PRESETS, layout: measure, pill, tray, title: setDocTitle };
