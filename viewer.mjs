// 일반 보기: 페이지 연속 스크롤, 판서·지우개·가림막·문제영역 입력
import { S, $, emit, on, renderPage, drawStrokes, drawStroke, pushUndo, annChanged, currentColor, currentWidth, uid } from './core.mjs';
import { inRect, clampRect } from './lib/geometry.mjs';
import { toggleTapeAt, appendSafe, ORDER, REPLAY, tapeHiddenSet, inkOrder } from './lib/ink.mjs';
import { laserAt } from './laser.mjs';
import { attachVanish, vanishClear } from './vanish.mjs';
import { captureStroke, captureErase, captureLasso } from './ink/input.mjs';
import { scribbleErase } from './lib/scribble.mjs';
import { openSelection, clearSelection, pasteInto, editShape, selectIdx } from './ink/selection.mjs';
import { INK, ERASER_SIZES } from './core.mjs';
import { makeTip } from './hover.mjs';
import { ND, nd, ndRegister, ndLayout, ndInk, ndView, ndVisible, ndGate, itemOps, ndTakeDropped, ndKnownEmpty } from './nativedoc.mjs';
// W2 입력 구역 (필기·고르기)
import { abortStroke } from './ink/input.mjs';
import { isSwallowed } from './ink/util.mjs';
import { pointInPoly } from './lib/ink.mjs';
import { pushUndoEntry, clonePage } from './core.mjs';
import { perfCount } from './lib/dom.mjs';

const viewer = $('#viewer');
const pagesEl = $('#pages');
const MAX_PIXELS = 14e6;
// ---------- 쪽 배치는 고정, 확대는 변형으로 (굿노트처럼) ----------
// 쪽 크기는 '배치 배율' Zb(폭 맞춤)로 한 번만 정하고, 보이는 배율 S.zoom 은 #pages 의 CSS scale(S.zoom/Zb) 로.
// #sizer 가 변형된 크기만큼 자리를 잡아 스크롤 범위를 맞춤 → 확대·축소할 때 쪽들을 다시 배치하지 않아 끊기지 않음
const sizer = document.createElement('div');
sizer.id = 'sizer';
pagesEl.before(sizer);
sizer.appendChild(pagesEl);
let Zb = 1, pagesW = 0, pagesH = 0;
const zs = () => S.zoom / Zb;
function applyScale() {
  perfCount('applyScale');
  // 옆으로 넘기기 + 화면 맞춤: 한 장씩 착 붙게 (확대하면 자유롭게)
  viewer.classList.toggle('snap', viewDir === 'h' && Math.abs(S.zoom / (Zb || S.zoom) - 1) < 0.02);
  const s = zs();
  pagesEl.style.transform = Math.abs(s - 1) < 1e-4 ? '' : `scale(${s})`;
  pagesEl.style.setProperty('--zs', String(s));
  pagesEl.style.setProperty('--iz', String(1 / s)); // 손잡이·번호표 등은 확대해도 화면에서 같은 크기 (styles.css)
  sizer.style.width = Math.ceil(pagesW * s) + 'px';
  sizer.style.height = Math.ceil(pagesH * s) + 'px';
}
/** 쪽 크기를 배치 배율로 다시 (문서를 열 때·창 크기가 바뀔 때만) */
function relayoutBase(keep = false) {
  Zb = fitZoom();
  S.sizes.forEach((s, i) => {
    const el = pageEls[i];
    el.style.width = Math.round(s.w * Zb) + 'px';
    el.style.height = Math.round(s.h * Zb) + 'px';
  });
  pagesEl.style.minHeight = viewDir === 'h' ? viewer.clientHeight + 'px' : ''; // 옆으로 넘기기: 쪽을 세로 가운데에
  // 옆으로 넘기기 (굿노트처럼): 쪽마다 화면 폭만 한 칸 — 쉴 때는 한 장만 보이고, 끌면 다음 장이 간격을 두고 들어옴
  // 쪽 자리는 늘 정수 px 로 (가운데 맞춤을 브라우저에 맡기면 폭 차이가 홀수일 때 x.5 에 놓임).
  // 아이패드 네이티브 문서 화면에는 정수 자리(offsetLeft/Top)를 넘기므로, 반 픽셀이 남으면 쪽 그림·확정 획이 펜 자리보다 0.5pt×배율만큼 옆에 그려졌음
  // (11/15 기기 기록: 1.77배에서 모든 획이 오른쪽으로 0.89pt — 쪽 폭이 제각각인 스캔 책)
  const PW = S.sizes.map((s) => Math.round(s.w * Zb)), PH = S.sizes.map((s) => Math.round(s.h * Zb));
  const maxW = Math.max(...PW, 1), rowH = Math.max(viewer.clientHeight, ...PH);
  S.sizes.forEach((s, i) => {
    const el = pageEls[i];
    if (viewDir === 'h') {
      const sx = Math.max(24, viewer.clientWidth - PW[i]), l = Math.floor(sx / 2);
      const sy = Math.max(0, rowH - PH[i]), t = Math.floor(sy / 2);
      el.style.marginLeft = l + 'px'; el.style.marginRight = sx - l + 'px';
      el.style.marginTop = t + 'px'; el.style.marginBottom = sy - t + 'px';
    } else {
      const sx = maxW - PW[i], l = Math.floor(sx / 2);
      el.style.marginLeft = 24 + l + 'px'; el.style.marginRight = 24 + sx - l + 'px';
      el.style.marginTop = ''; el.style.marginBottom = '';
    }
  });
  pagesW = pagesEl.offsetWidth;
  pagesH = pagesEl.offsetHeight;
  applyScale();
  if (ND()) ndViewerLayout(keep);
}

// ---------- 아이패드: 네이티브 문서 화면 (nativedoc.mjs) ----------
// 쪽 배치(배치 배율 Zb 기준 pt)를 네이티브에 넘기고, 네이티브가 알려 주는 보기 위치를 #sizer 변형으로 비춤.
// 쪽 그림(미리보기·선명한 그림·타일)은 웹에서 안 그리고, 판서·가림막은 명령으로 넘김
let ndLayoutGen = 0;
function ndItems() {
  ndCheckFrames();
  return pageEls.map((el, i) => ({ id: 'p' + i, page: i, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } }));
}
/** 점검: 네이티브에 넘기는 쪽 자리(정수)와 웹이 실제로 놓은 자리가 같은가 — 다르면 그만큼 필기가 펜 자리에서 어긋남 → 진단 기록에 남김 */
function ndCheckFrames() {
  if (!window.__diagLog || !pageEls.length) return;
  try {
    const s = zs() || 1, pr = pagesEl.getBoundingClientRect();
    const step = Math.max(1, Math.floor(pageEls.length / 60));
    let worst = 0, at = -1, wx = 0, wy = 0;
    for (let i = 0; i < pageEls.length; i += step) {
      const el = pageEls[i], r = el.getBoundingClientRect();
      // 세로는 문서가 길면 재는 값이 거칠어짐(큰 수의 뺄셈) → 가로·크기만 엄격하게, 세로는 가까운 쪽(앞 60쪽)만
      const dx = (r.left - pr.left) / s - el.offsetLeft, dw = r.width / s - el.offsetWidth;
      const dy = i < 60 ? (r.top - pr.top) / s - el.offsetTop : 0;
      const d = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dw));
      if (d > worst) { worst = d; at = i; wx = dx; wy = dy; }
    }
    if (worst > 0.2) window.__diagLog(`[보기] ⚠︎ 쪽 자리 어긋남: ${at + 1}쪽 웹 자리 − 넘긴 자리 = (${wx.toFixed(2)}, ${wy.toFixed(2)})pt · 배치 배율 ${Zb.toFixed(4)}`);
  } catch { /* 점검만 */ }
}
async function ndViewerLayout(keep = false) {
  if (!ND() || !S.pdf || !pageEls.length) return;
  perfCount('ndLayout');
  const gen = ++ndLayoutGen;
  ndScaled = false;
  const st = await ndLayout('viewer', viewer, ndItems(), pagesW, pagesH, { minZoom: viewDir === 'h' ? 1 : ZMIN_FACTOR, maxZoom: zmax() / Math.max(0.2, Zb), keep, snap: viewDir === 'h' ? 'x' : '' });
  if (gen !== ndLayoutGen || !st) return;
  ndSyncAll(true);
  ndGate();
}
/** 보기 화면이 네이티브 화면을 다시 맡을 때 (수업 모드에서 나올 때 등) */
export function ndViewerResume() {
  if (!ND() || !S.pdf) return null;
  nd.owner = 'viewer';
  const done = ndViewerLayout(true);
  // 보이기(자리 옮기기)는 배치가 닿은 뒤에 — 먼저 보내면 수업 모드 배치가 보기 화면 자리로 옮겨져 한두 장면 보였음 (11/25 깜빡임). 배치(docSet)가 자리·보이기도 함
  const show = () => { if (nd.owner === 'viewer') ndVisible(true, viewer); };
  done.then(show, show);
  return done; // 배치가 네이티브에 닿은 뒤 (그 전에 보낸 쪽 이동은 수업 모드 배치 기준이라 엉뚱한 곳으로 감)
}
let ndScaled = false;
// 넘기는 방향: 'v' 아래로 내리기 · 'h' 옆으로 넘기기 (굿노트처럼 한 장씩 착 붙음). 수업용·공부용 설정(profiles.mjs)이 정함
let viewDir = 'v';
export const getViewDir = () => viewDir;
export function setViewDir(d) {
  d = d === 'h' ? 'h' : 'v';
  if (d === viewDir) return;
  const cur = S.current;
  viewDir = d;
  document.body.classList.toggle('dir-h', d === 'h');
  if (!S.pdf || !pageEls.length) return;
  if (io) { io.disconnect(); io = new IntersectionObserver(onIntersect, { root: viewer, rootMargin: d === 'h' ? '0px 800px' : '800px 0px' }); for (const el of pageEls) io.observe(el); }
  S.fitWidth = true;
  pageFit = false;
  relayoutBase();
  S.zoom = fitZoom();
  layout();
  requestAnimationFrame(() => scrollToPage(cur));
}
// 네이티브 문서 화면일 땐 #viewer 를 DOM 스크롤하면 안 됨 (미러가 scrollTop/Left = 0 을 가정) — 포커스·scrollIntoView 등으로 밀리면 바로 되돌림.
// 밀린 채로 두면 펜슬 획이 쓴 자리보다 위·옆에 저장됨
viewer.addEventListener('scroll', () => { if (ND() && (viewer.scrollTop || viewer.scrollLeft)) { viewer.scrollTop = 0; viewer.scrollLeft = 0; } }, { passive: true });
const ndSynced = new Map(); // 쪽 → { arr, n } 마지막으로 보낸 획 배열(같은 배열에 뒤에만 붙었으면 add 로)
// 올가미로 고른 획을 끄는 동안 숨길 획 번호 (쪽 → Set) — 그동안은 고른 획을 캔버스 한 장(ink/selection.mjs ghost)으로만 보여 줌 (11/25 끊김)
const selHide = new Map();
const shownStrokes = (i) => { const h = selHide.get(i), st = S.ann[i] ? S.ann[i].strokes : []; return h && h.size ? st.filter((_, k) => !h.has(k)) : st; };
const ndRecent = new Map(); // 쪽 → { strokes, t } 방금 add 로 보낸 획 (네이티브가 '쓴 자리와 다르게 들어감'을 알리면 고침)
/**
 * 네이티브: 방금 확정한 획이 펜으로 쓴 자리(미리 보인 선)와 다른 곳에 그려짐 (11/22 아이패드 '쓰는 동안 보이다가 떼면 사라짐 — 올가미·지우개엔 잡힘').
 * m = { id:'p3', dx, dy(화면 pt), frame:{x,y,w,h}(네이티브 쪽 칸의 웹 화면 자리), st(네이티브 보기 상태) }
 * 웹이 아는 쪽 자리(getBoundingClientRect)와 네이티브 쪽 자리가 다르면 → 방금 획을 네이티브 자리 기준으로 옮기고, 보기 상태·배치를 다시 맞춤
 */
