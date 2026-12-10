// 링크 버튼 (12/02 사용자 요청): 누르면 내가 정한 파일·정한 쪽으로 가는 단추를 쪽 위에 붙임
//   만들기: [링크] 단추 → 버튼 놓을 자리를 톡 → 평소처럼 넘기거나 다른 파일을 열어 '갈 곳'으로 간 뒤 아래 띠의 [여기로 연결]
//           (주소·쪽 번호를 적을 필요가 없음 — 가서 누르면 끝)
//   쓰기:   손가락·마우스로 톡 → 그 파일·그 쪽으로. 왼쪽 아래 [← 돌아가기] 로 누르기 전 자리로
//   고치기: 꾹 누르거나 올가미로 고르면 메뉴에 [이름 바꾸기]·[목적지 바꾸기]·[링크 열기] (옮기기·크기·지우기는 스티커와 같음)
// 저장: 스티커와 같은 획 { tool:'img', src(버튼 그림), pts, link:{ rel|path, name, page(0부터), label, same } }
//   → 그리기·내보내기·되돌리기·동기화·백업은 스티커 길을 그대로 탐 (기기 엔진·PDF 내보내기에도 버튼이 보임)
//   다른 파일은 보관함 기준 경로(rel)로 기억(앱을 다시 깔아도 맞음). 파일을 옮겼거나 이름을 바꿨으면 같은 이름의 문서를 보관함에서 찾아 봄
import { S, on, toast, pushUndo, annChanged } from './core.mjs';
import { scrollToPage, pagePointAt, selectOnPage } from './viewer.mjs';
import { srcId } from './lib/inkops.mjs';
import { SEL_HOOKS } from './ink/selection.mjs';
import { el } from './lib/dom.mjs';

const C = () => window.__iosCore;
const stem = (p) => String(p || '').split('/').pop().replace(/\.pdf$/i, '');
const relOf = (abs) => { const c = C(); try { return c && c.rel ? c.rel(abs) : abs; } catch { return abs; } };
const here = () => ({ path: S.path || '', name: S.name || stem(S.path), page: S.current || 0 });

// ---------- 버튼 그림 ----------
const BTN_H = 30; // 쪽 위 높이(pt)
const COLOR = '#2456d6';
/** 이름 → { src, w, h (pt) } */
export function buttonPic(label) {
  const k = 3, h = BTN_H, pad = 11, ic = 15, gap = 6, font = `600 ${13 * k}px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`;
  const c = document.createElement('canvas');
  let x = c.getContext('2d');
  x.font = font;
  const text = String(label || '링크').slice(0, 40);
  const tw = Math.ceil(x.measureText(text).width / k);
  const w = pad + ic + gap + tw + pad;
  c.width = w * k; c.height = h * k;
  x = c.getContext('2d');
  x.scale(k, k);
  const r = h / 2;
  x.beginPath(); x.moveTo(r, 0.5); x.arcTo(w - 0.5, 0.5, w - 0.5, h - 0.5, r); x.arcTo(w - 0.5, h - 0.5, 0.5, h - 0.5, r); x.arcTo(0.5, h - 0.5, 0.5, 0.5, r); x.arcTo(0.5, 0.5, w - 0.5, 0.5, r); x.closePath();
  x.fillStyle = COLOR; x.fill();
  // 화살표(↗)
  x.strokeStyle = '#fff'; x.lineWidth = 1.8; x.lineCap = 'round'; x.lineJoin = 'round';
  const ax = pad + 2, ay = h / 2 + 4.5, s = 9;
  x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax + s, ay - s); x.moveTo(ax + s - 6.5, ay - s); x.lineTo(ax + s, ay - s); x.lineTo(ax + s, ay - s + 6.5); x.stroke();
  x.fillStyle = '#fff'; x.textBaseline = 'middle';
  x.font = `600 13px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`;
  x.fillText(text, pad + ic + gap, h / 2 + 0.5);
  return { src: c.toDataURL('image/png'), w, h };
}
const defLabel = (lk) => (lk.same ? `${lk.page + 1}쪽` : `${stem(lk.name)} · ${lk.page + 1}쪽`);
/** 쪽 i 의 (nx,ny) 를 왼쪽 가운데로 버튼 획 만들기 (wn0: 지금 높이를 지킬 때) */
function buttonStroke(i, nx, ny, link, hn0) {
  const pg = S.sizes[i] || { w: 600, h: 800 };
  const pic = buttonPic(link.label || defLabel(link));
  const hn = hn0 || Math.min(0.2, pic.h / pg.h), wn = (hn * pg.h) * (pic.w / pic.h) / pg.w;
  const x = Math.max(0, Math.min(1 - wn, nx)), y = Math.max(0, Math.min(1 - hn, ny - hn / 2));
  return { tool: 'img', src: pic.src, iid: srcId(pic.src), w: 0, pts: [[x, y], [x + wn, y], [x + wn, y + hn], [x, y + hn]], at: Date.now(), name: '링크', link };
}

