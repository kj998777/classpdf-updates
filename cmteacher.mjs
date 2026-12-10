// 수업 모드 선생님 도구: ① 문제별 메모(선생님 화면에만)  ② 수업 녹화(학생 화면 + 목소리 → MP4, 문제별 구간)  ③ 녹화 다시보기 창
import { S, $, on, emit, toast } from './core.mjs';
import { classInfo, classGotoSlide, setClassHooks, isPresenter } from './classmode.mjs';
import { composeStage, addSink, captureRoot, stageShow, setStageShow } from './stagecap.mjs';
import { createMemo, memoHas } from './memo.mjs';
import { PRESENTER_MEMO_DEFAULT } from './lib/defaults.mjs';
import { el, ls, mmss } from './lib/dom.mjs';
export { memoGet } from './memo.mjs';

const native = window.native;
const root = $('#classmode');
const fmt = mmss;

// =====================================================================
// ① 문제별 메모 — 글+필기 (memo.mjs). 선생님 화면에만 (학생 화면·녹화·PDF엔 안 나감)
// =====================================================================
const memo = { ui: null, open: ls.get('cmMemoOpen', false) };
function memoKey() {
  const ci = classInfo();
  if (!ci.active || ci.board) return null;
  return { page: ci.page, id: ci.regionId || `page${ci.page}`, label: ci.label };
}
function memoUI() {
  if (memo.ui) return memo.ui;
  memo.ui = createMemo({
    host: root, id: 'cm-memo', cls: 'teacher-only', posKey: 'cmMemoPos',
    placeholder: '이 문제 메모 — 선생님 화면에만 보여요 (학생 화면·녹화·PDF엔 안 나가요). 글은 키보드로, 그래프·그림은 펜으로',
    nav: (d) => { const ci = classInfo(); classGotoSlide(ci.idx + d); },
    onChange: () => markMemoBtn(),
    onToggle: (v) => { memo.open = v; ls.set('cmMemoOpen', v); $('[data-cm=memo]') && $('[data-cm=memo]').classList.toggle('on', v); },
  });
  // 학생 화면에도 보이기 (기본 끔)
  const box = memo.ui.box, x = box.querySelector('.mh .x');
  const stg = document.createElement('button'); stg.type = 'button'; stg.className = 'stg';
  stg.title = '학생 화면에도 보이기 (켜면 학생 화면·수업 녹화에 이 메모가 그대로 나가요)';
  const markStg = () => { const on = stageShow().memo; stg.classList.toggle('on', on); box.classList.toggle('on-stage', on); stg.innerHTML = '<svg><use href="#i-eye"/></svg>' + (on ? '학생도 보는 중' : '학생에게'); };
  stg.onclick = () => setStageShow('memo', !stageShow().memo);
  if (x) x.before(stg); else box.querySelector('.mh').appendChild(stg);
  addEventListener('stage-show', markStg); markStg();
  return memo.ui;
}
function markMemoBtn() { const k = memoKey(); $('[data-cm=memo]') && $('[data-cm=memo]').classList.toggle('has', !!(k && memoHas(k.page, k.id))); }
export function toggleMemo(v) {
  const u = memoUI();
  const want = v == null ? !u.isOpen : v;
  if (want) u.open(memoKey()); else u.close();
}

// =====================================================================
// ② 수업 녹화
// =====================================================================
const rec = { on: false, paused: false, mr: null, id: null, path: null, t0: 0, pausedMs: 0, pauseAt: 0, chapters: [], q: Promise.resolve(), cv: null, sink: null, mic: null, ui: null, iv: 0, lastFrame: 0, mime: '' };
const MIMES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const recTime = () => (rec.on ? ((rec.paused ? rec.pauseAt : performance.now()) - rec.t0 - rec.pausedMs) / 1000 : 0);

/** 녹화 화면 크기: 학생 화면 창이 있으면 그 크기, 없으면 지금 그림판 비율로 (최대 1920×1080, 짝수) */
function frameSize() {
  let w = 1920, h = 1080;
  const pj = window.__projectorSize && window.__projectorSize();
  if (pj) { w = pj.w; h = pj.h; } else {
    const r = captureRoot();
    if (r) { const b = r.getBoundingClientRect(); w = b.width; h = b.height; }
  }
  const k = Math.min(1920 / w, 1080 / h, 2);
  return { W: Math.max(320, Math.round((w * k) / 2) * 2), H: Math.max(240, Math.round((h * k) / 2) * 2) };
}

