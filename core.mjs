// 공용 상태, pdf.js 설정, 판서 그리기, 작은 UI 도우미
import './lib/polyfills.mjs'; // 옛 엔진(아이패드 iPadOS 18)에 없는 기능 — pdf.js 보다 먼저
import { ls } from './lib/dom.mjs';
import { chalkInk } from './lib/chalk.mjs';
import * as pdfjsLib from './vendor/pdfjs/pdf.mjs';
import * as PDFLib from './vendor/pdf-lib.mjs';
import { normalizeItems } from './lib/textitems.mjs';
import { penDiscs, inkOrder, ORDER, SPECIAL_PENS } from './lib/ink.mjs';
import { tapeOps, drawOps, discPath, strokeOps } from './lib/inkops.mjs';
import { LazyDoc } from './lib/lazydoc.mjs';

export { LazyDoc };

export { PDFLib };
const V = new URL('./vendor/pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./pdfworker.mjs', import.meta.url).href; // 옛 엔진 기능 채운 뒤 pdf.js 일꾼

export const PEN_COLORS = ['#1d1d1f', '#e5383b', '#1e6fd9', '#2a9d4b'];
export const HL_COLORS = ['#ffd60a', '#8ce99a', '#ff8fab', '#74c0fc'];
export const PEN_SIZES = [0.0012, 0.0022, 0.0042]; // 페이지 대각선 대비
export const HL_SIZES = [0.008, 0.013, 0.02];
// 색상표 (굿노트처럼 즐겨찾는 색 3개 + 전체 색상표)
export const PALETTE = [
  '#1d1d1f', '#5f6368', '#9aa0a6', '#ffffff',
  '#e5383b', '#ff7a00', '#f2c200', '#2a9d4b',
  '#1e6fd9', '#00a3c4', '#7b3fe4', '#d63384',
  '#8b4513', '#0b3d91', '#006d5b', '#b00020',
];
export const HL_PALETTE = ['#ffd60a', '#ffe066', '#8ce99a', '#63e6be', '#ff8fab', '#ffa8a8', '#74c0fc', '#b197fc', '#ffc078', '#e9ecef'];
// 테이프: 정답 위에 붙였다(가림) 터치해 떼는(보임) 띠. 굵기는 페이지 대각선 대비
export const TAPE_COLORS = ['#f2c14e', '#8fd3c7', '#f4a3b5'];
export const TAPE_PALETTE = ['#f2c14e', '#ffd8a8', '#8fd3c7', '#a5d8ff', '#f4a3b5', '#d0bfff', '#c3e88d', '#ced4da', '#868e96', '#495057'];

