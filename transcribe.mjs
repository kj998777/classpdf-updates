// 받아쓰기 (녹음 → 글): Whisper small (OpenAI 공개 모델, MIT) 를 기기 안에서 돌림 — 소리도 모델도 밖으로 오가지 않음
// 11/17: 모델(src/models/whisper-small, 8비트 약 240MB — base 는 한국어 글자 오류 44%, small 15%)과 실행기(transformers.js 3.8.1 + onnxruntime-web, Apache-2.0)를 앱에 넣음 → 인터넷 없이
import { S, toast } from './core.mjs';
import { el, mmss } from './lib/dom.mjs';
import { buildLex, fixText } from './lib/asrfix.mjs';

const native = window.native;
const MODEL = 'whisper-small';
// 11/18: 받아쓰기는 일꾼(trworker.mjs, Web Worker)에서 — 화면이 멈추지 않음. 일꾼을 못 만드는 환경에서만 예전처럼 화면 스레드에서
let worker = null, workerP = null, seq = 0;
const waiting = new Map(); // id → { res, rej }
let loadHook = null;

function threadsFor() {
  const cores = navigator.hardwareConcurrency || 2;
  return typeof SharedArrayBuffer !== 'undefined' ? Math.max(1, Math.min(4, cores <= 2 ? cores : cores - 1)) : 1;
}

/** 맥·윈도우: 모델은 앱 묶음 밖 — 처음 한 번 내려받음 (아이패드·안드로이드는 앱 안에 있어 바로) */
async function ensureModel(onProgress) {
  if (native && native.trModel) {
    const st = await native.trModel({});
    if (st && st.ready === false) {
      onProgress && onProgress(`받아쓰기 모델을 처음 한 번 내려받아요 (약 ${st.mb || 240}MB)…`);
      const r = await native.trModel({ get: true }, (pc) => onProgress && onProgress(`받아쓰기 모델 내려받는 중 ${pc}%`));
      if (!r || !r.ready) throw new Error('모델을 받지 못했어요');
    }
  }
}

let initRej = null; // 모델을 읽는 중에 '멈추기'를 누르면 기다리던 것도 끝냄
function killWorker(why) {
  if (initRej) { const r = initRej; initRej = null; r(new Error(why || '멈췄어요')); }
  if (worker) { try { worker.terminate(); } catch {} }
  worker = null; workerP = null;
  for (const w of waiting.values()) w.rej(new Error(why || '멈췄어요'));
  waiting.clear();
}

async function getWorker(onProgress) {
  if (workerP) return workerP;
  workerP = (async () => {
    await ensureModel(onProgress);
    onProgress && onProgress('받아쓰기 모델 읽는 중…');
    let w;
    try { w = new Worker(new URL('./trworker.mjs', import.meta.url), { type: 'module' }); }
    catch (err) { const e = new Error('받아쓰기 일꾼을 만들지 못했어요: ' + (err && err.message || err)); e.startFail = true; throw e; }
    worker = w;
    await new Promise((res0, rej0) => {
      const res = (v) => { initRej = null; res0(v); }, rej = (e) => { initRej = null; rej0(e); };
      initRej = rej;
      const t = setTimeout(() => rej(new Error('모델을 읽는 데 너무 오래 걸려요')), 180000);
      w.onmessage = (e) => {
        const m = e.data || {};
        if (m.type === 'ready') { clearTimeout(t); res(); }
        else if (m.type === 'load') { loadHook && loadHook(`받아쓰기 모델 읽는 중 ${m.pc}%`); }
        else if (m.type === 'error' && m.id == null) { clearTimeout(t); rej(new Error(m.message)); }
        else if (m.id != null && waiting.has(m.id)) {
          const p = waiting.get(m.id); waiting.delete(m.id);
          if (m.type === 'result') p.res(m); else p.rej(new Error(m.message || '받아쓰지 못했어요'));
        }
      };
      // 일꾼 파일을 못 읽음(모듈 일꾼을 모르는 웹뷰 등) → 화면 스레드로 넘어가도 되는 실패
      w.onerror = (e) => { clearTimeout(t); const er = new Error((e && e.message) || '받아쓰기 일꾼을 시작하지 못했어요'); er.startFail = true; rej(er); };
      w.postMessage({ type: 'init', base: new URL('./', location.href).href, model: window.__trModel || MODEL, threads: threadsFor() });
    });
    // 받아쓰는 중에 일꾼이 죽으면(메모리 부족 등) 기다리던 것을 알림
    w.onerror = (e) => killWorker('받아쓰기가 멈췄어요' + (e && e.message ? ` (${e.message})` : ''));
    return w;
  })();
  workerP.catch(() => killWorker());
  return workerP;
}