export async function startRecording() {
  if (rec.on) return true;
  if (!classInfo().active) { toast('수업 모드에서 녹화할 수 있어요'); return false; }
  if (typeof MediaRecorder === 'undefined') { toast('이 컴퓨터에선 녹화를 못 해요', true); return false; }
  // 목소리: 맥은 처음에 마이크 허용을 물어봄. 못 쓰면 화면만
  let mic = null;
  try {
    if (native.micAccess && !(await native.micAccess())) throw new Error('마이크 허용 안 됨');
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (err) { toast('마이크를 못 써서 화면만 녹화해요' + (err && err.message ? ` (${err.message})` : ''), true, 4500); }
  // 마이크 허용을 묻는 동안 수업 모드를 끝냈으면 그만 (마이크가 켜진 채 보이지 않는 녹화가 남던 것 — 11/25 검토)
  if (!classInfo().active || rec.on) { if (mic) mic.getTracks().forEach((t) => t.stop()); return rec.on; }
  const { W, H } = frameSize();
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { alpha: false });
  composeStage(ctx, W, H);
  const vs = cv.captureStream(30);
  const tracks = [...vs.getVideoTracks(), ...(mic ? mic.getAudioTracks() : [])];
  const stream = new MediaStream(tracks);
  const mime = MIMES.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || '';
  let mr;
  try { mr = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 96_000 }); } catch (err) {
    if (mic) mic.getTracks().forEach((t) => t.stop());
    toast('녹화를 시작하지 못했어요: ' + err.message, true); return false;
  }
  const isWebm = /webm/.test(mr.mimeType || mime);
  if (!classInfo().active) { if (mic) mic.getTracks().forEach((t) => t.stop()); return false; }
  const r = await native.recStart({ name: S.name || '수업', pdf: S.path, ext: isWebm ? 'webm' : 'mp4', startedAt: Date.now(), mime: mr.mimeType || mime });
  Object.assign(rec, { on: true, paused: false, mr, id: r.id, path: r.path, t0: performance.now(), pausedMs: 0, chapters: [], q: Promise.resolve(), cv, mic, mime: mr.mimeType || mime, lastFrame: 0 });
  mr.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return;
    const id = rec.id;
    rec.q = rec.q.then(async () => { try { await native.recChunk(id, new Uint8Array(await e.data.arrayBuffer())); } catch (err) { console.error(err); } });
  };
  // 화면 그리기: 초당 30장까지 (학생 화면 창과 같은 그림)
  rec.sink = addSink(() => {
    if (!rec.on || rec.paused) return;
    const now = performance.now();
    if (now - rec.lastFrame < 30) return;
    rec.lastFrame = now;
    composeStage(ctx, W, H);
  });
  mr.start(1000);
  markChapter(true);
  showRecUi();
  emit('recording', true);
  toast(mic ? '녹화를 시작했어요 (화면 + 목소리)' : '녹화를 시작했어요 (화면만)', false, 2200);
  return true;
}
function markChapter(force) {
  if (!rec.on) return;
  const ci = classInfo();
  if (!ci.active) return;
  const label = ci.board ? '빈 칠판' : ci.label || `${ci.page + 1}쪽`;
  const last = rec.chapters[rec.chapters.length - 1];
  if (!force && last && last.label === label && last.page === ci.page) return;
  const t = Math.round(recTime() * 10) / 10;
  // 1초 안에 또 넘기면 앞 것을 바꿔 씀 (훑어 넘길 때 구간이 잘게 쪼개지지 않게)
  if (last && t - last.t < 1.5) rec.chapters.pop();
  if (rec.chapters.length && rec.chapters[rec.chapters.length - 1].label === label) return;
  rec.chapters.push({ t, label, page: ci.page, regionId: ci.regionId || null, n: ci.n || null });
}
export function pauseRecording(v) {
  if (!rec.on || !rec.mr) return;
  const want = v == null ? !rec.paused : v;
  if (want === rec.paused) return;
  if (want) { rec.mr.pause(); rec.paused = true; rec.pauseAt = performance.now(); }
  else { rec.pausedMs += performance.now() - rec.pauseAt; rec.paused = false; rec.mr.resume(); }
  updateRecUi();
}
export async function stopRecording({ quiet = false } = {}) {
  if (!rec.on) return null;
  const mr = rec.mr;
  const duration = recTime();
  rec.on = false;
  if (rec.sink) rec.sink();
  rec.sink = null;
  clearInterval(rec.iv);
  await new Promise((r) => { mr.onstop = r; try { mr.stop(); } catch { r(); } setTimeout(r, 4000); });
  await rec.q;
  if (rec.mic) rec.mic.getTracks().forEach((t) => t.stop());
  const out = await native.recStop(rec.id, { duration, chapters: rec.chapters });
  rec.mr = null; rec.cv = null; rec.mic = null;
  hideRecUi();
  emit('recording', false);
  if (out && !quiet) showSavedToast(out.path, duration);
  return out;
}
function showRecUi() {
  if (!rec.ui) {
    const u = el('div', 'teacher-only');
    u.id = 'cm-rec';
    u.innerHTML = '<span class="dot"></span><span class="tm">0:00</span><button class="pz" title="잠깐 멈춤 / 이어서"><svg><use href="#i-pause"/></svg></button><button class="st" title="녹화 끝내고 저장">끝내기</button>';
    u.querySelector('.pz').onclick = () => pauseRecording();
    u.querySelector('.st').onclick = () => stopRecording();
    root.appendChild(u);
    rec.ui = u;
  }
  rec.ui.hidden = false;
  updateRecUi();
  clearInterval(rec.iv);
  rec.iv = setInterval(updateRecUi, 500);
  $('[data-cm=rec]') && $('[data-cm=rec]').classList.add('on');
}
function updateRecUi() {
  if (!rec.ui) return;
  rec.ui.classList.toggle('paused', rec.paused);
  rec.ui.querySelector('.tm').textContent = (rec.paused ? '멈춤 ' : '') + fmt(recTime());
  { const pz = rec.ui.querySelector('.pz'); if (pz.dataset.st !== String(rec.paused)) { pz.dataset.st = String(rec.paused); pz.innerHTML = `<svg><use href="#i-${rec.paused ? 'play' : 'pause'}"/></svg>`; } }
}
function hideRecUi() { if (rec.ui) rec.ui.hidden = true; $('[data-cm=rec]') && $('[data-cm=rec]').classList.remove('on'); }
function showSavedToast(p, dur) {
  const t = el('div', 'rec-saved');
  t.innerHTML = '<b>수업 녹화를 저장했어요</b><span class="p"></span><div class="bt"><button class="pl">다시보기</button><button class="fd">폴더에서 보기</button><button class="x">닫기</button></div>';
  t.querySelector('.p').textContent = `${p.split(/[\\/]/).pop()} · ${fmt(dur)}`;
  t.querySelector('.pl').onclick = () => { t.remove(); openPlayer(p); };
  t.querySelector('.fd').onclick = () => native.recReveal(p);
  t.querySelector('.x').onclick = () => t.remove();
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 15000);
}

