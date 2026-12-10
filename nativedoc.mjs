// 네이티브 문서 화면(아이패드 DocView.swift) 과 웹을 잇는 곳
//
// 아이패드에선 쪽 그림·스크롤·확대를 iOS 가 맡고(UIScrollView + 타일), 웹은
//   - 배치(어느 쪽이 어디에, 얼마나 크게)와 판서를 '그리기 명령'(lib/inkops.mjs)으로 넘기고
//   - 네이티브가 알려 주는 보기 위치(스크롤·배율)를 DOM 에 그대로 비춰서(미러) 펜슬 입력·가림막 터치·손잡이가 제자리에 있게 함
// 맥·윈도우에선 native.docSet 이 없어 아무 일도 하지 않음
import { ls } from './lib/dom.mjs';
import { strokesOps, strokeOps, coverOps, DOC_SRC, DOC_IMG_HOOK } from './lib/inkops.mjs';
import { inkOrder, ORDER } from './lib/ink.mjs';
// core.mjs 를 import 하면 모듈 순서가 바뀌어 네이티브 판서 명령이 어긋남(ndoc-sim 테이프 떼기) → 앱의 INK 를 그때그때 읽음
const appInk = () => (window.__app && window.__app.INK) || ls.get('ink', {}) || {};

const native = window.native || {};
export const nd = {
  on: false,          // 네이티브 문서 화면을 씀 (플러그인이 있고 켜져 있을 때)
  docOff: false,      // 지금 문서만 끔 — 기기 엔진(CoreGraphics)이 이 파일을 못 열어 pdf.js 로 그릴 때 (예전엔 흰 쪽으로 남았음)
  owner: null,        // 'viewer' | 'flow' — 지금 네이티브 화면을 쓰는 쪽
  handlers: {},       // owner → { onView(st) }
  state: { tx: 0, ty: 0, zoom: 1, w: 0, h: 0 },
  layoutKey: '',
  layoutP: null,      // 네이티브에 가는 중인 배치 (끝나기 전에 온 보기 이동은 기다렸다 보냄)
  visible: false,
  dropped: new Set(), // 네이티브에 못 간(숨김 중이었거나 그 쪽 칸이 없던) 판서 — 다시 보일 때·다음에 통째로 다시 보냄 (11/25 필기 사라짐)
};
export const ND = () => nd.on && !nd.docOff;
/** 이 문서는 네이티브 화면 대신 웹(pdf.js)으로 — 문서를 열 때마다 정함 */
export function ndDocOff(off) {
  off = !!off;
  if (!nd.on || off === nd.docOff) return;
  nd.docOff = off;
  document.documentElement.classList.toggle('ndoc', !off);
  nd.layoutKey = '';
  if (off) { nd.visible = false; native.docVisible({ on: false }).catch(() => {}); }
}

/** 앱 시작 때: 플러그인이 네이티브 문서 화면을 지원하면 켬 */
export async function ndInit() {
  if (!native.docPing) return false;
  try { nd.on = !!(await native.docPing()); } catch { nd.on = false; }
  if (nd.on) {
    document.documentElement.classList.add('ndoc');
    dbgInit();
    // 문서 전체가 스크롤되면(포커스 등) 네이티브 화면과 어긋남 → 바로 되돌림
    // 단, 글 칸에 쓰는 중이면 그대로 둠(키보드 밑에 칸이 숨지 않게) — 포커스가 풀리면 한 번 되돌림
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable); };
    addEventListener('scroll', () => { if ((scrollX || scrollY) && !typing()) scrollTo(0, 0); }, { passive: true });
    document.addEventListener('focusout', () => setTimeout(() => { if ((scrollX || scrollY) && !typing()) scrollTo(0, 0); }, 0));
    // 문서가 없을 때(첫 화면)는 네이티브 화면을 숨김
    const sync = () => { if (document.body.classList.contains('no-doc')) ndVisible(false); };
    new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    sync();
  }
  return nd.on;
}
export function ndRegister(name, h) { nd.handlers[name] = h; }
/** 이 요소에 닿은 손가락을 네이티브 문서 화면이 맡나 (ios-native 의 손가락 처리가 물러나게) */
window.__ndActive = () => nd.on && nd.visible;
window.__ndOwns = (t) => {
  if (!nd.on || !nd.visible || !t || !t.closest) return false;
  if (nd.owner === 'viewer') return !!t.closest('#viewer');
  if (nd.owner === 'flow') return !!t.closest('#cm-stage');
  // 한 문제씩: 확대 안 했을 땐 한 손가락으로 쓸어 다음 문제(웹), 확대했을 땐 네이티브가 끌기
  if (nd.owner === 'single') return !!t.closest('#cm-stage') && nd.state.zoom > 1.01;
  // 테이프 복습 카드(12/03): 확대했을 때만 한 손가락 끌기 — 원래 크기에선 터치 = 정답 보기(웹)
  if (nd.owner === 'study') return !!t.closest('#study .sd-body') && nd.state.zoom > 1.01;
  return false;
};

