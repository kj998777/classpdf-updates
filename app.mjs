// 수업 PDF — 앱 제어 (파일, 편집, 실행취소, 자동저장, 인쇄)
import { ls } from './lib/dom.mjs';
import { touchOnly, key } from './lib/keys.mjs';
import './i18n.mjs'; // 영어판: 화면 글자 바꿔 끼우기 (가장 먼저)
import { setDocTitle } from './lego.mjs'; // 맨 먼저: 도구 막대 블록을 자리에 놓음
import './cmlego.mjs'; // 수업 모드 막대도 레고처럼
import { openStudy, refreshBadge as studyBadge } from './study.mjs';
import { S, $, $$, on, emit, toast, busy, loadPdf, LazyDoc, docBytes, renderPage, pageGray, pageImage, pushUndo, undoSnap, pushUndoEntry, annChanged, uid, PDFLib, INK, saveInk, readPrefs, applyInkDefaults, clonePage } from './core.mjs';
import { renderInkControls, openPopover, closePopover, popoverOpen, savePrefs, isInkTool, isFamTool, rememberFam, lastInk, syncInkButtons, inkButtonTool, INK_NAMES, bumpSize, sizeToast, favColors } from './inkui.mjs';
import { clearSelection, hasSelection, copySelection, deleteSelection, hasClipboard } from './ink/selection.mjs';
import { normalizeAnn, rotatePageAnn, emptyPageAnn, moveOrder, reorder, parsePageRange } from './lib/geometry.mjs';
import * as C from './lib/compose.mjs';
import { regionsFromAnchors, scannedAnchors, numberScannedAnchors, photoRegions } from './lib/detect.mjs';
import { PAPERS } from './lib/papers.mjs';
import { setupConnector } from './connector.mjs';
import { setupUpdate, _showUpdate } from './update.mjs';
import { showQuick, hideQuick, buildPages, scrollToPage, zoomBy, zoomFit, zoomFitToggle, viewKey, setSpaceHand, spacePanned, getViewState, applyViewState, pageOnScreen, pasteHere, pasteAt, pagePointAt, viewerTapAt, redrawInkAll, nativeBroken } from './viewer.mjs';
import { loadTapeImgs, onTapeImgs } from './tapeimg.mjs';
import { DOC_IMG_HOOK } from './lib/inkops.mjs';
import { openPhotoPop, sysClipMaybeNewer, dropImages, isImageFile, pasteSystemImage } from './photo.mjs';
import { setGestureRunner, runGesture } from './gestures.mjs';
import { applyProfile } from './profiles.mjs';
import { ndInit, ndGate, ndPath, ndDocOff, ND } from './nativedoc.mjs';
import { setupSidebar, buildThumbs, refreshMarks, targetPages } from './sidebar.mjs';
import { toggleViewMemo } from './viewmemo.mjs';
import { togglePanel as noteRecPanel } from './noterec.mjs';
import { enterClassMode, exitClassMode, classResumed, isClassMode, classKey, classRefresh, classRebuild, classRestore, classTapAt, classGesture, classSetTool, classTool, classBoardUndo } from './classmode.mjs';
import './cmextras.mjs';
import { openPlayer } from './cmteacher.mjs';
import './classink.mjs';
import { laserClear } from './laser.mjs';
import { vanishClear } from './vanish.mjs';
import './promode.mjs';
import './links.mjs'; // PDF 링크 꾹 눌러 열기
import './gnfix.mjs'; // 굿노트 테이프 다시 가져온 뒤 옛 펜 획 정리
import './linkbtn.mjs'; // 내가 만드는 링크 버튼 (누르면 정한 파일·쪽으로)
import { labelTape } from './labeltape.mjs';
import './driveimport.mjs';
import './newnote.mjs';
import './tabs.mjs';
import './starter.mjs';
import './grow.mjs';
import { askClear } from './clearink.mjs';
import { reviewCount, showReview } from './regionfix.mjs';
import { readPaperSpec, insertPaper, pageSize } from './lib/paper.mjs';
import { openAddPage } from './pageadd.mjs';
import { toggleBm, toggleGrid } from './pagegrid.mjs';
import { P, savePrint, fillPrinterSelect, currentPrinter, printSummary, sendToPrinter, showPrinterMedia } from './printing.mjs';
import { setupCollect, openCollect, closeCollect, isCollectOpen } from './collect.mjs';
import { setupSettings, openSettings } from './settings.mjs';
import { annSaveFailed, annSaveOk, noteDirty } from './safety.mjs';
import { setupJump, warmUp, jump } from './jump.mjs';
import { docTexts, grayPage, prewarmScan, nativeGrayOk, eachGray } from './scanread.mjs';
import { setupPresent, openPresentMenu } from './present.mjs';
import { setupWorksheet, openWorksheetDialog, makeWorksheet } from './worksheet.mjs';
import { gate } from './plan.mjs';
import { loadPdfWithPassword } from './core.mjs'; // 플랜 잠금 (지금은 꺼져 있음 — 설정 › 플랜 › 잠금 시험)
import { setupPrintPanel, onPrintDialogOpen, refreshMarks as refreshPrintMarks } from './printpanel.mjs';
import './recside.mjs'; // 쪽 목록 탭 [쪽 | 녹음 | 검색] + 녹음 목록 (11/20)

const native = window.native;
const basename = (p) => String(p).split(/[\\/]/).pop();
const stem = (p) => basename(p).replace(/\.pdf$/i, '');

// ================= 도구 =================
const HINTS = {
  select: '테이프를 누르면 떼기/붙이기 · 문제 상자는 끌어서 이동 · 모서리로 크기 조절',
  pen: '펜 · 숫자 1~3 즐겨찾는 색 · 그리고 멈추면 도형 · 펜 버튼을 한 번 더 누르면 설정',
  hl: '형광펜 · 숫자 1~3 색 · 그리고 멈추면 곧은 줄',
  eraser: '지우개 · 지우개 버튼을 한 번 더 누르면 부분 지우기·크기·형광펜만',
  lasso: '올가미 · 필기를 둘러서 고르면 옮기기·크기·색·복제·복사(⌘C)·삭제 · ⌘V 붙여넣기',
  laser: '레이저 포인터 · 기록되지 않아요',
  vanish: '기화펜 · 쓰고 잠시 뒤 스르르 사라짐 (기록되지 않음) · 시간·굵기는 설정 › 펜',
  tape: '테이프 · 가릴 곳 위로 끌어 붙이기 · 터치하면 떼기/붙이기 · 손 도구로도 터치 · C(수업)·테이프 모두 떼기로 한꺼번에',
  fn: '함수 그리기 · 그래프 개형을 대충 그리고 떼면 고른 함수 꼴로 반듯하게 · 다항은 차수 자동',
  cover: '정답 위에 끌어서 가림막을 만드세요 · 누르면 열림/닫힘',
  region: '문제 하나를 끌어서 감싸세요 · 수업 모드에서 이 순서대로 크게 보여요',
};
// 아이패드에서 키보드를 안 쓸 때: 숫자키·⌘C·C 같은 키 안내를 뺀 말 (11/21 사용감 점검)
const HINTS_TOUCH = {
  pen: '펜 · 그리고 멈추면 도형 · 펜 버튼을 한 번 더 누르면 설정',
  hl: '형광펜 · 그리고 멈추면 곧은 줄',
  lasso: '올가미 · 필기를 둘러서 고르면 옮기기·크기·색·복제·복사·삭제',
  tape: '테이프 · 가릴 곳 위로 끌어 붙이기 · 터치하면 떼기/붙이기 · 손 도구로도 터치 · 테이프 모두 떼기로 한꺼번에',
};

// 상태 줄 도움말: 도구를 바꾼 뒤 4초만 보이고 사라짐 (그 뒤엔 쪽 번호·배율만) — 문서가 없을 땐 아예 안 보임(styles.css)
let hintT = 0;
function showHint(text) {
  const h = $('#st-hint');
  if (!h) return;
  clearTimeout(hintT);
  h.textContent = text;
  h.classList.toggle('off', !text);
  if (text) hintT = setTimeout(() => h.classList.add('off'), 4000);
  // 아래 상태 줄을 없앤 뒤(11/17): 도움말은 잠깐 알림으로 (문서가 열려 있을 때만). 같은 도움말은 두 번까지만 — 도구를 바꿀 때마다 뜨면 귀찮음
  if (text && S.pdf && !document.body.classList.contains('studying')) { // (12/20) 테이프 복습 중엔 안 띄움 — 평가 단추(어려움·알맞음)를 몇 초 덮던 것
    let seen = {};
    seen = ls.get('hintSeen', {}) || {};
    if ((seen[text] || 0) < 2) {
      seen[text] = (seen[text] || 0) + 1;
      try { localStorage.setItem('hintSeen', JSON.stringify(seen)); } catch {}
      toast(text, false, 3000);
    }
  }
}

function setTool(t) {
  if (isClassMode() && classSetTool(t)) return; // 수업 모드 중엔 수업 막대의 도구로 (막대 표시와 실제 도구가 어긋나지 않게)
  closePopover();
  if (t !== 'lasso') clearSelection();
  rememberFam(t);
  S.tool = t;
  document.body.className = document.body.className.replace(/\btool-\S+/g, '').trim() + ' tool-' + t;
  if (t === 'region') document.body.classList.add('show-regions');
  $$('.lego-zone .tool, #toolbar .tool, #study .tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  syncInkButtons($$('.lego-zone .tool[data-ink], #toolbar .tool[data-ink], #study .tool[data-ink]'), t); // 테이프 복습 머리줄의 펜·지우개도 같은 단추
  showHint((touchOnly() && HINTS_TOUCH[t]) || (HINTS[t] ? HINTS[t].replace(/⌘(?=[A-Z])/g, key('⌘')) : ''));
  if (t !== 'laser') laserClear();
  if (t !== 'vanish') vanishClear();
  renderSwatches();
  if (ND()) ndGate();
}

const inkOpt = () => ({ tool: S.tool, onChange: () => {}, pick: (v) => setTool(v) });
function renderSwatches() {
  renderInkControls($('#swatches'), inkOpt());
}
on('inkfav', () => renderSwatches());

function setColor(c) {
  if (S.tool === 'hl') S.hlColor = c; else if (S.tool === 'tape') S.tapeColor = c; else S.penColor = c;
  savePrefs();
  renderSwatches();
}

// 막대 단추를 옮기기 시작하면 (꾹 눌러 뜬) 펜·지우개 설정 창은 닫음
window.addEventListener('lego-dragstart', () => closePopover());
document.addEventListener('click', (e) => {
  // (#lego-tray: 막대에 꺼내 두지 않은 도구를 '더 보기' 판에서 고른 것)
  const tool = e.target.closest && e.target.closest('#toolbar .tool, #toolpill .tool, .lego-xpill .tool, .lego-gpop .tool, #study .tool, #lego-tray .tool');
  if (!tool) return;
  // 펜·형광펜·함수는 단추 하나: 누르면 마지막에 쓴 것
  const t = tool.dataset.ink ? inkButtonTool(S.tool) : tool.dataset.tool;
  if (tool.closest('#lego-tray')) return setTool(t);
  // 같은 도구를 한 번 더 누르면 설정 창 (굿노트처럼)
  if (S.tool === t && (isFamTool(t) || t === 'eraser')) return openPopover(tool, inkOpt());
  setTool(t);
});

// ================= 조작감 =================
// 꾹 누르기: 펜·형광펜·지우개 단추를 잠깐 누르고 있으면 바로 그 설정 창 (고른 뒤 한 번 더 누를 필요 없이)
// 되돌리기·다시 실행 꾹: 손을 뗄 때까지 계속 (점점 빠르게)
const HOLD_MS = 420;
let eatClick = 0;
document.addEventListener('click', (e) => {
  if (!eatClick) return;
  const hit = Date.now() - eatClick < 700 && e.target.closest && e.target.closest('.tool, [data-act="undo"], [data-act="redo"], [data-act="print"]');
  eatClick = 0;
  if (hit) { e.stopImmediatePropagation(); e.preventDefault(); } // 꾹 누른 뒤 손을 떼며 오는 클릭은 버림
}, true);
document.addEventListener('pointerdown', (e) => {
  if (e.button > 0 || document.body.classList.contains('lego-edit') || !e.target.closest) return;
  const tool = e.target.closest('#toolbar .tool, #toolpill .tool, .lego-xpill .tool, .lego-gpop .tool, #study .tool');
  const rep = !tool && e.target.closest('[data-act="undo"], [data-act="redo"]');
  if (!tool && !rep) return;
  const btn = tool || rep;
  const sx = e.clientX, sy = e.clientY;
  let tm = 0, fired = false, cue = 0, alive = true;
  const end = () => {
    alive = false; clearTimeout(tm); clearTimeout(cue); btn.classList.remove('holding');
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
    if (fired) eatClick = Date.now();
  };
  const mv = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 12) end(); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
  cue = setTimeout(() => btn.classList.add('holding'), 140); // 누르고 있다는 표시
  if (tool) {
    const t = tool.dataset.ink ? inkButtonTool(S.tool) : tool.dataset.tool;
    if (!(isFamTool(t) || t === 'eraser')) return end();
    tm = setTimeout(() => { fired = true; btn.classList.remove('holding'); if (S.tool !== t) setTool(t); closePopover(); openPopover(tool, inkOpt()); }, HOLD_MS);
  } else {
    const f = rep.dataset.act === 'undo' ? undo : redo;
    let delay = 360, busyStep = false;
    const step = async () => {
      if (!alive) return;
      fired = true;
      if (!busyStep) { busyStep = true; try { await f(); } finally { busyStep = false; } }
      delay = Math.max(60, delay * 0.82);
      if (alive) tm = setTimeout(step, delay); // 손을 뗐으면 멈춤 (되돌리기가 끝나기 전에 떼도)
    };
    tm = setTimeout(step, HOLD_MS);
  }
}, true);
// 인쇄 단추 꾹 누르기(0.42초)·오른쪽 클릭 → 작은 메뉴: A4 바로 인쇄 / B4 바로 인쇄 / 인쇄 설정…
// (기본 막대에서 A4·B4 단추를 빼고 인쇄 하나로 — 아이패드는 바로 인쇄가 없어 그대로)
function closePrintMenu() {
  const m = document.getElementById('print-hold-menu');
  if (m) m.remove();
  document.removeEventListener('pointerdown', outPrintMenu, true);
}
function outPrintMenu(e) { const m = document.getElementById('print-hold-menu'); if (m && !m.contains(e.target)) closePrintMenu(); }
function openPrintMenu(btn) {
  closePrintMenu();
  const m = document.createElement('div');
  m.className = 'print-hold-menu pop'; m.id = 'print-hold-menu'; m.setAttribute('role', 'menu');
  for (const [k, label, fn] of [['A4', 'A4 바로 인쇄', () => quickPrint('A4')], ['B4', 'B4 바로 인쇄', () => quickPrint('B4')], ['set', '인쇄 설정…', () => openPrintDialog()]]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn sm'; b.textContent = label; b.dataset.pm = k; b.setAttribute('role', 'menuitem');
    if (k !== 'set') b.disabled = !S.pdf;
    b.onclick = (ev) => { ev.stopPropagation(); closePrintMenu(); fn(); };
    m.appendChild(b);
  }
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  const below = r.bottom + 6 + m.offsetHeight < innerHeight - 8;
  m.style.top = (below ? r.bottom + 6 : Math.max(8, r.top - 6 - m.offsetHeight)) + 'px';
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left + r.width / 2 - m.offsetWidth / 2)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outPrintMenu, true), 0);
  window.dispatchEvent(new Event('lego-layout')); // 아이패드: 메뉴가 손가락을 받게
}
const printHoldOk = (e) => native.platform !== 'ios' && !document.body.classList.contains('lego-edit') && e.target.closest && e.target.closest('[data-act="print"]');
document.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  const btn = printHoldOk(e);
  if (!btn) return;
  const sx = e.clientX, sy = e.clientY;
  let tm = 0, cue = 0;
  const end = () => {
    clearTimeout(tm); clearTimeout(cue); btn.classList.remove('holding');
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
  };
  const mv = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 12) end(); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
  cue = setTimeout(() => btn.classList.add('holding'), 140);
  tm = setTimeout(() => { eatClick = Date.now() + 60000; btn.classList.remove('holding'); openPrintMenu(btn); }, HOLD_MS);
}, true);
// 꾹 누른 뒤 손 뗄 때 오는 클릭은 버림 — 뗀 시점부터 0.7초
addEventListener('pointerup', () => { if (eatClick > Date.now()) eatClick = Date.now(); }, true);
document.addEventListener('contextmenu', (e) => {
  const btn = printHoldOk(e);
  if (!btn) return;
  e.preventDefault();
  openPrintMenu(btn);
});
// 낙서로 지우기 알림 · 지우개 다 쓰면 펜으로
on('scribbled', (n) => toast(`낙서로 ${n}개 지웠어요 — 되돌리기로 다시 살려요`, false, 1800));
on('eraseEnd', (pushed) => { if (INK.eraserBack && pushed && S.tool === 'eraser') setTool(INK.lastPen || 'pen'); });

function loadPrefs() { readPrefs(); }

