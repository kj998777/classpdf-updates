// 수업 모드: 전체 화면, 문제 하나씩(또는 페이지별) 크게 보기 + 판서 + 가림막
import { on, emit, S, $, $$, renderPage, drawStrokes, drawStroke, pushUndo, annChanged, currentColor, currentWidth, toast, INK, ERASER_SIZES, saveInk } from './core.mjs';
import { inRect } from './lib/geometry.mjs';
import { toggleTapeAt, ORDER, appendSafe } from './lib/ink.mjs';
import { captureStroke, captureErase, captureLasso } from './ink/input.mjs';
import { scribbleErase } from './lib/scribble.mjs';
import { openSelection, clearSelection, hasSelection, copySelection, deleteSelection, pasteInto, hasClipboard, editShape } from './ink/selection.mjs';
import { renderInkControls, closePopover, openPopover, isInkTool, isFamTool, rememberFam, lastInk, syncInkButtons, inkButtonTool, INK_NAMES, bumpSize, sizeToast, favColors } from './inkui.mjs';
import { laserAt, laserClear } from './laser.mjs';
import { attachVanish, vanishClear } from './vanish.mjs';
import { makeTip } from './hover.mjs';
import { chalkCanvas, chalkRegion, chalkInk } from './lib/chalk.mjs';
import { activeProfile, P } from './profiles.mjs';
import { pageBitmap, getPreview, scrollToPage, zoomFit, setZoom, nativeCrop, ndViewerResume, getViewDir, setViewDir } from './viewer.mjs';
import { ND, nd, ndRegister, ndLayout, ndInk, ndView, ndVisible, ndGate, ndSettled, itemOps } from './nativedoc.mjs';
import { presentDisplay, presenterDisplay } from './present.mjs';
import { openProjector, closeProjector, projectorOpen } from './stagecap.mjs';
import { perfCount } from './lib/dom.mjs';

const root = $('#classmode');
const stage = $('#cm-stage');
const cPdf = $('#cm-pdf');
const cInk = $('#cm-ink');
const objs = $('#cm-objs');
// 확대 중 바탕: 화면 맞춤(확대 안 한) 모습을 따로 그려 두고 확대 화면 뒤에서 같이 움직임
// → 확대한 뒤 줄이거나 옮겨도 선명하게 그려 둔 칸 밖이 비지 않음 (다시 그려지기 전까지 조금 흐린 그림)
const cBase = document.createElement('canvas');
cBase.id = 'cm-base';
cBase.hidden = true;
cPdf.before(cBase);
const BG0 = '#d5d8dd'; // 문제 둘레: 검정 펜 글씨가 잘 보이게 밝은 회색
const bg = () => (cm.chalk ? '#000' : BG0); // 칠판 모드면 둘레도 검정 (빛 안 나가게)
const barSpace = () => (cm.barMin ? 16 : 84); // 아래 도구 막대 자리 (접으면 문제를 더 크게)

const cm = {
  active: false,
  byRegion: true,
  slides: [],
  idx: 0,
  tool: 'pen',
  board: false,
  boardStrokes: [],
  boardUndo: [], boardRedo: [], // 빈 칠판 되돌리기 (11/25 검토: 칠판에서 ⌘Z 가 보이지 않는 문제 쪽 획을 지우던 것)
  geo: null,
  renderGen: 0,
  task: null,
  view: null, // 핀치 확대 상태 {K, ox, oy} (null = 화면 맞춤)
  pad: false, // 문제 옆 백지 (들어갈 때 지금 프로필 값으로)
  flow: true, // 이어 보기 (굿노트처럼 위아래로 이어서)
  fz: 1, // 이어 보기 확대 배율
  fx: 0, fy: 0, // 이어 보기 스크롤 위치 (px)
  lay: null, // 이어 보기 배치
  flowShown: -1, // 이어 보기에서 마지막으로 맞춰 보여 준 문제
  barMin: (() => { try { return localStorage.getItem('cmBarMin') === '1'; } catch { return false; } })(), // 아래 도구 막대 접기
  chalk: false, // 칠판 모드 (빔프로젝터로 칠판에 쏠 때)
};

export const isClassMode = () => cm.active;
export const classTool = () => cm.tool; // 펜 옆 단추 지우개(app.mjs)가 지금 수업 도구를 봄
// 막대에서 바꾼 이어 보기·옆 백지·칠판은 '지금 프로필'에 저장 → 다음에 들어갈 때 그대로 (들어갈 때 프로필 값으로 시작하므로)
// (setProfileField 는 applyProfile → 'profile' 알림까지 보내 연결한 막대 세트를 다시 싣기 때문에, 수업 중엔 P 를 고치고 같은 형식으로 저장만)
function savePref(k, v) {
  const pf = P[P.active];
  if (!pf) return;
  if (k === 'flow') pf.cmMove = v ? 'scroll' : 'flip';
  else pf[k] = !!v;
  try { localStorage.setItem('profiles', JSON.stringify(P)); } catch {}
}
// 예전 판(막대 값을 cmFlow·cmPad·cmChalk 에 따로 두던 것)에서 온 값은 처음 한 번 지금 프로필로 옮기고 지움.
// profiles.mjs 의 저장과 같은 형식('profiles' = P 그대로)으로 쓰되, 화면 적용(applyProfile)은 부르지 않음 (아직 시작 중)
(() => {
  try {
    const old = { cmFlow: localStorage.getItem('cmFlow'), cmPad: localStorage.getItem('cmPad'), cmChalk: localStorage.getItem('cmChalk') };
    if (old.cmFlow == null && old.cmPad == null && old.cmChalk == null) return;
    const pf = P[P.active];
    if (old.cmFlow != null) pf.cmMove = old.cmFlow === '0' ? 'flip' : 'scroll';
    if (old.cmPad != null) pf.pad = old.cmPad === '1';
    if (old.cmChalk != null) pf.chalk = old.cmChalk === '1';
    localStorage.setItem('profiles', JSON.stringify(P));
    for (const k of Object.keys(old)) localStorage.removeItem(k);
  } catch {}
})();
// ---------- 다른 모듈(cmextras: 정답 창·쪽 목록·타이머·지난 시간)이 쓰는 것 ----------
export function classInfo() {
  const sl = cm.slides[cm.idx];
  return { active: cm.active, idx: cm.idx, count: cm.slides.length, byRegion: cm.byRegion, board: cm.board, pages: pagesMode(),
    page: sl ? sl.page : S.current, n: sl && sl.rect ? sl.rect.n || null : null, sec: sl && sl.rect ? sl.rect.sec || null : null,
    regionId: sl && sl.rect ? sl.rect.id || null : null, label: sl ? sl.label : '', slides: cm.slides };
}
/** i 번째 문제(쪽)로 */
export function classGotoSlide(i) {
  if (!cm.active || !cm.slides.length) return;
  cm.board = false;
  cmLog.moves++;
  cm.idx = Math.max(0, Math.min(cm.slides.length - 1, i));
  resetView();
  render();
  if (pagesMode()) { const pg = cm.slides[cm.idx].page; requestAnimationFrame(() => scrollToPage(pg)); }
}
// 덧붙임 모듈(정답 창·메모·녹화 …)이 키·막대 단추를 먼저 받아 봄 — 여럿 등록 가능
const keyHooks = [], barHooks = [];
export function setClassHooks({ key, bar }) { if (key) keyHooks.push(key); if (bar) barHooks.push(bar); }
const keyHook = (e) => keyHooks.some((f) => f(e));
const barHook = (what, b) => barHooks.some((f) => f(what, b));
// ---------- 페이지별 + 이어 보기 = 일반 보기 화면 그대로 (도구 막대만 수업 모드) ----------
// 일반 보기와 똑같이 부드럽게 스크롤·확대되도록, 수업 모드 그림판 대신 일반 보기 쪽들을 전체 화면으로 보여 줌
// 페이지별 보기는 보기 화면을 그대로 씀: 이어 보기(F)면 아래로 올리기, 아니면 옆으로 넘기기(한 장씩 착 붙음)
const pagesMode = () => cm.active && !cm.byRegion && !cm.board;
let vSaved = null;
function syncPages() {
  const on = pagesMode();
  const was = document.body.classList.contains('cm-pages');
  document.body.classList.toggle('cm-chalk', on && cm.chalk);
  if (on !== was) {
    document.body.classList.toggle('cm-pages', on);
    root.classList.toggle('pages', on);
    if (on) {
      vSaved = { zoom: S.zoom, fit: S.fitWidth, dir: getViewDir() };
      const pg = cm.slides[cm.idx] ? cm.slides[cm.idx].page : S.current;
      setViewDir(cm.flow ? 'v' : 'h');
      requestAnimationFrame(() => { zoomFit(); scrollToPage(pg); });
    } else if (vSaved) {
      const v = vSaved;
      vSaved = null;
      setViewDir(v.dir);
      requestAnimationFrame(() => { if (v.fit) zoomFit(); else setZoom(v.zoom, false); });
    }
  } else if (on && getViewDir() !== (cm.flow ? 'v' : 'h')) setViewDir(cm.flow ? 'v' : 'h');
  bodyTool();
  return on;
}
/** 일반 보기 쪽에 쓸 도구 (손 = 선택: 가림막 열기·화면 이동) */
function bodyTool() {
  if (!pagesMode()) return;
  const t = cm.tool === 'hand' ? 'select' : cm.tool;
  S.tool = t;
  document.body.className = document.body.className.replace(/\btool-\S+/g, '').trim() + ' tool-' + t;
}
on('current', () => {
  if (!pagesMode()) return;
  const k = cm.slides.findIndex((sl) => sl.page === S.current);
  emit('lastpage');
  if (k >= 0 && k !== cm.idx) { cm.idx = k; $('#cm-pos').textContent = `${cm.idx + 1} / ${cm.slides.length}`; $('#cm-count').textContent = cm.slides[k].label; reportClass(); }
});

// 수업 모드에서 직접 고친 판서: 화면은 여기서 이미 그렸으니, 저장 알림이 다시 전체를 그리지 않게
let selfEdit = false;
function annEdit(pages) { selfEdit = true; try { annChanged(pages); } finally { selfEdit = false; } }

/** 번호로 이동: loc = {page, rect, regionId?, n} */
export function classGoto(loc) {
  if (!cm.active) return false;
  let k = -1;
  // 같은 번호가 여러 개(선택과목)일 수 있어 상자 id 로 먼저, 없으면 번호(+과목)로
  if (cm.byRegion && loc.regionId) k = cm.slides.findIndex((s) => s.rect.id === loc.regionId);
  if (cm.byRegion && k < 0 && loc.n) k = cm.slides.findIndex((s) => s.rect.n === loc.n && (!loc.sec || s.rect.sec === loc.sec));
  if (k < 0) {
    if (cm.byRegion) { cm.byRegion = false; buildSlides(); }
    k = cm.slides.findIndex((s) => s.page === loc.page);
  }
  if (k < 0) return false;
  cm.board = false;
  cm.idx = k;
  resetView();
  render();
  return true;
}
export function classGotoPage(p) {
  if (!cm.active) return false;
  if (cm.byRegion) { const k = cm.slides.findIndex((s) => s.page >= p); if (k >= 0) { cm.idx = k; resetView(); render(); return true; } }
  const k = cm.slides.findIndex((s) => s.page === p);
  if (k < 0) return false;
  cm.idx = k; cm.board = false; resetView(); render();
  return true;
}

function buildSlides() {
  const hasRegions = S.ann.some((p) => p.regions.length);
  if (!hasRegions) cm.byRegion = false;
  cm.slides = [];
  if (cm.byRegion) {
    let n = 0;
    S.ann.forEach((p, i) => p.regions.forEach((r) => { ++n; cm.slides.push({ page: i, rect: r, n: r.n || n, label: (r.sec && r.sec !== '공통' ? r.sec + ' ' : '') + (r.label || `문제 ${r.n || n}`) }); }));
  } else {
    S.sizes.forEach((_, i) => cm.slides.push({ page: i, rect: { x: 0, y: 0, w: 1, h: 1 }, label: `${i + 1}쪽` }));
  }
  $('[data-cm=mode]').textContent = cm.byRegion ? '문제별' : '쪽별';
  cm.lay = null;
  if (typeof flowInkCache !== 'undefined') flowInkClear(); // 크기 셈(flowInkPixels)도 같이 0 으로 (11/25 검토: 셈이 계속 불어 매번 다 버리고 다시 그리던 것)
  cm.flowShown = -1;
}