// ---------- 문서 열어 그 쪽으로 ----------
let want = null; // 열리면 갈 쪽 + 할 일
on('docloaded', () => {
  const w = want; want = null;
  if (!w || Date.now() > w.until) return;
  setTimeout(() => { if (w.page != null) scrollToPage(Math.max(0, Math.min(S.sizes.length - 1, w.page)), false); if (w.then) setTimeout(w.then, 60); }, 300);
});
async function resolvePath(lk) {
  const c = C();
  if (!c) return lk.path || lk.rel || '';
  const abs = lk.rel != null ? c.abs(lk.rel) : lk.path;
  try { if (abs && (await c.P.stat({ path: abs })).exists) return abs; } catch { /* 없음 */ }
  // 옮겼거나 이름을 바꾼 문서: 보관함에서 같은 이름을 찾아 봄
  const L = window.__iosLib, tree = L && L.tree && L.tree();
  if (tree && tree.all) {
    const nm = String(lk.name || '').toLowerCase();
    for (const d of [tree.root, ...Object.values(tree.all)]) for (const f of (d && d.files) || []) if (String(f.name || '').toLowerCase() === nm) return f.path || c.abs(f.rel);
  }
  return '';
}
/** 그 문서·그 쪽으로. then: 도착한 뒤 할 일 */
async function goTo(lk, then) {
  if (lk.same || !(lk.rel != null || lk.path) || (S.path && (lk.path === S.path || (lk.rel != null && relOf(S.path) === lk.rel)))) {
    scrollToPage(Math.max(0, Math.min(S.sizes.length - 1, lk.page || 0)), true);
    if (then) setTimeout(then, 350);
    return true;
  }
  const p = await resolvePath(lk);
  if (!p) { toast(`「${stem(lk.name)}」 문서를 찾지 못했어요 — 옮겼거나 지웠다면 버튼을 꾹 눌러 [목적지 바꾸기]`, true, 4500); return false; }
  want = { page: lk.page || 0, until: Date.now() + 20000, then };
  const c = C(), native = window.native, app = window.__app;
  try {
    if (c && c.openPath) await c.openPath(p);
    else if (app && app.openPath) await app.openPath(p);
    else if (native && native.openPaths) await native.openPaths([p]);
    else { want = null; toast('이 기기에서는 다른 문서를 열 수 없어요', true, 3000); return false; }
  } catch (e) { want = null; toast('문서를 열지 못했어요: ' + (e && e.message || e), true, 4000); return false; }
  return true;
}

// ---------- 누르기: 이동 + 돌아가기 ----------
let backChip = null, backT = 0;
function showBack(from) {
  hideBack();
  backChip = el('button', 'lnk-back'); backChip.type = 'button'; backChip.dataset.act = 'lnk-back';
  backChip.innerHTML = '<svg aria-hidden="true"><use href="#i-prev"/></svg>';
  backChip.append(el('span', '', '돌아가기'), el('small', '', from.path && from.path !== S.path ? `${stem(from.name)} · ${from.page + 1}쪽` : `${from.page + 1}쪽`));
  backChip.onclick = () => { hideBack(); goTo(from.path ? { path: from.path, rel: C() ? relOf(from.path) : undefined, name: from.name, page: from.page } : { same: true, page: from.page }); };
  document.body.appendChild(backChip);
  backT = setTimeout(hideBack, 60000);
}
function hideBack() { clearTimeout(backT); if (backChip) { backChip.remove(); backChip = null; } }
/** 버튼을 눌렀을 때 (viewer 가 부름) */
export function follow(link) {
  if (!link || dest) return false;
  const from = here();
  goTo(link, () => showBack(from));
  return true;
}

