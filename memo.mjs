// 문제별 메모 — 글(타이핑)과 필기(펜·형광펜·함수 그리기·지우개)를 한 칸에 같이.
// 수업 모드(선생님 화면에만)와 보기 화면(문제 영역이 있을 때)이 같이 씀.
//
// 저장: S.ann[쪽].memos[문제 id] = '글'(필기 없을 때, 예전 형식 그대로) 또는 { t: '글', ink: [획] }
//   획 좌표는 메모 칸 가로 = 1 기준 (x 0..1, y 는 가로 단위로 아래로 늘어남) → 메모 창 크기를 바꾸면 글·필기가 같이 커지고 작아짐
// 입력: 애플펜슬은 언제나 필기, 키보드는 언제나 글. 마우스·손가락은 ⌨ 글 / ✎ 필기 단추로 고름.
// 도구: 지금 고른 펜·형광펜·함수 그리기·지우개를 그대로 (그 밖의 도구면 마지막에 쓴 쓰기 도구)
import { S, INK, ERASER_SIZES, annChanged, pushUndo, drawStrokes, on } from './core.mjs';
import { captureStroke, captureErase } from './ink/input.mjs';
import { toggleTapeAt } from './lib/ink.mjs';
import { isInkTool, lastInk } from './inkui.mjs';
import { el, ls } from './lib/dom.mjs';

const BASE_W = 360; // 이 가로에서 글자 15px · 펜 굵기가 판서와 비슷하게
const DIAG_K = 3.4; // 획 굵기 기준 = 메모 가로 × DIAG_K (판서의 '쪽 대각선' 자리)

/** 메모 읽기 → { t, ink } (예전 글만 있는 메모도) */
export function memoGet(page, id) {
  const a = S.ann[page];
  const v = a && a.memos && a.memos[id];
  if (!v) return { t: '', ink: [] };
  if (typeof v === 'string') return { t: v, ink: [] };
  return { t: typeof v.t === 'string' ? v.t : '', ink: Array.isArray(v.ink) ? v.ink : [] };
}
export const memoHas = (page, id) => { const m = memoGet(page, id); return !!(m.t.trim() || m.ink.length); };
let selfSave = 0;
function memoPut(page, id, m) {
  const a = S.ann[page];
  if (!a) return;
  a.memos ||= {};
  const t = m.t || '';
  if (!t.trim() && !m.ink.length) delete a.memos[id];
  else a.memos[id] = m.ink.length ? { t, ink: m.ink } : t;
  selfSave++;
  try { annChanged([page]); } finally { selfSave--; }
}

/**
 * 메모 창 만들기.
 * opt: { host(붙일 곳), id, cls, placeholder, posKey(위치 기억 키), nav(d)(‹ › 눌렀을 때), onToggle(open) }
 * 반환: { box, open(key), close(), show(key), refresh(), get key(), get isOpen() }
 */
