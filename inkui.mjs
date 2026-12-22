import { PEN_TYPES } from './lib/ink.mjs';
import { touchOnly, key } from './lib/keys.mjs';
// 굿노트식 필기 도구 막대: 즐겨찾는 색 3개 + 굵기 3단계 + ⋯ 설정 창
// 보기 화면 · 수업 모드가 같이 씀
import { S, INK, saveInk, savePrefs, PALETTE, HL_PALETTE, TAPE_PALETTE, ERASE_KINDS, ERASER_SIZES, toast, emit } from './core.mjs';
import { ORDER } from './lib/ink.mjs';
import { FN_KINDS } from './lib/fnfit.mjs';
import { tapeOps, drawOps, TAPE_PATTERNS } from './lib/inkops.mjs';
import { addTapeImg, removeTapeImg } from './tapeimg.mjs';
import { swallowPointer } from './ink/util.mjs';

export { savePrefs };

// 펜·형광펜·함수 그리기를 단추 하나로: 단추를 누르면 마지막에 쓴 것, 옆 칸에서 [펜|형광펜|함수] 고르기
// (12/02: 기화펜도 같은 단추 가족 — 고르는 칸 끝에. 획이 남지 않는 펜이라 isInkTool 에는 넣지 않고 isFamTool 로 따로 봄)
export const INK_MODES = [['pen', '펜'], ['hl', '형광펜'], ['fn', '함수'], ['tape', '테이프'], ['vanish', '기화펜']];
export const INK_NAMES = { pen: '펜', hl: '형광펜', fn: '함수 그리기', tape: '테이프', vanish: '기화펜' };
export const isInkTool = (t) => t === 'pen' || t === 'hl' || t === 'fn' || t === 'tape';
/** 펜 단추 가족인가: 쓰기 도구 + 기화펜 (단추 켜짐·아이콘·한 번 더 누르면 설정 창) */
export const isFamTool = (t) => isInkTool(t) || t === 'vanish';
/** 펜 단추를 누르면 고를 것: 마지막이 기화펜이었으면 기화펜, 아니면 마지막 쓰기 도구 */
export function lastFam(modes) { return INK.lastFam === 'vanish' && (!modes || modes.includes('vanish')) ? 'vanish' : lastInk(modes ? modes.filter((m) => m !== 'vanish') : undefined); }
/** 도구를 바꿀 때 기억 (보기 화면·수업 모드 setTool 이 부름) */
export function rememberFam(t) { if (isInkTool(t)) { INK.lastPen = t; INK.lastFam = t; saveInk(); } else if (t === 'vanish') { INK.lastFam = 'vanish'; saveInk(); } }
/** 쓰기 도구로 돌아갈 때 쓸 것 (마지막에 쓴 펜·형광펜·함수). modes: 그 화면에서 되는 것 */
export function lastInk(modes = ['pen', 'hl', 'fn', 'tape']) { return modes.includes(INK.lastPen) ? INK.lastPen : 'pen'; }
/** 합친 쓰기 단추(data-ink): 아이콘은 지금(또는 마지막) 쓰기 도구, 쓰기 도구 중이면 켜짐 */
export function syncInkButtons(btns, tool, modes) {
  const t = isFamTool(tool) ? tool : lastFam(modes);
  for (const b of btns) {
    const u = b.querySelector('use');
    if (u && u.getAttribute('href') !== '#i-' + t) u.setAttribute('href', '#i-' + t);
    b.classList.toggle('active', isFamTool(tool));
    const full = !modes || modes.includes('fn');
    b.title = `${INK_NAMES[t]} — 누르면 마지막에 쓴 펜·형광펜${full ? '·함수·테이프·기화펜' : ''}, 한 번 더 누르면 설정 (P·H${full ? '·Y·U·K' : ''})`;
  }
}
/** 합친 쓰기 단추를 눌렀을 때 고를 도구 */
export const inkButtonTool = (cur, modes) => (isFamTool(cur) ? cur : lastFam(modes));

const favs0 = (tool) => (tool === 'hl' ? INK.hlFav : tool === 'tape' ? INK.tapeFav : INK.penFav);
/** 즐겨찾는 색 (칸 수 INK.favN, 3~8 — 모자라면 색상표에서 채움) */
const favs = (tool) => {
  const f = favs0(tool), n = Math.max(3, Math.min(8, +INK.favN || 3));
  const pal = tool === 'hl' ? HL_PALETTE : tool === 'tape' ? TAPE_PALETTE : PALETTE;
  for (let i = 0; f.length < n && i < pal.length * 2; i++) { const c = pal[(f.length + i) % pal.length]; if (!f.includes(c)) f.push(c); }
  return f.slice(0, n);
};
export const favColors = favs;
const widths = (tool) => (tool === 'hl' ? INK.hlW : tool === 'tape' ? INK.tapeW : INK.penW);
export const colorOf = (tool) => (tool === 'hl' ? S.hlColor : tool === 'tape' ? S.tapeColor : S.penColor);
function setColorOf(tool, c) { if (tool === 'hl') S.hlColor = c; else if (tool === 'tape') S.tapeColor = c; else S.penColor = c; savePrefs(); }

// 굵기 슬라이더: 0..100 ↔ 굵기 (로그 눈금)
const RANGE = { pen: [0.0004, 0.009], hl: [0.004, 0.045], tape: [0.006, 0.07] };
const toSlider = (tool, w) => { const [a, b] = RANGE[tool]; return Math.round((100 * Math.log(w / a)) / Math.log(b / a)); };
const fromSlider = (tool, v) => { const [a, b] = RANGE[tool]; return a * Math.pow(b / a, v / 100); };

