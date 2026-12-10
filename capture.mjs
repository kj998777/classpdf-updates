// 영역 캡처 (11/30 사용자 요청): 네모 상자로 고른 곳만 사진(PNG)으로 내보내기
//   단추(위 막대 '캡처') → 화면이 살짝 어두워짐 → 손가락·펜·마우스로 끌어 네모 → 놓으면 미리보기 + [내보내기]·[복사]·[다시 고르기]
//   사진은 화면 캡처가 아니라 그 쪽을 다시 그린 것(export.mjs captureRegion) — 확대하지 않고 골라도 글자가 선명함
import { el } from './lib/dom.mjs';
import { S, toast } from './core.mjs';
import { pagePointAt } from './viewer.mjs';

let ov = null;
const pageRectAt = (i) => { const p = document.querySelector(`#viewer .page[data-i="${i}"]`); return p ? p.getBoundingClientRect() : null; };

export function startCapture(app) {
  if (ov) return stop();
  if (!S.pdf || !S.sizes.length) { toast('먼저 문서를 열어 주세요'); return; }
  import('./export.mjs').catch(() => {}); // 네모를 고르는 동안 미리 읽어 둠 (놓자마자 그리게)
  ov = el('div', 'cap-ov'); ov.dataset.act = 'cap-ov';
  const hint = el('div', 'cap-hint');
  hint.append(el('span', '', '캡처할 곳을 끌어서 네모로 고르세요'));
  const x = el('button', 'btn sm', '취소'); x.type = 'button'; x.onclick = (e) => { e.stopPropagation(); stop(); };
  hint.appendChild(x);
  const box = el('div', 'cap-box'); box.hidden = true;
  ov.append(box, hint);
  document.body.appendChild(ov);
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); } };
  document.addEventListener('keydown', onKey, true);
  ov._off = () => document.removeEventListener('keydown', onKey, true);

  let start = null, pid = null, pg = null;
  const clampTo = (r, cx, cy) => [Math.min(r.right, Math.max(r.left, cx)), Math.min(r.bottom, Math.max(r.top, cy))];
  const paint = (cx, cy) => {
    const r = pageRectAt(pg.i); if (!r) return null;
    const [ax, ay] = clampTo(r, start.x, start.y), [bx, by] = clampTo(r, cx, cy);
    const L = Math.min(ax, bx), T = Math.min(ay, by), W = Math.abs(bx - ax), H = Math.abs(by - ay);
    Object.assign(box.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
    box.hidden = false;
    return { L, T, W, H, r };
  };
  ov.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.cap-hint, .cap-done') || pid != null || ov.classList.contains('busy')) return;
    const hit = pagePointAt(e.clientX, e.clientY);
    if (!hit) { toast('쪽 위에서 끌어 주세요'); return; }
    e.preventDefault();
    pg = hit; pid = e.pointerId; start = { x: e.clientX, y: e.clientY };
    try { ov.setPointerCapture(pid); } catch {}
    const old = ov.querySelector('.cap-done'); if (old) old.remove();
    paint(e.clientX, e.clientY);
  });
  ov.addEventListener('pointermove', (e) => { if (e.pointerId === pid) paint(e.clientX, e.clientY); });
  const end = async (e, cancel) => {
    if (e.pointerId !== pid) return;
    pid = null;
    const g = cancel ? null : paint(e.clientX, e.clientY);
    if (!g || g.W < 12 || g.H < 12) { box.hidden = true; return; } // 그냥 터치: 다시 고르기
    const rect = { x: (g.L - g.r.left) / g.r.width, y: (g.T - g.r.top) / g.r.height, w: g.W / g.r.width, h: g.H / g.r.height };
    await shoot(app, pg.i, rect, g);
  };
  ov.addEventListener('pointerup', (e) => end(e, false));
  ov.addEventListener('pointercancel', (e) => end(e, true));
}

async function shoot(app, i, rect, g) {
  ov.classList.add('busy');
  const hint = ov.querySelector('.cap-hint span');
  hint.textContent = '사진 만드는 중…';
  let shot = null;
  try {
    const { captureRegion } = await import('./export.mjs');
    shot = await captureRegion(app, i, rect, g.W);
  } catch (err) { console.error(err); toast('캡처하지 못했어요: ' + (err && err.message || err), true, 5000); }
  if (!ov) return;
  ov.classList.remove('busy');
  hint.textContent = '캡처할 곳을 끌어서 네모로 고르세요';
  if (!shot) { ov.querySelector('.cap-box').hidden = true; return; }
  // 고른 상자 아래(자리가 없으면 위)에 단추 줄
  const bar = el('div', 'cap-done');
  const mk = (cls, label, fn) => { const b = el('button', cls, label); b.type = 'button'; b.onclick = (e) => { e.stopPropagation(); fn(b); }; bar.appendChild(b); return b; };
  bar.appendChild(el('small', '', `${shot.w}×${shot.h}`));
  mk('btn sm filled pri', '사진으로 내보내기', async () => {
    try {
      const { saveCapture } = await import('./export.mjs');
      const p = await saveCapture(shot.blob, i);
      if (p) { stop(); if (!window.Capacitor) toast('캡처를 저장했어요'); }
    } catch (err) { console.error(err); toast('내보내지 못했어요: ' + (err && err.message || err), true, 5000); }
  }).dataset.act = 'cap-save';
  if (navigator.clipboard && window.ClipboardItem) mk('btn sm', '복사', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': shot.blob })]); stop(); toast('캡처를 복사했어요 — 붙여넣기 하면 돼요'); }
    catch (err) { toast('복사하지 못했어요 — [사진으로 내보내기]를 써 주세요', true); }
  }).dataset.act = 'cap-copy';
  mk('btn sm', '다시 고르기', () => { bar.remove(); ov.querySelector('.cap-box').hidden = true; });
  const below = g.T + g.H + 56 < window.innerHeight;
  Object.assign(bar.style, { left: Math.max(8, Math.min(window.innerWidth - 8, g.L + g.W / 2)) + 'px', top: (below ? g.T + g.H + 10 : Math.max(8, g.T - 50)) + 'px' });
  ov.appendChild(bar);
}

function stop() {
  if (!ov) return;
  if (ov._off) ov._off();
  ov.remove(); ov = null;
}
export const captureOn = () => !!ov;
window.__capture = { start: startCapture, stop, on: captureOn };
