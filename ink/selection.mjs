// 올가미로 고른 획: 옮기기 · 크기 바꾸기 · 돌리기 · 색 바꾸기 · 복제 · 복사/붙여넣기 · 삭제
// 올가미로 도형(획)을 톡 누르면 그것 하나만 골라짐
// 도형 하나면 굿노트처럼 파란 점: 꼭짓점·끝점·원 축을 끌어 크기, 위의 ↻ 점으로 돌리기
// 도형을 그린 직후에도 파란 점만 잠깐 뜸 (editShape) — 펜·마우스로 끌면 그냥 필기, 점을 0.3초 꾹 누르거나 손가락으로 끌면 크기
import { PALETTE, INK, drawStrokes } from '../core.mjs';
import { canMerge, canSplit, mergeTapes, splitTape } from '../lib/tapefix.mjs';
import { lassoSelect, transformStrokes, strokesBounds, hitStroke, rotateStrokes, shapeGeom, geomPts, geomHandles, geomDrag, geomRotate, geomCenter, swallowPointer } from './util.mjs';

let clipboard = null; // { strokes }
let clipAt = 0;
/** 마지막으로 우리 앱에서 복사한 때 (다른 앱 사진 붙여넣기와 어느 쪽이 나중인지) */
export const clipboardAt = () => clipAt;
/** 고른 것을 내 스티커로 저장 (app 이 정함: strokes → Promise) */
export const SEL_HOOKS = { sticker: null, tapeFix: null, link: null }; // tapeFix(kind 'join'|'split', gap): 테이프를 합치거나 나눠 고친 틈을 문서 기준에 반영 (labeltape.mjs)
let active = null; // 지금 열린 선택 (한 번에 하나)
let lingering = null; // 놓은 뒤 잠깐 남겨 둔 끌기 그림 (네이티브가 다시 그릴 때까지) — 새 끌기·닫기·지우기 땐 바로 치움
const dropLinger = () => { if (lingering) { lingering.remove(); lingering = null; } };
// 끌기 그림을 네이티브가 보낸 판서를 받아(덮개 그림까지) 화면에 올린 뒤 두 프레임 더 두고 치움 (아이패드 네이티브 화면만 — 맥·윈도우는 바로). 답이 안 오면 0.6초에
const lingerGhost = (gg) => {
  dropLinger();
  if (!document.documentElement.classList.contains('ndoc')) { gg.remove(); return; }
  lingering = gg;
  const drop = () => { gg.remove(); if (lingering === gg) lingering = null; };
  const t = setTimeout(drop, 600);
  const st = window.__ndSettled;
  if (st) st().then(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); drop(); }, 30))));
};

export const hasSelection = () => !!active;
export function clearSelection() { if (active) active.close(); }
/** 아이패드: 손가락 한 번 톡(네이티브가 알려 줌 — 문서 위 손가락은 웹에 안 옴) → 빈 곳이면 도형 직후 파란 점·고른 상자를 닫음 (11/17) */
export function fingerTapAt(x, y) {
  if (!active) return false;
  if (active.dotAt && active.dotAt(x, y)) return false;
  const el = document.elementFromPoint(x, y);
  if (el && el.closest('.sel-box, .sel-menu, .sel-colors, .shape-dots')) return false;
  try { window.__say && window.__say('[sdot] 손가락 톡(빈 곳) → 닫음'); } catch {}
  active.close();
  return true;
}
if (typeof window !== 'undefined') window.__fingerTap1 = fingerTapAt;
export function copySelection() { if (active) active.copy(); }
export function deleteSelection() { if (active) active.remove(); }
/** 잘라내기 (⌘X): 복사하고 지움 */
export function cutSelection() { if (active) { active.copy(); active.remove(); } }
export function hasClipboard() { return !!(clipboard && clipboard.strokes.length); }

const AUTO_MS = 6000; // 도형 직후 파란 점: 이만큼 지나면 저절로 사라짐 (2.5초는 펜을 떼고 점으로 옮기는 사이에 사라졌음 — 11/09 기기)
const DOT_SLOP = 12; // 파란 점 잡는 범위 (점 둘레 px)

/**
 * 도형 직후 파란 점(auto) 위를 펜·마우스로 눌렀나 (ink/input.mjs captureStroke 가 부름)
 * → { grab(e)(그 점 끌기 시작), dismiss()(점 닫기) } 또는 null
 */
export function autoDotAt(cx, cy, ptype) {
  if (!active || !active.auto || ptype === 'touch') return null;
  const d = active.dotAt(cx, cy);
  if (!d) return null;
  const a = active;
  // 보이는 점(+ 6px)을 누르면 바로 잡음 — 둘레(잡는 범위)만 걸치면 꾹(0.3초)이어야 잡음(그냥 그으면 필기)
  const r = d.getBoundingClientRect();
  const core = Math.hypot(cx - (r.left + r.width / 2), cy - (r.top + r.height / 2)) <= r.width / 2 + 6;
  return { core, grab: (e) => { if (active === a && d.isConnected) a.grabDot(d, e); }, dismiss: () => { if (active === a) a.close(); } };
}

/**
 * opt: { container(위치 기준 요소, 100% = 페이지), get()→strokes, set(strokes), before()(실행취소 저장), after()(다시 그리기·저장), aspect,
 *        xpage?: { at(cx,cy)→다른 쪽 번호|-1, drop(cx,cy,strokes,idx)→옮겼으면 true, lift(on) } (보기 화면: 다른 쪽으로 끌어 옮기기) }
 * poly: 올가미 다각형(정규화). 거의 움직이지 않았으면(톡) 그 자리의 획 하나
 */
