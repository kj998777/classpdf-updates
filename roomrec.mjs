// 실시간 수업 녹화 (12/10): 선생님 기기에서만. 선생님이 보는 화면(문서·필기·수업 모드) + 오른쪽 아래 얼굴 작은 창 + 두 사람 목소리를 영상 한 개로
// - 화면: 수업 모드면 수업 모드 녹화·프로젝터와 같은 합성기(stagecap.mjs composeStage). 쪽 보기면 지금 쪽 전체 + 판서를 직접 그림
//   (아이패드는 쪽 그림을 iOS 가 따로 그려 웹 화면을 찍으면 빈 쪽 → 기기 엔진으로 쪽 그림을 받아 판서를 얹음)
// - 소리: 내 마이크 + 학생 소리를 한 줄로 섞음(AudioContext). 섞기를 못 하면 내 마이크만
// - 저장: 앱(아이패드·맥)은 수업 녹화 폴더(native.recStart/recChunk/recStop) → 수업 모드 녹화와 같은 '다시보기' 목록에 나옴
//   브라우저(시험용)는 파일을 받아 갈 수 있게 링크만
// - 녹화를 켜면 학생 화면에도 '녹화 중'이 보임 (room.mjs 가 알림)
import { toast, S, on } from './core.mjs';
import { isEn } from './i18n.mjs';
import { composeStage } from './stagecap.mjs';
import { strokeOps, strokesOps, coverOps, drawOps } from './lib/inkops.mjs';

const native = window.native || {};
const MIMES = ['video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const FPS = 15;
let rec = null;

export const recOn = () => !!rec;
export const recSecs = () => (rec ? (performance.now() - rec.t0) / 1000 : 0);

const W = 1280, H = 720;
const cache = { path: '', img: new Map(), ink: new Map(), ver: new Map() };
on('ann', (pages) => { if (!pages) { cache.ver.clear(); cache.ink.clear(); return; } for (const i of pages) cache.ver.set(i, (cache.ver.get(i) || 0) + 1); });

/** 쪽 그림: 앱은 기기 엔진(nativeRender)으로 한 번 그려 둠, 안 되면 화면에 그려진 쪽 캔버스를 그때그때 */
function pageImg(i) {
  if (cache.path !== S.path) { for (const b of cache.img.values()) { try { b && b.close && b.close(); } catch {} } cache.img.clear(); cache.ink.clear(); cache.path = S.path; }
  if (cache.img.has(i)) { const v = cache.img.get(i); if (v && v !== 'dom') return v; if (v === 'dom') return domPage(i); return null; }
  cache.img.set(i, null);
  (async () => {
    try {
      if (native.nativeRender && S.path) {
        const r = await native.nativeRender({ path: S.path, page: i, w: 1400, q: 0.85, pri: 'lo', id: 'rec' + i });
        if (r && r.bytes) { cache.img.set(i, await createImageBitmap(new Blob([r.bytes], { type: 'image/jpeg' }))); return; }
      }
    } catch {}
    cache.img.set(i, 'dom');
  })();
  return domPage(i);
}
function domPage(i) {
  const pg = document.querySelectorAll('#pages .page')[i];
  const c = pg && pg.querySelector('canvas.pdf, img.pdf, img');
  if (!c) return null;
  if (c.tagName === 'CANVAS' && (!c.width || !c.height)) return null;
  if (c.tagName === 'IMG' && !(c.complete && c.naturalWidth)) return null;
  return c;
}
/** 쪽 판서(가림막 포함) — 바뀐 쪽만 다시 그림 */
function inkLayer(i, pw, ph) {
  const ver = cache.ver.get(i) || 0, key = `${pw}x${ph}`;
  let c = cache.ink.get(i);
  if (c && c._ver === ver && c._key === key) return c;
  if (!c) { c = document.createElement('canvas'); cache.ink.set(i, c); }
  c.width = pw; c.height = ph; c._ver = ver; c._key = key;
  const ctx = c.getContext('2d'); ctx.clearRect(0, 0, pw, ph);
  const a = S.ann[i];
  if (a) {
    const map = (x, y) => [x * pw, y * ph];
    try { if (a.strokes && a.strokes.length) drawOps(ctx, strokesOps(a.strokes, map, Math.hypot(pw, ph))); } catch (err) { console.error(err); }
    try { for (const cv of a.covers || []) drawOps(ctx, coverOps(cv, map, false)); } catch {}
  }
  return c;
}

/** 얼굴 작은 창 (영상에 그림이 있을 때만). 아래 끝(y)에 맞춰 그리고 높이를 돌려줌 */
function tile(ctx, vid, x, y, w) {
  if (!vid || vid.readyState < 2 || !vid.videoWidth) return 0;
  const s = vid.srcObject; const vt = s && s.getVideoTracks && s.getVideoTracks()[0];
  if (vt && (!vt.enabled || vt.muted)) return 0;
  const h = Math.round((w * vid.videoHeight) / vid.videoWidth);
  const box = () => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y - h, w, h, 10); else ctx.rect(x, y - h, w, h); };
  ctx.save(); box(); ctx.clip();
  try { ctx.drawImage(vid, x, y - h, w, h); } catch {}
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2; box(); ctx.stroke();
  return h;
}
const hasFace = (v) => !!(v && v.readyState >= 2 && v.videoWidth);

