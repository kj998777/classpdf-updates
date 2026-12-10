// 굿노트·노타빌리티 파일 → 우리 문서 (PDF + 판서 기록 + 녹음)
// 필기는 그림으로 굳히지 않고 우리 획으로 되살림 (지우개로 지우고 고칠 수 있게)
import { openZip } from './zip.mjs';
import { parseGoodnotes } from './goodnotes.mjs';
import { parseNotability } from './notability.mjs';
import { srcId } from '../inkops.mjs';

// 가져온 노트의 사진: 2.5MB 까지는 우리 '사진 물체'(획 { tool:'img' })로 — 올가미로 옮기기·크기·지우기 (굿노트처럼). 더 큰 것만 쪽 바탕에 그려 넣음
const IMG_OBJ_MAX = 2.5 * 1024 * 1024;
const u8b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
// 600KB 넘는 사진은 긴 변 2048px 로 줄여 다시 담음 (photo.mjs shrinkImage 와 같은 방식: 투명한 곳이 있는 PNG 만 PNG, 아니면 JPEG).
// 원본 그대로 data URL 로 두면 판서 기록·메모리·네이티브로 보내는 양이 다 커짐. 캔버스가 있는 곳(브라우저)에서만 — Node 테스트·워커에선 그대로
const IMG_SLIM_OVER = 600 * 1024, IMG_SLIM_SIDE = 2048;
async function slimImg(b, t) {
  if (b.length <= IMG_SLIM_OVER || typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  let bmp = null;
  try {
    const blob = new Blob([b], { type: t === 'png' ? 'image/png' : 'image/jpeg' });
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { bmp = await createImageBitmap(blob); }
    const W0 = bmp.width, H0 = bmp.height;
    if (!W0 || !H0) return null;
    const k = Math.min(1, IMG_SLIM_SIDE / Math.max(W0, H0));
    const w = Math.max(1, Math.round(W0 * k)), h = Math.max(1, Math.round(H0 * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.drawImage(bmp, 0, 0, w, h);
    let alpha = false;
    if (t === 'png') {
      const d = x.getImageData(0, 0, w, h).data;
      const step = Math.max(4, Math.floor((w * h) / 40000)) * 4;
      for (let i = 3; i < d.length; i += step) if (d[i] < 250) { alpha = true; break; }
    }
    const src = c.toDataURL(alpha ? 'image/png' : 'image/jpeg', 0.85);
    c.width = c.height = 0;
    return src.length * 0.75 < b.length ? src : null; // 더 커졌으면(이미 잘 눌린 그림) 원본
  } catch { return null; } finally { if (bmp && bmp.close) bmp.close(); }
}
async function imgStroke(im, b, t, PW, PH, sx, sy) {
  const r5 = (v) => +v.toFixed(5);
  const x0 = r5((im.x * sx) / PW), y0 = r5((im.y * sy) / PH), x1 = r5(((im.x + im.w) * sx) / PW), y1 = r5(((im.y + im.h) * sy) / PH);
  const src = (await slimImg(b, t)) || `data:image/${t === 'png' ? 'png' : 'jpeg'};base64,` + u8b64(b);
  return { tool: 'img', src, iid: srcId(src), w: 0, pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] };
}

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const rgbHex = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);
const imgKind = (b) => (b && b[0] === 0x89 && b[1] === 0x50 ? 'png' : b && b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : null);
// PNG·JPEG 가 아닌 사진(HEIC·GIF 등): pdf-lib 가 못 담음 → 브라우저가 풀 수 있으면 PNG 로 다시 (못 하면 null)
async function toPng(b) {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  let bmp = null;
  try {
    bmp = await createImageBitmap(new Blob([b]));
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    c.width = c.height = 0;
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch { return null; } finally { if (bmp && bmp.close) bmp.close(); }
}
// 점이 아주 많은 획: Math.min(...arr) 는 인자 수 한도에 걸림 → 하나씩
const minOf = (a) => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; };
const maxOf = (a) => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; };
const isPdf = (b) => b && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

