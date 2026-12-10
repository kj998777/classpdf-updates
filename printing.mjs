// 인쇄 설정(저장됨)·프린터 목록·프린터로 보내기 — 보기 화면과 모음함이 같이 씀
import { ls } from './lib/dom.mjs';
import { toast, loadPdf, pageImage, PDFLib } from './core.mjs';
import { DEFAULT_PRINT, PAPERS } from './lib/papers.mjs';
import { showPrintQueue } from './printqueue.mjs';
import * as C from './lib/compose.mjs';

const native = window.native;

export const P = { ...DEFAULT_PRINT, printer: '', copies: 1, sides: 'one-sided', newSheetPerFile: true };
Object.assign(P, ls.get('print', {}));
export const savePrint = () => { try { localStorage.setItem('print', JSON.stringify(P)); } catch {} };

export const SIDES_LABEL = { 'one-sided': '단면', 'two-sided-long-edge': '양면', 'two-sided-short-edge': '양면(짧은 쪽)' };

let printers = null;
export async function loadPrinters(force = false) {
  if (!printers || force) {
    try { printers = await native.printers(); } catch { printers = []; }
    if (!Array.isArray(printers)) printers = []; // 아이패드·안드로이드: 기기에 프린터 목록이 없음(null)
  }
  return printers;
}

/** 저장된 프린터가 지금도 있으면 그것, 아니면 기본 프린터 */
export async function currentPrinter() {
  const list = await loadPrinters();
  const hit = list.find((p) => p.name === P.printer) || list.find((p) => p.isDefault) || list[0];
  return hit || null;
}

export async function fillPrinterSelect(sel) {
  const list = await loadPrinters(true);
  const cur = await currentPrinter();
  sel.innerHTML = '';
  if (!list.length) {
    const o = document.createElement('option');
    o.value = '';
    o.textContent = '기본 프린터';
    sel.appendChild(o);
    return;
  }
  for (const p of list) {
    const o = document.createElement('option');
    o.value = p.name;
    o.textContent = p.displayName + (p.isDefault ? ' (기본)' : '');
    sel.appendChild(o);
  }
  sel.value = cur ? cur.name : '';
}

/** 인쇄 창: 이 프린터에 A4·B4 가 진짜 용지로 있는지 보여 줌 */
export async function showPrinterMedia(box) {
  if (!box || !native.printerMedia) return;
  box.textContent = '';
  const printer = await currentPrinter();
  const info = await native.printerMedia(printer ? printer.name : '');
  if (!info) return;
  if (info.error) { box.textContent = '프린터 용지 정보를 읽지 못했어요: ' + info.error; return; }
  const TRAY = { 'tray-1': '트레이1', 'tray-2': '트레이2', 'by-pass-tray': '수동 급지', auto: '자동' };
  const line = (label, m, want) => {
    if (m.exact) return `${label} → 프린터 용지 "${m.name}" (${m.mm.join('×')}mm)`;
    if (m.tray) return `${label} → ${TRAY[m.tray.source] || m.tray.source}에 맞춰 둔 ${m.tray.w}×${m.tray.h}mm 용지로 보내요`;
    return `${label}: 이 프린터 드라이버에 ${want} 용지가 없어요 → "${m.name || '사용자 지정'}"로 보내요(기타 용지가 될 수 있음)`;
  };
  const b = document.createElement('div');
  b.textContent = line('B4', info.B4, 'B4(257×364mm)');
  b.className = info.B4.exact || info.B4.tray ? 'ok' : 'warn';
  const a = document.createElement('div');
  a.textContent = line('A4', info.A4, 'A4(210×297mm)');
  a.className = info.A4.exact || info.A4.tray ? 'ok' : 'warn';
  box.append(b, a);
  if (!info.ppd) {
    const n = document.createElement('div');
    n.className = 'warn';
    n.textContent = '프린터 드라이버 파일을 못 읽어서 이름으로만 골라요.';
    box.append(n);
  }
  const more = document.createElement('details');
  more.innerHTML = '<summary>이 프린터의 용지 목록</summary>';
  const list = document.createElement('div');
  list.className = 'list';
  list.textContent = info.big.length ? info.big.map((x) => `${x.name} ${x.w}×${x.h}`).join(' · ') : (info.sizes || []).join(' · ') || '(없음)';
  more.appendChild(list);
  box.append(more);
}

export function printSummary(printer, o = P) {
  return `${printer ? printer.displayName : '기본 프린터'} · ${o.copies || 1}부 · ${SIDES_LABEL[o.sides] || '단면'}`;
}

/** 용지에 맞춘 PDF를 프린터로 바로 보냄 (프린터에 들어 있는 A4/B4 용지로) */
/** copies·sides·printer 를 주면 그 값으로 (안 주면 저장된 인쇄 설정 P) */
export async function sendToPrinter({ bytes, sheetMm, paper, title, composeMs, ticket, copies, sides, printer: want }) {
  const o = { copies: copies != null ? copies : P.copies, sides: sides || P.sides };
  const list = want ? await loadPrinters() : null;
  const printer = (want && list.find((p) => p.name === want)) || await currentPrinter();
  const r = await native.printDirect({
    bytes,
    paper,
    widthMm: sheetMm.w,
    heightMm: sheetMm.h,
    printer: printer ? printer.name : '',
    copies: Math.max(1, o.copies | 0 || 1),
    sides: o.sides || 'one-sided',
    title: title || '잉크오버',
    composeMs: composeMs || null,
    ticket: ticket || null,
  });
  const mediaNote = r && r.tray ? ` · 프린터 ${r.tray.source === 'tray-2' ? '트레이2' : r.tray.source === 'tray-1' ? '트레이1' : r.tray.source} (${r.tray.w}×${r.tray.h}mm)` : r && r.media && r.media !== 'test' ? ` · 프린터 용지 이름 "${r.media}"` : '';
  if (r && r.ok) toast(`${PAPERS[paper].label} 용지로 인쇄를 보냈어요 · ${printSummary(printer, o)}${mediaNote}`, false, 5000);
  if (r && r.ok && window.native.platform !== 'win32' && r.media !== 'test') showPrintQueue(printer ? printer.name : null);
  else if (!(r && r.ok)) toast('인쇄 실패: ' + ((r && r.error) || '알 수 없는 오류') + ' — "시스템 인쇄 창…"으로 다시 해 보세요', true, 7000);
  return r;
}

/** 보안(암호) PDF면 페이지를 이미지로 바꾼 PDF로 (편집·인쇄용) */
export async function toPrintable(bytes, onProgress) {
  let enc = false;
  try { enc = await C.isEncrypted(PDFLib, bytes); } catch { enc = true; }
  if (!enc) return bytes;
  const doc = await loadPdf(bytes);
  const imgs = [];
  for (let i = 1; i <= doc.numPages; i++) {
    if (onProgress) onProgress(i, doc.numPages);
    imgs.push(await pageImage(await doc.getPage(i), 250));
  }
  doc.loadingTask.destroy();
  return C.pdfFromImages(PDFLib, imgs);
}
