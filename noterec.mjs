// 녹음 + 필기 (굿노트처럼): 녹음하는 동안 쓴 획마다 녹음 속 시각을 남김
// - 다시 들으면 아직 안 쓴 필기는 흐리게 → 소리에 맞춰 필기가 진해짐
// - 필기를 펜(마우스)으로 터치 → 그 획을 쓰던 순간부터 재생
// - 전사(글로 받아쓰기): transcribe.mjs (Whisper, 기기 안에서)
// 저장: native.noteRec* (아이패드: 문서 폴더 .classpdf/rec/<경로해시>/, 맥·윈도우: 사용자 자료 폴더 note-rec/)
import { S, $, on, emit, toast } from './core.mjs';
import { REPLAY } from './lib/ink.mjs';
import { el, mmss } from './lib/dom.mjs';

const native = window.native;
const TRANSCRIBE = true; // 11/17: 받아쓰기 켬 — Whisper small 을 기기 안에서 (transcribe.mjs)
const R = { on: false, paused: false, id: null, mr: null, chunks: [], t0: 0, pausedMs: 0, pauseAt: 0, stream: null, doc: null, mime: '' };
const PLAY = { list: [], cur: null, audio: null, url: null, raf: 0, follow: true, lastT: -1 };
const MIMES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
const fmt = mmss;
const supported = () => !!(native && native.noteRecSave && typeof MediaRecorder !== 'undefined' && navigator.mediaDevices);

/** 지금 녹음 중이면 {id, t(ms)} — 획을 쓰기 시작할 때 부름 (ink/input.mjs) */
export function recNow() {
  if (!R.on || R.paused || R.doc !== S.path) return null;
  return { id: R.id, t: Math.round(performance.now() - R.t0 - R.pausedMs) };
}
window.__recNow = recNow;