/** 3차 베지어 이음 [P0,C1,C2,P1,…] → 점들 (각 마디 n 칸) + 마디마다 굵기 값 이어 붙이기 */
function flattenBezier(P, anchorVals) {
  const out = [];
  const segs = Math.floor((P.length - 1) / 3);
  if (segs < 1) return P.map((p, i) => [p[0], p[1], anchorVals ? anchorVals[Math.min(i, anchorVals.length - 1)] : null]);
  for (let s = 0; s < segs; s++) {
    const [a, b, c, d] = [P[s * 3], P[s * 3 + 1], P[s * 3 + 2], P[s * 3 + 3]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + Math.hypot(d[0] - c[0], d[1] - c[1]);
    const n = Math.max(2, Math.min(24, Math.ceil(len / 1.5)));
    const va = anchorVals ? anchorVals[Math.min(s, anchorVals.length - 1)] : null, vb = anchorVals ? anchorVals[Math.min(s + 1, anchorVals.length - 1)] : null;
    for (let k = s ? 1 : 0; k <= n; k++) {
      const t = k / n, u = 1 - t;
      const x = u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0];
      const y = u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1];
      out.push([x, y, va == null ? null : va + (vb - va) * t]);
    }
  }
  return out;
}
function arc3(a, b, c, n = 32) {
  const [ax, ay] = a, [bx, by] = b, [cx, cy] = c;
  const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(D) < 1e-6) return [a, c];
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
  const R = Math.hypot(ax - ux, ay - uy);
  let t0 = Math.atan2(ay - uy, ax - ux), t2 = Math.atan2(cy - uy, cx - ux), t1 = Math.atan2(by - uy, bx - ux);
  const norm = (t) => { while (t < t0) t += 2 * Math.PI; return t; };
  let e = norm(t2); if (norm(t1) > e) e -= 2 * Math.PI;
  const out = [];
  for (let k = 0; k <= n; k++) { const t = t0 + (e - t0) * (k / n); out.push([ux + R * Math.cos(t), uy + R * Math.sin(t)]); }
  return out;
}

// ---------- 공통 중간 모양 ----------
// { title, pages:[{ w, h, bg:{ get:()=>bytes, page } | null, images:[{ get, x, y, w, h }], strokes:[{ pts:[[x,y,width|null]], color, alpha, width, tool:'pen'|'hl', t:초|undefined, rec }] }],
//   audio:[{ id, get, ext, name }] }    — 좌표·굵기는 pt, 위가 0

function fromGoodnotes(d) {
  const k = 72 / 132;
  const audio = d.audio.map((a, i) => ({ id: 'gn' + i, get: () => d.read(a.file), entry: a.file, ext: 'm4a', name: '녹음 ' + (i + 1), times: new Map(a.strokeTimes.map((s) => [s.stroke, s.tSec])) }));
  const pages = d.pages.map((p) => {
    const [W, H] = p.size;
    const page = { w: W * k, h: H * k, bg: null, images: [], strokes: [] };
    if (p.background && p.background.attachment) page.bg = { key: p.background.attachment, entry: p.background.attachment, get: () => d.read(p.background.attachment), page: Math.max(0, (p.background.pdfPage || 1) - 1) };
    for (const im of p.images) if (im.frame && im.frame.origin && im.frame.size) page.images.push({ get: () => d.read(im.attachment), entry: im.attachment, x: im.frame.origin[0] * k, y: im.frame.origin[1] * k, w: im.frame.size[0] * k, h: im.frame.size[1] * k });
    for (const s of p.strokes) {
      const [r, g, b, a] = s.color;
      let pts = s.points;
      if (s.shape === 'arc3' && pts.length === 3) pts = arc3(pts[0], pts[1], pts[2]);
      const varW = s.pen === 'fountain/brush' || s.pen === 'marker' || /^pen\d/.test(s.pen);
      const out = { pts: pts.map((q) => [q[0] * k, q[1] * k, varW && q[2] > 0 ? q[2] * k : null]), color: rgbHex(r * 255, g * 255, b * 255), alpha: a || 1, width: (s.width || 1.5) * k, tool: s.pen === 'tape' ? 'tape' : s.pen === 'highlighter' ? 'hl' : 'pen' };
      if (!varW && s.pen !== 'pencil' && !s.width) { const ws = pts.map((q) => q[2]).filter((x) => x > 0 && x < 60); if (ws.length) out.width = (ws.reduce((x, y) => x + y) / ws.length) * k; }
      if (s.pen === 'tape' && s.id) out.gid = s.id;
      for (const au of audio) if (au.times.has(s.id)) { out.rec = au.id; out.t = au.times.get(s.id); }
      page.strokes.push(out);
    }
    return page;
  });
  return { pages, audio };
}

