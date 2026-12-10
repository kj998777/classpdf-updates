// 새 버전 알림: 업데이트 파일을 받아 두면 오른쪽 아래에 알림 → '지금 업데이트' 누르면 앱이 꺼졌다 새 버전으로 다시 켜짐
// 수업 모드 중에는 띄우지 않고 끝난 뒤에 보여 줌
const box = document.createElement('div');
box.id = 'upd';
box.className = 'toast';
box.hidden = true;
document.body.appendChild(box);

let dismissed = ''; // '나중에' 누른 버전 (이번에 켜 둔 동안만 알림을 숨김 — 받아 둔 업데이트는 끌 때 설치됨)
let cur = null;
let waitTimer = 0;

const inClass = () => { const c = document.getElementById('classmode'); return c && !c.hidden; };
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function render() {
  const s = cur;
  const ver = s && (s.status === 'ready' ? s.ready : s.status === 'full' ? s.latest : null);
  if (!ver || dismissed === ver) { box.hidden = true; return; }
  if (inClass()) { box.hidden = true; clearTimeout(waitTimer); waitTimer = setTimeout(render, 3000); return; }
  const full = s.status === 'full';
  box.innerHTML = `
    <div class="upd-t">새 버전 ${esc(ver)}이 나왔어요</div>
    ${s.notes ? `<div class="upd-n">${esc(s.notes)}</div>` : ''}
    <div class="upd-s">${full ? (s.fullUrl ? '이번 버전은 설치 파일을 새로 받아 설치해야 해요.' : '이번 버전은 설치 파일을 새로 받아 설치해야 해요. 앱을 받은 곳에서 새 설치 파일을 받아 주세요.') : '업데이트를 누르면 앱이 잠깐 꺼졌다가 새 버전으로 다시 켜져요. 필기는 그대로예요.'}</div>
    <div class="upd-b" style="flex-wrap: wrap">
      <button class="btn upd-later">${full ? '나중에' : '나중에(다음에 끌 때 자동으로 바뀌어요)'}</button>
      ${full && !s.fullUrl ? '' : `<button class="btn upd-go">${full ? '다운로드 페이지 열기' : '지금 업데이트'}</button>`}
    </div>`;
  box.hidden = false;
  box.querySelector('.upd-later').onclick = () => { dismissed = ver; box.hidden = true; };
  // '나중에' = 이번에 켜 둔 동안 알림만 숨김. 받아 둔 업데이트(ready)는 다음에 앱을 끌 때 자동으로 바뀜(main.js will-quit → applyOnQuit)
  const go = box.querySelector('.upd-go');
  if (go) go.onclick = async (e) => {
    // 전체 설치: 주소는 main(updater.js)이 우리 저장소 것만 넘김 — 없으면 단추 자체를 안 보임
    if (full) { window.native.openUrl(s.fullUrl); dismissed = ver; box.hidden = true; return; }
    e.target.disabled = true;
    e.target.textContent = '업데이트 중…';
    await window.native.updateRestart();
  };
}

export function setupUpdate() {
  if (!window.native || !window.native.onUpdateState) return;
  window.native.onUpdateState((s) => { cur = s; render(); });
  window.native.updateState().then((s) => { if (s) { cur = s; render(); } }).catch(() => {});
}

/** 점검용: 상태를 직접 넣어 보기 */
export function _showUpdate(s) { cur = s; dismissed = ''; render(); return !box.hidden; }
