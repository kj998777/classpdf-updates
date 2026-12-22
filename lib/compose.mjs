// PDF 생성: 판서 합치기, 용지 크기 맞춤(A4/B4…), 2면 모아찍기, 페이지 편집
// pdf-lib 를 인자로 받아서 브라우저(앱)와 Node(테스트) 양쪽에서 같은 코드를 씀.
import { mm2pt, PAPERS } from './papers.mjs';
import { tapeOutline, tapeRegion, outlineToSvgPath, penDiscs, inkOrder, arrowHead, ORDER } from './ink.mjs';

// pdf-lib 은 기본으로 객체 100개 읽을 때마다·50개 쓸 때마다 setTimeout(0) 으로 쉬어 감.
// 뒤에 있는(안 보이는) 창에서는 브라우저가 이런 타이머를 1초~1분에 한 번으로 늦춰서, 큰 PDF 묶음 인쇄가 수십 분 걸렸음 → 쉬지 않고 한 번에
const LOAD_OPTS = { ignoreEncryption: true, updateMetadata: false, parseSpeed: Infinity };
// useObjectStreams: false — 객체 스트림으로 묶어 쓰면 큰 PDF 저장이 열 배 넘게 느림(46MB·30쪽: 6.4초 → 0.5초), 크기는 거의 같음
export const SAVE_OPTS = { objectsPerTick: Infinity, useObjectStreams: false };

/**
 * 내용 스트림(Contents)이 없거나 깨진 페이지(빈 페이지 등)에 빈 스트림을 넣어 줌.
 * pdf-lib 의 embedPage 가 "Can't embed page with missing Contents" 로 실패하는 것 방지.
 */
export function ensureContents(L, doc) {
  for (const page of doc.getPages()) {
    let ok = false;
    try { ok = !!page.node.normalizedEntries().Contents; } catch { ok = false; }
    if (!ok) {
      const stream = doc.context.flateStream('');
      page.node.set(L.PDFName.of('Contents'), doc.context.obj([doc.context.register(stream)]));
    }
  }
}

export function hexToRgb(L, hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0;
  return L.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** 페이지의 회전·크롭 정보와 "보이는 방향" 크기(pt) */
export function pageInfo(page) {
  const rot = (((page.getRotation().angle % 360) + 360) % 360);
  const c = page.getCropBox();
  const swap = rot === 90 || rot === 270;
  return { rot, crop: c, Wd: swap ? c.height : c.width, Hd: swap ? c.width : c.height };
}

/**
 * 보이는 방향 좌표계(왼쪽 아래 원점, 위로 y, 단위 pt) → 원본 페이지 사용자 좌표계 행렬
 * (회전된 원본 페이지에 판서를 그대로 얹을 때 사용)
 */
export function displayToUserMatrix(info) {
  const { rot, crop } = info;
  const { x: cx, y: cy, width: w, height: h } = crop;
  switch (rot) {
    case 90: return [0, 1, -1, 0, cx + w, cy];
    case 180: return [-1, 0, 0, -1, cx + w, cy + h];
    case 270: return [0, -1, 1, 0, cx, cy + h];
    default: return [1, 0, 0, 1, cx, cy];
  }
}

// ---------- 사진·스티커 (획 { tool:'img', src:'data:image/…', iid, pts:[왼위,오른위,오른아래,왼아래] }) ----------
const b64Bytes = (src) => { const i = src.indexOf(','); const bin = atob(src.slice(i + 1)); const u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); return u; };
/** 이 문서(doc)에 판서 속 사진을 미리 넣어 둠 (같은 사진은 한 번) — drawAnnotations 가 page.doc 에서 꺼내 씀 */
export async function prepareAnnImages(L, doc, ann) {
  const map = doc.__annImgs || (doc.__annImgs = new Map());
  for (const pa of ann || []) for (const s of (pa && pa.strokes) || []) {
    if (!s || s.tool !== 'img' || !s.src) continue;
    const key = s.iid || s.src.length + ':' + s.src.slice(-64);
    if (map.has(key)) continue;
    try {
      const bytes = b64Bytes(s.src);
      map.set(key, bytes[0] === 0x89 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes));
    } catch { map.set(key, null); }
  }
  return map;
}
function drawImgStroke(L, page, s, Wd, Hd) {
  const map = page.doc && page.doc.__annImgs;
  const im = map && map.get(s.iid || s.src.length + ':' + s.src.slice(-64));
  if (!im || !s.pts || s.pts.length < 4) return;
  // 보이는 방향 pt (위가 Hd): 왼위 TL, 오른위 TR, 왼아래 BL → 그림 단위 정사각형(아래가 0)을 BL 원점·TR-TL 가로축·TL-BL 세로축으로
  const P = s.pts.map(([x, y]) => [x * Wd, Hd - y * Hd]);
  const [TL, TR, , BL] = P;
  const name = page.node.newXObject('Image', im.ref);
  page.pushOperators(
    L.pushGraphicsState(),
    L.concatTransformationMatrix(TR[0] - TL[0], TR[1] - TL[1], TL[0] - BL[0], TL[1] - BL[1], BL[0], BL[1]),
    L.drawObject(name),
    L.popGraphicsState(),
  );
}