// ================= 도구 막대 맞추기 =================
// 창이 좁으면(아이패드 Sidecar 전체 화면 1194px 등) 오른쪽 끝 단추(인쇄·수업 모드, 수업 모드 막대의 끝내기)가 잘렸음 →
// 넘칠 때만 단계적으로 줄임. 위 막대: 간격 → 찾기 칸 → 색·굵기 → 찾기 칸을 아이콘만(누르면 펼침) → A4/B4 바로 인쇄 → 수업 모드 글자 → 두 줄
// 수업 모드 막대: 단추 조금 작게 → 번호 칸·간격 → 두 줄
function barFitter(bar, levels, after, need = () => false) {
  let busy = false, raf = 0, lastW = -1, textOnly = false;
  const fit = () => {
    if (busy || !bar.offsetParent) return;
    // 문제 번호 같은 글자만 바뀌었고 막대 너비도 그대로면: 넘치지 않으면 그대로 둠 (문제를 넘길 때마다 막대를 다시 재면 프레임이 떨어짐)
    const quick = textOnly && bar.clientWidth === lastW;
    textOnly = false;
    if (quick && bar.scrollWidth <= bar.clientWidth + 1 && !need()) return;
    lastW = bar.clientWidth;
    busy = true;
    const before = levels.filter((c) => bar.classList.contains(c)).join(' ');
    bar.classList.remove(...levels);
    bar.classList.add('tzm'); // 재는 동안 움직임(찾기 칸 너비 변화 등) 끄기 — 움직이는 중간 너비로 재면 덜 줄임
    for (const c of levels) { if (bar.scrollWidth <= bar.clientWidth + 1 && !need(c)) break; bar.classList.add(c); }
    void bar.offsetWidth;
    bar.classList.remove('tzm');
    if (after) after(levels.filter((c) => bar.classList.contains(c)).join(' ') !== before);
    busy = false;
  };
  const later = (soft) => { if (soft !== true) textOnly = false; else if (!raf) textOnly = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { raf = 0; fit(); }); };
  new ResizeObserver(() => later()).observe(document.body);
  new MutationObserver((ms) => {
    const rel = ms.filter((m) => m.target !== bar);
    if (!rel.length) return;
    // 글자만 바뀜(문제 번호 등) → 가볍게
    later(rel.every((m) => m.type === 'characterData' || (m.type === 'childList' && m.target.nodeType === 1 && m.target.childElementCount === 0 && [...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType === 3))));
  }).observe(bar, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  // 아이패드 키보드 지킴이가 일부러 푼 것(focusout)이면 다시 재지 않음 — 막대가 출렁이지 않게 (K4)
  bar.addEventListener('focusout', () => { if (window.__kbReblur) { window.__kbReblur = false; return; } later(); });
  later();
  return later;
}
{
  const tb = $('#toolbar');
  // tz0 = 글자 단추를 아이콘만으로: 막대가 넘칠 때, 또는 탭이 넘치는데 탭 줄이 좁을 때(탭에 자리를 더 줌)
  const tabsCramped = () => { const t = tb.querySelector(':scope > .doc-tabs'); return !!(t && t.offsetParent && !t.classList.contains('lego-off') && t.scrollWidth > t.clientWidth + 1 && t.clientWidth < 360); };
  barFitter(tb, ['tz1', 'tz0', 'tz2', 'tz5', 'tz6', 'tz3', 'tz4', 'tz7'], (changed) => {
    document.documentElement.style.setProperty('--tbh', tb.offsetHeight + 'px');
    if (changed) window.dispatchEvent(new Event('resize'));
  }, (c) => (c === undefined || c === 'tz1' || c === 'tz0') && tabsCramped());
  const cmBar = $('#cm-bar');
  const refitCm = barFitter(cmBar, ['cz1', 'cz2', 'cz3']);
  // 수업 모드를 켜면(막대가 보이게 되면) 다시 맞춤
  new MutationObserver(refitCm).observe($('#classmode'), { attributes: true, attributeFilter: ['hidden', 'class'] });
}

// ================= 문서 열기 / 다시 읽기 =================
function updateTitle() {
  native.setTitle(S.name ? `${S.name}${S.dirty ? ' (편집됨·저장 안 함)' : ''} — 잉크오버` : '잉크오버');
  native.setDirty(S.dirty);
  noteDirty(!!(S.pdf && S.dirty), S.path); // 오래 저장 안 하면 알림 (D3)
  document.body.classList.toggle('doc-dirty', !!S.dirty); // 판서는 늘 자동 저장 → '저장' 단추는 쪽 편집(돌리기·지우기·넣기)이 저장 안 됐을 때만 (굿노트처럼)
  $('#st-page').textContent = S.pdf ? `${S.current + 1} / ${S.sizes.length}쪽${S.dirty ? ' · 쪽 편집 저장 안 됨' : ''}` : '-';
  setDocTitle(S.pdf ? (S.name || '').replace(/\.pdf$/i, '') : '', S.pdf ? `${S.current + 1} / ${S.sizes.length}쪽${S.dirty ? ' · 편집됨' : ''}` : '');
}
on('current', updateTitle);

/**
 * 문서 올리기. info 가 있으면(기기 엔진이 읽은 쪽 크기 — 아이패드 CoreGraphics·맥 PDFKit) pdf.js 는 뒤로 미루고 바로 화면을 만듦 (core.mjs LazyDoc).
 * 없으면(윈도우·메모리의 편집본) 예전처럼 pdf.js 로 읽음
 */
async function loadDoc(bytes, ann, { keepView = false, isStale = null, commit = null, info = null } = {}) {
  const old = S.pdf;
  let pdf, sizes;
  if (info && info.ok && info.sizes && info.sizes.length) {
    pdf = new LazyDoc(info, () => loadPdf(bytes));
    // pdf.js 가 읽어 보니 쪽수가 다르면(기기 엔진이 잘못 읽음) pdf.js 기준으로 다시 올림 (B16)
    pdf.onMismatch = () => setTimeout(() => {
      if (S.pdf !== pdf) return;
      toast('쪽 수가 달라 다시 읽었어요', true, 3500);
      loadDoc(S.bytes, S.ann, { keepView: true }).catch((e) => { console.error(e); toast('다시 읽기 실패: ' + (e.message || e), true, 5000); });
    }, 0);
    sizes = info.sizes.map((s) => ({ w: s.w, h: s.h }));
    if (commit && window.__openT) { window.__openT.pdfjs = 0; window.__openT.native = performance.now() - window.__openT.t0; }
  } else {
    pdf = await loadPdf(bytes);
    if (isStale && isStale()) { pdf.loadingTask.destroy().catch(() => {}); return false; }
    if (window.__openT) window.__openT.pdfjs = performance.now() - window.__openT.t0;
    // 쪽 크기를 한꺼번에 (큰 문서도 빨리 열림)
    const pagesP = [];
    for (let i = 1; i <= pdf.numPages; i++) pagesP.push(pdf.getPage(i).then((p) => p.getViewport({ scale: 1 })));
    try { sizes = (await (pdf.__failed ? Promise.race([Promise.all(pagesP), pdf.__failed]) : Promise.all(pagesP))).map((vp) => ({ w: vp.width, h: vp.height })); }
    catch (e) { pdf.loadingTask.destroy().catch(() => {}); throw e; }
  }
  if (isStale && isStale()) { pdf.loadingTask.destroy().catch(() => {}); return false; }
  if (commit) commit(); // 여기서부터 새 문서 (그 전엔 S.path·판서가 이전 문서 그대로 → 판서가 엉뚱한 파일에 저장되지 않게)
  if (window.__openT) window.__openT.sizes = performance.now() - window.__openT.t0;
  S.docVersion++;
  S.pdf = pdf;
  S.bytes = bytes;
  S.sizes = sizes;
  S.ann = normalizeAnn(ann, sizes.length);
  S.paperSpec = null;
  S.docKeywords = info && info.ok ? info.keywords || '' : null; // 쪽 편집 때 pdf.js 없이 다시 올리려고 (모르면 null)
  pdf.getMetadata().then((m) => { if (S.pdf === pdf) { const kw = (m && m.info && m.info.Keywords) || ''; S.docKeywords = kw; S.paperSpec = readPaperSpec(kw); } }).catch(() => {});
  S.current = Math.min(S.current, sizes.length - 1);
  S.selected = new Set([...S.selected].filter((i) => i < sizes.length));
  emit('docloaded');
  document.body.classList.remove('no-doc');
  const top = $('#viewer').scrollTop;
  buildPages({ keep: keepView });
  buildThumbs();
  if (keepView) $('#viewer').scrollTop = top;
  else scrollToPage(S.current);
  if (old) old.loadingTask.destroy().catch(() => {});
  updateTitle();
  classRebuild();
}

/** 같은 책의 다른 파일(원본·OCR본 등)에 쓴 필기를 이 파일로 가져올지 물어봄 */
async function offerTwinAnn(p) {
  try { if (localStorage.getItem('annTwinNo:' + p)) return; } catch {}
  const r = await native.annTwin(p, S.sizes.length).catch(() => null);
  if (!r || S.path !== p || S.ann.some((a) => a.strokes.length || a.covers.length || a.regions.length)) return;
  const c = await native.confirm({
    message: `"${r.name}"에 쓴 필기(${r.pages}쪽)를 이 파일로 가져올까요?`,
    detail: '쪽수가 같은 같은 책이라 필기가 같은 자리에 들어가요. 원래 파일의 필기는 그대로 남아요. 채점기 등의 교재 링크도 이 파일로 열리게 바꿔요.',
    buttons: ['가져오기', '아니요'],
  });
  if (c !== 0) { try { localStorage.setItem('annTwinNo:' + p, '1'); } catch {} return; }
  if (S.path !== p) return;
  const data = await native.annCopy(r.path, p);
  if (!data || S.path !== p) return;
  S.ann = normalizeAnn(data.pages, S.sizes.length);
  S.undo = []; S.redo = [];
  buildPages();
  buildThumbs();
  classRebuild();
  if (data.lastPage) scrollToPage(Math.min(data.lastPage, S.sizes.length - 1));
  toast(`필기 ${r.pages}쪽을 가져왔어요`, false, 3000);
}

async function confirmDiscard() {
  if (!S.dirty) return true;
  const r = await native.confirm({
    message: '쪽 편집 내용을 저장하지 않았어요.',
    detail: '저장하지 않고 계속하면 쪽 편집(삭제·회전·순서 등)이 사라져요.',
    buttons: ['저장', '저장 안 함', '취소'],
  });
  if (r === 2) return false;
  if (r === 0) return await savePdf();
  return true;
}

