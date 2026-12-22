// 문서 글자 + 문제 번호 (문서마다 한 번만): PDF 글자 → 없으면(스캔본) 맥 글자 인식(Vision)
import { S, pageText, renderPage, pageGray } from './core.mjs';
import { pickEngine, ocrCanvas } from './ocrlocal.mjs';
import { findProblemAnchors, needsScan, pageGarbled, scannedAnchors, fillAnchorGaps, addSubAnchors, addSections, imageNumberBook, betterByCue, gapFill, photoNumbers, dupPages, withoutDup, copyDupAnchors } from './lib/detect.mjs';
import { modelFill } from './lib/detect/modelfill.mjs';

const OCR_W = 1800; // 글자 인식용 쪽 그림 가로 크기(px)
// 자체 인식이 쪽 전체에서 글자 자리를 찾을 때의 긴 변 크기. 원래 크기(2400)보다 줄인 1600 이 문제 번호를 더 잘 찾고(올림포스 7쪽: 58개 중 47 → 57) 빠름
// (큰 번호는 그림이 너무 크면 글자 자리 찾기 모델이 한 덩어리로 못 봄). 그림 속 작은 이름표를 읽는 단어 가리기는 원래 크기 그대로
const PAGE_DET_SIDE = 1600;
const BATCH0 = 4;
let cache = { v: -1, p: null };
// (12/06 속도) 기기 글자 인식(Vision)은 쪽 그림 만들기·PNG·인식을 여러 쪽 겹쳐서 돌림 — 읽는 그림·차례·결과는 그대로, 기다리는 시간만 줄임
//  자체 인식(WASM 한 줄기)은 겹쳐 돌릴 수 없어 예전처럼 하나씩
const OCR_PAR = 2, STRIP_PAR = 3, STRIP_AHEAD = 4, TEXT_PAR = 6;
/** 0..n-1 을 limit 개씩 겹쳐 돌리고 결과는 차례대로 */
// 점검용(맥 측정 도구만 켬): 단계마다 번호를 로그로 — globalThis.__detDbg = [쪽 번호…]
const dbgA = (tag, A) => { try { const P = globalThis.__detDbg; if (!P || !A) return; for (const p of P) say(`[찾기] dbg ${tag} ${p}: ` + (A[p] || []).map((a) => `${a.label || a.n}@${a.x.toFixed(3)},${a.y.toFixed(3)}${a.filled || a.guessed ? '?' : ''}`).join(' ')); } catch {} };
async function pool(n, limit, fn) {
  const out = new Array(n); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, n) }, async () => { while (next < n) { const k = next++; out[k] = await fn(k); } }));
  return out;
}
/** 한 번에 limit 개까지만 도는 줄 (먼저 넣은 것부터). low 로 넣은 일은 보통 일이 없을 때만 돌고, promote(약속) 하면 맨 앞으로 */
function limiter(limit) {
  let run = 0; const q = [], lo = [];
  const pump = () => { while (run < limit && (q.length || lo.length)) { const t = q.length ? q.shift() : lo.shift(); run++; Promise.resolve().then(t.fn).then(t.res, t.rej).finally(() => { run--; pump(); }); } };
  const sem = (fn, low = false) => { const t = { fn }; const p = new Promise((res, rej) => { t.res = res; t.rej = rej; }); p.task = t; (low ? lo : q).push(t); pump(); return p; };
  sem.promote = (p) => { const k = p && p.task ? lo.indexOf(p.task) : -1; if (k >= 0) { lo.splice(k, 1); q.unshift(p.task); pump(); } };
  return sem;
}
// (12/07 속도) 아이패드: 네이티브가 PDF 쪽을 바로 그려서 읽음 (그림을 웹으로 가져와 PNG 로 되돌려 보내지 않음). 디스크 파일 그대로일 때만(쪽 편집 전)
const OCR_NW = 2000; // 예전 길에서 쪽 그림이 실제로 만들어지던 가로 크기 (viewer.mjs nativeFull: 400 단위 올림)
const OCR_PAR_N = 3;
let nativeOcrBad = 0;
const nativeOcrOk = () => { const nv = window.native; return !!(nv && nv.platform === 'ios' && nv.ocrPdfPage && S.path && S.nativeV === S.docVersion && nativeOcrBad < 3 && !window.__noNativeOcr); };
// (12/13) 번호 찾기 모델(numdet 5판)로 빈칸 채우기 — lib/detect/modelfill.mjs. 모델·상자 글자 읽기는 네이티브(NumFill.swift)
//  넣은 번호는 guessed 라 화면에서 '확인 필요'로 보임. 끄기: window.__noModelFill = true
let modelHas = null;
async function modelFillStep(r, progress, v) {
  try {
    const nv = window.native;
    if (!r || !r.anchors || window.__noModelFill || !(nv && nv.numFill && S.path && S.nativeV === S.docVersion) || v !== S.docVersion) return r;
    if (modelHas == null) { const h = await nv.numFill({ op: 'has' }).catch(() => null); modelHas = !!(h && h.ok); }
    if (!modelHas) return r;
    const T = performance.now();
    let bad = 0, ms = 0;
    // 학습·검증 때와 같게 쪽 세로가 2200 이 되는 가로
    const wOf = (p) => { const z = S.sizes[p] || { w: 1, h: 1.414 }; return Math.max(400, Math.min(4096, Math.round(2200 * z.w / z.h))); };
    const ask = async (job) => { if (bad >= 3) return null; const o = await nv.numFill({ path: S.path, w: wOf(job.page), ...job }).catch(() => null); if (!o || o.error) { bad++; return null; } bad = 0; ms += o.ms || 0; return o; };
    const io = {
      detect: async (p) => { const o = await ask({ op: 'detect', page: p }); return o && Array.isArray(o.dets) ? o.dets : null; },
      read: async (p, boxes, mode) => { const o = await ask({ op: 'read', page: p, boxes, mode }); return o && Array.isArray(o.res) ? o.res : null; },
    };
    const out = await modelFill(r.anchors, io, { budgetMs: 90000, trace: !!window.__mfTraceOn, alive: () => v === S.docVersion, progress: (i, n) => { if (progress) progress(`빠진 번호 한 번 더 찾는 중… ${i + 1}/${n}쪽`); } });
    if (out.pages || out.why) say(`[찾기] 모델 채우기: 빈칸 쪽 ${out.pages}쪽 · 넣음 ${out.added.length}개${out.replaced ? `(짐작 ${out.replaced}개 바꿈)` : ''}${out.added.length ? ' (' + out.added.slice(0, 8).map(([p, n]) => `${p + 1}쪽 ${n}`).join(', ') + ')' : ''}${out.rej && out.rej.length ? ` · 거름 ${out.rej.length}` : ''}${out.read != null ? ` · 읽은 후보 ${out.read}(안 읽음 ${out.skipped})` : ''}${out.why ? ' · ' + out.why : ''} · ${secs(T)}초`);
    if (window.__mfTraceOn) window.__mfTrace = { A: r.anchors.map((l) => (l || []).map((a) => [a.n, +a.x.toFixed(3), +a.y.toFixed(3), a.sub ? 1 : 0, a.label || null, a.guessed || a.filled ? 1 : 0])), trace: out.trace || null, added: out.added, why: out.why }; // 채점 틀이 판정 기록을 가져감
    return out.added.length ? { ...r, anchors: out.anchors, model: out.added.length } : r;
  } catch (err) { console.warn('model fill', err); return r; }
}
/** → { lines } | null (못 하면 null → 예전 길) */
async function nativePageOcr(i, boost, strip) {
  if (!nativeOcrOk()) return null;
  const r = await window.native.ocrPdfPage({ path: S.path, page: i, w: OCR_NW, boost: !!boost, ...(strip ? { strip, zoom: 2.5, pad: 24 } : {}) }).catch(() => null);
  if (!r || r.error || !Array.isArray(r.items)) { nativeOcrBad++; return null; }
  nativeOcrBad = 0;
  return { lines: r.items, cw: r.cw, ch: r.ch, engine: 'device' };
}
/** 문제 상자·빠진 번호 찾기용 흑백 쪽 그림: 기기 엔진이 그릴 수 있으면 그걸로 (스캔 쪽을 pdf.js 로 풀면 쪽마다 몇 초씩 걸림), 아니면 pdf.js */
export async function grayPage(i, targetW = 1000) {
  try {
    const { pageBitmap } = await import('./viewer.mjs');
    const nv = window.native;
    // (12/11 속도) 맥도 — 기기 엔진이 그린 쪽 그림으로 (글자 PDF 의 문제 상자도 이 길: pdf.js 로 쪽마다 0.45초씩 그리던 것)
    if (nv && (nv.platform === 'ios' || nv.platform === 'darwin') && S.path && S.nativeV === S.docVersion && !window.__noNativeGray) {
      const bmp = await pageBitmap(i, targetW / S.sizes[i].w, { pri: 1 });
      if (bmp) {
        const c = document.createElement('canvas');
        c.width = targetW; c.height = Math.max(1, Math.round(targetW * bmp.height / bmp.width));
        const g = c.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high';
        g.drawImage(bmp, 0, 0, c.width, c.height);
        if (bmp.close) bmp.close();
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const gray = new Uint8Array(c.width * c.height);
        for (let k = 0, j = 0; j < gray.length; k += 4, j++) gray[j] = (d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11) | 0;
        const out = { gray, w: c.width, h: c.height, texts: [] };
        c.width = c.height = 0;
        return out;
      }
    }
  } catch { /* 아래 pdf.js 로 */ }
  return pageGray(await S.pdf.getPage(i + 1), targetW);
}
/** 기기 엔진으로 쪽 그림을 그릴 수 있나 (아이패드·맥, 디스크 파일 그대로일 때) — 그럴 때만 여러 쪽을 미리 걸어 둠 (pdf.js 는 메모리 때문에 한 쪽씩) */
export function nativeGrayOk() {
  const nv = window.native;
  return !!(nv && (nv.platform === 'ios' || nv.platform === 'darwin') && S.path && S.nativeV === S.docVersion && !window.__noNativeGray);
}
/** list 의 쪽마다 흑백 그림을 차례대로 fn(i, g) 에 — 기기 엔진이면 ahead 쪽 미리, 아니면 한 쪽씩. fn 이 false 를 돌려주면 멈춤 */
export async function eachGray(list, fn, ahead = 2, w = 1000) {
  const pre = new Map(), fast = nativeGrayOk();
  const get = (i) => { if (!pre.has(i)) { const p = grayPage(i, w); p.catch(() => {}); pre.set(i, p); } return pre.get(i); };
  for (let k = 0; k < list.length; k++) {
    if (fast) for (let q = k + 1; q <= Math.min(list.length - 1, k + ahead); q++) get(list[q]);
    const g = await get(list[k]); pre.delete(list[k]);
    if ((await fn(list[k], g)) === false) return;
  }
}
const say = (m) => { try { (window.__diagLog || console.log)(m); } catch {} };
const secs = (t0) => ((performance.now() - t0) / 1000).toFixed(1);