async function fromNotability(d, zip, L, measure) {
  const W0 = d.page.width || 612;
  const nameOf = (name) => (name ? Object.keys(zip.files).find((f) => f === name || f.endsWith('/' + name.split('/').pop())) : null);
  const fileBy = (name) => { const n = nameOf(name); if (!n) return null; const g = () => zip.file(n).async('uint8array'); g.entry = n; return g; };
  const conv = (s) => {
    let widths = null;
    if (d.format === 'note' && s.anchorWidths) widths = s.anchorWidths.map((f, i) => s.width * f * (s.anchorForces ? Math.sqrt(Math.max(0.05, s.anchorForces[i])) : 1));
    else if (d.format === 'ntb' && s.anchorWidths) widths = s.anchorWidths.map((f) => s.width * f);
    const pts = s.bezier ? flattenBezier(s.points, widths) : s.points.map((p) => [p[0], p[1], null]);
    return { pts, color: s.color, alpha: s.alpha, width: widths && widths.length ? widths.reduce((a, b) => a + b, 0) / widths.length : s.width, tool: s.tool === 'highlighter' || s.alpha < 0.99 ? 'hl' : 'pen' };
  };
  const pages = [];
  const page = (i, w, h) => { while (pages.length <= i) pages.push({ w, h, bg: null, images: [], strokes: [] }); return pages[i]; };
  if (d.format === 'ntb') {
    const H0 = d.page.height || 792;
    // 알림: .ntb 는 녹음 시작 시각(recStartMs)을 아직 못 읽음 → 획에 t·rec 이 안 붙어 녹음은 따로만 들어감 (녹음 이벤트 모양을 알게 되면 parseNtb 에서 채울 것)
    for (const s of d.strokes) { if (s.color === '#ffffff' && s.tool !== 'highlighter') { /* 흰 펜(어두운 종이용)은 그대로 */ } page(s.page || 0, W0, H0).strokes.push({ ...conv(s), t: s.penDownMs != null && d.recStartMs != null ? (s.penDownMs - d.recStartMs) / 1000 : undefined }); }
    for (const im of d.images) if (im.origin && im.size && im.file) page(im.page || 0, W0, H0).images.push({ get: fileBy(im.file), entry: nameOf(im.file), x: im.origin[0], y: im.origin[1], w: im.size[0], h: im.size[1] });
    if (!pages.length) page(0, W0, H0);
    const pdfs = d.pdfBackgrounds || [];
    if (pdfs.length === 1) {
      const get = fileBy(pdfs[0]);
      // 쪽 수 = 바탕 PDF 쪽 수 (예전엔 필기가 있는 마지막 쪽까지만 → 필기 없는 뒤쪽 PDF 가 빠졌음)
      let n = 0, doc;
      try {
        if (L && get) { doc = await L.PDFDocument.load(await get(), { ignoreEncryption: true, updateMetadata: false }).catch(() => null); n = doc ? doc.getPageCount() : 0; }
        else if (measure && get && get.entry) { const sz = await measure(get.entry).catch(() => null); n = Array.isArray(sz) ? sz.length : 0; }
      } catch {}
      if (n > 0) page(Math.min(n, 5000) - 1, W0, H0);
      pages.forEach((p, i) => { p.bg = { key: pdfs[0], entry: get && get.entry, get, page: i, soft: true }; if (doc) p.bg.doc = doc; });
    }
  } else {
    // 예전 .note: 한 줄로 이어진 세로 공간 → 쪽마다 높이로 나눔 (PDF 가 깔린 쪽은 그 PDF 쪽 비율로 폭 맞춤)
    const H0 = d.page.heightGuess || Math.round(W0 * 11 / 8.5);
    const bgs = d.pdfBackgrounds || [];
    const hts = [];
    const pdfDocs = new Map();
    for (const b of bgs) {
      const p = page(b.page, W0, H0);
      if (!b.pdf) continue;
      p.bg = { key: nameOf(b.pdf) || b.pdf, entry: nameOf(b.pdf), get: fileBy(b.pdf), page: b.pdfPage, fit: true };
      // 쪽 높이: 바탕 PDF 쪽 비율로. 기기(아이패드)는 pdf-lib 로 통째로 읽지 않고 measure(파일로 풀어 기기 엔진이 쪽 크기만) — 큰 노트 메모리
      if (!L && measure && p.bg.entry) {
        try {
          let sz = pdfDocs.get(p.bg.key);
          if (sz === undefined) { sz = await measure(p.bg.entry).catch(() => null); pdfDocs.set(p.bg.key, sz); }
          const q = sz && sz[b.pdfPage];
          if (q && q[0] > 0) hts[b.page] = W0 * q[1] / q[0];
        } catch {}
      } else if (L && p.bg.get) {
        try {
          let doc = pdfDocs.get(p.bg.key);
          if (doc === undefined) { doc = await L.PDFDocument.load(await p.bg.get(), { ignoreEncryption: true, updateMetadata: false }).catch(() => null); pdfDocs.set(p.bg.key, doc); }
          const pg = doc && doc.getPageCount() > b.pdfPage ? doc.getPage(b.pdfPage) : null;
          if (pg) { const { width: pw, height: ph } = pg.getSize(); const rot = ((pg.getRotation().angle % 360) + 360) % 360; hts[b.page] = rot === 90 || rot === 270 ? W0 * pw / ph : W0 * ph / pw; }
        } catch {}
      }
    }
    const hOf = (i) => hts[i] || H0;
    const topOf = (i) => { let t = 0; for (let k = 0; k < i; k++) t += hOf(k); return t; };
    const pageAt = (y) => { let t = 0, i = 0; while (i < 10000 && y >= t + hOf(i)) { t += hOf(i); i++; } return i; };
    for (const s of d.strokes) {
      const c = conv(s);
      const ys = c.pts.map((q) => q[1]);
      const pi = Math.max(0, pageAt((minOf(ys) + maxOf(ys)) / 2)); // 가운데가 있는 쪽
      const pg = page(pi, W0, hOf(pi));
      const top = topOf(pi);
      for (const q of c.pts) q[1] -= top;
      if (s.audio) { c.t = s.audio.t; c.rec = 'nb' + (s.audio.recording || 0); }
      pg.strokes.push(c);
    }
    pages.forEach((p, i) => { p.h = hOf(i); });
    for (const im of d.images) {
      if (!im.origin || !im.size) continue;
      const pi = Math.max(0, pageAt(im.origin[1] + im.size[1] / 2));
      const get = fileBy(im.file); if (!get) continue;
      page(pi, W0, hOf(pi)).images.push({ get, entry: get.entry, x: im.origin[0], y: im.origin[1] - topOf(pi), w: im.size[0], h: im.size[1] });
    }
    if (!pages.length) page(0, W0, H0);
  }
  // 어두운 종이에 흰 펜으로 쓴 노트 → 쪽 바탕을 어둡게
  const white = d.strokes.filter((s) => /^#(f[0-9a-f]){3}$/i.test(s.color)).length;
  if (white > d.strokes.length / 2) for (const p of pages) if (!p.bg) p.dark = '#2b2b2b';
  const audio = (d.audioFiles || []).map((f, i) => ({ id: 'nb' + i, get: () => zip.file(f).async('uint8array'), entry: f, ext: (f.split('.').pop() || 'm4a').toLowerCase(), name: '녹음 ' + (i + 1) }));
  return { pages, audio };
}

/** 파일 바이트 → 중간 모양. kind: 'goodnotes' | 'notability' | null(알아서) */
export async function readForeign(bytes, kind, L, opts = {}) {
  const zip = await openZip(bytes); // bytes: Uint8Array 또는 읽기 도구 { size, read(offset, length) } (큰 파일)
  const names = Object.keys(zip.files);
  if (kind === 'goodnotes' || names.includes('index.notes.pb') || names.includes('schema.pb')) return { kind: 'goodnotes', zip, ...fromGoodnotes(await parseGoodnotes(zip)) };
  if (names.includes('noteBundle') || names.some((n) => /(^|\/)Session\.plist$/.test(n))) { const d = await parseNotability(zip); return { kind: 'notability', title: d.title, zip, ...(await fromNotability(d, zip, L, opts.measure)) }; }
  throw new Error('굿노트·노타빌리티 파일이 아니에요');
}

// 판서: 쪽 기준 0~1, 굵기는 쪽 대각선 기준. PW·PH 는 만든 PDF 쪽 크기, sx·sy 는 원래 쪽 단위 → 그 쪽 크기
function annStrokes(p, PW, PH, sx, sy, stats) {
  const diag = Math.hypot(PW, PH);
  const strokes = [];
  for (const s of p.strokes) {
    const pts = s.pts.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
    if (!pts.length) continue;
    const nx = (x) => +(x * sx / PW).toFixed(5), ny = (y) => +(y * sy / PH).toFixed(5);
    const st = { tool: s.tool, color: s.color, pts: [] };
    const ws = pts.map((q) => q[2]).filter((v) => v > 0);
    if (s.tool === 'tape') {
      // 굿노트 테이프 → 우리 테이프 (톡 하면 떼고 붙임 · 테이프 복습에도 나옴). 점이 촘촘해서 조금 솎음
      st.w = +((s.width || 16) * sx / diag).toFixed(5); st.pat = 'stripe'; st.id = 'gn' + (s.gid ? String(s.gid).replace(/-/g, '').slice(0, 12).toLowerCase() : Math.random().toString(36).slice(2, 10)); // 굿노트 획 번호로 — 다시 가져와도 같은 테이프는 같은 id (동기화가 합칠 때 두 장이 되지 않게)
      const all = pts.map((q) => [nx(q[0]), ny(q[1])]); const keep = [all[0]]; const tol = st.w * 0.15;
      for (let i = 1; i < all.length - 1; i++) { const l = keep[keep.length - 1]; if (Math.hypot(all[i][0] - l[0], all[i][1] - l[1]) > tol) keep.push(all[i]); }
      keep.push(all[all.length - 1]); st.pts = keep;
      if (stats) stats.tapes = (stats.tapes || 0) + 1;
    }
    else if (s.tool === 'hl') { st.w = +((s.width || 10) * sx / diag).toFixed(5); st.pts = pts.map((q) => [nx(q[0]), ny(q[1])]); }
    else if (ws.length >= 2 && maxOf(ws) / minOf(ws) > 1.15) {
      // 굵기가 점마다 다름 → 만년필 모양(필압)으로: 반지름 r = S·sin((0.5 − 0.62(0.5 − p))·π/2)
      const rMax = (maxOf(ws) / 2) * sx;
      const S = rMax / Math.sin(0.81 * Math.PI / 2);
      st.pen = 'fountain'; st.pr = true; st.w = +(S / diag).toFixed(5);
      let last = 0.5;
      st.pts = pts.map((q) => {
        let pr = last;
        if (q[2] > 0) { const t = Math.asin(Math.min(1, (q[2] / 2) * sx / S)) * 2 / Math.PI; pr = Math.max(0, Math.min(1, 0.5 - (0.5 - t) / 0.62)); last = pr; }
        return [nx(q[0]), ny(q[1]), +pr.toFixed(2)];
      });
    } else {
      st.pen = 'ball';
      st.w = +(Math.max(0.3, (ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : s.width || 1.5) * sx) / diag).toFixed(5);
      st.pts = pts.map((q) => [nx(q[0]), ny(q[1])]);
    }
    if (s.rec != null && s.t != null) st.rec = { id: s.rec, t: Math.round(s.t * 1000) };
    strokes.push(st);
    stats.strokes++;
  }
  return strokes;
}

/** 중간 모양 → { pdf: Uint8Array, pages: 판서 기록, audio:[{id, ext, bytes, name}], stats } — L: pdf-lib */
export async function buildDoc(L, src, opts = {}) {
  const out = await L.PDFDocument.create();
  const bgDocs = new Map();
  const stats = { pages: 0, strokes: 0, images: 0, bgMissing: 0 };
  const annPages = [];
  for (const p of src.pages) {
    let pg = null;
    if (p.bg && p.bg.get) {
      try {
        const key = p.bg.key || p.bg.get; // 같은 PDF 는 한 번만 읽음 (쪽마다 다시 읽으면 큰 노트에서 메모리가 넘침)
        let doc = bgDocs.get(key);
        if (doc === undefined && p.bg.doc) { doc = p.bg.doc; bgDocs.set(key, doc); } // 쪽 수 세려고 이미 읽어 둔 것
        if (doc === undefined) { const b = await p.bg.get(); doc = b && isPdf(b) ? await L.PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false }) : null; bgDocs.set(key, doc); }
        if (doc && p.bg.page < doc.getPageCount()) { [pg] = await out.copyPages(doc, [p.bg.page]); out.addPage(pg); }
        else if (!p.bg.soft) stats.bgMissing++;
      } catch { stats.bgMissing++; pg = null; }
    }
    if (!pg) { pg = out.addPage([p.w, p.h]); if (p.dark) pg.drawRectangle({ x: 0, y: 0, width: p.w, height: p.h, color: L.rgb(0.17, 0.17, 0.17) }); }
    // 바탕 쪽 크기 ↔ 원래 쪽 단위 (굿노트는 같은 비율, 노타빌리티 PDF 는 폭 맞춤)
    // 보이는 쪽 = CropBox 를 /Rotate 만큼 돌린 것 (getSize 는 MediaBox 라 잘린·돌린 쪽에서 필기가 어긋났음)
    const cb = pg.getCropBox();
    const rot = ((((pg.getRotation().angle || 0) % 360) + 360) % 360);
    const PW = rot === 90 || rot === 270 ? cb.height : cb.width, PH = rot === 90 || rot === 270 ? cb.width : cb.height;
    const sx = PW / p.w, sy = p.bg && p.bg.fit ? sx : PH / p.h;
    const objs = [];
    for (const im of p.images) {
      try {
        let b = await im.get(), t = imgKind(b);
        if (!t && b && b.length) { b = await toPng(b); t = imgKind(b); }
        if (!t) continue;
        if (opts.imgObjects !== false && b.length <= IMG_OBJ_MAX) { objs.push(await imgStroke(im, b, t, PW, PH, sx, sy)); stats.images++; continue; }
        const img = t === 'png' ? await out.embedPng(b) : await out.embedJpg(b);
        // 보이는 쪽 좌표(위가 0) → 쪽 본래 좌표: 사진 왼쪽 아래 모서리를 옮기고 쪽이 돈 만큼 반대로 돌려 그림
        const X = im.x * sx, Y = (im.y + im.h) * sy, cw = cb.width, ch = cb.height;
        const [ux, uy] = rot === 90 ? [Y, X] : rot === 180 ? [cw - X, Y] : rot === 270 ? [cw - Y, ch - X] : [X, ch - Y];
        pg.drawImage(img, { x: cb.x + ux, y: cb.y + uy, width: im.w * sx, height: im.h * sy, ...(rot ? { rotate: L.degrees(rot) } : {}) });
        stats.images++;
      } catch {}
    }
    const strokes = annStrokes(p, PW, PH, sx, sy, stats);
    annPages.push({ strokes: objs.length ? objs.concat(strokes) : strokes });
    stats.pages++;
  }
  const audio = [];
  for (const a of src.audio || []) { try { const b = await a.get(); if (b && b.length) audio.push({ id: a.id, ext: a.ext, name: a.name, bytes: b }); } catch {} }
  return { pdf: await out.save(), pages: annPages, audio, stats };
}

