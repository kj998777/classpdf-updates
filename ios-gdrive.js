// 구글 드라이브에서 가져오기 (아이패드, 11/25): 구글 로그인 → 드라이브 폴더를 앱 안에서 보고 → 고른 파일·폴더째 가져오기
// 파일 앱의 구글 드라이브는 폴더 고르기를 막아 둬서 직접 연결함. 읽기 전용 — 드라이브의 어떤 것도 바꾸지 않음. (네이티브: GDrive.swift)
// 이미 가져온 파일(같은 id·같은 수정 시각)은 '새로 바뀐 것만'에서 건너뜀 (localStorage 'gdDone')
(function () {
  'use strict';
  const C = window.__iosCore;
  if (!C || !C.P) return;
  const { P, el, ls } = C;
  const OK = /\.(inkover|goodnotes|note|ntb|pdf|zip|pptx?|ppsx?|potx?|docx?|dotx|rtf)$/i;
  const GDOC = /^application\/vnd\.google-apps\.(document|presentation)$/;
  const can = (f) => OK.test(f.name) || GDOC.test(f.mime);
  const done0 = () => ls.get('gdDone', {}) || {};
  const size = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n ? n + 'B' : '');
  const reloginMsg = '구글 로그인이 풀렸어요. 다시 로그인해 주세요.';

  async function signIn() {
    const r = await P.gdSignIn().catch((e) => ({ error: String(e && e.message || e) }));
    if (r && r.signedIn) return r;
    if (r && r.error && r.error !== 'canceled') await C.confirmBox({ message: '구글 드라이브에 연결하지 못했어요', detail: r.error });
    return null;
  }

  async function open(destRel) {
    if (!P.gdStatus) { await C.confirmBox({ message: '이 버전에선 구글 드라이브 연결을 쓸 수 없어요', detail: '앱을 업데이트해 주세요.' }); return; }
    let st = await P.gdStatus().catch(() => null);
    if (!st || !st.signedIn) {
      const go = await C.confirmBox({
        message: '구글 드라이브 연결',
        detail: '구글 계정으로 로그인하면 드라이브의 폴더를 여기서 바로 보고, 파일이나 폴더째로 가져올 수 있어요.\n· 읽기만 해요 — 드라이브의 파일을 바꾸거나 지우지 않아요.\n· 로그인은 구글 창에서 해요 — 앱은 비밀번호를 보지 않아요.\n· 아직 시험 중이라 등록된 계정만 되고, 7일마다 다시 로그인해야 해요.',
        buttons: ['구글로 로그인', '취소'],
      });
      if (go !== 0) return;
      st = await signIn();
      if (!st) return;
    }
    browse(destRel, st);
  }

  function browse(destRel, st) {
    const bg = el('div', 'ios-modal');
    const box = el('div', 'ios-box dlg gd-box');
    const h = el('div', 'dlg-h');
    const title = el('b', '', '구글 드라이브');
    const acct = el('button', 'btn sm', st.email || '계정'); acct.type = 'button';
    h.append(title, acct);
    const crumbs = el('div', 'gd-crumbs');
    const list = el('div', 'gd-list');
    const foot = el('div', 'ios-btns dlg-f');
    const bAll = el('button', 'btn lg', '이 폴더 전체'); bAll.type = 'button';
    const bSel = el('button', 'btn lg filled pri', '고른 것 가져오기'); bSel.type = 'button';
    const bX = el('button', 'btn lg', '닫기'); bX.type = 'button';
    foot.append(bSel, bAll, bX);
    box.append(h, crumbs, list, foot); bg.appendChild(box); document.body.appendChild(bg);
    const close = () => bg.remove();
    bX.onclick = close;
    let path = [{ id: 'root', name: '내 드라이브' }];
    let cur = [];
    const picked = new Map(); // id → 파일
    let gen = 0;
    const paintFoot = () => { bSel.disabled = !picked.size; bSel.textContent = picked.size ? `고른 ${picked.size}개 가져오기` : '고른 것 가져오기'; bAll.disabled = path[path.length - 1].id === 'shared'; };
    async function load() {
      const g = ++gen, here = path[path.length - 1];
      crumbs.replaceChildren();
      const top = el('button', 'gd-crumb' + (path[0].id === 'root' ? ' on' : ''), '내 드라이브'); top.type = 'button'; top.onclick = () => { path = [{ id: 'root', name: '내 드라이브' }]; load(); };
      const sh = el('button', 'gd-crumb' + (path[0].id === 'shared' ? ' on' : ''), '공유 문서함'); sh.type = 'button'; sh.onclick = () => { path = [{ id: 'shared', name: '공유 문서함' }]; load(); };
      crumbs.append(top, sh);
      path.slice(1).forEach((p, i) => { crumbs.appendChild(el('span', 'gd-sep', '›')); const b = el('button', 'gd-crumb', p.name); b.type = 'button'; b.onclick = () => { path = path.slice(0, i + 2); load(); }; crumbs.appendChild(b); });
      list.replaceChildren(el('p', 'gd-note', '불러오는 중…'));
      paintFoot();
      const r = await P.gdList({ id: here.id }).catch((e) => ({ error: String(e && e.message || e) }));
      if (g !== gen || !bg.isConnected) return;
      if (r.error === 'relogin') { close(); await C.confirmBox({ message: reloginMsg }); const s2 = await signIn(); if (s2) browse(destRel, s2); return; }
      if (r.error) { list.replaceChildren(el('p', 'gd-note', r.error)); return; }
      cur = r.files || [];
      list.replaceChildren();
      if (!cur.length) list.appendChild(el('p', 'gd-note', '비어 있어요'));
      const dn = done0();
      for (const f of cur) {
        const ok = f.folder || can(f);
        const row = el('button', 'gd-row row lg' + (ok ? '' : ' off')); row.type = 'button';
        const ic = el('span', 'gd-ic'); ic.innerHTML = `<svg aria-hidden="true"><use href="#${f.folder ? 'i-open' : 'i-file'}"/></svg>`;
        const nm = el('span', 'gd-nm', f.name);
        const was = !f.folder && dn[f.id] === f.mtime;
        const info = el('small', '', f.folder ? '›' : [was ? '가져옴' : '', size(f.size)].filter(Boolean).join(' · '));
        row.append(ic, nm, info);
        if (f.folder) row.onclick = () => { path.push({ id: f.id, name: f.name }); load(); };
        else if (ok) {
          const paint = () => row.classList.toggle('on', picked.has(f.id));
          paint();
          row.onclick = () => { if (picked.has(f.id)) picked.delete(f.id); else picked.set(f.id, f); paint(); paintFoot(); };
        } else row.disabled = true;
        list.appendChild(row);
      }
    }
    acct.onclick = async () => {
      const k = await C.confirmBox({ message: st.email || '구글 계정', detail: '이 기기에서 구글 드라이브 연결을 끊을까요? (가져온 문서는 그대로 있어요)', buttons: ['연결 끊기', '취소'] });
      if (k === 0) { await P.gdSignOut().catch(() => {}); close(); }
    };
    bSel.onclick = () => { const fs = [...picked.values()].map((f) => ({ f, rel: null })); close(); run(destRel, fs); };
    bAll.onclick = async () => {
      const here = path[path.length - 1];
      const note = el('p', 'gd-note', '폴더 안을 살펴보는 중…'); list.replaceChildren(note);
      bAll.disabled = bSel.disabled = true;
      const out = [];
      const walk = async (id, rel, depth) => {
        const r = await P.gdList({ id }).catch(() => ({ error: 'x' }));
        if (r.error) throw new Error(r.error);
        for (const f of r.files || []) {
          if (out.length >= 2000) return;
          if (f.folder) { if (depth < 8) await walk(f.id, rel + '/' + f.name, depth + 1); } else if (can(f)) { out.push({ f, rel: rel + '/' + f.name }); note.textContent = `폴더 안을 살펴보는 중… ${out.length}개`; }
        }
      };
      try { await walk(here.id, here.name, 0); } catch (e) { if (String(e.message) === 'relogin') { close(); await C.confirmBox({ message: reloginMsg }); return; } load(); await C.confirmBox({ message: '폴더를 살펴보지 못했어요', detail: String(e.message || e) }); return; }
      if (!bg.isConnected) return;
      if (!out.length) { await C.confirmBox({ message: '가져올 파일이 없어요', detail: '이 폴더에 잉크오버·굿노트·노타빌리티·PDF·PPT·워드 파일이 없어요.' }); load(); return; }
      const dn = done0();
      const fresh = out.filter((x) => dn[x.f.id] !== x.f.mtime);
      const total = out.reduce((a, x) => a + (x.f.size || 0), 0);
      let pick = 0;
      if (fresh.length && fresh.length < out.length) pick = await C.confirmBox({ message: `'${here.name}' 가져오기`, detail: `파일 ${out.length}개 (${size(total)}) 가운데 ${out.length - fresh.length}개는 이미 가져왔어요.`, buttons: [`새로 바뀐 ${fresh.length}개만`, `모두 ${out.length}개`, '취소'] });
      else if (!fresh.length) pick = (await C.confirmBox({ message: '모두 이미 가져온 파일이에요', detail: `파일 ${out.length}개가 지난번과 같아요. 그래도 다시 가져올까요?`, buttons: ['다시 가져오기', '취소'] })) === 0 ? 1 : 2;
      else pick = (await C.confirmBox({ message: `'${here.name}' 가져오기`, detail: `파일 ${out.length}개 (${size(total)})를 폴더 구조 그대로 가져와요.`, buttons: ['가져오기', '취소'] })) === 0 ? 1 : 2;
      if (pick === 2 || pick == null) { load(); return; }
      close();
      run(destRel, pick === 0 ? fresh : out);
    };
    load();
  }

  /** 내려받기 → 가져오기 (ios-import.js files 에 넘김) */
  async function run(destRel, items) {
    const bg = el('div', 'ios-modal');
    const box = el('div', 'ios-box dlg w420');
    const h = el('div', 'dlg-h'); h.appendChild(el('b', '', '구글 드라이브에서 받는 중'));
    const bd = el('div', 'dlg-b'), msg = el('p', '', ''), sub = el('p', 'imp-sub', ''), bar = el('div', 'imp-bar'), fill = el('i'); bar.appendChild(fill);
    const foot = el('div', 'ios-btns dlg-f'), stopB = el('button', 'btn lg', '그만'); stopB.type = 'button'; foot.appendChild(stopB);
    bd.append(msg, sub, bar); box.append(h, bd, foot); bg.appendChild(box); document.body.appendChild(bg);
    let stop = false; stopB.onclick = () => { stop = true; stopB.disabled = true; stopB.textContent = '멈추는 중…'; };
    let curId = null, i = 0;
    let lis = null;
    try { lis = await P.addListener('gdProgress', (e) => { if (e && e.id === curId && e.total > 0) { sub.textContent = `${size(e.got)} / ${size(e.total)}`; fill.style.width = ((i + e.got / e.total) / items.length) * 100 + '%'; } }); } catch {}
    const paths = [], rels = [], got = [], bad = [];
    let relogin = false;
    for (i = 0; i < items.length && !stop; i++) {
      const { f, rel } = items[i];
      curId = f.id; msg.textContent = `${i + 1} / ${items.length} · ${f.name}`; sub.textContent = ''; fill.style.width = (i / items.length) * 100 + '%';
      const r = await P.gdDownload({ id: f.id, name: f.name, mime: f.mime }).catch((e) => ({ error: String(e && e.message || e) }));
      if (r && r.path) { paths.push(r.path); rels.push(rel || ''); got.push(f); }
      else if (r && r.error === 'relogin') { relogin = true; break; }
      else bad.push(`· ${f.name}: ${(r && r.error) || '받지 못했어요'}`);
    }
    try { lis && lis.remove && lis.remove(); } catch {}
    bg.remove();
    if (relogin) await C.confirmBox({ message: reloginMsg, detail: paths.length ? `받은 ${paths.length}개는 가져올게요.` : '' });
    if (bad.length) await C.confirmBox({ message: `${bad.length}개는 받지 못했어요`, detail: bad.slice(0, 12).join('\n') });
    if (!paths.length || !window.__iosImport) return;
    const hasRel = rels.some(Boolean);
    await window.__iosImport.files(destRel || '', paths, null, hasRel ? rels : null);
    const dn = done0(); for (const f of got) dn[f.id] = f.mtime;
    const keys = Object.keys(dn); if (keys.length > 20000) for (const k of keys.slice(0, keys.length - 20000)) delete dn[k];
    ls.set('gdDone', dn);
  }

  window.__iosGDrive = { open };
})();
