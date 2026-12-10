// 새 노트 만들기 (맥·윈도우·아이패드 공용 창)
// 이름 · 표지(없음/단색·띠·사선·물방울·테두리 + 색) · 종이(무지·줄·모눈·점·코넬·오답노트·단어장·오선지·기타 탭 · 내 PDF 양식)
// · 크기(A4·B5·레터·아이패드, 세로/가로) · 간격 · 선 색 · 종이 색 · 처음 쪽 수 → PDF 를 만들어 바로 엶
// 저장: 맥·윈도우 = 문서/수업 PDF/노트/ (모음함에 연결) · 아이패드 = 보관함 지금 폴더
// 내 양식: 맥·윈도우 = 문서/수업 PDF/양식/ · 아이패드 = Documents/.classpdf/templates/
import { PDFLib, toast, loadPdf } from './core.mjs';
import { KINDS, SIZES, GAPS, LINE_COLORS, COVER_COLORS, COVER_STYLES, pageSize, specSize, drawPaperCanvas, drawCoverCanvas, buildNote } from './lib/paper.mjs';
import { el, ls } from './lib/dom.mjs';

// 내 종이 프리셋 (localStorage 'paperPresets'): [{ id, name, kind, size, orient, cw, ch, gap, color, bg, opt }]
const PKEY = 'paperPresets';
export const getPresets = () => { const a = ls.get(PKEY, []); return Array.isArray(a) ? a : []; };
const setPresets = (a) => { try { localStorage.setItem(PKEY, JSON.stringify(a)); } catch {} };
const PFIELDS = ['kind', 'size', 'orient', 'cw', 'ch', 'gap', 'color', 'bg', 'opt'];
const pick = (o) => { const r = {}; for (const k of PFIELDS) if (o[k] !== undefined) r[k] = JSON.parse(JSON.stringify(o[k])); return r; };

const ic = (tag, cls, name) => { const e = el(tag, cls); e.innerHTML = `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`; return e; }; // 아이콘 한 벌 (index.html symbol)
const LAST = 'newNoteLast';
const DEF = { name: '', kind: 'lined', size: 'a4', orient: 'p', gap: 'normal', color: 'gray', bg: 'white', pages: 1, cover: null };
const getLast = () => ({ ...DEF, ...ls.get(LAST, {}), name: '' });
const ios = () => !!window.__iosCore;

// ---------- 플랫폼: 저장·양식 ----------
const sepOf = () => (window.native && window.native.platform === 'win32' ? '\\' : '/');
async function tplDir() {
  if (ios()) { const C = window.__iosCore; const d = C.docs() + '/.classpdf/templates'; await C.P.mkdir({ path: d }).catch(() => {}); return d; }
  const r = await window.native.notesRoot('양식'); return r;
}
export async function listTemplates() {
  try {
    const d = await tplDir();
    if (ios()) { const r = await window.__iosCore.P.list({ path: d }); return (r.items || []).filter((x) => /\.pdf$/i.test(x.name)).map((x) => ({ name: x.name.replace(/\.pdf$/i, ''), path: d + '/' + x.name })); }
    return ((await window.native.listPdfs(d)) || []).map((p) => ({ name: p.split(/[\\/]/).pop().replace(/\.pdf$/i, ''), path: p }));
  } catch { return []; }
}
const readBytes = (p) => (ios() ? window.__iosCore.readBytes(p) : window.native.readFile(p));
const writeBytes = (p, b) => (ios() ? window.__iosCore.writeBytes(p, b) : window.native.writeFile(p, b));
async function freeName(dir, base) {
  const exists = async (p) => (ios() ? (await window.__iosCore.P.stat({ path: p }).catch(() => ({}))).exists : await window.native.exists(p));
  const s = sepOf();
  let p = `${dir}${s}${base}.pdf`, n = 2;
  while (await exists(p)) p = `${dir}${s}${base} ${n++}.pdf`;
  return p;
}
const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim(); // 점으로 시작하면 숨은 파일이 돼 보관함에 안 보임

