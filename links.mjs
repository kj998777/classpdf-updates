// PDF 안의 링크: 꾹 누르면(0.5초) 열기 — 웹 주소는 브라우저로, 문서 안 링크는 그 쪽으로
// 손가락·마우스는 여기서 꾹을 재고, 펜슬은 viewer 의 '펜슬 꾹'이 먼저 물어봄(linkHit — 링크 위면 올가미 대신 링크)
// 링크 자리: 아이패드는 기기 엔진(native.pdfLinks, pdf.js 를 안 깨움), 그 밖은 pdf.js 주석
import { S, on, toast } from './core.mjs';
import { scrollToPage, setObjsHook, linkBtnAt, selectOnPage } from './viewer.mjs';

const HOLD_MS = 500;
let cache = new Map(); // 쪽 → [{x,y,w,h,url?,page?}] (쪽 안 비율, 왼쪽 위 기준)
let cacheV = -1;
const fresh = () => { if (cacheV !== S.docVersion) { cache = new Map(); cacheV = S.docVersion; } };

async function load(i) {
  const native = window.native;
  if (native && native.pdfLinks && S.path && S.nativeV === S.docVersion) {
    const r = await native.pdfLinks(S.path, i).catch(() => null);
    if (r && Array.isArray(r.links)) return r.links;
  }
  if (!S.pdf) return [];
  const page = await S.pdf.getPage(i + 1);
  const vp = page.getViewport({ scale: 1 });
  const out = [];
  for (const a of await page.getAnnotations({ intent: 'display' })) {
    if (a.subtype !== 'Link' || !a.rect) continue;
    const [x0, y0] = vp.convertToViewportPoint(a.rect[0], a.rect[1]), [x1, y1] = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
    const l = { x: Math.min(x0, x1) / vp.width, y: Math.min(y0, y1) / vp.height, w: Math.abs(x1 - x0) / vp.width, h: Math.abs(y1 - y0) / vp.height };
    if (a.url) l.url = a.url;
    else if (a.dest) {
      try {
        const d = typeof a.dest === 'string' ? await S.pdf.getDestination(a.dest) : a.dest;
        if (d && d[0] != null) l.page = typeof d[0] === 'object' ? await S.pdf.getPageIndex(d[0]) : d[0];
      } catch { /* 깨진 링크 */ }
    }
    if (l.url || l.page != null) out.push(l);
  }
  return out;
}
/** 그 쪽 링크들 (한 번 읽고 기억) */
export function pageLinks(i) {
  fresh();
  if (!cache.has(i)) { const v = S.docVersion; const p = load(i).catch(() => []).then((l) => { if (v === cacheV) cache.set(i, l); return l; }); cache.set(i, p); }
  return Promise.resolve(cache.get(i));
}
const find = (ls, x, y) => {
  if (!Array.isArray(ls)) return null;
  const pad = 0.006; // 작은 링크도 손가락으로 누를 수 있게 조금 넉넉히
  return ls.find((l) => x >= l.x - pad && x <= l.x + l.w + pad && y >= l.y - pad && y <= l.y + l.h + pad) || null;
};
/** 이미 읽어 둔 것에서 바로 (펜슬 꾹처럼 기다릴 수 없을 때). 아직 안 읽었으면 null */
export function linkHit(i, x, y) { fresh(); return find(cache.get(i), x, y); }