const count = (a) => (a ? a.reduce((s, l) => s + l.length, 0) : 0);

/**
 * → { texts:[{items}], anchors, scanned, ocr, ocrError }
 *   scanned && !ocr 이면 anchors=null (그림 모양으로 찾는 예전 방식을 쓸 것)
 * progress(msg): 진행 표시
 */
export function docTexts(progress) {
  // 이미 읽는 중이면(미리 읽어 두기 등) 그 읽기를 같이 기다림 — 진행 표시는 나중에 부른 쪽 것으로 바꿈
  if (cache.v === S.docVersion && cache.p) { if (progress && cache.sink) cache.sink.fn = progress; return cache.p; }
  const sink = { fn: progress || null };
  progress = (m) => { if (sink.fn) sink.fn(m); };
  const v = S.docVersion;
  const p0 = (async () => {
    const n = S.sizes.length;
    const T0 = performance.now();
    const texts = await pool(n, TEXT_PAR, async (i) => {
      if (progress && i % 5 === 0) progress(`문제 번호 읽는 중… ${i + 1}/${n}쪽`);
      return { items: await pageText(await S.pdf.getPage(i + 1)) };
    });
    say(`[찾기] 글자 읽기 ${n}쪽 ${secs(T0)}초`);
    const anchors = findProblemAnchors(texts);
    if (!needsScan(texts, anchors)) {
      // (12/06) 번호만 그림인 글자 PDF(N티켓 'DAY 01 / 03' 배지): 글자로는 표·식 속 숫자만 잡힘 → 글자 있는 쪽을 글자 인식으로 다시 읽어, 묻는 말이 붙은 번호가 뚜렷이 많아지면 그쪽으로
      //  (아이패드에서도 — 처음 한 번만 읽고 저장해 둠)
      if (imageNumberBook(texts, anchors)) {
        const list = []; texts.forEach((t, i) => { if (t.items.length >= 8) list.push(i); });
        const T1 = performance.now();
        const r = await ocrDoc(progress, v, list, 'imgnum').catch(() => ({}));
        say(`[찾기] 그림 번호 책: 글자 인식 ${list.length}쪽 ${secs(T1)}초${r.texts ? '' : ' (못 읽음)'}`);
        if (r.texts) {
          const byPage = new Map(list.map((p, k) => [p, r.texts[k]]));
          const mixed = texts.map((t, i) => byPage.get(i) || t);
          const a2 = findProblemAnchors(mixed, { ocr: true });
          if (betterByCue(texts, anchors, mixed, a2)) {
            // 옅은 색·흰 글씨 배지 번호는 쪽 전체 읽기에서 자주 빠짐 → 스캔본처럼 빠진 번호 자리만 크게 다시 읽음
            let a3 = a2;
            const banned = a2.banned || [], isBanned = (p, x, y) => banned.some((b) => b.p === p && Math.abs(b.y - y) < 0.012 && Math.abs(b.x - x) < 0.04);
            try { a3 = await zoomGaps(a2, progress, isBanned, mixed); } catch (err) { console.warn('zoom gaps', err); }
            return { texts: mixed, anchors: gapFill(mixed, addSections(mixed, addSubAnchors(mixed, a3))), scanned: false, ocr: true, hybrid: byPage.size };
          }
        }
      }
      // 글자 PDF인데 일부 쪽은 문제 번호가 글자가 아니라 그림(배지·윤곽선)인 교재: 글자는 있는데 번호를 못 찾은 쪽만 맥 글자 인식으로 다시 읽어 봄
      const holes = [];
      texts.forEach((t, i) => { if (t.items.length >= 8 && !anchors[i].length) holes.push(i); });
      if (holes.length >= 2) {
        const r = await ocrDoc(progress, v, holes, 'hybrid').catch(() => ({}));
        if (r.texts) {
          const byPage = new Map(holes.map((p, k) => [p, r.texts[k]]));
          let mixed = texts.map((t, i) => byPage.get(i) || t);
          let a2 = findProblemAnchors(mixed, { ocr: true });
          if (count(a2) > count(anchors) * 1.03 + 2) {
            // 그림 번호를 쓰는 교재로 확인됨 → 글자로 번호를 찾았던 쪽도(개념 상자 번호만 글자인 쪽 등) 전부 그림으로 다시 읽음
            const rest = [];
            texts.forEach((t, i) => { if (t.items.length >= 8 && !byPage.has(i)) rest.push(i); });
            if (rest.length) {
              const r2 = await ocrDoc(progress, v, rest, 'hybrid').catch(() => ({}));
              if (r2.texts) {
                rest.forEach((p, k) => byPage.set(p, r2.texts[k]));
                const mixed2 = texts.map((t, i) => byPage.get(i) || t);
                const a3 = findProblemAnchors(mixed2, { ocr: true });
                if (count(a3) >= count(a2)) { mixed = mixed2; a2 = a3; }
              }
            }
            return { texts: mixed, anchors: gapFill(mixed, addSections(mixed, addSubAnchors(mixed, a2))), scanned: false, ocr: true, hybrid: byPage.size };
          }
        }
      }
      // (12/07 수능 직업탐구: 글자 PDF 인데 마지막 쪽만 그림(글자층 없음) — 그 쪽의 22~30번이 통째로 빠졌음)
      //  글자가 거의 없는 쪽(8조각 밑)이 있으면 그 쪽만 글자 인식으로 읽어 보고, 번호 줄이 그 쪽에서 이어지면 그 쪽 번호만 보탬 (글자 쪽 번호는 그대로)
      const blanks = [];
      texts.forEach((t, i) => { if (t.items.length < 8 || pageGarbled(t.items)) blanks.push(i); }); // 글자층이 깨진 쪽(한글이 낯선 글자로 나옴)도 — 러시아어 문제지 첫 쪽의 1~7번
      if (blanks.length && blanks.length <= Math.max(3, n * 0.4) && count(anchors) >= 3 && !window.__noBlankOcr) {
        const T2 = performance.now();
        const r = await ocrDoc(progress, v, blanks, 'blank').catch(() => ({}));
        if (r.texts) {
          const byPage = new Map(blanks.map((p, k) => [p, r.texts[k]]));
          const got = blanks.filter((p) => ((byPage.get(p) || {}).items || []).length >= 8);
          say(`[찾기] 글자 없는 쪽 ${blanks.length}쪽 글자 인식 ${secs(T2)}초 · 글 있는 쪽 ${got.length}`);
          if (got.length) {
            const mixed = texts.map((t, i) => (got.includes(i) ? byPage.get(i) : t));
            const a2 = findProblemAnchors(mixed, { ocr: true });
            // 글자 쪽은 글자로 찾은 번호를 그대로 두고, 그림 쪽에서 찾은 번호만 — 앞뒤 쪽 번호와 이어질 때(앞 쪽 마지막 번호보다 크고 뒤 쪽 첫 번호보다 작음)
            const nums = (l) => l.filter((a) => a.n != null && !a.sub).map((a) => a.n);
            const out = anchors.map((l) => l.slice()); let add = 0;
            for (const p of got) {
              const mine = nums(a2[p] || []); if (!mine.length) continue;
              let lo = null, hi = null;
              for (let q = p - 1; q >= 0 && lo == null; q--) { const v2 = nums(anchors[q]); if (v2.length) lo = Math.max(...v2); }
              for (let q = p + 1; q < n && hi == null; q++) { const v2 = nums(anchors[q]); if (v2.length) hi = Math.min(...v2); }
              if ((lo == null || Math.min(...mine) > lo) && (hi == null || Math.max(...mine) < hi) && (lo == null || Math.min(...mine) <= lo + 3)) { out[p] = a2[p]; add += mine.length; }
            }
            if (add) { say(`[찾기] 글자 없는 쪽에서 번호 ${add}개 보탬`); return { texts: mixed, anchors: gapFill(mixed, addSections(mixed, addSubAnchors(mixed, out))), scanned: false, ocr: true, hybrid: got.length }; }
          }
        }
      }
      return { texts, anchors: gapFill(texts, addSections(texts, addSubAnchors(texts, anchors))), scanned: false, ocr: false };
    }
    // 스캔본: 맥 글자 인식으로 읽어서 글자 PDF와 같은 방식으로
    const T1 = performance.now();
    let r = await ocrDoc(progress, v, null, 'scan');
    if (r.error && pickEngine() === 'device' && v === S.docVersion && !window.__noLocalFallback) {
      say(`[찾기] 기기 글자 인식 실패(${String(r.error).slice(0, 80)}) → 잉크오버 자체 인식으로`);
      forceLocal = true;
      try { r = await ocrDoc(progress, v, null, 'scan'); } finally { forceLocal = false; }
    }
    say(`[찾기] 스캔 글자 인식 ${n}쪽 ${secs(T1)}초${r.cached ? ` (저장해 둔 ${r.cached}쪽)` : ''}${nativeOcrOk() ? ' · 바로 읽기' : ''}`);
    if (r.texts) {
      // (12/11) 같은 쪽이 두 번 든 스캔·풀이 쪽에 문제를 다시 실은 책: 겹친 쪽은 번호 줄기에서 빼고, 끝에 앞 쪽 번호를 그 자리에 붙임
      const dup = dupPages(r.texts), fullTexts = r.texts;
      if (dup.size) { r = { ...r, texts: withoutDup(r.texts, dup) }; say(`[찾기] 겹친 쪽 ${dup.size}개 (${[...dup].slice(0, 6).map(([q, o]) => `${o + 1}→${q + 1}`).join(' ')})`); }
      const undup = (A, T) => ({ anchors: copyDupAnchors(fullTexts, A, dup), texts: dup.size ? T.map((t, i) => (dup.has(i) ? fullTexts[i] : t)) : T });
      let a2 = findProblemAnchors(r.texts, { ocr: true });
      // 번호를 못 찾은 쪽이 많으면(옅은 색의 가는 번호를 쓰는 문제집): 그 쪽들만 색 글자를 진하게 해서 한 번 더 읽고, 새로 읽힌 글자를 보탬
      try {
        const holes = [];
        r.texts.forEach((t, i) => { if ((t.items || []).length >= 4 && !a2[i].length) holes.push(i); });
        if (holes.length >= 2 && holes.length >= r.texts.length * 0.25) {
          const inside = (o, q) => { const cx = q.x + (q.w || 0) / 2, cy = q.y + (q.h || 0) / 2; return cx >= o.x - 0.004 && cx <= o.x + (o.w || 0) + 0.004 && cy >= o.y - 0.004 && cy <= o.y + (o.h || 0) + 0.004; };
          const mixed = r.texts.slice();
          const boostRead = async (list) => {
            const r2 = await ocrDoc(progress && ((m) => progress(m.replace('스캔본 글자 인식 중', '옅은 번호 다시 읽는 중'))), v, list, 'scan', true);
            if (!r2.texts) return false;
            list.forEach((p, k) => { const old = r.texts[p].items || []; mixed[p] = { items: old.concat((r2.texts[k].items || []).filter((q) => !old.some((o) => inside(o, q)))) }; });
            return true;
          };
          // (12/11 속도) 번호를 끝내 못 읽는 책(156쪽 기출 — 쪽 거의 전부가 '빈 쪽')은 다시 읽어도 늘지 않는데 쪽 전체를 또 읽어 48초가 더 걸렸음:
          //  고르게 뽑은 쪽(4분의 1, 적어도 8쪽)을 먼저 읽어 번호가 늘 때만 나머지도 (옅은 번호 문제집은 쪽마다 같은 꼴이라 먼저 읽은 쪽에서 늘어남)
          const nP = Math.max(8, Math.ceil(holes.length / 4));
          const probe = holes.length <= nP ? holes : [...new Set(Array.from({ length: nP }, (_, k) => holes[Math.floor(k * holes.length / nP)]))];
          let a3 = null;
          if (await boostRead(probe)) {
            a3 = findProblemAnchors(mixed, { ocr: true });
            if (probe.length < holes.length && count(a3) > count(a2)) {
              const rest = holes.filter((p) => !probe.includes(p));
              if (await boostRead(rest)) a3 = findProblemAnchors(mixed, { ocr: true });
            }
          }
          if (a3 && count(a3) > count(a2)) { r.texts = mixed; a2 = a3; }
        }
      } catch (err) { console.warn('boost ocr', err); }
      // (12/11) 쪽 전체 읽기로 번호가 3개도 안 나온 스캔(혼자 있는 큰 굵은 'N.' 만 번호로 쓰는 시험지 — 메딕차트 입학테스트):
      //  예전엔 바로 그림 모양으로 찾아 상자 22개에 1~22 를 매겼음. 단마다 왼쪽 번호 줄 띠를 크게 키워 한 번 더 읽고 나온 글자를 보탬
      if (count(a2) < 3 && r.texts.length <= 60 && v === S.docVersion) {
        try {
          const T4 = performance.now();
          let mixed = await zoomFew(r.texts, progress, v);
          // (12/11 아이패드) 큰 'N.' 이 줄에 혼자 있는 시험지는 문제 안에 원래 책의 번호('9. 실수 전체의…')가 또 있음 →
          //  혼자 있는 번호가 3개 넘게 차례대로 있으면, 그 단 자리의 '번호+글' 줄은 번호가 아닌 글로 봄 (아이패드에서 7·8·9 가 안쪽 번호에 붙던 것)
          const bare = bareLabelOnly(mixed || r.texts);
          if (bare) mixed = bare.texts;
          const a3 = mixed ? findProblemAnchors(mixed, { ocr: true }) : null;
          say(`[찾기] 번호 적은 스캔: 번호 줄 띠 다시 읽기 ${secs(T4)}초 · 번호 ${count(a2)} → ${count(a3)}${bare ? ` · 혼자 있는 번호 ${bare.labels.join(',')} (안쪽 번호 ${bare.off}개 뺌)` : ''}`);
          if (a3 && count(a3) >= 3 && count(a3) > count(a2)) { r.texts = mixed; a2 = a3; }
        } catch (err) { console.warn('zoom few', err); }
      }
      if (count(a2) >= 3) {
        // 글자 인식이 놓친 번호(혼자 있는 굵은 "1." 등)는 그림 모양으로 채움
        const T2 = performance.now();
        // 번호 틀이 '번호 아님'으로 뺀 자리(제목·보기·꼬리말…)는 아래 두 채우기가 다시 넣지 못하게
        const banned = a2.banned || [];
        const isBanned = (p, x, y) => banned.some((b) => b.p === p && Math.abs(b.y - y) < 0.012 && Math.abs(b.x - x) < 0.04);
        dbgA('첫', a2);
        try {
          const before = a2;
          const f2 = await fillGaps(a2, r.texts, progress);
          a2 = banned.length ? f2.map((l, p) => l.filter((a) => (before[p] || []).includes(a) || !isBanned(p, a.x, a.y))) : f2;
        } catch (err) { console.warn('fill gaps', err); }
        const T3 = performance.now();
        dbgA('모양', a2);
        try { a2 = await zoomGaps(a2, progress, isBanned, r.texts); } catch (err) { console.warn('zoom gaps', err); }
        dbgA('띠', a2);
        say(`[찾기] 빠진 번호 그림 ${((T3 - T2) / 1000).toFixed(1)}초 · 띠 다시 읽기 ${secs(T3)}초 · 모두 ${secs(T0)}초`);
        a2 = gapFill(r.texts, addSections(r.texts, addSubAnchors(r.texts, a2))); // 단답형·서답형, 선택과목 이름 → 번호 차례 빈칸 메우기
        dbgA('끝', a2);
        const u = undup(a2, r.texts);
        return { texts: u.texts, anchors: u.anchors, scanned: true, ocr: true };
      }
      // (12/11) 문제 한두 개를 찍은 폰 사진: '0697' 같은 세·네 자리 번호 아래로 글이 이어지면 그것을 문제로
      if (r.texts && r.texts.length <= 3) {
        const ph = photoNumbers(r.texts);
        if (count(ph) >= 1) { say(`[찾기] 사진 속 문제 번호 ${count(ph)}개`); return { texts: r.texts, anchors: ph, scanned: true, ocr: true }; }
      }
      return { texts, anchors: null, scanned: true, ocr: false, ocrRead: r.texts.length > 3, ocrError: '글자 인식으로 번호를 못 찾음' }; // ocrRead: 글자는 읽었는데 번호가 없었음 (사진 한두 장은 예전대로 그림 모양으로)
    }
    return { texts, anchors: null, scanned: true, ocr: false, ocrError: r.error };
  })();
  // (12/13) 규칙 길이 끝난 뒤, 번호 차례에 빈칸이 남은 쪽만 번호 찾기 모델로 한 번 더 (모델이 든 앱·디스크 파일 그대로일 때만)
  const p = p0.then((r) => modelFillStep(r, progress, v));
  cache = { v, p, sink };
  p.then((r) => { if (cache.p === p) cache.r = r; }, () => {});
  p.catch(() => { if (cache.p === p) cache = { v: -1, p: null }; });
  return p;
}