/** 숫자 묻기 (창 안에서 — prompt() 는 맥 앱에서 안 됨) */
function askNumber(msg, def, max) {
  return new Promise((resolve) => {
    const host = dlg || document.body;
    const bg = el('div', 'nn-ask');
    const box = el('div', 'nn-askb');
    const i = el('input'); i.type = 'number'; i.min = '1'; i.max = String(max); i.value = String(def);
    const ok = el('button', 'nn-make', '확인'); ok.type = 'button';
    const no = el('button', 'nn-cancel', '취소'); no.type = 'button';
    const done = (v) => { bg.remove(); resolve(v); };
    ok.onclick = () => done(Math.max(1, Math.min(max, parseInt(i.value, 10) || def)));
    no.onclick = () => done(null);
    i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') no.click(); };
    const r = el('div', 'nn-foot'); r.append(no, ok);
    box.append(el('b', '', msg), i, r); bg.appendChild(box); host.appendChild(bg);
    if (!ios()) setTimeout(() => i.focus(), 20); // 아이패드: 코드로 focus 하면 키보드 없이 잡혀 버려서, 직접 누르게 둠
  });
}
/** 내 PDF 한 쪽을 양식으로 */
async function addTemplate() {
  let src = null;
  if (ios()) { const r = await window.__iosCore.P.pickPdfs().catch(() => null); src = r && r.paths && r.paths[0]; }
  else { const r = await window.native.openPdfDialog({ multi: false, title: '양식으로 쓸 PDF 고르기' }); src = Array.isArray(r) ? r[0] : r; }
  if (!src) return null;
  const bytes = await readBytes(src);
  const doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  const n = doc.getPageCount();
  let pg = 1;
  if (n > 1) {
    const v = await askNumber(`몇 쪽을 양식으로 쓸까요? (1~${n})`, 1, n);
    if (v == null) return null;
    pg = v;
  }
  const out = await PDFLib.PDFDocument.create();
  const [p] = await out.copyPages(doc, [pg - 1]);
  out.addPage(p);
  const base = safe(src.split(/[\\/]/).pop().replace(/\.pdf$/i, '').replace(/^[0-9A-F]{8}-/i, '')) + (n > 1 ? ` ${pg}쪽` : '');
  const to = await freeName(await tplDir(), base || '내 양식');
  await writeBytes(to, await out.save());
  if (ios()) window.__iosCore.P.remove({ path: src }).catch(() => {}); // 고르기로 받은 임시 사본
  toast(`'${base}' 양식을 저장했어요`);
  return to.split(/[\\/]/).pop().replace(/\.pdf$/i, '');
}