function drawFrame(ctx, io) {
  const cm = document.getElementById('cm-stage');
  const m = 16;
  if (cm && cm.offsetParent && cm.clientWidth > 0) {
    // 수업 모드: 학생 화면 창·수업 녹화와 같은 그림 + 오른쪽 아래 얼굴
    try { composeStage(ctx, W, H); } catch {}
    let y = H - m; const tw = 260;
    const h1 = tile(ctx, io.remoteVideo, W - m - tw, y, tw); if (h1) y -= h1 + m;
    tile(ctx, io.localVideo, W - m - 180, y, 180);
    return;
  }
  // 쪽 보기: 지금 쪽 전체를 왼쪽에, 얼굴은 오른쪽 줄에
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = '#2a2d33'; ctx.fillRect(0, 0, W, H);
  const faces = hasFace(io.remoteVideo) || hasFace(io.localVideo);
  const fw = faces ? 280 : 0;
  const i = Math.max(0, Math.min((S.sizes ? S.sizes.length : 1) - 1, S.current || 0));
  const sz = S.sizes && S.sizes[i];
  if (sz) {
    const aw = W - fw - 2 * m, ah = H - 2 * m - 22; // 아래 22px: 쪽 번호
    const k = Math.min(aw / sz.w, ah / sz.h);
    const pw = Math.round(sz.w * k), ph = Math.round(sz.h * k);
    const px = Math.round(m + (aw - pw) / 2), py = Math.round(m + (ah - ph) / 2);
    ctx.fillStyle = '#fff'; ctx.fillRect(px, py, pw, ph);
    const img = pageImg(i);
    if (img) { try { ctx.drawImage(img, px, py, pw, ph); } catch {} }
    try { ctx.drawImage(inkLayer(i, pw, ph), px, py); } catch {}
    // 쓰는 중인 선: 학생 것(쪽 위 캔버스) + 내 것(아직 쪽에 안 들어간 획)
    for (const c of (io.liveCanvases && io.liveCanvases(i)) || []) { try { if (c.width) ctx.drawImage(c, px, py, pw, ph); } catch {} }
    const mine = io.myLive && io.myLive(i);
    if (mine && mine.pts && mine.pts.length && !((S.ann[i] && S.ann[i].strokes) || []).includes(mine)) {
      try { drawOps(ctx, strokeOps(mine, (x, y) => [px + x * pw, py + y * ph], Math.hypot(pw, ph))); } catch {}
    }
    // 쪽 번호
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = '600 15px -apple-system, "Apple SD Gothic Neo", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center'; ctx.fillText(`${i + 1} / ${S.sizes.length}쪽`, px + pw / 2, H - 9);
  }
  if (faces) {
    let y = H - m; const x0 = W - fw;
    const h1 = tile(ctx, io.remoteVideo, x0, y, fw - m); if (h1) y -= h1 + m;
    tile(ctx, io.localVideo, x0 + Math.round((fw - m) * 0.35), y, Math.round((fw - m) * 0.65));
  }
}

/**
 * 녹화 시작. io = { local, remote(), remoteVideo, localVideo, name, liveCanvases(i), myLive(i) }
 * @returns {Promise<boolean>}
 */
