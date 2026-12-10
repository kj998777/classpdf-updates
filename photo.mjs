// 사진·스티커 넣기 (굿노트처럼)
// - 도구 막대 '사진·스티커' 단추 → 작은 판: [사진 넣기…](아이패드는 사진 보관함·카메라·파일, 맥은 파일) · 기본 스티커 · 내 스티커
// - 붙여넣기(⌘V, 다른 앱에서 복사한 사진) · 끌어다 놓기(맥) · 올가미로 고른 것 → '스티커로' 저장
// 넣은 사진은 필기처럼 다루는 물체(획 { tool:'img', src, iid, pts: 네 꼭짓점 }) — 올가미로 옮기기·크기·돌리기·지우기·복사, 되돌리기,
// 수업 모드·인쇄·내보내기·동기화·백업에 그대로. 지우개로는 안 지워짐. 사진은 긴 변 1600px 로 줄여(투명한 그림은 PNG, 아니면 JPEG) 획 안에 저장
import { S, toast, pushUndo, annChanged, drawStrokes } from './core.mjs';
import { srcId } from './lib/inkops.mjs';
import { strokesBounds } from './lib/ink.mjs';
import { selectOnPage, viewCenterPoint, pagePointAt } from './viewer.mjs';
import { SEL_HOOKS, hasClipboard, clipboardAt } from './ink/selection.mjs';
import { STICKERS } from './lib/stickers.mjs';
import { swallowPointer } from './ink/util.mjs';
import { el } from './lib/dom.mjs';

const MAX_SIDE = 1600;
const isImageFile = (f) => !!f && (/^image\//.test(f.type || '') || /\.(png|jpe?g|gif|webp|heic|heif|bmp)$/i.test(f.name || ''));

// ---------- 사진 → 줄인 자료 ----------
async function decode(blob) {
  // 사진의 EXIF 방향대로 (아이폰 사진이 옆으로 눕지 않게). 옵션을 모르는 옛 엔진은 옵션 없이
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch {}
  try { return await createImageBitmap(blob); } catch {}
  // createImageBitmap 이 못 읽는 형식(예전 사파리의 일부)은 <img> 로
  const url = URL.createObjectURL(blob);
  try {
    const im = new Image();
    await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new Error('사진을 읽지 못했어요')); im.src = url; });
    return im;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