/**
 * box 안에 도구 막대를 그림.
 * opt: { tool, onChange() } — tool: 'pen' | 'hl' | 'eraser' | 그 밖(비움)
 */
export function renderInkControls(box, opt0) {
  // 함수 그리기 도구: 종류(다항·삼각·지수·로그) + 펜과 같은 색·굵기
  const isFn = opt0.tool === 'fn';
  const opt = isFn ? { ...opt0, tool: 'pen', fn: true } : opt0;
  const { tool } = opt;
  box.innerHTML = '';
  box.classList.add('ink-ctl');
  const vanish = tool === 'vanish';
  if (vanish && !opt0.pick) { box.hidden = true; return; }
  if (!vanish && tool !== 'pen' && tool !== 'hl' && tool !== 'tape' && tool !== 'eraser') { box.hidden = true; return; }
  box.hidden = false;
  // [펜|형광펜|함수|테이프|기화펜] 고르기 (합친 쓰기 단추)
  if (opt0.pick && isFamTool(opt0.tool)) {
    const k = document.createElement('div');
    k.className = 'ink-modes';
    for (const [v, label] of INK_MODES.filter(([v]) => !opt0.modes || opt0.modes.includes(v))) {
      const b = document.createElement('button');
      b.className = 'imode' + (opt0.tool === v ? ' active' : '');
      b.dataset.mode = v;
      b.innerHTML = `<svg><use href="#i-${v}"/></svg><span>${label}</span>`;
      b.title = INK_NAMES[v];
      b.onclick = (e) => { e.stopPropagation(); if (opt0.tool !== v) opt0.pick(v); };
      k.appendChild(b);
    }
    box.appendChild(k);
  }
  if (vanish) return; // 기화펜: 색·굵기 칸 없이 고르는 칸만 (시간·굵기는 단추를 한 번 더 눌러 여는 설정 창)
  if (isFn) {
    const k = document.createElement('div');
    k.className = 'fn-kinds';
    for (const [v, label] of FN_KINDS) {
      const b = document.createElement('button');
      b.className = 'fnk' + (INK.fnKind === v ? ' active' : '');
      b.dataset.kind = v;
      b.textContent = { poly: '다항', trig: '삼각', explog: '지수·로그' }[v] || label;
      b.title = label + ' 꼴로 맞춤';
      b.onclick = (e) => { INK.fnKind = v; saveInk(); renderInkControls(box, opt0); e.stopPropagation(); };
      k.appendChild(b);
    }
    box.appendChild(k);
    const sep = document.createElement('i');
    sep.className = 'ink-gap';
    box.appendChild(sep);
  }
  if (tool === 'eraser') {
    // 크기 세 칸 (설정 창을 열지 않아도 바로) — 같은 칸을 한 번 더 누르면 설정 창
    const [ea, eb] = [0.003, 0.08];
    ERASER_SIZES.forEach((r, i) => {
      const b = document.createElement('button');
      b.className = 'size esize' + (i === INK.eraserSize ? ' active' : '');
      const d = Math.round(5 + (13 * Math.log(r / ea)) / Math.log(eb / ea));
      b.innerHTML = `<i style="width:${d}px;height:${d}px;background:transparent;border:1.5px solid currentColor"></i>`;
      b.title = ['작게', '보통', '크게'][i] + ' · 한 번 더 누르면 지우개 설정 · [ ] 키로 크기 조절';
      b.onclick = (e) => {
        e.stopPropagation();
        if (i === INK.eraserSize) return openPopover(b, opt0);
        INK.eraserSize = i; saveInk();
        opt.onChange && opt.onChange();
        renderInkControls(box, opt0);
      };
      box.appendChild(b);
    });
    const lbl = document.createElement('span');
    lbl.className = 'ink-sum';
    lbl.textContent = (INK.eraserPartial ? '부분 지우기' : '획 전체') + eraseSummary();
    box.appendChild(lbl);
  } else {
    const cur = colorOf(tool);
    favs(tool).forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'sw' + (c === cur ? ' active' : '');
      b.style.background = c;
      b.title = `즐겨찾는 색 ${i + 1} (${i + 1}) · 한 번 더 누르면 바꾸기`;
      b.onclick = (e) => {
        if (c === cur) return openPopover(b, { ...opt0, favIdx: i });
        setColorOf(tool, c);
        opt.onChange && opt.onChange();
        renderInkControls(box, opt0);
        e.stopPropagation();
      };
      box.appendChild(b);
    });
    if (!favs(tool).includes(cur)) {
      const b = document.createElement('button');
      b.className = 'sw active';
      b.style.background = cur;
      b.title = '지금 색';
      b.onclick = () => openPopover(b, opt0);
      box.appendChild(b);
    }
    // 즐겨찾기 펜 (색+굵기+종류) — 있으면 ★ 단추
    if ((INK.penPresets || []).length && opt0.pick) {
      const st = document.createElement('button');
      st.className = 'ink-star'; st.type = 'button'; st.title = '즐겨찾기 펜';
      st.innerHTML = '<svg><use href="#i-star"/></svg>';
      st.onclick = (e) => { e.stopPropagation(); presetMenu(st, opt0); };
      box.appendChild(st);
    }
    const sep = document.createElement('i');
    sep.className = 'ink-gap';
    box.appendChild(sep);
    const ws = widths(tool);
    const [a, bmax] = RANGE[tool];
    ws.forEach((w, i) => {
      const b = document.createElement('button');
      b.className = 'size' + (i === S.sizeIdx ? ' active' : '');
      const d = Math.round(3 + (13 * Math.log(w / a)) / Math.log(bmax / a));
      const bar = tool === 'hl' || tool === 'tape';
      b.innerHTML = `<i style="width:${d}px;height:${bar ? Math.max(3, d * 0.55) : d}px;${bar ? 'border-radius:2px;background:' + colorOf(tool) : ''}"></i>`;
      b.title = ['가늘게', '보통', '굵게'][i] + ' · 한 번 더 누르면 굵기 조절';
      b.onclick = () => {
        if (i === S.sizeIdx) return openPopover(b, opt0);
        S.sizeIdx = i;
        savePrefs();
        opt.onChange && opt.onChange();
        renderInkControls(box, opt0);
      };
      box.appendChild(b);
    });
  }
  const more = document.createElement('button');
  more.className = 'ink-more';
  more.title = tool === 'eraser' ? '지우개 설정' : tool === 'hl' ? '형광펜 설정' : tool === 'tape' ? '테이프 설정 (굵기·색)' : '펜 설정 (펜 종류·굵기·색)';
  more.innerHTML = '<svg aria-hidden="true"><use href="#i-sliders"/></svg>'; // (11/15) ⋯ 가 도구 '더 보기' 단추와 똑같아 헷갈려서 조절 막대 모양으로
  more.setAttribute('aria-label', more.title);
  more.onclick = () => openPopover(more, opt0);
  box.appendChild(more);
  opt._box = box;
  opt0._box = box;
  box._opt = opt0;
}