export function ndStrokeOff(m) {
  const i = +String(m.id || '').replace(/^p/, '');
  const el = pageEls[i], f = m.frame;
  if (!el || !f || !(f.w > 0) || !(f.h > 0)) return;
  const say = window.__diagLog || console.log;
  const w = el.getBoundingClientRect();
  const d = Math.max(Math.abs(w.left - f.x), Math.abs(w.top - f.y), Math.abs(w.width - f.w), Math.abs(w.height - f.h));
  const ws = nd.state || {};
  say(`[보기] ⚠︎ 획이 쓴 자리와 다르게 들어감 (화면 ${(+m.dx).toFixed(1)}, ${(+m.dy).toFixed(1)}pt) · ${i + 1}쪽 웹 자리 ${w.left.toFixed(1)},${w.top.toFixed(1)} ${w.width.toFixed(1)}×${w.height.toFixed(1)} ↔ 네이티브 ${(+f.x).toFixed(1)},${(+f.y).toFixed(1)} ${(+f.w).toFixed(1)}×${(+f.h).toFixed(1)}`
    + ` · 웹 상태 tx=${(ws.tx || 0).toFixed(1)} ty=${(ws.ty || 0).toFixed(1)} z=${(ws.zoom || 0).toFixed(3)}${ws.live ? ' (움직이는 중)' : ''} · 네이티브 x=${m.st ? (+m.st.x).toFixed(1) : '-'} y=${m.st ? (+m.st.y).toFixed(1) : '-'} z=${m.st ? (+m.st.zoom).toFixed(3) : '-'}`
    + ` · 칸 ${Math.round(viewer.getBoundingClientRect().left)},${Math.round(viewer.getBoundingClientRect().top)} 스크롤 ${viewer.scrollLeft},${viewer.scrollTop}`);
  if (d < 1) return; // 웹·네이티브 쪽 자리가 같음 → 도형 맞춤 등 (옮기지 않음)
  // 방금 획: 웹이 잘못 안 쪽 자리(w) 기준 비율 → 네이티브 자리(f) 기준 비율로
  const rec = ndRecent.get(i), pa = S.ann[i];
  if (rec && pa && performance.now() - rec.t < 4000) {
    const fx = (x) => (x * w.width + w.left - f.x) / f.w, fy = (y) => (y * w.height + w.top - f.y) / f.h;
    let n = 0;
    for (const s of rec.strokes) {
      if (!pa.strokes.includes(s) || !Array.isArray(s.pts)) continue;
      s.pts = s.pts.map((q) => [fx(q[0]), fy(q[1]), ...q.slice(2)]);
      n++;
    }
    ndRecent.delete(i);
    if (n) { ndSynced.delete(i); annChanged(i); ndSyncPage(i, true); say(`[보기] 방금 획 ${n}개를 보인 자리로 옮김`); }
  }
  // 앞으로 쓰는 획도 맞게: 네이티브 보기 상태를 다시 받고, 쪽 크기까지 다르면 다시 배치
  if (m.st) window.__docIn('view', { ...m.st, live: false });
  const w2 = el.getBoundingClientRect();
  const d2 = Math.max(Math.abs(w2.left - f.x), Math.abs(w2.top - f.y), Math.abs(w2.width - f.w), Math.abs(w2.height - f.h));
  if (d2 >= 1) { say(`[보기] 보기 상태를 다시 받아도 ${d2.toFixed(1)}pt 어긋남 → 다시 배치`); ndViewerLayout(true); }
  else say('[보기] 보기 상태를 다시 받아 맞춤');
}
// 모든 쪽 판서를 네이티브로: 지금 보는 쪽 둘레부터 바로 보내고 나머지는 틈틈이 나눠 보냄 (12/08).
// 예전엔 1,500쪽 문서를 열 때 모든 쪽을 한 번에 보내느라 0.7초쯤 화면이 멈췄음(진단 '웹 멈춤 734ms · ndSyncFull 775').
// 기다리는 쪽에 그 전에 손대면(쓰기·지우기) ndSyncPage 가 그 쪽을 먼저 통째로 보냄 → 빠지는 획 없음
const ndPend = new Map(); // 쪽 → full
let ndPendTimer = 0;
function ndSyncAll(full) {
  if (!ND() || nd.owner !== 'viewer') return;
  const n = pageEls.length, c = Math.max(0, Math.min(n - 1, S.current || 0));
  if (n <= 40) { ndPend.clear(); for (let i = 0; i < n; i++) ndSyncPage(i, full); return; }
  for (let i = 0; i < n; i++) ndPend.set(i, full || ndPend.get(i) === true);
  const near = []; for (let d = 0; d <= 6; d++) { if (c - d >= 0) near.push(c - d); if (d && c + d < n) near.push(c + d); }
  for (const v of visible) if (!near.includes(v)) near.push(v);
  for (const i of near) if (ndPend.has(i)) ndSyncPage(i, ndPend.get(i));
  if (!ndPendTimer) ndPendTimer = setTimeout(ndPendStep, 0);
}
function ndPendStep() {
  ndPendTimer = 0;
  if (!ND() || nd.owner !== 'viewer' || !ndPend.size) { if (!ND()) ndPend.clear(); return; }
  const t0 = performance.now(), n = pageEls.length, c = S.current || 0;
  // 지금 쪽에서 가까운 순서로, 한 번에 6ms 만
  const order = [...ndPend.keys()].filter((i) => i < n).sort((a, b) => Math.abs(a - c) - Math.abs(b - c));
  if (!order.length) { ndPend.clear(); return; }
  for (const i of order) { ndSyncPage(i, ndPend.get(i)); if (performance.now() - t0 > 6) break; }
  if (ndPend.size) ndPendTimer = setTimeout(ndPendStep, 16);
}
function ndSyncPage(i, full = false) {
  if (!ND() || nd.owner !== 'viewer') return;
  if (ndPend.size && ndPend.has(i)) { if (ndPend.get(i)) full = true; ndPend.delete(i); }
  perfCount(full ? 'ndSyncFull' : 'ndSync');
  const el = pageEls[i], pa = S.ann[i];
  if (!el || !pa) return;
  if (ndTakeDropped('p' + i)) { full = true; ndSynced.delete(i); } // 네이티브에 못 갔던 쪽 (nativedoc checkInk)
  const W = el.offsetWidth, H = el.offsetHeight, diag = Math.hypot(W, H);
  const map = (x, y) => [x * W, y * H];
  const last = ndSynced.get(i);
  const st = shownStrokes(i);
  const samePrefix = () => { for (let k = 0; k < last.n; k++) if (st[k] !== last.snap[k]) return false; return true; };
  // 가림막·테이프가 있으면 새 획도 그 아래에 들어가야 해서(그리는 순서) 통째로 다시 보냄
  // 네이티브는 형광펜을 따로 층(글씨 아래)에 그리므로 새 형광펜도 끝에 붙이면 됨 — 형광펜마다 쪽 전체를 다시 보내던 것 (11/25, 3000획 쪽 18ms·2.2MB)
  const hlTail = !ORDER.hlOver && st.length && st[st.length - 1].tool === 'hl' && (!ORDER.tapeOnTop || !st.some((s) => s.tool === 'tape'));
  const plain = !pa.covers.length && (appendSafe(st) || hlTail);
  if (!full && plain && last && last.arr === st && st.length > last.n && last.covers === JSON.stringify(pa.covers) && samePrefix()) {
    // 앞 획들은 그대로고 뒤에만 붙었으면 새 획만 더함
    const add = [];
    for (let k = last.n; k < st.length; k++) add.push(...itemOps({ strokes: [st[k]], W, H, map, diag }));
    if (add.length) { ndInk('p' + i, add, true); last.nonEmpty = true; ndRecent.set(i, { strokes: st.slice(last.n), t: performance.now() }); }
    last.n = st.length; last.snap = st.slice();
    return;
  }
  const ops = itemOps({ strokes: st, covers: pa.covers, W, H, map, diag });
  // (12/03 필기 사라짐 진단) 통째로 보내는 판서에서 지난번에 보낸 획이 빠지면 — 왜 보내는지(부른 곳)를 남김. 지우기·되돌리기면 정상, 아니면 옛 판서를 보낸 것
  if (last && last.snap && window.__diagLog) {
    try {
      const keep = new Set(st);
      const gone = last.snap.filter((x) => !keep.has(x));
      if (gone.length) {
        const why = String(new Error().stack || '').split('\n').slice(2, 5).map((l) => l.trim().replace(/^at /, '').replace(/\(?[a-z]+:\/\/[^/]*\//, '(')).join(' ← ');
        window.__diagLog(`[보기] 쪽 p${i} 판서를 통째로 다시 보냄: 지난번 ${last.n}획 중 ${gone.length}획 빠짐 → ${st.length}획 · 같은 배열=${last.arr === st ? '예' : '아니오'} · 마지막 손댐 ${window.__lastInkAct || '-'} ← ${why}`);
      }
    } catch { /* 기록만 */ }
  }
  const rec = { arr: st, n: st.length, snap: st.slice(), covers: JSON.stringify(pa.covers), nonEmpty: ops.length > 0 };
  if (!ops.length && (!last || !last.nonEmpty)) { ndSynced.set(i, rec); ndKnownEmpty('p' + i); return; } // 비어 있던 쪽은 보내지 않음 (지워서 비면 보냄)
  ndInk('p' + i, ops, false);
  ndSynced.set(i, rec);
}
/** 네이티브가 알려 준 보기 위치를 DOM 에 비춤 */
let ndRelayoutFixAt = 0;
ndRegister('viewer', {
  // 네이티브에 못 간 판서 다시 (그 쪽 칸이 없었으면 배치부터)
  resync() {
    if (!ND() || nd.owner !== 'viewer' || !nd.visible) return;
    if (nd.needLayout) {
      nd.needLayout = false;
      if (performance.now() - (ndRelayoutFixAt || 0) > 2000) { ndRelayoutFixAt = performance.now(); nd.dropped.clear(); ndViewerLayout(true); return; } // 배치하면 모든 쪽을 통째로 보냄
    }
    const ids = [...nd.dropped];
    if (!ids.length) return;
    if (ids.some((id) => !/^p\d+$/.test(id))) return;
    for (const id of ids) { const i = +id.slice(1); if (pageEls[i]) ndSyncPage(i, true); }
  },
  onStrokeOff: (m) => { try { ndStrokeOff(m); } catch (e) { console.warn('strokeOff', e); } },
  onLongPress: (m) => { if (m && isFinite(m.x) && isFinite(m.y)) emit('pagemenu', { x: +m.x, y: +m.y }); }, // 빈 곳 손가락 꾹 → app.mjs 가 메뉴
  onView(st) {
    if (!pageEls.length) return;
    perfCount('onView');
    if (S.tool === 'vanish' && st.live) vanishClear(); // 아이패드: 넘기거나 확대하면 기화펜 글씨는 지움 (화면 위에 떠 있으므로)
    // 매 프레임 불리니 바뀐 것만: 배율이 그대로면 위치(transform)만 옮김 (배율이 바뀌면 손잡이·번호표 크기 등 다시 계산)
    const z = Zb * st.zoom;
    if (ndRelayoutLater && st.zoom <= 1.01 && !st.live) { ndRelayoutLater = false; setTimeout(() => window.dispatchEvent(new Event('resize')), 0); }
    if (z !== S.zoom || !ndScaled) {
      S.zoom = z;
      S.fitWidth = Math.abs(st.zoom - 1) < 0.01;
      if (S.fitWidth) pageFit = false;
      applyScale();
      ndScaled = true;
      zoomLabel();
    }
    if (viewer.scrollTop || viewer.scrollLeft) { viewer.scrollTop = 0; viewer.scrollLeft = 0; }
    sizer.style.transform = `translate(${st.tx}px, ${st.ty}px)`;
    // 지금 쪽: DOM 을 재지 않고 쪽 자리(배치 때 기억)로 계산
    let cur = S.current;
    if (viewDir === 'h') {
      const midX = (viewer.clientWidth * 0.5 - st.tx) / st.zoom;
      let best = Infinity;
      for (let i = 0; i < pageEls.length; i++) { const el = pageEls[i]; const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - midX); if (d < best) { best = d; cur = i; } }
    } else {
      const midY = (viewer.clientHeight * 0.4 - st.ty) / st.zoom;
      for (let i = 0; i < pageEls.length; i++) { const el = pageEls[i]; if (el.offsetTop <= midY && el.offsetTop + el.offsetHeight >= midY) { cur = i; break; } if (el.offsetTop > midY) { cur = Math.max(0, i - 1); break; } }
    }
    if (cur !== S.current) { S.current = cur; emit('current'); }
    if (!st.live) tip.hide();
  },
});
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (ND() && nd.owner === 'viewer' && S.pdf && nd.state.zoom <= 1.01) ndViewerLayout(true); }).observe(viewer); // 확대 중엔 자리만(nativedoc syncRect)
/** 쪽 i 의 (fx,fy) 지점이 스크롤 좌표로 어디인지 */
export function pageScrollY(i, fy = 0) { const el = pageEls[i]; return el ? sizer.offsetTop + (el.offsetTop + fy * el.offsetHeight) * zs() : 0; }
export function pageScrollX(i, fx = 0) { const el = pageEls[i]; return el ? sizer.offsetLeft + (el.offsetLeft + fx * el.offsetWidth) * zs() : 0; }
/** 화면에 보이는 쪽 크기 (확대 반영) */
const visW = (el) => el.getBoundingClientRect().width;
let pageEls = [];
let io = null;
const visible = new Set();

const dpr = () => window.devicePixelRatio || 1;

// ---------- 쪽 DOM 가상화 (P19) ----------
// 1,000쪽 문서도 쪽마다 빈 div 하나만 두고, 안쪽(img.pre·canvas.pdf·canvas.ink·div.objs)은 보일 때(IO 800px) 또는
// 안쪽을 쓰는 함수가 부를 때 만듦. 지금 쪽에서 멀어지면(±INNER_KEEP 밖, 안 보임) 안쪽을 통째로 버림 — 판서는 S.ann 에 있으니 다시 보이면 다시 그림
const INNER_KEEP = 30;
const inner = new Set(); // 안쪽을 만든 쪽 번호
/** 쪽 칸의 안쪽 요소를 (없으면) 만듦 → el */
const PBM_TIP = (window.native && window.native.platform) === 'darwin' ? '북마크 (⌘D)' : (window.native && window.native.platform) === 'ios' ? '북마크' : '북마크 (Ctrl+D)';
function ensureInner(el) {
  if (!el || el._in) return el;
  el._in = true;
  const i = +el.dataset.i;
  el.innerHTML = `<img class="pre" alt="" draggable="false"><canvas class="pdf"></canvas><canvas class="ink"></canvas><div class="objs"></div><button type="button" class="pbm" tabindex="-1" aria-label="이 쪽 북마크"><svg><use href="#i-bookmark"/></svg></button>`;
  el.lastChild.title = PBM_TIP;
  if (S.ann[i] && S.ann[i].bm) el.lastChild.classList.add('on');
  inner.add(i);
  const pv = previews.get(i);
  if (pv && pv.v === S.docVersion) { setPre(el, pv.url); el.dataset.pre = '1'; }
  if (S.ann[i]) renderObjs(i, regionsBefore(i));
  return el;
}
/** 쪽 i 앞 쪽들의 문제 상자 수 (상자 번호 매기기) */
function regionsBefore(i) { let n = 0; for (let k = 0; k < i && k < S.ann.length; k++) n += S.ann[k] && S.ann[k].regions ? S.ann[k].regions.length : 0; return n; }
/** 멀어진 쪽의 안쪽을 통째로 버림 (빈 div 로) */
function dropInner(i) {
  const el = pageEls[i];
  if (!el || !el._in || visible.has(i) || releaseLater.has(i)) return;
  const objs = $('.objs', el);
  if (objs && objs.querySelector('.sel-box, .sel-menu, .shape-dots, .drag-rect')) return; // 올가미 선택·끄는 중인 상자는 그대로
  if (liveCanvas && liveCanvas.parentNode === el) return; // 그리는 중
  const st = el._st;
  if (st.task) st.task.cancel();
  if (st.rwId) native.rwCancel([st.rwId]);
  if (st.nrId) native.nativeCancel([st.nrId]);
  el._st = { scale: 0, task: null, gen: (st.gen || 0) + 1 }; // 그리던 것은 gen 이 달라 버려짐
  dropTile(el);
  el._tileKey = null;
  const k = hiresLRU.indexOf(i);
  if (k >= 0) hiresLRU.splice(k, 1);
  for (const n of el.querySelectorAll('img')) { if (n._url) URL.revokeObjectURL(n._url); if (n._own) URL.revokeObjectURL(n._own); }
  for (const c of el.querySelectorAll('canvas')) { c.width = 0; c.height = 0; }
  el.replaceChildren();
  el._in = false;
  delete el.dataset.pre;
  inner.delete(i);
  perfCount('dropInner');
}
/** 지금 쪽에서 멀어진 쪽들 안쪽 정리 */
function trimInner() {
  if (pinching || window.__cpPinch) return;
  const c = S.current;
  for (const i of [...inner]) if (Math.abs(i - c) > INNER_KEEP) dropInner(i);
}
let trimT = 0;
on('current', () => { clearTimeout(trimT); trimT = setTimeout(trimInner, 250); });

/** keep: 아이패드 네이티브 화면의 확대·보던 자리 그대로 (쪽 추가·삭제·돌리기 등 같은 문서를 다시 올릴 때) */
export function buildPages({ keep = false } = {}) {
  pagesEl.innerHTML = '';
  pageEls = [];
  visible.clear();
  inner.clear();
  if (io) io.disconnect();
  io = new IntersectionObserver(onIntersect, { root: viewer, rootMargin: viewDir === 'h' ? '0px 800px' : '800px 0px' });
  S.sizes.forEach((_, i) => {
    const el = document.createElement('div');
    el.className = 'page';
    el.dataset.i = i;
    // 쪽 DOM 가상화(P19): 처음엔 크기만 가진 빈 칸 하나. 안쪽(미리보기·그림·판서·상자)은 보일 때 ensureInner 가 만듦
    el._st = { scale: 0, task: null, gen: 0 };
    pagesEl.appendChild(el);
    pageEls.push(el);
    io.observe(el);
  });
  if (quick && quick.path === S.path && pageEls[quick.i] && !previewUrl(quick.i)) paintPreview(ensureInner(pageEls[quick.i]), quick.bmp);
  if (S.fitWidth) S.zoom = fitZoom();
  if (!ND()) sizer.style.transform = ''; // 네이티브 화면 미러(translate)가 남아 있으면 쪽이 화면 밖으로 밀림 (기기 엔진이 못 여는 문서를 웹으로 그릴 때)
  relayoutBase(keep); // 쪽을 고친 뒤에도 확대 배율 유지 (11/20 아이패드 10 진단: 쪽 추가하면 2.39배 → 1배로 돌아감)
  lastVW = viewer.clientWidth; lastVH = viewer.clientHeight;
  rwKey = null;
  rwOpening = null;
  // 맥 기본 엔진으로 그릴 수 있으면 숨은 그리기 창에는 문서를 올리지 않음 — 정말 필요할 때(아주 크게 확대한 글자 쪽 등)만 그때 올림.
  // (창마다 파일 크기만큼 메모리를 한 벌씩 더 쓰던 것)
  if (native.rwOpen && S.bytes && !canNative()) rwEnsure().then((ok) => { if (ok) for (const i of visible) ensureRendered(i); });
  layout();
  renderAllObjs();
  startPrefetch();
  if (quick && quick.bmp) quick.bmp.close(); // 미리보기 자리에 옮겨 그렸으니(paintPreview 는 바로 복사) 비트맵은 닫음
  quick = null;
  hideQuick();
}

// ---------- 맥 기본 엔진(미리보기와 같은)으로 빨리 그리기 ----------
// 맥(맥 기본 엔진)·아이패드(CoreGraphics) 모두 화면 스레드 밖에서 쪽을 그림
const isMac = () => (window.native.platform === 'darwin' || window.native.platform === 'ios') && !!window.native.nativeRender;
let quick = null; // 문서를 읽기 전에 먼저 그려 둔 쪽 {path, i, bmp}
let rwOpening = null;
/** 숨은 그리기 창에 지금 문서를 올림 (한 번만) → 됐나 */
function rwEnsure() {
  if (rwKey) return Promise.resolve(true);
  if (!native.rwOpen || !S.bytes) return Promise.resolve(false);
  if (!rwOpening) {
    const key = `${RW}-doc${S.docVersion}`, v = S.docVersion;
    rwOpening = native.rwOpen(key, S.bytes && S.bytes.lazy ? { lazyPath: S.bytes.path } : S.bytes).then((ok) => { if (ok && S.docVersion === v) { rwKey = key; return true; } return false; }).catch(() => false);
  }
  return rwOpening;
}
let nativeBad = 0;
/** 기기 엔진이 이 파일을 못 읽는다고 이미 알 때(열 때 pdfInfo 실패): 네 번 실패를 기다리지 않고 바로 pdf.js 로. 문서를 열 때마다 다시 정함 */
export function nativeBroken(v) { nativeBad = v ? 99 : 0; }
/** 지금 문서를 디스크 파일 그대로 그릴 수 있나 (페이지 편집 전) */
const canNative = () => isMac() && nativeBad < 4 && S.path && S.nativeV === S.docVersion;
let nativeJob = 0;
async function nativeBlob(path, i, wPx, pri, onId, q, crop) {
  const id = `nr${RW}-${++nativeJob}`;
  if (onId) onId(id);
  const r = await native.nativeRender({ path, page: i, w: Math.round(wPx), pri, id, q, ...(crop ? { crop } : {}) }).catch(() => null);
  if (!r || !r.bytes) { if (r === null) nativeBad++; return null; }
  nativeBad = 0;
  return new Blob([r.bytes], { type: 'image/jpeg' });
}
/** 쪽의 한 부분만 기기 엔진으로 그린 그림 (캡처용 — export.mjs captureFast). rect: 쪽 기준 0~1, fullW: 쪽 전체 가로(px). 부분 그리기(cropRender)를 못 하는 엔진(맥 앱)이면 null → pdf.js. 못 그리면 null */
export async function regionBlob(i, rect, fullW) { return canNative() && native.cropRender ? nativeBlob(S.path, i, fullW, 'hi', null, 1, rect) : null; }
/** 쪽 띠 썸네일용 작은 그림 (아이패드 네이티브 문서 화면: 큰 미리보기를 만들지 않음) */
export async function thumbBlob(i, wPx) { return canNative() ? nativeBlob(S.path, i, wPx, 'lo') : null; }
async function nativeBitmap(path, i, wPx, pri, onId, q) {
  const b = await nativeBlob(path, i, wPx, pri, onId, q);
  return b ? createImageBitmap(b) : null;
}
/** 파일을 다 읽기 전에 첫 화면을 먼저 보여 줌. gen: 여는 차례 번호(app 의 openGen) — 그림이 늦게 와서 그 사이 다른 파일을 열기 시작했으면 버림 */
let quickSeq = 0, quickGen;
export async function showQuick(path, i, gen) {
  if (!isMac() || ND()) return; // 아이패드 네이티브 문서 화면은 바로 그리므로 먼저 보여 줄 그림이 필요 없음
  const seq = ++quickSeq;
  if (gen !== undefined) quickGen = gen;
  const W = Math.max(200, viewer.clientWidth - 60);
  const bmp = await nativeBitmap(path, i, W * dpr(), 'hi').catch(() => null);
  if (!bmp) return;
  // 늦게 옴: 더 새로 여는 중이거나(차례 번호·호출 순서), 다른 문서가 이미 열림 → 화면에 올리지 않고 닫음
  const late = gen !== undefined ? gen !== quickGen : seq !== quickSeq;
  if (late || (S.pdf && S.path !== path)) { bmp.close(); return; }
  if (S.pdf && S.path === path) {
    // 이미 열림: 아직 선명하게 안 그려졌으면 미리보기 자리에
    const el = pageEls[i];
    if (el && !el._st.done && !el.dataset.pre) paintPreview(ensureInner(el), bmp);
    bmp.close(); // paintPreview 는 그 자리에서 캔버스로 복사함
    return;
  }
  if (quick && quick.bmp && quick.bmp !== bmp) quick.bmp.close();
  quick = { path, i, bmp };
  let img = $('#quick');
  if (!img) { img = document.createElement('canvas'); img.id = 'quick'; viewer.appendChild(img); }
  img.width = bmp.width; img.height = bmp.height;
  img.getContext('2d').drawImage(bmp, 0, 0);
  img.style.width = W + 'px';
  img.hidden = false;
}
export function hideQuick() { const q = $('#quick'); if (q) { q.hidden = true; q.width = q.height = 0; } }

// =====================================================================
// 부드럽게: 모든 쪽의 미리보기 그림을 뒤에서 미리 만들어 두고(스크롤 즉시 보임),
// 최근 본 쪽의 선명한 그림은 몇 장 남겨 둠 (다시 와도 다시 그리지 않음)
// =====================================================================
const previews = new Map(); // i → { v, bmp }
const native = window.native;
let rwKey = null;
let rwJob = 0;
const RW = Math.random().toString(36).slice(2, 7);

