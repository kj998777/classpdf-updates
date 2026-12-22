// 학생이 보는 화면 합성기: 수업 모드 그림판(또는 페이지별 보기)의 캔버스·그림·가림막·레이저만 한 장으로 그림
// → ① 발표자 화면의 프로젝터 창(선생님 창의 정답·메모·막대는 안 보임) ② 수업 녹화 영상
// 프로젝터 창은 window.open 으로 같은 렌더러에 만든 창이라, 선생님 창의 캔버스를 그대로 그려 넣음 (복사·인코딩 없음 → 지연 거의 없음)
import { ls } from './lib/dom.mjs';
import { $ } from './core.mjs';

const stage = () => $('#cm-stage');
const viewer = () => $('#viewer');
const laser = () => $('#laser');

/** 지금 학생 화면으로 보낼 영역 (수업 모드 그림판, 페이지별 보기면 보기 화면) */
export function captureRoot() {
  const st = stage();
  if (st && st.offsetParent && st.clientWidth > 0) return st;
  const v = viewer();
  return v && v.offsetParent ? v : null;
}

const filterCache = new WeakMap();
function filterOf(el, root) {
  // 칠판 모드(페이지별 보기)는 .page 에 CSS filter 로 반전 → 캔버스 그릴 때 같은 filter
  let f = '';
  for (let e = el; e && e !== root; e = e.parentElement) {
    let v = filterCache.get(e);
    if (v === undefined) { v = getComputedStyle(e).filter; v = v && v !== 'none' ? v : ''; filterCache.set(e, v); setTimeout(() => filterCache.delete(e), 500); }
    if (v) f = v + (f ? ' ' + f : '');
  }
  return f || 'none';
}
// 한 프레임 안에서는 같은 조상을 한 번만 계산 (그림 수십 개가 같은 조상을 물어 프레임마다 스타일 계산이 수백 번 — 학생 화면 필기가 끊겨 보이던 한 까닭)
let hidMemo = null;
function selfHidden(e) {
  if (e.hidden) return true;
  if (hidMemo) { const v = hidMemo.get(e); if (v !== undefined) return v; }
  const cs = getComputedStyle(e);
  const r = cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0;
  if (hidMemo) hidMemo.set(e, r);
  return r;
}
function hidden(el, root) {
  for (let e = el; e && e !== root.parentElement; e = e.parentElement) if (selfHidden(e)) return true;
  return false;
}
function insetClip(el) {
  // #cm-objs 의 clip-path: inset(t r b l) → 사각형
  const m = /inset\(([-\d.]+)px ([-\d.]+)px ([-\d.]+)px ([-\d.]+)px\)/.exec(el.style.clipPath || '');
  if (!m) return null;
  const r = el.getBoundingClientRect();
  const [t, ri, b, l] = m.slice(1).map(Number);
  return { x: r.left + l, y: r.top + t, w: r.width - l - ri, h: r.height - t - b };
}

/** 그림 요소를 화면에 보이는 그대로: 돌린 요소(선택 ghost 돌리기 등)는 bounding rect 에 늘려 그리지 않고 CSS 변환을 그대로 적용 */
function drawBox(ctx, el, r, cs) {
  const t = cs.transform;
  if (t && t !== 'none') {
    const M = new DOMMatrix(t);
    if (Math.abs(M.b) > 1e-6 || Math.abs(M.c) > 1e-6) {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (w > 0 && h > 0) {
        const [ox, oy] = (cs.transformOrigin || '0 0').split(' ').map((v) => parseFloat(v) || 0);
        const Lm = new DOMMatrix().translate(ox, oy).multiply(M).translate(-ox, -oy);
        const q = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => Lm.transformPoint(new DOMPoint(x, y)));
        const x0 = Math.min(...q.map((p) => p.x)), x1 = Math.max(...q.map((p) => p.x)), y0 = Math.min(...q.map((p) => p.y)), y1 = Math.max(...q.map((p) => p.y));
        const sx = r.width / (x1 - x0 || 1), sy = r.height / (y1 - y0 || 1); // 조상 확대(수업 모드 확대 등)는 rect 에서
        ctx.save();
        ctx.transform(sx, 0, 0, sy, r.left - x0 * sx, r.top - y0 * sy);
        ctx.transform(Lm.a, Lm.b, Lm.c, Lm.d, Lm.e, Lm.f);
        ctx.drawImage(el, 0, 0, w, h);
        ctx.restore();
        return;
      }
    }
  }
  ctx.drawImage(el, r.left, r.top, r.width, r.height);
}