/**
 * 굵기를 조금씩 (포토샵 [ ] 처럼): dir = -1 작게 / +1 크게. 지금 도구의 지금 칸(가늘게·보통·굵게)을 바꿈. 바뀐 값을 돌려줌(없으면 null)
 */
export function bumpSize(tool, dir) {
  const f = dir > 0 ? 1.18 : 1 / 1.18;
  if (tool === 'eraser') {
    const i = INK.eraserSize;
    ERASER_SIZES[i] = +Math.max(0.003, Math.min(0.08, ERASER_SIZES[i] * f)).toPrecision(3);
    saveInk();
  } else {
    const t = tool === 'fn' ? 'pen' : tool;
    if (!RANGE[t]) return null;
    const ws = widths(t), [a, b] = RANGE[t];
    ws[S.sizeIdx] = +Math.max(a, Math.min(b, ws[S.sizeIdx] * f)).toPrecision(3);
    saveInk();
  }
  for (const b of document.querySelectorAll('.ink-ctl')) if (!b.hidden && b._opt) renderInkControls(b, b._opt);
  return true;
}

/** [ ] 로 바꾼 크기를 잠깐 보여 줌 */
export function sizeToast(tool) {
  const v = tool === 'eraser' ? ERASER_SIZES[INK.eraserSize] * 1000 : (widths(tool === 'fn' ? 'pen' : tool)[S.sizeIdx] || 0) * 1000;
  toast(`${tool === 'eraser' ? '지우개' : INK_NAMES[tool] || '굵기'} 크기 ${v < 10 ? v.toFixed(1) : Math.round(v)}`, false, 700);
}

/** 지우개로 지울 것 요약: '' (펜·형광펜·도형·함수, 테이프 빼고 = 기본) · ' · 형광펜만' · ' · 테이프까지' … */
export function eraseSummary() {
  const on = ERASE_KINDS.filter(([k]) => INK.eraseKinds[k]).map(([, n]) => n);
  const off = ERASE_KINDS.filter(([k]) => !INK.eraseKinds[k]).map(([, n]) => n);
  if (!on.length) return ' · 지울 것 없음';
  if (!off.length) return ' · 테이프까지';
  if (off.length === 1 && off[0] === '테이프') return '';
  return on.length <= 2 ? ` · ${on.join('·')}만` : ` · ${off.join('·')} 빼고`;
}
/** 지울 것 고르기 줄 (여러 개 켜고 끄기) */
export function eraseKindsRow(onChange) {
  const s = h('div', 'seg sm ekinds');
  for (const [k, label] of ERASE_KINDS) {
    const b = h('button', INK.eraseKinds[k] ? 'on' : '', label);
    b.type = 'button';
    b.dataset.kind = k;
    b.onclick = () => { INK.eraseKinds[k] = !INK.eraseKinds[k]; INK.eraserHlOnly = false; saveInk(); b.classList.toggle('on', INK.eraseKinds[k]); onChange && onChange(); };
    s.appendChild(b);
  }
  return s;
}

// ---------- 설정 창 ----------
let pop = null;
export function closePopover() { if (pop) { pop.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); } }
export const popoverOpen = () => !!pop;
// 바깥 터치로 닫으면: 펜슬·손가락은 닫기만 (그 자리에 점이 찍히지 않게 — viewer 가 window.__penSwallow 를 봄)
function outside(e) { if (pop && !pop.contains(e.target) && !e.target.closest('.ink-ctl') && !e.target.closest('.tool')) { swallowPointer(e); closePopover(); } }