// 탭을 바꿨다 돌아오면: 보던 배율·쪽·쪽 안 위치와 되돌리기 기록을 그대로 (메모리에만, 최근 문서 몇 개)
const VIEW_MEM_MAX = 8;
const viewMem = new Map(); // 경로 → { view, undo, redo, bytes, len, ann }
function rememberDoc() {
  if (!S.path || !S.pdf) return;
  const view = getViewState();
  if (!view) return;
  const len0 = S.bytes ? S.bytes.byteLength ?? S.bytes.length : -1;
  // 큰 문서(조각 읽기)는 쪽 단위 기록만 되살릴 수 있음 — 통째 기록이 섞였으면 기억 안 함 (못 쓰는 600MB 사본을 쥐고 있던 것, 11/25 검토)
  const structural = [...S.undo, ...S.redo].some((e) => !e.pages);
  const keep = !S.dirty && (S.undo.length || S.redo.length) && !(len0 >= 8e6 && structural); // 쪽 편집을 저장 안 하고 떠나면 기록은 버림 (파일과 안 맞음)
  viewMem.delete(S.path);
  viewMem.set(S.path, { view, undo: keep ? S.undo : null, redo: keep ? S.redo : null, bytes: keep ? S.bytes : null, len: S.bytes ? S.bytes.byteLength ?? S.bytes.length : -1, ann: keep ? savedText() : null }); // ann 은 되돌리기 기록이 있을 때만 비교함
  while (viewMem.size > VIEW_MEM_MAX) viewMem.delete(viewMem.keys().next().value);
}
const bytesEq = (a, b) => {
  if (a === b) return true;
  if (!a || !b || a.lazy || b.lazy || a.byteLength !== b.byteLength) return false;
  const x = a instanceof Uint8Array ? a : new Uint8Array(a.buffer || a), y = b instanceof Uint8Array ? b : new Uint8Array(b.buffer || b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
};
/** 다시 연 문서에 기억해 둔 되돌리기 기록을 붙여도 되나: 판서 파일이 그대로이고, 파일 바이트가 같을 때만 (큰 파일은 쪽 단위 기록만) */
function restoreUndo(m) {
  if (!m.undo || m.ann !== savedText()) return false;
  const len = S.bytes ? S.bytes.byteLength ?? S.bytes.length : -1;
  if (len !== m.len) return false;
  const all = [...m.undo, ...m.redo];
  if (S.bytes && S.bytes.lazy) { if (all.some((e) => !e.pages)) return false; }
  else if (!bytesEq(m.bytes, S.bytes)) return false;
  // 예전 바이트를 가리키던 기록은 새로 읽은 바이트로 (안 그러면 되돌릴 때 문서를 통째로 다시 읽음)
  for (const e of all) if (e.bytes === m.bytes) e.bytes = S.bytes;
  S.undo = m.undo; S.redo = m.redo;
  return true;
}

let openGen = 0;

// 여는 시간 단계별 기록 (main.log 'r open' 줄 · 연결 도구 상태의 lastOpen) — 맥에서 큰 스캔 교재가 늦게 열리는 곳 찾기 (11/21)
// t0Wall: 이 창이 열기를 받은 시각 → main.log 'open req' 줄과 비교하면 창이 받기 전 시간도 보임
let lastOpenT = null;
function logOpen(T, p, bytes, saved) {
  const r = (v) => Math.round(v || 0);
  const pages = saved && saved.pages ? saved.pages.length : 0;
  const strokes = saved && saved.pages ? saved.pages.reduce((a, q) => a + ((q && q.strokes && q.strokes.length) || 0), 0) : 0;
  const o = { file: basename(p), cloudMB: T.cloud || 0, mb: Math.round((bytes && (bytes.byteLength || bytes.length) || 0) / 1e6), lazy: !!(bytes && bytes.lazy), ann: r(T.ann), read: r(T.read), info: r(T.info), native: T.native != null ? r(T.native) : null, pdfjs: r(T.pdfjs), load: r(T.load), inkPages: pages, strokes, t0Wall: new Date(Date.now() - (performance.now() - T.t0)).toISOString() };
  lastOpenT = o;
  // 첫 쪽 그림이 보일 때까지 (창은 떴는데 쪽이 비어 있는 시간)
  const t1 = performance.now();
  const until = t1 + 15000;
  const tick = () => {
    if (document.querySelector('#pages .page img.pdf, #pages .page canvas.pdf, #pages .page img.pre[src]') || ND()) { o.pic = r(performance.now() - T.t0); return done(); }
    if (performance.now() > until) { o.pic = -1; return done(); }
    setTimeout(tick, 30);
  };
  const done = () => { try { if (native.logLine) native.logLine('open', JSON.stringify(o)); else if (window.__diagLog) window.__diagLog('[열기] ' + JSON.stringify({ ...o, file: undefined })); } catch { /* 기록만 */ } }; // 아이패드: 진단 기록에 (파일 이름은 빼고)
  tick();
}

async function openPath(p) {
  if (!p) return;
  if (S.path && p === S.path && S.pdf) return;
  const tOpen = performance.now();
  openingPath = p; // 여는 동안 이 파일의 다른 기기 판서가 오면 열린 뒤 합치려고
  if (!(await confirmDiscard())) { if (openingPath === p) openingPath = null; return; }
  await flushAnn();
  if (S.path !== p) rememberDoc();
  const gen = ++openGen; // 여는 중에 다른 파일을 열면 먼저 것은 그만 (판서가 엉뚱한 파일에 저장되지 않게)
  const T = (window.__openT = { t0: performance.now() });
  // 미리보기처럼: 파일을 다 읽기 전에 첫 화면부터 (맥 기본 엔진)
  const first = !S.pdf;
  if (first) { document.body.classList.remove('no-doc'); document.body.classList.add('opening'); }
  $('#st-page').textContent = '여는 중…';
  const savedP = native.annLoad(p);
  // 맥: iCloud 에만 있는 파일이면(저장 공간 최적화) 먼저 통째로 받아야 함 → 받는 중이라고 보여 주고, 기기 엔진을 4초에 끊고 pdf.js 로 또 읽지 않게 기다림
  const cloud = native.cloudState ? await Promise.race([native.cloudState(p).catch(() => null), new Promise((r) => setTimeout(() => r(null), 1500))]) : null;
  const cloudWait = !!(cloud && cloud.cloud);
  T.cloud = cloudWait ? Math.round(cloud.size / 1e6) : 0;
  const bytesP = native.openFile ? native.openFile(p) : native.readFile(p); // 아이패드: 큰 파일은 조각만
  // 기기 엔진(아이패드 CoreGraphics·맥 PDFKit)이 쪽수·쪽 크기를 바로 읽음 → pdf.js 를 기다리지 않고 화면부터 (늦으면 pdf.js 로)
  const infoWait = cloudWait ? 300000 : 4000;
  const infoP = native.pdfInfo ? Promise.race([native.pdfInfo(p, infoWait).catch(() => null), new Promise((r) => setTimeout(() => r(null), infoWait))]) : Promise.resolve(null);
  let slow = cloudWait ? 0 : setTimeout(() => { $('#busy-msg').textContent = 'PDF 여는 중…'; $('#busy').hidden = false; }, first ? 2500 : 700);
  let cloudTimer = 0;
  if (cloudWait) {
    const mb = Math.max(1, Math.round(cloud.size / 1e6));
    const show = (c) => {
      const pct = c && c.size && c.have > 0 && c.have < c.size ? Math.round((c.have / c.size) * 100) : null;
      $('#busy-msg').textContent = pct != null ? `iCloud에서 파일 받는 중… ${mb}MB 중 ${pct}%` : `iCloud에서 파일 받는 중… ${mb}MB`;
      $('#busy').hidden = false;
    };
    show(cloud);
    cloudTimer = setInterval(() => { native.cloudState(p).then((c) => { if (gen === openGen && c && c.cloud) show(c); }).catch(() => {}); }, 700);
  }
  try {
    const saved = await savedP;
    T.ann = performance.now() - T.t0;
    showQuick(p, (saved && saved.lastPage) || 0, gen).then(() => { T.quick = performance.now() - T.t0; });
    const bytes = await bytesP;
    T.read = performance.now() - T.t0;
    if (gen !== openGen) return;
    let info = normInfo(await infoP);
    // 열 때 암호가 필요한 PDF: 암호를 물어 암호 없는 파일로 바꿔 둠 (기기 엔진·필기·내보내기가 그대로 되게) → 다시 엶
    if (info && info.ok === false && info.locked && native.unlockPdf) {
      clearTimeout(slow); $('#busy').hidden = true;
      const ok = await askUnlock(p);
      if (gen !== openGen) return;
      if (!ok) { hideQuick(); if (first && !S.pdf) document.body.classList.add('no-doc'); return; }
      openGen++; // 이번 열기는 그만두고 푼 파일로 처음부터 (맥·윈도우는 같은 폴더의 암호 푼 사본, 아이패드는 같은 파일)
      setTimeout(() => openPath(typeof ok === 'string' ? ok : p), 0);
      return;
    }
    T.info = performance.now() - T.t0;
    if (gen !== openGen) return;
    const commit = () => {
      S.path = p;
      ndPath(p);
      // 기기 엔진이 이 파일을 못 열면(손상 등): 아이패드 네이티브 화면·맥 기본 엔진 대신 pdf.js 로 그림 (예전엔 흰 쪽으로 남았음)
      const broken = !!(info && info.ok === false);
      ndDocOff(broken);
      nativeBroken(broken);
      if (broken) setTimeout(() => toast('이 PDF는 기기 엔진이 읽지 못해 느린 방식으로 보여 줘요' + (info.error ? ` (${info.error})` : ''), true, 6000), 400);
      S.name = basename(p);
      S.dirty = false;
      S.savedBytes = bytes; // 연 바이트 = 저장된 상태 (dirty 는 이것과 비교)
      S.undo = [];
      S.redo = [];
      S.current = 0;
      S.selected = new Set();
      S.fitWidth = true;
      S.encrypted = false;
      printCache = null;
      S.nativeV = S.docVersion + 1; // 이번에 여는 문서는 디스크 파일 그대로 → 맥 기본 엔진으로 그려도 됨
      // 설정 창의 'PDF 열 때 기본 도구'가 켜져 있으면 색·굵기·지우개를 그 값으로 (수업 모드 중엔 그대로)
      if (!isClassMode()) { const t = applyInkDefaults(); if (t) setTool(t); }
      S.syncGen = (saved && saved.syncGen) || 0;
      savedAnn = saved && saved.pages ? snapAnn(saved.pages) : { text: '[]' };
      pageJson = []; // 쪽별 직렬화 캐시 비움
      S.syncKey = (saved && saved.syncKey) || null;
    };
    if ((await loadDoc(bytes, saved && saved.pages, { isStale: () => gen !== openGen, commit, info })) === false) return;
    T.load = performance.now() - T.t0;
    logOpen(T, p, bytes, saved);
    if (cloudWait && native.platform !== 'ios') setTimeout(() => toast(`이 파일은 iCloud에만 있어서 먼저 받느라 늦었어요 (${T.cloud}MB). Finder에서 그 폴더를 오른쪽 클릭해 '다운로드 유지'를 켜 두면 바로 열려요`, false, 9000), 600);
    openingPath = null;
    if (pendingRemote && pendingRemote.p === p) { const r = pendingRemote; pendingRemote = null; applyRemote(r.p, r.pages, r.gen); } // 여는 동안 온 다른 기기 판서
    // 맥: pdf.js 는 잠시 뒤 뒤에서 미리 읽어 둠 (찾기·문제 찾기가 바로 되게). 아이패드는 필요할 때만 (큰 스캔 책 메모리)
    if (S.pdf && S.pdf.lazyDoc && native.platform !== 'ios') { const d = S.pdf; setTimeout(() => { if (S.pdf === d) d.ready().catch(() => {}); }, 2500); }
    // (12/07 속도) 맥: 스캔본이면 4초 뒤 조용히 문제 번호를 미리 읽어 둠 (그 사이 다른 문서를 열면 안 함)
    if (native.platform === 'darwin') { const d = S.pdf, dv = S.docVersion; setTimeout(() => { if (S.pdf === d && S.docVersion === dv) prewarmScan().catch(() => {}); }, 4000); }
    if (saved && saved.pageCount && saved.pageCount !== S.sizes.length)
      toast('저장된 필기와 쪽 수가 달라 일부 필기가 맞지 않을 수 있어요', true, 5000);
    // 보던 자리: 이번 실행에서 본 적 있으면 그대로(배율·쪽 안 위치·되돌리기), 아니면 판서 파일에 적어 둔 자리
    const mem = viewMem.get(p);
    if (mem) { viewMem.delete(p); restoreUndo(mem); applyViewState(mem.view); }
    else if (saved && saved.view && typeof saved.view === 'object') applyViewState({ ...saved.view, page: Math.min(saved.lastPage || 0, S.sizes.length - 1) });
    else if (saved && saved.lastPage) scrollToPage(Math.min(saved.lastPage, S.sizes.length - 1));
    viewSavedPage = S.current; clearTimeout(pageSaveTimer); // 열자마자 저장하지 않게
    if (native.annTwin && !S.ann.some((a) => a.strokes.length || a.covers.length || a.regions.length)) offerTwinAnn(p);
    syncRegions(); // 문제를 찾아 둔 파일은 다시 열어도·탭을 바꿔도 주황 상자가 그대로 보임
    native.recentAdd(p);
    native.setDocPath(p);
    native.collectSeen(p);
    // 보안(암호) PDF인지: pdf.js 가 이미 알고 있음 (pdf-lib 로 통째로 읽지 않음 → 빠름)
    S.pdf.getMetadata().then((m) => { if (m && m.info && m.info.EncryptFilterName) S.encrypted = true; }).catch(() => {});
    setTimeout(warmUp, 300);
  } catch (err) {
    console.error(err);
    hideQuick();
    // 암호가 필요한 PDF(기기 엔진이 먼저 알려 주지 못한 경우 — 윈도우 등): 암호를 물어 푼 사본을 엶
    if (err && err.name === 'PasswordException' && gen === openGen && native.platform !== 'ios') {
      clearTimeout(slow); $('#busy').hidden = true;
      const ok = await askUnlock(p);
      if (ok && gen === openGen) { openGen++; setTimeout(() => openPath(typeof ok === 'string' ? ok : p), 0); return; }
      if (first && !S.pdf) document.body.classList.add('no-doc');
      return;
    }
    if (first && !S.pdf) document.body.classList.add('no-doc');
    // 아이패드: 잉쿠 알림 창으로 (12/07 밤) — 맥·윈도우는 그대로 아래 알림 줄
    if (window.__iosLib && window.__iosLib.inkuDialog) window.__iosLib.inkuDialog({ pose: 'oops', title: '앗, 파일을 열지 못했어요', detail: 'PDF가 손상됐거나 암호가 걸려 있을 수 있어요.\n' + (err.message || err), buttons: ['확인'] });
    else toast('PDF를 열 수 없어요: ' + (err.message || err), true, 5000);
  } finally {
    if (openingPath === p) openingPath = null;
    clearTimeout(slow);
    clearInterval(cloudTimer);
    // 뒤에 연 파일이 있으면 화면 정리는 그쪽이 함 (먼저 연 것이 늦게 끝나며 '여는 중' 표시를 꺼 버리지 않게 — B13)
    if (gen === openGen) {
      (typeof window !== 'undefined' && window.__say ? window.__say : () => {})(`[open] ${String(p).split('/').pop()} · ${S.pdf ? S.pdf.numPages + '쪽' : '실패'} · ${Math.round(performance.now() - tOpen)}ms`);
      $('#busy').hidden = true;
      document.body.classList.remove('opening');
      updateTitle();
    } else if (S.path !== p && window.__tabs && window.__tabs.add) window.__tabs.add([p]); // 여는 중에 다른 파일이 와서 그만둔 파일도 탭에는 남김 (지난 세션 다시 열기 등에서 사라지던 것)
  }
}

/** 암호 걸린 PDF: 암호를 물어 풀기 (틀리면 다시). 풀었으면 true, 취소면 false */
/** 암호 풀기: 기기 것(아이패드 PDFKit·맥 기본 엔진)이 있으면 그것으로, 없으면(윈도우) pdf.js 로 쪽마다 그림을 담은 사본 */
async function unlockAny(p, pw) {
  let r = native.unlockPdf ? await native.unlockPdf(p, pw).catch((e) => ({ ok: false, error: String(e && e.message || e) })) : { ok: false, web: true };
  if (r && r.web) r = await unlockWeb(p, pw).catch((e) => ({ ok: false, error: String(e && e.message || e) }));
  return r;
}
async function unlockWeb(p, pw) {
  const bytes = await native.readFile(p);
  let pdf;
  try { pdf = await loadPdfWithPassword(bytes, pw); } catch (e) { if (e && e.name === 'PasswordException') return { ok: false, wrong: true }; throw e; }
  const L = PDFLib, out = await L.PDFDocument.create();
  const msg = document.querySelector('.pw-msg');
  for (let i = 1; i <= pdf.numPages; i++) {
    if (msg) msg.textContent = `암호 푸는 중… ${i} / ${pdf.numPages}쪽`;
    const page = await pdf.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const k = Math.min(3, 2400 / Math.max(vp1.width, vp1.height)); // 긴 변 2400px 쯤 (글자가 읽힐 만큼)
    const c = document.createElement('canvas');
    const vp = page.getViewport({ scale: k });
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvas: c, canvasContext: c.getContext('2d', { alpha: false }), viewport: vp, background: '#ffffff' }).promise;
    const jpg = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9)).then((b) => b.arrayBuffer());
    const img = await out.embedJpg(jpg);
    out.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    page.cleanup();
  }
  try { await (pdf.loadingTask ? pdf.loadingTask.destroy() : pdf.cleanup()); } catch {}
  const dest = await native.unlockName(p);
  await native.writeFile(dest, await out.save());
  return { ok: true, path: dest, how: 'image' };
}
function askUnlock(p) {
  return new Promise((resolve) => {
    const bg = document.createElement('div');
    bg.className = 'pw-bg ios-modal'; // ios-modal: 아이패드 네이티브 문서 화면이 이 창 위 손가락을 웹에 넘김
    bg.innerHTML = `<div class="dlg pw-dlg" role="dialog" aria-modal="true"><div class="dlg-h"><b>암호가 걸린 PDF예요</b></div>
      <div class="dlg-b"><p class="pw-name"></p><input class="field pw-inp" type="password" placeholder="PDF 암호" autocomplete="off" autocapitalize="off" enterkeyhint="done">
      <p class="pw-msg"></p></div>
      <div class="dlg-f"><button class="btn lg" data-a="no">취소</button><button class="btn lg filled pri" data-a="ok">열기</button></div></div>`;
    bg.querySelector('.pw-name').textContent = basename(p); bg.querySelector('.pw-name').dataset.noi18n = '';
    const MSG0 = native.platform === 'ios' ? '암호를 넣으면 암호를 푼 파일로 바꿔 보관해요. 다음부터는 묻지 않아요.' : '암호를 넣으면 같은 폴더에 암호를 푼 사본을 만들어 열어요. 원본은 그대로 둬요.';
    bg.querySelector('.pw-msg').textContent = MSG0;
    const inp = bg.querySelector('.pw-inp'), msg = bg.querySelector('.pw-msg'), okB = bg.querySelector('[data-a=ok]');
    document.body.appendChild(bg);
    let busyNow = false;
    const done = (v) => { bg.remove(); resolve(v); };
    const go = async () => {
      if (busyNow) return;
      if (!inp.value) { inp.focus(); return; }
      busyNow = true; okB.disabled = true; msg.classList.remove('err'); msg.textContent = '암호 푸는 중…';
      const r = await unlockAny(p, inp.value);
      busyNow = false; okB.disabled = false;
      if (r && r.ok) { done(r.path || true); return; }
      msg.classList.add('err');
      msg.textContent = r && r.wrong ? '암호가 맞지 않아요. 다시 넣어 주세요.' : '암호를 풀지 못했어요' + (r && r.error ? `: ${r.error}` : '');
      inp.select();
    };
    bg.querySelector('[data-a=no]').onclick = () => done(false);
    okB.onclick = go;
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); if (e.key === 'Escape') done(false); };
    try { inp.focus({ preventScroll: true }); } catch {}
  });
}

/**
 * 문서 닫기 (마지막 탭을 닫을 때 등 — tabs.mjs 가 부름): 판서 저장 → 쪽 편집이 저장 안 됐으면 묻기 → 비우고 첫 화면(최근 파일).
 * 닫았으면 true, 취소했으면 false
 */
async function closeDoc() {
  if (!S.pdf) return true;
  if (isClassMode()) document.dispatchEvent(new Event('classmode-exit'));
  await flushAnn();
  if (!(await confirmDiscard())) return false;
  if (!S.pdf) return true;
  rememberDoc(); // 다시 열면 보던 자리·되돌리기 그대로
  openGen++; // 여는 중이던 것은 그만
  clearTimeout(saveTimer); clearTimeout(pageSaveTimer);
  clearSelection(); closePopover();
  const old = S.pdf;
  Object.assign(S, { pdf: null, path: null, name: '', bytes: null, savedBytes: null, sizes: [], ann: [], undo: [], redo: [], selected: new Set(), current: 0, dirty: false, encrypted: false, paperSpec: null, docKeywords: null, syncKey: null, syncGen: 0 });
  S.docVersion++;
  printCache = null;
  savedAnn = { text: '[]' }; pageJson = [];
  ndPath(null);
  ndDocOff(true); // 아이패드: 네이티브 문서 화면 숨김 (다음에 열 때 다시 켬)
  nativeBroken(false);
  hideQuick();
  buildPages();
  buildThumbs();
  if (old && old.loadingTask) old.loadingTask.destroy().catch(() => {});
  document.body.classList.add('no-doc');
  updateTitle();
  showRecent();
  native.setDocPath(null);
  emit('docclosed');
  return true;
}

// 다른 PDF 열기: 이 창이 비었으면 여기서, 아니면 새 창 (미리보기처럼 파일마다 창). 여러 개 고를 수 있음
async function openDialog() { await native.openDialogMulti(); }
/** 경로들 열기 (창은 메인 프로세스가 정함) */
function openPaths(paths) { if (paths && paths.length) native.openPaths(paths); }

async function showRecent() {
  const list = (await native.recentGet().catch(() => null)) || [];
  const box = $('#recent');
  box.innerHTML = list.length ? '<h3>최근 파일</h3>' : '';
  for (const r of list) {
    const b = document.createElement('button');
    b.className = 'recent-item row';
    b.innerHTML = `<span></span><small></small>`;
    b.firstChild.textContent = r.name; if (b.firstChild.dataset) b.firstChild.dataset.noi18n = '';
    // 전체 경로는 툴팁으로만 — 줄에는 들어 있는 폴더 이름
    const parts = String(r.path || '').split(/[\\/]+/).filter(Boolean);
    b.lastChild.textContent = parts.length > 1 ? parts[parts.length - 2] : '';
    b.title = r.path || '';
    b.onclick = () => openPaths([r.path]);
    box.appendChild(b);
  }
}

