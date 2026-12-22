// 내보내기 창 하나: 범위 [전체 / 고른 쪽 / 지금 쪽 / 직접 입력] × 내용 [필기 포함 / 원본 그대로 / 필기만 흰 종이에] × 가림막 [열어서 / 닫은 채]
// 도구 막대 '내보내기'·쪽 목록 '고른 쪽만 새 PDF'·아이패드 보관함 '공유·내보내기'가 모두 여기로 온다.
// 만드는 일(buildExport)은 화면과 따로 — 아이패드 보관함이 문서를 열지 않고도 같은 것으로 만든다.
import { ls } from './lib/dom.mjs';
import * as C from './lib/compose.mjs';
import { parsePageRange } from './lib/geometry.mjs';
import { rangeText } from './printpanel.mjs';
import { S, $, toast, busy, PDFLib, loadPdf, renderPage, drawStrokes } from './core.mjs';
import { DOC_IMG } from './lib/inkops.mjs';

const native = window.native || {};

/**
 * 내보낼 PDF 바이트 만들기 (화면 없음)
 * bytes: Uint8Array 또는 큰 파일 손잡이 { length, read(b,e), all() } (통째로 읽지 않고 조각만 읽을 수 있는 것)
 * opts: { pages: [0 기반] | null(전체), content: 'ink'|'orig'|'inkonly', covers: 'open'|'closed', noAppend: 덧붙이기 길은 쓰지 않음(이미 해 봤을 때) }
 *
 * 먼저 "가벼운 길"(PDF 를 통째로 읽어 풀지 않음 — lib/pdfread.mjs)로 해 보고, 낯선 PDF 면 예전 방식(pdf-lib 로 통째로)으로.
 *   전체 쪽 + 필기 입히기 → 원본 바이트 뒤에 덧붙이기 (lib/pdfappend.mjs)
 *   고른 쪽만            → 그 쪽에 딸린 조각만 읽어 작은 문서로 (lib/pdfsubset.mjs) + 필기 입히기
 *   필기만 흰 종이에      → 쪽 크기만 읽음
 */
export async function buildExport(L, bytes, ann, opts = {}) {
  const content = opts.content || 'ink';
  const whiteout = opts.covers === 'closed';
  const flat = content === 'ink' || (content === 'orig' && whiteout); // 원본 쪽 위에 무언가를 입히는 경우
  const lazy = !(bytes instanceof Uint8Array);
  const whole = async () => (lazy ? bytes.all() : bytes);
  const pick = (n) => {
    const pages = opts.pages && opts.pages.length ? opts.pages : null;
    const all = !pages || (pages.length === n && pages.every((v, i) => v === i));
    const ok = all ? null : pages.filter((i) => i >= 0 && i < n);
    if (ok && !ok.length) throw new Error('내보낼 쪽이 없어요');
    return { all, ok };
  };
  const flatOpts = { includeInk: content === 'ink', whiteoutCovers: whiteout, whiteTape: false };
  lastPath = 'full'; lastIO = null;

  // ── 가벼운 길 ──
  let R = null, op = null;
  try {
    R = await import('./lib/pdfsubset.mjs');
    op = await R.openSource(lazy ? { length: bytes.length, read: (b, e) => bytes.read(b, e) } : bytes);
  } catch (e) { noteFallback(e); op = null; }
  if (op) {
    const { all, ok } = pick(op.count);
    const io = () => { lastIO = { reads: op.io.reads, bytes: op.io.bytes }; };
    try {
      if (content === 'inkonly') {
        const order = ok || [...Array(op.count).keys()];
        const out = await inkOnlyPages(L, await R.pageGeoms(op, order), order.map((i) => (ann || [])[i]));
        lastPath = 'parts'; io();
        return out;
      }
      if (all && !flat) { lastPath = 'copy'; return await whole(); } // 원본 그대로 (바이트 그대로 — 목차·글자 등 손대지 않음)
      if (all) {
        const r = opts.noAppend ? null : await tryAppend(L, bytes, ann, opts, null);
        if (r) {
          const b = await whole();
          if (b.length === r.base) { lastPath = 'append'; return r.append.length ? joinBytes(b, r.append) : b; }
        }
      } else {
        const small = await R.subsetBytes(L, null, ok, op);
        const out = flat ? await C.flattenToOriginal(L, small, ok.map((i) => (ann || [])[i]), flatOpts) : small;
        lastPath = 'parts'; io();
        return out;
      }
    } catch (e) { noteFallback(e); }
  }

  // ── 예전 방식: 통째로 읽어 pdf-lib 로 ──
  lastPath = 'full'; lastIO = null;
  bytes = await whole();
  const src0 = await L.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const { all, ok } = pick(src0.getPageCount());
  let src = bytes, a = ann || [];
  if (!all) {
    src = await C.pickPages(L, bytes, ok);
    a = ok.map((i) => (ann || [])[i]);
  }
  if (content === 'inkonly') return inkOnly(L, src, a);
  if (!flat) return src;
  return C.flattenToOriginal(L, src, a, flatOpts);
}
let lastPath = 'full'; // 마지막 buildExport 가 간 길: 'copy'(바이트 그대로) | 'append' | 'parts' | 'full'
let lastIO = null; // 가벼운 길에서 파일을 읽은 횟수·양 { reads, bytes } (큰 파일을 조각으로 읽을 때만 뜻이 있음)
function noteFallback(e) {
  if (e && e.name === 'Unsupported') console.log('[export] 가벼운 길이 안 되는 PDF → 예전 방식:', e.message);
  else console.warn('[export] 가벼운 길 실패 → 예전 방식', e);
}