/** 한 페이지의 판서(획·가림막)를 page 위에 그림. matrix: 보이는방향(pt) → page 좌표 */
export function drawAnnotations(L, page, pa, Wd, Hd, matrix, { includeInk = true, whiteoutCovers = false, whiteTape = whiteoutCovers } = {}) {
  if (!pa) return;
  // (12/14) 인쇄의 '가린 곳 흰색으로(학생용)'는 붙어 있는 테이프에도(whiteTape) — 필기를 빼고 인쇄해도 테이프 자리는 흰 칸으로. 내보내기는 예전대로(whiteTape:false)
  const strokes = includeInk ? pa.strokes || [] : whiteTape ? (pa.strokes || []).filter((s) => s && s.tool === 'tape') : [];
  const covers = whiteoutCovers ? pa.covers || [] : [];
  if (!strokes.length && !covers.length) return;
  const diag = Math.hypot(Wd, Hd);
  page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(...matrix), L.setLineJoin(L.LineJoinStyle.Round));
  for (const c of covers) {
    page.drawRectangle({ x: c.x * Wd, y: Hd - (c.y + c.h) * Hd, width: c.w * Wd, height: c.h * Hd, color: L.rgb(1, 1, 1) });
  }
  // 형광펜을 먼저, 펜을 위에
  const ordered = inkOrder(strokes);
  for (const s of ordered) {
    if (!s.pts || !s.pts.length) continue;
    if (s.tool === 'img') { drawImgStroke(L, page, s, Wd, Hd); continue; }
    if (s.tool === 'tape') {
      // 붙어 있는 테이프는 그 자리를 가림 (뗀 테이프는 안 나감)
      if (s.open) continue;
      // 지나간 길의 합집합 (겹친 곳 구멍 없이, 고리 안 구멍은 비움)
      let loops = null;
      try { loops = tapeRegion(s, (x, y) => [x * Wd, y * Hd], diag); } catch { loops = null; }
      const tapeCol = whiteTape ? L.rgb(1, 1, 1) : hexToRgb(L, s.color), tapeOp = whiteTape ? 1 : +s.ta || 1; // 학생용: 흰색으로 완전히 가림
      if (loops && loops.length) page.drawSvgPath(loops.map((Lp) => Lp.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z').join(' '), { x: 0, y: Hd, color: tapeCol, borderWidth: 0, opacity: tapeOp });
      else { const poly = tapeOutline(s, (x, y) => [x * Wd, y * Hd], diag); if (poly.length > 2) page.drawSvgPath(outlineToSvgPath(poly), { x: 0, y: Hd, color: tapeCol, borderWidth: 0, opacity: tapeOp }); }
      continue;
    }
    if (s.tool !== 'hl' && !s.shape && s.pen === 'dash' && s.pts.length > 1) {
      // 점선 펜
      const w = Math.max(0.8, s.w * diag);
      const d = s.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * Wd).toFixed(2)} ${(y * Hd).toFixed(2)}`).join(' ');
      page.drawSvgPath(d, { x: 0, y: Hd, borderColor: hexToRgb(L, s.color), borderWidth: w, borderLineCap: L.LineCapStyle.Round, borderDashArray: [Math.max(2, w * 1.6), Math.max(3, w * 2.4)] });
      continue;
    }
    if (s.tool !== 'hl' && !s.shape) {
      // 펜: 화면과 같은 굵기 변화(필압·펜 종류)를 외곽선으로 채움 (연필은 옅게, 화살표는 끝에 촉)
      const full = penDiscs(s, (x, y) => [x * Wd, y * Hd], diag);
      const { P, R } = thinDiscs(full);
      if (P.length) {
        // 내용 스트림 글을 바로 만들어 끼움 (pdf-lib 그리기보다 수십 배 빠르고 메모리도 적게 씀). 연필(옅게)은 획마다 '투명 묶음'에 담아 묶음째 옅게
        if (s.pen === 'pencil') drawPencil(L, page, P, R, Hd, s.color);
        else page.pushOperators(rawOp(L, penStream(P, R, Hd, s.color)));
        if (s.pen === 'arrow') { const hd = arrowHead(full.P, Math.max(0.8, s.w * diag)); if (hd) page.drawSvgPath(`M${hd.map(([x, y]) => x.toFixed(2) + ' ' + y.toFixed(2)).join(' L')} Z`, { x: 0, y: Hd, color: hexToRgb(L, s.color), borderWidth: 0 }); }
        continue;
      }
    }
    const pts = s.pts.length === 1 ? [s.pts[0], s.pts[0]] : s.pts;
    const closedShape = s.shape && s.shape !== 'line' && s.shape !== 'fn';
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * Wd).toFixed(2)} ${(y * Hd).toFixed(2)}`).join(' ') + (closedShape ? ' Z' : '');
    const hl = s.tool === 'hl';
    const hlOverOn = !!ORDER.hlOver; // 화면의 '형광펜 덮기' 설정과 같게
    // 도형은 꼭짓점을 뾰족하게 (화면과 같게)
    const miter = s.shape && s.shape !== 'fn';
    if (miter) page.pushOperators(L.setLineJoin(L.LineJoinStyle.Miter));
    page.drawSvgPath(d, {
      x: 0,
      y: Hd,
      borderColor: hexToRgb(L, s.color),
      borderWidth: Math.max(0.2, s.w * diag),
      borderOpacity: hl ? (hlOverOn ? 0.45 : 0.38) : 1,
      borderLineCap: hl && (s.shape || s.cap === 'b') ? L.LineCapStyle.Butt : L.LineCapStyle.Round,
      ...(hl && !hlOverOn && L.BlendMode ? { blendMode: L.BlendMode.Multiply } : {}),
      ...(!hl && s.pen === 'dash' ? { borderDashArray: [Math.max(2, s.w * diag * 1.6), Math.max(3, s.w * diag * 2.4)] } : {}),
    });
    if (miter) page.pushOperators(L.setLineJoin(L.LineJoinStyle.Round));
    // 화살표 펜으로 그은 곧은 선·곡선: 끝에 촉 (화면과 같게)
    if (!hl && s.pen === 'arrow' && (s.shape === 'line' || s.shape === 'fn') && pts.length > 1) {
      const P2 = pts.map(([x, y]) => [x * Wd, y * Hd]);
      const hd = arrowHead(P2, Math.max(0.8, s.w * diag));
      if (hd) page.drawSvgPath(`M${hd.map(([x, y]) => x.toFixed(2) + ' ' + y.toFixed(2)).join(' L')} Z`, { x: 0, y: Hd, color: hexToRgb(L, s.color), borderWidth: 0 });
    }
  }
  page.pushOperators(L.popGraphicsState());
}

