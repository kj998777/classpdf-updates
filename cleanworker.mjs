// 인쇄 '스캔 쪽 배경 하얗게' 일꾼: JPEG 한 장을 받아 배경을 하얗게 한 JPEG 로 (lib/scanclean.mjs 가 여럿 띄워 나눠 씀)
import { cleanJpeg } from './lib/scanclean.mjs';

self.onmessage = async (e) => {
  const { id, jpg, w, h, T, quality } = e.data;
  try {
    const out = await cleanJpeg(jpg, w, h, { T, quality });
    if (out) self.postMessage({ id, jpg: out }, [out.buffer]);
    else self.postMessage({ id, jpg: null });
  } catch (err) {
    self.postMessage({ id, fail: true, error: String((err && err.message) || err) });
  }
};