export function openSelection(opt, poly) {
  clearSelection();
  if (!poly || !poly.length) return false;
  const asp = opt.aspect || 1;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const tap = poly.length < 3 || Math.hypot(x1 - x0, (y1 - y0) * asp) < 0.008;
  let idx;
  if (tap) { const h = hitStroke(opt.get(), poly[0][0], poly[0][1], 0.015, asp); idx = h >= 0 ? [h] : []; } else idx = lassoSelect(opt.get(), poly);
  if (!idx.length) return false;
  return show(opt, idx);
}

/** 이 획들을 바로 고름 (사진·스티커를 넣은 직후 — 옮기기·크기·돌리기 손잡이가 바로 보이게) */
export function selectIdx(opt, idx) {
  clearSelection();
  if (!idx || !idx.length) return false;
  return show(opt, idx);
}

/** 도형을 그린 직후: 그 도형에 파란 점만 띄움 (상자·메뉴 없이) */
export function editShape(opt, index) {
  clearSelection();
  const s = opt.get()[index];
  if (!s || !s.shape || s.shape === 'fn') return false; // 함수 그래프는 꼭짓점 손잡이 없음 (올가미로 옮기기·크기)
  return show(opt, [index], { auto: true });
}

/** 복사·복제한 획: 테이프는 새 이름, 같이 복사한 테이프 위 글씨는 새 테이프에 묶고, 나머지 묶음·녹음 시각은 뗌 */
function relink(list) {
  const map = new Map();
  for (const s of list) if (s.tool === 'tape') delete s.srs; // 붙여 넣은 테이프는 새 카드로
  for (const s of list) if (s.tool === 'tape' && s.id) { const n = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); map.set(s.id, n); s.id = n; }
  for (const s of list) { if (s.on) { if (map.has(s.on)) s.on = map.get(s.on); else delete s.on; } delete s.rec; }
  return list;
}
// 연달아 붙여넣으면 조금씩 비켜서 (같은 자리에 겹치지 않게)
let pasteSeq = { key: '', n: 0 };
/**
 * 붙여넣기: 복사한 획을 넣고 바로 선택.
 * opt.at = { nx, ny } 가 있으면 그 자리(보통 지금 보이는 곳 가운데)에 묶음 가운데를 맞춤, 없으면 원래 자리에서 살짝 비켜서
 */
export function pasteInto(opt) {
  if (!hasClipboard()) return false;
  clearSelection();
  const key = clipAt + '|' + (opt.at ? `${opt.at.nx.toFixed(3)},${opt.at.ny.toFixed(3)}` : '-') + '|' + (opt.key || '');
  pasteSeq = key === pasteSeq.key ? { key, n: pasteSeq.n + 1 } : { key, n: 0 };
  const step = 0.02 * pasteSeq.n;
  let dx = 0.02 + step, dy = 0.02 + step;
  const b = strokesBounds(clipboard.strokes);
  if (opt.at && b) {
    dx = opt.at.nx - (b.x + b.w / 2) + step;
    dy = opt.at.ny - (b.y + b.h / 2) + step;
    // 쪽 밖으로 나가지 않게 (묶음이 쪽보다 크면 왼쪽 위에 맞춤)
    dx = Math.max(-b.x, Math.min(1 - b.x - b.w, dx));
    dy = Math.max(-b.y, Math.min(1 - b.y - b.h, dy));
    if (b.w > 1) dx = -b.x;
    if (b.h > 1) dy = -b.y;
  }
  opt.before();
  const cur = opt.get().slice();
  const add = relink(transformStrokes(clipboard.strokes, { dx, dy }));
  const start = cur.length;
  cur.push(...add);
  opt.set(cur);
  opt.after();
  show(opt, add.map((_, k) => start + k));
  return true;
}

// 크기 손잡이: 네 모서리 (반대 모서리 고정, 비율 그대로) + 사진 하나면 변 가운데 (가로·세로만)
const CORNERS = ['se', 'nw', 'ne', 'sw'];
const EDGES = ['e', 'w', 'n', 's'];
const H_TITLE = { se: '끌어서 크기', nw: '끌어서 크기', ne: '끌어서 크기', sw: '끌어서 크기', e: '끌어서 가로로 늘이기', w: '끌어서 가로로 늘이기', n: '끌어서 세로로 늘이기', s: '끌어서 세로로 늘이기' };
/** 가로 kx · 세로 ky 배로 늘이기 ((ox,oy) 고정) — 사진은 네 꼭짓점이 그대로 늘어남 */
function stretch(strokes, kx, ky, ox, oy) {
  const kw = Math.sqrt(Math.abs(kx * ky));
  return strokes.map((s) => ({ ...s, w: s.w * kw, pts: s.pts.map((p) => { const q = [ox + (p[0] - ox) * kx, oy + (p[1] - oy) * ky]; if (p.length > 2) q.push(p[2]); return q; }) }));
}

