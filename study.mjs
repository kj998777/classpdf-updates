// 테이프 복습 (안키처럼): 이 문서에서 테이프로 가린 곳 하나하나가 카드
// 카드 = 그 테이프가 있는 쪽 전체 (물어보는 테이프만 주황 + 둘레 표시, 다른 테이프는 붙은 채) → 정답 보기(터치·스페이스) → 다시/어려움/알맞음/쉬움 (1~4) → 다음 복습 날짜
// 일정은 테이프 획에 저장(s.srs) — 판서와 같이 저장·동기화됨
import { S, INK, ERASER_SIZES, toast, annChanged, renderPage, drawStrokes, on, emit } from './core.mjs';
import { captureStroke, captureErase, abortStroke } from './ink/input.mjs';
import { isInkTool, lastInk } from './inkui.mjs';
import { schedule, preview, queue, isNew, RATINGS, fmtGap, srsCfg, SRS_DEF, UNIT_MIN, mix, inRange } from './lib/srs.mjs';
import { parsePageRange } from './lib/geometry.mjs';
import { el, ls } from './lib/dom.mjs';
import { ND, nd, ndRegister, ndLayout, ndInk, ndView, ndVisible, ndGate, ndSettled, itemOps } from './nativedoc.mjs';
/** 아이패드에서 아직 하드웨어 키보드를 안 씀 (키 안내는 숨김 — html.kbd-used 는 ios-native.js 가 첫 키 입력 때 붙임) */
const touchOnly = () => document.documentElement.classList.contains('ios') && !document.documentElement.classList.contains('kbd-used');

// 간격·시간제한 설정 (localStorage 'srsCfg')
const CFG_KEY = 'srsCfg';
export function getCfg() { return srsCfg(ls.get(CFG_KEY, null)); }
// (12/02) 하루 새 카드 기본값이 30 → 제한 없음. 예전 기본값 30 이 저장돼 있던 기기도 한 번만 제한 없음으로 (그 뒤 설정에서 바꾼 값은 그대로)
try {
  if (!localStorage.getItem('srsNewV')) {
    const c0 = ls.get(CFG_KEY, null);
    if (c0 && +c0.newLimit === 30) localStorage.setItem(CFG_KEY, JSON.stringify({ ...c0, newLimit: 0 }));
    localStorage.setItem('srsNewV', '1');
  }
} catch {}
function setCfg(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(srsCfg(c))); } catch {} }