const SAFE = /^(https?:\/\/|mailto:)/i;
// 다른 PDF 로 가는 링크 (11/25): inkover://open?name=<같은 폴더의 파일 이름>&page=<쪽 번호, 1부터>
// — 시작하기 안내에서 예시 문서 바로 열기. 파일 이름만 받고 경로는 지금 문서 폴더 안으로 (다른 폴더·위로 올라가기 막음)
const FILE_LINK = /^inkover:\/\/open\?/i;
let wantPage = null; // 링크로 연 문서가 열리면 그 쪽으로
on('docloaded', () => {
  const w = wantPage; wantPage = null;
  if (w && Date.now() < w.until && S.path === w.path) setTimeout(() => scrollToPage(Math.min(S.sizes.length - 1, w.page - 1), true), 300);
});
function openFileLink(u) {
  let q;
  try { q = new URL(u.replace(/^inkover:\/\/open\?/i, 'https://x/?')).searchParams; } catch { return false; }
  const name = (q.get('name') || '').trim();
  const page = Math.max(1, parseInt(q.get('page') || '1', 10) || 1);
  if (!name || /[\\/]|^\.\.?$/.test(name) || !/\.pdf$/i.test(name)) { toast('열 수 없는 링크예요', true, 2500); return false; }
  const dir = String(S.path || '').replace(/\/[^/]*$/, '');
  if (!dir) { toast('이 문서가 저장된 폴더를 몰라서 열 수 없어요', true, 3000); return false; }
  const target = dir + '/' + name;
  if (target === S.path) { scrollToPage(Math.min(S.sizes.length - 1, page - 1), true); return true; }
  const native = window.native;
  if (!native || !native.openPaths) return false;
  toast(`「${name.replace(/\.pdf$/i, '')}」 여는 중…`, false, 2000);
  if (page > 1) wantPage = { path: target, page, until: Date.now() + 15000 };
  native.openPaths([target]);
  return true;
}
export function openLink(l) {
  if (!l) return false;
  if (l.url && FILE_LINK.test(String(l.url).trim())) return openFileLink(String(l.url).trim());
  if (l.page != null) { scrollToPage(Math.max(0, Math.min(S.sizes.length - 1, l.page)), true); toast(`${l.page + 1}쪽으로 갔어요`, false, 1800); return true; }
  const u = String(l.url || '').trim();
  if (!SAFE.test(u)) { toast('열 수 없는 링크예요: ' + u.slice(0, 60), true, 3000); return false; }
  const native = window.native;
  toast('링크 여는 중… ' + u.replace(/^https?:\/\//i, '').slice(0, 60), false, 2500);
  Promise.resolve(native && native.openUrl ? native.openUrl(u) : null).then((r) => { if (r == null || r === false) window.open(u, '_blank', 'noopener'); }).catch(() => {});
  return true;
}

// ---- 꾹 누르기 (손가락·마우스) ----
let press = null;
let undoTop = null; // 누르기 시작한 때 맨 위 되돌리기 기록 — 꾹 누르는 동안 찍힌 점(펜 도구)을 링크를 연 뒤 지우려고
// (예전엔 개수로 비교했는데 기록이 60칸 차면 개수가 안 늘어 점이 남았음)
const undoTopNow = () => S.undo[S.undo.length - 1];
const clear = () => { if (press) { clearTimeout(press.t); press = null; } };
const pageAt = (cx, cy) => {
  const hit = document.elementsFromPoint(cx, cy).find((n) => n.closest && n.closest('.page'));
  const el = hit && hit.closest('.page');
  if (!el || el.dataset.i == null) return null;
  const r = el.getBoundingClientRect();
  return { i: +el.dataset.i, x: (cx - r.left) / r.width, y: (cy - r.top) / r.height };
};
async function fire(cx, cy) {
  const p = pageAt(cx, cy);
  if (!p) return false;
  // 내가 만든 링크 버튼(linkbtn.mjs)을 꾹: 고르기 (옮기기·이름 바꾸기·목적지 바꾸기·지우기)
  { const k = linkBtnAt(p.i, p.x, p.y); if (k >= 0) { selectOnPage(p.i, [k]); return true; } }
  const l = find(await pageLinks(p.i), p.x, p.y);
  if (!l) return false;
  const u0 = undoTop;
  const inDoc = l.page != null;
  if (!inDoc && !openLink(l)) return false;
  // 꾹 누른 손가락·마우스를 뗄 때 펜 도구가 점을 찍었으면 되돌림. 문서 안 링크는 그 뒤에 감 (되돌리기가 그 쪽으로 돌아가므로)
  const after = () => setTimeout(() => { if (S.undo.length && undoTopNow() !== u0 && window.__app && window.__app.undo) window.__app.undo(); if (inDoc) openLink(l); }, 40);
  if (press || active.size > 0) window.addEventListener('pointerup', after, { once: true, capture: true }); else after();
  return true;
}
// 아이패드: 손가락은 문서 스크롤이 가져가서 여기까지 안 옴 → ios-native.js 가 꾹을 재서 부름
window.__cpHoldAt = (x, y) => { undoTop = undoTopNow(); return fire(x, y); };
const active = new Map(); // 닿아 있는 포인터 → 닿은 때 (떼는 이벤트를 못 받은 것은 5초 뒤 잊음)
document.addEventListener('pointerdown', (e) => {
  const now = performance.now();
  for (const [id, t] of active) if (now - t > 5000) active.delete(id);
  active.set(e.pointerId, now);
  clear();
  if (e.pointerType === 'pen' || active.size > 1 || e.button > 0) return; // 펜슬은 viewer 가 물어봄 · 두 손가락은 확대
  if (e.pointerType === 'touch' && (e.width > 128 || e.height > 128)) return; // 손바닥
  const t = e.target;
  if (!t || !t.closest || !t.closest('.page') || t.closest('.sel-menu, .memo-sheet, button, input, textarea')) return;
  const cm = document.getElementById('classmode');
  if (cm && !cm.hidden && !document.body.classList.contains('cm-pages')) return; // 수업 모드 그림판은 아님
  undoTop = undoTopNow();
  const lim = e.pointerType === 'touch' ? 10 : 4;
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, lim, t: setTimeout(() => { const p = press; press = null; if (p) fire(p.x, p.y); }, HOLD_MS) };
}, true);
document.addEventListener('pointermove', (e) => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > press.lim) clear(); }, true);
const up = (e) => { active.delete(e.pointerId); if (press && e.pointerId === press.id) clear(); };
document.addEventListener('pointerup', up, true);
document.addEventListener('pointercancel', up, true);

// 쪽이 그려질 때 그 쪽 링크를 미리 읽어 둠 (펜슬 꾹이 바로 알 수 있게). 아이패드는 기기 엔진이라 가벼움, pdf.js 뿐이면 이미 읽힌 문서만
setObjsHook((i) => { if ((window.native && window.native.pdfLinks) || (S.pdf && !(S.pdf.lazyDoc && !S.pdf.loaded))) pageLinks(i); });
on('docloaded', () => { cache = new Map(); cacheV = S.docVersion; });
window.__links = { pageLinks, linkHit, openLink };
