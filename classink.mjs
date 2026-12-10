// ⑦ 수업 판서 자동 저장: 수업 모드에서 판서한 화면을 문제(슬라이드)마다 마지막 모습으로 찍어 두었다가,
// 수업 모드를 끝낼 때 "학원 수업자료/수업 판서/년-월/월.일/<파일>_판서.pdf" 로 저장
import { S, on, toast, PDFLib } from './core.mjs';
import { classInfo } from './classmode.mjs';
import * as C from './lib/compose.mjs';

const native = window.native || {};
const shots = new Map(); // 슬라이드 키 → { bytes, w, h, at }
let enabled = true; // 모음함 › 자동 정리·백업 › "수업 판서 PDF 자동 저장" (기본 켜짐)
let active = false, docPath = null, docName = '', busyCap = false, again = false, capT = 0, penDown = 0;
// 펜이 닿아 있는 동안엔 찍지 않음 (화면 찍기가 펜 반응을 늦추지 않게)
addEventListener('pointerdown', () => { penDown++; }, { capture: true, passive: true });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { penDown = Math.max(0, penDown - 1); }, { capture: true, passive: true });

const keyOf = (ci) => (ci.board ? `board:${ci.idx}` : `${ci.page}:${ci.regionId || 'p'}`);

async function capture() {
  if (!native.captureView || !enabled) return;
  if (busyCap) { again = true; return; }
  busyCap = true;
  try {
    do {
      again = false;
      const ci = classInfo();
      if (!ci.active) break;
      const key = keyOf(ci);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // 마지막 획이 화면에 그려진 뒤
      if (keyOf(classInfo()) !== key) break; // 그새 다음 문제로 넘어갔으면 버림 (이전 사진 유지)
      const im = await native.captureView();
      if (!im || !im.bytes) break;
      const old = shots.get(key);
      shots.set(key, { bytes: im.bytes, w: im.w, h: im.h, at: old ? old.at : Date.now() });
    } while (again);
  } catch (err) { console.warn('class ink capture', err); }
  busyCap = false;
}

/** 판서가 바뀌면 잠깐 쉬는 틈(0.8초)에 한 번만 찍음 — 획마다 찍던 것을 줄임 */
function schedule(delay = 800) {
  clearTimeout(capT);
  capT = setTimeout(() => {
    if (!active || !classInfo().active) return;
    if (penDown) { schedule(600); return; }
    const go = () => capture();
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 600 }); else go();
  }, delay);
}
on('ann', () => { if (active && classInfo().active) schedule(); });
on('classboard', () => { if (active && classInfo().active) schedule(); });

on('classslide', () => {
  const ci = classInfo();
  if (ci.active && !active) {
    active = true; shots.clear(); docPath = S.path; docName = S.name || '';
    if (native.classInkOn) native.classInkOn().then((v) => { enabled = v !== false; }, () => {});
  }
  else if (!ci.active && active) { active = false; clearTimeout(capT); save(); }
});

function stamp(d, f) { const p = (n) => String(n).padStart(2, '0'); return f.replace('YYYY', d.getFullYear()).replace('MM', p(d.getMonth() + 1)).replace('DD', p(d.getDate())).replace('hh', p(d.getHours())).replace('mm', p(d.getMinutes())); }

async function save() {
  // 수업 중에 껐으면 저장 안 함
  if (enabled && native.classInkOn) { try { enabled = (await native.classInkOn()) !== false; } catch {} }
  if (!enabled || !shots.size || !native.classInkDir) { shots.clear(); return; }
  const list = [...shots.values()].sort((a, b) => a.at - b.at);
  shots.clear();
  try {
    const now = new Date();
    const dir = await native.classInkDir(stamp(now, 'YYYY-MM'), stamp(now, 'MM.DD'));
    const stem = (docName || '수업').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '_');
    let target = `${dir}/${stem}_판서.pdf`;
    if (await native.exists(target)) target = `${dir}/${stem}_판서_${stamp(now, 'hhmm')}.pdf`;
    // 화면 비율 그대로, 가로 297mm 기준 크기
    const W = 841.89;
    const bytes = await C.pdfFromImages(PDFLib, list.map((s) => ({ type: 'jpg', bytes: s.bytes, Wd: W, Hd: W * s.h / s.w })));
    await native.writeFile(target, bytes);
    toast(`수업 판서 ${list.length}장을 저장했어요 — 수업 판서/${stamp(now, 'MM.DD')}`, false, 4000);
    window.__classInkLast = { path: target, pages: list.length, from: docPath };
  } catch (err) { toast('수업 판서 저장 실패: ' + err.message, true, 5000); }
}

window.__classInk = { shots, save, capture, get enabled() { return enabled; } };