export function openPopover(anchor, opt) {
  const same = pop && pop._anchor === anchor;
  closePopover();
  if (same) return;
  const { tool } = opt;
  pop = document.createElement('div');
  pop.className = 'ink-pop pop wide';
  pop._anchor = anchor;
  const refresh = () => {
    opt.onChange && opt.onChange();
    if (opt._box) renderInkControls(opt._box, opt._box._opt || opt); // 막대는 막대의 원래 설정으로 (함수 도구·즐겨찾는 색 칸 번호가 막대에 묻어 펜으로 바뀌던 것 — 11/25 검토)
    // 막대 단추로 연 설정 창이면: 보이는 도구 막대들도 새로 (지우개 요약 등)
    else for (const b of document.querySelectorAll('.ink-ctl')) if (!b.hidden && b._opt && b._opt.tool === tool) renderInkControls(b, b._opt);
    build();
    if (pop && pop._place) pop._place();
  };
  const build = () => {
    pop.innerHTML = '';
    if (tool === 'eraser') { buildEraser(pop, refresh); advMore(pop); return; }
    if (opt.pick && isFamTool(tool)) {
      // 설정 창 맨 위에서도 펜·형광펜·함수 바꾸기 → 바꾼 도구의 설정 창으로 다시
      const modes = INK_MODES.filter(([v]) => !opt.modes || opt.modes.includes(v));
      pop.appendChild(seg(modes, tool, (v) => {
        if (v === tool) return;
        const a = pop._anchor;
        opt.pick(v);
        closePopover();
        if (a && a.isConnected) openPopover(a, { ...opt, tool: v });
      }));
    }
    if (tool === 'vanish') {
      // 기화펜: 사라지는 시간·방식·굵기 (설정 › 펜 과 같은 값)
      pop.appendChild(h('div', 'pt', '기화펜 — 쓰고 잠시 뒤 스르르 사라져요 (저장되지 않음)'));
      pop.appendChild(h('div', 'pt2', '사라지는 시간'));
      pop.appendChild(seg([[1, '1초'], [2, '2초'], [3, '3초'], [5, '5초'], [10, '10초']], +INK.vanishSec || 3, (v) => { INK.vanishSec = +v; saveInk(); refresh(); }));
      pop.appendChild(h('div', 'pt2', '사라지는 방식'));
      pop.appendChild(seg([['group', '다 쓰고 한꺼번에'], ['each', '획마다 따로']], INK.vanishMode === 'each' ? 'each' : 'group', (v) => { INK.vanishMode = v; saveInk(); refresh(); }));
      pop.appendChild(h('div', 'pt2', '굵기'));
      pop.appendChild(seg([[2, '가늘게'], [4, '보통'], [7, '굵게'], [11, '아주 굵게']], +INK.vanishW || 4, (v) => { INK.vanishW = +v; saveInk(); refresh(); }));
      return;
    }
    if (tool === 'fn' || opt.fn) {
      // 함수 그리기: 종류 고르기 + 펜 설정
      pop.appendChild(h('div', 'pt', '함수 꼴'));
      pop.appendChild(seg(FN_KINDS, INK.fnKind, (v) => { INK.fnKind = v; saveInk(); refresh(); }));
      pop.appendChild(h('div', 'pt2', '개형을 대충 그리고 펜을 떼면 반듯한 그래프로 바뀌어요. 다항함수는 차수(1~5차)를 알아서 고르고, 지수·로그는 점근선 방향을 보고 골라요.'));
      return buildInk(pop, { ...opt, tool: 'pen' }, refresh);
    }
    buildInk(pop, opt, refresh);
  };
  build();
  document.body.appendChild(pop);
  // 위치: 버튼 아래(화면 아래쪽이면 위) — 내용이 바뀌어 커지면(설정 더 보기 등) 다시 맞춤
  const me = pop;
  const place = () => { if (pop !== me) return;
  const r = anchor.getBoundingClientRect();
  pop.style.maxHeight = ''; pop.style.overflowY = '';
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = Math.min(window.innerWidth - pw - 8, Math.max(8, r.left + r.width / 2 - pw / 2));
  let y = r.bottom + 8;
  if (y + ph > window.innerHeight - 8) {
    // (12/14) 아래에도 위에도 다 안 들어가면(가로 아이패드에서 펜 설정 창이 길어져 누른 단추와 위 막대를 덮었음) 넓은 쪽에 두고 창 안에서 스크롤
    const below = window.innerHeight - 8 - (r.bottom + 8), above = r.top - 16;
    if (ph <= above) y = r.top - ph - 8;
    else if (Math.max(below, above) >= 260) {
      const h = Math.max(below, above);
      y = below >= above ? r.bottom + 8 : 8;
      pop.style.maxHeight = h + 'px'; pop.style.overflowY = 'auto';
    } else y = Math.max(8, r.top - ph - 8);
  }
  // 세로 도구 칸(왼쪽·오른쪽)이면 옆에
  const vz = anchor.closest && anchor.closest('#toolpill.v');
  if (vz) {
    x = vz.classList.contains('pos-right') ? Math.max(8, r.left - pw - 10) : Math.min(window.innerWidth - pw - 8, r.right + 10);
    y = Math.min(window.innerHeight - ph - 8, Math.max(8, r.top + r.height / 2 - ph / 2));
  }
  Object.assign(pop.style, { left: x + 'px', top: y + 'px' });
  };
  pop._place = place;
  place();
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
}
/** 펜 설정 창 자리 다시 맞추기 (내용이 바뀐 뒤) */

function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function seg(items, cur, onPick) {
  const s = h('div', 'seg sm');
  for (const [v, label] of items) {
    const b = h('button', v === cur ? 'on' : '', label);
    b.onclick = () => onPick(v);
    s.appendChild(b);
  }
  return s;
}
/** 켜고 끄기 한 줄: 이름 왼쪽 · 스위치(.sw-tg) 오른쪽 */
function toggle(label, val, onSet, hint) {
  const l = h('label', 'row tg');
  const i = h('input', 'sw-tg');
  i.type = 'checkbox';
  i.checked = !!val;
  i.onchange = () => onSet(i.checked);
  l.appendChild(h('span', '', label));
  l.appendChild(i);
  if (hint) l.title = hint;
  return l;
}