// ---------- 만들기 ----------
let ov = null, dest = null; // dest: 목적지 고르는 중 { src:{path,name,i,nx,ny} | edit:{path,i,at}, bar }
export function startLink() {
  if (dest) { cancelDest(); return; }
  if (ov) { stopPlace(); return; }
  if (!S.pdf || !S.sizes.length) { toast('먼저 문서를 열어 주세요'); return; }
  ov = el('div', 'lnk-ov'); ov.dataset.act = 'lnk-ov';
  const hint = el('div', 'cap-hint');
  hint.append(el('span', '', '링크 버튼을 놓을 자리를 눌러 주세요'));
  const x = el('button', 'btn sm', '취소'); x.type = 'button'; x.onclick = (e) => { e.stopPropagation(); stopPlace(); };
  hint.appendChild(x);
  ov.appendChild(hint);
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopPlace(); } };
  document.addEventListener('keydown', onKey, true);
  ov._off = () => document.removeEventListener('keydown', onKey, true);
  ov.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.cap-hint')) return;
    e.preventDefault();
    const hit = pagePointAt(e.clientX, e.clientY);
    if (!hit) { toast('쪽 위를 눌러 주세요'); return; }
    stopPlace();
    beginDest({ src: { path: S.path || '', name: S.name || '', i: hit.i, nx: hit.nx, ny: hit.ny } });
  });
  document.body.appendChild(ov);
}
function stopPlace() { if (ov) { if (ov._off) ov._off(); ov.remove(); ov = null; } }

function beginDest(d) {
  dest = d;
  const bar = el('div', 'lnk-bar'); bar.dataset.act = 'lnk-bar';
  const txt = el('div', 'lnk-bar-t');
  const b1 = el('b', '', d.edit ? '새 목적지로 가서 [여기로 연결]' : '갈 곳으로 가서 [여기로 연결]');
  const now = el('small', '');
  txt.append(b1, now);
  const ok = el('button', 'btn lg filled pri', '여기로 연결'); ok.type = 'button'; ok.dataset.act = 'lnk-ok';
  const no = el('button', 'btn lg', '취소'); no.type = 'button'; no.dataset.act = 'lnk-no';
  bar.append(txt, no, ok);
  const paint = () => {
    if (!S.pdf || !S.sizes.length) { now.textContent = '문서를 열어 주세요 (보관함에서 다른 파일을 골라도 돼요)'; ok.disabled = true; return; }
    ok.disabled = false;
    now.textContent = `지금: ${stem(S.name || S.path) || '이 문서'} · ${S.current + 1}쪽  —  넘기거나 다른 파일을 열어도 돼요`;
  };
  d.paint = paint;
  ok.onclick = () => finishDest();
  no.onclick = () => cancelDest();
  document.body.appendChild(bar);
  d.bar = bar;
  paint();
}
on('current', () => { if (dest && dest.paint) dest.paint(); });
on('docloaded', () => { if (dest && dest.paint) setTimeout(() => dest && dest.paint(), 350); });
function endDest() { if (dest && dest.bar) dest.bar.remove(); dest = null; }
function cancelDest() {
  const d = dest; endDest();
  if (!d) return;
  const back = d.src || d.edit;
  if (back && back.path && S.path !== back.path) goTo({ path: back.path, rel: C() ? relOf(back.path) : undefined, name: back.name, page: back.i });
}
function linkTo(srcPath) {
  const h = here();
  const same = !h.path || h.path === srcPath;
  if (same) return { same: true, page: h.page };
  const lk = { name: h.name, page: h.page };
  if (C()) lk.rel = relOf(h.path); else lk.path = h.path;
  return lk;
}
function finishDest() {
  const d = dest;
  if (!d || !S.pdf) return;
  const o = d.src || d.edit;
  if (!o.path && S.path) { /* 저장 안 된 문서에서 만들고 다른 문서로 간 경우 */ toast('처음 문서가 아직 저장되지 않아 돌아갈 수 없어요 — 먼저 저장한 뒤 다시 해 주세요', true, 4500); endDest(); return; }
  const link = linkTo(o.path);
  endDest();
  const put = () => {
    const a = S.ann[o.i];
    if (!a) { toast('버튼을 놓을 쪽을 찾지 못했어요', true); return; }
    if (d.edit) {
      const k = a.strokes.findIndex((s) => s && s.link && s.at === d.edit.at);
      if (k < 0) { toast('고치려던 버튼을 찾지 못했어요', true); return; }
      const old = a.strokes[k];
      const keep = old.link.label && old.link.label !== defLabel(old.link) ? old.link.label : '';
      if (keep) link.label = keep;
      pushUndo(o.i);
      a.strokes[k] = { ...buttonStroke(o.i, old.pts[0][0], (old.pts[0][1] + old.pts[3][1]) / 2, link, old.pts[3][1] - old.pts[0][1]), at: old.at };
      annChanged(o.i);
      toast(`목적지를 바꿨어요 → ${defLabel(link)}`, false, 2500);
      return;
    }
    pushUndo(o.i);
    a.strokes.push(buttonStroke(o.i, o.nx, o.ny, link));
    annChanged(o.i);
    const idx = a.strokes.length - 1;
    setTimeout(() => selectOnPage(o.i, [idx]), 60);
    toast('링크 버튼을 만들었어요 — 끌어서 옮기고, 바깥을 누른 뒤 톡 하면 이동해요', false, 4000);
  };
  // 버튼이 놓일 문서·쪽으로 돌아가서 붙임
  goTo(o.path && S.path !== o.path ? { path: o.path, rel: C() ? relOf(o.path) : undefined, name: o.name, page: o.i } : { same: true, page: o.i }, put);
}