const joinBytes = (a, b) => { const u = new Uint8Array(a.length + b.length); u.set(a); u.set(b, a.length); return u; };
/** 덧붙일 구역 만들기 (lib/pdfappend.mjs). 안 되는 PDF·오류면 null → 부르는 쪽이 예전 방식으로 */
async function tryAppend(L, src, ann, opts, sizes) {
  try {
    const { appendAnnotations } = await import('./lib/pdfappend.mjs');
    const reader = src instanceof Uint8Array ? src : { length: src.length, read: (b, e) => src.read(b, e) };
    const r = await appendAnnotations(L, reader, ann || [], { includeInk: (opts.content || 'ink') === 'ink', whiteoutCovers: opts.covers === 'closed', whiteTape: false, sizes });
    lastIO = { reads: r.reads, bytes: r.readBytes };
    return r;
  } catch (e) {
    if (e && e.name === 'Unsupported') console.log('[export] 덧붙이기 방식이 안 되는 PDF → 예전 방식:', e.message);
    else console.warn('[export] 덧붙이기 실패 → 예전 방식', e);
    return null;
  }
}
/**
 * 문서 전체를 필기 포함(또는 가림막을 닫아서) target 에 내보내기 — 빠른 길.
 * src: Uint8Array 또는 큰 파일 손잡이 { lazy, path, length, read, all } (native.openFile 이 준 것), sizes: 화면이 아는 쪽 크기(확인용, 없어도 됨)
 * 원본 파일을 복제하고 필기 구역만 끝에 붙이므로 걸리는 시간이 파일 크기와 거의 상관없음. 됐으면 true, 안 되는 PDF 면 false (부르는 쪽이 예전 방식으로).
 */
export async function exportByAppend(L, src, ann, opts, target, sizes = null) {
  const nat = window.native || {};
  const t0 = performance.now();
  const r = await tryAppend(L, src, ann, opts, sizes);
  if (!r) return false;
  const t1 = performance.now();
  let wrote = false;
  try {
    if (!(src instanceof Uint8Array) && src.path && nat.exportAppend) { await nat.exportAppend(src.path, target, r.append, r.base); wrote = true; }
  } catch (e) { console.warn('[export] 복제+덧붙이기 실패 → 통째로 씀', e); }
  if (!wrote) {
    const all = src instanceof Uint8Array ? src : await src.all();
    if (all.length !== r.base) return false;
    await nat.writeFile(target, r.append.length ? joinBytes(all, r.append) : all, { quiet: true }); // (quiet: 아이패드에서 공유 시트는 아래에서 확인한 뒤에)
  }
  const t2 = performance.now();
  if (r.append.length && !(await nativeReads(target, sizes ? sizes.length : 0))) {
    console.warn('[export] 기기 기본 엔진이 덧붙인 파일을 제대로 못 읽음 → 예전 방식으로 다시 만듦');
    return false;
  }
  lastTimes = { build: Math.round(t1 - t0), write: Math.round(t2 - t1), check: Math.round(performance.now() - t2), added: r.append.length }; // 덧붙일 구역 만들기 · 복제해 쓰기 · 열어 보기(ms) · 덧붙인 바이트
  if (nat.exportDone) await nat.exportDone(target); // 아이패드: 이제 공유 시트
  return true;
}
let lastTimes = null;
/**
 * 기기 기본 엔진(맥 PDFKit · 아이패드 CoreGraphics — 미리보기·파일 앱·다른 필기 앱이 PDF 를 읽는 엔진)이 결과 파일을 읽는지 확인.
 * 덧붙인 파일은 "원본 + 고친 쪽 정보 + 새 목차" 꼴(PDF 가 정한 저장 방식, 다른 프로그램도 흔히 씀)이지만, 이 엔진으로 직접 시험해 보지는 못했으므로
 * 내보낼 때마다 열어 보고 못 읽거나 쪽 수가 다르면 false → 부르는 쪽이 예전 방식(통째로 다시 쓰기)으로 다시 만듦.
 * 엔진이 없거나(윈도우) 대답이 늦으면 확인하지 못한 채 true.
 */