// 상태 줄 진단 글자 (문제 생겼을 때 화면 사진만으로 알 수 있게): 주인 · 배율 · 위치 · 네이티브 칸 크기
let dbgEl = null, dbgN = 0;
function dbgInit() {
  try { if (!JSON.parse(localStorage.getItem('ndDebug') || 'false')) return; } catch { return; } // 점검할 때만 (localStorage ndDebug = true)
  const bar = document.getElementById('statusbar');
  if (!bar) return;
  dbgEl = document.createElement('span');
  dbgEl.id = 'nd-dbg';
  dbgEl.style.cssText = 'opacity:.6;font-variant-numeric:tabular-nums;white-space:nowrap';
  dbgEl.textContent = 'N·대기';
  bar.appendChild(dbgEl);
}
function dbg(st) {
  if (!dbgEl) return;
  dbgN++;
  dbgEl.textContent = `N·${nd.owner || '-'}${nd.visible ? '' : '(숨김)'} z${(st.zoom || 0).toFixed(2)} ${Math.round(st.x || 0)},${Math.round(st.y || 0)} ${Math.round(st.w || 0)}×${Math.round(st.h || 0)}${st.att === false ? ' 미부착' : ''} Z${st.nz == null ? '?' : st.nz} P${st.pinch || '-'} #${dbgN}`;
}
/** 네이티브 → 웹 (보기 위치) */
window.__docIn = (kind, st) => {
  // 마지막 쪽에서 더 끌어 놓음 (11/17, 굿노트처럼) → 맨 뒤에 같은 종이 새 쪽 — 쪽 보기에서만 (수업 모드 아님)
  if (kind === 'pullAdd') {
    const A = window.__app;
    if (nd.owner !== 'viewer' || !A || !A.S || !A.S.pdf) return; // 수업 모드는 owner 가 다름
    A.S.current = A.S.sizes.length - 1;
    A.actions.addpage();
    return;
  }
  if (kind === 'strokeOff') { const h = nd.handlers[nd.owner]; if (h && h.onStrokeOff) h.onStrokeOff(st); return; }
  if (kind === 'longPress') { const h = nd.handlers[nd.owner]; if (h && h.onLongPress) h.onLongPress(st); return; } // 빈 곳 손가락 꾹 (11/25)
  if (kind !== 'view' || !st) return;
  if (st.live) window.dispatchEvent(new Event('nd-scroll')); // 손으로 넘기는 중 — 꾹 메뉴 등 떠 있는 것 닫게 (11/25)
  dbg(st);
  nd.state = { tx: -(st.x || 0) * (st.zoom || 1), ty: -(st.y || 0) * (st.zoom || 1), zoom: st.zoom || 1, w: st.w || 0, h: st.h || 0, live: !!st.live };
  const h = nd.owner && nd.handlers[nd.owner];
  if (h && h.onView) h.onView(nd.state);
  if (!st.live && window.__inkArmSoon) window.__inkArmSoon(); // 보기가 멈추면 펜 미리보기 칸(쪽 자리) 다시 알려 줌 (ios-native.js)
};

// 화면 점(2배 화면의 반 pt) 단위로 — 정수로 반올림하면 문서 칸이 x.5 에 놓였을 때 네이티브 화면이 0.5pt 어긋나 필기도 그만큼 어긋남
const half = (v) => Math.round(v * 2) / 2;
const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: half(r.left), y: half(r.top), w: half(r.width), h: half(r.height) }; };

