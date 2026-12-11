// 문제 번호로 바로 가기 — "12" → 12번 문제, "5쪽" / "p5" → 5쪽
import { S, $, toast, pageGray, pageText } from './core.mjs';
import { scannedAnchors, numberScannedAnchors } from './lib/detect.mjs';
import { docTexts, eachGray } from './scanread.mjs';
import { SEC_SHORT } from './lib/detect.mjs';
import { scrollToRect, scrollToPage } from './viewer.mjs';
import { isClassMode, classGoto, classGotoPage } from './classmode.mjs';
import { textSearch, clearSearch, searchActive, warmTexts, searchStep } from './search.mjs';

let cache = { v: -1, anchors: null, pending: null };

/** 글자에서 찾은 문제 번호 위치 (문서마다 한 번만 계산) */
async function textAnchors() {
  if (cache.v === S.docVersion && cache.anchors) return cache.anchors;
  if (cache.v === S.docVersion && cache.pending) return cache.pending;
  const v = S.docVersion;
  cache = { v, anchors: null, pending: null };
  const pending = (async () => {
    const doc = await docTexts((m) => { if (/글자 인식/.test(m)) toast('스캔본이라 글자를 읽는 중이에요… ' + m.replace(/^.*?(\d+\/\d+쪽)$/, '$1'), false, 3000); });
    let a = doc.anchors;
    if (!a) {
      // 글자 인식이 안 되면 그림에서 번호 찾기 (처음 한 번만 몇 초 걸림)
      toast('스캔본이라 그림에서 문제 번호를 읽는 중이에요…', false, 4000);
      const per = [];
      let gone = false;
      await eachGray(S.sizes.map((_, i) => i), (i, g) => {
        if (cache.v !== v) { gone = true; return false; }
        per.push(scannedAnchors(g.gray, g.w, g.h));
      });
      if (gone) return [];
      a = numberScannedAnchors(per);
    }
    if (cache.v === v) cache.anchors = a;
    return a;
  })();
  // 실패하면 잊음 — 예전엔 실패한 약속이 남아 그 문서에서 번호 이동이 계속 안 됐음
  pending.catch(() => { if (cache.pending === pending) cache.pending = null; });
  cache.pending = pending;
  return pending;
}

/** 문서를 열면 미리 번호를 읽어 둠 (첫 이동을 빠르게) */
export function warmUp() { /* 첫 이동 때 읽음 (스캔본은 몇 초 걸려서 미리 하지 않음) */ }