/** 필기 설정 — 모든 창(보기·수업 모드)이 같이 씀, localStorage 'ink' 에 저장 */
export const INK = {
  penType: 'fountain',
  penFav: ['#1d1d1f', '#e5383b', '#1e6fd9'],
  penW: [0.0011, 0.0021, 0.0038],
  hlFav: ['#ffd60a', '#8ce99a', '#ff8fab'],
  hlW: [0.008, 0.013, 0.02],
  tapeFav: ['#f2c14e', '#8fd3c7', '#f4a3b5'],
  tapeW: [0.014, 0.022, 0.034],
  tapeImgs: [], // 사진 테이프 무늬 [{id, data(작은 그림 dataURL), avg, w, h}] (tapeimg.mjs)
  tapePat: 'stripe', // 테이프 무늬: stripe 사선 · plain 민무늬 · dots 물방울 · grid 격자 · wave 물결
  tapeOnTop: false, // true: 테이프가 늘 글씨 위 (false: 테이프 뒤에 쓴 글씨는 테이프 위로)
  eraserW: [0.008, 0.018, 0.04], // 지우개 크기 세 칸 (가로 대비 반지름) — [ ] 키로 조절
  hlStraight: false,
  tapeLine: false, // 테이프: 늘 일직선만 (그은 시작·끝을 곧게)
  tapeStraight: false, // 테이프: 그리고 멈추면 곧은 줄 (기본 끔 — 그린 그대로)
  shapeHold: true,
  scribbleErase: false, // 글씨 위를 지그재그로 박박 그으면 지움 (굿노트처럼) — 기본 끔 (11/08 사용자 결정)
  eraserBack: false, // 지우개로 지우고 나면 쓰던 펜으로 돌아가기
  fnKind: 'poly', // 함수 그리기 도구: poly 다항 · trig 삼각 · explog 지수·로그
  eraserPartial: false,
  eraserSize: 1,
  eraserHlOnly: false, // (예전 설정 — eraseKinds 로 옮김)
  // 지우개로 지울 것: 펜 글씨·형광펜·도형·함수 그래프·테이프 (기본: 테이프는 안 지움 — 굿노트처럼)
  eraseKinds: null,
  hoverTip: true, // 펜 띄움: 펜 끝 미리보기
  hoverLaser: false, // 펜 띄움: 펜슬을 띄우면 레이저
  penTapTape: false, // 펜으로 터치해도 테이프·가림막 열기 (기본: 펜 터치는 점 찍기, 여는 건 손가락·마우스)
  favN: 3, // 즐겨찾는 색 칸 수 (3~8)
  penPresets: [], // 즐겨찾기 펜 [{ t:'pen'|'hl'|'tape', c, w, pen }]
  hlCap: 'round', hlOver: false, tapeAlpha: 1,
  vanishSec: 3, vanishMode: 'group', vanishW: 4, // 기화펜: 사라지는 시간(초)·방식(group 한꺼번에/each 획마다)·굵기(px)
  lastFam: 'pen', // 펜 단추(펜 패밀리)로 마지막에 쓴 것 — 기화펜 포함 (12/02). lastPen 은 '획이 남는' 쓰기 도구만
  lastPen: 'pen', // 애플펜슬 더블탭으로 돌아갈 펜 (펜/형광펜)
  // PDF 를 열 때 시작할 도구 (설정 창). on 이 false 면 마지막에 쓴 그대로
  def: null,
};
export const INK_DEF0 = { on: false, tool: 'pen', penColor: PEN_COLORS[0], penSize: 1, penType: 'fountain', hlColor: HL_COLORS[0], hlSize: 1, eraserSize: 1, eraserPartial: false };
Object.assign(INK, ls.get('ink', {}));
INK.def = { ...INK_DEF0, ...(INK.def || {}) };
// 낙서로 지우기 기본 끔 (11/08): 예전 기본값(켬)이 저장된 사람도 한 번 끔 — 그 뒤에 켜면 그대로
if ((INK.scribV | 0) < 1) { INK.scribbleErase = false; INK.scribV = 1; }
if (!Array.isArray(INK.eraserW) || INK.eraserW.length !== 3 || !INK.eraserW.every((v) => v > 0)) INK.eraserW = [0.008, 0.018, 0.04];
ORDER.tapeOnTop = !!INK.tapeOnTop;
ORDER.hlOver = !!INK.hlOver;
export const ERASER_SIZES = INK.eraserW; // 가로 대비 반지름 (같은 배열 — 크기를 바꾸면 모두에 반영)
export const ERASE_KINDS = [['pen', '펜'], ['hl', '형광펜'], ['shape', '도형'], ['fn', '함수'], ['tape', '테이프']];
if (!INK.eraseKinds || typeof INK.eraseKinds !== 'object') {
  INK.eraseKinds = INK.eraserHlOnly ? { pen: false, hl: true, shape: false, fn: false, tape: false } : { pen: true, hl: true, shape: true, fn: true, tape: false };
}
for (const [k] of ERASE_KINDS) if (typeof INK.eraseKinds[k] !== 'boolean') INK.eraseKinds[k] = k !== 'tape';
INK.eraserHlOnly = false;
export function saveInk() { try { localStorage.setItem('ink', JSON.stringify(INK)); } catch {} }

