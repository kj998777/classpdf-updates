// 잉크오버 자체 글자 인식 (PP-OCRv5 모바일: 글자 자리 찾기 + 한국어·영어 읽기, Apache-2.0)
// 기기 OCR(맥·아이패드 Vision)이 없거나 끈 기기에서도 같은 결과 — 윈도우 포함.
// 순수 계산만: 그림은 { data: RGBA Uint8ClampedArray, width, height } 로 받고, 모델 실행은 넘겨받은 ort(onnxruntime-web) 로.
// 결과는 Vision 과 같은 꼴: [{ str, x, y, w, h, conf }] (그림 안 비율 0..1, 줄 단위)

const DET_MEAN = [0.485, 0.456, 0.406], DET_STD = [0.229, 0.224, 0.225]; // 모델이 배운 채널 순서는 B,G,R
export const DEFAULTS = { maxSide: 2400, thresh: 0.3, boxThresh: 0.5, unclip: 1.6, minSize: 3, recH: 48, recMaxW: 3200, tight: 0.85, batch: 8, batchW: 2400, batchTol: 1.1 };
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
// tight: 찾은 상자는 글자보다 조금 큼(넓힘 unclip, 글자 높이의 ~1.3배) → 높이를 이만큼으로 줄여 PDF 글자층·Vision 상자와 비슷하게 (여러 줄 이름표 잇기·테이프 두께가 같아지게)

/** 가장 가까운 이웃으로 크기 바꾸기 + 쌍선형 (그림 줄이기·늘리기) — 캔버스 없이도 (시험·워커) */
export function resizeRGBA(src, sw, sh, dw, dh) {
  const out = new Uint8ClampedArray(dw * dh * 4);
  const fx = sw / dw, fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.max(0, Math.min(sh - 1, (y + 0.5) * fy - 0.5)), y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1), wy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.max(0, Math.min(sw - 1, (x + 0.5) * fx - 0.5)), x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), wx = sx - x0;
      const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, d = (y1 * sw + x1) * 4, o = (y * dw + x) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = (src[a + k] * (1 - wx) + src[b + k] * wx) * (1 - wy) + (src[c + k] * (1 - wx) + src[d + k] * wx) * wy;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** 글자 자리 지도(확률) → 상자들. 붙어 있는 덩어리마다 상자 + 평균 확률, 글자 쪽으로 넓힘(unclip) */
export function boxesFromProb(prob, pw, ph, o = DEFAULTS) {
  const lab = new Int32Array(pw * ph);
  const out = [];
  const stack = new Int32Array(pw * ph);
  let id = 0;
  for (let i = 0; i < pw * ph; i++) {
    if (lab[i] || prob[i] <= o.thresh) continue;
    id++;
    let sp = 0, x0 = pw, y0 = ph, x1 = -1, y1 = -1, sum = 0, n = 0;
    stack[sp++] = i; lab[i] = id;
    while (sp) {
      const j = stack[--sp], x = j % pw, y = (j - x) / pw;
      sum += prob[j]; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !lab[j - 1] && prob[j - 1] > o.thresh) { lab[j - 1] = id; stack[sp++] = j - 1; }
      if (x < pw - 1 && !lab[j + 1] && prob[j + 1] > o.thresh) { lab[j + 1] = id; stack[sp++] = j + 1; }
      if (y > 0 && !lab[j - pw] && prob[j - pw] > o.thresh) { lab[j - pw] = id; stack[sp++] = j - pw; }
      if (y < ph - 1 && !lab[j + pw] && prob[j + pw] > o.thresh) { lab[j + pw] = id; stack[sp++] = j + pw; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < o.minSize) continue;
    const score = sum / n;
    if (score < o.boxThresh) continue;
    const dist = (bw * bh * o.unclip) / (2 * (bw + bh));
    out.push({ x0: x0 - dist, y0: y0 - dist, x1: x1 + 1 + dist, y1: y1 + 1 + dist, s: score });
  }
  return out;
}

/** CTC 풀기: 칸마다 가장 큰 글자, 같은 글자 이어짐·빈칸(0) 뺌 */
export function ctcDecode(logits, T, C, chars) {
  let s = '', ps = 0, n = 0, last = 0;
  for (let t = 0; t < T; t++) {
    let bi = 0, bv = -Infinity;
    const off = t * C;
    for (let c = 0; c < C; c++) { const v = logits[off + c]; if (v > bv) { bv = v; bi = c; } }
    if (bi !== 0 && bi !== last) { s += chars[bi] || ''; ps += bv; n++; }
    last = bi;
  }
  return { str: s.trim(), conf: n ? ps / n : 0 };
}

/** 사전(글자 배열, JSON) → 글자표: 0 = 빈칸, 끝 = 띄어쓰기 */
export const charsFromDict = (dict) => ['blank', ...(typeof dict === 'string' ? JSON.parse(dict) : dict), ' '];

