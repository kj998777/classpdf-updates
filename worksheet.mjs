// ⑥ 문제만 골라 새 학습지: "3, 5, 12-15, 미적 23, 단답 2" → 그 문제 영역만 2단으로 다시 배치한 PDF
import { ls } from './lib/dom.mjs';
import { S, $, toast, busy, PDFLib } from './core.mjs';
import * as C from './lib/compose.mjs';
import { PAPERS } from './lib/papers.mjs';

const native = window.native || {};
let app = null;
export function setupWorksheet(a) { app = a; }

const SEC = { 확통: '확률과 통계', 확률: '확률과 통계', 미적: '미적분', 미분: '미적분', 기하: '기하' };
/** 글 → [{n, sec?, label?}] (순서 그대로, 같은 것 한 번만) */
export function parseProblemSpec(text) {
  const out = [], seen = new Set();
  const push = (q) => { const k = `${q.label || ''}|${q.sec || ''}|${q.n}`; if (!seen.has(k)) { seen.add(k); out.push(q); } };
  for (const raw of String(text || '').split(/[,，、;\n]+/)) {
    const t = raw.trim().replace(/번/g, '');
    if (!t) continue;
    let m = /^(단답|서답|서술|논술)형?\s*(\d{1,3})(?:\s*[-~]\s*(\d{1,3}))?$/.exec(t);
    if (m) { const a = +m[2], b = m[3] ? +m[3] : a; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) push({ label: `${m[1]}형 ${i}` }); continue; }
    m = /^([가-힣]+)?\s*(\d{1,3})(?:\s*[-~]\s*(\d{1,3}))?$/.exec(t);
    if (!m) throw new Error(`"${t}" 를 문제 번호로 못 읽었어요`);
    const sec = m[1] ? (SEC[m[1].slice(0, 2)] || m[1]) : null;
    const a = +m[2], b = m[3] ? +m[3] : a;
    if (Math.abs(b - a) > 200) throw new Error('범위가 너무 커요: ' + t);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) push(sec ? { n: i, sec } : { n: i });
  }
  return out;
}

/** 찾아 둔 문제 영역에서 고른 것 찾기 */
function findPicks(spec) {
  const all = [];
  S.ann.forEach((a, page) => a.regions.forEach((r) => all.push({ ...r, page })));
  const picks = [], missing = [];
  for (const q of spec) {
    let hit;
    if (q.label) hit = all.filter((r) => r.label === q.label);
    else {
      hit = all.filter((r) => r.n === q.n && (!q.sec || (r.sec || '').startsWith(q.sec) || (r.sec || '').includes(q.sec)));
      if (!q.sec && hit.length > 1) { const plain = hit.filter((r) => !r.sec && !r.label); if (plain.length) hit = plain.slice(0, 1); }
    }
    if (!hit.length) { missing.push(q.label || (q.sec ? `${q.sec} ${q.n}` : String(q.n))); continue; }
    // 한 문제가 두 단·두 쪽에 걸쳐 영역이 여럿이면 순서대로 모두
    hit.sort((a, b) => a.page - b.page || a.x - b.x || a.y - b.y);
    for (const r of hit) picks.push({ page: r.page, x: r.x, y: r.y, w: r.w, h: r.h, n: r.n, sec: r.sec || null, label: r.label || null });
  }
  return { picks, missing };
}

