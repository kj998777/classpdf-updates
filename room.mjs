// 실시간 방 (시험판 2, 12/08): 선생님이 방을 열면 학생이 방 번호로 들어와 1대1 화상 + 같은 문서에 같이 필기
// - 방 연결(누가 들어왔나·연결 정보 주고받기): Cloudflare 방 서버 (12/22, server/room · roomnet.mjs). 학생은 선생님이 [들이기]를 눌러야 들어옴
// - 영상·소리·파일·필기: 두 기기가 직접 연결(WebRTC). 파일과 필기는 데이터 채널로
// - 문서: 선생님이 열어 둔 PDF 를 학생에게 알림 → 학생이 [받기] 하면 파일을 보내 '받은 수업 자료' 폴더에 저장하고 엶 (같은 파일이 이미 열려 있으면 바로)
// - 필기: 쪽 단위로 주고받아 합침 (기기 간 동기화가 쓰는 lib/sync-merge.js 의 세 갈래 합치기 — 서로 쓴 획은 둘 다 남고, 지운 획은 지워짐)
// - 쪽 따라가기: 선생님이 넘기면 학생 화면도 그 쪽으로 (학생이 끌 수 있음)
// - 중계 서버(TURN, 12/10): 직접 연결이 막힌 와이파이(약 5건 중 1건)는 Cloudflare 중계로. 접속 정보는 방 서버가 선생님이 학생을 들인 뒤에만 줌
// - 녹화(12/10, roomrec.mjs): 선생님만. 켜면 학생 화면에도 '녹화 중' 표시
// - 학생 웹 참여(12/10): 앱이 없는 폰·컴퓨터 브라우저에서 링크로 들어옴 (web-join.mjs)
import { toast, S, on, annChanged } from './core.mjs';
import { normalizeAnn } from './lib/geometry.mjs';
import { strokeOps, drawOps } from './lib/inkops.mjs';
import { isClassMode, classInfo, classGotoSlide, exitClassMode, classRebuild, classLivePaint } from './classmode.mjs';
import { connect, newCode } from './roomnet.mjs';
import { startRoomRec, stopRoomRec, roomRecRemote, recOn, recSecs } from './roomrec.mjs';

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const hasTurn = (list) => (list || []).some((x) => [].concat(x.urls || []).some((u) => /^turns?:/.test(u)));
const FRAG = 48000, CHUNK0 = 60000; // 글 메시지 조각 크기 · 파일 조각 크기 (아이패드 Safari 는 한 번에 64KB·쌓아 둘 수 있는 양에 한도가 있어 넘으면 'Trying to send too much data')
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
// 학생 웹 참여 주소 (12/10): 앱이 없는 학생은 이 링크·QR 로 브라우저에서 들어옴 (webjoin.js)
export const JOIN_URL = 'https://kj998777.github.io/classpdf-updates/';
export const joinLink = (code) => JOIN_URL + '?c=' + code;
const native = window.native || {};
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB');

let R = null; // 지금 방

// ---------- 화질 (12/10 비용 계산) ----------
// 영상이 쓰는 양을 정해 둠 — 정하지 않으면 브라우저가 망이 허락하는 만큼(측정: 640×480 에서 0.5~1.8Mbps) 올려
// 중계 서버(TURN)를 거칠 때 비용이 들쭉날쭉. 소리는 측정 35~36kbps.
export const QUALITY = {
  save: { name: '데이터 절약', kbps: 300, fps: 15, h: 360 },
  normal: { name: '보통', kbps: 600, fps: 24, h: 480 },
  sharp: { name: '선명', kbps: 1500, fps: 30, h: 480 },
};
const AUDIO_KBPS = 40;
export function qualityKey() { try { const k = localStorage.getItem('roomQuality'); return QUALITY[k] ? k : 'normal'; } catch { return 'normal'; } }
/** 한 시간에 주고받는 양(GB, 두 방향 합) — 화면 안내·비용 계산용 */
export const gbPerHour = (k) => (((QUALITY[k] || QUALITY.normal).kbps + AUDIO_KBPS) * 3600 / 8 / 1e6) * 2;
export function setQuality(k) {
  if (!QUALITY[k]) return;
  try { localStorage.setItem('roomQuality', k); } catch {}
  if (R) { applyQuality(); if (R.ui && R.ui.qb) R.ui.qb.textContent = '화질: ' + QUALITY[k].name; }
}
async function applyQuality() {
  if (!R) return;
  const q = QUALITY[qualityKey()];
  const vt = R.stream && R.stream.getVideoTracks()[0];
  if (vt && vt.applyConstraints) vt.applyConstraints({ height: { ideal: q.h }, frameRate: { ideal: q.fps } }).catch(() => {});
  const pc = R.pc; if (!pc || !pc.getSenders) return;
  for (const sd of pc.getSenders()) {
    if (!sd.track || sd.track.kind !== 'video' || !sd.getParameters) continue;
    try {
      const prm = sd.getParameters();
      if (!prm.encodings || !prm.encodings.length) continue; // 연결 정보를 주고받기 전엔 비어 있음 — 연결 뒤 다시 부름
      prm.encodings[0].maxBitrate = q.kbps * 1000; prm.encodings[0].maxFramerate = q.fps;
      await sd.setParameters(prm);
    } catch {}
  }
}