async function nativeReads(target, pages) {
  const nat = window.native || {};
  const probe = window.__exportProbe || nat.pdfInfo; // (__exportProbe: 시험에서 엔진 대답을 흉내)
  if (!probe) return true;
  let info = null;
  try { info = await Promise.race([probe(target), new Promise((res) => setTimeout(() => res(null), 2500))]); } catch { info = null; }
  lastProbe = info ? (info.ok === false ? 'bad' : 'ok') : 'none';
  if (!info) return true;
  if (info.ok === false) return false;
  const n = Array.isArray(info.sizes) ? info.sizes.length : +info.pages || 0;
  if (pages > 0 && n > 0 && n !== pages) { lastProbe = 'bad'; return false; }
  return true;
}
let lastProbe = null; // 마지막 확인 결과: 'ok' | 'bad' | 'none'(확인 못 함)

/** 필기만 흰 종이에: 쪽마다 보이는 크기({ Wd, Hd })의 흰 종이 + 필기 */
async function inkOnlyPages(L, geoms, ann) {
  const out = await L.PDFDocument.create();
  await C.prepareAnnImages(L, out, ann);
  geoms.forEach(({ Wd, Hd }, i) => {
    const page = out.addPage([Wd, Hd]);
    page.drawRectangle({ x: 0, y: 0, width: Wd, height: Hd, color: L.rgb(1, 1, 1) });
    C.drawAnnotations(L, page, ann[i], Wd, Hd, [1, 0, 0, 1, 0, 0], { includeInk: true, whiteoutCovers: false });
  });
  return out.save(C.SAVE_OPTS);
}
/** (예전 방식) 쪽 크기를 알려고 문서를 통째로 읽음 */
async function inkOnly(L, bytes, ann) {
  const src = await L.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return inkOnlyPages(L, src.getPages().map((p) => C.pageInfo(p)), ann);
}

/** 필기·가림막이 있는지 (창에서 고를 거리를 보이거나 숨길 때) */
export function annHas(ann) {
  let ink = false, covers = false;
  for (const p of ann || []) {
    if (!p) continue;
    if (p.strokes && p.strokes.length) ink = true;
    if (p.covers && p.covers.length) covers = true;
    if (ink && covers) break;
  }
  return { ink, covers };
}

/** 파일 이름 꼬리: 문서_필기_3쪽.pdf */
export function exportName(stem, { content, covers, count, total }) {
  const t = [];
  if (content === 'ink') t.push('필기');
  else if (content === 'inkonly') t.push('필기만');
  else t.push('원본');
  if (covers === 'closed' && content !== 'inkonly') t.push('가림');
  if (count && count < total) t.push(`${count}쪽`);
  return `${stem}_${t.join('_')}.pdf`;
}

// ================= 창 =================
let dlg = null, app = null;
let lastExport = null; // 마지막 내보내기가 어느 길로(copy 그대로 복사 · append 덧붙이기 · parts 조각만 읽기 · full 통째로)·얼마나 걸렸나 (점검·시험용)
export const exportStats = () => lastExport;
if (typeof window !== 'undefined') window.__exportStats = exportStats;
let st = { range: 'all', custom: '', content: 'ink', covers: 'open', format: 'pdf' };

// 형식 (11/25): PDF · 사진(쪽마다 한 장) · 잉크오버 파일(원본 PDF + 지울 수 있는 필기 — 다른 아이패드·맥에서 그대로 이어 쓰기)
const FORMATS = [['pdf', 'PDF'], ['jpg', '사진 JPG'], ['png', '사진 PNG'], ['inkover', '잉크오버 파일']];
const RANGES = [['all', '전체'], ['selected', '고른 쪽'], ['current', '지금 쪽'], ['custom', '직접 입력']];
const CONTENTS = [['ink', '필기 포함'], ['orig', '원본 그대로'], ['inkonly', '필기만 흰 종이에']];
const COVERS = [['open', '열어서'], ['closed', '닫은 채 (흰색으로)']];
const seg = (id, list) => `<div class="seg" id="${id}">${list.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join('')}</div>`;

