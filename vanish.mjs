// 기화펜: 쓰면 펜처럼 보이다가 잠시 뒤 스르르 사라지는 펜 (기록되지 않음 — 설명할 때 밑줄·동그라미용)
// 화면 위 투명 캔버스(#vanish)에 그림. 사라지는 방식: 'group' = 마지막 획을 쓰고 n초 뒤 한꺼번에 / 'each' = 획마다 n초 뒤
import { $, S, INK } from './core.mjs';

const canvas = (() => {
  let c = $('#vanish');
  if (!c) { c = document.createElement('canvas'); c.id = 'vanish'; document.body.appendChild(c); }
  return c;
})();
const ctx = canvas.getContext('2d');
const FADE = 450; // 사라지는 데 걸리는 시간(ms)
let strokes = []; // { pts:[[x,y,p]], color, w, end }
let cur = null;
let raf = 0;

const sec = () => Math.max(0.5, Math.min(30, +INK.vanishSec || 3)) * 1000;
const mode = () => (INK.vanishMode === 'each' ? 'each' : 'group');
const width = () => Math.max(1, Math.min(24, +INK.vanishW || 4));

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  kick();
}
addEventListener('resize', resize);
resize();

/** 획이 사라지기 시작하는 시각 */
function dieAt(s) {
  if (mode() === 'each') return s.end + sec();
  // 한꺼번에: 쓰는 중이면 안 사라짐, 아니면 마지막 획 끝 + n초
  if (cur) return Infinity;
  const last = strokes.reduce((m, x) => Math.max(m, x.end || 0), 0);
  return last + sec();
}

function path(s) {
  const p = s.pts;
  ctx.beginPath();
  if (p.length === 1) { ctx.arc(p[0][0], p[0][1], s.w / 2, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill(); return false; }
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
    ctx.quadraticCurveTo(p[i][0], p[i][1], mx, my);
  }
  const l = p[p.length - 1];
  ctx.lineTo(l[0], l[1]);
  return true;
}

function frame() {
  raf = 0;
  const now = performance.now();
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokes = strokes.filter((s) => s === cur || now < dieAt(s) + FADE);
  for (const s of strokes) {
    const d = s === cur ? Infinity : dieAt(s);
    const a = now <= d ? 1 : Math.max(0, 1 - (now - d) / FADE);
    if (a <= 0) continue;
    ctx.globalAlpha = a;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.w;
    if (path(s)) ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (strokes.length) kick();
}
function kick() { if (!raf) raf = requestAnimationFrame(frame); }

// 떼는 이벤트를 놓친 획(cur 가 남음)은 다음 획을 시작할 때 끝냄. 움직임·떼기는 자기 획에만 (다른 손이 새 획을 가로채던 것)
export function vanishDown(x, y) {
  if (cur && !cur.end) cur.end = performance.now();
  const s = { pts: [[x, y]], color: S.penColor || '#e5383b', w: width(), end: 0 };
  cur = s;
  strokes.push(s);
  if (strokes.length > 400) strokes.shift();
  kick();
  return s;
}
export function vanishMove(x, y, s = cur) {
  if (!s || s !== cur) return;
  const l = s.pts[s.pts.length - 1];
  if (Math.hypot(x - l[0], y - l[1]) < 0.8) return;
  s.pts.push([x, y]);
  kick();
}
export function vanishUp(s = cur) {
  if (!s || s !== cur) return;
  s.end = performance.now();
  cur = null;
  kick();
}
export function vanishClear() {
  strokes = []; cur = null;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
}

/** 한 요소 위에서 기화펜 입력 받기 (보기 화면·수업 모드 무대). active() 가 참일 때만 */
export function attachVanish(el, active) {
  let stop = null; // 지금 받는 획의 듣기 끄기 (떼기를 놓쳤으면 다음 누를 때 끔)
  el.addEventListener('pointerdown', (e) => {
    if (!active() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); e.stopPropagation();
    if (stop) stop();
    const id = e.pointerId;
    const s = vanishDown(e.clientX, e.clientY);
    const mv = (ev) => {
      if (ev.pointerId !== id) return;
      const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
      for (const c of list.length ? list : [ev]) vanishMove(c.clientX, c.clientY, s);
    };
    const end = () => {
      vanishUp(s);
      removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
      if (stop === end) stop = null;
    };
    const up = (ev) => { if (ev.pointerId === id) end(); };
    stop = end;
    addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  }, true);
}

window.__vanish = { down: vanishDown, move: vanishMove, up: vanishUp, clear: vanishClear, count: () => strokes.length };
