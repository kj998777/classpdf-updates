// 보기 화면(수업 모드가 아닐 때)에서도 문제별 메모 — 문제 영역이 잡혀 있으면.
//   위 막대 [메모] 단추·J: 화면 가운데 문제의 메모 열기/닫기, ‹ › 로 앞뒤 문제 (화면도 그 문제로)
//   메모가 있는 문제는 오른쪽 위에 작은 메모 표시 → 누르면 그 문제 메모
//   메모를 연 채 스크롤하면(메모를 쓰는 중이 아니면) 화면 가운데 문제 메모로 따라감
import { S, $, on } from './core.mjs';
import { scrollToRect, setObjsHook } from './viewer.mjs';
import { createMemo, memoHas } from './memo.mjs';
import { isClassMode } from './classmode.mjs';

/** 문제 목록 (수업 모드 문제별 순서와 같음) */
function problems() {
  const out = [];
  let n = 0;
  S.ann.forEach((p, i) => (p.regions || []).forEach((r) => {
    ++n;
    out.push({ page: i, id: r.id || `r${i}-${n}`, rect: r, label: (r.sec && r.sec !== '공통' ? r.sec + ' ' : '') + (r.label || `문제 ${r.n || n}`) });
  }));
  return out;
}
const hasProblems = () => !!S.pdf && S.ann.some((p) => p.regions && p.regions.length);
const pageEl = (i) => document.querySelectorAll('#pages .page')[i];

/** 화면 가운데에 가장 가까운 문제 */
function centerProblem() {
  const list = problems();
  if (!list.length) return null;
  const v = $('#viewer').getBoundingClientRect();
  const cx = v.left + v.width / 2, cy = v.top + v.height * 0.42;
  let best = null, bd = Infinity;
  for (const p of list) {
    const el = pageEl(p.page);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < v.top - 400 || r.top > v.bottom + 400) continue;
    const L = r.left + p.rect.x * r.width, T = r.top + p.rect.y * r.height, R = L + p.rect.w * r.width, B = T + p.rect.h * r.height;
    const dx = cx < L ? L - cx : cx > R ? cx - R : 0, dy = cy < T ? T - cy : cy > B ? cy - B : 0;
    const d = dy * 3 + dx; // 위아래 거리를 더 크게
    if (d < bd) { bd = d; best = p; }
  }
  return best || list[0];
}

let ui = null;
function memoUI() {
  if (ui) return ui;
  ui = createMemo({
    host: document.body, id: 'view-memo', posKey: 'viewMemoPos',
    nav: (d) => {
      const list = problems();
      const k = ui.key;
      const i = Math.max(0, Math.min(list.length - 1, list.findIndex((p) => k && p.page === k.page && p.id === k.id) + d));
      const p = list[i];
      if (!p) return;
      follow.skipUntil = performance.now() + 900; // 스크롤 따라가기가 되돌리지 않게
      scrollToRect(p.page, p.rect, true);
      ui.show(p);
      markPins();
    },
    onChange: () => markPins(),
    onToggle: (v) => { const b = $('[data-act=memo]'); if (b) b.classList.toggle('active', v); markPins(); },
  });
  return ui;
}
export function toggleViewMemo(v) {
  if (isClassMode()) return false;
  if (!hasProblems()) return false;
  const u = memoUI();
  const want = v == null ? !u.isOpen : v;
  if (want) u.open(centerProblem()); else u.close();
  return true;
}
export function openViewMemo(p) { const u = memoUI(); if (u.isOpen) u.show(p); else u.open(p); markPins(); }

// 메모 표시: 메모가 있는 문제 오른쪽 위
function pinsFor(i) {
  const el = pageEl(i);
  const objs = el && el.querySelector('.objs');
  if (!objs) return;
  for (const d of objs.querySelectorAll('.memo-pin')) d.remove();
  const k = ui && ui.isOpen ? ui.key : null;
  let n = 0;
  S.ann.forEach((p, pi) => (p.regions || []).forEach((r) => {
    ++n;
    if (pi !== i) return;
    const id = r.id || `r${pi}-${n}`;
    if (!memoHas(pi, id)) return;
    const d = document.createElement('div');
    d.className = 'memo-pin' + (k && k.page === pi && k.id === id ? ' on' : '');
    d.title = '이 문제 메모';
    d.innerHTML = '<svg><use href="#i-memo"/></svg>';
    d.style.left = (r.x + r.w) * 100 + '%';
    d.style.top = r.y * 100 + '%';
    const label = (r.sec && r.sec !== '공통' ? r.sec + ' ' : '') + (r.label || `문제 ${r.n || n}`);
    d.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); openViewMemo({ page: pi, id, rect: r, label }); });
    objs.appendChild(d);
  }));
}
function markPins() { if (!S.pdf) return; S.sizes.forEach((_, i) => pinsFor(i)); updateBtn(); }
setObjsHook((i) => pinsFor(i));

// 위 막대 단추: 문제 영역이 있을 때만
function updateBtn() {
  const b = $('[data-act=memo]'), h = !hasProblems();
  if (b && b.hidden !== h) b.hidden = h; // 같은 값을 다시 넣어도 변경 알림이 가서 위 막대 맞추기(fit)가 획마다 돌았음 (11/25)
  if (ui && ui.isOpen && !hasProblems()) ui.close();
}
on('ann', () => { clearTimeout(updateBtn.t); updateBtn.t = setTimeout(updateBtn, 200); });
on('docloaded', () => { if (ui && ui.isOpen) ui.close(); setTimeout(markPins, 300); });

// 스크롤 따라가기
const follow = { t: 0, skipUntil: 0 };
$('#viewer').addEventListener('scroll', () => {
  if (!ui || !ui.isOpen || isClassMode()) return;
  clearTimeout(follow.t);
  follow.t = setTimeout(() => {
    if (performance.now() < follow.skipUntil) return;
    if (ui.box.contains(document.activeElement) || ui.box.matches(':hover')) return;
    const p = centerProblem();
    if (p && (!ui.key || p.page !== ui.key.page || p.id !== ui.key.id)) { ui.show(p); markPins(); }
  }, 260);
}, { passive: true });

window.__viewMemo = { toggle: toggleViewMemo, open: openViewMemo, get ui() { return ui; }, problems };