/** 인식기 만들기. ort = onnxruntime-web 모듈, det·rec = 모델 바이트(ArrayBuffer/Uint8Array), dict = 글자 배열(또는 그 JSON 글) */
export async function createOcr(ort, { det, rec, dict }, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const so = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const D = await ort.InferenceSession.create(det, so);
  const R = await ort.InferenceSession.create(rec, so);
  const chars = charsFromDict(dict);
  const dIn = D.inputNames[0], rIn = R.inputNames[0];

  async function detect(img, maxSide = o.maxSide) {
    const { width: w, height: h, data } = img;
    const r = Math.min(1, maxSide / Math.max(w, h));
    const nw = Math.max(32, Math.round((w * r) / 32) * 32), nh = Math.max(32, Math.round((h * r) / 32) * 32);
    const px = resizeRGBA(data, w, h, nw, nh);
    const t = new Float32Array(3 * nw * nh), plane = nw * nh;
    for (let i = 0; i < plane; i++) {
      // B,G,R 순서로
      t[i] = (px[i * 4 + 2] / 255 - DET_MEAN[0]) / DET_STD[0];
      t[plane + i] = (px[i * 4 + 1] / 255 - DET_MEAN[1]) / DET_STD[1];
      t[2 * plane + i] = (px[i * 4] / 255 - DET_MEAN[2]) / DET_STD[2];
    }
    const res = await D.run({ [dIn]: new ort.Tensor('float32', t, [1, 3, nh, nw]) });
    const out = res[D.outputNames[0]];
    const [, , ph, pw] = out.dims;
    const boxes = boxesFromProb(out.data, pw, ph, o);
    const sx = w / pw, sy = h / ph;
    return boxes.map((b) => ({ x0: Math.max(0, b.x0 * sx), y0: Math.max(0, b.y0 * sy), x1: Math.min(w, b.x1 * sx), y1: Math.min(h, b.y1 * sy), s: b.s }))
      .sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
  }
  /** 상자 → 인식기 입력 (높이 recH 로 맞춘 그림, 세로로 긴 상자는 돌려서). 너무 작으면 null */
  function prep(img, b) {
    const x0 = Math.floor(b.x0), y0 = Math.floor(b.y0), x1 = Math.ceil(b.x1), y1 = Math.ceil(b.y1);
    let cw = x1 - x0, ch = y1 - y0;
    if (cw < 2 || ch < 2) return null;
    let crop = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 0; y < ch; y++) crop.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x1) * 4), y * cw * 4);
    if (ch > cw * 1.5) { // 세로 글: 왼쪽으로 90° 돌림
      const rot = new Uint8ClampedArray(cw * ch * 4);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = (y * cw + x) * 4, d = ((cw - 1 - x) * ch + y) * 4; rot[d] = crop[s]; rot[d + 1] = crop[s + 1]; rot[d + 2] = crop[s + 2]; rot[d + 3] = 255; }
      crop = rot; [cw, ch] = [ch, cw];
    }
    const H = o.recH, W = Math.max(16, Math.min(o.recMaxW, Math.ceil((H * cw) / ch)));
    return { px: resizeRGBA(crop, cw, ch, W, H), W, H };
  }
  /** 준비된 그림 여러 장을 한 번에 읽음 (폭이 비슷한 것끼리 — 짧은 것은 오른쪽을 0 으로 채움) */
  async function readBatch(list) {
    const H = o.recH, W = Math.max(...list.map((p) => p.W)), N = list.length, plane = W * H;
    const t = new Float32Array(N * 3 * plane);
    list.forEach((p, k) => {
      const base = k * 3 * plane;
      for (let y = 0; y < H; y++) for (let x = 0; x < p.W; x++) {
        const s = (y * p.W + x) * 4, d = y * W + x;
        t[base + d] = p.px[s + 2] / 127.5 - 1; t[base + plane + d] = p.px[s + 1] / 127.5 - 1; t[base + 2 * plane + d] = p.px[s] / 127.5 - 1;
      }
    });
    const res = await R.run({ [rIn]: new ort.Tensor('float32', t, [N, 3, H, W]) });
    const out = res[R.outputNames[0]];
    const T = out.dims[1], C = out.dims[2];
    return list.map((p, k) => ctcDecode(out.data.subarray(k * T * C, (k + 1) * T * C), Math.max(1, Math.min(T, Math.ceil((T * p.W) / W))), C, chars));
  }
  /** 상자 하나 읽기 */
  async function read(img, b) {
    const p = prep(img, b);
    return p ? (await readBatch([p]))[0] : { str: '', conf: 0 };
  }
  const stats = { det: 0, rec: 0, boxes: 0, runs: 0 };
  /** 그림 하나 → 줄들 (그림 안 비율). opts.maxSide: 이번만 글자 자리 찾기 크기를 다르게 */
  async function run(img, ro = {}) {
    const t0 = now();
    const boxes = await detect(img, ro.maxSide || o.maxSide);
    stats.det = now() - t0; stats.boxes = boxes.length; stats.runs = 0;
    // 읽기는 폭이 비슷한 상자끼리 묶어서 (가장 넓은 것의 1.3배 안, 한 번에 batch 개·그림 넓이 한도까지)
    const preps = boxes.map((b, i) => ({ i, p: prep(img, b) })).filter((x) => x.p).sort((a, b) => a.p.W - b.p.W);
    const texts = new Array(boxes.length).fill(null);
    for (let k = 0; k < preps.length;) {
      let e = k + 1;
      while (e < preps.length && e - k < o.batch && preps[e].p.W <= preps[k].p.W * o.batchTol && preps[e].p.W * (e - k + 1) <= o.batchW) e++;
      const part = preps.slice(k, e);
      const r = await readBatch(part.map((x) => x.p));
      part.forEach((x, j) => { texts[x.i] = r[j]; });
      stats.runs++;
      k = e;
    }
    stats.rec = now() - t0 - stats.det;
    const lines = [];
    boxes.forEach((b, i) => {
      const r = texts[i];
      if (!r || !r.str) return;
      const bh = b.y1 - b.y0, dh = bh * (1 - o.tight), bw = Math.max((b.x1 - b.x0) * 0.5, b.x1 - b.x0 - dh);
      lines.push({ str: r.str, x: (b.x0 + (b.x1 - b.x0 - bw) / 2) / img.width, y: (b.y0 + dh / 2) / img.height, w: bw / img.width, h: (bh - dh) / img.height, conf: +r.conf.toFixed(3) });
    });
    return lines;
  }
  return { run, detect, read, stats, release: () => { D.release && D.release(); R.release && R.release(); } };
}
