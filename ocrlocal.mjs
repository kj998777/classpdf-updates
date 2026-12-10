// 글자 인식 고르기: 기기(맥·아이패드 Vision) 또는 잉크오버 자체(PP-OCR, onnxruntime-web WASM — 기기 상관없이 같은 결과, 윈도우도)
// 설정 '글자 인식' (localStorage 'ocr-engine'): auto = 기기 것이 있으면 기기, 없으면 자체 / device / local
// 모델·실행기는 처음 쓸 때 한 번만 읽음 (약 18MB + 10MB) — 앱 안에 들어 있어 인터넷 필요 없음
import { createOcr } from './lib/ppocr.mjs';

const KEY = 'ocr-engine';
export const ENGINES = [['auto', '자동'], ['device', '기기 기본'], ['local', '잉크오버 자체']];
export function ocrEngine() { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } }
export function setOcrEngine(v) { try { localStorage.setItem(KEY, v); } catch {} }
const deviceOcr = () => !!(window.native && window.native.ocrPages && (window.native.platform === 'darwin' || window.native.platform === 'ios' || window.__ocrReplay));
/** 이번에 쓸 엔진: 'device' | 'local' */
export function pickEngine() {
  const e = ocrEngine();
  if (e === 'local') return 'local';
  if (e === 'device') return deviceOcr() ? 'device' : 'local';
  return deviceOcr() ? 'device' : 'local';
}

let ready = null;
/** 자체 인식기 (한 번만 만듦). 실패하면 다음에 다시 시도 */
export function localOcr() {
  if (!ready) {
    ready = (async () => {
      const base = new URL('./', import.meta.url);
      const ort = await import('./vendor/ort/ort.wasm.min.mjs');
      ort.env.wasm.wasmPaths = new URL('vendor/ort/', base).href;
      // 여러 스레드는 SharedArrayBuffer 가 있을 때만 (데스크톱 앱은 main.js 가 켜 둠, 아이패드 웹뷰는 없음 → 하나).
      // 코어가 2개뿐이면 2개 다 씀(인식하는 동안은 어차피 기다리는 화면), 그보다 많으면 하나는 화면 몫으로 남기고 최대 4개
      const cores = navigator.hardwareConcurrency || 2;
      ort.env.wasm.numThreads = typeof SharedArrayBuffer !== 'undefined' ? Math.max(1, Math.min(4, cores <= 2 ? cores : cores - 1)) : 1;
      const get = async (f, kind) => { const r = await fetch(new URL('ocr/' + f, base)); if (!r.ok) throw new Error(f + ' 없음'); return kind === 'text' ? r.text() : new Uint8Array(await r.arrayBuffer()); };
      const [det, rec, dict] = await Promise.all([get('ppocr-det.onnx'), get('ppocr-ko-rec.onnx'), get('ppocr-ko-dict.json', 'text')]);
      return createOcr(ort, { det, rec, dict });
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

/** 캔버스 하나 글자 인식 → [{str,x,y,w,h,conf}] (그림 안 비율). engine 을 안 주면 설정대로.
 *  png 는 기기 인식용(이미 만들어 둔 것이 있으면), tag 는 기기 인식 기록 이름 */
export async function ocrCanvas(c, { png, tag, engine, maxSide } = {}) {
  const e = engine || pickEngine();
  if (e === 'device') {
    if (!png) { const blob = await new Promise((res) => c.toBlob(res, 'image/png')); png = new Uint8Array(await blob.arrayBuffer()); }
    const res = await window.native.ocrPages([png], tag).catch((err) => ({ error: String(err && err.message || err) }));
    if (!res || res.error) return { error: (res && res.error) || '이 기기에서 안 됨', engine: e };
    return { lines: res[0] || [], engine: e };
  }
  try {
    const ocr = await localOcr();
    const img = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const t0 = performance.now();
    const lines = await ocr.run(img, maxSide ? { maxSide } : {});
    console.log(`[ocr] 자체 인식 ${c.width}×${c.height} → ${lines.length}줄 ${Math.round(performance.now() - t0)}ms`);
    return { lines, engine: e };
  } catch (err) {
    return { error: '자체 글자 인식을 못 했어요: ' + String(err && err.message || err), engine: e };
  }
}
window.__ocrLocal = { ocrCanvas, localOcr, pickEngine, ocrEngine, setOcrEngine };