// ================= 판서 자동 저장 =================
let saveTimer = 0;
// 수업 모드에서 쪽을 넘기면: 판서가 안 바뀌어도 '마지막으로 본 쪽'을 잠시 뒤 저장 (갑자기 꺼져도 그 쪽부터 열리게)
let pageSaveTimer = 0;
// 펜이 닿아 있는 동안엔 저장(문서 전체를 글자로 바꾸는 일)을 미룸 → 쓰는 도중 멈칫하지 않게
let penDown = 0;
addEventListener('pointerdown', () => { penDown++; }, { capture: true, passive: true });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { penDown = Math.max(0, penDown - 1); }, { capture: true, passive: true });
// (12/20) 펜 타블렛: 펜 옆 단추를 누른 채(또는 펜 뒤 지우개 끝으로) 쓰면 그 획만 지우개, 떼면 쓰던 펜으로.
// 드라이버에서 옆 단추를 '지우개'로 두면 지우개 끝 신호(button 5 · buttons 32)로, 기본값(오른쪽 클릭)이면 button 2 · buttons 2 로 옴 — 둘 다 받음 (뒤쪽은 펜 설정에서 끌 수 있음)
let penErasePrev = null, penBarrelT = 0, penBtnLogged = 0;
const penEraseSignal = (e) => {
  if (e.pointerType !== 'pen') return false;
  if ((e.buttons & 32) || e.button === 5) return true;
  return INK.barrelErase !== false && (!!(e.buttons & 2) || e.button === 2);
};
addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'pen' && (e.button !== 0 || (e.buttons & ~1)) && penBtnLogged < 5) { penBtnLogged++; console.log(`[펜 단추] button ${e.button} · buttons ${e.buttons}`); }
  if (!penEraseSignal(e)) return;
  penBarrelT = Date.now();
  if (penErasePrev) return;
  const cur = isClassMode() ? classTool() : S.tool;
  if (!isInkTool(cur)) return; // 지우개·올가미·손 도구일 땐 그대로
  penErasePrev = { tool: cur, id: e.pointerId };
  setTool('eraser');
}, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => {
  if (!penErasePrev || e.pointerId !== penErasePrev.id) return;
  const back = penErasePrev.tool; penErasePrev = null;
  setTimeout(() => setTool(back), 0); // 지우개가 이번 뗌을 다 처리한 뒤에
}, true);
// 옆 단추가 오른쪽 클릭으로 오면 쪽 메뉴가 같이 뜸 → 방금 옆 단추로 지웠으면 안 띄움
addEventListener('contextmenu', (e) => { if (INK.barrelErase !== false && Date.now() - penBarrelT < 1200) { e.preventDefault(); e.stopPropagation(); } }, true);
function idleFlush() {
  if (penDown) { clearTimeout(saveTimer); saveTimer = setTimeout(idleFlush, 700); return; }
  if (window.requestIdleCallback) requestIdleCallback(() => flushAnn(), { timeout: 1500 }); else flushAnn();
}
on('lastpage', () => {
  clearTimeout(pageSaveTimer);
  // 판서가 큰 문서(2MB 넘음)는 쪽만 넘겨도 판서 파일 전체(수~십수 MB)를 다시 썼음 → 30초로 (앱을 내리거나 문서를 닫을 때는 바로 저장됨 · 11/25 성능)
  pageSaveTimer = setTimeout(idleFlush, savedLen() > 2e6 ? 30000 : 4000);
});
// 일반 보기에서도 쪽이 바뀌면 4초 뒤 '마지막으로 본 쪽'·보던 자리 저장 (같은 길)
let viewSavedPage = -1;
on('current', () => { if (!S.pdf || openingPath || isClassMode() || S.current === viewSavedPage) return; viewSavedPage = S.current; emit('lastpage'); });
// 다른 기기(동기화)에서 바뀐 판서가 합쳐져 오면: 화면의 판서를 바꾸고 다시 그림
// 마지막으로 저장한 판서 (다른 기기 것을 받을 때, 그 뒤 화면에서 새로 쓴 것은 살리려고)
// 11/25 성능: 예전엔 열 때마다 판서 전체를 글자로 바꿔(13MB 70ms, 첫 쪽 그리기 전) 문서 내내 들고 있었음 →
// 열 때는 쪽 배열을 떠 두고(2ms) 글자는 필요할 때만(다른 기기 판서가 올 때·다시 열 때 비교), 저장한 뒤엔 쪽별 글자 조각(직렬화 캐시와 같은 것)만
// savedAnn: { text } | { snap, len } | { parts, len } — 어느 것이든 savedText() 는 예전에 들고 있던 글자와 같음
let savedAnn = { text: '[]' };
function savedText() {
  const a = savedAnn;
  return a.text != null ? a.text : a.parts ? '[' + a.parts.join(',') + ']' : JSON.stringify(a.snap);
}
/** savedText().length — 글자를 만들지 않고 (떠 둔 것은 쉬는 동안 쪽마다 재 둠) */
function savedLen() {
  const a = savedAnn;
  if (a.text != null) return a.text.length;
  if (a.len == null) { let n = 2 + Math.max(0, a.snap.length - 1); for (const pg of a.snap) n += (JSON.stringify(pg) ?? 'null').length; a.len = n; }
  return a.len;
}
// 열 때 받은 판서 떠 두기: 객체·배열은 새로 만들고 획의 점([x,y,압력])만 같이 씀 — 확정한 획의 점은 그 자리에서 안 바뀜 (clonePage·되돌리기와 같은 전제, 사진 획은 점도 복사)
// → 그 뒤 화면에서 획을 더하고 지우고 테이프를 떼도 JSON.stringify(snap) 은 연 순간의 글자 그대로
function snapJson(v) {
  if (Array.isArray(v)) { const o = new Array(v.length); for (let i = 0; i < v.length; i++) { const x = v[i]; o[i] = x !== null && typeof x === 'object' ? snapJson(x) : x; } return o; }
  const o = {};
  for (const k in v) {
    const x = v[k];
    const y = x === null || typeof x !== 'object' ? x : k === 'pts' && Array.isArray(x) && v.tool !== 'img' ? x.slice() : snapJson(x);
    if (k === '__proto__') Object.defineProperty(o, k, { value: y, enumerable: true, writable: true, configurable: true }); else o[k] = y;
  }
  return o;
}
function snapAnn(pages) {
  if (!Array.isArray(pages)) return { text: JSON.stringify(pages) }; // 이상한 모양은 예전처럼
  const a = { snap: snapJson(pages), len: null }, pg = a.snap;
  // 쪽 넘길 때 쓰는 길이(savedLen)는 쉬는 동안 몇 쪽씩 재 둠 — 첫 쪽 넘김에 70ms 를 기다리지 않게
  let i = 0, n = 2 + Math.max(0, pg.length - 1);
  const later = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(() => f(null), 300));
  const step = (dl) => {
    if (savedAnn !== a || a.len != null) return;
    const t0 = performance.now();
    while (i < pg.length && (dl ? dl.timeRemaining() > 1 : performance.now() - t0 < 8)) n += (JSON.stringify(pg[i++]) ?? 'null').length;
    if (i >= pg.length) a.len = n; else later(step);
  };
  setTimeout(() => later(step), 1500); // 여는 일(쪽 그림·판서)이 먼저
  return a;
}
let openingPath = null, pendingRemote = null; // 여는 중에 온 다른 기기 판서는 열린 뒤에 합침 (예전엔 버려졌음)
const onRemote = (p, pages, gen) => {
  if (!S.pdf || p !== S.path) { if (p && p === openingPath) pendingRemote = { p, pages, gen }; return; }
  applyRemote(p, pages, gen);
};
if (native.onAnnRemote) native.onAnnRemote(onRemote);
if (native.test) window.__testRemote = onRemote; // 자동 시험: 다른 기기 판서가 온 것처럼
function applyRemote(p, pages, gen) {
  if (!S.pdf || p !== S.path || S.dirty) return;
  const regs = S.ann.map((a) => a.regions.length).join(',');
  let next = pages;
  const SM = window.SyncMerge;
  if (SM) { try { next = SM.mergePages(S.ann, pages, SM.baseOf(JSON.parse(savedText()))).pages; } catch (err) { console.error(err); } }
  savedAnn = { text: JSON.stringify(pages) }; // 디스크에 있는 것 = 앱이 합친 것
  const before = S.ann.map((a) => (a && a.strokes ? a.strokes.length : 0));
  S.ann = normalizeAnn(next, S.sizes.length);
  S.syncGen = gen || 0;
  // (12/03 필기 사라짐 진단) 다른 기기 판서를 합친 뒤 획이 줄어든 쪽 — 다른 기기에서 지운 게 아니면 합치기가 이 기기 획을 버린 것
  try {
    window.__lastInkAct = `다른 기기 판서 합침 ${new Date().toTimeString().slice(0, 8)}`;
    const less = [];
    S.ann.forEach((a, i) => { const n = a && a.strokes ? a.strokes.length : 0; if (n < (before[i] || 0)) less.push(`${i + 1}쪽 ${before[i]}→${n}`); });
    if (less.length && window.__diagLog) window.__diagLog(`[동기화] ⚠︎ 다른 기기 판서를 합친 뒤 획이 줄어든 쪽: ${less.slice(0, 12).join(', ')}${less.length > 12 ? ` 외 ${less.length - 12}쪽` : ''} (합치기 ${SM ? '있음' : '없음'})`);
  } catch { /* 기록만 */ }
  annChanged(null);
  emit('bookmarks'); // 다른 기기에서 켜고 끈 북마크 (쪽 목록·쪽 단추·크게 보기 표시)
  if (S.ann.map((a) => a.regions.length).join(',') !== regs) classRebuild();
  emit('classslide');
  emit('synced');
}
/** 기기 엔진이 준 쪽 정보 정리: { ok, sizes:[{w,h}], encrypted, keywords, error } — 모양이 이상하면 null (pdf.js 로) */
function normInfo(r) {
  if (!r || typeof r !== 'object') return null;
  if (r.ok === false) return { ok: false, error: r.error || '', encrypted: !!r.encrypted, locked: !!r.locked };
  const raw = Array.isArray(r.sizes) ? r.sizes : null;
  if (!raw || !raw.length) return null;
  const sizes = [];
  for (const s of raw) {
    const w = Array.isArray(s) ? +s[0] : +(s && s.w), h = Array.isArray(s) ? +s[1] : +(s && s.h);
    if (!(w > 1 && h > 1 && w < 2e5 && h < 2e5)) return { ok: false, error: `${sizes.length + 1}쪽 크기 없음`, encrypted: !!r.encrypted };
    sizes.push({ w, h });
  }
  if (r.pages && r.pages !== sizes.length) return null;
  return { ok: true, sizes, encrypted: !!r.encrypted, keywords: typeof r.keywords === 'string' ? r.keywords : '' };
}
on('ann', (pages) => {
  // 바뀐 쪽만 직렬화 캐시에서 지움 (전체면 다 지움)
  if (pages) for (const i of pages) { pageJson[i] = null; if (S.ann[i]) hotPages.add(S.ann[i]); } else pageJson = [];
  clearTimeout(saveTimer);
  saveTimer = setTimeout(idleFlush, 1200); // 쓰다 잠깐 멈추면 저장 (쓰는 도중엔 안 함)
  classRefresh(pages || undefined); // 바뀐 쪽만 다시 그리게 (P17 — 인자 없으면 전체)
});

/**
 * 판서 전체 JSON — 획마다 문서 전체를 stringify 하지 않게 쪽별 문자열을 기억해 이어 붙임 (P18).
 * 결과는 JSON.stringify(S.ann) 과 똑같음. 쪽 객체가 바뀌었거나(동일성) 획·가림막·영역 수가 달라졌거나 on('ann') 로 지워졌으면 다시 만듦
 */
let pageJson = [];
// 11/25 성능: 쓰고 있는 쪽은 저장할 때마다 그 쪽 전체(3000획 2MB, 8~15ms)를 다시 글자로 바꾸던 것 → 획마다 글자를 기억해 새 획·바뀐 획만
// 획 글자는 그 획의 칸들(이름·순서·값)이 그대로일 때만 다시 씀 — 칸을 새로 넣으면(테이프 떼기·일정·id) 다시 만듦. 점 배열은 확정 뒤 그 자리에서 안 바뀜(clonePage 와 같은 전제)
// 사진 획은 점을 그 자리에서 고치므로 늘 새로. 메모리를 두 벌 쓰지 않게 이번에 고친 쪽(hotPages)만
const hotPages = new WeakSet();
const strokeJson = new WeakMap(); // 획 → { s, k:[칸 이름], v:[값] }
function strokeText(st) {
  if (!st || typeof st !== 'object' || Array.isArray(st) || st.tool === 'img') return JSON.stringify(st) ?? 'null';
  const c = strokeJson.get(st);
  if (c) { let i = 0, ok = true; for (const k in st) { if (c.k[i] !== k || c.v[i] !== st[k]) { ok = false; break; } i++; } if (ok && i === c.k.length) return c.s; }
  const k = [], v = [];
  for (const n in st) { k.push(n); v.push(st[n]); }
  const str = JSON.stringify(st) ?? 'null';
  strokeJson.set(st, { s: str, k, v });
  return str;
}
/** JSON.stringify(쪽) 과 같은 글자 — strokes 가 첫 칸인 보통 쪽만 획별로 이어 붙임 */
function pageText(a) {
  let first = null;
  for (const k in a) { first = k; break; }
  if (first !== 'strokes' || !Array.isArray(a.strokes) || typeof a.toJSON === 'function') return JSON.stringify(a) ?? 'null';
  const st = a.strokes, out = new Array(st.length);
  for (let i = 0; i < st.length; i++) out[i] = strokeText(st[i]);
  return '{"strokes":[' + out.join(',') + JSON.stringify({ ...a, strokes: [] }).slice(12); // '{"strokes":[' 뒤 = '],"covers":…}'
}
function annText() { return '[' + annParts().join(',') + ']'; }
/** 쪽별 글자 조각 (annText 가 이어 붙이기 전) */
function annParts() {
  const ann = S.ann;
  if (pageJson.length > ann.length) pageJson.length = ann.length;
  const parts = new Array(ann.length);
  for (let i = 0; i < ann.length; i++) {
    const a = ann[i], c = pageJson[i];
    if (c && c.a === a && a && c.n === (a.strokes ? a.strokes.length : -1) && c.cv === (a.covers ? a.covers.length : -1) && c.rg === (a.regions ? a.regions.length : -1)) { parts[i] = c.s; continue; }
    const str = hotPages.has(a) ? pageText(a) : JSON.stringify(a) ?? 'null';
    pageJson[i] = a && typeof a === 'object' ? { a, s: str, n: a.strokes ? a.strokes.length : -1, cv: a.covers ? a.covers.length : -1, rg: a.regions ? a.regions.length : -1 } : null;
    parts[i] = str;
  }
  return parts;
}

async function flushAnn() {
  if (window.__memoFlush) for (const f of window.__memoFlush) { try { f(); } catch {} }
  clearTimeout(saveTimer);
  if (!S.path || !S.pdf || S.dirty) return;
  try {
    const parts = annParts(), pagesText = '[' + parts.join(',') + ']';
    const v = isClassMode() ? null : getViewState(); // 보던 배율·쪽 안 위치 (다시 열 때 되살림)
    const view = v ? { ...(v.fit ? { fit: v.fit } : { zr: v.zr }), fx: v.fx, fy: v.fy } : null;
    const head = JSON.stringify({ version: 1, pageCount: S.sizes.length, lastPage: S.current, savedAt: Date.now(), ...(view ? { view } : {}), ...(S.syncKey ? { syncKey: S.syncKey } : {}), syncGen: S.syncGen || 0 });
    const r = await native.annSave(S.path, head.slice(0, -1) + ',"pages":' + pagesText + '}');
    if (r === false || (r && r.ok === false)) throw new Error((r && r.error) || '저장 실패');
    savedAnn = { parts, len: pagesText.length }; // 이어 붙인 글자(13MB)는 들고 있지 않음 — 조각은 직렬화 캐시가 이미 든 글자
    annSaveOk();
    return true;
  } catch (err) {
    // 디스크가 꽉 찼거나 폴더를 쓸 수 없음: 조용히 넘기지 않고 알림 + 30초 뒤 다시 (맥 ann-save {ok:false}, 아이패드 저장 거부 모두)
    console.error(err);
    annSaveFailed(err && err.message || err, () => flushAnn());
    return false;
  }
}

// ================= 저장 / 내보내기 =================
async function savePdf() {
  if (!S.pdf) return false;
  if (!S.dirty) { await flushAnn(); toast('필기는 자동으로 저장되고 있어요'); return true; }
  let target = S.path;
  const r = await native.confirm({
    message: '쪽 편집 내용을 PDF 파일에 저장해요.',
    detail: target ? `원본: ${target}` : '',
    buttons: ['원본에 덮어쓰기', '다른 이름으로 저장', '취소'],
  });
  if (r === 2) return false;
  if (r === 1 || !target) {
    target = await native.savePdfDialog(S.path ? S.path.replace(/\.pdf$/i, '_편집.pdf') : '편집.pdf');
    if (!target) return false;
  }
  try {
    // 큰 파일(조각 읽기)을 원본에 덮어쓰면 되돌리기 기록이 새 파일을 읽게 됨 → 덮어쓰기 전에 바이트로
    if (target === S.path) await fullHistory();
    const oldPath = S.path;
    await native.writeFile(target, await docBytes());
    if (oldPath !== target && window.__tabs && window.__tabs.rename) window.__tabs.rename(oldPath, target);
    S.path = target;
    S.name = basename(target);
    S.savedBytes = S.bytes; // 이 바이트가 파일에 있음 → 되돌리기로 여기에 오면 dirty 아님 (B3)
    S.dirty = false;
    await flushAnn();
    native.recentAdd(target);
    native.setDocPath(target);
    updateTitle();
    toast('저장했어요');
    return true;
  } catch (err) {
    toast('저장 실패: ' + err.message, true, 5000);
    return false;
  }
}

let printCache = null; // 암호화 PDF → 이미지 PDF 캐시 {v, bytes}
let rasterCache = { v: -1, pages: new Map() }; // 보안 PDF 의 쪽 그림 (쪽 번호 → 그림, 최근 40쪽) — 인쇄 미리보기·범위 인쇄가 같은 쪽을 다시 그리지 않게
let rasterCount = 0; // 그림으로 바꾼 쪽 수 (점검·시험용)
async function rasterPage(i) {
  if (rasterCache.v !== S.docVersion) rasterCache = { v: S.docVersion, pages: new Map() };
  const v = S.docVersion, m = rasterCache.pages;
  let im = m.get(i);
  if (im) { m.delete(i); m.set(i, im); return im; }
  im = await pageImage(await S.pdf.getPage(i + 1), 250);
  rasterCount++;
  if (rasterCache.v === v && rasterCache.pages === m) { m.set(i, im); if (m.size > 40) m.delete(m.keys().next().value); }
  return im;
}
async function printableBytes() {
  if (!S.encrypted) return docBytes();
  if (printCache && printCache.v === S.docVersion) return printCache.bytes;
  const v = S.docVersion, n = S.pdf.numPages; // 도중에 탭을 바꾸거나 쪽을 고치면 옛 쪽·새 쪽이 섞인 PDF 가 새 문서 캐시로 남던 것
  const stale = () => { if (S.docVersion !== v) throw new Error('문서가 바뀌어 인쇄 준비를 멈췄어요'); };
  const imgs = [];
  for (let i = 1; i <= n; i++) {
    $('#busy-msg').textContent = `보안 PDF를 인쇄용으로 변환 중… ${i}/${n}`;
    imgs.push(await rasterPage(i - 1));
    stale();
  }
  const bytes = await C.pdfFromImages(PDFLib, imgs);
  stale();
  printCache = { v, bytes };
  return bytes;
}

