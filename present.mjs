// 수업 모드를 발표용 모니터에 띄우기 (파워포인트 슬라이드쇼처럼) — 켜고 끌 수 있음
import { ls } from './lib/dom.mjs';
import { $, toast } from './core.mjs';
import { stageShow, setStageShow } from './stagecap.mjs';

const native = window.native;
// mode: 'presenter' = 이 창은 선생님 화면(정답·메모), 고른 모니터엔 학생 화면(문제·판서만) / 'move' = 수업 모드 창을 그 모니터로 옮김
// 기본은 '창 옮기기' (예전처럼 수업 모드 화면 하나를 학생 모니터에 — 쓰기·정답·메모 모두 그 화면에서). 발표자 화면은 메뉴에서 고를 때만
let P = { on: false, displayId: null, mode: 'move' };
Object.assign(P, ls.get('present', {}));
const save = () => { try { localStorage.setItem('present', JSON.stringify(P)); } catch {} };
if (!P.m2) { P.mode = 'move'; P.m2 = 1; save(); } // 11/06: 이미 발표자 화면이던 것도 한 번 '창 옮기기'로 되돌림
let displays = [];

/** 수업 모드를 띄울 모니터 id (끄기거나 모니터가 하나뿐이면 null) — '옮기기' 방식일 때만 */
export function presentDisplay() {
  if (!P.on || displays.length < 2 || P.mode === 'presenter') return null;
  const d = displays.find((x) => x.id === P.displayId) || pickDefault();
  return d && !d.current ? d.id : d ? d.id : null;
}
/** 발표자 화면: 학생 화면을 띄울 모니터 id (발표자 화면이 아니면 null) */
export function presenterDisplay() {
  if (!P.on || displays.length < 2 || P.mode !== 'presenter') return null;
  const d = displays.find((x) => x.id === P.displayId && !x.current) || pickDefault();
  return d ? d.id : null;
}
function pickDefault() {
  // 이 창이 있는 모니터가 아닌 것 중 바깥 모니터 먼저
  return displays.find((x) => !x.current && !x.internal) || displays.find((x) => !x.current) || null;
}

async function refresh() {
  try { displays = (await native.displays()) || []; } catch { displays = []; }
  const b = $('[data-act=present]');
  if (!b) return;
  b.hidden = displays.length < 2;
  b.classList.toggle('on', P.on && displays.length >= 2);
  const d = displays.find((x) => x.id === P.displayId) || pickDefault();
  b.title = P.on && d ? (P.mode === 'presenter' ? `발표자 화면: 학생 화면을 "${d.label}"에 (켜짐) — 눌러서 바꾸기` : `수업 모드를 "${d.label}"에 띄움 (켜짐) — 눌러서 바꾸기`) : '발표용 모니터 (꺼짐) — 눌러서 켜기: 발표자 화면 또는 창 옮기기';
}

let pop = null;
function closePop() { if (pop) { pop.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); } }
function outside(e) { if (pop && !pop.contains(e.target) && !e.target.closest('[data-act=present]')) closePop(); }

export async function openPresentMenu(anchor) {
  if (pop) return closePop();
  await refresh();
  if (displays.length < 2) { toast('모니터가 하나만 연결되어 있어요'); return; }
  pop = document.createElement('div');
  pop.className = 'ink-pop present-pop pop wide';
  const build = () => {
    pop.innerHTML = '';
    const t = document.createElement('div');
    t.className = 'pt';
    t.textContent = '발표용 모니터';
    pop.appendChild(t);
    const tg = document.createElement('label');
    tg.className = 'row tg';
    tg.innerHTML = '<span>수업 모드를 다른 모니터에 띄우기</span><input type="checkbox" class="sw-tg">';
    const cb = tg.querySelector('input');
    cb.checked = P.on;
    cb.onchange = () => { P.on = cb.checked; if (P.on && !displays.some((x) => x.id === P.displayId)) P.displayId = (pickDefault() || {}).id || null; save(); refresh(); build(); };
    pop.appendChild(tg);
    const modes = document.createElement('div');
    modes.className = 'seg sm present-mode';
    for (const [v, label, tip] of [['presenter', '발표자 화면', '이 화면엔 선생님용(정답·메모·막대), 고른 모니터엔 학생 화면(문제·필기만)'], ['move', '창 옮기기', '수업 모드 창을 그 모니터로 옮겨 전체 화면']]) {
      const b = document.createElement('button');
      b.textContent = label; b.title = tip; b.dataset.mode = v;
      b.className = P.mode === v ? 'on' : '';
      b.disabled = !P.on;
      b.onclick = () => { P.mode = v; save(); refresh(); build(); };
      modes.appendChild(b);
    }
    pop.appendChild(modes);
    const sub = document.createElement('div');
    sub.className = 'pt2';
    sub.textContent = P.mode === 'presenter' ? '학생 화면을 띄울 모니터' : '띄울 모니터';
    pop.appendChild(sub);
    const sel = displays.find((x) => x.id === P.displayId) || pickDefault();
    for (const d of displays) {
      const row = document.createElement('label');
      row.className = 'row tg disp' + (P.on ? '' : ' off');
      row.innerHTML = '<input type="radio" name="disp"><span></span>';
      row.querySelector('span').textContent = `${d.label} · ${d.w}×${d.h}${d.current ? ' (지금 이 창)' : ''}${d.primary ? ' · 기본' : ''}`;
      const r = row.querySelector('input');
      r.checked = sel && sel.id === d.id;
      r.disabled = !P.on;
      r.onchange = () => { P.displayId = d.id; save(); refresh(); };
      pop.appendChild(row);
    }
    if (P.mode === 'presenter') {
      const st = document.createElement('div'); st.className = 'pt2'; st.textContent = '학생 화면에도 보이기 (기본: 선생님 화면에만)'; pop.appendChild(st);
      for (const [k, l] of [['ans', '정답 창'], ['memo', '메모 창']]) {
        const row = document.createElement('label'); row.className = 'row tg' + (P.on ? '' : ' off');
        row.innerHTML = '<span></span><input type="checkbox" class="sw-tg">'; row.querySelector('span').textContent = l;
        const c = row.querySelector('input'); c.checked = !!stageShow()[k]; c.disabled = !P.on; c.dataset.k = k;
        c.onchange = () => setStageShow(k, c.checked);
        pop.appendChild(row);
      }
    }
    const hint = document.createElement('div');
    hint.className = 'pt2';
    hint.textContent = !P.on ? '꺼져 있으면 지금 창에서 전체 화면' : P.mode === 'presenter' ? '수업 모드를 누르면 이 창은 선생님 화면, 그 모니터엔 문제·필기만 · 끝내면(Esc) 함께 닫힘' : '수업 모드를 누르면 그 모니터에 전체 화면으로 · 끝내면(Esc) 원래 자리로';
    pop.appendChild(hint);
  };
  build();
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth;
  Object.assign(pop.style, { left: Math.max(8, Math.min(innerWidth - pw - 8, r.right - pw)) + 'px', top: r.bottom + 8 + 'px' });
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
}

export function setupPresent() {
  refresh();
  native.onDisplaysChanged(() => { refresh(); closePop(); });
  addEventListener('focus', refresh);
}
