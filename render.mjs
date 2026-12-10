// 숨은 그리기 창: PDF 쪽을 여기서 그려서 그림(바이트)으로 넘겨 줌 → 보는 창은 멈추지 않음
import { loadPdf, renderPage } from './core.mjs';

const docs = new Map(); // key → { pdf, used }
const queue = []; // { id, key, page, scale, type, pri }
let running = false;

window.native.onRwOpen(async ({ key, bytes }) => {
  if (docs.has(key)) { docs.get(key).used = Date.now(); return; }
  // 큰 파일은 경로만 받아 여기서도 조각만 읽음
  const src = bytes && bytes.lazyPath && window.native.openFile ? window.native.openFile(bytes.lazyPath) : Promise.resolve(bytes);
  docs.set(key, { pdf: src.then((b) => loadPdf(b)), used: Date.now() });
  // 오래된 문서는 정리 (최대 6개 — 창이 여러 개일 때)
  while (docs.size > 6) {
    const oldest = [...docs.entries()].sort((a, b) => a[1].used - b[1].used)[0];
    docs.delete(oldest[0]);
    try { (await oldest[1].pdf).loadingTask.destroy(); } catch {}
  }
});

window.native.onRwRender((job) => {
  queue.push(job);
  queue.sort((a, b) => a.pri - b.pri || a.seq - b.seq);
  pump();
});
window.native.onRwCancel((ids) => {
  const set = new Set(ids);
  for (let i = queue.length - 1; i >= 0; i--) if (set.has(queue[i].id)) { window.native.rwDone(queue[i].id, null, 'cancelled'); queue.splice(i, 1); }
});

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      const d = docs.get(job.key);
      if (!d) throw new Error('no doc');
      d.used = Date.now();
      const pdf = await d.pdf;
      const page = await pdf.getPage(job.page + 1);
      const vp = page.getViewport({ scale: job.scale });
      const c = document.createElement('canvas');
      if (job.crop) {
        // 쪽의 일부만 (수업 모드 문제 영역): crop = {x,y,w,h} (보이는 방향 pt)
        const k = job.scale, cr = job.crop;
        c.width = Math.max(1, Math.round(cr.w * k));
        c.height = Math.max(1, Math.round(cr.h * k));
        await renderPage(page, c, k, { offsetX: -cr.x * k, offsetY: -cr.y * k }).promise;
      } else {
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        await renderPage(page, c, job.scale).promise;
      }
      const blob = await new Promise((r) => c.toBlob(r, job.type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.9));
      const buf = new Uint8Array(await blob.arrayBuffer());
      window.native.rwDone(job.id, buf, null, { w: c.width, h: c.height, type: blob.type });
      c.width = c.height = 0;
      page.cleanup();
    } catch (err) {
      window.native.rwDone(job.id, null, String(err && err.message || err));
    }
  }
  running = false;
}