// 아이패드: 카드 자리·크기가 바뀌면 네이티브 필기(선제 미리보기)에 새 칸을 알림 — 보기 화면과 같은 필기 (ios-native.js armCompute)
const armInk = () => { if (typeof window !== 'undefined' && window.__inkArmSoon) window.__inkArmSoon(); };
const tid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** 이 문서의 테이프 카드 (쪽 순서·위에서 아래로) */
export function tapeCards() {
  const out = [];
  if (!S.ann) return out;
  S.ann.forEach((a, page) => {
    for (const s of a.strokes || []) {
      if (s.tool !== 'tape' || !s.pts || !s.pts.length) continue;
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (const [x, y] of s.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      out.push({ s, page, box: { x0, y0, x1, y1 }, srs: s.srs });
    }
  });
  out.sort((a, b) => a.page - b.page || a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
  return out;
}
// 하루 새 카드: 오늘 처음 본 새 카드 수를 날짜와 함께 기억 (닫았다 열어도 하루 한도 그대로)
const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
// 문서마다 따로 (뼈 PDF에서 30장 했다고 다른 PDF 새 카드까지 막히지 않게)
const newKey = () => 'srsNewDay:' + (S.syncKey || S.path || '');
const newToday = () => { const o = ls.get(newKey(), {}) || {}; return o.d === dayKey() ? o.n || 0 : 0; };
const bumpNew = () => { try { localStorage.setItem(newKey(), JSON.stringify({ d: dayKey(), n: newToday() + 1 })); } catch {} };
const newLeft = () => { const lim = getCfg().newLimit; return lim > 0 ? Math.max(0, lim - newToday()) : Infinity; }; // 0 = 제한 없음
export function dueCount(now = Date.now()) { return queue(inRange(tapeCards(), getRange()), { now, newLimit: newLeft() }).length; }

// 출제 범위 (11/19): 테이프가 있는 쪽 가운데 고른 쪽만 — 문서마다 기억 (localStorage 'srsRange:<문서>'), 없으면 전체
const rangeKey = () => 'srsRange:' + (S.syncKey || S.path || '');
export function getRange() {
  const a = ls.get(rangeKey(), null); return Array.isArray(a) && a.length ? a.filter((i) => Number.isInteger(i) && i >= 0 && i < (S.sizes ? S.sizes.length : 0)) : null;
}
export function setRange(pages) {
  try { if (Array.isArray(pages) && pages.length) localStorage.setItem(rangeKey(), JSON.stringify([...new Set(pages)].sort((a, b) => a - b))); else localStorage.removeItem(rangeKey()); } catch {}
}
/** '3~8쪽' · '3·5·9쪽' · '12쪽 고름' — 범위 단추 글자 */
function rangeText(r) {
  if (!r || !r.length) return '전체';
  const runs = [];
  for (const i of r) { const l = runs[runs.length - 1]; if (l && i === l[1] + 1) l[1] = i; else runs.push([i, i]); }
  const t = runs.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1}~${b + 1}`)).join(', ');
  return t.length <= 14 ? `${t}쪽` : `${r.length}쪽 고름`;
}

// ---------- 화면 ----------
let root = null, st = null;
function build() {
  root = el('div', 'study'); root.id = 'study'; root.hidden = true;
  root.innerHTML = `
    <div class="sd-h"><b class="sd-t">테이프 복습</b><span class="sd-pg"></span><span class="sd-n"></span><span class="sd-time" hidden></span><span class="sd-sp"></span>
      <span class="sd-tools"><button class="sd-tl tool" data-tool="pen" data-ink="1" type="button" title="펜·형광펜 — 보기 화면과 같은 도구 (한 번 더 누르면 설정)" aria-label="펜"><svg><use href="#i-pen"/></svg></button><button class="sd-tl tool" data-tool="eraser" type="button" title="지우개 — 보기 화면과 같은 도구 (한 번 더 누르면 설정)" aria-label="지우개"><svg><use href="#i-eraser"/></svg></button><button class="sd-tl" data-t="clear" type="button" title="이 카드 필기 모두 지우기" aria-label="모두 지우기"><svg><use href="#i-trash"/></svg></button><button class="sd-tl sd-mine" data-t="mine" type="button" title="정답을 보기 전에 쓴 내 답을 정답 위에 다시 보기" hidden>내 답</button><button class="sd-tl sd-mine sd-allt" data-t="allt" type="button" title="이 쪽의 다른 테이프도 모두 떼어 보기 (정답을 본 뒤에만) — A" hidden>모두 떼기</button></span>
      <button class="sd-range" type="button" title="출제 범위 — 테이프가 있는 쪽 가운데 고르기">범위: 전체</button>
      <button class="sd-cfg" type="button" title="복습 설정 — 간격·시간제한·순서 섞기" aria-label="복습 설정"><svg><use href="#i-gear"/></svg></button>
      <button class="sd-go" type="button" title="이 카드가 있는 쪽으로 (복습 끝내기)">그 쪽으로</button>
      <button class="sd-x" type="button" aria-label="닫기 (Esc)" title="닫기 (Esc)"><svg><use href="#i-close"/></svg></button></div>
    <div class="sd-body"><div class="sd-card" role="button" tabindex="0" aria-label="정답 보기"><canvas class="sd-pgc"></canvas><canvas class="sd-ink"></canvas><canvas class="sd-live"></canvas><i class="sd-bar" hidden></i><div class="sd-ring" hidden><i>?</i></div><span class="sd-hint">손가락으로 터치하거나 스페이스 — 정답 보기 · 펜으로는 답을 써 보세요</span></div><canvas class="sd-pgv" hidden></canvas><canvas class="sd-inkv"></canvas></div>
    <div class="sd-foot"></div>`;
  document.body.appendChild(root);
  root.querySelector('.sd-x').onclick = close;
  root.querySelector('.sd-card').onclick = () => { if (st && !st.shown && Date.now() - ink.lastDraw > 350) reveal(); };
  // (12/08 정답 보기 0.3초 늦음) 손가락 터치는 click 을 기다리지 않고 손을 떼는 순간 정답 보기 — click 은 두 번 터치(확대 풀기)를 가리느라 늦게 옴
  {
    const card = root.querySelector('.sd-card');
    let tap = null;
    card.addEventListener('pointerdown', (e) => { tap = e.pointerType === 'touch' && e.isPrimary && !fingerDraws() && view.z <= 1.01 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() } : null; });
    card.addEventListener('pointercancel', () => { tap = null; });
    card.addEventListener('pointerup', (e) => {
      const t = tap; tap = null;
      if (!t || e.pointerId !== t.id || pinch.on || pinch.pts.size > 1) return;
      if (Date.now() - t.t > 450 || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) return;
      if (st && !st.shown && Date.now() - ink.lastDraw > 350) reveal();
    });
  }
  setupInk();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { paintInkSoon(); ndRelayoutSoon(); }).observe(root.querySelector('.sd-body'));
  root.querySelector('.sd-cfg').onclick = cfgPanel;
  root.querySelector('.sd-range').onclick = rangePanel;
  // 펜·지우개 단추는 보기 화면 도구 단추와 똑같이 동작 (app.mjs 의 .tool 클릭 처리: 고르기 → 한 번 더 누르면 설정 창, 꾹 = 설정 창, 펜슬 두 번 터치도 같이)
  root.querySelector('.sd-tl[data-t=clear]').onclick = (e) => { e.stopPropagation(); ink.strokes = []; ink.mine = []; ink.showMine = false; paintMine(); paintInk(); };
  // 정답을 보면 그 전에 쓴 필기는 치워 둠(정답을 가리지 않게, 11/19) — '내 답' 단추로 다시 겹쳐 봄
  root.querySelector('.sd-tl[data-t=allt]').onclick = (e) => { e.stopPropagation(); toggleAll(); };
  root.querySelector('.sd-tl[data-t=mine]').onclick = (e) => { e.stopPropagation(); ink.showMine = !ink.showMine; paintMine(); paintInk(); };
  setupZoom();
  root.querySelector('.sd-go').onclick = () => { const c = st && st.cur; close(); if (c && window.__app && window.__app.goPage) window.__app.goPage(c.page); };
  document.addEventListener('keydown', onKey, true);
}
function onKey(e) {
  if (!root || root.hidden) return;
  if (e.target && e.target.closest && e.target.closest('.sd-cfgp')) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCfg(); } else e.stopPropagation(); return; }
  if (cfgEl && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCfg(); return; }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(); }
  if (!st || !st.cur) return;
  if (!st.shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); e.stopPropagation(); return reveal(); }
  if (st.shown && /^[1-4]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); return rate(+e.key); }
  if (st.shown && (e.key === 'a' || e.key === 'A' || e.key === 'ㅁ') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); return toggleAll(); }
  if (e.key === ' ' || e.key === 'Enter') e.preventDefault(); // 눌러 둔 머리 단추(지우기·설정·그 쪽으로)가 다시 눌리지 않게
  e.stopPropagation(); // 복습 중엔 다른 단축키(도구 바꾸기 등) 안 받음
}

/** 시작: all=true 면 일정과 상관없이 모든 테이프 */
export async function openStudy(all = false) {
  if (!S.pdf) return;
  const cards = tapeCards();
  if (!cards.length) { toast('이 문서에 테이프가 없어요 — 외울 곳을 테이프로 가린 뒤 복습해요'); return; }
  let changed = false;
  for (const c of cards) if (!c.s.id) { c.s.id = tid(); syncSnaps(c.s); changed = true; } // 일정을 붙일 이름
  if (changed) annChanged();
  if (!root) build();
  closeCfg();
  const range = getRange();
  const pool = inRange(cards, range);
  const q = queue(pool, { all, newLimit: newLeft(), shuffle: getCfg().shuffle });
  st = { q, done: 0, again: 0, cur: null, shown: false, all, total: q.length, pdf: S.pdf, path: S.path, range };
  paintRange();
  root.hidden = false;
  document.body.classList.add('studying');
  // 복습은 쓰기·지우기만 — 다른 도구(올가미·레이저 등)였으면 마지막 펜으로
  if (!isInkTool(S.tool) && S.tool !== 'eraser' && window.__app && window.__app.setTool) window.__app.setTool(lastInk());
  else if (window.__app && window.__app.setTool) window.__app.setTool(S.tool); // 단추 켜짐 표시 맞춤
  if (!q.length) return finish(pool);
  next();
}
function paintRange() {
  const b = root && root.querySelector('.sd-range');
  if (!b) return;
  const r = getRange();
  b.textContent = `범위: ${rangeText(r)}`;
  b.classList.toggle('on', !!r);
}
// 복습 중에 다른 문서를 열면 복습을 닫음 (카드가 옛 문서 테이프를 가리켜 평가가 사라지고 다음 카드에서 멈추던 것)
on('docloaded', () => { if (st && S.path !== st.path) { dirty.clear(); close(); toast('다른 문서를 열어서 복습을 닫았어요'); } });
const alive = (c) => !!(c && S.ann[c.page] && (S.ann[c.page].strokes || []).includes(c.s));
// 되돌리기 기록(clonePage 는 획을 얕게 복사 — pts 배열은 같음)에도 일정·이름을 넣음: 복습 뒤 되돌리기가 복습 결과를 지우던 것
function syncSnaps(src) { for (const e of [...S.undo, ...S.redo]) for (const a of e.pages ? Object.values(e.pages) : e.ann || []) for (const t of (a && a.strokes) || []) if (t && t !== src && t.pts === src.pts) { t.srs = src.srs; t.id = src.id; } }
function close() {
  if (!root) return;
  if (st && st.done) emit('happy', { what: 'study', n: st.done }); // 별점 부탁 때 (review.mjs)
  stopTimer(); closeCfg();
  flushDirty();
  dropBases(0);
  ndOff(true); // 아이패드: 네이티브 화면을 보기 화면에 돌려줌
  root.hidden = true;
  document.body.classList.remove('studying');
  armInk();
  st = null;
  window.dispatchEvent(new Event('lego-layout')); // 아이패드 게이트·막대 수 다시
  refreshBadge();
}
function counts() {
  const q = st.q;
  const nNew = q.filter((c) => isNew(c.s.srs)).length;
  root.querySelector('.sd-n').textContent = `남은 ${q.length + ((st.wait && st.wait.length) || 0)}${nNew ? ` · 새 카드 ${nNew}` : ''}${st.done ? ` · 끝낸 ${st.done}` : ''}`;
}
async function next() {
  stopTimer();
  resetView();
  ink.strokes = []; ink.mine = []; ink.showMine = false; paintMine(); paintInk();
  // 짧게(1시간 안) 미뤄 둔 테이프 가운데 때가 된 것은 지금 바로 다시 (12/02 사용자: '어려움을 1분으로 해 두고 골라도 1분 뒤에 안 나옴' —
  // 예전엔 '다시'만 이번 복습에 다시 나오고, 어려움·알맞음·쉬움은 간격이 1분이어도 복습을 닫았다 다시 열어야 나왔음)
  if (st.wait && st.wait.length) {
    const now = Date.now(), ready = st.wait.filter((w) => w.due <= now && alive(w.c));
    st.wait = st.wait.filter((w) => w.due > now && alive(w.c));
    if (ready.length) st.q.unshift(...ready.sort((a, b) => a.due - b.due).map((w) => w.c));
  }
  if (!st.q.length) return st.wait && st.wait.length ? waitSoon() : finish();
  st.cur = st.q[0];
  ndCard++; // 새 카드: 네이티브 보기 위치도 처음(1배)으로
  st.shown = false; st.allOpen = false; paintAllBtn();
  counts();
  const hint = root.querySelector('.sd-hint');
  // 아이패드에서 키보드를 안 쓰면 '스페이스' 안내는 빼고 (11/21 사용감 점검)
  hint.textContent = touchOnly() ? '손가락으로 터치 — 정답 보기 · 펜으로는 답을 써 보세요' : '손가락으로 터치하거나 스페이스 — 정답 보기 · 펜으로는 답을 써 보세요';
  hint.hidden = false;
  root.querySelector('.sd-card').classList.remove('shown');
  const foot = root.querySelector('.sd-foot');
  foot.replaceChildren();
  const b = el('button', 'sd-show', '정답 보기'); b.type = 'button';
  b.appendChild(el('small', '', '스페이스'));
  b.onclick = () => reveal();
  foot.appendChild(b);
  const cur = st.cur;
  await draw(cur, false);
  if (!st || st.cur !== cur || st.shown) return; // 그 사이 다음 카드로 넘어갔거나 이미 정답을 봄
  startTimer();
}
/** 정답을 본 뒤: 이 쪽의 다른 테이프도 모두 떼어 보기 (11/30 사용자 요청) — 보기만 바꾸고 문서의 테이프 상태·복습 기록은 안 건드림 */
function otherTapes(c) { return ((S.ann[c.page] && S.ann[c.page].strokes) || []).some((x) => x.tool === 'tape' && x !== c.s); }
function paintAllBtn() {
  const b = root && root.querySelector('.sd-tl[data-t=allt]');
  if (!b) return;
  b.hidden = !(st && st.cur && st.shown && otherTapes(st.cur));
  b.textContent = st && st.allOpen ? '다시 붙이기' : '모두 떼기'; // (12/08) 짧게 — 좁은 세로 화면에서 머리줄이 넘쳤음
  b.classList.toggle('on', !!(st && st.allOpen));
  b.setAttribute('aria-pressed', String(!!(st && st.allOpen)));
}
async function toggleAll() {
  if (!st || !st.cur || !st.shown) return;
  st.allOpen = !st.allOpen;
  paintAllBtn();
  await draw(st.cur, true, view.zr);
}
async function reveal(timedOut = false) {
  if (!st || !st.cur || st.shown) return;
  stopTimer(timedOut);
  st.shown = true;
  // 정답 보기 전에 쓴 답은 치워 둠 — 테이프 위에 쓴 필기가 정답을 가리던 것 (11/19)
  if (ink.strokes.length) { ink.mine = ink.strokes; ink.strokes = []; ink.showMine = false; paintMine(); paintInk(); }
  root.querySelector('.sd-hint').hidden = true;
  root.querySelector('.sd-card').classList.add('shown');
  paintAllBtn();
  const cur = st.cur;
  await draw(cur, true, view.zr);
  if (!st || st.cur !== cur) return;
  const foot = root.querySelector('.sd-foot');
  foot.replaceChildren();
  const now = Date.now();
  for (const [r, name] of RATINGS) {
    const b = el('button', 'sd-r sd-r' + r); b.type = 'button'; b.dataset.r = String(r);
    b.append(el('small', '', preview(st.cur.s.srs, r, now, getCfg())), el('b', '', name), el('i', '', String(r)));
    b.onclick = () => rate(r);
    foot.appendChild(b);
  }
}
// (12/02 끊김) 평가할 때마다 바로 '판서 바뀜'을 알리면 뒤에 가려진 보기 화면이 그 쪽을 다시 그리고 저장까지 해서 다음 카드가 늦게 뜸
// → 다음 카드를 먼저 띄우고, 바뀐 쪽은 모아서 잠깐 뒤(0.7초 쉬면)·복습을 닫을 때·앱이 뒤로 갈 때 한 번에 알림
const dirty = new Set();
let dirtyT = 0;
function flushDirty() { clearTimeout(dirtyT); dirtyT = 0; if (!dirty.size) return; const ps = [...dirty].filter((p) => S.ann[p]); dirty.clear(); if (ps.length) annChanged(ps); }
function markDirty(p) { dirty.add(p); clearTimeout(dirtyT); dirtyT = setTimeout(flushDirty, 700); }
document.addEventListener('visibilitychange', () => { if (document.hidden) flushDirty(); });
window.addEventListener('pagehide', flushDirty);
function rate(r) {
  if (!st || !st.cur || !st.shown) return;
  const c = st.cur;
  // 플랜 맛보기(무료: 하루 10장): 다 쓰면 이 장까지 매기고 닫음
  const P = window.__plan, trial = P && P.trialLeft('study') !== Infinity;
  if (trial && P.trialLeft('study') <= 0) { close(); P.dialog('study'); return; }
  if (trial) P.useTrial('study', 1);
  if (!alive(c)) { close(); toast('이 테이프가 바뀌어서 복습을 닫았어요 — 다시 열어 주세요', true); return; }
  if (!st.all && isNew(c.s.srs)) bumpNew();
  c.s.srs = schedule(c.s.srs, r, Date.now(), getCfg());
  syncSnaps(c.s);
  markDirty(c.page);
  st.q.shift();
  if (r === 1) { st.q.push(c); st.again++; } // 다시: 이번 복습 끝에 한 번 더
  else if (c.s.srs.due - Date.now() <= SOON) { (st.wait = st.wait || []).push({ c, due: c.s.srs.due }); } // 1시간 안에 다시 볼 테이프: 이번 복습 안에서 그때 다시 나옴
  else st.done++;
  next();
}
const SOON = 60 * 6e4;
/** 남은 것이 '조금 뒤 다시 볼 테이프'뿐일 때: 남은 시간을 보여 주며 기다렸다가 때가 되면 이어서. [지금 보기]로 바로 볼 수도 있음 */
function waitSoon() {
  stopTimer();
  ndOff(false);
  const mine = st;
  { const ab = root.querySelector('.sd-tl[data-t=allt]'); if (ab) ab.hidden = true; }
  const foot = root.querySelector('.sd-foot');
  foot.replaceChildren();
  root.querySelector('.sd-hint').hidden = true;
  const cv = root.querySelector('.sd-pgc');
  cv.width = cv.height = 1; cv.style.width = cv.style.height = '1px';
  sizeInk(1, 1);
  root.querySelector('.sd-n').textContent = '';
  const msg = el('div', 'sd-done');
  const b = el('b', '', ''), p = el('p', '', '');
  const go = el('button', 'sd-show', '지금 보기'); go.type = 'button';
  const x = el('button', 'sd-show sd-ghost', '닫기'); x.type = 'button'; x.onclick = close;
  msg.append(b, p, go, x); foot.appendChild(msg);
  const cont = (force) => {
    if (st !== mine) return clearInterval(t);
    const now = Date.now(), first = Math.min(...st.wait.map((w) => w.due));
    if (force || first <= now) { clearInterval(t); if (force) for (const w of st.wait) w.due = Math.min(w.due, now); next(); return; }
    const sec = Math.ceil((first - now) / 1000);
    b.textContent = sec >= 90 ? `${Math.round(sec / 60)}분 뒤에 다시 나와요` : `${sec}초 뒤에 다시 나와요`;
    p.textContent = `조금 뒤 다시 볼 테이프 ${st.wait.length}장 — 기다리면 이어서 나옵니다`;
  };
  const t = setInterval(() => cont(false), 1000);
  go.onclick = () => cont(true);
  cont(false);
}
function finish(cards) {
  stopTimer();
  ndOff(false);
  { const ab = root.querySelector('.sd-tl[data-t=allt]'); if (ab) ab.hidden = true; }
  const foot = root.querySelector('.sd-foot');
  foot.replaceChildren();
  root.querySelector('.sd-hint').hidden = true;
  const all = cards || inRange(tapeCards(), st ? st.range : getRange()); // 고른 범위 안에서만 다음 복습 때
  const now = Date.now();
  const nextDue = all.filter((c) => !isNew(c.s.srs)).map((c) => c.s.srs.due).filter((d) => d > now).sort((a, b) => a - b)[0];
  const cv = root.querySelector('.sd-pgc');
  cv.width = cv.height = 1; cv.style.width = cv.style.height = '1px';
  sizeInk(1, 1);
  root.querySelector('.sd-n').textContent = '';
  armInk();
  const msg = el('div', 'sd-done');
  const rg = getRange();
  msg.append(el('b', '', st && st.done ? `오늘 복습 끝 (${st.done}장)` : rg ? `고른 범위(${rangeText(rg)})에 오늘 복습할 테이프가 없어요` : '오늘 복습할 테이프가 없어요'),
    el('p', '', nextDue ? `다음 복습: ${fmtGap(nextDue - now)} 뒤` : `테이프 ${all.length}장`));
  const again = el('button', 'sd-show', rg ? '범위 전부 다시 보기' : '전부 다시 보기'); again.type = 'button';
  again.onclick = () => openStudy(true);
  const x = el('button', 'sd-show sd-ghost', '닫기'); x.type = 'button'; x.onclick = close;
  msg.append(again, x);
  foot.appendChild(msg);
}

/** 카드 그리기: 쪽 전체를 보여 주고, 물어보는 테이프만 다른 색 + 둘레 표시 (다른 테이프는 그대로 붙어 있음). 정답 보기 → 그 테이프만 뗌 */
const ASK = '#FF6A2B'; // 물어보는 테이프 색 (다른 테이프와 구별)
/** 카드 위 테이프·물어보는 자리 둘레·물음표 그리기. W·H = 쪽 전체 화소, ox·oy = 이 캔버스가 쪽의 어디부터인지 (확대해 보이는 부분만 다시 그릴 때) */
/** 카드에 보일 획: 물어보는 테이프는 주황 민무늬(정답 보면 떼짐), 다른 테이프는 열어 둔 것도 붙인 채로 (그림의 다른 이름표가 미리 보이지 않게) */
function cardStrokes(c, shown) {
  return (S.ann[c.page].strokes || []).map((s) => (s === c.s ? { ...s, open: shown, color: shown ? s.color : ASK, pat: shown ? s.pat : 'plain', ta: shown ? s.ta : 1 } : s.tool === 'tape' && (shown && st && st.allOpen) ? { ...s, open: true } : s.tool === 'tape' && s.open ? { ...s, open: false } : s));
}
function paintCard(ctx, c, shown, W, H, ox, oy, dpr) {
  const b = c.box;
  const map = (x, y) => [x * W - ox, y * H - oy];
  drawStrokes(ctx, cardStrokes(c, shown), map, Math.hypot(W, H));
  // 둘레 표시: 물어보는 자리 (정답을 보면 초록)
  const tw = Math.max(c.s.w || 0.02, 0.01) * Math.hypot(W, H);
  const [ax, ay] = map(b.x0, b.y0), [bx, by] = map(b.x1, b.y1);
  const pad = tw * 0.55 + 4 * dpr;
  ctx.save();
  ctx.lineWidth = 3 * dpr;
  ctx.strokeStyle = shown ? 'rgba(18, 160, 110, .95)' : ASK;
  if (!shown) ctx.setLineDash([8 * dpr, 5 * dpr]);
  const rx = ax - pad, ry = ay - pad, rw = bx - ax + 2 * pad, rh = by - ay + 2 * pad, rr = Math.min(12 * dpr, rh / 2);
  ctx.beginPath(); ctx.moveTo(rx + rr, ry); ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, rr); ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, rr); ctx.arcTo(rx, ry + rh, rx, ry, rr); ctx.arcTo(rx, ry, rx + rw, ry, rr); ctx.closePath(); ctx.stroke();
  // 물음표 표
  if (!shown) {
    const r = 11 * dpr, cx = rx + rw, cy = ry;
    ctx.setLineDash([]); ctx.fillStyle = ASK; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 ${14 * dpr}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', cx, cy + dpr);
  }
  ctx.restore();
}
/** 확대해 보는 중: 카드 전체 그림은 화소 한도(1600만) 때문에 흐려짐 → 화면에 보이는 부분만 화면 해상도로 다시 그려 위에 덮음 (11/13) */
let sharpGen = 0;
async function sharpView() {
  const v = root && root.querySelector('.sd-pgv');
  if (!v) return;
  const gen = ++sharpGen;
  const c = st && st.cur, card = root.querySelector('.sd-pgc'), body = root.querySelector('.sd-body');
  if (!c || !alive(c) || view.z < 1.3 || pinch.on) { v.hidden = true; return; }
  const br = body.getBoundingClientRect(), r = card.getBoundingClientRect();
  const L = Math.max(br.left, r.left), T = Math.max(br.top, r.top), R = Math.min(br.right, r.right), B = Math.min(br.bottom, r.bottom);
  if (R - L < 4 || B - T < 4) { v.hidden = true; return; }
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const size = S.sizes[c.page];
  const W = r.width * dpr, H = r.height * dpr; // 쪽 전체를 지금 화면 크기로 그렸을 때의 화소
  const ox = (L - r.left) * dpr, oy = (T - r.top) * dpr, w = Math.round((R - L) * dpr), h = Math.round((B - T) * dpr);
  const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
  const page = await S.pdf.getPage(c.page + 1);
  if (gen !== sharpGen) return;
  try { await renderPage(page, tmp, W / size.w, { offsetX: -ox, offsetY: -oy }).promise; } catch { return; }
  if (gen !== sharpGen || !st || st.cur !== c) return;
  paintCard(tmp.getContext('2d'), c, st.shown, W, H, ox, oy, dpr * view.z);
  v.width = w; v.height = h;
  v.style.left = (L - br.left) + 'px'; v.style.top = (T - br.top) + 'px';
  v.style.width = (R - L) + 'px'; v.style.height = (B - T) + 'px';
  v.getContext('2d').drawImage(tmp, 0, 0);
  v.hidden = false;
}
let sharpT2 = 0;
/** 확대·옮기기가 바뀌면 덮은 그림은 바로 숨기고, 멈춘 뒤 다시 */
function sharpSoon() {
  const v = root && root.querySelector('.sd-pgv');
  if (v && !v.hidden) v.hidden = true;
  sharpGen++;
  clearTimeout(sharpT2);
  sharpT2 = setTimeout(sharpView, 250);
}
// 그려 둔 쪽 그림 (테이프·필기 없이 쪽만). 열쇠 = 문서판:쪽:크기. 두 장까지(지금 카드 + 다음 카드), 큰 그림(800만 화소 넘음)은 한 장만
const bases = new Map();
function dropBases(keep = 0) {
  while (bases.size > keep) { const [k0, v0] = bases.entries().next().value; bases.delete(k0); Promise.resolve(v0).then((cv) => { if (cv) cv.width = cv.height = 0; }, () => {}); }
}
function pageBase(pi, W, H, scale, pri = 0) {
  const key = `${S.docVersion}:${pi}:${W}x${H}`;
  if (bases.has(key)) { const v = bases.get(key); bases.delete(key); bases.set(key, v); return v; } // 방금 쓴 것을 뒤로
  const p = (async () => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    let ok = false;
    // 아이패드·맥: 기기 엔진이 그린 그림(화면 스레드 밖, 스캔본이 훨씬 빠름). 안 되면 pdf.js
    try {
      const { pageBitmap } = await import('./viewer.mjs');
      const bmp = await pageBitmap(pi, scale, { pri });
      if (bmp) { const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(bmp, 0, 0, W, H); if (bmp.close) bmp.close(); ok = true; }
    } catch {}
    if (!ok) { try { const page = await S.pdf.getPage(pi + 1); await renderPage(page, cv, scale).promise; } catch {} }
    return cv;
  })();
  dropBases(W * H > 8e6 ? 0 : 1);
  bases.set(key, p);
  p.catch(() => bases.delete(key));
  return p;
}
/** 다음 카드가 다른 쪽이면 그 쪽 그림을 미리 그려 둠 (평가를 누르자마자 바로 뜨게) */
function warmNext(c, scale) {
  const nx = st && st.q && st.q.find((x) => x !== c);
  if (!nx || nx.page === c.page || !S.sizes[nx.page]) return;
  const a = S.sizes[c.page], b2 = S.sizes[nx.page];
  if (Math.abs(a.w - b2.w) > 0.5 || Math.abs(a.h - b2.h) > 0.5) return; // 쪽 크기가 다르면 배율이 달라 맞지 않음 — 그때 그림
  const W = Math.round(b2.w * scale), H = Math.round(b2.h * scale);
  if (W * H > 8e6) return;
  const gen = draw.gen;
  setTimeout(() => { if (st && draw.gen === gen) pageBase(nx.page, W, H, scale, 1); }, 60);
}
async function draw(c, shown, zr = 1) {
  if (!alive(c)) return;
  if (ndStudyOn()) return ndDraw(c, shown);
  const cv = root.querySelector('.sd-pgc');
  const body = root.querySelector('.sd-body');
  const size = S.sizes[c.page];
  const b = c.box;
  const maxW = Math.max(200, body.clientWidth - 40), maxH = Math.max(160, body.clientHeight - 40);
  const k = Math.min(maxW / size.w, maxH / size.h, 4); // css px / pt
  // 확대해 보는 중이면 그 배율만큼 더 촘촘히 (그림 크기 한도 1600만 화소)
  const dpr = Math.min(3, window.devicePixelRatio || 1) * Math.max(1, Math.min(zr, Math.sqrt(16e6 / Math.max(1, size.w * size.h * k * k * Math.min(3, window.devicePixelRatio || 1) ** 2))));
  const scale = k * dpr;
  view.res = dpr;
  const gen = (draw.gen = (draw.gen || 0) + 1);
  const W = Math.round(size.w * scale), H = Math.round(size.h * scale);
  // (12/02 끊김) 쪽 그림은 한 번 그려 두고 다시 씀: 예전엔 카드를 낼 때도, 정답을 볼 때도, 테이프를 다 뗄 때도 쪽 전체를 처음부터 다시 그려서
  // (큰 스캔 쪽은 0.3~2초) 누를 때마다 멈칫했음. 이제 같은 쪽·같은 크기면 그려 둔 그림 위에 테이프만 다시 얹음
  const base = await pageBase(c.page, W, H, scale);
  if (gen !== draw.gen || !base) return;
  cv.width = W; cv.height = H;
  cv.style.width = Math.round(W / dpr) + 'px'; cv.style.height = Math.round(H / dpr) + 'px';
  const ctx = cv.getContext('2d');
  ctx.drawImage(base, 0, 0);
  paintCard(ctx, c, shown, W, H, 0, 0, dpr);
  warmNext(c, scale);
  sizeInk(Math.round(W / dpr), Math.round(H / dpr));
  sharpSoon(); // 확대 중이면 보이는 부분도 새 그림(정답 보기 등)으로
  const pg = root.querySelector('.sd-pg'); if (pg) pg.textContent = `${c.page + 1}쪽`;
}

// ---------- 아이패드: 카드도 보기 화면처럼 기기 쪽(DocView — UIScrollView·타일)이 그리고 확대·끌기 (12/03) ----------
// 예전엔 웹이 카드마다 쪽 그림(캔버스)을 만들고 확대도 CSS 로 키운 뒤 다시 그려서, 보기 화면보다 뜨고 끊겼음.
// 이제 보기 화면·수업 모드(한 문제씩)와 같은 구조: 쪽·테이프는 네이티브가 그리고, 웹 카드는 투명한 채 펜 입력·물어보는 자리 표시만 맡아 네이티브 보기 위치를 비춤
const ndStudyOn = () => ND() && !!st && !!root && !root.hidden;
const FULL = { x: 0, y: 0, w: 1, h: 1 };
let ndKey = '', ndGeo = null, ndGen = 0, ndCard = 0, ndLaidCard = -1;
/** 카드(쪽 전체)를 몸통 칸 가운데에 맞춘 크기·자리 (웹 그리기와 같은 계산) */
function cardGeo(page) {
  const body = root.querySelector('.sd-body'), size = S.sizes[page];
  const bw = body.clientWidth, bh = body.clientHeight;
  const k = Math.min(Math.max(200, bw - 40) / size.w, Math.max(160, bh - 40) / size.h, 4);
  const cw = Math.round(size.w * k), ch = Math.round(size.h * k);
  return { bw, bh, cw, ch, ox: Math.round((bw - cw) / 2), oy: Math.round((bh - ch) / 2) };
}
function ndOps(c, shown, g) {
  return itemOps({ strokes: cardStrokes(c, shown), covers: [], W: -(g.cw * 1000 + 3), H: g.ch, map: (x, y) => [g.ox + x * g.cw, g.oy + y * g.ch], diag: Math.hypot(g.cw, g.ch) });
}
/** 물어보는 자리 둘레·물음표: 카드 안의 투명한 상자 (카드와 같이 확대·이동) */
function paintRing(c, shown, g) {
  const r = root.querySelector('.sd-ring');
  if (!r) return;
  if (!c || !g) { r.hidden = true; return; }
  const b = c.box, tw = Math.max(c.s.w || 0.02, 0.01) * Math.hypot(g.cw, g.ch), pad = tw * 0.55 + 4;
  Object.assign(r.style, { left: (b.x0 * g.cw - pad) + 'px', top: (b.y0 * g.ch - pad) + 'px', width: ((b.x1 - b.x0) * g.cw + 2 * pad) + 'px', height: ((b.y1 - b.y0) * g.ch + 2 * pad) + 'px' });
  r.classList.toggle('shown', !!shown);
  r.hidden = false;
}
async function ndDraw(c, shown) {
  const gen = ++ndGen;
  draw.gen = (draw.gen || 0) + 1;
  const card = root.querySelector('.sd-card'), cv = root.querySelector('.sd-pgc'), body = root.querySelector('.sd-body');
  const g0 = cardGeo(c.page);
  // 웹 카드는 크기만 (쪽 그림 없음 — 네이티브가 그림). 펜 입력·필기 칸은 그 크기로
  if (cv.width !== 1 || cv.height !== 1) { cv.width = 1; cv.height = 1; }
  cv.style.width = g0.cw + 'px'; cv.style.height = g0.ch + 'px';
  view.res = Math.min(3, window.devicePixelRatio || 1);
  sizeInk(g0.cw, g0.ch);
  const g = { ...g0, ox: card.offsetLeft, oy: card.offsetTop }; // (transform 은 offset 에 안 들어감)
  ndGeo = g;
  // 다음 카드의 쪽도 화면 밖 칸으로 미리 (넘기자마자 흐린 그림·판서가 깔려 있게 — 수업 모드 한 문제씩과 같음)
  const nx = st.q.find((x) => x !== c && alive(x));
  const gn = nx && nx.page !== c.page && S.sizes[nx.page] ? cardGeo(nx.page) : null;
  const items = [{ id: 'sd', page: c.page, crop: FULL, frame: { x: 0, y: 0, w: g.bw, h: g.bh }, pdf: { x: g.ox, y: g.oy, w: g.cw, h: g.ch } }];
  if (gn) items.push({ id: 'sdn', page: nx.page, crop: FULL, frame: { x: -10 * g.bw, y: 0, w: g.bw, h: g.bh }, pdf: { x: gn.ox, y: gn.oy, w: gn.cw, h: gn.ch } });
  const key = JSON.stringify([S.docVersion, ndCard, items]);
  if (key !== ndKey) {
    ndKey = key;
    // 같은 카드를 다시 배치할 때(카드 칸 크기 바뀜 등)는 확대·위치 그대로 — 새 카드만 1배로 (12/08 '테이프 모두 떼기 하면 확대가 풀림')
    const same = ndLaidCard === ndCard;
    ndLaidCard = ndCard;
    await ndLayout('study', body, items, g.bw, g.bh, { minZoom: 1, maxZoom: 6, keep: same });
    if (gen !== ndGen || !ndStudyOn()) return;
  }
  ndInk('sd', ndOps(c, shown, g), false);
  if (gn) ndInk('sdn', ndOps(nx, false, gn), false);
  paintRing(c, shown, g);
  const pg = root.querySelector('.sd-pg'); if (pg) pg.textContent = `${c.page + 1}쪽`;
  if (!root.classList.contains('ndstudy')) {
    // 웹 바탕을 투명하게 바꾸는 것은 네이티브 배치·판서가 닿은 뒤에 (먼저 바꾸면 그 사이 보기 화면 쪽이 비쳐 보임)
    const go = () => { if (gen === ndGen && ndStudyOn()) { root.classList.add('ndstudy'); ndGate(); } };
    ndSettled().then(go, go);
  } else ndGate();
}
/** 카드 칸 크기가 바뀌면(돌리기·머리줄·아랫줄) 네이티브 카드도 새 자리로 — 예전엔 다음 카드까지 옛 자리에 남아 글자가 밀려 보였음 (12/08 세로모드) */
let relayT = 0;
function ndRelayoutSoon() {
  if (!ndStudyOn() || !ndGeo || !st || !st.cur) return;
  clearTimeout(relayT);
  relayT = setTimeout(() => {
    if (!ndStudyOn() || !ndGeo || !st || !st.cur) return;
    const body = root.querySelector('.sd-body');
    if (body.clientWidth === ndGeo.bw && body.clientHeight === ndGeo.bh) return;
    ndDraw(st.cur, st.shown);
  }, 120);
}
/** 카드가 없는 화면(오늘 복습 끝·기다리는 중)이나 닫을 때: 네이티브 카드 치움 */
function ndOff(resume) {
  ndGen++; ndKey = ''; ndGeo = null; ndLaidCard = -1;
  if (!root) return;
  const was = root.classList.contains('ndstudy') || nd.owner === 'study';
  root.classList.remove('ndstudy');
  paintRing(null);
  if (!ND() || !was) return;
  if (resume) import('./viewer.mjs').then((m) => m.ndViewerResume && m.ndViewerResume()).catch(() => {});
  else ndVisible(false);
}
ndRegister('study', {
  onView(v) {
    if (!ndStudyOn() || !ndGeo) return;
    // 네이티브 내용 좌표 p → 화면 p·zoom + t. 웹 카드는 (ox, oy) 에 놓여 translate·scale(원점 왼쪽 위)로 비춤
    const was = view.z > 1.01;
    view.z = v.zoom; view.x = ndGeo.ox * (v.zoom - 1) + v.tx; view.y = ndGeo.oy * (v.zoom - 1) + v.ty;
    applyView();
    if (was !== view.z > 1.01) ndGate(); // 확대하면 한 손가락 끌기, 원래 크기면 터치 = 정답 보기
  },
  resync() { if (ndStudyOn() && st.cur && ndGeo) ndInk('sd', ndOps(st.cur, st.shown, ndGeo), false); },
});

// ---------- 카드 위에 필기 (답 써 보기 — 문서에는 안 남음, 다음 카드로 가면 지워짐) ----------
// 펜슬·마우스로 쓰고, 손가락 터치는 정답 보기 (설정 '손가락으로도 쓰기'를 켜면 손가락도 씀)
// 11/09: 보기 화면과 같은 필기 모델(captureStroke·drawStrokes) — 필압·만년필/붓펜 종류·굵기·색·형광펜, 아이패드는 네이티브 선(지연 없음),
//        그리고 멈추면 도형, 지우개도 같은 방식(부분 지우기 설정 따름). 예전엔 굵기 고정 선을 움직일 때마다 다시 그려 필기감이 나빴음
const ink = { strokes: [], mine: [], showMine: false, lastDraw: 0, w: 1, h: 1 };
/** '내 답' 단추: 정답 보기 전에 쓴 필기가 있을 때만 */
function paintMine() {
  const b = root && root.querySelector('.sd-tl[data-t=mine]');
  if (!b) return;
  b.hidden = !ink.mine.length;
  b.classList.toggle('on', ink.showMine);
  b.setAttribute('aria-pressed', String(ink.showMine));
}
const fingerDraws = () => !!INK.fingerDraw;
const inkDpr = () => view.res || Math.min(3, window.devicePixelRatio || 1);
function sizeInk(w, h) {
  if (!root) return;
  const dpr = inkDpr();
  ink.w = w; ink.h = h;
  // .sd-ink = 펜을 받는 칸(그림 없음), .sd-live = 쓰는 중인 선(맥·윈도우), 다 쓴 필기는 .sd-inkv (화면 해상도 그대로 — paintInk)
  for (const c of root.querySelectorAll('.sd-ink, .sd-live')) {
    const live = c.classList.contains('sd-live');
    c.width = live ? Math.max(1, Math.round(w * dpr)) : 1; c.height = live ? Math.max(1, Math.round(h * dpr)) : 1;
    c.style.width = w + 'px'; c.style.height = h + 'px';
  }
  paintInk();
  armInk();
}
// 카드 = 쪽 전체 → 점은 쪽 비율(0~1), 굵기 기준은 그 쪽의 대각선 (보기 화면에서 쓴 것과 같은 굵기로 보임)
const inkMap = () => { const k = inkDpr(); return (x, y) => [x * ink.w * k, y * ink.h * k]; };
const inkDiag = () => Math.hypot(ink.w, ink.h) * inkDpr();
/** 다 쓴 필기 그리기. 카드(쪽 그림)는 확대하면 화소 한도 때문에 흐려지지만, 필기는 선이라 화면 해상도로 다시 그릴 수 있음
 *  → 카드 안이 아니라 화면에 고정된 칸(.sd-inkv)에, 지금 카드가 보이는 자리·크기에 맞춰 그림 (확대해도 보기 화면처럼 또렷) */
let paintT = 0;
function paintInk() {
  const c = root && root.querySelector('.sd-inkv'), card = root && root.querySelector('.sd-ink'), body = root && root.querySelector('.sd-body');
  if (!c || !card || !body) return;
  const br = body.getBoundingClientRect(), r = card.getBoundingClientRect();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = Math.max(1, Math.round(br.width * dpr)), H = Math.max(1, Math.round(br.height * dpr));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
  const all = ink.showMine && ink.mine.length ? [...ink.mine, ...ink.strokes] : ink.strokes;
  if (!all.length || r.width < 2) return;
  const ox = (r.left - br.left) * dpr, oy = (r.top - br.top) * dpr, kw = r.width * dpr, kh = r.height * dpr;
  x.save();
  x.beginPath(); x.rect(ox, oy, kw, kh); x.clip(); // 카드 밖으로는 안 나가게
  drawStrokes(x, all, (px, py) => [ox + px * kw, oy + py * kh], Math.hypot(kw, kh));
  x.restore();
}
/** 카드가 움직이는 동안(확대·옮기기)은 한 화면 주기에 한 번만 */
function paintInkSoon() { if (paintT) return; paintT = requestAnimationFrame(() => { paintT = 0; paintInk(); }); }
function setupInk() {
  const c = root.querySelector('.sd-ink'), lc = root.querySelector('.sd-live');
  // 펜슬로 쓸 때 화면이 밀리거나 확대되지 않게
  c.addEventListener('touchstart', (e) => {
    if ([...e.changedTouches].some((t) => t.touchType === 'stylus') || fingerDraws()) { if (e.cancelable) e.preventDefault(); }
  }, { passive: false });
  c.addEventListener('pointerdown', (e) => {
    if (!st || !st.cur) return;
    const draws = e.pointerType === 'pen' || e.pointerType === 'mouse' || fingerDraws();
    if (!draws || (e.pointerType === 'mouse' && e.button !== 0)) return; // 손가락: 터치 = 정답 보기 (click 으로)
    e.preventDefault();
    e.stopPropagation();
    const r = c.getBoundingClientRect();
    const toNorm = (ev) => [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height];
    const aspect = ink.h / Math.max(1, ink.w);
    if (pinch.on) return; // 두 손가락 확대 중
    if (S.tool === 'eraser') {
      const rad = ERASER_SIZES[INK.eraserSize] * Math.max(0.6, Math.min(2, 1.5 / view.z));
      captureErase({
        el: c, e, toNorm, aspect, radius: rad, cursorPx: rad * r.width,
        get: () => ink.strokes, set: (v) => { ink.strokes = v; },
        redraw: paintInk,
        onEnd: () => { ink.lastDraw = Date.now(); },
      });
      return;
    }
    // 보기 화면에서 고른 쓰기 도구(펜·형광펜·함수·테이프)·색·굵기 그대로
    const tool = isInkTool(S.tool) ? S.tool : lastInk();
    const color = tool === 'hl' ? S.hlColor : tool === 'tape' ? S.tapeColor : S.penColor || '#1d1d1f';
    const w = tool === 'hl' ? INK.hlW[S.hlSize] : tool === 'tape' ? INK.tapeW[S.tapeSize] : INK.penW[S.penSize];
    const lctx = lc.getContext('2d');
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    const clear = () => lctx.clearRect(0, 0, lc.width, lc.height);
    ink.lastDraw = Date.now();
    captureStroke({
      el: c, e, tool, color, w, toNorm, aspect, clip: true,
      list: () => ink.strokes,
      live: { ctx: lctx, map: inkMap(), diag: inkDiag(), clear, remove: clear },
      // 손가락 터치(손가락으로 쓰기 켬)은 정답 보기, 펜 터치는 점
      onTap: (_p, o = {}) => {
        if (o.pen || e.pointerType === 'pen') return false; // 펜슬 터치 = 점
        clear(); // 마우스·손가락 터치 = 정답 보기 (예전처럼)
        ink.lastDraw = 0;
        if (st && !st.shown) reveal();
        return true;
      },
      onDone: (stroke) => {
        clear();
        ink.strokes = [...ink.strokes, stroke];
        ink.lastDraw = Date.now();
        paintInk();
      },
    });
  }, true);
}

// ---------- 카드 확대 (11/09): 두 손가락 벌리기·오므리기, 확대한 채 한 손가락으로 옮기기, 맥은 ⌘/트랙패드 핀치(ctrl+휠)
// 카드(쪽 그림 + 필기 칸)를 통째로 CSS 로 키우고, 손을 떼면 그 배율로 쪽 그림·필기 칸을 다시 선명하게 그림
const view = { z: 1, x: 0, y: 0, res: 0, zr: 1 };
const pinch = { on: false, pts: new Map(), z0: 1, x0: 0, y0: 0, d0: 1, m0: [0, 0], base: [0, 0], pan: null, moved: false };
let sharpT = 0;
function applyView() {
  const card = root && root.querySelector('.sd-card');
  if (!card) return;
  card.style.transformOrigin = '0 0';
  card.style.transform = view.z === 1 && !view.x && !view.y ? '' : `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  armInk();
  paintInkSoon();
  if (!root.classList.contains('ndstudy')) sharpSoon();
}
function resetView() { view.z = 1; view.x = 0; view.y = 0; view.zr = 1; view.res = 0; pinch.pts.clear(); pinch.on = false; applyView(); }
/** 카드 원래 자리(확대 전 왼쪽 위, 화면 좌표) */
function cardBase() { const r = root.querySelector('.sd-card').getBoundingClientRect(); return [r.left - view.x, r.top - view.y]; }
function zoomAt(z, mx, my, base) {
  const [bx, by] = base || cardBase();
  const nz = Math.max(1, Math.min(6, z));
  const px = (mx - bx - view.x) / view.z, py = (my - by - view.y) / view.z; // 카드 안 점 (확대 전 px)
  view.z = nz;
  view.x = nz === 1 ? 0 : mx - bx - px * nz; view.y = nz === 1 ? 0 : my - by - py * nz;
  clampView(); applyView(); sharpLater();
}
function clampView() {
  if (view.z <= 1) { view.x = view.y = 0; return; }
  const card = root.querySelector('.sd-card'), body = root.querySelector('.sd-body');
  const w = card.offsetWidth * view.z, h = card.offsetHeight * view.z, br = body.getBoundingClientRect(), [bx, by] = cardBase();
  // 카드가 화면 밖으로 다 나가지 않게: 카드 가장자리가 화면 안쪽 80px 까지만
  const minX = br.left + 80 - bx - w, maxX = br.right - 80 - bx, minY = br.top + 80 - by - h, maxY = br.bottom - 80 - by;
  view.x = Math.max(minX, Math.min(maxX, view.x)); view.y = Math.max(minY, Math.min(maxY, view.y));
}
/** 손을 뗀 뒤 그 배율로 다시 선명하게 (확대가 1.3배 넘게 바뀌었을 때만) */
function sharpLater() {
  clearTimeout(sharpT);
  sharpT = setTimeout(async () => {
    if (!st || !st.cur || pinch.on) return;
    const want = view.z > 1.25 ? Math.min(4, view.z) : 1;
    if (Math.abs(want - view.zr) / Math.max(want, view.zr) < 0.25) return;
    view.zr = want;
    const keep = ink.strokes;
    await draw(st.cur, st.shown, want);
    ink.strokes = keep; paintInk();
  }, 280);
}
function setupZoom() {
  const body = root.querySelector('.sd-body');
  body.style.touchAction = 'none';
  const mid = () => { const a = [...pinch.pts.values()]; return [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2, Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1])]; };
  const ndz = () => root.classList.contains('ndstudy'); // 아이패드 네이티브 카드: 확대·끌기는 네이티브가
  body.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !st || !st.cur || ndz()) return;
    pinch.pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.pts.size === 2) {
      // 두 번째 손가락: 확대 시작 (첫 손가락으로 쓰던 획은 버림)
      for (const id of pinch.pts.keys()) abortStroke(id);
      const [mx, my, d] = mid();
      Object.assign(pinch, { on: true, z0: view.z, d0: Math.max(10, d), m0: [mx, my], base: cardBase(), x0: view.x, y0: view.y, pan: null });
      ink.lastDraw = Date.now(); // 손을 뗄 때 정답 보기로 안 넘어가게
      e.preventDefault(); e.stopPropagation();
    } else if (pinch.pts.size === 1 && view.z > 1 && !fingerDraws()) {
      pinch.pan = { x: e.clientX, y: e.clientY, x0: view.x, y0: view.y }; pinch.moved = false;
    }
  }, true);
  body.addEventListener('pointermove', (e) => {
    if (!pinch.pts.has(e.pointerId)) return;
    pinch.pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.on && pinch.pts.size >= 2) {
      const [mx, my, d] = mid();
      const z = Math.max(1, Math.min(6, pinch.z0 * d / pinch.d0));
      const [bx, by] = pinch.base;
      const px = (pinch.m0[0] - bx - pinch.x0) / pinch.z0, py = (pinch.m0[1] - by - pinch.y0) / pinch.z0;
      view.z = z; view.x = z === 1 ? 0 : mx - bx - px * z; view.y = z === 1 ? 0 : my - by - py * z;
      clampView(); applyView();
      e.preventDefault(); e.stopPropagation();
    } else if (pinch.pan) {
      const dx = e.clientX - pinch.pan.x, dy = e.clientY - pinch.pan.y;
      if (!pinch.moved && Math.hypot(dx, dy) < 8) return;
      pinch.moved = true; ink.lastDraw = Date.now();
      view.x = pinch.pan.x0 + dx; view.y = pinch.pan.y0 + dy; clampView(); applyView();
      e.preventDefault(); e.stopPropagation();
    }
  }, true);
  const up = (e) => {
    if (!pinch.pts.has(e.pointerId)) return;
    pinch.pts.delete(e.pointerId);
    if (pinch.on && pinch.pts.size < 2) { pinch.on = pinch.pts.size > 0; if (!pinch.on) { ink.lastDraw = Date.now(); sharpLater(); } }
    if (!pinch.pts.size) pinch.on = false;
    if (pinch.pan && !pinch.pts.size) { if (pinch.moved) { ink.lastDraw = Date.now(); e.stopPropagation(); } pinch.pan = null; }
  };
  body.addEventListener('pointerup', up, true);
  body.addEventListener('pointercancel', up, true);
  // 맥: 트랙패드 핀치(ctrl+휠)·⌘휠 = 확대, 확대한 채 휠 = 옮기기
  body.addEventListener('wheel', (e) => {
    if (!st || !st.cur) return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(view.z * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); return; }
    if (view.z > 1) { e.preventDefault(); view.x -= e.deltaX; view.y -= e.deltaY; clampView(); applyView(); }
  }, { passive: false });
  // 두 번 터치(손가락·마우스) = 확대 풀기 — 확대 중일 때만 (평소 터치는 정답 보기)
  body.addEventListener('dblclick', (e) => { if (view.z > 1) { e.preventDefault(); if (ndz()) { ndView({ x: 0, y: 0, zoom: 1 }); return; } resetView(); sharpLater(); } });
}