export function parseQuery(q) {
  const t = String(q || '').trim().replace(/\s+/g, '');
  let m = /^(?:p|P|쪽)?(\d{1,4})(?:쪽|p|P|페이지)$/.exec(t) || /^(?:p|P)(\d{1,4})$/.exec(t);
  if (m) return { type: 'page', n: parseInt(m[1], 10) };
  m = /^(?:#|문제)?(\d{1,4})(?:번)?$/.exec(t);
  if (m) return { type: 'problem', n: parseInt(m[1], 10) };
  // 선택과목: "미적 23", "확통25", "기하 30번", "공통 12"
  m = /^(확률과통계|확통|확률|미적분|미적|기하|공통)(\d{1,3})(?:번)?$/.exec(t);
  if (m) return { type: 'problem', n: parseInt(m[2], 10), sec: { 확률과통계: '확률과 통계', 확통: '확률과 통계', 확률: '확률과 통계', 미적분: '미적분', 미적: '미적분', 기하: '기하', 공통: '공통' }[m[1]] };
  // 단원마다 1번부터 다시 시작하는 책: "3단원 5", "3단원5번", "3장 5"
  m = /^(\d{1,2})(?:단원|장|과)(\d{1,3})(?:번)?$/.exec(t);
  if (m) return { type: 'problem', n: parseInt(m[2], 10), sec: `${parseInt(m[1], 10)}단원` };
  // "단답 3", "단답형3", "서답형 2", "서술 1"
  m = /^(단답|서답|서술|논술)형?(\d{1,2})(?:번)?$/.exec(t);
  if (m) return { type: 'problem', label: `${m[1]}형 ${parseInt(m[2], 10)}` };
  return null;
}

/** "단답형 3" 위치 → 번호로 바꿔서 찾음 */
async function labelToN(label) {
  for (const a of S.ann) { const r = a.regions.find((x) => x.label === label); if (r) return r.n; }
  const anchors = await textAnchors();
  for (const l of anchors) { const a = l.find((x) => x.label === label); if (a) return a.n; }
  return null;
}

/** n번 문제 위치 전부 (선택과목처럼 같은 번호가 여러 개면 문서 순서대로) */
export async function locateAll(n, sec) {
  const ok = (x) => !sec || (x.sec || '공통') === sec;
  // 1) 번호가 붙은 문제 상자 (새 문제 찾기로 만든 것)
  const regs = [];
  for (let i = 0; i < S.ann.length; i++) for (const r of S.ann[i].regions) if (r.n === n && ok(r)) regs.push({ page: i, rect: r, regionId: r.id, n, sec: r.sec });
  if (regs.length) return regs;
  // 2) PDF에 인쇄된 문제 번호 (스캔본은 글자 인식)
  const anchors = await textAnchors();
  const out = [];
  for (let i = 0; i < anchors.length; i++) {
    for (const a of anchors[i].filter((x) => x.n === n && ok(x))) {
      // 그 자리에 문제 상자가 있으면 그 상자로, 없으면 번호 주변을 대략
      const reg = S.ann[i].regions.find((r) => a.x >= r.x - 0.02 && a.x <= r.x + r.w && a.y >= r.y - 0.02 && a.y <= r.y + r.h);
      if (reg) { out.push({ page: i, rect: reg, regionId: reg.id, n, sec: a.sec }); continue; }
      const next = anchors[i].filter((x) => x.col === a.col && x.y > a.y).sort((p, q) => p.y - q.y)[0];
      const rect = { x: Math.max(0, a.x - 0.012), y: Math.max(0, a.y - 0.008), w: 0.43, h: Math.min((next ? next.y : 0.93) - a.y, 0.35) };
      out.push({ page: i, rect, n, sec: a.sec });
    }
  }
  if (out.length) return out;
  // 3) 번호를 못 읽은 스캔본: 직접 그린 상자 순서로
  if (!anchors.some((p) => p.length) && !sec) {
    const all = S.ann.flatMap((a, i) => a.regions.map((r) => ({ page: i, r })));
    if (n >= 1 && n <= all.length) { const x = all[n - 1]; return [{ page: x.page, rect: x.r, regionId: x.r.id, n }]; }
  }
  return [];
}

// 같은 검색을 다시 누르면 다음 것으로 (선택과목 23번 → 확통 23 → 미적 23 → 기하 23)
let last = { q: '', i: 0, v: -1 };
// 숫자만 넣었는데 문제 번호를 찾으려면 책 전체를 읽어야 할 때(문제 상자 없음 + 큰 책·스캔본): 먼저 그 쪽으로, Enter 한 번 더 → 문제 찾기
let quick = { q: '', v: -1 };
const BIG = 40; // 이보다 쪽이 많으면 글자 PDF 라도 전체 읽기가 몇 초 걸림
async function slowProblemLookup(p) {
  if (p.sec || p.label) return false;
  if (cache.v === S.docVersion && cache.anchors) return false; // 이미 읽어 둠 → 바로
  if (S.ann.some((a) => a.regions.some((r) => r.n))) return false; // 번호 붙은 문제 상자 → 바로
  if (S.sizes.length > BIG) return true;
  // 작은 문서: 지금 쪽에 글자가 없으면 스캔본 → 글자 인식이 필요
  try { const it = await pageText(await S.pdf.getPage(Math.min(S.sizes.length, Math.max(1, (S.current || 0) + 1)))); return !it.length; } catch { return false; }
}

export async function jump(q, dir = 1) {
  if (!S.pdf) return false;
  // 따옴표로 감싸면 숫자도 글자로 찾기: "12" → 본문의 12
  const quoted = /^\s*["'“‘](.+?)["'”’]?\s*$/.exec(String(q || ''));
  const p = quoted ? null : parseQuery(q);
  if (!p) {
    const t = quoted ? quoted[1] : String(q || '');
    if (!t.trim()) return false;
    return textSearch(t, dir);
  }
  if (searchActive()) clearSearch();
  if (p.type === 'page') {
    if (p.n < 1 || p.n > S.sizes.length) { toast(`이 PDF는 ${S.sizes.length}쪽까지 있어요`, true); return false; }
    if (isClassMode()) return classGotoPage(p.n - 1);
    scrollToPage(p.n - 1, true);
    return true;
  }
  const key0 = String(q).replace(/\s+/g, '');
  if (p.type === 'problem' && p.n >= 1 && p.n <= S.sizes.length && !(quick.q === key0 && quick.v === S.docVersion) && (await slowProblemLookup(p))) {
    quick = { q: key0, v: S.docVersion };
    if (isClassMode()) classGotoPage(p.n - 1); else scrollToPage(p.n - 1, true);
    toast(`${p.n}쪽으로 왔어요 · ${p.n}번 문제를 찾으려면 Enter 한 번 더`, false, 4000);
    return 2; // 입력칸에 남아 Enter 로 문제 찾기
  }
  quick = { q: '', v: -1 };
  if (p.label) {
    p.n = await labelToN(p.label);
    if (!p.n) { toast(`${p.label} 문항을 찾지 못했어요.`, true, 3000); return false; }
  }
  const list = await locateAll(p.n, p.sec);
  if (!list.length) {
    toast(p.sec ? `${p.sec} ${p.n}번 문제를 찾지 못했어요.` : `${p.n}번 문제를 찾지 못했어요. 쪽으로 가려면 "${p.n}쪽"이라고 입력하세요.`, true, 4000);
    return false;
  }
  const key = String(q).replace(/\s+/g, '');
  // 같은 번호가 여러 단원에 있으면 처음엔 지금 보는 쪽에서 가장 가까운 것부터 (12/02) — Enter 를 더 누르면 다음 것
  const near = list.length > 1 && list.some((x) => /단원$/.test(x.sec || '')) ? list.reduce((b, x, j) => (Math.abs(x.page - S.current) < Math.abs(list[b].page - S.current) ? j : b), 0) : 0;
  const idx = last.q === key && last.v === S.docVersion ? (last.i + 1) % list.length : near;
  last = { q: key, i: idx, v: S.docVersion };
  const loc = list[idx];
  if (list.length > 1) {
    const names = list.map((x) => SEC_SHORT[x.sec] || x.sec || `${x.page + 1}쪽`);
    toast(`${p.n}번이 ${list.length}개: ${names.map((nm, j) => (j === idx ? `[${nm}]` : nm)).join(' · ')} — Enter 한 번 더 누르면 다음 · "${list.some((x) => /단원$/.test(x.sec || '')) ? '2단원' : '미적'} ${p.n}"처럼 써도 돼요`, false, 4500);
  }
  if (isClassMode()) { const r = classGoto(loc); return r && list.length > 1 ? 2 : r; }
  scrollToRect(loc.page, loc.rect);
  return list.length > 1 ? 2 : true; // 2 = 같은 번호가 더 있음 (입력칸에 남아 Enter 로 다음)
}

/** ⌘G·⌘⇧G·▲▼: 글자 찾기 중이면 다음·이전 결과, 아니면 찾기 칸 글자로 다시 찾기 */
export async function findStep(dir = 1) {
  if (!S.pdf) return false;
  if (searchActive()) return searchStep(dir);
  const v = ($('#jump') || {}).value || '';
  if (!v.trim()) { focusFind(); return false; }
  return jump(v, dir);
}
export function focusFind() {
  const j = $('#jump');
  if (!j) return;
  j.focus(); j.select();
}
const isG = (e) => (e.metaKey || e.ctrlKey) && !e.altKey && (e.code === 'KeyG' || (e.key || '').toLowerCase() === 'g');

function wire(input, { blurAfter = true } = {}) {
  input.addEventListener('focus', () => warmTexts());
  input.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (isG(e) && input.id === 'jump') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.isComposing) return; // 한글 입력 중 Enter
      const ok = await jump(input.value, e.shiftKey ? -1 : 1);
      if (ok) { input.select(); if (blurAfter && ok !== 2) input.blur(); }
    } else if (e.key === 'Escape') {
      input.value = '';
      clearSearch();
      input.blur();
    }
  });
}