/** '내보내기' 창 (src/export.mjs) — o.range: 'selected' 이면 고른 쪽을 기본으로 */
async function exportInk(o) {
  if (!S.pdf) return;
  const { openExportDialog } = await import('./export.mjs');
  openExportDialog({ printableBytes, narrowDoc }, { range: o && typeof o.range === 'string' ? o.range : undefined });
}

// ================= 페이지 편집 =================
async function ensureEditable() {
  if (!S.encrypted) return true;
  const r = await native.confirm({
    message: '이 PDF는 보안(암호) 설정이 되어 있어요.',
    detail: '쪽을 편집하려면 각 쪽을 고해상도 이미지로 바꾼 PDF로 바꿔야 해요. (글자 선택은 안 되지만 보기·인쇄 품질은 충분해요)',
    buttons: ['이미지 PDF로 전환', '취소'],
  });
  if (r !== 0) return false;
  let ok = false;
  await busy('변환 중…', async () => {
    try {
      const bytes = await printableBytes();
      const snap = undoSnap();
      await loadDoc(bytes, S.ann, { keepView: true });
      pushUndoEntry(snap); // 올리기에 성공한 뒤에 기록 (B9)
      S.encrypted = false;
      recalcDirty();
      ok = true;
    } catch (err) { console.error(err); toast('변환 실패: ' + (err.message || err), true, 5000); }
  });
  return ok;
}

/** 저장 안 된 쪽 편집이 있는지 = 지금 바이트가 저장된 바이트와 다른지 (되돌리기·다시 실행 뒤에도 맞게 — B3) */
function recalcDirty() { S.dirty = !!S.pdf && S.bytes !== S.savedBytes; }
/**
 * 쪽 편집 뒤 크기를 이미 알면 기기 엔진이 준 것처럼 정보를 만들어 loadDoc 이 pdf.js 를 기다리지 않게 (P20).
 * kw: 새 PDF 의 Keywords (생략하면 지금 문서 것 — 회전·쪽 넣기는 같은 문서라 그대로, 쪽 골라 만들기는 새 문서라 '')
 */
function knownInfo(sizes, kw) {
  const k = kw !== undefined ? kw : S.docKeywords;
  if (!sizes || !sizes.length || k == null) return null; // 모르면 예전처럼 pdf.js
  return { ok: true, sizes: sizes.map((s) => ({ w: s.w, h: s.h })), encrypted: !!S.encrypted, keywords: k };
}
/** after 뒤에 크기 sz 인 쪽 하나를 넣은 쪽 크기 목록 */
function insertSize(after, sz) {
  const out = S.sizes.map((s) => ({ w: s.w, h: s.h }));
  out.splice(after + 1, 0, { w: sz.w, h: sz.h });
  return out;
}

async function applyEdit(label, fn) {
  if (!S.pdf) return;
  if (!(await ensureEditable())) return;
  await busy(label, async () => {
    try {
      const res = await fn();
      if (!res) return;
      // 기록·dirty 는 새 문서를 올린 뒤에 (올리기가 실패하면 반쯤 바뀐 기록이 남지 않게 — B9)
      const snap = undoSnap(), sel0 = S.selected, cur0 = S.current;
      const note = S.paperSpec || readPaperSpec(S.docKeywords); // (loadDoc 가 S.paperSpec 을 비움 → 먼저 잡아 둠)
      if (res.selected) S.selected = new Set(res.selected);
      if (res.current !== undefined) S.current = res.current;
      try { await loadDoc(res.bytes, res.ann, { keepView: true, info: knownInfo(res.sizes, res.kw) }); }
      catch (e) { S.selected = sel0; S.current = cur0; recalcDirty(); throw e; }
      pushUndoEntry(snap);
      recalcDirty();
      // 새 노트는 모든 쪽 편집(지우기·옮기기·돌리기·복제·합치기)을 바로 파일에 — 예전엔 '쪽 넣기'만 저장해서, 그 밖의 편집 뒤엔
      // S.dirty 때문에 flushAnn 이 판서 자동 저장을 멈췄고(아이패드는 닫기 확인도 없음) 앱이 백그라운드에서 꺼지면 그 뒤 필기를 잃었음
      if (note && S.dirty && S.path) await saveNoteNow();
      updateTitle();
      if (res.current !== undefined) scrollToPage(res.current);
      refreshMarks();
      if (res.msg) toast(res.msg);
    } catch (err) { console.error(err); toast('편집 실패: ' + err.message, true, 5000); }
  });
}

const pageOps = {
  rotate: () => applyEdit('회전 중…', async () => {
    const idx = targetPages();
    const ann = S.ann.map((a, i) => (idx.includes(i) ? rotatePageAnn(a, 90) : a));
    const sizes = S.sizes.map((s, i) => (idx.includes(i) ? { w: s.h, h: s.w } : { w: s.w, h: s.h })); // 90° → 가로·세로 바뀜
    return { bytes: await C.rotatePages(PDFLib, await docBytes(), idx, 90), ann, sizes, selected: idx };
  }),
  delete: () => applyEdit('삭제 중…', async () => {
    const idx = targetPages();
    if (idx.length >= S.sizes.length) { toast('모든 쪽을 삭제할 수는 없어요', true); return null; }
    const order = S.sizes.map((_, i) => i).filter((i) => !idx.includes(i));
    return { bytes: await C.pickPages(PDFLib, await docBytes(), order), ann: reorder(S.ann, order), sizes: order.map((i) => ({ ...S.sizes[i] })), kw: S.docKeywords || '', selected: [], current: Math.min(idx[0], order.length - 1), msg: touchOnly() ? `${idx.length}쪽 삭제 · 되돌리기로 살릴 수 있어요` : `${idx.length}쪽 삭제 (${key('⌘Z')}로 되돌리기)` };
  }),
  clearink: () => askClear(S.selected.size > 1 ? 'sel' : 'page'),
  blank: () => insertPage('blank'),
  grid: () => insertPage('grid'),
  append: async () => {
    const paths = await native.openPdfDialog({ multi: true, title: '뒤에 합칠 PDF 선택' });
    if (!paths.length) return;
    await applyEdit('합치는 중…', async () => {
      const others = [];
      for (const p of paths) others.push(await native.readFile(p));
      const { bytes, added } = await C.appendPdfs(PDFLib, await docBytes(), others);
      const ann = [...S.ann, ...Array.from({ length: added }, emptyPageAnn)];
      return { bytes, ann, current: S.sizes.length, selected: [], msg: `${added}쪽을 뒤에 붙였어요` };
    });
  },
  extract: () => exportInk({ range: 'selected' }), // 같은 '내보내기' 창을 '고른 쪽' 으로
  // 쪽 복제 (11/18, 쪽 목록 꾹 누르기·오른쪽 클릭): 고른 쪽(없으면 지금 쪽)을 필기·가림막까지 그대로 복사해 바로 뒤에
  duplicate: (list) => applyEdit('복제하는 중…', async () => {
    const idx = (Array.isArray(list) && list.length ? list : targetPages()).filter((i) => i >= 0 && i < S.sizes.length).sort((a, b) => a - b);
    if (!idx.length) return null;
    const at = idx[idx.length - 1] + 1;
    const ann = [...S.ann]; ann.splice(at, 0, ...idx.map((i) => { const c = clonePage(S.ann[i] || emptyPageAnn()); for (const r of (c && c.regions) || []) if (r && r.id) r.id = uid(); for (const v of (c && c.covers) || []) if (v && v.id) v.id = uid(); return c; })); // 문제 영역·가림막 id 는 새로 (같은 id 가 두 쪽에 있으면 수업 모드가 엉뚱한 쪽으로 감 — 11/25 검토)
    const sizes = S.sizes.map((s) => ({ w: s.w, h: s.h })); sizes.splice(at, 0, ...idx.map((i) => ({ w: S.sizes[i].w, h: S.sizes[i].h })));
    const sel = idx.map((_, k) => at + k);
    return { bytes: await C.duplicatePages(PDFLib, await docBytes(), idx), ann, sizes, selected: sel, current: at, msg: idx.length > 1 ? `${idx.length}쪽을 복제해 ${at + 1}쪽부터 넣었어요` : `${idx[0] + 1}쪽을 복제했어요 (${at + 1}쪽)` };
  }),
  addWith: (o) => addPaperPage(o),
  bookmark: (list) => toggleBm(Array.isArray(list) ? list : targetPages()), // 북마크 (11/19)
  pagegrid: () => toggleGrid(),
};

/** ＋ 쪽: 지금 쪽 뒤에 같은 종이(새 노트로 만든 PDF면 그 양식, 아니면 지금 쪽 크기의 빈 쪽). 새 노트는 바로 파일에 저장 */
/** 새 노트(종이 정보가 든 PDF)는 쪽 바뀜을 바로 저장 */
/** 되돌리기 기록 중 '파일에서 조각 읽기'(큰 파일)인 것을 실제 바이트로 — 같은 파일을 덮어쓰기 전에 */
async function fullHistory() {
  const lz = new Set([...S.undo, ...S.redo].map((e) => e.bytes).filter((b) => b && b.lazy));
  for (const b of lz) { const full = await b.all(); for (const e of [...S.undo, ...S.redo]) if (e.bytes === b) e.bytes = full; if (S.savedBytes === b) S.savedBytes = full; }
}
async function saveNoteNow() {
  // 맥 기본 엔진(native-render)은 경로별로 문서를 기억해서 같은 경로를 덮어쓰면 옛 쪽을 그림 → nativeV 는 그대로(pdf.js 로 그림)
  try { await fullHistory(); await native.writeFile(S.path, await docBytes()); S.savedBytes = S.bytes; S.dirty = false; await flushAnn(); updateTitle(); } catch (e) { toast('저장 실패: ' + (e && e.message || e), true); }
}
let adding = false;
async function addPaperPage(o) {
  if (!S.pdf || adding) return;
  adding = true;
  try { await addPaperPage0(o); } finally { adding = false; }
}
/** 쪽 넣기. o(쪽 추가 창, 11/18): { kind: 'same' | 무지·줄·모눈… | 'tpl', tpl, size: 'same' | a4·b5·letter·ipad, orient: 'p'|'l', bg, where: 'after'|'before'|'end', n }
 *  o 가 없으면 예전처럼 지금 쪽 뒤에 같은 종이 한 쪽 (끝에서 더 끌기 등) */
async function addPaperPage0(o) {
  let spec = null;
  try { const m = await S.pdf.getMetadata(); spec = readPaperSpec(m && m.info && m.info.Keywords); } catch {}
  const note = !!spec;
  const cur = S.sizes[S.current] || S.sizes[0];
  if (!spec) spec = { kind: 'blank', bg: 'white', W: cur.w, H: cur.h };
  if (o && o.kind && o.kind !== 'same') {
    // 종이를 바꿈: 간격·선 색은 이 노트 것을 이어 씀, 양식(tpl)·내 종이 세부(opt)는 고른 것만
    spec = { kind: o.kind === 'tpl' ? 'blank' : o.kind, gap: spec.gap || 'normal', color: spec.color || 'gray', bg: o.bg || 'white', W: spec.W, H: spec.H, ...(o.kind === 'tpl' && o.tpl ? { tpl: o.tpl, tplPage: 0 } : {}) };
  }
  if (o && o.size && o.size !== 'same' && !spec.tpl) { const z = pageSize(o.size, o.orient || 'p'); spec = { ...spec, W: z.W, H: z.H }; }
  else if (o && o.size === 'same' && !(o.kind === 'same' && note)) spec = { ...spec, W: cur.w, H: cur.h }; // 지금 쪽과 같은 크기
  const n = Math.max(1, Math.min(50, (o && o.n) | 0 || 1));
  let tplBytes = null;
  if (spec.tpl) {
    try {
      const dir = window.__iosCore ? window.__iosCore.docs() + '/.classpdf/templates' : await native.notesRoot('양식');
      const p = dir + (native.platform === 'win32' ? '\\' : '/') + spec.tpl + '.pdf';
      tplBytes = window.__iosCore ? await window.__iosCore.readBytes(p) : await native.readFile(p);
    } catch { toast(`양식 '${spec.tpl}' 을 못 찾아서 빈 쪽으로 넣어요`, true); spec = { ...spec, tpl: null, kind: 'blank', opt: undefined }; }
  }
  const where = (o && o.where) || 'after';
  const after = where === 'before' ? S.current - 1 : where === 'end' ? S.sizes.length - 1 : S.current;
  await applyEdit('쪽 넣는 중…', async () => {
    const ann = [...S.ann];
    ann.splice(after + 1, 0, ...Array.from({ length: n }, emptyPageAnn));
    const labelPng = window.__newNote && window.__newNote.labelPng;
    // 양식(tpl) 없이 크기를 알면 새 쪽 크기도 앎 → pdf.js 를 기다리지 않음 (P20)
    let sizes;
    if (!spec.tpl && spec.W > 1 && spec.H > 1) { sizes = S.sizes.map((s) => ({ w: s.w, h: s.h })); sizes.splice(after + 1, 0, ...Array.from({ length: n }, () => ({ w: spec.W, h: spec.H }))); }
    const sel = Array.from({ length: n }, (_, k) => after + 1 + k);
    return { bytes: await insertPaper(PDFLib, await docBytes(), after, spec, { tplBytes, labelPng }, n), ann, sizes, selected: sel, current: after + 1, msg: n > 1 ? `${after + 2}~${after + 1 + n}쪽에 새 쪽 ${n}장을 넣었어요` : `${after + 2}쪽에 새 쪽을 넣었어요` };
  });
  if (note && S.dirty && S.path) await saveNoteNow(); // 새 노트는 쪽을 넣으면 바로 저장 (판서처럼)
}
function insertPage(kind) {
  return applyEdit('쪽 넣는 중…', async () => {
    const idx = targetPages();
    const after = idx[idx.length - 1];
    const ann = [...S.ann];
    ann.splice(after + 1, 0, emptyPageAnn());
    const ref = S.sizes[Math.max(0, Math.min(after, S.sizes.length - 1))];
    return { bytes: await C.insertBlank(PDFLib, await docBytes(), after, kind), ann, sizes: insertSize(after, ref), selected: [after + 1], current: after + 1 };
  });
}

setupSidebar({
  move: (list, target) => applyEdit('순서 바꾸는 중…', async () => {
    const order = moveOrder(S.sizes.length, list, target);
    if (order.every((v, i) => v === i)) return null;
    const sel = list.map((i) => order.indexOf(i));
    return { bytes: await C.pickPages(PDFLib, await docBytes(), order), ann: reorder(S.ann, order), sizes: order.map((i) => ({ ...S.sizes[i] })), kw: S.docKeywords || '', selected: sel, current: sel[0] };
  }),
});

$('#sidebar .side-tools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && pageOps[b.dataset.act]) pageOps[b.dataset.act]();
});

// ================= 실행 취소 =================
async function undoRedo(from, to) {
  if (!from.length) return;
  window.__lastInkAct = `되돌리기·다시 ${new Date().toTimeString().slice(0, 8)}`; // (필기 사라짐 진단: viewer ndSyncPage 가 기록에 씀)
  clearSelection();
  const st = from.pop();
  if (st.pages) {
    // 한 쪽만 저장해 둔 것: 그 쪽만 바꿔 끼움 (바이트는 그대로 → dirty 는 건드리지 않음)
    const idx = Object.keys(st.pages).map(Number);
    const cur = {};
    for (const i of idx) cur[i] = clonePage(S.ann[i]);
    to.push({ bytes: S.bytes, pages: cur });
    for (const i of idx) S.ann[i] = st.pages[i];
    annChanged(idx);
    updateTitle();
    // 화면 밖 쪽의 필기를 되돌렸으면 그 쪽으로 가서 보여 줌 (모르는 새 다른 쪽이 바뀌지 않게)
    if (idx.length && !isClassMode() && !idx.some((i) => pageOnScreen(i))) {
      const i = Math.min(...idx);
      scrollToPage(i, true);
      toast(`${i + 1}쪽 필기를 ${from === S.undo ? '되돌렸어요' : '다시 했어요'}`, false, 1400);
    }
    return;
  }
  const mine = undoSnap();
  to.push(mine);
  const bytesChanged = st.bytes !== S.bytes;
  if (bytesChanged) {
    const note = S.paperSpec;
    // 기록에 쪽 크기가 있으면 pdf.js 를 기다리지 않고 올림 (P20)
    const info = st.sizes && st.ann && st.sizes.length ? knownInfo(st.sizes, st.kw === undefined ? null : st.kw) : null;
    try { await busy('되돌리는 중…', () => loadDoc(st.bytes, st.ann, { keepView: true, info })); }
    catch (err) {
      // 실패: 기록을 원래대로 (B9)
      console.error(err);
      if (to[to.length - 1] === mine) to.pop();
      from.push(st);
      recalcDirty(); updateTitle();
      toast('되돌리기 실패: ' + (err.message || err), true, 5000);
      return;
    }
    recalcDirty();
    updateTitle();
    if (note && S.path) await saveNoteNow(); // 새 노트는 쪽 넣기·되돌리기도 바로 파일에 (판서와 쪽 수가 어긋나지 않게)
  } else {
    S.ann = st.ann;
    recalcDirty();
    annChanged(null);
    updateTitle();
  }
}
const undo = () => (classBoardUndo(false) ? undefined : undoRedo(S.undo, S.redo));
const redo = () => (classBoardUndo(true) ? undefined : undoRedo(S.redo, S.undo));

