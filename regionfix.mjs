// 문제 상자: 확인할 곳 표시 + 쉽게 고치기 (계산은 lib/regionreview.mjs)
//   - 문제 찾기가 틀렸을 만한 상자(번호 빠짐·같은 번호·겹침·번호만 감싼 상자)는 빨간 점선 + 느낌표로 보이고, '확인할 곳' 목록에서 누르면 그 자리로 감
//   - 영역 도구(또는 선택 도구)에서 상자를 터치하면 고치기 메뉴: 번호 바꾸기(뒤 번호도 이어서) · 여기서 위아래로 나누기 · 아래 상자와 합치기
import { el } from './lib/dom.mjs';
import { S, on, toast, pushUndo, annChanged, uid } from './core.mjs';
import { scrollToPage, setRegionHooks, regionEl } from './viewer.mjs';
import { reviewRegions, renumberFrom, splitRegion, mergeWithNext, confirmRegion } from './lib/regionreview.mjs';

// ---------- 확인할 곳 (같은 처리 안에서는 한 번만 계산) ----------
let cache = null;
function issues() {
  if (cache) return cache;
  const list = S.pdf ? reviewRegions(S.ann.map((a) => (a && a.regions) || [])) : [];
  const byId = new Map();
  for (const it of list) byId.set(it.id, byId.has(it.id) ? byId.get(it.id) + ' · ' + it.msg : it.msg);
  cache = { list, byId };
  queueMicrotask(() => { cache = null; });
  return cache;
}
export const reviewCount = () => issues().list.length;

const regionsOf = () => S.ann.map((a) => a.regions);

// ---------- 목록 ----------
let listEl = null;
export function closeReview() { if (listEl) { listEl.remove(); listEl = null; } }
export function showReview() {
  closeMenu();
  const { list } = issues();
  if (!list.length) { closeReview(); return false; }
  if (!listEl) { listEl = el('div', 'rfix rfix-list'); document.body.appendChild(listEl); }
  listEl.replaceChildren();
  const head = el('div', 'rfix-head');
  head.append(el('b', null, `확인할 곳 ${list.length}군데`), Object.assign(el('button', 'rfix-x', '닫기'), { type: 'button', onclick: closeReview }));
  listEl.append(head, el('div', 'rfix-hint', '누르면 그 자리로 가요. 상자를 터치하면 고칠 수 있어요.'));
  const ul = el('div', 'rfix-items');
  for (const it of list.slice(0, 80)) {
    const b = Object.assign(el('button', 'rfix-item'), { type: 'button' });
    b.append(el('span', 'rfix-pg', `${it.page + 1}쪽`), el('span', null, it.msg));
    b.onclick = () => jump(it.page, it.id);
    ul.append(b);
  }
  if (list.length > 80) ul.append(el('div', 'rfix-hint', `… 외 ${list.length - 80}군데`));
  listEl.append(ul);
  return true;
}
function jump(page, id) {
  scrollToPage(page);
  let tries = 0;
  const flash = () => {
    const d = regionEl(page, id);
    if (!d) { if (++tries < 12) setTimeout(flash, 120); return; }
    d.scrollIntoView && !document.documentElement.classList.contains('ndoc') && d.scrollIntoView({ block: 'center', behavior: 'smooth' });
    d.classList.add('flash');
    setTimeout(() => d.classList.remove('flash'), 1600);
  };
  setTimeout(flash, 150);
}

