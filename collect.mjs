// PDF 모음함: 연결한 폴더에 들어온 PDF 목록 → 여러 개 골라 한 번에 인쇄 / 하나의 PDF로 저장
import { $, $$, toast, busy, PDFLib } from './core.mjs';
import * as C from './lib/compose.mjs';
import { PAPERS } from './lib/papers.mjs';
import { runSet, uniformCopies } from './printpanel.mjs';
import { P, savePrint, fillPrinterSelect, currentPrinter, printSummary, sendToPrinter, toPrintable } from './printing.mjs';
import { el, ls } from './lib/dom.mjs';

const native = window.native;
const box = $('#collect');
let DATA = { folders: [], items: [] };
let filter = 'all';
let sort = 'recent';
let folderSel = null; // 폴더 하나만 보기 (null = 모든 폴더)
let view = 'list'; // list | lib(굿노트처럼 폴더로)
let libRel = ''; // 폴더 보기에서 지금 들어가 있는 하위 폴더 (연결 폴더 기준, '/' 로 구분)
const picked = new Set(); // 고른 순서 유지
let hooks = {};

{ const v = ls.get('collect-ui', {}) || {}; filter = v.filter || filter; sort = v.sort || sort; folderSel = v.folder || null; view = v.view || view; libRel = v.rel || ''; }
const saveUi = () => { try { localStorage.setItem('collect-ui', JSON.stringify({ filter, sort, folder: folderSel, view, rel: libRel })); } catch {} };

export const isCollectOpen = () => !box.hidden;
// ---------- 자동 저장·백업 (수업 판서 PDF · 필기 백업) ----------
async function mfRender(st) {
  if (!native.mfStatus) return;
  try { st = st || (await native.mfStatus()); } catch { return; }
  $('#cl-mf').hidden = false;
  $('#ink-backup-st').textContent = st.inkBackup ? '켜짐' : '꺼짐';
  $('#class-ink').checked = st.classInk !== false;
  $('#ink-backup-where').textContent = st.inkBackup && st.inkBackupWhere ? '→ ' + st.inkBackupWhere : '';
  // 접혀 있을 때 보이는 한 줄 요약
  $('#mf-sum').textContent = [st.classInk === false ? '수업 판서 저장 꺼짐' : '수업 판서 저장', st.inkBackup ? '필기 백업' : ''].filter(Boolean).join(' · ');
}

// ---------- 고른 파일을 학습지 세트로 ----------
let clSets = [];
async function loadClSets() {
  if (!native.printSets) { $('#cl-set').hidden = true; return; }
  try { clSets = await native.printSets(); } catch { clSets = []; }
  let last = '';
  try { last = localStorage.getItem('pdSet') || ''; } catch {}
  const sel = $('#cl-set-sel');
  sel.innerHTML = clSets.map((s) => `<option value="${s.id.replace(/"/g, '&quot;')}">${s.name.replace(/</g, '&lt;')}</option>`).join('');
  if (clSets.some((s) => s.id === last)) sel.value = last;
  syncSetCopies();
}
function syncSetCopies() {
  const uc = uniformCopies(clSets.find((s) => s.id === $('#cl-set-sel').value));
  $('#cl-set-cwrap').hidden = uc == null;
  if (uc != null) $('#cl-set-copies').value = uc;
  const cur = clSets.find((s) => s.id === $('#cl-set-sel').value);
  $('#cl-ssum').textContent = cur ? cur.name + (uc != null ? ` · ${uc}부씩` : '') : clSets.length ? '' : '세트 없음';
}
async function printPickedSet() {
  const items = pickedInOrder();
  if (!items.length) return;
  const id = $('#cl-set-sel').value;
  const set = clSets.find((s) => s.id === id) || clSets[0];
  const copies = $('#cl-set-cwrap').hidden ? null : Math.max(1, Math.min(200, +$('#cl-set-copies').value || 1));
  const pv = await native.printSetPreview(items.map((i) => i.path), id);
  const groups = (pv && pv.groups || []).filter((g) => g.files.length);
  if (!groups.length) { toast(`고른 파일의 폴더에서 세트(${set ? set.name : ''}) 파일을 못 찾았어요 — 파일 이름에 문제지·정답지 같은 말이 있어야 해요`, true, 6000); return; }
  const lines = groups.slice(0, 8).map((g) => `■ ${g.folder}\n` + g.files.map((f) => `   ${f.role} ${PAPERS[f.paper] ? PAPERS[f.paper].label : f.paper} ${copies || f.copies}부 ${f.sides === 'two-sided' ? '양면' : '단면'}${f.nUp === 2 ? ' 2쪽모아' : ''}`).join('\n') + (g.missing.length ? `\n   (없음: ${g.missing.join(', ')})` : '')).join('\n');
  const r = await native.confirm({
    message: `학습지 ${groups.length}개를 "${set ? set.name : ''}" 세트로 인쇄할까요?`,
    detail: lines + (groups.length > 8 ? `\n… 외 ${groups.length - 8}개` : ''),
    buttons: ['인쇄', '취소'],
  });
  if (r !== 0) return;
  const out = await runSet(groups.map((g) => g.files[0].path), id, copies);
  if (out && (out.ok || out.queued)) { picked.clear(); render(); }
}

