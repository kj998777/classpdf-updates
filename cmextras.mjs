// 수업 모드 덧붙임: ① 정답·해설 창  ② 지난 시간 이어서  ③ 쪽 목록 줄  ④ 문제 타이머
import { S, $, on, loadPdf, pageText, renderPage } from './core.mjs';
import { classInfo, classGotoSlide, setClassHooks } from './classmode.mjs';
import { docHeader, headerMatch, answerBlocks, quickCells, answerPageKind } from './lib/answerkey.mjs';
import { previewUrl, ensurePreview } from './viewer.mjs';
import { stageShow, setStageShow } from './stagecap.mjs';
import { PRESENTER_ANSWER_DEFAULT } from './lib/defaults.mjs';
import { el, ls, mmss } from './lib/dom.mjs';

const native = window.native;
const root = $('#classmode');

// =====================================================================
// ① 정답·해설 창: 같은 폴더의 정답지(번호별 정답+해설)·빠른정답(표)에서 지금 문제를 잘라 보여 줌
// =====================================================================
const AK = { key: '', p: null };
/** 같은 PDF 안의 정답 쪽 (뒤쪽부터 찾음: 매쓰플랫 원본처럼 문제지 뒤에 빠른정답·정답 및 해설이 붙은 파일) */
async function innerKey(pdf = S.pdf) {
  const n = S.sizes.length;
  if (!pdf || n < 2) return null;
  const quick = [], answer = [];
  const limit = n <= 80 ? n : Math.max(30, Math.round(n * 0.4));
  let miss = 0;
  for (let i = n - 1; i >= Math.max(0, n - limit); i--) {
    let items;
    if (pdf !== S.pdf) return null; // 그 사이 다른 문서
    try { items = await pageText(await pdf.getPage(i + 1)); } catch { items = []; }
    const k = answerPageKind(items);
    if (k === 'quick') quick.unshift({ i, items });
    else if (k === 'answer') answer.unshift({ i, items });
    if (k) miss = 0;
    else if (quick.length || answer.length) { if (++miss >= 3) break; }
    else if (n - i >= 30 && n > 80) break; // 뒤 30쪽에 정답이 없으면 그만
  }
  if (!quick.length && !answer.length) return null;
  const firstAns = Math.min(...quick.concat(answer).map((x) => x.i));
  const remap = (map, list) => {
    const out = new Map();
    for (const [k, v] of map) out.set(k, Array.isArray(v) ? v.map((r) => ({ ...r, page: list[r.page].i })) : { ...v, page: list[v.page].i });
    return out;
  };
  const out = { firstAns };
  if (quick.length) { const m = quickCells(quick.map((x) => x.items)); if (m.size) out.quick = { doc: pdf, map: remap(m, quick), name: `이 PDF ${quick[0].i + 1}쪽 (빠른정답)`, role: 'quick', score: 99, inner: true }; }
  if (answer.length) {
    // 정답 쪽이 이어지지 않은 곳(빈 쪽·그림 쪽)은 사이를 메워 답이 다음 쪽으로 이어지게
    const list = [];
    for (let i = answer[0].i, k = 0; i <= answer[answer.length - 1].i; i++) {
      if (answer[k] && answer[k].i === i) list.push(answer[k++]);
      else { let items = []; try { items = await pageText(await pdf.getPage(i + 1)); } catch {} list.push({ i, items }); }
    }
    const m = answerBlocks(list.map((x) => x.items));
    if (m.size) out.full = { doc: pdf, map: remap(m, list), name: `이 PDF ${list[0].i + 1}~${list[list.length - 1].i + 1}쪽 (정답 및 해설)`, role: 'answer', score: 99, inner: true };
  }
  return out.full || out.quick ? out : null;
}

