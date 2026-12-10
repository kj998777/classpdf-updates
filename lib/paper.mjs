// 새 노트 종이·표지 (맥·윈도우·아이패드 공용, 순수 계산 + pdf-lib 로 쓰기)
// 종이 모양은 '그릴 것 목록'(선·점·네모·글자)으로 만들어서 같은 걸 미리보기(캔버스)와 PDF(벡터)에 씀
// 좌표: pt, 왼쪽 위 원점. 종이 정보는 PDF Keywords 에 'classpdf-paper:{…}' 로 넣어 '+ 쪽 추가' 때 같은 양식으로

export const MM = 72 / 25.4;
export const SIZES = [['a4', 'A4', 595.28, 841.89], ['b5', 'B5', 498.9, 708.66], ['letter', '레터', 612, 792], ['ipad', '아이패드 화면', 595, 852]];
export const KINDS = [
  ['blank', '무지'], ['lined', '줄'], ['grid', '모눈'], ['dot', '점'],
  ['cornell', '코넬 노트'], ['wrong', '오답노트'], ['vocab', '단어장 2단'],
  ['staff', '오선지'], ['tab', '기타 탭'],
];
export const GAPS = { narrow: '좁게', normal: '보통', wide: '넓게' };
export const LINE_COLORS = { gray: [0.78, 0.8, 0.84], blue: [0.6, 0.73, 0.92], light: [0.88, 0.89, 0.91], green: [0.62, 0.82, 0.72] };
export const BGS = { white: [1, 1, 1], cream: [0.988, 0.969, 0.925], dark: [0.15, 0.16, 0.18] };
export const COVER_COLORS = ['#2f4858', '#33658a', '#5FD3B0', '#f6ae2d', '#f26419', '#c0392b', '#8e5ea2', '#1d1d1f'];
export const COVER_STYLES = [['solid', '단색'], ['band', '띠'], ['stripe', '사선'], ['dots', '물방울'], ['frame', '테두리']];

/** 쪽 크기 (pt). size 'custom' 이면 spec.cw × spec.ch (mm) */
export function pageSize(size = 'a4', orient = 'p', custom) {
  let W, H;
  if (custom && custom.w && custom.h) ({ w: W, h: H } = custom);
  else if (size === 'custom' && custom && custom.cw && custom.ch) { W = custom.cw * MM; H = custom.ch * MM; }
  else { const s = SIZES.find(([k]) => k === size) || SIZES[0]; [W, H] = [s[2], s[3]]; }
  return orient === 'l' ? { W: Math.max(W, H), H: Math.min(W, H) } : orient === 'p' ? { W: Math.min(W, H), H: Math.max(W, H) } : { W, H };
}
/** 새 노트 spec → 쪽 크기 */
export const specSize = (spec) => pageSize(spec.size, spec.orient, spec.size === 'custom' ? { cw: spec.cw, ch: spec.ch } : null);
const gapMM = (kind, gap) => {
  const base = { lined: 8, grid: 5, dot: 5, cornell: 7.5, wrong: 7.5, vocab: 8 }[kind] || 8;
  return base * (gap === 'narrow' ? 0.78 : gap === 'wide' ? 1.3 : 1);
};
const hexRGB = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/**
 * 종이 그릴 것: { lines:[[x1,y1,x2,y2,w,c?]], dots:[[x,y,r]], rects:[[x,y,w,h,lw,r]], labels:[[text,x,y,size]] }
 * spec.opt (내 종이 — 모두 선택): gap(mm 간격) · lw(선 굵기 배) · top·bottom·side(여백 mm) · mline(왼쪽 세로선 true/false) · mlineAt(mm)
 *   · header(머리 칸 높이 mm, 0 = 없음) · cols(단 나누기 1~4) · dot(점 크기 배) · labels(false = 칸 이름 빼기)
 */