const cmLog = { t: 0, moves: 0 };
export function enterClassMode() {
  if (!S.pdf) return;
  try { window.dispatchEvent(new Event('classmode-enter')); } catch {} // 도구 막대 꾸미기 중이면 끝냄 등
  cmLog.t = performance.now(); cmLog.moves = 0; (typeof window !== 'undefined' && window.__say ? window.__say : () => {})('[class] 수업 모드 들어감');
  cm.view = null;
  cm.lay = null;
  cm.flowShown = -1;
  cm.active = true;
  cm.board = false;
  cm.tool = isInkTool(S.tool) || ['eraser', 'lasso', 'laser', 'vanish'].includes(S.tool) ? S.tool : 'pen';
  // 지금 모드(수업용·공부용)의 시작 값: 문제별/페이지별 · 넘기기/올리기 · 옆 백지 · 칠판 · 시작 도구
  const pf = activeProfile();
  cm.byRegion = pf.cmBy !== 'page';
  cm.flow = pf.cmMove === 'scroll';
  cm.pad = !!pf.pad && !cm.flow;
  cm.chalk = !!pf.chalk;
  if (pf.tool === 'pen' || pf.tool === 'hl') cm.tool = pf.tool;
  buildSlides();
  if (cm.byRegion && !S.ann.some((p) => p.regions.length)) toast('문제 영역이 없어 쪽별로 보여 줘요. (문제 찾기 또는 영역 도구로 지정)', false, 4000);
  // 현재 페이지의 첫 슬라이드부터
  const k = cm.slides.findIndex((s) => s.page >= S.current);
  cm.idx = Math.max(0, k);
  if (ND()) {
    // 아이패드: 네이티브 문제가 닿을 때까지 회색 무대로 (ndflowAfter) — 지난 수업 모드의 웹 그림(칠판 등)이 남아 비치지 않게 비움
    ndflowNow(false);
    for (const c of [cPdf, cInk]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  }
  root.hidden = false;
  window.native.setFullscreen(true, presentDisplay());
  const pd = presenterDisplay();
  if (pd != null) startPresenter(pd);
  updateBar();
  setTimeout(render, 120);
  showIntro();
}
// 처음 들어올 때 한 번: 수업 모드가 무엇이고 왜 따로 있는지 (11/25 피드백 '수업 모드가 왜 따로 있는지 모르겠어요')
function showIntro(force) {
  try { if (!force && localStorage.getItem('cmIntroSeen')) return; } catch { return; }
  if (root.querySelector('#cm-intro')) return;
  const box = document.createElement('div');
  box.id = 'cm-intro';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', '수업 모드 소개');
  const card = document.createElement('div');
  card.className = 'ci-card';
  const h = document.createElement('b'); h.className = 'ci-h'; h.textContent = '수업 모드는 설명할 때 쓰는 화면이에요';
  const p = document.createElement('p'); p.className = 'ci-p'; p.textContent = '보통 화면은 PDF 전체를 보며 필기하는 곳이고, 수업 모드는 문제를 하나씩 크게 띄워 학생과 같이 보며 설명하는 곳이에요.';
  const ul = document.createElement('ul'); ul.className = 'ci-l';
  for (const [t, d] of [
    ['한 문제씩 크게', '문제 찾기로 찾은 문제를 화면 가득 한 문제씩 보여 줘요. 문제가 없으면 한 쪽씩 보여 줘요.'],
    ['풀이 칸이 넉넉해요', '문제 옆 빈 종이나 빈 칠판에 마음껏 쓸 수 있고, 쓴 것은 문제마다 따로 저장돼요.'],
    ['수업 도구가 한곳에', '레이저(잠깐 보였다 사라지는 선), 테이프(답을 가렸다 떼는 것), 타이머, 수업 녹화가 아래 막대에 있어요.'],
    ['넘기기와 끝내기', '아래 막대의 ‹ › 로 다음 문제로 가요. 끝낼 때는 왼쪽 위 「‹ 나가기」를 누르세요.'],
  ]) { const li = document.createElement('li'); const bt = document.createElement('b'); bt.textContent = t; const sp = document.createElement('span'); sp.textContent = d; li.append(bt, sp); ul.appendChild(li); }
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn filled ci-ok'; ok.textContent = '알겠어요, 시작하기';
  const close = () => { try { localStorage.setItem('cmIntroSeen', '1'); } catch {} box.remove(); };
  ok.onclick = close;
  box.addEventListener('pointerdown', (e) => { if (e.target === box) close(); });
  card.append(h, p, ul, ok);
  box.appendChild(card);
  root.appendChild(box);
}
window.__cmIntro = () => showIntro(true);
// 발표자 화면: 이 창은 선생님 화면(가림막 아래가 비쳐 보이고 정답·메모 창), 고른 모니터엔 학생 화면(문제·판서만)
async function startPresenter(displayId) {
  root.classList.add('presenter');
  document.body.classList.add('cm-presenter');
  const ok = await openProjector(displayId, {
    onKey: (e) => { if (classKey(e)) e.preventDefault(); },
    // 학생 화면의 작은 도구 칸 (지우개 · 펜 색)
    tools: {
      state: () => ({ tool: cm.tool === 'eraser' ? 'eraser' : 'pen', color: S.penColor, colors: [...new Set([...favColors('pen').filter(Boolean).slice(0, 4), S.penColor])].slice(0, 5) }),
      color: (c) => { S.penColor = c; if (cm.tool !== 'pen' && cm.tool !== 'fn') setTool('pen'); updateBar(); },
      eraser: () => { if (cm.tool === 'eraser') setTool(lastInk()); else setTool('eraser'); },
    },
    onClosed: () => { if (cm.active) { root.classList.remove('presenter'); document.body.classList.remove('cm-presenter'); emit('presenter', false); toast('학생 화면 창이 닫혔어요'); } },
  });
  if (!ok) { root.classList.remove('presenter'); document.body.classList.remove('cm-presenter'); toast('학생 화면 창을 못 열었어요', true); return; }
  emit('presenter', true);
}
export const isPresenter = () => cm.active && projectorOpen();
window.__classTest = { startPresenter, setTool: (t) => setTool(t), tool: () => cm.tool }; // 점검용 (모니터 하나에서도 발표자 화면을 열어 봄)

/** 수업 모드를 끝낸 뒤 보기 화면 배치가 네이티브에 닿았을 때 (아이패드) — 그 뒤에 보던 쪽으로 옮겨야 함 */
let resumed = null;
export const classResumed = () => resumed;
export function exitClassMode() {
  if (!cm.active) return;
  (typeof window !== 'undefined' && window.__say ? window.__say : () => {})(`[class] 수업 모드 나감 · ${Math.round((performance.now() - (cmLog.t || performance.now())) / 1000)}초 · 넘김 ${cmLog.moves}번`);
  emit('happy', { what: 'class', sec: Math.round((performance.now() - (cmLog.t || performance.now())) / 1000) }); // 별점 부탁 때 (review.mjs)
  clearSelection();
  closePopover();
  closeGrid();
  cm.active = false;
  if (projectorOpen() || root.classList.contains('presenter')) { closeProjector(); root.classList.remove('presenter'); document.body.classList.remove('cm-presenter'); emit('presenter', false); }
  reportClass();
  syncPages();
  // 아이패드: 보기 화면 배치가 네이티브에 닿을 때까지 수업 모드 화면(네이티브 문제·칠판)을 그대로 둠 (11/25 깜빡임 —
  // 먼저 숨기면 투명한 보기 화면 아래로 옛 수업 배치나 빈 화면이 몇 장면 보였음)
  const ndWait = ND();
  ndfGen++;
  if (!ndWait) root.hidden = true;
  laserClear(); vanishClear();
  window.native.setFullscreen(false);
  releaseClassMemory();
  if (!ndWait) root.classList.remove('ndflow');
  ndFlowKey = ''; ndSingleKey = '';
  resumed = ND() ? ndViewerResume() : null;
  if (ndWait) {
    const fin = () => { if (!cm.active) { root.hidden = true; root.classList.remove('ndflow'); } };
    setTimeout(fin, 1500); // 네이티브가 답을 안 주면
    resumed = resumed ? resumed.then(fin, fin) : (fin(), null); // app.mjs 가 이 뒤에 '숨겨졌으면 보던 쪽으로'를 부름 → 숨기기가 먼저
  }
  const s = cm.slides[cm.idx];
  return s ? s.page : S.current;
}
/** 수업 모드를 끝내면 문제 그림·판서 그림 메모리를 놓아 줌 */
function releaseClassMemory() {
  releaseSlideBitmaps();
  flowInkClear();
  inkSnap = null;
}

/** 문제 그림 캐시(앞뒤 문제·이어 보기 가장 선명한 것·확대 타일)를 비우고 그림을 닫음 */
function releaseSlideBitmaps() {
  const bmps = new Set();
  for (const e of slideCache.values()) if (e.bmp) bmps.add(e.bmp);
  for (const v of flowBest.values()) if (v.bmp) bmps.add(v.bmp);
  for (const t of flowTiles.values()) if (t.bmp) bmps.add(t.bmp);
  slideCache.clear(); flowBest.clear(); flowTiles.clear(); slideBytes = 0; flowBestBytes = 0;
  for (const b of bmps) { try { if (b && b.close) b.close(); } catch {} }
}
// 다른 문서를 열거나 쪽을 고쳐 다시 읽으면: 옛 문서 그림은 다시 쓸 일이 없음 (열쇠에 문서 판이 들어 있어 메모리만 차지)
on('docloaded', () => { releaseSlideBitmaps(); slidePagesIdx = null; });

// 앱 업데이트(다시 켜기) 뒤에 수업 모드를 같은 자리로 되살리려고, 지금 수업 모드 상태를 앱에 알려 둠
let csT = 0;
let lastSlideKey = '';
function reportClass() {
  const sk = cm.active ? cm.idx + ':' + cm.slides.length + ':' + cm.byRegion + ':' + cm.board : 'off';
  if (sk !== lastSlideKey) { lastSlideKey = sk; emit('classslide'); }
  clearTimeout(csT);
  csT = setTimeout(() => {
    const sl = cm.slides[cm.idx];
    try { window.native.classState && window.native.classState(cm.active ? { active: true, idx: cm.idx, byRegion: cm.byRegion, page: sl ? sl.page : S.current, regionId: sl && sl.rect ? sl.rect.id || null : null } : { active: false }); } catch {}
  }, 300);
}
/** 업데이트 뒤 되살리기: 같은 보기(문제별/페이지별)·같은 문제(쪽)로 */
export function classRestore(st) {
  if (!cm.active || !st) return;
  const hasRegions = S.ann.some((p) => p.regions.length);
  cm.byRegion = !!st.byRegion && hasRegions;
  buildSlides();
  let k = -1;
  if (st.regionId) k = cm.slides.findIndex((x) => x.rect && x.rect.id === st.regionId);
  if (k < 0 && st.page != null) k = cm.byRegion ? cm.slides.findIndex((x) => x.page >= st.page) : cm.slides.findIndex((x) => x.page === st.page);
  if (k < 0) k = Math.min(cm.slides.length - 1, Math.max(0, st.idx | 0));
  cm.idx = Math.max(0, k);
  cm.board = false;
  resetView();
  render();
}
function updateBar() {
  reportClass();
  $$('#cm-bar .tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === cm.tool));
  syncInkButtons($$('#cm-bar .tool[data-ink]'), cm.tool);
  // className 을 통째로 바꾸면 다른 곳이 붙인 표시(has-strip 등)가 지워지고, 같은 값이어도 막대 다시 맞추기가 돌아서 — 바뀐 것만
  for (const c of [...root.classList]) if (c.startsWith('tool-') && c !== 'tool-' + cm.tool) root.classList.remove(c);
  if (!root.classList.contains('tool-' + cm.tool)) root.classList.add('tool-' + cm.tool); // 이미 있으면 안 건드림 (막대 다시 맞추기가 돌지 않게)
  root.classList.toggle('chalk', !!cm.chalk);
  root.classList.toggle('pages', !!pagesMode());
  $('[data-cm=chalk]').classList.toggle('on', cm.chalk);
  $('#cm-bar').hidden = cm.barMin;
  $('#cm-handle').hidden = !cm.barMin;
  $('[data-cm=board]').classList.toggle('on', cm.board);
  $('[data-cm=pad]').classList.toggle('on', cm.pad && !cm.board && !cm.flow);
  $('[data-cm=flow]').classList.toggle('on', cm.flow);
  const s = cm.slides[cm.idx];
  // 수업 모드에서 넘긴 쪽도 '마지막으로 본 쪽'으로 (다음에 열 때 그 쪽부터)
  if (s && !cm.board && S.current !== s.page) { S.current = s.page; emit('lastpage'); }
  const pos = `${cm.idx + 1} / ${cm.slides.length}`, cnt = cm.board ? '빈 칠판' : s ? s.label : '';
  if ($('#cm-pos').textContent !== pos) $('#cm-pos').textContent = pos;
  if ($('#cm-count').textContent !== cnt) $('#cm-count').textContent = cnt;
  // 색 칸은 도구·색·굵기가 바뀔 때만 다시 만듦 (문제를 넘길 때마다 만들면 막대 다시 맞추기가 돌아 펜이 늦어짐)
  const sig = cm.tool + '|' + JSON.stringify(INK);
  const sw = $('#cm-swatches');
  if (sw.__sig !== sig || !sw.childElementCount) { sw.__sig = sig; renderInkControls(sw, { tool: cm.tool, onChange: () => {}, pick: (v) => setTool(v) }); }
}

function geometry() {
  const W = stage.clientWidth, H = stage.clientHeight;
  if (cm.board) return { W, H, board: true };
  const s = cm.slides[cm.idx];
  const { w: Wd, h: Hd } = S.sizes[s.page];
  const r = s.rect;
  const rx = r.x * Wd, ry = r.y * Hd, rw = r.w * Wd, rh = r.h * Hd;
  const availH = H - barSpace() - 16;
  // 옆 백지: 문제는 왼쪽 절반, 오른쪽은 빈 종이
  const Wl = cm.pad ? Math.round(W * 0.5) : W;
  const K0 = fitK(s, W, H);
  const ox0 = (Wl - rw * K0) / 2 + (cm.pad ? 4 : 0);
  const oy0 = 12 + (availH - rh * K0) / 2;
  const pad = cm.pad ? { x: Wl + 8, y: 12, w: W - Wl - 24, h: availH, key: s.rect.id || `page${s.page}`, diag: Math.hypot(Wd, Hd) * K0 } : null;
  const v = cm.view;
  return { W, H, Wd, Hd, rx, ry, rw, rh, K0, ox0, oy0, K: v ? v.K : K0, ox: v ? v.ox : ox0, oy: v ? v.oy : oy0, page: s.page, rect: r, pad };
}

/** 화면 맞춤 배율 (옆 백지가 있으면 왼쪽 절반에 맞춤) */
function fitK(s, W, H) {
  const { w: Wd, h: Hd } = S.sizes[s.page];
  const Wl = cm.pad ? Math.round(W * 0.5) : W;
  return Math.min((Wl - 32) / (s.rect.w * Wd), (H - barSpace() - 16) / (s.rect.h * Hd));
}

/** 옆 백지의 판서 (문제마다 따로, 판서 파일에 같이 저장) */
function padStrokes(g) {
  const pa = S.ann[g.page];
  pa.pads ||= {};
  return (pa.pads[g.pad.key] ||= []);
}
function setPadStrokes(g, st) { S.ann[g.page].pads ||= {}; S.ann[g.page].pads[g.pad.key] = st; }
const padMap = (g) => (x, y) => [g.pad.x + x * g.pad.w, g.pad.y + y * g.pad.h];
/**
 * 문제 둘레(위·아래·옆 회색 칸) 판서 — 문제마다 따로 저장 (S.ann[쪽].margins[문제 id]).
 * 좌표: 문제 왼쪽 위 = (0,0), 문제 가로 길이 = 1 (세로도 같은 단위) → 화면 크기·옆 백지·막대 접기가 바뀌어도 문제에 붙어 있음
 */
const slideKey = (g) => g.rect.id || `page${g.page}`;
function marginStrokes(g) { const pa = S.ann[g.page]; pa.margins ||= {}; return (pa.margins[slideKey(g)] ||= []); }
function setMarginStrokes(g, st) { const pa = S.ann[g.page]; pa.margins ||= {}; pa.margins[slideKey(g)] = st; }
const mUnit = (g) => g.rw * g.K; // 문제 가로 길이(화면 px)
const marginMap = (g) => (u, v) => [g.ox + u * mUnit(g), g.oy + v * mUnit(g)];
const inProblem = (g, X, Y) => X >= g.ox && X <= g.ox + g.rw * g.K && Y >= g.oy && Y <= g.oy + g.rh * g.K;
/** 둘레 판서를 그릴 수 있는 곳: 옆 백지가 있으면 그 왼쪽까지 */
const marginClipW = (g) => (g.pad ? g.pad.x - 4 : g.W);
/** 손가락 터치(아이패드): 화면 좌표(clientX/Y)의 테이프 떼기/붙이기 · 가림막 열기/닫기. 수업 모드가 아니거나 페이지별(보기 화면)이면 null */
export function classTapAt(cx, cy) {
  if (!cm.active || pagesMode()) return null;
  const r = stage.getBoundingClientRect();
  const X = cx - r.left, Y = cy - r.top;
  let g = cm.geo;
  if (cm.flow && !cm.board && cm.lay) {
    flowStopAnim();
    if (flowShifted || flowRaf) { if (flowRaf) { cancelAnimationFrame(flowRaf); flowRaf = 0; } drawFlow(); }
    const i = flowSlideAt(Y);
    if (i < 0) return false;
    g = cm.geo = flowGeo(i);
    if (i !== cm.idx) { cm.idx = cm.flowShown = i; updateBar(); }
  }
  if (!g) return false;
  if (tapeTapAt(g, X, Y)) return true;
  if (g.board || !inProblem(g, X, Y)) return false;
  const [x, y] = toPage(g, X, Y);
  const cover = S.ann[g.page].covers.find((c) => inRect(c, x, y));
  if (!cover) return false;
  cover.open = !cover.open;
  annEdit(g.page);
  renderCovers();
  return true;
}
/** 화면 좌표(X,Y) 에 있는 테이프를 떼기/붙이기 (문제·옆 백지·둘레 어디든) → 바꿨으면 true */
function tapeTapAt(g, X, Y) {
  let hit = false;
  if (g.pad && X >= g.pad.x && X <= g.pad.x + g.pad.w && Y >= g.pad.y && Y <= g.pad.y + g.pad.h) {
    const p = g.pad;
    hit = toggleTapeAt(padStrokes(g), (X - p.x) / p.w, (Y - p.y) / p.h, p.h / p.w, p.diag / p.w);
  } else if (g.board) hit = toggleTapeAt(cm.boardStrokes, X / g.W, Y / g.H, g.H / g.W);
  else if (inProblem(g, X, Y)) { const [x, y] = toPage(g, X, Y); hit = toggleTapeAt(S.ann[g.page].strokes, x, y, g.Hd / g.Wd); }
  else { const U = mUnit(g); hit = toggleTapeAt(marginStrokes(g), (X - g.ox) / U, (Y - g.oy) / U, 1, (Math.hypot(g.Wd, g.Hd) * g.K) / U); }
  if (!hit) return false;
  if (g.board) emit('classboard'); else annEdit(g.page);
  drawInk();
  return true;
}
/** 옆 백지 종이 그리기 (PDF 캔버스 위) */
function paintPad(c, g, dpr) {
  if (!g.pad) return;
  const p = g.pad;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (cm.chalk) {
    // 칠판: 빈 종이도 검정, 선생님 화면에서만 겨우 보이는 테두리
    c.fillStyle = '#000';
    c.fillRect(p.x * dpr, p.y * dpr, p.w * dpr, p.h * dpr);
    c.strokeStyle = '#1a1a1a';
    c.lineWidth = dpr;
    c.strokeRect(p.x * dpr + 0.5, p.y * dpr + 0.5, p.w * dpr - 1, p.h * dpr - 1);
  } else {
    c.fillStyle = '#ffffff';
    c.shadowColor = 'rgba(0,0,0,.25)';
    c.shadowBlur = 8 * dpr;
    c.fillRect(p.x * dpr, p.y * dpr, p.w * dpr, p.h * dpr);
  }
  c.restore();
}

// ---------- 핀치 확대 / 두 손가락 이동 (굿노트처럼) ----------
let viewTimer = 0;
function resetView() { cm.view = null; clearTransforms(); } // (이어 보기는 넘겨도 확대 배율 그대로)
function clearTransforms() { for (const el of [cPdf, cInk, objs]) el.style.transform = ''; baseTransform(); }
function applyTransforms() {
  const g = cm.geo, v = cm.view;
  if (!g || g.board) return;
  const K = v ? v.K : g.K0, ox = v ? v.ox : g.ox0, oy = v ? v.oy : g.oy0;
  const sc = K / g.K;
  const t = `translate(${ox - g.ox * sc}px, ${oy - g.oy * sc}px) scale(${sc})`;
  for (const el of [cPdf, cInk, objs]) { el.style.transformOrigin = '0 0'; el.style.transform = t; }
  baseTransform();
}
/** 바탕(화면 맞춤 그림)을 지금 확대 상태에 맞춰 놓기 — 확대 안 했거나 이어 보기·칠판이면 숨김 */
function baseTransform() {
  const g = cm.geo;
  // 확대 중이거나, 화면에 남은 그림이 확대 상태로 그린 것이면(맞춤으로 줄인 직후 다시 그리기 전) 바탕을 보여 줌
  const zoomedPaint = g && !g.board && (g.K !== g.K0 || g.ox !== g.ox0 || g.oy !== g.oy0);
  const on = !!(cm.active && g && !g.board && (cm.view || zoomedPaint) && !(cm.flow && cm.lay) && cBase.width > 0);
  if (cBase.hidden === on) cBase.hidden = !on;
  if (!on) return;
  const v = cm.view || { K: g.K0, ox: g.ox0, oy: g.oy0 };
  const sc = v.K / g.K0;
  cBase.style.transformOrigin = '0 0';
  cBase.style.transform = `translate(${v.ox - g.ox0 * sc}px, ${v.oy - g.oy0 * sc}px) scale(${sc})`;
}
/** 바탕 그리기: 화면 맞춤 배율의 문제 그림 + 판서 */
function paintBase(g) {
  if (!g || g.board || !cm.active) return;
  const dpr = window.devicePixelRatio || 1;
  const gf = { ...g, K: g.K0, ox: g.ox0, oy: g.oy0 };
  const e = slideEntry(g.page, g.rect, g.K0 * dpr, 0);
  if (e.bmp) paintSlide(gf, e.bmp, false, cBase);
  else {
    const prev = getPreview(g.page);
    if (prev) paintSlide(gf, prev, true, cBase); else { cBase.width = Math.round(g.W * dpr); cBase.height = Math.round(g.H * dpr); const c = cBase.getContext('2d'); c.fillStyle = bg(); c.fillRect(0, 0, cBase.width, cBase.height); }
    e.p.then(() => { if (cm.view && cm.geo && cm.geo.page === g.page && cm.geo.rect === g.rect) paintBase(cm.geo); }).catch(() => {});
  }
  const c = cBase.getContext('2d');
  c.__chalk = cm.chalk;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  inkLayers(c, gf);
  c.setTransform(1, 0, 0, 1, 0, 0);
  baseTransform();
}
function clampView(g, v) {
  const K = Math.max(g.K0, Math.min(g.K0 * 6, v.K));
  const w = g.rw * K, h = g.rh * K, m = 80;
  // 내용이 화면보다 작으면 가운데, 크면 가장자리가 화면 안쪽으로 m 이상 들어오지 않게
  const ox = w <= g.W ? (g.W - w) / 2 : Math.min(m, Math.max(g.W - w - m, v.ox));
  const oy = h <= g.H - barSpace() ? Math.max(12, (g.H - barSpace() - h) / 2) : Math.min(m, Math.max(g.H - barSpace() - h - m, v.oy));
  return { K, ox, oy };
}
function changeView(fn) {
  clearSelection();
  const g = cm.geo;
  if (!g || g.board) return;
  if (ndSingle()) {
    // 아이패드: 확대·이동은 네이티브에 (단축키·두 번 터치·트랙패드)
    const v = clampView(g, fn(cm.view || { K: g.K0, ox: g.ox0, oy: g.oy0 }));
    const z = v.K / g.K0;
    if (Math.abs(z - 1) < 0.03) ndView({ zoom: 1, x: 0, y: 0, animated: true });
    else ndView({ zoom: z, x: (g.ox0 * z - v.ox) / z, y: (g.oy0 * z - v.oy) / z, animated: true });
    return;
  }
  const cur = cm.view || { K: g.K0, ox: g.ox0, oy: g.oy0 };
  if (!cm.view) paintBase(g); // 확대를 시작할 때: 지금(화면 맞춤) 모습을 바탕으로
  let v = clampView(g, fn(cur));
  if (Math.abs(v.K / g.K0 - 1) < 0.03) v = null; // 거의 원래 크기면 화면 맞춤으로
  cm.view = v;
  applyTransforms();
  clearTimeout(viewTimer);
  if (!window.__cpPinch) viewTimer = setTimeout(render, 150); // 손가락 확대 중이면 뗄 때 (cp-pinchend)
}
// 아이패드 손가락 확대를 끝내면 한 번에 선명하게
addEventListener('cp-pinchend', () => {
  if (!cm.active) return;
  if (cm.flow && !cm.board && cm.lay) { clearTimeout(flowSettle); flowZooming = false; drawFlow(); }
  else if (cm.view) { clearTimeout(viewTimer); render(); }
});
stage.addEventListener('wheel', (e) => {
  if (cm.active && cm.flow && !cm.board) { e.preventDefault(); return flowWheel(e); }
  if (!cm.active || !cm.geo || cm.geo.board) return;
  e.preventDefault();
  const rect = stage.getBoundingClientRect();
  const X = e.clientX - rect.left, Y = e.clientY - rect.top;
  if (e.ctrlKey) {
    const f = e.deltaMode === 0 && Math.abs(e.deltaY) < 50 ? Math.exp(-e.deltaY / 100) : e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const g = cm.geo;
    changeView((v) => {
      const K = Math.max(g.K0, Math.min(g.K0 * 6, v.K * f));
      const k = K / v.K;
      return { K, ox: X - (X - v.ox) * k, oy: Y - (Y - v.oy) * k };
    });
  } else if (cm.view && cm.view.K > cm.geo.K0 * 1.02) {
    changeView((v) => ({ K: v.K, ox: v.ox - e.deltaX, oy: v.oy - e.deltaY }));
  } else swipeNav(e);
}, { passive: false });

// 확대 안 했을 때 트랙패드 두 손가락으로 쓸면 다음/이전 문제 (한 번 쓸 때 한 문제, 관성 스크롤은 무시)
const swipe = { x: 0, y: 0, fired: false, t: 0, firedAt: 0, dir: 0, calm: 0, calmBefore: 0, rise: 0, prev: 0, decay: 0, mom: false, low: 0, up: 0 };
// 한 번 쓸면 한 문제. 넘긴 뒤 같은 동작(손가락 움직임 + 관성)은 무시하고, 새 쓸기만 받음:
//  ① 휠 이벤트가 잠깐(70ms) 끊겼다 다시 시작  ② 반대 방향으로 쓸기
//  ③ 관성이 거의 멎어 가던 중 갑자기 커짐 = 손가락을 다시 올려 쓸기
//  ④ 관성으로 줄어들던 값이 바닥을 찍고 다시 두 번 연달아 커짐 = 관성 도중 바로 다시 쓸기 (연달아 빨리 넘기기)
const SWIPE_GAP = 70, SWIPE_MIN = 250, SWIPE_TH = 40;
function swipeNav(e) {
  const now = performance.now();
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  const dx = e.deltaX * k, dy = e.deltaY * k;
  const mag = Math.max(Math.abs(dx), Math.abs(dy));
  const gap = now - swipe.t;
  swipe.t = now;
  // 관성이 거의 멎은(작은 값이 4번 넘게 이어진) 뒤 다시 커지기 시작했는지
  if (mag < 3.5) { swipe.calm++; swipe.rise = 0; }
  else { if (swipe.calm) { swipe.calmBefore = swipe.calm; swipe.calm = 0; } swipe.rise++; }
  const settled = swipe.calmBefore >= 4 && swipe.rise <= 8;
  // 관성(계속 줄어드는 값) 확인 → 바닥 → 다시 커짐
  if (mag <= swipe.prev * 1.05 + 0.5) { swipe.decay++; swipe.up = 0; if (swipe.decay >= 5) swipe.mom = true; }
  else { swipe.decay = 0; swipe.up++; }
  if (swipe.up === 0) swipe.low = mag; else swipe.low = Math.min(swipe.low, mag);
  const dipRise = swipe.mom && swipe.up >= 2 && mag >= 6 && mag >= swipe.low * 1.8 + 2;
  swipe.prev = mag;
  if (swipe.fired) {
    const sinceFire = now - swipe.firedAt;
    const main = Math.abs(swipe.x) >= Math.abs(swipe.y) ? dx : dy;
    const reversed = sinceFire > 120 && mag > 3 && Math.sign(main) === -swipe.dir;
    const spike = sinceFire > 300 && settled && mag >= 8;
    const again = sinceFire > 110 && dipRise;
    if ((gap > SWIPE_GAP && sinceFire > SWIPE_MIN) || reversed || spike || again) {
      // ④면 이미 손가락이 움직이는 중 → 조금만 더 쓸어도 넘어가게
      swipe.x = again ? dx * 2 : 0; swipe.y = again ? dy * 2 : 0; swipe.fired = false; swipe.mom = false; swipe.decay = 0;
    }
  } else if (gap > SWIPE_GAP) { swipe.x = 0; swipe.y = 0; }
  if (swipe.fired) return;
  swipe.x += dx;
  swipe.y += dy;
  const ax = Math.abs(swipe.x), ay = Math.abs(swipe.y);
  if (Math.max(ax, ay) < SWIPE_TH) return;
  swipe.firedAt = now;
  swipe.fired = true;
  swipe.calmBefore = 0;
  swipe.mom = false; swipe.decay = 0; swipe.up = 0;
  const d = (ax > ay ? swipe.x : swipe.y) > 0 ? 1 : -1;
  swipe.dir = d;
  const before = cm.idx;
  go(d);
  if (cm.idx !== before) {
    // 넘어가는 느낌: 살짝 밀려 들어옴 (네이티브가 그리는 한 문제씩 보기에선 안 함 — 무대가 투명이라 보이지도 않고, 움직이는 중에 잰 자리로 네이티브 화면이 24pt 옆에 놓여 필기가 밀렸음)
    if (!ndSingle()) stage.animate([{ transform: `translate${ax > ay ? 'X' : 'Y'}(${d * 24}px)`, opacity: 0.75 }, { transform: 'none', opacity: 1 }], { duration: 120, easing: 'ease-out' });
  } else toast(d > 0 ? '마지막 문제예요' : '첫 문제예요', false, 1200);
}
stage.addEventListener('dblclick', (e) => {
  if (cm.active && cm.flow && !cm.board && cm.tool === 'hand') { const r = stage.getBoundingClientRect(); return flowZoomAt(cm.fz > 1.05 ? 1 / cm.fz : 2, e.clientX - r.left, e.clientY - r.top); }
  if (!cm.active || cm.tool !== 'hand' || !cm.geo || cm.geo.board) return;
  const rect = stage.getBoundingClientRect();
  const X = e.clientX - rect.left, Y = e.clientY - rect.top;
  if (cm.view) { cm.view = null; clearTimeout(viewTimer); render(); return; }
  changeView((v) => ({ K: v.K * 2, ox: X - (X - v.ox) * 2, oy: Y - (Y - v.oy) * 2 }));
});

const toScreen = (g) => (nx, ny) => [g.ox + (nx * g.Wd - g.rx) * g.K, g.oy + (ny * g.Hd - g.ry) * g.K];
const toPage = (g, X, Y) => [((X - g.ox) / g.K + g.rx) / g.Wd, ((Y - g.oy) / g.K + g.ry) / g.Hd];

async function render() {
  clearSelection();
  if (!cm.active) return;
  perfCount('cmRender');
  if (syncPages()) {
    updateBar();
    if (ND()) {
      // 보기 화면 배치가 닿은 뒤에 투명 풀기 (그 전엔 수업 배치가 보기 화면 막대 아래 비쳤음). 위 syncPages 가 먼저 보낸 보기 배치가 있으면 그게 닿을 때
      const first = nd.owner === 'viewer' ? nd.layoutP : null;
      const r = ndViewerResume();
      ndflowAfter(first && r ? Promise.race([first, r]) : r, false, pagesMode);
    }
    const sl = cm.slides[cm.idx];
    if (sl && sl.page !== S.current) scrollToPage(sl.page);
    return;
  }
  if (cm.flow && !cm.board) return renderFlow();
  flowBox(null);
  if (ndSingle()) return ndSingleLayout();
  if (ND()) { ndflowNow(false); ndVisible(false); ndSingleKey = ''; } // 네이티브 숨기기는 아래 웹 그림이 화면에 올라온 뒤 (ndVisible)
  const dpr = window.devicePixelRatio || 1;
  const g = (cm.geo = geometry());
  const PW = Math.round(g.W * dpr), PH = Math.round(g.H * dpr);
  updateBar();
  const gen = ++cm.renderGen;
  if (cm.task) cm.task.cancel();
  if (g.board) {
    cPdf.width = PW; cPdf.height = PH;
    const ctx = cPdf.getContext('2d');
    ctx.fillStyle = cm.chalk ? '#000' : '#fff';
    ctx.fillRect(0, 0, PW, PH);
    objs.innerHTML = '';
    clearTransforms();
    drawInk();
    return;
  }
  if (!cm.view) {
    // 확대 안 한 기본 화면: 미리 그려 둔 문제 그림으로 바로 (없으면 미리보기 → 선명한 그림)
    const scale = g.K * dpr;
    const e = slideEntry(g.page, g.rect, scale, 0);
    if (e.bmp) paintSlide(g, e.bmp, false);
    else {
      const prev = getPreview(g.page);
      if (prev) paintSlide(g, prev, true); else paintBlank(g);
      // 선명한 그림을 기다리는 동안에도 이 문제의 판서·가림막을 먼저 (앞 문제 판서가 남아 보이지 않게)
      clearTransforms();
      drawInk();
      renderCovers();
      const bmp = await e.p.catch(() => null);
      if (gen !== cm.renderGen) return;
      if (bmp) paintSlide(g, bmp, false);
      prefetchSlides();
      return;
    }
    clearTransforms();
    drawInk();
    renderCovers();
    prefetchSlides();
    return;
  }
  const tmp = document.createElement('canvas');
  tmp.width = PW; tmp.height = PH;
  let drawn = false;
  if (nativeCrop()) {
    // 아이패드: 화면에 보이는 문제 부분만 네이티브로 (pdf.js 가 화면 스레드에서 그리며 멈칫하던 것)
    const x0 = Math.max(g.rx, -g.ox / g.K + g.rx), x1 = Math.min(g.rx + g.rw, (g.W - g.ox) / g.K + g.rx);
    const y0 = Math.max(g.ry, -g.oy / g.K + g.ry), y1 = Math.min(g.ry + g.rh, (g.H - g.oy) / g.K + g.ry);
    if (x1 > x0 && y1 > y0) {
      const bmp = await pageBitmap(g.page, g.K * dpr, { crop: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, pri: 0 }).catch(() => null);
      if (gen !== cm.renderGen) { if (bmp && bmp.close) bmp.close(); return; }
      if (bmp) {
        const c = tmp.getContext('2d');
        c.fillStyle = '#fff';
        c.fillRect(0, 0, PW, PH);
        c.drawImage(bmp, ((x0 - g.rx) * g.K + g.ox) * dpr, ((y0 - g.ry) * g.K + g.oy) * dpr, (x1 - x0) * g.K * dpr, (y1 - y0) * g.K * dpr);
        if (bmp.close) bmp.close();
        drawn = true;
      }
    }
  }
  if (!drawn) {
    const page = await S.pdf.getPage(g.page + 1);
    if (gen !== cm.renderGen) return;
    cm.task = renderPage(page, tmp, g.K * dpr, { offsetX: (g.ox - g.rx * g.K) * dpr, offsetY: (g.oy - g.ry * g.K) * dpr });
    try { await cm.task.promise; } catch (e) { if (e && e.name === 'RenderingCancelledException') return; throw e; }
    if (gen !== cm.renderGen) return;
  }
  // 영역 밖은 배경색으로 가림
  const ctx = tmp.getContext('2d');
  ctx.fillStyle = bg();
  const x0 = Math.floor(g.ox * dpr), y0 = Math.floor(g.oy * dpr);
  const x1 = Math.ceil((g.ox + g.rw * g.K) * dpr), y1 = Math.ceil((g.oy + g.rh * g.K) * dpr);
  ctx.fillRect(0, 0, PW, y0);
  ctx.fillRect(0, y1, PW, PH - y1);
  ctx.fillRect(0, y0, x0, y1 - y0);
  ctx.fillRect(x1, y0, PW - x1, y1 - y0);
  if (cm.chalk) chalkRegion(tmp, x0, y0, x1 - x0, y1 - y0);
  cPdf.width = PW; cPdf.height = PH;
  cPdf.getContext('2d').drawImage(tmp, 0, 0);
  paintPad(cPdf.getContext('2d'), g, dpr);
  clearTransforms();
  drawInk();
  renderCovers();
}

// ---------- 문제 그림 미리 그려 두기 (넘기면 바로 보이게) ----------
const slideCache = new Map(); // key → { p, bmp, used }
const SLIDE_KEEP = 16;
// 그림 메모리 상한 (문제 그림 + 이어 보기 '가장 선명한 것'): 아이패드는 그림을 너무 많이 들고 있으면 사파리가 캔버스를 비워 버림(화면이 비었다 나타남)
const IOS = !!(window.native && window.native.platform === 'ios');
const SLIDE_BUDGET = IOS ? 160e6 : 480e6; // 바이트
const bmpBytes = (b) => (b && b.width ? b.width * b.height * 4 : 0);
let slideBytes = 0;
/** 캐시에서 빠진 그림: 다른 캐시가 안 쓰면 바로 놓아 줌 */
function bmpRelease(b) {
  if (!b) return;
  for (const e of slideCache.values()) if (e.bmp === b) return;
  for (const v of flowBest.values()) if (v.bmp === b) return;
  for (const t of flowTiles.values()) if (t.bmp === b) return;
  try { if (b.close) b.close(); } catch {}
}
function slideTrim(keep) {
  if (slideCache.size <= SLIDE_KEEP && slideBytes <= SLIDE_BUDGET) return;
  const old = [...slideCache.entries()].filter(([k]) => k !== keep).sort((a, b) => a[1].used - b[1].used);
  for (const [k, e] of old) {
    if (slideCache.size <= SLIDE_KEEP && slideBytes <= SLIDE_BUDGET) break;
    slideCache.delete(k);
    if (e.bmp) { slideBytes -= bmpBytes(e.bmp); bmpRelease(e.bmp); }
  }
}
function slideEntry(page, rect, scale, pri) {
  const key = `${S.docVersion}|${page}|${rect.x},${rect.y},${rect.w},${rect.h}|${scale.toFixed(3)}`;
  let e = slideCache.get(key);
  if (!e) {
    const { w: Wd, h: Hd } = S.sizes[page];
    const crop = { x: rect.x * Wd, y: rect.y * Hd, w: rect.w * Wd, h: rect.h * Hd };
    e = { used: 0, bmp: null };
    e.p = pageBitmap(page, scale, { crop, pri }).then((b) => {
      if (slideCache.get(key) !== e) { bmpRelease(b); return b; } // 기다리는 동안 밀려남
      e.bmp = b; slideBytes += bmpBytes(b); slideTrim(key); return b;
    }, (err) => { if (slideCache.get(key) === e) slideCache.delete(key); throw err; }); // 실패한 것은 기억하지 않음 (다음에 다시)
    slideCache.set(key, e);
    slideTrim(key);
  }
  e.used = performance.now();
  return e;
}
function paintBlank(g) {
  const dpr = window.devicePixelRatio || 1;
  cPdf.width = Math.round(g.W * dpr); cPdf.height = Math.round(g.H * dpr);
  const c = cPdf.getContext('2d');
  c.fillStyle = bg(); c.fillRect(0, 0, cPdf.width, cPdf.height);
  c.fillStyle = cm.chalk ? '#000' : '#fff'; c.fillRect(g.ox * dpr, g.oy * dpr, g.rw * g.K * dpr, g.rh * g.K * dpr);
  paintPad(c, g, dpr);
}
/** bmp: 문제 영역 그림(crop) 또는 쪽 전체 미리보기(full) */
function paintSlide(g, bmp, full, cv = cPdf) {
  const dpr = window.devicePixelRatio || 1;
  const PW = Math.round(g.W * dpr), PH = Math.round(g.H * dpr);
  if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }
  const c = cv.getContext('2d');
  c.fillStyle = bg(); c.fillRect(0, 0, PW, PH);
  const dx = g.ox * dpr, dy = g.oy * dpr, dw = g.rw * g.K * dpr, dh = g.rh * g.K * dpr;
  c.imageSmoothingQuality = 'high';
  if (!bmp || bmp.width === 0) { paintPad(c, g, dpr); return; }
  if (cm.chalk) {
    // 칠판 모드: 문제 그림을 바꿔서 (문제 그림은 한 번 바꾸면 기억)
    if (full) c.drawImage(chalkCanvas(bmp, g.rect.x * bmp.width, g.rect.y * bmp.height, g.rect.w * bmp.width, g.rect.h * bmp.height, Math.min(dw, 1400), Math.min(dw, 1400) * dh / dw), dx, dy, dw, dh);
    else c.drawImage(chalkOf(bmp), dx, dy, dw, dh);
  } else if (full) c.drawImage(bmp, g.rect.x * bmp.width, g.rect.y * bmp.height, g.rect.w * bmp.width, g.rect.h * bmp.height, dx, dy, dw, dh);
  else c.drawImage(bmp, dx, dy, dw, dh);
  paintPad(c, g, dpr);
}
const chalkCache = new WeakMap(); // 문제 그림 → 칠판용 그림
function chalkOf(bmp) {
  let c = chalkCache.get(bmp);
  if (!c) { c = chalkCanvas(bmp); chalkCache.set(bmp, c); }
  return c;
}
/** 앞뒤 문제를 미리 그림 */
function prefetchSlides() {
  if (!cm.active || cm.board) return;
  const dpr = window.devicePixelRatio || 1;
  const W = stage.clientWidth, H = stage.clientHeight;
  for (const d of [1, -1, 2, 3, -2]) {
    const s = cm.slides[cm.idx + d];
    if (!s) continue;
    const K = fitK(s, W, H);
    const e = slideEntry(s.page, s.rect, K * dpr, 2);
    if (cm.chalk) e.p.then((b) => { if (b && cm.chalk) setTimeout(() => chalkOf(b), 0); }).catch(() => {});
  }
}

// 판서 다시 그리기. 쓰는 중(펜이 움직일 때마다)엔 전부 다시 그리지 않고, 마지막으로 다 그린 화면을 붙여 넣은 뒤 새 획만 그림
let inkSnap = null, snapDirty = true;
function drawInk(live) {
  // 이어 보기: 고친 건 지금 문제 판서뿐이라 그 문제 그림만 새로 (실행 취소 등은 classRefresh 에서 전부)
  if (ndFlow()) { if (cm.geo && cm.geo.idx != null) ndFlowSync(cm.geo.idx); else ndFlowSyncAll(); snapDirty = true; return; }
  if (ndSingle()) { ndSingleSync(); snapDirty = true; return; }
  if (cm.flow && !cm.board && cm.lay) { if (cm.geo && cm.geo.idx != null) { const h = flowInkCache.get(cm.geo.idx); if (h) h.gen = -1; } else flowInkGen++; if (flowShifted) drawFlow(); else drawFlowInk(); } else drawInkSingle(live);
  snapDirty = true;
}
/** 쓰는 중인 획을 다시 그리기 전에: 저장해 둔 판서 화면으로 되돌림 */
function inkRestore() {
  const ctx = cInk.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  if (snapDirty || !inkSnap || inkSnap.width !== cInk.width || inkSnap.height !== cInk.height) {
    inkSnap ||= document.createElement('canvas');
    inkSnap.width = cInk.width; inkSnap.height = cInk.height;
    inkSnap.getContext('2d').drawImage(cInk, 0, 0);
    snapDirty = false;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cInk.width, cInk.height);
  ctx.drawImage(inkSnap, 0, 0);
  const fb = flowOn();
  ctx.setTransform(dpr, 0, 0, dpr, fb ? fb.mx * dpr : 0, fb ? fb.my * dpr : 0);
}
/** 펜을 뗐을 때: 화면엔 이미 그려져 있으니 다시 그리지 않고, 이어 보기의 그 문제 판서 그림에만 새 획을 더함 */
function inkCommit(g, stroke, kind) {
  if (ndFlow() && g.flow && kind !== 'pad') { ndFlowAdd(g, stroke, kind); snapDirty = true; return; }
  if (ndSingle() && !g.flow) { ndSingleSync(); snapDirty = true; return; }
  if (cm.view && !(cm.flow && cm.lay)) paintBaseSoon(); // 확대 중: 바탕 판서도 맞춤
  // 붙어 있는 테이프가 있으면 새 획은 테이프 아래로 → 통째로 다시 그림 (테이프가 늘 맨 위)
  if (stroke.tool !== 'tape') {
    const list = kind === 'pad' ? padStrokes(g) : kind === 'margin' ? marginStrokes(g) : S.ann[g.page].strokes;
    if ((ORDER.tapeOnTop && list.some((s) => s.tool === 'tape' && !s.open)) || !appendSafe(list)) { flowInkGen++; drawInk(); return; } // 형광펜은 다른 획 아래로
  }
  // 펜을 떼면 쓰는 중 획은 지워지므로, 완성된 획을 화면(판서 캔버스)에 바로 그려 둠
  {
    const ctx = cInk.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.__chalk = cm.chalk;
    { const fb = flowOn(); ctx.setTransform(dpr, 0, 0, dpr, fb ? fb.mx * dpr : 0, fb ? fb.my * dpr : 0); } // 이어 보기면 여유만큼 밀어서
    ctx.save();
    ctx.beginPath();
    let map, diag;
    if (kind === 'pad') { ctx.rect(g.pad.x, g.pad.y, g.pad.w, g.pad.h); map = padMap(g); diag = g.pad.diag; }
    else if (kind === 'margin') {
      if (g.flow) ctx.rect(g.sx, g.bandTop, cm.lay.W * cm.fz, g.bandBot - g.bandTop); else ctx.rect(0, 0, marginClipW(g), g.H);
      map = marginMap(g); diag = Math.hypot(g.Wd, g.Hd) * g.K;
    } else { ctx.rect(g.ox, g.oy, g.rw * g.K, g.rh * g.K); map = toScreen(g); diag = Math.hypot(g.Wd, g.Hd) * g.K; }
    ctx.clip();
    drawStroke(ctx, stroke, map, diag);
    ctx.restore();
  }
  if (cm.flow && !cm.board && cm.lay && g.flow && kind !== 'pad') {
    const hit = flowInkCache.get(g.idx);
    if (hit && hit.c && hit.gen === flowInkGen && hit.Z === cm.fz && hit.chalk === cm.chalk) {
      const dpr = window.devicePixelRatio || 1;
      const gc = flowGeo(g.idx, 0, cm.lay.items[g.idx].top * cm.fz);
      const ctx = hit.c.getContext('2d');
      ctx.__chalk = cm.chalk;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.beginPath();
      if (kind === 'page') ctx.rect(gc.ox, gc.oy, gc.rw * gc.K, gc.rh * gc.K);
      else ctx.rect(gc.sx, gc.bandTop, cm.lay.W * cm.fz, gc.bandBot - gc.bandTop);
      ctx.clip();
      drawStroke(ctx, stroke, kind === 'page' ? toScreen(gc) : marginMap(gc), Math.hypot(gc.Wd, gc.Hd) * gc.K);
      ctx.restore();
    } else flowInkCache.delete(g.idx);
  }
  snapDirty = true;
}
function drawInkSingle(live) {
  const g = cm.geo;
  if (!g) return;
  const dpr = window.devicePixelRatio || 1;
  const PW = Math.round(g.W * dpr), PH = Math.round(g.H * dpr);
  if (cInk.width !== PW || cInk.height !== PH) { cInk.width = PW; cInk.height = PH; }
  const ctx = cInk.getContext('2d');
  ctx.__chalk = cm.chalk; // 판서 색도 칠판용으로 (core.drawStroke)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, PW, PH);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (g.board) {
    const map = (x, y) => [x * g.W, y * g.H];
    const diag = Math.hypot(g.W, g.H);
    drawStrokes(ctx, cm.boardStrokes, map, diag);
    if (live) drawStroke(ctx, live, map, diag);
    return;
  }
  inkLayers(ctx, g, live);
  // 확대 중이면 바탕의 판서도 새로 (줄일 때 바깥에 옛 판서가 보이지 않게)
  if (cm.view && !cBase.hidden && !live) paintBaseSoon();
}
let baseRaf = 0;
function paintBaseSoon() { if (!baseRaf) baseRaf = requestAnimationFrame(() => { baseRaf = 0; if (cm.view && cm.geo) paintBase(cm.geo); }); }
/** 문제 위·둘레·옆 백지 판서를 ctx 에 (ctx 는 화면 px 좌표로 맞춰 둔 것) */
function inkLayers(ctx, g, live) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.ox, g.oy, g.rw * g.K, g.rh * g.K);
  ctx.clip();
  const map = toScreen(g);
  const diag = Math.hypot(g.Wd, g.Hd) * g.K;
  drawStrokes(ctx, S.ann[g.page].strokes, map, diag);
  if (live) drawStroke(ctx, live, map, diag);
  ctx.restore();
  // 문제 둘레(회색 칸) 판서
  const ms = (S.ann[g.page].margins || {})[slideKey(g)];
  if (ms && ms.length) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, marginClipW(g), g.H);
    ctx.clip();
    drawStrokes(ctx, ms, marginMap(g), diag);
    ctx.restore();
  }
  if (g.pad) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.pad.x, g.pad.y, g.pad.w, g.pad.h);
    ctx.clip();
    drawStrokes(ctx, padStrokes(g), padMap(g), g.pad.diag);
    ctx.restore();
  }
}