// =====================================================================
// ③ 다시보기 창: 녹화 목록 + 영상 + 문제별 구간(눌러서 그 자리로) + 배속
// =====================================================================
let player = null;
export async function openPlayer(focusPath) {
  if (!player) {
    const d = el('dialog', '');
    d.id = 'recDlg';
    d.innerHTML = `<div class="rp-head"><h2>수업 녹화 다시보기</h2><span class="sp"></span><button class="icon-btn rp-x" title="닫기 (Esc)"><svg><use href="#i-close"/></svg></button></div>
      <div class="rp-body"><div class="rp-list"></div><div class="rp-main"><video controls preload="metadata"></video>
      <div class="rp-ctl"><span class="rp-name"></span><span class="sp"></span><div class="seg sm rp-speed"></div><button class="rp-fd">폴더에서 보기</button><button class="rp-pdf">PDF 열기</button></div>
      <div class="rp-ch"></div></div></div>`;
    document.body.appendChild(d);
    d.querySelector('.rp-x').onclick = () => d.close();
    d.addEventListener('close', () => { const v = d.querySelector('video'); v.pause(); });
    d.addEventListener('keydown', (e) => {
      const v = d.querySelector('video');
      if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); v.paused ? v.play() : v.pause(); }
      else if (e.key === 'ArrowRight') { v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 5); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { v.currentTime = Math.max(0, v.currentTime - 5); e.preventDefault(); }
    });
    const sp = d.querySelector('.rp-speed');
    for (const r of [1, 1.25, 1.5, 2]) {
      const b = el('button', r === 1 ? 'on' : '', r + '×');
      b.onclick = () => { d.querySelector('video').playbackRate = r; sp.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
      sp.appendChild(b);
    }
    d.querySelector('video').addEventListener('timeupdate', markChapterNow);
    player = d;
  }
  const list = (await native.recList().catch(() => [])) || [];
  const box = player.querySelector('.rp-list');
  box.replaceChildren();
  if (!list.length) box.appendChild(el('div', 'rp-empty', '아직 녹화가 없어요. 수업 모드 막대의 녹화 단추로 시작해요.'));
  let lastDay = '';
  for (const r of list) {
    const day = new Date(r.mtime).toLocaleDateString((window.__loc || 'ko-KR'), { month: 'long', day: 'numeric', weekday: 'short' });
    if (day !== lastDay) { box.appendChild(el('div', 'rp-day', day)); lastDay = day; }
    const it = el('button', 'rp-it');
    it.dataset.path = r.path;
    const dur = r.side && r.side.duration ? fmt(r.side.duration) : '';
    it.append(el('b', '', (r.side && r.side.name ? r.side.name.replace(/\.pdf$/i, '') : r.name.replace(/\.(mp4|webm)$/i, ''))), el('small', '', `${new Date(r.mtime).toLocaleTimeString((window.__loc || 'ko-KR'), { hour: 'numeric', minute: '2-digit' })}${dur ? ' · ' + dur : ''} · ${(r.size / 1048576).toFixed(0)}MB`));
    it.onclick = () => load(r);
    box.appendChild(it);
  }
  if (!player.open) player.showModal();
  const pick = list.find((x) => x.path === focusPath) || list[0];
  if (pick) load(pick);
}
let cur = null;
function load(r) {
  cur = r;
  const d = player;
  d.querySelectorAll('.rp-it').forEach((x) => x.classList.toggle('on', x.dataset.path === r.path));
  const v = d.querySelector('video');
  v.src = native.recUrl ? native.recUrl(r.path) : 'app://rec/?p=' + encodeURIComponent(r.path);
  v.playbackRate = +((d.querySelector('.rp-speed .on') || {}).textContent || '1').replace('×', '') || 1;
  d.querySelector('.rp-name').textContent = r.name; d.querySelector('.rp-name').dataset.noi18n = '';
  d.querySelector('.rp-fd').onclick = () => native.recReveal(r.path);
  const pdf = r.side && r.side.pdf;
  const pb = d.querySelector('.rp-pdf');
  pb.hidden = !pdf;
  pb.onclick = () => { if (pdf) native.openPaths([pdf]); };
  const ch = d.querySelector('.rp-ch');
  ch.replaceChildren();
  const chapters = (r.side && r.side.chapters) || [];
  if (chapters.length) ch.appendChild(el('div', 'rp-cht', '문제별로 바로 가기'));
  chapters.forEach((c, i) => {
    const b = el('button', 'rp-c');
    b.dataset.t = c.t;
    b.append(el('span', 't', fmt(c.t)), el('span', 'l', c.label));
    b.onclick = () => { v.currentTime = c.t + (i ? 0.05 : 0); v.play().catch(() => {}); };
    ch.appendChild(b);
  });
}
function markChapterNow() {
  const v = player.querySelector('video');
  const bs = [...player.querySelectorAll('.rp-c')];
  let on = null;
  for (const b of bs) if (+b.dataset.t <= v.currentTime + 0.2) on = b;
  bs.forEach((b) => b.classList.toggle('on', b === on));
}
window.__recPlayer = { open: openPlayer };