// ---------- 문제당 시간제한 ----------
let tm = null;
function startTimer() {
  clearTimeout(tm); tm = null;
  const lim = getCfg().timeLimit;
  const lab = root.querySelector('.sd-time'), bar = root.querySelector('.sd-bar');
  if (!lim) { lab.hidden = true; bar.hidden = true; return; }
  const t0 = Date.now(), end = t0 + lim * 1000;
  lab.hidden = false; bar.hidden = false; lab.classList.remove('over');
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    lab.innerHTML = `<svg><use href="#i-timer"/></svg>${Math.ceil(left / 1000)}초`;
    bar.style.transform = `scaleX(${left / (lim * 1000)})`;
    bar.classList.toggle('low', left < Math.min(5000, lim * 300));
    if (left <= 0) { reveal(true); return; }
    tm = setTimeout(tick, 200);
  };
  tick();
}
function stopTimer(timedOut) {
  clearTimeout(tm); tm = null;
  if (!root) return;
  const lab = root.querySelector('.sd-time'), bar = root.querySelector('.sd-bar');
  if (timedOut) { lab.innerHTML = '<svg><use href="#i-timer"/></svg>시간 초과'; lab.classList.add('over'); lab.hidden = false; }
  else if (lab) lab.hidden = true;
  if (bar) bar.hidden = true;
}