// 정답지 pdf.js 문서 닫기 (이미 닫혔거나 실패해도 조용히)
const destroyDoc = (doc) => { try { const r = doc && doc.loadingTask && doc.loadingTask.destroy(); if (r && r.catch) r.catch(() => {}); } catch {} };
const dropDoc = (x) => { if (x && !x.inner && x.doc && x.doc !== S.pdf) destroyDoc(x.doc); };
function loadKey() {
  const key = S.path + '|' + S.docVersion;
  if (AK.key === key && AK.p) return AK.p;
  // 앞 문서의 정답지 파일(pdf.js)은 닫음
  if (AK.p) AK.p.then((o) => { if (o) { dropDoc(o.full); dropDoc(o.quick); } }).catch(() => {});
  AK.key = key;
  // 찾는 사이 문서가 바뀌면(다른 파일·쪽 편집) 옛 문서로 찾은 결과는 버리고 읽은 정답지도 닫음
  const pdf = S.pdf, v = S.docVersion;
  const stale = () => pdf !== S.pdf || v !== S.docVersion;
  const STALE = { none: '문서가 바뀌었어요', stale: true };
  AK.p = (async () => {
    const out = { full: null, quick: null, skipped: [] };
    const bail = () => { dropDoc(out.full); dropDoc(out.quick); return STALE; };
    // ① 같은 PDF 안에 정답 쪽이 있으면 그게 제일 확실
    const inner = await innerKey(pdf).catch(() => null);
    if (stale()) return bail();
    if (inner) { out.full = inner.full || null; out.quick = inner.quick || null; out.innerFrom = inner.firstAns; }
    if (out.full && out.quick) return out;
    // ② 같은 폴더의 정답지·빠른정답·해설지
    const path = S.path;
    const files = path ? await native.answerFiles(path).catch(() => []) : [];
    if (stale()) return bail();
    if (!files.length && !out.full && !out.quick) return { none: '이 PDF와 같은 폴더에서 정답지·빠른정답·해설지를 못 찾았어요' };
    const mine = docHeader(await pageText(await pdf.getPage(1)));
    if (stale()) return bail();
    // 꼬리표("(2)")·이름이 같은 것 먼저
    files.sort((a, b) => (b.sameSuffix - a.sameSuffix) || (b.sameBase - a.sameBase));
    for (const f of files) {
      const slot = f.role === 'quick' ? 'quick' : 'full';
      if (out[slot] && (out[slot].inner || (out[slot].score >= 5 && (slot === 'quick' || out.full.role === 'answer')))) continue;
      let doc;
      try { doc = await loadPdf(await native.readFile(f.path)); } catch { continue; }
      if (stale()) { destroyDoc(doc); return bail(); }
      const pages = [];
      try { for (let i = 1; i <= doc.numPages; i++) { pages.push(await pageText(await doc.getPage(i))); if (stale()) break; } } catch { destroyDoc(doc); continue; }
      if (stale()) { destroyDoc(doc); return bail(); }
      const score = headerMatch(mine, docHeader(pages[0] || []));
      if (!score) { out.skipped.push(f.name); destroyDoc(doc); continue; }
      const map = slot === 'quick' ? quickCells(pages) : answerBlocks(pages);
      if (!map.size) { destroyDoc(doc); continue; }
      const cur = out[slot];
      if (!cur || score > cur.score || (score === cur.score && f.role === 'answer' && cur.role !== 'answer')) {
        dropDoc(cur);
        out[slot] = { doc, map, name: f.name, role: f.role, score };
      } else destroyDoc(doc);
    }
    if (!out.full && !out.quick) out.none = out.skipped.length ? `같은 폴더 정답지(${out.skipped[0]})는 문제 수·범위가 달라 이 학습지 것이 아니에요` : '정답지에서 문제 번호를 못 찾았어요';
    return out;
  })();
  return AK.p;
}

/** 잘라 그리기 (아래 빈 줄은 잘라 냄) */
async function renderPart(doc, r, cssW) {
  const page = await doc.getPage(r.page + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const dpr = window.devicePixelRatio || 1;
  const wPt = (r.x1 - r.x0) * vp1.width;
  const scale = (cssW * dpr) / wPt;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(wPt * scale));
  c.height = Math.max(1, Math.round((r.y1 - r.y0) * vp1.height * scale));
  await renderPage(page, c, scale, { offsetX: -r.x0 * vp1.width * scale, offsetY: -r.y0 * vp1.height * scale }).promise;
  // 아래쪽 빈 곳 잘라 내기
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let last = 0;
  for (let y = c.height - 1; y >= 0 && !last; y -= 2) {
    for (let x = 0; x < c.width; x += 3) { const k = (y * c.width + x) * 4; if (d[k] < 225 || d[k + 1] < 225 || d[k + 2] < 225) { last = y; break; } }
  }
  if (last && last < c.height - 12 * dpr) {
    const t = document.createElement('canvas');
    t.width = c.width; t.height = Math.min(c.height, last + Math.round(10 * dpr));
    t.getContext('2d').drawImage(c, 0, 0);
    c.width = c.height = 0;
    t.style.width = cssW + 'px';
    return t;
  }
  c.style.width = cssW + 'px';
  return c;
}