/**
 * (12/07 속도) 맥: 스캔본을 열면 조용히 문제 번호를 미리 읽어 둠 → [문제 찾기]·번호로 가기를 누르면 기다림 없이 바로.
 * 글자 인식은 띄워 둔 다른 프로세스가 하므로 화면은 안 멈춤. 문서가 바뀌면 그만둠. 설정 '스캔본 미리 읽어 두기'(scan-pre)로 끔
 */
export async function prewarmScan() {
  try { if (localStorage.getItem('scan-pre') === '0') return false; } catch { /* 그대로 진행 */ }
  const nv = window.native, v = S.docVersion, n = S.sizes.length;
  if (!nv || nv.platform !== 'darwin' || !nv.ocrPdfW || pickEngine() !== 'device') return false;
  if (!S.pdf || !S.path || S.nativeV !== v || n < 2 || n > 600) return false;
  if (cache.v === v && cache.p) return false;
  if (S.pdf.lazyDoc && S.pdf.ready) await S.pdf.ready();
  // 몇 쪽만 먼저 봐서 스캔본일 때만 (글자 PDF 는 누를 때 읽어도 바로라 미리 안 함)
  const m = Math.min(n, 12), pick = [...new Set(Array.from({ length: m }, (_, k) => Math.floor(k * n / m)))];
  let scan = 0;
  for (const i of pick) { if (v !== S.docVersion) return false; if ((await pageText(await S.pdf.getPage(i + 1))).length < 8) scan++; }
  if (scan < pick.length * 0.8 || v !== S.docVersion || (cache.v === v && cache.p)) return false;
  const T0 = performance.now();
  const r = await docTexts(null);
  say(`[찾기] 스캔본 미리 읽어 둠 ${n}쪽 ${secs(T0)}초 · 번호 ${count(r.anchors)}개`);
  return true;
}