export const S = {
  path: null, // 열린 파일 경로
  name: '',
  bytes: null, // 현재 PDF (편집 반영)
  pdf: null, // pdf.js 문서
  sizes: [], // 페이지별 보이는 크기 {w,h} (pt)
  ann: [], // 페이지별 판서
  dirty: false, // 페이지 편집 후 저장 안 됨 (= bytes !== savedBytes — 되돌리기 뒤에도 맞게 계산)
  savedBytes: null, // 파일에 저장된(또는 연) 바이트 — 이것과 같으면 저장할 쪽 편집이 없음
  docKeywords: null, // PDF Keywords(새 노트 종이 정보) — 쪽 편집 때 pdf.js 없이 다시 올리려고 기억 (null = 아직 모름)
  encrypted: false,
  zoom: 1,
  fitWidth: true,
  tool: 'pen',
  penColor: PEN_COLORS[0],
  hlColor: HL_COLORS[0],
  penSize: 1, // 펜 굵기 단계 (0 가늘게, 1 보통, 2 굵게)
  hlSize: 1, // 형광펜 굵기 단계 — 펜과 따로 기억
  tapeColor: TAPE_COLORS[0],
  tapeSize: 1,
  current: 0,
  selected: new Set(),
  undo: [],
  redo: [],
  docVersion: 0,
};
// 지금 도구(펜/형광펜)의 굵기 단계. 예전엔 펜·형광펜이 하나를 같이 썼음 → 예전 설정(prefs.sizeIdx)을 읽으면 지금 도구 쪽에 들어감
Object.defineProperty(S, 'sizeIdx', {
  get: () => (S.tool === 'hl' ? S.hlSize : S.tool === 'tape' ? S.tapeSize : S.penSize),
  set: (v) => { if (S.tool === 'hl') S.hlSize = v; else if (S.tool === 'tape') S.tapeSize = v; else S.penSize = v; },
  enumerable: false,
});

/** 저장해 둔 지금 색·굵기 읽기 (예전 형식 sizeIdx 하나 → 펜·형광펜 둘 다) */
export function readPrefs() {
  let p = {};
  p = ls.get('prefs', {}) || {};
  if (p.penColor) S.penColor = p.penColor;
  if (p.hlColor) S.hlColor = p.hlColor;
  const ok = (v) => v === 0 || v === 1 || v === 2;
  if (ok(p.sizeIdx)) { S.penSize = p.sizeIdx; S.hlSize = p.sizeIdx; }
  if (ok(p.penSize)) S.penSize = p.penSize;
  if (ok(p.hlSize)) S.hlSize = p.hlSize;
  if (p.tapeColor) S.tapeColor = p.tapeColor;
  if (ok(p.tapeSize)) S.tapeSize = p.tapeSize;
}
export function savePrefs() {
  try { localStorage.setItem('prefs', JSON.stringify({ penColor: S.penColor, hlColor: S.hlColor, penSize: S.penSize, hlSize: S.hlSize, tapeColor: S.tapeColor, tapeSize: S.tapeSize })); } catch {}
}

/** PDF 를 열 때: 기본값을 켜 두었으면 색·굵기·지우개를 기본값으로. 시작 도구를 돌려줌 (꺼져 있으면 null) */
export function applyInkDefaults() {
  const d = INK.def;
  if (!d || !d.on) return null;
  S.penColor = d.penColor; S.hlColor = d.hlColor;
  S.penSize = d.penSize; S.hlSize = d.hlSize;
  // 지우개 크기·부분 지우기는 덮어쓰지 않음 — 펜 칸·지우개 창에서 바꾼 값이 문서를 열 때마다 사라지던 것 (R1-4)
  if (d.penType) INK.penType = d.penType;
  saveInk();
  savePrefs();
  return d.tool === 'hl' ? 'hl' : 'pen';
}

const listeners = {};
export const on = (ev, fn) => ((listeners[ev] ||= []).push(fn));
export const emit = (ev, ...a) => (listeners[ev] || []).forEach((fn) => fn(...a));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg, isErr = false, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', isErr);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export async function busy(msg, fn) {
  const b = $('#busy');
  $('#busy-msg').textContent = msg;
  b.hidden = false;
  await new Promise((r) => setTimeout(r, 30));
  try { return await fn(); } finally { b.hidden = true; }
}

