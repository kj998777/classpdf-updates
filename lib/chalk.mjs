// 칠판 모드: 빔프로젝터로 칠판에 쏠 때 종이(밝은 바탕)는 검정(= 빛 안 나감 → 칠판이 그대로 보임),
// 글씨는 분필처럼 밝게. 색 글씨는 색을 살린 채 밝게. 스캔본 종이 결·누런 얼룩은 바탕과 같이 지움.

export const CHALK = [242, 241, 232]; // 분필 흰색 (살짝 따뜻하게)
const HI = 0.84; // 이보다 밝으면 바탕 (검정)
const LO = 0.32; // 이보다 어두우면 글씨 (가장 밝게)

/** RGBA 픽셀 배열을 그 자리에서 칠판용으로 바꿈 */
export function chalkPixels(d) {
  const [cr, cg, cb] = CHALK;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    let t = (HI - L) / (HI - LO);
    if (t <= 0) { d[i] = d[i + 1] = d[i + 2] = 0; continue; }
    if (t > 1) t = 1;
    t = t * t * (3 - 2 * t);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const c = mx - mn;
    // 회색 글씨 → 분필색
    let R = (cr / 255) * t, G = (cg / 255) * t, B = (cb / 255) * t;
    // 색 글씨 → 밝기만 뒤집고 색은 유지 (빨강은 밝은 빨강으로)
    const w = Math.min(1, Math.max(0, (c - 0.12) / 0.15));
    if (w > 0) {
      const sh = 1 - 2 * L;
      const k = Math.min(1.6, t / Math.max(0.08, 1 - L));
      const ir = Math.min(1, Math.max(0, r + sh)) * k, ig = Math.min(1, Math.max(0, g + sh)) * k, ib = Math.min(1, Math.max(0, b + sh)) * k;
      R += (ir - R) * w; G += (ig - G) * w; B += (ib - B) * w;
    }
    d[i] = Math.min(255, R * 255);
    d[i + 1] = Math.min(255, G * 255);
    d[i + 2] = Math.min(255, B * 255);
  }
  return d;
}

const hex2 = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
const inkCache = new Map();
/** 판서 색 → 칠판에서 보일 색: 어두운 회색·검정 펜은 분필 흰색, 색 펜은 색을 살려 밝게 */
export function chalkInk(color) {
  if (inkCache.has(color)) return inkCache.get(color);
  let out = color;
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color).trim());
  if (m) {
    const v = parseInt(m[1], 16);
    const r = (v >> 16) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255;
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    const c = Math.max(r, g, b) - Math.min(r, g, b);
    if (c < 0.15) out = L < 0.6 ? '#' + CHALK.map(hex2).join('') : color;
    else {
      const sh = Math.max(0, 0.66 - L);
      out = '#' + [r, g, b].map((x) => hex2((x + sh) * 255)).join('');
    }
  }
  inkCache.set(color, out);
  return out;
}

/** 그림(ImageBitmap·캔버스) → 칠판용 캔버스. sx..: 그 안의 일부만 (생략하면 전체) */
export function chalkCanvas(src, sx = 0, sy = 0, sw = src.width, sh = src.height, dw = sw, dh = sh) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(dw));
  c.height = Math.max(1, Math.round(dh));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const im = ctx.getImageData(0, 0, c.width, c.height);
  chalkPixels(im.data);
  ctx.putImageData(im, 0, 0);
  return c;
}

/** 캔버스의 한 영역을 그 자리에서 칠판용으로 */
export function chalkRegion(canvas, x, y, w, h) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(canvas.width - x, Math.ceil(w)); h = Math.min(canvas.height - y, Math.ceil(h));
  if (w <= 0 || h <= 0) return;
  const ctx = canvas.getContext('2d');
  const im = ctx.getImageData(x, y, w, h);
  chalkPixels(im.data);
  ctx.putImageData(im, x, y);
}