export function paperShapes(spec, W, H) {
  const kind = spec.kind || 'blank';
  const P = spec.opt || {};
  const num = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
  const g = (num(P.gap, 0) > 0 ? +P.gap : gapMM(kind, spec.gap)) * MM;
  const LW = Math.max(0.2, num(P.lw, 1));
  const lines = [], dots = [], rects = [], labels = [];
  const hl = (y, x0 = 0, x1 = W, w = 0.5, c) => lines.push([x0, y, x1, y, w * LW, c]);
  const vl = (x, y0 = 0, y1 = H, w = 0.5, c) => lines.push([x, y0, x, y1, w * LW, c]);
  const ruled = (x0, x1, y0, y1, step = g) => { for (let y = y0 + step; y <= y1 - 2; y += step) hl(y, x0, x1); };
  const lab = (...a) => { if (P.labels !== false) labels.push(a); };
  const side = num(P.side, kind === 'lined' || kind === 'vocab' ? 0 : kind === 'grid' || kind === 'dot' ? 8 : 12) * MM;
  const bottom = num(P.bottom, kind === 'grid' || kind === 'dot' ? 8 : 10) * MM;
  const header = num(P.header, 0) * MM;
  let top = num(P.top, { lined: 22, grid: 8, dot: 8, cornell: 28, vocab: 22, staff: 22, tab: 22, wrong: 16 }[kind] ?? 12) * MM;
  if (header > 0) { hl(header, 0, W, 1.1, 'ink'); top = Math.max(top, header); lab('제목 · 날짜', 12 * MM, Math.max(2 * MM, header / 2 - 2.5 * MM), 9); }
  const x0 = side, x1 = W - side, y1 = H - bottom;
  if (kind === 'lined') {
    ruled(x0, x1, top, y1);
    if (P.mline !== false) vl(num(P.mlineAt, 24) * MM, header > 0 ? header : 0, H, 0.7, 'accent');
  } else if (kind === 'grid') {
    for (let x = x0; x <= x1 + 0.1; x += g) vl(x, top, y1, 0.35);
    for (let y = top; y <= y1 + 0.1; y += g) hl(y, x0, x1, 0.35);
  } else if (kind === 'dot') {
    const r = 0.75 * num(P.dot, 1);
    for (let x = x0; x <= x1 + 0.1; x += g) for (let y = top; y <= y1 + 0.1; y += g) dots.push([x, y, r]);
  } else if (kind === 'cornell') {
    const cue = Math.min(62 * MM, W * 0.3), sum = H - 48 * MM;
    hl(top, 0, W, 1);
    vl(cue, top, sum, 1);
    hl(sum, 0, W, 1);
    ruled(cue, W - 8 * MM, top, sum);
    if (!(header > 0)) lab('제목 · 날짜', 12 * MM, 10 * MM, 9);
    lab('핵심어 · 질문', 6 * MM, top + 4 * MM, 8); lab('필기', cue + 4 * MM, top + 4 * MM, 8); lab('요약', 12 * MM, sum + 4 * MM, 9);
  } else if (kind === 'wrong') {
    const h = y1 - top;
    const b1 = top + h * 0.36, b2 = b1 + h * 0.44;
    rects.push([x0, top, x1 - x0, b1 - top - 4, 0.9 * LW, 8], [x0, b1, x1 - x0, b2 - b1 - 4, 0.9 * LW, 8], [x0, b2, x1 - x0, top + h - b2, 0.9 * LW, 8]);
    ruled(x0 + 4 * MM, x1 - 4 * MM, b1 + 6 * MM, b2 - 6 * MM);
    lab('문제 (붙이거나 옮겨 쓰기)', x0 + 4 * MM, top + 4 * MM, 9); lab('내 풀이 · 바른 풀이', x0 + 4 * MM, b1 + 4 * MM, 9); lab('틀린 까닭 · 핵심 개념', x0 + 4 * MM, b2 + 4 * MM, 9);
    if (!(header > 0)) lab('날짜        단원        출처', x0, 6 * MM, 8);
  } else if (kind === 'vocab') {
    const split = W * 0.42;
    hl(top, 0, W, 1);
    vl(split, top, y1, 0.8, 'accent');
    ruled(x0, x1, top, y1);
    lab('단어', 12 * MM, top - 7 * MM, 10); lab('뜻 · 예문', split + 4 * MM, top - 7 * MM, 10);
  } else if (kind === 'staff' || kind === 'tab') {
    const n = kind === 'staff' ? 5 : 6;
    const lg = num(P.gap, 0) > 0 ? +P.gap * MM : (kind === 'staff' ? 2 : 2.6) * MM * (spec.gap === 'narrow' ? 0.85 : spec.gap === 'wide' ? 1.2 : 1);
    const block = lg * (n - 1), sp = num(P.staffGap, kind === 'staff' ? 11 : 13) * MM;
    const sx0 = Math.max(side, 14 * MM), sx1 = W - Math.max(side, 14 * MM);
    for (let y = top; y + block <= y1 - 4 * MM; y += block + sp) {
      for (let k = 0; k < n; k++) hl(y + k * lg, sx0, sx1, 0.6, 'ink');
      vl(sx0, y, y + block, 0.8, 'ink'); vl(sx1, y, y + block, 0.8, 'ink');
      if (kind === 'tab') { lab('T', sx0 + 1.6 * MM, y + 0.2 * lg, lg * 1.05); lab('A', sx0 + 1.6 * MM, y + 1.9 * lg, lg * 1.05); lab('B', sx0 + 1.6 * MM, y + 3.6 * lg, lg * 1.05); }
    }
  }
  // 단 나누기: 여백 사이를 n 칸으로 세로선
  const cols = Math.max(1, Math.min(4, Math.round(num(P.cols, 1))));
  for (let k = 1; k < cols; k++) vl(x0 + ((x1 - x0) * k) / cols, top, y1, 0.8, 'ink');
  return { lines, dots, rects, labels };
}