/** 숨은 그리기 창에 쪽 그리기를 맡김 → ImageBitmap (실패하면 null) */
async function remoteRender(i, scale, type, pri, onId, crop) {
  const b = await remoteBlob(i, scale, type, pri, onId, crop);
  return b ? createImageBitmap(b) : null;
}
async function remoteBlob(i, scale, type, pri, onId, crop) {
  if (window.__noRw || !native.rwRender || !(await rwEnsure())) return null; // __noRw: 점검용 (숨은 창 없이 여기서 그리기)
  const id = `${RW}-${++rwJob}`;
  if (onId) onId(id);
  let r = await native.rwRender({ id, key: rwKey, page: i, scale, type, pri, crop });
  if (r && r.error === 'no doc' && rwKey && S.bytes) {
    // 다른 창들이 문서를 많이 열어 숨은 창에서 밀려난 경우: 다시 넘기고 한 번 더
    const k = rwKey;
    if (await native.rwOpen(k, S.bytes && S.bytes.lazy ? { lazyPath: S.bytes.path } : S.bytes)) r = await native.rwRender({ id: id + 'r', key: k, page: i, scale, type, pri, crop });
  }
  if (!r || !r.bytes) return null;
  return new Blob([r.bytes], { type: r.meta.type });
}
const HIRES_KEEP = 5;
const hiresLRU = []; // 선명한 그림을 가진 쪽 번호 (최근 순)
let prefetchGen = 0;
let busyInput = false;

function previewWidth() {
  const n = Math.max(1, S.sizes.length);
  const budget = 320e6; // 미리보기 전체 메모리 약 320MB
  const ratio = (S.sizes[0] ? S.sizes[0].h / S.sizes[0].w : 1.414);
  return Math.max(320, Math.min(900, Math.floor(Math.sqrt(budget / n / 4 / ratio))));
}

// 미리보기는 압축된 그림(JPEG)으로만 들고 <img>로 보여 줌 — 화면 밖 쪽은 브라우저가 풀어 둔 그림을 알아서 버림.
// (예전엔 쪽마다 풀린 그림 + 캔버스 복사본 두 벌을 들고 있어서 창을 여러 개 띄우면 메모리가 크게 늘었음)
function setPre(el, url) {
  if (ND()) return; // 아이패드: 쪽 그림은 네이티브가
  const im = $('img.pre', el);
  if (im && im.getAttribute('src') !== url) im.src = url;
}
function paintPreview(el, bmp) {
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  c.toBlob((b) => {
    c.width = c.height = 0;
    if (!b || el.dataset.pre) return;
    const im = $('img.pre', el);
    if (!im) return;
    if (im._own) URL.revokeObjectURL(im._own);
    im._own = URL.createObjectURL(b);
    im.src = im._own;
  }, 'image/jpeg', 0.85);
}

/**
 * 쪽(또는 그 일부)을 그림으로: 숨은 그리기 창에서 (보는 창 안 멈춤), 안 되면 여기서.
 * crop: {x,y,w,h} 보이는 방향 pt. 수업 모드가 다음 문제를 미리 그려 둘 때 씀
 */
const textCache = new Map(); // 'docVersion:쪽' → 글자가 있는 쪽인가
async function pageHasText(i) {
  const key = S.docVersion + ':' + i;
  if (textCache.has(key)) return textCache.get(key);
  let has = false;
  try { const tc = await (await S.pdf.getPage(i + 1)).getTextContent(); has = tc.items.some((t) => t.str && t.str.trim()); } catch {}
  textCache.set(key, has);
  return has;
}
const NATIVE_CAP = 3300; // 맥 기본 엔진으로 그릴 쪽 가로 최대(px). 스캔본은 원본 해상도가 이 정도라 더 크게 그려도 차이 없음

// 한 쪽에 문제가 여럿이라 같은 쪽을 여러 번 그리지 않게, 맥 기본 엔진으로 그린 쪽 전체 그림을 몇 장 기억
const fullCache = new Map(); // 'docVersion:쪽:가로' → Promise<ImageBitmap|null>
function nativeFull(i, w, pri) {
  const key = `${S.docVersion}:${i}:${w}`;
  let p = fullCache.get(key);
  if (p) { fullCache.delete(key); fullCache.set(key, p); return p; }
  p = nativeBitmap(S.path, i, w, pri, null, 0.88);
  fullCache.set(key, p);
  p.then((b) => { if (!b) fullCache.delete(key); });
  while (fullCache.size > 4) {
    const [k0, p0] = fullCache.entries().next().value;
    fullCache.delete(k0);
    p0.then((b) => { if (b && b.close) setTimeout(() => b.close(), 2000); }); // 잘라 쓰는 중일 수 있어 잠시 뒤
  }
  return p;
}

export async function pageBitmap(i, scale, { crop = null, pri = 1 } = {}) {
  // 그리는 사이 문서가 바뀌면(다른 파일·쪽 편집) 옛 문서 그림을 돌려주지 않음 — 받는 쪽 캐시에 섞이지 않게
  const v = S.docVersion, pdf = S.pdf;
  const b = await pageBitmapOf(pdf, i, scale, crop, pri);
  if (v !== S.docVersion) { if (b && b.close) b.close(); return null; }
  return b;
}
async function pageBitmapOf(pdf, i, scale, crop, pri) {
  // 맥: 기본 엔진(미리보기와 같은)으로 쪽 전체를 그려 필요한 부분만 잘라 씀 — 스캔본이 pdf.js 보다 훨씬 빠름.
  // 글자 PDF를 아주 크게(가로 3300px 넘게) 볼 때만 아래 pdf.js 로 그 부분만 선명하게
  // 아이패드: 네이티브가 쪽 일부만 바로 그릴 수 있음 → 필요한 부분만 정확한 배율로 (화면 스레드 밖)
  if (crop && TILE && canNative()) {
    const { w: Wd, h: Hd } = S.sizes[i];
    const blob = await nativeBlob(S.path, i, Wd * scale, pri <= 0 ? 'hi' : 'lo', null, undefined, { x: crop.x / Wd, y: crop.y / Hd, w: crop.w / Wd, h: crop.h / Hd });
    if (blob) return createImageBitmap(blob);
  }
  if (canNative()) {
    const { w: Wd } = S.sizes[i];
    const want = Wd * scale;
    if (want <= NATIVE_CAP || !(await pageHasText(i))) {
      const full = await nativeFull(i, Math.min(NATIVE_CAP, Math.ceil(want / 400) * 400), pri <= 0 ? 'hi' : 'lo');
      if (full) {
        if (!crop) return createImageBitmap(full);
        const k = full.width / Wd; // 그림 px / pt
        const sx = Math.max(0, Math.round(crop.x * k)), sy = Math.max(0, Math.round(crop.y * k));
        const sw = Math.max(1, Math.min(full.width - sx, Math.round(crop.w * k))), sh = Math.max(1, Math.min(full.height - sy, Math.round(crop.h * k)));
        return createImageBitmap(full, sx, sy, sw, sh, { resizeWidth: Math.max(1, Math.round(crop.w * scale)), resizeHeight: Math.max(1, Math.round(crop.h * scale)), resizeQuality: 'high' });
      }
    }
  }
  const bmp = await remoteRender(i, scale, 'jpeg', pri, null, crop).catch(() => null);
  if (bmp) return bmp;
  if (!pdf) return null;
  const page = await pdf.getPage(i + 1);
  const c = document.createElement('canvas');
  if (crop) {
    c.width = Math.max(1, Math.round(crop.w * scale));
    c.height = Math.max(1, Math.round(crop.h * scale));
    await renderPage(page, c, scale, { offsetX: -crop.x * scale, offsetY: -crop.y * scale }).promise;
  } else {
    const vp = page.getViewport({ scale });
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    await renderPage(page, c, scale).promise;
  }
  const b = await createImageBitmap(c);
  c.width = c.height = 0;
  return b;
}

// 풀린 미리보기 그림(ImageBitmap)은 최근 것 몇 장만 (수업 모드가 선명한 그림을 기다리는 동안 잠깐 씀)
const PV_BMP_KEEP = 24;
const pvBmpLRU = [];
function pvDecode(i, p) {
  if (p.bmp || p.dec) return p.dec;
  p.dec = createImageBitmap(p.blob).then((b) => {
    p.dec = null;
    if (previews.get(i) !== p) { b.close(); return null; }
    p.bmp = b;
    pvBmpLRU.push(i);
    while (pvBmpLRU.length > PV_BMP_KEEP) {
      const j = pvBmpLRU.shift(), q = previews.get(j);
      if (q && q.bmp && j !== i) { const old = q.bmp; q.bmp = null; setTimeout(() => old.close(), 3000); }
    }
    return b;
  }).catch(() => (p.dec = null));
  return p.dec;
}
export function getPreview(i) {
  const p = previews.get(i);
  if (!p || p.v !== S.docVersion) return null;
  if (!p.bmp) pvDecode(i, p);
  return p.bmp;
}
/** 미리보기 그림 주소 (썸네일 <img>용) */
export function previewUrl(i) {
  const p = previews.get(i);
  return p && p.v === S.docVersion ? p.url : null;
}
function dropPreview(i) {
  const p = previews.get(i);
  if (!p) return;
  previews.delete(i);
  // 수업 모드가 getPreview 로 받아 간 그림을 조금 뒤에 그릴 수 있어 바로 닫지 않음
  if (p.bmp) { const b = p.bmp; p.bmp = null; setTimeout(() => b.close(), 3000); }
  URL.revokeObjectURL(p.url);
}

// 같은 쪽 미리보기를 미리 그리기·썸네일이 동시에 두 번 그리지 않게 진행 중인 것을 합침
const pvInflight = new Map(); // i → Promise
function makePreview(i, gen) {
  const cur = pvInflight.get(i);
  if (cur) return cur;
  const p = makePreview0(i, gen).finally(() => { if (pvInflight.get(i) === p) pvInflight.delete(i); });
  pvInflight.set(i, p);
  return p;
}
async function makePreview0(i, gen) {
  // 쪽 크기는 이미 알고 있음(S.sizes) — 기기 엔진으로 그릴 땐 pdf.js 를 깨우지 않음
  const k = previewWidth() / S.sizes[i].w;
  const v = S.docVersion;
  let blob = canNative() ? await nativeBlob(S.path, i, previewWidth(), 'lo') : null;
  if (gen !== prefetchGen || v !== S.docVersion) return;
  if (!blob && rwKey) blob = await remoteBlob(i, k, 'jpeg', 2).catch(() => null);
  if (gen !== prefetchGen || v !== S.docVersion) return;
  if (!blob) {
    // 숨은 창이 없으면 여기서 그림
    const page = await S.pdf.getPage(i + 1);
    if (gen !== prefetchGen || v !== S.docVersion) return;
    const c = document.createElement('canvas');
    const vp = page.getViewport({ scale: k });
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    await renderPage(page, c, k).promise;
    if (gen !== prefetchGen) { c.width = c.height = 0; return; }
    blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    c.width = c.height = 0;
    if (!blob || gen !== prefetchGen) return;
  }
  dropPreview(i);
  const p = { v, blob, url: URL.createObjectURL(blob), bmp: null, dec: null };
  previews.set(i, p);
  const el = pageEls[i];
  if (el && el._in) { // 안쪽이 없는 쪽은 나중에 ensureInner 가 미리보기를 끼움
    const im = $('img.pre', el);
    if (im && im._own) { URL.revokeObjectURL(im._own); im._own = null; }
    setPre(el, p.url); el.dataset.pre = '1';
  }
  emit('preview', i);
}

const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 120 }) : setTimeout(r, 16)));

// 두꺼운 책(300쪽 넘음)은 지금 쪽 둘레만 미리 그려 둠 — 1,000쪽을 다 그리느라 몇 분씩 뒤에서 일하지 않게. 넘기면 그 둘레를 이어서
const PREFETCH_RADIUS = 120;
const prefetchRadius = () => (S.sizes.length > 300 ? PREFETCH_RADIUS : Infinity);
let prefetchT = 0, lastCur = 0, scrollDir = 1; // scrollDir: 마지막으로 넘긴 방향(+1 뒤로, -1 앞으로) — 그쪽을 먼저 그림
on('current', () => {
  if (S.current !== lastCur) { scrollDir = S.current > lastCur ? 1 : -1; lastCur = S.current; }
  if (prefetchRadius() === Infinity || !S.pdf || ND()) return;
  clearTimeout(prefetchT);
  prefetchT = setTimeout(() => { const n = Math.min(S.sizes.length - 1, S.current + 20); if (!previewUrl(n) || !previewUrl(Math.max(0, S.current - 20))) startPrefetch(); }, 200);
});
let pvUrgent = 0; // 썸네일 등이 바로 기다리는 미리보기 수 — 그동안 미리 그리기는 잠깐 비켜 줌
async function startPrefetch() {
  const gen = ++prefetchGen;
  if (document.hidden) return; // 안 보이는 창(뒤 탭·내린 창)은 다시 보일 때 이어서
  if (ND()) return; // 아이패드 네이티브 문서 화면: 쪽 미리보기는 안 보이니 미리 그리지 않음 (쪽 띠·인쇄는 필요할 때 ensurePreview)
  for (const [k, p] of [...previews]) if (p.v !== S.docVersion) dropPreview(k);
  for (let t = 0; t < 20 && !rwKey && !canNative() && gen === prefetchGen; t++) await new Promise((r) => setTimeout(r, 100));
  const done = new Set();
  // 지금 보는 쪽에서 ±로 넓혀 가며 (전체를 매번 돌지 않음). 지금 쪽이 바뀌면 그 자리에서 다시 넓힘
  let c = -1, d = 0, side = 0;
  const next = () => {
    const n = S.sizes.length, R = prefetchRadius();
    if (S.current !== c) { c = S.current; d = 0; side = 0; }
    while (d <= R && (c - d >= 0 || c + d < n)) {
      const sgn = side === 0 ? scrollDir : -scrollDir;
      const i = c + sgn * d;
      if (d === 0 || side === 1) { d++; side = 0; } else side = 1;
      if (i >= 0 && i < n && !done.has(i)) return i;
    }
    return -1;
  };
  while (gen === prefetchGen && S.pdf && done.size < S.sizes.length) {
    const best = next();
    if (best < 0) break;
    done.add(best);
    if (previewUrl(best)) continue;
    while (pvUrgent > 0 && gen === prefetchGen) await new Promise((r) => setTimeout(r, 30));
    const offThread = rwKey || canNative();
    while (!offThread && (busyInput || pinching) && gen === prefetchGen) await new Promise((r) => setTimeout(r, 150));
    if (!offThread) await idle();
    try { await makePreview(best, gen); } catch (err) { if (!(err && err.name === 'RenderingCancelledException')) console.warn(err); }
  }
}

// ---------- 안 보이는 창은 쉬게 ----------
// 뒤 탭·내린 창·다른 창에 완전히 가린 창: 미리 그리기를 멈추고, 20초 넘게 안 보이면 선명한 그림을 버리고
// 미리보기도 지금 쪽 근처만 남김. 다시 보이면 보이는 쪽부터 다시 그림.
let sleepT = 0, asleep = false;
const cmShown = () => { const r = document.getElementById('classmode'); return !!(r && !r.hidden); };
function sleepDoc() {
  if (!document.hidden || !S.pdf) return;
  if (cmShown()) return; // 수업 모드 중엔 그대로
  asleep = true;
  for (let i = 0; i < pageEls.length; i++) if (pageEls[i]._st.scale || pageEls[i]._st.task) { pageEls[i]._st.gen++; dropHires(i); }
  hiresLRU.length = 0;
  for (const [k, p] of [...fullCache]) { fullCache.delete(k); p.then((b) => { if (b && b.close) b.close(); }); }
  // 미리보기(압축된 그림)는 작아서 그대로 둠 — 다시 보일 때 처음부터 다시 그리지 않게. 풀린 그림만 버림
  for (const p of previews.values()) if (p.bmp) { p.bmp.close(); p.bmp = null; }
  pvBmpLRU.length = 0;
}
document.addEventListener('visibilitychange', () => {
  clearTimeout(sleepT);
  if (!S.pdf) return;
  if (document.hidden) { prefetchGen++; sleepT = setTimeout(sleepDoc, window.__sleepMs || 20000); return; }
  if (asleep) { asleep = false; for (const i of visible) { const el = pageEls[i]; if (el) el._st.scale = 0; } }
  for (const i of visible) ensureRendered(i);
  startPrefetch();
});

export function viewerDiag() {
  let hires = 0;
  for (const el of pageEls) { const c = el.querySelector('.pdf'); if (c && (c.width || c.naturalWidth)) hires++; }
  return { asleep, previews: previews.size, hiresPages: hires, rwDoc: !!rwKey, native: canNative() };
}

/** 썸네일 등에서 먼저 필요하면 바로 만들기 */
export async function ensurePreview(i) {
  if (previewUrl(i)) return previewUrl(i);
  pvUrgent++;
  try {
    await makePreview(i, prefetchGen).catch(() => {});
    // 합쳐 기다린 것이 옛 미리 그리기 차례라 버려졌으면 한 번 더
    if (!previewUrl(i) && S.pdf) await makePreview(i, prefetchGen).catch(() => {});
  } finally { pvUrgent--; }
  return previewUrl(i);
}

function touchHires(i) {
  const k = hiresLRU.indexOf(i);
  if (k >= 0) hiresLRU.splice(k, 1);
  hiresLRU.unshift(i);
  let over = hiresLRU.length - HIRES_KEEP;
  for (let j = hiresLRU.length - 1; j >= 0 && over > 0; j--) {
    const pg = hiresLRU[j];
    if (visible.has(pg)) continue;
    hiresLRU.splice(j, 1);
    dropHires(pg);
    over--;
  }
}

/** 블롭 → 다 풀린(decode) <img> (실패하면 null). 풀기는 브라우저가 화면 스레드 밖에서 */
async function decodedImg(blob) {
  const im = new Image();
  im.decoding = 'async';
  im.draggable = false;
  im._url = URL.createObjectURL(blob);
  im.src = im._url;
  try { await im.decode(); } catch { URL.revokeObjectURL(im._url); return null; }
  return im;
}
/** 쪽의 선명한 그림(.pdf: 캔버스나 img) 바꿔 끼우기 */
function swapPdf(el, node) {
  const old = $('.pdf', el);
  if (old) { if (old._url) URL.revokeObjectURL(old._url); el.replaceChild(node, old); } else el.insertBefore(node, $('canvas.ink', el));
}
function dropHires(i) {
  const el = pageEls[i];
  if (!el) return;
  if (el._st.task) el._st.task.cancel();
  el._st.scale = 0;
  const c = $('.pdf', el);
  if (c && c.tagName === 'IMG') { const n = document.createElement('canvas'); n.className = 'pdf'; swapPdf(el, n); }
  else if (c) { c.width = 0; c.height = 0; }
  dropTile(el);
  const ink = $('canvas.ink', el);
  if (ink) { ink.width = 0; ink.height = 0; }
}