/** 원본 페이지 크기 그대로, 판서를 합친 PDF (텍스트·벡터 유지) */
export async function flattenToOriginal(L, bytes, ann, opts = {}) {
  const doc = await L.PDFDocument.load(bytes, LOAD_OPTS);
  ensureContents(L, doc);
  if (opts.includeInk !== false) await prepareAnnImages(L, doc, ann);
  doc.getPages().forEach((page, i) => {
    const info = pageInfo(page);
    drawAnnotations(L, page, ann[i], info.Wd, info.Hd, displayToUserMatrix(info), opts);
  });
  return doc.save(SAVE_OPTS);
}

/** 시트(용지) 위 상자 안에 원본 페이지를 회전 반영해 그리고 판서 얹기 */
function placePage(L, sheet, embedded, info, box, pa, opts) {
  const { rot, crop } = info;
  const s = box.scale;
  const X = box.x, Y = box.y; // 보이는 방향 상자의 왼쪽 아래
  const w = crop.width, h = crop.height;
  let pos;
  switch (rot) {
    case 90: pos = { x: X, y: Y + w * s, rotate: L.degrees(-90) }; break;
    case 180: pos = { x: X + w * s, y: Y + h * s, rotate: L.degrees(180) }; break;
    case 270: pos = { x: X + h * s, y: Y, rotate: L.degrees(90) }; break;
    default: pos = { x: X, y: Y, rotate: L.degrees(0) };
  }
  sheet.drawPage(embedded, { ...pos, xScale: s, yScale: s });
  drawAnnotations(L, sheet, pa, info.Wd, info.Hd, [s, 0, 0, s, X, Y], opts);
}

/**
 * 용지에 맞춰 다시 배치한 인쇄용 PDF
 * opts: { paper:'A4'|'B4'|..., orientation:'auto'|'portrait'|'landscape', nUp:1|2,
 *         marginMm, fit:'fit'|'actual', pages:[0-based], includeInk, whiteoutCovers }
 * 반환: { bytes, sheetMm:{w,h} (첫 장 기준), sheets }
 */
export async function composeSheets(L, bytes, ann, opts) {
  const src = await L.PDFDocument.load(bytes, LOAD_OPTS);
  ensureContents(L, src);
  const out = await L.PDFDocument.create();
  if (opts.includeInk !== false) await prepareAnnImages(L, out, ann);
  const paper = PAPERS[opts.paper] || PAPERS.A4;
  const margin = mm2pt(opts.marginMm ?? 8);
  const nUp = opts.nUp === 2 ? 2 : 1;
  const srcPages = src.getPages();
  const indices = (opts.pages && opts.pages.length ? opts.pages : srcPages.map((_, i) => i)).filter(
    (i) => i >= 0 && i < srcPages.length
  );

  const groups = [];
  for (let i = 0; i < indices.length; i += nUp) groups.push(indices.slice(i, i + nUp));

  let firstSheetMm = null;
  for (const group of groups) {
    const infos = group.map((i) => pageInfo(srcPages[i]));
    const firstLandscape = infos[0].Wd > infos[0].Hd;
    // 용지 방향 결정
    let landscape;
    if (opts.orientation === 'portrait') landscape = false;
    else if (opts.orientation === 'landscape') landscape = true;
    else landscape = nUp === 1 ? firstLandscape : !firstLandscape;
    const SW = mm2pt(landscape ? paper.h : paper.w);
    const SH = mm2pt(landscape ? paper.w : paper.h);
    if (!firstSheetMm) firstSheetMm = { w: landscape ? paper.h : paper.w, h: landscape ? paper.w : paper.h };
    const sheet = out.addPage([SW, SH]);

    // 칸 나누기
    const cw = SW - 2 * margin, ch = SH - 2 * margin;
    let cells;
    if (nUp === 1) cells = [{ x: margin, y: margin, w: cw, h: ch }];
    else if (SW >= SH) {
      const gw = (cw - margin) / 2;
      cells = [{ x: margin, y: margin, w: gw, h: ch }, { x: margin + gw + margin, y: margin, w: gw, h: ch }];
    } else {
      const gh = (ch - margin) / 2;
      cells = [{ x: margin, y: margin + gh + margin, w: cw, h: gh }, { x: margin, y: margin, w: cw, h: gh }];
    }

    for (let k = 0; k < group.length; k++) {
      const i = group[k];
      const info = infos[k];
      const cell = cells[k];
      let scale = Math.min(cell.w / info.Wd, cell.h / info.Hd);
      if (opts.fit === 'actual') scale = Math.min(1, scale);
      const bw = info.Wd * scale, bh = info.Hd * scale;
      const box = { x: cell.x + (cell.w - bw) / 2, y: cell.y + (cell.h - bh) / 2, scale };
      const c = info.crop;
      const embedded = await out.embedPage(srcPages[i], {
        left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height,
      });
      placePage(L, sheet, embedded, info, box, ann[i], opts);
    }
  }
  return { bytes: await out.save(SAVE_OPTS), sheetMm: firstSheetMm, sheets: groups.length };
}