// ---------- 복습 설정 (간격·시간제한·하루 새 카드) ----------
let cfgEl = null;
function closeCfg() { if (cfgEl) { cfgEl.remove(); cfgEl = null; armInk(); } }
function cfgPanel() {
  if (cfgEl) { const wasCfg = !cfgEl.classList.contains('sd-rangep'); closeCfg(); if (wasCfg) return; }
  const c = getCfg();
  cfgEl = el('div', 'sd-cfgp'); armInk();
  cfgEl.appendChild(el('b', 'sd-cfgt', '복습 설정'));
  const num = (label, val, unit, step, onSet, key) => {
    const r = el('label', 'sd-cfgr'); r.dataset.key = key;
    const i = el('input'); i.type = 'number'; i.step = String(step); i.min = '0'; i.value = String(val);
    i.onchange = () => { onSet(+i.value); i.value = String(eval_(key)); };
    r.append(el('span', '', label), i, el('small', '', unit));
    return r;
  };
  // 간격 칸: 숫자 + 단위(분·시간·일) — 값은 again=분, 나머지=일로 저장하고 보여 줄 때만 바꿈 (11/18)
  const UNITS = [['m', '분'], ['h', '시간'], ['d', '일']];
  const gap = (label, key) => {
    const r = el('label', 'sd-cfgr sd-gapr'); r.dataset.key = key;
    const inMin = () => { const v = eval_(key); return key === 'again' ? v : v * 1440; }; // 저장값 → 분
    const unit = () => cur().units[key];
    const show = (v) => String(Math.round(v * 100) / 100);
    const i = el('input'); i.type = 'number'; i.min = '0'; i.step = 'any'; i.inputMode = 'decimal';
    const u = el('select', 'sd-unit'); u.setAttribute('aria-label', label + ' 단위');
    for (const [v, t] of UNITS) { const o = el('option', '', t); o.value = v; u.appendChild(o); }
    const paint = () => { u.value = unit(); i.value = show(inMin() / UNIT_MIN[unit()]); };
    i.onchange = () => {
      const m = +i.value * UNIT_MIN[u.value];
      if (Number.isFinite(m) && m > 0) put(key)(key === 'again' ? Math.round(m) : m / 1440);
      paint();
    };
    // 단위를 바꾸면 같은 시간을 새 단위로 보여 줌 (1일 → 24시간). 그다음 숫자를 고치면 그 단위로 저장
    u.onchange = () => { const x = cur(); x.units = { ...x.units, [key]: u.value }; setCfg(x); paint(); };
    u.addEventListener('click', (e) => e.stopPropagation());
    paint();
    r.append(el('span', '', label), i, u);
    return r;
  };
  const cur = () => getCfg();
  const eval_ = (key) => { if (key === 'timeLimitN') key = 'timeLimit'; const x = cur(); const [a, b] = key.split('.'); return b ? x[a][b] : x[a]; };
  const put = (key) => (v) => { const x = cur(); const [a, b] = key.split('.'); if (b) x[a][b] = v; else x[a] = v; setCfg(x); refreshButtons(); };
  const g1 = el('div', 'sd-cfgg');
  g1.appendChild(el('div', 'sd-cfgh', '처음 볼 때 다음 복습까지'));
  g1.append(gap('다시', 'again'), gap('어려움', 'first.2'), gap('알맞음', 'first.3'), gap('쉬움', 'first.4'));
  const g2 = el('div', 'sd-cfgg');
  g2.appendChild(el('div', 'sd-cfgh', '두 번째'));
  g2.append(gap('어려움', 'second.2'), gap('알맞음', 'second.3'), gap('쉬움', 'second.4'));
  const g3 = el('div', 'sd-cfgg');
  g3.appendChild(el('div', 'sd-cfgh', '그 뒤 (지난 간격에 곱함)'));
  g3.append(num('어려움 배율', c.hardMul, '배', 0.1, put('hardMul'), 'hardMul'), num('쉬움 덤', c.easyBonus, '배 더', 0.1, put('easyBonus'), 'easyBonus'));
  g3.appendChild(el('small', 'sd-cfgn', '알맞음은 카드마다 쌓인 쉬움 정도(처음 2.5배)를 곱해요.'));
  const g4 = el('div', 'sd-cfgg');
  g4.appendChild(el('div', 'sd-cfgh', '시간제한'));
  const tl = el('div', 'sd-cfgseg'); tl.dataset.key = 'timeLimit';
  for (const [v, l] of [[0, '끄기'], [5, '5초'], [10, '10초'], [15, '15초'], [30, '30초'], [60, '1분']]) {
    const b = el('button', c.timeLimit === v ? 'on' : '', l); b.type = 'button'; b.dataset.v = String(v);
    b.onclick = () => { put('timeLimit')(v); for (const x of tl.children) x.classList.toggle('on', x.dataset.v === String(v)); const n = cfgEl.querySelector('[data-key=timeLimitN] input'); if (n) n.value = String(v); };
    tl.appendChild(b);
  }
  g4.append(tl, num('직접 (초, 0 = 끄기)', c.timeLimit, '초', 1, (v) => { put('timeLimit')(v); for (const x of tl.children) x.classList.toggle('on', x.dataset.v === String(getCfg().timeLimit)); }, 'timeLimitN'));
  g4.appendChild(el('small', 'sd-cfgn', '시간이 다 되면 정답을 저절로 보여 줘요. 바꾼 시간은 다음 카드부터.'));
  // 하루 새 카드: [제한 없음 | 10 | 20 | 30 | 50] + 직접 (0 = 제한 없음)
  const gN = el('div', 'sd-cfgg');
  gN.appendChild(el('div', 'sd-cfgh', '하루에 새로 볼 테이프'));
  const nl = el('div', 'sd-cfgseg'); nl.dataset.key = 'newLimitSeg';
  const nlPaint = () => { for (const x of nl.children) x.classList.toggle('on', x.dataset.v === String(getCfg().newLimit)); };
  for (const [v, l] of [[0, '제한 없음'], [10, '10장'], [20, '20장'], [30, '30장'], [50, '50장']]) {
    const b = el('button', '', l); b.type = 'button'; b.dataset.v = String(v);
    b.onclick = () => { put('newLimit')(v); nlPaint(); const n = cfgEl.querySelector('[data-key=newLimit] input'); if (n) n.value = String(v); };
    nl.appendChild(b);
  }
  nlPaint();
  gN.append(nl, num('직접 (장, 0 = 제한 없음)', c.newLimit, '장', 1, (v) => { put('newLimit')(v); nlPaint(); }, 'newLimit'));
  gN.appendChild(el('small', 'sd-cfgn', '처음 보는 테이프를 하루에 몇 장까지 낼지예요. 복습할 때가 된 테이프는 이 수와 상관없이 다 나와요.'));
  // 순서 섞기 (11/19 기본 켜짐): 바꾸면 지금 남은 카드에도 바로
  const g0 = el('div', 'sd-cfgg');
  g0.appendChild(el('div', 'sd-cfgh', '나오는 순서'));
  const sh = el('div', 'sd-cfgseg'); sh.dataset.key = 'shuffle';
  for (const [v, l] of [[true, '섞기'], [false, '쪽 순서대로']]) {
    const b = el('button', c.shuffle === v ? 'on' : '', l); b.type = 'button'; b.dataset.v = String(v);
    b.onclick = () => {
      put('shuffle')(v);
      for (const x of sh.children) x.classList.toggle('on', x.dataset.v === String(v));
      if (st && st.q.length > 1) { const [cur0, ...rest] = st.q; st.q = [cur0, ...(v ? mix(rest) : rest.sort(byPlace))]; }
    };
    sh.appendChild(b);
  }
  g0.appendChild(sh);
  const foot = el('div', 'sd-cfgf');
  const rs = el('button', '', '기본값으로'); rs.type = 'button'; rs.onclick = () => { setCfg(SRS_DEF); closeCfg(); cfgPanel(); refreshButtons(); };
  const ok = el('button', 'on', '닫기'); ok.type = 'button'; ok.onclick = closeCfg;
  foot.append(rs, ok);
  cfgEl.append(g0, gN, g1, g2, g3, g4, foot); // 하루 새 테이프 수는 자주 찾는 것이라 위쪽에 (12/02)
  root.appendChild(cfgEl);
}
const byPlace = (a, b) => a.page - b.page || a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0;