export function fitZoom() {
  const maxW = Math.max(...S.sizes.map((s) => s.w), 1);
  if (viewDir === 'h') {
    // 옆으로 넘기기: 쪽 하나가 화면에 다 들어오게 (가로·세로 중 작은 쪽)
    const maxH = Math.max(...S.sizes.map((s) => s.h), 1);
    return Math.max(0.2, Math.min((viewer.clientWidth - 48) / maxW, (viewer.clientHeight - 32) / maxH));
  }
  return Math.max(0.2, (viewer.clientWidth - 60) / maxW);
}

// ---------- 확대/축소 (굿노트처럼: 손가락 위치 기준, 제스처 중엔 늘려 보이고 멈추면 선명하게 다시 그림) ----------
const ZMIN_FACTOR = 0.35; // 폭 맞춤 대비 최소
const ZMAX = 6;
// 확대 최대: 큰 모니터는 폭 맞춤 배율 자체가 커서 6 이면 1.5배밖에 안 커졌음 → 맞춤의 8배까지
const zmax = () => Math.max(ZMAX, fitZoom() * 8);
let pinching = false;
let renderTimer = 0;
// 쪽 맞춤(쪽 하나가 화면에 다 들어오게) 중인가 — 폭 맞춤은 S.fitWidth
let pageFit = false;
/** 쪽 맞춤 배율: 지금 쪽이 가로·세로 모두 화면에 들어오게 */
export function fitPageZoom() {
  if (viewDir === 'h') return fitZoom();
  const s = S.sizes[S.current] || S.sizes[0];
  if (!s) return fitZoom();
  return Math.max(0.2, Math.min(fitZoom(), (viewer.clientWidth - 60) / s.w, (viewer.clientHeight - 24) / s.h));
}
/** 배율 표시: 맞춤이면 '폭 맞춤'·'쪽 맞춤', 아니면 % */
function zoomLabel(z = S.zoom) {
  const zl = $('#st-zoom');
  if (!zl) return;
  const t = S.fitWidth ? (viewDir === 'h' ? '화면 맞춤' : '폭 맞춤') : pageFit ? '쪽 맞춤' : Math.round(z * 75) + '%';
  if (zl.textContent !== t) zl.textContent = t;
}

function layout(render = true) {
  applyScale();
  zoomLabel();
  if (render) for (const i of visible) ensureRendered(i);
}

function scheduleRender(delay = 160) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    pinching = false;
    flushRelease();
    // 폭 맞춤 근처에서 멈추면 폭 맞춤으로 착 붙임
    const fit = fitZoom();
    if (Math.abs(S.zoom / fit - 1) < 0.06 && !S.fitWidth && !pageFit) { zoomAt(fit / S.zoom, null, true); S.fitWidth = true; zoomLabel(); }
    refreshVisible();
  }, delay);
}

/** 화면 좌표 (cx,cy) 아래의 페이지 지점: {i, fx, fy} */
function anchorAt(cx, cy) {
  let best = null, bestD = Infinity;
  for (const i of visible) {
    const r = pageEls[i].getBoundingClientRect();
    const d = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
    if (d < bestD) { bestD = d; best = { i, r }; }
  }
  if (!best) return null;
  return { i: best.i, fx: (cx - best.r.left) / best.r.width, fy: (cy - best.r.top) / best.r.height };
}

/**
 * factor 배 확대, 화면 지점 (clientX,clientY) 을 고정. pt 생략 시 화면 가운데.
 * immediate=true 면 바로 선명하게 다시 그림.
 * 쪽 배치는 그대로 두고 #pages 의 배율(변형)과 #sizer 크기·스크롤만 바꿔서, 손가락 확대 중에도 매번 진짜 배율로 (손을 뗄 때 다시 배치하며 멈칫하던 것 없앰)
 */
// 아이패드 손가락 확대: 손가락이 닿아 있는 동안엔 #sizer 를 CSS 변형(GPU)으로만 늘이고 옮김 — 스크롤·배치 쓰기 없음.
// 손을 떼면(cp-pinchend) 그 배율로 한 번 확정(applyScale + 스크롤 보정, 쪽 배치는 고정이라 싸다)
let pl = null, plTimer = 0;
function pinchLive(factor, cx, cy) {
  if (!pl) {
    const r0 = sizer.getBoundingClientRect();
    pl = { z: S.zoom, r: 1, tx: 0, ty: 0, left: r0.left, top: r0.top, cx, cy };
    sizer.style.transformOrigin = '0 0';
    sizer.style.willChange = 'transform';
  }
  const fit = fitZoom();
  const z = Math.max(fit * (viewDir === 'h' ? 1 : ZMIN_FACTOR), Math.min(zmax(), pl.z * factor));
  const f = z / pl.z;
  pl.cx = cx; pl.cy = cy;
  if (Math.abs(f - 1) > 1e-6) {
    const qx = (cx - pl.left - pl.tx) / pl.r, qy = (cy - pl.top - pl.ty) / pl.r;
    pl.r *= f;
    pl.z = z;
    pl.tx = cx - pl.left - pl.r * qx;
    pl.ty = cy - pl.top - pl.r * qy;
    sizer.style.transform = `translate(${pl.tx}px, ${pl.ty}px) scale(${pl.r})`;
    $('#st-zoom').textContent = Math.round(z * 75) + '%';
    pageFit = false;
    // 핀치 중 흐림(C26): 직전 타일 요청 배율보다 1.5배 넘게 바뀌었고 250ms 지났으면 보이는 칸 임시 타일을 미리 (멈추면 정식 요청)
    if (TILE && canNative() && !ND()) {
      const now = performance.now();
      if (!pl.tz) { pl.tz = pl.z / f; pl.tt = now; }
      if ((z / pl.tz > 1.5 || pl.tz / z > 1.5) && now - pl.tt > 250) {
        pl.tz = z; pl.tt = now;
        for (const i of visible) ensureTile(i, { pri: 'lo', provisional: true });
      }
    }
  }
  S.fitWidth = false;
  pinching = true;
  clearTimeout(plTimer);
  plTimer = setTimeout(pinchCommit, 1500); // 뗀 신호가 안 오면 안전하게
}
function pinchCommit() {
  clearTimeout(plTimer);
  if (!pl) return;
  perfCount('pinchCommit');
  const { cx, cy } = pl;
  const a = anchorAt(cx, cy); // 변형된 모습 기준
  sizer.style.transform = '';
  sizer.style.willChange = '';
  S.zoom = pl.z;
  pl = null;
  applyScale();
  if (a) {
    const r = pageEls[a.i].getBoundingClientRect();
    viewer.scrollLeft += r.left + a.fx * r.width - cx;
    viewer.scrollTop += r.top + a.fy * r.height - cy;
  }
  scheduleRender(0);
}
export function zoomAt(factor, pt, immediate = false) {
  if (!S.pdf) return;
  if (ND()) {
    // 아이패드: 손가락 확대는 네이티브가 직접. 여기는 단축키·트랙패드 → 네이티브에 배율·위치를 맡김 (화면 지점 고정)
    const vr = viewer.getBoundingClientRect();
    const cx = (pt ? pt.x : vr.left + vr.width / 2) - vr.left, cy = (pt ? pt.y : vr.top + vr.height / 2) - vr.top;
    const z0 = nd.state.zoom, z = Math.max(viewDir === 'h' ? 1 : ZMIN_FACTOR, Math.min(zmax() / Math.max(0.2, Zb), z0 * factor));
    const px = (cx - nd.state.tx) / z0, py = (cy - nd.state.ty) / z0; // 내용 좌표
    ndView({ zoom: z, x: px - cx / z, y: py - cy / z, animated: !immediate && !pt });
    return;
  }
  if (!immediate && pt && window.__cpPinch) return pinchLive(factor, pt.x, pt.y);
  if (pl) pinchCommit();
  const vr = viewer.getBoundingClientRect();
  const cx = pt ? pt.x : vr.left + viewer.clientWidth / 2;
  const cy = pt ? pt.y : vr.top + viewer.clientHeight / 2;
  const fit = fitZoom();
  // 옆으로 넘기기는 한 장보다 작게 줄이지 않음 (굿노트처럼)
  const z = Math.max(fit * (viewDir === 'h' ? 1 : ZMIN_FACTOR), Math.min(zmax(), S.zoom * factor));
  if (Math.abs(z - S.zoom) < 1e-6) return;
  const a = anchorAt(cx, cy);
  S.zoom = z;
  S.fitWidth = false;
  pageFit = false;
  applyScale();
  zoomLabel();
  if (a) {
    const r = pageEls[a.i].getBoundingClientRect();
    viewer.scrollLeft += r.left + a.fx * r.width - cx;
    viewer.scrollTop += r.top + a.fy * r.height - cy;
  }
  if (immediate) { clearTimeout(renderTimer); pinching = false; refreshVisible(); }
  // 아이패드 손가락 확대 중(손가락이 닿아 있는 동안)엔 다시 그리지 않음 — 떼면 cp-pinchend
  else { pinching = true; scheduleRender(window.__cpPinch ? 4000 : 160); }
}
addEventListener('cp-pinchend', () => { if (pl) pinchCommit(); else if (pinching) scheduleRender(0); });

export function setZoom(z, keepFit = false) {
  zoomAt(z / S.zoom, null, true);
  S.fitWidth = keepFit;
  if (keepFit) pageFit = false;
  zoomLabel();
}
export const zoomBy = (f) => zoomAt(f, null, true);
// (옆으로 넘기기는 x:0 이 첫 쪽이라, 보던 쪽 자리로 — 12/03 확대·축소 쪽 튐 전수 조사)
const fitX = () => { const el = viewDir === 'h' ? pageEls[S.current] : null; return el ? el.offsetLeft + el.offsetWidth / 2 - viewer.clientWidth / 2 : 0; };
export const zoomFit = () => { pageFit = false; if (ND()) { ndView({ zoom: 1, x: fitX(), animated: true }); S.fitWidth = true; zoomLabel(); return; } setZoom(fitZoom(), true); viewer.scrollLeft = 0; };
/** 쪽 맞춤: 지금 쪽을 화면 가운데에 통째로 */
export function zoomFitPage() {
  if (!S.pdf) return;
  const i = S.current, el = pageEls[i];
  const z = fitPageZoom();
  if (ND()) {
    if (!el) return;
    const zr = z / Math.max(0.2, Zb), vw = viewer.clientWidth / zr, vh = viewer.clientHeight / zr;
    ndView({ zoom: zr, x: el.offsetLeft + el.offsetWidth / 2 - vw / 2, y: el.offsetTop + el.offsetHeight / 2 - vh / 2, animated: true });
    S.fitWidth = false; pageFit = true; zoomLabel();
    return;
  }
  setZoom(z, false);
  pageFit = true;
  zoomLabel(z);
  if (el) viewer.scrollTo({ top: pageScrollY(i, 0.5) - viewer.clientHeight / 2, left: Math.max(0, pageScrollX(i, 0.5) - viewer.clientWidth / 2) });
  S.current = i; emit('current');
}
/** ⌘0·배율 단추: 폭 맞춤 ↔ 쪽 맞춤 번갈아 (옆으로 넘기기는 늘 화면 맞춤) */
export function zoomFitToggle() {
  if (viewDir === 'h') return zoomFit();
  const wz = fitZoom(), pz = fitPageZoom();
  // 쪽이 화면보다 납작해 두 맞춤이 같으면 폭 맞춤만
  if (S.fitWidth && Math.abs(pz / wz - 1) > 0.02) return zoomFitPage();
  return zoomFit();
}
let lastVW = 0, lastVH = 0, ndRelayoutLater = false;
addEventListener('resize', () => onViewerResize());
// 옆으로 넘기기: 창 크기는 그대로인데 보기 칸 높이만 바뀌면(도구 막대가 두 줄↔한 줄, 탭 줄 등) 쪽 줄 높이가 낡아 세로로 흔들렸음 → 그때도 다시 배치
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (viewDir === 'h' && viewer.clientHeight !== lastVH && lastVH) onViewerResize(); }).observe(viewer);
function onViewerResize() {
  if (!S.pdf || !pageEls.length) return;
  // 아이패드: 확대 중 visualViewport 때문에 resize 가 올 수 있음 → 폭·높이가 그대로면 아무것도 안 함 (폭 맞춤으로 튀지 않게)
  if (viewer.clientWidth === lastVW && viewer.clientHeight === lastVH) return;
  if (pl || window.__cpPinch) return;
  // 아이패드에서 확대해 보는 중: 쪽 배치를 다시 하지 않음 (도구 칸 폭 등으로 조금 바뀐 것) — 네이티브가 쪽을 새로 만들며 깜빡이고 맨 앞으로 튀던 것.
  // 화면 칸 자리는 nativedoc 이 따로 맞추고, 원래 크기로 돌아오면 그때 다시 배치
  if (ND() && nd.owner === 'viewer' && nd.state.zoom > 1.01) { ndRelayoutLater = true; return; }
  lastVW = viewer.clientWidth; lastVH = viewer.clientHeight;
  perfCount('resize');
  // 창 크기가 바뀌면 배치 배율을 새 폭 맞춤으로 (보이는 배율은 그대로, 폭 맞춤이었으면 새 폭에)
  const z = S.zoom;
  relayoutBase(true); // 아이패드: 보던 자리 그대로 (도구 칸 폭이 바뀌어 다시 배치될 때 첫 쪽으로 튀던 것)
  S.zoom = S.fitWidth ? fitZoom() : pageFit ? fitPageZoom() : z;
  layout();
}

// 손가락 확대 중엔 화면 밖으로 나간 쪽을 정리하지 않음 (선명한 그림을 버리면 미리보기로 바뀌어 번쩍이고, 돌아오면 다시 그려야 함) → 뗀 뒤에
const releaseLater = new Set();
function onIntersect(entries) {
  perfCount('onIntersect');
  const busy = pinching || !!window.__cpPinch;
  for (const e of entries) {
    const i = +e.target.dataset.i;
    if (e.isIntersecting) { visible.add(i); releaseLater.delete(i); ensureInner(e.target); if (!busy) ensureRendered(i); else perfCount('io-in'); }
    else { visible.delete(i); if (busy) releaseLater.add(i); else releasePage(i); }
  }
}
function flushRelease() { for (const i of releaseLater) if (!visible.has(i)) releasePage(i); releaseLater.clear(); trimInner(); }

function releasePage(i) {
  const el = pageEls[i];
  if (!el) return;
  // 그리는 중이던 건 멈추고, 이미 그린 선명한 그림은 최근 몇 장 남겨 둠
  if (!el._st.done) {
    if (el._st.task) el._st.task.cancel();
    if (el._st.rwId) { native.rwCancel([el._st.rwId]); el._st.rwId = null; }
    if (el._st.nrId) { native.nativeCancel([el._st.nrId]); el._st.nrId = null; }
    el._st.gen++;
    el._st.scale = 0;
  }
  dropTile(el);
  if (!hiresLRU.includes(i)) dropHires(i);
  if (Math.abs(i - S.current) > INNER_KEEP) dropInner(i);
}

// 보이는 칸만 선명하게(타일): 네이티브가 쪽 일부만 그릴 수 있으면(아이패드) 쪽 전체 그림은 이만큼까지만, 그 위로는 보이는 칸 그림을 덧댐
// 맥: 맥 기본 엔진이 쪽 일부를 그림(native-render.js cropRender) — 안 되면 숨은 그리기 창(pdf.js)으로 보이는 칸만
const TILE = !!(native && native.cropRender);
// 쪽 전체 그림 상한: 아이패드는 메모리가 작아 낮게(그 위는 타일), 맥은 예전대로(폭 맞춤·조금 확대까지는 타일 없이)
const FULL_PIXELS = TILE && native.platform === 'ios' ? 8.5e6 : MAX_PIXELS;
const TILE_MAX_PX = 24e6; // 타일 한 장 상한 (보이는 칸+둘레 — 큰 화면 최대 확대에서도 보통 12MP 안팎)
function pixelScale(i) {
  const s = S.sizes[i];
  let k = S.zoom * dpr();
  const px = s.w * k * s.h * k;
  if (px > FULL_PIXELS) k *= Math.sqrt(FULL_PIXELS / px);
  return k;
}

