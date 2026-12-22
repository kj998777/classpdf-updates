// 펜 입력 공용 처리 — 보기 화면·수업 모드가 같이 씀
// - 애플펜슬(사이드카) 필압, 트랙패드/마우스는 속도로 굵기 흉내
// - 그리고 멈추면(0.55초) 도형으로, 형광펜은 곧은 줄
// - 지우개: 획 통째 / 부분, 형광펜만
// - 올가미: 둘러서 선택
import { INK, drawStroke } from '../core.mjs';
import { PENS, linkToTape } from '../lib/ink.mjs';
import { chalkInk } from '../lib/chalk.mjs';
import { recognizeShape, straighten, eraseAt, simplifyKeepPressure, shapeAdjuster } from './util.mjs';
import { fitFunction } from '../lib/fnfit.mjs';
import { autoDotAt } from './selection.mjs';

const HOLD_MS = 550;
// 글씨(작은 획)는 멈춰도 절대 도형으로 바꾸지 않음 — 쓴 그대로 (가로 기준 6% 넘는 큰 획만)
const SHAPE_MIN = 0.06;
function shapeBigEnough(pts, aspect) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1] * aspect); y1 = Math.max(y1, q[1] * aspect); }
  return Math.hypot(x1 - x0, y1 - y0) >= SHAPE_MIN;
}
const HOLD_MOVE_PX = 4;