// ---------------- 페이지 편집 ----------------

export async function isEncrypted(L, bytes) {
  const doc = await L.PDFDocument.load(bytes, LOAD_OPTS);
  return doc.isEncrypted;
}

/** 지정 페이지들을 시계방향 deg 만큼 회전 */
export async function rotatePages(L, bytes, indices, deg) {
  const doc = await L.PDFDocument.load(bytes, LOAD_OPTS);
  for (const i of indices) {
    const p = doc.getPage(i);
    const cur = p.getRotation().angle;
    p.setRotation(L.degrees((((cur + deg) % 360) + 360) % 360));
  }
  return doc.save(SAVE_OPTS);
}

/** order 순서대로 페이지를 담은 새 PDF (삭제·순서변경·추출 공용) */
// 문서 안 링크(목차 → 쪽 등)와 주석의 /P(자기 쪽): pdf-lib copyPages 는 그 쪽 참조를 따라가 쪽을 통째로 또 복사함
// → 지운 쪽 내용이 고아 객체로 파일에 남고, 남은 링크도 쪽 목록에 없는 고아 쪽을 가리켰음 (11/25 검토).
// 복사 전에 원본(버리는 사본)에서 쪽 참조를 떼고 '새 몇 번째 쪽' 표시만 남겼다가, 복사 뒤 새 쪽 참조로 다시 이음.
// 지운 쪽으로 가는 링크는 뺌 (링크가 아닌 주석은 이동 동작만 뺌). 웹 링크(URI)·이름 붙은 목적지는 그대로
const MK_D = '__ioDest', MK_P = '__ioPage';
function unhookPageRefs(L, src, order) {
  const { PDFName, PDFArray, PDFDict, PDFRef, PDFNumber, PDFNull } = L;
  const N = (s) => PDFName.of(s);
  const ctx = src.context, pages = src.getPages();
  const at = new Map(); // 원본 쪽 참조 → 새 문서 몇 번째 쪽 (처음 나온 자리)
  order.forEach((i, k) => { const r = pages[i] && pages[i].ref; if (r && !at.has(r.toString())) at.set(r.toString(), k); });
  for (const i of new Set(order)) {
    const node = pages[i] && pages[i].node;
    const arr = node && node.lookup(N('Annots'));
    if (!(arr instanceof PDFArray)) continue;
    const keep = [];
    let dropped = false;
    for (const item of arr.asArray()) {
      const a = ctx.lookup(item);
      if (!(a instanceof PDFDict)) { keep.push(item); continue; }
      const P = a.get(N('P'));
      if (P instanceof PDFRef) { a.delete(N('P')); const k = at.get(P.toString()); if (k !== undefined) a.set(N(MK_P), PDFNumber.of(k)); }
      let holder = a, key = N('Dest'), d = a.lookup(N('Dest'));
      if (d === undefined) {
        const A = a.lookup(N('A'));
        if (A instanceof PDFDict && A.lookup(N('S')) === N('GoTo')) { holder = A; key = N('D'); d = A.lookup(N('D')); }
      }
      if (d instanceof PDFArray && d.size() && d.get(0) instanceof PDFRef) {
        const k = at.get(d.get(0).toString());
        if (k === undefined) { // 지운 쪽으로 가는 것
          if (a.lookup(N('Subtype')) === N('Link')) { dropped = true; continue; }
          a.delete(holder === a ? N('Dest') : N('A'));
        } else {
          const nd = d.clone(); nd.set(0, PDFNull);
          holder.set(key, nd); holder.set(N(MK_D), PDFNumber.of(k));
        }
      }
      keep.push(item);
    }
    if (dropped) node.set(N('Annots'), ctx.obj(keep));
  }
}
function rehookPageRefs(L, out) {
  const { PDFName, PDFArray, PDFDict, PDFNumber } = L;
  const N = (s) => PDFName.of(s);
  const ctx = out.context, pages = out.getPages();
  for (const pg of pages) {
    const arr = pg.node.lookup(N('Annots'));
    if (!(arr instanceof PDFArray)) continue;
    for (const item of arr.asArray()) {
      const a = ctx.lookup(item);
      if (!(a instanceof PDFDict)) continue;
      const p = a.get(N(MK_P));
      if (p instanceof PDFNumber) { a.delete(N(MK_P)); const t = pages[p.asNumber()]; if (t) a.set(N('P'), t.ref); }
      for (const [h, key] of [[a, 'Dest'], [a.lookup(N('A')), 'D']]) {
        const m = h instanceof PDFDict ? h.get(N(MK_D)) : null;
        if (!(m instanceof PDFNumber)) continue;
        h.delete(N(MK_D));
        const d = h.lookup(N(key)), t = pages[m.asNumber()];
        if (d instanceof PDFArray && t) d.set(0, t.ref);
      }
    }
  }
}