/**
 * ctx(W×H 캔버스)에 학생 화면을 그림. 영역 비율이 다르면 가운데 맞추고 남는 곳은 배경색.
 * opt.solidCovers: 가림막을 항상 불투명하게 (선생님 창에선 비쳐 보여도 학생 화면은 가림)
 */
export function composeStage(ctx, W, H, opt = {}) {
  hidMemo = new Map();
  try { return composeStage0(ctx, W, H, opt); } finally { hidMemo = null; }
}
function composeStage0(ctx, W, H, opt = {}) {
  const root = captureRoot();
  const cmRoot = $('#classmode');
  const chalk = cmRoot && cmRoot.classList.contains('chalk');
  const bgCol = chalk ? '#000' : root === viewer() ? getComputedStyle(root).backgroundColor || '#2a2d33' : '#d5d8dd';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = bgCol;
  ctx.fillRect(0, 0, W, H);
  if (!root) return false;
  const R = root.getBoundingClientRect();
  if (R.width < 2 || R.height < 2) return false;
  const k = Math.min(W / R.width, H / R.height);
  const ox = (W - R.width * k) / 2, oy = (H - R.height * k) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, R.width * k, R.height * k);
  ctx.clip();
  ctx.setTransform(k, 0, 0, k, ox - R.left * k, oy - R.top * k);
  ctx.imageSmoothingQuality = 'high';
  const list = root.querySelectorAll('canvas, img, .cover, .page');
  for (const el of list) {
    const r = el.getBoundingClientRect();
    if (r.right < R.left || r.bottom < R.top || r.left > R.right || r.top > R.bottom || r.width < 1 || r.height < 1) continue;
    if (el.classList.contains('page')) {
      // 페이지별 보기: 쪽 바탕(흰 종이) 먼저
      if (hidden(el, root)) continue;
      ctx.filter = filterOf(el, root);
      ctx.fillStyle = '#fff';
      ctx.fillRect(r.left, r.top, r.width, r.height);
      ctx.filter = 'none';
      continue;
    }
    if (el.classList.contains('cover')) {
      if (el.classList.contains('open') || hidden(el, root)) continue;
      const clip = el.parentElement && insetClip(el.parentElement);
      ctx.save();
      if (clip) { ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip(); }
      ctx.filter = filterOf(el.parentElement, root);
      const cs = getComputedStyle(el);
      ctx.fillStyle = chalk ? '#141414' : cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : '#e9ecf1';
      ctx.globalAlpha = 1; // 선생님 창에서 비쳐 보이게 해 둬도 학생 화면은 가림
      ctx.fillRect(r.left, r.top, r.width, r.height);
      ctx.strokeStyle = chalk ? '#333' : '#9aa3b2';
      ctx.lineWidth = 1;
      ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
      const lbl = el.querySelector('.lbl');
      if (lbl && r.width > 50 && r.height > 16) {
        ctx.fillStyle = chalk ? '#5c5c5c' : '#66707e';
        ctx.font = `600 ${Math.min(16, Math.max(11, r.height * 0.4))}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(lbl.textContent, r.left + r.width / 2, r.top + r.height / 2);
      }
      ctx.restore();
      continue;
    }
    if (el.closest('.teacher-only, .sel-box, .sel-menu, .shape-dots, .eraser-cursor, .pen-tip')) continue;
    if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth)) continue;
    if (el.tagName === 'CANVAS' && (!el.width || !el.height)) continue;
    if (hidden(el, root)) continue;
    const cs = getComputedStyle(el);
    ctx.globalAlpha = +cs.opacity || 1;
    ctx.filter = filterOf(el, root);
    try { drawBox(ctx, el, r, cs); } catch {}
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
  }
  // 레이저 (창 전체 캔버스)
  const L = laser();
  if (L && L.width) { try { ctx.drawImage(L, 0, 0, innerWidth, innerHeight); } catch {} }
  // 기화펜 (창 전체 캔버스) — 학생 화면·수업 녹화에도
  const V = $('#vanish');
  if (V && V.width) { try { ctx.drawImage(V, 0, 0, innerWidth, innerHeight); } catch {} }
  ctx.restore();
  // 정답·메모 창을 학생 화면에도 (켠 것만 — 기본은 선생님 화면에만)
  const show = stageShow();
  const T = { k, ox, oy, R, W, H };
  if (show.ans) { const a = $('#cm-ans'); if (a && !a.hidden && a.offsetParent) drawPanel(ctx, a, T); }
  if (show.memo) { const m = $('#cm-memo'); if (m && !m.hidden && m.offsetParent) drawPanel(ctx, m, T); }
  return true;
}

// ---------------------------------------------------------------------
// 정답·메모 창을 학생 화면에 그리기 (설정 'stageShow' { ans, memo }, 기본 둘 다 끔)
// 선생님 창에서 보이는 자리 그대로(학생 화면 밖으로 나가면 안쪽으로 붙임), 단추(닫기·모드 등)는 빼고 글·그림만
const SHOW_KEY = 'stageShow';
export function stageShow() { return { ans: false, memo: false, ...ls.get(SHOW_KEY, {}) }; }
export function setStageShow(k, v) {
  const s = stageShow(); s[k] = !!v;
  try { localStorage.setItem(SHOW_KEY, JSON.stringify(s)); } catch {}
  window.dispatchEvent(new CustomEvent('stage-show', { detail: s }));
  return s;
}
const SKIP = 'button, .seg2, .mmode, .nav, .x, .sp, .mlive, [hidden]';
function drawPanel(ctx, el, T) {
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return;
  const w = r.width * T.k, h = r.height * T.k;
  let X = T.ox + (r.left - T.R.left) * T.k, Y = T.oy + (r.top - T.R.top) * T.k;
  X = Math.max(0, Math.min(T.W - w, X)); Y = Math.max(0, Math.min(T.H - h, Y)); // 학생 화면 안으로
  ctx.save();
  ctx.setTransform(T.k, 0, 0, T.k, X - r.left * T.k, Y - r.top * T.k);
  ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18;
  const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(r.left, r.top, r.width, r.height, rad); else ctx.rect(r.left, r.top, r.width, r.height);
  const bg = getComputedStyle(el).backgroundColor;
  ctx.fillStyle = bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#fff';
  ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
  ctx.clip();
  paintNode(ctx, el, true);
  ctx.restore();
}
function paintNode(ctx, e, top) {
  if (!top && (e.matches(SKIP))) return;
  const cs = getComputedStyle(e);
  if (cs.display === 'none' || cs.visibility === 'hidden') return;
  const r = e.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  if (!top) {
    const bg = cs.backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)') { ctx.fillStyle = bg; ctx.fillRect(r.left, r.top, r.width, r.height); }
  }
  if (e.tagName === 'CANVAS' || e.tagName === 'IMG') {
    if (e.tagName === 'IMG' && !(e.complete && e.naturalWidth)) return;
    if (e.tagName === 'CANVAS' && (!e.width || !e.height)) return;
    ctx.globalAlpha = +cs.opacity || 1;
    try { ctx.drawImage(e, r.left, r.top, r.width, r.height); } catch {}
    ctx.globalAlpha = 1;
    return;
  }
  if (e.tagName === 'TEXTAREA') return paintTextarea(ctx, e, cs, r);
  let text = '';
  for (const n of e.childNodes) if (n.nodeType === 3) text += n.textContent;
  text = text.trim();
  if (text) {
    ctx.fillStyle = cs.color; ctx.font = cs.font || `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const pl = parseFloat(cs.paddingLeft) || 0, maxW = r.width - pl - (parseFloat(cs.paddingRight) || 0);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.35;
    const lines = wrapText(ctx, text, Math.max(10, maxW));
    const pt = parseFloat(cs.paddingTop) || 0;
    const y0 = lines.length === 1 ? r.top + r.height / 2 : r.top + pt + lh / 2;
    lines.forEach((ln, i) => ctx.fillText(ln, r.left + pl, y0 + i * lh));
  }
  for (const c of e.children) paintNode(ctx, c, false);
}
function wrapText(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const ch of para.split(/(\s+)/)) {
      // 한글은 띄어쓰기가 없어도 글자 단위로 끊음
      const parts = ctx.measureText(ch).width > maxW ? [...ch] : [ch];
      for (const p of parts) {
        if (ctx.measureText(line + p).width > maxW && line) { out.push(line.trimEnd()); line = p.trimStart(); } else line += p;
      }
    }
    out.push(line);
  }
  return out;
}
function paintTextarea(ctx, ta, cs, r) {
  const v = ta.value;
  if (!v) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(r.left, r.top, r.width, r.height); ctx.clip();
  ctx.fillStyle = cs.color; ctx.font = cs.font || `${cs.fontSize} ${cs.fontFamily}`;
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  const pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0;
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
  const lines = wrapText(ctx, v, r.width - pl - (parseFloat(cs.paddingRight) || 0));
  lines.forEach((ln, i) => ctx.fillText(ln, r.left + pl, r.top + pt + i * lh - ta.scrollTop));
  ctx.restore();
}