/** el 위에서 포인터를 따라감. onMove/onUp 은 coalesced 이벤트까지. 반환: 따라가기 그만(떼기 전에 다른 동작으로 넘길 때) */
// 안드로이드(크롬 웹뷰): 펜 지연 줄이기 (11/17) — 화면 틀(약 16ms)을 기다리지 않는 pointerrawupdate 로 점을 받고,
// pointermove 의 예측 점(getPredictedEvents)으로 쓰는 중인 선 끝을 조금 앞서 그림 (S펜이 선을 끌고 가는 느낌 줄임)
const LOWLAT = typeof window !== 'undefined' && typeof document !== 'undefined' && document.documentElement.classList.contains('android') && 'onpointerrawupdate' in window;
export function track(el, e, onMove, onUp, onPredict) {
  const id = e.pointerId;
  try { el.setPointerCapture(id); } catch {}
  const raw = LOWLAT && e.pointerType === 'pen';
  const take = (ev) => {
    if (ev.pointerId !== id) return;
    const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
    for (const c of evs.length ? evs : [ev]) onMove(c);
  };
  const move = (ev) => {
    if (ev.pointerId !== id) return;
    if (!raw) take(ev);
    if (onPredict && ev.getPredictedEvents) { try { onPredict(ev.getPredictedEvents()); } catch {} }
  };
  if (raw) el.addEventListener('pointerrawupdate', take);
  const detach = () => {
    el.removeEventListener('pointermove', move);
    if (raw) el.removeEventListener('pointerrawupdate', take);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('lostpointercapture', lost);
  };
  let done = false;
  const up = (ev) => {
    if (ev.pointerId !== id || done) return;
    done = true;
    detach();
    onUp(ev);
  };
  el.addEventListener('pointermove', move);
  // (12/14) 잡아 둔 포인터를 잃었는데 떼기 신호가 안 오는 때(쓰는 중 창이 바뀜·펜이 다른 화면으로 넘어감): 그 자리에서 끝냄 — 안 끝난 획이 남아 다음 입력이 꼬이지 않게
  const lost = (ev) => { if (ev.pointerId !== id) return; setTimeout(() => { if (!done) up(ev); }, 0); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', lost);
  return detach;
}

// 쓰고 있는 획 (포인터 번호 → 버리기) — 손가락 쓰기 중 두 번째 손가락이 오면 버림 (viewer)
const ACTIVE = new Map();
/** 이 포인터로 쓰던 획을 버림 (화면에 남기지 않음) → 버렸으면 true */
export function abortStroke(id) { const f = ACTIVE.get(id); if (!f) return false; f(); return true; }

const HOLD_SEL_MS = 500; // 펜슬을 대고 0.5초 가만히 → 고르기(올가미)
const DOT_HOLD_MS = 300; // 도형 직후 파란 점: 0.3초 꾹 눌러야 잡음 (그냥 끌면 필기)
const BEND_MS = 400, BEND_PX = 6; // 선 도형이 된 직후 꺾어 계속 쓰면 도형 취소
/** 펜 끝에 퍼지는 고리 (꾹 → 고르기 시작 신호) */
function holdRing(ev) {
  try {
    const d = document.createElement('div');
    d.className = 'hold-ring';
    d.style.left = ev.clientX + 'px';
    d.style.top = ev.clientY + 'px';
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 260);
  } catch {}
}
const clamp01 = (p) => [Math.max(0, Math.min(1, p[0])), Math.max(0, Math.min(1, p[1]))];
const inB = (p) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
/** a(안) → b(밖) 선분이 0~1 칸 경계와 만나는 점 */
function edgePt(a, b) {
  let t = 1;
  for (const k of [0, 1]) {
    const d = b[k] - a[k];
    if (b[k] < 0 && d) t = Math.min(t, (0 - a[k]) / d);
    else if (b[k] > 1 && d) t = Math.min(t, (1 - a[k]) / d);
  }
  t = Math.max(0, Math.min(1, t));
  return clamp01([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
}

const realPressure = (e) => e.pointerType === 'pen' && e.pressure > 0;

/**
 * 아이패드 네이티브 미리보기 모양 (최종 획 lib/inkops strokeOps 와 같은 굵기·투명도·끝·점선). diag: 쪽 대각선(그림 단위), k: 그림 단위 → 화면 pt
 * ios-native.js 의 선제 미리보기(inkArm)도 이것으로 계산 — 쓰기 전에 알려 둔 모양과 쓰는 동안 모양이 같게
 */
export function nativeStyle(tool, color, w, pen, diag, k, chalk = false) {
  if (tool === 'hl') {
    const over = !!INK.hlOver; // 글씨 위에 덮기: 펜 층에 보통 합성 (inkops 와 같은 투명도)
    return { hl: true, color, size: Math.max(1, w * diag) * k, alpha: chalk ? 0.42 : over ? 0.45 : 0.38, ...(INK.hlCap === 'square' ? { cap: 'b' } : {}), ...(over ? { over: true } : {}) };
  }
  if (tool === 'tape') return { color, size: Math.max(3, w * diag) * k, thin: 0, ease: 0 }; // 테이프: 일정한 굵기의 펜처럼
  if (pen === 'dash') {
    const sz = Math.max(0.8, w * diag);
    return { color, size: sz * k, thin: 0, ease: 0, dash: [+(Math.max(2, sz * 1.6) * k).toFixed(2), +(Math.max(3, sz * 2.4) * k).toFixed(2)] };
  }
  const pr = PENS[pen] || PENS.ball;
  const m2 = tool === 'pen' && typeof window !== 'undefined' && window.__penModel === 2; // 펜 모델 2 (lib/ink.mjs penR2 — 네이티브도 같은 식)
  return { color, size: Math.max(0.6, w * diag) * k, thin: pr.thinning, ease: pen === 'fountain' ? 1 : pen === 'brush' ? 2 : 0, ...(pen === 'pencil' ? { alpha: 0.72 } : {}), ...(m2 ? { model: 2, pen: pen || 'ball' } : {}) };
}

/**
 * 아이패드 앱: 펜슬 획은 네이티브(InkEngine)가 쓰는 동안의 선을 직접 그림 → 그 모양(화면 pt 기준 굵기·색·잘라낼 칸)
 * 데스크톱에는 window.__inkNative 가 없어서 아무 일 없음
 */
function nativeLive(live, tool, color, w, pen) {
  const nat = typeof window !== 'undefined' && window.__inkNative;
  if (!nat || !nat.active || !live || !live.ctx || !live.diag) return null;
  try {
    const c = live.ctx.canvas;
    const r = c.getBoundingClientRect();
    if (!c.width || !r.width) return null;
    const k = live.ctx.getTransform().a * (r.width / c.width); // 그림 단위 → 화면 pt
    const chalk = !!live.ctx.__chalk;
    const st = nativeStyle(tool, chalk ? chalkInk(color) : color, w, pen, live.diag, k, chalk);
    st.clip = [r.left, r.top, r.width, r.height];
    return nat.begin(st) ? nat : null;
  } catch { return null; }
}

/**
 * 획 그리기.
 * opt: { el, e, tool:'pen'|'hl', color, w, toNorm(ev)→[x,y], aspect, live:{ctx, map, diag, clear()}, onTap(pt)→bool, onDone(stroke),
 *        clip(쪽 0~1 밖 점은 버리고 경계에서 끊음), onHoldSelect(ev)(펜슬 꾹 → 그 포인터로 고르기) }
 */
export function captureStroke(opt) {
  const { el, e, color, w, aspect = 1, live, onDone, onTap } = opt;
  const clip = !!opt.clip;
  const toNorm = clip ? (ev) => opt.toNorm(ev) : opt.toNorm;
  // 함수 그리기 도구: 펜으로 그리고, 떼면 고른 함수 꼴(INK.fnKind)로 반듯하게
  const fnKind = opt.tool === 'fn' ? INK.fnKind || 'poly' : null;
  const tool = fnKind ? 'pen' : opt.tool;
  const pen = realPressure(e);
  const p0 = clip ? clamp01(toNorm(e)) : toNorm(e);
  // 마우스·트랙패드·손가락: 필압이 없으니 속도로 굵기 흉내 (빠르면 가늘게 0.35, 느리면 굵게 0.65) — 새 획에만 pr 로 저장
  const fake = !pen && e.pointerType !== 'pen' && tool === 'pen' && !fnKind && INK.speedWidth !== false;
  // 펜 압력: 아이패드(웹 화면)는 중간중간 압력 0 인 이벤트가 섞여 옴 → 그때는 앞 값을 이어 쓰고, 값은 부드럽게 (굵기가 마디마디 출렁이지 않게)
  let lastPr = pen ? e.pressure : fake ? 0.55 : 0.5;
  let vel = 0, vT = e.timeStamp || 0, vX = e.clientX, vY = e.clientY;
  let pv2 = false; // 아래 nat 을 만든 뒤 정함 (prOf 는 그 뒤에만 불림)
  const prOf = (ev) => {
    if (fake) {
      const t = ev.timeStamp || vT + 8, dt = Math.max(1, t - vT);
      const d = Math.hypot(ev.clientX - vX, ev.clientY - vY);
      vT = t; vX = ev.clientX; vY = ev.clientY;
      vel = vel * 0.75 + Math.min(4, d / dt) * 0.25; // px/ms
      lastPr = lastPr * 0.8 + (0.65 - 0.3 * Math.min(1, vel / 1.6)) * 0.2;
      return Math.round(lastPr * 100) / 100;
    }
    if (!pen) return 0.5;
    if (pv2) { if (ev.pressure > 0) lastPr = ev.pressure; return lastPr; } // 펜 모델 2: 네이티브가 보정·부드럽게 한 값 그대로 (다시 다듬으면 쓰는 동안 선과 달라짐)
    const raw = ev.pressure > 0 ? ev.pressure : lastPr;
    lastPr = lastPr * 0.7 + raw * 0.3;
    return lastPr;
  };
  const stroke = { tool, color, w, pts: [[p0[0], p0[1], pen ? e.pressure : fake ? lastPr : 0.5]] };
  // 녹음 중이면 이 획을 쓰기 시작한 녹음 속 시각 (noterec.mjs)
  const recAt = typeof window !== 'undefined' && window.__recNow && window.__recNow();
  if (recAt) stroke.rec = recAt;
  if (tool === 'pen') stroke.pen = INK.penType;
  if (tool === 'hl' && INK.hlCap === 'square') stroke.cap = 'b'; // 형광펜 끝: 네모
  if (tool === 'tape' && +INK.tapeAlpha > 0 && +INK.tapeAlpha < 1) stroke.ta = +INK.tapeAlpha; // 테이프 불투명도
  if (tool === 'tape') {
    stroke.pat = INK.tapePat || 'stripe';
    // 사진 테이프: 색은 사진 평균색 (뗐을 때·사진 없는 기기·PDF)
    if (stroke.pat.startsWith('img:')) { const e = (INK.tapeImgs || []).find((x) => x.id === stroke.pat.slice(4)); if (e) stroke.color = e.avg; else stroke.pat = 'stripe'; }
  }
  if (pen || fake) stroke.pr = true;
  let raf = 0, holdTimer = 0, shaped = false, maxMove = 0, adjust = null, penP = p0;
  let last = { x: e.clientX, y: e.clientY };
  const sx = e.clientX, sy = e.clientY;
  let lastXY = { x: sx, y: sy };
  let lastEv = e, finished = false;
  // 쪽 밖으로 나간 동안: 나간 자리에서 끊고, 다시 들어오면 새 조각 (쪽 끝을 따라 가로줄이 생기지 않게)
  const pieces = [];
  let out = false, lastIn = p0, lastOut = null;
  // 선 도형이 된 직후 꺾어 계속 쓰기 → 도형 취소 (쓴 점으로 되돌림)
  let bend = null;
  const trail = [[sx, sy]];
  // 아이패드: 쓰는 동안의 선은 네이티브가 그림 (도형으로 바뀌면 여기서 그림)
  const nat = nativeLive(live, tool, stroke.color, w, stroke.pen);
  const natTok = nat && nat.tok;
  // 펜 모델 2 (12/03): 아이패드 펜슬 + 네이티브 선 — 필압은 네이티브가 보정해 보냄, 새 획에 pv:2 (예전 획은 예전 식 그대로)
  if (pen && nat && tool === 'pen' && !fnKind && typeof window !== 'undefined' && window.__penModel === 2 && stroke.pen !== 'dash') {
    pv2 = true; stroke.pv = 2;
    const az = window.__inkAzCur; // 펜슬이 누운 방향 (네이티브가 펜 닿을 때 잼) — 만년필 펜촉 방향
    if (Array.isArray(az) && Number.isFinite(az[0]) && Number.isFinite(az[1])) stroke.az = [Math.round(az[0] * 1000) / 1000, Math.round(az[1] * 1000) / 1000];
  }
  let natHidden = false;
  const paint = () => {
    raf = 0;
    live.clear();
    if (nat && !natHidden) return;
    for (const pc of pieces) drawStroke(live.ctx, pc, live.map, live.diag);
    drawStroke(live.ctx, stroke, live.map, live.diag);
    // 예측 점(안드로이드): 마지막 두 점 + 예측 점을 같은 펜으로 덧그림 — 다음 틀에서 지워지고 실제 점으로 바뀜
    if (pred && pred.length && !shaped && !out && (tool === 'pen' || tool === 'hl') && stroke.pts.length > 1) {
      const lastP = stroke.pts[stroke.pts.length - 1];
      const ext = pred.map((ev) => toNorm(ev)).filter((q) => !clip || inB(q)).map((q) => [q[0], q[1], lastP[2]]);
      if (ext.length) drawStroke(live.ctx, { ...stroke, pts: [stroke.pts[stroke.pts.length - 2], lastP, ...ext], shape: undefined }, live.map, live.diag);
    }
  };
  let pred = null;
  const shapedNow = () => { if (nat && !natHidden) { nat.shaped(); natHidden = true; } };
  // 도형 직후 파란 점 위에서 시작: 0.3초 꾹이면 그 점을 잡음, 그냥 움직이면 점을 닫고 필기
  let dot = autoDotAt(e.clientX, e.clientY, e.pointerType);
  // 펜슬 꾹 → 고르기 (펜·형광펜 도구, 펜슬만 — 마우스·손가락은 아님)
  const holdSel = !!opt.onHoldSelect && INK.holdSelect !== false && e.pointerType === 'pen' && (tool === 'pen' || tool === 'hl') && !fnKind;
  let selTimer = 0, dotTimer = 0;
  let detach = () => {};
  const stopTimers = () => { clearTimeout(holdTimer); clearTimeout(selTimer); clearTimeout(dotTimer); };
  // 이 획을 버리고 포인터를 다른 동작에 넘김 (화면의 쓰던 선도 지움)
  const abort = () => {
    if (finished) return;
    finished = true;
    stopTimers();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    detach();
    live.clear();
    if (nat) { shapedNow(); nat.end(natTok); }
    ACTIVE.delete(e.pointerId);
  };
  ACTIVE.set(e.pointerId, () => { abort(); if (dot) { dot.dismiss(); dot = null; } if (live.remove) live.remove(); });
  if (dot) {
    const sayD = (m) => { try { window.__say && window.__say(m); } catch {} };
    if (dot.core) { // 보이는 점을 바로 누르면 그대로 잡음 (11/09: 꾹 누르지 않고 바로 되게) — 점 둘레에서 시작하면 그대로 필기(꾹이면 잡음)
      sayD('[sdot] 도형 직후 점을 바로 누름 → 잡음');
      const d = dot; dot = null; abort(); if (live.remove) live.remove(); d.grab(e); return;
    }
    sayD('[sdot] 도형 직후 점 둘레 → 0.3초 꾹이면 잡음, 그으면 필기');
    dotTimer = setTimeout(() => { if (finished || !dot || maxMove > HOLD_MOVE_PX * 2) { if (dot) sayD(`[sdot] 점 잡기 안 함: ${finished ? '이미 뗌' : '움직임 ' + maxMove.toFixed(1) + 'px'}`); return; } const d = dot; dot = null; abort(); if (live.remove) live.remove(); d.grab(e); }, DOT_HOLD_MS);
  }
  const t0hold = performance.now();
  if (holdSel) selTimer = setTimeout(() => {
    if (finished || shaped || maxMove > HOLD_MOVE_PX) return;
    abort();
    if (dot) { dot.dismiss(); dot = null; }
    holdRing(lastEv);
    (typeof window !== 'undefined' && window.__say ? window.__say : () => {})(`[hold] 펜 꾹 → 올가미 (${Math.round(performance.now() - t0hold)}ms, 움직임 ${maxMove.toFixed(1)}px)`);
    opt.onHoldSelect(lastEv);
  }, HOLD_SEL_MS);
  const armHold = () => {
    clearTimeout(holdTimer);
    if (shaped) return;
    holdTimer = setTimeout(() => {
      if (finished || out) return;
      if (stroke.pts.length < 4) return;
      if (fnKind) return; // 함수 도구는 멈춰도 도형으로 안 바꿈 (뗄 때 함수로)
      const sayS = (m) => { try { window.__say && window.__say(m); } catch {} };
      if (tool === 'pen' && !INK.shapeHold) sayS('[shape] 멈췄지만 "그리고 멈추면 도형" 이 꺼져 있음');
      if (tool === 'pen' && INK.shapeHold) {
        const r = recognizeShape(stroke.pts, aspect);
        if (!r || !shapeBigEnough(stroke.pts, aspect)) sayS(`[shape] 멈췄지만 도형 아님: ${!r ? '모양을 못 알아봄' : '작은 획(글씨로 봄)'} · 점 ${stroke.pts.length}개`);
        if (r && shapeBigEnough(stroke.pts, aspect)) {
          const raw = { pts: stroke.pts, pr: stroke.pr };
          stroke.pts = r.pts.map((p) => [p[0], p[1], 0.5]); stroke.shape = r.shape; delete stroke.pr; shaped = true; shapedNow(); startAdjust(); paint(); (typeof window !== 'undefined' && window.__say ? window.__say : () => {})(`[shape] 멈춰서 도형 → ${r.shape}`);
          // 선이 됐으면: 0.4초 안에 처음 쓰던 방향에서 60° 넘게 꺾어 계속 움직이면 도형 취소 (크게 쓰다 잠깐 멈춘 글씨)
          if (r.shape === 'line') {
            const [lx, ly] = trail[trail.length - 1];
            let k = trail.length - 1;
            while (k > 0 && Math.hypot(trail[k][0] - lx, trail[k][1] - ly) < 12) k--;
            const dx = lx - trail[k][0], dy = ly - trail[k][1];
            if (Math.hypot(dx, dy) > 3) bend = { raw, t: performance.now(), x: lastEv.clientX, y: lastEv.clientY, a: Math.atan2(dy, dx) };
          }
        }
      } else if (tool === 'hl' || (tool === 'tape' && INK.tapeStraight)) {
        // 형광펜·테이프: 그리고 멈추면 곧은 줄 (펜을 떼지 않고 움직이면 끝을 옮김)
        stroke.pts = straighten(stroke.pts, aspect);
        stroke.shape = 'line';
        shaped = true;
        shapedNow();
        startAdjust();
        paint();
      }
    }, HOLD_MS);
  };
  // 도형이 된 그 모양(필압 값 빼고)과 그때 펜 위치를 기준으로
  const startAdjust = () => {
    const base = stroke.pts.map((q) => [q[0], q[1]]);
    const f = shapeAdjuster(base, stroke.shape, penP, aspect);
    adjust = (p) => { stroke.pts = f(p).map((q) => [q[0], q[1], 0.5]); };
  };
  paint();
  armHold();
  detach = track(el, e, (ev) => {
    if (finished) return;
    lastEv = ev;
    maxMove = Math.max(maxMove, Math.hypot(ev.clientX - sx, ev.clientY - sy));
    if (maxMove > HOLD_MOVE_PX) {
      clearTimeout(selTimer);
      if (dot) { clearTimeout(dotTimer); dot.dismiss(); dot = null; }
    }
    if (shaped) {
      if (bend) {
        const dx = ev.clientX - bend.x, dy = ev.clientY - bend.y;
        if (performance.now() - bend.t > BEND_MS) bend = null;
        else if (Math.hypot(dx, dy) > BEND_PX) {
          let da = Math.abs(Math.atan2(dy, dx) - bend.a);
          if (da > Math.PI) da = 2 * Math.PI - da;
          const b = bend;
          bend = null;
          if (da > Math.PI / 3) {
            // 도형 취소: 쓴 점 그대로 되돌리고 이어 쓰기
            stroke.pts = b.raw.pts; delete stroke.shape; if (b.raw.pr) stroke.pr = true;
            shaped = false; adjust = null;
          }
        }
      }
      // 도형으로 바뀐 뒤 펜을 움직이면 크기·방향 조절 (떼면 끝)
      if (shaped) { if (adjust) { adjust(clip ? clamp01(toNorm(ev)) : toNorm(ev)); if (!raf) raf = requestAnimationFrame(paint); } return; }
    }
    let p = toNorm(ev);
    const pr = prOf(ev);
    if (clip) {
      if (!inB(p)) {
        // 쪽 밖: 나간 자리(경계)까지만 긋고 그 뒤 점은 버림
        if (!out) { const q = edgePt(lastIn, p); stroke.pts.push([q[0], q[1], pr]); out = true; clearTimeout(holdTimer); if (!raf) raf = requestAnimationFrame(paint); }
        lastOut = p;
        return;
      }
      if (out) {
        // 다시 쪽 안으로: 앞 조각은 그대로 두고 들어온 경계에서 새 조각
        out = false;
        if (stroke.pts.length > 1) pieces.push({ ...stroke, pts: stroke.pts });
        const q = edgePt(p, lastOut);
        stroke.pts = [[q[0], q[1], pr]];
        lastXY = { x: ev.clientX, y: ev.clientY };
      }
      lastIn = p;
    }
    penP = p;
    // 1px 도 안 움직인 점은 새 점으로 넣지 않음 (아이패드는 같은 자리 점이 겹쳐 와서 윤곽이 마디마디 잘록해짐) — 압력만 갱신
    if (Math.hypot(ev.clientX - lastXY.x, ev.clientY - lastXY.y) < (nat ? 0.2 : 1)) { /* 아이패드 네이티브 점은 이미 0.2pt 로 걸러 옴 → 쓰는 동안 보인 점 그대로 */ const q = stroke.pts[stroke.pts.length - 1]; q[2] = pr; return; }
    lastXY = { x: ev.clientX, y: ev.clientY };
    trail.push([ev.clientX, ev.clientY]);
    if (trail.length > 64) trail.splice(0, 32);
    stroke.pts.push([p[0], p[1], pr]);
    if (opt.onLive) opt.onLive(stroke); // 실시간 방: 쓰는 중인 선을 상대에게 (room.mjs)
    if (Math.hypot(ev.clientX - last.x, ev.clientY - last.y) > HOLD_MOVE_PX) { last = { x: ev.clientX, y: ev.clientY }; armHold(); }
    if (!raf) raf = requestAnimationFrame(paint);
  }, () => {
    if (finished) return;
    finished = true;
    pred = null;
    stopTimers();
    ACTIVE.delete(e.pointerId);
    if (dot) { dot.dismiss(); dot = null; }
    if (raf) cancelAnimationFrame(raf);
    live.clear();
    if (nat) nat.end(natTok);
    // 펜(애플펜슬)으로 톡 = 점 찍기: 테이프·가림막은 손가락·마우스로만 열림 (설정 'penTapTape' 로 바꿀 수 있음)
    if (maxMove < 5 && !pieces.length && onTap && onTap(stroke.pts[0], { pen: e.pointerType === 'pen' && !INK.penTapTape })) return;
    for (const s of [...pieces, stroke]) {
      const shp = s === stroke && shaped;
      // 형광펜 "곧은 줄" 설정이면 항상 곧게
      if (((tool === 'hl' && INK.hlStraight) || (tool === 'tape' && INK.tapeLine)) && !shp && s.pts.length > 1) { s.pts = straighten(s.pts, aspect); s.shape = 'line'; }
      let fit = false;
      if (fnKind && !shp) {
        const r = fitFunction(s.pts, fnKind, aspect);
        if (r) { s.pts = r.pts.map((p) => [p[0], p[1], 0.5]); s.shape = 'fn'; delete s.pr; fit = true; }
      }
      if ((!shp && !fit) || s.shape === 'fn') s.pts = simplifyKeepPressure(s.pts);
      if (opt.list) linkToTape(typeof opt.list === 'function' ? opt.list() : opt.list, s, aspect, opt.diagN);
      onDone(s);
    }
  }, LOWLAT && !nat ? (pv) => { pred = pv && pv.length ? pv.slice(-3) : null; if (pred && !raf && !finished) raf = requestAnimationFrame(paint); } : undefined);
  return stroke;
}

/**
 * 지우개. opt: { el, e, toNorm, aspect, radius(정규화 x단위), get()→strokes, set(strokes), onFirst(), onEnd(changed), cursor:{show(x,y,rPx)} }
 */
export function captureErase(opt) {
  const { el, e, toNorm, aspect = 1, radius, get, set, onFirst, onEnd, redraw, cursorPx } = opt;
  // 아이패드: 지우개 동그라미를 네이티브가 펜슬 바로 아래에 그림 (웹을 거치지 않아 끊기지 않음)
  const nCur = !!(cursorPx && window.__inkNative && window.__inkNative.cursor(cursorPx));
  if (nCur) document.body.classList.add('ncur');
  let changed = false;
  let lastP = null;
  // 다시 그리기는 한 프레임에 한 번만 (펜 이벤트가 한 프레임에 여러 번 와도)
  let raf = 0;
  const later = () => { if (redraw && !raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
  const flush = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; redraw(); } };
  const step = (ev) => {
    const p = toNorm(ev);
    const pts = lastP ? interp(lastP, p, radius / 2) : [p];
    lastP = p;
    let cur = get();
    let any = false;
    for (const q of pts) {
      const r = eraseAt(cur, q[0], q[1], radius, { partial: INK.eraserPartial, kinds: INK.eraseKinds, aspect });
      if (r.changed) { if (!changed && onFirst) onFirst(); changed = true; any = true; cur = r.strokes; }
    }
    if (any) { set(cur); later(); }
  };
  step(e);
  track(el, e, step, () => { flush(); if (nCur) document.body.classList.remove('ncur'); if (onEnd) onEnd(changed); });
}

function interp(a, b, maxStep) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(d / Math.max(maxStep, 1e-4)));
  const out = [];
  for (let i = 1; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  return out;
}

/** 올가미: 점선으로 둘러 그림. opt: { el, e, toNorm, live:{ctx,map,clear()}, onDone(poly) } */
export function captureLasso(opt) {
  const { el, e, toNorm, live, onDone } = opt;
  const poly = [toNorm(e)];
  let raf = 0, dash = 0;
  const paint = () => {
    raf = 0;
    live.clear();
    const c = live.ctx;
    c.save();
    c.setLineDash([6, 5]);
    c.lineDashOffset = dash;
    c.lineWidth = 1.5;
    c.strokeStyle = '#2f6fe0';
    c.fillStyle = 'rgba(76,141,255,.08)';
    c.beginPath();
    poly.forEach((p, i) => { const [x, y] = live.map(p[0], p[1]); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  };
  track(el, e, (ev) => { poly.push(toNorm(ev)); dash -= 0.5; if (!raf) raf = requestAnimationFrame(paint); }, () => {
    if (raf) cancelAnimationFrame(raf);
    live.clear();
    onDone(poly);
  });
}
