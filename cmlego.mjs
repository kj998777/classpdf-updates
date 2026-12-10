import { dropper } from './lib/legodrop.mjs';
import { el, ls } from './lib/dom.mjs';
// 수업 모드 막대(#cm-bar)도 레고처럼: 끌어서 순서 바꾸기 · 서랍에 넣기 · 블록 크기 · 막대 크기
// 저장: localStorage 'legoCm' { v:1, bar:[ids], tray:[ids], size:{id:배율}, scale }
// 막대 맨 앞 손잡이(⋮⋮)를 누르면 꾸미기. 끝내기·손잡이는 서랍에 못 넣음.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'legoCm';
const LOCKED = new Set(['cm-edit', 'cm-exit']);
const BSIZES = [[1, '보통'], [1.3, '크게'], [1.6, '아주 크게']];
const SCALES = [[0.85, '작게'], [1, '보통'], [1.2, '크게'], [1.45, '아주 크게']];
const bar = $('#cm-bar');
const BLK = {};
let DEF = [];
const tray = el('div', 'lego-zone lego-tray'); tray.id = 'lego-cmtray';
const panel = el('div', 'lego-panel cm-lego-panel pop wide'); panel.hidden = true;
let C = null, editing = false, picked = null;

function tag() {
  let s = 0;
  for (const b of [...bar.children]) {
    const id = b.dataset.cm ? 'cm-' + b.dataset.cm : b.dataset.tool ? 'cmt-' + b.dataset.tool : b.id ? b.id : b.classList.contains('cbsep') ? 'cmsep' + (++s) : null;
    if (id) { b.dataset.blk = id; BLK[id] = b; }
  }
  const g = el('button', 'cb btn lg cm-grip'); g.type = 'button'; g.dataset.blk = 'cm-edit'; g.title = '수업 모드 막대 꾸미기 — 단추 순서·크기·빼기';
  g.setAttribute('aria-label', '수업 모드 막대 꾸미기');
  g.innerHTML = '<svg aria-hidden="true"><use href="#i-grip"/></svg>';
  g.addEventListener('click', (e) => { e.stopPropagation(); edit(!editing); });
  bar.prepend(g); BLK['cm-edit'] = g;
  DEF = [...bar.children].map((b) => b.dataset.blk).filter(Boolean);
}
function load() {
  let c = ls.get(KEY, null);
  return { v: 1, bar: DEF.slice(), tray: [], size: {}, scale: 1, ...(c && c.v === 1 ? c : {}) };
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch {} }
function place() {
  const seen = new Set();
  for (const id of C.bar) if (BLK[id] && !seen.has(id)) { seen.add(id); bar.appendChild(BLK[id]); }
  for (const id of C.tray) if (BLK[id] && !seen.has(id) && !LOCKED.has(id)) { seen.add(id); tray.appendChild(BLK[id]); }
  for (const id of DEF) if (!seen.has(id)) bar.appendChild(BLK[id]); // 새로 생긴 단추는 막대에
  bar.prepend(BLK['cm-edit']);
  for (const [id, b] of Object.entries(BLK)) { const s = +C.size[id] || 1; if (s !== 1) b.style.zoom = String(s); else b.style.removeProperty('zoom'); }
  bar.style.zoom = (C.scale || 1) === 1 ? '' : String(C.scale);
  window.dispatchEvent(new Event('resize'));
}
function read() { C.bar = $$(':scope > [data-blk]', bar).map((b) => b.dataset.blk); C.tray = $$(':scope > [data-blk]', tray).map((b) => b.dataset.blk); }
const nameOf = (b) => (b.title || b.getAttribute('placeholder') || b.textContent || b.dataset.blk).split(/ [—(]/)[0].trim();
function seg(items, cur, pick) { const s = el('div', 'seg sm'); for (const [v, l] of items) { const b = el('button', String(v) === String(cur) ? 'on' : '', l); b.type = 'button'; b.dataset.v = String(v); b.onclick = () => pick(v); s.appendChild(b); } return s; }
function row(l, c) { const r = el('div', 'lego-row'); r.append(el('span', 'lego-lbl', l), c); return r; }
function render() {
  panel.replaceChildren();
  const h = el('div', 'lego-h');
  h.append(el('b', '', '수업 모드 막대 꾸미기'), el('small', '', '단추를 끌어서 순서를 바꾸거나 서랍으로 · 터치하면 크기'));
  const done = el('button', 'btn filled lego-done', '완료'); done.type = 'button'; done.onclick = () => edit(false);
  h.appendChild(done); panel.appendChild(h);
  panel.appendChild(row('막대 크기', seg(SCALES, C.scale || 1, (v) => { C.scale = v; save(); place(); render(); })));
  if (picked && BLK[picked]) {
    const r = el('div', 'lego-pick');
    r.append(el('b', '', `'${nameOf(BLK[picked])}' 크기`), seg(BSIZES, C.size[picked] || 1, (v) => { if (v === 1) delete C.size[picked]; else C.size[picked] = v; save(); place(); render(); }));
    if (!LOCKED.has(picked) && BLK[picked].parentElement !== tray) { const t = el('button', 'btn sm outline lego-totray', '서랍에 넣기'); t.type = 'button'; t.onclick = () => { tray.appendChild(BLK[picked]); read(); save(); picked = null; mark(); render(); window.dispatchEvent(new Event('resize')); }; r.appendChild(t); }
    panel.appendChild(r);
  }
  const tw = el('div', 'lego-traywrap'); tw.append(el('span', 'lego-lbl', '서랍 — 안 쓰는 단추 (끌어서 다시 막대로)'), tray); panel.appendChild(tw);
  const foot = el('div', 'lego-foot'); const rs = el('button', 'btn sm outline', '처음 모양으로'); rs.type = 'button';
  rs.onclick = () => { C = { v: 1, bar: DEF.slice(), tray: [], size: {}, scale: 1 }; save(); picked = null; place(); mark(); render(); };
  foot.appendChild(rs); panel.appendChild(foot);
}
function mark() { for (const b of Object.values(BLK)) b.classList.toggle('lego-picked', b.dataset.blk === picked); }
export function edit(on) {
  editing = !!on;
  document.body.classList.toggle('lego-edit', editing);
  document.body.classList.toggle('cm-lego-edit', editing);
  panel.hidden = !editing; picked = null; mark();
  if (editing) render(); else { read(); save(); }
  window.dispatchEvent(new Event('lego-layout'));
}
// 꾸미는 동안: 누름은 막고 끌기로
const zoneOf = (n) => n && n.closest && n.closest('#cm-bar, #lego-cmtray');
document.addEventListener('click', (e) => { if (editing && zoneOf(e.target) && !e.target.closest('.cm-grip')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
document.addEventListener('pointerdown', (e) => {
  if (!editing || e.button > 0) return;
  const b = e.target.closest && e.target.closest('[data-blk]');
  if (!b || !zoneOf(b) || b.classList.contains('cm-grip')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const sx = e.clientX, sy = e.clientY, r = b.getBoundingClientRect();
  let ghost = null;
  dropper1.reset();
  const mv = (ev) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      ghost = b.cloneNode(true); ghost.removeAttribute('id'); $$('[id]', ghost).forEach((x) => x.removeAttribute('id'));
      ghost.classList.add('lego-ghost'); Object.assign(ghost.style, { width: r.width + 'px', height: r.height + 'px' });
      document.body.appendChild(ghost); b.classList.add('lego-dragging');
    }
    ghost.style.transform = `translate(${ev.clientX - r.width / 2}px, ${ev.clientY - r.height / 2}px)`;
    drop(b, ev.clientX, ev.clientY);
  };
  const up = () => {
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    if (ghost) { ghost.remove(); b.classList.remove('lego-dragging'); read(); save(); window.dispatchEvent(new Event('resize')); }
    else { picked = picked === b.dataset.blk ? null : b.dataset.blk; mark(); }
    render();
  };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}, true);
const dropper1 = dropper(() => [
  { el: tray, kind: 'row', pad: 8, accept: (b) => !LOCKED.has(b.dataset.blk) },
  { el: bar, kind: 'row', pad: 8 },
]);
function drop(b, x, y) {
  const moved = dropper1.move(b, x, y);
  const g = BLK['cm-edit'];
  if (moved && g && bar.firstElementChild !== g) bar.prepend(g); // 손잡이는 늘 맨 앞
  return moved;
}
if (bar) {
  tag();
  C = load();
  document.body.appendChild(panel);
  render();
  place();
  // 수업 모드를 닫으면 꾸미기도 끝
  new MutationObserver(() => { if (editing && $('#classmode').hidden) edit(false); }).observe($('#classmode'), { attributes: true, attributeFilter: ['hidden'] });
  window.__cmLego = { edit, get: () => JSON.parse(JSON.stringify(C)), set: (c) => { C = { ...C, ...c }; save(); place(); }, reset: () => { C = { v: 1, bar: DEF.slice(), tray: [], size: {}, scale: 1 }; save(); place(); }, reload: () => { C = load(); place(); } };
}