function renderCovers() {
  if (cm.flow && !cm.board && cm.lay) return renderFlowCovers();
  const g = cm.geo;
  objs.innerHTML = '';
  if (!g || g.board) return;
  objs.style.clipPath = `inset(${g.oy}px ${g.W - g.ox - g.rw * g.K}px ${g.H - g.oy - g.rh * g.K}px ${g.ox}px)`;
  const map = toScreen(g);
  for (const c of S.ann[g.page].covers) {
    const [x0, y0] = map(c.x, c.y);
    const [x1, y1] = map(c.x + c.w, c.y + c.h);
    if (x1 < g.ox || y1 < g.oy || x0 > g.ox + g.rw * g.K || y0 > g.oy + g.rh * g.K) continue;
    const d = document.createElement('div');
    d.className = 'cover' + (c.open ? ' open' : '');
    d.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
    d.innerHTML = '<span class="lbl">정답 보기</span>';
    d.addEventListener('pointerdown', (e) => {
      if (cm.tool !== 'hand') return;
      e.stopPropagation();
      c.open = !c.open;
      d.classList.toggle('open', c.open);
      annEdit(g.page);
    });
    objs.appendChild(d);
  }
}

// 쓰는 동안 아래 막대: 펜이 막대 가까이 갈 때만 흐리게 (획마다 깜빡이지 않게), 떼고 잠시 뒤 되돌림
let undimTimer = 0;
function dimBarNear(e) {
  const bar = $('#cm-bar');
  const r = bar ? bar.getBoundingClientRect() : null;
  const M = 48;
  const near = (ev) => r && r.width && ev.clientX > r.left - M && ev.clientX < r.right + M && ev.clientY > r.top - M && ev.clientY < r.bottom + M;
  const mv = (ev) => { if (near(ev)) { clearTimeout(undimTimer); root.classList.add('bar-dim'); } };
  mv(e);
  addEventListener('pointermove', mv, true);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    removeEventListener('pointermove', mv, true);
    if (!root.classList.contains('bar-dim')) return;
    clearTimeout(undimTimer);
    undimTimer = setTimeout(() => root.classList.remove('bar-dim'), 1200);
  };
}