/**
 * 기기(아이패드)용: 큰 노트도 메모리에 다 올리지 않고 만듦 — 첨부(바탕 PDF·사진·녹음)를 zip 에서 파일로 바로 풀고,
 * PDF 는 기기 엔진(PDFKit·CoreGraphics)이 그 파일들로 만듦 (pdf-lib 로 바탕 PDF 를 통째로 읽고 복사하던 것이 수백 MB 노트에서 앱을 꺼뜨렸음)
 * io: { tmp: 임시 폴더, extract(zip, entry, path), buildPdf({ to, pages }) → { sizes:[[w,h]], missing:[i…] }, to: 만들 PDF, audioTo(a) → 녹음 파일 경로 }
 */
export async function buildDocNative(src, io) {
  const stats = { pages: 0, strokes: 0, images: 0, bgMissing: 0 };
  const files = new Map();
  let k = 0;
  const fileOf = io.fileOf || (async (entry, ext) => {
    if (!entry) return null;
    if (!files.has(entry)) {
      const p = `${io.tmp}/a${k++}.${ext}`;
      try { await io.extract(src.zip, entry, p); files.set(entry, p); } catch { files.set(entry, null); }
    }
    return files.get(entry);
  });
  const spec = [];
  for (const p of src.pages) {
    const q = { w: p.w, h: p.h };
    if (p.dark) q.dark = p.dark;
    if (p.bg) {
      const f = await fileOf(p.bg.entry || (p.bg.get && p.bg.get.entry), 'pdf');
      if (f) q.bg = { file: f, page: p.bg.page, fit: !!p.bg.fit, soft: !!p.bg.soft };
      else if (!p.bg.soft) stats.bgMissing++;
    }
    const ims = [], small = [];
    for (const im of p.images) {
      const entry = im.entry || (im.get && im.get.entry);
      const zf = entry && src.zip && src.zip.files && src.zip.files[entry];
      if (io.imgObjects !== false && zf && zf.size <= IMG_OBJ_MAX) {
        // PNG·JPEG 만 사진 물체로 — HEIC·GIF 등은 기기가 쪽에 그림 (예전엔 조용히 빠졌음)
        let ok = false;
        try { ok = !!imgKind(await src.zip.file(entry).async('uint8array')); } catch {}
        if (ok) { small.push({ im, entry }); continue; } // 작은 사진 → 사진 물체 (아래)
      }
      const f = await fileOf(entry, 'img'); if (f) ims.push({ file: f, x: im.x, y: im.y, w: im.w, h: im.h });
    }
    if (ims.length) q.images = ims;
    q.__small = small;
    spec.push(q);
  }
  const smalls = spec.map((q) => { const v = q.__small; delete q.__small; return v; });
  const r = await io.buildPdf({ to: io.to, pages: spec });
  stats.images = r.images || 0;
  stats.bgMissing += (r.missing || []).filter((i) => spec[i] && spec[i].bg && !spec[i].bg.soft).length;
  const annPages = [];
  for (let i = 0; i < src.pages.length; i++) {
    const p = src.pages[i];
    const [PW, PH] = (r.sizes && r.sizes[i]) || [p.w, p.h];
    const fit = spec[i].bg && spec[i].bg.fit && !(r.missing || []).includes(i);
    const sx = PW / p.w, sy = fit ? sx : PH / p.h;
    const objs = [];
    for (const { im, entry } of smalls[i] || []) {
      try { const b = await src.zip.file(entry).async('uint8array'); const t = imgKind(b); if (t) { objs.push(await imgStroke(im, b, t, PW, PH, sx, sy)); stats.images++; } } catch {}
    }
    const strokes = annStrokes(p, PW, PH, sx, sy, stats);
    annPages.push({ strokes: objs.length ? objs.concat(strokes) : strokes });
    stats.pages++;
  }
  const audio = [];
  for (const a of src.audio || []) {
    const to = io.audioTo && io.audioTo(a);
    if (!to || !a.entry) continue;
    try { const n = await io.extract(src.zip, a.entry, to); if (n > 0) audio.push({ id: a.id, ext: a.ext, name: a.name, path: to }); } catch {}
  }
  // 쪽을 다시 그렸으면(copied 아님) 원본 PDF 쪽 → 새 쪽 대응을 돌려줌: 원본 글자를 따로 옮겨 담는 데 씀 (기기가 다시 그리면 한글 글자층이 깨짐)
  const bgMap = r.copied ? null : spec.map((q, i) => (q.bg && !(r.missing || []).includes(i) ? { file: q.bg.file, page: q.bg.page } : null));
  return { pages: annPages, audio, stats, bgMap };
}
