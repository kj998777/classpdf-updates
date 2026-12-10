// 보기·수업 모드 기본값 (화면 방향·쪽 목록·수업 모드 시작 보기 등)
// 11/19: '모드 바꾸기(모드 1·2)'를 없앰 — 마지막으로 쓰던 모드의 값을 그대로 이어 씀. 저장 형식(localStorage 'profiles')은 예전 그대로
// localStorage 'profiles' = { on, active, class: {...}, personal: {...} } — 지금은 active 하나만 씀
import { INK, saveInk, emit } from './core.mjs';
import { setViewDir } from './viewer.mjs';

/** 고를 수 있는 항목: [키, 이름, [[값, 이름]…], 설명] */
export const PROFILE_FIELDS = [
  ['dir', '기본 화면 넘기기', [['v', '아래로 내리기'], ['h', '옆으로 넘기기']], '옆으로: 굿노트처럼 한 장씩 착 붙어 넘어가요'],
  ['side', '쪽 목록', [[true, '보이기'], [false, '숨기기']], '왼쪽 쪽 미리보기 칸'],
  ['cmBy', '수업 모드 시작 보기', [['problem', '문제별'], ['page', '쪽별']], '문제 영역이 없으면 쪽별로 시작해요'],
  ['cmMove', '수업 모드 넘기는 방식', [['flip', '넘기기'], ['scroll', '올리기']], '넘기기: 한 문제(한 장)씩 · 올리기: 위아래로 이어서'],
  ['pad', '문제 옆 백지 (문제별·넘기기)', [[false, '끔'], [true, '켬']], ''],
  ['chalk', '칠판 모드로 시작', [[false, '끔'], [true, '켬']], '빔프로젝터로 칠판에 쏠 때'],
  ['fingerDraw', '손가락으로 쓰기', [[false, '끔'], [true, '켬']], '켜면 손가락으로도 필기 (아이패드)'],
  ['tool', '시작 도구', [['keep', '마지막 그대로'], ['pen', '펜'], ['hl', '형광펜']], ''],
];
const DEF = {
  on: { class: true, personal: true },
  active: 'class',
  class: { dir: 'v', side: true, cmBy: 'problem', cmMove: 'flip', pad: false, chalk: false, fingerDraw: false, tool: 'keep' },
  personal: { dir: 'h', side: false, cmBy: 'page', cmMove: 'scroll', pad: false, chalk: false, fingerDraw: false, tool: 'keep' },
};
export const P = (() => {
  let v = {};
  try { v = JSON.parse(localStorage.getItem('profiles') || '{}'); } catch {}
  const o = { on: { ...DEF.on, ...(v.on || {}) }, active: v.active || DEF.active, names: { ...(v.names || {}) }, class: { ...DEF.class, ...(v.class || {}) }, personal: { ...DEF.personal, ...(v.personal || {}) } };
  if (!o.on[o.active]) o.active = o.on.class !== false ? 'class' : 'personal';
  o.on = { class: o.active === 'class', personal: o.active === 'personal' }; // 하나만
  return o;
})();
function save() { try { localStorage.setItem('profiles', JSON.stringify(P)); } catch {} }
export const activeProfile = () => P[P.active];
/** 지금 모드를 화면에 적용 (시작할 때·모드를 바꿀 때·설정을 바꿀 때) */
export function applyProfile() {
  const p = activeProfile();
  document.body.classList.toggle('no-side', !p.side);
  if (!document.body.classList.contains('cm-pages')) setViewDir(p.dir);
  if (INK.fingerDraw !== !!p.fingerDraw) { INK.fingerDraw = !!p.fingerDraw; saveInk(); }
  emit('profile');
}
export function setActiveProfile(k) {
  if (k !== 'class' && k !== 'personal') return false;
  P.active = k; P.on = { class: k === 'class', personal: k === 'personal' }; save(); applyProfile(); return true;
}
export function setProfileField(k, field, v) { P[k][field] = v; save(); if (k === P.active) applyProfile(); }