// =====================================================================
// 프로젝터 창 (발표자 화면)
// =====================================================================
const P = { win: null, cv: null, raf: 0, listeners: new Set(), onKey: null };

/** 프레임마다 학생 화면을 그리는 곳 (프로젝터 창·녹화) */
export function addSink(fn) { P.listeners.add(fn); loop(); return () => { P.listeners.delete(fn); if (!P.listeners.size) setThrottle(false); }; }

// 그리기 박자: 학생 화면 창이 보이면 그 창의 화면 주기로, 아니면 선생님 창, 둘 다 가려져 있으면 타이머(초당 30번)
// (선생님 창이 학생 화면 창에 가려지거나 다른 데스크탑에 있으면 그 창의 requestAnimationFrame 이 멈춤)
function schedule(fn) {
  const pw = P.win && !P.win.closed ? P.win : null;
  if (pw && pw.document.visibilityState === 'visible') { pw.requestAnimationFrame(fn); return; }
  if (document.visibilityState === 'visible') { requestAnimationFrame(fn); return; }
  setTimeout(fn, 33);
}
let throttleOff = false;
function setThrottle(active) {
  // 가려진 창에서도 타이머가 느려지지 않게 (발표자 화면·녹화 중에만)
  if (active === throttleOff) return;
  throttleOff = active;
  try { window.native.setThrottle && window.native.setThrottle(!active); } catch {}
}
function loop() {
  setThrottle(P.listeners.size > 0);
  if (P.raf) return;
  P.raf = 1;
  let last = 0;
  const tick = () => {
    if (!P.listeners.size) { P.raf = 0; setThrottle(false); return; }
    const now = performance.now();
    // 두 창 주기가 섞여도 한 프레임에 한 번만
    if (now - last >= 12) {
      last = now;
      for (const fn of [...P.listeners]) { try { fn(); } catch (err) { console.error(err); } }
    }
    schedule(tick);
  };
  schedule(tick);
}