// ---------- 입력 ----------
stage.addEventListener('pointerdown', (e) => {
  if (!cm.active) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (cm.flow && !cm.board && cm.lay) {
    // 이어 보기: 누른 곳의 문제를 지금 문제로 (그 문제 둘레·사이 빈칸 포함)
    flowStopAnim();
    if (flowShifted || flowRaf) { if (flowRaf) { cancelAnimationFrame(flowRaf); flowRaf = 0; } drawFlow(); }
    const r0 = stage.getBoundingClientRect();
    const i = flowSlideAt(e.clientY - r0.top);
    if (i < 0) return;
    cm.geo = flowGeo(i);
    if (i !== cm.idx) { cm.idx = cm.flowShown = i; updateBar(); }
  } else if (cm.geo && !cm.geo.board && (cm.view ? cm.view.K !== cm.geo.K || cm.view.ox !== cm.geo.ox || cm.view.oy !== cm.geo.oy : cm.geo.K !== cm.geo.K0)) {
    // 확대 직후 바로 쓰기 시작: 좌표를 새 확대 상태에 맞추고 선명하게 다시 그림
    clearTimeout(viewTimer);
    cm.geo = geometry();
    cInk.style.transform = objs.style.transform = '';
    drawInk();
    renderCovers();
    render();
  }
  const g = cm.geo;
  if (!g) return;
  if (cm.tool === 'laser') { laserAt(e.clientX, e.clientY); return; }
  if (cm.tool === 'hand') {
    // 손 도구: 테이프를 터치하면 떼기/붙이기 (끌면 평소처럼 옮기기)
    const sx = e.clientX, sy = e.clientY, t0 = Date.now(), id = e.pointerId;
    const up = (ev) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
      if (ev.type !== 'pointerup' || Date.now() - t0 > 500 || Math.hypot(ev.clientX - sx, ev.clientY - sy) > (ev.pointerType === 'touch' ? 10 : 6) || !cm.geo) return; // 손가락은 떨림이 커서 10
      const r = stage.getBoundingClientRect();
      tapeTapAt(cm.geo, ev.clientX - r.left, ev.clientY - r.top);
    };
    window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
    return;
  }
  e.preventDefault();
  stage.setPointerCapture(e.pointerId);
  const rect = stage.getBoundingClientRect();
  // 옆 백지 위에서 시작하면 그 종이에 씀
  const X0 = e.clientX - rect.left, Y0 = e.clientY - rect.top;
  if (g.pad && X0 >= g.pad.x && X0 <= g.pad.x + g.pad.w && Y0 >= g.pad.y && Y0 <= g.pad.y + g.pad.h) return padInput(e, g, rect);
  // 문제 밖(위·아래·옆 회색 칸)에서 시작하면 둘레 판서
  if (!g.board && !inProblem(g, X0, Y0) && X0 < marginClipW(g)) return marginInput(e, g, rect);
  const P = (ev) => {
    const X = ev.clientX - rect.left, Y = ev.clientY - rect.top;
    if (g.board) return [X / g.W, Y / g.H];
    let [x, y] = toPage(g, X, Y);
    // 영역 안으로 제한
    x = Math.max(g.rect.x, Math.min(g.rect.x + g.rect.w, x));
    y = Math.max(g.rect.y, Math.min(g.rect.y + g.rect.h, y));
    return [x, y];
  };
  const undim = dimBarNear(e);
  const aspect = g.board ? g.H / g.W : g.Hd / g.Wd;
  const pageW = g.board ? g.W : g.Wd * g.K; // 화면에서 정규화 1 의 가로 길이(px)
  const list = () => (g.board ? cm.boardStrokes : S.ann[g.page].strokes);
  const setList = (st) => { if (g.board) cm.boardStrokes = st; else S.ann[g.page].strokes = st; };
  if (cm.tool === 'pen' || cm.tool === 'hl' || cm.tool === 'fn' || cm.tool === 'tape') {
    S.tool = cm.tool;
    const diag = g.board ? Math.hypot(g.W, g.H) : Math.hypot(g.Wd, g.Hd) * g.K;
    const ctx = cInk.getContext('2d');
    captureStroke({
      el: stage, e, tool: cm.tool, color: currentColor(), w: currentWidth(), toNorm: P, aspect, list,
      live: { ctx, map: g.board ? (x, y) => [x * g.W, y * g.H] : toScreen(g), diag, clear: inkRestore },
      onLive: g.board ? undefined : (st) => { if (window.__roomLive) window.__roomLive(g.page, st, 'page'); }, // 실시간 방: 쓰는 중인 선을 상대에게
      // 펜슬 꾹 → 그 포인터로 올가미 (그대로 떼면 그 자리 하나 고르기) — 일반 보기와 같게
      onHoldSelect: (ev) => {
        inkRestore(); clearSelection();
        captureLasso({ el: stage, e: ev, toNorm: P, live: { ctx, map: g.board ? (x, y) => [x * g.W, y * g.H] : toScreen(g), clear: inkRestore }, onDone: (poly) => { undim(); drawInk(); if (poly.length) openSelection(selOpts(g), poly); } });
      },
      onTap: ([x0, y0], o = {}) => {
        undim();
        if (o.pen) { if (cm.tool === 'tape') { inkRestore(); return true; } return false; } // 펜으로 터치는 점 찍기 (테이프·가림막은 손가락으로)
        if (tapeTapAt(g, e.clientX - rect.left, e.clientY - rect.top)) return true;
        if (cm.tool === 'tape') inkRestore();
        if (g.board) return false;
        const cover = S.ann[g.page].covers.find((c) => inRect(c, x0, y0));
        if (cover) { cover.open = !cover.open; annEdit(g.page); drawInk(); renderCovers(); return true; }
        return cm.tool === 'tape'; // 테이프 도구로 빈 곳을 터치: 점 테이프를 만들지 않음
      },
      onDone: (stroke) => {
        undim();
        if (g.board) { boardSnap(); cm.boardStrokes.push(stroke); drawInk(); emit('classboard'); if (stroke.shape) editShape(selOpts(g), cm.boardStrokes.length - 1); return; }
        const sc = INK.scribbleErase !== false && S.sizes[g.page] ? scribbleErase(S.ann[g.page].strokes, stroke, S.sizes[g.page].h / S.sizes[g.page].w) : null;
        if (sc) { pushUndo(g.page); S.ann[g.page].strokes = sc.strokes; annEdit(g.page); drawInk(); emit('scribbled', sc.n); return; }
        pushUndo(g.page);
        S.ann[g.page].strokes.push(stroke);
        annEdit(g.page);
        inkCommit(g, stroke, 'page');
        if (stroke.shape) editShape(selOpts(g), S.ann[g.page].strokes.length - 1);
      },
    });
  } else if (cm.tool === 'eraser') {
    let pushed = false;
    captureErase({
      el: stage, e, toNorm: P, aspect, cursorPx: eraserPx(),
      radius: (ERASER_SIZES[INK.eraserSize] * 900) / pageW,
      get: list, set: setList,
      onFirst: () => { if (!g.board) { pushUndo(g.page); pushed = true; } else boardSnap(); },
      redraw: () => drawInk(),
      onEnd: () => { undim(); if (pushed) annEdit(g.page); else if (g.board) emit('classboard'); },
    });
  } else if (cm.tool === 'lasso') {
    clearSelection();
    const ctx = cInk.getContext('2d');
    captureLasso({
      el: stage, e, toNorm: P,
      live: { ctx, map: g.board ? (x, y) => [x * g.W, y * g.H] : toScreen(g), clear: inkRestore },
      onDone: (poly) => { undim(); drawInk(); if (poly.length) openSelection(selOpts(g), poly); },
    });
  } else undim();
});

/** 옆 백지 위 입력: 펜·형광펜·지우개·올가미 */
function padInput(e, g, rect) {
  const p = g.pad;
  const P = (ev) => [Math.max(0, Math.min(1, (ev.clientX - rect.left - p.x) / p.w)), Math.max(0, Math.min(1, (ev.clientY - rect.top - p.y) / p.h))];
  const aspect = p.h / p.w;
  const ctx = cInk.getContext('2d');
  const undim = dimBarNear(e);
  if (cm.tool === 'pen' || cm.tool === 'hl' || cm.tool === 'fn' || cm.tool === 'tape') {
    S.tool = cm.tool;
    captureStroke({
      el: stage, e, tool: cm.tool, color: currentColor(), w: currentWidth(), toNorm: P, aspect, list: () => padStrokes(g), diagN: p.diag / p.w,
      live: { ctx, map: padMap(g), diag: p.diag, clear: inkRestore },
      onLive: (st) => { if (window.__roomLive) window.__roomLive(g.page, st, 'pad', g.pad.key); },
      onHoldSelect: (ev) => {
        inkRestore(); clearSelection();
        captureLasso({ el: stage, e: ev, toNorm: P, live: { ctx, map: padMap(g), clear: inkRestore }, onDone: (poly) => { undim(); drawInk(); if (poly.length) openSelection(padSelOpts(g), poly); } });
      },
      onTap: (_p, o = {}) => { undim(); if (!o.pen && tapeTapAt(g, e.clientX - rect.left, e.clientY - rect.top)) return true; if (cm.tool === 'tape') { inkRestore(); return true; } return false; },
      onDone: (stroke) => { undim(); pushUndo(g.page); padStrokes(g).push(stroke); annEdit(g.page); inkCommit(g, stroke, 'pad'); if (stroke.shape) editShape(padSelOpts(g), padStrokes(g).length - 1); },
    });
  } else if (cm.tool === 'eraser') {
    let pushed = false;
    captureErase({
      el: stage, e, toNorm: P, aspect, cursorPx: eraserPx(),
      radius: (ERASER_SIZES[INK.eraserSize] * 900) / p.w,
      get: () => padStrokes(g), set: (st) => setPadStrokes(g, st),
      onFirst: () => { pushUndo(g.page); pushed = true; },
      redraw: () => drawInk(),
      onEnd: () => { undim(); if (pushed) annEdit(g.page); else if (g.board) emit('classboard'); },
    });
  } else if (cm.tool === 'lasso') {
    clearSelection();
    captureLasso({
      el: stage, e, toNorm: P,
      live: { ctx, map: padMap(g), clear: inkRestore },
      onDone: (poly) => { undim(); drawInk(); if (poly.length) openSelection(padSelOpts(g), poly); },
    });
  } else undim();
}