// ================= 가림막 / 문제 찾기 =================
function toggleAllCovers() {
  const all = S.ann.flatMap((a) => a.covers);
  // 테이프: 쪽 판서 + 수업 옆 백지·둘레 판서
  const tapes = S.ann.flatMap((a) => [a.strokes, ...Object.values(a.pads || {}), ...Object.values(a.margins || {})].flat().filter((s) => s && s.tool === 'tape'));
  if (!all.length && !tapes.length) { toast('테이프가 없어요. 테이프 도구로 가릴 곳 위를 끌어 붙이세요.'); return; }
  const anyClosed = all.some((c) => !c.open) || tapes.some((s) => !s.open);
  all.forEach((c) => (c.open = anyClosed));
  tapes.forEach((s) => { if (anyClosed) s.open = true; else delete s.open; });
  annChanged(null);
  const what = all.length && tapes.length ? '가림막·테이프를' : tapes.length ? '테이프를' : '가림막을';
  toast(anyClosed ? `${what} 모두 열었어요` : `${what} 모두 닫았어요`);
}

let scanAnchorCache = null;
let lastDetectNote = '';
// 찾아 둔 문제 상자: 파일에 저장된 대로 늘 보이게 + '문제 찾기' 단추에 개수 표시 (찾은 상태가 그대로 남음)
let regionTotal = -1;
function syncRegions() {
  const n = S.pdf ? S.ann.reduce((t, a) => t + (a && a.regions ? a.regions.length : 0), 0) : 0;
  if (n) document.body.classList.add('show-regions');
  else if (S.tool !== 'region') document.body.classList.remove('show-regions');
  if (n === regionTotal) return;
  regionTotal = n;
  $$('[data-act=detect]').forEach((b) => {
    b.classList.toggle('found', n > 0);
    b.title = n ? `문제 ${n}개 찾아 둠 — 누르면 다시 찾기` : '이 쪽(또는 선택한 쪽)의 문제 영역 자동 찾기';
    if (b.dataset.n !== String(n)) { if (n) b.dataset.n = n > 999 ? '999+' : String(n); else delete b.dataset.n; }
  });
}
on('ann', () => syncRegions());
on('docloaded', () => { regionTotal = -1; syncRegions(); });
async function detectProblems(pagesOverride) {
  if (!S.pdf) return;
  let pages = Array.isArray(pagesOverride) ? pagesOverride : null;
  if (pages) {}
  else if (S.selected.size > 1) pages = targetPages();
  else {
    const r = await native.confirm({
      message: '문제 영역을 자동으로 찾을까요?',
      detail: (regionTotal > 0 ? `이 파일엔 이미 찾아 둔 문제 ${regionTotal}개가 있어요 (저장되어 있어 그대로 남아요). 다시 찾으면 고른 쪽의 상자가 새로 찾은 것으로 바뀌어요.\n\n` : '') + '찾은 영역은 수업 모드에서 하나씩 크게 보여요. 이미 지정한 영역은 새로 찾은 것으로 바뀌어요.',
      buttons: [`현재 쪽 (${S.current + 1}쪽)`, `모든 쪽 (${S.sizes.length}쪽)`, '취소'],
    });
    if (r === 2) return;
    pages = r === 0 ? [S.current] : S.sizes.map((_, i) => i);
  }
  let total = 0;
  let scanned = false;
  let ocrNote = '';
  lastDetectNote = '';
  $('#busy').classList.add('finding'); // 잉쿠가 돋보기 들고 찾는 그림 (ios.css) — 끝나면 아래 finally 에서 뗌
  try { await busy('잉쿠가 문제를 찾고 있어요…', async () => {
    // 1) 문서 전체 글자에서 진짜 문제 번호(1, 2, 3… 이어지는 것)만 고름. 스캔본은 맥 글자 인식으로 읽어서 같은 방식
    const doc = await docTexts((m) => { $('#busy-msg').textContent = m; });
    scanned = doc.scanned;
    let anchors = doc.anchors;
    ocrNote = doc.scanned ? (doc.ocr ? 'ocr' : doc.ocrError || '') : '';
    const grays = new Map();
    let shapeDoc = false; // (12/11) 번호 글자를 하나도 못 읽고 그림 모양으로만 매긴 문서 — 모든 상자가 짐작
    // (12/14) 글자는 잘 읽었는데 번호가 없던 스캔(해설 주간지 JUST N+): 그림 모양 찾기가 옆 메모의 글머리표(•)를 번호로 보고 상자 36개를 매겼음
    //  → 글자를 읽은 문서는 그림 모양으로 넘어가지 않고 '번호 없음'으로 둠 (그림 모양 찾기는 글자 인식이 아예 안 될 때만)
    if (!anchors && doc.ocrRead && !window.__shapeAfterOcr) anchors = S.sizes.map(() => []);
    if (!anchors) {
      shapeDoc = true;
      // 글자 인식이 안 되면: 그림에서 단 왼쪽 끝의 "번호." 을 찾고 과목별로 번호 매김
      const per = [];
      // (12/11 속도) 기기 엔진이 그린 쪽 그림으로, 다음 두 쪽을 미리 (스캔 쪽을 pdf.js 로 풀면 쪽마다 몇 초)
      await eachGray(S.sizes.map((_, i) => i), (i, g) => {
        $('#busy-msg').textContent = `스캔본 문제 번호 찾는 중… ${i + 1}/${S.sizes.length}쪽`;
        if (pages.includes(i)) grays.set(i, g);
        per.push(scannedAnchors(g.gray, g.w, g.h));
      });
      anchors = numberScannedAnchors(per);
    }
    scanAnchorCache = { v: S.docVersion, anchors };
    pushUndo();
    // 2) 고른 페이지마다 문제 상자를 내용이 끝나는 곳까지
    const tBox = performance.now();
    // (12/07 속도) 스캔본: 쪽 그림은 기기 엔진으로, 다음 두 쪽 것을 미리 걸어 둠 (상자 셈·차례는 그대로)
    const ahead = new Map();
    let slowPdfjs = 0; // pdf.js 로 쪽 그림이 느렸던 횟수
    const grayAt = (i) => { if (grays.has(i)) return grays.get(i); if (!ahead.has(i)) { const pr = grayPage(i, 1000); pr.catch(() => {}); ahead.set(i, pr); } return ahead.get(i); };
    for (let qi = 0; qi < pages.length; qi++) {
      const i = pages[qi];
      $('#busy-msg').textContent = `문제 상자 그리는 중… ${i + 1}쪽`;
      let regs;
      if (scanned) {
        for (let k = qi; k < Math.min(pages.length, qi + 3); k++) if (anchors[pages[k]].length) grayAt(pages[k]);
        const g = anchors[i].length ? await grayAt(i) : null;
        ahead.delete(i);
        regs = anchors[i].length ? regionsFromAnchors(g.gray, g.w, g.h, anchors[i], { scanned: true, items: (doc.texts && doc.texts[i] && doc.texts[i].items) || null }) : [];
        // (12/11) 폰 사진: 바탕이 회색이라 잉크 상자가 안 나온 번호는 글자 자리로 상자를 만듦
        if (anchors[i].some((a) => a.photo)) {
          const have = new Set(regs.map((r) => r.n));
          const miss = anchors[i].filter((a) => a.photo && !have.has(a.n));
          if (miss.length) regs = regs.concat(photoRegions(miss, (doc.texts && doc.texts[i] && doc.texts[i].items) || []));
        }
      } else if (anchors[i].length) {
        // (12/11 속도) 아이패드: 글자 PDF 도 기기 엔진이 그린 쪽 그림으로 + 다음 두 쪽을 미리 (웹뷰의 pdf.js 는 화면 스레드에서 한 쪽씩 그림)
        //  맥은 pdf.js 가 글자 쪽을 더 빨리 그림(쪽당 0.06초, 재 봄) → 그대로. 기기 엔진이 없으면(윈도우·안드로이드·쪽 편집 뒤) pdf.js 로 한 쪽씩
        let gg;
        //  (12/11) 단, 쪽이 그림으로 무거운 책(그림 번호 책 249쪽: pdf.js 로 쪽마다 1~3초 → 문제 찾기 10분 넘음)은 pdf.js 가 0.4초 넘게 걸린 쪽이 두 번 나오면 남은 쪽은 기기 엔진으로
        if (nativeGrayOk() && (window.native.platform === 'ios' || window.__grayTextNative || slowPdfjs >= 2)) {
          for (let k = qi; k < Math.min(pages.length, qi + 3); k++) if (anchors[pages[k]].length) grayAt(pages[k]);
          gg = await grayAt(i); ahead.delete(i);
        } else {
          const tg = performance.now();
          gg = await pageGray(await S.pdf.getPage(i + 1), 1000);
          if (performance.now() - tg > 400) slowPdfjs++;
        }
        const { gray, w, h } = gg;
        regs = regionsFromAnchors(gray, w, h, anchors[i], { items: (doc.texts && doc.texts[i] && doc.texts[i].items) || null });
      } else regs = [];
      // (12/11) 짐작한 번호(모양으로 채운 것·앞뒤 번호로 미룬 것·그림 모양으로만 찾은 문서)는 '확인 필요'로 — 조용히 틀리지 않게
      const guessN = new Set(anchors[i].filter((a) => a.filled || a.guessed).map((a) => a.n));
      S.ann[i].regions = regs.map((r) => ({ id: uid(), x: r.x, y: r.y, w: r.w, h: r.h, ...(r.n ? { n: r.n } : {}), ...(r.label ? { label: r.label } : {}), ...(r.sec ? { sec: r.sec } : {}), ...(shapeDoc || (r.n != null && !r.label && guessN.has(r.n)) ? { unsure: 1 } : {}) }));
      // (12/11) 문제 찾기가 처음 낸 상자를 쪽에 적어 둠 — 나중에 사람이 고친 것과 견주면 다음 학습 자료가 됨(기기 안 판서 파일에만, 밖으로 안 보냄)
      S.ann[i].det = { at: Date.now(), k: shapeDoc ? 'g' : scanned ? 's' : 't', r: regs.map((r) => [r.label || r.n || 0, ...[r.x, r.y, r.w, r.h].map((v) => Math.round(v * 1e4) / 1e4)]) };
      total += regs.length;
    }
    try { (window.__diagLog || console.log)(`[찾기] 문제 상자 ${pages.length}쪽 ${((performance.now() - tBox) / 1000).toFixed(1)}초`); } catch {}
  }); } finally { $('#busy').classList.remove('finding'); }
  lastDetectNote = scanned ? (ocrNote === 'ocr' ? 'scan+ocr' : 'scan-shape: ' + ocrNote) : 'text';
  document.body.classList.add('show-regions');
  setTool('region');
  annChanged(null);
  // 틀렸을 만한 곳(번호 빠짐·겹침 등)이 있으면 목록을 띄움 — 사람이 처음부터 다 훑지 않아도 되게
  const nRev = total ? reviewCount() : 0;
  if (nRev) showReview();
  toast(total
    ? `문제 ${total}개를 찾았어요.${nRev ? ` 확인할 곳이 ${nRev}군데 있어요.` : ''}${scanned ? (ocrNote === 'ocr' ? ' (스캔본 글자를 읽어서 찾았어요)' : ` (스캔본이라 그림 모양으로 찾았어요${ocrNote ? ' · 글자 인식 안 됨: ' + ocrNote.slice(0, 80) : ''})`) : ''} 주황 상자를 끌어 고치거나 ×로 삭제하세요.`
    : '이 쪽에서 문제 번호를 찾지 못했어요. 영역 도구(R)로 직접 지정해 주세요.', !total, 5000);
}

// ================= 인쇄 =================

function rangePages(opts) {
  switch (opts.range) {
    case 'current': return [S.current];
    case 'selected': return targetPages();
    case 'custom': return parsePageRange(opts.custom, S.sizes.length);
    default: return null;
  }
}

async function composeFor(opts, previewOnly = false) {
  let pages = rangePages(opts);
  if (pages && !pages.length) throw new Error('인쇄할 쪽 범위가 비어 있어요');
  if (previewOnly) pages = (pages || S.sizes.map((_, i) => i)).slice(0, opts.nUp === 2 ? 2 : 1);
  // 일부 쪽만 찍으면(범위·미리보기): 그 쪽만 담은 작은 PDF 로 좁혀서 — 큰 책을 통째로 읽고 풀지 않음. 안 되는 PDF 는 예전처럼 통째로
  // 조판(스캔 배경 정리는 몇 분도 걸림) 중에 ⌘1·메뉴로 문서가 바뀌면 옛 쪽에 새 문서 필기가 얹혀 인쇄되던 것 → 처음 필기로, 바뀌었으면 멈춤
  const ann = S.ann, v = S.docVersion;
  const stale = () => { if (S.docVersion !== v) throw new Error('문서가 바뀌어 인쇄 준비를 멈췄어요'); };
  const nr = await narrowDoc(pages);
  stale();
  lastCompose = { narrowed: !!nr, readBytes: nr ? nr.readBytes : null };
  if (nr) { const b = await cleanForPrint(nr.bytes, opts, previewOnly); stale(); return C.composeSheets(PDFLib, b, nr.order.map((i) => ann[i]), { ...opts, pages: pages.map((i) => nr.index.get(i)).filter((i) => i != null) }); }
  const b = await cleanForPrint(await printableBytes(), opts, previewOnly);
  stale();
  return C.composeSheets(PDFLib, b, ann, { ...opts, pages });
}
// 스캔 쪽 배경을 하얗게 (인쇄 창 '스캔 쪽 배경 하얗게' · 기본 켬) — 맥→잉크젯 스캔본 인쇄가 몇 분씩 걸리던 것 (11/21)
let lastClean = null;
async function cleanForPrint(bytes, opts, quiet) {
  if (!opts || opts.cleanScan === false) { lastClean = null; return bytes; }
  const { cleanScanPages } = await import('./lib/scanclean.mjs');
  const msg = $('#busy-msg');
  const r = await cleanScanPages(PDFLib, bytes, { onProgress: quiet ? null : (k, n) => { if (n > 1 && msg) msg.textContent = `스캔 쪽 배경 정리 중… ${k}/${n}`; } });
  lastClean = { changed: r.changed, images: r.images, ms: r.ms, workers: r.workers || 0, before: bytes.byteLength || bytes.length, after: r.bytes.byteLength || r.bytes.length };
  if (r.changed && !quiet) console.log('[print] 스캔 쪽 배경 하얗게', JSON.stringify(lastClean));
  return r.bytes;
}
let lastCompose = null; // 마지막 인쇄 조판이 좁혀서 했는지 (점검·시험용)
/**
 * 지금 문서에서 pages(0 기반) 만 담은 작은 PDF → { bytes, order: 담긴 쪽(오름차순), index: Map(원래 번호 → 작은 PDF 에서의 번호) }
 * 전체를 다 쓰거나 안 되는 문서면 null (부르는 쪽이 printableBytes 로 통째로).
 *   보통 PDF: 그 쪽에 딸린 조각만 읽어서 (lib/pdfsubset.mjs narrowTo)
 *   보안 PDF: 쪽을 그림으로 바꿔 쓰는데, 전체(수백 쪽)를 다 바꾸지 않고 쓰는 쪽만
 */
async function narrowDoc(pages) {
  if (!pages || !pages.length || !S.bytes || !S.pdf) return null;
  const n = S.sizes.length;
  const order = [...new Set(pages.filter((i) => Number.isInteger(i) && i >= 0 && i < n))].sort((a, b) => a - b);
  if (!order.length || order.length >= n) return null; // 전체를 다 씀 — 좁힐 것이 없음
  if (S.encrypted) {
    if (printCache && printCache.v === S.docVersion) return null; // 이미 전체를 바꿔 둔 것이 있음
    const imgs = [], v = S.docVersion;
    for (let k = 0; k < order.length; k++) {
      $('#busy-msg').textContent = `보안 PDF를 인쇄용으로 변환 중… ${k + 1}/${order.length}`;
      imgs.push(await rasterPage(order[k]));
      if (S.docVersion !== v) throw new Error('문서가 바뀌어 인쇄 준비를 멈췄어요'); // 옛 문서 쪽이 섞이지 않게
    }
    return { bytes: await C.pdfFromImages(PDFLib, imgs), order, index: new Map(order.map((p, k) => [p, k])), readBytes: 0 };
  }
  const { narrowTo } = await import('./lib/pdfsubset.mjs');
  return narrowTo(PDFLib, S.bytes, order);
}

function sheetCount(opts) {
  const pages = rangePages(opts);
  const n = pages ? pages.length : S.sizes.length;
  return Math.ceil(n / (opts.nUp === 2 ? 2 : 1));
}

