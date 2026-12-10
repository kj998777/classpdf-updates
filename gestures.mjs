// 손가락·펜슬 동작 고르기: 두 손가락 터치·두 번 터치, 세 손가락 터치·두 번 터치, 애플펜슬 두 번 터치 → 실행 취소 등
// 아이패드 네이티브(InkEngine.swift)가 여러 손가락 터치을 window.__fingerTap(n) 로 알려 줌. 한 번/두 번은 여기서 가름
import { INK, saveInk } from './core.mjs';

export const GESTURES = [
  ['tap2', '두 손가락 터치'],
  ['dtap2', '두 손가락 두 번 터치'],
  ['tap3', '세 손가락 터치'],
  ['dtap3', '세 손가락 두 번 터치'],
  ['pencil2', '애플펜슬 두 번 터치'],
];
export const ACTIONS = [
  ['none', '없음'],
  ['system', '시스템 설정 따름'], // 애플펜슬: 설정 › Apple Pencil 의 두 번 터치 동작 (손가락 동작에선 없음과 같음)
  ['undo', '되돌리기'],
  ['redo', '다시 실행'],
  ['eraser', '지우개 ↔ 쓰던 펜'],
  ['covers', '가림막·테이프 모두 열기/닫기'],
  ['laser', '레이저 켜기/끄기'],
  ['hand', '손(선택) 도구 켜기/끄기'],
  ['next', '다음 쪽·문제'],
  ['prev', '이전 쪽·문제'],
  ['fit', '화면에 맞추기'],
];
// 두 손가락 두 번 터치 = 실행 취소 (11/09: 한 번 터치는 손바닥·스크롤하다 잘못 닿아 지워지는 일이 잦음), 세 손가락 터치 = 다시 실행, 펜슬 두 번 터치 = 시스템 설정 따름
export const GESTURE_DEF = { tap2: 'none', dtap2: 'undo', tap3: 'redo', dtap3: 'none', pencil2: 'system' };
if (!INK.gestures || typeof INK.gestures !== 'object') INK.gestures = {};
// 예전 기본값(두 손가락 터치 없음·두 번 터치 실행 취소, 펜슬 지우개)을 그대로 둔 사람만 새 기본값으로 (바꾼 사람 설정은 그대로)
if ((INK.gestV | 0) < 2) {
  const g = INK.gestures;
  if ((g.tap2 == null || g.tap2 === 'none') && (g.dtap2 == null || g.dtap2 === 'undo')) { g.tap2 = 'undo'; g.dtap2 = 'none'; }
  if (g.pencil2 == null || g.pencil2 === 'eraser') g.pencil2 = 'system';
  INK.gestV = 2;
}
// 11/09: 두 손가락 '한 번' 터치 실행 취소 → '두 번' 터치로 (두 번 터치에 다른 동작을 고른 사람은 그대로)
if ((INK.gestV | 0) < 3) {
  const g = INK.gestures;
  if (g.tap2 === 'undo' && (g.dtap2 == null || g.dtap2 === 'none')) { g.tap2 = 'none'; g.dtap2 = 'undo'; }
  INK.gestV = 3;
}
for (const [k] of GESTURES) if (!ACTIONS.some(([a]) => a === INK.gestures[k])) INK.gestures[k] = GESTURE_DEF[k];

export function setGesture(k, a) { INK.gestures[k] = a; INK.gestV = 3; saveInk(); }

let runner = null;
/** 동작을 실제로 하는 함수 (app.mjs 가 넣음): (action) => 보여 줄 이름 또는 null */
export function setGestureRunner(f) { runner = f; }
// 시스템 설정(아이패드가 알려 준 펜슬 두 번 터치 동작) → 이 앱의 동작
const SYS = { eraser: 'eraser', previous: 'eraser', other: 'eraser', ignore: 'none', palette: 'none' };
export function runGesture(k) {
  let a = INK.gestures[k];
  if (a === 'system') a = k === 'pencil2' ? SYS[(typeof window !== 'undefined' && window.__pencilPref) || 'eraser'] || 'eraser' : 'none';
  if (!a || a === 'none' || !runner) return false;
  runner(a);
  return true;
}

// 두 번 터치 가르기: 두 번 터치에 동작이 있으면 첫 터치 뒤 0.3초 기다려 봄
const DT = 350; // 두 손가락은 한 손가락보다 두 번 터치이 조금 느림
let pend = null; // { n, t, timer }
/** 손가락 가운데(cx,cy 웹 좌표)가 문서 위인가 — 보관함·창·글 칸 위의 터치는 실행 취소하지 않음 */
function onDoc(cx, cy) {
  if (cx == null || cy == null || typeof document === 'undefined') return true; // 자리를 모르는 옛 앱: 예전처럼
  if (document.querySelector('dialog[open], .lib:not([hidden]), .ios-modal')) return false;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return false;
  const t = document.elementFromPoint(cx, cy);
  return !!(t && t.closest && t.closest('#viewer, #cm-stage'));
}
export function fingerTap(n, cx, cy) {
  const say = (t) => { try { window.__say && window.__say(t); } catch {} };
  if (!onDoc(cx, cy)) { const b = document.querySelector('dialog[open], .lib:not([hidden]), .ios-modal'); const t = document.elementFromPoint(cx, cy); say(`[tap] ${n}손가락 터치 — 문서 위가 아니라 무시 (${b ? (b.id || b.className || b.tagName) : '-'} / ${t ? (t.id || t.className || t.tagName) : '-'})`); return; }
  say(`[tap] ${n}손가락 터치 → ${INK.gestures['tap' + Math.min(3, Math.max(2, n))]}`);
  n = Math.min(3, Math.max(2, n));
  const single = 'tap' + n, double = 'dtap' + n;
  const hasDouble = INK.gestures[double] && INK.gestures[double] !== 'none';
  const now = performance.now();
  if (pend && pend.n === n && now - pend.t < DT) { clearTimeout(pend.timer); pend = null; runGesture(double); return; }
  if (pend) { clearTimeout(pend.timer); const p = pend; pend = null; runGesture('tap' + p.n); }
  if (!hasDouble) { runGesture(single); return; }
  pend = { n, t: now, timer: setTimeout(() => { const p = pend; pend = null; if (p) runGesture(single); }, DT) };
}
if (typeof window !== 'undefined') window.__fingerTap = fingerTap;