/** 문제 둘레(회색 칸) 위 입력: 펜·형광펜·지우개·올가미 */
function marginInput(e, g, rect) {
  const U = mUnit(g);
  const P = (ev) => [(ev.clientX - rect.left - g.ox) / U, (ev.clientY - rect.top - g.oy) / U];
  const ctx = cInk.getContext('2d');
  const diag = Math.hypot(g.Wd, g.Hd) * g.K; // 문제 위 판서와 같은 굵기
  const undim = dimBarNear(e);
  if (cm.tool === 'pen' || cm.tool === 'hl' || cm.tool === 'fn' || cm.tool === 'tape') {
    S.tool = cm.tool;
    captureStroke({
      el: stage, e, tool: cm.tool, color: currentColor(), w: currentWidth(), toNorm: P, aspect: 1, list: () => marginStrokes(g), diagN: diag / mUnit(g),
      live: { ctx, map: marginMap(g), diag, clear: inkRestore },
      onLive: (st) => { if (window.__roomLive) window.__roomLive(g.page, st, 'margin', slideKey(g)); },
      onTap: (_p, o = {}) => { undim(); if (!o.pen && tapeTapAt(g, e.clientX - rect.left, e.clientY - rect.top)) return true; if (cm.tool === 'tape') { inkRestore(); return true; } return false; },
      onDone: (stroke) => { undim(); pushUndo(g.page); marginStrokes(g).push(stroke); annEdit(g.page); inkCommit(g, stroke, 'margin'); if (stroke.shape) editShape(marginSelOpts(g), marginStrokes(g).length - 1); },
    });
  } else if (cm.tool === 'eraser') {
    let pushed = false;
    captureErase({
      el: stage, e, toNorm: P, aspect: 1, cursorPx: eraserPx(),
      radius: (ERASER_SIZES[INK.eraserSize] * 900) / U,
      get: () => marginStrokes(g), set: (st) => setMarginStrokes(g, st),
      onFirst: () => { pushUndo(g.page); pushed = true; },
      redraw: () => drawInk(),
      onEnd: () => { undim(); if (pushed) annEdit(g.page); else if (g.board) emit('classboard'); },
    });
  } else if (cm.tool === 'lasso') {
    clearSelection();
    // 올가미는 화면 전체 기준 좌표로 바꿔서 (고른 뒤 옮기기·크기 바꾸기 그대로 쓰려고)
    const SX = (ev) => [(ev.clientX - rect.left) / g.W, (ev.clientY - rect.top) / g.H];
    captureLasso({
      el: stage, e, toNorm: SX,
      live: { ctx, map: (x, y) => [x * g.W, y * g.H], clear: inkRestore },
      onDone: (poly) => { undim(); drawInk(); if (poly.length) openSelection(marginSelOpts(g), poly); },
    });
  } else undim();
}

/** 둘레 판서 올가미: 문제 기준 좌표 ↔ 화면 전체 기준 좌표를 오가며 */
function marginSelOpts(g) {
  let host = $('#cm-selhost');
  if (!host) { host = document.createElement('div'); host.id = 'cm-selhost'; stage.appendChild(host); }
  Object.assign(host.style, { left: '0px', top: '0px', width: g.W + 'px', height: g.H + 'px' });
  const U = mUnit(g);
  const f = (Math.hypot(g.Wd, g.Hd) * g.K) / Math.hypot(g.W, g.H); // 굵기 단위 바꾸기
  const toS = (st) => ({ ...st, w: st.w * f, pts: st.pts.map(([u, v, pr]) => [(g.ox + u * U) / g.W, (g.oy + v * U) / g.H, pr]) });
  const toM = (st) => ({ ...st, w: st.w / f, pts: st.pts.map(([x, y, pr]) => [(x * g.W - g.ox) / U, (y * g.H - g.oy) / U, pr]) });
  return {
    container: host,
    aspect: g.H / g.W,
    get: () => marginStrokes(g).map(toS),
    set: (list) => setMarginStrokes(g, list.map(toM)),
    before: () => pushUndo(g.page),
    after: (quick) => { drawInk(); if (!quick) annEdit(g.page); },
  };
}

function padSelOpts(g) {
  let host = $('#cm-selhost');
  if (!host) { host = document.createElement('div'); host.id = 'cm-selhost'; stage.appendChild(host); }
  Object.assign(host.style, { left: g.pad.x + 'px', top: g.pad.y + 'px', width: g.pad.w + 'px', height: g.pad.h + 'px' });
  return {
    container: host,
    aspect: g.pad.h / g.pad.w,
    get: () => padStrokes(g),
    set: (st) => setPadStrokes(g, st),
    before: () => pushUndo(g.page),
    after: (quick) => { drawInk(); if (!quick) annEdit(g.page); },
  };
}

/** 아래 도구 막대 접기/펴기 (T) — 접으면 오른쪽 아래 작은 단추만, 문제는 그만큼 크게 */
function toggleBar() {
  cm.barMin = !cm.barMin;
  try { localStorage.setItem('cmBarMin', cm.barMin ? '1' : '0'); } catch {}
  closePopover();
  root.classList.remove('bar-dim');
  resetView();
  render();
}
$('#cm-handle').addEventListener('click', (e) => { e.stopPropagation(); toggleBar(); });

function toggleChalk() {
  cm.chalk = !cm.chalk;
  savePref('chalk', cm.chalk);
  syncPages();
  render();
  toast(cm.chalk ? '칠판 모드 (D) · 종이는 검정(빛 안 나감), 글씨는 분필색 — 빔프로젝터로 칠판에 쏠 때' : '칠판 모드를 껐어요', false, 2200);
}

function togglePad() {
  if (cm.flow && !cm.pad) { cm.flow = false; savePref('flow', false); } // 옆 백지는 한 문제씩 보기에서
  else if (cm.flow && cm.pad) { cm.flow = false; savePref('flow', false); cm.pad = false; }
  cm.pad = !cm.pad;
  savePref('pad', cm.pad);
  if (cm.board) cm.board = false;
  resetView();
  render();
  toast(cm.pad ? '문제 옆에 백지를 띄웠어요 (N) · 여기 쓴 필기는 문제마다 저장돼요' : '옆 백지를 닫았어요', false, 1800);
}

/** 올가미 선택 상자를 놓을 자리: 확대된 페이지 전체와 같은 크기의 div */
function boardSnap() { cm.boardUndo.push(cm.boardStrokes.slice()); if (cm.boardUndo.length > 100) cm.boardUndo.shift(); cm.boardRedo = []; }
/** 수업 모드 빈 칠판을 보고 있으면 칠판 판서를 되돌림 → true (app.mjs undo/redo 가 먼저 부름) */
export function classBoardUndo(redo) {
  if (!cm.active || !cm.board) return false;
  const from = redo ? cm.boardRedo : cm.boardUndo, to = redo ? cm.boardUndo : cm.boardRedo;
  clearSelection(); // 먼저: 끄던 올가미가 있으면 그 자리에 되돌려 놓은 뒤에 칠판을 바꿈
  if (!from.length) return true; // 칠판에서는 문제 쪽 되돌리기로 넘어가지 않음
  to.push(cm.boardStrokes.slice());
  cm.boardStrokes = from.pop();
  drawInk(); emit('classboard');
  return true;
}
function selOpts(g) {
  let host = $('#cm-selhost');
  if (!host) { host = document.createElement('div'); host.id = 'cm-selhost'; stage.appendChild(host); }
  if (g.board) Object.assign(host.style, { left: '0px', top: '0px', width: g.W + 'px', height: g.H + 'px' });
  else {
    const [x0, y0] = toScreen(g)(0, 0);
    Object.assign(host.style, { left: x0 + 'px', top: y0 + 'px', width: g.Wd * g.K + 'px', height: g.Hd * g.K + 'px' });
  }
  return {
    container: host,
    aspect: g.board ? g.H / g.W : g.Hd / g.Wd,
    get: () => (g.board ? cm.boardStrokes : S.ann[g.page].strokes),
    set: (st) => { if (g.board) cm.boardStrokes = st; else S.ann[g.page].strokes = st; },
    before: () => { if (!g.board) pushUndo(g.page); else boardSnap(); },
    after: (quick) => { drawInk(); if (!quick && !g.board) annEdit(g.page); else if (!quick && g.board) emit('classboard'); },
  };
}

stage.addEventListener('pointermove', (e) => {
  if (cm.active && cm.tool === 'laser' && (e.pointerType === 'mouse' || e.buttons)) laserAt(e.clientX, e.clientY);
});

// 지우개 범위 동그라미 (지우는 크기 그대로) — 문제 위·옆 백지 모두
const ecur = document.createElement('div');
ecur.className = 'eraser-cursor cm-ecur';
ecur.hidden = true;
root.appendChild(ecur);
const eraserPx = () => ERASER_SIZES[INK.eraserSize] * 900;
stage.addEventListener('pointermove', (e) => {
  if (!cm.active || cm.tool !== 'eraser' || (e.target.closest && e.target.closest('#cm-bar, .sel-box, .sel-menu'))) { ecur.hidden = true; return; }
  const r = eraserPx();
  ecur.hidden = false;
  Object.assign(ecur.style, { left: e.clientX - r + 'px', top: e.clientY - r + 'px', width: r * 2 + 'px', height: r * 2 + 'px' });
});
stage.addEventListener('pointerleave', () => { ecur.hidden = true; });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { if (e.pointerType !== 'mouse') ecur.hidden = true; }, true); // 펜슬·손가락은 떼면 치움 (11/25)

// 펜 띄움: 펜 끝 미리보기 / 펜슬 띄우면 레이저 (문제 위·옆 백지)
const tip = makeTip(root);
stage.addEventListener('pointermove', (e) => {
  if (e.buttons) return tip.hide(); // 쓰는 중엔 펜 끝 미리보기 계산을 하지 않음
  let g = cm.geo;
  if (cm.active && cm.flow && !cm.board && cm.lay) { const i = flowSlideAt(e.clientY - stage.getBoundingClientRect().top); g = i >= 0 ? flowGeo(i) : null; }
  if (!cm.active || !g || (cm.tool !== 'pen' && cm.tool !== 'hl') || (e.target.closest && e.target.closest('#cm-bar, #cm-handle, .sel-box, .sel-menu, #cm-grid'))) return tip.hide();
  const rect = stage.getBoundingClientRect();
  const X = e.clientX - rect.left, Y = e.clientY - rect.top;
  const onPad = g.pad && X >= g.pad.x && X <= g.pad.x + g.pad.w && Y >= g.pad.y && Y <= g.pad.y + g.pad.h;
  const diag = onPad ? g.pad.diag : g.board ? Math.hypot(g.W, g.H) : Math.hypot(g.Wd, g.Hd) * g.K;
  const prevTool = S.tool;
  S.tool = cm.tool;
  const info = { tool: cm.tool, color: cm.chalk ? chalkInk(currentColor()) : currentColor(), px: currentWidth() * diag };
  S.tool = prevTool;
  tip.move(e, info);
});
stage.addEventListener('pointerdown', () => tip.hide(), true);
attachVanish(stage, () => cm.active && cm.tool === 'vanish');
stage.addEventListener('pointerleave', () => tip.hide());

function go(d) {
  resetView();
  if (cm.board) { cm.board = false; }
  if (pagesMode()) { const p = Math.max(0, Math.min(S.sizes.length - 1, S.current + d)); scrollToPage(p, true); laserClear(); vanishClear(); return; }
  if (cm.flow && cm.lay) { flowScrollTo(Math.max(0, Math.min(cm.slides.length - 1, cm.idx + d)), true); laserClear(); vanishClear(); return; }
  cm.idx = Math.max(0, Math.min(cm.slides.length - 1, cm.idx + d));
  laserClear(); vanishClear();
  render();
}

function setTool(t) {
  closePopover();
  if (t !== 'eraser' && typeof ecur !== 'undefined') ecur.hidden = true;
  if (typeof tip !== 'undefined') tip.hide();
  if (t !== 'lasso') clearSelection();
  rememberFam(t);
  cm.tool = t;
  if (t !== 'hand') S.tool = t;
  if (t !== 'vanish') vanishClear();
  bodyTool();
  updateBar();
}

/** 수업 모드 중 바깥(펜슬 쥐기 판·지우개 자동 복귀 등)에서 도구를 바꿀 때 — 수업 막대·실제 도구를 같이 (11/09) */
export function classSetTool(t) {
  if (!cm.active) return false;
  const m = t === 'select' ? 'hand' : t;
  if (!(isInkTool(m) || ['hand', 'eraser', 'lasso', 'laser', 'vanish'].includes(m))) return true; // 수업 모드에 없는 도구(가림막 그리기·영역)는 무시
  setTool(m);
  return true;
}
/** 애플펜슬 더블탭: 지우개 ↔ 마지막 펜 */
export function classPencilTap() {
  if (!cm.active) return;
  if (cm.tool === 'eraser') setTool(lastInk());
  else setTool('eraser');
  toast(cm.tool === 'eraser' ? '지우개' : INK_NAMES[cm.tool] || '펜', false, 900);
}

/** 손가락·펜슬 동작 (gestures.mjs) — 수업 모드에서. 했으면 보여 줄 이름 */
export function classGesture(a) {
  if (!cm.active) return null;
  if (a === 'eraser') { classPencilTap(); return ''; }
  if (a === 'covers') { toggleCovers(); return ''; }
  if (a === 'laser') { setTool(cm.tool === 'laser' ? lastInk() : 'laser'); return cm.tool === 'laser' ? '레이저' : INK_NAMES[cm.tool] || '펜'; }
  if (a === 'hand') { setTool(cm.tool === 'hand' ? lastInk() : 'hand'); return cm.tool === 'hand' ? '손 도구' : INK_NAMES[cm.tool] || '펜'; }
  if (a === 'next' || a === 'prev') { go(a === 'next' ? 1 : -1); return ''; }
  if (a === 'fit') {
    if (pagesMode()) zoomFit();
    else if (cm.flow && !cm.board) flowZoomAt(1 / cm.fz);
    else { resetView(); render(); }
    return '화면 맞춤';
  }
  return null;
}

function toggleCovers() {
  const g = cm.geo;
  if (!g) return;
  // 이 화면의 가림막 + 테이프 (문제 위·옆 백지·둘레) 를 한꺼번에 열기/닫기
  const inR = (x, y) => x >= g.rect.x && x <= g.rect.x + g.rect.w && y >= g.rect.y && y <= g.rect.y + g.rect.h;
  const covers = g.board ? [] : S.ann[g.page].covers.filter((c) => c.x < g.rect.x + g.rect.w && c.x + c.w > g.rect.x && c.y < g.rect.y + g.rect.h && c.y + c.h > g.rect.y);
  const isTape = (s) => s.tool === 'tape';
  const tapes = g.board ? cm.boardStrokes.filter(isTape) : [
    ...S.ann[g.page].strokes.filter((s) => isTape(s) && s.pts.some(([x, y]) => inR(x, y))),
    ...(g.pad ? padStrokes(g).filter(isTape) : []),
    ...marginStrokes(g).filter(isTape),
  ];
  if (!covers.length && !tapes.length) { toast('이 화면에는 테이프가 없어요'); return; }
  const anyClosed = covers.some((c) => !c.open) || tapes.some((s) => !s.open);
  covers.forEach((c) => (c.open = anyClosed));
  tapes.forEach((s) => { if (anyClosed) s.open = true; else delete s.open; });
  if (g.board) emit('classboard'); else annEdit(g.page);
  renderCovers();
  if (tapes.length) drawInk();
}

async function clearSlide() {
  const g = cm.geo;
  if (!g) return;
  if (g.board) { boardSnap(); cm.boardStrokes = []; drawInk(); return; }
  const r = g.rect;
  const strokes = S.ann[g.page].strokes;
  const inside = (s) => s.pts.every(([x, y]) => x >= r.x - 1e-6 && x <= r.x + r.w + 1e-6 && y >= r.y - 1e-6 && y <= r.y + r.h + 1e-6);
  const padHas = g.pad && padStrokes(g).length;
  const marginHas = marginStrokes(g).length;
  if (!strokes.some(inside) && !padHas && !marginHas) return;
  pushUndo(g.page);
  if (padHas) setPadStrokes(g, []);
  if (marginHas) setMarginStrokes(g, []);
  S.ann[g.page].strokes = strokes.filter((s) => !inside(s));
  annEdit(g.page);
  drawInk();
}

// ---------- 이어 보기 (굿노트처럼 문제·쪽을 위아래로 이어 놓고 두 손가락으로 스크롤) ----------
// 배치는 확대 1배 기준(px)으로 한 번 계산 → 확대 배율 cm.fz 를 곱해서 씀. 문제 사이 빈칸은 그 위 문제의 '둘레 판서' 자리
const FLOW_SIDE = 28, FLOW_TOP = 18;
function flowLayout() {
  const W = stage.clientWidth, H = stage.clientHeight;
  const avail = W - FLOW_SIDE * 2;
  const ws = cm.slides.map((sl) => sl.rect.w * S.sizes[sl.page].w).sort((a, b) => a - b);
  const med = ws.length ? ws[ws.length >> 1] : 1;
  // 보통 문제가 화면 가로의 88% (쪽별이면 쪽 폭에 맞춤), 그보다 넓은 건 화면에 맞게 줄임
  const Kb = (cm.byRegion ? avail * 0.88 : avail) / med;
  let y = FLOW_TOP;
  const items = cm.slides.map((sl) => {
    const { w: Wd, h: Hd } = S.sizes[sl.page];
    const rw = sl.rect.w * Wd, rh = sl.rect.h * Hd;
    const K = Math.min(Kb, avail / rw);
    const w = rw * K, h = rh * K;
    const gap = cm.byRegion ? Math.max(70, w * 0.3) : 22; // 문제 아래 풀이 칸
    const it = { y, x: (W - w) / 2, K, w, h, gap };
    y += h + gap;
    return it;
  });
  items.forEach((it, i) => { it.top = i ? it.y - items[i - 1].gap / 2 : 0; it.bot = i < items.length - 1 ? it.y + it.h + it.gap / 2 : y + H; });
  cm.lay = { W, H, items, total: y + barSpace() };
}
const flowMaxY = () => Math.max(0, cm.lay.total * cm.fz - cm.lay.H);
const flowMaxX = () => Math.max(0, cm.lay.W * cm.fz - cm.lay.W);
function flowClamp() {
  cm.fy = Math.max(0, Math.min(flowMaxY(), cm.fy));
  cm.fx = Math.max(0, Math.min(flowMaxX(), cm.fx));
}
/** 이어 보기에서 문제 i 의 화면 배치 (한 문제 보기의 g 와 같은 모양 → 펜·지우개·올가미·가림막 코드를 그대로 씀) */
function flowGeo(i, fx = cm.fx, fy = cm.fy) {
  const sl = cm.slides[i], it = cm.lay.items[i], Z = cm.fz;
  const { w: Wd, h: Hd } = S.sizes[sl.page];
  const K = it.K * Z, ox = it.x * Z - fx, oy = it.y * Z - fy;
  return {
    W: cm.lay.W, H: cm.lay.H, Wd, Hd, rx: sl.rect.x * Wd, ry: sl.rect.y * Hd, rw: sl.rect.w * Wd, rh: sl.rect.h * Hd,
    K0: K, ox0: ox, oy0: oy, K, ox, oy, page: sl.page, rect: sl.rect, pad: null, flow: true,
    bandTop: it.top * Z - fy, bandBot: it.bot * Z - fy, idx: i, sx: -fx,
  };
}
/** 화면 높이 Y 에 있는 문제 (문제 사이 빈칸은 위 문제 것) */
function flowSlideAt(Y) {
  const it = cm.lay.items, yy = (Y + cm.fy) / cm.fz;
  let lo = 0, hi = it.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (it[m].top <= yy) lo = m; else hi = m - 1; }
  return it.length ? lo : -1;
}
function flowVisible(margin = 0) {
  const out = [];
  if (!cm.lay || !cm.lay.items.length) return out;
  const a = flowSlideAt(-margin), b = flowSlideAt(cm.lay.H + margin);
  for (let i = a; i <= b; i++) out.push(i);
  return out;
}
/** 지금 문제 = 화면 위쪽 1/3 지점의 문제 */
function flowUpdateIdx() {
  const i = flowSlideAt(cm.lay.H * 0.33);
  if (i >= 0 && i !== cm.idx) { cm.idx = cm.flowShown = i; updateBar(); }
}

