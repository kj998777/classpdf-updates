// 쪽 목록 탭 [쪽 | 녹음 N | 검색 N] + '녹음' 탭 목록 (11/20)
// - 문서를 열면 옆 칸 위에 탭. 녹음 탭 = 이 문서의 녹음 (이름 · 날짜 · 길이). 터치 = 아래 막대에서 재생(다시 터치하면 멈춤), ⋯ = 이름 바꾸기·내보내기·삭제
// - [고르기] → 녹음을 터치해서 여러 개 고르고 한 번에 내보내기(맥·윈도우: 폴더 하나에, 아이패드: 공유 창)·삭제
// - 검색 탭은 글자를 찾는 동안만 (search.mjs 가 보이고 숨김)
import { S, on, toast } from './core.mjs';
import { el, mmss } from './lib/dom.mjs';
import { listRecs, showRec, recMenu, deleteRecs, recState, recStart } from './noterec.mjs';

const native = window.native || {};
const side = document.getElementById('sidebar');
const tabs = document.getElementById('side-tabs');
const panel = document.getElementById('side-recs');
let mode = 'pages', recs = [], pick = false, sel = new Set(), loadedFor = null, gen = 0;

/** 탭 바꾸기 — 'pages' | 'recs' | 'find' (검색은 search.mjs 가 find-mode 를 맡고, 여기선 탭 표시만) */
export function sideTab(m) {
  if (!side || !tabs) return;
  mode = m;
  side.classList.toggle('recs-mode', m === 'recs');
  if (panel) panel.hidden = m !== 'recs';
  for (const b of tabs.querySelectorAll('.stab')) { const onb = b.dataset.tab === m; b.classList.toggle('on', onb); b.setAttribute('aria-selected', String(onb)); }
  if (m === 'recs') load();
  window.dispatchEvent(new Event('lego-layout'));
}
window.__sideTab = sideTab;
export const sideTabNow = () => mode;

if (tabs) tabs.addEventListener('click', (e) => {
  const b = e.target.closest('.stab');
  if (!b) return;
  const m = b.dataset.tab;
  if (m === 'find') { if (window.__findTab) window.__findTab('find'); return; }
  if (side.classList.contains('find-mode') && window.__findTab) window.__findTab('pages');
  sideTab(m);
});

const paintCount = () => { const n = tabs && tabs.querySelector('.stab-rn'); if (n) n.textContent = recs.length ? String(recs.length) : ''; };
function showTabs() { if (tabs) tabs.hidden = !S.pdf; }

async function load(force) {
  if (!S.pdf || !S.path) { recs = []; paintCount(); draw(); return; }
  const g = ++gen, path = S.path;
  if (!force && loadedFor === path && mode !== 'recs') return;
  const l = native.noteRecList ? await listRecs(path) : [];
  if (g !== gen || path !== S.path) return;
  recs = l.slice().sort((a, b) => (b.at || 0) - (a.at || 0)); // 최근 녹음이 위
  loadedFor = path;
  for (const id of [...sel]) if (!recs.some((r) => r.id === id)) sel.delete(id);
  paintCount();
  draw();
}