function build() {
  dlg = document.createElement('dialog');
  dlg.id = 'exportDlg';
  dlg.className = 'dlg w560';
  dlg.autofocus = true;
  dlg.innerHTML = `<form method="dialog" class="setd">
    <div class="dlg-h"><h2>내보내기</h2></div>
    <div class="dlg-b">
    <label class="row-label">형식</label>
    ${seg('ex-format', FORMATS)}
    <div id="ex-range-row"><label class="row-label">범위</label>
    ${seg('ex-range', RANGES)}
    <input type="text" id="ex-custom" class="field" autocomplete="off" placeholder="예: 1-3, 7" hidden></div>
    <div id="ex-content-row"><label class="row-label">내용</label>
    ${seg('ex-content', CONTENTS)}</div>
    <div id="ex-covers-row"><label class="row-label">가림막</label>${seg('ex-covers', COVERS)}</div>
    <div id="ex-info" class="pd-media"></div>
    </div>
    <div class="dlg-f"><button type="button" class="btn" id="ex-cancel">닫기</button><button type="button" class="btn filled" id="ex-go">내보내기</button></div>
  </form>`;
  document.body.appendChild(dlg);
  { const v = ls.get('exportOpts', {}) || {}; if (v.content) st.content = v.content; if (v.covers) st.covers = v.covers; if (v.format && FORMATS.some(([k]) => k === v.format)) st.format = v.format; }
  const pick = (id, key) => { $('#' + id, dlg).onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b && !b.disabled) { st[key] = b.dataset.v; sync(); if (key === 'range' && st.range === 'custom') $('#ex-custom', dlg).focus(); } }; };
  pick('ex-format', 'format'); pick('ex-range', 'range'); pick('ex-content', 'content'); pick('ex-covers', 'covers');
  $('#ex-custom', dlg).addEventListener('input', (e) => { st.custom = e.target.value; sync(); });
  $('#ex-custom', dlg).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  $('#ex-cancel', dlg).onclick = () => dlg.close();
  $('#ex-go', dlg).onclick = () => go();
}

/** 지금 고른 범위의 쪽 (0 기반) */
function pagesNow() {
  const n = S.sizes.length;
  switch (st.range) {
    case 'current': return [S.current];
    case 'selected': return [...S.selected].filter((i) => i < n).sort((a, b) => a - b);
    case 'custom': return parsePageRange(st.custom, n);
    default: return [...Array(n).keys()];
  }
}