// ---------- 보이는 칸 타일 (크게 확대했을 때) ----------
// 쪽 전체 그림의 해상도가 지금 배율에 모자라면, 화면에 보이는 부분(+둘레 25%)만 지금 배율로 그린 그림(img.tile)과
// 그 부분 판서(canvas.inkt)를 쪽 위에 덧댐. 쪽 안 % 위치라 확대·스크롤 중에도 같이 움직이고, 멈추면 새로
function tileRect(el) {
  const r = el.getBoundingClientRect(), v = viewer.getBoundingClientRect();
  const mx = v.width * 0.25, my = v.height * 0.25;
  const x0 = Math.max(0, (v.left - mx - r.left) / r.width), x1 = Math.min(1, (v.right + mx - r.left) / r.width);
  const y0 = Math.max(0, (v.top - my - r.top) / r.height), y1 = Math.min(1, (v.bottom + my - r.top) / r.height);
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return null;
  // 보이는 칸만 (둘레 없이): 이미 있는 타일이 이걸 다 덮으면 다시 안 그림
  const vis = { x0: Math.max(0, (v.left - r.left) / r.width), x1: Math.min(1, (v.right - r.left) / r.width), y0: Math.max(0, (v.top - r.top) / r.height), y1: Math.min(1, (v.bottom - r.top) / r.height) };
  return { x0, x1, y0, y1, vis };
}
function cancelTileJob(el) {
  if (!el._tileJob) return;
  if (el._tileVia === 'rw') native.rwCancel([el._tileJob]); else native.nativeCancel([el._tileJob]);
  el._tileJob = null;
}
function dropTile(el) {
  if (!el) return;
  if (el._tileJob) { cancelTileJob(el); el._tileKey = null; } // 그리는 중이던 것도 버림
  if (!el._tile) return;
  const t = el._tile;
  el._tile = null;
  if (t.img) { URL.revokeObjectURL(t.img._url); t.img.remove(); }
  if (t.ink) { t.ink.width = t.ink.height = 0; t.ink.remove(); }
  const i = +el.dataset.i;
  if (S.ann[i] && S.ann[i].strokes.length) redrawInk(i); // 타일 자리 비워 둔 판서 다시
}
// 타일을 어디서 그리나: 기기 엔진(맥·아이패드) → 안 되면(편집한 문서·이 맥에서 일부 그리기 실패) 숨은 그리기 창(pdf.js)
let tileNativeBad = 0;
const tileVia = () => (canNative() && (tileNativeBad < 2 || !native.rwRender) ? 'native' : native.rwRender && S.bytes && !window.__noRw ? 'rw' : null);
async function ensureTile(i, o = {}) {
  const el = pageEls[i];
  if (!el || ND()) return;
  if (!TILE || !visible.has(i) || (pinching && !o.provisional)) return;
  const via = tileVia();
  if (!via) return;
  ensureInner(el);
  const zNow = () => (pl ? pl.z : S.zoom); // 손가락 확대 중(pinchLive)엔 보이는 배율이 pl.z
  const need = zNow() * dpr();
  if (need <= (el._st.scale || 0) * 1.08) { dropTile(el); return; }
  const tr = tileRect(el);
  if (!tr) { dropTile(el); return; }
  const t = el._tile;
  if (t && Math.abs(t.need / need - 1) < 0.02 && t.x0 <= tr.vis.x0 + 1e-3 && t.x1 >= tr.vis.x1 - 1e-3 && t.y0 <= tr.vis.y0 + 1e-3 && t.y1 >= tr.vis.y1 - 1e-3) return;
  const key = [tr.x0, tr.y0, tr.x1, tr.y1, need].map((n) => n.toFixed(3)).join();
  if (el._tileKey === key) return; // 같은 걸 그리는 중
  cancelTileJob(el); // 옛 칸 그리기는 그만 (줄을 비워 넘기기·새 칸이 먼저)
  el._tileKey = key;
  const docV = S.docVersion;
  const crop = { x: tr.x0, y: tr.y0, w: tr.x1 - tr.x0, h: tr.y1 - tr.y0 };
  const { w: Wd, h: Hd } = S.sizes[i];
  // 그릴 배율: 보통 need 그대로, 타일이 너무 크면(메모리) 줄임 — 화면엔 % 로 붙어서 위치는 그대로
  const px = crop.w * Wd * need * crop.h * Hd * need;
  const k = px > TILE_MAX_PX ? need * Math.sqrt(TILE_MAX_PX / px) : need;
  const onId = (id) => { el._tileJob = id; el._tileVia = via; };
  const blob = via === 'native'
    ? await nativeBlob(S.path, i, Wd * k, o.pri || 'hi', onId, undefined, crop)
    : await remoteBlob(i, k, 'jpeg', 1, onId, { x: crop.x * Wd, y: crop.y * Hd, w: crop.w * Wd, h: crop.h * Hd }).catch(() => null); // pri 1: 쪽 그리기(0) 뒤, 미리보기(2) 앞
  if (el._tileKey !== key) return; // 그 사이 다른 칸을 맡았거나 버림
  el._tileJob = null; el._tileKey = null;
  if (!blob) {
    // 기기 엔진이 일부 그리기를 못 함(맥 엔진 문제 등) → 두 번이면 숨은 그리기 창으로 바꿔 바로 다시
    if (via === 'native' && native.rwRender && docV === S.docVersion && ++tileNativeBad >= 2 && visible.has(i)) ensureTile(i, o);
    return;
  }
  if (via === 'native') tileNativeBad = 0;
  if (docV !== S.docVersion || !visible.has(i)) return;
  const im = await decodedImg(blob);
  if (!im) return;
  // 그 사이 배율이 바뀜 → 버림. 핀치 중 임시 타일(C26)은 1.5배 안이면 흐린 것보다 나으니 씀 (멈추면 정식 요청이 다시)
  if (Math.abs(zNow() * dpr() / need - 1) > (o.provisional ? 0.5 : 0.02) || docV !== S.docVersion || !el._in || !visible.has(i)) { URL.revokeObjectURL(im._url); return; }
  im.className = 'tile';
  Object.assign(im.style, { left: tr.x0 * 100 + '%', top: tr.y0 * 100 + '%', width: (tr.x1 - tr.x0) * 100 + '%', height: (tr.y1 - tr.y0) * 100 + '%' });
  const old = el._tile;
  el.insertBefore(im, $('canvas.ink', el));
  if (old && old.img) { URL.revokeObjectURL(old.img._url); old.img.remove(); }
  el._tile = { img: im, ink: old ? old.ink : null, need, x0: tr.x0, x1: tr.x1, y0: tr.y0, y1: tr.y1, W: im.naturalWidth, H: im.naturalHeight };
  redrawInk(i);
}
/** 네이티브가 쪽 일부만 그릴 수 있나 (수업 모드 확대 화면도 화면 스레드 밖에서) */
export const nativeCrop = () => TILE && canNative();
/** 보이는 쪽들: 선명한 그림 + (크게 확대했으면) 보이는 칸 타일 */
function refreshVisible() { for (const i of visible) { ensureRendered(i); ensureTile(i); } }

async function ensureRendered(i) {
  const el = pageEls[i];
  if (!el || !S.pdf) return;
  ensureInner(el);
  if (ND()) { el._st.done = true; return; } // 아이패드: 쪽 그림은 네이티브가
  perfCount('ensureRendered');
  if (document.hidden && !cmShown()) return; // 안 보이는 창은 다시 보일 때 그림 (창 크기가 바뀌어도 뒤 창들이 한꺼번에 다시 그리지 않게)
  const k = pixelScale(i);
  if (Math.abs(el._st.scale - k) < 1e-6) { if (el._st.inkDirty && el._st.done) redrawInk(i); return; } // 안 보일 때 미뤄 둔 판서
  el._st.scale = k;
  el._st.done = false;
  const gen = ++el._st.gen;
  if (el._st.task) el._st.task.cancel();
  if (el._st.rwId) { native.rwCancel([el._st.rwId]); el._st.rwId = null; }
  const docV = S.docVersion;
  try {
    let tmp = null;
    // 0) 맥·아이패드: 미리보기와 같은 엔진으로 (스캔본도 빠름) → <img> 로 화면 스레드 밖에서 풀어서 바로 바꿔 끼움
    //    (예전: ImageBitmap 을 쪽 크기 캔버스에 복사 — 큰 그림일수록 그동안 화면이 멈춤)
    // 실시간 방(브라우저 학생): 선생님 기기가 미리 그려 보낸 쪽 그림이 충분히 크면 그것으로 (pdf.js 로 그리는 것보다 훨씬 빠름 — room.mjs)
    const blob = canNative() ? await nativeBlob(S.path, i, S.sizes[i].w * k, 'hi', (id) => { el._st.nrId = id; }) : (window.__roomPageImg ? window.__roomPageImg(i, S.sizes[i].w * k) : null);
    el._st.nrId = null;
    if (gen !== el._st.gen || docV !== S.docVersion) return;
    if (blob) {
      const im = await decodedImg(blob);
      if (gen !== el._st.gen || docV !== S.docVersion) { if (im) URL.revokeObjectURL(im._url); return; }
      if (im) {
        im.className = 'pdf';
        swapPdf(el, im);
        el._st.done = true;
        el._st.viaPdfjs = false;
        touchHires(i);
        redrawInk(i);
        ensureTile(i);
        return;
      }
    }
    let bmp = null;
    // 1) 숨은 그리기 창에서 (보는 창은 안 멈춤)
    if (!bmp) bmp = rwKey ? await remoteRender(i, k, 'png', 0, (id) => { el._st.rwId = id; }).catch(() => null) : null;
    if (gen !== el._st.gen || docV !== S.docVersion) { if (bmp && bmp.close) bmp.close(); return; }
    el._st.rwId = null;
    if (bmp) {
      tmp = document.createElement('canvas');
      tmp.width = bmp.width;
      tmp.height = bmp.height;
      tmp.getContext('2d').drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
    } else {
      // 2) 안 되면 여기서
      const page = await S.pdf.getPage(i + 1);
      if (gen !== el._st.gen || docV !== S.docVersion) return;
      tmp = document.createElement('canvas');
      const vp = page.getViewport({ scale: k });
      tmp.width = Math.round(vp.width);
      tmp.height = Math.round(vp.height);
      el._st.task = renderPage(page, tmp, k);
      await el._st.task.promise;
      if (gen !== el._st.gen) { tmp.width = tmp.height = 0; return; } // 늦게 끝남: 쪽 크기 캔버스 메모리 바로 돌려줌
    }
    tmp.className = 'pdf';
    swapPdf(el, tmp);
    el._st.done = true;
    el._st.viaPdfjs = !bmp;
    touchHires(i);
    redrawInk(i);
    ensureTile(i);
    el._st.fails = 0;
  } catch (err) {
    if (err && err.name === 'RenderingCancelledException') return;
    console.error(err);
    // 실패(쪽 읽기 오류 등): 배율을 되돌려 다음에 다시 그리게. 잠깐 뒤 몇 번은 스스로 다시
    if (gen === el._st.gen) {
      el._st.scale = 0;
      const n = (el._st.fails = (el._st.fails || 0) + 1);
      if (n <= 3) setTimeout(() => { if (pageEls[i] === el && visible.has(i)) ensureRendered(i); }, 300 * n);
    }
  }
}

// 점검용: 쪽 다시 그리기·상태 보기 (tests/viewerfix-e2e.js)
window.__viewerTest = { setViewDir: (d) => setViewDir(d), rerender: (i) => { const el = pageEls[i]; if (el) { el._st.scale = 0; ensureRendered(i); } }, st: (i) => { const el = pageEls[i]; return el ? { scale: el._st.scale, done: !!el._st.done, fails: el._st.fails || 0, inkDirty: !!el._st.inkDirty } : null; }, visible: () => [...visible] };

/** 페이지 i 의 판서 캔버스 다시 그리기 */
export function redrawInk(i) {
  const el = pageEls[i];
  if (ND()) return ndSyncPage(i);
  if (!el || !el._in || !el._st.scale) return;
  // 화면 밖 쪽(선명한 그림을 남겨 둔 것)은 지금 안 그리고 표시만 → 다시 보일 때(ensureRendered) 그림. 1,000쪽을 한꺼번에 다시 그리지 않게
  if (!visible.has(i)) { el._st.inkDirty = true; return; }
  el._st.inkDirty = false;
  const c = $('canvas.ink', el);
  const s = S.sizes[i];
  const k = el._st.scale;
  // 판서가 없는 쪽은 판서 캔버스를 비워 둠 (쪽 그림만큼 메모리를 또 쓰지 않게)
  if (!S.ann[i] || !shownStrokes(i).length) { c._ink = null; if (c.width) { c.width = 0; c.height = 0; } if (el._tile && el._tile.ink) el._tile.ink.getContext('2d').clearRect(0, 0, el._tile.ink.width, el._tile.ink.height); return; }
  const W = Math.round(s.w * k), H = Math.round(s.h * k);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c._ink = null; }
  const ctx = c.getContext('2d');
  const st = shownStrokes(i);
  const t = el._tile;
  const tk = t && t.img ? [t.x0, t.y0, t.x1, t.y1, t.W, t.H].join() : '';
  // 11/25: 펜을 뗄 때·지우개가 지날 때마다 쪽 판서 전체(3000획 280ms)를 다시 그리던 것 →
  // 뒤에 획만 붙었으면 새 획만 덧그리고(add), 몇 획만 빠지거나 바뀌었으면 그 둘레만 지우고 그 자리에 걸친 획만 다시(chg). 아니면 예전처럼 통째로
  const rec = c._ink;
  const add = inkAdded(rec, st, tk);
  const chg = add ? null : inkChanged(rec, st, tk);
  const order = chg ? inkOrder(st, { screen: true }) : null;
  const map = (x, y) => [x * W, y * H], diag = Math.hypot(W, H);
  if (!(add ? (drawStrokes(ctx, add, map, diag), true) : chg && redrawRegion(ctx, W, H, map, diag, order, chg))) {
    ctx.clearRect(0, 0, W, H);
    drawStrokes(ctx, st, map, diag);
  }
  c._ink = inkRec(st, tk);
  // 보이는 칸 타일이 있으면: 그 자리는 타일 판서(선명)가 그리고 쪽 판서는 비움 (형광펜이 두 번 겹쳐 진해지지 않게)
  if (t && t.img) {
    ctx.clearRect(Math.floor(t.x0 * W) + 1, Math.floor(t.y0 * H) + 1, Math.max(0, Math.ceil((t.x1 - t.x0) * W) - 2), Math.max(0, Math.ceil((t.y1 - t.y0) * H) - 2));
    const ink = t.ink || (t.ink = document.createElement('canvas'));
    ink.className = 'inkt';
    let part = (add || chg) && ink._tk === tk; // 타일 판서도 지난번과 같은 칸이면 바뀐 것만
    if (ink.width !== t.W || ink.height !== t.H) { ink.width = t.W; ink.height = t.H; part = false; }
    Object.assign(ink.style, { left: t.x0 * 100 + '%', top: t.y0 * 100 + '%', width: (t.x1 - t.x0) * 100 + '%', height: (t.y1 - t.y0) * 100 + '%' });
    if (!ink.parentNode) el.insertBefore(ink, $('.objs', el));
    const fw = t.W / (t.x1 - t.x0), fh = t.H / (t.y1 - t.y0); // 쪽 전체 크기(px, 타일 배율)
    const tc = ink.getContext('2d');
    const tmap = (x, y) => [(x - t.x0) * fw, (y - t.y0) * fh], tdiag = Math.hypot(fw, fh);
    if (!(part && (add ? (drawStrokes(tc, add, tmap, tdiag), true) : redrawRegion(tc, t.W, t.H, tmap, tdiag, order, chg)))) {
      tc.clearRect(0, 0, t.W, t.H);
      drawInCanvas(tc, st, tmap, tdiag, t.W, t.H);
    }
    ink._tk = tk;
  }
}
// ---------- 판서 캔버스: 바뀐 것만 다시 그리기 (11/25) ----------
// 그린 뒤 기억: 획 배열·그 순간의 획들·타일 칸·그리는 순서 설정·테이프 열림 — 하나라도 다르면 통째로 다시
const ordKey = () => (ORDER.tapeOnTop ? 1 : 0) + (ORDER.hlOver ? 2 : 0);
const tapeKey = (st) => { let k = ''; for (const x of st) if (x && x.tool === 'tape') k += x.open ? '1' : '0'; return k; }; // 테이프 열림은 그 자리에서 바뀜
const inkRec = (st, tk) => ({ arr: st, n: st.length, snap: st.slice(), tk, ord: ordKey(), tape: tapeKey(st) });
const recOk = (rec, st, tk) => rec && rec.tk === tk && rec.ord === ordKey() && !REPLAY.on && rec.tape === tapeKey(st);
/** 같은 배열 뒤에 획만 붙었으면 그 새 획들, 아니면 null */
function inkAdded(rec, st, tk) {
  if (!rec || rec.arr !== st || st.length <= rec.n || !recOk(rec, st, tk) || !appendSafe(st)) return null;
  for (let k = 0; k < rec.n; k++) if (st[k] !== rec.snap[k]) return null;
  const add = st.slice(rec.n);
  if (add.some((x) => !x || x.tool === 'img')) return null; // 사진·스티커는 맨 아래에 그려야 함
  if (!ORDER.hlOver && add.some((x) => x.tool === 'hl') && st.some((x) => x.tool !== 'hl')) return null; // 형광펜은 글씨 아래로 → 둘레만 다시(chg)
  const hid = tapeHiddenSet(st);
  if (hid.size && add.some((x) => hid.has(x))) return null;
  return add;
}
/** 빠지거나 새로 들어온 획들 (남은 획 순서는 그대로일 때만), 아니면 null */
function inkChanged(rec, st, tk) {
  if (!recOk(rec, st, tk)) return null;
  const now = new Set(st), was = new Set(rec.snap), out = [];
  for (const x of rec.snap) if (!now.has(x)) out.push(x);
  for (const x of st) if (!was.has(x)) out.push(x);
  if (!out.length || out.some((x) => !x || !Array.isArray(x.pts) || x.tool === 'img')) return null;
  let k = 0;
  for (const x of rec.snap) {
    if (!now.has(x)) continue;
    while (k < st.length && !was.has(st[k])) k++;
    if (st[k] !== x) return null;
    k++;
  }
  return out;
}
const NBOX = new WeakMap();
/** 획 둘레(화면 px) + 넉넉한 여유 — 굵기·화살촉·도형 뾰족 모서리·테이프 무늬까지 들어가게 */
function pxBox(x, map, diag) {
  const pts = x.pts;
  let b = NBOX.get(pts);
  if (!b || b.n !== pts.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
    b = { n: pts.length, x0, y0, x1, y1 };
    NBOX.set(pts, b);
  }
  const pad = 6 * Math.max(3, (x.w || 0) * diag) + 12;
  const [a0, a1] = map(b.x0, b.y0), [c0, c1] = map(b.x1, b.y1);
  return [a0 - pad, a1 - pad, c0 + pad, c1 + pad];
}
// 타일 판서: 캔버스 밖 획은 건너뜀 (11/25 성능) — 크게 확대한 타일은 쪽의 일부라 3000획 대부분이 밖인데 경로를 다 만들었음(그려도 픽셀이 안 생김).
// 순서·숨김(뗀 테이프 위 글씨)·흐리게는 쪽 전체 기준 inkOrder 그대로, 그리는 획은 같은 좌표 = drawStrokes 와 같은 픽셀
function drawInCanvas(ctx, st, map, diag, W, H) {
  for (const x of inkOrder(st, { screen: true })) {
    if (x && Array.isArray(x.pts) && x.pts.length && x.tool !== 'img') {
      const b = pxBoxX(x, map, diag);
      if (b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H) continue;
    }
    drawStroke(ctx, x, map, diag);
  }
}
// pxBox + 곡선 메우기(splineFill, 모양 없는 펜만)가 점 사이를 넘칠 수 있는 만큼(가장 긴 마디 — 넘침은 그 0.75배 안): 점이 드문(마우스) 획도 놓치지 않게
const SEGMAX = new WeakMap();
function pxBoxX(x, map, diag) {
  const b = pxBox(x, map, diag);
  if (x.tool !== 'pen' || x.shape || x.pts.length < 3) return b;
  const pts = x.pts;
  let m = SEGMAX.get(pts);
  if (!m || m.n !== pts.length) {
    let dx = 0, dy = 0;
    for (let k = 1; k < pts.length; k++) { const a = Math.abs(pts[k][0] - pts[k - 1][0]), c = Math.abs(pts[k][1] - pts[k - 1][1]); if (a > dx) dx = a; if (c > dy) dy = c; }
    m = { n: pts.length, dx, dy };
    SEGMAX.set(pts, m);
  }
  const [ox, oy] = map(0, 0), [ux, uy] = map(1, 1), e = (m.dx + m.dy) * Math.max(Math.abs(ux - ox), Math.abs(uy - oy));
  return [b[0] - e, b[1] - e, b[2] + e, b[3] + e];
}
/** 바뀐 획들의 둘레(R)만 다시: R 에 걸친 획들을 (그 획들이 다 들어가는) 작은 캔버스에 순서대로 그리고 R 만 옮겨 붙임 → 그렸으면 true, 넓어서 통째로가 나으면 false
 *  작은 캔버스는 그리는 획이 잘리지 않게 그 획들 둘레를 다 품음 — 잘린 획은 안티에일리어싱이 통째로 그릴 때와 조금 달라서 (그래야 결과가 통째로 그린 것과 같음) */