const ans = { box: null, mode: ls.get('cmAnsMode', 'quick'), open: false, gen: 0 };
function ansBox() {
  if (ans.box) return ans.box;
  const b = el('div', '');
  b.id = 'cm-ans';
  b.hidden = true;
  b.innerHTML = '<div class="ah"><b class="at">정답</b><span class="sp"></span><div class="seg2 seg sm"><button data-v="quick">정답</button><button data-v="full">해설</button></div><button class="stg" title="학생 화면에도 보이기 (켜면 학생 화면·수업 녹화에 이 창이 그대로 나가요)"><svg><use href="#i-eye"/></svg>학생에게</button><button class="x btn icon sm" title="닫기 (A)"><svg><use href="#i-close"/></svg></button></div><div class="ab"></div><div class="af"></div>';
  b.querySelector('.x').onclick = () => toggleAnswer(false);
  const stg = b.querySelector('.stg');
  const markStg = () => { const on = stageShow().ans; stg.classList.toggle('on', on); b.classList.toggle('on-stage', on); stg.innerHTML = '<svg><use href="#i-eye"/></svg>' + (on ? '학생도 보는 중' : '학생에게'); };
  stg.onclick = () => { setStageShow('ans', !stageShow().ans); };
  addEventListener('stage-show', markStg); markStg();
  b.querySelector('.seg2').onclick = (e) => { const v = e.target.dataset.v; if (v) { ans.mode = v; ls.set('cmAnsMode', v); fillAnswer(); } };
  // 머리로 끌어서 옮기기
  const head = b.querySelector('.ah');
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = b.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    head.setPointerCapture(e.pointerId);
    const mv = (ev) => { b.style.left = Math.max(0, r.left + ev.clientX - sx) + 'px'; b.style.top = Math.max(0, r.top + ev.clientY - sy) + 'px'; b.style.right = 'auto'; };
    const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); head.removeEventListener('lostpointercapture', up); ls.set('cmAnsPos', { l: b.style.left, t: b.style.top }); };
    head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up); head.addEventListener('lostpointercapture', up);
  });
  const pos = ls.get('cmAnsPos', null);
  if (pos && pos.l) { b.style.left = pos.l; b.style.top = pos.t; b.style.right = 'auto'; }
  root.appendChild(b);
  ans.box = b;
  return b;
}
/** 지금 화면의 문제 번호들 (문제별이면 그 문제, 페이지별이면 그 쪽의 문제들) */
let numsOverride = null; // 점검용
function currentNumbers() {
  if (numsOverride) return numsOverride;
  const ci = classInfo();
  if (ci.n) return [ci.n];
  const a = S.ann[ci.page];
  if (!a) return [];
  return a.regions.filter((r) => r.n).sort((p, q) => (p.x > 0.45) - (q.x > 0.45) || p.y - q.y).map((r) => r.n);
}
async function fillAnswer() {
  const b = ansBox();
  const gen = ++ans.gen;
  const body = b.querySelector('.ab'), foot = b.querySelector('.af'), title = b.querySelector('.at');
  const nums = currentNumbers();
  title.textContent = nums.length ? (nums.length === 1 ? `${nums[0]}번` : `${nums[0]}~${nums[nums.length - 1]}번`) : '정답';
  body.replaceChildren(el('div', 'msg', '정답지 읽는 중…'));
  const key = await loadKey();
  if (gen !== ans.gen) return;
  if (key.none) { body.replaceChildren(el('div', 'msg', key.none)); foot.textContent = ''; b.querySelector('.seg2').hidden = true; return; }
  const seg = b.querySelector('.seg2');
  seg.hidden = !(key.full && key.quick);
  const mode = key[ans.mode] ? ans.mode : key.quick ? 'quick' : 'full';
  seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === mode));
  const src = key[mode];
  foot.textContent = src.name; foot.dataset.noi18n = '';
  if (!nums.length) { body.replaceChildren(el('div', 'msg', '이 화면에 문제 번호가 없어요 ("문제 찾기"로 번호를 잡으면 보여요)')); return; }
  const W = Math.max(200, b.clientWidth - 24);
  const frag = [];
  for (const n of nums.slice(0, 12)) {
    const parts = mode === 'quick' ? (src.map.get(n) ? [src.map.get(n)] : []) : src.map.get(n) || [];
    if (!parts.length) { frag.push(el('div', 'msg', `${n}번: 정답지에 없음`)); continue; }
    if (nums.length > 1) frag.push(el('div', 'nl', `${n}번`));
    for (const r of parts) {
      try { frag.push(await renderPart(src.doc, r, mode === 'quick' ? Math.min(W, 260) : W)); } catch (err) { frag.push(el('div', 'msg', `${n}번 그리기 실패`)); }
      if (gen !== ans.gen) return;
    }
  }
  body.replaceChildren(...frag);
}
export function toggleAnswer(v) {
  const b = ansBox();
  ans.open = v == null ? b.hidden : v;
  b.hidden = !ans.open;
  $('[data-cm=answer]') && $('[data-cm=answer]').classList.toggle('on', ans.open);
  if (ans.open) fillAnswer();
}