/** 몇 쪽만 글자 인식 → [items…] (못 읽으면 null) */
export async function ocrPagesList(list) {
  const r = await ocrDoc(null, S.docVersion, list).catch(() => ({}));
  return r.texts ? r.texts.map((t) => t.items || []) : null;
}
// 기기 인식(맥·아이패드 Vision)이 없어도 잉크오버 자체 인식으로 읽음 → 어느 기기에서나 됨
export const canOcr = () => true;

/** 이미 읽어 둔 글자(글자 인식 포함)가 있으면 바로, 없으면 null (새로 읽지 않음) */
export function peekTexts() { return cache.v === S.docVersion && cache.r ? cache.r.texts : null; }

/** 쪽 하나를 글자 인식용 그림(가로 OCR_W)으로: 기기 엔진이 그릴 수 있으면 그걸로(큰 스캔 책에서 pdf.js 를 안 깨움), 아니면 pdf.js */
/** 옅은 색 글자(연두·분홍·하늘색의 가는 문제 번호)를 진하게: 색이 있는 점만 어둡게 (검은 글자·흰 바탕·옅은 바탕색은 그대로) */
function boostColor(c) {
  const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let k = 0; k < d.length; k += 4) {
    const r = d[k], gg = d[k + 1], b = d[k + 2];
    const mx = r > gg ? (r > b ? r : b) : gg > b ? gg : b, mn = r < gg ? (r < b ? r : b) : gg < b ? gg : b;
    if (mx - mn > 45) { const v = Math.round(mn * 0.3); d[k] = d[k + 1] = d[k + 2] = v; }
  }
  g.putImageData(im, 0, 0);
  return c;
}
let drawLock = Promise.resolve(), drawN = 0;
export async function pageCanvas(i, boost = false) {
  if (boost) return boostColor(await pageCanvas(i));
  const c = document.createElement('canvas');
  const sc = OCR_W / S.sizes[i].w;
  let bmp = null;
  try { const { pageBitmap } = await import('./viewer.mjs'); bmp = await pageBitmap(i, sc, { pri: 1 }); } catch { /* 아래 pdf.js 로 */ }
  if (bmp) {
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return c;
  }
  // (12/07) pdf.js 로 그릴 때는 한 번에 한 쪽만 — 두 쪽을 겹쳐 그리면 조각 그림이 많은 쪽(쪽마다 1억 화소)에서 메모리가 두 배로 들어 화면이 죽음. 글자 인식은 그대로 겹쳐서 함
  const prevDraw = drawLock; let release; drawLock = new Promise((r) => { release = r; });
  try { await prevDraw; } catch { /* 앞 쪽이 실패해도 이어 감 */ }
  try {
  const page = await S.pdf.getPage(i + 1);
  const k = OCR_W / page.getViewport({ scale: 1 }).width, vp = page.getViewport({ scale: k });
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  await renderPage(page, c, k).promise;
  // (12/07) 그린 뒤 그 쪽의 그림 조각·그리기 목록을 바로 놓아 줌 — 조각 그림 수천 장으로 된 스캔 PDF(수능 2010 16쪽)를 잇달아 그리면 10쪽쯤에서 화면이 통째로 죽었음
  try { page.cleanup(); } catch { /* 그리는 중이면 못 놓음 — 그냥 둠 */ }
  // 문서가 쥐고 있는 풀어 둔 그림들도 네 쪽마다 놓음 (화면이 다른 쪽을 그리는 중이면 pdf.js 가 거절 — 그럼 다음에)
  if (++drawN % 4 === 0) { try { await S.pdf.cleanup(true); } catch { /* 다음에 */ } }
  } finally { release(); }
  return c;
}

