// 학생 웹 참여 (12/10): 앱이 없는 휴대폰·컴퓨터 브라우저로 실시간 수업에 들어오는 화면
// - 선생님이 보내 준 링크(…/?c=123456)나 QR 로 열림 → 방 번호가 채워진 '들어가기' 하나
// - 이 모드(html.webjoin)에선 보관함·설정·파일 같은 앱 기능은 숨기고, 받은 수업 자료 보기 + 같이 쓰기만
// - 앱(아이패드·맥)에선 아무것도 하지 않음
(function () {
  'use strict';
  const C = window.Capacitor;
  const isNative = !!(C && C.isNativePlatform && C.isNativePlatform());
  const q = new URLSearchParams(location.search);
  const on = !isNative && !window.electron && (/\.github\.io$/.test(location.hostname) || q.has('join') || q.has('c'));
  if (!on) return;
  window.__webjoin = true;
  document.documentElement.classList.add('webjoin');
  const code0 = String(q.get('c') || q.get('join') || location.hash || '').replace(/\D/g, '').slice(0, 6);
  let root = null;

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'wj';
    root.innerHTML = `
      <div class="wj-card" role="dialog" aria-labelledby="wj-t">
        <div class="wj-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="22" fill="currentColor" opacity=".14"/><path d="M15 31c4-9 8-13 11-13s3 4 0 8-1 6 3 4 4-5 4-5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
        <h1 id="wj-t">실시간 수업</h1>
        <p class="wj-sub">선생님께 받은 방 번호 6자리</p>
        <input class="wj-in" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" aria-label="방 번호 6자리">
        <input class="wj-name" autocomplete="name" maxlength="20" placeholder="이름 (선생님께 보여요)" aria-label="이름">
        <button class="wj-go" type="button">들어가기</button>
        <p class="wj-err" role="alert" hidden></p>
        <div class="wj-inapp" hidden><p></p><button class="wj-ext" type="button" hidden>다른 브라우저로 열기</button></div>
        <ul class="wj-notes">
          <li>설치 없이 이 브라우저에서 바로 수업해요. 선생님이 들여 주면 시작돼요.</li>
          <li>들어가면 카메라·마이크를 써도 되는지 물어요. 허용해야 선생님과 이야기할 수 있어요.</li>
          <li>선생님이 연 수업 자료가 자동으로 열리고, 그 위에 같이 쓸 수 있어요.</li>
        </ul>
        <p class="wj-foot">잉크오버 · 앱이 있으면 앱의 ‘실시간 수업 → 방 들어가기’로도 들어올 수 있어요.</p>
      </div>`;
    document.body.appendChild(root);
    const nm = root.querySelector('.wj-name');
    try { nm.value = localStorage.getItem('roomName') || ''; } catch {}
    const inp = root.querySelector('.wj-in'), go = root.querySelector('.wj-go'), err = root.querySelector('.wj-err');
    const digits = () => inp.value.replace(/\D/g, '').slice(0, 6);
    const paint = () => { const v = digits(); const f = v.length > 3 ? v.slice(0, 3) + ' ' + v.slice(3) : v; if (inp.value !== f) inp.value = f; go.disabled = v.length !== 6 || !nm.value.trim(); };
    inp.addEventListener('input', paint);
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !go.disabled) go.click(); });
    nm.addEventListener('input', () => paint());
    nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && !go.disabled) go.click(); });
    if (code0) inp.value = code0;
    paint();
    go.addEventListener('click', async () => {
      const v = digits(); if (v.length !== 6) return;
      go.disabled = true; err.hidden = true;
      try {
        if (!navigator.mediaDevices || !window.RTCPeerConnection) throw new Error('이 브라우저는 실시간 수업을 못 해요. 사파리·크롬 최신 버전으로 열어 주세요.');
        // 앱 화면이 다 뜰 때까지 (느린 폰)
        for (let i = 0; i < 50 && !window.__app; i++) await new Promise((r) => setTimeout(r, 100));
        const m = await import('./room.mjs');
        hide();
        try { history.replaceState(null, '', location.pathname + '?c=' + v); } catch {}
        await m.joinRoom(v, nm.value);
      } catch (e) {
        show(); err.textContent = (e && e.message) || String(e); err.hidden = false;
      } finally { paint(); }
    });
    // (12/11) 카카오톡·네이버·인스타그램 같은 앱 안 브라우저: 카메라·마이크·영상 연결이 막히는 일이 많음 → 바깥 브라우저로 열자고 알림
    //  카카오톡은 바깥 브라우저로 여는 주소(kakaotalk://web/openExternal)가 있어 단추 하나로
    const ua = navigator.userAgent || '';
    const kakao = /KAKAOTALK/i.test(ua);
    const inapp = kakao || /NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\/|BAND\/|everytimeApp|DaumApps|; wv\)/i.test(ua);
    if (inapp) {
      const box = root.querySelector('.wj-inapp'), ext = root.querySelector('.wj-ext');
      box.querySelector('p').textContent = kakao ? '카카오톡 안에서 열렸어요 — 카메라·마이크가 안 될 수 있어요. 사파리·크롬 같은 브라우저로 열어 주세요.' : '앱 안 브라우저에서 열렸어요 — 카메라·마이크가 안 될 수 있어요. 오른쪽 위(또는 아래) 메뉴의 ‘다른 브라우저로 열기’를 눌러 주세요.';
      if (kakao) { ext.hidden = false; ext.addEventListener('click', () => { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href); }); }
      box.hidden = false;
    }
    if (!code0) setTimeout(() => inp.focus(), 300); else if (!nm.value) setTimeout(() => nm.focus(), 300);
  }
  function show() { build(); root.hidden = false; }
  function hide() { if (root) root.hidden = true; }
  window.addEventListener('room-left', () => show());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