let projSink = null;
export const projectorOpen = () => !!(P.win && !P.win.closed);
/** 학생 화면 창 크기(px) — 녹화 영상 비율을 맞추려고 */
window.__projectorSize = () => { const w = P.win; if (!w || w.closed) return null; const d = w.devicePixelRatio || 1; return { w: w.innerWidth * d, h: w.innerHeight * d }; };

/** 프로젝터 창 열기 (displayId 모니터에 전체 화면). onKey: 그 창에서 누른 키를 선생님 창으로 */
export async function openProjector(displayId, { onKey, onClosed, tools } = {}) {
  closeProjector();
  try { await window.native.projectorTarget(displayId); } catch {}
  const w = window.open('', 'cp-projector', 'popup,width=800,height=600');
  if (!w) return false;
  P.win = w;
  const d = w.document;
  d.open();
  d.write('<!doctype html><meta charset="utf-8"><title>잉크오버 — 학생 화면</title><style>html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none;touch-action:none;-webkit-user-select:none;user-select:none}body.cur{cursor:crosshair}canvas{display:block;width:100vw;height:100vh;touch-action:none}#sbar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:flex;gap:10px;align-items:center;padding:8px 12px;border-radius:999px;background:rgba(29,32,37,.82);box-shadow:0 6px 20px rgba(0,0,0,.35);opacity:.45;transition:opacity .18s;cursor:default;z-index:5}#sbar.on,#sbar:hover{opacity:1}#sbar button{appearance:none;border:0;margin:0;padding:0;width:44px;height:44px;border-radius:50%;background:transparent;display:grid;place-items:center;cursor:pointer;touch-action:none}#sbar .dot{width:26px;height:26px;border-radius:50%;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.55)}#sbar button.sel{background:rgba(255,255,255,.22)}#sbar button.sel .dot{box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.55),0 0 0 3px #fff}#sbar svg{width:24px;height:24px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}#sbar .sep{width:1px;height:24px;background:rgba(255,255,255,.25)}</style><canvas></canvas><div id="sbar" hidden></div>');
  d.close();
  P.cv = d.querySelector('canvas');
  const fwd = (e) => { if (onKey) onKey(e); };
  w.addEventListener('keydown', fwd);
  // (12/14) 누를 때마다 선생님 창으로 초점을 옮기던 것을 없앰: 초점이 오가면 맥이 다음 첫 터치를 '창 고르기'로 삼켜 획이 하나 걸러 하나씩 빠지고,
  //  쓰는 도중 창이 바뀌어 떼기 신호를 못 받아 그 뒤로 입력이 통째로 막혔음(먹통). 키는 아래 fwd 로, 펜슬 두 번 터치는 main 이 선생님 창으로 넘김
  forwardInput(w);
  buildBar(w, tools);
  w.addEventListener('beforeunload', () => { if (P.win === w) { P.win = null; if (projSink) projSink(); projSink = null; if (onClosed) onClosed(); } });
  projSink = addSink(drawProjector);
  return true;
}
// ---------------------------------------------------------------------
// 학생 화면에 직접 쓰기: 학생 화면 창에서 누른 펜·마우스·손가락을 선생님 창의 같은 자리로 넘김
// (학생 화면은 선생님 창 그림판을 그대로 비춘 그림이라, 좌표만 되돌려 계산하면 선생님 창에 쓴 것과 같음)
// 손가락은 펜처럼 (전자칠판·터치 모니터에서 바로 판서). 한 번에 한 손가락만.
// 선생님 창에만 보이는 정답·메모(.teacher-only)·막대는 건너뛰고 그 밑의 그림판으로 보냄
const FWD_ID = 9001;
{ // 넘긴 포인터에 setPointerCapture 하면 '없는 포인터'라 오류 → 넘긴 것만 조용히 무시
  const orig = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { if (id === FWD_ID) return; return orig.call(this, id); };
  const rel = Element.prototype.releasePointerCapture;
  Element.prototype.releasePointerCapture = function (id) { if (id === FWD_ID) return; return rel.call(this, id); };
  const has = Element.prototype.hasPointerCapture;
  Element.prototype.hasPointerCapture = function (id) { if (id === FWD_ID) return false; return has.call(this, id); };
}
/** 학생 화면 좌표 → 선생님 창 좌표 (composeStage 와 같은 맞춤) */
export function projToTeacher(px, py, Wc, Hc) {
  const root = captureRoot();
  if (!root) return null;
  const R = root.getBoundingClientRect();
  if (R.width < 2 || R.height < 2) return null;
  const k = Math.min(Wc / R.width, Hc / R.height);
  const ox = (Wc - R.width * k) / 2, oy = (Hc - R.height * k) / 2;
  const x = R.left + (px - ox) / k, y = R.top + (py - oy) / k;
  return { x, y, inside: x >= R.left && x <= R.right && y >= R.top && y <= R.bottom, root };
}
function targetAt(x, y, root) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest('.teacher-only, #cm-ans, #cm-memo, #cm-bar, .cm-bar, .ink-pop, .tip-bubble, #toast, .sel-menu')) continue;
    if (root.contains(el)) return el;
  }
  return root;
}
function forwardInput(w) {
  let active = null; // { id, target, type }
  let curT = 0;
  let lastE = null, lastT = 0; // 마지막으로 받은 이 포인터의 이벤트 (떼기 신호를 못 받았을 때 그 자리에서 끝냄)
  const say = (m) => { try { (window.__say || (() => {}))(m); window.native.logLine && window.native.logLine(m); } catch {} };
  const showCursor = () => { w.document.body.classList.add('cur'); clearTimeout(curT); curT = setTimeout(() => w.document.body.classList.remove('cur'), 2500); };
  const send = (type, e, target) => {
    const m = projToTeacher(e.clientX, e.clientY, w.innerWidth, w.innerHeight);
    if (!m) return null;
    const tgt = target || targetAt(m.x, m.y, m.root);
    const touch = e.pointerType === 'touch';
    const ev = new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true,
      pointerId: FWD_ID, isPrimary: true,
      pointerType: touch ? 'pen' : e.pointerType, // 손가락 = 펜처럼 쓰기
      clientX: m.x, clientY: m.y, screenX: m.x, screenY: m.y,
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : e.buttons || (type === 'pointermove' && !active ? 0 : 1),
      pressure: e.pointerType === 'pen' ? e.pressure : type === 'pointerup' ? 0 : active || type === 'pointerdown' ? 0.5 : 0,
      tiltX: e.tiltX || 0, tiltY: e.tiltY || 0, width: 1, height: 1,
      shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey,
    });
    tgt.dispatchEvent(ev);
    return { tgt, m };
  };
  // 손가락은 잠깐 기다렸다가: 움직이면 펜으로 쓰기, 터치하고 떼면 테이프 떼기·가림막 열기 (선생님 창의 손가락 터치과 같게)
  let pend = null; // { e0, t0, id, moves: [] }
  const begin = (e0) => {
    const r = send('pointerdown', e0);
    if (!r || !r.m.inside) return false;
    active = { id: e0.pointerId, target: r.tgt, e0 };
    return true;
  };
  /** 쓰던 획을 끝냄 (떼기 신호가 안 왔을 때: 마지막 자리에서 뗀 것으로) */
  const finish = (type, e) => { const a = active; if (!a) return; send(type, e || lastE || a.e0, a.target); active = null; };
  w.addEventListener('pointerdown', (e) => {
    showCursor();
    if (e.target && e.target.closest && e.target.closest('#sbar')) return; // 도구 칸
    if (active || pend) {
      // 한 번에 하나만 — 다만 앞 획의 떼기 신호를 못 받은 채 남아 있으면(0.25초 넘게 소식 없음) 끝내고 새 획을 받음. 예전엔 여기서 영영 막혔음
      //  · 펜으로 쓰는 중에 닿은 손(손바닥)은 무시 — 펜이 가만히 있어도 획을 끊지 않음 (펜 소식이 1.5초 넘게 없을 때만 놓친 것으로 봄)
      //  · 손이 먼저 닿아 있어도 펜이 오면 펜이 이김 (손바닥을 대고 쓰는 전자칠판·터치 모니터)
      const cur = active ? active.e0 : pend.e0, quiet = performance.now() - lastT;
      const penWins = e.pointerType === 'pen' && cur.pointerType === 'touch';
      if (!penWins && e.pointerId !== cur.pointerId) {
        const palm = e.pointerType === 'touch' && cur.pointerType !== 'touch';
        if (quiet < (palm ? 1500 : 250)) return;
      }
      if (!penWins) say('[학생 화면] 앞 획의 떼기 신호가 없어 끝내고 새로 받음');
      pend = null; finish('pointerup');
    }
    lastE = e; lastT = performance.now();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const m = projToTeacher(e.clientX, e.clientY, w.innerWidth, w.innerHeight);
    if (!m || !m.inside) return;
    try { e.target.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
    if (e.pointerType !== 'pen') { pend = { e0: e, t0: performance.now(), id: e.pointerId, moves: [] }; return; } // 손가락·마우스: 터치인지 보고
    begin(e);
  });
  const flushPend = () => {
    const p = pend; pend = null;
    if (!begin(p.e0)) return;
    for (const c of p.moves) send('pointermove', c, active.target);
  };
  w.addEventListener('pointermove', (e) => {
    showCursor();
    if (pend && e.pointerId === pend.id) {
      lastE = e; lastT = performance.now();
      pend.moves.push(e);
      if (Math.hypot(e.clientX - pend.e0.clientX, e.clientY - pend.e0.clientY) > 6 || performance.now() - pend.t0 > 220) flushPend();
      return;
    }
    if (active && e.pointerId !== active.id) return;
    if (active) {
      lastE = e; lastT = performance.now();
      // 단추가 안 눌린 채 움직임 = 이미 뗐는데 떼기 신호를 놓친 것 (펜이 화면 밖에서 떨어졌다 돌아옴 등)
      if (e.buttons === 0 && e.pointerType !== 'touch') { finish('pointerup', e); return; }
    }
    const evs = active && e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const c of evs.length ? evs : [e]) send('pointermove', c, active ? active.target : null);
  });
  const end = (type) => (e) => {
    if (pend && e.pointerId === pend.id) {
      const p = pend; pend = null;
      const m = projToTeacher(p.e0.clientX, p.e0.clientY, w.innerWidth, w.innerHeight);
      // 터치: 테이프·가림막이면 열고 닫기, 아니면 펜으로 점 하나
      if (type === 'pointerup' && m && window.__cpTapAt && window.__cpTapAt(m.x, m.y)) return;
      if (type === 'pointerup' && begin(p.e0)) { send('pointerup', e, active.target); active = null; }
      return;
    }
    if (!active || e.pointerId !== active.id) return;
    send(type, e, active.target);
    active = null;
  };
  w.addEventListener('pointerup', end('pointerup'));
  w.addEventListener('pointercancel', end('pointercancel'));
  // 잡아 둔 포인터를 잃었는데 떼기 신호가 안 오면 그 자리에서 끝냄
  w.addEventListener('lostpointercapture', (e) => { setTimeout(() => { if (active && e.pointerId === active.id) finish('pointerup'); else if (pend && e.pointerId === pend.id) pend = null; }, 0); });
  w.addEventListener('contextmenu', (e) => e.preventDefault());
  // 마우스 휠 = 선생님 창 그림판에서 굴린 것처럼 (쪽 넘기기·확대)
  w.addEventListener('wheel', (e) => {
    const m = projToTeacher(e.clientX, e.clientY, w.innerWidth, w.innerHeight);
    if (!m || !m.inside) return;
    e.preventDefault();
    targetAt(m.x, m.y, m.root).dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: m.x, clientY: m.y, deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey }));
  }, { passive: false });
}

