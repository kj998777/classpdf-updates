// 인쇄 대기열: 바로 인쇄(lp)는 맥 대기열 창이 저절로 안 떠서, 앱 안 오른쪽 아래에 작게 보여 줌.
// 보낸 직후 자동으로 뜨고, 남은 일이 없으면 잠시 뒤 저절로 닫힘. 파일 › 인쇄 대기열 보기로 언제든.
import { $, toast } from './core.mjs';
import { el } from './lib/dom.mjs';

const native = window.native;
let box = null, timer = 0, printer = null, emptySince = 0, pinned = false, lastSeen = new Set();

const jobNo = (id) => String(id).replace(/^.*-/, '');
const label = (j) => (j.title ? `${j.title}${j.paper ? ' · ' + j.paper : ''}${j.copies > 1 ? ' · ' + j.copies + '부' : ''}` : `${jobNo(j.id)}번 작업`);

function ensureBox() {
  if (box) return box;
  box = el('div', '', null);
  box.id = 'pq';
  box.className = 'toast';
  box.innerHTML = '<div class="pq-h"><b>인쇄 대기열</b><span class="pq-p"></span><button class="pq-x btn icon xs" title="닫기"><svg><use href="#i-close"/></svg></button></div><div class="pq-s"></div><ul class="pq-l"></ul><div class="pq-d"></div>';
  $('.pq-x', box).onclick = () => hide();
  document.body.appendChild(box);
  return box;
}
function hide() { clearTimeout(timer); timer = 0; if (box) box.hidden = true; pinned = false; }

async function poll() {
  clearTimeout(timer);
  if (!box || box.hidden) return;
  const st = await native.printQueueStatus(printer).catch((e) => ({ ok: false, error: String(e) }));
  if (!box || box.hidden) return;
  render(st);
  const active = st.ok ? st.active.length : 0;
  if (active) emptySince = 0; else if (!emptySince) emptySince = Date.now();
  // 다 끝나고 8초 지나면 닫음 (메뉴로 연 건 그대로)
  if (!pinned && emptySince && Date.now() - emptySince > 8000) { hide(); return; }
  timer = setTimeout(poll, active ? 1500 : 3000);
}

function render(st) {
  const b = ensureBox();
  $('.pq-p', b).textContent = st.ok ? st.printer.replace(/_/g, ' ') : '';
  const s = $('.pq-s', b), l = $('.pq-l', b), d = $('.pq-d', b);
  l.innerHTML = ''; d.innerHTML = '';
  if (!st.ok) { s.textContent = st.error || '대기열을 읽지 못했어요'; s.className = 'pq-s err'; return; }
  const bad = st.state.stopped || st.state.alerts;
  s.className = 'pq-s' + (bad ? ' err' : '');
  s.textContent = st.state.stopped ? `프린터가 멈춰 있어요 — ${st.state.reason || st.state.line}` : st.state.alerts ? `프린터 알림: ${st.state.alerts}` : st.active.length ? (st.state.busy ? '인쇄하는 중' : '프린터로 보내는 중') : '남은 인쇄 없음';
  st.active.forEach((j, k) => {
    const li = el('li', k === 0 && st.state.busy ? 'on' : '');
    li.appendChild(el('span', 'pq-t', label(j)));
    li.appendChild(el('span', 'pq-w', k === 0 && st.state.busy ? '인쇄 중' : '대기'));
    const x = el('button', 'pq-c btn', '취소');
    x.title = '이 인쇄 취소';
    x.onclick = async () => { x.disabled = true; const r = await native.printCancel(j.id); toast(r.ok ? '인쇄를 취소했어요' : '취소 못 함: ' + (r.error || ''), !r.ok); poll(); };
    li.appendChild(x);
    l.appendChild(li);
  });
  const recent = st.done.filter((j) => j.title || lastSeen.has(j.id)).slice(0, 3);
  if (recent.length) {
    d.appendChild(el('div', 'pq-dh', '끝난 인쇄'));
    for (const j of recent) { const r = el('div', 'pq-di'); r.appendChild(el('span', 'pq-t', label(j))); r.appendChild(el('span', 'pq-w', '완료')); d.appendChild(r); }
  }
  for (const j of st.active) lastSeen.add(j.id);
}

/** 대기열 보이기. sticky: 메뉴로 연 것 (저절로 안 닫힘) */
export function showPrintQueue(p, sticky = false) {
  if (p !== undefined) printer = p || null;
  ensureBox().hidden = false;
  pinned = pinned || sticky;
  emptySince = 0;
  poll();
}

if (native.onShowPrintQueue) native.onShowPrintQueue(() => showPrintQueue(undefined, true));