export async function pickPages(L, bytes, order) {
  const src = await L.PDFDocument.load(bytes, LOAD_OPTS);
  const out = await L.PDFDocument.create();
  let hooked = false;
  try { unhookPageRefs(L, src, order); hooked = true; } catch {}
  const copied = await out.copyPages(src, order);
  copied.forEach((p) => out.addPage(p));
  if (hooked) try { rehookPageRefs(L, out); } catch {}
  // 새 노트 종이 정보(Keywords)도 옮김 — 쪽을 지우거나 옮긴 뒤 '+쪽'이 빈 종이가 되던 것 (11/25 검토)
  try { const kw = src.getKeywords(); if (kw) out.setKeywords([kw]); } catch {}
  return out.save(SAVE_OPTS);
}

/** 쪽 복제 (11/18): idx 쪽들을 차례대로 복사해 마지막 쪽 뒤에 끼움. 같은 문서 안에서 복사해서 문서 정보(새 노트 종이 등)는 그대로 */
export async function duplicatePages(L, bytes, idx) {
  const doc = await L.PDFDocument.load(bytes, LOAD_OPTS);
  const list = [...idx].sort((a, b) => a - b);
  const copies = await doc.copyPages(doc, list);
  const at = list[list.length - 1] + 1;
  copies.forEach((p, k) => doc.insertPage(at + k, p));
  return doc.save(SAVE_OPTS);
}

/** afterIndex 뒤에 빈 페이지(또는 모눈 페이지) 삽입. 크기는 기준 페이지의 보이는 크기 */
export async function insertBlank(L, bytes, afterIndex, kind = 'blank') {
  const doc = await L.PDFDocument.load(bytes, LOAD_OPTS);
  const ref = doc.getPage(Math.max(0, Math.min(afterIndex, doc.getPageCount() - 1)));
  const { Wd, Hd } = pageInfo(ref);
  const page = doc.insertPage(afterIndex + 1, [Wd, Hd]);
  page.drawRectangle({ x: 0, y: 0, width: Wd, height: Hd, color: L.rgb(1, 1, 1) });
  if (kind === 'grid') {
    const step = mm2pt(5);
    const m = mm2pt(10);
    const light = L.rgb(0.85, 0.87, 0.9);
    for (let x = m; x <= Wd - m + 0.1; x += step)
      page.drawLine({ start: { x, y: m }, end: { x, y: Hd - m }, thickness: 0.4, color: light });
    for (let y = m; y <= Hd - m + 0.1; y += step)
      page.drawLine({ start: { x: m, y }, end: { x: Wd - m, y }, thickness: 0.4, color: light });
  }
  return doc.save(SAVE_OPTS);
}

/** 다른 PDF 들을 뒤에 이어 붙임. 반환 { bytes, added } */
export async function appendPdfs(L, bytes, others) {
  const doc = await L.PDFDocument.load(bytes, LOAD_OPTS);
  let added = 0;
  for (const ob of others) {
    const o = await L.PDFDocument.load(ob, LOAD_OPTS);
    const copied = await doc.copyPages(o, o.getPageIndices());
    copied.forEach((p) => doc.addPage(p));
    added += copied.length;
  }
  return { bytes: await doc.save(SAVE_OPTS), added };
}

/** 페이지 이미지(보이는 방향)들로 새 PDF 생성 — 암호화된 PDF 대체용 */
export async function pdfFromImages(L, images) {
  const out = await L.PDFDocument.create();
  for (const im of images) {
    const img = im.type === 'png' ? await out.embedPng(im.bytes) : await out.embedJpg(im.bytes);
    const page = out.addPage([im.Wd, im.Hd]);
    page.drawImage(img, { x: 0, y: 0, width: im.Wd, height: im.Hd });
  }
  return out.save(SAVE_OPTS);
}

/**
 * 고른 문제만 모아 새 학습지 (2단 배치)
 * picks: [{ page(0-based), x, y, w, h }] 보이는 방향 0..1 좌표 (문제 영역)
 * opts: { paper, cols:1|2, marginMm, gapMm, includeInk, whiteoutCovers, maxScale }
 * 모든 문제를 같은 배율로(글자 크기 같게). 단에 안 들어가면 다음 단·다음 장. 한 단보다 긴 문제는 그 문제만 줄임.
 * 반환: { bytes, sheetMm, sheets, placed:[{i, sheet, col}] }
 */