/** 파일·Blob → { src, w, h } (긴 변 MAX_SIDE 이하, 투명하면 PNG) */
export async function shrinkImage(blob, maxSide = MAX_SIDE) {
  const bmp = await decode(blob);
  const W0 = bmp.width || bmp.naturalWidth, H0 = bmp.height || bmp.naturalHeight;
  if (!W0 || !H0) throw new Error('사진을 읽지 못했어요');
  const k = Math.min(1, maxSide / Math.max(W0, H0));
  const w = Math.max(1, Math.round(W0 * k)), h = Math.max(1, Math.round(H0 * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  // 투명한 곳이 있으면 PNG (스티커·캡처), 아니면 JPEG (사진 — 훨씬 작음)
  let alpha = false;
  if (/png|gif|webp/i.test(blob.type || '') || /\.(png|gif|webp)$/i.test(blob.name || '')) {
    const d = x.getImageData(0, 0, w, h).data;
    const step = Math.max(4, Math.floor((w * h) / 40000)) * 4;
    for (let i = 3; i < d.length; i += step) if (d[i] < 250) { alpha = true; break; }
  }
  return { src: c.toDataURL(alpha ? 'image/png' : 'image/jpeg', 0.86), w, h };
}

// ---------- 쪽에 놓기 ----------
/**
 * 그림 하나를 쪽에 놓고 바로 고름. pic: { src, w, h (px) , wPt?, hPt? (스티커: 원래 크기 pt) }
 * at: { i, nx, ny } 가운데 자리 (없으면 지금 보이는 곳 가운데)
 */
export function placeImage(pic, at) {
  if (!S.pdf || !S.ann.length) { toast('먼저 문서를 열어 주세요'); return null; }
  at = at || viewCenterPoint();
  const i = Math.max(0, Math.min(S.ann.length - 1, at.i));
  const pg = S.sizes[i] || { w: 600, h: 800 };
  const A = pg.h / pg.w; // 쪽 세로/가로
  const r = pic.h / pic.w; // 그림 세로/가로
  let wn;
  if (pic.wPt) wn = Math.min(0.8, pic.wPt / pg.w); // 스티커: 원래 크기 그대로 (쪽보다 크면 줄임)
  else wn = Math.min(0.5, (0.45 * A) / r); // 사진: 쪽 폭의 절반 · 높이의 45% 안
  let hn = (wn * r) / A;
  if (hn > 0.8) { wn *= 0.8 / hn; hn = 0.8; }
  const x = Math.max(0, Math.min(1 - wn, at.nx - wn / 2)), y = Math.max(0, Math.min(1 - hn, at.ny - hn / 2));
  const s = { tool: 'img', src: pic.src, iid: srcId(pic.src), w: 0, pts: [[x, y], [x + wn, y], [x + wn, y + hn], [x, y + hn]], at: Date.now() };
  if (pic.name) s.name = pic.name;
  pushUndo(i);
  S.ann[i].strokes.push(s);
  const idx = S.ann[i].strokes.length - 1;
  annChanged(i);
  setTimeout(() => selectOnPage(i, [idx]), 30); // 다시 그린 뒤 고름 (옮기기·크기·돌리기 손잡이)
  return { i, idx };
}

/** 사진 파일 여러 개 → 차례로 놓기 (조금씩 비켜서) */
export async function insertFiles(files, at) {
  const list = [...(files || [])].filter(isImageFile);
  if (!list.length) return 0;
  let n = 0;
  const base = at || viewCenterPoint();
  for (const f of list) {
    try {
      const pic = await shrinkImage(f);
      placeImage(pic, { i: base.i, nx: base.nx + n * 0.04, ny: base.ny + n * 0.04 });
      n++;
    } catch (e) { toast(`'${f.name || '사진'}' 을(를) 읽지 못했어요`, true); }
  }
  return n;
}

// 사진 고르기 (아이패드: 사진 보관함 · 사진 찍기 · 파일 선택이 같이 뜸)
function pickFiles(capture = false) {
  const inp = el('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.multiple = !capture;
  if (capture) inp.setAttribute('capture', 'environment');
  inp.style.display = 'none';
  inp.onchange = async () => { const fs = [...(inp.files || [])]; inp.remove(); if (fs.length) await insertFiles(fs); };
  document.body.appendChild(inp);
  inp.click();
}

// ---------- 스티커 ----------
const stickerPng = new Map(); // 기본 스티커 id → { src, w, h, wPt, hPt }
async function builtinPic(st) {
  if (stickerPng.has(st.id)) return stickerPng.get(st.id);
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(st.svg);
  const im = new Image();
  await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new Error('스티커를 못 그렸어요')); im.src = url; });
  const k = 3; // 3배로 그려 확대해도 선명
  const c = document.createElement('canvas');
  c.width = Math.round(st.w * k); c.height = Math.round(st.h * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  const pic = { src: c.toDataURL('image/png'), w: c.width, h: c.height, wPt: st.w, hPt: st.h, name: st.name };
  stickerPng.set(st.id, pic);
  return pic;
}

// 내 스티커: 이 기기의 IndexedDB (없으면 이번 실행 동안만)
const DB = 'classpdf-stickers', STORE = 'stickers';
let dbP = null, memStore = [];
function db() {
  if (dbP) return dbP;
  dbP = new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbP;
}
const tx = async (mode, fn) => { const d = await db(); if (!d) return null; return new Promise((res, rej) => { const t = d.transaction(STORE, mode); const st = t.objectStore(STORE); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
export async function myStickers() {
  const all = await tx('readonly', (st) => st.getAll()).catch(() => null);
  const list = all || memStore;
  return list.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
}
export async function addMySticker(rec) {
  rec = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), ...rec };
  const ok = await tx('readwrite', (st) => st.put(rec)).then(() => true).catch(() => false);
  if (!ok || !(await db())) memStore.push(rec);
  return rec;
}
export async function delMySticker(id) {
  await tx('readwrite', (st) => st.delete(id)).catch(() => {});
  memStore = memStore.filter((x) => x.id !== id);
}
/** 고른 획(필기·사진) → 투명 PNG 스티커. aspect = 쪽 세로/가로 */
export async function strokesToSticker(strokes, aspect = 1) {
  const b = strokesBounds(strokes);
  if (!b || !(b.w > 0) || !(b.h > 0)) throw new Error('고른 것이 없어요');
  const Wpt = (S.sizes[S.current] && S.sizes[S.current].w) || 600, Hpt = Wpt * aspect;
  const pad = 4; // pt
  const wPt = b.w * Wpt + pad * 2, hPt = b.h * Hpt + pad * 2;
  const k = Math.min(4, 1200 / Math.max(wPt, hPt));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(wPt * k)); c.height = Math.max(1, Math.round(hPt * k));
  const ctx = c.getContext('2d');
  const map = (x, y) => [((x - b.x) * Wpt + pad) * k, ((y - b.y) * Hpt + pad) * k];
  // 사진이 아직 안 읽혔으면 잠깐 기다림
  const { docImg } = await import('./lib/inkops.mjs');
  for (let t = 0; t < 40 && strokes.some((s) => s.tool === 'img' && !docImg(s)); t++) await new Promise((r) => setTimeout(r, 50));
  drawStrokes(ctx, strokes, map, Math.hypot(Wpt, Hpt) * k);
  return { src: c.toDataURL('image/png'), w: c.width, h: c.height, wPt: +wPt.toFixed(1), hPt: +hPt.toFixed(1) };
}
SEL_HOOKS.sticker = async (strokes, aspect) => {
  try {
    const pic = await strokesToSticker(strokes, aspect);
    await addMySticker(pic);
    toast('내 스티커에 저장했어요 — 사진·스티커 단추에서 다시 붙일 수 있어요');
    if (pop && pop.isConnected) renderMine();
  } catch (e) { toast('스티커로 저장하지 못했어요: ' + (e.message || e), true); }
};

// ---------- 판 (사진·스티커 단추) ----------
let pop = null, mineBox = null;
export function closePhotoPop() { if (pop) { pop.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escPop, true); } }
// Esc·수업 모드 들어감 → 닫힘 (11/17: Esc 로 안 닫혀 수업 모드 위에도 남던 것)
function escPop(e) { if (e.key === 'Escape' && pop) { e.stopPropagation(); closePhotoPop(); } }
if (typeof window !== 'undefined') window.addEventListener('classmode-enter', () => closePhotoPop());
// 바깥 터치로 닫으면: 펜슬·손가락은 닫기만 (점이 찍히지 않게)
function outside(e) { if (pop && !pop.contains(e.target) && !(pop._anchor && pop._anchor.contains(e.target))) { swallowPointer(e); closePhotoPop(); } }
function thumb(src, title, onPick, onDel) {
  const b = el('button', 'ph-st');
  b.type = 'button';
  b.title = title || '';
  const im = el('img'); im.src = src; im.alt = title || ''; im.draggable = false;
  b.appendChild(im);
  b.onclick = () => onPick();
  if (onDel) {
    // × · 오른쪽 클릭 → 지우기
    const del = async () => {
      const ok = window.native && window.native.confirm ? (await window.native.confirm({ message: '이 스티커를 삭제할까요?', buttons: ['삭제', '취소'] })) === 0 : true;
      if (ok) { await onDel(); renderMine(); }
    };
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); del(); });
    const x = el('span', 'ph-del'); x.title = '삭제'; x.innerHTML = '<svg><use href="#i-close"/></svg>';
    x.addEventListener('pointerdown', (e) => e.stopPropagation());
    x.onclick = (e) => { e.stopPropagation(); del(); };
    b.appendChild(x);
  }
  return b;
}
async function renderMine() {
  if (!mineBox) return;
  const list = await myStickers();
  mineBox.replaceChildren();
  if (!list.length) mineBox.appendChild(el('div', 'ph-empty', '올가미로 고른 것을 \'스티커로\' 하면 여기에 모여요'));
  else for (const r of list) mineBox.appendChild(thumb(r.src, '내 스티커', () => { placeImage(r); closePhotoPop(); }, () => delMySticker(r.id)));
  if (pop && pop._place) pop._place(); // 내 스티커가 늦게 채워져 판이 커짐 → 화면 안으로 다시
}
export function openPhotoPop(anchor) {
  if (pop && pop._anchor === anchor) { closePhotoPop(); return; }
  closePhotoPop();
  if (!S.pdf) { toast('먼저 문서를 열어 주세요'); return; }
  pop = el('div', 'ink-pop ph-pop pop wide');
  pop._anchor = anchor;
  const ios = window.native && window.native.platform === 'ios';
  const row = el('div', 'ph-row');
  const bPick = el('button', 'btn sm filled ph-btn pri', ios ? '사진 넣기…' : '사진 파일 넣기…');
  bPick.title = ios ? '사진 보관함 · 사진 찍기 · 파일에서' : '사진 파일 고르기 (끌어다 놓기·⌘V 붙여넣기도 돼요)';
  bPick.onclick = () => { closePhotoPop(); pickFiles(false); };
  row.appendChild(bPick);
  { const bPaste = el('button', 'btn sm outline ph-btn', '붙여넣기'); bPaste.title = '다른 앱에서 복사한 사진·캡처를 붙여넣기'; bPaste.dataset.act = 'ph-paste'; bPaste.onclick = () => { const a0 = pop && pop._at; closePhotoPop(); pasteSystemImageOrSay(a0 || undefined); }; row.appendChild(bPaste); }
  if (ios) { const bCam = el('button', 'btn sm outline ph-btn', '사진 찍기'); bCam.onclick = () => { closePhotoPop(); pickFiles(true); }; row.appendChild(bCam); }
  pop.appendChild(row);
  pop.appendChild(el('div', 'pt', '스티커'));
  const grid = el('div', 'ph-grid');
  for (const st of STICKERS) {
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(st.svg);
    grid.appendChild(thumb(url, st.name, async () => { closePhotoPop(); try { placeImage(await builtinPic(st)); } catch (e) { toast(e.message, true); } }));
  }
  pop.appendChild(grid);
  pop.appendChild(el('div', 'pt', '내 스티커'));
  mineBox = el('div', 'ph-grid ph-mine');
  pop.appendChild(mineBox);
  renderMine();
  document.body.appendChild(pop);
  // 단추 옆에 (화면 밖으로 안 나가게) — 내 스티커가 채워진 뒤에도 다시 맞춤
  const me = pop;
  pop._place = () => { if (pop !== me) return;
  const r = anchor.getBoundingClientRect(), pr = pop.getBoundingClientRect();
  let left = Math.min(innerWidth - pr.width - 8, Math.max(8, r.left + r.width / 2 - pr.width / 2));
  let top = r.bottom + 8;
  if (top + pr.height > innerHeight - 8) top = Math.max(8, r.top - pr.height - 8);
  if (r.left > innerWidth * 0.6 && r.top > 60 && r.bottom < innerHeight - 60 && r.width < 80) { left = Math.max(8, r.left - pr.width - 8); top = Math.min(innerHeight - pr.height - 8, Math.max(8, r.top)); } // 오른쪽 세로 도구 칸
  else if (r.right < innerWidth * 0.4 && r.width < 80 && r.top > 60) { left = r.right + 8; top = Math.min(innerHeight - pr.height - 8, Math.max(8, r.top)); } // 왼쪽 세로 도구 칸
  Object.assign(pop.style, { left: left + 'px', top: top + 'px' });
  };
  pop._place();
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escPop, true); }, 0);
}

