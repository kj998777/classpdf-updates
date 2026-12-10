// 인쇄: 스캔 쪽(쪽 전체가 JPEG 사진 한 장)의 종이 배경을 순백으로 (11/21)
// 맥 → 브라더 잉크젯으로 스캔본을 찍으면 몇 분씩: 배경의 옅은 누런 기·잡티 때문에 프린터로 가는 그림이 잘 안 줄어듦.
// 쪽마다 종이 색을 재서 흰색으로 맞추고(누런 기 빼기), 거의 흰 칸은 255 로 → 쪽당 보내는 양이 1/3~1/4 (일등급 미적분1 11·12·40쪽: 3.7~5.7MB → 1.2~1.3MB).
// 색·글자는 그대로, 뒷면 비침도 사라짐. 글자로 된 쪽(벡터)·작은 그림은 손대지 않음.
export const CLEAN_T = 235;

/** 종이 색 어림: 밝은 칸(밝기 160 이상)의 채널별 가운뎃값. 누렇게 바랜 종이면 [246,241,229] 처럼. 못 알면 null */
export function estimatePaper(data) {
  const H = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  const step = 4 * 7; // 7칸마다 하나
  for (let i = 0; i < data.length; i += step) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (r * 0.299 + g * 0.587 + b * 0.114 < 160) continue;
    H[0][r]++; H[1][g]++; H[2][b]++; n++;
  }
  if (n < 100) return null;
  const med = (h) => { let a = 0; for (let v = 0; v < 256; v++) { a += h[v]; if (a * 2 >= n) return v; } return 255; };
  const bg = [med(H[0]), med(H[1]), med(H[2])];
  if (Math.min(...bg) < 190) return null; // 종이가 아닌 어두운 그림(사진 등) → 손대지 않음
  return bg;
}

/**
 * RGBA 칸들: 종이 색(bg)을 흰색으로 맞춰 채널마다 늘리고(누런 기 빼기), 그 뒤 세 채널이 모두 T 이상인 칸은 순백으로.
 * bg 생략하면 estimatePaper. 바꾼 칸 수
 */
export function whitenPixels(data, T = CLEAN_T, bg = estimatePaper(data)) {
  if (!bg) return 0;
  const L = bg.map((c) => { const t = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) t[v] = Math.round((v * 255) / Math.max(1, c)); return t; });
  const [Lr, Lg, Lb] = L;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i], g0 = data[i + 1], b0 = data[i + 2];
    let r = Lr[r0], g = Lg[g0], b = Lb[b0];
    if (r >= T && g >= T && b >= T) r = g = b = 255;
    if (r !== r0 || g !== g0 || b !== b0) { data[i] = r; data[i + 1] = g; data[i + 2] = b; n++; }
  }
  return n;
}

const numOf = (v) => (v && typeof v.asNumber === 'function' ? v.asNumber() : NaN);

/** 쪽 전체를 덮는 큰 JPEG 그림 찾기 (같은 그림이 여러 쪽에 있으면 한 번만) */
export function findScanImages(PDFLib, doc, minPx = 1.5e6) {
  const { PDFName, PDFDict, PDFRawStream, PDFArray, PDFRef } = PDFLib;
  const N = (s) => PDFName.of(s);
  const ctx = doc.context;
  const seen = new Set();
  const out = [];
  doc.getPages().forEach((pg, pi) => {
    let res;
    try { res = pg.node.Resources(); } catch { return; }
    if (!res) return;
    const xo = res.lookup(N('XObject'));
    if (!(xo instanceof PDFDict)) return;
    for (const [, v] of xo.entries()) {
      if (!(v instanceof PDFRef) || seen.has(v.tag)) continue;
      const s = ctx.lookup(v);
      if (!(s instanceof PDFRawStream)) continue;
      const d = s.dict;
      if (d.get(N('Subtype')) !== N('Image')) continue;
      const f = d.lookup(N('Filter'));
      const filt = f instanceof PDFArray ? (f.size() === 1 ? f.lookup(0) : null) : f;
      if (filt !== N('DCTDecode')) continue;
      if (d.get(N('Decode')) || d.get(N('ImageMask')) || d.get(N('SMask')) || d.get(N('Mask'))) continue;
      const w = numOf(d.lookup(N('Width'))), h = numOf(d.lookup(N('Height')));
      if (!(w * h >= minPx)) continue;
      // 색 공간: RGB·회색만 (CMYK 는 JPEG 색이 뒤집혀 있는 경우가 있어 건너뜀)
      const cs = d.lookup(N('ColorSpace'));
      let ok = cs === N('DeviceRGB') || cs === N('DeviceGray');
      if (!ok && cs instanceof PDFArray && cs.lookup(0) === N('ICCBased')) {
        const icc = cs.lookup(1);
        const n = icc && icc.dict ? numOf(icc.dict.lookup(N('N'))) : NaN;
        ok = n === 1 || n === 3;
      }
      if (!ok) continue;
      seen.add(v.tag);
      out.push({ ref: v, stream: s, w, h, page: pi });
    }
  });
  return out;
}

