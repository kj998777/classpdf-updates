// 레이저 포인터: 화면 전체 위 투명 캔버스에 빨간 점과 사라지는 꼬리
import { $ } from './core.mjs';

const canvas = $('#laser');
const ctx = canvas.getContext('2d');
let pts = [];
let raf = 0;
const LIFE = 700;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

function frame() {
  const now = performance.now();
  pts = pts.filter((p) => now - p.t < LIFE);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  if (pts.length) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (b.t - a.t > 120) continue;
      const k = 1 - (now - b.t) / LIFE;
      ctx.strokeStyle = `rgba(255,40,40,${0.55 * k})`;
      ctx.lineWidth = 2 + 7 * k;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const last = pts[pts.length - 1];
    if (now - last.t < 1500) {
      const g = ctx.createRadialGradient(last.x, last.y, 0, last.x, last.y, 14);
      g.addColorStop(0, 'rgba(255,60,60,1)');
      g.addColorStop(0.45, 'rgba(255,30,30,.85)');
      g.addColorStop(1, 'rgba(255,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    raf = requestAnimationFrame(frame);
  } else raf = 0;
}

export function laserAt(x, y) {
  pts.push({ x, y, t: performance.now() });
  if (pts.length > 200) pts.shift();
  if (!raf) raf = requestAnimationFrame(frame);
}
export function laserClear() {
  pts = [];
  ctx.clearRect(0, 0, innerWidth, innerHeight);
}
