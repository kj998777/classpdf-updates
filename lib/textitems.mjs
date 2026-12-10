// pdf.js getTextContent() 결과를 0..1 정규화 좌표로 (보이는 방향, 왼쪽 위 원점)
// transform: pdfjsLib.Util.transform, vp: page.getViewport({scale:1})
export function normalizeItems(tc, vp, transform) {
  const out = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const m = transform(vp.transform, it.transform);
    const fh = Math.hypot(m[2], m[3]) || 1;
    const sx = Math.hypot(m[0], m[1]) / (Math.hypot(it.transform[0], it.transform[1]) || 1);
    const o = {
      str: it.str,
      x: m[4] / vp.width,
      y: (m[5] - fh) / vp.height,
      w: ((it.width || 0) * (sx || 1)) / vp.width,
      h: fh / vp.height,
    };
    // (12/03) 기울어진 글자: 네 꼭짓점 q(왼위·오른위·오른아래·왼아래, 0..1)·기울기 rot(°)만 덧붙임 — x·y·w·h 는 예전 그대로 (찾기·문제 찾기에 영향 없게)
    const ul = Math.hypot(m[0], m[1]), rot = ul ? Math.atan2(m[1], m[0]) * 180 / Math.PI : 0;
    if (Math.abs(rot) >= 10 && it.width) {
      const wp = (it.width || 0) * (sx || 1), ux = m[0] / ul * wp, uy = m[1] / ul * wp;
      const BL = [m[4], m[5]], BR = [m[4] + ux, m[5] + uy], TL = [BL[0] + m[2], BL[1] + m[3]], TR = [BR[0] + m[2], BR[1] + m[3]];
      o.q = [TL, TR, BR, BL].map(([x, y]) => [x / vp.width, y / vp.height]); o.rot = rot;
    }
    out.push(o);
  }
  return out;
}