function sync() {
  const has = annHas(S.ann);
  const selN = [...S.selected].filter((i) => i < S.sizes.length).length;
  dlg.querySelectorAll('#ex-range button').forEach((b) => {
    b.classList.toggle('on', b.dataset.v === st.range);
    if (b.dataset.v === 'selected') { b.disabled = !selN; b.textContent = selN ? `고른 쪽 (${selN})` : '고른 쪽'; }
  });
  dlg.querySelectorAll('#ex-content button').forEach((b) => { b.classList.toggle('on', b.dataset.v === st.content); if (b.dataset.v === 'inkonly') b.hidden = !has.ink; });
  dlg.querySelectorAll('#ex-covers button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.covers));
  dlg.querySelectorAll('#ex-format button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.format));
  const pack = st.format === 'inkover';
  $('#ex-range-row', dlg).hidden = pack; $('#ex-content-row', dlg).hidden = pack;
  $('#ex-covers-row', dlg).hidden = pack || !has.covers;
  const cu = $('#ex-custom', dlg); cu.hidden = st.range !== 'custom'; if (cu.value !== st.custom) cu.value = st.custom;
  const pg = pack ? [...Array(S.sizes.length).keys()] : pagesNow();
  const what = pack ? '원본 PDF와 필기를 잉크오버 파일 하나로 묶어요 — 잉크오버에서 열면 필기를 그대로 고칠 수 있어요'
    : st.format === 'pdf' ? '새 PDF 파일로 저장해요'
    : pg.length === 1 ? `${st.format.toUpperCase()} 사진 한 장으로 저장해요` : `쪽마다 ${st.format.toUpperCase()} 사진 한 장씩 (${pg.length}장)`;
  $('#ex-info', dlg).innerHTML = pg.length ? `${pg.length}쪽${pack ? ' 전체' : ` (${rangeText(pg)})`} · ${what}` + (!pack && st.format !== 'pdf' && pg.length > 30 ? ' <span class="warn">— 쪽이 많아 오래 걸려요</span>' : '') : '<span class="warn">내보낼 쪽이 없어요</span>';
  $('#ex-go', dlg).disabled = !pg.length;
  try { localStorage.setItem('exportOpts', JSON.stringify({ content: st.content, covers: st.covers, format: st.format })); } catch {}
}

/**
 * 창 열기. a: { printableBytes, narrowDoc } (app.mjs 가 넘김), o.range: 'selected' 등 기본 범위
 */
export function openExportDialog(a, o = {}) {
  if (!S.pdf) return;
  app = a;
  if (!dlg) build();
  const selN = [...S.selected].filter((i) => i < S.sizes.length).length;
  st.range = o.range || (selN > 1 ? 'selected' : 'all');
  if (st.range === 'selected' && !selN) st.range = 'current'; // 쪽 목록 단추: 고른 게 없으면 지금 쪽 (예전 targetPages 와 같게)
  if (st.content === 'inkonly' && !annHas(S.ann).ink) st.content = 'ink';
  if (o.range && st.format === 'inkover') st.format = 'pdf'; // '고른 쪽만 내보내기'로 열었는데 지난번 형식(잉크오버 = 전체)이라 고른 쪽이 무시되던 것
  sync();
  dlg.showModal();
}

async function go() {
  if (st.format === 'inkover') return goPack();
  if (st.format === 'jpg' || st.format === 'png') return goImages(st.format);
  const pages = pagesNow();
  if (!pages.length) return;
  const opts = { pages, content: st.content, covers: annHas(S.ann).covers ? st.covers : 'open' };
  const stem = String(S.path || S.name || '문서').replace(/\.pdf$/i, '');
  const target = await native.savePdfDialog(exportName(stem, { ...opts, count: pages.length, total: S.sizes.length }));
  if (!target) return;
  dlg.close();
  await busy('내보낼 PDF 만드는 중…', async () => {
    try {
      // 원본 그대로·전체·디스크의 파일 그대로인 문서(큰 파일은 조각만 읽어 열어 둠): 읽어 오지 않고 파일을 바로 복사
      const asIs = opts.content === 'orig' && opts.covers !== 'closed' && pages.length === S.sizes.length && pages.every((v, i) => v === i);
      const whole = pages.length === S.sizes.length && pages.every((v, i) => v === i);
      const flat = opts.content === 'ink' || (opts.content === 'orig' && opts.covers === 'closed');
      const t0 = performance.now();
      let how = 'full';
      if (asIs && native.copyFile && S.bytes && S.bytes.lazy && S.bytes.path && !S.encrypted) { await native.copyFile(S.bytes.path, target); how = 'copy'; }
      // 전체 쪽 + 필기(가림막) 입히기: 원본 복제 + 덧붙이기 (파일 크기와 상관없이 빠름). 안 되는 PDF 는 예전 방식으로
      else {
        const canAppend = whole && flat && !S.encrypted && !!S.bytes;
        lastProbe = null; lastTimes = null;
        if (canAppend && (await exportByAppend(PDFLib, S.bytes, S.ann, opts, target, S.sizes))) how = 'append';
        // 그 밖(고른 쪽만 · 필기만 …, 또는 덧붙이기가 안 된 문서): 큰 파일은 손잡이째 넘김 — 되면 필요한 조각만 읽고, 안 되면 그때 통째로 읽음
        else {
          let src = S.bytes, ann = S.ann, o = canAppend ? { ...opts, noAppend: true } : opts;
          if (S.encrypted || !S.bytes) {
            // 보안 PDF 는 쪽을 그림으로 바꾼 것으로 — 고른 쪽만 내보낼 땐 그 쪽만 바꿈 (수백 쪽을 다 바꾸지 않음)
            const nr = !whole && app.narrowDoc ? await app.narrowDoc(pages) : null;
            if (nr) { src = nr.bytes; ann = nr.order.map((i) => S.ann[i]); o = { ...o, pages: pages.map((i) => nr.index.get(i)).filter((i) => i != null) }; }
            else src = await app.printableBytes();
          }
          await native.writeFile(target, await buildExport(PDFLib, src, ann, o));
          how = lastPath;
        }
      }
      lastExport = { how, ms: Math.round(performance.now() - t0), pages: pages.length, ...(how === 'append' || how === 'parts' ? { io: lastIO } : {}), ...(lastProbe ? { probe: lastProbe } : {}), ...(how === 'append' && lastTimes ? { t: lastTimes } : {}) };
      console.log('[export]', how, lastExport.ms + 'ms', pages.length + '쪽');
      doneToast(target, pages.length);
    } catch (err) { console.error(err); toast('내보내기 실패: ' + (err.message || err), true, 5000); }
  });
}

// ---------- 사진·잉크오버 파일 (11/25) ----------
const killDoc = async (d) => { try { await (d.destroy ? d.destroy() : d.loadingTask && d.loadingTask.destroy()); } catch {} };
/** 저장할 곳: 기기에 파일 대화상자가 있으면 그것, 없으면 PDF 대화상자로 고른 이름에서 확장자만 바꿈 */
async function saveTarget(name, ext) {
  if (native.saveFileDialog) return native.saveFileDialog(name, ext);
  const t = await native.savePdfDialog(name.replace(new RegExp(`\\.${ext}$`, 'i'), '') + ` (${ext === 'inkover' ? '잉크오버' : '사진'}).pdf`); // 원본 PDF 이름이면 '바꿀까요?'가 떠서 놀람
  if (t) return t.replace(/\.pdf$/i, '').replace(/ \((잉크오버|사진)\)$/, '') + '.' + ext;
  return null;
}
const stemOf = () => String(S.path || S.name || '문서').replace(/\.pdf$/i, ''); // 맥·윈도우: 전체 경로 → 같은 폴더가 기본
const baseOf = (p) => String(p).split(/[\\/]/).pop();
/** 지금 PDF 바이트 (보안 PDF·편집 중인 문서까지) — 잉크오버 파일·사진용 */
async function currentSrc() { return S.encrypted || !S.bytes ? app.printableBytes() : S.bytes; }

/** 쪽을 사진으로: 고른 쪽만 필기 입힌 PDF 를 만들고(PDF 내보내기와 같은 길) 그 쪽들을 그림으로 */
async function goImages(fmt) {
  const pages = pagesNow();
  if (!pages.length) return;
  const opts = { pages, content: st.content, covers: annHas(S.ann).covers ? st.covers : 'open' };
  const stem = stemOf();
  const one = pages.length === 1;
  const first = await saveTarget(`${stem}${one ? ` ${pages[0] + 1}쪽` : ''}.${fmt}`, fmt);
  if (!first) return;
  dlg.close();
  const base = first.replace(new RegExp(`\\.${fmt}$`, 'i'), '');
  const out = [];
  await busy(`사진으로 바꾸는 중… (0/${pages.length})`, async () => {
    let doc = null;
    try {
      let src = null, ann = S.ann, o = opts;
      if ((S.encrypted || !S.bytes) && app.narrowDoc && pages.length < S.sizes.length) {
        const nr = await app.narrowDoc(pages); // 보안 PDF: 고른 쪽만 그림으로 바꿈
        if (nr) { src = nr.bytes; ann = nr.order.map((i) => S.ann[i]); o = { ...o, pages: pages.map((i) => nr.index.get(i)).filter((i) => i != null) }; }
      }
      if (!src) src = await currentSrc();
      // 한 쪽씩 만들고 그림 (11/25 검토: 전체 쪽이면 큰 책을 통째로 읽어 아이패드 메모리가 넘쳤음 — 한 쪽이면 그 쪽 조각만 읽음)
      const list = o.pages;
      for (let k = 0; k < list.length; k++) {
        const msg = $('#busy-msg'); if (msg) msg.textContent = `사진으로 바꾸는 중… (${k + 1}/${list.length})`;
        const pdf = await buildExport(PDFLib, src, ann, { ...o, pages: [list[k]], noAppend: true });
        doc = await loadPdf(pdf);
        const page = await doc.getPage(1);
        const vp1 = page.getViewport({ scale: 1 });
        // 200dpi, 긴 변 4096px · 1,600만 화소 넘지 않게 (아이패드 캔버스 한도)
        const sc = Math.min(200 / 72, 4096 / Math.max(vp1.width, vp1.height), Math.sqrt(16e6 / (vp1.width * vp1.height)));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(vp1.width * sc)); c.height = Math.max(1, Math.round(vp1.height * sc));
        await renderPage(page, c, sc).promise;
        const blob = await new Promise((r) => c.toBlob(r, fmt === 'png' ? 'image/png' : 'image/jpeg', 0.92));
        c.width = c.height = 0; page.cleanup();
        await killDoc(doc); doc = null;
        if (!blob) throw new Error('사진을 만들지 못했어요');
        const p = one ? first : `${base} ${String(pages[k] + 1).padStart(String(S.sizes.length).length, '0')}쪽.${fmt}`;
        await native.writeFile(p, new Uint8Array(await blob.arrayBuffer()), { quiet: true });
        out.push(p);
      }
      if (native.shareFiles) native.shareFiles(out); else if (native.exportDone) native.exportDone(out[0]);
      toastWithReveal(`${out.length}쪽을 ${fmt.toUpperCase()} 사진${out.length > 1 ? ` ${out.length}장` : ''}으로 내보냈어요`, out[0]);
    } catch (err) { console.error(err); toast('사진 내보내기 실패: ' + (err.message || err), true, 5000); }
    finally { if (doc) killDoc(doc); }
  });
}

/** 쪽의 한 부분만 사진으로 (11/30 영역 캡처 — capture.mjs 가 부름). rect: 쪽 안 0..1 { x, y, w, h }, cssW: 화면에서 고른 상자의 가로(px, 선명도 기준)
 *  화면에 보이는 대로: 필기·사진 포함, 닫힌 가림막은 가린 채 · 열어 둔 가림막은 연 채. → { path, blob, w, h } */
/** 캡처 빠른 길 (12/07): 열려 있는 문서(S.pdf)의 그 쪽을 바로 그리고 판서를 화면과 같은 방식으로 덧그림.
 *  예전 길은 PDF 전체를 읽어 그 쪽만 새 PDF 로 만든 뒤 다시 열어 그려서, 두꺼운 책에서는 캡처 한 번이 몇 초씩 걸리고 메모리를 크게 썼음.
 *  아직 안 읽힌 사진·스티커가 있거나 무언가 어긋나면 null → 예전 길로 */
async function captureFast(i, rect, cssW) {
  if (!S.pdf || !S.sizes.length) return null;
  const pa = S.ann[i] || {};
  const strokes = (pa.strokes || []).filter((x) => x && !(x.tool === 'tape' && x.open)); // 떼어 둔 테이프는 내보내기처럼 안 그림
  for (const x of strokes) if (x.tool === 'img') { const im = DOC_IMG.get(x.iid); if (!(im && im.complete && im.naturalWidth)) return null; }
  const sz = S.sizes[i];
  let vp1 = sz && sz.w && sz.h ? { width: sz.w, height: sz.h } : null, page = null;
  if (!vp1) { page = await S.pdf.getPage(i + 1); vp1 = page.getViewport({ scale: 1 }); }
  const rw = Math.max(1, rect.w * vp1.width), rh = Math.max(1, rect.h * vp1.height);
  const sc = Math.min(Math.max((cssW * 3) / rw, 250 / 72), 4096 / Math.max(rw, rh), Math.sqrt(16e6 / (rw * rh)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(rw * sc)); c.height = Math.max(1, Math.round(rh * sc));
  try {
    // 1) 기기 엔진(아이패드·맥): 고른 부분만 화면 스레드 밖에서 바로 그림 — pdf.js 로 쪽 전체 명령을 다시 도는 것보다 훨씬 빠름
    let how = 'pdfjs', bmp = null;
    try { const { regionBlob } = await import('./viewer.mjs'); const nb = await regionBlob(i, rect, vp1.width * sc); if (nb) bmp = await createImageBitmap(nb); } catch {}
    if (bmp) {
      const x0 = c.getContext('2d', { alpha: false });
      x0.imageSmoothingQuality = 'high'; x0.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      how = 'native';
    } else {
      // 2) 안 되면 pdf.js
      if (!page) page = await S.pdf.getPage(i + 1);
      await renderPage(page, c, sc, { offsetX: -rect.x * vp1.width * sc, offsetY: -rect.y * vp1.height * sc }).promise;
    }
    captureFast.how = how;
    const W = vp1.width * sc, H = vp1.height * sc, ox = rect.x * W, oy = rect.y * H;
    const x = c.getContext('2d', { alpha: false });
    x.save();
    x.fillStyle = '#ffffff';
    for (const cv of pa.covers || []) if (!cv.open) x.fillRect(cv.x * W - ox, cv.y * H - oy, cv.w * W, cv.h * H); // 닫힌 가림막 = 흰 칸 (내보내기와 같게)
    drawStrokes(x, strokes, (px, py) => [px * W - ox, py * H - oy], Math.hypot(W, H));
    x.restore();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!blob) return null;
    return { blob, w: c.width, h: c.height };
  } finally { c.width = c.height = 0; }
}
export async function captureRegion(a, i, rect, cssW = 600) {
  if (a) app = a;
  if (!(window.__capSlow)) { // 점검용: __capSlow = true 면 예전 길
    try { const t0 = performance.now(); const fast = await captureFast(i, rect, cssW); if (fast) { if (window.__diagLog) window.__diagLog(`[캡처] 빠른 길(${captureFast.how}) ${Math.round(performance.now() - t0)}ms · ${fast.w}×${fast.h}`); return fast; } }
    catch (e) { console.warn('[캡처] 빠른 길 실패 → 예전 길', e); }
  }
  let doc = null;
  try {
    let src = null, idx = i;
    let ann = S.ann.map((pa, k) => (k === i && pa ? { ...pa, covers: (pa.covers || []).filter((c) => !c.open) } : pa));
    if ((S.encrypted || !S.bytes) && app && app.narrowDoc && S.sizes.length > 1) {
      const nr = await app.narrowDoc([i]); // 보안 PDF: 그 쪽만 그림으로
      if (nr) { src = nr.bytes; ann = nr.order.map((k) => ann[k]); idx = nr.index.get(i); }
    }
    if (!src) src = await currentSrc();
    const pdf = await buildExport(PDFLib, src, ann, { pages: [idx], content: 'ink', covers: 'closed', noAppend: true });
    doc = await loadPdf(pdf);
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const rw = Math.max(1, rect.w * vp1.width), rh = Math.max(1, rect.h * vp1.height); // 고른 부분 (pt)
    // 화면에서 본 크기의 3배쯤(레티나보다 조금 넉넉히), 적어도 300dpi 가까이 · 긴 변 4096px · 1,600만 화소 안
    const sc = Math.min(Math.max((cssW * 3) / rw, 250 / 72), 4096 / Math.max(rw, rh), Math.sqrt(16e6 / (rw * rh)));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(rw * sc)); c.height = Math.max(1, Math.round(rh * sc));
    await renderPage(page, c, sc, { offsetX: -rect.x * vp1.width * sc, offsetY: -rect.y * vp1.height * sc }).promise;
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const w = c.width, h = c.height;
    c.width = c.height = 0; page.cleanup();
    if (!blob) throw new Error('사진을 만들지 못했어요');
    return { blob, w, h };
  } finally { if (doc) killDoc(doc); }
}
/** 캡처한 사진 내보내기: 아이패드는 공유 창(사진에 저장·복사·에어드롭·카톡), 맥·윈도우는 저장할 곳 고르기 */
export async function saveCapture(blob, i) {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const target = await saveTarget(`${stemOf()} ${i + 1}쪽 캡처 ${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`, 'png');
  if (!target) return null;
  await native.writeFile(target, new Uint8Array(await blob.arrayBuffer()), { quiet: true });
  if (native.shareFiles) native.shareFiles([target]); else if (native.exportDone) native.exportDone(target);
  return target;
}