export async function composeProblems(L, bytes, ann, picks, opts = {}) {
  if (!picks || !picks.length) throw new Error('고른 문제가 없어요');
  const src = await L.PDFDocument.load(bytes, LOAD_OPTS);
  ensureContents(L, src);
  const out = await L.PDFDocument.create();
  if (opts.includeInk !== false) await prepareAnnImages(L, out, ann);
  const paper = PAPERS[opts.paper] || PAPERS.B4;
  const SW = mm2pt(paper.w), SH = mm2pt(paper.h);
  const margin = mm2pt(opts.marginMm ?? 12), gap = mm2pt(opts.gapMm ?? 10), vgap = mm2pt(opts.vgapMm ?? 6);
  const cols = opts.cols === 1 ? 1 : 2;
  const colW = (SW - 2 * margin - gap * (cols - 1)) / cols, colH = SH - 2 * margin;
  const srcPages = src.getPages();
  const infos = new Map(), embeds = new Map();
  const info = (i) => { if (!infos.has(i)) infos.set(i, pageInfo(srcPages[i])); return infos.get(i); };
  const embed = async (i) => {
    if (!embeds.has(i)) { const c = info(i).crop; embeds.set(i, await out.embedPage(srcPages[i], { left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height })); }
    return embeds.get(i);
  };
  const items = picks.filter((p) => p.page >= 0 && p.page < srcPages.length).map((p) => {
    const f = info(p.page);
    return { ...p, rw: p.w * f.Wd, rh: p.h * f.Hd };
  });
  if (!items.length) throw new Error('고른 문제의 쪽이 문서에 없어요');
  const maxW = Math.max(...items.map((it) => it.rw));
  const s0 = Math.min(opts.maxScale ?? 1.5, colW / maxW);
  // 1) 자리 정하기 (단마다 위에서부터)
  const slots = []; // {k, sheet, col, y(위 끝에서 내려온 거리), h, w, s}
  let sheetN = 0, col = cols, used = 0;
  const newCol = () => { col++; if (col >= cols) { sheetN++; col = 0; } used = 0; };
  newCol();
  items.forEach((it, k) => {
    let s = s0;
    if (it.rh * s > colH) s = colH / it.rh;
    const h = it.rh * s, w = it.rw * s;
    if (used > 0 && used + h > colH + 0.5) newCol();
    slots.push({ k, sheet: sheetN, col, y: used, h, w, s });
    used += h + vgap;
  });
  // 2) 단에 남는 자리는 문제 아래 풀이 칸으로 고르게 나눔 (opts.spread === false 면 위로 붙임)
  if (opts.spread !== false) {
    const byCol = new Map();
    for (const sl of slots) { const key = sl.sheet * 10 + sl.col; if (!byCol.has(key)) byCol.set(key, []); byCol.get(key).push(sl); }
    for (const list of byCol.values()) {
      const total = list.reduce((a, sl) => a + sl.h, 0) + vgap * (list.length - 1);
      const extra = Math.min(colH - total, mm2pt(90) * list.length);
      if (extra <= 0) continue;
      const each = extra / list.length;
      list.forEach((sl, i) => { sl.y += each * i; });
    }
  }
  // 3) 그리기
  const pages = [];
  for (let n = 1; n <= sheetN; n++) pages.push(out.addPage([SW, SH]));
  const placed = [];
  for (const sl of slots) {
    const it = items[sl.k], sheet = pages[sl.sheet - 1], s = sl.s;
    const tx = margin + sl.col * (colW + gap), ty = SH - margin - sl.y - sl.h;
    const f = info(it.page);
    const rx = it.x * f.Wd, ry = (1 - it.y - it.h) * f.Hd;
    sheet.pushOperators(L.pushGraphicsState(), L.rectangle(tx, ty, sl.w, sl.h), L.clip(), L.endPath());
    placePage(L, sheet, await embed(it.page), f, { x: tx - rx * s, y: ty - ry * s, scale: s }, ann[it.page], opts);
    sheet.pushOperators(L.popGraphicsState());
    placed.push({ i: sl.k, sheet: sl.sheet, col: sl.col });
  }
  const sheets = sheetN;
  return { bytes: await out.save(SAVE_OPTS), sheetMm: { w: paper.w, h: paper.h }, sheets, placed, scale: Math.round(s0 * 100) / 100 };
}

/**
 * 펜 획의 원 줄이기: 아이패드 펜슬은 점이 0.2pt 마다 와서 반지름 1pt 짜리 원이 수백 개 겹침 — 보이는 모양은 그대로 두고
 * 바로 앞에 남긴 원과 거의 같은 자리(반지름의 0.15 이내)·같은 굵기(1.5% 이내)인 원은 뺌. 첫 점·끝 점은 늘 남김.
 * (남긴 원 사이는 사다리꼴로 메우므로 빈틈 없음. 모양 차이는 많아야 반지름의 0.15 — 300dpi 로 찍어 한 화소 안쪽)
 */