/** 선 색 (rgb 0..1). 검은 종이면 밝게 */
export function lineRGB(spec) {
  const P = spec.opt || {};
  const c = hexRGB(P.color) || LINE_COLORS[spec.color] || LINE_COLORS.gray;
  return spec.bg === 'dark' && !hexRGB(P.color) ? c.map((v) => 0.25 + v * 0.35) : c;
}
export const bgRGB = (spec) => hexRGB((spec.opt || {}).bg) || BGS[spec.bg] || BGS.white;
const darkBg = (spec) => { const b = bgRGB(spec); return 0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2] < 0.45; };
const ACCENT = [0.93, 0.55, 0.55];
const INKC = [0.35, 0.37, 0.4];
function rgbOf(spec, c) {
  const P = spec.opt || {};
  if (c === 'accent') return hexRGB(P.accent) || (darkBg(spec) ? [0.75, 0.42, 0.42] : ACCENT);
  if (c === 'ink') return hexRGB(P.ink) || (darkBg(spec) ? [0.62, 0.64, 0.68] : INKC);
  return lineRGB(spec);
}

/** 미리보기·표지용: 캔버스에 종이 그리기 (k = px/pt) */
export function drawPaperCanvas(ctx, spec, W, H, k) {
  const bg = bgRGB(spec);
  ctx.fillStyle = `rgb(${bg.map((v) => Math.round(v * 255)).join(',')})`;
  ctx.fillRect(0, 0, W * k, H * k);
  const sh = paperShapes(spec, W, H);
  const css = (c) => `rgb(${rgbOf(spec, c).map((v) => Math.round(v * 255)).join(',')})`;
  for (const [x1, y1, x2, y2, w, c] of sh.lines) { ctx.strokeStyle = css(c); ctx.lineWidth = Math.max(0.5, w * k); ctx.beginPath(); ctx.moveTo(x1 * k, y1 * k); ctx.lineTo(x2 * k, y2 * k); ctx.stroke(); }
  ctx.fillStyle = css();
  for (const [x, y, r] of sh.dots) { ctx.beginPath(); ctx.arc(x * k, y * k, Math.max(0.6, r * k), 0, Math.PI * 2); ctx.fill(); }
  for (const [x, y, w, h, lw, r] of sh.rects) { ctx.strokeStyle = css('ink'); ctx.lineWidth = Math.max(0.5, lw * k); ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x * k, y * k, w * k, h * k, r * k) : ctx.rect(x * k, y * k, w * k, h * k); ctx.stroke(); }
  ctx.fillStyle = css('ink');
  for (const [t, x, y, s] of sh.labels) { ctx.font = `600 ${s * k}px system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`; ctx.textBaseline = 'top'; ctx.fillText(t, x * k, y * k); }
}