// =====================================================================
// ② 지난 시간 여기까지: 파일마다 마지막으로 본 문제(쪽)를 기억 → 다음 수업 모드에서 이어서
// =====================================================================
const lastKey = () => 'cmLast:' + (S.path || '');
let wasActive = false, saveT = 0, lastPrompt = null;
function onSlide() {
  const ci = classInfo();
  if (ci.active && !wasActive) onEnter(ci);
  if (!ci.active && wasActive) onLeave();
  wasActive = ci.active;
  if (!ci.active) return;
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const c = classInfo();
    if (!c.active || c.board) return;
    ls.set(lastKey(), { idx: c.idx, n: c.n, page: c.page, regionId: c.regionId, byRegion: c.byRegion, label: c.label, at: Date.now(), start: sessionStart });
  }, 800);
  // 이어 보기로 훑어 내릴 때 문제마다 정답 창·쪽 줄을 다시 그리지 않게 잠깐 멈추면 한 번
  clearTimeout(slideUiT);
  slideUiT = setTimeout(() => { if (!classInfo().active) return; if (ans.open) fillAnswer(); if (strip.open) markStrip(); }, 220);
}
let slideUiT = 0;
let sessionStart = 0;
function onEnter(ci) {
  sessionStart = Date.now();
  // 정답 창을 처음 열 때 기다리지 않게, 수업 모드를 켜고 잠시 뒤 정답 쪽을 미리 찾아 둠
  setTimeout(() => { if (classInfo().active) loadKey().catch(() => {}); }, 3000);
  const prev = ls.get(lastKey(), null);
  if (strip.open) { buildStrip(); stripBox().hidden = false; root.classList.add('has-strip'); document.body.classList.add('cm-strip'); $('[data-cm=strip]').classList.add('on'); setTimeout(() => { window.dispatchEvent(new Event('resize')); classGotoSlide(classInfo().idx); }, 50); }
  if (!prev || window.__cmRestoring) return;
  // 방금(10분 안) 하던 것이거나 처음 문제면 묻지 않음
  if (Date.now() - prev.at < 10 * 60e3 || (!prev.idx && !prev.page)) return;
  showResume(prev);
}
function onLeave() {
  if (lastPrompt) { lastPrompt.remove(); lastPrompt = null; }
  document.body.classList.remove('cm-strip');
  if (timer.box) stopTimer();
}
function findSlide(prev) {
  const slides = classInfo().slides;
  let k = -1;
  if (prev.regionId) k = slides.findIndex((s) => s.rect && s.rect.id === prev.regionId);
  if (k < 0 && prev.n) k = slides.findIndex((s) => s.rect && s.rect.n === prev.n);
  if (k < 0) k = slides.findIndex((s) => s.page >= prev.page);
  return k;
}
function showResume(prev) {
  const d = new Date(prev.at);
  const when = `${d.getMonth() + 1}/${d.getDate()}`;
  const what = prev.label || `${prev.page + 1}쪽`;
  const box = el('div', 'toast');
  box.id = 'cm-resume';
  box.append(el('span', 'rt', `지난 수업(${when})에 「${what}」까지 봤어요`));
  const go = el('button', 'btn sm filled go', '여기서 이어서');
  const nx = el('button', 'btn sm', '다음 것부터');
  const no = el('button', 'btn sm no', '처음부터');
  go.onclick = () => { const k = findSlide(prev); if (k >= 0) classGotoSlide(k); box.remove(); };
  nx.onclick = () => { const k = findSlide(prev); if (k >= 0) classGotoSlide(k + 1); box.remove(); };
  no.onclick = () => box.remove();
  box.append(go, nx, no);
  root.appendChild(box);
  lastPrompt = box;
  setTimeout(() => { if (box.isConnected) box.classList.add('fade'); }, 15000);
  setTimeout(() => box.remove(), 16000);
}