export const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- pdf.js ----------
// 큰 파일은 통째로 복사해 넘기지 않고 필요한 조각만 그때그때 넘김 (창마다 파일 크기만큼 메모리를 더 쓰지 않게)
const RANGE_MIN = 4e6;
class BytesRange extends pdfjsLib.PDFDataRangeTransport {
  constructor(bytes) { super(bytes.length, null); this.b = bytes; }
  requestDataRange(begin, end) {
    const chunk = this.b.slice(begin, Math.min(end, this.b.length));
    Promise.resolve().then(() => this.onDataRange(begin, chunk));
  }
}
// 아이패드 큰 파일: 통째로 읽지 않고 필요한 조각만 파일에서 (bytes.lazy = { length, read(b,e), all() })
class LazyRange extends pdfjsLib.PDFDataRangeTransport {
  constructor(f) { super(f.length, null); this.f = f; }
  requestDataRange(begin, end, tries = 0) {
    this.f.read(begin, Math.min(end, this.f.length)).then((c) => this.onDataRange(begin, c), (e) => {
      console.warn('range read', e);
      if (tries < 4) { setTimeout(() => this.requestDataRange(begin, end, tries + 1), 600 * (tries + 1)); return; } // iCloud 내려받는 중 등
      toast('파일을 읽지 못했어요 — 옮겼거나 아직 내려받는 중일 수 있어요. 다시 열어 보세요', true, 6000);
      // pdf.js 의 abort() 는 아무것도 안 해서 기다리던 열기가 끝나지 않음 → 직접 실패로 끝냄
      if (this.onFail) this.onFail(e);
    });
  }
}
/** 문서 전체 바이트 (쪽 편집·저장 때만 — 큰 파일은 이때 읽음) */
export async function docBytes(b = S.bytes) { return b && b.lazy ? b.all() : b; }
/** 암호 PDF 를 암호로 열기 (윈도우 등 기기 엔진이 없을 때 암호 푼 사본을 만들려고) — 틀리면 PasswordException */
export function loadPdfWithPassword(bytes, password) {
  return pdfjsLib.getDocument({ data: bytes.slice(), password, cMapUrl: V + 'cmaps/', cMapPacked: true, standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/', iccUrl: V + 'iccs/', isEvalSupported: false, enableXfa: false }).promise;
}
export async function loadPdf(bytes) {
  const lazy = !!(bytes && bytes.lazy);
  const big = lazy || bytes.length >= (globalThis.__rangeMin ?? RANGE_MIN);
  const range = big ? (lazy ? new LazyRange(bytes) : new BytesRange(bytes)) : null;
  const task = pdfjsLib.getDocument({
    ...(big
      ? { range, length: bytes.length, rangeChunkSize: (lazy && bytes.chunk) || 65536, disableAutoFetch: true, disableStream: true }
      : { data: bytes.slice() }),
    cMapUrl: V + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: V + 'standard_fonts/',
    wasmUrl: V + 'wasm/',
    iccUrl: V + 'iccs/',
    isEvalSupported: false,
    enableXfa: false,
    enableHWA: true,
  });
  if (!lazy) return task.promise;
  // 조각 읽기가 끝내 안 되면: 열기·쪽 크기 읽기를 기다리지 않고 실패로 (화면이 '여는 중'에 멈추지 않게)
  const failed = new Promise((_, rej) => { range.onFail = (e) => { rej(new Error('파일을 읽지 못했어요' + (e ? ' (' + String(e.message || e).slice(0, 60) + ')' : ''))); task.destroy().catch(() => {}); }; });
  failed.catch(() => {});
  const pdf = await Promise.race([task.promise, failed]);
  pdf.__failed = failed;
  return pdf;
}

/** page 를 canvas 에 그림. extra: getViewport 추가 옵션(offsetX 등) */
export function renderPage(page, canvas, scale, extra = {}) {
  const vp = page.getViewport({ scale, ...extra });
  const ctx = canvas.getContext('2d', { alpha: false });
  const task = page.render({ canvas, canvasContext: ctx, viewport: vp, background: '#ffffff' });
  return task;
}

/** 페이지를 회색조 이미지로 (문제 자동 찾기용) */
export async function pageGray(page, targetW = 900) {
  const vp1 = page.getViewport({ scale: 1 });
  const scale = targetW / vp1.width;
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  await renderPage(page, c, scale).promise;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const gray = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0;
  // 텍스트 위치
  const tc = await page.getTextContent();
  const texts = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const m = pdfjsLib.Util.transform(vp.transform, it.transform);
    const fh = Math.hypot(m[2], m[3]);
    texts.push({ str: it.str.trim(), x: m[4] / vp.width, y: (m[5] - fh) / vp.height, h: fh / vp.height });
  }
  return { gray, w: c.width, h: c.height, texts };
}

/** 페이지 글자 위치 (0..1 정규화) */
export async function pageText(page) {
  const vp = page.getViewport({ scale: 1 });
  return normalizeItems(await page.getTextContent(), vp, pdfjsLib.Util.transform);
}

/** 페이지를 이미지(JPEG)로 — 암호화 PDF 변환용 */
export async function pageImage(page, dpi = 220) {
  const scale = dpi / 72;
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  await renderPage(page, c, scale).promise;
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  const vp1 = page.getViewport({ scale: 1 });
  return { type: 'jpg', bytes: new Uint8Array(await blob.arrayBuffer()), Wd: vp1.width, Hd: vp1.height };
}

// ---------- 판서 그리기 ----------
/** map(nx,ny) → [px,py], diagPx: 화면상 페이지 대각선 길이 */
export function drawStroke(ctx, s, map, diagPx) {
  const pts = s.pts;
  if (!pts.length) return;
  if (s.tool === 'img') { drawOps(ctx, strokeOps(s, map, diagPx)); return; } // 사진·스티커
  ctx.save();
  // 칠판 모드(수업 모드 캔버스에 ctx.__chalk): 검정 펜은 분필 흰색, 색 펜은 밝게, 형광펜은 빛을 더하는 식으로
  const col = ctx.__chalk ? chalkInk(s.color) : s.color;
  ctx.fillStyle = col;
  ctx.strokeStyle = col;
  if (s.tool === 'tape') {
    s.__px = s.w * diagPx;
    drawTape(ctx, s, map);
    delete s.__px;
  } else if (s.tool === 'hl') {
    // 형광펜: 납작한 펜, 글자 위에 겹쳐도 글자가 보이게
    ctx.globalAlpha = ctx.__chalk ? 0.42 : ORDER.hlOver ? 0.45 : 0.38;
    ctx.globalCompositeOperation = ctx.__chalk ? 'screen' : ORDER.hlOver ? 'source-over' : 'multiply';
    ctx.lineCap = s.shape || s.cap === 'b' ? 'butt' : 'round';
    ctx.lineJoin = s.cap === 'b' ? 'miter' : 'round';
    ctx.lineWidth = Math.max(1, s.w * diagPx);
    const P = pts.map((p) => map(p[0], p[1]));
    ctx.beginPath();
    ctx.moveTo(P[0][0], P[0][1]);
    if (P.length === 1) ctx.lineTo(P[0][0] + 0.1, P[0][1]);
    for (let i = 1; i < P.length - 1; i++) {
      const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2;
      ctx.quadraticCurveTo(P[i][0], P[i][1], mx, my);
    }
    if (P.length > 1) ctx.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
    ctx.stroke();
  } else if (s.shape && pts.length > 1 && (s.pen === 'arrow' || s.pen === 'dash')) {
    drawOps(ctx, strokeOps(ctx.__chalk ? { ...s, color: col } : s, map, diagPx)); // 화살표·점선 펜으로 그린 도형 (칠판이면 분필 색)
  } else if (s.shape && pts.length > 1) {
    // 도형: 같은 굵기의 선으로, 꼭짓점은 뾰족하게 (외곽선 채우기는 모서리가 둥글어짐)
    const P = pts.map((p) => map(p[0], p[1]));
    ctx.lineWidth = Math.max(0.6, s.w * diagPx);
    // 함수 그래프(fn)는 열린 매끈한 곡선
    ctx.lineJoin = s.shape === 'fn' ? 'round' : 'miter';
    ctx.miterLimit = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]);
    if (s.shape !== 'line' && s.shape !== 'fn') ctx.closePath();
    ctx.stroke();
  } else {
    // 펜: 필압·속도에 따라 굵기가 변하는 외곽선을 채움
    // 점마다 원 + 사다리꼴 — 아이패드에서 쓰는 동안 보인 선과 같은 계산 (펜을 떼도 그대로)
    if (SPECIAL_PENS.has(s.pen)) { drawOps(ctx, strokeOps(ctx.__chalk ? { ...s, color: col } : s, map, diagPx)); ctx.restore(); return; } // 연필·점선·화살표
    const { P, R } = penDiscs(s, map, diagPx);
    if (P.length > 96 && s.tool !== 'hl' && !/rgba|hsla/i.test(String(col)) && !/^#[0-9a-f]{8}$/i.test(String(col)) && ctx.globalAlpha >= 0.999 && ctx.globalCompositeOperation === 'source-over') {
      // 긴 획: 한 경로로 채우면 점 수에 비해 훨씬 느려짐(5000점 1.6초) → 64점씩 (한 점 겹쳐) 나눠 채움 — 불투명이라 겹친 곳 티가 안 남 (11/25)
      const flat = P.flat();
      for (let k = 0; k < P.length - 1; k += 64) {
        const e = Math.min(P.length, k + 65);
        ctx.beginPath();
        discPath(ctx, flat.slice(k * 2, e * 2), R.slice(k, e));
        ctx.fill('nonzero');
      }
    } else if (P.length) {
      ctx.beginPath();
      discPath(ctx, P.flat(), R);
      ctx.fill('nonzero');
    }
  }
  ctx.restore();
}