export async function startRoomRec(io) {
  if (rec) return true;
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) { toast('이 기기에선 녹화를 못 해요', true); return false; }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { alpha: false });
  const draw = () => { try { drawFrame(ctx, io); } catch (err) { console.error(err); } };
  draw();
  const vs = cv.captureStream(FPS);
  // 소리 섞기
  let ac = null, dest = null, srcs = [];
  const audio = [];
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    ac = new AC(); dest = ac.createMediaStreamDestination();
    if (ac.state === 'suspended') await ac.resume().catch(() => {});
    const add = (st) => { if (st && st.getAudioTracks().length) { const n = ac.createMediaStreamSource(new MediaStream(st.getAudioTracks())); n.connect(dest); srcs.push(n); } };
    add(io.local); add(io.remote && io.remote());
    audio.push(...dest.stream.getAudioTracks());
  } catch { ac = null; if (io.local) audio.push(...io.local.getAudioTracks().map((t) => t.clone())); }
  const stream = new MediaStream([...vs.getVideoTracks(), ...audio]);
  const mime = MIMES.find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || '';
  let mr;
  try { mr = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 }); }
  catch (err) { try { ac && ac.close(); } catch {} toast('녹화를 시작하지 못했어요: ' + (err && err.message || err), true); return false; }
  const type = mr.mimeType || mime || 'video/mp4';
  const ext = /webm/.test(type) ? 'webm' : 'mp4';
  const name = (isEn ? 'Live class' : '실시간 수업') + (io.name ? ' ' + String(io.name).replace(/\.pdf$/i, '') : ''); // (12/11) 영어판은 파일 이름도 영어
  let id = null, path = null;
  if (native.recStart) { try { const r = await native.recStart({ name, pdf: S.path || null, ext, startedAt: Date.now(), mime: type }); id = r.id; path = r.path; } catch {} }
  rec = { mr, cv, ctx, ac, dest, srcs, io, id, path, type, ext, name, parts: [], q: Promise.resolve(), t0: performance.now(), chapters: [], bytes: 0, fail: 0 };
  const r0 = rec;
  mr.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return;
    const r = r0; // 끝낼 때 마지막 조각은 rec 를 비운 뒤에 옴 → 이 녹화 것을 붙잡아 둠
    // (12/11) 파일에 못 쓰면(저장 공간이 다 참 등) 한 번 알리고 녹화를 멈춤 — 예전엔 조용히 빈 녹화가 이어졌음
    if (r.id) r.q = r.q.then(async () => { try { const n = await native.recChunk(r.id, new Uint8Array(await e.data.arrayBuffer())); if (n === false) throw new Error('쓰기 실패'); r.bytes = n || r.bytes; } catch (err) { console.error(err); if (!r.fail++) { toast('녹화 파일에 쓰지 못하고 있어요 — 기기 저장 공간을 확인해 주세요. 여기까지 저장하고 녹화를 멈출게요', true, 6000); window.dispatchEvent(new Event('room-rec-fail')); } } });
    else r.parts.push(e.data);
  };
  rec.iv = setInterval(draw, Math.round(1000 / FPS));
  chapter(true);
  mr.start(1000);
  return true;
}

/** 학생이 다시 들어와 소리 줄이 바뀌면 섞기에 다시 연결 */
export function roomRecRemote(stream) {
  if (!rec || !rec.ac || !stream || !stream.getAudioTracks().length) return;
  try { const n = rec.ac.createMediaStreamSource(new MediaStream(stream.getAudioTracks())); n.connect(rec.dest); rec.srcs.push(n); } catch {}
}

function chapter(force) {
  if (!rec) return;
  const page = S.current || 0, label = `${page + 1}쪽`;
  const t = Math.round(recSecs() * 10) / 10;
  const last = rec.chapters[rec.chapters.length - 1];
  if (!force && last && last.page === page) return;
  if (last && t - last.t < 1.5) rec.chapters.pop(); // 훑어 넘길 때 잘게 쪼개지지 않게
  if (rec.chapters.length && rec.chapters[rec.chapters.length - 1].page === page) return;
  rec.chapters.push({ t, label, page });
}
on('current', () => chapter(false));

/** 녹화 끝 → 저장. 돌려줌: { path } (앱) | { url, name } (브라우저) | null */
export async function stopRoomRec() {
  const r = rec; if (!r) return null;
  rec = null;
  clearInterval(r.iv);
  const duration = (performance.now() - r.t0) / 1000;
  await new Promise((res) => { r.mr.onstop = res; try { r.mr.stop(); } catch { res(); } setTimeout(res, 4000); });
  await r.q;
  try { for (const n of r.srcs) n.disconnect(); r.ac && r.ac.close(); } catch {}
  try { r.mr.stream.getTracks().forEach((t) => t.stop()); } catch {}
  if (r.id) {
    let out = null; try { out = await native.recStop(r.id, { duration, chapters: r.chapters }); } catch {}
    return out && out.path ? { path: out.path, duration } : null;
  }
  if (!r.parts.length) return null;
  const blob = new Blob(r.parts, { type: r.type });
  return { url: URL.createObjectURL(blob), name: `${r.name}.${r.ext}`, duration, size: blob.size };
}
window.__roomRec = { on: recOn, secs: recSecs };