// =====================================================================
// ③ 쪽 목록 줄: 왼쪽에 쪽 그림 목록, 눌러서 그 쪽으로
// =====================================================================
const strip = { box: null, open: ls.get('cmStrip', false), io: null };
function stripBox() {
  if (strip.box) return strip.box;
  const b = el('div', '');
  b.id = 'cm-strip';
  b.hidden = true;
  root.appendChild(b);
  // 탭/클릭 (펜슬·손가락 포함, 끌어서 스크롤한 건 무시)
  let t = null;
  b.addEventListener('pointerdown', (e) => { const it = e.target.closest('.si'); t = it ? { it, x: e.clientX, y: e.clientY, st: b.scrollTop } : null; });
  b.addEventListener('pointerup', (e) => {
    const s = t; t = null;
    if (!s) return;
    const it = e.target.closest('.si');
    if (it !== s.it || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12 || Math.abs(b.scrollTop - s.st) > 6) return;
    goPage(+it.dataset.p);
  });
  strip.box = b;
  return b;
}
function goPage(p) {
  const slides = classInfo().slides;
  let k = slides.findIndex((s) => s.page === p);
  if (k < 0) k = slides.findIndex((s) => s.page > p);
  if (k < 0) k = slides.length - 1;
  classGotoSlide(k);
}
function buildStrip() {
  const b = stripBox();
  b.replaceChildren();
  if (strip.io) strip.io.disconnect();
  strip.io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      const im = en.target.querySelector('img');
      const p = +en.target.dataset.p;
      const url = previewUrl(p);
      if (url) im.src = url; else ensurePreview(p).then((u) => { if (u) im.src = u; });
      strip.io.unobserve(en.target);
    }
  }, { root: b, rootMargin: '600px 0px' });
  S.sizes.forEach((sz, p) => {
    const it = el('div', 'si');
    it.dataset.p = p;
    const im = el('img', 'thumb-img');
    im.alt = ''; im.draggable = false;
    im.style.aspectRatio = `${sz.w} / ${sz.h}`;
    it.append(im, el('span', 'pn', String(p + 1)));
    b.appendChild(it);
    strip.io.observe(it);
  });
  markStrip(true);
}
function markStrip(scroll = true) {
  if (!strip.box) return;
  const page = classInfo().page;
  let cur = null;
  for (const it of strip.box.children) { const on = +it.dataset.p === page; it.classList.toggle('on', on); if (on) cur = it; }
  if (cur && scroll) cur.scrollIntoView({ block: 'nearest' });
}
export function toggleStrip(v) {
  strip.open = v == null ? !strip.open : v;
  ls.set('cmStrip', strip.open);
  const b = stripBox();
  if (strip.open && !b.children.length) buildStrip();
  b.hidden = !strip.open;
  root.classList.toggle('has-strip', strip.open);
  document.body.classList.toggle('cm-strip', strip.open && classInfo().active);
  // 그림 자리가 좁아졌으니 다시 맞춤
  window.dispatchEvent(new Event('resize'));
  if (classInfo().active) classGotoSlide(classInfo().idx);
  $('[data-cm=strip]') && $('[data-cm=strip]').classList.toggle('on', strip.open);
  if (strip.open) markStrip();
}
on('preview', (i) => { if (strip.open && strip.box) { const it = strip.box.children[i]; const im = it && it.querySelector('img'); const u = previewUrl(i); if (im && u && !im.getAttribute('src')) im.src = u; } });