const dlg = $('#printDlg');
function buildPrintDialog() {
  const box = $('#pd-paper');
  box.innerHTML = '';
  for (const [k, p] of Object.entries(PAPERS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.v = k;
    b.innerHTML = `${p.label}<small>${p.w}×${p.h}</small>`;
    box.appendChild(b);
  }
  const segs = { 'pd-paper': 'paper', 'pd-nup': 'nUp', 'pd-orient': 'orientation', 'pd-fit': 'fit', 'pd-range': 'range' };
  for (const [id, key] of Object.entries(segs)) {
    $('#' + id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      P[key] = key === 'nUp' ? +b.dataset.v : b.dataset.v;
      syncPrintUI();
      schedulePreview();
    });
  }
  $('#pd-margin').addEventListener('input', (e) => { P.marginMm = +e.target.value; syncPrintUI(); schedulePreview(); });
  $('#pd-custom').addEventListener('input', (e) => { P.custom = e.target.value; P.range = 'custom'; syncPrintUI(); schedulePreview(); });
  $('#pd-ink').addEventListener('change', (e) => { P.includeInk = e.target.checked; schedulePreview(); });
  $('#pd-white').addEventListener('change', (e) => { P.whiteoutCovers = e.target.checked; schedulePreview(); });
  $('#pd-clean').addEventListener('change', (e) => { P.cleanScan = e.target.checked; savePrint(); schedulePreview(); });
  $('#pd-sides').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    P.sides = b.dataset.v;
    syncPrintUI();
  });
  $('#pd-copies').addEventListener('input', (e) => { P.copies = Math.max(1, Math.min(999, +e.target.value || 1)); });
  $('#pd-printer').addEventListener('change', (e) => { P.printer = e.target.value; savePrint(); showPrinterMedia($('#pd-media')); });
  $('#pd-close').onclick = () => dlg.close();
  $('#pd-print').onclick = () => { dlg.close(); doPrint(P); };
  $('#pd-system').onclick = () => { dlg.close(); doPrint(P, true); };
  $('#pd-save').onclick = () => savePrinted({ ...P, cleanScan: false }); // 저장·다른 앱: 원래 스캔 그대로 (배경 하얗게는 인쇄 때만)
  $('#pd-open').onclick = () => openPrinted({ ...P, cleanScan: false });
  $('#pd-ws').onclick = () => { dlg.close(); openWorksheetDialog(); };
  dlg.addEventListener('close', savePrint);
  setupPrintPanel({ P, rangePages, sync: syncPrintUI, preview: schedulePreview });
}

function syncPrintUI() {
  const segs = { 'pd-paper': 'paper', 'pd-nup': 'nUp', 'pd-orient': 'orientation', 'pd-fit': 'fit', 'pd-range': 'range' };
  for (const [id, key] of Object.entries(segs))
    $$('#' + id + ' button').forEach((b) => b.classList.toggle('on', String(P[key]) === b.dataset.v));
  $('#pd-margin').value = P.marginMm;
  $('#pd-margin-v').textContent = P.marginMm;
  $('#pd-custom').value = P.custom || '';
  $('#pd-ink').checked = !!P.includeInk;
  $('#pd-white').checked = !!P.whiteoutCovers;
  $('#pd-clean').checked = P.cleanScan !== false;
  $('#pd-copies').value = P.copies || 1;
  $$('#pd-sides button').forEach((b) => b.classList.toggle('on', (P.sides || 'one-sided') === b.dataset.v));
  refreshPrintMarks();
}

let pvTimer = 0, pvGen = 0, pvTask = null;
function schedulePreview() { pvGen++; clearTimeout(pvTimer); pvTimer = setTimeout(renderPreview, 200); } // 바꾸자마자 옛 미리보기는 무효 (기다리는 0.2초 사이에 끝난 옛 것이 새 용지 이름에 옛 크기를 적던 것)
async function renderPreview() {
  const gen = ++pvGen;
  const info = $('#pd-info');
  if ($('#pd-preview-wrap').hidden) {
    const r = rangePages(P);
    info.textContent = `${PAPERS[P.paper].label} · 총 ${sheetCount(P)}장${r ? ` · ${r.length}쪽 (전체 ${S.sizes.length}쪽 중)` : ` · 전체 ${S.sizes.length}쪽`}`;
    return;
  }
  try {
    const res = await composeFor(P, true);
    if (gen !== pvGen) return;
    const doc = await loadPdf(res.bytes);
    try { // 그리다 실패해도 문서는 닫음
      const page = await doc.getPage(1);
      if (gen !== pvGen) return;
      const wrap = $('#pd-preview-wrap');
      const vp1 = page.getViewport({ scale: 1 });
      const fit = Math.min((wrap.clientWidth - 40) / vp1.width, (wrap.clientHeight - 40) / vp1.height);
      const dpr = window.devicePixelRatio || 1;
      const c = $('#pd-preview');
      const vp = page.getViewport({ scale: fit * dpr });
      if (pvTask) pvTask.cancel(); // 아직 그리는 옛 미리보기는 멈춤 (같은 캔버스에 두 번 그리지 않게)
      c.width = vp.width; c.height = vp.height;
      c.style.width = vp.width / dpr + 'px';
      c.style.height = vp.height / dpr + 'px';
      const task = pvTask = renderPage(page, c, fit * dpr);
      try { await task.promise; } finally { if (pvTask === task) pvTask = null; }
    } finally { doc.loadingTask.destroy(); }
    if (gen !== pvGen) return; // 그 사이 설정이 바뀜 → 옛 용지 이름·크기를 적지 않음
    const paper = PAPERS[P.paper];
    const land = res.sheetMm.w > res.sheetMm.h;
    info.textContent = `${paper.label} ${land ? '가로' : '세로'} (${res.sheetMm.w}×${res.sheetMm.h}mm) · 총 ${sheetCount(P)}장 · 첫 장 미리보기`;
  } catch (err) {
    if (gen === pvGen) info.textContent = '미리보기 오류: ' + err.message;
  }
}

function openPrintDialog() {
  if (!S.pdf) return;
  syncPrintUI();
  fillPrinterSelect($('#pd-printer')).then(() => showPrinterMedia($('#pd-media')));
  dlg.showModal();
  onPrintDialogOpen();
  schedulePreview();
}

/** system=true: 맥/윈도우 인쇄 창을 띄움, 아니면 프린터의 A4/B4 용지로 바로 */
async function doPrint(opts, system = false) {
  await busy(`${PAPERS[opts.paper].label} 인쇄 준비 중…`, async () => {
    try {
      const tc = performance.now();
      const res = await composeFor(opts);
      const composeMs = Math.round(performance.now() - tc);
      if (system) {
        $('#busy-msg').textContent = '인쇄 창 여는 중…';
        const r = await native.printPdf({ bytes: res.bytes, paper: opts.paper, widthMm: res.sheetMm.w, heightMm: res.sheetMm.h, dpi: 300 });
        if (!r.ok && r.error && !/cancel/i.test(r.error)) toast('인쇄 실패: ' + r.error, true, 5000);
        else if (r.preview === 'open') {
          const perm = /-1743|not allowed|허용|권한/i.test(r.why || '') ? ' (시스템 설정 › 개인정보 보호 › 자동화에서 "수업 PDF → 미리보기"를 켜면 인쇄 창까지 바로 떠요)' : (r.why ? ` (이유: ${r.why})` : '');
          toast('미리보기에서 열었어요 — ⌘P 로 인쇄하세요' + perm, false, 9000);
        }
        else if (r.preview) toast('미리보기 인쇄 창이에요 — 용지가 PDF 크기에 맞춰 골라져 있어요', false, 4000);
        return;
      }
      $('#busy-msg').textContent = '프린터로 보내는 중…';
      await sendToPrinter({ bytes: res.bytes, sheetMm: res.sheetMm, paper: opts.paper, title: stem(S.name || '잉크오버'), composeMs });
    } catch (err) { console.error(err); toast('인쇄 준비 실패: ' + err.message, true, 5000); }
  });
}

async function savePrinted(opts) {
  const tag = `${PAPERS[opts.paper].label.replace(/\s.*/, '')}${opts.nUp === 2 ? '_2쪽모아' : ''}`;
  const target = await native.savePdfDialog((S.path || '문서').replace(/\.pdf$/i, '') + `_${tag}.pdf`);
  if (!target) return;
  await busy('PDF 만드는 중…', async () => {
    try {
      const res = await composeFor(opts);
      await native.writeFile(target, res.bytes);
      toast(`${PAPERS[opts.paper].label} 용지용 PDF를 저장했어요`);
    } catch (err) { toast('저장 실패: ' + err.message, true, 5000); }
  });
}

async function openPrinted(opts) {
  await busy('PDF 만드는 중…', async () => {
    try {
      const res = await composeFor(opts);
      const err = await native.openTempPdf(res.bytes, `${stem(S.name || '문서')}_${PAPERS[opts.paper].label}`);
      if (err) toast('열기 실패: ' + err, true);
    } catch (err) { toast('실패: ' + err.message, true, 5000); }
  });
}

async function quickPrint(paper) {
  if (!S.pdf) return;
  const opts = { ...P, paper, range: 'all' };
  const printer = await currentPrinter();
  const r = await native.confirm({
    message: `${PAPERS[paper].label} 용지로 ${sheetCount(opts)}장 인쇄할까요?`,
    detail: `${printSummary(printer)}\n${opts.nUp === 2 ? '한 장에 2쪽 모아찍기' : '한 장에 1쪽'} · ${opts.includeInk ? '필기 포함' : '필기 빼고'}${opts.whiteoutCovers ? ' · 테이프 가린 곳 흰색' : ''}`,
    buttons: ['인쇄', '인쇄 설정…', '취소'],
  });
  if (r === 2) return;
  P.paper = paper;
  savePrint();
  if (r === 1) return openPrintDialog();
  doPrint(opts);
}

// ================= 수업 모드 =================
async function startClass() {
  if (!gate('classmode')) return;
  await flushAnn();
  enterClassMode();
}
// 앱 업데이트로 다시 켜졌을 때: 수업 모드를 같은 자리로 다시 켬
if (native.onRestoreClass) native.onRestoreClass(async (st) => {
  if (!S.pdf || isClassMode()) return;
  window.__cmRestoring = true;
  await startClass();
  await new Promise((r) => setTimeout(r, 200));
  classRestore(st);
  setTimeout(() => { window.__cmRestoring = false; }, 2000);
  toast('업데이트 뒤 수업 모드를 이어서 켰어요', false, 3000);
});
document.addEventListener('classmode-exit', () => {
  const page = exitClassMode();
  setTool(S.tool);
  if (page !== undefined) {
    // 아이패드: 보기 화면 배치가 네이티브에 닿기 전에 보낸 이동은 수업 모드 배치 기준 → 1쪽으로 튐. 배치 뒤에 (11/15)
    // 수업 화면은 배치가 닿을 때까지 남아 있으므로(깜빡임 11/25) 그 전엔 옮기지 않음 — 펜 막대 자리를 못 재 54pt 어긋난 자리로 갔다가 한 장면 뒤 다시 옮겨졌음
    const done = classResumed();
    if (done && done.then) done.then(() => { if (!document.getElementById('classmode') || document.getElementById('classmode').hidden) scrollToPage(page); });
    else scrollToPage(page);
  }
  annChanged(null);
});

// ================= 명령 =================
// 쪽 목록 켜기·끄기 (위 막대 단추 · \\ 키와 같음) — 단추에 지금 상태 표시
export function toggleSide(on) {
  const hide = on === undefined ? !document.body.classList.contains('no-side') : !on;
  document.body.classList.toggle('no-side', hide);
  syncSideBtn();
  window.dispatchEvent(new Event('resize'));
}
function syncSideBtn() { for (const b of document.querySelectorAll('[data-act="side"]')) { const on = !document.body.classList.contains('no-side'); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); b.title = on ? '쪽 목록 끄기 (\\)' : '쪽 목록 켜기 (\\)'; } }
new MutationObserver(syncSideBtn).observe(document.body, { attributes: true, attributeFilter: ['class'] });
const actions = {
  side: () => toggleSide(),
  memo: () => toggleViewMemo(),
  noterec: () => noteRecPanel(),
  open: openDialog,
  newnote: () => window.__newNote && window.__newNote.open(),
  bookmark: () => toggleBm([S.current]),
  pagegrid: () => toggleGrid(),
  addpage: (b) => (b && b.nodeType === 1 ? openAddPage(b) : addPaperPage()), // 단추 → 쪽 추가 창(종이·크기·자리·장 수), 그 밖(끝에서 더 끌기) → 같은 종이 한 쪽
  capture: async () => { if (!S.pdf) return; const { startCapture } = await import('./capture.mjs'); startCapture({ printableBytes, narrowDoc }); },
  photo: (b) => openPhotoPop(b || document.querySelector('[data-act=photo]')),
  link: async () => { const { startLink } = await import('./linkbtn.mjs'); startLink(); },
  clearpage: () => askClear(S.selected.size > 1 ? 'sel' : 'page'),
  save: savePdf,
  export: exportInk,
  undo, redo,
  'covers-toggle': toggleAllCovers,
  detect: () => { if (gate('detect')) detectProblems(); },
  collect: () => (isCollectOpen() ? closeCollect() : openCollect()), // 잠금은 openCollect 안에서
  settings: () => openSettings(),
  recordings: () => openPlayer(),
  'print-a4': () => quickPrint('A4'),
  'print-b4': () => quickPrint('B4'),
  print: openPrintDialog,
  classmode: startClass,
  merge: () => native.mergeWindows(),
  present: () => openPresentMenu($('[data-act=present]')),
  'zoom-in': () => zoomBy(1.2),
  'zoom-out': () => zoomBy(1 / 1.2),
  'zoom-fit': zoomFitToggle, // 누를 때마다 폭 맞춤 ↔ 쪽 맞춤
  study: () => { if (gate('study')) openStudy(); },
  labeltape: () => { if (document.body.classList.contains('labeling') || gate('labeltape')) labelTape(); },
  ocr: () => import('./search.mjs').then((M) => M.ocrWholeDoc()),
  driveimport: () => window.__drive && window.__drive.open(), // 첫 화면 '굿노트·노타빌리티에서 가져오기…'
};

// ---------- 빈 곳 꾹(아이패드 손가락) · 오른쪽 클릭(맥) 메뉴 (11/25) ----------
// 붙여넣기 · 다음에 새 쪽 · 쪽 추가… · 사진 넣기 · 북마크 · 쪽 목록
let pageMenuEl = null, pageMenuAt = 0;
function closePageMenu() { if (pageMenuEl) { pageMenuEl.remove(); pageMenuEl = null; document.removeEventListener('pointerdown', pageMenuOutside, true); } }
function pageMenuOutside(e) { if (pageMenuEl && !pageMenuEl.contains(e.target)) closePageMenu(); }
on('pagemenu', ({ x, y }) => {
  closePageMenu();
  pageMenuAt = performance.now();
  if (!S.pdf || document.querySelector('dialog[open], #classmode:not([hidden])')) return;
  const at = pagePointAt(x, y);
  if (!at) return;
  const m = document.createElement('div');
  m.className = 'popover page-ctx pop pp';
  m.setAttribute('role', 'menu');
  // 앵커(쪽 추가·사진 창이 이 자리에 뜨게)
  const anchor = document.createElement('span');
  Object.assign(anchor.style, { position: 'fixed', left: x + 'px', top: y + 'px', width: '1px', height: '1px' });
  const item = (label, fn, dis) => {
    const b = document.createElement('button');
    b.className = 'btn sm';
    b.textContent = label;
    b.disabled = !!dis;
    b.onclick = (e) => { e.stopPropagation(); closePageMenu(); document.body.appendChild(anchor); try { fn(); } finally { setTimeout(() => anchor.remove(), 10000); } }; // 쪽 추가·사진 판이 늦게 자리 잡아도 기준점이 남게
    m.appendChild(b);
  };
  const bm = !!(S.ann[at.i] && S.ann[at.i].bm);
  // (12/07) 우리 필기를 방금 복사했으면 그것을, 아니면(또는 다른 앱에 다녀왔으면) 클립보드의 사진을 이 자리에
  item('붙여넣기', async () => {
    const ink = () => { if (S.tool !== 'lasso') setTool('lasso'); pasteAt(at.i, at.nx, at.ny); };
    if (hasClipboard() && !sysClipMaybeNewer()) return ink();
    const n = await pasteSystemImage({ i: at.i, nx: at.nx, ny: at.ny });
    if (n > 0) return;
    if (hasClipboard()) return ink();
    toast(n < 0 ? '클립보드를 읽지 못했어요 — 붙여넣기를 허용해 주세요' : '클립보드에 붙여넣을 것이 없어요', n < 0);
  });
  item('다음에 새 쪽', () => { S.current = at.i; addPaperPage(); });
  item('쪽 추가…', () => { S.current = at.i; openAddPage(anchor); });
  item('사진 넣기…', () => { S.current = at.i; openPhotoPop(anchor); });
  item(bm ? '북마크 빼기' : '북마크', () => toggleBm([at.i]));
  item('쪽 목록', () => toggleGrid());
  Object.assign(m.style, { position: 'fixed', left: '0px', top: '0px', zIndex: '9000', display: 'flex', flexDirection: 'column', gap: '2px', padding: '6px' });
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  const left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2));
  const top = y - r.height - 14 > 8 ? y - r.height - 14 : Math.min(innerHeight - r.height - 8, y + 14);
  Object.assign(m.style, { left: left + 'px', top: top + 'px' });
  pageMenuEl = m;
  setTimeout(() => document.addEventListener('pointerdown', pageMenuOutside, true), 0);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') closePageMenu(); }, true);