/**
 * 문서·배치 보내기. items: [{ id, page, crop:{x,y,w,h}(0~1), frame:{x,y,w,h}(pt), pdf?:{x,y,w,h}(frame 기준) }]
 * host: 네이티브 화면이 놓일 요소(#viewer 또는 #cm-stage). keep: 보기 위치 유지
 */
// 배치가 네이티브에 닿기 전에 보낸 보기 이동(쪽 추가 뒤 '새 쪽으로' 등)은 옛 배치에 적용된 뒤 배치에 덮여 버림
// (11/20 아이패드 10 진단: 쪽 추가 → 새 쪽으로 이동 → 그 뒤 배치가 와서 맨 위 1배로). 그래서 배치가 끝난 뒤에 보냄
export function ndLayout(...a) {
  const run = ndLayout0(...a);
  nd.layoutP = run;
  const clear = () => { if (nd.layoutP === run) nd.layoutP = null; };
  run.then(clear, clear);
  return run;
}
async function ndLayout0(owner, host, items, w, h, { minZoom = 1, maxZoom = 6, keep = false, keepZoom = false, bg = '', snap = '' } = {}) {
  if (!nd.on) return null;
  nd.owner = owner;
  nd.visible = true;
  hideGen++; // 기다리던 숨기기 취소
  const path = await docPath();
  const key = JSON.stringify([owner, path, items.map((it) => [it.id, it.page, it.crop, it.frame, it.pdf]), w, h, snap]);
  const same = key === nd.layoutKey;
  nd.layoutKey = key;
  const p = { path, items, w, h, rect: rectOf(host), minZoom, maxZoom, snap, keep: keep || same, keepZoom: !!keepZoom && !(keep || same), bg: bg || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#2a2d33' };
  nd.host = host; nd.lastRect = JSON.stringify(p.rect);
  // (12/08 수업 모드 '필기가 옆으로 밀림') 문서 칸이 움직이는 중(문제 넘김 때 24pt 밀려 들어오는 효과 등)에 잰 자리는 움직임이 끝나면 다시 맞춤
  // — 크기가 그대로면 ResizeObserver 가 안 불려 네이티브 화면이 24pt 옆에 남고, 그 뒤 쓴 획이 모두 그만큼 옆에 놓였음
  try { for (const an of host.getAnimations ? host.getAnimations() : []) an.finished.then(syncRect, syncRect); } catch { /* 옛 웹뷰 */ }
  nd.lastP = bg ? null : p; // 바탕색을 테마에서 가져온 배치만 테마가 바뀌면 다시 보냄
  try { const st = await native.docSet(p); want.clear(); if (st) window.__docIn('view', st); return st; } catch (e) { console.warn('docSet', e); if (dbgEl) dbgEl.textContent = 'N·docSet 실패 ' + (e && e.message || e); return null; }
}
// 문서 칸(#viewer·#cm-stage) 자리가 바뀌면(위 막대 높이·도구 칸 붙이기 등) 네이티브 문서 화면 자리도 바로 맞춤
// — 안 그러면 네이티브 화면은 옛 자리에 있어서 쓴 필기가 그만큼 아래(위)로 밀려 보임
let rectRaf = 0;
function syncRect() {
  cancelAnimationFrame(rectRaf);
  rectRaf = requestAnimationFrame(() => {
    if (!nd.on || !nd.visible || !nd.host || !nd.host.isConnected) return;
    const r = rectOf(nd.host);
    if (!r.w || !r.h) return;
    const k = JSON.stringify(r);
    if (k === nd.lastRect) return;
    nd.lastRect = k;
    native.docVisible({ on: true, rect: r }).catch(() => {});
  });
}
/** 문서 칸 자리를 지금 것으로 다시 맞춤 (움직임 효과가 끝난 뒤 등) */
export function ndSyncRect() { syncRect(); }
if (typeof window !== 'undefined') {
  for (const ev of ['resize', 'lego-layout', 'themechange']) window.addEventListener(ev, syncRect);
  // 펜·손가락이 닿을 때마다 한 번 더 확인 (자리가 그대로면 아무것도 안 보냄) — 어떤 까닭으로 어긋나 있어도 쓴 획이 옆에 놓이지 않게
  window.addEventListener('pointerdown', syncRect, { capture: true, passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(syncRect);
    const watch = () => { for (const id of ['viewer', 'cm-stage', 'toolbar', 'body']) { const e = document.getElementById(id); if (e) ro.observe(e); } };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  }
}
// 밝게·어둡게가 바뀌면 문서 뒤 바탕(네이티브 화면)도
if (typeof window !== 'undefined') window.addEventListener('themechange', () => {
  if (!nd.on || !nd.lastP) return;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (!bg || bg === nd.lastP.bg) return;
  nd.lastP = { ...nd.lastP, bg, keep: true };
  native.docSet(nd.lastP).catch(() => {});
});
const S_path = () => (window.__app && window.__app.S ? window.__app.S.path : null) || nd.path || '';
/** 네이티브가 그릴 파일: 연 그대로면 원본, 쪽을 돌리기·지우기·넣기 해서 달라졌으면 지금 내용을 임시 파일로 */
const temp = { ver: -1, p: null };
async function docPath() {
  const S = window.__app && window.__app.S;
  if (!S || !S.bytes || S.nativeV === S.docVersion || !native.docTemp) return S_path();
  if (S.bytes.lazy) return S.bytes.path || S_path(); // 조각 읽기 = 디스크 파일 그대로 (되돌리기로 돌아온 큰 파일)
  if (temp.ver !== S.docVersion) { temp.ver = S.docVersion; temp.p = native.docTemp(S.bytes, S.docVersion).catch(() => S_path()); }
  return temp.p;
}
export function ndPath(p) { nd.path = p; }

/** 판서 명령 보내기 (replace 또는 add). replace 는 한 프레임에 한 번으로 모음 (지우개·올가미로 끄는 동안 매 움직임마다 보내지 않게) */
const pendingInk = new Map();
let inkRaf = 0;
let lastFlush = Promise.resolve();
let lastAdd = Promise.resolve(); // 마지막으로 보낸 '획 더하기' (차례대로 처리되므로 마지막 것만 기다리면 됨)
// 11/25 성능: 같은 쪽을 통째로 다시 보낼 때(지우개·올가미로 끄는 동안 프레임마다) 3000획 쪽 2MB 를 매번 JSON 으로 만들던 것(15ms) →
// 명령 객체(cachedStrokeOps 가 다시 쓰는 것, 만든 뒤엔 안 바뀜)마다 글자를 기억해 이어 붙임 = JSON.stringify(ops) 와 같은 글자.
// 메모리를 두 벌 쓰지 않게 두 번째로 보내는 쪽(=고치는 중인 쪽)부터만
const opJson = new WeakMap(), sentIds = new Set();
function opsText(id, ops) {
  if (!sentIds.has(id)) { if (sentIds.size > 400) sentIds.clear(); sentIds.add(id); return JSON.stringify(ops); }
  const out = new Array(ops.length);
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o === null || typeof o !== 'object') { out[i] = JSON.stringify(o) ?? 'null'; continue; }
    let t = opJson.get(o);
    if (t === undefined) { t = JSON.stringify(o) ?? 'null'; opJson.set(o, t); }
    out[i] = t;
  }
  return '[' + out.join(',') + ']';
}
// 11/25 필기 사라짐 ('쓰는 동안 보이다가 펜을 떼면 사라짐' — 올가미엔 잡힘 = 웹엔 있고 네이티브 화면엔 없음):
// 네이티브가 받은 결과({found, n})를 보고, 그 쪽 칸이 없었거나 명령 수가 웹이 보낸 것과 다르면 진단 기록 + 그 쪽을 통째로 다시 보냄
const want = new Map(); // id → 네이티브 쪽 칸이 갖고 있어야 할 명령 수 (통째로 보내면 그만큼, 더하기마다 늚 — 네이티브가 읽은 수 기준)
const tries = new Map(); // id → 최근 다시 보낸 시각들 (같은 쪽을 끝없이 다시 보내지 않게)
let fixTimer = 0, lastWarn = 0, fmtWarned = false;
const say = (m) => { try { (window.__diagLog || console.log)(m); } catch {} };
function inkProblem(id, why) {
  want.delete(id);
  const now = performance.now(), t = (tries.get(id) || []).filter((x) => now - x < 10000);
  if (now - lastWarn > 300) { lastWarn = now; say(`[판서] ⚠︎ ${id} ${why}${t.length >= 3 ? ' (10초에 3번 넘게 — 그만 보냄)' : ' → 통째로 다시 보냄'}`); }
  if (t.length >= 3) return;
  t.push(now); tries.set(id, t);
  nd.dropped.add(id);
  clearTimeout(fixTimer);
  fixTimer = setTimeout(() => { const h = nd.handlers[nd.owner]; if (h && h.resync) h.resync(); }, 0);
}
function checkInk(id, r, add, sent) {
  if (!r || r.found == null || !/^p\d+$/.test(id)) return; // 예전 네이티브 (결과 없음) · 보기 화면 쪽만 (수업 모드 앞뒤 칸은 아직 안 만들어졌을 수 있음)
  if (!r.found) { nd.needLayout = true; inkProblem(id, '네이티브에 이 쪽 칸이 없음 (배치부터 다시)'); return; }
  const got = r.parsed != null ? r.parsed : sent;
  if (got !== sent && !fmtWarned) { fmtWarned = true; say(`[판서] ⚠︎ ${id} 보낸 명령 ${sent}개 중 네이티브가 읽은 것 ${got}개`); }
  if (add) { if (want.has(id)) want.set(id, want.get(id) + got); } else want.set(id, got);
  const w = want.get(id);
  if (w != null && r.n != null && r.n !== w) inkProblem(id, `명령 수가 다름 (있어야 할 것 ${w} · 네이티브 ${r.n})`);
}
// 확정 획이 늦게 닿을 때 어디서 늦었나 (12/03 필기감 — 기기 기록 중간값 0.6초): 최근 보낸 것들의 왕복·네이티브 안 시간
const inkLog = [];
function sendInk(id, text, n, add) {
  const t0 = performance.now(), len = text.length;
  return native.docInk({ id, ops: text, add }).then((r) => {
    inkLog.push({ t0, rt: performance.now() - t0, add, n, len, tp: r && r.tp, tw: r && r.tw, ta: r && r.ta });
    if (inkLog.length > 12) inkLog.shift();
    checkInk(id, r, add, n);
  }, () => {});
}
/** 진단: since(performance.now) 뒤에 보낸 것들 한 줄로 */
window.__ndInkWhy = (since) => inkLog.filter((x) => x.t0 >= since - 50).map((x) => `${x.add ? '더하기' : '통째로'} ${x.n}개 ${Math.round(x.len / 1024)}KB 왕복 ${Math.round(x.rt)}ms(풀기 ${x.tp ?? '-'} · 화면 차례 ${x.tw ?? '-'} · 반영 ${x.ta ?? '-'})`).join(' / ') || '보낸 것 없음';
/** 웹이 이 쪽을 '비어 있음'으로 알고 보내지 않음 → 네이티브도 0개여야 함 (첫 획부터 맞춰 봄) */
export function ndKnownEmpty(id) { if (!pendingInk.has(id)) want.set(id, 0); }
/** 이 쪽 판서를 다음에 통째로 보내야 하나 (네이티브에 못 갔던 것) — 부르면 표시를 지움 */
export function ndTakeDropped(id) { return nd.dropped.delete(id); }
function flushInk() {
  inkRaf = 0;
  const ps = [];
  for (const [id, ops] of pendingInk) {
    // (12/04·12/07 밤 점검: 수업 모드에 들어가는 순간, 한 장면 뒤로 미뤄 둔 보기 화면 판서(p쪽)가 수업 모드 배치에 닿아 '쪽 칸 pN 이 없음' 이 줄줄이)
    //  보낼 때 화면 주인이 이미 바뀌었으면 보내지 않고 '못 간 판서'로만 적어 둠 → 보기 화면으로 돌아오면 그 쪽을 통째로 다시 보냄
    if (/^p\d+$/.test(id) && nd.owner !== 'viewer') { nd.dropped.add(id); want.delete(id); continue; }
    ps.push(sendInk(id, opsText(id, ops), ops.length, false));
  }
  pendingInk.clear();
  lastFlush = Promise.all(ps);
}
/** 지금까지 보낸 판서를 네이티브가 받아 화면에 반영할 때까지 (덮개 그림까지 올라간 뒤) — 올가미로 놓은 뒤 끌기 그림을 치우는 때 (11/25 새벽)
 *  한 프레임 기다려 그 사이 보낼 것까지 포함. 네이티브 화면이 아니면 바로 */