function stamp() { const d = new Date(); return `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }

/**
 * spec: 글 또는 배열, opts: { paper, cols, includeInk, open, path(저장 위치 직접) }
 * 반환: { ok, path, sheets, problems, missing }
 */
export async function makeWorksheet(specIn, opts = {}) {
  if (!S.pdf) throw new Error('열린 PDF가 없어요');
  const spec = Array.isArray(specIn) ? specIn.map((q) => (typeof q === 'number' ? { n: q } : q)) : parseProblemSpec(specIn);
  if (!spec.length) throw new Error('문제 번호를 적어 주세요 (예: 3, 5, 12-15)');
  if (!S.ann.some((a) => a.regions.length)) await app.detectProblems(S.sizes.map((_, i) => i));
  const { picks, missing } = findPicks(spec);
  if (!picks.length) throw new Error('고른 번호의 문제를 못 찾았어요: ' + missing.join(', '));
  const paper = PAPERS[opts.paper] ? opts.paper : 'B4';
  // 고른 문제가 있는 쪽만 담은 작은 PDF 로 좁혀서 조판 (큰 책을 통째로 읽고 풀지 않음 · 보안 PDF 는 그 쪽만 그림으로). 안 되는 PDF 는 예전처럼 통째로
  let srcBytes = null, annUse = S.ann, picksUse = picks;
  const nr = app.narrowDoc ? await app.narrowDoc(picks.map((p) => p.page)) : null;
  if (nr) { srcBytes = nr.bytes; annUse = nr.order.map((i) => S.ann[i]); picksUse = picks.map((p) => ({ ...p, page: nr.index.get(p.page) })); }
  const res = await C.composeProblems(PDFLib, srcBytes || (await app.printableBytes()), annUse, picksUse, {
    paper, cols: opts.cols === 1 ? 1 : 2, includeInk: !!opts.includeInk, whiteoutCovers: opts.whiteoutCovers !== false,
  });
  const base = (S.path || '학습지.pdf').replace(/\.pdf$/i, '');
  let target = opts.path || `${base}_골라뽑기_${stamp()}.pdf`;
  if (!opts.path && native.exists) {
    for (let k = 2; k < 50 && (await native.exists(target)); k++) target = `${base}_골라뽑기_${stamp()}(${k}).pdf`;
  }
  await native.writeFile(target, res.bytes);
  if (opts.open !== false && native.openPaths) native.openPaths([target]);
  const names = [...new Set(picks.map((p) => p.label || (p.sec ? `${p.sec} ${p.n}` : p.n)))];
  return { ok: true, path: target, sheets: res.sheets, paper, problems: names, count: names.length, missing, scale: res.scale };
}

// ---------------- 문제 고르기 창 ----------------
let dlg = null;
export function openWorksheetDialog(prefill) {
  if (!S.pdf) return;
  if (window.__plan && !window.__plan.gate('worksheet')) return;
  if (!dlg) build();
  const inp = $('#ws-nums', dlg);
  if (prefill) inp.value = prefill;
  $('#ws-msg', dlg).textContent = '';
  dlg.showModal();
  inp.focus();
  inp.select();
}

function build() {
  dlg = document.createElement('dialog');
  dlg.id = 'wsDlg';
  dlg.className = 'dlg w560';
  dlg.autofocus = true;
  dlg.innerHTML = `<form method="dialog" class="setd">
    <div class="dlg-h"><h2>문제만 골라 새 학습지</h2></div>
    <div class="dlg-b">
    <label class="row-label">문제 번호 <small>예: 3, 5, 12-15 · 미적 23 · 단답 2</small></label>
    <input type="text" id="ws-nums" class="field" autocomplete="off" placeholder="3, 5, 12-15">
    <label class="row-label">용지</label>
    <div class="seg" id="ws-paper">${['B4', 'A4', 'A3', '8절'].map((k) => `<button type="button" data-v="${k}">${PAPERS[k].label}</button>`).join('')}</div>
    <label class="row-label">단</label>
    <div class="seg" id="ws-cols"><button type="button" data-v="2">2단</button><button type="button" data-v="1">1단 (크게)</button></div>
    <label class="row tg"><span>필기도 같이 넣기</span><input type="checkbox" class="sw-tg" id="ws-ink"></label>
    <div id="ws-msg" class="pd-media"></div>
    <p class="pd-media">원래 파일 옆에 "…_골라뽑기_날짜.pdf" 로 저장돼요. 문제 번호는 원래 번호 그대로예요.</p>
    </div>
    <div class="dlg-f"><button type="button" class="btn" id="ws-cancel">닫기</button><button type="button" class="btn filled" id="ws-make">만들어서 열기</button></div>
  </form>`;
  document.body.appendChild(dlg);
  let st = { paper: 'B4', cols: 2 };
  st = { ...st, ...ls.get('wsOpts', {}) };
  const sync = () => {
    dlg.querySelectorAll('#ws-paper button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.paper));
    dlg.querySelectorAll('#ws-cols button').forEach((b) => b.classList.toggle('on', +b.dataset.v === st.cols));
    $('#ws-ink', dlg).checked = !!st.ink;
    try { localStorage.setItem('wsOpts', JSON.stringify(st)); } catch {}
  };
  $('#ws-paper', dlg).onclick = (e) => { const b = e.target.closest('button'); if (b) { st.paper = b.dataset.v; sync(); } };
  $('#ws-cols', dlg).onclick = (e) => { const b = e.target.closest('button'); if (b) { st.cols = +b.dataset.v; sync(); } };
  $('#ws-ink', dlg).onchange = (e) => { st.ink = e.target.checked; sync(); };
  $('#ws-cancel', dlg).onclick = () => dlg.close();
  const go = async () => {
    const text = $('#ws-nums', dlg).value;
    try { if (!parseProblemSpec(text).length) throw new Error('문제 번호를 적어 주세요'); } catch (err) { $('#ws-msg', dlg).innerHTML = `<span class="warn">${err.message}</span>`; return; }
    dlg.close();
    await busy('고른 문제로 학습지 만드는 중…', async () => {
      try {
        const r = await makeWorksheet(text, { paper: st.paper, cols: st.cols, includeInk: st.ink });
        toast(`${r.count}문제 · ${r.sheets}장으로 만들었어요${r.missing.length ? ` (못 찾은 번호: ${r.missing.join(', ')})` : ''}`, !!r.missing.length, 6000);
      } catch (err) { toast('학습지 만들기 실패: ' + err.message, true, 6000); }
    });
  };
  $('#ws-make', dlg).onclick = go;
  $('#ws-nums', dlg).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  sync();
}