// 일꾼을 못 쓰는 환경(오래된 웹뷰 등)에서만: 예전처럼 화면 스레드에서 (느리고 화면이 멈칫할 수 있음)
let pageP = null;
function pagePipe() {
  if (pageP) return pageP;
  pageP = (async () => {
    const T = await import('./vendor/transformers/transformers.min.js');
    const base = new URL('./', location.href);
    T.env.allowRemoteModels = false; T.env.allowLocalModels = true;
    T.env.localModelPath = new URL('models/', base).href; T.env.useBrowserCache = false;
    T.env.backends.onnx.wasm.wasmPaths = new URL('vendor/transformers/', base).href;
    T.env.backends.onnx.wasm.numThreads = threadsFor();
    const pipe = await T.pipeline('automatic-speech-recognition', window.__trModel || MODEL, { dtype: 'q8', device: 'wasm' });
    return { page: true, pipe };
  })();
  pageP.catch(() => { pageP = null; });
  return pageP;
}
/** 일꾼(되면) 또는 화면 스레드 */
async function getEngine(onProgress) {
  try { return await getWorker(onProgress); }
  catch (err) {
    // 일꾼 자체를 못 띄운 때만 화면 스레드로 (모델 오류·멈추기·시간 초과는 화면 스레드로 해도 같거나 더 나쁨 → 그대로 알림)
    if (!(err && err.startFail)) throw err;
    console.warn('받아쓰기 일꾼을 못 써서 화면 스레드에서 해요', err);
    return pagePipe();
  }
}

function runInWorker(w, audio, opts) {
  if (w && w.page) return w.pipe(audio, opts);
  const id = ++seq;
  return new Promise((res, rej) => {
    waiting.set(id, { res, rej });
    const copy = audio.slice(); // 일꾼에게 넘김(옮기기) — 원본 소리는 그대로
    w.postMessage({ type: 'run', id, audio: copy, opts }, [copy.buffer]);
  });
}

/** 받아쓰기 멈춤 (창의 '멈추기') — 일꾼을 끝내 메모리도 돌려받음 */
export function cancelTranscribe() { killWorker('멈췄어요'); }

/** 소리 파일 → 16kHz 한 채널 */
async function decode16k(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const ab = await new Promise((res, rej) => { const r = ac.decodeAudioData(buf, res, rej); if (r && r.then) r.then(res, rej); });
  ac.close && ac.close();
  const n = Math.ceil(ab.duration * 16000);
  const off = new OfflineAudioContext(1, n, 16000);
  const src = off.createBufferSource(); src.buffer = ab; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return out.getChannelData(0);
}

/** 16kHz 한 채널 소리 → [[시작초, 끝초, 글], …] */
// 다 받아쓰고 1분 동안 안 쓰면 일꾼을 끝냄 — 모델(수백 MB)이 메모리에 계속 남아 있지 않게 (아이패드에서 다른 일이 느려지거나 앱이 꺼지던 것)
let idleT = null;
const IDLE_MS = 60000;
function idleLater() { clearTimeout(idleT); idleT = setTimeout(() => { if (!waiting.size) killWorker('쉬는 중이라 끝냄'); }, IDLE_MS); }

let ngramOk = true;
/** 토막 전체가 조용한가: 0.5초 창 중 가장 큰 소리(RMS)가 -52dB 아래 */
export function quiet(part) {
  const W = 8000;
  let mx = 0;
  for (let o = 0; o + W <= part.length; o += W) { let s = 0; for (let k = o; k < o + W; k += 4) s += part[k] * part[k]; const r = Math.sqrt(s / (W / 4)); if (r > mx) mx = r; }
  return mx < 0.0025;
}
export async function transcribeAudio(audio, onProgress = () => {}) {
  clearTimeout(idleT);
  loadHook = onProgress;
  try { return await transcribeAudio0(audio, onProgress); } finally { idleLater(); }
}
async function transcribeAudio0(audio, onProgress) {
  const w = await getEngine(onProgress);
  const SEG = 16000 * 60 * 2; // 2분씩 (진행 표시가 자주 바뀌고, 한 번에 쓰는 메모리도 적게)
  const segs = [];
  const total = Math.ceil(audio.length / 16000 / 60);
  const t0 = Date.now();
  for (let off = 0; off < audio.length; off += SEG) {
    const part = audio.subarray(off, Math.min(audio.length, off + SEG + 16000)); // 1초 겹침
    const done = off / audio.length;
    const sec = (Date.now() - t0) / 1000;
    const left = done > 0.02 ? Math.round(sec / done * (1 - done) / 60) : null;
    onProgress(`받아쓰는 중 ${Math.round(done * 100)}% (${Math.floor(off / 16000 / 60)}분 / ${total}분)${left != null ? ` · 약 ${Math.max(1, left)}분 남음` : ''}`);
    // 말이 없는 토막(소리 크기가 아주 작음)은 건너뜀 — Whisper 는 조용한 소리에서 말을 지어냄 (12/01)
    if (quiet(part)) continue;
    const o0 = { language: 'korean', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5, return_timestamps: true };
    // 같은 말을 끝없이 되풀이하는 것 막기(6토막 되풀이 금지). 이 설정을 못 받는 실행기면 예전 설정으로 다시
    let r;
    if (ngramOk) { try { r = await runInWorker(w, part, { ...o0, no_repeat_ngram_size: 6 }); } catch (e) { if (/멈췄어요/.test(String(e && e.message))) throw e; ngramOk = false; } }
    if (!r) r = await runInWorker(w, part, o0);
    const base = off / 16000;
    for (const c of r.chunks || []) {
      const s0 = base + (c.timestamp[0] || 0), s1 = base + (c.timestamp[1] != null ? c.timestamp[1] : (c.timestamp[0] || 0) + 5);
      const text = (c.text || '').trim();
      if (!text || (segs.length && s0 < segs[segs.length - 1][1] - 0.5 && text === segs[segs.length - 1][2])) continue;
      segs.push([+s0.toFixed(1), +s1.toFixed(1), text]);
    }
  }
  return segs;
}