export function ndSettled() {
  if (!nd.on || !nd.visible) return Promise.resolve();
  return new Promise((res) => requestAnimationFrame(() => {
    const wait = () => (inkRaf ? new Promise((r) => requestAnimationFrame(r)).then(wait) : Promise.all([lastFlush, lastAdd]));
    wait().then(res, res);
  }));
}
window.__ndSettled = ndSettled;
// 사진 테이프·사진·스티커: 명령에 나오는 그림을 네이티브에 먼저 한 번 보냄.
// 새로 보낸 게 있으면 다 받은 뒤 그 쪽 판서를 다시 보냄 (먼저 그리면 빈 자리로 남음)
const sentImgs = new Set();
function sendImgs(ops) {
  if (!native.docImage) return null;
  let wait = null;
  for (const o of ops) {
    if (o.k !== 'i' || sentImgs.has(o.img)) continue;
    const INK = window.__app && window.__app.INK;
    const e = o.r ? null : window.__tapeImg ? window.__tapeImg(o.img) : ((INK && INK.tapeImgs) || []).find((x) => x.id === o.img); // (사진·스티커는 r 이 있음)
    const data = e ? e.data : DOC_SRC.get(o.img);
    if (!data) continue;
    sentImgs.add(o.img);
    const p = native.docImage({ id: o.img, data }).catch(() => { sentImgs.delete(o.img); });
    wait = wait ? Promise.all([wait, p]) : p;
  }
  return wait;
}
export function ndInk(id, ops, add = false) {
  if (!nd.on) return;
  // 숨긴 동안(수업 모드 칠판 등) 온 판서는 버리지 않고 표시만 → 다시 보일 때 통째로 (예전엔 그냥 버려서, 웹은 보냈다고 알고 네이티브엔 없는 획이 남았음)
  if (!nd.visible) { nd.dropped.add(id); want.delete(id); return; }
  const w = sendImgs(ops);
  if (w) w.then(() => { if (DOC_IMG_HOOK.loaded) DOC_IMG_HOOK.loaded('nd'); }); // 그림이 네이티브에 닿으면 판서를 다시 보냄 (그 전엔 빈 자리)
  if (add) {
    if (pendingInk.has(id)) { const p = pendingInk.get(id); pendingInk.delete(id); sendInk(id, opsText(id, p), p.length, false); }
    lastAdd = sendInk(id, JSON.stringify(ops), ops.length, true); // (ndSettled 가 이것도 기다림 — 미리 그린 선 치우기)
    return;
  }
  pendingInk.set(id, ops);
  if (!inkRaf) inkRaf = requestAnimationFrame(flushInk);
}
/** 보기 위치 옮기기 ({x,y,zoom} 내용 좌표 pt, 배율) */
export function ndView(o) {
  // 누가 보기를 옮겼는지 진단 기록에 (아이패드 '쪽이 저절로 옮겨짐' 원인 잡기) — 부른 곳 두 줄
  if (window.__diagLog) { try { const st = String(new Error().stack || '').split('\n').slice(1, 4).map((l) => l.trim().replace(/^at /, '').replace(/\(?[a-z]+:\/\/[^/]*\//, '(')).join(' ← '); window.__diagLog(`[보기] ndView ${JSON.stringify(o)} ← ${st}`); } catch { /* 기록만 */ } }
  if (!nd.on) return Promise.resolve(null);
  const go = () => native.docView(o).then((st) => { if (st) window.__docIn('view', st); return st; }).catch(() => null);
  return nd.layoutP ? nd.layoutP.then(go, go) : go();
}
// 숨기기는 웹이 그 자리를 그려 화면에 올린 뒤(두 장면 뒤)에 — 웹 그림(칠판·빈 칠판)보다 네이티브가 먼저 숨어 빈 장면이 보이던 것 (11/25 깜빡임).
// 그 사이 다시 보이게 하거나(ndVisible(true)·배치) 하면 숨기지 않음
let hideGen = 0;
export function ndVisible(on, host) {
  if (!nd.on) return;
  nd.visible = on;
  const g = ++hideGen;
  if (dbgEl && !on) dbgEl.textContent = `N·${nd.owner || '-'}(숨김)`;
  if (on && host) { nd.host = host; nd.lastRect = JSON.stringify(rectOf(host)); }
  if (!on) { requestAnimationFrame(() => requestAnimationFrame(() => { if (g === hideGen && !nd.visible) native.docVisible({ on: false }).catch(() => {}); })); return; }
  native.docVisible({ on, ...(on && host ? { rect: rectOf(host) } : {}) }).catch(() => {});
  if (nd.dropped.size) { const h = nd.handlers[nd.owner]; if (h && h.resync) setTimeout(() => h.resync(), 0); } // 숨긴 동안 못 보낸 판서
}
/** 손가락 분배: 웹이 가져갈 자리(선택 상자·메모·설정 창 등)와 스크롤·확대 허용 */
let gateTimer = 0;
// 웹이 손가락을 가져가는 것들 (녹음 막대·녹음 창·사진 판도)
const GATE_SEL = '.liveroom, .cap-ov, .rfix, .sel-box, .shape-dots .sdot, .memo-box, #view-memo, .ink-pop, dialog[open], .ios-modal, .sel-menu, #cm-memo, #cm-grid, #search-pop, .popover, #toolpill, .lego-xpill, .lego-gpop, .lego-panel:not([hidden]), .lego-menu, #study:not([hidden]):not(.ndstudy), #study.ndstudy:not([hidden]) > :not(.sd-body), #pagegrid:not([hidden]), .lib:not([hidden]), .lib-menu-bg, .lib-selbar, .tip-bubble, #collect:not([hidden]), #cm-bar, #cm-ans:not([hidden]), #cm-timer, .memo-pin, .nrec-bar:not([hidden]), .nrec-tr, .nrec-modal, .ph-pop, #cm-handle:not([hidden]), #cm-quit, #cm-intro, #cm-resume, #cm-timer-pop, .grow-bar, .ocr-chip, .sel-colors:not([hidden])'; // (11/25 검토: 손가락 터치가 닿지 않던 단추들 더함)
// 게이트 자리가 커지면(펜 설정 '설정 더 보기'·내 스티커가 나중에 채워짐 등) 다시 — 크기만 바뀌어선 MutationObserver 가 모름
const gateRO = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => ndGate()) : null;
let gateWatched = new Set();
export function ndGate() {
  if (!nd.on) return;
  clearTimeout(gateTimer);
  gateTimer = setTimeout(() => {
    const rects = [];
    const seen = new Set();
    for (const el of document.querySelectorAll(GATE_SEL)) {
      if (el.hidden || !el.isConnected) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) rects.push({ x: Math.round(r.left) - 6, y: Math.round(r.top) - 6, w: Math.round(r.width) + 12, h: Math.round(r.height) + 12 });
    }
    // 모달 창(설정·단축키 판 등)이 열려 있으면 화면 전체를 웹으로 — 뒤 문서가 끌려 넘어가고 바깥 터치로 창이 안 닫히던 것 (11/25 검토)
    try { if (document.querySelector('dialog[open]:modal')) rects.push({ x: 0, y: 0, w: innerWidth, h: innerHeight }); } catch {}
    if (gateRO) {
      for (const el of gateWatched) if (!seen.has(el)) gateRO.unobserve(el);
      for (const el of seen) if (!gateWatched.has(el)) gateRO.observe(el);
      gateWatched = seen;
    }
    const sig = JSON.stringify(rects);
    const fingerDraw = !!appInk().fingerDraw;
    // 손가락으로 쓰기 켜짐: 한 손가락은 웹(쓰기), 두 손가락이면 네이티브 스크롤(관성 그대로)·확대 (two).
    // (손가락으로는 가림막·문제 상자를 만들지 않으니 도구와 상관없이 한 손가락은 스크롤 — 문제 찾기 뒤 스크롤이 안 되던 것)
    // 한 문제씩 보기는 확대했을 때만 끌기 (확대 안 했을 땐 쓸어서 다음 문제)
    const canPan = (nd.owner !== 'single' && nd.owner !== 'study') || nd.state.zoom > 1.01;
    const pan = !fingerDraw && canPan, two = fingerDraw && canPan;
    const key = sig + pan + two;
    if (key === nd.gateKey) return; // 같은 것을 또 보내지 않음 (크기 감시·속성 감시가 자주 부름)
    nd.gateKey = key;
    native.docGate({ pan, pinch: true, two, rects }).catch(() => {});
  }, 30);
}
// 선택 상자·메모·설정 창이 생기거나 없어지면 게이트 다시 (도구 칸을 옮겨도)
if (typeof window !== 'undefined') window.addEventListener('lego-layout', () => ndGate());
if (typeof MutationObserver !== 'undefined') {
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of [...m.addedNodes, ...m.removedNodes]) {
        if (n.nodeType !== 1) continue;
        if (n.matches && (n.matches('.liveroom, .rfix, .sel-box, .shape-dots, .memo-box, #view-memo, .ink-pop, dialog, .ios-modal, .sel-menu, #cm-memo, #cm-grid, .popover, .lib, .lib-menu-bg, #collect, .lego-menu, .nrec-bar, .nrec-tr, .nrec-modal, .ph-pop, #cm-resume, #cm-timer-pop, .grow-bar, .ocr-chip, .sel-colors, .pop') || n.querySelector('.sel-box, .shape-dots, .memo-box, .ink-pop, dialog, .nrec-modal, .ph-pop'))) { ndGate(); return; }
      }
      if (m.type === 'attributes') {
        // class·style 은 자주 바뀜 → 게이트 대상이거나 그 안일 때만 (선택 상자 옮기기·창 열림 표시 등)
        if (m.attributeName === 'open' || m.attributeName === 'hidden') { ndGate(); return; }
        const t = m.target;
        if (t.nodeType === 1 && t.closest && t.closest(GATE_SEL)) { ndGate(); return; }
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'class', 'style'] });
}

