// 쪽 필기 모두 지우기: 이 쪽 / 고른 쪽들(왼쪽 쪽 목록에서 Ctrl·Shift로 여러 장) / 모든 쪽
// 지울 것: 필기(펜·형광펜·도형·함수) · 테이프 · 가림막 (기본: 필기만 — 마지막 고른 것 기억, localStorage 'clearInkKinds')
// 한 번에 되돌리기 가능. 문제 상자(regions)는 안 건드림
import { S, toast, pushUndo, annChanged } from './core.mjs';
import { touchOnly, key } from './lib/keys.mjs';
import { targetPages } from './sidebar.mjs';
import { el, ls } from './lib/dom.mjs';

const KINDS = [['ink', '필기 (펜·형광펜·도형)'], ['tape', '테이프'], ['covers', '가림막']];
const getKinds = () => ({ ink: true, tape: false, covers: false, ...ls.get('clearInkKinds', {}) });

/** 실제로 지우기 — 지운 개수 */
export function clearPages(pages, kinds = { ink: true }) {
  const idx = [...new Set(pages)].filter((i) => S.ann[i]).sort((a, b) => a - b);
  const count = (i) => {
    const a = S.ann[i];
    return (a.strokes || []).filter((s) => (s.tool === 'tape' ? kinds.tape : kinds.ink)).length + (kinds.covers ? (a.covers || []).length : 0);
  };
  const touched = idx.filter((i) => count(i) > 0);
  if (!touched.length) return 0;
  let n = 0;
  if (touched.length === 1) pushUndo(touched[0]); else pushUndo(null); // 여러 쪽도 되돌리기 한 번에
  for (const i of touched) {
    n += count(i);
    const a = S.ann[i];
    a.strokes = (a.strokes || []).filter((s) => !(s.tool === 'tape' ? kinds.tape : kinds.ink));
    if (kinds.covers) a.covers = [];
  }
  annChanged(touched);
  return n;
}

let dlg = null;
/** 묻고 지우기. scope: 'page' 이 쪽 | 'sel' 고른 쪽 | 'all' 모든 쪽 */
export function askClear(scope = 'page') {
  if (!S.pdf || dlg) return;
  const sel = [...S.selected].filter((i) => i < S.sizes.length).sort((a, b) => a - b);
  // 고른 쪽이 지금 쪽 하나뿐이면 '이 쪽'과 같음 (고르기 막대에서 다른 쪽 하나만 골랐으면 그 쪽)
  const selIsCur = sel.length === 1 && sel[0] === S.current;
  if (scope === 'sel' && (!sel.length || selIsCur)) scope = 'page';
  const kinds = getKinds();
  dlg = el('dialog', 'clr-dlg dlg w420');
  dlg.autofocus = true;
  const scopes = [['page', `이 쪽 (${S.current + 1}쪽)`]];
  if (sel.length && !selIsCur) scopes.push(['sel', sel.length > 1 ? `고른 쪽 ${sel.length}장` : `고른 ${sel[0] + 1}쪽`]);
  scopes.push(['all', `모든 쪽 (${S.sizes.length}장)`]);
  const t = el('b', 'clr-t');
  const seg = el('div', 'clr-seg seg');
  for (const [v, l] of scopes) { const b = el('button', '', l); b.type = 'button'; b.dataset.v = v; b.onclick = () => { scope = v; paint(); }; seg.appendChild(b); }
  const ks = el('div', 'clr-kinds');
  const hasCovers = S.ann.some((a) => a && a.covers && a.covers.length); // 가림막은 예전 문서에 남아 있을 때만 보임 (12/14 그리기 도구를 뺌)
  for (const [k, l] of KINDS) {
    if (k === 'covers' && !hasCovers) continue;
    const lab = el('label', 'clr-k'); const c = el('input'); c.type = 'checkbox'; c.checked = !!kinds[k]; c.dataset.k = k;
    c.onchange = () => { kinds[k] = c.checked; paint(); };
    lab.append(c, el('span', '', l)); ks.appendChild(lab);
  }
  const info = el('small', 'clr-info');
  const foot = el('div', 'clr-foot dlg-f');
  const no = el('button', 'clr-no btn', '취소'); no.type = 'button';
  const go = el('button', 'clr-go btn filled danger', '지우기'); go.type = 'button';
  foot.append(no, go);
  const head = el('div', 'dlg-h'); head.appendChild(t);
  const mid = el('div', 'dlg-b'); mid.append(seg, ks, info);
  dlg.append(head, mid, foot);
  document.body.appendChild(dlg);
  const close = () => { if (dlg) { const d = dlg; dlg = null; d.close(); d.remove(); } };
  dlg.addEventListener('close', () => { if (dlg) { dlg.remove(); dlg = null; } });
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  no.onclick = close;
  const pagesOf = () => (scope === 'all' ? S.sizes.map((_, i) => i) : scope === 'sel' ? sel : [S.current]);
  const howMany = () => pagesOf().reduce((n, i) => { const a = S.ann[i]; if (!a) return n; return n + (a.strokes || []).filter((s) => (s.tool === 'tape' ? kinds.tape : kinds.ink)).length + (kinds.covers ? (a.covers || []).length : 0); }, 0);
  function paint() {
    for (const b of seg.children) b.classList.toggle('on', b.dataset.v === scope);
    const n = howMany();
    t.textContent = scope === 'page' ? '이 쪽 필기 지우기' : scope === 'sel' ? (sel.length > 1 ? `고른 ${sel.length}쪽 필기 지우기` : `${sel[0] + 1}쪽 필기 지우기`) : '모든 쪽 필기 지우기';
    info.textContent = !Object.values(kinds).some(Boolean) ? '지울 것을 하나 이상 고르세요' : n ? (touchOnly() ? `${n}개를 지워요 · 되돌리기로 한 번에 살릴 수 있어요` : `${n}개를 지워요 · 되돌리기(${key('⌘Z')})로 한 번에 살릴 수 있어요`) : '지울 게 없어요';
    go.disabled = !n;
  }
  go.onclick = () => {
    const pages = pagesOf();
    try { localStorage.setItem('clearInkKinds', JSON.stringify(kinds)); } catch {}
    const n = clearPages(pages, kinds);
    close();
    if (n) toast(`${pages.length > 1 ? pages.length + '쪽에서 ' : ''}${n}개를 지웠어요 — 되돌리기로 살려요`);
  };
  dlg.showModal();
  paint();
  go.focus();
}

window.__clearInk = { ask: askClear, clear: clearPages, target: targetPages };