/**
 * 받아쓴 구간 다듬기 (12/01): 같은 말이 줄줄이 되풀이된 것(Whisper 가 조용한 구간에서 앞 문장을 되풀이)을 하나로,
 * Whisper 가 말이 없는 구간에 지어내는 굳은 말('시청해 주셔서 감사합니다', '구독과 좋아요', 자막 제작 표시 등)을 뺌 (whisper=true 일 때만)
 */
const HALLU = /^(?:[\s.,!?~♪]*)(?:시청해\s*주셔서\s*감사합니다|구독과\s*좋아요(?:\s*(?:부탁|알림)[^.]*)?|다음\s*영상에서\s*만나요|한글\s*자막\s*(?:by|제공)[^.]*|자막\s*(?:제작|제공)[^.]*|MBC\s*뉴스[^.]*입니다|감사합니다|thank you(?: for watching)?|\(?(?:음악|박수|웃음)\)?)(?:[\s.,!?~♪]*)$/i;
export function cleanSegs(segs, whisper = false) {
  const out = [];
  let rep = 0;
  for (const s of segs || []) {
    const text = String(s[2] || '').trim();
    if (!text) continue;
    // 굳은 헛말: 다른 말 없이 그 말만 있는 구간. '감사합니다' 는 진짜 인사일 수 있어 맨 끝 구간이면 둠
    if (whisper && HALLU.test(text) && !(/^감사합니다[.!]?$/.test(text) && s === segs[segs.length - 1])) continue;
    const prev = out[out.length - 1];
    if (prev && prev[2] === text) { rep++; prev[1] = Math.max(prev[1], s[1]); continue; } // 같은 말이 바로 이어 또 → 하나로 (끝 시각만 늘림)
    // 한 구간 안에서 같은 토막이 4번 넘게 되풀이 ('네 네 네 네 네 …', '그래서 그래서 그래서 …') → 한 번만
    const sq = text.replace(/(\S{1,12}(?:\s+\S{1,12}){0,3})(?:[\s,]+\1){3,}/g, '$1');
    out.push([s[0], s[1], sq]);
  }
  if (rep && window.__diagLog) window.__diagLog(`[받아쓰기] 되풀이된 구간 ${rep}개를 합침`);
  return out;
}
/** 지금 문서의 글 → 낱말 사전 (찾기·문제 찾기로 이미 읽어 둔 글이 있으면 그것, 없으면 글자층을 앞 300쪽까지) */
async function docLex() {
  if (!S.pdf) return null;
  let texts = null;
  try { const m = await import('./scanread.mjs'); const t = m.peekTexts && m.peekTexts(); if (t) texts = t.map((p) => ((p && p.items) || []).map((o) => o.str).join(' ')); } catch {}
  if (!texts) {
    texts = [];
    const n = Math.min(S.pdf.numPages || 0, 300);
    for (let i = 1; i <= n; i++) { try { const tc = await (await S.pdf.getPage(i)).getTextContent(); texts.push(tc.items.map((o) => o.str).join(' ')); } catch {} }
  }
  return texts.some((t) => /[가-힣]{4}/.test(t)) ? buildLex(texts) : null;
}
/** 녹음 하나 받아쓰기 → 녹음 기록에 저장 */
export async function transcribeRec(rec, urlOf, onProgress = () => {}) {
  let segs = null, model = window.__trModel || MODEL;
  // 아이패드: 애플 기기 음성 인식이 되면 그것부터 (가볍고 빠름, 11/18). 안 되면 아래 Whisper
  if (native && native.noteRecTranscribe && !window.__trModel) {
    onProgress('기기 음성 인식으로 받아쓰는 중…');
    const r = await native.noteRecTranscribe(S.path, rec, (e) => onProgress(e.msg || `받아쓰는 중 ${e.pc || 0}% (기기 음성 인식)`)).catch((e) => ({ ok: false, error: String(e) }));
    if (r && r.ok && Array.isArray(r.segs)) { segs = cleanSegs(r.segs); model = 'apple-speech'; }
    else console.warn('기기 음성 인식을 못 써서 Whisper 로 해요', r && r.error);
  }
  if (!segs) {
    onProgress('소리 읽는 중…');
    const audio = await decode16k(await urlOf(rec));
    segs = cleanSegs(await transcribeAudio(audio, onProgress), true);
  }
  // (12/03) 보던 문서의 전문 낱말로 고침: '선모체 → 섬모체', '유전차형 → 유전자형' 처럼 소리가 비슷하게 잘못 받아쓴 네 글자 넘는 낱말 (lib/asrfix.mjs)
  try {
    const L = await docLex();
    if (L) {
      let n = 0;
      segs = segs.map((x) => { const r = fixText(x[2], L); n += r.n; return [x[0], x[1], r.text]; });
      if (n && window.__diagLog) window.__diagLog(`[받아쓰기] 문서 낱말로 고친 낱말 ${n}개`);
    }
  } catch (e) { console.warn('[받아쓰기] 문서 낱말 고치기 건너뜀', e); }
  const tr = { model, at: Date.now(), segs };
  await native.noteRecUpdate(S.path, rec.id, { transcript: tr });
  rec.transcript = tr;
  return tr;
}