// 쉬운 보기(입문 프리셋): 자주 안 쓰는 설정은 '설정 더 보기' 안에
const adv = (e) => { e.classList.add('adv'); return e; };
function advMore(pop) {
  if (!document.body.classList.contains('ui-easy') || !pop.querySelector('.adv')) return;
  const b = h('button', 'btn sm adv-more'); b.type = 'button'; const advLabel = () => { const on = pop.classList.contains('show-adv'); b.innerHTML = `${on ? '간단히' : '설정 더 보기'}<svg aria-hidden="true"><use href="#i-${on ? 'up' : 'down'}"/></svg>`; }; advLabel();
  b.onclick = () => { pop.classList.toggle('show-adv'); advLabel(); if (pop._place) pop._place(); };
  pop.appendChild(b);
}
function buildInk(pop, opt, refresh) {
  try { buildInk0(pop, opt, refresh); } finally { advMore(pop); }
}
function buildInk0(pop, opt, refresh) {
  const { tool } = opt;
  const hl = tool === 'hl', tape = tool === 'tape';
  pop.appendChild(h('div', 'pt', hl ? '형광펜' : tape ? '테이프' : '펜'));
  if (tape) {
    pop.appendChild(h('div', 'pt2', '펜처럼 가릴 곳 위에 그으면 테이프가 붙어요. 터치하면 떼고, 다시 누르면 붙어요. (수업 모드 C: 이 화면 테이프 한꺼번에)'));
    // 무늬 고르기 (그림으로)
    pop.appendChild(h('div', 'pt2', '무늬'));
    const pr = h('div', 'tpats');
    for (const [v, label] of TAPE_PATTERNS) {
      const b = h('button', 'tpat' + ((INK.tapePat || 'stripe') === v ? ' on' : ''));
      b.type = 'button';
      b.title = label;
      const c = h('canvas');
      c.width = 96; c.height = 40;
      const x = c.getContext('2d');
      drawOps(x, tapeOps({ tool: 'tape', color: colorOf('tape'), w: 22 / 100, pat: v, pts: [[0.12, 0.5], [0.88, 0.5]] }, (u, w) => [u * 96, w * 40], 100));
      b.appendChild(c);
      b.appendChild(h('span', '', label));
      b.onclick = () => { INK.tapePat = v; saveInk(); refresh(); };
      pr.appendChild(b);
    }
    // 내 사진 무늬
    for (const e of INK.tapeImgs || []) {
      const v = 'img:' + e.id;
      const b = h('button', 'tpat timg' + (INK.tapePat === v ? ' on' : ''));
      b.type = 'button';
      b.title = '내 사진';
      const c = h('canvas');
      c.width = 96; c.height = 40;
      drawOps(c.getContext('2d'), tapeOps({ tool: 'tape', color: e.avg, w: 22 / 100, pat: v, pts: [[0.12, 0.5], [0.88, 0.5]] }, (u, w) => [u * 96, w * 40], 100));
      b.appendChild(c);
      const x = h('span', 'tdel');
      x.innerHTML = '<svg><use href="#i-close"/></svg>';
      x.title = '이 사진 무늬 지우기';
      x.onclick = (ev) => { ev.stopPropagation(); removeTapeImg(e.id); refresh(); };
      b.appendChild(x);
      b.appendChild(h('span', '', '사진'));
      b.onclick = () => { INK.tapePat = v; saveInk(); refresh(); };
      pr.appendChild(b);
    }
    // 사진으로 만들기
    const add = h('label', 'tpat tadd');
    add.title = '사진으로 테이프 무늬 만들기';
    add.appendChild(h('b', '', '+'));
    add.appendChild(h('span', '', '사진'));
    const inp = h('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.hidden = true;
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      try { INK.tapePat = await addTapeImg(f); saveInk(); refresh(); } catch (err) { toast('사진을 읽지 못했어요: ' + (err && err.message || err), true); }
    };
    add.appendChild(inp);
    pr.appendChild(add);
    // 복사해 둔 사진 붙여넣기 (스크린샷·웹 그림을 바로)
    if (navigator.clipboard && navigator.clipboard.read) {
      const pb = h('button', 'tpat tadd');
      pb.type = 'button'; pb.title = '복사해 둔 사진을 테이프 무늬로';
      if (!touchOnly()) pb.appendChild(h('b', '', key('⌘V')));
      pb.appendChild(h('span', '', '붙여넣기'));
      pb.onclick = async () => {
        try {
          const items = await navigator.clipboard.read();
          for (const it of items) {
            const ty = it.types.find((t) => t.startsWith('image/'));
            if (!ty) continue;
            const blob = await it.getType(ty);
            INK.tapePat = await addTapeImg(new File([blob], 'paste.' + ty.split('/')[1], { type: ty })); saveInk(); refresh(); return;
          }
          toast('복사해 둔 사진이 없어요 — 사진을 복사한 뒤 다시 눌러 주세요', true);
        } catch (err) { toast('붙여넣지 못했어요: ' + (err && err.message || err), true); }
      };
      pr.appendChild(pb);
    }
    pop.appendChild(pr);
  }
  if (!hl && !tape) {
    pop.appendChild(seg(PEN_TYPES, INK.penType, (v) => { INK.penType = v; saveInk(); refresh(); }));
    if (document.body.classList.contains('ui-easy')) pop.lastChild.classList.add('adv');
  }
  if (hl) {
    pop.appendChild(adv(h('div', 'pt2', '끝 모양')));
    pop.appendChild(adv(seg([['round', '둥글게'], ['square', '네모 (반듯한 마커)']], INK.hlCap || 'round', (v) => { INK.hlCap = v; saveInk(); refresh(); })));
    pop.appendChild(adv(h('div', 'pt2', '글씨와 겹칠 때')));
    pop.lastChild.after(adv(seg([[false, '글씨가 또렷하게 (밑에 깔림)'], [true, '글씨 위에 덮기']], !!INK.hlOver, (v) => { INK.hlOver = !!v; ORDER.hlOver = !!v; saveInk(); emit('ann', null); refresh(); })));
  }
  if (tape) {
    pop.appendChild(adv(h('div', 'pt2', '불투명도 (새로 붙이는 테이프)')));
    pop.appendChild(adv(seg([[1, '다 가림'], [0.85, '살짝 비침'], [0.7, '비침'], [0.5, '많이 비침']], +INK.tapeAlpha || 1, (v) => { INK.tapeAlpha = +v; saveInk(); refresh(); })));
  }
  if (opt.pick && isInkTool(tool)) { const n0 = pop.childElementCount; presetSection(pop, opt, refresh); for (const e of [...pop.children].slice(n0)) adv(e); }
  // 굵기
  const row = h('div', 'wrow');
  const ws = widths(tool);
  const prev = h('canvas', 'wprev');
  prev.width = 120; prev.height = 28;
  const drawPrev = () => {
    const c = prev.getContext('2d');
    c.clearRect(0, 0, 120, 28);
    c.fillStyle = c.strokeStyle = colorOf(tool);
    const px = Math.max(1, ws[S.sizeIdx] * 1100); // 대략 A4 화면 크기 기준
    if (hl) { c.globalAlpha = 0.45; c.lineWidth = px; c.beginPath(); c.moveTo(10, 14); c.lineTo(110, 14); c.stroke(); return; }
    if (tape) { const t = Math.min(26, px); drawOps(c, tapeOps({ tool: 'tape', color: colorOf('tape'), w: t / 100, pat: INK.tapePat || 'stripe', pts: [[0.12, 0.14], [0.4, 0.12], [0.7, 0.16], [1.0, 0.13]] }, (u, w) => [u * 110, w * 100], 100)); return; }
    c.lineWidth = px;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(10, 18);
    c.bezierCurveTo(40, 2, 70, 28, 110, 10);
    c.stroke();
  };
  const sl = h('input');
  sl.type = 'range';
  sl.min = 0; sl.max = 100;
  sl.value = toSlider(tool, ws[S.sizeIdx]);
  sl.oninput = () => { ws[S.sizeIdx] = +fromSlider(tool, +sl.value).toPrecision(3); saveInk(); drawPrev(); };
  sl.onchange = () => refresh();
  row.appendChild(h('span', 'lbl', ['가늘게', '보통', '굵게'][S.sizeIdx]));
  row.appendChild(sl);
  pop.appendChild(row);
  pop.appendChild(prev);
  drawPrev();
  // 색상표
  pop.appendChild(h('div', 'pt2', opt.favIdx != null ? `즐겨찾는 색 ${opt.favIdx + 1} 바꾸기` : '색'));
  const grid = h('div', 'pgrid');
  const list = hl ? HL_PALETTE : tape ? TAPE_PALETTE : PALETTE;
  const pick = (c) => {
    const f = favs(tool), f0 = favs0(tool);
    const slot = opt.favIdx != null ? opt.favIdx : f.indexOf(colorOf(tool));
    if (slot >= 0) { while (f0.length <= slot) f0.push(f[f0.length]); f0[slot] = c; saveInk(); }
    setColorOf(tool, c);
    refresh();
  };
  for (const c of list) {
    const b = h('button', 'sw' + (c === colorOf(tool) ? ' active' : ''));
    b.style.background = c;
    b.onclick = () => pick(c);
    grid.appendChild(b);
  }
  const custom = h('label', 'sw custom');
  custom.title = '다른 색';
  const inp = h('input');
  inp.type = 'color';
  inp.value = colorOf(tool);
  inp.onchange = () => pick(inp.value);
  custom.appendChild(inp);
  grid.appendChild(custom);
  pop.appendChild(grid);
  // 옵션
  if (tape && window.__labelTape) { const lb = h('button', 'btn sm padd', '그림 이름표 자동 가리기…'); lb.type = 'button'; lb.title = '그림을 상자로 감싸면 안의 글자마다 테이프'; lb.onclick = () => { closePopover(); window.__labelTape.toggle(true); }; pop.appendChild(lb); }
  if (tape) { pop.appendChild(toggle('일직선만', INK.tapeLine, (v) => { INK.tapeLine = v; saveInk(); }, '테이프를 어떻게 그어도 시작과 끝을 잇는 곧은 줄로')); return; }
  if (hl) pop.appendChild(adv(toggle('항상 곧은 줄', INK.hlStraight, (v) => { INK.hlStraight = v; saveInk(); }, '형광펜을 늘 반듯한 직선으로 (끄면 그리고 잠깐 멈출 때만)')));
  else pop.appendChild(toggle('그리고 멈추면 도형으로', INK.shapeHold, (v) => { INK.shapeHold = v; saveInk(); }, '선·원·네모·세모를 그리고 손을 떼지 않고 잠깐 멈추면 반듯한 도형이 돼요'));
  if (!document.documentElement.classList.contains('ios')) pop.appendChild(toggle('펜 옆 단추로 지우기', INK.barrelErase !== false, (v) => { INK.barrelErase = v; saveInk(); }, '펜 타블렛 펜의 옆 단추를 누른 채 쓰면 그 획만 지우개가 돼요'));
  pop.appendChild(adv(toggle('펜 끝 미리보기', INK.hoverTip, (v) => { INK.hoverTip = v; saveInk(); }, '펜을 화면에 대기 전에 잉크가 찍힐 자리를 지금 색·굵기 점으로 보여 줘요 (펜슬 호버·마우스)')));
  pop.appendChild(adv(toggle('펜슬을 띄우면 레이저', INK.hoverLaser, (v) => { INK.hoverLaser = v; saveInk(); }, '펜슬을 화면에서 살짝 띄운 채 움직이면 레이저 포인터, 대면 필기 (호버되는 아이패드+펜슬, 사이드카)')));
  pop.appendChild(toggle('펜 꾹 누르면 고르기', INK.holdSelect !== false, (v) => { INK.holdSelect = !!v; saveInk(); }, '펜슬을 대고 0.5초 가만히 있으면 올가미가 돼요 — 그대로 끌면 둘러 고르기, 떼면 그 자리 필기·사진 하나 고르기'));
}

