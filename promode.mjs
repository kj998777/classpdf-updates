// 전문가용 옵션 (설정 › 전문가용): 켜면 아래 보기들을 고를 수 있음
//   mem  메모리 실시간 보기 — 앱 전체·이 창·JS 힙·남은 메모리 (1초마다)
//   fps  화면 움직임(프레임) 보기 — 초당 프레임 · 가장 느린 프레임
//   open 문서 열기 시간 보기 — 판서 읽기·파일 읽기·pdf.js·쪽 크기·화면까지
//   ink  필기 지연 (아이패드) — 펜 닿음→첫 선(ms) · 점 묶음 처리(ms) · 펜 뗌→확정 획(ms), 최근 50획 평균/최대 (InkEngine.inkStats). 전문가용을 켜면 기본으로 보임
// 저장: localStorage 'pro' { on, mem, fps, open }. 화면 오른쪽 아래 작은 판(#pro-hud), 눌러서 접기
import { ls } from './lib/dom.mjs';
import { on } from './core.mjs';

const KEY = 'pro';
export function proGet() { return { on: false, mem: false, fps: false, open: false, ...ls.get(KEY, {}) }; }
export function proSet(k, v) { const p = proGet(); p[k] = !!v; try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} apply(); }
const want = (k) => { const p = proGet(); return p.on && (k === 'ink' ? p.ink !== false : p[k]); }; // ink: 설정 칸이 없어도 전문가용이면 보임

let hud = null, memT = 0, fpsRaf = 0, inkT = 0, lines = { mem: '', fps: '', open: '', ink: '' }, small = false;
function ensureHud() {
  if (hud) return hud;
  hud = document.createElement('div');
  hud.id = 'pro-hud';
  hud.title = '전문가용 보기 — 누르면 접기/펴기 (설정 › 전문가용)';
  hud.addEventListener('click', () => { small = !small; hud.classList.toggle('small', small); });
  document.body.appendChild(hud);
  return hud;
}
function paint() {
  const show = ['mem', 'fps', 'open', 'ink'].filter((k) => want(k) && lines[k]);
  if (!show.length) { if (hud) hud.hidden = true; return; }
  ensureHud().hidden = false;
  hud.replaceChildren(...show.map((k) => { const d = document.createElement('div'); d.className = 'ph-' + k; d.textContent = lines[k]; return d; }));
}
const fmt = (mb) => (mb == null || mb < 0 ? '–' : mb >= 1024 ? (mb / 1024).toFixed(2) + 'GB' : Math.round(mb) + 'MB');

async function memTick() {
  if (!want('mem')) return;
  const parts = [];
  try {
    const n = window.native && window.native.memUsage ? await window.native.memUsage() : null;
    if (n && !n.error) {
      if (n.totalMB != null) parts.push('앱 ' + fmt(n.totalMB));
      if (n.winMB != null) parts.push('이 창 ' + fmt(n.winMB));
      if (n.gpuMB != null) parts.push('GPU ' + fmt(n.gpuMB));
      if (n.availMB != null && n.availMB >= 0) parts.push('더 쓸 수 있음 ' + fmt(n.availMB));
      else if (n.sysFreeMB != null) parts.push('기기 남음 ' + fmt(n.sysFreeMB));
    }
  } catch {}
  const pm = performance.memory;
  if (pm) parts.push('JS ' + fmt(pm.usedJSHeapSize / 1048576) + '/' + fmt(pm.jsHeapSizeLimit / 1048576));
  lines.mem = '메모리 · ' + (parts.join(' · ') || '이 기기에서는 잴 수 없어요');
  paint();
}
/** 필기 지연: 아이패드 네이티브(InkEngine)가 잰 최근 50획 — 첫 점·묶음·확정 (평균/최대 ms) */
async function inkTick() {
  if (!want('ink')) return;
  const n = window.native && window.native.inkStats ? await window.native.inkStats().catch(() => null) : null;
  if (!n || !n.first) { lines.ink = ''; paint(); return; }
  const f = (m) => (!m || !m.n ? '–' : `${Math.round(m.avg)}/${Math.round(m.max)}`);
  lines.ink = `필기 지연 ms (평균/최대, ${n.first.n || 0}획) · 첫 점 ${f(n.first)} · 확정 ${f(n.done)} · 묶음 ${n.batch && n.batch.n ? `${n.batch.avg.toFixed(1)}/${n.batch.max.toFixed(1)}` : '–'} · claim ${f(n.claim)}`;
  paint();
}
function fpsLoop() {
  let n = 0, worst = 0, last = performance.now(), t0 = last;
  const f = (t) => {
    if (!want('fps')) { fpsRaf = 0; lines.fps = ''; paint(); return; }
    n++; worst = Math.max(worst, t - last); last = t;
    if (t - t0 >= 1000) { lines.fps = `화면 ${Math.round((n * 1000) / (t - t0))}fps · 가장 느린 프레임 ${Math.round(worst)}ms`; n = 0; worst = 0; t0 = t; paint(); }
    fpsRaf = requestAnimationFrame(f);
  };
  fpsRaf = requestAnimationFrame(f);
}
let shownT = null;
on('docloaded', () => {
  if (!want('open')) return;
  setTimeout(() => {
    const T = window.__openT;
    if (!T || T === shownT || T.load == null) return; // 쪽 편집·되돌리기로 다시 읽은 건 '열기'가 아님
    shownT = T;
    const r = (v) => (v == null ? '–' : Math.round(v) + 'ms');
    lines.open = `열기 · 필기 ${r(T.ann)} · 파일 ${r(T.read)} · ${T.native != null ? '기기 엔진 ' + r(T.native) + ' (pdf.js 는 뒤에서)' : 'pdf.js ' + r(T.pdfjs)} · 쪽 크기 ${r(T.sizes)} · 끝 ${r(T.load)}`;
    paint();
  }, 50);
});
export function apply() {
  const p = proGet();
  document.body.classList.toggle('pro-on', !!p.on);
  clearInterval(memT); memT = 0;
  if (p.on && p.mem) { memTick(); memT = setInterval(memTick, 1000); } else lines.mem = '';
  if (p.on && p.fps && !fpsRaf) fpsLoop();
  clearInterval(inkT); inkT = 0;
  if (p.on && p.ink !== false && window.native && window.native.inkStats) { inkTick(); inkT = setInterval(inkTick, 1500); } else lines.ink = '';
  if (!(p.on && p.fps)) lines.fps = '';
  if (!(p.on && p.open)) lines.open = '';
  paint();
  // 개발자 도구(F12): 배포된 맥 앱에선 전문가용 › '개발자 도구 허용'을 켰을 때만 (개발 실행·시험에선 늘 됨)
  if (window.native && window.native.setDevToolsOk) window.native.setDevToolsOk(!!(p.on && p.devtools));
}
apply();
window.__pro = { get: proGet, set: proSet, lines: () => ({ ...lines }) };