// =====================================================================
// 수업 모드와 이어 붙이기
// =====================================================================
on('classslide', () => {
  const ci = classInfo();
  if (rec.on) { if (ci.active) markChapter(); else stopRecording(); }
  if (!ci.active) { if (memo.ui && memo.ui.isOpen) { memo.ui.save(); memo.ui.box.hidden = true; } }
  else if (memo.open) { const u = memoUI(); if (!u.isOpen) u.open(memoKey()); else u.show(memoKey()); }
  // 메모가 있는 문제는 단추에 점
  if (ci.active) markMemoBtn();
});
// 발표자 화면을 켜면 메모 창도 (선생님 화면에만 보이니까)
on('presenter', (v) => { if (v && ls.get('presenterMemo', PRESENTER_MEMO_DEFAULT)) setTimeout(() => toggleMemo(true), 350); });
setClassHooks({
  key: (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === 'j') { toggleMemo(); return true; }
    if (k === 'r' && !e.shiftKey) { if (!rec.on) startRecording(); else toast('녹화 중이에요 — 끝내려면 위의 [끝내기]', false, 1800); return true; }
    return false;
  },
  bar: (what) => {
    if (what === 'memo') { toggleMemo(); return true; }
    if (what === 'rec') { if (rec.on) stopRecording(); else startRecording(); return true; }
    return false;
  },
});
window.__rec = { start: startRecording, stop: stopRecording, pause: pauseRecording, get state() { return { on: rec.on, paused: rec.paused, path: rec.path, chapters: rec.chapters, mime: rec.mime, t: recTime() }; } };
void isPresenter;