async function decodeJpeg(bytes) {
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  // PDF 는 JPEG 의 EXIF 방향을 안 씀 → 그대로 풀기
  try { return await createImageBitmap(blob, { imageOrientation: 'none' }); } catch { /* 옛 엔진 */ }
  try { return await createImageBitmap(blob); } catch { return null; }
}

function canvasOf(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
async function toJpeg(c, quality) {
  const blob = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality }) : await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
  return new Uint8Array(await blob.arrayBuffer());
}

/** JPEG 한 장 → 배경 하얗게 한 JPEG (거의 안 바뀌거나 못 풀면 null). 일꾼(cleanworker.mjs)과 화면이 같이 씀 */
export async function cleanJpeg(bytes, w, h, { T = CLEAN_T, quality = 0.92 } = {}) {
  const bmp = await decodeJpeg(bytes);
  if (!bmp) return null;
  if (bmp.width !== w || bmp.height !== h) { if (bmp.close) bmp.close(); return null; }
  const c = canvasOf(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  const id = g.getImageData(0, 0, w, h);
  const n = whitenPixels(id.data, T);
  if (n < w * h * 0.02) { c.width = c.height = 0; return null; } // 이미 깨끗함 → 그대로
  g.putImageData(id, 0, 0);
  const jpg = await toJpeg(c, quality);
  c.width = c.height = 0;
  return jpg;
}

// 일꾼 여럿이 나눠서 (쪽당 0.3초쯤 → 4개면 약 4배). 일꾼을 못 쓰는 곳은 화면에서 하나씩
let pool = null;
function workers() {
  if (pool !== null) return pool;
  pool = [];
  try {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return pool;
    const n = Math.max(1, Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('../cleanworker.mjs', import.meta.url), { type: 'module' });
      w.cb = new Map();
      w.onmessage = (e) => { const f = w.cb.get(e.data.id); if (f) { w.cb.delete(e.data.id); f(e.data); } };
      w.onerror = () => { for (const f of w.cb.values()) f({ fail: true }); w.cb.clear(); w.dead = true; };
      pool.push(w);
    }
  } catch { pool = []; }
  return pool;
}
let seq = 0;
function viaWorker(w, job, opts) {
  return new Promise((resolve) => {
    const id = ++seq;
    const timer = setTimeout(() => { w.cb.delete(id); resolve({ fail: true }); }, 60000);
    w.cb.set(id, (d) => { clearTimeout(timer); resolve(d); });
    const copy = job.stream.contents.slice(); // 원본은 문서에 남겨 둠
    w.postMessage({ id, jpg: copy, w: job.w, h: job.h, T: opts.T, quality: opts.quality }, [copy.buffer]);
  });
}

/**
 * PDF 의 스캔 쪽 배경을 하얗게 → { bytes, changed, images, ms }. 바뀐 것이 없으면 받은 bytes 그대로.
 * onProgress(k, n): 그림 k/n 끝남
 */
export async function cleanScanPages(PDFLib, bytes, { onProgress, quality = 0.92, T = CLEAN_T, minPx = 1.5e6, noWorker = false } = {}) {
  const t0 = performance.now();
  const { PDFDocument, PDFRawStream } = PDFLib;
  let doc;
  try { doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); } catch { return { bytes, changed: 0, images: 0, ms: 0 }; }
  const imgs = findScanImages(PDFLib, doc, minPx);
  if (!imgs.length) return { bytes, changed: 0, images: 0, ms: Math.round(performance.now() - t0) };
  const opts = { T, quality };
  const ws = noWorker || imgs.length < 2 ? [] : workers().filter((w) => !w.dead);
  const results = new Array(imgs.length).fill(null);
  let next = 0, done = 0;
  const lane = async (w) => {
    while (next < imgs.length) {
      const k = next++;
      let jpg = null;
      if (w && !w.dead) {
        const r = await viaWorker(w, imgs[k], opts);
        if (r.fail) jpg = await cleanJpeg(imgs[k].stream.contents, imgs[k].w, imgs[k].h, opts).catch(() => null); // 일꾼이 못 하면 여기서
        else jpg = r.jpg || null;
      } else {
        jpg = await cleanJpeg(imgs[k].stream.contents, imgs[k].w, imgs[k].h, opts).catch(() => null);
        await new Promise((r) => setTimeout(r, 0)); // 화면이 멈추지 않게
      }
      results[k] = jpg;
      done++;
      if (onProgress) onProgress(done, imgs.length);
    }
  };
  await Promise.all(ws.length ? ws.map((w) => lane(w)) : [lane(null)]);
  let changed = 0;
  imgs.forEach((im, k) => {
    const jpg = results[k];
    if (!jpg) return;
    const dict = doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: im.w, Height: im.h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Length: jpg.length });
    doc.context.assign(im.ref, PDFRawStream.of(dict, jpg));
    changed++;
  });
  if (!changed) return { bytes, changed: 0, images: imgs.length, ms: Math.round(performance.now() - t0) };
  const out = await doc.save({ useObjectStreams: false });
  return { bytes: out, changed, images: imgs.length, ms: Math.round(performance.now() - t0), workers: ws.length };
}