export function createMemo(opt) {
  const box = el('div', 'memo-box ' + (opt.cls || ''));
  if (opt.id) box.id = opt.id;
  box.hidden = true;
  box.innerHTML = `<div class="mh"><b>메모</b><button class="nav btn icon xs" data-d="-1" title="앞 문제"><svg><use href="#i-left"/></svg></button><span class="ml"></span><button class="nav btn icon xs" data-d="1" title="다음 문제"><svg><use href="#i-right"/></svg></button><span class="sp"></span>
    <span class="mmode seg sm" title="마우스·손가락으로 할 것 (애플펜슬은 언제나 필기, 키보드는 언제나 글)"><button data-m="text" title="글 쓰기"><svg><use href="#i-keyboard"/></svg></button><button data-m="ink" title="필기 — 펜·형광펜·함수·지우개 (지금 고른 도구)"><svg><use href="#i-pen"/></svg></button></span>
    <button class="x btn icon xs" title="닫기"><svg><use href="#i-close"/></svg></button></div>
    <div class="mb"><div class="memo-sheet"><textarea spellcheck="false"></textarea><canvas class="mink"></canvas><canvas class="mlive"></canvas></div></div>`;
  const head = box.querySelector('.mh'), mb = box.querySelector('.mb'), sheet = box.querySelector('.memo-sheet');
  const ta = box.querySelector('textarea'), cInk = box.querySelector('.mink'), cLive = box.querySelector('.mlive');
  ta.placeholder = opt.placeholder || '이 문제 메모 — 글은 키보드로, 그래프·그림은 펜으로 같은 칸에';
  let keyVer = null;
  // 문서를 바꾸기 전(app.mjs flushAnn)에 쓰던 글을 먼저 저장 — 0.4초 기다리던 마지막 글자가 사라지던 것
  (window.__memoFlush ||= new Set()).add(() => { if (key && tSave) saveNow(); });
  let key = null, cur = { t: '', ink: [] }, tSave = 0, mode = ls.get('memoMode', 'text'), W = 0, Hs = 0;

  const setMode = (m) => {
    mode = m;
    ls.set('memoMode', m);
    box.classList.toggle('mode-ink', m === 'ink');
    for (const b of box.querySelectorAll('.mmode button')) b.classList.toggle('on', b.dataset.m === m);
    if (m === 'ink') ta.blur();
  };
  setMode(mode);

  // ---- 크기: 글자·필기를 메모 가로에 맞춰 같이 늘이고 줄임 ----
  const dpr = () => window.devicePixelRatio || 1;
  function layoutSheet() {
    if (box.hidden) return;
    const w = mb.clientWidth;
    if (!w) return;
    const k = w / BASE_W;
    ta.style.fontSize = (15 * k).toFixed(2) + 'px';
    ta.style.padding = `${(10 * k).toFixed(1)}px ${(12 * k).toFixed(1)}px`;
    // 높이 = 창 높이, 글 높이, 필기 아래 끝 중 큰 것 + 아래 여유 (그 아래에도 쓸 수 있게)
    ta.style.height = '0px';
    const textH = ta.scrollHeight;
    let inkBottom = 0;
    for (const s of cur.ink) for (const p of s.pts) inkBottom = Math.max(inkBottom, p[1] * w);
    const h = Math.ceil(Math.max(mb.clientHeight, textH + 60 * k, inkBottom + 90 * k));
    ta.style.height = h + 'px';
    sheet.style.height = h + 'px';
    if (w !== W || h !== Hs) {
      W = w; Hs = h;
      for (const c of [cInk, cLive]) { c.width = Math.round(w * dpr()); c.height = Math.round(h * dpr()); }
      paintInk();
    }
  }
  const map = (x, y) => [x * W * dpr(), y * W * dpr()];
  function paintInk() {
    const ctx = cInk.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cInk.width, cInk.height);
    if (cur.ink.length) drawStrokes(ctx, cur.ink, map, W * dpr() * DIAG_K);
  }
  new ResizeObserver(() => layoutSheet()).observe(mb);

  // ---- 저장 ----
  function saveNow() {
    clearTimeout(tSave); tSave = 0;
    if (!key) return;
    if (keyVer !== S.path) return; // 다른 문서로 바뀐 뒤: 옛 문서 메모를 새 문서에 쓰지 않음 (11/25 검토 — 쪽 편집은 같은 문서라 그대로 씀)
    memoPut(key.page, key.id, { t: ta.value, ink: cur.ink });
    if (opt.onChange) opt.onChange(key);
  }
  ta.addEventListener('input', () => {
    cur.t = ta.value;
    clearTimeout(tSave);
    tSave = setTimeout(saveNow, 400);
    layoutSheet();
  });
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') ta.blur(); });
  ta.addEventListener('focus', () => { if (mode === 'ink') setMode('text'); });

  // ---- 필기 ----
  const fingerDraw = () => !!INK.fingerDraw;
  const wantsInk = (e) => e.pointerType === 'pen' || (mode === 'ink' && (e.pointerType === 'mouse' || (e.pointerType === 'touch' && fingerDraw())));
  // 펜슬로 쓸 때 메모 칸이 스크롤되거나 글 칸에 커서가 생기지 않게
  sheet.addEventListener('touchstart', (e) => {
    if ([...e.changedTouches].some((t) => t.touchType === 'stylus') || (mode === 'ink' && fingerDraw())) { if (e.cancelable) e.preventDefault(); }
  }, { passive: false });
  sheet.addEventListener('pointerdown', (e) => {
    if (!key || !wantsInk(e)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    ta.blur();
    startInk(e);
  }, true);
  function startInk(e) {
    const r = sheet.getBoundingClientRect();
    const toNorm = (ev) => [(ev.clientX - r.left) / W, (ev.clientY - r.top) / W];
    const page = key.page;
    if (S.tool === 'eraser') {
      let pushed = false;
      captureErase({
        el: sheet, e, toNorm, aspect: 1,
        radius: ERASER_SIZES[INK.eraserSize] * 2.2,
        get: () => cur.ink, set: (st) => { cur.ink = st; },
        onFirst: () => { pushUndo(page); pushed = true; },
        redraw: paintInk,
        onEnd: () => { if (pushed) saveNow(); },
      });
      return;
    }
    const tool = isInkTool(S.tool) ? S.tool : lastInk();
    const w = tool === 'hl' ? INK.hlW[S.hlSize] : tool === 'tape' ? INK.tapeW[S.tapeSize] : INK.penW[S.penSize];
    const lctx = cLive.getContext('2d');
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    captureStroke({
      el: sheet, e, tool, color: tool === 'hl' ? S.hlColor : tool === 'tape' ? S.tapeColor : S.penColor, w,
      toNorm, aspect: 1,
      onTap: ([x, y], o = {}) => {
        // 메모 안 테이프도 터치 → 떼기/붙이기 (펜으로 터치는 점 찍기)
        lctx.clearRect(0, 0, cLive.width, cLive.height);
        if (o.pen) return false;
        if (!toggleTapeAt(cur.ink, x, y, 1, DIAG_K)) return false;
        cur.ink = [...cur.ink];
        saveNow();
        paintInk();
        return true;
      },
      live: { ctx: lctx, map, diag: W * dpr() * DIAG_K, clear: () => lctx.clearRect(0, 0, cLive.width, cLive.height) },
      onDone: (stroke) => {
        lctx.clearRect(0, 0, cLive.width, cLive.height);
        pushUndo(page);
        cur.ink = [...cur.ink, stroke];
        saveNow();
        paintInk();
        layoutSheet();
      },
    });
  }

  // ---- 머리줄: 끌어서 옮기기 · 단추 ----
  head.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('x')) return api.close();
    if (b.dataset.m) return setMode(b.dataset.m);
    if (b.dataset.d && opt.nav) { saveNow(); opt.nav(+b.dataset.d); }
  });
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = box.getBoundingClientRect(), pr = box.offsetParent ? box.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
    const sx = e.clientX, sy = e.clientY;
    head.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      box.style.left = Math.max(0, r.left - pr.left + ev.clientX - sx) + 'px';
      box.style.top = Math.max(0, r.top - pr.top + ev.clientY - sy) + 'px';
      box.style.right = box.style.bottom = 'auto';
    };
    const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); head.removeEventListener('lostpointercapture', up); if (opt.posKey) ls.set(opt.posKey, { l: box.style.left, t: box.style.top, w: box.style.width, h: box.style.height }); };
    head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up); head.addEventListener('lostpointercapture', up); // 취소돼도 끝냄 (안 그러면 마우스만 지나가도 창이 따라옴)
  });
  // 창 크기(오른쪽 아래 모서리로 바꿈)도 기억
  new ResizeObserver(() => { if (!box.hidden && opt.posKey && box.style.width) ls.set(opt.posKey, { l: box.style.left, t: box.style.top, w: box.style.width, h: box.style.height }); }).observe(box);
  const pos = opt.posKey && ls.get(opt.posKey, null);
  if (pos && pos.l) Object.assign(box.style, { left: pos.l, top: pos.t, right: 'auto', bottom: 'auto' });
  if (pos && pos.w) Object.assign(box.style, { width: pos.w, height: pos.h });
  opt.host.appendChild(box);

  // 다른 곳(실행 취소·다른 기기 동기화)에서 메모가 바뀌면 다시 읽음 — 내가 저장한 건 빼고, 글 쓰는 중이면 글은 그대로
  on('ann', (pages) => {
    if (selfSave || box.hidden || !key) return;
    if (pages && !pages.includes(key.page)) return;
    const m = memoGet(key.page, key.id);
    const typing = document.activeElement === ta;
    if (JSON.stringify(m.ink) !== JSON.stringify(cur.ink)) { cur.ink = m.ink.slice(); paintInk(); layoutSheet(); }
    if (!typing && m.t !== ta.value) { ta.value = m.t; cur.t = m.t; layoutSheet(); }
  });

  function show(k) {
    if (key && tSave) saveNow();
    key = k; keyVer = S.path;
    box.querySelector('.ml').textContent = k ? k.label || '' : '';
    for (const b of box.querySelectorAll('.nav')) b.hidden = !opt.nav;
    ta.disabled = !k;
    const m = k ? memoGet(k.page, k.id) : { t: '', ink: [] };
    cur = { t: m.t, ink: m.ink.slice() };
    if (ta.value !== m.t) ta.value = m.t;
    W = 0; // 다시 맞춤
    layoutSheet();
    mb.scrollTop = 0;
  }
  const api = {
    box,
    get key() { return key; },
    get isOpen() { return !box.hidden; },
    show,
    open(k) {
      box.hidden = false;
      show(k);
      if (opt.onToggle) opt.onToggle(true);
      if (mode === 'text' && k && !matchMedia('(pointer: coarse)').matches) setTimeout(() => ta.focus(), 50);
    },
    close() {
      if (box.hidden) return;
      saveNow();
      ta.blur();
      box.hidden = true;
      if (opt.onToggle) opt.onToggle(false);
    },
    refresh() { if (!box.hidden) layoutSheet(); },
    save: saveNow,
  };
  return api;
}