const when = (t) => { if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
// 줄 아래 작은 글: 오늘이면 시각만, 아니면 날짜만 (옆 칸이 좁아 '0:30 · 11/21 2:22' 가 잘리던 것). 전체는 title 에
const whenShort = (t) => { if (!t) return ''; const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : `${d.getMonth() + 1}/${d.getDate()}`; };
function draw() {
  if (!panel || mode !== 'recs') return;
  const st = recState();
  const oldList = panel.querySelector('.sr-list'), keepTop = oldList ? oldList.scrollTop : 0; // 다시 그려도 보던 자리 그대로 (재생·멈춤마다 맨 위로 튀던 것)
  panel.replaceChildren();
  const head = el('div', 'sr-h');
  if (pick) {
    head.append(el('b', 'sr-n', `${sel.size}개 고름`));
    const all = el('button', 'sr-all', sel.size && sel.size === recs.length ? '해제' : '모두'); all.type = 'button';
    all.onclick = () => { sel = sel.size === recs.length ? new Set() : new Set(recs.map((r) => r.id)); draw(); };
    const done = el('button', 'sr-done', '완료'); done.type = 'button'; done.onclick = () => setPick(false);
    head.append(all, done);
  } else {
    const pk = el('button', 'sr-btn', '고르기'); pk.type = 'button'; pk.dataset.sr = 'pick'; pk.disabled = !recs.length;
    pk.onclick = () => setPick(true);
    const rec = el('button', 'sr-btn sr-rec'); rec.type = 'button'; rec.dataset.sr = 'rec';
    rec.innerHTML = '<svg><use href="#i-rec"/></svg><span>녹음</span>';
    rec.title = '새로 녹음하기 — 녹음하면서 쓴 필기가 소리와 이어져요';
    rec.disabled = st.on;
    rec.onclick = () => recStart();
    head.append(el('span', 'sr-sp'), pk, rec);
  }
  panel.append(head);
  if (pick) {
    const acts = el('div', 'sr-acts');
    const ex = el('button', 'sr-a', ''); ex.type = 'button'; ex.dataset.sr = 'export'; ex.innerHTML = '<svg><use href="#i-export"/></svg><span>내보내기</span>'; ex.disabled = !sel.size;
    ex.onclick = () => exportSel(ex);
    const del = el('button', 'sr-a sr-danger', ''); del.type = 'button'; del.dataset.sr = 'delete'; del.innerHTML = '<svg><use href="#i-trash"/></svg><span>삭제</span>'; del.disabled = !sel.size;
    del.onclick = () => deleteSel(del);
    acts.append(ex, del);
    panel.append(acts);
  }
  const list = el('div', 'sr-list');
  if (st.on) list.append(el('div', 'sr-live', '● 녹음 중 — 끝내면 여기에 생겨요'));
  if (!recs.length && !st.on) list.append(el('div', 'sr-empty', '이 문서에는 녹음이 없어요. [녹음]을 누르고 쓰면, 나중에 소리에 맞춰 필기를 다시 볼 수 있어요.'));
  for (const r of recs) {
    const row = el('div', 'sr-row' + (pick && sel.has(r.id) ? ' sel' : '') + (st.cur === r.id ? ' cur' : '') + (st.cur === r.id && st.playing ? ' playing' : ''));
    row.dataset.id = r.id; row.setAttribute('role', 'button'); row.tabIndex = 0;
    const ic = el('span', 'sr-ic');
    ic.innerHTML = pick ? '' : `<svg><use href="#i-${st.cur === r.id && st.playing ? 'pause' : 'play'}"/></svg>`;
    const tx = el('span', 'sr-tx');
    // 처음 붙는 이름('녹음 2 · 11/20 1:19')은 날짜를 아래 줄로 — 칸이 좁아 잘리던 것
    const nm = String(r.name || '녹음').replace(/^(녹음 \d+) · \d+\/\d+ \d+:\d\d$/, '$1');
    const sub = el('small', 'sr-sub', [r.dur ? mmss(r.dur) : '', whenShort(r.at)].filter(Boolean).join(' · ')); sub.title = when(r.at);
    const nb = el('b', 'sr-name', nm); nb.title = r.name || '';
    tx.append(nb, sub);
    row.append(ic, tx);
    if (!pick) { const m = el('button', 'sr-more'); m.type = 'button'; m.title = '이름 바꾸기 · 내보내기 · 삭제'; m.setAttribute('aria-label', `${r.name || '녹음'} 더 보기`); m.innerHTML = '<svg><use href="#i-more"/></svg>'; row.append(m); }
    list.append(row);
  }
  panel.append(list);
  if (keepTop) list.scrollTop = keepTop;
}
if (panel) {
  panel.addEventListener('click', (e) => {
    const row = e.target.closest('.sr-row');
    if (!row) return;
    const r = recs.find((x) => x.id === row.dataset.id);
    if (!r) return;
    if (e.target.closest('.sr-more')) { e.stopPropagation(); recMenu(r); return; }
    if (pick) { if (sel.has(r.id)) sel.delete(r.id); else sel.add(r.id); draw(); return; }
    if (recState().on) { toast('녹음 중에는 재생할 수 없어요'); return; }
    showRec(r);
  });
  panel.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('sr-row')) { e.preventDefault(); e.target.click(); } });
}
function setPick(v) { pick = !!v; if (!pick) sel = new Set(); side.classList.toggle('rec-pick', pick); draw(); }
async function exportSel(btn) {
  const ids = recs.filter((r) => sel.has(r.id)).map((r) => r.id);
  if (!ids.length) return;
  btn.disabled = true;
  try {
    let res;
    if (native.noteRecExportMany && ids.length > 1) res = await native.noteRecExportMany(S.path, ids, btn.getBoundingClientRect());
    else if (native.noteRecExport) { for (const id of ids) res = await native.noteRecExport(S.path, id, btn.getBoundingClientRect()); }
    if (res && res.ok && res.path) toast(ids.length > 1 ? `녹음 ${res.n || ids.length}개를 내보냈어요: ${String(res.path).split(/[\\/]/).pop()}` : '녹음을 내보냈어요: ' + String(res.path).split(/[\\/]/).pop());
    else if (res && res.error) toast('내보내지 못했어요: ' + res.error, true);
  } catch (err) { toast('내보내지 못했어요: ' + (err && err.message || err), true); }
  btn.disabled = false;
}
async function deleteSel(btn) {
  const ids = recs.filter((r) => sel.has(r.id)).map((r) => r.id);
  if (!ids.length) return;
  const ask = native.confirm;
  if (ask) {
    const r = await ask({ message: `녹음 ${ids.length}개를 삭제할까요?`, detail: '녹음만 지워지고 필기는 그대로 남아요. 지운 녹음은 되돌릴 수 없어요.', buttons: [`${ids.length}개 삭제`, '취소'] }).catch(() => 1);
    if (r !== 0) return;
  }
  btn.disabled = true;
  await deleteRecs(ids);
  sel = new Set();
  toast(`녹음 ${ids.length}개를 지웠어요`);
  await load(true);
}

// 녹음 시작·끝·재생·이름 바꾸기·삭제 → 목록·탭 숫자 다시
let nT = 0;
on('nrecs', (kind) => { if (kind === 'state') { draw(); return; } clearTimeout(nT); nT = setTimeout(() => load(true), 60); });
on('docloaded', () => {
  showTabs();
  if (S.path !== loadedFor) { pick = false; sel = new Set(); side && side.classList.remove('rec-pick'); loadedFor = null; }
  load(true);
});
on('docclosed', () => { showTabs(); if (mode !== 'pages') sideTab('pages'); });
document.addEventListener('keydown', (e) => { if (pick && mode === 'recs' && e.key === 'Escape' && !(e.target && e.target.closest && e.target.closest('input, textarea, [contenteditable]')) && !document.querySelector('dialog[open], .nrec-modal')) setPick(false); });
window.__recSide = { tab: sideTab, state: () => ({ mode, n: recs.length, pick, sel: [...sel] }), reload: () => load(true) };