// ---------------------------------------------------------------------
// (12/14) 학생 화면의 작은 도구 칸: 지우개 · 펜 색 몇 개만. 학생 화면(전자칠판·사이드카)에 바로 쓸 때 선생님 창까지 가지 않게
//  tools: { state() → { tool, color, colors[] }, color(c), eraser() } — classmode 가 넘김. 녹화·학생 화면 그림(canvas)에는 안 들어감(창 위 DOM)
let barSync = null;
function buildBar(w, tools) {
  barSync = null;
  const bar = w.document.getElementById('sbar');
  if (!bar || !tools) return;
  bar.hidden = false;
  let sig = '', onT = 0;
  const wake = () => { bar.classList.add('on'); clearTimeout(onT); onT = setTimeout(() => bar.classList.remove('on'), 2500); };
  const stop = (e) => { e.stopPropagation(); };
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'contextmenu']) bar.addEventListener(t, stop);
  const render = () => {
    const s = tools.state();
    const k = JSON.stringify(s);
    if (k === sig) return;
    sig = k;
    bar.replaceChildren();
    const mk = (cls, title, fn) => { const b = w.document.createElement('button'); b.type = 'button'; if (cls) b.className = cls; b.title = title; b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); wake(); fn(); render(); }); return b; };
    const er = mk(s.tool === 'eraser' ? 'sel' : '', '지우개', () => tools.eraser());
    er.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4.5 15.5 13 7l5 5-7.5 7.5H7z"/><path d="M9.5 10.5l5 5"/><path d="M11 19.5h8"/></svg>';
    bar.appendChild(er);
    const sep = w.document.createElement('span'); sep.className = 'sep'; bar.appendChild(sep);
    for (const c of s.colors) {
      const b = mk(s.tool !== 'eraser' && String(c).toLowerCase() === String(s.color).toLowerCase() ? 'sel' : '', '펜 색', () => tools.color(c));
      const d = w.document.createElement('span'); d.className = 'dot'; d.style.background = c; b.appendChild(d);
      bar.appendChild(b);
    }
  };
  render();
  let n = 0;
  barSync = () => { if (++n % 12 === 0) { try { render(); } catch {} } }; // 선생님 창에서 도구·색을 바꾸면 따라감
}

let lastSig = '';
function drawProjector() {
  const w = P.win;
  if (!w || w.closed) { if (projSink) projSink(); projSink = null; P.win = null; return; }
  const cv = P.cv;
  const dpr = w.devicePixelRatio || 1;
  const W = Math.max(2, Math.round(w.innerWidth * dpr)), H = Math.max(2, Math.round(w.innerHeight * dpr));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; lastSig = ''; }
  composeStage(cv.getContext('2d'), W, H);
  if (barSync) barSync();
}
window.__projWin = () => P.win; // 점검용
export function closeProjector() {
  if (projSink) { projSink(); projSink = null; }
  const w = P.win;
  P.win = null; P.cv = null; lastSig = ''; barSync = null;
  if (w && !w.closed) { try { w.close(); } catch {} }
}
