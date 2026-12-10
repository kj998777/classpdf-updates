// 인쇄 창 보조: ① 오른쪽 "전체 쪽" 목록(쪽 번호와 함께 보고 눌러서 범위 지정) ② 학습지 세트 인쇄 + 세트 편집
import { S, $, $$, toast } from './core.mjs';
import { previewUrl, ensurePreview } from './viewer.mjs';
import { PAPERS } from './lib/papers.mjs';
import { showPrintQueue } from './printqueue.mjs';

const native = window.native || {};
let ctx = null; // { P, rangePages, sync, preview }
let io = null, lastTap = -1, builtFor = null, view = 'preview';

/** [0,1,2,4,7,8] → "1-3, 5, 8-9" */
export function rangeText(pages) {
  const s = [...new Set(pages)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i] + 1}-${s[j] + 1}` : `${s[i] + 1}`);
    i = j;
  }
  return out.join(', ');
}

export function setupPrintPanel(c) {
  ctx = c;
  $('#pd-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (b) setView(b.dataset.v, true);
  });
  // 직접 범위를 적으러 가면 전체 쪽을 같이 보여 줌
  $('#pd-custom').addEventListener('focus', () => setView('pages'));
  $('#pd-range').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.dataset.v === 'custom') setView('pages'); else refreshMarks(); });
  $('#pd-custom').addEventListener('input', () => refreshMarks());
  $('#pd-pages').addEventListener('click', onPageClick);
  setupSets();
}

function setView(v, user) {
  view = v;
  if (user) try { localStorage.setItem('pdView', v); } catch {}
  $$('#pd-tabs button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  $('#pd-preview-wrap').hidden = v !== 'preview';
  $('#pd-pages').hidden = v !== 'pages';
  if (v === 'pages') { buildPages(); refreshMarks(); scrollToFirst(); }
  else ctx.preview();
}

/** 인쇄 창을 열 때마다 */
export function onPrintDialogOpen() {
  $('#pd-pages-n').textContent = S.sizes.length ? `(${S.sizes.length})` : '';
  if (builtFor !== S.docVersion + ':' + S.sizes.length) { $('#pd-pages').innerHTML = ''; builtFor = null; }
  let v = 'preview';
  try { v = localStorage.getItem('pdView') || 'preview'; } catch {}
  if (ctx.P.range === 'custom') v = 'pages';
  setView(v);
  refreshMarks();
  loadSets();
}

function buildPages() {
  const key = S.docVersion + ':' + S.sizes.length;
  if (builtFor === key) return;
  builtFor = key;
  const box = $('#pd-pages');
  box.innerHTML = '';
  if (io) io.disconnect();
  io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) drawCard(e.target); }, { root: box, rootMargin: '400px 0px' });
  S.sizes.forEach((s, i) => {
    const d = document.createElement('div');
    d.className = 'pp';
    d.dataset.i = i;
    const img = document.createElement('img');
    img.className = 'thumb-img';
    img.alt = ''; img.draggable = false; img.decoding = 'async';
    img.style.aspectRatio = `${s.w} / ${s.h}`;
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = i + 1;
    d.append(img, n);
    box.appendChild(d);
    io.observe(d);
  });
}

async function drawCard(d) {
  if (d._drawn || !S.pdf) return;
  d._drawn = true;
  const i = +d.dataset.i, v = S.docVersion;
  const url = previewUrl(i) || (await ensurePreview(i));
  if (v !== S.docVersion) return;
  if (!url) { d._drawn = false; return; }
  const img = $('img', d);
  if (img.getAttribute('src') !== url) img.src = url;
}

function currentSet() {
  const r = ctx.rangePages(ctx.P);
  return r == null ? S.sizes.map((_, i) => i) : r;
}

export function refreshMarks() {
  const box = $('#pd-pages');
  if (!box || !ctx) return;
  const sel = new Set(currentSet());
  for (const d of box.children) { const on = sel.has(+d.dataset.i); d.classList.toggle('on', on); d.classList.toggle('cur', on); }
  const n = sel.size;
  const sheets = Math.ceil(n / (ctx.P.nUp === 2 ? 2 : 1));
  const info = $('#pd-pick-info');
  if (info && ctx.P.range === 'all') { info.textContent = `전체 ${n}쪽 · 쪽을 누르면 그 쪽만 골라요 (Shift: 이어서)`; return; }
  if (info) info.textContent = n ? `${n}쪽 · ${sheets}장${ctx.P.range === 'custom' && n ? ` · ${n === S.sizes.length ? '전체' : `마지막 ${Math.max(...sel) + 1}쪽`}` : ''}` : '인쇄할 쪽이 없어요';
}

function scrollToFirst() {
  const box = $('#pd-pages');
  const r = currentSet();
  if (ctx.P.range === 'all' || !r.length) return;
  const d = box.children[r[0]];
  if (d) requestAnimationFrame(() => { box.scrollTop = Math.max(0, d.offsetTop - box.offsetTop - 12); });
}

function onPageClick(e) {
  const d = e.target.closest('.pp');
  if (!d) return;
  const i = +d.dataset.i;
  let sel = new Set(ctx.P.range === 'custom' ? currentSet() : ctx.P.range === 'all' ? [] : currentSet());
  if (e.shiftKey && lastTap >= 0) {
    const [a, b] = lastTap < i ? [lastTap, i] : [i, lastTap];
    for (let k = a; k <= b; k++) sel.add(k);
  } else if (sel.has(i)) sel.delete(i);
  else sel.add(i);
  lastTap = i;
  ctx.P.range = 'custom';
  ctx.P.custom = rangeText([...sel]);
  ctx.sync();
  refreshMarks();
  ctx.preview(true);
}

// ---------------- 학습지 세트 ----------------
let sets = [];
async function loadSets() {
  const box = $('#pd-set');
  if (!native.printSets || !S.path) { box.hidden = true; return; }
  try { sets = await native.printSets(); } catch { sets = []; }
  const sel = $('#pd-set-sel');
  let last = '';
  try { last = localStorage.getItem('pdSet') || ''; } catch {}
  sel.innerHTML = sets.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  if (sets.some((s) => s.id === last)) sel.value = last;
  await previewSet();
}

/** 세트의 부수가 모두 같으면 그 수 (아니면 null) */
export function uniformCopies(set) {
  if (!set || !set.items || !set.items.length) return null;
  const c = set.items.map((it) => it.copies || 1);
  return c.every((x) => x === c[0]) ? c[0] : null;
}
let lastPreview = null;
async function previewSet() {
  const box = $('#pd-set');
  const id = $('#pd-set-sel').value;
  let r;
  try { r = await native.printSetPreview(S.path, id); } catch (err) { r = { ok: false, error: String(err) }; }
  if (!r || !r.ok || !r.files || r.files.length < 2) { box.hidden = true; return; }
  box.hidden = false;
  lastPreview = r;
  const set = sets.find((x) => x.id === id);
  const uc = uniformCopies(set);
  $('#pd-set-cwrap').hidden = uc == null;
  if (uc != null) $('#pd-set-copies').value = uc;
  drawSetFiles();
}
function drawSetFiles() {
  const r = lastPreview, list = $('#pd-set-files');
  if (!r) return;
  const over = $('#pd-set-cwrap').hidden ? null : Math.max(1, +$('#pd-set-copies').value || 1);
  list.innerHTML = r.files.map((f) => `<div><b>${esc(f.role)}</b> · ${esc(PAPERS[f.paper] ? PAPERS[f.paper].label : f.paper)} ${over || f.copies}부 ${f.sides === 'two-sided' ? '양면' : '단면'}${f.nUp === 2 ? ' · 2쪽 모아' : ''}<div class="fn">${esc(f.name)}</div></div>`).join('')
    + (r.missing && r.missing.length ? `<div class="warn">이 폴더에 없음: ${esc(r.missing.join(', '))}</div>` : '');
}

/** 세트 인쇄 보내고 결과 알림 (인쇄 창·모음함 같이 씀) */
export async function runSet(target, id, copies) {
  if (window.__plan && !window.__plan.gate('printset')) return null;
  toast('학습지 세트를 프린터로 보내는 중…', false, 4000);
  const r = await native.printSetRun(target, id, copies ? { copies } : undefined);
  if (r && r.queued) { toast('세트 인쇄를 이어서 보내고 있어요', false, 4000); showPrintQueue(); return r; }
  if (!r || !r.ok) {
    const bad = r && r.results ? r.results.filter((x) => !x.ok).map((x) => `${x.role}: ${x.error}`).join(' / ') : (r && r.error) || '알 수 없는 오류';
    toast('세트 인쇄 실패 — ' + bad, true, 7000);
  } else {
    const nf = (r.folders || []).length;
    toast(`${r.set} 세트 인쇄를 보냈어요${nf > 1 ? ` (학습지 ${nf}개)` : ''}: ` + r.results.slice(0, 6).map((x) => `${x.role} ${x.paper} ${x.copies}부`).join(', ') + (r.results.length > 6 ? ' …' : '') + (r.missing && r.missing.length ? ` · 없음: ${r.missing.join(', ')}` : ''), false, 6000);
    if (native.collectMark) native.collectMark(r.results.filter((x) => x.ok && x.path).map((x) => x.path), { printed: true }).catch(() => {});
  }
  showPrintQueue();
  return r;
}

function setupSets() {
  $('#pd-set-sel').addEventListener('change', (e) => { try { localStorage.setItem('pdSet', e.target.value); } catch {} previewSet(); });
  $('#pd-set-copies').addEventListener('input', drawSetFiles);
  $('#pd-set-run').onclick = async () => {
    const id = $('#pd-set-sel').value;
    const copies = $('#pd-set-cwrap').hidden ? null : Math.max(1, Math.min(200, +$('#pd-set-copies').value || 1));
    $('#printDlg').close();
    await runSet(S.path, id, copies);
  };
  $('#pd-set-edit').onclick = () => openSetEditor($('#pd-set-sel').value);
  // 편집기
  const dlg = $('#setDlg');
  $('#sd-sel').addEventListener('change', (e) => { readEditor(); edId = e.target.value; fillEditor(); }); // 바꾸기 전 세트의 고친 줄(부수·용지)을 먼저 담음 — 다른 세트로 갔다 오면 사라지던 것
  $('#sd-new').onclick = () => {
    readEditor();
    const id = 's' + Date.now().toString(36);
    edSets.push({ id, name: '새 세트', items: [{ role: '문제지', paper: 'B4', copies: 1, sides: 'one-sided' }] });
    edId = id; fillEditor();
  };
  $('#sd-del').onclick = () => {
    if (edSets.length < 2) { toast('세트가 하나는 있어야 해요', true); return; }
    edSets = edSets.filter((s) => s.id !== edId); edId = edSets[0].id; fillEditor();
  };
  $('#sd-add').onclick = () => { readEditor(); cur().items.push({ role: '정답지', paper: 'A4', copies: 1, sides: 'one-sided' }); fillEditor(); };
  $('#sd-body').addEventListener('click', (e) => {
    const x = e.target.closest('.sd-x');
    if (!x) return;
    readEditor();
    cur().items.splice(+x.dataset.k, 1);
    fillEditor();
  });
  $('#sd-cancel').onclick = () => dlg.close();
  $('#sd-save').onclick = async () => {
    readEditor();
    const clean = edSets.map((s) => ({ ...s, name: s.name.trim() || '세트', items: s.items.filter((it) => it.role) }));
    const ok = await native.printSetsSave(clean);
    if (!ok) { toast('세트를 저장하지 못했어요', true); return; }
    dlg.close();
    try { localStorage.setItem('pdSet', edId); } catch {}
    toast('인쇄 세트를 저장했어요');
    loadSets();
  };
}

const ROLES = ['문제지', '정답지', '빠른정답', '해설지', '시험지'];
let edSets = [], edId = '';
const cur = () => edSets.find((s) => s.id === edId) || edSets[0];
async function openSetEditor(id) {
  edSets = JSON.parse(JSON.stringify(await native.printSets()));
  edId = edSets.some((s) => s.id === id) ? id : edSets[0].id;
  fillEditor();
  $('#setDlg').showModal();
}
function fillEditor() {
  $('#sd-sel').innerHTML = edSets.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  $('#sd-sel').value = edId;
  const s = cur();
  $('#sd-name').value = s.name;
  const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
  $('#sd-body').innerHTML = s.items.map((it, k) => `<tr data-k="${k}">
    <td><select class="sd-role field">${opt(ROLES.map((r) => [r, r]).concat(ROLES.includes(it.role) ? [] : [[it.role, it.role]]), it.role)}</select></td>
    <td><select class="sd-paper field">${opt(Object.entries(PAPERS).map(([k2, p]) => [k2, p.label]), it.paper)}</select></td>
    <td><input type="number" class="sd-copies field" min="1" max="99" value="${it.copies || 1}"></td>
    <td><select class="sd-sides field">${opt([['one-sided', '단면'], ['two-sided', '양면']], it.sides || 'one-sided')}</select></td>
    <td><input type="checkbox" class="sd-nup"${it.nUp === 2 ? ' checked' : ''}></td>
    <td><button type="button" class="sd-x btn icon sm" data-k="${k}" title="이 줄 삭제"><svg><use href="#i-close"/></svg></button></td></tr>`).join('');
}
function readEditor() {
  const s = cur();
  if (!s) return;
  s.name = $('#sd-name').value;
  s.items = $$('#sd-body tr').map((tr) => {
    const it = { role: $('.sd-role', tr).value, paper: $('.sd-paper', tr).value, copies: Math.max(1, Math.min(99, +$('.sd-copies', tr).value || 1)), sides: $('.sd-sides', tr).value };
    if ($('.sd-nup', tr).checked) it.nUp = 2;
    return it;
  });
}
$('#sd-name') && $('#sd-name').addEventListener('input', (e) => {
  const s = cur(); if (!s) return; s.name = e.target.value;
  const o = $(`#sd-sel option[value="${CSS.escape(s.id)}"]`); if (o) o.textContent = s.name;
});

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