export function setupJump() {
  wire($('#jump'));
  wire($('#cm-jump'));
  setupPageBox();
}

// 문서 어디서든 ⌘G / ⌘⇧G → 다음·이전 결과 (수업 모드에서도 — 수업 모드 G 키보다 먼저)
document.addEventListener('keydown', (e) => {
  if (!isG(e) || e.defaultPrevented || !S.pdf) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.target && e.target.matches && e.target.matches('input, textarea') && e.target.id !== 'jump') return;
  if (!searchActive() && !(($('#jump') || {}).value || '').trim()) return; // 찾은 게 없으면 수업 모드 G(번호로 가기) 그대로
  e.preventDefault(); e.stopImmediatePropagation();
  findStep(e.shiftKey ? -1 : 1);
});

// 쪽 표시(위 막대 '8 / 12쪽'·아래 상태 줄)를 누르면 쪽 찾기 판 (11/16)
//  숫자만 → 그 쪽 · '12번'·'B3'·글자 → 문제·본문 찾기(번호·쪽·글자 찾기 칸과 같은 규칙) · 막대를 밀면 쪽을 훑어 봄
function gotoPage(i) {
  if (isClassMode()) classGotoPage(i); else scrollToPage(i, true);
}
function closePagePop() { const m = document.getElementById('page-pop'); if (m) { m.remove(); removeEventListener('pointerdown', outPagePop, true); } }
function outPagePop(e) { const m = document.getElementById('page-pop'); if (m && !m.contains(e.target) && !e.target.closest('#dt-page, #st-page')) closePagePop(); }
export function openPagePop(anchor) {
  if (!S.pdf) return;
  if (document.getElementById('page-pop')) { closePagePop(); return; }
  const N = S.sizes.length, start = S.current;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const m = mk('div', 'pop wide page-pop'); m.id = 'page-pop'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', '쪽 찾기');
  const row = mk('div', 'pg-row');
  const inp = mk('input', 'field pg-in'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.enterKeyHint = 'go';
  inp.placeholder = `쪽 번호 (1~${N}) · 12번 · 글자`; inp.setAttribute('aria-label', '쪽 번호나 찾을 말');
  const go = mk('button', 'btn sm filled pg-go', '이동'); go.type = 'button';
  row.append(inp, go);
  const cur = mk('div', 'pg-cur', `${start + 1} / ${N}쪽`);
  const sl = mk('input', 'pg-slider'); sl.type = 'range'; sl.min = '1'; sl.max = String(N); sl.step = '1'; sl.value = String(start + 1); sl.setAttribute('aria-label', '쪽 훑기');
  const nav = mk('div', 'pg-nav');
  const nb = (label, f) => { const b = mk('button', 'btn sm', label); b.type = 'button'; b.onclick = () => { const i = Math.max(0, Math.min(N - 1, f())); sl.value = String(i + 1); cur.textContent = `${i + 1} / ${N}쪽`; gotoPage(i); }; return b; };
  nav.append(nb('처음', () => 0), nb('‹ 이전', () => S.current - 1), nb('다음 ›', () => S.current + 1), nb('끝', () => N - 1));
  const hint = mk('div', 'pg-hint', '숫자만 넣으면 그 쪽으로 · "12번"은 문제 · 다른 말은 본문에서 찾아요');
  m.append(row, cur, sl, nav, hint);
  let t = 0;
  sl.addEventListener('input', () => {
    const i = +sl.value - 1; cur.textContent = `${i + 1} / ${N}쪽`;
    clearTimeout(t); t = setTimeout(() => gotoPage(i), 60);
  });
  const submit = async () => {
    const q = inp.value.trim();
    if (!q) return;
    if (/^\d+\s*(쪽|p|P|페이지)?$/.test(q)) {
      const n = parseInt(q, 10);
      if (!(n >= 1 && n <= N)) { toast(`1~${N}쪽 사이로 넣어 주세요`, true, 2000); inp.select(); return; }
      closePagePop(); gotoPage(n - 1);
      const v = $('#viewer'); if (v && !isClassMode()) v.focus({ preventScroll: true });
      return;
    }
    const r = await jump(q);
    if (r === false) { inp.select(); return; }
    closePagePop();
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePagePop(); }
  });
  go.onclick = submit;
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePagePop(); } });
  document.body.appendChild(m);
  // 자리: 누른 글자 바로 아래(위 막대) 또는 위(상태 줄)
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const top = r.bottom + 8 + h <= innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - 8 - h);
  m.style.left = left + 'px'; m.style.top = top + 'px';
  setTimeout(() => addEventListener('pointerdown', outPagePop, true), 0);
  inp.focus({ preventScroll: true });
}
function setupPageBox() {
  for (const id of ['st-page', 'dt-page']) {
    const sp = $('#' + id);
    if (!sp || sp._box) continue;
    sp._box = true;
    sp.classList.add('st-page-btn');
    sp.setAttribute('role', 'button'); sp.tabIndex = -1;
    sp.title = '눌러서 쪽 찾기';
    sp.addEventListener('click', (e) => { e.stopPropagation(); openPagePop(sp); });
  }
}