// =====================================================================
// ④ 문제 타이머
// =====================================================================
const timer = { box: null, end: 0, left: 0, paused: false, iv: 0, total: 0 };
let timerPop = null;
function openTimerPop(btn) {
  if (timerPop) { timerPop.remove(); timerPop = null; return; }
  const p = el('div', 'pop pp wide');
  p.id = 'cm-timer-pop';
  p.append(el('div', 'tt', '문제 풀이 타이머'));
  const row = el('div', 'tm-row');
  for (const m of [1, 2, 3, 5, 10, 15]) { const b = el('button', 'btn sm', m + '분'); b.onclick = () => { startTimer(m * 60); p.remove(); timerPop = null; }; row.append(b); }
  p.append(row);
  const cust = el('div', 'tm-row');
  const inp = el('input', 'field num'); inp.type = 'number'; inp.min = 1; inp.max = 180; inp.placeholder = '분'; inp.value = ls.get('cmTimerLast', '');
  const go = el('button', 'btn sm filled go', '시작');
  go.onclick = () => { const m = +inp.value; if (m > 0) { ls.set('cmTimerLast', m); startTimer(Math.round(m * 60)); p.remove(); timerPop = null; } };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go.click(); });
  cust.append(inp, go);
  p.append(cust);
  if (timer.box) { const st = el('button', 'btn sm danger no', '타이머 끄기'); st.onclick = () => { stopTimer(); p.remove(); timerPop = null; }; p.append(st); }
  root.appendChild(p);
  const r = btn ? btn.getBoundingClientRect() : null;
  if (r) { p.style.left = Math.max(8, r.left + r.width / 2 - 140) + 'px'; p.style.bottom = (window.innerHeight - r.top + 10) + 'px'; }
  timerPop = p;
  setTimeout(() => document.addEventListener('pointerdown', function out(e) { if (!p.contains(e.target) && !(btn && btn.contains(e.target))) { p.remove(); if (timerPop === p) timerPop = null; document.removeEventListener('pointerdown', out, true); } }, true), 0);
}
const fmt = (s) => mmss(s, true); // 남은 시간은 올림
function startTimer(sec) {
  stopTimer();
  const b = el('div', '');
  b.id = 'cm-timer';
  b.title = '눌러서 멈춤/계속 · 두 번 눌러 끄기';
  b.innerHTML = '<span class="tv"></span><span class="tb"><i></i></span>';
  b.onclick = () => { if (timer.left <= 0) return stopTimer(); timer.paused = !timer.paused; if (!timer.paused) timer.end = Date.now() + timer.left * 1000; b.classList.toggle('paused', timer.paused); };
  b.ondblclick = () => stopTimer();
  root.appendChild(b);
  Object.assign(timer, { box: b, total: sec, left: sec, end: Date.now() + sec * 1000, paused: false });
  tickTimer();
  timer.iv = setInterval(tickTimer, 250);
}
function tickTimer() {
  if (!timer.box) return;
  if (!timer.paused) timer.left = (timer.end - Date.now()) / 1000;
  timer.box.querySelector('.tv').textContent = timer.left > 0 ? fmt(timer.left) : '시간 끝!';
  timer.box.querySelector('.tb i').style.width = Math.max(0, Math.min(100, (timer.left / timer.total) * 100)) + '%';
  timer.box.classList.toggle('warn', timer.left > 0 && timer.left <= 10);
  if (timer.left <= 0 && !timer.box.classList.contains('end')) { timer.box.classList.add('end'); beep(); }
}
function stopTimer() { clearInterval(timer.iv); if (timer.box) timer.box.remove(); timer.box = null; }
function beep() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, ac.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.25);
      o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.3);
    });
    setTimeout(() => ac.close(), 1500);
  } catch {}
}

// ---------- 연결 ----------
// 발표자 화면을 켜면 정답 창을 선생님 화면에 바로 (설정에서 끌 수 있음)
on('presenter', (v) => { if (v && ls.get('presenterAnswer', PRESENTER_ANSWER_DEFAULT)) setTimeout(() => toggleAnswer(true), 300); });
setClassHooks({
  key: (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === 'a') { toggleAnswer(); return true; }
    if (k === 'y' && e.shiftKey) { toggleStrip(); return true; } // Y 혼자는 함수 펜(수업 모드 도구 키) — ⇧Y 가 문제 띠 (11/25 검토: Y 가 띠만 열어 함수 펜을 못 고르던 것)
    if (k === 'w') { if (timer.box) { timer.box.click(); } else openTimerPop($('[data-cm=timer]')); return true; }
    if (k === 'escape' && timerPop) { timerPop.remove(); timerPop = null; return true; }
    return false;
  },
  bar: (what, btn) => {
    if (what === 'answer') { toggleAnswer(); return true; }
    if (what === 'strip') { toggleStrip(); return true; }
    if (what === 'timer') { openTimerPop(btn); return true; }
    return false;
  },
});
on('classslide', onSlide);
// 문서가 바뀌면 정답지·쪽 목록 다시
on('docloaded', () => { AK.key = ''; if (strip.box) strip.box.replaceChildren(); });
window.__cmx = { setNums: (n) => { numsOverride = n; }, loadKey, toggleAnswer, toggleStrip, startTimer, stopTimer, currentNumbers, timer, findSlide };