function redrawRegion(ctx, CW, CH, map, diag, order, chg) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const x of chg) {
    if (!x.pts.length) continue;
    const b = pxBox(x, map, diag);
    if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3];
  }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(CW, Math.ceil(x1)); y1 = Math.min(CH, Math.ceil(y1));
  if (!(x1 > x0 && y1 > y0)) return true; // 이 캔버스 밖 — 그릴 것 없음
  const draw = [];
  let X0 = x0, Y0 = y0, X1 = x1, Y1 = y1;
  for (const x of order) {
    if (!x || !x.pts || !x.pts.length) continue;
    const b = pxBox(x, map, diag);
    if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
    draw.push(x);
    if (b[0] < X0) X0 = b[0]; if (b[1] < Y0) Y0 = b[1]; if (b[2] > X1) X1 = b[2]; if (b[3] > Y1) Y1 = b[3];
  }
  X0 = Math.max(0, Math.floor(X0)); Y0 = Math.max(0, Math.floor(Y0)); X1 = Math.min(CW, Math.ceil(X1)); Y1 = Math.min(CH, Math.ceil(Y1));
  if ((X1 - X0) * (Y1 - Y0) > CW * CH * 0.5) return false;
  const tmp = document.createElement('canvas');
  tmp.width = X1 - X0; tmp.height = Y1 - Y0;
  const tc = tmp.getContext('2d');
  tc.translate(-X0, -Y0);
  for (const x of draw) drawStroke(tc, x, map, diag);
  ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
  ctx.drawImage(tmp, x0 - X0, y0 - Y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  tmp.width = tmp.height = 0;
  perfCount('inkPart');
  return true;
}

// ---------- 가림막 / 문제 영역 DOM ----------
export function renderAllObjs() {
  let n = 0;
  pageEls.forEach((el, i) => { n = renderObjs(i, n); });
  regionCounts = S.ann.map((a) => a.regions.length);
}

function renderObjs(i, regionStart) {
  const el = pageEls[i];
  // 안쪽이 없는 쪽(멀리 있음): 번호만 세고 넘어감 — 보이면 ensureInner 가 그림
  if (!el || !el._in) return regionStart + (S.ann[i] && S.ann[i].regions ? S.ann[i].regions.length : 0);
  const objs = $('.objs', el);
  // 올가미 선택 상자는 남김 (옮기기·돌리기 끝나고 판서를 다시 그려도 선택이 풀리지 않게)
  const keep = [...objs.children].filter((c) => c.classList.contains('sel-box') || c.classList.contains('sel-menu') || c.classList.contains('shape-dots'));
  objs.innerHTML = '';
  const pa = S.ann[i];
  for (const c of pa.covers) {
    const d = document.createElement('div');
    d.className = 'cover' + (c.open ? ' open' : '');
    place(d, c);
    d.dataset.kind = 'covers';
    d.dataset.id = c.id;
    d.innerHTML = '<span class="lbl">정답</span><span class="obj-x"><svg><use href="#i-close"/></svg></span><span class="obj-rs"></span>';
    attachObjInput(d, i);
    objs.appendChild(d);
  }
  pa.regions.forEach((r) => {
    const d = document.createElement('div');
    d.className = 'region';
    place(d, r);
    d.dataset.kind = 'regions';
    d.dataset.id = r.id;
    ++regionStart;
    // 라벨(문제 찾기 결과·파일에서 읽은 값)은 글자로만 넣음 — innerHTML 에 섞지 않음 (F11)
    d.innerHTML = '<span class="badge"></span><span class="obj-x"><svg><use href="#i-close"/></svg></span><span class="obj-rs"></span>';
    d.firstChild.textContent = `${r.sec && r.sec !== '공통' ? ({ '확률과 통계': '확통', 미적분: '미적', 기하: '기하' }[r.sec] || (/^(\d+)단원$/.test(r.sec) ? ((k) => (k <= 20 ? String.fromCharCode(0x245f + k) : k + '.'))(+RegExp.$1) : '')) + ' ' : ''}${r.label ? String(r.label).replace(/형 /, ' ') : r.n || regionStart}`;
    // 확인할 곳(번호 빠짐·겹침 등 — regionfix.mjs): 상자를 다르게 보이고 이유를 붙임
    const why = regionHooks.warn && regionHooks.warn(r.id);
    if (why) { d.classList.add('warn'); d.title = why; }
    attachObjInput(d, i);
    objs.appendChild(d);
  });
  for (const f of objsHooks) f(i);
  for (const k of keep) objs.appendChild(k);
  return regionStart;
}
const objsHooks = [];
// 문제 상자 고치기 화면(regionfix.mjs)이 끼우는 것 — warn(id) → 확인할 이유(없으면 빈 값), tap(쪽, 상자, 요소, 누른 자리) → 상자를 터치 눌렀을 때
const regionHooks = { warn: null, tap: null };
export function setRegionHooks(h) { Object.assign(regionHooks, h); }
/** 화면에 그려진 문제 상자 요소 (없으면 null — 멀리 있는 쪽) */
export function regionEl(i, id) { const el = pageEls[i]; return el ? [...el.querySelectorAll('.region')].find((d) => d.dataset.id === id) || null : null; }
/** 문제 상자·가림막을 다시 그린 뒤 부를 함수 (글자 검색 표시) */
export function setObjsHook(f) { objsHooks.push(f); }

function place(d, r) {
  d.style.left = r.x * 100 + '%';
  d.style.top = r.y * 100 + '%';
  d.style.width = r.w * 100 + '%';
  d.style.height = r.h * 100 + '%';
}

// 수업 모드 중엔 뒤에 가려진 쪽 판서를 다시 그리지 않고 모아 뒀다가 수업 모드가 끝나면 (쓸 때마다 버벅이지 않게)
const inkLater = new Set();
let inkLaterAll = false;
const cmEl = document.getElementById('classmode');
const behindClass = () => cmEl && !cmEl.hidden && !document.body.classList.contains('cm-pages'); // 수업 모드 그림판에 가려짐
/** 모든 쪽 판서 다시: 보이는 쪽만 지금 그리고 나머지는 더러움 표시 (다시 보일 때 그림) */
export function redrawInkAll() {
  if (ND()) { ndSyncAll(false); return; }
  for (const el of pageEls) if (el._st.scale) el._st.inkDirty = true;
  for (const i of visible) redrawInk(i);
}
const flushLater = () => {
  if (behindClass() || (!inkLaterAll && !inkLater.size)) return;
  if (inkLaterAll) redrawInkAll(); else for (const i of inkLater) redrawInk(i);
  inkLater.clear(); inkLaterAll = false;
  renderAllObjs();
};
if (cmEl) {
  new MutationObserver(flushLater).observe(cmEl, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(flushLater).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}
on('ann', (pages) => {
  if (behindClass()) { if (!pages) inkLaterAll = true; else pages.forEach((i) => inkLater.add(i)); return; }
  if (!pages) { redrawInkAll(); renderAllObjs(); return; }
  for (const i of pages) redrawInk(i);
  objsChanged(pages);
});
// 가림막·문제 상자: 문제 상자 수가 그대로면 바뀐 쪽만 다시 (번호가 앞 쪽들 상자 수에 따라 매겨져서, 수가 바뀌면 전부)
let regionCounts = [];
function objsChanged(pages) {
  const same = pages.every((i) => regionCounts[i] === (S.ann[i] ? S.ann[i].regions.length : 0)) && regionCounts.length === S.ann.length;
  if (!same) { renderAllObjs(); return; }
  for (const i of pages) {
    let n = 0;
    for (let k = 0; k < i; k++) n += regionCounts[k];
    renderObjs(i, n);
  }
}

const norm = (el, e) => {
  const r = el.getBoundingClientRect();
  return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
};

function attachObjInput(d, i) {
  d.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const kind = d.dataset.kind;
    const list = S.ann[i][kind];
    const obj = list.find((o) => o.id === d.dataset.id);
    if (!obj) return;
    if (e.target.classList.contains('obj-x')) {
      pushUndo(i);
      list.splice(list.indexOf(obj), 1);
      annChanged(i);
      return;
    }
    const pageEl = pageEls[i];
    const [sx, sy] = norm(pageEl, e);
    const orig = { ...obj };
    const resize = e.target.classList.contains('obj-rs');
    let moved = false;
    let undoPushed = false;
    d.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const [x, y] = norm(pageEl, ev);
      const dx = x - sx, dy = y - sy;
      if (!moved && Math.hypot(dx * pageEl.clientWidth, dy * pageEl.clientHeight) * zs() < 4) return;
      moved = true;
      if (!undoPushed) {
        // 이동 전 상태로 되돌릴 수 있게
        Object.assign(obj, orig);
        pushUndo(i);
        undoPushed = true;
      }
      const nr = resize ? clampRect({ ...orig, w: orig.w + dx, h: orig.h + dy })
        : clampRect({ ...orig, x: Math.min(1 - orig.w, Math.max(0, orig.x + dx)), y: Math.min(1 - orig.h, Math.max(0, orig.y + dy)) });
      Object.assign(obj, nr);
      place(d, obj);
    };
    const up = () => {
      d.removeEventListener('pointermove', move);
      d.removeEventListener('pointerup', up);
      d.removeEventListener('pointercancel', up);
      if (!moved && kind === 'covers') obj.open = !obj.open;
      // 문제 상자를 끌지 않고 터치: 고치기 메뉴 (번호 바꾸기·나누기·합치기)
      if (!moved && kind === 'regions' && regionHooks.tap) { regionHooks.tap(i, obj, d, { x: e.clientX, y: e.clientY, ny: sy }); return; }
      if (moved && kind === 'regions') delete obj.unsure; // (12/11) 사람이 끌어 맞춘 상자 = 확인함
      annChanged(i);
    };
    d.addEventListener('pointermove', move);
    d.addEventListener('pointerup', up);
    d.addEventListener('pointercancel', up);
  });
}

// ---------- 페이지 위 입력 ----------
// 쪽마다 붙이던 리스너를 #pages 한 곳에 위임 (P19) — 눌린 쪽은 e.target.closest('.page')
pagesEl.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('.page');
    if (!el || el.parentNode !== pagesEl) return;
    // 쪽 왼쪽 위 북마크 단추 (11/20): 손가락·마우스로 터치 = 북마크. 펜슬은 그 자리에도 그대로 씀
    pbmDown = null;
    if (e.target.closest('.pbm') && e.pointerType !== 'pen') {
      // 쓰는 중(펜슬을 막 뗀 1.5초 안) 닿은 손·손바닥(넓게 닿음)은 북마크로 안 침 — 왼손잡이 손바닥이 아래 쪽 머리에 닿아 북마크가 켜지던 것 막기
      const palm = e.pointerType === 'touch' && (Date.now() - lastPenT < 1500 || e.width > 60 || e.height > 60);
      if (!palm) pbmDown = { id: e.pointerId, i: +el.dataset.i, x: e.clientX, y: e.clientY, t: Date.now() };
      e.stopPropagation(); return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 손가락 쓰기(켬): 손바닥만 한 터치는 무시, 두 번째 손가락이 오면(확대) 쓰던 손가락 획은 버리고 이것도 안 씀
    if (e.pointerType === 'touch') {
      if (e.width > 128 || e.height > 128) return; // 손바닥만 (지름 128 — 아이패드 손가락 끝은 지름 40~100 이라 예전 40 은 손가락 쓰기도 막았음)
      const two = fingersDown.size > 0;
      fingersDown.add(e.pointerId);
      if (two) { for (const id of fingersDown) abortStroke(id); return; }
    }
    ensureInner(el);
    const i = +el.dataset.i;
    const t = S.tool;
    if (t === 'select') return tapToPeel(el, i, e);
    if (t === 'laser' || t === 'vanish') return;
    // 펜 설정·사진 판·선택을 이 포인터로 '바깥 터치' 해 닫았으면 닫기만 (점이 찍히지 않게)
    if ((t === 'pen' || t === 'hl' || t === 'fn' || t === 'tape') && isSwallowed(e)) { window.__penSwallow = null; e.preventDefault(); return; }
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    busyInput = true;
    const done = () => { busyInput = false; window.removeEventListener('pointerup', done, true); window.removeEventListener('pointercancel', done, true); };
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
    if (t === 'pen' || t === 'hl' || t === 'fn' || t === 'tape') return startStroke(el, i, e);
    if (t === 'eraser') return startErase(el, i, e);
    if (t === 'lasso') return startLasso(el, i, e);
    if (t === 'cover' || t === 'region') return startRect(el, i, e, t === 'cover' ? 'covers' : 'regions');
});

let pbmDown = null, lastPenT = 0;
for (const t of ['pointerdown', 'pointerup']) window.addEventListener(t, (e) => { if (e.pointerType === 'pen') lastPenT = Date.now(); }, true);
// 터치는 pointerup 으로 받음 — 아이패드 네이티브 문서 화면에선 손가락 click 이 안 올 때가 있음 (손 도구 tapToPeel 과 같은 방식)
window.addEventListener('pointerup', (e) => {
  const d = pbmDown;
  if (!d || e.pointerId !== d.id) return;
  pbmDown = null;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12 || Date.now() - d.t > 800) return;
  const ops = window.__app && window.__app.pageOps;
  if (ops && ops.bookmark) ops.bookmark([d.i]);
}, true);
window.addEventListener('pointercancel', (e) => { if (pbmDown && e.pointerId === pbmDown.id) pbmDown = null; }, true);
pagesEl.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.pbm')) { e.stopPropagation(); e.preventDefault(); } }, true);
// 북마크가 바뀌면 그려 둔 쪽들의 단추 모양도
on('bookmarks', () => { for (const el of pageEls) { if (!el._in) continue; const b = el.querySelector('.pbm'); if (b) b.classList.toggle('on', !!(S.ann[+el.dataset.i] && S.ann[+el.dataset.i].bm)); } });

// 닿아 있는 손가락 (손가락 쓰기: 두 번째 손가락이 오면 쓰던 획 버림)
const fingersDown = new Set();
for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, (e) => { if (e.pointerType === 'touch') fingersDown.delete(e.pointerId); }, true);

/** 손(선택) 도구: 테이프를 터치하면 떼기/붙이기 (끌면 평소처럼 넘기기) */
function tapToPeel(el, i, e) {
  const sx = e.clientX, sy = e.clientY, t0 = Date.now(), id = e.pointerId;
  const up = (ev) => {
    if (ev.pointerId !== id) return;
    window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
    if (ev.type !== 'pointerup' || Date.now() - t0 > 500 || Math.hypot(ev.clientX - sx, ev.clientY - sy) > (ev.pointerType === 'touch' ? 10 : 6)) return; // 손가락은 떨림이 커서 10
    const [x, y] = norm(el, ev);
    if (toggleTapeAt(S.ann[i].strokes, x, y, S.sizes[i].h / S.sizes[i].w)) { annChanged(i); return; }
    followLinkAt(i, x, y); // 링크 버튼(linkbtn.mjs): 톡 하면 그 파일·그 쪽으로
  };
  window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
}
/** 펜 도구로 터치해도(손가락·마우스): 테이프 → 떼기/붙이기, 가림막 → 열기/닫기, 사진·스티커 → 고르기 */
function tapObject(i, x0, y0) {
  if (toggleTapeAt(S.ann[i].strokes, x0, y0, S.sizes[i].h / S.sizes[i].w)) { annChanged(i); return true; }
  const cover = S.ann[i].covers.find((c) => inRect(c, x0, y0));
  if (cover) { cover.open = !cover.open; annChanged(i); return true; }
  if (followLinkAt(i, x0, y0)) return true; // 링크 버튼은 고르지 않고 이동 (고르기는 꾹·올가미)
  const k = imgAt(i, x0, y0);
  if (k >= 0) { selectOnPage(i, [k]); return true; }
  return false;
}
/** (x,y) 아래의 링크 버튼 번호 — 없으면 -1 */
export function linkBtnAt(i, x, y) { const k = S.ann[i] ? imgAt(i, x, y) : -1; return k >= 0 && S.ann[i].strokes[k].link ? k : -1; }
function followLinkAt(i, x, y) {
  const k = linkBtnAt(i, x, y), LB = window.__linkBtn;
  if (k < 0 || !LB) return false;
  return LB.follow(S.ann[i].strokes[k].link) || true;
}
/** (x,y) 아래의 사진·스티커 (위에 놓인 것 먼저) — 없으면 -1 */
function imgAt(i, x, y) {
  const list = S.ann[i].strokes;
  for (let k = list.length - 1; k >= 0; k--) { const s = list[k]; if (s && s.tool === 'img' && s.pts && s.pts.length >= 4 && pointInPoly(x, y, s.pts)) return k; }
  return -1;
}

/** 손가락 터치(아이패드): 그 자리 테이프 떼기/붙이기 · 가림막 열기/닫기 → 바꿨으면 true */
export function viewerTapAt(cx, cy) {
  const hit = document.elementsFromPoint(cx, cy).find((n) => n.closest && n.closest('.page'));
  const el = hit && hit.closest('.page');
  if (!el || el.dataset.i == null) return false;
  const i = +el.dataset.i;
  if (!S.ann[i]) return false;
  const [x, y] = norm(el, { clientX: cx, clientY: cy });
  return tapObject(i, x, y);
}

