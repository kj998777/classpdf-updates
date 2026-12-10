// 인쇄 전용 숨은 창: PDF 각 장을 고해상도 이미지로 그려서 용지 크기에 맞춰 배치
import { loadPdf, renderPage } from './core.mjs';

window.native.onPrintJob(async ({ bytes, widthMm, heightMm, dpi }) => {
  try {
    document.getElementById('pagestyle').textContent =
      `@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; } .sheet { width: ${widthMm}mm; height: ${heightMm}mm; }`;
    const doc = await loadPdf(bytes);
    const targetLand = widthMm > heightMm;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = dpi / 72;
      const c = document.createElement('canvas');
      c.width = Math.round(vp1.width * scale);
      c.height = Math.round(vp1.height * scale);
      await renderPage(page, c, scale).promise;
      let out = c;
      // 용지 방향이 다른 장은 90° 돌려서 맞춤
      if ((vp1.width > vp1.height) !== targetLand) {
        out = document.createElement('canvas');
        out.width = c.height;
        out.height = c.width;
        const ctx = out.getContext('2d');
        ctx.translate(out.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(c, 0, 0);
        c.width = c.height = 0;
      }
      const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.95));
      out.width = out.height = 0;
      const img = new Image();
      img.src = URL.createObjectURL(blob);
      await img.decode();
      const div = document.createElement('div');
      div.className = 'sheet';
      div.appendChild(img);
      document.body.appendChild(div);
    }
    window.native.printReady(true);
  } catch (err) {
    window.native.printReady(false, String(err && err.message || err));
  }
});