export function openCollect() {
  if (window.__plan && !window.__plan.gate('collect')) return;
  box.hidden = false;
  applyLayout();
  mfRender();
  Promise.resolve(fillPrinterSelect($('#cl-printer'))).then(printSum, () => {});
  printSum();
  loadClSets();
  native.collectRescan().then(setData).catch(() => {});
}
export function closeCollect() { box.hidden = true; }

function setData(d) {
  DATA = d || { folders: [], items: [] };
  const paths = new Set(DATA.items.map((i) => i.path));
  for (const p of [...picked]) if (!paths.has(p)) picked.delete(p);
  render();
}

const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB');
function fmtTime(ms) {
  const d = new Date(ms), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString((window.__loc || 'ko-KR'), { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return '오늘 ' + time;
  if (d.toDateString() === y.toDateString()) return '어제 ' + time;
  return d.toLocaleDateString((window.__loc || 'ko-KR'), { month: 'numeric', day: 'numeric' }) + ' ' + time;
}

/** 고른 폴더의 항목 (폴더를 안 골랐으면 전부) */
function folderItems() {
  if (!folderSel || !DATA.folders.some((f) => f.path === folderSel)) return DATA.items;
  return DATA.items.filter((i) => i.folder === folderSel);
}

function visibleItems() {
  let L = folderItems().slice();
  if (filter === 'new') L = L.filter((i) => i.isNew);
  if (filter === 'unprinted') L = L.filter((i) => !i.printedAt);
  if (sort === 'name') L.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  else if (sort === 'oldest') L.sort((a, b) => a.addedAt - b.addedAt);
  else L.sort((a, b) => b.addedAt - a.addedAt);
  return L;
}

/** 인쇄 순서 = 목록에 보이는 순서 중 고른 것 */
function pickedInOrder() {
  const order = visibleItems().filter((i) => picked.has(i.path));
  // 필터 때문에 안 보이는 고른 항목도 뒤에 붙임
  const shown = new Set(order.map((i) => i.path));
  for (const it of DATA.items) if (picked.has(it.path) && !shown.has(it.path)) order.push(it);
  return order;
}

function render() {
  const newCount = DATA.items.filter((i) => i.isNew).length;
  const badge = $('#collect-badge');
  badge.hidden = !newCount;
  badge.textContent = newCount > 99 ? '99+' : String(newCount);

  // 폴더
  const fb = $('#cl-folders');
  fb.innerHTML = '';
  if (folderSel && !DATA.folders.some((f) => f.path === folderSel)) { folderSel = null; saveUi(); }
  const multi = DATA.folders.length >= 2;
  // 폴더가 2개 이상이면 눌러서 그 폴더 것만 보기
  if (multi) {
    const all = el('span', 'chip pick' + (folderSel ? '' : ' on'), `모든 폴더 ${DATA.items.length}`);
    all.title = '모든 폴더의 PDF 보기';
    all.onclick = () => { folderSel = null; libRel = ''; saveUi(); render(); };
    fb.appendChild(all);
  }
  for (const f of DATA.folders) {
    const c = el('span', 'chip' + (f.ok ? '' : ' bad') + (multi ? ' pick' : '') + (folderSel === f.path ? ' on' : ''));
    c.title = (f.ok ? f.path : `${f.path} (찾을 수 없음)`) + (multi ? '\n누르면 이 폴더의 PDF만 보기 (한 번 더 누르면 전체)' : '');
    c.innerHTML = '<svg><use href="#i-open"/></svg>';
    { const x = el('span', 'nm', f.name); x.dataset.noi18n = ''; c.appendChild(x); }
    if (multi) {
      c.appendChild(el('span', 'cnt', String(DATA.items.filter((i) => i.folder === f.path).length)));
      c.onclick = (e) => { if (e.target.closest('button')) return; folderSel = folderSel === f.path ? null : f.path; libRel = ''; saveUi(); render(); };
    }
    const x = el('button', 'btn icon xs');
    x.innerHTML = '<svg><use href="#i-close"/></svg>';
    x.title = '이 폴더 연결 끊기';
    x.onclick = async () => {
      const r = await native.confirm({ message: `'${f.name}' 폴더 연결을 끊을까요?`, detail: '폴더 안의 파일은 그대로 있고, 모음함 목록에서만 빠져요.', buttons: ['연결 끊기', '취소'] });
      if (r === 0) native.collectRemoveFolder(f.path);
    };
    c.appendChild(x);
    fb.appendChild(c);
  }
  if (DATA.folders.length) {
    const add = el('span', 'chip add'); add.innerHTML = '<svg aria-hidden="true"><use href="#i-plus"/></svg>폴더 연결';
    add.onclick = connect;
    fb.appendChild(add);
  }
  const has = DATA.folders.length > 0;
  $('#cl-empty').hidden = has;
  for (const id of ['#cl-bar', '#cl-listhead', '#cl-list', '#cl-split', '#cl-foot']) $(id).hidden = !has;
  const lib = has && view === 'lib';
  box.classList.toggle('lib', lib);
  box.classList.toggle('nopick', lib && picked.size === 0);
  $('#cl-lib').hidden = !lib;
  $$('#cl-view button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  if (!has) return;
  $('#cl-listhead').classList.toggle('libmode', lib); // 폴더 보기: 정렬만 남김
  if (lib) $('#cl-list').hidden = true;

  // 필터 숫자
  const FI = folderItems();
  const counts = { all: FI.length, new: FI.filter((i) => i.isNew).length, unprinted: FI.filter((i) => !i.printedAt).length };
  $$('#cl-filter button').forEach((b) => {
    b.classList.toggle('on', b.dataset.v === filter);
    b.querySelector('span').textContent = counts[b.dataset.v];
  });
  $('#cl-sort').value = sort;

  // 목록
  const list = $('#cl-list');
  list.innerHTML = '';
  const L = visibleItems();
  const order = pickedInOrder().map((i) => i.path);
  if (!L.length) {
    const where = folderSel ? `'${(DATA.folders.find((f) => f.path === folderSel) || {}).name}' 폴더에 ` : '';
    list.appendChild(el('li', 'cl-none', filter === 'new' ? `${where}새로 들어온 PDF가 없어요.` : filter === 'unprinted' ? `${where}인쇄 안 한 PDF가 없어요.` : folderSel ? `${where}PDF가 아직 없어요.` : '연결한 폴더에 PDF가 아직 없어요. 폴더에 PDF를 넣으면 여기에 바로 나타나요.'));
  }
  for (const it of L) {
    const li = el('li', 'row' + (picked.has(it.path) ? ' sel' : ''));
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = picked.has(it.path);
    cb.setAttribute('aria-label', it.name + ' 고르기');
    cb.onchange = () => { if (cb.checked) picked.add(it.path); else picked.delete(it.path); render(); };
    li.appendChild(cb);
    const main = el('div', 'it-main');
    main.title = '눌러서 열기';
    const nm = el('div', 'it-name');
    { const x = el('span', 't', it.name.replace(/\.pdf$/i, '')); x.dataset.noi18n = ''; nm.appendChild(x); }
    if (it.isNew) nm.appendChild(el('span', 'tag danger new', '새'));
    if (it.printedAt) nm.appendChild(el('span', 'tag ok done', '인쇄함'));
    main.appendChild(nm);
    const folderName = (DATA.folders.find((f) => f.path === it.folder) || {}).name || '';
    main.appendChild(el('div', 'it-meta', [it.rel ? `${folderName}/${it.rel}` : folderName, fmtTime(it.addedAt), fmtSize(it.size)].filter(Boolean).join(' · ')));
    main.onclick = () => { closeCollect(); hooks.openPath && hooks.openPath(it.path); };
    li.appendChild(main);
    const act = el('div', 'it-act');
    const k = order.indexOf(it.path);
    act.appendChild(el('span', 'it-order', k >= 0 ? String(k + 1) : ''));
    const rv = el('button', 'btn icon xs');
    rv.title = 'Finder에서 보기';
    rv.innerHTML = '<svg><use href="#i-reveal"/></svg>';
    rv.onclick = () => native.reveal(it.path);
    act.appendChild(rv);
    li.appendChild(act);
    list.appendChild(li);
  }

  if (lib) renderLib();

  // 선택
  const n = picked.size;
  const allSel = L.length > 0 && L.every((i) => picked.has(i.path));
  $('#cl-all').checked = allSel;
  $('#cl-all').indeterminate = !allSel && L.some((i) => picked.has(i.path));
  const hiddenPicked = n - L.filter((i) => picked.has(i.path)).length;
  $('#cl-selcount').textContent = n ? `${n}개 고름${hiddenPicked ? ` (안 보이는 ${hiddenPicked}개 포함)` : ''}` : '모두 선택';
  $('#cl-select-new').hidden = !newCount;
  $('#cl-print').disabled = $('#cl-save').disabled = $('#cl-markprinted').disabled = !n;
  $('#cl-print span').textContent = n ? `${n}개 한 번에 인쇄` : '골라서 한 번에 인쇄';
  $('#cl-set-run').disabled = !n;
  syncOpts();
}

// ---------- 굿노트처럼 폴더로 보기 ----------
const FOLDER_SVG = '<svg viewBox="0 0 132 104"><path d="M6 14a8 8 0 0 1 8-8h34l10 10h60a8 8 0 0 1 8 8v8H6z" fill="#3f7fe0"/><rect x="2" y="24" width="128" height="78" rx="9" fill="#7fb0f5"/><rect x="2" y="24" width="128" height="10" rx="5" fill="#9cc3f8" opacity=".55"/></svg>';
const SEP = /[\\/]/;
const relParts = (rel) => (rel ? rel.split(SEP).filter(Boolean) : []);
let thumbObs = null;
const thumbUrls = new Map(); // path|mtime → blob url
// pdf.js 로 직접 그리는 미리보기는 한 번에 2개까지 (폴더를 빨리 넘기면 큰 PDF 수십 개를 한꺼번에 열어 메모리가 터지던 것)
let thumbRun = 0;
const thumbWait = [];
async function thumbSlot(fn) {
  if (thumbRun >= 2) await new Promise((r) => thumbWait.push(r));
  thumbRun++;
  try { return await fn(); } finally { thumbRun--; const n = thumbWait.shift(); if (n) n(); }
}

function libBase() {
  if (folderSel && DATA.folders.some((f) => f.path === folderSel)) return folderSel;
  if (DATA.folders.length === 1) return DATA.folders[0].path;
  return null; // 연결 폴더 여러 개 → 맨 위에서 폴더들을 보여 줌
}
function filtered(items) {
  if (filter === 'new') return items.filter((i) => i.isNew);
  if (filter === 'unprinted') return items.filter((i) => !i.printedAt);
  return items;
}
function sortDocs(L) {
  if (sort === 'name') return L.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  if (sort === 'oldest') return L.sort((a, b) => a.mtimeMs - b.mtimeMs);
  return L.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
const fmtDate = (ms) => new Date(ms).toLocaleDateString((window.__loc || 'ko-KR'), { year: 'numeric', month: 'numeric', day: 'numeric' });

function libGo(folder, rel) {
  if (folder !== undefined) folderSel = folder;
  libRel = rel || '';
  saveUi();
  render();
  $('#cl-lib').scrollTop = 0;
}

function folderTile(name, count, latest, onOpen) {
  const d = el('div', 'lib-item');
  const f = el('div', 'lib-folder');
  f.innerHTML = FOLDER_SVG;
  d.appendChild(f);
  d.appendChild(el('div', 'lib-name', name));
  d.appendChild(el('div', 'lib-meta', `PDF ${count}개${latest ? ' · ' + fmtDate(latest) : ''}`));
  d.onclick = onOpen;
  return d;
}

function docTile(it) {
  const d = el('div', 'lib-item' + (picked.has(it.path) ? ' sel' : ''));
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = picked.has(it.path);
  cb.title = '골라서 한 번에 인쇄';
  cb.onclick = (e) => { e.stopPropagation(); if (cb.checked) picked.add(it.path); else picked.delete(it.path); render(); };
  d.appendChild(cb);
  if (it.isNew) d.appendChild(el('span', 'tag danger new', '새'));
  else if (it.printedAt) d.appendChild(el('span', 'tag ok done', '인쇄함'));
  const cover = el('div', 'lib-cover');
  const key = it.path + '|' + it.mtimeMs;
  if (thumbUrls.has(key)) { const img = new Image(); img.className = 'thumb-img'; img.src = thumbUrls.get(key); cover.appendChild(img); }
  else { cover.appendChild(el('div', 'ph', 'PDF')); cover.dataset.path = it.path; cover.dataset.key = key; thumbObs.observe(cover); }
  d.appendChild(cover);
  d.appendChild(el('div', 'lib-name', it.name.replace(/\.pdf$/i, '')));
  d.appendChild(el('div', 'lib-meta', `${fmtDate(it.mtimeMs)} · ${fmtSize(it.size)}`));
  d.title = it.name + '\n눌러서 열기';
  d.onclick = () => { closeCollect(); hooks.openPath && hooks.openPath(it.path); };
  return d;
}

async function loadThumb(cover) {
  const p = cover.dataset.path, key = cover.dataset.key;
  let url = null;
  try {
    const buf = native.pdfThumb ? await native.pdfThumb(p) : null;
    if (buf) url = URL.createObjectURL(new Blob([buf], { type: 'image/png' }));
  } catch {}
  if (!url) {
    // 맥이 아니거나 미리보기 실패 → 직접 첫 쪽 그리기 (너무 큰 파일은 생략)
    try {
      const it = DATA.items.find((i) => i.path === p);
      if (it && it.size < 60 * 1048576) {
        url = await thumbSlot(async () => {
          if (!cover.isConnected) return null; // 기다리는 사이 다른 폴더로 감
          const { loadPdf, renderPage } = await import('./core.mjs');
          let doc = null;
          try {
            doc = await loadPdf(await native.readFile(p));
            const page = await doc.getPage(1);
            const sc = 240 / page.getViewport({ scale: 1 }).width;
            const c = document.createElement('canvas');
            const vp = page.getViewport({ scale: sc });
            c.width = Math.round(vp.width); c.height = Math.round(vp.height);
            await renderPage(page, c, sc).promise;
            const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
            c.width = c.height = 0;
            return blob ? URL.createObjectURL(blob) : null;
          } finally { if (doc) try { doc.loadingTask.destroy(); } catch {} } // 실패해도 문서는 닫음
        });
      }
    } catch {}
  }
  if (!url) return;
  // 같은 파일의 옛(고치기 전) 미리보기는 풀어 줌
  for (const [k, u] of thumbUrls) if (k !== key && k.startsWith(p + '|')) { URL.revokeObjectURL(u); thumbUrls.delete(k); }
  thumbUrls.set(key, url);
  if (!cover.isConnected) return;
  cover.innerHTML = '';
  const img = new Image();
  img.className = 'thumb-img';
  img.src = url;
  cover.appendChild(img);
}

function renderLib() {
  const grid = $('#lib-grid');
  const crumbs = $('#lib-crumbs');
  grid.innerHTML = '';
  crumbs.innerHTML = '';
  if (thumbObs) thumbObs.disconnect();
  thumbObs = new IntersectionObserver((ents) => {
    for (const en of ents) if (en.isIntersecting) { thumbObs.unobserve(en.target); loadThumb(en.target); }
  }, { root: $('#cl-lib'), rootMargin: '300px 0px' });

  const base = libBase();
  const multi = DATA.folders.length >= 2;
  // 맨 위: 연결 폴더들
  if (!base) {
    crumbs.appendChild(el('span', '', '모든 폴더'));
    for (const f of DATA.folders) {
      const L = filtered(DATA.items.filter((i) => i.folder === f.path));
      const latest = L.reduce((m, i) => Math.max(m, i.mtimeMs), 0);
      grid.appendChild(folderTile(f.name, L.length, latest, () => libGo(f.path, '')));
    }
    return;
  }
  const fobj = DATA.folders.find((f) => f.path === base);
  const parts = relParts(libRel);
  // 경로 표시 (눌러서 위로)
  if (parts.length || multi) {
    const back = el('span', 'back');
    back.innerHTML = '<svg><use href="#i-prev"/></svg>';
    back.title = '위 폴더로';
    back.onclick = () => (parts.length ? libGo(base, parts.slice(0, -1).join('/')) : libGo(null, ''));
    crumbs.appendChild(back);
  }
  if (multi) { const a = el('a', '', '모든 폴더'); a.onclick = () => libGo(null, ''); const sp = el('span', 'sep'); sp.innerHTML = '<svg><use href="#i-next"/></svg>'; crumbs.append(a, sp); }
  const chain = [fobj ? fobj.name : base, ...parts];
  chain.forEach((nm, k) => {
    if (k === chain.length - 1) { crumbs.appendChild(el('span', '', nm)); return; }
    const a = el('a', '', nm);
    a.onclick = () => libGo(base, parts.slice(0, k).join('/'));
    const sp = el('span', 'sep'); sp.innerHTML = '<svg><use href="#i-next"/></svg>'; crumbs.append(a, sp);
  });

  const here = filtered(DATA.items.filter((i) => i.folder === base));
  const sub = new Map(); // 하위 폴더 이름 → {count, latest}
  const docs = [];
  for (const it of here) {
    const rp = relParts(it.rel);
    if (rp.length < parts.length || parts.some((p, k) => rp[k] !== p)) continue;
    if (rp.length === parts.length) { docs.push(it); continue; }
    const nm = rp[parts.length];
    const s = sub.get(nm) || { count: 0, latest: 0 };
    s.count++; s.latest = Math.max(s.latest, it.mtimeMs);
    sub.set(nm, s);
  }
  const names = [...sub.keys()].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  for (const nm of names) {
    const s = sub.get(nm);
    grid.appendChild(folderTile(nm, s.count, s.latest, () => libGo(base, [...parts, nm].join('/'))));
  }
  for (const it of sortDocs(docs)) grid.appendChild(docTile(it));
  if (!names.length && !docs.length) grid.appendChild(el('div', 'lib-empty', filter === 'all' ? '이 폴더에 PDF가 없어요.' : '조건에 맞는 PDF가 없어요.'));
}

function printSum() {
  const pr = $('#cl-printer');
  const prName = pr.selectedOptions && pr.selectedOptions[0] ? pr.selectedOptions[0].textContent.replace(/\s*\(.*\)\s*$/, '') : '';
  $('#cl-psum').textContent = [P.paper, String(P.nUp) === '2' ? '2쪽 모아' : '', (P.sides || 'one-sided') === 'one-sided' ? '단면' : '양면', `${P.copies || 1}매`, P.includeInk ? '필기 함께' : '', P.whiteoutCovers ? '테이프 가린 곳 흰색' : '', prName].filter(Boolean).join(' · ');
}
function syncOpts() {
  printSum();
  $$('#cl-paper button').forEach((b) => b.classList.toggle('on', P.paper === b.dataset.v));
  $$('#cl-nup button').forEach((b) => b.classList.toggle('on', String(P.nUp) === b.dataset.v));
  $$('#cl-sides button').forEach((b) => b.classList.toggle('on', (P.sides || 'one-sided') === b.dataset.v));
  $('#cl-copies').value = P.copies || 1;
  $('#cl-ink').checked = !!P.includeInk;
  $('#cl-white').checked = !!P.whiteoutCovers;
  $('#cl-newsheet').checked = P.newSheetPerFile !== false;
  $('#cl-newsheet').closest('label').style.opacity = P.sides && P.sides !== 'one-sided' ? '' : '.45';
}

async function connect() {
  const r = await native.collectAddFolder();
  if (r && r.added && r.added.length) toast(`폴더를 연결했어요. 앞으로 여기에 들어오는 PDF가 자동으로 모여요.`, false, 4000);
}

// ---------- 묶어서 만들기 ----------
/** o 생략하면 저장된 인쇄 설정(P) — 커넥터는 자기 값을 넘김 (P 를 바꾸지 않게) */
async function buildCombined(items, o = P) {
  const opts = {
    paper: o.paper, nUp: o.nUp, marginMm: o.marginMm, orientation: o.orientation, fit: o.fit,
    includeInk: !!o.includeInk, whiteoutCovers: !!o.whiteoutCovers,
  };
  const duplex = o.sides && o.sides !== 'one-sided';
  const parts = [];
  let firstMm = null;
  let total = 0;
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    $('#busy-msg').textContent = `준비 중… ${k + 1}/${items.length} · ${it.name}`;
    let bytes;
    try { bytes = await native.readFile(it.path); } catch { throw new Error(`'${it.name}' 파일을 읽을 수 없어요 (옮겼거나 지웠나요?)`); }
    bytes = await toPrintable(bytes, (i, n) => { $('#busy-msg').textContent = `보안 PDF 변환 중… ${it.name} ${i}/${n}`; });
    if (o.cleanScan !== false && !o.noClean) { // 스캔 쪽 배경 하얗게 (인쇄 창에서 고른 대로 · 글자 학습지는 그대로)
      const { cleanScanPages } = await import('./lib/scanclean.mjs');
      bytes = (await cleanScanPages(PDFLib, bytes, { onProgress: (i, n) => { if (n > 1) $('#busy-msg').textContent = `스캔 쪽 배경 정리 중… ${it.name} ${i}/${n}`; } })).bytes;
    }
    const saved = await native.annLoad(it.path);
    const res = await C.composeSheets(PDFLib, bytes, (saved && saved.pages) || [], opts);
    let out = res.bytes;
    let sheets = res.sheets;
    // 양면일 때 다음 파일이 이 파일의 뒷면에 붙지 않게 빈 면 추가
    if (duplex && o.newSheetPerFile !== false && sheets % 2 === 1 && k < items.length - 1) {
      out = await C.insertBlank(PDFLib, out, sheets - 1, 'blank');
      sheets += 1;
    }
    if (!firstMm) firstMm = res.sheetMm;
    total += sheets;
    parts.push(out);
  }
  $('#busy-msg').textContent = '하나로 묶는 중…';
  const merged = parts.length === 1 ? { bytes: parts[0] } : await C.appendPdfs(PDFLib, parts[0], parts.slice(1));
  return { bytes: merged.bytes, sheetMm: firstMm, sheets: total };
}

async function printPicked() {
  const items = pickedInOrder();
  if (!items.length) return;
  const printer = await currentPrinter();
  const r = await native.confirm({
    message: `PDF ${items.length}개를 ${PAPERS[P.paper].label} 용지로 한 번에 인쇄할까요?`,
    detail: `${printSummary(printer)}\n${P.nUp === 2 ? '한 장에 2쪽' : '한 장에 1쪽'} · ${P.includeInk ? '필기 포함' : '필기 빼고'}${P.whiteoutCovers ? ' · 테이프 가린 곳 흰색' : ''}\n\n인쇄 순서:\n${items.slice(0, 12).map((i, k) => `${k + 1}. ${i.name}`).join('\n')}${items.length > 12 ? `\n… 외 ${items.length - 12}개` : ''}`,
    buttons: ['인쇄', '취소'],
  });
  if (r !== 0) return;
  await busy('묶음 인쇄 준비 중…', async () => {
    try {
      const res = await buildCombined(items);
      $('#busy-msg').textContent = `프린터로 보내는 중… (${res.sheets}장)`;
      const out = await sendToPrinter({ bytes: res.bytes, sheetMm: res.sheetMm, paper: P.paper, title: `잉크오버 묶음 ${items.length}개` });
      if (out && out.ok) {
        await native.collectMark(items.map((i) => i.path), { printed: true });
        picked.clear();
        render();
      }
    } catch (err) { console.error(err); toast('묶음 인쇄 실패: ' + err.message, true, 6000); }
  });
}

async function savePicked() {
  const items = pickedInOrder();
  if (!items.length) return;
  const d = new Date();
  const name = `묶음_${items.length}개_${PAPERS[P.paper].label.replace(/\s.*/, '')}_${d.getMonth() + 1}월${d.getDate()}일.pdf`;
  const target = await native.savePdfDialog(name);
  if (!target) return;
  await busy('묶는 중…', async () => {
    try {
      const res = await buildCombined(items, { ...P, noClean: true }); // 저장본은 원래 스캔 그대로
      await native.writeFile(target, res.bytes);
      toast(`PDF ${items.length}개를 ${res.sheets}장짜리 하나의 PDF로 저장했어요`, false, 4000);
    } catch (err) { toast('저장 실패: ' + err.message, true, 6000); }
  });
}

// ---------- 창 배치: 접는 칸 · 너비 · 목록/인쇄 칸 높이 (모두 기억) ----------
const LAY_KEY = 'collect-layout';
let LAY = { open: {}, w: 0, foot: 0 };
LAY = { ...LAY, ...ls.get(LAY_KEY, {}) };
const saveLay = () => { try { localStorage.setItem(LAY_KEY, JSON.stringify(LAY)); } catch {} };
const clampW = (w) => Math.round(Math.max(340, Math.min(Math.max(360, innerWidth - 120), w)));
function applyLayout() {
  box.style.setProperty('--cl-w', LAY.w ? clampW(LAY.w) + 'px' : '460px');
  const foot = $('#cl-foot');
  if (LAY.foot) {
    const max = Math.max(80, box.clientHeight - 230);
    foot.style.height = Math.round(Math.max(60, Math.min(max, LAY.foot))) + 'px';
  } else foot.style.height = '';
  for (const sec of $$('#collect .cl-sec')) {
    const open = !!LAY.open[sec.dataset.sec];
    sec.classList.toggle('open', open);
    const t = sec.querySelector('.cl-sec-t');
    if (t) t.setAttribute('aria-expanded', open);
  }
}
function setupLayout() {
  for (const sec of $$('#collect .cl-sec')) {
    sec.querySelector('.cl-sec-t').addEventListener('click', () => {
      LAY.open[sec.dataset.sec] = !LAY.open[sec.dataset.sec];
      saveLay();
      applyLayout();
    });
  }
  // 끄는 손잡이 공통: 누른 채 움직이면 fn(dx, dy), 떼면 저장
  const dragger = (h, onMove) => {
    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      h.classList.add('drag');
      const x0 = e.clientX, y0 = e.clientY;
      const start = onMove(null);
      const mv = (ev) => onMove(start, ev.clientX - x0, ev.clientY - y0);
      const up = () => { h.classList.remove('drag'); h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); saveLay(); };
      h.addEventListener('pointermove', mv);
      h.addEventListener('pointerup', up);
      h.addEventListener('pointercancel', up);
    });
  };
  const rz = $('#cl-resize');
  dragger(rz, (w0, dx) => {
    if (w0 == null) return box.getBoundingClientRect().width;
    LAY.w = clampW(w0 - dx); // 왼쪽 가장자리를 왼쪽으로 끌면 넓어짐
    applyLayout();
  });
  rz.addEventListener('dblclick', () => { LAY.w = 0; saveLay(); applyLayout(); });
  const sp = $('#cl-split');
  dragger(sp, (h0, _dx, dy) => {
    if (h0 == null) return $('#cl-foot').getBoundingClientRect().height;
    LAY.foot = Math.round(h0 - dy); // 위로 끌면 인쇄 칸이 커지고 목록이 작아짐
    applyLayout();
  });
  sp.addEventListener('dblclick', () => { LAY.foot = 0; saveLay(); applyLayout(); });
  addEventListener('resize', () => { if (!box.hidden) applyLayout(); });
  applyLayout();
}