function trackPointer(el, e, onMove, onUp) {
  const id = e.pointerId;
  const move = (ev) => {
    if (ev.pointerId !== id) return;
    const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    for (const c of evs.length ? evs : [ev]) onMove(c);
  };
  const up = (ev) => {
    if (ev.pointerId !== id) return;
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    onUp(ev);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/** 페이지 위 임시 캔버스 (그리는 중인 획·올가미 미리보기) */
// 펜을 댈 때마다 쪽 크기 캔버스를 새로 만들지 않고 하나를 다시 씀 (크기가 같으면 지우기만)
let liveCanvas = null;
function liveLayer(el, i) {
  const c = liveCanvas || (liveCanvas = Object.assign(document.createElement('canvas'), { className: 'inklive' }));
  // 안드로이드: 쓰는 중인 선 캔버스는 화면 합성을 기다리지 않고 바로 (desynchronized — 처음 한 번 정하면 그대로)
  if (!c._ctxSet) { c._ctxSet = true; if (document.documentElement.classList.contains('android')) { try { c.getContext('2d', { desynchronized: true }); } catch {} } }
  const k = el._st.scale || S.zoom * dpr();
  // 크게 확대해 '보이는 칸 타일'이 있으면: 쓰는 동안의 선도 그 칸만 타일 해상도로 (쪽 전체 배율은 상한이 있어 흐림)
  const t = el._tile;
  const kt = t && t.W && t.x1 > t.x0 && t.y1 > t.y0 ? t.W / ((t.x1 - t.x0) * S.sizes[i].w) : 0;
  if (kt > k * 1.05) {
    const Wf = S.sizes[i].w * kt, Hf = S.sizes[i].h * kt, ox = t.x0 * Wf, oy = t.y0 * Hf;
    const W = Math.round((t.x1 - t.x0) * Wf), H = Math.round((t.y1 - t.y0) * Hf);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    c.style.cssText = `position:absolute;left:${t.x0 * 100}%;top:${t.y0 * 100}%;width:${(t.x1 - t.x0) * 100}%;height:${(t.y1 - t.y0) * 100}%;pointer-events:none`;
    el.insertBefore(c, $('.objs', el));
    return { ctx, map: (x, y) => [x * Wf - ox, y * Hf - oy], diag: Math.hypot(Wf, Hf), clear: () => ctx.clearRect(0, 0, W, H), remove: () => { ctx.clearRect(0, 0, W, H); c.remove(); } };
  }
  const W = Math.round(S.sizes[i].w * k), H = Math.round(S.sizes[i].h * k);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  el.insertBefore(c, $('.objs', el));
  return { ctx, map: (x, y) => [x * W, y * H], diag: Math.hypot(W, H), clear: () => ctx.clearRect(0, 0, W, H), remove: () => { ctx.clearRect(0, 0, W, H); c.remove(); } };
}
function startStroke(el, i, e) {
  const live = liveLayer(el, i);
  captureStroke({
    el, e, tool: S.tool, color: currentColor(), w: currentWidth(),
    // 쪽 밖 점은 버리고 경계에서 끊음 (예전엔 경계로 눌러 붙여서 쪽 끝을 따라 가로줄이 생김)
    toNorm: (ev) => norm(el, ev),
    clip: true,
    aspect: S.sizes[i].h / S.sizes[i].w,
    list: () => S.ann[i].strokes,
    live,
    onLive: (st) => { if (window.__roomLive) window.__roomLive(i, st); },
    // 펜슬을 대고 0.5초 가만히 → 그 포인터로 올가미 (끌면 둘러 고르기, 떼면 그 자리 하나)
    // 링크 위에서 꾹이면 올가미 대신 링크 열기 (links.mjs)
    onHoldSelect: (ev) => {
      live.remove();
      const L = window.__links, [lx, ly] = norm(el, ev), hit = L && L.linkHit(i, lx, ly);
      if (hit) { L.openLink(hit); return; }
      startLasso(el, i, ev);
    },
    onTap: ([x0, y0], o = {}) => {
      // 녹음 다시 듣기 중: 필기를 터치 → 그 획을 쓰던 순간부터
      if (window.__recTap && window.__recTap(i, x0, y0)) { live.remove(); return true; }
      // 탭(거의 안 움직임)으로 테이프·가림막을 누르면 떼기/붙이기 — 펜으로 터치는 점 찍기라 안 열림
      // 펜슬로 링크 버튼을 톡: 점을 찍지 않고 이동 (테이프·가림막은 펜슬 톡으로 안 열리지만 버튼은 '누르는 것'이라 예외 — 12/02)
      if (o.pen && followLinkAt(i, x0, y0)) { live.remove(); return true; }
      if (!o.pen && tapObject(i, x0, y0)) { live.remove(); return true; }
      if (S.tool === 'tape') { live.remove(); return true; } // 테이프 도구로 빈 곳을 터치: 점 테이프를 만들지 않음
      return false;
    },
    onDone: (stroke) => {
      live.remove();
      // 낙서로 지우기: 글씨 위를 지그재그로 박박 → 그 아래 획을 지움 (낙서 획은 안 남김)
      const sc = INK.scribbleErase !== false ? scribbleErase(S.ann[i].strokes, stroke, S.sizes[i].h / S.sizes[i].w) : null;
      if (sc) { pushUndo(i); S.ann[i].strokes = sc.strokes; redrawInk(i); annChanged(i); emit('scribbled', sc.n); return; }
      pushUndo(i);
      S.ann[i].strokes.push(stroke);
      annChanged(i);
      if (stroke.shape) editShape(selectionOpts(el, i), S.ann[i].strokes.length - 1); // 굿노트처럼 파란 점
    },
  });
}

function startErase(el, i, e) {
  let pushed = false;
  let eraseT = 0, eraseLast = 0;
  captureErase({
    el, e,
    toNorm: (ev) => norm(el, ev),
    aspect: S.sizes[i].h / S.sizes[i].w,
    radius: ERASER_SIZES[INK.eraserSize] * Math.max(0.6, Math.min(2, 1.5 / S.zoom)),
    cursorPx: ERASER_SIZES[INK.eraserSize] * Math.max(0.6, Math.min(2, 1.5 / S.zoom)) * visW(el),
    get: () => S.ann[i].strokes,
    set: (st) => { S.ann[i].strokes = st; },
    onFirst: () => { pushUndo(i); pushed = true; },
    // 아이패드: 지울 때마다 쪽 판서 전체를 네이티브로 다시 보내면(3000획 쪽 한 번에 18ms·2.2MB) 지우개가 밀림 → 0.05초에 한 번만, 뗄 때 마지막으로 (11/25)
    redraw: () => {
      if (!ND()) return redrawInk(i);
      const now = performance.now();
      if (now - eraseLast >= 50) { eraseLast = now; clearTimeout(eraseT); eraseT = 0; redrawInk(i); }
      else if (!eraseT) eraseT = setTimeout(() => { eraseT = 0; eraseLast = performance.now(); redrawInk(i); }, 50 - (now - eraseLast));
    },
    onEnd: () => { clearTimeout(eraseT); eraseT = 0; if (pushed) annChanged(i); else redrawInk(i); emit('eraseEnd', pushed); },
  });
}

function selectionOpts(el, i) {
  return {
    container: $('.objs', el),
    page: i,
    aspect: S.sizes[i].h / S.sizes[i].w,
    get: () => S.ann[i].strokes,
    set: (st) => { S.ann[i].strokes = st; },
    before: () => pushUndo(i),
    after: (quick) => { if (quick) redrawInk(i); else annChanged(i); },
    // 끄는 동안 고른 획 숨기기 (set) / 다시 보이기 (null)
    hide: (set, quiet) => { if (set && set.size) selHide.set(i, set); else selHide.delete(i); if (!quiet) redrawInk(i); },
    // 고른 것을 다른 쪽 위로 끌어 놓으면 그 쪽으로 옮김
    xpage: {
      at: (cx, cy) => { const p = pagePointAt(cx, cy); return p && p.i !== i && S.ann[p.i] ? p.i : -1; },
      lift: (on) => { el.style.zIndex = on ? '4' : ''; },
      drop: (cx, cy, moved, idx) => moveToPage(i, cx, cy, moved, idx),
    },
  };
}
/** 쪽 i 에서 고른 획(idx, 손을 따라 옮긴 모양 moved)을 (cx,cy) 아래 쪽으로 옮김 — 되돌리기 한 번에 두 쪽 다 → 옮겼으면 true */
function moveToPage(i, cx, cy, moved, idx) {
  const p = pagePointAt(cx, cy);
  if (!p || p.i === i || !S.ann[p.i] || !S.ann[i]) return false;
  const j = p.i;
  const elI = pageEls[i], elJ = ensureInner(pageEls[j]);
  if (!elI || !elJ) return false;
  const ri = elI.getBoundingClientRect(), rj = elJ.getBoundingClientRect();
  if (!ri.width || !rj.width) return false;
  const kd = Math.hypot(ri.width, ri.height) / Math.hypot(rj.width, rj.height); // 굵기는 쪽 대각선 기준 → 화면에서 같은 굵기로
  const tapes = new Set(moved.filter((s) => s.tool === 'tape' && s.id).map((s) => s.id));
  const add = moved.map((s) => {
    const o = { ...s, w: s.w * kd, pts: s.pts.map((q) => { const x = (ri.left + q[0] * ri.width - rj.left) / rj.width, y = (ri.top + q[1] * ri.height - rj.top) / rj.height; return q.length > 2 ? [x, y, q[2]] : [x, y]; }) };
    if (o.on && !tapes.has(o.on)) delete o.on; // 같이 안 옮긴 테이프에 묶였던 글씨는 풀어 줌
    return o;
  });
  // 끌기 시작 때 넣은 이 쪽 기록(pushUndo(i))에 옮겨 갈 쪽도 더함 → 되돌리기 한 번
  const top = S.undo[S.undo.length - 1];
  if (top && top.pages && top.pages[i] && !top.pages[j]) top.pages[j] = clonePage(S.ann[j]);
  else pushUndoEntry({ bytes: S.bytes, pages: { [i]: clonePage(S.ann[i]), [j]: clonePage(S.ann[j]) } });
  const rm = new Set(idx);
  S.ann[i].strokes = S.ann[i].strokes.filter((_, k) => !rm.has(k));
  const start = S.ann[j].strokes.length;
  S.ann[j].strokes.push(...add);
  annChanged([i, j]);
  setTimeout(() => selectOnPage(j, add.map((_, k) => start + k)), 30);
  return true;
}

function startLasso(el, i, e) {
  clearSelection();
  const live = liveLayer(el, i);
  captureLasso({
    el, e, toNorm: (ev) => norm(el, ev), live,
    onDone: (poly) => { live.remove(); if (poly.length) openSelection(selectionOpts(el, i), poly); },
  });
}

/** 쪽 i 의 획 idx 들을 바로 고름 (사진·스티커를 넣은 직후) */
export function selectOnPage(i, idx) {
  const el = ensureInner(pageEls[i]);
  return el ? selectIdx(selectionOpts(el, i), idx) : false;
}
/** 화면 좌표 → { i, nx, ny } (그 자리의 쪽, 쪽 기준 0~1). 쪽 밖이면 null */
export function pagePointAt(cx, cy) {
  const near = [S.current, ...Array.from({ length: 8 }, (_, k) => S.current + (k % 2 ? -1 : 1) * (Math.floor(k / 2) + 1))];
  for (const i of near) {
    const el = pageEls[i];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { i, nx: (cx - r.left) / r.width, ny: (cy - r.top) / r.height };
  }
  return null;
}
/** 지금 보이는 곳의 가운데 → { i, nx, ny } (가운데가 쪽 사이면 지금 쪽에서 보이는 부분의 가운데) */
export function viewCenterPoint() {
  const vr = viewer.getBoundingClientRect();
  const p = pagePointAt(vr.left + vr.width / 2, vr.top + vr.height / 2);
  if (p) return p;
  const i = Math.max(0, Math.min(S.current, pageEls.length - 1));
  const el = pageEls[i];
  if (!el) return { i: 0, nx: 0.5, ny: 0.5 };
  const r = el.getBoundingClientRect();
  const top = Math.max(r.top, vr.top), bot = Math.min(r.bottom, vr.bottom);
  const ny = bot > top ? ((top + bot) / 2 - r.top) / r.height : 0.5;
  return { i, nx: 0.5, ny: Math.max(0.1, Math.min(0.9, ny)) };
}

/** 그 자리(쪽 i 의 nx,ny)에 붙여넣기 — 꾹 누른 곳 메뉴 (11/25) */
export function pasteAt(i, nx, ny) {
  const el = ensureInner(pageEls[i]);
  if (el) pasteInto({ ...selectionOpts(el, i), at: { nx, ny }, key: 'at' + i });
}
// 맥·윈도우: 쪽 위 오른쪽 클릭(두 손가락 클릭) → 같은 메뉴
viewer.addEventListener('contextmenu', (e) => {
  if (!e.target.closest || !e.target.closest('.page') || e.target.closest('.sel-box, .sel-menu, .memo-box, input, textarea')) return;
  e.preventDefault();
  emit('pagemenu', { x: e.clientX, y: e.clientY });
});
/** 붙여넣기 (⌘V): 지금 보이는 곳 가운데에 (연달아 붙이면 조금씩 비켜서) */
export function pasteHere() {
  const at = viewCenterPoint();
  const i = at && pageEls[at.i] ? at.i : S.current;
  const el = ensureInner(pageEls[i]);
  if (el) pasteInto({ ...selectionOpts(el, i), at: at && at.i === i ? { nx: at.nx, ny: at.ny } : { nx: 0.5, ny: 0.5 }, key: String(i) });
}

function startRect(el, i, e, kind) {
  const [sx, sy] = norm(el, e);
  const box = document.createElement('div');
  box.className = 'drag-rect';
  $('.objs', el).appendChild(box);
  let cur = { x: sx, y: sy, w: 0, h: 0 };
  trackPointer(el, e, (ev) => {
    const [x, y] = norm(el, ev);
    cur = { x: Math.min(sx, x), y: Math.min(sy, y), w: Math.abs(x - sx), h: Math.abs(y - sy) };
    place(box, cur);
  }, () => {
    box.remove();
    if (cur.w * el.clientWidth * zs() < 8 || cur.h * el.clientHeight * zs() < 8) return;
    pushUndo(i);
    const r = clampRect({ id: uid(), ...cur }, 0.005);
    if (kind === 'covers') r.open = false;
    S.ann[i][kind].push(r);
    if (kind === 'regions') document.body.classList.add('show-regions');
    annChanged(i);
  });
}

// 지우개 동그라미 커서
const ecur = document.createElement('div');
ecur.className = 'eraser-cursor';
ecur.hidden = true;
document.body.appendChild(ecur);
viewer.addEventListener('pointermove', (e) => {
  if (S.tool !== 'eraser') { ecur.hidden = true; return; }
  const pageEl = e.target.closest && e.target.closest('.page');
  if (!pageEl) { ecur.hidden = true; return; }
  const r = ERASER_SIZES[INK.eraserSize] * Math.max(0.6, Math.min(2, 1.5 / S.zoom)) * visW(pageEl);
  ecur.hidden = false;
  Object.assign(ecur.style, { left: e.clientX - r + 'px', top: e.clientY - r + 'px', width: r * 2 + 'px', height: r * 2 + 'px' });
});
viewer.addEventListener('pointerleave', () => { ecur.hidden = true; });
// 펜슬·손가락은 떼면 동그라미도 치움 (아이패드: 펜슬을 떼도 pointerleave 가 안 와서, 터치 건드리기만 하면 동그라미가 그 자리에 남던 것 — 11/25 피드백)
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { if (e.pointerType !== 'mouse') ecur.hidden = true; }, true);

// 펜 띄움: 펜 끝 미리보기 / 펜슬 띄우면 레이저
const tip = makeTip();
viewer.addEventListener('pointermove', (e) => {
  if (S.tool !== 'pen' && S.tool !== 'hl') return tip.hide();
  const pageEl = e.target.closest && e.target.closest('.page');
  if (!pageEl) return tip.hide();
  tip.move(e, { tool: S.tool, color: currentColor(), px: currentWidth() * Math.hypot(pageEl.clientWidth, pageEl.clientHeight) * zs() });
});
viewer.addEventListener('pointerdown', () => tip.hide(), true);
viewer.addEventListener('pointerleave', () => tip.hide());
viewer.addEventListener('scroll', () => tip.hide(), { passive: true });

// 레이저(일반 보기)
viewer.addEventListener('pointermove', (e) => {
  if (S.tool !== 'laser') return;
  if (e.pointerType !== 'mouse' && !e.buttons) return;
  laserAt(e.clientX, e.clientY);
});
viewer.addEventListener('pointerdown', (e) => { if (S.tool === 'laser') laserAt(e.clientX, e.clientY); });
// 기화펜(일반 보기): 쓰고 잠시 뒤 사라짐. 넘기면 지움
attachVanish(viewer, () => S.tool === 'vanish' && !!$('#classmode') && $('#classmode').hidden);
viewer.addEventListener('scroll', () => { if (S.tool === 'vanish') vanishClear(); }, { passive: true });

// 옆으로 넘기기: 마우스 휠(위아래)도 옆으로
// 화면 맞춤(한 장씩 착 붙음)일 땐 scrollLeft 를 조금씩 밀면 착 붙기가 제자리로 되돌려 버림 → 위아래 휠을 모아 문턱을 넘으면 한 장 넘기고,
// 휠이 150ms 조용해질 때까지(트랙패드 관성) 더 안 받음. 트랙패드 가로 밀기는 착 붙기(scroll-snap)가 맡음
const WHEEL_STEP = 60;
const hw = { acc: 0, lock: false, last: -1e9 };
const wheelPx = (e, d) => d * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? viewer.clientHeight : 1);
let hTarget = { i: -1, at: 0 }; // 방금 넘기라고 한 쪽 (부드럽게 넘어가는 중엔 S.current 가 아직 옛 쪽일 수 있음)
/** 옆으로 넘기기: 한 장 앞·뒤로 (부드럽게) */
export function flipPage(dir) {
  if (!S.pdf || !pageEls.length) return;
  const base = performance.now() - hTarget.at < 700 && hTarget.i >= 0 ? hTarget.i : S.current;
  const i = Math.max(0, Math.min(pageEls.length - 1, base + dir));
  hTarget = { i, at: performance.now() };
  scrollToPage(i, true);
}
viewer.addEventListener('wheel', (e) => {
  if (viewDir !== 'h' || e.ctrlKey || !S.pdf || ND()) return;
  const vert = Math.abs(e.deltaY) > Math.abs(e.deltaX);
  if (viewer.classList.contains('snap')) {
    if (!vert) return; // 가로 밀기는 착 붙기가
    e.preventDefault();
    // 조용했던 시간은 이벤트 시각으로 잼 (화면이 바빠 이벤트가 밀려 와도 관성 꼬리를 새 밀기로 잘못 알지 않게)
    const now = e.timeStamp || performance.now();
    if (now - hw.last > 150) { hw.acc = 0; hw.lock = false; }
    hw.last = now;
    if (hw.lock) return;
    hw.acc += wheelPx(e, e.deltaY);
    if (Math.abs(hw.acc) >= WHEEL_STEP) { const d = Math.sign(hw.acc); hw.acc = 0; hw.lock = true; flipPage(d); }
    return;
  }
  if (vert && viewer.scrollHeight <= viewer.clientHeight + 2) { e.preventDefault(); viewer.scrollLeft += e.deltaY; }
}, { passive: false });
// 트랙패드 핀치(= ctrl+휠 로 들어옴) / 마우스 ctrl+휠 확대
viewer.addEventListener('wheel', (e) => {
  if (!e.ctrlKey || !S.pdf) return;
  e.preventDefault();
  let factor;
  if (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) factor = Math.exp(-e.deltaY / 100); // 핀치: 손가락 벌린 만큼 그대로
  else factor = e.deltaY < 0 ? 1.15 : 1 / 1.15; // 마우스 휠 한 칸
  zoomAt(factor, { x: e.clientX, y: e.clientY });
}, { passive: false });