// ---------- 고치기 (고르기 메뉴) ----------
function ask(title, value) {
  return new Promise((resolve) => {
    const bg = el('div', 'lnk-ask'); bg.dataset.act = 'lnk-ask';
    const box = el('div', 'lnk-ask-box');
    const inp = el('input', 'lnk-ask-inp'); inp.type = 'text'; inp.value = value || ''; inp.maxLength = 40; inp.placeholder = '버튼에 적을 이름';
    const row = el('div', 'lnk-ask-row');
    const no = el('button', 'btn lg', '취소'), ok = el('button', 'btn lg filled pri', '확인'); no.type = ok.type = 'button';
    const done = (v) => { bg.remove(); resolve(v); };
    no.onclick = () => done(null); ok.onclick = () => done(inp.value.trim());
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(inp.value.trim()); else if (e.key === 'Escape') done(null); });
    bg.addEventListener('pointerdown', (e) => { if (e.target === bg) done(null); });
    row.append(no, ok);
    box.append(el('b', '', title), inp, row); bg.appendChild(box); document.body.appendChild(bg);
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
  });
}
SEL_HOOKS.link = async (kind, page, k) => {
  const a = S.ann[page], s = a && a.strokes[k];
  if (!s || !s.link) return;
  if (kind === 'open') { follow(s.link); return; }
  if (kind === 'dest') { beginDest({ edit: { path: S.path || '', name: S.name || '', i: page, at: s.at } }); return; }
  if (kind === 'rename') {
    const v = await ask('버튼 이름', s.link.label || defLabel(s.link));
    if (v == null) return;
    const k2 = a.strokes.indexOf(s);
    if (k2 < 0) return;
    const link = { ...s.link }; if (v) link.label = v; else delete link.label;
    pushUndo(page);
    a.strokes[k2] = { ...buttonStroke(page, s.pts[0][0], (s.pts[0][1] + s.pts[3][1]) / 2, link, s.pts[3][1] - s.pts[0][1]), at: s.at };
    annChanged(page);
  }
};

window.__linkBtn = { startLink, follow, buttonPic, busy: () => !!(dest || ov) };