let flowRaf = 0, flowSettle = 0, flowZooming = false;
function flowRequest() { if (!flowRaf) flowRaf = requestAnimationFrame(() => { flowRaf = 0; flowFrame(); }); }

// ---- 이어 보기 움직임을 부드럽게 ----
// 예전: 스크롤·확대 한 프레임마다 화면 전체 캔버스(문제 그림·판서)를 새로 그림 → 아이패드에선 프레임이 떨어짐.
// 지금: 화면보다 위아래(·좌우) 여유 있게 그려 두고, 움직이는 동안엔 그 캔버스를 CSS 변형(GPU)으로 옮기고 늘이기만.
// 여유를 벗어나거나 배율이 많이 바뀌면, 그리고 멈추면(0.14초) 새로 그림.
const FLOW_MX = 0.12, FLOW_MY = 0.45; // 여유: 화면 가로·세로의 비율
let flowBase = null; // 마지막으로 그린 상태 { fx, fy, fz, mx, my }
let flowShifted = false, flowSettleDraw = 0;
const flowOn = () => (cm.active && cm.flow && !cm.board && cm.lay && flowBase ? flowBase : null);
/** 캔버스 상자: b 가 있으면 여유만큼 크게(왼쪽 위로 밀어서), 없으면 원래대로 */
function flowBox(b) {
  for (const el of [cPdf, cInk]) {
    if (b) Object.assign(el.style, { left: -b.mx + 'px', top: -b.my + 'px', width: cm.lay.W + 2 * b.mx + 'px', height: cm.lay.H + 2 * b.my + 'px' });
    else if (el.style.width) Object.assign(el.style, { left: '', top: '', width: '', height: '' });
  }
  if (!b) flowBase = null;
}
function flowFrame() {
  perfCount('flowFrame');
  if (ndFlow()) { cm.geo = flowGeo(Math.max(0, Math.min(cm.slides.length - 1, cm.idx))); return; }
  const b = flowBase;
  if (!b || !cm.active || !cm.flow || cm.board || !cm.lay) return drawFlow();
  const { W, H } = cm.lay;
  const r = cm.fz / b.fz;
  const tx = r * b.fx - cm.fx, ty = r * b.fy - cm.fy;
  // 지금 화면 [0,W]×[0,H] 이 그려 둔 범위 [-mx, W+mx]×[-my, H+my] 안에 드나
  const x0 = -tx / r, x1 = (W - tx) / r, y0 = -ty / r, y1 = (H - ty) / r;
  // 손가락이 닿아 있는 동안엔 어떤 배율·위치여도 옮기고 늘이기만(GPU) — 다시 그리면 아이패드에서 프레임이 끊기고 그림이 잠깐 비었음. 손 떼면 한 번에 선명하게
  const pinch = !!window.__cpPinch;
  const rMax = pinch ? 1e9 : flowZooming ? 3 : 1.3;
  const inside = pinch || (r > 0.82 && r < rMax && x0 >= -b.mx - 0.5 && x1 <= W + b.mx + 0.5 && y0 >= -b.my - 0.5 && y1 <= H + b.my + 0.5);
  if (!inside) return drawFlow();
  const t = `translate(${tx}px, ${ty}px) scale(${r})`;
  for (const el of [cPdf, cInk]) { el.style.transformOrigin = `${b.mx}px ${b.my}px`; el.style.transform = t; }
  objs.style.transformOrigin = '0 0';
  objs.style.transform = t;
  flowShifted = true;
  cm.geo = flowGeo(Math.max(0, Math.min(cm.slides.length - 1, cm.idx)));
  clearTimeout(flowSettleDraw);
  flowSettleDraw = setTimeout(() => { if (flowShifted && !flowAnim && !window.__cpPinch) drawFlow(); }, 140);
}

// ---------- 아이패드: 이어 보기를 네이티브 문서 화면으로 (nativedoc.mjs) ----------
// 문제 조각마다 '띠'(문제 사이 빈칸 포함, 가로 전체)를 조각으로 넘기고, 판서(문제 위·둘레)·가림막은 명령으로.
// 스크롤·확대는 네이티브가 하고, 알려 주는 위치를 cm.fx/fy/fz 로 비춤 → 펜·지우개·올가미·가림막 터치 코드는 그대로
const ndFlow = () => ND() && cm.active && cm.flow && !cm.board && !cm.chalk && !!cm.lay && !pagesMode();
let ndFlowKey = '';

// ---- 한 문제씩 보기도 네이티브로 (옆 백지·칠판은 웹) ----
// 무대 전체(W×H)를 조각 하나로: 그 안의 문제 자리(ox0,oy0)에 PDF 조각, 둘레는 배경색. 확대·끌기는 네이티브, 웹은 cm.view 로 비춤
const ndSingle = () => ND() && cm.active && !cm.flow && !cm.board && !cm.chalk && !cm.pad && !pagesMode() && cm.slides.length > 0;
let ndSingleKey = '';
// 수업 모드 무대·바탕도 DOM 스크롤되면 펜 자리가 어긋나니 되돌림
for (const el of [root, stage]) el.addEventListener('scroll', () => { if (ND() && (el.scrollTop || el.scrollLeft)) { el.scrollTop = 0; el.scrollLeft = 0; } }, { passive: true });
function baseGeo() { const g = geometry(); return { ...g, K: g.K0, ox: g.ox0, oy: g.oy0 }; }
// ndflow(웹 바탕 투명 → 네이티브가 보임) 바꾸기는 네이티브 배치·판서가 닿은 뒤 한 장면에 (11/25 깜빡임):
// 먼저 바꾸면 docSet 이 닿기 전 몇 장면 동안 옛 배치(보기 화면)나 숨겨 둔 빈 네이티브가 투명한 무대 아래 비쳤음. 그 전엔 지금 웹 화면(회색 바탕·칠판)을 그대로 둠
let ndfGen = 0;
function ndflowAfter(p, on, ok, prep) {
  const g = ++ndfGen;
  const go = () => { if (g !== ndfGen || !cm.active || !ok()) return; if (prep) prep(); root.classList.toggle('ndflow', on); }; // (웹 층 비우기와 같은 장면에)
  Promise.resolve(p).then(go, go);
}
function ndflowNow(on) { ndfGen++; root.classList.toggle('ndflow', on); }
async function ndSingleLayout() {
  const shown = root.classList.contains('ndflow'); // 이미 네이티브 화면 (문제 넘기기) — 웹 층은 안 보이므로 바로 비움
  const dpr = window.devicePixelRatio || 1;
  const g0 = baseGeo();
  const PW = Math.round(g0.W * dpr), PH = Math.round(g0.H * dpr);
  const prep = () => {
    if (cInk.width !== PW || cInk.height !== PH) { cInk.width = PW; cInk.height = PH; }
    cInk.getContext('2d').clearRect(0, 0, PW, PH);
    clearTransforms(); renderCovers();
  };
  if (shown) { ndfGen++; prep(); } // (기다리던 투명 바꾸기는 취소 — 이미 켜짐)
  snapDirty = true;
  updateBar();
  // 앞 문제 · 지금 문제 · 다음 문제 순 (네이티브가 '보이는 칸 ±' 순서로 흐린 그림을 깔고 미리 그림)
  const items = [...ndNear(-1).map((j) => ndSingleItem(j, ND_AWAY * g0.W)), ndSingleItem(cm.idx, 0), ...ndNear(1).map((j) => ndSingleItem(j, 2 * ND_AWAY * g0.W))];
  const key = JSON.stringify([S.docVersion, cm.idx, items]);
  const keep = key === ndSingleKey;
  if (!keep) cm.view = null;
  ndSingleKey = key;
  cm.geo = geometry();
  if (shown) renderCovers();
  // (12/07 밤 점검 ③: 확대해 쓰다 문제를 넘기면 1배로 풀려 137번 중 131번을 바로 다시 확대) 설정 '문제를 넘겨도 확대 유지'를 켜면 새 문제도 같은 배율로(왼쪽 위에서) 시작
  let keepZoom = false; try { keepZoom = !keep && localStorage.getItem('cmKeepZoom') === '1'; } catch { /* 꺼짐 */ }
  const st = await ndLayout('single', stage, items, g0.W, g0.H, { minZoom: 1, maxZoom: 6, keep, keepZoom, bg: bg() });
  if (!st || !ndSingle()) return;
  ndSingleSync();
  for (const j of [...ndNear(-1), ...ndNear(1)]) ndInk('q' + j, atSlide(j, ndSingleOps), false); // 앞뒤 칸 판서도 (넘길 때 옮겨 담음)
  ndGate();
  if (!shown) ndflowAfter(ndSettled(), true, ndSingle, () => { cm.geo = geometry(); prep(); });
}
// 앞뒤 문제도 화면 밖 칸으로 같이 보냄 (11/25 깜빡임): 문제를 넘기면 네이티브가 새 칸을 만들어, 흐린 그림이 없으면 흰 쪽 · 판서는 타일이 그려질 때까지
// 빈 채로 몇 장면 보였음. 미리 보낸 앞뒤 칸엔 흐린 그림·판서가 깔려 있어, 같은 쪽·같은 크기로 화면에 들어오면 네이티브가 옮겨 담음 (setDocument seeds — 판서는 덮개로 바로)
const ND_AWAY = -10; // 화면 밖 자리 (무대 폭의 배수 — 확대해 끌다 고무줄로 넘겨도 안 보이게)
const ndNear = (d) => (cm.slides[cm.idx + d] ? [cm.idx + d] : []);
function atSlide(i, f) { const a = cm.idx, v = cm.view; cm.idx = i; cm.view = null; try { return f(); } finally { cm.idx = a; cm.view = v; } }
function ndSingleItem(i, x) {
  const g = atSlide(i, baseGeo), r = g.rect;
  return { id: 'q' + i, page: g.page, crop: { x: r.x, y: r.y, w: r.w, h: r.h }, frame: { x, y: 0, w: g.W, h: g.H }, pdf: { x: g.ox0, y: g.oy0, w: g.rw * g.K0, h: g.rh * g.K0 } };
}
function ndSingleOps() {
  const g = baseGeo(), sl = cm.slides[cm.idx], pa = S.ann[g.page];
  const r = sl.rect;
  const inR = (s) => s.pts.some(([x, y]) => x >= r.x - 0.02 && x <= r.x + r.w + 0.02 && y >= r.y - 0.02 && y <= r.y + r.h + 0.02);
  const covers = pa.covers.filter((c) => c.x < r.x + r.w && c.x + c.w > r.x && c.y < r.y + r.h && c.y + c.h > r.y);
  const diag = Math.hypot(g.Wd, g.Hd) * g.K0;
  // W 를 음수로: 이어 보기 조각과 같은 획 기억 칸을 쓰지 않게 (자리 계산이 다름)
  return itemOps({ strokes: pa.strokes.filter(inR), covers, margins: (pa.margins || {})[slideKey(g)] || [], W: -Math.round(g.rw * g.K0 * 1000) / 1000, H: g.H, map: toScreen(g), diag, marginMap: marginMap(g), marginDiag: diag });
}
function ndSingleSync() { if (ndSingle() && nd.owner === 'single') ndInk('q' + cm.idx, ndSingleOps(), false); }
ndRegister('single', {
  onView(st) {
    if (!ndSingle()) return;
    if (st.live && hasSelection()) clearSelection(); // 손으로 넘기거나 확대하면 고른 상자가 옛 자리에 남던 것 (11/25 검토)
    const g = baseGeo();
    const z = st.zoom;
    const was = !!cm.view;
    cm.view = Math.abs(z - 1) < 0.005 && Math.abs(st.tx) < 0.5 && Math.abs(st.ty) < 0.5 ? null : { K: g.K0 * z, ox: g.ox0 * z + st.tx, oy: g.oy0 * z + st.ty };
    cm.geo = geometry();
    if (was !== !!cm.view) ndGate(); // 확대하면 한 손가락 끌기, 원래 크기면 쓸어 넘기기
    if (!st.live) renderCovers();
  },
});
function ndFlowItems() {
  return cm.slides.map((sl, i) => {
    const it = cm.lay.items[i];
    return { id: 's' + i, page: sl.page, crop: { x: sl.rect.x, y: sl.rect.y, w: sl.rect.w, h: sl.rect.h },
      frame: { x: 0, y: it.top, w: cm.lay.W, h: it.bot - it.top }, pdf: { x: it.x, y: it.y - it.top, w: it.w, h: it.h } };
  });
}
async function ndFlowLayout() {
  if (!ndFlow()) return;
  const shown = root.classList.contains('ndflow'); // 아니면 웹 층(칠판 이어 보기 등)은 네이티브가 닿은 뒤에 비움 (ndflowAfter)
  const dpr = window.devicePixelRatio || 1;
  const PW = Math.round(cm.lay.W * dpr), PH = Math.round(cm.lay.H * dpr);
  const prep = () => {
    if (cInk.width !== PW || cInk.height !== PH) { cInk.width = PW; cInk.height = PH; }
    cInk.getContext('2d').clearRect(0, 0, PW, PH);
    clearTransforms(); flowBox(null);
  };
  if (shown) { ndfGen++; prep(); }
  flowShifted = false; snapDirty = true;
  const items = ndFlowItems();
  const key = JSON.stringify([S.docVersion, items.map((x) => [x.id, x.page, x.crop, x.frame, x.pdf])]);
  const keep = key === ndFlowKey;
  ndFlowKey = key;
  const st = await ndLayout('flow', stage, items, cm.lay.W, cm.lay.total, { minZoom: 1, maxZoom: 6, keep, bg: '#d5d8dd' });
  if (!st || !ndFlow()) return;
  // 판서는 늘 다시 보냄: 페이지별 보기·칠판(웹 그림)에 다녀오는 동안 네이티브 조각이 바뀌었거나 판서가 바뀌었을 수 있음 (명령은 획마다 기억돼 싸다)
  ndFlowSyncAll();
  if (!keep) ndGate();
  if (cm.flowShown !== cm.idx) flowScrollTo(cm.idx, false);
  if (!shown) ndflowAfter(ndSettled(), true, ndFlow, prep);
}
/** 조각 i 의 판서(문제 위 + 둘레) + 가림막 명령 (띠 좌표: 띠 왼쪽 위 = (0,0), 배율 1) */
function ndFlowOps(i) {
  const sl = cm.slides[i], it = cm.lay.items[i], pa = S.ann[sl.page];
  const { w: Wd, h: Hd } = S.sizes[sl.page];
  const K = it.K, ox = it.x, oy = it.y - it.top;
  const map = (nx, ny) => [ox + (nx * Wd - sl.rect.x * Wd) * K, oy + (ny * Hd - sl.rect.y * Hd) * K];
  const U = it.w; // 둘레 판서 단위 = 문제 가로
  const marginMap = (u, v) => [ox + u * U, oy + v * U];
  const diag = Math.hypot(Wd, Hd) * K;
  const r = sl.rect;
  const inR = (s) => s.pts.some(([x, y]) => x >= r.x - 0.02 && x <= r.x + r.w + 0.02 && y >= r.y - 0.02 && y <= r.y + r.h + 0.02);
  const strokes = pa.strokes.filter(inR);
  const covers = pa.covers.filter((c) => c.x < r.x + r.w && c.x + c.w > r.x && c.y < r.y + r.h && c.y + c.h > r.y);
  const margins = (pa.margins || {})[sl.rect.id || `page${sl.page}`] || [];
  return itemOps({ strokes, covers, margins, W: Math.round(it.w * 1000) / 1000, H: it.h, map, diag, marginMap, marginDiag: diag });
}
function ndFlowSync(i) { if (ndFlow() && cm.lay.items[i]) ndInk('s' + i, ndFlowOps(i), false); }
function ndFlowSyncAll() { if (!ndFlow()) return; for (let i = 0; i < cm.slides.length; i++) ndFlowSync(i); }
/** 새 획 하나만 더하기 (펜을 뗄 때) */
function ndFlowAdd(g, stroke, kind) {
  const i = g.idx;
  if (i == null || !cm.lay.items[i]) return;
  // 가림막·테이프가 있으면 그리는 순서(형광펜 < 펜 < 테이프 < 가림막)를 지키려고 통째로
  const pa = S.ann[cm.slides[i].page];
  if (pa.covers.length || !appendSafe(pa.strokes) || Object.values(pa.margins || {}).some((m) => !appendSafe(m))) return ndFlowSync(i);
  const sl = cm.slides[i], it = cm.lay.items[i];
  const { w: Wd, h: Hd } = S.sizes[sl.page];
  const K = it.K, ox = it.x, oy = it.y - it.top;
  const diag = Math.hypot(Wd, Hd) * K;
  const map = kind === 'margin' ? (u, v) => [ox + u * it.w, oy + v * it.w] : (nx, ny) => [ox + (nx * Wd - sl.rect.x * Wd) * K, oy + (ny * Hd - sl.rect.y * Hd) * K];
  ndInk('s' + i, itemOps({ strokes: [stroke], W: kind === 'margin' ? Math.round(it.w * 1000) / 1000 + 0.5 : Math.round(it.w * 1000) / 1000, H: it.h, map, diag }), true);
}
ndRegister('flow', {
  onView(st) {
    if (!cm.active || !cm.lay) return;
    if (st.live && hasSelection()) clearSelection();
    cm.fx = -st.tx; cm.fy = -st.ty; cm.fz = st.zoom;
    cm.geo = flowGeo(Math.max(0, Math.min(cm.slides.length - 1, cm.idx)));
    flowUpdateIdx();
  },
});

async function renderFlow() {
  const W = stage.clientWidth, H = stage.clientHeight;
  updateBar();
  if (!cm.lay || cm.lay.W !== W || cm.lay.H !== H || cm.lay.items.length !== cm.slides.length) { cm.lay = null; flowLayout(); cm.flowShown = -1; }
  if (ND() && !cm.chalk) return ndFlowLayout();
  ndflowNow(false);
  if (ND()) ndVisible(false); // 숨기기는 아래 웹 그림이 화면에 올라온 뒤 (ndVisible)
  if (cm.flowShown !== cm.idx) flowScrollTo(cm.idx, false);
  drawFlow();
}