on('docloaded', closePageMenu); on('docclosed', closePageMenu); // 탭 전환(⌘1)·메뉴 막대로 열기·쪽 편집 되돌리기 뒤엔 꾹 누른 쪽 번호가 다른 쪽을 가리킴
{ // 아이패드: 문서 위 손가락 터치는 웹에 안 옴(네이티브가 __fingerTap1 로 알림) → 메뉴 밖 터치가면 닫음 (11/25 검토)
  const ft1 = window.__fingerTap1;
  window.__fingerTap1 = (x, y) => {
    if (pageMenuEl && !pageMenuEl.contains(document.elementFromPoint(x, y))) { closePageMenu(); return true; }
    // 펜 설정·즐겨찾는 펜·⋯ 메뉴 등 떠 있는 판도 문서 위 손가락 터치로 닫음 (웹의 '바깥 누름'이 아이패드 문서 위에선 안 옴 — 11/25 검토)
    // 네이티브는 화면 어디든(웹 단추 위도) 한 손가락 터치을 알림 → 문서(쪽·수업 판) 위 터치일 때만 (단추를 다시 눌러 닫으면 닫혔다 다시 열리던 것)
    if (popoverOpen && popoverOpen()) { const t = document.elementFromPoint(x, y); if (t && t.closest('#viewer, #cm-stage') && !t.closest('.ink-pop')) { try { closePopover(); } catch {} return true; } }
    return ft1 ? ft1(x, y) : false;
  };
}
addEventListener('nd-scroll', () => { if (performance.now() - pageMenuAt > 400) closePageMenu(); }); // 아이패드: 꾹 누른 손으로 그대로 끌어 넘기면 메뉴 닫음
{ const vw = document.getElementById('viewer'); if (vw) vw.addEventListener('scroll', closePageMenu, { passive: true }); }

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.closest('.side-tools')) return;
  const fn = actions[b.dataset.act];
  if (fn) fn(b);
});

document.addEventListener('keydown', (e) => {
  if (dlg.open) return;
  if (document.querySelector('dialog.nn-dlg[open], dialog.drv-dlg[open], dialog.clr-dlg[open], dialog.sw-dlg[open], .nn-ask')) return; // 새 노트·드라이브 창 뒤 문서에 단축키(지우기·되돌리기)가 가지 않게
  if (isCollectOpen() && e.key === 'Escape') { closeCollect(); return; }
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"], dialog[open], .ios-modal')) return; // 설정 창 등이 열려 있을 때 뒤 문서에 단축키(e = 지우개, 숫자 = 색, Delete…)가 먹던 것 (11/25 검토)
  const k = e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && (k === 'z' || k === 'Z') && !e.shiftKey) { e.preventDefault(); return undo(); }
  if (ctrl && (k === 'y' || k === 'Y' || ((k === 'z' || k === 'Z') && e.shiftKey))) { e.preventDefault(); return redo(); }
  if (isClassMode()) { if (classKey(e)) e.preventDefault(); return; }
  if (ctrl && (k === 'o' || k === 'O') && native.platform !== 'darwin') { e.preventDefault(); return openDialog(); } // 맥은 파일 메뉴(⌘O)
  if (ctrl && (k === 'n' || k === 'N') && !e.shiftKey && window.__newNote) { e.preventDefault(); return window.__newNote.open(); } // 새 노트
  if (!S.pdf) return;
  if (ctrl && (k === 'f' || k === 'F')) { e.preventDefault(); const j = $('#jump'); j.focus(); j.select(); return; }
  if (ctrl && (k === 's' || k === 'S')) { e.preventDefault(); return savePdf(); }
  if (ctrl && (k === 'd' || k === 'D') && !e.shiftKey) { e.preventDefault(); return toggleBm([S.current]); } // 북마크 (11/19)
  if (ctrl && (k === 'c' || k === 'C') && hasSelection() && !window.getSelection().toString()) { e.preventDefault(); copySelection(); return toast(`필기를 복사했어요 · 다른 쪽에서 ${key('⌘V')}`); }
  if (ctrl && (k === 'v' || k === 'V') && hasClipboard() && !sysClipMaybeNewer()) { e.preventDefault(); if (S.tool !== 'lasso') setTool('lasso'); return pasteHere(); }
  if (ctrl && (k === 'p' || k === 'P')) {
    e.preventDefault();
    // 아이패드: 바로 인쇄(프린터 목록·printDirect)가 없음 → 인쇄 단추와 같은 공유 시트(에어프린트)로 (ios-native 가 이 클릭을 받음)
    if (native.platform === 'ios') { const b = document.querySelector('[data-act="print"]'); if (b) b.click(); return; }
    return openPrintDialog();
  }
  if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); return zoomBy(1.2); }
  if (ctrl && k === '-') { e.preventDefault(); return zoomBy(1 / 1.2); }
  if (ctrl && k === '0') { e.preventDefault(); return zoomFitToggle(); } // 폭 맞춤 ↔ 쪽 맞춤
  if (k === 'F5' || (ctrl && k === 'Enter')) { e.preventDefault(); return startClass(); }
  if (ctrl || e.altKey) return;
  if (k === 'Escape' && (popoverOpen() || hasSelection())) { closePopover(); clearSelection(); return; }
  if ((k === 'Delete' || k === 'Backspace') && hasSelection()) { e.preventDefault(); return deleteSelection(); }
  if ((k === 'j' || k === 'J') && toggleViewMemo()) return;
  // [ ] : 지금 도구 굵기·지우개 크기 (포토샵처럼)
  if (k === '[' || k === ']') { if (bumpSize(S.tool, k === ']' ? 1 : -1)) { e.preventDefault(); sizeToast(S.tool); } return; }
  const tools = { v: 'select', p: 'pen', h: 'hl', e: 'eraser', s: 'lasso', l: 'laser', k: 'vanish', r: 'region', y: 'fn', u: 'tape' };
  const t = tools[k.toLowerCase()];
  if (t) return setTool(t);
  if (k >= '1' && k <= '8' && (S.tool === 'pen' || S.tool === 'hl' || S.tool === 'fn' || S.tool === 'tape')) { const f = favColors(S.tool === 'fn' ? 'pen' : S.tool); if (f[+k - 1]) return setColor(f[+k - 1]); }
  // 넘기기 키: 스페이스(⇧ 위로)·PageUp/Down·방향키·Home/End — 펜 획·단추 클릭 뒤에도 (#viewer 초점과 상관없이)
  if (navTarget(e)) {
    if (k === ' ' || k === 'Spacebar') {
      // 스페이스: 짧게 터치 = 한 화면 내리기(뗄 때), 누른 채 끌기 = 손 (떼면 원래 도구)
      e.preventDefault(); // 방금 누른 단추가 또 눌리지 않게
      if (!e.repeat && !spaceKey) { spaceKey = { t: Date.now(), shift: e.shiftKey }; setSpaceHand(true); }
      return;
    }
    if (!e.shiftKey && viewKey(k)) { e.preventDefault(); return; }
  }
});
/** 넘기기 키를 문서가 받을 자리인가 (글 칸·고르기 상자·창 안이면 아님) */
function navTarget(e) {
  const t = e.target;
  if (!t || !t.closest) return true;
  return !t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], dialog, .ink-pop, .lego-panel, #study:not([hidden]), #collect:not([hidden])');
}
let spaceKey = null;
const spaceEnd = (scroll) => {
  if (!spaceKey) return;
  const s = spaceKey;
  spaceKey = null;
  const panned = spacePanned();
  setSpaceHand(false);
  if (scroll && !panned && Date.now() - s.t < 450 && S.pdf && !isClassMode()) viewKey(' ', s.shift);
};
document.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Spacebar') { if (spaceKey) e.preventDefault(); spaceEnd(true); } });
addEventListener('blur', () => spaceEnd(false));
// 도구 막대·도구 칸·쪽 목록 단추는 눌러도 초점을 갖지 않음 → 스페이스·방향키가 문서로 감 (방금 누른 단추가 스페이스로 또 눌리던 것)
document.addEventListener('mousedown', (e) => {
  const t = e.target;
  if (e.button !== 0 || !t || !t.closest) return;
  const b = t.closest('button, .tool, [data-act]');
  if (!b || b.closest('dialog, [draggable="true"], input, select, textarea, label, [contenteditable="true"]')) return;
  e.preventDefault();
  // 초점을 안 옮기니, 예전처럼 다른 곳(찾기 칸 등)에 있던 초점은 직접 풂 — 같은 묶음 안 단추면 그대로
  const a = document.activeElement, box = b.closest('.lego-gpop, .ink-pop, .memo-box, .popover');
  if (a && a !== document.body && a.blur && !(box && box.contains(a))) a.blur();
}, true);

// 끌어다 놓기로 열기
let dragDepth = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; document.body.classList.add('drag-over'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('drag-over'); } });
const OFFICE_FILE = /\.(pptx?|ppsx?|potx?|key|docx?|dotx|rtf|pages)$/i;
addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => {
  dragDepth = 0;
  document.body.classList.remove('drag-over');
  const all = [...(e.dataTransfer.files || [])];
  // 사진은 놓은 자리의 쪽에 넣음 (문서가 열려 있을 때)
  if (S.pdf && all.some(isImageFile) && !all.some((x) => /\.pdf$/i.test(x.name))) { e.preventDefault(); dropImages(all, e.clientX, e.clientY); return; }
  const fs = all.filter((x) => /\.pdf$/i.test(x.name) || OFFICE_FILE.test(x.name)); // PPT·워드는 본체가 PDF 로 바꿔서 엶
  if (!fs.length) return;
  e.preventDefault();
  const ps = fs.map((f) => native.pathForFile(f));
  if (ps.some((p) => OFFICE_FILE.test(p)) && native.openPaths) { native.openPaths(ps); return; }
  openPaths(ps);
});

// 닫기
native.onRequestClose(async () => {
  if (native.closeBusy) native.closeBusy('save'); // 저장하는 동안 메인이 3초 만에 닫지 않게 (최대 20초)
  if (window.__closeDelay) await new Promise((r) => setTimeout(r, window.__closeDelay)); // 시험: 느린 저장 흉내
  const saved = await flushAnn();
  if (saved === false && !S.dirty) {
    if (native.closeBusy) native.closeBusy('ask');
    const r = await native.confirm({
      message: '필기가 저장되지 않았어요.',
      detail: '지금 닫으면 마지막으로 저장된 뒤에 쓴 필기가 없어질 수 있어요. 저장 공간이나 폴더 권한을 확인한 뒤 다시 닫아 주세요.',
      buttons: ['닫지 않기', '그래도 닫기'],
    });
    if (r !== 1) { native.closeCancel && native.closeCancel(); return; }
  }
  if (S.dirty) {
    if (native.closeBusy) native.closeBusy('ask');
    const r = await native.confirm({
      message: '쪽 편집 내용을 저장하지 않았어요.',
      detail: '닫기 전에 저장할까요? (필기는 자동으로 저장돼요)',
      buttons: ['저장', '저장 안 함', '취소'],
    });
    if (r === 2 || (r === 0 && !(await savePdf()))) { native.closeCancel && native.closeCancel(); return; }
  }
  native.closeNow();
});
// 메인이 보낸 열기: 탭(tabs.mjs)이 그 열기가 끝날 때까지 기다릴 수 있게 기억
let lastOpen = null;
native.onOpenPath((p) => { const pr = openPath(p); lastOpen = { p, pr }; return pr; });
if (native.onMainToast) native.onMainToast((m, err, ms) => { if (m) toast(m, err, ms); else { const t = document.getElementById('toast'); if (t) t.classList.remove('show'); } });
// 점검용 자동 문제 찾기 (설치 점검 때만 메인이 보냄)
native.onAutotest(async () => {
  for (let k = 0; k < 120 && !S.pdf; k++) await new Promise((r) => setTimeout(r, 500));
  if (!S.pdf) return;
  const t0 = Date.now();
  await detectProblems(S.sizes.map((_, i) => i));
  native.debugResult({ name: S.name, ms: Date.now() - t0, note: lastDetectNote, pages: S.ann.map((a) => a.regions.map((r) => r.n || 0)), boxes: S.ann.map((a) => a.regions.map((r) => [r.x, r.y, r.w, r.h].map((v) => +v.toFixed(3)))) });
});
// 애플펜슬 더블탭: 지우개 ↔ 마지막에 쓴 쓰기 도구(펜·형광펜·함수 그리기)
// 손가락·펜슬 동작 (설정 '손가락·펜슬 동작'): 애플펜슬 두 번 터치도 여기로
setGestureRunner((a) => {
  if (a === 'undo') { undo(); toast('되돌리기', false, 700); return; }
  if (a === 'redo') { redo(); toast('다시 실행', false, 700); return; }
  if (isClassMode()) { const n = classGesture(a); if (n) toast(n, false, 800); return; }
  if (!S.pdf && a !== 'eraser') return;
  if (a === 'eraser') {
    if (S.tool === 'eraser') { const t = lastInk(); setTool(t); toast(INK_NAMES[t], false, 900); }
    else { setTool('eraser'); toast('지우개', false, 900); }
  } else if (a === 'covers') toggleAllCovers();
  else if (a === 'laser') { setTool(S.tool === 'laser' ? lastInk() : 'laser'); toast(S.tool === 'laser' ? '레이저' : INK_NAMES[S.tool] || '펜', false, 800); }
  else if (a === 'hand') { setTool(S.tool === 'select' ? lastInk() : 'select'); toast(S.tool === 'select' ? '선택 도구' : INK_NAMES[S.tool] || '펜', false, 800); }
  else if (a === 'next' || a === 'prev') scrollToPage(Math.max(0, Math.min(S.sizes.length - 1, S.current + (a === 'next' ? 1 : -1))), true);
  else if (a === 'fit') { zoomFit(); toast('화면 맞춤', false, 800); }
});
native.onPencilDoubleTap(() => { runGesture('pencil2'); });

// ================= 시작 =================
if (native.platform === 'darwin') {
  // 맥: 단축키 표기를 ⌘ 로
  document.body.classList.add('mac');
  for (const el of document.querySelectorAll('[title]')) el.title = el.title.replace(/Ctrl ?\+? ?/g, '⌘');
  const cm = document.querySelector('[data-act=classmode]');
  cm.title = '수업 모드 (⌘↩ 또는 F5)';
  for (const el of document.querySelectorAll('.side-hint')) el.textContent = el.textContent.replace('Ctrl/Shift+클릭', '⌘/Shift+클릭');
}
loadPrefs();
document.body.classList.add('no-doc');
// 보기·수업 모드 기본값 (설정)
applyProfile();
// 사진 테이프 무늬 읽어 두기 (다 읽히면 열린 문서 판서를 다시 그림)
onTapeImgs(() => { if (!S.pdf) return; redrawInkAll(); classRefresh(); });
// 사진·스티커 그림이 다 읽히면 다시 그림 (여러 장이 한꺼번에 읽혀도 한 번만)
{ let t = 0; DOC_IMG_HOOK.loaded = () => { clearTimeout(t); t = setTimeout(() => { if (!S.pdf) return; redrawInkAll(); classRefresh(); window.dispatchEvent(new Event('docimg-loaded')); }, 30); }; }
loadTapeImgs();
// 아이패드: 네이티브 문서 화면 (플러그인이 있으면) — 문서를 열기 전에 켜 둠
ndInit().then((on) => { if (on) console.log('[ndoc] 네이티브 문서 화면 켬'); });
// 인앱 결제: App Store 판매 빌드에서만 잠금 켜짐 (store.mjs)
import('./store.mjs').then((M) => M.storeInit()).then(() => import('./review.mjs')).catch(() => {});
setTool('pen');
buildPrintDialog();
setupCollect({ openPath: (p) => openPaths([p]) });
setupSettings();
if (native.onOpenRecordings) native.onOpenRecordings(() => openPlayer());
// 여러 창일 때 "탭으로 합치기" 버튼
// 창이 둘 이상일 때만 '창 모으기' (다른 창 문서를 이 창 파일 탭으로)
native.onWinCount((n) => { const b = $('[data-act=merge]'); if (b) b.hidden = !(n > 1 && native.platform !== 'ios'); });
native.winCount().then((n) => { const b = $('[data-act=merge]'); if (b) b.hidden = !(n > 1 && native.platform !== 'ios'); });
setupJump();
setupPresent();
showRecent();
// 첫 화면 '굿노트·노타빌리티에서 가져오기…': 아이패드는 보관함 가져오기가 있어 숨김, 드라이브 연동이 없는 곳도 숨김
{ const b = $('#welcome [data-act=driveimport]'); if (b) b.hidden = native.platform === 'ios' || !native.driveList; }
native.getInitialPath().then((p) => p && openPath(p));
// 손가락 터치(아이패드 ios-native 가 부름): 테이프 떼기/붙이기 · 가림막 열기 (굿노트처럼 손가락으로 터치)
window.__cpTapAt = (x, y) => { const r = classTapAt(x, y); return r == null ? viewerTapAt(x, y) : r; };
// 테이프 복습 단추의 '오늘 할 수'
{ let t = 0; const later = () => { clearTimeout(t); t = setTimeout(studyBadge, 400); }; on('docloaded', later); on('ann', later); setInterval(studyBadge, 10 * 60 * 1000); }
window.__app = { goPage: (i) => scrollToPage(i), annChanged: (p) => annChanged(p), INK, jump, P, doPrint, S, printableBytes, composeStats: () => lastCompose, cleanStats: () => lastClean, narrowDoc, rasterCount: () => rasterCount, makeWorksheet, openWorksheetDialog, openPath, actions, pageOps, setTool, loadDoc, detectProblems, composeFor, flushAnn, startClass, openPrintDialog, undo, redo, closeDoc, _showUpdate, annText, viewMem, lastOpen: () => lastOpen, lastOpenT: () => lastOpenT }; // 점검용
setupConnector(window.__app); // Claude 커넥터
setupWorksheet(window.__app);
if (native.onOpenWorksheet) native.onOpenWorksheet(() => openWorksheetDialog());
setupUpdate(); // 새 버전 알림 (업데이트 버튼)
