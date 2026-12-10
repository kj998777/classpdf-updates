// 처음 → 익숙: 써 본 만큼 제안 (2026-11-08)
// - ⋯(숨긴 단추)·서랍 안 단추를 여러 번 쓰면 "막대에 꺼내 둘까요?" 를 한 번 물음 → [꺼내기] 하면 막대로
// - 입문 프리셋('처음이에요'·'필기·공부'·'수업·발표')을 쓴 날 수·꺼낸 도구 수가 쌓이면 '전부 보기'를 한 번 제안 (11/09)
// - 묻기만 하고 저절로 바꾸지 않음. [괜찮아요]면 그 단추는 다시 안 묻고, 단계는 2주 뒤에 한 번만 다시
// - 수업 모드·꾸미기 중·창이 떠 있을 때는 안 띄움. 한 번 띄우면 10분은 쉼
// 저장: localStorage 'grow' = { uses:{id:n}, no:{id:1}, days:[YYYY-MM-DD…], lvlAt, lvlNo, last }
import { ls } from './lib/dom.mjs';
import { pinBlock, isHidden, blockName } from './lego.mjs';
import { toast } from './core.mjs';

const KEY = 'grow';
const PIN_AT = 3;                 // 숨은 단추를 이만큼 쓰면 꺼낼지 물음
const QUIET_MS = 10 * 60 * 1000;  // 한 번 물으면 10분은 안 물음
const LVL_SNOOZE = 14 * 864e5;    // 단계 제안을 미루면 2주 뒤
// 11/09: 어느 입문 단계든 일정 기간 쓰면 바로 '전부 보기'를 권함 (쓴 날 7일 또는 숨은 도구를 3개 꺼냄)
const TO_ALL = { to: 'all', days: 7, pins: 3, text: "이제 '전부 보기'로 바꿔 볼까요?", sub: '모든 도구가 막대에 보여요. 지금 꺼내 둔 도구는 그대로고, 설정 › 처음 설정에서 언제든 되돌려요' };
const NEXT = { easy: TO_ALL, study: TO_ALL, teach: TO_ALL };
const store = { get: () => ls.get(KEY, {}) || {}, set: (v) => ls.set(KEY, v) };
const G = () => { const g = store.get(); g.uses = g.uses || {}; g.no = g.no || {}; g.days = g.days || []; g.pins = g.pins || []; return g; };
export const growOn = () => { try { return localStorage.getItem('growOff') !== '1'; } catch { return true; } };
export function setGrow(v) { try { if (v) localStorage.removeItem('growOff'); else localStorage.setItem('growOff', '1'); } catch {} if (!v) hideBar(); }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const starterKey = () => (ls.get('starter', null) || {}).k || null;
const busy = () => !!document.querySelector('#classmode:not([hidden]), body.lego-edit, dialog[open], .ios-modal, .lib:not([hidden]), .sw-dlg, .tip-bubble') || document.body.classList.contains('no-doc');

// ---------- 쓴 것 세기 ----------
// ⋯ 메뉴는 숨은 단추를 b.click() 으로 누름 → 그 순간 단추가 숨은 상태면 '숨은 단추를 씀'
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-blk]');
  if (!b || !growOn()) return;
  const id = b.dataset.blk;
  if (!id || id === 'more' || /^(sep|spacer|g\d|lego-)/.test(id) || !isHidden(id)) return;
  const g = G();
  if (g.no[id]) return;
  g.uses[id] = (g.uses[id] || 0) + 1;
  store.set(g);
  if (g.uses[id] >= PIN_AT) setTimeout(() => offerPin(id), 900); // 그 동작(창 열기 등)이 끝난 뒤
}, true);
// 쓴 날 (문서를 연 날)
function markDay() {
  if (document.body.classList.contains('no-doc')) return;
  const g = G(), t = today();
  if (g.days[g.days.length - 1] === t) return;
  g.days = [...g.days.filter((d) => d !== t), t].slice(-60);
  store.set(g);
  setTimeout(offerLevel, 4000);
}
new MutationObserver(markDay).observe(document.body, { attributes: true, attributeFilter: ['class'] });