// ---------- 사용량 (12/10): 연결된 시간·주고받은 양·중계 여부 — 방 판에 보이고, 나갈 때 기기에 기록 ----------
const diag = (t) => { try { if (window.__diagLog) window.__diagLog(t); else if (window.__say) window.__say(t); } catch {} };
const clock = (ms) => { const m = Math.floor(ms / 60000), h = Math.floor(m / 60); const ss = String(Math.floor(ms / 1000) % 60).padStart(2, '0'); return h ? `${h}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };
const onMs = (r) => r.onMs + (r.onAt ? Date.now() - r.onAt : 0);
const bytesOf = (r) => r.acc.s + r.acc.r + r.cur.s + r.cur.r;
function markOn(on) {
  if (!R) return;
  if (on && !R.onAt) R.onAt = Date.now();
  if (!on && R.onAt) { R.onMs += Date.now() - R.onAt; R.onAt = 0; }
}
function statsTick() {
  if (!R || !R.pc || !R.pc.getStats) { paintMeter(); return; }
  const pc = R.pc;
  pc.getStats().then((rep) => {
    if (!R || R.pc !== pc) return;
    let pair = null, lost = 0, got = 0;
    rep.forEach((x) => { if (x.type === 'transport' && x.selectedCandidatePairId) pair = rep.get(x.selectedCandidatePairId) || pair; });
    if (!pair) rep.forEach((x) => { if (!pair && x.type === 'candidate-pair' && x.state === 'succeeded' && x.nominated) pair = x; });
    rep.forEach((x) => { if (x.type === 'inbound-rtp') { lost += x.packetsLost || 0; got += x.packetsReceived || 0; } });
    if (pair) {
      const lc = rep.get(pair.localCandidateId), rc = rep.get(pair.remoteCandidateId);
      R.relay = !!((lc && lc.candidateType === 'relay') || (rc && rc.candidateType === 'relay'));
      if (R.relay) R.relayEver = true;
      R.rtt = pair.currentRoundTripTime || 0;
      R.cur = { s: pair.bytesSent || 0, r: pair.bytesReceived || 0 };
    }
    const dl = lost - R.lost0, dg = got - R.got0; R.lost0 = lost; R.got0 = got;
    R.loss = dl + dg > 0 ? dl / (dl + dg) : 0;
    paintMeter();
  }).catch(() => {});
}
function paintMeter() {
  if (!R || !R.ui || !R.ui.meter) return;
  const m = R.ui.meter, on = R.pc && R.pc.connectionState === 'connected';
  m.hidden = !on && !R.onMs;
  const grade = !on ? 'off' : (R.rtt > 0.4 || R.loss > 0.08) ? 'poor' : (R.rtt > 0.2 || R.loss > 0.03) ? 'ok' : 'good';
  m.dataset.q = grade;
  R.ui.mDot.title = { off: '끊김', poor: '연결이 나빠요', ok: '보통', good: '좋아요' }[grade] + (R.rtt ? ` · 왕복 ${Math.round(R.rtt * 1000)}ms` : '');
  R.ui.mWay.textContent = !on ? '끊김' : R.relay ? '중계 연결' : '직접 연결';
  R.ui.mTime.textContent = clock(onMs(R));
  R.ui.mData.textContent = mb(bytesOf(R));
}
function logSession(r) {
  const ms = onMs(r); if (ms < 5000) return;
  const e = { at: Date.now(), role: r.role, min: Math.round(ms / 6000) / 10, mb: Math.round(bytesOf(r) / 1048576), relay: !!r.relayEver, q: qualityKey() };
  let a = []; try { a = JSON.parse(localStorage.getItem('roomLog') || '[]'); } catch {}
  a.push(e); try { localStorage.setItem('roomLog', JSON.stringify(a.slice(-300))); } catch {}
  diag(`[실시간 방] ${r.role === 'teacher' ? '선생님' : '학생'} · ${e.min}분 · ${e.mb}MB · ${e.relay ? '중계' : '직접'} 연결 · 화질 ${QUALITY[e.q].name}`);
}
/** 최근 days 일 사용량 (이 기기) */
export function usage(days = 30) {
  let a = []; try { a = JSON.parse(localStorage.getItem('roomLog') || '[]'); } catch {}
  const since = Date.now() - days * 864e5, u = { n: 0, min: 0, mb: 0, relayMb: 0 };
  for (const e of a) if (e && e.at >= since) { u.n++; u.min += e.min || 0; u.mb += e.mb || 0; if (e.relay) u.relayMb += e.mb || 0; }
  return u;
}

// (12/11) 학생 인사에 '지금 잇는 중인 연결이 없음'(fresh)을 붙임 — 선생님이 앞서 보낸 제안을 학생이 못 받은 게 확실하면(폰을 잠갔다 켬) 8초 기다리지 않고 새로 제안
const helloInfo = () => ({ fresh: !R || !R.pc || !['new', 'connecting', 'connected'].includes(R.pc.connectionState) });
const send = (e, { to, ...p } = {}) => { if (R && R.net) R.net.send({ t: 'sig', e, to: to || (R.role === 'teacher' ? R.peer : undefined), p }); }; // 보낸 사람 표시는 서버가 붙임
function setState(t) { if (R && R.ui) { R.ui.state.textContent = t; R.ui.root.dataset.state = t; } }

// ---------- 연결 ----------
function makePeer() {
  let relayOnly = false; try { relayOnly = localStorage.getItem('roomRelayOnly') === '1'; } catch {} // 시험용: 중계로만
  const pc = new RTCPeerConnection({ iceServers: R.ice || ICE, ...(relayOnly ? { iceTransportPolicy: 'relay' } : {}) });
  if (R.pc) { R.acc.s += R.cur.s; R.acc.r += R.cur.r; R.cur = { s: 0, r: 0 }; R.lost0 = R.got0 = 0; } // 다시 이어도 이번 방 사용량은 이어서
  R.pc = pc;
  if (R.stream) for (const tr of R.stream.getTracks()) pc.addTrack(tr, R.stream);
  pc.onicecandidate = (e) => { if (e.candidate) send('ice', { c: e.candidate.toJSON() }); };
  pc.ontrack = (e) => {
    R.ui.remote.srcObject = e.streams[0]; R.ui.root.classList.add('has-remote');
    if (e.track && e.track.kind === 'audio') roomRecRemote(e.streams[0]);
    // 폰 브라우저: 누르기 전엔 소리를 못 틀게 막을 때가 있음 → '소리 켜기'
    const pl = R.ui.remote.play && R.ui.remote.play();
    if (pl && pl.catch) pl.catch(() => { if (R) setNote('상대 소리를 들으려면 눌러 주세요', [['소리 켜기', () => { if (R) { R.ui.remote.play().catch(() => {}); setNote(R.doc ? `'${R.doc.name}' 같이 보는 중` : ''); } }, true]]); });
  };
  pc.onconnectionstatechange = () => {
    if (!R || R.pc !== pc) return;
    const s = pc.connectionState;
    if (s === 'connected') { R.downAt = 0; setState('연결됨'); markOn(true); applyQuality(); }
    else if ((s === 'failed' || s === 'disconnected') && !R.downAt) R.downAt = Date.now(); // (12/11) 끊긴 시각 — 잠깐 끊김(와이파이 흔들림)은 저절로 돌아오게 3초 기다렸다 다시 이음
    if (s === 'failed') { setState(hasTurn(R.ice) ? '연결하지 못했어요 — 인터넷 연결을 확인해 주세요 (다시 시도하는 중)' : '연결하지 못했어요 — 와이파이가 직접 연결을 막는 것 같아요'); markOn(false); }
    else if (s === 'disconnected') { setState('연결이 끊겼어요 — 다시 잇는 중'); R.ready = false; markOn(false); }
    paintMeter();
  };
  return pc;
}
function wireData(dc) {
  R.dc = dc; dc.binaryType = 'arraybuffer';
  R.ready = false; R.base = new Map(); R.sent = new Map(); R.frags = new Map(); R.rx = null; R.full = new Set(); R.snap = new Map(); R.rest = new Map();
  dc.onopen = () => { if (R && R.role === 'teacher') offerDoc(); };
  dc.onmessage = (e) => {
    if (!R) return;
    if (typeof e.data !== 'string') { onChunk(e.data); return; }
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'frag') { // 긴 메시지 조각 모으기
      if (!isS(m.id, 20) || !Number.isInteger(m.n) || m.n < 1 || m.n > 1200 || !isI(m.k, m.n) || !isS(m.d, FRAG) || (R.frags.size > 40 && !R.frags.has(m.id))) return; // (12/22) 한 메시지 최대 약 55MB·동시에 40개
      const a = R.frags.get(m.id) || []; a[m.k] = m.d; R.frags.set(m.id, a);
      if (a.filter((x) => x != null).length === m.n) { R.frags.delete(m.id); try { onMsg(JSON.parse(a.join(''))); } catch {} }
      return;
    }
    onMsg(m);
  };
}
function dcSend(m) {
  try {
    if (!R || !R.dc || R.dc.readyState !== 'open') return false;
    const s = JSON.stringify(m);
    if (s.length <= FRAG) { R.dc.send(s); return true; }
    const id = Math.random().toString(36).slice(2, 9), n = Math.ceil(s.length / FRAG);
    for (let k = 0; k < n; k++) R.dc.send(JSON.stringify({ t: 'frag', id, k, n, d: s.slice(k * FRAG, (k + 1) * FRAG) }));
    return true;
  } catch { return false; }
}

async function onSignal(event, p) {
  if (!R || !p || p.from === R.me) return;
  try {
    if (event === 'hello' && R.role === 'teacher') {
      // (12/11) 같은 학생이 다시 들어온 것(새로 고침·앱을 껐다 켬)이나 새로 들인 학생 — 이쪽은 아직 '연결됨'으로 알고 있어도 새로 이음 (들이지 않은 학생의 말은 서버가 막음)
      if (R.pc && R.pc.connectionState === 'connected') { /* 아래에서 새로 이음 */ }
      else if (R.pc && R.downAt && Date.now() - R.downAt < 3000 && p.from === R.peer && R.pc.connectionState === 'disconnected') return; // 잠깐 끊김 — 저절로 돌아오는지 조금 기다림
      else if (R.pc && p.from === R.peer && !p.fresh && ['new', 'connecting'].includes(R.pc.connectionState) && Date.now() - (R.offerAt || 0) < 20000) return; // (12/11) 답은 왔고 아직 잇는 중(중계 서버를 거치면 몇 초) — 다시 제안하면 처음부터 다시라 기다림
      else if (R.pc && R.pc.signalingState === 'have-local-offer' && Date.now() - (R.offerAt || 0) < 8000 && !(p.fresh && p.from === R.peer)) return; // 방금 보낸 제안의 답을 기다리는 중 (8초 넘게 답이 없으면 다시 · 그 학생이 '잇는 중인 연결 없음'이면 바로 다시)
      if (R.pc) { try { R.pc.close(); } catch {} }
      R.peer = p.from; R.pend = []; R.downAt = 0;
      const pc = makePeer();
      wireData(pc.createDataChannel('ink'));
      setState('학생이 들어왔어요 — 연결 중');
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      R.offerAt = Date.now();
      send('offer', { sdp: pc.localDescription, to: p.from });
    } else if (event === 'offer' && R.role === 'student') {
      if (R.pc) { try { R.pc.close(); } catch {} }
      R.downAt = 0; R.peer = p.from; R.pcAt = Date.now(); // 선생님
      const pc = makePeer();
      pc.ondatachannel = (e) => wireData(e.channel);
      await pc.setRemoteDescription(p.sdp);
      for (const c of R.pend.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
      send('answer', { sdp: pc.localDescription });
      setState('연결 중');
    } else if (event === 'answer' && R.role === 'teacher' && R.pc) {
      await R.pc.setRemoteDescription(p.sdp);
      for (const c of R.pend.splice(0)) await R.pc.addIceCandidate(c).catch(() => {});
    } else if (event === 'ice') {
      if (R.peer && p.from !== R.peer) return; // (12/11) 지금 잇는 상대 것만 (방이 찬 뒤 들어온 다른 학생 것 등)
      if (R.pc && R.pc.remoteDescription) await R.pc.addIceCandidate(p.c).catch(() => {}); else R.pend.push(p.c);
    } else if (event === 'knock' && R.role === 'student') {
      if (!(R.pc && R.pc.connectionState === 'connected')) send('hello', helloInfo());
    } else if (event === 'bye') {
      if (R.peer && p.from !== R.peer) return;
      hangUp(R.role === 'teacher' ? '학생이 나갔어요 — 다시 들어오면 이어져요' : '선생님이 방을 닫았어요 — 다시 열면 이어져요');
    }
  } catch (err) { setState('연결 오류: ' + (err && err.message || err)); }
}

/** 상대가 나감: 영상·연결을 정리하고 방은 그대로 */
function hangUp(t) {
  if (!R) return;
  setState(t); markOn(false);
  if (R.pc) { const pc = R.pc; R.acc.s += R.cur.s; R.acc.r += R.cur.r; R.cur = { s: 0, r: 0 }; R.lost0 = R.got0 = 0; R.pc = null; try { pc.close(); } catch {} }
  R.dc = null; R.peer = R.role === 'student' ? R.peer : ''; R.pend = []; R.downAt = 0;
  R.ui.root.classList.remove('has-remote'); R.ui.remote.srcObject = null; R.ready = false;
  paintMeter();
}

// ---------- 들이기 (12/22): 학생이 문 앞에 오면 선생님에게 묻고, 누르기 전엔 영상·소리·문서가 하나도 안 감 ----------
function onNet(m) {
  if (!R) return;
  const on = R.pc && R.pc.connectionState === 'connected';
  if (m.t === 'net') {
    if (m.final) { netEnd(m.code); return; }
    if (R.role === 'student') { R.isIn = false; clearInterval(R.helloT); }
    if (!m.up && !on && m.code !== 4004) setState(m.code === 4008 ? '기다리는 학생이 많아요 — 잠시 뒤 다시 들어가요' : '방 서버에 다시 붙는 중 — 인터넷을 확인해 주세요');
    if (R.role === 'teacher') { R.asks.clear(); paintAsk(); }
    return;
  }
  if (m.t === 'sig') { onSignal(m.e, { ...(m.p && typeof m.p === 'object' ? m.p : {}), from: m.from }); return; }
  if (m.ice) R.ice = m.ice;
  if (R.role === 'teacher') {
    if (m.t === 'opened') { if (!on) setState('학생을 기다리는 중'); }
    else if (m.t === 'ask') { R.asks.set(m.id, { name: String(m.name || ''), busy: !!m.busy }); paintAsk(true); }
    else if (m.t === 'gone') { R.asks.delete(m.id); paintAsk(); }
    else if (m.t === 'accepted') { R.asks.delete(m.id); paintAsk(); if (R.pc) hangUp(''); R.peer = m.id; setState('학생을 들였어요 — 연결 중'); }
    return;
  }
  if (m.t === 'wait') { if (!on) setState(R.isIn ? '선생님을 기다리는 중' : '선생님이 들여 주기를 기다리는 중'); }
  else if (m.t === 'closed') hangUp('선생님이 방을 닫았어요 — 다시 열면 이어져요');
  else if (m.t === 'in') {
    R.isIn = true; R.me = m.id;
    if (!on) { setState('들어왔어요 — 연결 중'); send('hello', helloInfo()); }
    clearInterval(R.helloT);
    // 끊겼으면 다시 인사 → 선생님이 새로 이음. 잠깐 끊김(3초 안)은 저절로 돌아오게 기다림
    //  (12/11) 제안을 받아 잇는 중(new·connecting)이면 20초까지는 기다림(그 전에 'failed' 가 되면 바로) — 중계 서버를 거치는 연결이 몇 초 걸리는데 그 사이 인사하면 선생님이 처음부터 다시 이었음
    R.helloT = setInterval(() => {
      if (!R || !R.isIn) return;
      const st = R.pc ? R.pc.connectionState : '';
      const go = !R.pc || st === 'failed' || st === 'closed' || (st === 'disconnected' && (!R.downAt || Date.now() - R.downAt >= 3000)) || ((st === 'new' || st === 'connecting') && Date.now() - (R.pcAt || 0) >= 20000);
      if (go) send('hello', helloInfo());
    }, 2500);
  }
}
/** 다시 붙지 않는 끝 */
function netEnd(code) {
  const T = R.role === 'teacher';
  if (T && code === 4001) { // 이 번호를 다른 기기가 쓰고 있음 → 새 번호로 다시 엶
    const c = newCode(); try { localStorage.setItem('roomCode', c); } catch {}
    leave(); toast('다른 기기에서 쓰는 방 번호라 새 번호로 열었어요', false, 4000); start('teacher', c); return;
  }
  clearInterval(R.helloT); R.isIn = false;
  if (code === 4003) { hangUp('선생님이 들여 주지 않았어요'); setNote('방 번호가 맞는지 선생님께 확인하고, 1분 뒤에 다시 들어가 주세요'); }
  else if (code === 4006) hangUp('선생님이 다른 학생과 수업을 시작했어요');
  else if (code === 4005) { hangUp(T ? '다른 창에서 이 방을 열었어요' : '다른 창에서 이 방에 들어갔어요'); }
}
function paintAsk(fresh) {
  if (!R || !R.ui.ask) return;
  const box = R.ui.ask; box.replaceChildren(); box.hidden = !R.asks.size;
  for (const [id, a] of R.asks) {
    const c = el('div', 'room-ask-i'); const who = el('b', '', a.name || (window.__i18n && window.__i18n.isEn ? 'No name' : '이름 없음')); who.dataset.noi18n = ''; // 학생이 쓴 글자 그대로 (textContent — 꼴이 있는 글로 안 읽힘)
    const no = el('button', 'btn sm', '거절'), yes = el('button', 'btn sm filled pri', a.busy ? '바꿔 들이기' : '들이기');
    no.type = yes.type = 'button'; no.dataset.act = 'room-no'; yes.dataset.act = 'room-yes';
    no.onclick = () => { if (R) { R.net.send({ t: 'reject', id }); R.asks.delete(id); paintAsk(); } };
    yes.onclick = () => { if (R) { yes.disabled = no.disabled = true; R.net.send({ t: 'accept', id }); } };
    const b = el('div', 'room-ask-b'); b.append(no, yes);
    c.append(who, el('span', '', a.busy ? '들어오려고 해요 — 들이면 지금 학생은 나가요' : '들어오려고 해요'), b); box.appendChild(c);
  }
  if (fresh && R.ui.root.classList.contains('folded')) R.ui.fold.click(); // 접어 뒀으면 펴서 보이게
  window.dispatchEvent(new Event('lego-layout'));
}

// ---------- 문서 맞추기 ----------
const docSig = () => (S.pdf && S.sizes ? { name: S.name || (window.__i18n && window.__i18n.isEn ? 'Document.pdf' : '문서.pdf'), pages: S.sizes.length } : null);
const sameDoc = (d) => { const m = docSig(); return !!(m && d && m.name === d.name && m.pages === d.pages); };
/** 선생님: 지금 연 문서를 알림 */
function offerDoc() {
  if (!R || R.role !== 'teacher') return;
  R.ready = false; R.base = new Map(); R.sent = new Map();
  const d = docSig();
  if (!d) { dcSend({ t: 'nodoc' }); setNote('문서를 열면 학생에게 보낼 수 있어요'); return; }
  const size = (S.savedBytes && (S.savedBytes.byteLength || S.savedBytes.length)) || 0;
  R.doc = { ...d, size };
  dcSend({ t: 'doc', ...R.doc });
  setNote(`'${d.name}' — 학생이 여는 중`);
}
function setNote(t, buttons) {
  if (!R) return;
  const n = R.ui.note; n.replaceChildren(el('span', '', t));
  for (const [label, fn, pri] of buttons || []) { const b = el('button', 'btn sm' + (pri ? ' filled pri' : ''), label); b.type = 'button'; b.onclick = fn; n.appendChild(b); }
}
async function sendFile() {
  if (!R || R.role !== 'teacher' || !R.doc) return;
  const d = R.doc;
  try {
    setNote(`'${d.name}' 보내는 중…`);
    // 연 그대로의 PDF(필기는 따로 감). 큰 파일은 조각만 읽어 둔 상태라 그땐 파일에서 통째로 읽음
    const sb = S.savedBytes;
    let bytes = sb && !sb.lazy && sb.length ? sb : S.path ? await native.readFile(S.path) : S.bytes; // 경로 없이 연 문서(브라우저)는 메모리에 있는 것
    if (bytes && !(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes.buffer || bytes);
    if (!bytes || !bytes.length) throw new Error('파일을 읽지 못했어요');
    const dc = R.dc;
    dcSend({ t: 'file', name: d.name, pages: d.pages, size: bytes.length });
    // 조각 크기: 연결이 허락하는 한 번 최대치(maxMessageSize)와 60KB 중 작은 것. 쌓인 양이 2MB 를 넘으면 512KB 까지 빠질 때 기다림
    const mm = R.pc && R.pc.sctp && R.pc.sctp.maxMessageSize;
    const CHUNK = Math.max(16000, Math.min(CHUNK0, mm && isFinite(mm) ? mm - 1024 : CHUNK0));
    dc.bufferedAmountLowThreshold = 512 << 10;
    const drain = () => new Promise((r) => { const done = () => { dc.onbufferedamountlow = null; r(); }; dc.onbufferedamountlow = done; setTimeout(done, 2000); });
    const t0 = performance.now();
    for (let o = 0; o < bytes.length; o += CHUNK) {
      if (!R || R.dc !== dc || dc.readyState !== 'open') return;
      if (dc.bufferedAmount > 2 << 20) await drain();
      const part = bytes.slice(o, Math.min(bytes.length, o + CHUNK));
      try { dc.send(part); }
      catch (err) { // 쌓아 둔 양이 한도에 닿으면 빠질 때까지 기다렸다 한 번 더
        for (let k = 0; k < 20 && dc.bufferedAmount > 0; k++) await drain();
        dc.send(part);
      }
      if ((o / CHUNK) % 20 === 0) setNote(`'${d.name}' 보내는 중… ${Math.round((o / bytes.length) * 100)}%`);
    }
    dcSend({ t: 'fileEnd' });
    setNote(`'${d.name}' 보냄 (${mb(bytes.length)} · ${((performance.now() - t0) / 1000).toFixed(1)}초) — 학생이 여는 중`);
  } catch (err) { setNote('파일을 못 보냈어요: ' + (err && err.message || err)); }
}
function onChunk(buf) {
  if (!R || !R.rx) return;
  const u = new Uint8Array(buf);
  if (R.rx.got + u.length > R.rx.size) { R.rx = null; setNote('받은 파일이 알려 준 크기와 달라서 버렸어요'); return; }
  R.rx.parts.push(u); R.rx.got += u.length;
  const pct = Math.round((R.rx.got / Math.max(1, R.rx.size)) * 100);
  if (pct !== R.rx.pct) { R.rx.pct = pct; setNote(`'${R.rx.name}' 받는 중… ${pct}%`); }
}
async function saveReceived() {
  const rx = R.rx; R.rx = null;
  if (!rx) return;
  { const h = rx.parts[0]; if (rx.got !== rx.size || !h || !String.fromCharCode(...h.subarray(0, 1024)).includes('%PDF')) { setNote('받은 파일이 PDF가 아니거나 덜 왔어요 — 선생님께 다시 보내 달라고 해 주세요'); return; } }
  R.rxInfo = `${mb(rx.got)} · 받는 데 ${((performance.now() - rx.t0) / 1000).toFixed(1)}초`;
  const bytes = new Uint8Array(rx.got); let o = 0;
  for (const p of rx.parts) { bytes.set(p, o); o += p.length; }
  try {
    const P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ClassPDF;
    if (!P || !P.paths || !native.writeFile || !(window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) {
      // 브라우저로 연 시험용 화면(저장할 보관함이 없음): 받은 파일을 저장하지 않고 바로 엶
      R.want = { name: '', pages: rx.pages };
      setNote('받았어요 — 여는 중 (브라우저에서는 저장하지 않아요)');
      await window.__app.loadDoc(bytes, null, { name: rx.name });
      setTimeout(checkReady, 400);
      return;
    }
    const { docs } = await P.paths();
    const dir = docs + (window.__i18n && window.__i18n.isEn ? '/Received class materials' : '/받은 수업 자료'); // (12/11) 영어판은 폴더 이름도 영어
    await P.mkdir({ path: dir }).catch(() => {});
    const safe = String(rx.name || (window.__i18n && window.__i18n.isEn ? 'Document.pdf' : '문서.pdf')).replace(/[\/\\:*?"<>|]/g, '_');
    const stem = safe.replace(/\.pdf$/i, '');
    let path = `${dir}/${stem}.pdf`;
    for (let k = 2; k < 50 && native.exists && await native.exists(path); k++) path = `${dir}/${stem} (${k}).pdf`;
    await native.writeFile(path, bytes, { quiet: true });
    R.want = { name: path.split('/').pop(), pages: rx.pages }; // 저장하며 이름이 바뀌었을 수 있음 → 쪽 수로 확인
    setNote('받았어요 — 여는 중');
    if (window.__iosLib && window.__iosLib.refresh) window.__iosLib.refresh().catch(() => {});
    if (window.__iosLib && window.__iosLib.close) window.__iosLib.close();
    await window.__app.openPath(path);
  } catch (err) { setNote('받은 파일을 저장하지 못했어요: ' + (err && err.message || err)); }
}
/** 학생: 지금 연 문서가 선생님 것과 같으면 '준비됨'을 알림 */
function checkReady() {
  if (!R || R.role !== 'student' || !R.doc) return;
  const m = docSig();
  const ok = m && m.pages === R.doc.pages && (m.name === R.doc.name || (R.want && (m.name === R.want.name || R.want.name === ''))); // 브라우저에서 바로 연 것은 이름이 비어 있을 수 있음 → 쪽 수로
  if (!ok) return;
  R.ready = true; R.base = new Map(); R.sent = new Map();
  // 이 기기가 쪽을 빨리 그리는 엔진이 없으면(브라우저) 선생님 기기에 쪽 그림을 부탁함
  const fastEngine = !!(native.nativeRender && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  R.pimg = R.pimg && R.pimg.doc === R.doc.name + ':' + R.doc.pages ? R.pimg : { doc: R.doc.name + ':' + R.doc.pages, map: new Map() };
  dcSend({ t: 'have', img: !fastEngine, page: S.current || 0 });
  setNote(`'${R.doc.name}' 같이 보는 중` + (R.rxInfo ? ` (${R.rxInfo})` : '')); R.rxInfo = '';
  snapAll(); queueAll(); // 내 쪽에 이미 있던 필기도 보냄
}

// (12/22) 상대 기기가 보낸 값은 믿지 않음: 꼴이 다르거나 터무니없이 크면 버림 — 고친 앱·이상한 기기가 붙어도 이쪽 앱이 멈추거나 문서가 망가지지 않게
const MAXF = 600 << 20;
const isN = (v, a, b) => typeof v === 'number' && v >= a && v <= b, isI = (v, b = 1e5) => Number.isInteger(v) && v >= 0 && v < b, isS = (v, n) => typeof v === 'string' && v.length <= n;
const isPts = (a, n) => Array.isArray(a) && a.length <= n && a.every((p) => Array.isArray(p) ? p.length <= 8 && p.every((x) => x === null || (typeof x === 'number' && isFinite(x))) : !!p && typeof p === 'object');
const isStroke = (x) => !!x && typeof x === 'object' && !Array.isArray(x) && (x.pts === undefined || isPts(x.pts, 60000));
const CHK = {
  doc: (m) => isS(m.name, 300) && isI(m.pages) && (m.size === undefined || isN(m.size, 0, MAXF)), nodoc: () => true, want: () => true, have: (m) => m.page === undefined || isI(m.page),
  file: (m) => isS(m.name, 300) && isI(m.pages) && isN(m.size, 1, MAXF), fileEnd: () => true,
  ann: (m) => !!m.p && typeof m.p === 'object' && Object.keys(m.p).every((k) => /^\d{1,5}$/.test(k) && m.p[k] && typeof m.p[k] === 'object' && (m.p[k].strokes === undefined || (Array.isArray(m.p[k].strokes) && m.p[k].strokes.length <= 50000 && m.p[k].strokes.every(isStroke)))),
  pimg: (m) => isI(m.i) && isN(m.w, 1, 10000) && isS(m.d, 20e6),
  d: (m) => isI(m.i) && (!m.add || (Array.isArray(m.add) && m.add.length <= 500 && m.add.every(isStroke))) && (!m.del || (Array.isArray(m.del) && m.del.length <= 500 && m.del.every((k) => isS(k, 200)))),
  live: (m) => isI(m.i) && isS(m.id, 20) && isI(m.from, 1e6) && isPts(m.pts, 5000) && isS(m.tool, 30) && isN(m.w, 0, 10) && (m.color === undefined || isS(m.color, 60)) && (!m.kind || isS(m.kind, 20)) && (!m.key || isS(m.key, 200)),
  class: (m) => isI(m.idx) && isI(m.n), rec: () => true, page: (m) => isI(m.i),
};
function onMsg(m) {
  if (!R) return;
  if (!m || typeof m !== 'object' || !Object.hasOwn(CHK, m.t) || !CHK[m.t](m)) { if (!R.badN) diag('[실시간 방] 꼴이 이상한 메시지를 버림: ' + String(m && m.t).slice(0, 20)); R.badN = (R.badN || 0) + 1; return; }
  if (m.t === 'doc' && R.role === 'student') {
    R.doc = { name: m.name, pages: m.pages, size: m.size }; R.ready = false; R.want = null;
    if (sameDoc(m)) { checkReady(); return; }
    if (window.__webjoin) { dcSend({ t: 'want' }); setNote('수업 자료를 받는 중…'); return; } // 브라우저로 들어온 학생: 묻지 않고 바로 받음
    setNote(`선생님이 '${m.name}'${m.size ? ' (' + mb(m.size) + ')' : ''}을(를) 같이 보려고 해요`, [
      ['받기', () => { dcSend({ t: 'want' }); setNote('파일을 기다리는 중…'); }, true],
      ['이미 있어요 — 직접 열게요', () => setNote(`보관함에서 '${m.name}'을(를) 열면 이어져요`)],
    ]);
  } else if (m.t === 'nodoc' && R.role === 'student') { R.doc = null; R.ready = false; setNote('선생님이 아직 문서를 열지 않았어요'); }
  else if (m.t === 'want' && R.role === 'teacher') sendFile();
  else if (m.t === 'file' && R.role === 'student') { R.rx = { name: m.name, pages: m.pages, size: m.size, parts: [], got: 0, pct: -1, t0: performance.now() }; setNote(`'${m.name}' 받는 중…`); }
  else if (m.t === 'fileEnd' && R.role === 'student') saveReceived();
  else if (m.t === 'have' && R.role === 'teacher') {
    R.ready = true; R.base = new Map(); R.sent = new Map();
    setNote(`'${R.doc ? R.doc.name : ''}' 같이 보는 중`);
    snapAll(); queueAll(); dcSend({ t: 'page', i: S.current || 0 }); sendClass(); dcSend({ t: 'rec', on: recOn() });
    if (m.img) imgPump(!R.ip || R.ip.path !== S.path || performance.now() - (R.ip.t0 || 0) > 5000); // '있어요'가 잇달아 두 번 와도 같은 그림을 두 번 보내지 않게
  } else if (m.t === 'ann') onRemoteAnn(m.p);
  else if (m.t === 'pimg' && R.role === 'student') onPageImg(m);
  else if (m.t === 'd') onDelta(m);
  else if (m.t === 'live') onLive(m);
  else if (m.t === 'class' && R.role === 'student') { R.tclass = m; applyClass(); }
  else if (m.t === 'rec' && R.role === 'student') { R.ui.recb.hidden = !m.on; R.ui.root.classList.toggle('recording', !!m.on); if (m.on) toast('선생님이 수업을 녹화하고 있어요', false, 3000); }
  else if (m.t === 'page' && R.role === 'student') { R.tpage = m.i; if (R.ready && R.follow && window.__app && m.i !== S.current) window.__app.goPage(m.i); }
}

// ---------- 필기 주고받기 (쪽 단위, 세 갈래 합치기) ----------
// 빠른 길 (12/08): 쪽 전체를 다시 보내지 않고 '더한 획·지운 획'만 바로 보냄. 받는 쪽도 그 획만 더해서 화면도 그만큼만 다시 그림.
//  가림막·문제 영역·수업 모드 둘레 판서·메모가 바뀐 쪽, 처음 맞출 때만 쪽 전체(세 갈래 합치기)로
const restOf = (pg) => { const o = {}; for (const k of Object.keys(pg || {})) if (k !== 'strokes') o[k] = pg[k]; return JSON.stringify(o); };
const sKey = (s) => 'strokes|s' + window.SyncMerge.hashOf(s);
function snapPage(i) { const pg = S.ann[i]; if (!pg) return; R.snap.set(i, (pg.strokes || []).slice()); R.rest.set(i, restOf(pg)); }
function snapAll() { if (!R) return; R.snap = new Map(); R.rest = new Map(); for (let i = 0; i < S.ann.length; i++) snapPage(i); }
function baseSet(i, s, on) { let b = R.base.get(i); if (!b) { b = {}; R.base.set(i, b); } const k = sKey(s); if (on) b[k] = window.SyncMerge.hashOf(s); else delete b[k]; }
/** 보낼 것이 '획 더하기·지우기'뿐이면 그것만 보내고 true */
function sendDelta(i) {
  const pg = S.ann[i], prev = R.snap.get(i);
  if (!pg || !prev || !window.SyncMerge || R.rest.get(i) !== restOf(pg)) return false;
  const cur = pg.strokes || [], ps = new Set(prev), cs = new Set(cur);
  const add = cur.filter((x) => !ps.has(x)), del = prev.filter((x) => !cs.has(x));
  if (!add.length && !del.length) return true;
  if (add.length + del.length > 60) return false; // 한꺼번에 많이 바뀐 것(되돌리기·붙여넣기 등)은 쪽 전체로
  if (!dcSend({ t: 'd', i, add, del: del.map(sKey) })) return false;
  for (const x of add) baseSet(i, x, true);
  for (const x of del) baseSet(i, x, false);
  R.snap.set(i, cur.slice());
  return true;
}
function onDelta(m) {
  if (!R || !R.ready) return;
  const i = m.i, pg = S.ann[i]; if (!pg) return;
  liveClear(i);
  const arr = pg.strokes || (pg.strokes = []);
  for (const k of m.del || []) { const j = arr.findIndex((x) => sKey(x) === k); if (j >= 0) arr.splice(j, 1); const b = R.base.get(i); if (b) delete b[k]; }
  for (const x of m.add || []) { arr.push(x); baseSet(i, x, true); }
  // 내 쪽에서 아직 안 보낸 변화는 그대로 '안 보낸 것'으로 남게: 받은 것만 지난 상태에 반영
  const prev = R.snap.get(i) || [], delK = new Set(m.del || []);
  R.snap.set(i, prev.filter((x) => !delK.has(sKey(x))).concat(m.add || []));
  R.applying = true;
  try { window.__lastInkAct = '실시간 방 필기'; annChanged([i]); } finally { R.applying = false; }
}
function queueAll() { if (!R) return; for (let i = 0; i < S.ann.length; i++) { const a = S.ann[i]; if (a && ((a.strokes && a.strokes.length) || (a.covers && a.covers.length) || (a.regions && a.regions.length) || a.pads || a.margins || a.memos || a.bm)) { R.dirty.add(i); R.full.add(i); } } flushSoon(); }
function flushSoon() { if (!R || R.flushT) return; R.flushT = setTimeout(flush, 40); }
function flush() {
  if (!R) return; R.flushT = 0;
  if (!R.ready || !R.dc || R.dc.readyState !== 'open') return;
  const out = {}; let n = 0, bytes = 0;
  for (const i of [...R.dirty]) {
    const pg = S.ann[i]; if (!pg) { R.dirty.delete(i); continue; }
    R.dirty.delete(i);
    if (!R.full.has(i) && sendDelta(i)) continue; // 획 더하기·지우기뿐이면 그것만
    R.full.delete(i);
    const js = JSON.stringify(pg);
    snapPage(i);
    if (R.sent.get(i) === js) continue;
    R.sent.set(i, js); out[i] = pg; n++; bytes += js.length;
    if (bytes > 400000) break; // 한 번에 너무 많이 보내지 않음 — 나머지는 다음 차례
  }
  if (n) dcSend({ t: 'ann', p: out });
  if (R.dirty.size) flushSoon();
}
function onRemoteAnn(p) {
  if (!R || !R.ready || !p) return;
  const SM = window.SyncMerge;
  const changed = [];
  for (const k of Object.keys(p)) {
    const i = +k; if (!(i >= 0 && i < S.ann.length)) continue;
    const Rp = p[k], rjs = JSON.stringify(Rp), ljs = JSON.stringify(S.ann[i]);
    liveClear(i); // 다 쓴 획이 왔으니 '쓰는 중' 미리보기는 지움
    R.sent.set(i, rjs); // 저쪽이 가진 것
    if (ljs === rjs) { R.base.set(i, SM ? SM.baseOf([Rp])[0] : null); snapPage(i); continue; }
    // 합친 결과가 내 것·저쪽 것과 '내용이' 다른지는 합치기가 알려 줌(순서는 안 봄) — 글자 비교로 하면 순서만 달라도 서로 끝없이 되보냄
    let merged = Rp, chL = true, chR = false;
    if (SM) { try { const r = SM.mergePages([S.ann[i]], [Rp], R.base.has(i) && R.base.get(i) ? [R.base.get(i)] : null); merged = r.pages[0]; chL = r.changedLocal; chR = r.changedRemote; } catch (err) { console.error(err); merged = Rp; } }
    R.base.set(i, SM ? SM.baseOf([Rp])[0] : null);
    if (chL) { S.ann[i] = normalizeAnn([merged], 1)[0]; changed.push(i); }
    snapPage(i);
    if (chR) { R.sent.delete(i); R.dirty.add(i); R.full.add(i); } // 내 쪽에만 있던 것이 있으면 돌려보냄
  }
  if (changed.length) {
    R.applying = true;
    try { window.__lastInkAct = '실시간 방 필기 합침'; annChanged(changed); } finally { R.applying = false; }
    // 문제 영역(수업 모드의 문제 목록)이 바뀌었으면 수업 모드도 다시 엮고, 선생님 수업 화면을 따라감
    const regs = S.ann.map((a) => (a && a.regions ? a.regions.length : 0)).join(',');
    if (regs !== R.regs) { R.regs = regs; try { classRebuild(); } catch {} if (R.role === 'student') applyClass(); }
  }
  if (R.dirty.size) flushSoon();
}
on('ann', (pages) => {
  if (!R || R.applying || !R.ready) return;
  if (!pages) { queueAll(); return; }
  for (const i of pages) R.dirty.add(i);
  // 획 하나 더한 것 같은 흔한 경우는 기다리지 않고 바로
  let all = true; for (const i of pages) { if (R.full.has(i) || !sendDelta(i)) { all = false; R.full.add(i); } else R.dirty.delete(i); }
  if (!all) flushSoon();
});
// ---------- 수업 모드 화면 따라가기: 선생님이 수업 모드로 들어가 문제를 넘기면 학생도 같은 문제 화면 ----------
function sendClass() {
  if (!R || R.role !== 'teacher' || !R.ready) return;
  let ci = null; try { ci = classInfo(); } catch {}
  dcSend({ t: 'class', a: !!(ci && ci.active), idx: ci ? ci.idx : 0, n: ci ? ci.count : 0 });
}
async function applyClass() {
  if (!R || R.role !== 'student' || !R.ready || !R.follow || !R.tclass || R.classBusy) return;
  const m = R.tclass;
  R.classBusy = true;
  try {
    if (m.a && !isClassMode()) { R.byRoom = true; try { localStorage.setItem('cmIntroSeen', '1'); } catch {} await window.__app.startClass(); } // 선생님이 연 수업 화면: 첫 안내 창은 띄우지 않음
    if (!R) return;
    if (m.a && isClassMode()) { const ci = classInfo(); if (ci.count === m.n && ci.idx !== m.idx) classGotoSlide(m.idx); }
    if (!m.a && isClassMode() && R.byRoom) { R.byRoom = false; exitClassMode(); }
  } catch (err) { console.error(err); }
  finally { if (R) { R.classBusy = false; if (R.tclass !== m) applyClass(); } }
}
on('classslide', () => sendClass());

// ---------- 쓰는 중인 선: 손을 떼기 전에도 상대 화면에 보임 (문서 보기) ----------
window.__roomLive = (i, stroke, kind = 'page', key = '') => {
  if (!R || !R.ready || !stroke) return;
  if (!R.lv || R.lv.stroke !== stroke) R.lv = { i, stroke, kind, key, sent: 0, id: Math.random().toString(36).slice(2, 8) };
  if (!R.lvT) R.lvT = requestAnimationFrame(() => {
    if (!R) return; R.lvT = 0;
    const v = R.lv; if (!v || v.sent >= v.stroke.pts.length) return;
    const pts = v.stroke.pts.slice(Math.max(0, v.sent - 1)); // 한 점 겹쳐 보내 선이 이어지게
    dcSend({ t: 'live', i: v.i, kind: v.kind, key: v.key, id: v.id, tool: v.stroke.tool, color: v.stroke.color, w: v.stroke.w, from: Math.max(0, v.sent - 1), pts });
    v.sent = v.stroke.pts.length;
  });
};
function liveClear(i) {
  if (R && R.clive && R.clive.i === i) { clearTimeout(R.clive.t); R.clive = null; try { classLivePaint({ clear: true }); } catch {} }
  if (!R || !R.rlive) return;
  const v = R.rlive.get(i); if (!v) return;
  clearTimeout(v.t); try { v.cv.remove(); } catch {} R.rlive.delete(i);
}
function onLive(m) {
  if (!R || !R.ready) return;
  // 수업 모드면 수업 화면 위에 (같은 문제를 볼 때만). 쓰는 중 점은 이어 붙여 둠
  if (isClassMode()) {
    let v = R.clive;
    if (!v || v.id !== m.id) v = R.clive = { id: m.id, i: m.i, pts: [] };
    v.pts.length = Math.min(v.pts.length, m.from); for (const p of m.pts) v.pts.push(p);
    let ok = false;
    try { ok = classLivePaint({ i: m.i, kind: m.kind || 'page', key: m.key || '', tool: m.tool, color: m.color, w: m.w, pts: v.pts }); } catch (err) { console.error(err); }
    if (ok) { clearTimeout(v.t); v.t = setTimeout(() => liveClear(m.i), 2500); return; }
    R.clive = null; // 수업 모드지만 쪽 보기로 보는 중(문제 영역 없음) 등 — 아래 문서 보기 길로
  }
  if (m.kind && m.kind !== 'page') return; // 옆 백지·둘레 판서는 문서 보기에선 안 보임
  const pg = document.querySelectorAll('#pages .page')[m.i];
  if (!pg || !S.sizes[m.i]) return;
  R.rlive = R.rlive || new Map();
  let v = R.rlive.get(m.i);
  if (!v || v.id !== m.id) {
    if (v) liveClear(m.i);
    const cv = el('canvas', 'room-live');
    v = { id: m.id, cv, pts: [] };
    R.rlive.set(m.i, v);
  }
  if (!v.cv.isConnected) pg.appendChild(v.cv);
  v.pts.length = Math.min(v.pts.length, m.from); for (const p of m.pts) v.pts.push(p);
  const cw = pg.offsetWidth, ch = pg.offsetHeight; if (!cw || !ch) return;
  let k = Math.min(2, window.devicePixelRatio || 1); if (cw * ch * k * k > 6e6) k = Math.sqrt(6e6 / (cw * ch));
  const W = Math.round(cw * k), H = Math.round(ch * k);
  if (v.cv.width !== W || v.cv.height !== H) { v.cv.width = W; v.cv.height = H; }
  const ctx = v.cv.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
  try { drawOps(ctx, strokeOps({ tool: m.tool, color: m.color, w: m.w, pts: v.pts }, (x, y) => [x * W, y * H], Math.hypot(W, H))); } catch (err) { console.error(err); }
  clearTimeout(v.t); v.t = setTimeout(() => liveClear(m.i), 2500); // 취소된 획(점 찍기·꾹 누르기)이나 끊김
}
on('current', () => { if (R && R.role === 'teacher' && R.ready) { dcSend({ t: 'page', i: S.current || 0 }); if (R.ip) imgPump(false); } });

// ---------- 쪽 그림 미리 보내기 (12/08): 브라우저 학생은 pdf.js 로 쪽을 그려 느림 → 선생님 기기(아이패드 기본 엔진)가 그려서 JPEG 로 보냄 ----------
const PIMG_W = 1800; // 보낼 그림 폭(px) — 맥 화면 폭 맞춤 정도. 더 크게 확대하면 학생 쪽이 pdf.js 로 다시 그림
const b64of = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
function imgPump(reset) {
  if (!R || R.role !== 'teacher' || !native.nativeRender || !S.path || !S.sizes) return;
  if (reset || !R.ip || R.ip.path !== S.path) { if (R.ip) R.ip.dead = true; R.ip = { path: S.path, done: new Set(), busy: false, t0: performance.now() }; }
  const ip = R.ip;
  if (ip.busy) { ip.again = true; return; }
  ip.busy = true;
  (async () => {
    try {
      for (;;) {
        if (!R || R.ip !== ip || !R.ready || ip.path !== S.path) return;
        const n = S.sizes.length, c = Math.max(0, Math.min(n - 1, S.current || 0));
        let next = -1;
        for (let d = 0; d < n && next < 0; d++) for (const j of [c + d, c - d]) if (j >= 0 && j < n && !ip.done.has(j)) { next = j; break; }
        if (next < 0) return;
        ip.done.add(next);
        // 보내는 줄이 밀려 있으면 잠깐 (필기가 먼저)
        while (R && R.dc && R.dc.bufferedAmount > 1 << 20) await new Promise((r) => setTimeout(r, 80));
        let r = null;
        try { r = await native.nativeRender({ path: ip.path, page: next, w: Math.min(PIMG_W, Math.round(S.sizes[next].w * 2.2)), q: 0.82, pri: 'lo', id: 'room' + next }); } catch {}
        if (!R || R.ip !== ip) return;
        if (r && r.bytes) dcSend({ t: 'pimg', i: next, w: r.w, d: b64of(r.bytes) });
      }
    } finally { ip.busy = false; if (ip.again && R && R.ip === ip) { ip.again = false; imgPump(false); } }
  })();
}
function onPageImg(m) {
  if (!R || !R.pimg) return;
  try {
    const bin = atob(m.d), u = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
    R.pimg.map.set(m.i, { blob: new Blob([u], { type: 'image/jpeg' }), w: m.w });
    // 지금 보이는 쪽이 아직 pdf.js 로 그리는 중이면 이 그림으로 바로 바꿔 끼움
    if (window.__viewerTest && window.__viewerTest.rerender) {
      const el = document.querySelectorAll('#pages .page')[m.i];
      if (el && el._st && (!el._st.done || el._st.viaPdfjs)) window.__viewerTest.rerender(m.i);
    }
  } catch {}
}
window.__roomPageImg = (i, wantW) => {
  if (!R || !R.pimg) return null;
  const v = R.pimg.map.get(i);
  return v && v.w >= wantW * 0.7 ? v.blob : null;
};
on('docloaded', () => {
  if (!R) return;
  if (R.role === 'teacher') { if (R.dc && R.dc.readyState === 'open') offerDoc(); }
  else { R.ready = false; setTimeout(checkReady, 300); }
});

// ---------- 녹화 (12/10, 선생님만) ----------
let recBusy = false;
async function toggleRec() {
  if (!R || R.role !== 'teacher' || recBusy) return;
  recBusy = true;
  try {
    if (recOn()) { const out = await stopRoomRec(); recUi(false); dcSend({ t: 'rec', on: false }); recSaved(out); return; }
    const r = R;
    const ok = await startRoomRec({
      local: r.stream, remote: () => (R && R.ui.remote.srcObject) || null, remoteVideo: r.ui.remote, localVideo: r.ui.local, name: S.name || '',
      liveCanvases: (i) => { const v = R && R.rlive && R.rlive.get(i); return v && v.cv && v.cv.isConnected ? [v.cv] : []; },
      myLive: (i) => (R && R.lv && R.lv.i === i && (R.lv.kind || 'page') === 'page' ? R.lv.stroke : null),
    });
    if (!ok || !R) return;
    recUi(true); dcSend({ t: 'rec', on: true });
    toast('녹화를 시작했어요 — 학생 화면에도 녹화 중이라고 보여요', false, 2600);
  } finally { recBusy = false; }
}
window.addEventListener('room-rec-fail', () => { if (recOn()) toggleRec(); });
function recUi(onv) {
  if (!R || !R.ui.recBtn) return;
  clearInterval(R.recT);
  R.ui.root.classList.toggle('recording', onv); R.ui.recb.hidden = !onv;
  const paint = () => { if (R && R.ui.recBtn) R.ui.recBtn.textContent = recOn() ? `■ 녹화 끝 ${clock(recSecs() * 1000)}` : '● 녹화'; };
  paint(); if (onv) R.recT = setInterval(paint, 1000);
}
function recSaved(out) {
  if (!out) { toast('녹화를 저장하지 못했어요', true, 4000); return; }
  const t = el('div', 'rec-saved');
  t.append(el('b', '', '실시간 수업 녹화를 저장했어요'), el('span', 'p', `${out.path ? out.path.split(/[\\/]/).pop() : out.name} · ${clock((out.duration || 0) * 1000)}`));
  const bt = el('div', 'bt');
  if (out.path) {
    const pl = el('button', 'pl', '다시보기'); pl.onclick = () => { t.remove(); import('./cmteacher.mjs').then((m) => m.openPlayer(out.path)).catch(() => {}); };
    const fd = el('button', 'fd', '공유·폴더'); fd.onclick = () => { try { native.recReveal(out.path); } catch {} };
    bt.append(pl, fd);
  } else if (out.url) { const a = el('a', 'pl', '영상 받기'); a.href = out.url; a.download = out.name; bt.append(a); }
  const x = el('button', 'x', '닫기'); x.onclick = () => t.remove(); bt.append(x);
  t.append(bt); document.body.appendChild(t);
  setTimeout(() => t.remove(), 20000);
}

// ---------- 화면: 문서 위에 뜨는 작은 판 ----------
function buildUi(role, code) {
  const root = el('div', 'liveroom'); // ios-modal 로 하면 문서의 손짓·펜이 '창이 떠 있음'으로 막힘 → 따로 (nativedoc GATE_SEL 에 .liveroom) root.dataset.role = role;
  const vids = el('div', 'room-v');
  const remote = el('video', 'room-remote'); remote.autoplay = true; remote.playsInline = true;
  const local = el('video', 'room-local'); local.autoplay = true; local.playsInline = true; local.muted = true;
  vids.append(remote, local);
  const head = el('div', 'room-h');
  const recb = el('span', 'room-recb', '● 녹화 중'); recb.hidden = true;
  head.append(el('b', '', role === 'teacher' ? '내 방' : '수업 방'), el('span', 'room-code', code.replace(/(\d{3})(\d{3})/, '$1 $2')), recb);
  const state = el('div', 'room-state', '준비 중');
  // 연결 상태 줄: ● 직접/중계 연결 · 연결된 시간 · 주고받은 양
  const meter = el('div', 'room-meter'); meter.hidden = true;
  const mDot = el('i', 'room-dot'), mWay = el('span', 'room-way'), mTime = el('span', 'room-time'), mData = el('span', 'room-data');
  meter.append(mDot, mWay, mTime, mData);
  const note = el('div', 'room-note');
  const ask = el('div', 'room-ask'); ask.hidden = true; ask.setAttribute('role', 'alert');
  const row = el('div', 'room-btns');
  const mic = el('button', 'btn sm', '마이크 끄기'), cam = el('button', 'btn sm', '카메라 끄기'), out = el('button', 'btn sm danger', role === 'teacher' ? '방 닫기' : '나가기');
  const qb = el('button', 'btn sm', '화질: ' + QUALITY[qualityKey()].name); qb.title = '데이터 절약 → 보통 → 선명';
  row.append(mic, cam, qb);
  let recBtn = null;
  if (role === 'teacher') { recBtn = el('button', 'btn sm room-rec', '● 녹화'); recBtn.type = 'button'; recBtn.title = '선생님 화면 + 두 사람 얼굴·목소리를 영상으로 (학생 화면에도 녹화 중이라고 보여요)'; row.appendChild(recBtn); recBtn.onclick = () => toggleRec(); }
  qb.onclick = () => { const ks = Object.keys(QUALITY); setQuality(ks[(ks.indexOf(qualityKey()) + 1) % ks.length]); };
  let fol = null;
  if (role === 'student') { fol = el('button', 'btn sm on', '선생님 쪽 따라가기: 켬'); row.appendChild(fol); }
  // 브라우저로 들어온 폰·태블릿 학생: 손가락으로 쓰기 (두 손가락은 넘기기). 끄면 한 손가락도 넘기기
  if (role === 'student' && window.__webjoin && matchMedia('(pointer: coarse)').matches && window.__app && window.__app.INK) {
    const INK = window.__app.INK; INK.fingerDraw = true;
    const fg = el('button', 'btn sm on', '손가락: 쓰기'); fg.type = 'button'; fg.title = '켜면 한 손가락으로 쓰고 두 손가락으로 넘겨요';
    fg.onclick = () => { INK.fingerDraw = !INK.fingerDraw; fg.textContent = '손가락: ' + (INK.fingerDraw ? '쓰기' : '넘기기'); fg.classList.toggle('on', INK.fingerDraw); };
    row.appendChild(fg);
  }
  row.appendChild(out);
  const fold = el('button', 'room-fold', '–'); fold.type = 'button'; fold.setAttribute('aria-label', '작게');
  root.append(fold, vids, head, meter, state, ask, note, row);
  document.body.appendChild(root);
  mic.onclick = () => { const t = R.stream && R.stream.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled; mic.textContent = t.enabled ? '마이크 끄기' : '마이크 켜기'; };
  cam.onclick = () => { const t = R.stream && R.stream.getVideoTracks()[0]; if (!t) return; t.enabled = !t.enabled; cam.textContent = t.enabled ? '카메라 끄기' : '카메라 켜기'; };
  if (fol) fol.onclick = () => { R.follow = !R.follow; fol.textContent = '선생님 쪽 따라가기: ' + (R.follow ? '켬' : '끔'); fol.classList.toggle('on', R.follow); if (R.follow && R.ready && R.tpage != null && window.__app) window.__app.goPage(R.tpage); };
  fold.onclick = () => { const f = root.classList.toggle('folded'); fold.textContent = f ? '+' : '–'; window.dispatchEvent(new Event('lego-layout')); };
  out.onclick = () => leave();
  // (12/20) 판 옮기기·크기 바꾸기: 얼굴 칸이나 머리 줄을 끌면 옮기고, 얼굴 칸 모서리 손잡이를 끌면 커지고 작아짐. 자리·크기는 기억 (좁은 폰 화면은 위쪽 띠 그대로)
  const grip = el('i', 'room-grip'); grip.setAttribute('aria-label', '크기 바꾸기'); grip.title = '끌어서 크기 바꾸기 · 두 번 누르면 처음 자리·크기로';
  vids.appendChild(grip);
  const narrow = () => matchMedia('(max-width: 600px)').matches;
  const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* 기억 못 해도 됨 */ } };
  const wKey = () => (root.classList.contains('folded') ? 'roomWf' : 'roomW');
  const W_MIN = 110, wMax = () => Math.max(160, Math.min(560, innerWidth - 24, (innerHeight - 24) * 4 / 3));
  const place = () => {
    if (narrow()) { root.style.left = root.style.top = root.style.right = root.style.width = ''; return; }
    const w = lsGet(wKey()); root.style.width = w ? Math.max(W_MIN, Math.min(wMax(), w)) + 'px' : '';
    const pos = lsGet('roomPos');
    if (!pos) { root.style.left = root.style.top = root.style.right = ''; return; }
    const r = root.getBoundingClientRect();
    // 자리는 판 왼쪽 위 모서리를 화면 비율로 기억 (접어도 접기 단추가 손 밑에 그대로) — 화면을 돌리거나 크기를 바꿔도 비슷한 곳에. 화면 밖으로는 못 나감 (판 전체가 보이게 — 아래 단추 줄이 잘리지 않게)
    const x = Math.max(8, Math.min(innerWidth - r.width - 8, pos.x * innerWidth));
    const y = Math.max(8, Math.min(Math.max(8, innerHeight - r.height - 8), pos.y * innerHeight));
    root.style.left = x + 'px'; root.style.top = y + 'px'; root.style.right = 'auto';
  };
  const savePos = () => { const r = root.getBoundingClientRect(); lsSet('roomPos', { x: r.left / innerWidth, y: r.top / innerHeight }); };
  const dragOn = (h, kind) => {
    h.addEventListener('pointerdown', (e) => {
      if (narrow() || (e.target.closest && e.target.closest('button, a, input')) || (kind === 'move' && e.target === grip)) return;
      const r0 = root.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let moved = false;
      try { h.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
      const mv = (ev) => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true; root.classList.add('moving');
        if (kind === 'move') {
          root.style.right = 'auto';
          root.style.left = Math.max(8, Math.min(innerWidth - r0.width - 8, r0.left + dx)) + 'px';
          root.style.top = Math.max(8, Math.min(innerHeight - 60, r0.top + dy)) + 'px';
        } else {
          // 손잡이는 얼굴 칸 왼쪽 아래 — 오른쪽 위 모서리는 그대로 두고 왼쪽·아래로 늘어남
          const w = Math.max(W_MIN, Math.min(wMax(), r0.right - 8, r0.width + Math.max(-dx, dy * 4 / 3)));
          root.style.right = 'auto'; root.style.width = w + 'px'; root.style.left = (r0.right - w) + 'px'; root.style.top = r0.top + 'px';
        }
        ev.preventDefault();
      };
      const up = () => {
        h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
        root.classList.remove('moving');
        if (!moved) return;
        if (kind === 'size') lsSet(wKey(), Math.round(root.getBoundingClientRect().width));
        savePos(); place();
        window.dispatchEvent(new Event('lego-layout'));
      };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
  };
  dragOn(vids, 'move'); dragOn(head, 'move'); dragOn(grip, 'size');
  grip.addEventListener('dblclick', () => { lsSet('roomPos', null); lsSet('roomW', null); lsSet('roomWf', null); place(); window.dispatchEvent(new Event('lego-layout')); });
  const onWin = () => { if (root.isConnected) place(); else window.removeEventListener('resize', onWin); };
  window.addEventListener('resize', onWin);
  fold.addEventListener('click', () => { place(); window.dispatchEvent(new Event('lego-layout')); });
  place();
  window.dispatchEvent(new Event('lego-layout')); // 아이패드 네이티브 문서 화면에 '이 자리 손가락은 웹으로' 알림
  return { root, state, note, ask, fold, remote, local, meter, mDot, mWay, mTime, mData, qb, recb, recBtn };
}

async function start(role, code, name = '') {
  if (R) return;
  const me = role; // 학생 이름표는 들어올 때 서버가 줌
  R = { role, code, me, peer: '', asks: new Map(), isIn: false, pend: [], dirty: new Set(), full: new Set(), snap: new Map(), rest: new Map(), base: new Map(), sent: new Map(), frags: new Map(), follow: true, ready: false, acc: { s: 0, r: 0 }, cur: { s: 0, r: 0 }, onMs: 0, onAt: 0, rtt: 0, loss: 0, lost0: 0, got0: 0, relay: false, relayEver: false };
  R.ui = buildUi(role, code);
  awake(true);
  R.statT = setInterval(statsTick, 2000);
  if (role === 'teacher') setNote('학생에게 방 번호나 링크를 알려 주세요 — 앱이 없으면 링크로 브라우저에서 들어와요', [['링크 복사', () => copyText(joinLink(code), '링크')], ['QR', () => showQr(code)]]);
  else setNote('');
  try {
    R.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: QUALITY[qualityKey()].h }, frameRate: { ideal: QUALITY[qualityKey()].fps }, facingMode: 'user' } });
    if (R) R.ui.local.srcObject = R.stream;
  } catch (err) { toast('카메라·마이크를 못 켰어요 — 문서와 필기만 같이 써요', true, 4000); }
  if (!R) return;
  setState('방에 들어가는 중');
  const r = R; r.net = connect({ role, code, name, on: (m) => { if (R === r) onNet(m); } });
}
// (12/11) 방에 있는 동안 화면이 꺼지지 않게 — 폰은 30초~1분 손대지 않으면 화면이 꺼지고 그러면 수업이 끊김(선생님 말만 듣는 학생).
//  앱: 네이티브 화면 켜 두기(수업 모드와 같은 것), 브라우저: Screen Wake Lock(사파리 16.4+·크롬). 화면이 다시 보이면 다시 잡음(브라우저는 숨으면 풀림)
let wakeL = null;
function awake(on) {
  const nv = window.native;
  if (nv && nv.setRoomAwake) { nv.setRoomAwake(on).then((ok) => { if (!ok) webAwake(on); }, () => webAwake(on)); return; }
  webAwake(on);
}
function webAwake(on) {
  if (!on) { try { wakeL && wakeL.release(); } catch { /* 이미 풀림 */ } wakeL = null; return; }
  if (navigator.wakeLock && document.visibilityState === 'visible' && !(wakeL && !wakeL.released)) navigator.wakeLock.request('screen').then((l) => { if (R) wakeL = l; else Promise.resolve(l.release()).catch(() => {}); }).catch(() => {});
}
// (12/11) 화면이 다시 보이거나 인터넷이 돌아오면 바로: 방 서버에 다시 붙고, 학생은 끊겨 있으면 곧장 인사(2.5초 기다리지 않음)
function wake() {
  if (R && document.visibilityState === 'visible') awake(true);
  if (!R || !R.net) return;
  R.net.wake();
  if (R.role === 'student' && R.isIn && !(R.pc && R.pc.connectionState === 'connected')) send('hello', helloInfo());
}
window.addEventListener('online', wake);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
export function leave() {
  if (!R) return;
  const r = R;
  if (r.net) { if (r.role === 'teacher') r.net.send({ t: 'end' }); else send('bye', {}); r.net.close(); }
  if (recOn()) { try { dcSend({ t: 'rec', on: false }); } catch {} stopRoomRec().then(recSaved).catch(() => {}); }
  clearInterval(r.recT);
  R = null;
  awake(false);
  clearInterval(r.helloT); clearInterval(r.statT); clearTimeout(r.flushT);
  try { logSession(r); } catch {}
  try { r.pc && r.pc.close(); } catch {}
  try { r.stream && r.stream.getTracks().forEach((t) => t.stop()); } catch {}
  if (r.rlive) for (const v of r.rlive.values()) { clearTimeout(v.t); try { v.cv.remove(); } catch {} }
  cancelAnimationFrame(r.lvT);
  r.ui.root.remove();
  window.dispatchEvent(new Event('lego-layout'));
  window.dispatchEvent(new Event('room-left'));
}

/** 방 열기(선생님): 방 번호는 기기에 기억해 늘 같은 방 */
export function openRoom() {
  // (12/10 셀링 모델) 방 열기(선생님)는 실시간 수업 구독 — 수업용을 산 날부터 3개월·처음 7일 체험은 무료. 학생 들어가기는 늘 무료
  if (window.__plan && !window.__plan.gate('live')) return null;
  let code = null; try { code = localStorage.getItem('roomCode'); } catch {}
  if (!/^\d{6}$/.test(code || '')) { code = newCode(); try { localStorage.setItem('roomCode', code); } catch {} }
  return start('teacher', code);
}
export const myName = () => { try { return localStorage.getItem('roomName') || ''; } catch { return ''; } };
/** 방 들어가기(학생) */
export function joinRoom(code, name) {
  code = String(code || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(code)) { toast('방 번호 6자리를 넣어 주세요', true); return null; }
  try { localStorage.setItem('roomLast', code); } catch {}
  name = String(name ?? myName()).trim().slice(0, 20); try { localStorage.setItem('roomName', name); } catch {}
  return start('student', code, name);
}

// ---------- 학생 링크·QR (12/10) ----------
function copyText(t, what = '') {
  const done = () => toast((what ? what + ' ' : '') + '복사했어요', false, 1600);
  try { navigator.clipboard.writeText(t).then(done, () => toast(t, false, 6000)); } catch { toast(t, false, 6000); }
}
async function qrSvg(text, px = 8) {
  const { default: qrcode } = await import('./lib/qrcode.mjs');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 2, sz = (n + m * 2) * px;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${(c + m) * px} ${(r + m) * px}h${px}v${px}h-${px}z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sz} ${sz}" width="${sz}" height="${sz}" role="img" aria-label="참여 QR"><rect width="${sz}" height="${sz}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
/** 큰 QR 창 — 학생이 폰 카메라로 비추면 바로 들어옴 */
export async function showQr(code) {
  const url = joinLink(code);
  const d = el('dialog', 'room-qr dlg');
  d.setAttribute('aria-label', '학생 참여 QR');
  const box = el('div', 'rq-b');
  const qr = el('div', 'rq-svg'); qr.innerHTML = await qrSvg(url);
  box.append(el('b', '', '폰 카메라로 비추면 바로 들어와요'), qr, el('div', 'rq-code', fmtCode(code)), el('small', 'rq-url', url));
  const row = el('div', 'rq-row');
  const cp = el('button', 'btn sm', '링크 복사'); cp.type = 'button'; cp.onclick = () => copyText(url, '링크');
  const x = el('button', 'btn sm filled pri', '닫기'); x.type = 'button'; x.onclick = () => d.close();
  row.append(cp, x); box.append(row); d.append(box);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('keydown', (e) => e.stopPropagation());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.appendChild(d); d.showModal();
  return d;
}

// ---------- 입구 (12/10): 보관함 머리줄·설정에서 여는 '실시간 수업' 창 — 선생님은 내 방 열기, 학생은 번호로 들어가기 ----------
let lob = null;
const fmtCode = (c) => String(c || '').replace(/(\d{3})(\d{3})/, '$1 $2');
function myCode() {
  let code = null; try { code = localStorage.getItem('roomCode'); } catch {}
  if (!/^\d{6}$/.test(code || '')) { code = newCode(); try { localStorage.setItem('roomCode', code); } catch {} }
  return code;
}
const hm = (min) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h}시간 ${m}분` : `${m}분`; };
const gb = (mbv) => (mbv >= 1024 ? (mbv / 1024).toFixed(1) + 'GB' : Math.round(mbv) + 'MB');
export function lobby() {
  if (lob) return lob;
  if (R) { R.ui.root.classList.remove('folded'); window.dispatchEvent(new Event('lego-layout')); toast(R.role === 'teacher' ? '지금 내 방이 열려 있어요' : '지금 수업 방에 있어요'); return null; }
  const d = el('dialog', 'room-lobby dlg w760'); d.autofocus = true;
  d.setAttribute('aria-label', '실시간 수업');
  const head = el('div', 'dlg-h');
  const tt = el('div', 'rl-tt'); tt.append(el('b', '', '실시간 수업'), el('small', '', '1대1 화상 · 같은 문서에 같이 필기 · 녹화는 선생님이 켤 때만'));
  const x = el('button', 'btn icon sm rl-x'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
  head.append(tt, x);

  // 선생님: 내 방
  const tc = el('section', 'rl-card rl-teacher');
  tc.append(el('h3', '', '내 방 열기'), el('p', 'rl-sub', '선생님 — 학생에게 이 번호나 링크를 알려 주세요. 번호는 바꾸기 전까지 늘 같고, 학생은 [들이기]를 눌러야 들어와요.'));
  let code = myCode();
  const codeBox = el('div', 'rl-code'); const codeTxt = el('span', '', fmtCode(code)); codeTxt.dataset.code = code;
  const cp = el('button', 'btn sm', '복사'); cp.type = 'button';
  const nw = el('button', 'btn sm', '새 번호'); nw.type = 'button';
  codeBox.append(codeTxt, cp, nw);
  const lk = el('div', 'rl-link');
  const lkTxt = el('span', 'rl-url', joinLink(code));
  const lkCp = el('button', 'btn sm', '링크 복사'); lkCp.type = 'button'; lkCp.onclick = () => copyText(joinLink(codeTxt.dataset.code), '링크');
  const lkQr = el('button', 'btn sm', 'QR'); lkQr.type = 'button'; lkQr.onclick = () => showQr(codeTxt.dataset.code);
  lk.append(el('small', 'rl-lh', '앱이 없는 학생은 링크로 — 폰·컴퓨터 브라우저에서 바로'), lkTxt, lkCp, lkQr);
  const qh = el('div', 'rl-qh'); qh.append(el('span', '', '화질'), el('small', 'rl-qnote', ''));
  const qs = el('div', 'seg sm rl-q');
  const paintQ = () => { const k = qualityKey(); for (const b of qs.children) b.classList.toggle('on', b.dataset.k === k); qh.lastChild.textContent = `1시간에 약 ${gbPerHour(k).toFixed(1)}GB 주고받아요`; };
  for (const [k, q] of Object.entries(QUALITY)) { const b = el('button', '', q.name); b.type = 'button'; b.dataset.k = k; b.onclick = () => { setQuality(k); paintQ(); }; qs.appendChild(b); }
  const go = el('button', 'btn filled pri rl-go', '방 열기'); go.type = 'button'; go.dataset.act = 'room-open';
  tc.append(codeBox, lk, qh, qs, go);

  // 학생: 번호로 들어가기
  const sc = el('section', 'rl-card rl-student');
  sc.append(el('h3', '', '방 들어가기'), el('p', 'rl-sub', '학생 — 선생님께 받은 번호 6자리와 이름을 넣으세요. 선생님이 들여 주면 시작해요.'));
  const inp = el('input', 'rl-in'); inp.inputMode = 'numeric'; inp.autocomplete = 'off'; inp.placeholder = '000 000'; inp.maxLength = 7; inp.setAttribute('aria-label', '방 번호 6자리');
  let last = ''; try { last = localStorage.getItem('roomLast') || ''; } catch {}
  const recent = el('button', 'chip rl-last'); recent.type = 'button'; recent.hidden = !/^\d{6}$/.test(last); recent.textContent = '지난번 방 ' + fmtCode(last);
  const jn = el('button', 'btn filled pri rl-go', '들어가기'); jn.type = 'button'; jn.dataset.act = 'room-join';
  const nm = el('input', 'rl-name'); nm.autocomplete = 'name'; nm.maxLength = 20; nm.placeholder = '이름 (선생님께 보여요)'; nm.setAttribute('aria-label', '이름'); nm.value = myName();
  nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && !jn.disabled) jn.click(); });
  sc.append(inp, recent, nm, jn);
  const digits = () => inp.value.replace(/\D/g, '').slice(0, 6);
  const paintIn = () => { const v = digits(); const f = v.length > 3 ? v.slice(0, 3) + ' ' + v.slice(3) : v; if (inp.value !== f) inp.value = f; jn.disabled = v.length !== 6 || !nm.value.trim(); };
  nm.addEventListener('input', () => paintIn());
  inp.addEventListener('input', paintIn);
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !jn.disabled) jn.click(); });
  recent.onclick = () => { inp.value = last; paintIn(); inp.focus(); };

  const body = el('div', 'dlg-b rl-b'); body.append(tc, sc);
  const u = usage(30);
  const foot = el('div', 'dlg-f rl-f');
  foot.append(el('small', 'rl-use', u.n ? `최근 30일 이 기기에서 ${u.n}번 · ${hm(u.min)} · 데이터 ${gb(u.mb)}${u.relayMb ? ` (중계 ${gb(u.relayMb)})` : ''}` : '카메라·마이크 권한을 물어요. 직접 연결이 막힌 와이파이에선 중계 서버를 거쳐 이어요.'));
  d.append(head, body, foot);
  document.body.appendChild(d);
  lob = d;
  const close = () => { if (lob !== d) return; lob = null; try { d.close(); } catch {} d.remove(); };
  d.addEventListener('close', () => { if (lob === d) { lob = null; d.remove(); } });
  d.addEventListener('keydown', (e) => e.stopPropagation());
  x.onclick = close;
  cp.onclick = () => {
    const t = codeTxt.dataset.code;
    const ok = () => { cp.textContent = '복사함'; setTimeout(() => { cp.textContent = '복사'; }, 1400); };
    try { navigator.clipboard.writeText(t).then(ok, () => toast('방 번호: ' + fmtCode(t))); } catch { toast('방 번호: ' + fmtCode(t)); }
  };
  let arm = 0;
  nw.onclick = () => { // 학생이 기억한 번호가 안 맞게 되니 두 번 눌러야 바뀜
    if (Date.now() - arm > 3000) { arm = Date.now(); nw.textContent = '한 번 더 누르면 바뀜'; setTimeout(() => { if (nw.isConnected) nw.textContent = '새 번호'; }, 3000); return; }
    arm = 0; code = newCode(); try { localStorage.setItem('roomCode', code); } catch {}
    codeTxt.textContent = fmtCode(code); codeTxt.dataset.code = code; nw.textContent = '새 번호'; lkTxt.textContent = joinLink(code);
  };
  go.onclick = () => { if (window.__plan && !window.__plan.check('live').ok) { window.__plan.gate('live'); return; } close(); openRoom(); };
  jn.onclick = () => { const v = digits(); if (v.length !== 6 || !nm.value.trim()) return; close(); joinRoom(v, nm.value); };
  paintQ(); paintIn();
  d.showModal();
  return d;
}
window.__room = { dc: () => (R ? R.dc : null), open: openRoom, join: joinRoom, leave, lobby, usage, showQr, joinLink, pc: () => (R ? R.pc : null), state: () => (R ? { role: R.role, code: R.code, conn: R.pc ? R.pc.connectionState : '', dc: R.dc ? R.dc.readyState : '', ready: R.ready, text: R.ui.state.textContent, note: R.ui.note.textContent } : null) };