// ---------- 고치기 메뉴 ----------
let menuEl = null, offDown = null;
function closeMenu() {
  if (menuEl) { menuEl.remove(); menuEl = null; }
  if (offDown) { document.removeEventListener('pointerdown', offDown, true); document.removeEventListener('keydown', offDown, true); offDown = null; }
}
function apply(page, fn, done) {
  pushUndo();
  const changed = fn();
  if (!changed || !changed.length) { toast(done.fail || '고칠 수 없어요', true); return; }
  closeMenu();
  annChanged(null);
  if (done.ok) toast(done.ok);
  if (listEl) showReview();
}
function openMenu(page, obj, d, at) {
  closeMenu();
  const why = issues().byId.get(obj.id);
  const shown = (d.querySelector('.badge') || {}).textContent || '';
  const cur = Number.isFinite(obj.n) && !obj.label ? obj.n : parseInt(shown, 10) || 1;
  menuEl = el('div', 'rfix rfix-menu');
  menuEl.append(el('div', 'rfix-head', `${shown || cur}번 문제`));
  if (why) menuEl.append(el('div', 'rfix-why', why));
  if (obj.unsure) { // (12/11) 짐작한 번호가 맞으면 한 번에 확인
    const ok = Object.assign(el('button', 'rfix-btn pri', '번호가 맞아요'), { type: 'button' });
    ok.onclick = () => apply(page, () => confirmRegion(regionsOf(), obj.id), { ok: `${cur}번 확인했어요` });
    menuEl.append(ok);
  }
  // 번호
  const row = el('div', 'rfix-row');
  const inp = Object.assign(el('input', 'rfix-num'), { type: 'number', min: 1, max: 9999, value: cur, inputMode: 'numeric' });
  inp.setAttribute('aria-label', '문제 번호');
  const chain = Object.assign(el('input'), { type: 'checkbox', checked: true });
  const lab = el('label', 'rfix-chain'); lab.append(chain, el('span', null, '뒤 문제도 이어서'));
  const go = Object.assign(el('button', 'rfix-btn pri', '번호 바꾸기'), { type: 'button' });
  const renum = () => {
    const n = parseInt(inp.value, 10);
    if (!(n >= 1)) { toast('번호를 1 이상으로 적어 주세요', true); return; }
    apply(page, () => renumberFrom(regionsOf(), obj.id, n, chain.checked), { ok: chain.checked ? `${n}번부터 이어서 다시 매겼어요` : `${n}번으로 바꿨어요` });
  };
  go.onclick = renum;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); renum(); } e.stopPropagation(); });
  row.append(el('span', null, '번호'), inp, go);
  menuEl.append(row, lab);
  // 나누기 · 합치기
  const split = Object.assign(el('button', 'rfix-btn', '누른 자리에서 위아래로 나누기'), { type: 'button' });
  split.onclick = () => apply(page, () => splitRegion(regionsOf(), obj.id, at.ny, uid()), { ok: '두 문제로 나눴어요 (뒤 번호는 하나씩 밀렸어요)', fail: '상자가 너무 작아 나눌 수 없어요' });
  const list = S.ann[page].regions, hasNext = list.indexOf(obj) >= 0 && list.indexOf(obj) < list.length - 1;
  const merge = Object.assign(el('button', 'rfix-btn', '아래 상자와 합치기'), { type: 'button', disabled: !hasNext });
  merge.onclick = () => apply(page, () => mergeWithNext(regionsOf(), obj.id), { ok: '한 문제로 합쳤어요 (번호를 이어 매기려면 다음 상자에서 번호 바꾸기)', fail: '이 쪽에 다음 상자가 없어요' });
  menuEl.append(split, merge);
  if (issues().list.length) { const all = Object.assign(el('button', 'rfix-btn', `확인할 곳 ${issues().list.length}군데 보기`), { type: 'button' }); all.onclick = () => { closeMenu(); showReview(); }; menuEl.append(all); }
  document.body.appendChild(menuEl);
  // 누른 자리 옆에, 화면 밖으로 안 나가게
  const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
  menuEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.x + 12)) + 'px';
  menuEl.style.top = Math.max(8, Math.min(innerHeight - h - 8, at.y + 12)) + 'px';
  offDown = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !menuEl.contains(e.target)) closeMenu(); };
  setTimeout(() => { if (menuEl) { document.addEventListener('pointerdown', offDown, true); document.addEventListener('keydown', offDown, true); } }, 0);
}

setRegionHooks({ warn: (id) => issues().byId.get(id) || '', tap: openMenu });
on('docloaded', () => { closeMenu(); closeReview(); });
on('ann', () => { if (listEl) setTimeout(() => { if (listEl) showReview(); }, 0); });
if (typeof window !== 'undefined') window.__rfix = { issues: () => issues().list, showReview, closeReview, openMenu, closeMenu }; // 점검·시험용