function buildEraser(pop, refresh) {
  pop.appendChild(h('div', 'pt', '지우개'));
  pop.appendChild(seg([[false, '획 전체'], [true, '닿은 부분만']], INK.eraserPartial, (v) => { INK.eraserPartial = v; saveInk(); refresh(); }));
  pop.appendChild(h('div', 'pt2', '크기'));
  pop.appendChild(seg([[0, '작게'], [1, '보통'], [2, '크게']], INK.eraserSize, (v) => { INK.eraserSize = v; saveInk(); refresh(); }));
  pop.appendChild(adv(h('div', 'pt2', '지울 것 (누르면 켜고 끄기)')));
  pop.appendChild(adv(eraseKindsRow(refresh)));
  // 쪽 필기 모두 지우기
  if (window.__clearInk && S.pdf) {
    const row = h('div', 'pt-row clr-row');
    const nSel = [...(S.selected || [])].filter((i) => i < S.sizes.length).length;
    const b1 = h('button', 'btn sm danger clr-btn', '이 쪽 모두 지우기'); b1.type = 'button';
    b1.onclick = () => { closePopover(); window.__clearInk.ask('page'); };
    row.appendChild(b1);
    if (nSel > 1) { const b2 = h('button', 'btn sm danger clr-btn', `고른 ${nSel}쪽 모두 지우기`); b2.type = 'button'; b2.onclick = () => { closePopover(); window.__clearInk.ask('sel'); }; row.appendChild(b2); }
    pop.appendChild(row);
  }
}