/** 글자 인식 (설정 '글자 인식': 기기 것 또는 잉크오버 자체). only: 읽을 쪽 번호들(0부터, 생략하면 전부) → { texts: only 순서대로 [{items}] } */
const SLOW_MAX = 400; // (11/15: 80 → 400. 80쪽 넘는 스캔 책은 글자 인식을 아예 안 하고 그림 모양으로만 찾아 엉뚱한 상자가 나왔음 — 오래 걸려도 읽는 편이 나음)
// (12/11) 기기 글자 인식이 안 될 때(맥 Vision 오류 등) 잠깐 자체 인식으로 돌려 읽음
let forceLocal = false;
async function ocrDoc(progress, v, only = null, kind = 'search', boost = false) {
  const native = window.native;
  const engine = forceLocal ? 'local' : pickEngine();
  // 맥 기기 인식은 4쪽씩 한 번에(프로세스 한 번), 그 밖(아이패드 Vision·자체 인식)은 한 쪽씩
  const batchDev = engine === 'device' && native.ocrPages && (native.platform === 'darwin' || window.__ocrReplay);
  const list = only || S.sizes.map((_, i) => i);
  const n = list.length;
  // 글자 PDF 의 그림 번호 보충(hybrid)은 맥 기기 인식에서만(예전 그대로), 스캔본 전체 읽기는 한 쪽씩 읽는 길이면 SLOW_MAX 쪽까지
  if (!batchDev && kind === 'hybrid') return { error: '맥에서만 지원' };
  if (!batchDev && (kind === 'scan' || kind === 'imgnum') && n > SLOW_MAX) return { error: `쪽이 많아(${n}쪽) 이 기기에선 글자 인식으로 문제 번호를 찾기 어려워요 (${SLOW_MAX}쪽까지)` };
  // 전에 읽어 저장해 둔 쪽(문서마다 textcache — 검색도 같이 씀)은 다시 읽지 않음: 두 번째부터 문제 찾기가 바로 (11/16)
  // 같은 인식 엔진으로 읽은 것만 (_eng). 진하게 다시 읽은 것(boost)은 'b쪽번호' 칸에
  // 진하게 다시 읽은 쪽은 'b쪽번호' 로 따로 (검색은 숫자 칸만 봄)
  // 쪽을 지우거나 옮긴 뒤(아직 저장 전)는 디스크 파일과 쪽 번호가 달라 저장해 둔 글자 인식을 쓰지 않음 (11/25 검토: 문제 영역이 엉뚱한 쪽에)
  const useDisk = (kind === 'scan' || kind === 'hybrid' || kind === 'imgnum') && S.path && S.nativeV === S.docVersion && native.textCacheGet && native.textCachePut;
  const K = (p) => (boost ? 'b' + p : p);
  let disk = null;
  if (useDisk) { try { const d = await native.textCacheGet(S.path); if (d && d._eng === engKey(engine)) disk = d; } catch {} }
  // (12/11) 스캔본인데 저장해 둔 쪽이 거의 다 비어 있으면 믿지 않음 — 맥 Vision 이 실패한 쪽을 빈 쪽으로 저장하던 판(그 책은 계속 그림 모양으로만 찾았음)
  if (disk && kind === 'scan') { const got = list.map((p) => disk[K(p)]).filter(Array.isArray); if (got.length >= 4 && got.filter((x) => !x.length).length > got.length * 0.6) disk = null; }
  if (disk) {
    const miss = list.filter((p) => !Array.isArray(disk[K(p)]));
    if (!miss.length) return { texts: list.map((p) => ({ items: disk[K(p)] })), cached: n };
    if (miss.length < n) {
      if (progress) progress(`저장해 둔 글자 ${n - miss.length}쪽 · 남은 ${miss.length}쪽 읽는 중…`);
      const r = await ocrDoc(progress, v, miss, kind, boost);
      if (!r.texts) return r;
      const got = new Map(miss.map((p, k) => [p, r.texts[k]]));
      return { texts: list.map((p) => got.get(p) || { items: disk[K(p)] }), cached: n - miss.length };
    }
  }
  const out = [];
  const own = engine === 'local' ? ' (잉크오버 자체 인식)' : '';
  const save = (from) => {
    if (!useDisk || v !== S.docVersion) return;
    const pages = { _eng: engKey(engine) };
    for (let k = from; k < out.length; k++) pages[K(list[k])] = (out[k].items || []).map((o) => ({ str: o.str, x: +o.x.toFixed(4), y: +o.y.toFixed(4), w: +(o.w || 0).toFixed(4), h: +(o.h || 0).toFixed(4), ...(o.wb ? { wb: o.wb } : {}) }));
    native.textCachePut(S.path, pages).catch(() => {});
  };
  let saved = 0;
  const BATCH = (engine === 'device' && nativeOcrOk()) ? 6 : BATCH0;
  for (let i = 0; i < n; i += BATCH) {
    if (out.length - saved >= 20) { save(saved); saved = out.length; } // 20쪽마다 (중간에 끊겨도 읽은 데까지는 남게)
    if (progress) progress(only ? `그림으로 된 문제 번호 읽는 중… ${Math.min(i + BATCH, n)}/${n}쪽` : `스캔본 글자 인식 중${own}… ${Math.min(i + BATCH, n)}/${n}쪽`);
    const tag = `${S.name}#${list.slice(i, i + BATCH).join(",")}${boost ? '+' : ''}`;
    // (12/07 속도) 맥: 디스크 파일 그대로면 맥 엔진이 쪽을 그려 띄워 둔 인식 줄로 바로 읽음 (쪽 그림을 화면으로 가져와 PNG 로 되돌려 보내지 않음). 못 읽은 쪽이 있으면 그 묶음은 예전 길
    let direct = null;
    if (batchDev && !boost && native.platform === 'darwin' && native.ocrPdfW && S.path && S.nativeV === S.docVersion && !window.__ocrReplay && !window.__noNativeOcr) {
      const r = await native.ocrPdfPages(S.path, list.slice(i, i + BATCH), OCR_NW).catch(() => null);
      if (Array.isArray(r) && r.length === Math.min(n, i + BATCH) - i && r.every(Array.isArray)) direct = r;
    }
    if (direct) out.push(...direct.map((items) => ({ items })));
    else if (batchDev) {
      const pngs = await pool(Math.min(n, i + BATCH) - i, OCR_PAR, async (q) => {
        const c = await pageCanvas(list[i + q], boost);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        const png = new Uint8Array(await blob.arrayBuffer());
        c.width = c.height = 0;
        return png;
      });
      const r = await native.ocrPages(pngs, tag);
      if (!r || r.error) return { error: (r && r.error) || '글자 인식 실패' };
      out.push(...r.map((items) => ({ items })));
    } else {
      // 기기 인식(아이패드 Vision)은 OCR_PAR 쪽씩 겹쳐서, 자체 인식은 하나씩. 결과는 쪽 차례대로
      const fast = engine === 'device' && nativeOcrOk();
      const rs = await pool(Math.min(n, i + BATCH) - i, fast ? OCR_PAR_N : engine === 'device' ? OCR_PAR : 1, async (q) => {
        const k = i + q;
        if (v !== S.docVersion) return { error: '문서가 바뀜' };
        if (fast) { const r = await nativePageOcr(list[k], boost, null); if (r) return r; }
        const c = await pageCanvas(list[k], boost);
        const r = await ocrCanvas(c, { engine, tag: `${S.name}#${list[k]}${boost ? '+' : ''}`, maxSide: PAGE_DET_SIDE });
        c.width = c.height = 0;
        return r;
      });
      for (const r of rs) {
        if (r.error) return { error: r.error };
        out.push({ items: r.lines.filter((t) => t.conf == null || t.conf >= 0.25) }); // (Vision 믿음값은 0.3·0.5·1 세 단계 — 0.3 이 반올림돼 와도 안 버리게, 12/02)
      }
    }
    if (v !== S.docVersion) return { error: '문서가 바뀜' };
  }
  if (out.length > saved) save(saved);
  return { texts: out };
}
/** 저장해 둔 글자를 다시 써도 되는 인식 엔진 표시 (자체 인식 설정을 바꾸면 PAGE_DET_SIDE 처럼 값이 바뀜) */
const engKey = (engine) => engine === 'local' ? 'local-' + PAGE_DET_SIDE : (window.native && window.native.platform === 'darwin' ? 'mac' : 'device') + '-' + OCR_W;

/**
 * (12/11) 번호가 거의 안 읽힌 스캔: 쪽마다 두 단의 왼쪽 글 시작 자리(번호 줄)를 좁은 띠로 잘라 2.5배로 읽어,
 * 줄 머리가 'N.'·'N' 인 조각만 쪽 글자에 보탬(이미 있는 글자와 겹치면 안 보탬). 보탠 글자로 번호 찾기를 다시 하는 건 부르는 쪽.
 */