// 쪽 위에 떠 있는 도구 칸 위에서 굴린 휠도 쪽으로 (11/19: 커서가 도구 칸 위에 있으면 쪽이 안 움직이던 것)
// 도구 칸이 넘쳐 옆으로 미는 휠은 lego.mjs 가 먼저 받음(defaultPrevented)
document.addEventListener('wheel', (e) => {
  if (e.defaultPrevented || !S.pdf || ND() || cmShown()) return;
  const o = e.target && e.target.closest && e.target.closest('#toolpill, .lego-xpill');
  if (!o || !document.body.classList.contains('pill-float')) return;
  e.preventDefault();
  const fw = new WheelEvent('wheel', { bubbles: false, cancelable: true, clientX: e.clientX, clientY: e.clientY, deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
  viewer.dispatchEvent(fw); // 확대(ctrl+휠)·옆으로 넘기기 휠은 보기 칸의 처리기가
  if (fw.defaultPrevented) return;
  const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? viewer.clientHeight : 1;
  viewer.scrollBy(e.shiftKey && !e.deltaX ? e.deltaY * k : e.deltaX * k, e.shiftKey && !e.deltaX ? 0 : e.deltaY * k);
}, { passive: false });

// 스크롤이 멈추면 크게 확대한 쪽의 보이는 칸 타일을 새로
let tileTimer = 0;
if (TILE) viewer.addEventListener('scroll', () => { if (pl || window.__cpPinch) return; clearTimeout(tileTimer); tileTimer = setTimeout(() => { if (pl || window.__cpPinch) return; for (const i of visible) ensureTile(i); }, 140); }, { passive: true });
// 현재 페이지 추적
let scrollRaf = 0;
function updateCurrent() {
  const vr = viewer.getBoundingClientRect();
  const h = viewDir === 'h';
  const mid = h ? vr.left + viewer.clientWidth * 0.5 : vr.top + viewer.clientHeight * 0.4;
  let cur = S.current;
  const list = visible.size ? visible : pageEls.map((_, i) => i);
  let best = Infinity;
  for (const i of list) {
    const r = pageEls[i].getBoundingClientRect();
    if (h) { const d = Math.abs((r.left + r.right) / 2 - mid); if (d < best) { best = d; cur = i; } continue; }
    if (r.top <= mid && r.bottom >= mid) { cur = i; break; }
  }
  if (cur !== S.current) { S.current = cur; emit('current'); }
}
viewer.addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateCurrent(); });
});

/** 쪽 머리를 화면 위 몇 px 에 둘지: 떠 있는 도구 칸이 보기 칸 위를 덮고 있으면 그 아래로 (쪽 머리 48px 가 가려지던 것) */
function topInset(min = 16) {
  if (!document.body.classList.contains('pill-float')) return min;
  const p = document.getElementById('toolpill');
  if (!p || p.hidden || p.offsetParent === null) return min;
  const pr = p.getBoundingClientRect(), vr = viewer.getBoundingClientRect();
  if (!pr.height || pr.bottom <= vr.top || pr.top > vr.top + vr.height / 3 || pr.right <= vr.left || pr.left >= vr.right) return min;
  return Math.max(min, Math.round(pr.bottom - vr.top + 8));
}
export function scrollToPage(i, smooth = false) {
  const el = pageEls[i];
  if (!el) return;
  if (viewDir === 'h') {
    // 옆으로: 그 쪽을 화면 가운데에
    if (ND()) { const z = Math.max(0.1, nd.state.zoom); ndView({ x: el.offsetLeft + el.offsetWidth / 2 - viewer.clientWidth / 2 / z, y: 0, animated: smooth }); S.current = i; emit('current'); return; }
    viewer.scrollTo({ left: pageScrollX(i, 0.5) - viewer.clientWidth / 2, behavior: smooth ? 'smooth' : 'auto' });
    S.current = i; emit('current'); return;
  }
  const pad = topInset();
  if (ND()) { ndView({ y: el.offsetTop - pad / Math.max(0.1, nd.state.zoom), animated: smooth }); S.current = i; emit('current'); return; }
  viewer.scrollTo({ top: pageScrollY(i) - pad, behavior: smooth ? 'smooth' : 'auto' });
  S.current = i;
  emit('current');
}

/** 페이지 i 의 rect(0..1)가 화면 위쪽에 오도록 이동하고 잠깐 반짝임 */
export function scrollToRect(i, rect, smooth = true) {
  const el = pageEls[i];
  if (!el) return;
  const pad = topInset(24);
  const top = pageScrollY(i, rect.y) - pad;
  const left = pageScrollX(i, rect.x) - 24;
  // 옆으로 넘기기(가로 보기): 그 쪽을 가운데로 (11/19 — 위아래로만 옮겨 쪽이 안 바뀌었음)
  if (viewDir === 'h') scrollToPage(i, smooth);
  else if (ND()) ndView({ y: el.offsetTop + rect.y * el.offsetHeight - pad / Math.max(0.1, nd.state.zoom), animated: smooth });
  else viewer.scrollTo({ top, left: viewer.scrollWidth > viewer.clientWidth ? left : 0, behavior: smooth ? 'smooth' : 'auto' });
  S.current = i;
  emit('current');
  const f = document.createElement('div');
  f.className = 'flash';
  f.style.left = rect.x * 100 + '%';
  f.style.top = rect.y * 100 + '%';
  f.style.width = rect.w * 100 + '%';
  f.style.height = rect.h * 100 + '%';
  $('.objs', ensureInner(el)).appendChild(f);
  setTimeout(() => f.remove(), 2600);
}

// ---------- 키보드로 넘기기 (app.mjs keydown 이 부름) ----------
// 펜 획·단추 클릭 뒤엔 #viewer 에 초점이 없어 브라우저 기본 스크롤(스페이스·방향키)이 안 먹었음 → 직접
let kbT = { top: 0, left: 0, at: 0 }; // 방금 키로 보낸 자리 (부드럽게 가는 중에 또 누르면 거기서 이어서)
const kbFresh = () => !ND() && performance.now() - kbT.at < 450;
const canScrollX = () => (ND() ? nd.state.zoom > 1.01 : viewer.scrollWidth > viewer.clientWidth + 2);
const canScrollY = () => (ND() ? viewDir !== 'h' || nd.state.zoom > 1.01 : viewer.scrollHeight > viewer.clientHeight + 2);
/** 화면을 dx,dy(px) 만큼 옮김 */
export function scrollViewBy(dx, dy, smooth = true) {
  if (!S.pdf) return;
  if (ND()) {
    const z = Math.max(0.1, nd.state.zoom), o = { animated: smooth };
    if (dx) o.x = (-nd.state.tx + dx) / z;
    if (dy) o.y = (-nd.state.ty + dy) / z;
    ndView(o);
    return;
  }
  const f = kbFresh();
  const top = Math.max(0, Math.min(viewer.scrollHeight - viewer.clientHeight, (f ? kbT.top : viewer.scrollTop) + dy));
  const left = Math.max(0, Math.min(viewer.scrollWidth - viewer.clientWidth, (f ? kbT.left : viewer.scrollLeft) + dx));
  kbT = { top, left, at: performance.now() };
  viewer.scrollTo({ top, left, behavior: smooth ? 'smooth' : 'auto' });
}
// 세로 자리: 보통은 scrollTop, 아이패드 네이티브 화면은 -ty (둘 다 '확대된 화면 px')
function vPos() {
  if (ND()) {
    const z = Math.max(0.1, nd.state.zoom);
    return { y: -nd.state.ty, top: (i) => pageEls[i].offsetTop * z, bot: (i) => (pageEls[i].offsetTop + pageEls[i].offsetHeight) * z, max: Math.max(0, pagesH * z - viewer.clientHeight) };
  }
  return { y: kbFresh() ? kbT.top : viewer.scrollTop, top: (i) => pageScrollY(i, 0), bot: (i) => pageScrollY(i, 1), max: Math.max(0, viewer.scrollHeight - viewer.clientHeight) };
}
function goY(y, P, smooth = true) {
  y = Math.max(0, Math.min(P.max, y));
  if (ND()) { ndView({ y: y / Math.max(0.1, nd.state.zoom), animated: smooth }); return; }
  kbT = { top: y, left: viewer.scrollLeft, at: performance.now() };
  viewer.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
}
/** 화면 위 끝에 걸친 쪽 (쪽 사이 틈이면 다음 쪽) */
function pageAtTop(P) {
  for (let k = 0; k < pageEls.length; k++) if (P.bot(k) > P.y + 2) return k;
  return pageEls.length - 1;
}
/**
 * PageDown/PageUp: 세로 보기에서 쪽 아래가 화면 밖이면 화면 0.85배만큼, 쪽 끝이 보이면 다음 쪽 머리 (쪽 아래 절반을 건너뛰지 않게).
 * PageUp 은 거꾸로: 쪽 머리가 가려져 있으면 0.85배 위로(머리에서 멈춤), 머리가 보이면 앞 쪽의 끝이 보이게
 */
export function pageStep(dir) {
  if (!S.pdf || !pageEls.length) return;
  if (viewDir === 'h') return flipPage(dir);
  const P = vPos(), vh = viewer.clientHeight, pad = topInset(), i = pageAtTop(P);
  if (dir > 0) {
    if (P.bot(i) > P.y + vh + 2) return goY(Math.min(P.y + vh * 0.85, P.bot(i) - vh + 16), P);
    if (i + 1 < pageEls.length) return goY(P.top(i + 1) - pad, P);
    return goY(P.max, P);
  }
  if (P.top(i) - pad < P.y - 2) return goY(Math.max(P.top(i) - pad, P.y - vh * 0.85), P);
  if (i > 0) return goY(Math.max(P.top(i - 1) - pad, P.bot(i - 1) + 16 - vh), P);
  goY(0, P);
}
/** 키 하나 처리 → 했으면 true. 스페이스(⇧ 위로)·PageUp/Down·방향키·Home/End */
export function viewKey(k, shift = false) {
  if (!S.pdf || !pageEls.length) return false;
  const h = viewDir === 'h', snap = h && (ND() ? nd.state.zoom <= 1.01 : viewer.classList.contains('snap'));
  const n = pageEls.length, vh = viewer.clientHeight;
  const go = (i) => { i = Math.max(0, Math.min(n - 1, i)); hTarget = { i, at: performance.now() }; scrollToPage(i, true); };
  switch (k) {
    case ' ': case 'Spacebar': {
      const d = shift ? -1 : 1;
      if (snap || (h && !canScrollY())) flipPage(d); else scrollViewBy(0, d * vh * 0.85);
      return true;
    }
    case 'PageDown': case 'PageUp': pageStep(k === 'PageDown' ? 1 : -1); return true;
    case 'ArrowDown': case 'ArrowUp': {
      const d = k === 'ArrowDown' ? 1 : -1;
      if (snap) flipPage(d); else scrollViewBy(0, d * 60);
      return true;
    }
    case 'ArrowRight': case 'ArrowLeft': {
      const d = k === 'ArrowRight' ? 1 : -1;
      if (snap) flipPage(d);
      else if (canScrollX()) scrollViewBy(d * 60, 0);
      else if (h) flipPage(d);
      else {
        // 세로 보기·폭 맞춤(옆으로 넘칠 게 없음): ←→ = 앞·뒤 쪽 (← 는 지금 쪽 머리가 가려져 있으면 먼저 그 머리로)
        const P = vPos(), i = pageAtTop(P);
        if (d < 0 && P.top(i) - topInset() < P.y - 2) go(i); else go(i + d);
      }
      return true;
    }
    case 'Home': if (h) go(0); else goY(0, vPos()); return true;
    case 'End': if (h) go(n - 1); else { const P = vPos(); goY(P.max, P); } return true;
  }
  return false;
}

// ---------- 손으로 화면 옮기기 (마우스·트랙패드 누르고 끌기) ----------
// 스페이스를 누르고 있는 동안은 어느 도구든 손(끌면 화면 이동, 떼면 원래 도구) · 손(선택) 도구로 빈 곳을 끌어도 화면 이동
let spaceHeld = false, spacePan = false;
export function setSpaceHand(on) {
  spaceHeld = !!on;
  if (on) spacePan = false;
  document.body.classList.toggle('space-hand', spaceHeld);
}
/** 스페이스를 누른 동안 화면을 끌었나 (끌었으면 뗄 때 한 화면 내리기를 안 함) */
export const spacePanned = () => spacePan;
viewer.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0 || !S.pdf || ND()) return;
  const hand = spaceHeld;
  if (!hand) {
    if (S.tool !== 'select' || !e.target.closest || !(e.target.closest('#pages, #sizer') || e.target === viewer)) return;
    if (e.target.closest('.obj, .sel-box, .sel-menu, .shape-dots, button, input, textarea, a, select, .memo-box, .memo-pin, [contenteditable]')) return;
  } else { e.preventDefault(); e.stopPropagation(); spacePan = true; }
  const sx = e.clientX, sy = e.clientY, l0 = viewer.scrollLeft, t0 = viewer.scrollTop;
  const snap = viewer.classList.contains('snap');
  let moving = false;
  const start = () => { moving = true; document.body.classList.add('panning'); if (snap) viewer.style.scrollSnapType = 'none'; };
  if (hand) start();
  const mv = (ev) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!moving) { if (Math.hypot(dx, dy) < 5) return; start(); }
    viewer.scrollLeft = l0 - dx;
    if (!snap) viewer.scrollTop = t0 - dy;
  };
  const up = (ev) => {
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    document.body.classList.remove('panning');
    if (snap && moving) {
      // 한 장씩 착 붙는 보기: 충분히 끌었으면 그쪽 장으로, 아니면 제자리로
      const dx = (ev.clientX || sx) - sx;
      viewer.style.scrollSnapType = '';
      if (Math.abs(dx) > 60) flipPage(dx < 0 ? 1 : -1); else scrollToPage(S.current, true);
    }
  };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}, true);
// 손(선택) 도구로 두 번 누르기: 맞춤이면 그 자리를 2배로, 확대 중이면 그 자리 그대로 맞춤으로
viewer.addEventListener('dblclick', (e) => {
  if (!S.pdf || S.tool !== 'select' || spaceHeld || ND()) return;
  if (!e.target.closest || !e.target.closest('.page') || e.target.closest('.obj, .sel-box, .sel-menu, button, input, textarea, .memo-box')) return;
  const fit = fitZoom(), pt = { x: e.clientX, y: e.clientY };
  if (S.fitWidth || pageFit || S.zoom <= fit * 1.05) zoomAt((fit * 2) / S.zoom, pt, true);
  else { zoomAt(fit / S.zoom, pt, true); S.fitWidth = true; pageFit = false; zoomLabel(); if (!canScrollX()) viewer.scrollLeft = 0; }
});

// ---------- 보던 자리 기억·되살리기 (탭 바꾸기·파일 다시 열기 — app.mjs) ----------
/** 지금 보는 자리: { fit:'w'|'p'|'', zr(폭 맞춤 대비 배율), page, fx, fy(화면 왼쪽 위가 그 쪽의 어디인가) } */
export function getViewState() {
  if (!S.pdf || !pageEls.length) return null;
  const fit = S.fitWidth ? 'w' : pageFit ? 'p' : '';
  let cx, cy, z;
  if (ND()) { z = Math.max(0.1, nd.state.zoom); cx = -nd.state.tx / z; cy = -nd.state.ty / z; }
  else { z = zs(); cx = (viewer.scrollLeft - sizer.offsetLeft) / z; cy = (viewer.scrollTop - sizer.offsetTop) / z; }
  let i = S.current;
  if (viewDir !== 'h') { i = pageEls.length - 1; for (let k = 0; k < pageEls.length; k++) if (pageEls[k].offsetTop + pageEls[k].offsetHeight > cy + 1) { i = k; break; } }
  const el = pageEls[i];
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  return { fit, zr: r4(S.zoom / fitZoom()), page: i, fx: r4((cx - el.offsetLeft) / el.offsetWidth), fy: r4((cy - el.offsetTop) / el.offsetHeight) };
}
/** 기억한 자리로 (배율·쪽·쪽 안 위치). 옆으로 넘기기 화면 맞춤이면 그 쪽만 */
export function applyViewState(v) {
  if (!v || !S.pdf || !pageEls.length) return false;
  const n = pageEls.length, i = Math.max(0, Math.min(n - 1, Math.round(+v.page) || 0));
  const fx = Number.isFinite(+v.fx) ? Math.max(-0.5, Math.min(1.5, +v.fx)) : 0, fy = Number.isFinite(+v.fy) ? Math.max(-0.5, Math.min(1.5, +v.fy)) : 0;
  S.current = i;
  const fit = fitZoom();
  const zr = Number.isFinite(+v.zr) && +v.zr > 0 ? +v.zr : 1;
  const z = v.fit === 'w' ? fit : v.fit === 'p' ? fitPageZoom() : Math.max(fit * (viewDir === 'h' ? 1 : ZMIN_FACTOR), Math.min(zmax(), zr * fit));
  if (viewDir === 'h' && (v.fit === 'w' || Math.abs(z / fit - 1) < 0.02)) { emit('current'); scrollToPage(i); return true; }
  const el = pageEls[i];
  if (ND()) {
    const zz = z / Math.max(0.2, Zb);
    ndView({ zoom: zz, x: v.fit === 'w' ? 0 : el.offsetLeft + fx * el.offsetWidth, y: el.offsetTop + fy * el.offsetHeight, animated: false });
    emit('current');
    return true;
  }
  if (pl) pinchCommit();
  S.zoom = z;
  S.fitWidth = v.fit === 'w';
  pageFit = v.fit === 'p';
  layout(false);
  viewer.scrollTop = sizer.offsetTop + (el.offsetTop + fy * el.offsetHeight) * zs();
  viewer.scrollLeft = S.fitWidth ? 0 : Math.max(0, sizer.offsetLeft + (el.offsetLeft + fx * el.offsetWidth) * zs());
  S.current = i;
  emit('current');
  scheduleRender(0);
  return true;
}
/** 쪽 i 가 화면에 (조금이라도 제대로) 보이나 */
export function pageOnScreen(i) {
  const el = pageEls[i];
  if (!el) return false;
  const r = el.getBoundingClientRect(), v = viewer.getBoundingClientRect();
  return r.bottom > v.top + 40 && r.top < v.bottom - 40 && r.right > v.left + 20 && r.left < v.right - 20;
}