// ---------- 즐겨찾기 펜 (색 + 굵기 + 펜 종류를 한 번에) ----------
const presetLabel = (p) => (p.t === 'hl' ? '형광펜' : p.t === 'tape' ? '테이프' : (PEN_TYPES.find(([v]) => v === p.pen) || [0, '펜'])[1]);
function presetChip(p) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'chip pchip';
  const d = Math.max(4, Math.min(16, Math.round(p.w * (p.t === 'pen' ? 2600 : 600))));
  b.innerHTML = `<i style="width:${d}px;height:${p.t === 'pen' ? d : Math.max(3, d * 0.55)}px;background:${p.c};border-radius:${p.t === 'pen' ? '50%' : '2px'};${p.t === 'hl' ? 'opacity:.6' : ''}"></i><span></span>`;
  b.lastChild.textContent = presetLabel(p);
  b.title = presetLabel(p) + ' ' + p.c;
  return b;
}
export function applyPreset(p, opt) {
  if (opt.pick && S.tool !== p.t) opt.pick(p.t);
  setColorOf(p.t, p.c);
  const ws = widths(p.t);
  let i = ws.findIndex((w) => Math.abs(w - p.w) < 1e-6);
  if (i < 0) { i = S.sizeIdx; ws[i] = p.w; }
  S.sizeIdx = i;
  if (p.t === 'pen' && p.pen) INK.penType = p.pen;
  saveInk(); savePrefs();
  for (const b of document.querySelectorAll('.ink-ctl')) if (!b.hidden && b._opt) renderInkControls(b, b._opt);
}
function presetSection(pop, opt, refresh) {
  const lbl = h('div', 'pt2', '즐겨찾기 펜');
  lbl.title = '색·굵기·종류를 한 번에 저장해 두고 골라 써요';
  pop.appendChild(lbl);
  const row = h('div', 'prow');
  (INK.penPresets || []).forEach((p, i) => {
    const w = h('span', 'pwrap');
    const b = presetChip(p);
    b.onclick = () => { applyPreset(p, opt); refresh(); };
    const x = h('button', 'pdel'); x.type = 'button'; x.title = '삭제'; x.setAttribute('aria-label', '삭제');
    x.innerHTML = '<svg><use href="#i-close"/></svg>';
    x.onclick = (e) => { e.stopPropagation(); INK.penPresets.splice(i, 1); saveInk(); refresh(); };
    w.append(b, x); row.appendChild(w);
  });
  if ((INK.penPresets || []).length < 8) {
    const add = h('button', 'chip pchip padd'); add.innerHTML = '<svg aria-hidden="true"><use href="#i-plus"/></svg>지금 펜 저장'; add.type = 'button';
    add.onclick = () => {
      const t = opt.tool === 'fn' ? 'pen' : opt.tool;
      INK.penPresets = [...(INK.penPresets || []), { t, c: colorOf(t), w: widths(t)[S.sizeIdx], ...(t === 'pen' ? { pen: INK.penType } : {}) }];
      saveInk(); refresh();
    };
    row.appendChild(add);
  }
  pop.appendChild(row);
}
let pmenu = null, pmenuShut = null;
function presetMenu(anchor, opt) {
  if (pmenu) { if (pmenuShut) pmenuShut(); else { pmenu.remove(); pmenu = null; } return; }
  pmenu = h('div', 'ink-pop pop pmenu');
  const shut = () => { if (pmenu) { pmenu.remove(); pmenu = null; } pmenuShut = null; document.removeEventListener('pointerdown', out, true); };
  pmenuShut = shut;
  for (const p of INK.penPresets || []) { const b = presetChip(p); b.onclick = () => { applyPreset(p, opt); shut(); }; pmenu.appendChild(b); }
  document.body.appendChild(pmenu);
  const r = anchor.getBoundingClientRect();
  pmenu.style.left = Math.max(8, Math.min(innerWidth - pmenu.offsetWidth - 8, r.left)) + 'px';
  pmenu.style.top = (r.bottom + 6 + pmenu.offsetHeight < innerHeight ? r.bottom + 6 : r.top - pmenu.offsetHeight - 6) + 'px';
  function out(e) { if (pmenu && !pmenu.contains(e.target) && !anchor.contains(e.target)) shut(); }
  setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
}