// ---------- 붙여넣기 (다른 앱에서 복사한 사진) ----------
let blurAt = 0;
addEventListener('blur', () => { blurAt = Date.now(); });
/** 다른 앱에 다녀온 뒤라면(복사를 거기서 했을 수 있음) 시스템 클립보드의 사진을 먼저 */
export const sysClipMaybeNewer = () => blurAt > clipboardAt();
document.addEventListener('paste', async (e) => {
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (!S.pdf) return;
  const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter(isImageFile);
  if (!files.length) {
    for (const it of (e.clipboardData && e.clipboardData.items) || []) if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) files.push(f); }
  }
  if (!files.length) return;
  if (hasClipboard() && !sysClipMaybeNewer()) return; // 우리 앱에서 방금 복사한 필기가 먼저 (app.mjs ⌘V)
  e.preventDefault();
  await insertFiles(files);
});

/** 시스템 클립보드의 사진을 바로 붙여넣기 (12/07 — 아이패드는 키보드가 없으면 ⌘V 를 못 눌러 붙여넣을 길이 없었음).
 *  아이패드: 네이티브(UIPasteboard) → 안 되면 웹 클립보드. 맥·윈도우: 웹 클립보드. 넣은 장수(없으면 0, 못 읽으면 -1) */
export async function pasteSystemImage(at) {
  if (!S.pdf) return 0;
  const files = [];
  const P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ClassPDF;
  let tried = false;
  if (P && P.clipImage) {
    try {
      const r = await P.clipImage();
      tried = true;
      if (r && r.data) {
        const bin = atob(r.data), u = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
        const ty = r.type || 'image/png';
        files.push(new File([u], 'paste.' + (ty.split('/')[1] || 'png'), { type: ty }));
      }
    } catch (e) { console.warn('[사진] 클립보드(네이티브) 실패', e); }
  }
  if (!files.length && !tried && navigator.clipboard && navigator.clipboard.read) {
    try {
      for (const it of await navigator.clipboard.read()) {
        const ty = it.types.find((t) => /^image\//.test(t));
        if (ty) { const b = await it.getType(ty); files.push(new File([b], 'paste.' + (ty.split('/')[1] || 'png'), { type: ty })); }
      }
      tried = true;
    } catch (e) { console.warn('[사진] 클립보드 읽기 실패', e); return -1; }
  }
  if (!files.length) return tried ? 0 : -1;
  return insertFiles(files, at);
}
/** 붙여넣기 단추·메뉴에서: 사진이 없거나 못 읽으면 알려 줌 → 넣었으면 true */
export async function pasteSystemImageOrSay(at) {
  const n = await pasteSystemImage(at);
  if (n > 0) return true;
  toast(n < 0 ? '클립보드를 읽지 못했어요 — 붙여넣기를 허용해 주세요' : '클립보드에 사진이 없어요', n < 0);
  return false;
}

/** 끌어다 놓기: 사진 파일이면 놓은 자리에 (app.mjs drop 에서 부름) → 넣었으면 true */
export async function dropImages(files, cx, cy) {
  const list = [...(files || [])].filter(isImageFile);
  if (!list.length || !S.pdf) return false;
  await insertFiles(list, pagePointAt(cx, cy) || undefined);
  return true;
}
export { isImageFile };
window.__photo = { pasteSystemImage, placeImage, insertFiles, shrinkImage, strokesToSticker, myStickers, addMySticker, delMySticker, openPhotoPop, closePhotoPop, STICKERS }; // 점검용