/** 출제 범위 창 (11/19): 테이프가 있는 쪽만 줄로, 체크해서 고름 · '3-8, 12' 처럼 써도 됨 · 전체/지금 쪽 */
function rangePanel() {
  if (cfgEl && cfgEl.classList.contains('sd-rangep')) return closeCfg();
  closeCfg();
  const cards = tapeCards();
  const byPage = new Map();
  const now = Date.now();
  for (const c of cards) { const o = byPage.get(c.page) || { n: 0, due: 0 }; o.n++; if (isNew(c.s.srs) || (c.s.srs.due || 0) <= now) o.due++; byPage.set(c.page, o); }
  const pages = [...byPage.keys()].sort((a, b) => a - b);
  const sel = new Set(getRange() || pages);
  cfgEl = el('div', 'sd-cfgp sd-rangep'); armInk();
  cfgEl.appendChild(el('b', 'sd-cfgt', '출제 범위'));
  cfgEl.appendChild(el('small', 'sd-cfgn', `테이프가 있는 쪽 ${pages.length}곳 가운데 복습할 쪽을 골라요. 문서마다 기억해요.`));
  const quick = el('div', 'sd-cfgseg');
  const list = el('div', 'sd-rlist');
  const sum = el('small', 'sd-cfgn sd-rsum');
  const paint = () => {
    for (const r of list.children) { const i = +r.dataset.p; const cb = r.querySelector('input'); cb.checked = sel.has(i); }
    const n = cards.filter((c) => sel.has(c.page)).length;
    sum.textContent = sel.size ? `${sel.size}쪽 · 테이프 ${n}장` : '고른 쪽이 없어요';
    go.disabled = !sel.size;
  };
  const q = (label, fn) => { const b = el('button', '', label); b.type = 'button'; b.onclick = () => { fn(); paint(); }; quick.appendChild(b); return b; };
  q('전체', () => { sel.clear(); for (const p of pages) sel.add(p); });
  q('모두 빼기', () => sel.clear());
  const curP = st && st.cur ? st.cur.page : S.current;
  if (byPage.has(curP)) q(`${curP + 1}쪽만`, () => { sel.clear(); sel.add(curP); });
  // 직접 쓰기: 3-8, 12
  const rowIn = el('label', 'sd-cfgr sd-rin');
  const inp = el('input'); inp.type = 'text'; inp.placeholder = '예: 3-8, 12'; inp.inputMode = 'numeric';
  const apply = el('button', '', '고르기'); apply.type = 'button';
  const doIn = () => { const a = parsePageRange(inp.value, S.sizes.length).filter((i) => byPage.has(i)); if (!a.length) { toast('그 쪽들엔 테이프가 없어요', true); return; } sel.clear(); for (const i of a) sel.add(i); paint(); };
  apply.onclick = doIn;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doIn(); } });
  rowIn.append(el('span', '', '쪽 번호'), inp, apply);
  for (const p of pages) {
    const o = byPage.get(p);
    const r = el('label', 'sd-rrow'); r.dataset.p = String(p);
    const cb = el('input'); cb.type = 'checkbox';
    cb.onchange = () => { if (cb.checked) sel.add(p); else sel.delete(p); paint(); };
    r.append(cb, el('span', 'sd-rp', `${p + 1}쪽`), el('small', '', `테이프 ${o.n}${o.due ? ` · 오늘 ${o.due}` : ''}`));
    list.appendChild(r);
  }
  const foot = el('div', 'sd-cfgf');
  const x = el('button', '', '닫기'); x.type = 'button'; x.onclick = closeCfg;
  const go = el('button', 'on', '이 범위로 복습'); go.type = 'button';
  go.onclick = () => {
    setRange(sel.size === pages.length ? null : [...sel]);
    const all = !!(st && st.all);
    closeCfg();
    openStudy(all);
    refreshBadge();
  };
  foot.append(x, go);
  cfgEl.append(quick, rowIn, sum, list, foot);
  root.appendChild(cfgEl);
  paint();
}

function refreshButtons() {
  if (!st || !st.cur || !st.shown) return;
  const now = Date.now();
  for (const b of root.querySelectorAll('.sd-r')) { const r = +b.dataset.r; const sm = b.querySelector('small'); if (sm) sm.textContent = preview(st.cur.s.srs, r, now, getCfg()); }
}

// ---------- 위 막대 단추의 '오늘 할 수' ----------
export function refreshBadge() {
  const b = document.querySelector('[data-act=study] .badge');
  if (!b) return;
  const n = S.pdf ? dueCount() : 0;
  b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n);
}
setInterval(() => { try { if (!document.hidden && !st) refreshBadge(); } catch {} }, 30000);
window.__study = { range: getRange, setRange, rangePanel: () => rangePanel(), open: openStudy, cards: tapeCards, dueCount, close: () => close(), state: () => st, badge: () => refreshBadge(), cfg: getCfg, setCfg, ink: () => ink, view: () => ({ ...view, pinchOn: pinch.on, pts: pinch.pts.size }) };