function show(opt, idx, mode = {}) {
  const { container } = opt;
  const first = opt.get()[idx[0]];
  const single = idx.length === 1 && first && first.shape && first.shape !== 'fn' ? true : false; // 도형 하나 → 파란 점
  const auto = !!mode.auto && single;
  const oneImg = idx.length === 1 && first && first.tool === 'img';
  const box = document.createElement('div');
  box.className = 'sel-box' + (single ? ' shape' : '') + (auto ? ' auto' : '');
  const hs = [...CORNERS, ...(oneImg ? EDGES : [])];
  box.innerHTML = hs.map((c) => `<span class="sel-h" data-c="${c}" title="${H_TITLE[c]}"></span>`).join('') + '<span class="sel-rot" title="끌어서 돌리기 (15°마다 딱 맞춤)"></span>';
  const menu = document.createElement('div');
  menu.className = 'sel-menu pop pp' + (auto ? ' auto' : '');
  container.appendChild(box);
  container.appendChild(menu);
  const dots = single ? document.createElement('div') : null;
  if (dots) { dots.className = 'shape-dots' + (auto ? ' auto' : ''); container.appendChild(dots); }
  const pick = () => idx.map((i) => opt.get()[i]);
  let dragging = false;
  let abortDrag = null; // 끄는 중에 닫기·지우기·복사·되돌리기 등이 오면 먼저 끌기를 그 자리에서 무름 (11/25 검토: 숨긴 획이 안 돌아오던 것)
  let closed = false;
  const settle = () => { if (abortDrag) abortDrag(); };
  const padRect = (b) => { const pad = 0.008; return { x: b.x - pad, y: b.y - pad / (opt.aspect || 1), w: b.w + pad * 2, h: b.h + (pad * 2) / (opt.aspect || 1) }; };
  const placeBox = (r) => Object.assign(box.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
  const place = () => {
    const b = strokesBounds(pick());
    if (!b) return close();
    const r = padRect(b);
    placeBox(r);
    Object.assign(menu.style, { left: r.x * 100 + '%', top: `calc(${r.y * 100}% - 46px * var(--iz, 1))`, marginLeft: '' });
    if (dots) placeDots(r);
    if (!dragging) fitMenu(r);
    return r;
  };
  // 메뉴가 보기 칸 위·도구 칸에 가리거나 오른쪽 끝을 넘으면: 상자 아래로 뒤집고 좌우는 보기 칸 안으로
  function fitMenu(r) {
    if (auto || !menu.isConnected) return;
    const cr = container.getBoundingClientRect();
    if (!cr.width) return;
    const sc = container.offsetWidth ? cr.width / container.offsetWidth : 1;
    const v = container.closest && container.closest('#viewer');
    const vr = v ? v.getBoundingClientRect() : null;
    const vb = { left: Math.max(0, vr ? vr.left : 0), top: Math.max(0, vr ? vr.top : 0), right: Math.min(innerWidth, vr ? vr.right : innerWidth), bottom: Math.min(innerHeight, vr ? vr.bottom : innerHeight) };
    const pill = document.getElementById('toolpill');
    const pr = pill && pill.offsetParent && getComputedStyle(pill).visibility !== 'hidden' ? pill.getBoundingClientRect() : null;
    const hits = (a) => !!pr && pr.width > 0 && a.left < pr.right && a.right > pr.left && a.top < pr.bottom && a.bottom > pr.top;
    // 좌우를 먼저 보기 칸 안으로 맞춘 뒤(옮긴 자리에서 도구 칸과 겹치는지 봐야 함) 위아래를 정함
    const fitX = () => {
      menu.style.marginLeft = '';
      const mr = menu.getBoundingClientRect();
      let shift = 0;
      if (mr.right > vb.right - 6) shift = vb.right - 6 - mr.right;
      if (mr.left + shift < vb.left + 6) shift = vb.left + 6 - mr.left;
      if (shift) menu.style.marginLeft = shift / sc + 'px';
      return menu.getBoundingClientRect();
    };
    const mr = fitX();
    if (mr.top < vb.top + 4 || hits(mr)) {
      // 아래로 (도형 파란 점 ↻·✋ 이 상자 바로 아래에 있으면 그 밑)
      menu.style.top = `calc(${(r.y + r.h) * 100}% + ${dots ? 50 : 10}px * var(--iz, 1))`;
      fitX();
    }
  }
  // 파란 점 자리 (도형 직후 auto 엔 꼭짓점만 — ↻·✋ 는 올가미로 다시 골랐을 때)
  function placeDots(r) {
    const asp = opt.aspect || 1;
    const g = shapeGeom(pick()[0], asp);
    if (!g) return;
    const hs = geomHandles(g);
    const rot = !auto && g.type !== 'line' && !(g.type === 'ellipse' && g.circle);
    const mv = !auto;
    const want = hs.length + (rot ? 1 : 0) + (mv ? 1 : 0); // + 손(옮기기) 점
    const list = () => [...dots.querySelectorAll('span')];
    while (list().length > want) list().at(-1).remove();
    while (list().length < want) dots.insertBefore(document.createElement('span'), dots.querySelector('.sang'));
    const ds = list();
    hs.forEach(([x, y], k) => {
      const d = ds[k];
      d.className = 'sdot';
      d.dataset.k = k;
      d.title = auto ? '0.3초 꾹 누른 채 끌면 크기 (그냥 그으면 필기)' : g.type === 'line' ? '끌어서 끝 옮기기' : g.type === 'ellipse' ? '끌어서 크기' : g.rect ? '끌어서 크기 (반대쪽 모서리 고정)' : '끌어서 꼭짓점 옮기기';
      Object.assign(d.style, { left: x * 100 + '%', top: (y / asp) * 100 + '%' });
    });
    // 아래쪽 (위엔 메뉴): ↻ 돌리기 · ✋ 옮기기 나란히
    const cxp = (r.x + r.w / 2) * 100, below = `calc(${(r.y + r.h) * 100}% + 30px)`;
    if (rot) {
      const d = ds[hs.length];
      d.className = 'sdot rot';
      d.dataset.k = 'rot';
      d.title = '끌어서 돌리기 (15°마다 딱 맞춤)';
      Object.assign(d.style, { left: `calc(${cxp}% - 16px)`, top: below });
    }
    if (mv) {
      const m = ds[want - 1];
      m.className = 'sdot move';
      m.dataset.k = 'move';
      m.title = '끌어서 옮기기';
      Object.assign(m.style, { left: rot ? `calc(${cxp}% + 16px)` : `${cxp}%`, top: below });
    }
  }
  let rect = place();

  // 메뉴
  const btn = (label, title, fn, cls) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    b.className = cls === 'sel-fav' ? cls : 'btn sm' + (cls ? ' ' + cls : '');
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    menu.appendChild(b);
    return b;
  };
  const colors = document.createElement('div');
  colors.className = 'sel-colors pop pp';
  colors.hidden = true;
  for (const c of PALETTE) {
    const d = document.createElement('button');
    d.className = 'sw';
    d.style.background = c;
    d.addEventListener('pointerdown', (e) => e.stopPropagation());
    d.onclick = (e) => { e.stopPropagation(); recolor(c); };
    colors.appendChild(d);
  }
  const onlyImg = idx.every((i) => opt.get()[i] && opt.get()[i].tool === 'img');
  if (!onlyImg) {
    // 맨 앞: 즐겨찾는 펜 색 (톡 하나로 바꾸기) · 나머지 색은 '색'
    const favN = Math.max(3, Math.min(8, +INK.favN || 3));
    for (const c of (INK.penFav || []).slice(0, Math.min(favN, 5))) {
      const b = btn('', '이 색으로 바꾸기', () => recolor(c), 'sel-fav');
      b.style.setProperty('--c', c);
    }
    btn('색', '고른 획 색 바꾸기', () => { colors.hidden = !colors.hidden; });
    // 굵기: 지금보다 가늘게 · 굵게 (고른 획 저마다 같은 비율로)
    btn('가늘게', '고른 획을 조금 가늘게', () => rewidth(0.7), 'sel-w');
    btn('굵게', '고른 획을 조금 굵게', () => rewidth(1.4), 'sel-w');
  }
  // 테이프 합치기·나누기 (12/01): 자동 이름표 가리기가 한 이름표를 둘로 가르거나 둘을 하나로 묶었을 때 고치는 길
  { const P = pick(), asp = opt.aspect || 1;
    if (canMerge(P, asp)) btn('합치기', '고른 테이프를 하나로 합치기 — 이 문서의 다음 이름표 가리기부터 이만큼 떨어진 줄은 한 이름표로 봐요', () => tapeFix('join'));
    else if (P.length === 1 && canSplit(P[0], asp)) btn('나누기', '합쳐진 테이프를 줄마다 나누기 — 이 문서의 다음 이름표 가리기부터 이만큼 떨어진 줄은 따로 봐요', () => tapeFix('split')); }
  // 링크 버튼 하나를 골랐을 때 (linkbtn.mjs)
  if (idx.length === 1 && opt.get()[idx[0]] && opt.get()[idx[0]].link && SEL_HOOKS.link && opt.page != null) {
    const k = idx[0], go = (kind) => { const pg = opt.page; close(); SEL_HOOKS.link(kind, pg, k); };
    btn('링크 열기', '이 버튼이 가리키는 곳으로 가기', () => go('open'));
    btn('이름 바꾸기', '버튼에 적힌 이름 바꾸기', () => go('rename'));
    btn('목적지 바꾸기', '다른 파일·다른 쪽으로 다시 연결하기', () => go('dest'));
  }
  btn('복제', '복제 (옆에 하나 더)', () => duplicate());
  btn('복사', '복사 (⌘C) — 다른 쪽에서 ⌘V', () => copy());
  btn('잘라내기', '잘라내기 (⌘X) — 다른 쪽에서 ⌘V', () => { copy(); remove(); });
  btn('삭제', '삭제 (Delete)', () => remove());
  if (SEL_HOOKS.sticker) btn('스티커로', '고른 것을 내 스티커로 저장 (스티커 판에서 다시 붙이기)', () => { SEL_HOOKS.sticker(structuredClone(pick()), opt.aspect || 1); });
  menu.appendChild(colors);
  fitMenu(rect);

  const update = (fn) => {
    settle();
    opt.before();
    const all = opt.get().slice();
    const moved = fn(idx.map((i) => all[i]));
    idx.forEach((i, k) => { all[i] = moved[k]; });
    opt.set(all);
    opt.after();
    rect = place();
  };
  function recolor(c) { update((list) => list.map((s) => (s.tool === 'img' ? s : { ...s, color: c }))); colors.hidden = true; }
  function rewidth(k) { update((list) => list.map((s) => (s.tool === 'img' || !s.w ? s : { ...s, w: Math.max(0.0003, Math.min(0.06, s.w * k)) }))); }
  function copy() { settle(); clipboard = { strokes: structuredClone(pick()) }; clipAt = Date.now(); }
  function duplicate() {
    settle();
    opt.before();
    const all = opt.get().slice();
    const add = relink(transformStrokes(structuredClone(pick()), { dx: 0.02, dy: 0.02 }));
    const start = all.length;
    all.push(...add);
    opt.set(all);
    opt.after();
    close();
    show(opt, add.map((_, k) => start + k));
  }
  function tapeFix(kind) {
    settle(); dropLinger();
    const asp = opt.aspect || 1, P = pick();
    const r = kind === 'join' ? mergeTapes(P, asp) : splitTape(P[0], asp);
    if (!r) return;
    opt.before();
    const set = new Set(idx);
    const all = opt.get().slice(), at = Math.min(...idx);
    const rest = all.filter((_, i) => !set.has(i));
    const add = kind === 'join' ? [r.tape] : r.tapes;
    rest.splice(Math.min(at, rest.length), 0, ...add);
    opt.set(rest);
    opt.after();
    close();
    try { if (SEL_HOOKS.tapeFix) SEL_HOOKS.tapeFix(kind, r.gap); } catch {}
  }
  function remove() {
    settle(); dropLinger();
    opt.before();
    const set = new Set(idx);
    opt.set(opt.get().filter((_, i) => !set.has(i)));
    opt.after();
    close();
  }
  let autoTimer = 0;
  function close() {
    settle();
    // 놓은 뒤 남겨 둔 끌기 그림은 여기서 치우지 않음 (11/25 검토: 다른 쪽 위에 놓으면 놓자마자 close() 가 불려 그림이 바로 사라지고,
    // 그 쪽 판서가 네이티브에 올라오기 전 한 장면 비었음 · 놓자마자 바깥 톡도 같음) — 판서가 올라오면(또는 0.6초) 저절로 치워짐
    closed = true;
    clearTimeout(autoTimer);
    box.remove();
    menu.remove();
    if (dots) dots.remove();
    document.removeEventListener('pointerdown', outside, true);
    if (active === api) active = null;
  }
  // 도형 직후 점: 2.5초 지나면 저절로 사라짐 (끄는 중이면 끝난 뒤)
  const armAuto = () => { clearTimeout(autoTimer); if (auto) autoTimer = setTimeout(function tick() { if (dragging) { autoTimer = setTimeout(tick, 400); return; } try { window.__say && window.__say('[sdot] 도형 직후 점: 시간 지나 닫힘'); } catch {} close(); }, AUTO_MS); };
  armAuto();

  /**
   * 끄는 동안 보일 그림 한 장: orig 획을 캔버스에 한 번 그리고, 원래 획은 opt.hide 로 숨김.
   * to(moved, rot) — 처음 묶음 상자(ob)가 moved 의 상자로 가도록 CSS 행렬만 바꿈 (돌리기면 가운데 기준 회전)
   */
  function makeGhost(orig, ob) {
    if (!ob) return null;
    const cr = container.getBoundingClientRect();
    const cw = container.offsetWidth, ch = container.offsetHeight;
    if (!cr.width || !cw || !ch) return null;
    const pad = 0.01;
    const g = { x: ob.x - pad, y: ob.y - pad, w: ob.w + pad * 2, h: ob.h + pad * 2 };
    const dpr = window.devicePixelRatio || 1;
    let W = Math.ceil(g.w * cr.width * dpr), H = Math.ceil(g.h * cr.height * dpr);
    const cap = 4096 / Math.max(W, H, 1);
    if (cap < 1) { W = Math.ceil(W * cap); H = Math.ceil(H * cap); }
    if (W < 2 || H < 2) return null;
    const cv = document.createElement('canvas');
    cv.className = 'sel-ghost';
    cv.width = W; cv.height = H;
    Object.assign(cv.style, { position: 'absolute', left: g.x * 100 + '%', top: g.y * 100 + '%', width: g.w * 100 + '%', height: g.h * 100 + '%', pointerEvents: 'none', transformOrigin: '0 0', zIndex: '1', transform: 'matrix(1,0,0,1,0,0)', willChange: 'transform' }); // 처음부터 GPU 층으로 (아이패드 웹킷은 변환 없는 캔버스를 늦게 그려 잠깐 안 보였음)
    try {
      const ctx = cv.getContext('2d');
      drawStrokes(ctx, orig, (x, y) => [((x - g.x) / g.w) * W, ((y - g.y) / g.h) * H], Math.hypot(W / g.w, H / g.h));
    } catch (err) { return null; }
    container.insertBefore(cv, box);
    const C = [g.x * cw, g.y * ch]; // 캔버스 왼쪽 위 (컨테이너 CSS px)
    return {
      to(moved, rot) {
        if (rot) {
          const c = Math.cos(rot.th), s = Math.sin(rot.th);
          const P = [rot.cx * cw, rot.cy * ch];
          const tx = P[0] - C[0] + (c * (C[0] - P[0]) - s * (C[1] - P[1]));
          const ty = P[1] - C[1] + (s * (C[0] - P[0]) + c * (C[1] - P[1]));
          cv.style.transform = `matrix(${c},${s},${-s},${c},${tx},${ty})`;
          return;
        }
        const mb = strokesBounds(moved);
        if (!mb) return;
        const kx = ob.w > 1e-6 ? mb.w / ob.w : 1, ky = ob.h > 1e-6 ? mb.h / ob.h : 1;
        // 상자 왼쪽 위 O → O': P' = O' + k(P - O). 캔버스 기준으로 옮김
        const O = [ob.x * cw, ob.y * ch], O2 = [mb.x * cw, mb.y * ch];
        const tx = O2[0] + kx * (C[0] - O[0]) - C[0], ty = O2[1] + ky * (C[1] - O[1]) - C[1];
        cv.style.transform = `matrix(${kx},0,0,${ky},${tx},${ty})`;
      },
      remove() { cv.remove(); },
    };
  }

  // 끌어서 옮기기 / 모서리로 크기 / 아래 동그라미로 돌리기
  box.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    const hEl = e.target.closest('.sel-h');
    const hc = hEl ? hEl.dataset.c || 'se' : null;
    const resize = !!hc;
    const rotate = e.target.classList.contains('sel-rot');
    const cr = container.getBoundingClientRect();
    const asp = cr.width ? cr.height / cr.width : opt.aspect || 1;
    const start = [(e.clientX - cr.left) / cr.width, (e.clientY - cr.top) / cr.height];
    const orig = structuredClone(pick());
    const ob = strokesBounds(orig);
    const r0 = { ...rect };
    let rotateTh = 0;
    let first = true;
    let over = -1, free = null;
    const id = e.pointerId;
    box.setPointerCapture(id);
    dragging = true;
    // 11/25: 끄는 동안 매번 쪽 판서 전체를 다시 그리던 것(아이패드는 쪽의 모든 획을 네이티브로 다시 보내 쪽 전체를 다시 그림 → 뚝뚝 끊김) 대신
    // 고른 획을 캔버스 한 장(ghost)에 한 번 그려 두고, 원래 획은 숨긴 채 그 캔버스만 GPU 변환으로 옮김 → 놓을 때 한 번만 저장·다시 그림
    // 11/25 깜빡임: ghost 는 처음 움직일 때 만들고, 화면에 두 번 그려진 뒤에야(rAF 2번) 원래 획을 숨김 → 숨긴 획과 ghost 사이에 빈 틈이 없게. 톡만 하면 아무것도 안 바뀜
    dropLinger();
    const canGhost = !orig.some((s) => s.tool === 'img');
    let ghost = null, hidden = false, ended = false;
    // opt.hide 가 없는 곳(수업 모드 판·여백·패드 등): 끄는 동안만 고른 획을 data 에서 빼 두고(한 번 다시 그림) 놓을 때 되돌려 넣음
    let held = null;
    const hideOut = () => { if (opt.hide || held) return; held = opt.get(); const hs = new Set(idx); opt.set(held.filter((_, k) => !hs.has(k))); opt.after(true); };
    const hideBack = () => { if (held) { opt.set(held); held = null; } };
    let lastMoved = null, raf = 0, pend = null;
    const move = (ev) => {
      // (12/07 밤 점검 ②: 사진이 낀 것을 끌 때는 ghost 를 못 써 손이 움직일 때마다(1초 150번) 쪽 판서를 통째로 다시 보냈음 → 사진이 있어도 화면 한 장면에 한 번만)
      pend = ev; if (!raf) raf = requestAnimationFrame(() => { raf = 0; const q = pend; pend = null; if (q) step(q); });
    };
    const step = (ev) => {
      let p = [(ev.clientX - cr.left) / cr.width, (ev.clientY - cr.top) / cr.height];
      // Shift: 옮길 때 가로나 세로로만
      if (ev.shiftKey && !resize && !rotate) p = Math.abs((p[0] - start[0]) * cr.width) >= Math.abs((p[1] - start[1]) * cr.height) ? [p[0], start[1]] : [start[0], p[1]];
      if (first) {
        opt.before(); first = false;
        if (canGhost && box.isConnected && (ghost = makeGhost(orig, ob))) requestAnimationFrame(() => requestAnimationFrame(() => { if (ended) return; hidden = true; if (opt.hide) opt.hide(new Set(idx)); else hideOut(); }));
      }
      let moved;
      over = -1;
      if (rotate) {
        // 고른 것의 가운데 기준, 처음 누른 방향에서 돌린 만큼. 15°의 배수 가까이(4° 안)면 딱 맞춤
        const cx = r0.x + r0.w / 2, cy = r0.y + r0.h / 2;
        const a0 = Math.atan2((start[1] - cy) * asp, start[0] - cx);
        let th = Math.atan2((p[1] - cy) * asp, p[0] - cx) - a0;
        const deg = ((th * 180) / Math.PI + 540) % 360 - 180;
        const snap = Math.round(deg / 15) * 15;
        th = (Math.abs(deg - snap) < 4 ? snap : deg) * (Math.PI / 180);
        box.dataset.angle = `${Math.round((th * 180) / Math.PI)}°`;
        rotateTh = th;
        moved = rotateStrokes(orig, th, cx, cy, asp);
      } else if (resize) {
        // 반대쪽 모서리(변)를 고정하고 멀어진 만큼 — 모서리는 비율 그대로, 변 가운데는 가로·세로만
        const ox = hc.includes('w') ? r0.x + r0.w : hc.includes('e') ? r0.x : r0.x + r0.w / 2;
        const oy = hc.includes('n') ? r0.y + r0.h : hc.includes('s') ? r0.y : r0.y + r0.h / 2;
        if (hc.length === 2) {
          const d0 = Math.hypot(start[0] - ox, (start[1] - oy) * asp), d = Math.hypot(p[0] - ox, (p[1] - oy) * asp);
          const k = Math.max(0.1, Math.min(10, d / Math.max(1e-4, d0)));
          moved = transformStrokes(orig, { k, ox, oy });
        } else if (hc === 'e' || hc === 'w') {
          const k = Math.max(0.1, Math.min(10, (p[0] - ox) / ((start[0] - ox) || 1e-4)));
          moved = stretch(orig, k, 1, ox, oy);
        } else {
          const k = Math.max(0.1, Math.min(10, (p[1] - oy) / ((start[1] - oy) || 1e-4)));
          moved = stretch(orig, 1, k, ox, oy);
        }
      } else {
        const dx = p[0] - start[0], dy = p[1] - start[1];
        free = { dx, dy };
        // 쪽 밖으로 다 나가 사라지지 않게: 가로·세로 모두 쪽 안에 조금은 남김
        const m = 0.03;
        const cdx = ob ? Math.max(m - ob.x - ob.w, Math.min(1 - m - ob.x, dx)) : dx;
        const cdy = ob ? Math.max(m - ob.y - ob.h, Math.min(1 - m - ob.y, dy)) : dy;
        moved = transformStrokes(orig, { dx: cdx, dy: cdy });
        // 다른 쪽 위로 끌고 가면: 상자는 손을 따라가고, 놓으면 그 쪽으로 옮김
        if (opt.xpage) over = opt.xpage.at(ev.clientX, ev.clientY);
      }
      if (ghost) {
        lastMoved = moved;
        ghost.to(moved, rotate ? { th: rotateTh, cx: r0.x + r0.w / 2, cy: r0.y + r0.h / 2 } : null);
        const mb = strokesBounds(moved);
        if (mb) { rect = padRect(mb); placeBox(rect); Object.assign(menu.style, { left: rect.x * 100 + '%', top: `calc(${rect.y * 100}% - 46px * var(--iz, 1))` }); }
      } else {
        const all = opt.get().slice();
        idx.forEach((i, k) => { all[i] = moved[k]; });
        opt.set(all);
        opt.after(true);
        rect = place();
      }
      if (over >= 0 && free && ob) placeBox(padRect({ x: ob.x + free.dx, y: ob.y + free.dy, w: ob.w, h: ob.h }));
      box.classList.toggle('xpage', over >= 0);
      if (opt.xpage && opt.xpage.lift) opt.xpage.lift(over >= 0);
    };
    const up = (ev) => {
      abortDrag = null;
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up);
      box.removeEventListener('pointercancel', up);
      if (raf) { cancelAnimationFrame(raf); raf = 0; if (pend) { const q = pend; pend = null; step(q); } }
      ended = true;
      delete box.dataset.angle;
      dragging = false;
      box.classList.remove('xpage');
      if (opt.xpage && opt.xpage.lift) opt.xpage.lift(false);
      if (ghost) {
        hideBack();
        // 놓을 때 한 번만: 옮긴 획을 데이터에 넣고 숨김을 풀어 다시 그림
        if (lastMoved && !(over >= 0 && free && ev.type === 'pointerup')) {
          const all = opt.get().slice();
          idx.forEach((i, k) => { all[i] = lastMoved[k]; });
          opt.set(all);
        }
        // 숨김을 풀고 다시 그리는 건 아래 opt.after() 가 함께 함 (끈 적이 있을 때) — 두 번 보내지 않게
        if (opt.hide && hidden) opt.hide(null, !first);
        // 아이패드: 네이티브가 타일을 다시 그리는 동안(0.1~0.3초) 그 자리가 잠깐 비어 깜빡임 → 그림이 다 올라올 때까지 ghost 를 남겨 둠 (11/25)
        lingerGhost(ghost);
      }
      if (!first && over >= 0 && free && ev.type === 'pointerup' && opt.xpage.drop(ev.clientX, ev.clientY, transformStrokes(orig, free), idx.slice())) { close(); return; }
      if (!first) opt.after();
      rect = place();
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
    // 끄는 중 닫힘 등: 옮기던 것은 버리고(처음 자리 그대로) 숨긴 획을 되돌림
    abortDrag = () => {
      abortDrag = null; ended = true;
      if (raf) { cancelAnimationFrame(raf); raf = 0; } pend = null;
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up);
      const hadHeld = !!held;
      hideBack();
      if (hadHeld) opt.after(true); // 숨긴 걸 되돌렸으면 다시 그림 (수업 모드 판·여백 — 안 그리면 그대로 안 보였음)
      if (opt.hide && hidden) opt.hide(null);
      // 끄는 중 닫힘(손가락 스크롤·도구 바꿈 등): 숨긴 획이 네이티브에 다시 올라올 때까지 끌기 그림을 처음 자리로 돌려 남겨 둠 — 바로 치우면 그 사이 빈칸 (11/25 검토)
      if (ghost) { if (hidden) { ghost.to(orig, null); lingerGhost(ghost); } else ghost.remove(); }
      dragging = false;
      delete box.dataset.angle;
      box.classList.remove('xpage');
      if (opt.xpage && opt.xpage.lift) opt.xpage.lift(false);
    };
  });
  // 파란 점 끌기: 꼭짓점·끝점·축 → 크기(모양), ↻ → 돌리기
  // 포인터는 문서에서 따라감 (아이패드 펜슬은 점이 아니라 그 아래 쪽으로 이벤트가 옴 — 꾹 눌러 잡은 경우)
  function grabDot(d, e) {
    const cr = container.getBoundingClientRect();
    const asp = opt.aspect || (cr.width ? cr.height / cr.width : 1);
    const toIso = (ev) => [(ev.clientX - cr.left) / cr.width, ((ev.clientY - cr.top) / cr.height) * asp];
    const orig = pick()[0];
    const g0 = shapeGeom(orig, asp);
    if (!g0) return;
    const P0 = toIso(e);
    const c = geomCenter(g0);
    const isRot = d.dataset.k === 'rot';
    const isMove = d.dataset.k === 'move';
    const k = +d.dataset.k;
    const id = e.pointerId;
    let started = false;
    try { d.setPointerCapture(id); } catch {}
    d.classList.add('drag');
    dragging = true;
    // 움직임은 화면 한 번 그릴 때 한 번만 (펜슬은 1초에 240번 옴 — 그때마다 쪽 판서 전체를 다시 보내면 끊김, 11/25)
    let raf = 0, pend = null;
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      ev.stopPropagation();
      pend = ev;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; const q = pend; pend = null; if (q) step(q); });
    };
    const step = (ev) => {
      if (closed) return; // 끄는 중에 지우기·되돌리기로 닫힘 → 지운 도형을 되살리지 않음
      let P = toIso(ev);
      // Shift: 누른 곳에서 가로나 세로로만 (더 많이 움직인 쪽)
      if (ev.shiftKey && !isRot) {
        const dx = P[0] - P0[0], dy = P[1] - P0[1];
        P = Math.abs(dx) >= Math.abs(dy) ? [P[0], P0[1]] : [P0[0], P[1]];
      }
      let g;
      if (isMove) {
        if (!started) { opt.before(); started = true; }
        const all = opt.get().slice();
        all[idx[0]] = transformStrokes([orig], { dx: P[0] - P0[0], dy: (P[1] - P0[1]) / asp })[0];
        opt.set(all);
        opt.after(true);
        rect = place();
        return;
      }
      if (isRot) {
        let th = Math.atan2(P[1] - c[1], P[0] - c[0]) - Math.atan2(P0[1] - c[1], P0[0] - c[0]);
        const deg = ((th * 180) / Math.PI + 540) % 360 - 180;
        const snap = Math.round(deg / 15) * 15;
        th = (Math.abs(deg - snap) < 4 ? snap : deg) * (Math.PI / 180);
        let lab = dots.querySelector('.sang');
        if (!lab) { lab = document.createElement('b'); lab.className = 'sang'; dots.appendChild(lab); }
        lab.textContent = `${Math.round((th * 180) / Math.PI)}°`;
        Object.assign(lab.style, { left: c[0] * 100 + '%', top: (c[1] / asp) * 100 + '%' });
        g = geomRotate(g0, th, c);
      } else g = geomDrag(g0, k, P);
      if (!started) { opt.before(); started = true; }
      const all = opt.get().slice();
      all[idx[0]] = { ...orig, pts: geomPts(g, asp) };
      opt.set(all);
      opt.after(true);
      rect = place();
    };
    const up = (ev) => {
      if (ev.pointerId !== id) return;
      if (raf) { cancelAnimationFrame(raf); raf = 0; if (pend) { const q = pend; pend = null; step(q); } }
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      d.classList.remove('drag');
      dragging = false;
      const lab = dots.querySelector('.sang');
      if (lab) lab.remove();
      if (closed) return;
      if (started) opt.after();
      rect = place();
      armAuto();
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
  }
  // auto 점은 화면 위에서 눌리지 않음(CSS pointer-events:none) → 자리로 찾음
  function dotAt(cx, cy) {
    if (!dots) return null;
    for (const d of dots.querySelectorAll('.sdot')) {
      const r = d.getBoundingClientRect();
      if (!r.width) continue;
      if (Math.hypot(cx - (r.left + r.width / 2), cy - (r.top + r.height / 2)) <= r.width / 2 + DOT_SLOP) return d;
    }
    return null;
  }
  if (dots) dots.addEventListener('pointerdown', (e) => {
    const d = e.target.closest('.sdot');
    try { window.__say && window.__say(`[sdot] 파란 점 누름 (${e.pointerType}${d ? '' : ' · 점 밖'}${auto ? ' · 도형 직후' : ''})`); } catch {}
    if (!d) return;
    e.stopPropagation();
    e.preventDefault();
    grabDot(d, e);
  });
  // 바깥을 누르면 선택 해제
  //  - 도형 직후 점(auto): 손가락이 점 위면 바로 잡음, 펜·마우스가 점 위면 그대로 두고 필기 쪽(captureStroke)이 꾹/긋기를 가름
  //  - 고른 상자: 펜슬·손가락으로 바깥 톡해 닫으면 그 포인터는 닫기만 (점이 찍히지 않게)
  const outside = (e) => {
    if (box.contains(e.target) || menu.contains(e.target) || (dots && dots.contains(e.target))) return;
    if (auto) {
      const d = dotAt(e.clientX, e.clientY);
      if (d && e.pointerType === 'touch') { e.stopPropagation(); e.preventDefault(); grabDot(d, e); return; }
      if (d) return;
      close();
      return;
    }
    swallowPointer(e);
    close();
  };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);

  const api = { close, copy, remove, auto, dotAt, grabDot };
  active = api;
  return true;
}

// ⌘X 잘라내기 (고른 것이 있을 때만, 글 칸에서는 아님)
if (typeof document !== 'undefined') document.addEventListener('keydown', (e) => {
  if (!active || active.auto || !(e.metaKey || e.ctrlKey) || e.altKey || (e.key !== 'x' && e.key !== 'X')) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (window.getSelection && String(window.getSelection())) return;
  e.preventDefault();
  cutSelection();
});
