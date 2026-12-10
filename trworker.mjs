// 받아쓰기 일꾼 (Web Worker): Whisper 를 화면(메인 스레드)과 따로 돌림 — 11/18
// 전에는 화면 스레드에서 돌아서, 모델을 읽고 받아쓰는 몇 분 동안 앱이 통째로 멈췄음 (아이패드는 스레드 하나라 더 심함)
// 메시지: {type:'init', base, model, threads} → {type:'ready'} | {type:'error', message}
//         {type:'run', id, audio(Float32Array 16kHz), opts} → {type:'result', id, chunks} | {type:'error', id, message}
let T = null;
let pipe = null;

const post = (m) => self.postMessage(m);

async function init({ base, model, threads }) {
  T = T || await import('./vendor/transformers/transformers.min.js');
  T.env.allowRemoteModels = false; // 인터넷으로 모델을 받지 않음
  T.env.allowLocalModels = true;
  T.env.localModelPath = new URL('models/', base).href;
  T.env.useBrowserCache = false;
  T.env.backends.onnx.wasm.wasmPaths = new URL('vendor/transformers/', base).href;
  T.env.backends.onnx.wasm.numThreads = threads;
  // progress_callback 는 쓰지 않음: 넘기면 모델 파일을 조각조각 읽어 이어 붙여서, 길이 정보가 없는 앱 주소(app://)에선 250MB 읽는 데 2분 넘게 걸렸음
  pipe = await T.pipeline('automatic-speech-recognition', model, { dtype: 'q8', device: 'wasm' });
}

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === 'init') {
    try { await init(m); post({ type: 'ready' }); }
    catch (err) { pipe = null; post({ type: 'error', message: String(err && err.message || err) }); }
    return;
  }
  if (m.type === 'run') {
    try {
      if (!pipe) throw new Error('모델이 준비되지 않았어요');
      const r = await pipe(m.audio, m.opts);
      post({ type: 'result', id: m.id, chunks: (r && r.chunks) || [], text: (r && r.text) || '' });
    } catch (err) {
      post({ type: 'error', id: m.id, message: String(err && err.message || err) });
    }
  }
};