export function thinDiscs({ P, R }) {
  if (P.length < 3) return { P, R };
  const p2 = [P[0]], r2 = [R[0]];
  for (let i = 1; i < P.length; i++) {
    const l = p2[p2.length - 1], rl = r2[r2.length - 1];
    const last = i === P.length - 1;
    const dx = P[i][0] - l[0], dy = P[i][1] - l[1], lim = Math.max(0.1, 0.15 * Math.min(R[i], rl));
    if (!last && dx * dx + dy * dy < lim * lim && Math.abs(R[i] - rl) <= 0.015 * rl) continue;
    p2.push(P[i]); r2.push(R[i]);
  }
  return { P: p2, R: r2 };
}

/** 미리 만든 내용 스트림 글 한 덩어리를 pdf-lib 연산자 하나처럼 끼움 (획마다 연산자 객체 수천 개를 만들지 않게) */
function rawOp(L, str) {
  const op = L.PDFOperator.of('f'); // 진짜 연산자 객체를 하나 만들어 내용만 바꿔치기 (pushOperators 가 종류를 검사함)
  op.clone = () => op;
  op.rawText = str; // (pdfappend.mjs 가 내용 글을 모을 때 바로 씀)
  op.toString = () => str;
  op.sizeInBytes = () => str.length;
  op.copyBytesInto = (buf, off) => { for (let i = 0; i < str.length; i++) buf[off + i] = str.charCodeAt(i); return str.length; };
  return op;
}

