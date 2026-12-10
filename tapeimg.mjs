// 사진으로 만든 테이프 무늬: 사진을 작게(높이 96px) 줄여 INK.tapeImgs 에 저장하고, 그림(TAPE_IMG)으로 읽어 둠
// 획에는 무늬 이름 'img:<id>' 만 저장 (사진이 없는 기기에선 평균색으로 보임)
import { INK, saveInk } from './core.mjs';
import { TAPE_IMG } from './lib/inkops.mjs';

const H = 96, MAXW = 384, MAX = 12;
let onLoaded = null;
/** 그림이 다 읽히면 부를 것 (판서 다시 그리기) */
export function onTapeImgs(f) { onLoaded = f; }
function load(e) {
  return new Promise((res) => {
    if (TAPE_IMG.get(e.id)) return res();
    const im = new Image();
    im.onload = () => { TAPE_IMG.set(e.id, im); res(); };
    im.onerror = () => res();
    im.src = e.data;
  });
}
// 숨은 무늬: 잉크오버 파일로 받은 무늬 + 내 목록에서 지웠거나 밀려난 무늬 (그 무늬로 붙인 테이프가 평균색으로 바뀌지 않게).
// 무늬 판(12개)에는 안 보이고, INK 와 따로 저장 (saveInk 가 펜 설정을 바꿀 때마다 그림까지 다시 쓰지 않게)
const IN_KEY = 'tapeImgsIn', IN_MAX = 48, IN_BYTES = 1.5e6;
let hidden = null;
function hiddenList() {
  if (hidden) return hidden;
  try { const v = JSON.parse(localStorage.getItem(IN_KEY) || '[]'); hidden = Array.isArray(v) ? v.filter((e) => e && e.id && e.data) : []; } catch { hidden = []; }
  return hidden;
}
function saveHidden() {
  const L = hiddenList();
  let n = L.reduce((a, e) => a + e.data.length, 0);
  while (L.length > IN_MAX || (L.length > 1 && n > IN_BYTES)) n -= L.pop().data.length; // 새것이 앞
  for (;;) {
    try { localStorage.setItem(IN_KEY, JSON.stringify(L)); return; } catch { if (!L.length) return; L.pop(); }
  }
}
function keepHidden(e) {
  if (!e || !e.data) return;
  const L = hiddenList();
  const i = L.findIndex((x) => x.id === e.id);
  if (i >= 0) L.splice(i, 1);
  L.unshift({ id: e.id, data: e.data, avg: e.avg, w: e.w, h: e.h });
}
/** 무늬 id → { id, data, avg, w, h } (내 무늬 → 숨은 무늬) — 그리기·네이티브로 보내기·잉크오버 파일 묶기 */
export function tapeImgEntry(id) {
  return (INK.tapeImgs || []).find((e) => e.id === id) || hiddenList().find((e) => e.id === id) || null;
}
if (typeof window !== 'undefined') window.__tapeImg = tapeImgEntry; // nativedoc.mjs (core.mjs 를 import 하지 않는 곳)
/**
 * 잉크오버 파일로 받은 무늬 등록. list: [{ id, data, avg, w, h }]
 * → Map(받은 id → 이 기기에서 쓸 id): 이 기기에 같은 id 의 다른 그림이 있으면 새 id 를 줌 (판서의 'img:<id>' 를 바꿔 써야 함)
 */
export async function addReceivedTapeImgs(list) {
  const remap = new Map();
  const add = [];
  for (const e of list || []) {
    if (!e || !e.id || !/^data:image\/(png|jpeg);base64,/.test(e.data || '')) continue;
    const have = tapeImgEntry(e.id);
    if (have && have.data === e.data) { add.push(have); continue; }
    let id = e.id;
    if (have) { id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); remap.set(e.id, id); }
    add.push({ id, data: e.data, avg: e.avg || '#cccccc', w: e.w, h: e.h });
  }
  if (add.length) {
    // 방금 받은 것이 맨 앞(오래된 숨은 무늬부터 밀려남)
    for (const e of add.slice().reverse()) if (!(INK.tapeImgs || []).some((x) => x.id === e.id)) keepHidden(e);
    saveHidden();
    await Promise.all(add.map(load));
    if (onLoaded) onLoaded();
  }
  return remap;
}
export async function loadTapeImgs() {
  if (!Array.isArray(INK.tapeImgs)) INK.tapeImgs = [];
  await Promise.all([...INK.tapeImgs, ...hiddenList()].map(load));
  if (onLoaded) onLoaded();
}

/** 파일(사진) → 테이프 무늬 하나 추가, 그 무늬 이름('img:<id>') 을 돌려줌 */
export async function addTapeImg(file) {
  let bmp; // 사진의 EXIF 방향대로 (옵션을 모르는 옛 엔진은 옵션 없이)
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { bmp = await createImageBitmap(file); }
  const k = Math.min(H / bmp.height, MAXW / bmp.width, 1.5);
  const w = Math.max(8, Math.round(bmp.width * k)), h = Math.max(8, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  // 평균색 (테이프를 뗐을 때·사진이 없는 기기·PDF 내보내기)
  const d = x.getImageData(0, 0, w, h).data;
  let r = 0, g = 0, b = 0, n = 0, alpha = false;
  for (let i = 0; i < d.length; i += 16) { if (d[i + 3] < 250) alpha = true; if (d[i + 3] < 30) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  const hex = (v) => Math.round(v / Math.max(1, n)).toString(16).padStart(2, '0');
  const avg = n ? `#${hex(r)}${hex(g)}${hex(b)}` : '#cccccc';
  const data = alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86);
  const e = { id: 't' + Date.now().toString(36), data, avg, w, h };
  if (!Array.isArray(INK.tapeImgs)) INK.tapeImgs = [];
  INK.tapeImgs.unshift(e);
  // 12개 넘으면 오래된 것은 판에서만 빠지고 숨은 무늬로 (그 무늬로 붙여 둔 테이프가 갑자기 평균색이 되지 않게)
  let moved = false;
  while (INK.tapeImgs.length > MAX) { keepHidden(INK.tapeImgs.pop()); moved = true; }
  if (moved) saveHidden();
  saveInk();
  await load(e);
  return 'img:' + e.id;
}
export function removeTapeImg(id) {
  const gone = (INK.tapeImgs || []).find((e) => e.id === id);
  if (gone) { keepHidden(gone); saveHidden(); } // 판에서만 빼고, 이미 붙인 테이프는 사진 그대로
  INK.tapeImgs = (INK.tapeImgs || []).filter((e) => e.id !== id);
  if (INK.tapePat === 'img:' + id) INK.tapePat = 'stripe';
  saveInk();
}