/** 표지: 캔버스에 그리기 */
export function drawCoverCanvas(ctx, cover, W, H, k) {
  const col = cover.color || COVER_COLORS[0];
  const w = W * k, h = H * k;
  const light = (() => { const n = parseInt(col.slice(1), 16); const L = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return L > 0.62; })();
  const fg = light ? '#1d1d1f' : '#ffffff';
  ctx.fillStyle = cover.style === 'frame' || cover.style === 'band' ? '#fbf8f1' : col;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  if (cover.style === 'stripe') { ctx.strokeStyle = light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.12)'; ctx.lineWidth = 14 * k; for (let x = -h; x < w; x += 36 * k) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke(); } }
  if (cover.style === 'dots') { ctx.fillStyle = light ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.14)'; for (let y = 18 * k; y < h; y += 30 * k) for (let x = ((y / (30 * k)) % 2 ? 15 : 0) * k + 15 * k; x < w; x += 30 * k) { ctx.beginPath(); ctx.arc(x, y, 5 * k, 0, Math.PI * 2); ctx.fill(); } }
  if (cover.style === 'band') { ctx.fillStyle = col; ctx.fillRect(0, h * 0.62, w, h * 0.38); ctx.fillRect(0, 0, w, h * 0.05); }
  if (cover.style === 'frame') { ctx.strokeStyle = col; ctx.lineWidth = 10 * k; ctx.strokeRect(22 * k, 22 * k, w - 44 * k, h - 44 * k); ctx.lineWidth = 2 * k; ctx.strokeRect(36 * k, 36 * k, w - 72 * k, h - 72 * k); }
  ctx.restore();
  // 제목
  const title = String(cover.title || '').trim();
  if (title) {
    const onBand = cover.style === 'band';
    const tx = 48 * k, ty = onBand ? h * 0.68 : cover.style === 'frame' ? h * 0.38 : h * 0.3;
    ctx.fillStyle = cover.style === 'frame' ? '#1d1d1f' : onBand ? fg : fg;
    if (cover.style === 'frame') ctx.fillStyle = col;
    if (!onBand && cover.style !== 'frame') { ctx.fillStyle = light ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.92)'; ctx.fillRect(tx - 14 * k, ty - 14 * k, w - 2 * tx + 28 * k, 92 * k); ctx.fillStyle = '#1d1d1f'; }
    let fs = 40 * k;
    ctx.textBaseline = 'top';
    const font = (s) => `700 ${s}px system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
    ctx.font = font(fs);
    while (ctx.measureText(title).width > w - 2 * tx && fs > 14 * k) { fs -= 2 * k; ctx.font = font(fs); }
    ctx.fillText(title, tx, ty + (64 * k - fs) / 2);
    if (cover.sub) { ctx.font = `500 ${15 * k}px system-ui, sans-serif`; ctx.globalAlpha = 0.75; ctx.fillText(String(cover.sub), tx, ty + 70 * k); ctx.globalAlpha = 1; }
  }
}

const KW = 'classpdf-paper:';
/** PDF 안 종이 정보 읽기 (pdf.js info.Keywords 또는 pdf-lib getKeywords) */
export function readPaperSpec(keywords) {
  const s = String(keywords || '');
  const i = s.indexOf(KW);
  if (i < 0) return null;
  try { return JSON.parse(s.slice(i + KW.length).split('\n')[0]); } catch { return null; }
}
const specOnly = (spec) => { const o = { kind: spec.kind, size: spec.size, orient: spec.orient, gap: spec.gap, color: spec.color, bg: spec.bg }; if (spec.opt) o.opt = spec.opt; if (spec.size === 'custom') { o.cw = spec.cw; o.ch = spec.ch; } if (spec.preset) o.preset = spec.preset; if (spec.tpl) { o.tpl = spec.tpl; o.tplPage = spec.tplPage || 0; } if (spec.W) { o.W = spec.W; o.H = spec.H; } return o; };

/** pdf-lib 쪽 하나에 종이 그리기. labelImg(text, sizePt, rgb) → 미리 넣은 PNG 이미지 {img, w, h} (글자는 그림으로 — 한글 글꼴을 PDF 에 안 넣으려고) */
export async function drawPaperPdf(L, doc, page, spec, W, H, labelImg, tplPage) {
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: L.rgb(...bgRGB(spec)) });
  if (tplPage) { page.drawPage(tplPage, { x: 0, y: 0, width: W, height: H }); return; }
  const sh = paperShapes(spec, W, H);
  const C = (c) => L.rgb(...rgbOf(spec, c));
  for (const [x1, y1, x2, y2, w, c] of sh.lines) page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: w, color: C(c) });
  for (const [x, y, r] of sh.dots) page.drawCircle({ x, y: H - y, size: r, color: C() });
  for (const [x, y, w, h, lw] of sh.rects) page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderWidth: lw, borderColor: C('ink') });
  if (labelImg) for (const [t, x, y, s] of sh.labels) { const im = await labelImg(t, s, rgbOf(spec, 'ink')); if (im) page.drawImage(im.img, { x, y: H - y - im.h, width: im.w, height: im.h }); }
}

/**
 * 새 노트 PDF. spec: { kind, size, orient, gap, color, bg, pages, tpl?, cover?: { style, color, title, sub } }
 * opts: { tplBytes, coverPng(Uint8Array), labelPng(text, sizePt, rgb) → { bytes, w, h }(pt) }
 */
export async function buildNote(L, spec, opts = {}) {
  const doc = await L.PDFDocument.create();
  let tpl = null, W, H;
  if (spec.tpl && opts.tplBytes) {
    const src = await L.PDFDocument.load(opts.tplBytes, { ignoreEncryption: true });
    const p = src.getPage(Math.min(src.getPageCount() - 1, spec.tplPage || 0));
    [tpl] = await doc.embedPages([p]);
    ({ width: W, height: H } = p.getSize());
  } else ({ W, H } = specSize(spec));
  const cache = new Map();
  const labelImg = opts.labelPng ? async (t, s, rgb) => {
    const key = t + '|' + s + '|' + rgb;
    if (!cache.has(key)) { const r = await opts.labelPng(t, s, rgb); cache.set(key, r ? { img: await doc.embedPng(r.bytes), w: r.w, h: r.h } : null); }
    return cache.get(key);
  } : null;
  if (spec.cover && opts.coverPng) {
    const img = await doc.embedPng(opts.coverPng);
    const cp = doc.addPage([W, H]);
    cp.drawImage(img, { x: 0, y: 0, width: W, height: H });
  }
  for (let i = 0; i < Math.max(1, spec.pages || 1); i++) await drawPaperPdf(L, doc, doc.addPage([W, H]), spec, W, H, labelImg, tpl);
  doc.setKeywords([KW + JSON.stringify({ ...specOnly(spec), W, H })]);
  doc.setTitle(String((spec.cover && spec.cover.title) || spec.title || '새 노트'));
  doc.setCreator('잉크오버');
  return doc.save({ useObjectStreams: true });
}

/** 기존 노트 afterIndex 뒤에 같은 종이로 n쪽 */
export async function insertPaper(L, bytes, afterIndex, spec, opts = {}, n = 1) {
  const doc = await L.PDFDocument.load(bytes, { ignoreEncryption: true });
  let tpl = null, W = spec.W, H = spec.H;
  if (spec.tpl && opts.tplBytes) {
    const src = await L.PDFDocument.load(opts.tplBytes, { ignoreEncryption: true });
    const p = src.getPage(Math.min(src.getPageCount() - 1, spec.tplPage || 0));
    [tpl] = await doc.embedPages([p]);
    ({ width: W, height: H } = p.getSize());
  }
  if (!W || !H) { const ref = doc.getPage(Math.max(0, Math.min(afterIndex, doc.getPageCount() - 1))); ({ width: W, height: H } = ref.getSize()); }
  const cache = new Map();
  const labelImg = opts.labelPng ? async (t, s, rgb) => {
    const key = t + '|' + s;
    if (!cache.has(key)) { const r = await opts.labelPng(t, s, rgb); cache.set(key, r ? { img: await doc.embedPng(r.bytes), w: r.w, h: r.h } : null); }
    return cache.get(key);
  } : null;
  for (let k = 0; k < n; k++) await drawPaperPdf(L, doc, doc.insertPage(afterIndex + 1 + k, [W, H]), spec, W, H, labelImg, tpl);
  return doc.save({ useObjectStreams: true });
}