// ---------- 그림 만들기 (표지·글자) ----------
async function canvasPng(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
async function labelPng(text, size, rgb) {
  const k = 4; // 확대해도 또렷하게
  const font = `600 ${size * k}px system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  const m = document.createElement('canvas').getContext('2d'); m.font = font;
  const w = Math.ceil(m.measureText(text).width + 2), h = Math.ceil(size * k * 1.3);
  const bytes = await canvasPng(w, h, (ctx) => { ctx.font = font; ctx.textBaseline = 'top'; ctx.fillStyle = `rgb(${rgb.map((v) => Math.round(v * 255)).join(',')})`; ctx.fillText(text, 1, size * k * 0.1); });
  return { bytes, w: w / k, h: h / k };
}

/** 새 노트 PDF 바이트 */
export async function makeNoteBytes(o, tplBytes) {
  const spec = { kind: o.kind, size: o.size, orient: o.orient, gap: o.gap, color: o.color, bg: o.bg, pages: o.pages, title: o.name, ...(o.opt ? { opt: o.opt } : {}), ...(o.size === 'custom' ? { cw: o.cw, ch: o.ch } : {}), ...(o.preset ? { preset: o.preset } : {}), ...(o.tpl ? { tpl: o.tpl, tplPage: 0 } : {}), ...(o.cover ? { cover: { ...o.cover, title: o.name } } : {}) };
  let W, H;
  if (o.tpl && tplBytes) { const d = await PDFLib.PDFDocument.load(tplBytes, { ignoreEncryption: true }); ({ width: W, height: H } = d.getPage(0).getSize()); }
  else ({ W, H } = specSize(o));
  const coverPng = o.cover ? await canvasPng(Math.round(W * 2.5), Math.round(H * 2.5), (ctx) => drawCoverCanvas(ctx, { ...o.cover, title: o.name || '새 노트', sub: new Date().toLocaleDateString((window.__loc || 'ko-KR')) }, W, H, 2.5)) : null;
  return buildNote(PDFLib, spec, { tplBytes, coverPng, labelPng });
}

// ---------- 창 ----------
let dlg = null, openSeq = 0;
function close() { if (dlg) { dlg.close(); dlg.remove(); dlg = null; } }

/** opts: { folder(아이패드 보관함 상대 경로) } */
export async function openNewNote(opts = {}) {
  close();
  const seq = ++openSeq;
  const o = getLast();
  let tpls = await listTemplates();
  if (seq !== openSeq) return; // 양식 목록을 읽는 사이 또 열림(두 번 터치·⌘N 연타) → 나중 것만. 아니면 창이 둘 뜨고 앞 창은 ×·취소로 안 닫힘
  if (o.tpl && !tpls.some((t) => t.name === o.tpl)) o.tpl = null;
  dlg = el('dialog', 'nn-dlg');
  const head = el('div', 'nn-h');
  head.append(el('b', '', '새 노트'));
  const x = ic('button', 'nn-x', 'close'); x.type = 'button'; x.title = '닫기'; x.setAttribute('aria-label', '닫기'); x.onclick = close;
  head.appendChild(x);
  const body = el('div', 'nn-body');
  const left = el('div', 'nn-prev');
  const pv = el('canvas', 'nn-pc'); const pv2 = el('canvas', 'nn-pc nn-pc2');
  left.append(pv, pv2, el('small', 'nn-pcap', ''));
  const right = el('div', 'nn-opts');
  body.append(left, right);
  const foot = el('div', 'nn-foot');
  const make = el('button', 'nn-make', '만들기'); make.type = 'button';
  const cancel = el('button', 'nn-cancel', '취소'); cancel.type = 'button'; cancel.onclick = close;
  foot.append(cancel, make);
  dlg.append(head, body, foot);
  document.body.appendChild(dlg);
  dlg.showModal();
  { const me = dlg; me.addEventListener('close', () => { me.remove(); if (dlg === me) dlg = null; }); } // Esc 로 닫아도 정리

  const save = () => { try { const { name, ...rest } = o; localStorage.setItem(LAST, JSON.stringify(rest)); } catch {} };
  const seg = (items, cur, pick, key) => {
    const s = el('div', 'nn-seg'); if (key) s.dataset.key = key;
    for (const [v, l] of items) { const b = el('button', String(v) === String(cur) ? 'on' : '', l); b.type = 'button'; b.dataset.v = String(v); b.onclick = () => { pick(v); save(); render(); }; s.appendChild(b); }
    return s;
  };
  const row = (label, ctl) => { const r = el('div', 'nn-row'); r.append(el('span', 'nn-lbl', label), ctl); return r; };
  const tplCache = new Map();
  const tplBytes = async () => { if (!o.tpl) return null; const t = tpls.find((q) => q.name === o.tpl); if (!t) return null; if (!tplCache.has(t.path)) tplCache.set(t.path, await readBytes(t.path)); return tplCache.get(t.path); };

  let ed = null; // 내 종이 고치는 중이면 그 값
  const cur = () => ed || o;
  async function drawPreview() {
    const P = cur();
    const { W, H } = specSize(P);
    const maxW = 200, maxH = 260, k = Math.min(maxW / W, maxH / H);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const paint = (c, fn) => { c.width = Math.round(W * k * dpr); c.height = Math.round(H * k * dpr); c.style.width = Math.round(W * k) + 'px'; c.style.height = Math.round(H * k) + 'px'; const ctx = c.getContext('2d'); fn(ctx, k * dpr); };
    if (o.cover) { pv.hidden = false; paint(pv, (ctx, kk) => drawCoverCanvas(ctx, { ...o.cover, title: o.name || '새 노트', sub: new Date().toLocaleDateString((window.__loc || 'ko-KR')) }, W, H, kk)); } else pv.hidden = true;
    if (!ed && o.tpl) {
      const b = await tplBytes();
      if (b) {
        const g = (drawPreview.gen = (drawPreview.gen || 0) + 1); let d = null;
        try { d = await loadPdf(b.slice()); if (g !== drawPreview.gen) return; const p = await d.getPage(1); const vp = p.getViewport({ scale: 1 }); const kk = Math.min(maxW / vp.width, maxH / vp.height) * dpr; pv2.width = Math.round(vp.width * kk); pv2.height = Math.round(vp.height * kk); pv2.style.width = Math.round(pv2.width / dpr) + 'px'; pv2.style.height = Math.round(pv2.height / dpr) + 'px'; if (g !== drawPreview.gen) return; await p.render({ canvasContext: pv2.getContext('2d'), viewport: p.getViewport({ scale: kk }) }).promise; } catch {} finally { try { d && (d.loadingTask ? d.loadingTask.destroy() : d.destroy && d.destroy()); } catch {} } // 미리보기 문서는 꼭 닫음 (여러 번 고르면 메모리 쌓임)
      }
    } else paint(pv2, (ctx, kk) => drawPaperCanvas(ctx, P, W, H, kk));
    const pname = o.preset && (getPresets().find((q) => q.id === o.preset) || {}).name;
    left.querySelector('.nn-pcap').textContent = ed ? `내 종이 '${ed.name || '이름 없음'}' · ${Math.round(W / 2.8346)}×${Math.round(H / 2.8346)}mm` : (o.cover ? '표지 + ' : '') + `${o.pages}쪽 · ` + (o.tpl ? `내 양식 '${o.tpl}'` : pname ? `내 종이 '${pname}'` : (KINDS.find(([v]) => v === o.kind) || [0, ''])[1]);
  }

  function openEditor(pr) {
    const base = pr ? JSON.parse(JSON.stringify(pr)) : { id: null, name: '', ...pick(o), opt: { ...(o.opt || {}) } };
    if (!base.opt) base.opt = {};
    if (base.size !== 'custom') { const { W, H } = specSize(base); base.cw = Math.round(W / 2.83465); base.ch = Math.round(H / 2.83465); }
    ed = base;
    render();
  }
  function renderEditor() {
    make.hidden = true;
    const E = ed, O = E.opt;
    const upd = () => drawPreview();
    const again = () => { right.replaceChildren(); renderEditor(); };
    const numIn = (val, min, max, step, onSet, key, unit, slider = true) => {
      const w = el('span', 'nn-num'); w.dataset.key = key;
      const n = el('input'); n.type = 'number'; n.min = String(min); n.max = String(max); n.step = String(step); n.value = String(val);
      let r = null;
      if (slider) { r = el('input'); r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(step); r.value = String(val === '' ? min : val); w.appendChild(r); }
      const set = (v) => { if (v === '' || v == null) { onSet(undefined); upd(); return; } v = Math.max(min, Math.min(max, +v || 0)); n.value = String(v); if (r) r.value = String(v); onSet(v); upd(); };
      if (r) r.oninput = () => set(r.value);
      n.onchange = () => set(n.value); n.onkeydown = (e) => e.stopPropagation();
      w.append(n, el('small', '', unit || ''));
      return w;
    };
    const colorIn = (val, onSet, key, quick) => {
      const w = el('span', 'nn-colors'); w.dataset.key = key;
      const i = el('input'); i.type = 'color'; i.value = val; i.oninput = () => { onSet(i.value); upd(); };
      for (const q of quick || []) { const b = el('button', 'nn-sw'); b.type = 'button'; b.style.background = q; b.title = q; b.dataset.c = q; b.onclick = () => { i.value = q; onSet(q); upd(); }; w.appendChild(b); }
      w.appendChild(i);
      return w;
    };
    const segE = (items, curV, pickV, key) => { const sg = el('div', 'nn-seg'); sg.dataset.key = key; for (const [v, l] of items) { const b = el('button', String(v) === String(curV) ? 'on' : '', l); b.type = 'button'; b.dataset.v = String(v); b.onclick = () => { pickV(v); again(); }; sg.appendChild(b); } return sg; };
    right.appendChild(el('b', 'nn-edh', E.id ? '내 종이 고치기' : '내 종이 만들기'));
    const nm = el('input', 'nn-name'); nm.type = 'text'; nm.placeholder = '종이 이름 (예: 해부학 필기용)'; nm.value = E.name || ''; nm.maxLength = 30; nm.dataset.key = 'pname';
    nm.oninput = () => { E.name = nm.value; upd(); }; nm.onkeydown = (e) => e.stopPropagation();
    right.appendChild(row('이름', nm));
    right.appendChild(row('바탕', segE(KINDS, E.kind, (v) => { E.kind = v; }, 'pkind')));
    const sizeSel = el('select', 'nn-sel'); sizeSel.dataset.key = 'psize';
    for (const [v, l] of [...SIZES.map(([a, b]) => [a, b]), ['custom', '직접 (mm)']]) { const op = el('option', '', l); op.value = v; sizeSel.appendChild(op); }
    sizeSel.value = E.size || 'a4';
    sizeSel.onchange = () => { E.size = sizeSel.value; if (E.size !== 'custom') { const { W, H } = specSize(E); E.cw = Math.round(W / 2.83465); E.ch = Math.round(H / 2.83465); } again(); upd(); };
    const sr = el('div', 'nn-inl'); sr.append(sizeSel, segE([['p', '세로'], ['l', '가로']], E.orient || 'p', (v) => { E.orient = v; }, 'porient'));
    if (E.size === 'custom') {
      const wI = el('input', 'nn-mm'); wI.type = 'number'; wI.min = '50'; wI.max = '1000'; wI.value = String(E.cw || 210); wI.dataset.key = 'pcw';
      const hI = el('input', 'nn-mm'); hI.type = 'number'; hI.min = '50'; hI.max = '2000'; hI.value = String(E.ch || 297); hI.dataset.key = 'pch';
      const setWH = () => { E.cw = Math.max(50, Math.min(1000, +wI.value || 210)); E.ch = Math.max(50, Math.min(2000, +hI.value || 297)); upd(); };
      wI.onchange = setWH; hI.onchange = setWH; wI.onkeydown = hI.onkeydown = (e) => e.stopPropagation();
      sr.append(wI, el('span', '', '×'), hI, el('small', '', 'mm'));
    }
    right.appendChild(row('크기', sr));
    if (E.kind !== 'blank') {
      const defGap = { lined: 8, grid: 5, dot: 5, cornell: 7.5, wrong: 7.5, vocab: 8, staff: 2, tab: 2.6 }[E.kind] || 8;
      right.appendChild(row(E.kind === 'staff' || E.kind === 'tab' ? '줄 사이' : '간격', numIn(O.gap || defGap, 1, 25, 0.5, (v) => { O.gap = v; }, 'pgap', 'mm')));
      right.appendChild(row('선 굵기', numIn(O.lw || 1, 0.3, 4, 0.1, (v) => { O.lw = v; }, 'plw', '배')));
      right.appendChild(row('선 색', colorIn(O.color || '#c7ccd6', (v) => { O.color = v; }, 'pcolor', ['#c7ccd6', '#9bbaea', '#e2e4e8', '#9fd1b8', '#e8a0a0', '#555a63'])));
    }
    right.appendChild(row('종이 색', colorIn(O.bg || '#ffffff', (v) => { O.bg = v; }, 'pbg', ['#ffffff', '#fcf7ec', '#f1f3f5', '#fff8d6', '#26282e', '#1f3a2e'])));
    const mg = el('div', 'nn-inl nn-margins');
    mg.append(el('small', '', '위'), numIn(O.top ?? '', 0, 80, 1, (v) => { O.top = v; }, 'ptop', '', false), el('small', '', '아래'), numIn(O.bottom ?? '', 0, 80, 1, (v) => { O.bottom = v; }, 'pbottom', '', false), el('small', '', '옆'), numIn(O.side ?? '', 0, 60, 1, (v) => { O.side = v; }, 'pside', 'mm (비우면 기본)', false));
    right.appendChild(row('여백', mg));
    if (E.kind === 'lined') right.appendChild(row('왼쪽 세로선', segE([[true, '있음'], [false, '없음']], O.mline !== false, (v) => { O.mline = v; }, 'pmline')));
    if (E.kind === 'lined' && O.mline !== false) right.appendChild(row('세로선 자리', numIn(O.mlineAt || 24, 5, 80, 1, (v) => { O.mlineAt = v; }, 'pmlineAt', 'mm')));
    right.appendChild(row('머리 칸', segE([[0, '없음'], [15, '좁게'], [25, '보통'], [40, '넓게']], O.header || 0, (v) => { O.header = v; }, 'pheader')));
    right.appendChild(row('단 나누기', segE([[1, '한 단'], [2, '2단'], [3, '3단'], [4, '4단']], O.cols || 1, (v) => { O.cols = v; }, 'pcols')));
    if (E.kind === 'dot') right.appendChild(row('점 크기', numIn(O.dot || 1, 0.4, 4, 0.1, (v) => { O.dot = v; }, 'pdot', '배')));
    if (['cornell', 'wrong', 'vocab', 'tab'].includes(E.kind) || O.header) right.appendChild(row('칸 이름', segE([[true, '보이기'], [false, '빼기']], O.labels !== false, (v) => { O.labels = v; }, 'plabels')));
    const btns = el('div', 'nn-foot nn-edf');
    const cancelE = el('button', 'nn-cancel', '돌아가기'); cancelE.type = 'button'; cancelE.onclick = () => { ed = null; render(); };
    const saveE = el('button', 'nn-make nn-psave', E.id ? '저장' : '내 종이로 저장'); saveE.type = 'button';
    saveE.onclick = () => {
      const a = getPresets();
      const name = (E.name || '').trim() || `내 종이 ${a.length + 1}`;
      const rec = { id: E.id || 'p' + Date.now().toString(36), name, ...pick(E) };
      const i = a.findIndex((q) => q.id === rec.id);
      if (i >= 0) a[i] = rec; else a.push(rec);
      setPresets(a);
      Object.assign(o, pick(rec)); o.preset = rec.id; o.tpl = null;
      ed = null; save(); render();
      toast(`'${name}' 종이를 저장했어요 — 종이 목록에서 골라 써요`);
    };
    btns.append(cancelE, saveE);
    right.appendChild(btns);
    drawPreview();
  }
  function render() {
    right.replaceChildren();
    if (ed) return renderEditor();
    make.hidden = false;
    const name = el('input', 'nn-name'); name.type = 'text'; name.placeholder = '노트 이름 (예: 해부학 상지 필기)'; name.value = o.name; name.maxLength = 60;
    name.oninput = () => { o.name = name.value; drawPreview(); };
    name.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') make.click(); };
    right.appendChild(row('이름', name));
    // 표지
    const cv = el('div', 'nn-cover');
    cv.appendChild(seg([['none', '없음'], ...COVER_STYLES], o.cover ? o.cover.style : 'none', (v) => { o.cover = v === 'none' ? null : { style: v, color: (o.cover && o.cover.color) || COVER_COLORS[0] }; }, 'cover'));
    if (o.cover) {
      const sw = el('div', 'nn-sws');
      for (const c of COVER_COLORS) { const b = el('button', 'nn-sw' + (o.cover.color === c ? ' on' : '')); b.type = 'button'; b.style.background = c; b.title = c; b.dataset.c = c; b.onclick = () => { o.cover.color = c; save(); render(); }; sw.appendChild(b); }
      cv.appendChild(sw);
    }
    right.appendChild(row('표지', cv));
    // 종이 양식 (작은 그림)
    const grid = el('div', 'nn-kinds');
    for (const [v, l] of KINDS) {
      const b = el('button', 'nn-kind' + (!o.tpl && !o.preset && o.kind === v ? ' on' : '')); b.type = 'button'; b.dataset.kind = v;
      const c = el('canvas'); const W = 60, H = 84; c.width = W * 2; c.height = H * 2; c.style.width = W + 'px'; c.style.height = H + 'px';
      const ps = pageSize('a4', v === 'tab' ? 'l' : 'p');
      drawPaperCanvas(c.getContext('2d'), { ...o, kind: v, bg: o.bg }, ps.W, ps.H, Math.min((W * 2) / ps.W, (H * 2) / ps.H));
      b.append(c, el('span', '', l));
      b.onclick = () => { o.kind = v; o.tpl = null; o.preset = null; delete o.opt; if (o.size === 'custom') o.size = 'a4'; if (v === 'tab' && o.orient === 'p') o.orient = 'l'; save(); render(); };
      grid.appendChild(b);
    }
    for (const t of tpls) {
      const b = el('button', 'nn-kind nn-tpl' + (o.tpl === t.name ? ' on' : '')); b.type = 'button'; b.dataset.tpl = t.name;
      b.append(ic('i', 'nn-tic', 'file'), el('span', '', t.name));
      b.onclick = () => { o.tpl = t.name; o.preset = null; delete o.opt; save(); render(); };
      grid.appendChild(b);
    }
    // 내 종이 프리셋
    for (const pr of getPresets()) {
      const b = el('div', 'nn-kind nn-preset' + (o.preset === pr.id && !o.tpl ? ' on' : '')); b.dataset.preset = pr.id; b.tabIndex = 0;
      const c = el('canvas'); const PW = 60, PH = 84; c.width = PW * 2; c.height = PH * 2; c.style.width = PW + 'px'; c.style.height = PH + 'px';
      const ps = specSize(pr);
      drawPaperCanvas(c.getContext('2d'), pr, ps.W, ps.H, Math.min((PW * 2) / ps.W, (PH * 2) / ps.H));
      const tools = el('span', 'nn-ptools');
      const eb = ic('button', '', 'edit'); eb.type = 'button'; eb.title = '고치기'; eb.dataset.pact = 'edit';
      const cb = ic('button', '', 'copy'); cb.type = 'button'; cb.title = '복제'; cb.dataset.pact = 'copy';
      const xb = ic('button', '', 'trash'); xb.type = 'button'; xb.title = '삭제'; xb.dataset.pact = 'del';
      eb.onclick = (e) => { e.stopPropagation(); openEditor(pr); };
      cb.onclick = (e) => { e.stopPropagation(); const a = getPresets(); a.push({ ...JSON.parse(JSON.stringify(pr)), id: 'p' + Date.now().toString(36), name: pr.name + ' 사본' }); setPresets(a); render(); };
      xb.onclick = (e) => { e.stopPropagation(); setPresets(getPresets().filter((q) => q.id !== pr.id)); if (o.preset === pr.id) { o.preset = null; delete o.opt; } save(); render(); };
      tools.append(eb, cb, xb);
      b.append(c, el('span', '', pr.name), tools);
      b.onclick = () => { Object.assign(o, pick(pr)); o.preset = pr.id; o.tpl = null; save(); render(); };
      grid.appendChild(b);
    }
    const mk = el('button', 'nn-kind nn-add nn-mkp'); mk.type = 'button'; mk.append(ic('i', 'nn-tic', 'edit'), el('span', '', '내 종이 만들기'));
    mk.title = '간격·선 굵기·색·여백·머리 칸·단 나누기·크기를 직접 정해서 저장';
    mk.onclick = () => openEditor(null);
    grid.appendChild(mk);
    const add = el('button', 'nn-kind nn-add'); add.type = 'button'; add.append(ic('i', 'nn-tic', 'plus'), el('span', '', '내 PDF 양식'));
    add.title = '가지고 있는 PDF 한 쪽을 양식으로 저장해서 새 쪽마다 깔아요';
    add.onclick = async () => { const n = await addTemplate().catch((e) => { toast('양식을 못 만들었어요: ' + (e && e.message || e), true); return null; }); if (n) { tpls = await listTemplates(); o.tpl = n; save(); render(); } };
    grid.appendChild(add);
    right.appendChild(row('종이', grid));
    if (o.preset && !o.tpl) {
      const pr = getPresets().find((q) => q.id === o.preset);
      if (pr) { const eb = ic('button', 'nn-cancel', 'edit'); eb.append(`'${pr.name}' 고치기`); eb.type = 'button'; eb.dataset.key = 'editPreset'; eb.onclick = () => openEditor(pr); right.appendChild(row('내 종이', eb)); }
    } else if (!o.tpl) {
      const sz = el('select', 'nn-sel'); sz.dataset.key = 'size';
      for (const [v, l] of SIZES) { const op = el('option', '', l); op.value = v; sz.appendChild(op); }
      sz.value = o.size; sz.onchange = () => { o.size = sz.value; save(); drawPreview(); };
      const sr = el('div', 'nn-inl'); sr.append(sz, seg([['p', '세로'], ['l', '가로']], o.orient, (v) => { o.orient = v; }, 'orient'));
      right.appendChild(row('크기', sr));
      if (o.kind !== 'blank') right.appendChild(row('간격', seg(Object.entries(GAPS), o.gap, (v) => { o.gap = v; }, 'gap')));
      const lc = el('div', 'nn-sws');
      for (const [k, rgb] of Object.entries(LINE_COLORS)) { const b = el('button', 'nn-sw' + (o.color === k ? ' on' : '')); b.type = 'button'; b.style.background = `rgb(${rgb.map((q) => Math.round(q * 255)).join(',')})`; b.dataset.c = k; b.title = { gray: '회색', blue: '파랑', light: '연하게', green: '초록' }[k]; b.onclick = () => { o.color = k; save(); render(); }; lc.appendChild(b); }
      if (o.kind !== 'blank') right.appendChild(row('선 색', lc));
      right.appendChild(row('종이 색', seg([['white', '흰색'], ['cream', '미색'], ['dark', '검정 (칠판)']], o.bg, (v) => { o.bg = v; }, 'bg')));
    }
    right.appendChild(row('처음 쪽 수', seg([[1, '1쪽'], [3, '3쪽'], [5, '5쪽'], [10, '10쪽']], o.pages, (v) => { o.pages = v; }, 'pages')));
    right.appendChild(el('small', 'nn-tip', '쓰다가 모자라면 막대의 [쪽 추가]로 같은 종이를 더 붙여요.'));
    drawPreview();
  }
  render();
  if (!ios()) setTimeout(() => { const n = right.querySelector('.nn-name'); if (n) n.focus(); }, 30);

  make.onclick = async () => {
    make.disabled = true; make.textContent = '만드는 중…';
    try {
      const bytes = await makeNoteBytes(o, await tplBytes());
      const base = safe(o.name) || (window.__i18n && window.__i18n.isEn ? `New note ${new Date().toISOString().slice(0, 10)}` : `새 노트 ${new Date().toLocaleDateString('ko-KR').replace(/\s/g, '')}`);
      let path;
      if (ios()) {
        const C = window.__iosCore;
        const dir = opts.folder ? C.abs(opts.folder) : C.docs();
        path = await freeName(dir, base);
        await C.writeBytes(path, bytes);
        close();
        if (window.__iosLib) { window.__iosLib.close(); window.__iosLib.refresh(); }
        C.openPath(path);
      } else {
        const dir = await window.native.notesRoot('노트');
        path = await freeName(dir, base);
        await window.native.writeFile(path, bytes);
        try { await window.native.collectAddPath(dir); } catch {}
        close();
        if (window.__app && window.__app.openPath) await window.__app.openPath(path);
      }
      toast(`'${base}' 노트를 만들었어요`);
      return path;
    } catch (e) {
      console.error(e); toast('노트를 못 만들었어요: ' + (e && e.message || e), true, 5000);
      make.disabled = false; make.textContent = '만들기';
    }
  };
}

window.__newNote = { open: openNewNote, make: makeNoteBytes, labelPng };
if (window.native && window.native.onOpenNewNote) window.native.onOpenNewNote(() => openNewNote());