export function setupCollect(h) {
  hooks = h || {};
  setupLayout();
  // 용지 버튼
  const pb = $('#cl-paper');
  for (const k of ['A4', 'B4', 'A3', 'B5', '8절']) {
    const b = el('button', '', PAPERS[k].label);
    b.type = 'button';
    b.dataset.v = k;
    pb.appendChild(b);
  }
  const seg = (id, key, conv = (v) => v) => $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    P[key] = conv(b.dataset.v);
    savePrint();
    syncOpts();
  });
  seg('#cl-paper', 'paper');
  seg('#cl-nup', 'nUp', (v) => +v);
  seg('#cl-sides', 'sides');
  $('#cl-copies').addEventListener('input', (e) => { P.copies = Math.max(1, Math.min(999, +e.target.value || 1)); savePrint(); printSum(); });
  $('#cl-printer').addEventListener('change', (e) => { P.printer = e.target.value; savePrint(); printSum(); });
  $('#cl-ink').addEventListener('change', (e) => { P.includeInk = e.target.checked; savePrint(); printSum(); });
  $('#cl-white').addEventListener('change', (e) => { P.whiteoutCovers = e.target.checked; savePrint(); printSum(); });
  $('#cl-newsheet').addEventListener('change', (e) => { P.newSheetPerFile = e.target.checked; savePrint(); });
  $('#cl-filter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    filter = b.dataset.v;
    saveUi();
    render();
  });
  $('#cl-sort').addEventListener('change', (e) => { sort = e.target.value; saveUi(); render(); });
  $('#cl-view').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    view = b.dataset.v;
    saveUi();
    render();
  });
  $('#cl-all').addEventListener('change', (e) => {
    const L = visibleItems();
    if (e.target.checked) L.forEach((i) => picked.add(i.path)); else L.forEach((i) => picked.delete(i.path));
    render();
  });
  $('#cl-select-new').addEventListener('click', () => {
    picked.clear();
    folderItems().filter((i) => i.isNew).forEach((i) => picked.add(i.path));
    render();
  });
  $('#cl-close').onclick = closeCollect;
  $('#cl-connect-big').onclick = connect;
  $('#cl-print').onclick = printPicked;
  $('#cl-set-run').onclick = printPickedSet;
  $('#cl-set-sel').addEventListener('change', (e) => { try { localStorage.setItem('pdSet', e.target.value); } catch {} syncSetCopies(); });
  $('#cl-save').onclick = savePicked;
  $('#cl-markprinted').onclick = async () => {
    const items = pickedInOrder();
    const allPrinted = items.every((i) => i.printedAt);
    await native.collectMark(items.map((i) => i.path), { printed: !allPrinted });
    picked.clear();
    render();
  };
  native.onCollectUpdate(setData);
  if (native.mfStatus) {
    $('#class-ink').addEventListener('change', async (e) => { const st = await native.mfSet({ classInk: e.target.checked }); mfRender(st); toast(e.target.checked ? '수업 모드를 끝내면 필기한 화면을 "수업 판서" 폴더에 PDF로 저장해요' : '수업 판서 PDF 자동 저장을 껐어요 (문서의 필기는 그대로 남아요)'); });
    // 필기 백업 켜고 끄기는 설정 창 한 곳에서 (설정을 닫으면 여기 표시도 새로)
    $('#ink-backup-set').addEventListener('click', async () => {
      if (!window.__settings) return;
      await window.__settings.open('inkBackup');
      const dlg = $('#settingsDlg');
      if (dlg) dlg.addEventListener('close', () => mfRender(), { once: true });
    });
  }
  native.onCollectOpen(openCollect);
  native.collectGet().then(setData).catch(() => {});
}

// 점검용
window.__collect = { setData, pickedInOrder, buildCombined, picked, get DATA() { return DATA; }, get layout() { return LAY; }, applyLayout };