// ---------- 펜슬 프로 쥐기 → 펜 끝 옆 작은 판 (도구 · 즐겨찾는 색 · 굵기 3단) ----------
// 아이패드 네이티브가 'pencilsqueeze' {x, y} 를 보냄 (ios-native.js). 고르면 바로 닫히고, 2.5초 가만두면 저절로 닫힘
let palEl = null, palTimer = 0;
const closePal = () => { clearTimeout(palTimer); if (palEl) { palEl.remove(); palEl = null; document.removeEventListener('pointerdown', palOut, true); } };
// 바깥을 펜슬로 누르면 닫고 그대로 씀 (판을 무시하고 이어 쓰면 획이 사라지지 않게) — 손가락 터치는 닫기만
function palOut(e) { if (palEl && !palEl.contains(e.target)) { if (e.pointerType !== 'pen') swallowPointer(e); closePal(); } }
const palArm = () => { clearTimeout(palTimer); palTimer = setTimeout(closePal, 2500); };
const refreshCtl = () => { for (const b of document.querySelectorAll('.ink-ctl')) if (b._opt) renderInkControls(b, b._opt); };
export function openPenPalette(x, y) {
  closePal();
  const app = window.__app;
  if (!app || !app.S || !app.S.pdf) return;
  palEl = h('div', 'ink-pop pop pen-pal');
  const tool0 = S.tool === 'hl' ? 'hl' : 'pen';
  const row = (cls) => { const r = h('div', 'pal-row ' + cls); palEl.appendChild(r); return r; };
  const btn = (parent, label, title, on, fn) => { const b = h('button', 'pal-b' + (on ? ' on' : ''), label); b.type = 'button'; b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); closePal(); }; parent.appendChild(b); return b; };
  const tr = row('pal-tools seg sm');
  for (const [t, name] of [['pen', '펜'], ['hl', '형광펜'], ['eraser', '지우개'], ['lasso', '올가미']]) btn(tr, name, name, S.tool === t, () => app.setTool(t));
  const cr = row('pal-colors');
  for (const c of favs(tool0).slice(0, 6)) {
    const b = btn(cr, '', c, (tool0 === 'hl' ? S.hlColor : S.penColor) === c, () => { if (S.tool !== tool0) app.setTool(tool0); setColorOf(tool0, c); refreshCtl(); });
    b.classList.add('pal-sw'); b.style.background = c;
  }
  const sr = row('pal-sizes');
  ['가늘게', '보통', '굵게'].forEach((name, k) => {
    const b = btn(sr, '', name, S.sizeIdx === k, () => { if (S.tool !== tool0) app.setTool(tool0); S.sizeIdx = k; savePrefs(); refreshCtl(); });
    b.classList.add('pal-sz'); const d = h('i'); d.style.width = d.style.height = 4 + k * 4 + 'px'; b.appendChild(d);
  });
  document.body.appendChild(palEl);
  // 펜 끝 오른쪽 위에 (손에 안 가리게), 화면 밖이면 반대쪽
  const w = palEl.offsetWidth, hh = palEl.offsetHeight;
  let left = x + 28, top = y - hh - 20;
  if (left + w > innerWidth - 8) left = x - w - 28;
  if (top < 8) top = y + 28;
  Object.assign(palEl.style, { left: Math.max(8, Math.min(innerWidth - w - 8, left)) + 'px', top: Math.max(8, Math.min(innerHeight - hh - 8, top)) + 'px' });
  palEl.addEventListener('pointerdown', palArm);
  palArm();
  setTimeout(() => document.addEventListener('pointerdown', palOut, true), 0);
}
if (typeof window !== 'undefined') window.addEventListener('pencilsqueeze', (e) => { const d = e.detail || {}; (typeof window !== 'undefined' && window.__say ? window.__say : () => {})('[squeeze] 펜슬 쥐기 → 펜 옆 판'); openPenPalette(+d.x || innerWidth / 2, +d.y || innerHeight / 2); });