function flowScrollTo(i, smooth) {
  if (!cm.lay || !cm.lay.items[i]) return;
  const target = Math.max(0, Math.min(flowMaxY(), cm.lay.items[i].y * cm.fz - 12));
  cm.idx = cm.flowShown = i;
  updateBar();
  if (ndFlow()) { ndView({ y: target / cm.fz, animated: !!smooth }); return; }
  if (!smooth) { flowStopAnim(); cm.fy = target; flowRequest(); return; }
  flowAnimTo(target);
}
let flowAnim = 0;
function flowStopAnim() { if (flowAnim) cancelAnimationFrame(flowAnim); flowAnim = 0; }
function flowAnimTo(target) {
  flowStopAnim();
  const from = cm.fy, t0 = performance.now(), D = 220;
  const step = () => {
    const t = Math.min(1, (performance.now() - t0) / D), e = 1 - Math.pow(1 - t, 3);
    cm.fy = from + (target - from) * e;
    flowAnim = t < 1 ? requestAnimationFrame(step) : 0;
    flowFrame(); // 마지막 프레임도 옮기기만 → 0.14초 뒤 제자리에서 선명하게
  };
  flowAnim = requestAnimationFrame(step);
}

function flowWheel(e) {
  if (!cm.lay) return;
  clearSelection();
  const r = stage.getBoundingClientRect();
  if (e.ctrlKey) {
    const f = e.deltaMode === 0 && Math.abs(e.deltaY) < 50 ? Math.exp(-e.deltaY / 100) : e.deltaY < 0 ? 1.15 : 1 / 1.15;
    return flowZoomAt(f, e.clientX - r.left, e.clientY - r.top);
  }
  flowStopAnim();
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? cm.lay.H : 1;
  cm.fy += e.deltaY * k;
  cm.fx += e.deltaX * k;
  flowClamp();
  if (ndFlow()) { ndView({ x: cm.fx / cm.fz, y: cm.fy / cm.fz, animated: false }); return; }
  flowUpdateIdx();
  flowRequest();
}
/** 화면 지점 (X,Y) 을 고정하고 f 배 확대 (1~6배) */
function flowZoomAt(f, X = cm.lay.W / 2, Y = cm.lay.H / 2) {
  if (!cm.lay) return;
  flowStopAnim();
  const Z0 = cm.fz, Z = Math.max(1, Math.min(6, Z0 * f));
  const r = Z / Z0;
  cm.fx = (cm.fx + X) * r - X;
  cm.fy = (cm.fy + Y) * r - Y;
  cm.fz = Math.abs(Z - 1) < 0.03 ? 1 : Z;
  flowClamp();
  if (ndFlow()) { ndView({ zoom: cm.fz, x: cm.fx / cm.fz, y: cm.fy / cm.fz, animated: false }); return; }
  flowZooming = true;
  clearTimeout(flowSettle);
  flowSettle = setTimeout(() => { if (window.__cpPinch) return; flowZooming = false; drawFlow(); }, 160); // 멈추면 그 배율로 선명하게 (손가락이 닿아 있으면 뗄 때)
  flowUpdateIdx();
  flowRequest();
}

// 문제마다 지금까지 그려 본 그림 중 가장 선명한 것 (새 배율 그림이 오기 전까지 늘려서 보여 줌)
const flowBest = new Map(); // 'docVersion|쪽|상자' → { bmp, sc }
let flowBestBytes = 0;
const FLOW_BEST_BUDGET = IOS ? 120e6 : 400e6;
function flowKeep(key, v) {
  const old = flowBest.get(key);
  if (old) { flowBest.delete(key); flowBestBytes -= bmpBytes(old.bmp); }
  flowBest.set(key, v);
  flowBestBytes += bmpBytes(v.bmp);
  if (old && old.bmp !== v.bmp) bmpRelease(old.bmp);
  while (flowBest.size > 24 || (flowBestBytes > FLOW_BEST_BUDGET && flowBest.size > 2)) { // 오래 안 본 문제 그림은 놓아 줌
    const k = flowBest.keys().next().value;
    if (k === key) break;
    const o = flowBest.get(k); flowBest.delete(k); flowBestBytes -= bmpBytes(o.bmp); bmpRelease(o.bmp);
  }
}
// ---- 확대했을 때 보이는 칸 타일 (굿노트식): 문제 전체를 큰 배율로 그리지 않고, 화면에 보이는 부분(+여유)만 정확한 배율로 ----
// 메모리는 화면 크기 몇 장으로 묶이고(배율이 커져도 늘지 않음), 아이패드는 네이티브가 그 부분만 그려 줌
const flowTiles = new Map(); // 문제 번호 → { bmp, sc, x, y, w, h(pt), key }
function flowTileDrop(i) { const t = flowTiles.get(i); if (!t) return; flowTiles.delete(i); bmpRelease(t.bmp); }
/** 문제 전체 그림의 배율 상한: 화면 맞춤의 1.5배까지만 (그 위는 타일) */
const FLOW_FULL_K = 1.5;
const flowKey = (sl) => `${S.docVersion}|${sl.page}|${sl.rect.x},${sl.rect.y},${sl.rect.w},${sl.rect.h}`;
/** 문제 그림 배율: 화면 배율 × dpr, 단 한 장이 1000만 화소를 넘지 않게 */
function flowScale(i) {
  const dpr = window.devicePixelRatio || 1;
  const sl = cm.slides[i], it = cm.lay.items[i];
  const { w: Wd, h: Hd } = S.sizes[sl.page];
  const area = sl.rect.w * Wd * sl.rect.h * Hd;
  return Math.min(it.K * Math.min(cm.fz, FLOW_FULL_K) * dpr, Math.sqrt((IOS ? 5e6 : 10e6) / area));
}
/** 확대 중 문제 i 의 보이는 부분 타일 (있으면 그리고, 없거나 안 맞으면 요청) → { bmp, x, y, w, h } 또는 null */
function flowTile(i, g, mx, my) {
  const dpr = window.devicePixelRatio || 1;
  const need = g.K * dpr; // 정확한 배율 (그림 px / pt)
  const full = flowScale(i);
  if (need <= full * 1.08) { flowTileDrop(i); return null; } // 전체 그림으로 충분
  const { W, H } = cm.lay;
  // 화면(+여유) 이 문제 칸과 겹치는 부분 (pt)
  const x0 = Math.max(g.rx, g.rx + (-mx - g.ox) / g.K), x1 = Math.min(g.rx + g.rw, g.rx + (W + mx - g.ox) / g.K);
  const y0 = Math.max(g.ry, g.ry + (-my - g.oy) / g.K), y1 = Math.min(g.ry + g.rh, g.ry + (H + my - g.oy) / g.K);
  if (x1 - x0 < 1 || y1 - y0 < 1) { flowTileDrop(i); return null; }
  const t = flowTiles.get(i);
  // 보이는 부분(여유 없이)을 다 덮고 배율이 같으면 그대로
  const vx0 = Math.max(g.rx, g.rx + (0 - g.ox) / g.K), vx1 = Math.min(g.rx + g.rw, g.rx + (W - g.ox) / g.K);
  const vy0 = Math.max(g.ry, g.ry + (0 - g.oy) / g.K), vy1 = Math.min(g.ry + g.rh, g.ry + (H - g.oy) / g.K);
  if (t && t.bmp && Math.abs(t.sc / need - 1) < 0.02 && t.x <= vx0 + 0.5 && t.x + t.w >= vx1 - 0.5 && t.y <= vy0 + 0.5 && t.y + t.h >= vy1 - 0.5) return t;
  if (flowZooming || window.__cpPinch) return t && t.bmp ? t : null; // 손가락이 닿아 있는 동안엔 새로 안 만듦
  const crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const key = `${S.docVersion}|${i}|${need.toFixed(3)}|${x0.toFixed(1)},${y0.toFixed(1)},${crop.w.toFixed(1)},${crop.h.toFixed(1)}`;
  if (t && t.key === key) return t.bmp ? t : null; // 만드는 중
  const nt = { bmp: t && t.bmp ? t.bmp : null, sc: t && t.bmp ? t.sc : 0, x: t ? t.x : 0, y: t ? t.y : 0, w: t ? t.w : 0, h: t ? t.h : 0, key };
  flowTiles.set(i, nt);
  const sl = cm.slides[i];
  pageBitmap(sl.page, need, { crop, pri: 0 }).then((b) => {
    const cur = flowTiles.get(i);
    if (!b) return;
    if (!cur || cur.key !== key || !cm.active || !cm.flow) { try { b.close && b.close(); } catch {} return; }
    const old = cur.bmp;
    Object.assign(cur, { bmp: b, sc: need, x: x0, y: y0, w: crop.w, h: crop.h });
    if (old && old !== b) bmpRelease(old);
    // 지금 배율이 그대로면 바로 그림 (타일 수가 2장을 넘으면 오래된 것부터)
    while (flowTiles.size > 3) { const k = flowTiles.keys().next().value; if (k === i) break; flowTileDrop(k); }
    if (Math.abs(g.K * dpr / need - 1) < 0.02 && !flowZooming && !window.__cpPinch) drawFlow(); // 배율이 그대로면 바로 (옮겨 보던 중이면 제자리에서)
  }).catch(() => {});
  return nt.bmp ? nt : null;
}
function flowBitmap(i, pri) {
  const sl = cm.slides[i];
  const key = flowKey(sl);
  const best = flowBest.get(key);
  if (!flowZooming) {
    const sc = flowScale(i);
    const e = slideEntry(sl.page, sl.rect, sc, pri);
    if (e.bmp) { if (!best || best.bmp !== e.bmp) flowKeep(key, { bmp: e.bmp, sc }); return e.bmp; }
    if (!e.waiting) { e.waiting = true; e.p.then((b) => { if (b && cm.active && cm.flow) { const cur = flowBest.get(key); if (!cur || cur.sc <= sc) flowKeep(key, { bmp: b, sc }); flowRequest(); } }).catch(() => {}); }
  }
  return best ? best.bmp : null;
}

function drawFlow(myWant) {
  if (!cm.active || !cm.flow || cm.board || !cm.lay) return;
  if (ndFlow()) { cm.geo = flowGeo(Math.max(0, Math.min(cm.slides.length - 1, cm.idx))); ndFlowSyncAll(); return; }
  perfCount('drawFlow');
  const dpr = window.devicePixelRatio || 1;
  const { W, H } = cm.lay;
  // 여유: 위아래·좌우로 조금 더 그려 둠 (움직이는 동안 다시 그리지 않고 옮기기만 하려고)
  const mx = Math.round(W * FLOW_MX), my = Math.round(myWant || H * FLOW_MY);
  const PW = Math.round((W + 2 * mx) * dpr), PH = Math.round((H + 2 * my) * dpr);
  if (cPdf.width !== PW || cPdf.height !== PH) { cPdf.width = PW; cPdf.height = PH; }
  clearTimeout(flowSettleDraw);
  clearTransforms();
  flowShifted = false;
  flowBase = { fx: cm.fx, fy: cm.fy, fz: cm.fz, mx, my };
  flowBox(flowBase);
  const c = cPdf.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = bg();
  c.fillRect(0, 0, PW, PH);
  c.imageSmoothingQuality = 'high';
  const vis = flowVisible(my);
  for (const i of vis) {
    const g = flowGeo(i);
    const dx = (g.ox + mx) * dpr, dy = (g.oy + my) * dpr, dw = g.rw * g.K * dpr, dh = g.rh * g.K * dpr;
    const bmp = flowBitmap(i, 0);
    if (bmp) c.drawImage(cm.chalk ? chalkOf(bmp) : bmp, dx, dy, dw, dh);
    const tile = cm.fz > 1.02 ? flowTile(i, g, mx, my) : (flowTiles.size ? (flowTileDrop(i), null) : null);
    if (tile && tile.bmp) {
      const tx = (g.ox + mx + (tile.x - g.rx) * g.K) * dpr, ty = (g.oy + my + (tile.y - g.ry) * g.K) * dpr;
      c.drawImage(cm.chalk ? chalkOf(tile.bmp) : tile.bmp, tx, ty, tile.w * g.K * dpr, tile.h * g.K * dpr);
    }
    if (!bmp) {
      // 아직 그림이 없으면 쪽 미리보기에서 잘라서 (칠판 모드는 검정 그대로)
      c.fillStyle = cm.chalk ? '#000' : '#fff';
      c.fillRect(dx, dy, dw, dh);
      const pv = !cm.chalk && getPreview(g.page);
      if (pv) c.drawImage(pv, g.rect.x * pv.width, g.rect.y * pv.height, g.rect.w * pv.width, g.rect.h * pv.height, dx, dy, dw, dh);
    }
  }
  cm.geo = flowGeo(Math.max(0, Math.min(cm.slides.length - 1, cm.idx)));
  drawFlowInk();
  renderFlowCovers();
  clearTimeout(flowPre);
  flowPre = setTimeout(flowPrefetch, flowZooming ? 400 : 120);
}
let flowPre = 0;
/** 화면 위아래 한 화면씩 미리 그려 둠 */
function flowPrefetch() {
  if (!cm.active || !cm.flow || !cm.lay || flowZooming || ndFlow()) return;
  const vis = new Set(flowVisible());
  const near = flowVisible(cm.lay.H * 1.2).filter((i) => !vis.has(i));
  for (const i of near) flowBitmap(i, 2);
  // 곧 보일 문제의 판서 그림도 한가할 때 하나씩 미리
  const todo = near.slice();
  const step = (dl) => {
    while (todo.length && cm.active && cm.flow && cm.lay && !flowZooming) {
      if (dl && dl.timeRemaining() < 8) break;
      slideInkCanvas(todo.shift());
    }
    if (todo.length && cm.active && cm.flow) requestIdleCallback(step, { timeout: 600 });
  };
  if (todo.length) requestIdleCallback(step, { timeout: 600 });
}

// 이어 보기 판서: 문제마다 판서를 그림 한 장으로 기억해 두고 스크롤할 땐 붙이기만 (판서가 바뀌거나 확대 배율이 바뀌면 다시)
let flowInkGen = 0;
const flowInkCache = new Map(); // 문제 번호 → { c, Z, gen, chalk } (최근에 쓴 것이 뒤로)
const FLOW_INK_BUDGET = 120e6; // 판서 그림 전체 화소 상한 (약 480MB → 맥북 에어 메모리 보호)
let flowInkPixels = 0;
function flowInkDrop(i) {
  const h = flowInkCache.get(i);
  if (!h) return;
  if (h.c) { flowInkPixels -= h.c.width * h.c.height; h.c.width = h.c.height = 0; }
  flowInkCache.delete(i);
}
export function flowInkClear() { for (const i of [...flowInkCache.keys()]) flowInkDrop(i); flowInkPixels = 0; }
function slideHasFlowInk(g) {
  const ms = (S.ann[g.page].margins || {})[slideKey(g)];
  if (ms && ms.length) return true;
  const r = g.rect;
  return S.ann[g.page].strokes.some((st) => st.pts.some(([x, y]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h));
}
function paintSlideInk(ctx, g, stripW) {
  const diag = Math.hypot(g.Wd, g.Hd) * g.K;
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.ox, g.oy, g.rw * g.K, g.rh * g.K);
  ctx.clip();
  drawStrokes(ctx, S.ann[g.page].strokes, toScreen(g), diag);
  ctx.restore();
  const ms = (S.ann[g.page].margins || {})[slideKey(g)];
  if (ms && ms.length) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.sx, g.bandTop, stripW, g.bandBot - g.bandTop); // 이어 놓은 띠 가로 전체
    ctx.clip();
    drawStrokes(ctx, ms, marginMap(g), diag);
    ctx.restore();
  }
}
function slideInkCanvas(i) {
  const dpr = window.devicePixelRatio || 1;
  const Z = cm.fz, it = cm.lay.items[i];
  const hit = flowInkCache.get(i);
  if (hit && hit.gen === flowInkGen && hit.Z === Z && hit.chalk === cm.chalk) { flowInkCache.delete(i); flowInkCache.set(i, hit); return hit.c; }
  const g = flowGeo(i, 0, it.top * Z); // 이 문제 칸 왼쪽 위 = (0,0)
  if (!slideHasFlowInk(g)) { flowInkDrop(i); flowInkCache.set(i, { c: null, Z, gen: flowInkGen, chalk: cm.chalk }); return null; }
  const W = Math.ceil(cm.lay.W * Z * dpr), H = Math.ceil((it.bot - it.top) * Z * dpr);
  if (W * H > 16e6) { flowInkDrop(i); return undefined; } // 너무 크게 확대했으면 기억하지 않고 바로 그림
  const c = (hit && hit.c) || document.createElement('canvas');
  if (hit) { flowInkPixels -= (hit.c ? hit.c.width * hit.c.height : 0); flowInkCache.delete(i); }
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else c.getContext('2d').clearRect(0, 0, W, H);
  flowInkPixels += W * H;
  const ctx = c.getContext('2d');
  ctx.__chalk = cm.chalk;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintSlideInk(ctx, g, cm.lay.W * Z);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  flowInkCache.set(i, { c, Z, gen: flowInkGen, chalk: cm.chalk });
  // 오래 안 본 것부터 버림 (지금 그린 것은 남김)
  for (const k of flowInkCache.keys()) { if (flowInkPixels <= FLOW_INK_BUDGET && flowInkCache.size <= 40) break; if (k !== i) flowInkDrop(k); }
  return c;
}
function drawFlowInk() {
  if (ndFlow()) { ndFlowSyncAll(); return; }
  const dpr = window.devicePixelRatio || 1;
  const { W, H } = cm.lay;
  const b = flowBase || { mx: 0, my: 0 };
  const PW = Math.round((W + 2 * b.mx) * dpr), PH = Math.round((H + 2 * b.my) * dpr);
  if (cInk.width !== PW || cInk.height !== PH) { cInk.width = PW; cInk.height = PH; }
  const ctx = cInk.getContext('2d');
  ctx.__chalk = cm.chalk;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, PW, PH);
  for (const i of flowVisible(b.my)) {
    const c = slideInkCanvas(i);
    if (c === null) continue; // 판서 없음
    if (c) { ctx.drawImage(c, Math.round((b.mx - cm.fx) * dpr), Math.round((cm.lay.items[i].top * cm.fz - cm.fy + b.my) * dpr)); continue; }
    ctx.setTransform(dpr, 0, 0, dpr, b.mx * dpr, b.my * dpr);
    paintSlideInk(ctx, flowGeo(i), W * cm.fz);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  // 쓰는 동안 좌표(화면 기준)가 맞게 여유만큼 밀어 둠
  ctx.setTransform(dpr, 0, 0, dpr, b.mx * dpr, b.my * dpr);
  snapDirty = true;
}

function renderFlowCovers() {
  if (ndFlow()) { objs.innerHTML = ''; ndFlowSyncAll(); return; }
  const vis = flowVisible(flowBase ? flowBase.my : 0); // 여유 부분 가림막도 (옮겨 보는 동안 보이게)
  if (!vis.some((i) => S.ann[cm.slides[i].page].covers.length)) { if (objs.firstChild) objs.innerHTML = ''; return; }
  objs.innerHTML = '';
  objs.style.clipPath = '';
  for (const i of vis) {
    const g = flowGeo(i);
    const map = toScreen(g);
    for (const cv of S.ann[g.page].covers) {
      const [x0, y0] = map(cv.x, cv.y);
      const [x1, y1] = map(cv.x + cv.w, cv.y + cv.h);
      // 문제 상자 안에 걸친 부분만
      const L = Math.max(x0, g.ox), T = Math.max(y0, g.oy), R = Math.min(x1, g.ox + g.rw * g.K), B = Math.min(y1, g.oy + g.rh * g.K);
      if (R <= L || B <= T) continue;
      const d = document.createElement('div');
      d.className = 'cover' + (cv.open ? ' open' : '');
      d.style.cssText = `left:${L}px;top:${T}px;width:${R - L}px;height:${B - T}px`;
      d.innerHTML = '<span class="lbl">정답 보기</span>';
      d.addEventListener('pointerdown', (e) => {
        if (cm.tool !== 'hand') return;
        e.stopPropagation();
        cv.open = !cv.open;
        d.classList.toggle('open', cv.open);
        annEdit(g.page);
      });
      objs.appendChild(d);
    }
  }
}