export function drawStrokes(ctx, strokes, map, diagPx) {
  for (const s of inkOrder(strokes, { screen: true })) drawStroke(ctx, s, map, diagPx); // 형광펜 먼저, 나머지는 쓴 순서 (설정에 따라 테이프 맨 위)
}

export const currentColor = () => (S.tool === 'hl' ? S.hlColor : S.tool === 'tape' ? S.tapeColor : S.penColor);
export const currentWidth = () => S.tool === 'tape' ? INK.tapeW[S.tapeSize] || 0.022 : (S.tool === 'hl' ? INK.hlW : INK.penW)[S.sizeIdx] || (S.tool === 'hl' ? HL_SIZES : PEN_SIZES)[S.sizeIdx];

/** 테이프 한 줄: 붙어 있으면 불투명 띠(사선 무늬·톱니 끝), 떼어 있으면 아주 옅게 + 점선 테두리 (자리만 보이게) */
function drawTape(ctx, s, map) {
  // 펜처럼 그린 길 + 무늬 — 아이패드 네이티브 화면과 같은 명령(lib/inkops.mjs tapeOps)으로
  const diag = s.__px / (s.w || 1);
  drawOps(ctx, tapeOps(s, map, diag, ctx.__chalk ? chalkInk(s.color) : s.color));
}