// ---------- 녹음 ----------
export async function recStart() {
  if (R.on || R.starting) return true;
  R.starting = true;
  try { return await recStart0(); } finally { R.starting = false; }
}
async function recStart0() {
  if (!S.pdf || !S.path) { toast('PDF를 먼저 열어 주세요'); return false; }
  if (!supported()) { toast('이 기기에선 녹음을 못 해요', true); return false; }
  if (window.__plan && !window.__plan.gate('noterec')) return false;
  stopPlay();
  try {
    if (native.micAccess && !(await native.micAccess())) throw new Error('마이크 허용이 안 돼 있어요');
    R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (err) { toast('마이크를 쓸 수 없어요: ' + (err && err.message || err), true, 5000); return false; }
  R.mime = MIMES.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || '';
  try { R.mr = new MediaRecorder(R.stream, { mimeType: R.mime || undefined, audioBitsPerSecond: 64000 }); } catch (err) { R.stream.getTracks().forEach((t) => t.stop()); toast('녹음을 시작하지 못했어요: ' + err.message, true); return false; }
  R.chunks = [];
  R.mr.ondataavailable = (e) => { if (e.data && e.data.size) R.chunks.push(e.data); };
  R.mr.start(1000);
  Object.assign(R, { on: true, paused: false, id: 'r' + Date.now().toString(36), t0: performance.now(), pausedMs: 0, doc: S.path, startedAt: Date.now() });
  paintBar();
  tick();
  // 플랜 맛보기(무료: 한 번에 5분): 시간이 되면 저장하고 멈춤
  const left = window.__plan ? window.__plan.trialLeft('noterec') : Infinity;
  clearTimeout(R.trialT);
  if (left !== Infinity && left > 0) { const id = R.id; R.trialT = setTimeout(async () => { if (!R.on || R.id !== id) return; await recStop(); toast('무료 맛보기는 한 번에 5분까지 녹음해요 — 여기까지 저장했어요', false, 5000); }, left * 1000); }
  return true;
}
export function recPause() {
  if (!R.on) return;
  if (!R.paused) { R.paused = true; R.pauseAt = performance.now(); try { R.mr.pause(); } catch {} }
  else { R.paused = false; R.pausedMs += performance.now() - R.pauseAt; try { R.mr.resume(); } catch {} }
  paintBar();
}
export async function recStop() {
  if (!R.on) return null;
  const mr = R.mr, doc = R.doc, id = R.id, stream = R.stream, chunks = R.chunks, mime = R.mime, startedAt = R.startedAt;
  const dur = (performance.now() - R.t0 - R.pausedMs - (R.paused ? performance.now() - R.pauseAt : 0)) / 1000;
  R.on = false;
  await new Promise((res) => { mr.onstop = res; try { mr.stop(); } catch { res(); } });
  stream.getTracks().forEach((t) => t.stop());
  const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/mp4' });
  const ext = /webm/.test(blob.type) ? 'webm' : 'm4a';
  const list = await listRecs(doc);
  const d = new Date(startedAt);
  const rec = { id, file: `${id}.${ext}`, name: `녹음 ${list.length + 1} · ${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, dur: +dur.toFixed(2), at: startedAt, mime: blob.type };
  try { await native.noteRecSave(doc, rec, new Uint8Array(await blob.arrayBuffer())); }
  catch (err) { toast('녹음을 저장하지 못했어요: ' + (err && err.message || err), true, 6000); paintBar(); return null; }
  toast(`녹음을 저장했어요 (${fmt(dur)})`);
  if (doc === S.path) { PLAY.list = await listRecs(doc); }
  paintBar();
  return rec;
}
let ticking = false;
function tick() { if (ticking) return; ticking = true; tick0(); }
function tick0() { if (!R.on) { ticking = false; return; } const el = $('#nrec-time'); if (el) el.textContent = fmt((performance.now() - R.t0 - R.pausedMs - (R.paused ? performance.now() - R.pauseAt : 0)) / 1000); setTimeout(tick0, 500); }

// ---------- 다시 듣기 ----------
export async function listRecs(doc = S.path) { try { return ((await native.noteRecList(doc)) || []).filter((r) => r && r.file); } catch { return []; } }
async function urlOf(doc, rec) {
  if (native.noteRecUrl) return native.noteRecUrl(doc, rec.file);
  const b = await native.noteRecRead(doc, rec.file);
  if (!b) throw new Error('녹음 파일을 찾지 못했어요');
  return URL.createObjectURL(new Blob([b], { type: rec.mime || (/webm$/.test(rec.file) ? 'audio/webm' : 'audio/mp4') }));
}
export async function play(rec, at = 0) {
  if (R.on) return;
  if (!rec) return;
  stopPlay(true);
  PLAY.cur = rec;
  const gen = (PLAY.gen = (PLAY.gen || 0) + 1), doc = S.path;
  let url;
  try { url = await urlOf(doc, rec); } catch (err) { toast(String(err && err.message || err), true); return; }
  // 기다리는 사이 다른 재생을 시작했거나 문서를 바꿨으면 이건 버림 (소리가 겹치지 않게)
  if (gen !== PLAY.gen || doc !== S.path) { if (url && url.startsWith('blob:')) URL.revokeObjectURL(url); return; }
  const a = new Audio();
  a.preload = 'auto';
  PLAY.url = url;
  a.src = PLAY.url;
  a.playbackRate = PLAY.rate || 1;
  PLAY.audio = a;
  a.addEventListener('loadedmetadata', () => { if (at) a.currentTime = at; });
  a.addEventListener('ended', () => paintBar());
  a.addEventListener('play', stateChanged); a.addEventListener('pause', stateChanged);
  a.play().catch((err) => toast('재생을 못 했어요: ' + (err && err.message || err), true));
  REPLAY.id = rec.id; REPLAY.t = at * 1000; REPLAY.on = PLAY.follow;
  emit('ann', null);
  paintBar();
  loop();
}
function loop() {
  cancelAnimationFrame(PLAY.raf);
  const a = PLAY.audio;
  if (!a) return;
  const t = a.currentTime * 1000;
  // 아직 안 쓴 필기 흐리게: 시각이 바뀐 획이 있는 쪽만 다시 그림
  if (REPLAY.on && Math.abs(t - REPLAY.t) > 30) {
    const lo = Math.min(t, REPLAY.t), hi = Math.max(t, REPLAY.t);
    const pages = [];
    S.ann.forEach((pa, i) => { if (pa.strokes.some((s) => s.rec && s.rec.id === REPLAY.id && s.rec.t > lo && s.rec.t <= hi)) pages.push(i); });
    REPLAY.t = t;
    if (pages.length) emit('ann', pages);
  }
  const pos = $('#nrec-pos'), tm = $('#nrec-time');
  if (pos && !pos.__drag && a.duration) pos.value = String(a.currentTime / a.duration * 1000);
  if (tm) tm.textContent = `${fmt(a.currentTime)} / ${fmt(a.duration || PLAY.cur.dur || 0)}`;
  const pb = $('#nrec-play'); if (pb && pb.dataset.st !== String(a.paused)) { pb.dataset.st = String(a.paused); pb.innerHTML = `<svg><use href="#i-${a.paused ? 'play' : 'pause'}"/></svg>`; pb.title = a.paused ? '재생' : '잠깐 멈춤'; }
  PLAY.raf = requestAnimationFrame(loop);
}
export function stopPlay(keep) {
  cancelAnimationFrame(PLAY.raf);
  PLAY.gen = (PLAY.gen || 0) + 1;
  if (PLAY.audio) { PLAY.audio.pause(); PLAY.audio.src = ''; PLAY.audio = null; }
  if (PLAY.url && PLAY.url.startsWith('blob:')) URL.revokeObjectURL(PLAY.url);
  PLAY.url = null;
  if (!keep) PLAY.cur = null;
  if (REPLAY.id) { REPLAY.id = null; REPLAY.on = false; emit('ann', null); }
  changed();
}
function seek(sec) {
  const a = PLAY.audio;
  if (!a) return;
  a.currentTime = Math.max(0, sec);
  if (a.paused) a.play().catch(() => {});
}
/** 필기를 터치 → 그 획을 쓰던 순간부터 (viewer.mjs onTap 에서 부름). 처리했으면 true */
export function recTapAt(page, x, y) {
  if (!PLAY.cur || !S.ann[page]) return false;
  const aspect = S.sizes[page].h / S.sizes[page].w;
  let best = null, bd = 0.012;
  for (const s of S.ann[page].strokes) {
    if (!s.rec || s.rec.id !== PLAY.cur.id) continue;
    for (const q of s.pts) { const d = Math.hypot(q[0] - x, (q[1] - y) * aspect); if (d < bd) { bd = d; best = s; } }
  }
  if (!best) return false;
  if (!PLAY.audio) play(PLAY.cur, Math.max(0, best.rec.t / 1000 - 1)); else seek(best.rec.t / 1000 - 1);
  return true;
}
window.__recTap = recTapAt;

// ---------- 막대 (화면 아래) ----------
let bar = null;
// 작게 접기 (11/17): 녹음·재생 막대가 쪽을 가려서 → 왼쪽 아래 작은 알약(빨간 점·시간)으로. 누르면 다시 펼침. 고른 상태를 기억
let MINI = (() => { try { return localStorage.getItem('nrecMini') === '1'; } catch { return false; } })();
function setMini(v) { MINI = !!v; try { localStorage.setItem('nrecMini', MINI ? '1' : '0'); } catch {} paintBar(); }
/** 녹음 목록에서 한 녹음을 누름: 아래 막대를 열고 그 녹음 재생 (이미 그 녹음이면 재생/멈춤) */
export async function showRec(rec, autoplay = true) {
  if (!rec || R.on) return;
  PLAY.list = await listRecs();
  if (!bar) { bar = el('div', 'nrec-bar pop pp'); bar.id = 'nrec-bar'; document.body.appendChild(bar); }
  bar.hidden = false;
  const r = PLAY.list.find((x) => x.id === rec.id) || rec;
  if (PLAY.cur && PLAY.cur.id === r.id && PLAY.audio) { if (PLAY.audio.paused) PLAY.audio.play().catch(() => {}); else PLAY.audio.pause(); paintBar(); return; }
  stopPlay(); PLAY.cur = r; paintBar();
  if (autoplay) play(r);
}
/** 여러 녹음 지우기 (녹음 목록 고르기) */
export async function deleteRecs(ids) {
  if (PLAY.cur && ids.includes(PLAY.cur.id)) stopPlay();
  for (const id of ids) { try { await native.noteRecDelete(S.path, id); } catch {} }
  PLAY.list = await listRecs(); if (PLAY.cur && !PLAY.list.some((r) => r.id === PLAY.cur.id)) PLAY.cur = null;
  paintBar(); changed();
}
export async function togglePanel() {
  if (bar && !bar.hidden && !R.on) { bar.hidden = true; stopPlay(); return; }
  PLAY.list = await listRecs();
  if (!bar) { bar = el('div', 'nrec-bar pop pp'); bar.id = 'nrec-bar'; document.body.appendChild(bar); }
  bar.hidden = false;
  paintBar();
}
// 녹음 목록(쪽 목록 '녹음' 탭, recside.mjs)이 따라 그리게 알림
function changed() { emit('nrecs'); }
/** 재생·멈춤만 바뀜 → 목록은 다시 읽지 않고 표시만 (재생·멈춤마다 녹음 목록을 파일에서 다시 읽던 것) */
function stateChanged() { emit('nrecs', 'state'); }
function paintBar() {
  changed();
  if (!bar) return;
  bar.replaceChildren();
  bar.classList.toggle('live', R.on);
  const canMini = R.on || PLAY.list.length > 0;
  bar.classList.toggle('mini', MINI && canMini);
  bar.onclick = null;
  if (MINI && canMini) {
    // 접힌 모양: 녹음 중이면 점·시간, 재생 막대면 재생 단추·시간. 단추 밖을 누르면 펼침
    bar.title = '눌러서 펼치기';
    if (R.on) {
      const t = el('b', ''); t.id = 'nrec-time';
      bar.append(el('i', 'nrec-dot' + (R.paused ? ' paused' : '')), t);
      tick();
    } else {
      const cur = PLAY.cur || PLAY.list[PLAY.list.length - 1];
      const pb = el('button', 'btn sm icon nrec-play'); pb.innerHTML = '<svg><use href="#i-play"/></svg>'; pb.title = '재생'; pb.id = 'nrec-play';
      pb.onclick = (e) => { e.stopPropagation(); if (!PLAY.audio) play(PLAY.cur || cur); else if (PLAY.audio.paused) PLAY.audio.play(); else PLAY.audio.pause(); };
      const tm = el('b', 'nrec-tm', fmt((PLAY.cur || cur).dur || 0)); tm.id = 'nrec-time';
      PLAY.cur = PLAY.cur || cur;
      bar.append(pb, tm);
      if (PLAY.audio) loop();
    }
    const ex = el('span', 'nrec-expand'); ex.innerHTML = '<svg><use href="#i-up"/></svg>';
    bar.append(ex);
    bar.onclick = () => setMini(false);
    return;
  }
  bar.title = '';
  const mini = el('button', 'btn icon sm nrec-mini'); mini.innerHTML = '<svg><use href="#i-minus"/></svg>'; mini.title = '작게 접기 (쪽을 가리지 않게)'; mini.onclick = (e) => { e.stopPropagation(); setMini(true); };
  if (R.on) {
    const dot = el('i', 'nrec-dot' + (R.paused ? ' paused' : ''));
    const t = el('b', ''); t.id = 'nrec-time';
    const pz = el('button', 'btn sm', R.paused ? '이어서' : '잠깐 멈춤'); pz.onclick = recPause;
    const st = el('button', 'btn sm danger filled stop'); st.innerHTML = '<svg><use href="#i-stop"/></svg>끝내기'; st.onclick = recStop;
    bar.append(dot, el('span', '', R.paused ? '멈춤' : '녹음 중'), t, el('small', 'nrec-hint', '쓰는 필기가 녹음과 이어져요'), pz, st, mini);
    tick();
    return;
  }
  const rec = el('button', 'btn sm rec'); rec.innerHTML = '<svg><use href="#i-rec"/></svg>녹음'; rec.onclick = recStart;
  bar.appendChild(rec);
  if (PLAY.list.length) {
    const sel = el('select', 'nrec-sel field');
    for (const r of PLAY.list) { const o = el('option', '', r.name || r.id); o.value = r.id; sel.appendChild(o); }
    const cur = PLAY.cur || PLAY.list[PLAY.list.length - 1];
    sel.value = cur.id;
    sel.onchange = () => { const r = PLAY.list.find((x) => x.id === sel.value); stopPlay(); PLAY.cur = r; paintBar(); };
    const pb = el('button', 'btn sm nrec-play'); pb.innerHTML = '<svg><use href="#i-play"/></svg>'; pb.title = '재생'; pb.id = 'nrec-play';
    pb.onclick = () => { if (!PLAY.audio) play(PLAY.cur || cur); else if (PLAY.audio.paused) PLAY.audio.play(); else PLAY.audio.pause(); };
    const back = el('button', 'btn sm', '−10'); back.onclick = () => PLAY.audio && seek(PLAY.audio.currentTime - 10);
    const fwd = el('button', 'btn sm', '+10'); fwd.onclick = () => PLAY.audio && seek(PLAY.audio.currentTime + 10);
    const pos = el('input', 'nrec-pos'); pos.type = 'range'; pos.min = '0'; pos.max = '1000'; pos.value = '0'; pos.id = 'nrec-pos';
    pos.oninput = () => { pos.__drag = true; };
    pos.onchange = () => { pos.__drag = false; if (!PLAY.audio) play(PLAY.cur || cur, (+pos.value / 1000) * (PLAY.cur || cur).dur); else seek((+pos.value / 1000) * (PLAY.audio.duration || 0)); };
    const tm = el('b', 'nrec-tm', `0:00 / ${fmt((PLAY.cur || cur).dur || 0)}`); tm.id = 'nrec-time';
    const rate = el('button', 'btn sm', `${PLAY.rate || 1}×`);
    rate.onclick = () => { const R2 = [1, 1.25, 1.5, 2, 0.75]; PLAY.rate = R2[(R2.indexOf(PLAY.rate || 1) + 1) % R2.length]; if (PLAY.audio) PLAY.audio.playbackRate = PLAY.rate; rate.textContent = PLAY.rate + '×'; };
    const fol = el('button', 'btn sm' + (PLAY.follow ? ' on' : ''), '필기 따라 보기');
    fol.title = '아직 안 쓴 필기는 흐리게 — 소리에 맞춰 진해져요. 필기를 펜으로 터치하면 그때부터 재생';
    fol.onclick = () => { PLAY.follow = !PLAY.follow; REPLAY.on = PLAY.follow && !!REPLAY.id; fol.classList.toggle('on', PLAY.follow); emit('ann', null); };
    const tr = el('button', 'btn sm', '받아쓰기');
    tr.onclick = () => openTranscript(PLAY.cur || cur);
    const more = el('button', 'btn sm'); more.innerHTML = '<svg><use href="#i-more"/></svg>'; more.title = '더 보기';
    more.onclick = () => recMenu(PLAY.cur || cur);
    PLAY.cur = PLAY.cur || cur;
    // 받아쓰기(Whisper)는 모델을 인터넷에서 받아야 해서 앱 보안 설정(CSP)을 바꿔야 함 → 허락 받은 뒤 켬
    if (!TRANSCRIBE) tr.hidden = true;
    bar.append(sel, back, pb, fwd, pos, tm, rate, fol, tr, more);
  } else bar.appendChild(el('small', 'nrec-hint', '녹음하면서 쓰면, 나중에 소리에 맞춰 필기를 다시 볼 수 있어요'));
  const x = el('button', 'btn icon sm x'); x.innerHTML = '<svg><use href="#i-close"/></svg>'; x.title = '닫기'; x.onclick = () => { bar.hidden = true; stopPlay(); };
  if (PLAY.list.length) bar.appendChild(mini);
  bar.appendChild(x);
  if (PLAY.audio) loop();
}
export function recMenu(rec) {
  // 작은 창: 이름 바꾸기 · 지우기 (prompt/confirm 은 맥·윈도우 앱에서 안 됨)
  const bg = el('div', 'nrec-modal'), box = el('div', 'nrec-box dlg w420');
  const inp = el('input', 'field'); inp.value = rec.name || '';
  const save = el('button', 'btn filled pri', '이름 저장'), del = el('button', 'btn danger', '녹음 삭제'), no = el('button', 'btn', '닫기');
  // 내보내기 (11/18): 맥·윈도우는 저장 창, 아이패드·안드로이드는 공유 창(파일에 저장·카톡·메일 등)
  const ex = el('button', 'btn nrec-export', '내보내기');
  ex.hidden = !native.noteRecExport;
  box.append(el('b', '', '녹음'), inp, el('div', 'nrec-row'), el('small', '', '삭제해도 필기는 그대로 남아요.'));
  box.children[2].append(save, ex, del, no);
  ex.onclick = async () => {
    ex.disabled = true;
    try {
      const r = await native.noteRecExport(S.path, rec.id, ex.getBoundingClientRect());
      if (r && r.ok && r.path) toast('녹음을 내보냈어요: ' + String(r.path).split(/[\\/]/).pop());
      else if (r && r.error) toast('내보내지 못했어요: ' + r.error, true);
    } catch (err) { toast('내보내지 못했어요: ' + (err && err.message || err), true); }
    ex.disabled = false;
  };
  bg.appendChild(box); document.body.appendChild(bg);
  const close = () => bg.remove();
  no.onclick = close;
  save.onclick = async () => { await native.noteRecUpdate(S.path, rec.id, { name: inp.value.trim() || rec.name }); close(); PLAY.list = await listRecs(); PLAY.cur = PLAY.list.find((r) => r.id === rec.id) || null; paintBar(); };
  del.onclick = async () => {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = '정말 삭제'; return; }
    stopPlay(); await native.noteRecDelete(S.path, rec.id); close();
    PLAY.list = await listRecs(); PLAY.cur = null; paintBar();
  };
}

// ---------- 받아쓰기 ----------
async function openTranscript(rec) {
  const { transcribeRec, transcriptView } = await import('./transcribe.mjs');
  transcriptView(rec, { seek: (t) => { if (!PLAY.audio || PLAY.cur !== rec) play(rec, t); else seek(t); }, run: (onP) => transcribeRec(rec, (r) => urlOf(S.path, r), onP) });
}

// 문서가 바뀌면: 녹음 중이면 끝내고 저장, 재생은 멈춤
on('docloaded', async () => {
  if (R.on && R.doc !== S.path) await recStop();
  stopPlay();
  PLAY.list = [];
  if (bar && !bar.hidden) { PLAY.list = await listRecs(); paintBar(); }
  // 녹음이 있는 문서면 단추에 표시
  const b = document.querySelector('[data-act=noterec]');
  if (b) { const l = await listRecs(); b.classList.toggle('has', l.length > 0); }
});
// 앱을 닫거나(맥·윈도우) 아이패드에서 앱을 내리면: 녹음을 끝내고 저장 (소리 조각이 메모리에만 있어서)
window.addEventListener('pagehide', () => { if (R.on) recStop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && R.on && native && native.platform === 'ios') recStop(); });
export const recState = () => ({ on: R.on, paused: R.paused, id: R.id, playing: !!(PLAY.audio && !PLAY.audio.paused), cur: PLAY.cur && PLAY.cur.id });
window.__noteRec = { recStart, recStop, recPause, play, stopPlay, togglePanel, recTapAt, recState, PLAY, R };