// ---------- 제안 띠 (아래 가운데, 버튼 둘) ----------
let bar = null;
function hideBar() { if (bar) { bar.remove(); bar = null; } }
function show(text, sub, yes, no, onYes, onNo) {
  hideBar();
  const g = G(); g.last = Date.now(); store.set(g);
  bar = document.createElement('div');
  bar.className = 'grow-bar pop';
  bar.setAttribute('role', 'status');
  const tx = document.createElement('div'); tx.className = 'grow-tx';
  const b = document.createElement('b'); b.textContent = text; tx.appendChild(b);
  if (sub) { const s = document.createElement('small'); s.textContent = sub; tx.appendChild(s); }
  const n = document.createElement('button'); n.type = 'button'; n.className = 'btn sm'; n.textContent = no;
  const y = document.createElement('button'); y.type = 'button'; y.className = 'btn sm filled'; y.textContent = yes;
  n.onclick = () => { hideBar(); onNo && onNo(); };
  y.onclick = () => { hideBar(); onYes && onYes(); };
  bar.append(tx, n, y);
  document.body.appendChild(bar);
  clearTimeout(show.t); show.t = setTimeout(hideBar, 15000); // 대답 없으면 15초 뒤 조용히 닫힘 (다음에 또 쓰면 다시)
}
const canAsk = () => growOn() && !bar && !busy() && Date.now() - (G().last || 0) > QUIET_MS;

export function offerPin(id, force) {
  if (!force && !canAsk()) return false;
  if (!isHidden(id)) return false;
  const g = G();
  if (g.no[id]) return false;
  const name = blockName(id);
  const c = name.charCodeAt(name.length - 1), jong = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  show(`'${name}'${jong ? '을' : '를'} 자주 쓰시네요. 막대에 꺼내 둘까요?`, '⋯ 안에서 찾지 않고 바로 눌러요', '꺼내기', '괜찮아요',
    () => { pinBlock(id); const h = G(); h.pins = [...new Set([...h.pins, id])]; delete h.uses[id]; store.set(h); flash(id); },
    () => { const h = G(); h.no[id] = 1; store.set(h); });
  return true;
}
function flash(id) { const b = document.querySelector(`[data-blk="${id}"]`); if (!b) return; b.classList.add('grow-new'); setTimeout(() => b.classList.remove('grow-new'), 2400); }

export function offerLevel(force) {
  if (!force) return false; // 11/18: 처음 설정 프리셋(단계)을 없애서 '다음 단계로 넘어갈까요?'도 묻지 않음 — ⋯ 도구 꺼내기 제안만
  const k = starterKey(), nx = NEXT[k];
  if (!nx || (!force && !canAsk())) return false;
  const g = G();
  if (!force && (g.days.length < nx.days && g.pins.length < nx.pins)) return false;
  if (!force && g.lvlNo && Date.now() - g.lvlNo < LVL_SNOOZE) return false;
  show(nx.text, nx.sub, '넘어가기', '나중에', () => levelUp(nx.to), () => { const h = G(); h.lvlNo = Date.now(); store.set(h); });
  return true;
}
function levelUp(to) {
  const S = window.__starter;
  if (!S) return;
  const pins = G().pins;
  S.apply(to);
  for (const id of pins) if (isHidden(id)) pinBlock(id); // 꺼내 둔 도구는 다음 단계에서도 그대로
  const h = G(); h.lvlAt = Date.now(); h.lvlNo = 0; h.days = []; store.set(h);
  const s = S.list.find((x) => x.k === to);
  toast(`'${s ? s.name : to}' 단계로 맞췄어요 — 되돌리려면 설정 › 처음 설정`, false, 4500);
}

window.__grow = { offerPin, offerLevel, on: growOn, set: setGrow, state: G, reset: () => store.set({}), hide: hideBar };
