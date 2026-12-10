// 필기 지키기: 저장 실패 알림(D1) · 수업 모드 중엔 알림을 미룸(D1·D3) · 쪽 편집을 오래 저장 안 하면 알림(D3)
// - 수업 모드 중에는 화면을 가리는 토스트를 띄우지 않음 → 끝난 뒤에 보여 줌. 저장 실패는 작은 빨간 점으로만 표시
import { $, toast } from './core.mjs';
import { isClassMode } from './classmode.mjs';

let now = () => Date.now(); // 시험: 가짜 시계
const shown = []; // 시험: 실제로 띄운 알림 [{msg, at}]

// ---------- 수업 모드 중엔 미루는 토스트 ----------
const later = []; // [msg, isErr, ms]
let laterT = null;
function flushLater() {
  if (isClassMode() || !later.length) return;
  clearInterval(laterT); laterT = null;
  const q = later.splice(0);
  let at = 300;
  for (const [msg, isErr, ms] of q) { setTimeout(() => show(msg, isErr, ms), at); at += ms + 300; }
}
function show(msg, isErr, ms) { toast(msg, isErr, ms); shown.push({ msg, at: now() }); }
/** 수업 모드가 아니면 바로, 수업 모드면 끝난 뒤에 띄움. 바로 띄웠으면 true */
export function calmToast(msg, isErr = false, ms = 2600) {
  if (!isClassMode()) { show(msg, isErr, ms); return true; }
  if (!later.some((x) => x[0] === msg)) later.push([msg, isErr, ms]);
  if (!laterT) laterT = setInterval(flushLater, 1000);
  return false;
}
const dropLater = (msg) => { const i = later.findIndex((x) => x[0] === msg); if (i >= 0) later.splice(i, 1); };

// ---------- 필기 저장 실패 (D1) ----------
export const SAVE_FAIL_MSG = '필기가 저장되지 않고 있어요. 저장 공간이 모자라거나 폴더를 쓸 수 없는 것 같아요. 30초마다 다시 저장해 볼게요.';
export const SAVE_BACK_MSG = '필기가 다시 저장되고 있어요';
const SF = { failing: false, lastToast: 0, toasted: false, retryT: null, error: '' };
function marks(on) {
  let st = $('#st-saveerr');
  const at = $('#dt-page') || $('#st-page'); // 아래 상태 줄을 없앤 뒤(11/17)엔 위 막대 제목의 쪽 번호 옆
  if (!st && at) {
    st = document.createElement('span');
    st.id = 'st-saveerr';
    st.textContent = '필기 저장 안 됨';
    at.after(st);
  }
  let cm = $('#cm-saveerr');
  if (!cm && $('#classmode')) {
    cm = document.createElement('div');
    cm.id = 'cm-saveerr';
    $('#classmode').appendChild(cm);
  }
  const tip = on ? '필기가 저장되지 않고 있어요' + (SF.error ? ` (${SF.error})` : '') + ' — 30초마다 다시 저장해 봐요' : '';
  for (const e of [st, cm]) if (e) { e.hidden = !on; e.title = tip; }
  document.body.classList.toggle('save-failing', on);
}
/** 저장 실패: 빨간 점 + (1분에 한 번) 알림 + 30초 뒤 다시 저장 */
export function annSaveFailed(error, retry) {
  SF.failing = true;
  SF.error = String(error || '').slice(0, 120);
  marks(true);
  const t = now();
  if (!SF.lastToast || t - SF.lastToast >= 60000) {
    SF.lastToast = t;
    calmToast(SAVE_FAIL_MSG, true, 8000); // 수업 중이면 끝난 뒤에 (그 전에 되살아나면 지움)
    SF.toasted = true;
  }
  clearTimeout(SF.retryT);
  if (retry) SF.retryT = setTimeout(() => { SF.retryT = null; retry(); }, 30000);
}
/** 저장 성공: 실패 중이었으면 표시를 끄고 알려 줌 */
export function annSaveOk() {
  if (!SF.failing) return;
  SF.failing = false; SF.error = '';
  clearTimeout(SF.retryT); SF.retryT = null;
  marks(false);
  const queued = later.some((x) => x[0] === SAVE_FAIL_MSG);
  dropLater(SAVE_FAIL_MSG);
  if (SF.toasted && !queued) calmToast(SAVE_BACK_MSG, false, 3000);
  SF.toasted = false; SF.lastToast = 0;
}

// ---------- 쪽 편집을 오래 저장 안 함 (D3) ----------
export const DIRTY_MSG = '쪽 편집을 저장하세요 — 저장 전까지 필기가 보관되지 않아요';
const DT = { since: 0, key: null, warned: 0 };
/** 제목을 고칠 때마다 부름: 쪽 편집(dirty)이 언제 시작됐는지 */
export function noteDirty(dirty, key) {
  if (!dirty) { DT.since = 0; DT.key = null; DT.warned = 0; dropLater(DIRTY_MSG); return; }
  if (!DT.since || DT.key !== key) { DT.since = now(); DT.key = key; DT.warned = 0; }
}
/** 5분이 지나면 한 번, 그 뒤로 10분마다 */
export function dirtyTick() {
  if (!DT.since) return false;
  const t = now();
  const due = DT.warned ? DT.warned + 10 * 60000 : DT.since + 5 * 60000;
  if (t < due) return false;
  DT.warned = t;
  calmToast(DIRTY_MSG, true, 8000);
  return true;
}
setInterval(dirtyTick, 30000);

window.__safety = { // 점검용
  setNow: (fn) => { now = fn || (() => Date.now()); },
  shown: () => shown.map((x) => x.msg),
  later: () => later.map((x) => x[0]),
  state: () => ({ failing: SF.failing, error: SF.error, dirtySince: DT.since, warned: DT.warned }),
  dirtyTick, calmToast,
};