async function zoomFew(texts, progress, v) {
  const out = texts.map((t) => ({ items: (t.items || []).slice() }));
  const strips = [];
  texts.forEach((t, p) => {
    const it = (t.items || []).filter((o) => o.y > 0.04 && o.y < 0.95);
    if (it.length < 4) return;
    for (const hf of [0, 1]) {
      const xs = it.filter((o) => (o.x > 0.47) === (hf === 1)).map((o) => o.x).sort((a, b) => a - b);
      if (xs.length < 3) continue;
      strips.push({ p, cx: xs[Math.floor(xs.length * 0.15)] });
    }
  });
  if (!strips.length || strips.length > 120) return null;
  // 번호 없는 스캔(판서·필기 노트)에서 오래 걸리지 않게: 고르게 뽑은 쪽 6개를 먼저 읽고, 거기서 번호꼴이 2개도 안 나오면 그만
  const pages = [...new Set(strips.map((st) => st.p))];
  const probe = new Set(pages.length <= 6 ? pages : Array.from({ length: 6 }, (_, k) => pages[Math.floor(k * pages.length / 6)]));
  strips.sort((a, b) => (probe.has(b.p) - probe.has(a.p)) || a.p - b.p);
  const nProbe = strips.filter((st) => probe.has(st.p)).length;
  const inside = (o, q) => { const cx = q.x + (q.w || 0) / 2, cy = q.y + (q.h || 0) / 2; return cx >= o.x - 0.004 && cx <= o.x + (o.w || 0) + 0.004 && cy >= o.y - 0.004 && cy <= o.y + (o.h || 0) + 0.004; };
  let added = 0, k = 0, src = null, srcP = -1;
  for (const st of strips) {
    if (v !== S.docVersion) { if (src) src.width = src.height = 0; return null; }
    if (k === nProbe && added < 2) break;
    k++; // (미리 읽기처럼 progress 가 없을 때도 세야 먼저 읽기 6쪽에서 멈춤)
    if (progress) progress(`번호 자리 다시 읽는 중… ${k}/${strips.length}`);
    if (srcP !== st.p) { if (src) src.width = src.height = 0; src = await pageCanvas(st.p); srcP = st.p; }
    const rx = Math.max(0, st.cx - 0.035), rw = 0.16, Z = 2.5, pad = 24;
    const sx = Math.round(rx * src.width), sw = Math.round(rw * src.width), y0 = Math.round(0.04 * src.height), y1 = Math.round(0.95 * src.height);
    // 긴 띠는 넷으로 나눠(조금씩 겹쳐) 읽음 — 인식기가 길쭉한 그림을 줄여 읽지 않게
    const N = 4, step = (y1 - y0) / N;
    for (let q = 0; q < N; q++) {
      const py = Math.max(0, Math.round(y0 + q * step - 20)), ph = Math.min(src.height - py, Math.round(step + 40));
      const c = document.createElement('canvas');
      c.width = Math.round(sw * Z) + pad * 2; c.height = Math.round(ph * Z) + pad * 2;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, sx, py, sw, ph, pad, pad, c.width - pad * 2, c.height - pad * 2);
      const cw = c.width, ch = c.height;
      let r;
      try { r = await ocrCanvas(c, { tag: `${S.name}#${st.p}f${q}` }); } finally { c.width = c.height = 0; }
      if (!r || r.error) continue;
      for (const t of r.lines || []) {
        const s = String(t.str || '').trim();
        if (!/^[^\d가-힣A-Za-z]{0,2}\d{1,2}\s*[.)]?(\s|$)/.test(s) || /^\s*[①-⑳]/.test(s)) continue;
        const x = rx + ((t.x * cw - pad) / (cw - pad * 2)) * rw, y = (py + ((t.y * ch - pad) / (ch - pad * 2)) * ph) / src.height;
        const w = ((t.w || 0) * cw / (cw - pad * 2)) * rw, h = ((t.h || 0) * ch / (ch - pad * 2)) * ph / src.height;
        if (x - st.cx > 0.04 || x - st.cx < -0.03) continue; // 번호 줄 자리에서 시작하는 것만
        const o = { str: s, x, y, w, h };
        if (out[st.p].items.some((a) => inside(a, o) || (Math.abs(a.x - x) < 0.012 && Math.abs(a.y - y) < 0.008))) continue;
        out[st.p].items.push(o); added++;
      }
    }
  }
  if (src) src.width = src.height = 0;
  return added ? out : null;
}

/**
 * (12/11) 줄에 'N.' 만 혼자 있는 번호(큰 문제 번호)가 읽는 차례대로 3개 넘게 늘어나면, 그 번호들이 선 세로줄 근처에서
 * '번호. 글…' 로 시작하는 줄(원래 책의 문제 번호를 함께 찍은 것)의 앞 번호를 떼어 낸 글자 목록을 돌려줌. 아니면 null
 */
function bareLabelOnly(texts) {
  if (!texts) return null;
  const lab = [];
  texts.forEach((t, p) => (t.items || []).forEach((o) => {
    const m = /^(\d{1,2})\s*[.)]$/.exec(String(o.str || '').trim());
    if (m && (o.x < 0.2 || (o.x > 0.45 && o.x < 0.7))) lab.push({ p, n: +m[1], x: o.x, y: o.y, col: o.x > 0.45 ? 1 : 0 });
  }));
  lab.sort((a, b) => a.p - b.p || a.col - b.col || a.y - b.y);
  for (let i = lab.length - 1; i > 0; i--) if (lab[i].n === lab[i - 1].n && lab[i].p === lab[i - 1].p) lab.splice(i, 1); // 같은 번호를 두 번 읽은 것
  if (lab.length < 3 || !lab.every((l, i) => !i || l.n > lab[i - 1].n)) return null;
  const xs = [0, 1].map((c) => lab.filter((l) => l.col === c).map((l) => l.x));
  let off = 0;
  const out = texts.map((t) => ({ items: (t.items || []).map((o) => {
    const m = /^[^\d가-힣A-Za-z①-⑳]{0,2}\d{1,2}\s*[.)]\s*(\S.*)$/.exec(String(o.str || '').trim());
    if (!m || !xs[o.x > 0.45 ? 1 : 0].some((cx) => Math.abs(cx - o.x) < 0.04)) return o;
    off++; return { ...o, str: m[1] };
  }) }));
  return off ? { texts: out, labels: lab.map((l) => l.n), off } : null;
}

/** 번호가 빈 곳(2 다음 4 등)과 맨 앞이 있는 쪽만 그림 모양 후보를 구해 채움 */
async function fillGaps(anchors, texts, progress) {
  const flat = [];
  anchors.forEach((l, p) => l.forEach((a) => flat.push({ p, n: a.n })));
  flat.sort((a, b) => a.p - b.p);
  const need = new Set();
  if (flat.length && flat[0].n > 1 && flat[0].n <= 4) { need.add(flat[0].p); if (flat[0].p > 0) need.add(flat[0].p - 1); }
  // 같은 쪽 안 순서는 fillAnchorGaps 가 봄. 여기선 쪽 범위만
  const order = [];
  anchors.forEach((l, p) => l.slice().sort((a, b) => (a.x > 0.45) - (b.x > 0.45) || a.y - b.y).forEach((a) => order.push({ p, n: a.n })));
  for (let i = 0; i + 1 < order.length; i++) {
    const d = order[i + 1].n - order[i].n;
    if (d >= 2 && d <= 5 && order[i + 1].p - order[i].p <= 2) for (let p = order[i].p; p <= order[i + 1].p; p++) need.add(p);
  }
  if (!need.size) return anchors;
  const shapes = new Map();
  let k = 0;
  for (const p of [...need].sort((a, b) => a - b)) {
    if (progress) progress(`빠진 번호 확인 중… ${++k}/${need.size}`);
    const g = await grayPage(p, 1000);
    shapes.set(p, scannedAnchors(g.gray, g.w, g.h, { candidates: true }).filter((c) => c.dotShape && c.gap >= 0.012 && c.w < 0.05));
  }
  return fillAnchorGaps(anchors, shapes, texts);
}

/**
 * 그래도 빈 번호(2 다음 4): 그 사이 번호 줄 자리(왼쪽 좁은 띠)만 크게 키워 한 번 더 읽음.
 * 쪽 전체를 읽을 때는 손글씨·옅은 색에 묻혀 놓친 번호가 좁은 띠에서는 읽히는 일이 많음. 빠진 번호와 숫자가 같을 때만 넣음.
 */