/** 꺾은선 P[a..b] 에서 곧은 구간의 가운데 점 빼기 (더글러스-포이커): 남길 점을 keep[i] = 1 로 표시. eps: 선에서 벗어나도 되는 거리(pt) */
function simplifyRange(P, a, b, eps, keep, stack) {
  keep[a] = 1; keep[b] = 1;
  if (b - a < 2) return;
  let sp = 0;
  stack[sp++] = a; stack[sp++] = b;
  while (sp) {
    const e = stack[--sp], s = stack[--sp];
    const ax = P[s][0], ay = P[s][1], dx = P[e][0] - ax, dy = P[e][1] - ay, len2 = dx * dx + dy * dy;
    let far = -1, fd = eps * eps;
    for (let i = s + 1; i < e; i++) {
      const px = P[i][0] - ax, py = P[i][1] - ay;
      // 선분까지 거리² (끝을 지나친 점은 끝점까지 — 제자리에서 맴도는 점이 빠지지 않게)
      let d;
      if (len2 < 1e-12) d = px * px + py * py;
      else {
        const t = (px * dx + py * dy) / len2;
        if (t <= 0) d = px * px + py * py;
        else if (t >= 1) { const qx = px - dx, qy = py - dy; d = qx * qx + qy * qy; }
        else { const c = px * dy - py * dx; d = (c * c) / len2; }
      }
      if (d > fd) { fd = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; if (far - s > 1) { stack[sp++] = s; stack[sp++] = far; } if (e - far > 1) { stack[sp++] = far; stack[sp++] = e; } }
  }
}

const PEN_R_STEP = 0.03; // 굵기(반지름)를 이만큼(pt) 단위로 맞춤 — 300dpi 한 화소(0.24pt)의 1/8
const PEN_EPS = 0.03;    // 선에서 이만큼(pt)까지 벗어나는 가운데 점은 뺌
const PEN_Q_JUMP = 2;    // 이웃한 두 점의 굵기가 이 단계 수보다 많이 다르면 사이를 나눔 (모양 오차 0.06pt = 300dpi 한 화소의 1/4 안쪽)
const PEN_MAX_SPLIT = 128; // 선분 하나를 많아야 이만큼으로 나눔
/** 소수 둘째 자리까지의 숫자 글 (toFixed + 0 떼기보다 몇 배 빠름) */
const num2 = (v) => { const r = Math.round(v * 100) / 100; return r === 0 || r !== r ? '0' : '' + r; };

/**
 * 펜 획 하나를 그리는 PDF 내용 스트림 글. P·R 은 위가 0 인 좌표(pt)의 원 중심·반지름.
 * 둥근 끝·둥근 이음의 굵은 선으로 그림 — 점마다 원을 찍고 사이를 메운 것과 같은 모양인데 훨씬 짧음.
 * 필압으로 굵기가 변하는 획은 굵기를 0.03pt 단위로 맞춰, 같은 굵기가 이어지는 구간마다 선 하나 (구간은 끝점을 겹쳐 이어 붙임)
 */
function penStream(P, R, Hd, hex) {
  let n = P.length;
  const h = (hex || '#000000').replace('#', '');
  const c = [0, 2, 4].map((i) => num2((parseInt(h.slice(i, i + 2), 16) || 0) / 255)).join(' ');
  let q = new Int32Array(n);
  for (let i = 0; i < n; i++) q[i] = Math.max(1, Math.round(R[i] / PEN_R_STEP));
  // 이웃한 두 점의 굵기가 많이 다르면(빠르게 눌렀다 뗀 곳 — 획의 뾰족한 시작·끝) 사이에 점을 넣어 굵기가 조금씩 변하게 함.
  // 선분은 두 끝 중 굵은 쪽 굵기로 그리므로, 그대로 두면 가는 쪽 끝이 굵어져 뾰족한 끝이 뭉툭해짐 (화면의 원 + 사다리꼴 모양과 0.06pt 안쪽으로 같게)
  let extra = 0;
  for (let i = 0; i + 1 < n; i++) { const dq = Math.abs(q[i + 1] - q[i]); if (dq > PEN_Q_JUMP) extra += Math.min(Math.ceil(dq / PEN_Q_JUMP), PEN_MAX_SPLIT) - 1; }
  if (extra) {
    const P2 = new Array(n + extra), q2 = new Int32Array(n + extra);
    let k = 0;
    for (let i = 0; i < n; i++) {
      P2[k] = P[i]; q2[k++] = q[i];
      if (i + 1 >= n) break;
      const dq = Math.abs(q[i + 1] - q[i]);
      const m = dq > PEN_Q_JUMP ? Math.min(Math.ceil(dq / PEN_Q_JUMP), PEN_MAX_SPLIT) : 1;
      for (let j = 1; j < m; j++) {
        const t = j / m;
        P2[k] = [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t];
        q2[k++] = Math.round(q[i] + (q[i + 1] - q[i]) * t);
      }
    }
    P = P2; q = q2; n = k;
  }
  const keep = new Uint8Array(n), stack = new Int32Array(2 * n + 4);
  let d = `q 1 0 0 -1 0 ${num2(Hd)} cm ${c} RG 1 J 1 j\n`;
  let w = -1;
  for (let a = 0; a < n;) {
    // 구간 [a..b]: 선분 (i, i+1) 의 굵기는 두 끝 중 굵은 쪽. 같은 굵기 선분이 이어지는 데까지
    const k = a + 1 < n ? Math.max(q[a], q[a + 1]) : q[a];
    let b = a;
    while (b + 1 < n && Math.max(q[b], q[b + 1]) === k) b++;
    if (b === a) b = Math.min(a + 1, n - 1);
    simplifyRange(P, a, b, PEN_EPS, keep, stack);
    if (k !== w) { d += num2(k * PEN_R_STEP * 2) + ' w\n'; w = k; }
    d += num2(P[a][0]) + ' ' + num2(P[a][1]) + ' m\n';
    if (b === a) d += num2(P[a][0] + 0.01) + ' ' + num2(P[a][1]) + ' l\n'; // 점 하나: 둥근 끝이 원이 됨 (길이 0 인 선을 안 그리는 보기 프로그램이 있어 0.01pt 만큼)
    for (let i = a + 1; i <= b; i++) { if (keep[i]) d += num2(P[i][0]) + ' ' + num2(P[i][1]) + ' l\n'; keep[i] = 0; }
    keep[a] = 0;
    d += 'S\n';
    if (b >= n - 1) break;
    a = b;
  }
  return d + 'Q';
}

/**
 * 연필(옅게) 획: 다른 펜과 같은 굵은 선(penStream)을 '투명 묶음'(Form XObject + /Group) 하나에 진하게 그리고, 묶음째 72% 로 얹음.
 *  - 굵기 구간들이 서로 겹치는 곳(이음매)이 진해지지 않고 획 전체가 고르게 옅음 (화면과 같음)
 *  - 획과 획이 겹친 곳은 화면처럼 진해짐 (묶음이 획마다 따로라서)
 * 예전에는 점마다 원 + 사다리꼴을 한 경로로 채웠는데(같은 모양), 획 하나가 수십 KB 라 내보내기가 다른 펜의 25배 느리고 컸음.
 */
const PENCIL_ALPHA = 0.72;
function drawPencil(L, page, P, R, Hd, color) {
  const ctx = page.doc.context;
  // 묶음의 테두리 상자 (보이는 방향 좌표 — 아래가 0). 보기 프로그램이 묶음마다 이 크기의 그림판을 따로 쓰므로 획을 감싸는 만큼만
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < P.length; i++) {
    const x = P[i][0], y = P[i][1], r = R[i] + 1; // (+1pt: 굵기를 단계에 맞추며 올린 값·둥근 끝의 여유)
    if (x - r < x0) x0 = x - r;
    if (x + r > x1) x1 = x + r;
    if (y - r < y0) y0 = y - r;
    if (y + r > y1) y1 = y + r;
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  const form = ctx.register(ctx.flateStream(penStream(P, R, Hd, color), {
    Type: 'XObject', Subtype: 'Form', FormType: 1,
    BBox: [r2(x0), r2(Hd - y1), r2(x1), r2(Hd - y0)],
    Group: { Type: 'Group', S: 'Transparency' },
    Resources: {},
  }));
  const node = page.node;
  const { ExtGState } = node.normalizedEntries();
  // 옅게 하는 상태는 쪽마다 하나를 같이 씀 (쪽의 자원에서 지워졌으면 다시 만듦 — 덧붙이기는 임시 쪽 하나를 여러 쪽에 돌려 씀)
  if (!node.__pencilGS || !ExtGState.has(node.__pencilGS)) node.__pencilGS = node.newExtGState('GS', ctx.obj({ Type: 'ExtGState', ca: PENCIL_ALPHA, CA: PENCIL_ALPHA }));
  const name = node.newXObject('Pencil', form);
  page.pushOperators(rawOp(L, `q ${node.__pencilGS.toString()} gs ${name.toString()} Do Q`));
}