// ---------- 획 → 명령 (획마다 기억해 둠: 지우개로 지우는 중에도 매번 다시 계산하지 않게) ----------
const opsCache = new WeakMap(); // stroke → { W, H, pts, n, open, ops }
// 획 객체는 고칠 때 보통 새로 만들지만, 테이프 떼기/붙이기(open)는 그 자리에서 바꾸므로 그것도 함께 비교
export function cachedStrokeOps(s, W, H, map, diag) {
  const c = opsCache.get(s);
  if (c && c.W === W && c.H === H && c.pts === s.pts && c.n === s.pts.length && c.open === !!s.open && c.ov === ORDER.hlOver) return c.ops;
  const ops = strokeOps(s, map, diag);
  opsCache.set(s, { W, H, pts: s.pts, n: s.pts.length, open: !!s.open, ov: ORDER.hlOver, ops });
  return ops;
}
/** 쪽(또는 조각) 하나의 판서+가림막 명령. map: 쪽 정규화 → 조각 pt. strokes 는 쪽 전체 획, covers 는 쪽 가림막 (조각 밖 것도 넣어도 됨: 네이티브가 잘라 그림) */
export function itemOps({ strokes = [], covers = [], margins = null, W, H, map, diag, marginMap = null, marginDiag = diag, chalk = false }) {
  const out = [];
  const order = inkOrder(strokes, { screen: true });
  for (const s of order) out.push(...cachedStrokeOps(s, W, H, map, diag));
  if (margins && margins.length && marginMap) {
    // 둘레 판서는 좌표계가 달라서(문제 기준) 따로 — 같은 순서로
    const mo = inkOrder(margins, { screen: true });
    for (const s of mo) out.push(...cachedStrokeOps(s, W + 0.5, H, marginMap, marginDiag)); // W+0.5: 쪽 판서와 다른 캐시 칸
  }
  for (const c of covers) out.push(...coverOps(c, map, chalk));
  return out;
}
export { strokesOps, strokeOps, coverOps };
