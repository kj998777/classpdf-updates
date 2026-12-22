// 실시간 수업 방 서버와 말하기 (12/22, Cloudflare — server/room) : 붙기·다시 붙기·살아 있음 확인만. 영상·필기는 여기로 안 감
// - 선생님: 이 기기의 열쇠(roomKey, 256비트)를 보여야 내 방을 열 수 있음 → 남이 내 번호로 선생님 행세를 못 함
// - 학생: 선생님이 [들이기]를 눌러야 연결 정보가 오감. 들어온 뒤 끊겼다 다시 올 땐 받은 표(tok)로 바로
export const ROOM_URL = 'wss://inkover-room.kj998777.workers.dev';
const PING = 20000, DEAD = 12000;
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* 기억 못 해도 이번 수업은 됨 */ } };
let memKey = '';
function roomKey() { let k = get('roomKey') || memKey; if (!/^[0-9a-f]{64}$/.test(k || '')) { k = hex(32); put('roomKey', k); } memKey = k; return k; }
/** 방 번호 6자리 — 짐작하기 어렵게 암호용 무작위로 */
export function newCode() { const u = new Uint32Array(1); do crypto.getRandomValues(u); while (u[0] >= 4294800000); return String(100000 + (u[0] % 900000)); }
const tokOf = (code) => { try { const t = JSON.parse(get('roomTok') || 'null'); return t && t.code === code && Date.now() - t.at < 12 * 3600e3 ? t.tok : ''; } catch { return ''; } };

/** 방에 붙음. on(메시지) — 서버 메시지 그대로 + { t:'net', up, final, code } */
export function connect({ role, code, name = '', on }) {
  let ws = null, dead = false, tries = 0, pingT = 0, deadT = 0, retryT = 0;
  const stopT = () => { clearInterval(pingT); clearTimeout(deadT); clearTimeout(retryT); };
  const later = (ms) => { clearTimeout(retryT); if (!dead) retryT = setTimeout(open, ms); };
  const beat = () => { try { ws.send('ping'); } catch { return; } clearTimeout(deadT); deadT = setTimeout(() => drop(), DEAD); };
  // 답이 없으면(폰을 잠갔다 켬·와이파이 바뀜) 닫히기를 기다리지 않고 새로 붙음
  function drop() { const w = ws; ws = null; stopT(); if (w) { w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(); } catch { /* 이미 닫힘 */ } } on({ t: 'net', up: false }); later(200); }
  function closed(k) {
    ws = null; stopT(); if (dead) return;
    // 다시 붙어도 소용없는 것: 남의 번호(4001)·거절(4003)·다른 곳에서 엶(4005)·다른 학생이 들어옴(4006)·나감(4010)
    if ([4001, 4003, 4005, 4006, 4010].includes(k)) { dead = true; if (role === 'student') put('roomTok', null); on({ t: 'net', up: false, final: true, code: k }); return; }
    if (k === 4004 && role === 'student') put('roomTok', null); // 선생님이 방을 닫음 → 다시 열면 새로 물음
    on({ t: 'net', up: false, code: k });
    later(k === 4004 ? 3000 : k === 4008 ? 15000 : [500, 1000, 2000, 3000, 5000][Math.min(tries, 4)]); tries++;
  }
  function open() {
    if (dead || ws) return;
    let w; try { w = ws = new WebSocket(`${ROOM_URL}/v1/room/${code}`); } catch { closed(0); return; }
    w.onopen = () => { if (ws !== w) return; w.send(JSON.stringify(role === 'teacher' ? { t: 'open', key: roomKey() } : { t: 'join', name, tok: tokOf(code) || undefined })); clearInterval(pingT); pingT = setInterval(beat, PING); };
    w.onmessage = (e) => {
      if (ws !== w) return;
      if (e.data === 'pong') { clearTimeout(deadT); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      tries = 0;
      if (m.t === 'in' && m.tok) put('roomTok', JSON.stringify({ code, tok: m.tok, at: Date.now() }));
      on(m);
    };
    w.onclose = (e) => { if (ws === w) closed(e.code); };
    w.onerror = () => {}; // 뒤이어 onclose
  }
  open();
  return {
    send(o) { try { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } } catch { /* 다음 기회에 */ } return false; },
    /** 화면이 다시 보이거나 인터넷이 돌아옴: 붙어 있는지 바로 확인 */
    wake() { if (dead) return; if (ws && ws.readyState === 1) { try { ws.send('ping'); } catch { drop(); return; } clearTimeout(deadT); deadT = setTimeout(drop, 1500); } else if (!ws) { clearTimeout(retryT); open(); } },
    close() { dead = true; stopT(); const w = ws; ws = null; if (role === 'student') put('roomTok', null); if (w) setTimeout(() => { try { w.close(1000); } catch { /* 이미 닫힘 */ } }, 300); },
  };
}