// 점검용
window.__cmFlow = () => ({ flow: cm.flow, idx: cm.idx, fy: cm.fy, fz: cm.fz, tiles: [...flowTiles.values()].filter((t) => t.bmp).length, slideMB: Math.round(slideBytes / 1e6), bestMB: Math.round(flowBestBytes / 1e6), items: cm.lay ? cm.lay.items.map((it) => ({ y: it.y, x: it.x, w: it.w, h: it.h, gap: it.gap })) : null });

/** 이어 보기 켜고 끄기 (F) */
function toggleFlow() {
  cm.flow = !cm.flow;
  savePref('flow', cm.flow);
  if (cm.flow && cm.pad) { cm.pad = false; savePref('pad', false); }
  cm.board = false;
  cm.lay = null;
  cm.flowShown = -1;
  resetView();
  render();
  if (pagesMode()) { toast(cm.flow ? '쪽 아래로 올리기 (F)' : '쪽 옆으로 넘기기 (F) · 한 장씩 착 붙어요', false, 2000); return; }
  toast(cm.flow ? '이어 보기 (F) · 두 손가락으로 위아래 스크롤, 문제 사이 빈칸에도 쓸 수 있어요' : '한 문제씩 보기 (F) · 두 손가락으로 쓸면 다음 문제', false, 2400);
}

// ---------- 전체 문제 한눈에 보기 (눌러서 그 문제로) ----------
const grid = $('#cm-grid');
const gList = $('#cg-list');
let gObs = null;
let gFocus = -1;
const gridOpen = () => !grid.hidden;
function slideHasInk(sl) {
  const a = S.ann[sl.page];
  const r = sl.rect;
  if (a.pads && sl.rect.id && a.pads[sl.rect.id] && a.pads[sl.rect.id].length) return true;
  const mk = sl.rect.id || `page${sl.page}`;
  if (a.margins && a.margins[mk] && a.margins[mk].length) return true;
  return a.strokes.some((st) => st.pts.some(([x, y]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h));
}
async function drawThumb(cv, sl) {
  const { w: Wd, h: Hd } = S.sizes[sl.page];
  const r = sl.rect;
  const dpr = window.devicePixelRatio || 1;
  const box = cv.parentElement;
  const W = Math.max(1, box.clientWidth);
  const scale = (W * dpr) / (r.w * Wd);
  const crop = { x: r.x * Wd, y: r.y * Hd, w: r.w * Wd, h: r.h * Hd };
  const bmp = await pageBitmap(sl.page, scale, { crop, pri: 6 });
  if (!bmp) return;
  if (!grid.contains(cv)) { if (bmp.close) bmp.close(); return; } // 그 사이 격자를 닫음
  cv.width = bmp.width; cv.height = bmp.height;
  const c = cv.getContext('2d');
  c.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close(); // 캔버스로 옮겼으니 바로 놓음 (썸네일 수백 장이 쌓이지 않게)
  // 판서도 같이
  const map = (x, y) => [(x * Wd - crop.x) * scale, (y * Hd - crop.y) * scale];
  c.save(); c.beginPath(); c.rect(0, 0, cv.width, cv.height); c.clip();
  drawStrokes(c, S.ann[sl.page].strokes, map, Math.hypot(Wd, Hd) * scale);
  c.restore();
}
function openGrid() {
  if (!cm.slides.length) return;
  clearSelection(); closePopover();
  gList.innerHTML = '';
  if (gObs) gObs.disconnect();
  gObs = new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      gObs.unobserve(en.target);
      const i = +en.target.dataset.i;
      drawThumb(en.target.querySelector('canvas'), cm.slides[i]).catch(() => {});
    }
  }, { root: gList, rootMargin: '400px 0px' });
  let lastSec = null;
  cm.slides.forEach((sl, i) => {
    const sec = cm.byRegion ? sl.rect.sec || '' : '';
    if (cm.byRegion && sec !== lastSec && cm.slides.some((x) => (x.rect.sec || '') !== sec)) {
      const h = document.createElement('div');
      h.className = 'cg-sec';
      h.textContent = sec || '공통';
      gList.appendChild(h);
    }
    lastSec = sec;
    const b = document.createElement('button');
    b.className = 'cg-card' + (i === cm.idx && !cm.board ? ' cur' : '');
    b.dataset.i = i;
    const t = document.createElement('div');
    t.className = 'cg-thumb thumb-img';
    t.appendChild(document.createElement('canvas'));
    const cap = document.createElement('div');
    cap.className = 'cg-cap';
    const name = document.createElement('span');
    name.textContent = sl.label;
    cap.appendChild(name);
    if (slideHasInk(sl)) { const d = document.createElement('i'); d.className = 'ink'; d.title = '필기 있음'; cap.appendChild(d); }
    const pg = document.createElement('span');
    pg.className = 'pg';
    pg.textContent = `${sl.page + 1}쪽`;
    cap.appendChild(pg);
    b.append(t, cap);
    gList.appendChild(b);
    gObs.observe(b);
  });
  $('#cg-title').textContent = cm.byRegion ? `전체 문제 ${cm.slides.length}개` : `전체 ${cm.slides.length}쪽`;
  grid.hidden = false;
  gFocus = cm.board ? 0 : cm.idx;
  const cur = gList.querySelector(`.cg-card[data-i="${gFocus}"]`);
  if (cur) { cur.classList.add('focus'); cur.scrollIntoView({ block: 'center' }); }
  laserClear(); vanishClear();
}
function closeGrid() {
  grid.hidden = true;
  if (gObs) gObs.disconnect();
  gList.innerHTML = '';
}
function pickGrid(i) {
  closeGrid();
  if (i < 0 || i >= cm.slides.length) return;
  cm.board = false;
  cm.idx = i;
  resetView();
  render();
  // 페이지별(이어 보기)은 보통 화면을 그대로 쓰므로 그 쪽으로 직접 스크롤 (render 가 '지금 쪽'을 잘못 알고 있으면 안 움직였음)
  if (pagesMode()) {
    const pg = cm.slides[i].page;
    requestAnimationFrame(() => { scrollToPage(pg); requestAnimationFrame(() => scrollToPage(pg)); });
  }
}
function moveGridFocus(d) {
  const cards = [...gList.querySelectorAll('.cg-card')];
  if (!cards.length) return;
  let i = Math.max(0, Math.min(cards.length - 1, gFocus + d));
  cards.forEach((c) => c.classList.remove('focus'));
  cards[i].classList.add('focus');
  cards[i].scrollIntoView({ block: 'nearest' });
  gFocus = i;
}
function gridCols() {
  const cards = gList.querySelectorAll('.cg-card');
  if (cards.length < 2) return 1;
  const top = cards[0].offsetTop;
  let n = 0;
  for (const c of cards) { if (c.offsetTop !== top) break; n++; }
  return Math.max(1, n);
}
// 마우스 클릭 + 펜슬·손가락 탭 (사이드카 펜슬은 click 이 안 오는 경우가 있어 pointerup 으로도 받음; 스크롤하려고 끈 건 무시)
let gTap = null;
gList.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.cg-card');
  gTap = b ? { b, x: e.clientX, y: e.clientY, st: gList.scrollTop, id: e.pointerId } : null;
});
gList.addEventListener('pointerup', (e) => {
  const t = gTap; gTap = null;
  if (!t || e.pointerId !== t.id || e.pointerType === 'mouse') return;
  const b = e.target.closest('.cg-card');
  if (b !== t.b || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 12 || Math.abs(gList.scrollTop - t.st) > 6) return;
  e.preventDefault();
  t.b.dataset.picked = '1';
  pickGrid(+b.dataset.i);
});
gList.addEventListener('click', (e) => {
  const b = e.target.closest('.cg-card');
  if (!b || b.dataset.picked) return;
  pickGrid(+b.dataset.i);
});
grid.addEventListener('click', (e) => { if (e.target.closest('[data-cg=close]')) closeGrid(); });
$('#cm-pos').addEventListener('click', () => (gridOpen() ? closeGrid() : openGrid()));

// 나가기 단추 (위 구석 — 11/25 피드백): 자리는 설정 › 보기·수업 모드 (왼쪽 위 기본, 왼손잡이는 오른쪽 위)
const cmQuit = $('#cm-quit');
export const quitSide = () => { try { return localStorage.getItem('cmQuitSide') === 'right' ? 'right' : 'left'; } catch { return 'left'; } };
export function setQuitSide(v) { try { localStorage.setItem('cmQuitSide', v === 'right' ? 'right' : 'left'); } catch {} cmQuit.classList.toggle('right', v === 'right'); }
cmQuit.classList.toggle('right', quitSide() === 'right');
cmQuit.addEventListener('click', () => document.dispatchEvent(new CustomEvent('classmode-exit')));
window.__cmQuitSide = { get: quitSide, set: setQuitSide };
$('#cm-bar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tool) {
    // 펜·형광펜·함수는 단추 하나: 누르면 마지막에 쓴 것, 한 번 더 누르면 설정
    const t = b.dataset.ink ? inkButtonTool(cm.tool) : b.dataset.tool;
    if (cm.tool === t && (isFamTool(t) || t === 'eraser')) return openPopover(b, { tool: cm.tool, onChange: () => {}, pick: (v) => setTool(v) });
    return setTool(t);
  }
  if (barHook && barHook(b.dataset.cm, b)) return;
  switch (b.dataset.cm) {
    case 'prev': return go(-1);
    case 'next': return go(1);
    case 'covers': return toggleCovers();
    case 'clear': return clearSlide();
    case 'board': cm.board = !cm.board; resetView(); return render();
    case 'pad': return togglePad();
    case 'chalk': return toggleChalk();
    case 'min': return toggleBar();
    case 'flow': return toggleFlow();
    case 'mode': return toggleMode();
    case 'grid': return gridOpen() ? closeGrid() : openGrid();
    case 'exit': return document.dispatchEvent(new CustomEvent('classmode-exit'));
  }
});

function toggleMode() {
  resetView();
  const cur = cm.slides[cm.idx];
  if (!S.ann.some((p) => p.regions.length) && !cm.byRegion) { toast('문제 영역이 없어요. "문제 찾기"를 먼저 해 주세요.'); return; }
  cm.byRegion = !cm.byRegion;
  buildSlides();
  const k = cm.slides.findIndex((s) => s.page >= (cur ? cur.page : 0));
  cm.idx = Math.max(0, k);
  render();
}

export function classKey(e) {
  if (!cm.active) return false;
  const k = e.key;
  if (e.ctrlKey && (k === 'z' || k === 'Z')) return false; // 앱 공통 처리
  if (keyHook && !gridOpen() && keyHook(e)) return true;
  const ctrl = e.metaKey || e.ctrlKey;
  if (gridOpen()) {
    if (k === 'Escape' || k.toLowerCase() === 'o') closeGrid();
    else if (k === 'ArrowRight') moveGridFocus(1);
    else if (k === 'ArrowLeft') moveGridFocus(-1);
    else if (k === 'ArrowDown') moveGridFocus(gridCols());
    else if (k === 'ArrowUp') moveGridFocus(-gridCols());
    else if (k === 'Enter' || k === ' ') pickGrid(gFocus);
    else if (k === 'Home') moveGridFocus(-1e6);
    else if (k === 'End') moveGridFocus(1e6);
    return true;
  }
  if (k.toLowerCase() === 'o' && !ctrl) { openGrid(); return true; }
  if (k === 'Escape' && hasSelection()) { clearSelection(); return true; }
  if (k === 'Escape') { const ci = root.querySelector('#cm-intro'); if (ci) { ci.querySelector('.ci-ok').click(); return true; } document.dispatchEvent(new CustomEvent('classmode-exit')); return true; }
  if ((k === 'Delete' || k === 'Backspace') && hasSelection()) { deleteSelection(); return true; }
  if (ctrl && k.toLowerCase() === 'c' && hasSelection()) { copySelection(); toast('필기를 복사했어요'); return true; }
  if (ctrl && k.toLowerCase() === 'v' && hasClipboard() && cm.geo) { setTool('lasso'); pasteInto(selOpts(cm.geo)); return true; }
  if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ' || k === 'Enter') { go(1); return true; }
  if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') { go(-1); return true; }
  if (k === 'Home') { cm.idx = 0; resetView(); render(); return true; }
  if (k === 'End') { cm.idx = cm.slides.length - 1; resetView(); render(); return true; }
  if (k === '[' || k === ']') { if (bumpSize(cm.tool, k === ']' ? 1 : -1)) { updateBar(); sizeToast(cm.tool); } return true; }
  const map = { p: 'pen', h: 'hl', e: 'eraser', s: 'lasso', l: 'laser', k: 'vanish', v: 'hand', y: 'fn', u: 'tape' };
  if (map[k.toLowerCase()]) { setTool(map[k.toLowerCase()]); return true; }
  if (k.toLowerCase() === 'c') { toggleCovers(); return true; }
  if (k.toLowerCase() === 'b') { cm.board = !cm.board; resetView(); render(); return true; }
  if (k.toLowerCase() === 'n') { togglePad(); return true; }
  if (k.toLowerCase() === 'd' && !ctrl) { toggleChalk(); return true; } // K 는 기화펜이라 칠판은 D
  if (k.toLowerCase() === 't') { toggleBar(); return true; }
  if (k.toLowerCase() === 'f' && !ctrl) { toggleFlow(); return true; }
  if (k === '0') { if (pagesMode()) { zoomFit(); return true; } if (cm.flow && !cm.board) { flowZoomAt(1 / cm.fz); return true; } resetView(); render(); return true; }
  if (k.toLowerCase() === 'g' || ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'f')) { const j = $('#cm-jump'); j.value = ''; j.focus(); return true; }
  if (k.toLowerCase() === 'm') { toggleMode(); return true; }
  if (k >= '1' && k <= '8') {
    const i = +k - 1;
    const f = favColors(cm.tool === 'hl' ? 'hl' : cm.tool === 'tape' ? 'tape' : 'pen');
    if (!f[i]) return true;
    if (cm.tool === 'hl') S.hlColor = f[i]; else if (cm.tool === 'tape') S.tapeColor = f[i]; else { S.penColor = f[i]; if (cm.tool !== 'pen' && cm.tool !== 'fn') setTool('pen'); }
    updateBar();
    return true;
  }
  return true;
}

/** 실행 취소 등으로 판서가 바뀌었을 때 */
// 쪽 → 그 쪽의 문제(조각) 번호들. cm.slides 가 바뀌면 다시 만듦
let slidePagesIdx = null, slidePagesOf = null;
function slidesOnPages(pages) {
  if (slidePagesOf !== cm.slides || !slidePagesIdx) {
    slidePagesIdx = new Map(); slidePagesOf = cm.slides;
    cm.slides.forEach((sl, i) => { const a = slidePagesIdx.get(sl.page); if (a) a.push(i); else slidePagesIdx.set(sl.page, [i]); });
  }
  const out = [];
  for (const p of pages) { const a = slidePagesIdx.get(p); if (a) out.push(...a); }
  return out;
}
/** 실행 취소 등으로 판서가 바뀌었을 때. pages: 바뀐 쪽 배열 — 주면 그 쪽 문제만 다시, 없으면 전부 */
export function classRefresh(pages) {
  if (!cm.active || selfEdit || pagesMode()) return;
  if (!Array.isArray(pages) || cm.board) { flowInkGen++; if (ndFlow()) { ndFlowSyncAll(); return; } drawInk(); renderCovers(); return; }
  const idx = slidesOnPages(pages);
  if (ndFlow()) { for (const i of idx) ndFlowSync(i); return; }
  if (cm.flow && cm.lay) {
    if (!idx.length) return;
    for (const i of idx) { const h = flowInkCache.get(i); if (h) h.gen = -1; } // 그 문제 판서 그림만 새로
    if (flowShifted) drawFlow(); else drawFlowInk();
    snapDirty = true;
  } else {
    const sl = cm.slides[cm.idx];
    if (!sl || !pages.includes(sl.page)) return; // 한 문제씩 보기: 지금 문제 쪽이 아니면 화면은 그대로
    flowInkGen++;
    drawInk();
  }
  renderCovers();
}
/** 문서 구조가 바뀌었을 때 */
export function classRebuild() { if (cm.active) { buildSlides(); cm.idx = Math.min(cm.idx, cm.slides.length - 1); render(); } }

let rt = 0;
addEventListener('resize', () => { if (!cm.active) return; resetView(); cm.lay = null; clearTimeout(rt); rt = setTimeout(render, 150); });

// ---------- 실시간 방 (12/08): 상대가 수업 모드에서 쓰는 중인 선을 이 수업 화면 위에 미리 그림 (room.mjs) ----------
// 받는 쪽도 같은 문제를 보고 있을 때만. 다 쓴 획이 오면 지움 (그 뒤엔 판서로 그려짐)
let roomLiveCv = null;
export function classLivePaint(m) {
  if (!roomLiveCv) { roomLiveCv = document.createElement('canvas'); roomLiveCv.className = 'cm-roomlive'; }
  const ctx0 = roomLiveCv.getContext('2d');
  if (m.clear) { ctx0.setTransform(1, 0, 0, 1, 0, 0); ctx0.clearRect(0, 0, roomLiveCv.width, roomLiveCv.height); return true; }
  const g = cm.active ? cm.geo : null;
  if (!g || g.board || g.page !== m.i) return false;
  let map, diag;
  if (m.kind === 'pad') { if (!g.pad || g.pad.key !== m.key) return false; map = padMap(g); diag = g.pad.diag || Math.hypot(g.pad.w, g.pad.h); }
  else if (m.kind === 'margin') { if (slideKey(g) !== m.key) return false; map = marginMap(g); diag = Math.hypot(g.Wd, g.Hd) * g.K; }
  else { map = toScreen(g); diag = Math.hypot(g.Wd, g.Hd) * g.K; }
  if (!roomLiveCv.isConnected) stage.appendChild(roomLiveCv);
  const r = stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (roomLiveCv.width !== W || roomLiveCv.height !== H) { roomLiveCv.width = W; roomLiveCv.height = H; }
  const fb = flowOn();
  ctx0.setTransform(1, 0, 0, 1, 0, 0); ctx0.clearRect(0, 0, W, H);
  ctx0.setTransform(dpr, 0, 0, dpr, fb ? fb.mx * dpr : 0, fb ? fb.my * dpr : 0);
  drawStroke(ctx0, { tool: m.tool, color: m.color, w: m.w, pts: m.pts }, map, diag);
  return true;
}