// ---------- 실행 취소 / 변경 알림 ----------
/** 실행 취소 저장. page 를 주면 그 쪽 판서만 복사 (두꺼운 책에서 획마다 모든 쪽을 복사하면 느려서), 생략하면 문서 전체 */
/** 문서 전체 되돌리기 기록 한 칸 (쪽 크기·Keywords 도 같이 → 되돌릴 때 pdf.js 를 기다리지 않고 다시 올림) */
/** 쪽 판서 복사 — 사진·스티커 자료(src, 큰 글자)는 복사하지 않고 같이 씀 (글자는 바뀌지 않으므로). 되돌리기 기록이 획마다 사진을 통째로 복사하던 것 */
// 11/25: 획은 얕게 복사하고 점 배열(pts)은 같이 씀 — 확정한 획의 점은 그 자리에서 바뀌지 않음(옮기기·지우기는 새 배열을 만듦).
// 예전엔 획마다 쪽 전체를 깊이 복사해서 3000획 쪽에서 펜을 뗄 때마다 54ms, 되돌리기 60칸에 965MB 까지 쓸 수 있었음 → 0.2ms·17MB
export function clonePage(a) {
  if (!a || !Array.isArray(a.strokes)) return structuredClone(a);
  const { strokes, ...rest } = a;
  return { ...structuredClone(rest), strokes: strokes.map((s) => (s && s.tool === 'img' ? { ...s, pts: s.pts.map((p) => p.slice()) } : s ? { ...s } : s)) };
}
export function undoSnap() {
  return { bytes: S.bytes, ann: S.ann.map(clonePage), sizes: S.sizes.map((s) => ({ w: s.w, h: s.h })), kw: S.docKeywords };
}
export function pushUndoEntry(e) {
  S.undo.push(e);
  if (S.undo.length > 60) S.undo.shift();
  S.redo = [];
}
// 쪽 단위 기록(pages)은 dirty 와 상관없음 — dirty 는 bytes 로 계산 (B3)
export function pushUndo(page) {
  pushUndoEntry(page == null ? undoSnap() : { bytes: S.bytes, pages: { [page]: clonePage(S.ann[page]) } });
}

/** 판서 변경 후 호출 — 화면 다시 그리기 + 자동 저장 예약. pages 생략 시 전체 */
export function annChanged(pages) {
  // 0쪽(첫 쪽)도 그 쪽만 — 예전엔 0 이 거짓이라 첫 쪽에 쓸 때마다 '전체 바뀜'이 되어 모든 쪽을 다시 그리고 직렬화 캐시를 비웠음 (11/25)
  emit('ann', pages != null ? [].concat(pages) : null);
}