/** 잉크오버 파일: 지금 PDF + 판서 전체 (쪽 편집·사진·스티커 포함). 아이패드는 조각씩 이어 써서 큰 책도 메모리에 다 안 올림 */
async function goPack() {
  if (!S.sizes.length) return;
  const stem = stemOf();
  const target = await saveTarget(`${stem}.inkover`, 'inkover');
  if (!target) return;
  dlg.close();
  await busy('잉크오버 파일로 묶는 중…', async () => {
    try {
      const [{ packInkover }, { tapeImgEntry }] = await Promise.all([import('./lib/inkpack.mjs'), import('./tapeimg.mjs')]);
      const pdf = S.bytes || await app.printableBytes(); // 보안 PDF 도 원본 그대로 (쪽을 그림으로 바꾸면 큰 책은 메모리가 넘치고 글자도 없어짐)
      const ink = { version: 1, pageCount: S.sizes.length, lastPage: S.current, pages: S.ann.map((a) => a || { strokes: [] }) };
      const meta = { name: baseOf(stem), pageCount: S.sizes.length, sizes: S.sizes.map((z) => [Math.round(z.w * 100) / 100, Math.round(z.h * 100) / 100]) };
      const t0 = performance.now();
      if (native.appendFile) {
        let first = true;
        await packInkover({ write: async (u) => { if (first) { await native.writeFile(target, u, { quiet: true }); first = false; } else await native.appendFile(target, u); } }, { pdf, ink, meta, tapeImg: tapeImgEntry });
      } else {
        const parts = [];
        await packInkover({ write: async (u) => { parts.push(u.slice()); } }, { pdf, ink, meta, tapeImg: tapeImgEntry });
        const n = parts.reduce((a, b) => a + b.length, 0), all = new Uint8Array(n);
        let k = 0; for (const p of parts) { all.set(p, k); k += p.length; }
        await native.writeFile(target, all, { quiet: true });
      }
      lastExport = { how: 'inkover', ms: Math.round(performance.now() - t0), pages: S.sizes.length };
      if (native.exportDone) native.exportDone(target);
      toastWithReveal(`잉크오버 파일로 내보냈어요 (${S.sizes.length}쪽, 필기 그대로)`, target);
    } catch (err) { console.error(err); toast('잉크오버 파일 내보내기 실패: ' + (err.message || err), true, 5000); }
  });
}

function toastWithReveal(msg, target) {
  toast(msg, false, 5000);
  if (native.platform === 'ios' || !native.reveal) return;
  const t = $('#toast');
  const b = document.createElement('button');
  b.className = 'btn ex-reveal'; b.type = 'button'; b.textContent = '폴더에서 보기';
  b.onclick = () => native.reveal(target);
  t.append(b);
  t.style.pointerEvents = 'auto';
  setTimeout(() => { t.style.pointerEvents = ''; }, 5000);
}

/** 다 됐어요 + '폴더에서 보기' (데스크탑만 — 아이패드는 공유 시트가 바로 뜸) */
function doneToast(target, n) {
  toast(`${n}쪽을 PDF로 내보냈어요`, false, 5000);
  if (native.platform === 'ios' || !native.reveal) return;
  const t = $('#toast');
  const b = document.createElement('button');
  b.className = 'btn ex-reveal'; b.type = 'button'; b.textContent = '폴더에서 보기';
  b.onclick = () => native.reveal(target);
  t.append(b);
  t.style.pointerEvents = 'auto';
  setTimeout(() => { t.style.pointerEvents = ''; }, 5000);
}