// ---------- 받아쓰기 창 ----------
let panel = null;
const fmt = mmss;
export function transcriptView(rec, { seek, run }) {
  if (panel) panel.remove();
  panel = el('div', 'nrec-tr');
  const h = el('div', 'nrec-tr-h');
  h.appendChild(el('b', '', '받아쓰기 · ' + (rec.name || '')));
  const go = el('button', '', rec.transcript ? '다시' : '시작');
  const cp = el('button', '', '복사');
  const x = el('button', ''); x.innerHTML = '<svg><use href="#i-close"/></svg>'; x.title = '닫기';
  h.append(go, cp, x);
  const list = el('div', 'nrec-tr-l');
  panel.append(h, list);
  document.body.appendChild(panel);
  const paint = (tr) => {
    list.replaceChildren();
    if (!tr) { list.appendChild(el('p', 'nrec-tr-msg', '녹음을 글로 받아써요. 이 기기 안에서 처리해서 소리가 밖으로 나가지 않고, 인터넷도 필요 없어요. 1시간 녹음은 기기에 따라 10분 넘게 걸릴 수 있어요.')); return; }
    if (!tr.segs.length) { list.appendChild(el('p', 'nrec-tr-msg', '알아들은 말이 없어요.')); return; }
    for (const [s0, , text] of tr.segs) { const p = el('p'); p.append(el('i', '', fmt(s0)), text); p.onclick = () => seek(s0); list.appendChild(p); }
  };
  paint(rec.transcript);
  cp.onclick = () => { const t = (rec.transcript && rec.transcript.segs || []).map((s) => `[${fmt(s[0])}] ${s[2]}`).join('\n'); navigator.clipboard && navigator.clipboard.writeText(t).then(() => toast('복사했어요')); };
  let busy = false;
  go.onclick = async () => {
    if (busy) { cancelTranscribe(); return; } // 받아쓰는 중엔 '멈추기'
    if (window.__plan && !window.__plan.gate('transcribe')) return; // 공부용 플랜 (무료는 하루 1번 맛보기)
    busy = true; go.textContent = '멈추기';
    const msg = el('p', 'nrec-tr-msg', '준비 중…');
    list.replaceChildren(msg);
    try { paint(await transcribeRecWith(rec, run, (m) => { msg.textContent = m; })); if (window.__plan && window.__plan.useTrial) window.__plan.useTrial('transcribe'); }
    catch (err) { msg.textContent = /멈췄어요$/.test(String(err && err.message)) ? '멈췄어요.' : '받아쓰지 못했어요: ' + (err && err.message || err); }
    busy = false; go.textContent = rec.transcript ? '다시' : '시작';
  };
  x.onclick = () => { if (busy) cancelTranscribe(); panel.remove(); panel = null; };
}
// noterec 가 넘긴 run(urlOf 묶음)을 진행 표시와 함께
async function transcribeRecWith(rec, run, onProgress) { return run(onProgress); }