// 한 문서에서 다시 읽는 띠 수 한도: 16 → 쪽 수에 맞춰 (12/02: 317쪽 책에서 빈 번호 18곳 중 앞의 몇 곳만 다시 읽고 끝났음. 띠 하나는 쪽 하나 읽기보다 훨씬 빠름)
// (12/03) 큰 빈 곳(번호 40개·4쪽까지)도 다시 읽음 — 스캔 77개 문서 재기: 찾음 8950 → 9021, 엉뚱한 번호 495 → 494. 띠 수 한도도 그만큼 (문서에서 가장 많던 것 163띠)
const zoomMax = (pages) => Math.max(16, Math.min(600, Math.round(pages * 1.2)));
const GAP_MAX = 40, GAP_PAGES = 4;
async function zoomGaps(anchors, progress, isBanned = null, texts = null) {
  // 선지 줄('① 3  ② 5 …')에서 띠가 '3' 만 읽은 것: 쪽 전체 읽기에 같은 단·같은 높이에 동그라미 번호가 둘 넘게 있으면 번호 아님 (12/06)
  const choiceLine = (p, x, y) => !!texts && ((texts[p] || {}).items || []).filter((o) => /^\s*[①-⑤]/.test(String(o.str)) && Math.abs(o.y - y) < 0.012 && (o.x > 0.47) === (x > 0.47)).length >= 2;
  const half = (a) => (a.x > 0.45 ? 1 : 0);
  const flat = [];
  anchors.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub) flat.push({ p, a, k: p * 100 + half(a) * 10 + a.y }); }));
  if (flat.length < 4) return anchors;
  flat.sort((u, v) => u.k - v.k);
  const med = (v) => v.slice().sort((x, y) => x - y)[v.length >> 1];
  const cx = [0, 1].map((hf) => { const v = flat.filter((f) => half(f.a) === hf).map((f) => f.a.x); return v.length ? med(v) : null; });
  // (12/03) 쪽 짝·홀마다 번호 자리가 다른 책(펼침면 여백 — 마플시너지): 짝·홀 따로 가운데 값도 띠로 (맥에서 흉내 낸 재기: 스캔 문제집 빠짐 87 → 33)
  const cxp = [0, 1].map((par) => [0, 1].map((hf) => { const v = flat.filter((f) => half(f.a) === hf && f.p % 2 === par).map((f) => f.a.x); return v.length >= 8 ? med(v) : cx[hf]; }));
  const strips = [], ZOOM_MAX = zoomMax(anchors.length);
  const medH = med(flat.map((f) => f.a.h || 0.015));
  for (let i = 0; i + 1 < flat.length && strips.length < ZOOM_MAX; i++) {
    const lo = flat[i], hi = flat[i + 1], miss = hi.a.n - lo.a.n - 1;
    if (miss < 1 || miss > GAP_MAX || hi.p - lo.p > GAP_PAGES) continue;
    const want = []; for (let n = lo.a.n + 1; n < hi.a.n; n++) want.push(n);
    const add = (p, hf, y0, y1) => {
      if (y1 - y0 <= 0.03) return;
      const xs = [cxp[p % 2][hf], cx[hf]].filter((v) => v != null);
      xs.forEach((v, q) => { if (q === 0 || Math.abs(v - xs[0]) > 0.02) strips.push({ p, hf, y0, y1, want, gid: i, cx: v }); });
    };
    const hl = half(lo.a), hh = half(hi.a);
    if (lo.p === hi.p && hl === hh) {
      add(lo.p, hl, lo.a.y + 0.02, hi.a.y - 0.004);
      // (12/03) 가로로 읽는 책(01 왼위 · 02 오른위 · 03 왼아래 · 04 오른아래 — 강윤구 기출): 빠진 03 은 같은 단 사이가 아니라 옆 단 아래쪽 → 옆 단의 같은 높이 띠도
      add(lo.p, 1 - hl, Math.max(0.04, lo.a.y - 0.02), Math.min(0.93, hi.a.y + 0.08));
    }
    else {
      add(lo.p, hl, lo.a.y + 0.02, 0.93);
      if (lo.p === hi.p) { /* 왼쪽 단 → 오른쪽 단 */ } else { if (hl === 0) add(lo.p, 1, 0.04, 0.93); for (let q = lo.p + 1; q < hi.p; q++) { add(q, 0, 0.04, 0.93); add(q, 1, 0.04, 0.93); } if (hh === 1) add(hi.p, 0, 0.04, 0.93); }
      add(hi.p, hh, 0.04, hi.a.y - 0.004);
    }
  }
  // (12/03) 묶음 첫 번호들(1 · 2 …)을 못 읽어 묶음이 3 · 4 부터 시작: 그 앞(같은 쪽 위, 앞 두 쪽)의 번호 줄 띠를 다시 읽어 1 ~ 앞 번호까지
  //  (한 자리 번호를 가는 글씨로 쓴 기출 문제집 — 수분감: 단원마다 1~8 이 통째로 빠졌음)
  for (let i = 0; i < flat.length && strips.length < ZOOM_MAX; i++) {
    const hi = flat[i], lo = flat[i - 1];
    if (hi.a.n < 2 || hi.a.n > 9 || (lo && lo.a.n < hi.a.n)) continue;
    const want = []; for (let n = 1; n < hi.a.n; n++) want.push(n);
    const p0 = Math.max(lo ? lo.p : 0, hi.p - 2), gid = 'h' + i;
    const add = (p, hf, y0, y1) => {
      if (y1 - y0 <= 0.03) return;
      const xs = [cxp[p % 2][hf], cx[hf]].filter((v) => v != null);
      xs.forEach((v, q) => { if (q === 0 || Math.abs(v - xs[0]) > 0.02) strips.push({ p, hf, y0, y1, want, gid, cx: v }); });
    };
    const hh = half(hi.a);
    for (let p = p0; p < hi.p; p++) {
      for (const hf of [0, 1]) {
        const y0 = lo && p === lo.p ? (hf < half(lo.a) ? 1 : hf === half(lo.a) ? lo.a.y + 0.02 : 0.04) : 0.04;
        add(p, hf, y0, 0.93);
      }
    }
    add(hi.p, hh, lo && lo.p === hi.p && half(lo.a) === hh ? lo.a.y + 0.02 : 0.04, hi.a.y - 0.004);
    if (hh === 1 && !(lo && lo.p === hi.p && half(lo.a) === 1)) add(hi.p, 0, lo && lo.p === hi.p ? lo.a.y + 0.02 : 0.04, 0.93);
  }
  if (!strips.length) return anchors;
  const out = anchors.map((l) => l.slice());
  const found = new Set();
  const pages = new Map();
  // (12/06 속도) 기기 인식이면 앞으로 읽을 띠 몇 개를 미리 잘라 인식을 걸어 둠(한 번에 STRIP_PAR 개). 결과를 쓰는 차례·규칙은 예전과 똑같음:
  //  띠 차례대로, 처음 읽기에서 찾던 번호가 안 나왔을 때만 진하게 읽은 결과를 봄. 이미 필요 없어진 띠·진하게 읽기는 시작 전이면 건너뜀
  const dev = pickEngine() === 'device';
  const sem = limiter(dev ? STRIP_PAR : 1);
  const skipAll = (st) => st.want.every((n) => found.has(st.gid + ':' + n));
  const toPng = async (c) => new Uint8Array(await (await new Promise((res) => c.toBlob(res, 'image/png'))).arrayBuffer());
  /** 띠 하나 자르기 → 조각마다 { py, ph, cw, ch, pass(boost) → 인식 결과, cancel() } */
  const prep = async (st, k) => {
    if (dev && nativeOcrOk()) {
      // (12/07 속도) 네이티브가 쪽을 그려 띠를 잘라 바로 읽음 — 자리 셈은 아래 예전 길과 같음(쪽 그림 가로 OCR_NW)
      const rx = Math.max(0, st.cx - 0.035), rw = 0.16, W = OCR_NW, H = Math.max(1, Math.round(OCR_NW * S.sizes[st.p].h / S.sizes[st.p].w));
      const sx = Math.round(rx * W), sw = Math.round(rw * W), sy = Math.round(st.y0 * H), sh = Math.round((st.y1 - st.y0) * H);
      const parts = sh > sw * 4 ? [[sy, Math.ceil(sh / 2) + 20], [sy + Math.floor(sh / 2) - 20, Math.ceil(sh / 2) + 20]] : [[sy, sh]];
      return {
        rx, rw, pad: 24, srcH: H,
        parts: parts.map(([py, ph]) => {
          const part = { py, ph, cw: 0, ch: 0, off: false };
          const run = (q) => sem(async () => {
            if (part.off || (q === 1 && part.got)) return { error: 'skip' };
            const r = await nativePageOcr(st.p, q === 1, { x: sx, y: py, w: sw, h: ph });
            if (!r) return { error: 'native' };
            part.cw = r.cw; part.ch = r.ch;
            return r;
          }, q === 1);
          // (12/11 속도) 진하게 읽기는 '놀 때만' 미리: 그대로 읽기에서 번호가 나오면 안 읽음(part.got), 필요해지면 줄 맨 앞으로 — 예전엔 둘 다 같이 걸어 글자 인식이 두 배였음
          const r = [run(0), run(1)];
          r.forEach((pr) => pr.catch(() => {}));
          part.pass = (boost) => { if (boost) sem.promote(r[1]); return r[boost ? 1 : 0]; };
          part.cancel = () => { part.off = true; };
          return part;
        }),
      };
    }
    if (!pages.has(st.p)) { if (pages.size >= 2) { const [p0, c0] = pages.entries().next().value; c0.width = c0.height = 0; pages.delete(p0); } pages.set(st.p, await pageCanvas(st.p)); }
    const src = pages.get(st.p);
    const rx = Math.max(0, st.cx - 0.035), rw = 0.16, Z = 2.5;
    const sx = Math.round(rx * src.width), sw = Math.round(rw * src.width), sy = Math.round(st.y0 * src.height), sh = Math.round((st.y1 - st.y0) * src.height);
    // 너무 긴 띠는 위아래 둘로 (인식기가 길쭉한 그림을 줄여 읽지 않게)
    const parts = sh > sw * 4 ? [[sy, Math.ceil(sh / 2) + 20], [sy + Math.floor(sh / 2) - 20, Math.ceil(sh / 2) + 20]] : [[sy, sh]];
    const pad = 24;
    const cut = (py, ph) => {
      const c = document.createElement('canvas');
      c.width = Math.round(sw * Z) + pad * 2; c.height = Math.round(ph * Z) + pad * 2;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, sx, py, sw, ph, pad, pad, c.width - pad * 2, c.height - pad * 2);
      return c;
    };
    const tag = (boost) => `${S.name}#${st.p}z${k}${boost ? '+' : ''}`;
    const srcH = src.height;
    return {
      rx, rw, pad, srcH,
      parts: parts.map(([py, ph]) => {
        if (!dev) {
          // 하나씩 읽는 길: 쓸 때 자르고 읽음 (예전 그대로)
          let c = null;
          const part = { py, ph, cw: 0, ch: 0, pass: (boost) => { if (!c) { c = cut(py, ph); part.cw = c.width; part.ch = c.height; } if (boost) boostColor(c); return ocrCanvas(c, { tag: tag(boost) }); }, cancel: () => { if (c) c.width = c.height = 0; } };
          return part;
        }
        const c = cut(py, ph);
        const part = { py, ph, cw: c.width, ch: c.height, off: false };
        // 그림 두 장(그대로 · 진하게)을 먼저 PNG 로 떠 두고 캔버스는 바로 비움
        const pngs = (async () => { const a = await toPng(c); boostColor(c); const b = await toPng(c); c.width = c.height = 0; return [a, b]; })();
        const run = (q) => sem(async () => (part.off || (q === 1 && part.got) ? { error: 'skip' } : ocrCanvas(null, { png: (await pngs)[q], tag: tag(q === 1), engine: 'device' })), q === 1);
        // (12/11 속도) 진하게 읽기는 놀 때만 미리 (위와 같음)
        const r = [run(0), run(1)];
        r.forEach((p) => p.catch(() => {}));
        pngs.catch(() => {});
        part.pass = (boost) => { if (boost) sem.promote(r[1]); return r[boost ? 1 : 0]; };
        part.cancel = () => { part.off = true; };
        return part;
      }),
    };
  };
  const ready = new Map(); // 띠 번호 → 미리 잘라 둔 것
  let nextPrep = 0;
  const ahead = dev ? (nativeOcrOk() ? 6 : STRIP_AHEAD) : 0;
  let k = 0;
  for (let si = 0; si < strips.length; si++) {
    const st = strips[si];
    if (progress) progress(`빠진 번호 자리 다시 읽는 중… ${++k}/${strips.length}`);
    // 앞으로 읽을 띠 미리 준비 (지금 것 포함, 이미 필요 없는 띠는 건너뜀 — found 는 늘기만 하므로 지금 필요 없으면 나중에도 필요 없음)
    for (nextPrep = Math.max(nextPrep, si); nextPrep <= Math.min(strips.length - 1, si + ahead); nextPrep++) {
      if (!skipAll(strips[nextPrep])) ready.set(nextPrep, await prep(strips[nextPrep], nextPrep + 1));
    }
    const pr = ready.get(si); ready.delete(si);
    // (찾은 번호는 빈 곳마다 따로 기억 — 단원마다 1 부터 다시 시작하는 책에서 앞 단원에서 찾은 5 때문에 뒤 단원의 5 를 안 읽던 것, 12/02)
    if (!pr || skipAll(st)) { if (pr) pr.parts.forEach((q) => q.cancel()); continue; }
    const { rx, rw, pad } = pr, src = { height: pr.srcH };
    for (const part of pr.parts) {
      const { py, ph } = part;
      // 한 번 읽고, 찾던 번호가 안 나오면 색 글자를 진하게 해서 한 번 더 (옅은 분홍·연두 번호 — 12/02)
      let hit = false;
      for (const boost of [false, true]) {
        const r = await part.pass(boost);
        const cw = part.cw, ch = part.ch;
        if (r.error) break;
        for (const t of r.lines || []) {
          const m = /^[^\d가-힣A-Za-z]{0,2}(\d{1,4})\s*[.)]?/.exec(String(t.str || '').trim());
          if (!m) continue;
          const n = parseInt(m[1], 10);
          if (!st.want.includes(n) || found.has(st.gid + ':' + n)) continue;
          const x = rx + ((t.x * cw - pad) / (cw - pad * 2)) * rw, y = (py + ((t.y * ch - pad) / (ch - pad * 2)) * ph) / src.height;
          if (x - st.cx > 0.04 || x - st.cx < -0.03) continue; // 번호 줄 자리에서 시작하는 것만
          if (out[st.p].some((b) => Math.abs(b.y - y) < 0.012 && Math.abs(b.x - x) < 0.04)) continue;
          if (isBanned && isBanned(st.p, x, y)) continue; // 번호 틀이 번호가 아니라고 뺀 자리 (12/06)
          if (choiceLine(st.p, x, y)) continue;
          // 모의고사 머리 '5지선다형' · '2교시' · '3회' · '30문항' 은 번호가 아님 (눈 확인: CIRCUIT·브릿지 모의고사에서 5 로 잡혔음 — 12/03)
          if (/^\d+\s*(지\s*선\s*다|교시|회\b|회차|주차|단원|문항|점\s*$)/.test(String(t.str || '').trim())) continue;
          // 선지 '④ 5/2' 의 5 처럼 앞에 동그라미 번호가 붙은 것도 아님 (12/04)
          if (/^\s*[①-⑳]/.test(String(t.str || ''))) continue;
          // 문장 속 '4장이었을' · '14명의' 처럼 숫자에 세는 말이 바로 붙은 것도 번호 아님 (수분감 확률 단원에서 엉뚱하게 채워졌음 — 12/04)
          if (/^\d+(명|개|장|번째|가지|마리|권|자루|송이|cm|kg|원|일|시간|분|초|층|살|년|배|쪽)/.test(String(t.str || '').trim())) continue;
          // 묶음 첫 번호 띠(1 · 2 …)는 작은 숫자가 흔해서 더 깐깐하게: 번호 크기가 다른 번호들만 하고, ①·(1)·1) 꼴이 아니고, 숫자에 한글이 바로 붙지 않은 것('01주차'·'7명이')만
          //  (맥에서 잰 것: 차례 쪽 '01 수열의 극한', 보기 '① 1', 개념 '(1) 이항정리' 가 잡혔던 것)
          if (String(st.gid).startsWith('h')) {
            const s0 = String(t.str || '').trim(), hh = (t.h * ch / (ch - pad * 2)) * ph / src.height;
            if (/^[①-⑳(（]/.test(s0) || /^\d{1,2}\s*\)/.test(s0) || /^\d+[가-힣]/.test(s0) || hh < medH * 0.8 || Math.abs(x - st.cx) > 0.02) continue;
          }
          found.add(st.gid + ':' + n); hit = true;
          out[st.p].push({ x, y, h: (t.h * ch / (ch - pad * 2)) * ph / src.height, w: 0.02, col: st.hf, n, filled: true });
        }
        if (hit) { part.got = true; break; }
      }
      part.cancel();
    }
  }
  for (const pr of ready.values()) pr.parts.forEach((q) => q.cancel());
  for (const c0 of pages.values()) c0.width = c0.height = 0;
  for (const l of out) l.sort((a, b) => (a.x > 0.45) - (b.x > 0.45) || a.y - b.y);
  return out;
}
