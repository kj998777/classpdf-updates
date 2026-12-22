// 아이패드 보관함: 표지 보기(폴더 안 폴더·표지 격자, 내부 이름 'gn') / 목록 보기(왼쪽 폴더 나무 · 오른쪽 노트 목록, 'nb') — 언제든 바꿈
// 저장은 하나: 앱 문서 폴더의 진짜 폴더·PDF 그대로. 보기만 다름 → 바꿔도 파일은 그대로.
// 따로 기억하는 것: .classpdf/library.json (즐겨찾기·태그·최근 연 때·휴지통)
(function () {
  'use strict';
  const C = window.__iosCore;
  if (!C || !C.P) return;
  const { P, el, ls } = C;
  const MODE_KEY = 'libMode'; // 'gn' 굿노트식 · 'nb' 노타빌리티식
  const HIDE = new Set(['내보내기']); // 앱이 만드는 임시 폴더
  const TRASH_DAYS = 30;

  // ---------- 보관함 기록 ----------
  const L = { meta: null, p: null };
  const metaPath = () => `${C.docs()}/.classpdf/library.json`;
  async function meta() {
    if (L.meta) return L.meta;
    // 처음 읽는 중에 여러 곳이 부르면 같은 것을 기다림 (서로 다른 객체가 생겨 바꾼 값이 사라지지 않게)
    L.p ||= (async () => {
      const j = await C.readJson(metaPath()).catch(() => null);
      L.meta = Object.assign({ v: 1, fav: {}, tags: {}, opened: {}, trash: [], icons: {}, docColors: {}, sortBy: {} }, j && j !== 'pending' ? j : {});
      return L.meta;
    })();
    return L.p;
  }
  let saveT = 0;
  function saveMeta() { clearTimeout(saveT); saveT = setTimeout(() => C.writeJson(metaPath(), L.meta).catch(() => {}), 200); }
  const relOf = (p) => C.rel(p);
  const DOC_KEYS = ['fav', 'tags', 'opened', 'docColors']; // 문서마다 따라다니는 기록 (옮기기·휴지통·되살리기)
  const DIR_KEYS = ['colors', 'icons', 'looks', 'pins', 'sortBy']; // 폴더마다 따라다니는 기록 (폴더 이름 바꾸기·옮기기) — looks: 꾸미기(모양·그라데이션·무늬·아이콘 크기)

  // ---------- 폴더 읽기 ----------
  async function scan() {
    const root = { rel: '', name: '문서', dirs: [], files: [], parent: null };
    const all = { '': root };
    const files = [];
    const walk = async (node, abs, depth) => {
      let items = [];
      try { items = (await P.list({ path: abs })).items || []; } catch { return; }
      for (const it of items) {
        if (it.name.startsWith('.')) continue;
        const p = abs + '/' + it.name;
        const rel = node.rel ? node.rel + '/' + it.name : it.name;
        if (it.dir) {
          if (!node.rel && HIDE.has(it.name)) continue;
          const d = { rel, name: it.name, dirs: [], files: [], parent: node, mtime: it.mtime };
          node.dirs.push(d); all[rel] = d;
          if (depth < 24) await walk(d, p, depth + 1); // 굿노트 폴더를 그대로 가져오면 깊어짐 (8단계에서 끊겨 문서가 안 보이던 것)
        } else if (/\.pdf$/i.test(it.name)) {
          const f = { rel, path: p, name: it.name.replace(/\.pdf$/i, ''), size: it.size, mtime: it.mtime, dir: node, cloud: !!it.cloud };
          node.files.push(f); files.push(f);
        }
      }
    };
    await walk(root, C.docs(), 0);
    const count = (d) => (d.n = d.files.length + d.dirs.reduce((a, x) => a + count(x), 0));
    count(root);
    return { root, all, files };
  }

  // ---------- 판서·녹음 파일도 같이 옮기기 ----------
  async function moveSide(oldRel, newRel) {
    const a = C.annPath(C.abs(oldRel)), b = C.annPath(C.abs(newRel));
    if ((await P.stat({ path: a })).exists) { await P.remove({ path: b }).catch(() => {}); await P.move({ from: a, to: b }).catch(() => {}); }
    // 동기화 기준(지난번 맞춘 판서)도 새 자리 이름으로 — 안 옮기면 다음 동기화가 기준 없이 합쳐 지운 획이 되살아남 (11/25 검토)
    try {
      const aj = await C.readJson(b);
      if (aj && aj !== 'pending' && aj.syncKey) {
        const sb = (r) => `${C.docs()}/.classpdf/sync-base/${aj.syncKey}-${C.H(r).slice(0, 12)}.json`;
        if ((await P.stat({ path: sb(oldRel) })).exists) { await P.remove({ path: sb(newRel) }).catch(() => {}); await P.move({ from: sb(oldRel), to: sb(newRel) }).catch(() => {}); }
      }
    } catch {}
    if (window.native && window.native.syncForget) window.native.syncForget(C.abs(oldRel));
    const ra = C.recDirOf(oldRel), rb = C.recDirOf(newRel);
    if ((await P.stat({ path: ra })).exists) { await P.remove({ path: rb }).catch(() => {}); await P.move({ from: ra, to: rb }).catch(() => {}); }
    const m = await meta();
    for (const k of DOC_KEYS) if (m[k] && oldRel in m[k]) { m[k][newRel] = m[k][oldRel]; delete m[k][oldRel]; }
    // 가져온 노트 기록도 새 자리로 (계속 따라오기가 옛 자리에 다시 만들거나 다른 문서를 덮지 않게)
    for (const r of Object.values(m.imports || {})) if (r.dest === oldRel) r.dest = newRel;
    if (ls.get('iosLast', null) === oldRel) ls.set('iosLast', newRel);
  }
  async function filesUnder(absDir) {
    const out = [];
    const walk = async (d) => {
      let items = [];
      try { items = (await P.list({ path: d })).items || []; } catch { return; }
      for (const it of items) { if (it.name.startsWith('.')) continue; const p = d + '/' + it.name; if (it.dir) await walk(p); else if (/\.pdf$/i.test(it.name)) out.push(p); }
    };
    await walk(absDir);
    return out;
  }
  const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim().slice(0, 120);
  async function freePath(dir, name, ext) {
    let p = `${dir}/${name}${ext}`;
    for (let i = 2; (await P.stat({ path: p })).exists; i++) p = `${dir}/${name} (${i})${ext}`;
    return p;
  }
  const isOpen = (absPath) => window.__app && window.__app.S && window.__app.S.path === absPath;
  async function flushIfOpen(abs) { if (isOpen(abs) && window.__app.flushAnn) await window.__app.flushAnn().catch(() => {}); }
  /** 파일·폴더 옮기기(이름 바꾸기 포함) */
  async function moveItem(fromAbs, toAbs, isDir) {
    const before = isDir ? await filesUnder(fromAbs) : [fromAbs];
    for (const f of before) await flushIfOpen(f);
    const reopen = before.find((f) => isOpen(f));
    // 연 문서를 옮기면 먼저 닫음 (11/25 검토): 열린 채 옮기면 저장이 옛 자리에 판서 파일을 다시 만들어, 나중에 그 이름으로 들어온 문서가 판서를 물려받았음
    if (reopen && window.__app && window.__app.closeDoc && !(await window.__app.closeDoc())) return;
    await P.move({ from: fromAbs, to: toAbs });
    for (const f of before) await moveSide(relOf(f), relOf(toAbs + f.slice(fromAbs.length)));
    if (isDir) {
      const m = await meta(), a = relOf(fromAbs), b = relOf(toAbs);
      for (const c of Object.values(m.importFolders || {})) if (c.dest && (c.dest === a || c.dest.startsWith(a + '/'))) c.dest = b + c.dest.slice(a.length);
      for (const mk of DIR_KEYS) if (m[mk]) for (const k of Object.keys(m[mk])) if (k === a || k.startsWith(a + '/')) { const v = m[mk][k]; delete m[mk][k]; m[mk][b + k.slice(a.length)] = v; }
    }
    saveMeta();
    // 이름 바꾸기·옮기기로 닫았던 문서를 새 자리로 다시 엶 — 보관함은 그대로 두고(문서가 열려도 닫지 않게) (11/25 검토)
    if (reopen) { V.quietReopen = true; try { await C.openPath(toAbs + reopen.slice(fromAbs.length)); } catch {} finally { setTimeout(() => { V.quietReopen = false; }, 10000); } }
  }

  // ---------- 휴지통 ----------
  const trashDir = () => `${C.docs()}/.classpdf/trash`;
  async function toTrash(abs, isDir) {
    const m = await meta();
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const box = `${trashDir()}/${id}`;
    const dst = `${box}/${abs.split('/').pop()}`;
    const files = isDir ? await filesUnder(abs) : [abs];
    for (const f of files) await flushIfOpen(f);
    if (window.native && window.native.syncForget) for (const f of files) window.native.syncForget(f);
    if (files.some((f) => isOpen(f))) {
      // 연 문서를 휴지통으로: 먼저 닫음 — 열린 채 두면 저장이 옛 자리에 판서를 다시 써서 같은 이름 새 문서가 물려받음 (11/25 검토)
      if (window.__app && window.__app.closeDoc) { if (!(await window.__app.closeDoc())) return; }
      else V.openGone = true;
    }
    await P.move({ from: abs, to: dst });
    // 판서·녹음·즐겨찾기 같은 딸린 것도 휴지통 안으로 (원래 자리에 남기면 같은 이름 새 문서가 물려받음)
    const side = [];
    for (let i = 0; i < files.length; i++) {
      const r = relOf(files[i]), inner = files[i].slice(abs.length);
      const it = { inner, meta: {} };
      const a = C.annPath(files[i]);
      if ((await P.stat({ path: a })).exists) { await P.move({ from: a, to: `${box}/.side/${i}.json` }).catch(() => {}); it.ann = 1; }
      const rd = C.recDirOf(r);
      if ((await P.stat({ path: rd })).exists) { await P.move({ from: rd, to: `${box}/.side/${i}.rec` }).catch(() => {}); it.rec = 1; }
      for (const k of DOC_KEYS) if (m[k] && r in m[k]) { it.meta[k] = m[k][r]; delete m[k][r]; }
      for (const x of Object.values(m.imports || {})) if (x.dest === r) { x.dest = null; x.deleted = 1; }
      side.push(it);
    }
    m.trash.push({ id, orig: relOf(abs), dir: !!isDir, at: Date.now(), side });
    saveMeta();
  }
  async function restore(t) {
    const m = await meta();
    const box = `${trashDir()}/${t.id}`;
    const src = `${box}/${t.orig.split('/').pop()}`;
    let dst = C.abs(t.orig);
    if ((await P.stat({ path: dst })).exists) { const ext = t.dir ? '' : '.pdf'; const nm = t.orig.split('/').pop().replace(/\.pdf$/i, ''); dst = await freePath(dst.slice(0, dst.lastIndexOf('/')), nm, ext); }
    await P.move({ from: src, to: dst });
    if (t.side) {
      for (let i = 0; i < t.side.length; i++) {
        const it = t.side[i], f = dst + it.inner, r = relOf(f);
        if (it.ann) { await P.remove({ path: C.annPath(f) }).catch(() => {}); await P.move({ from: `${box}/.side/${i}.json`, to: C.annPath(f) }).catch(() => {}); }
        if (it.rec) { await P.remove({ path: C.recDirOf(r) }).catch(() => {}); await P.move({ from: `${box}/.side/${i}.rec`, to: C.recDirOf(r) }).catch(() => {}); }
        for (const [k, v] of Object.entries(it.meta || {})) (m[k] ||= {})[r] = v;
      }
    } else if (C.abs(t.orig) !== dst) for (const f of t.dir ? await filesUnder(dst) : [dst]) await moveSide(t.orig + f.slice(dst.length), relOf(f)); // 예전 휴지통 기록
    m.trash = m.trash.filter((x) => x.id !== t.id);
    await P.remove({ path: box }).catch(() => {});
    saveMeta();
  }
  async function purge(t) {
    const m = await meta();
    if (!t.side) {
      // 예전 휴지통 기록: 판서가 원래 자리 이름으로 남아 있음 — 그 자리에 다른 문서가 없을 때만 지움
      const src = `${trashDir()}/${t.id}/${t.orig.split('/').pop()}`;
      const list = t.dir ? (await filesUnder(src)).map((f) => t.orig + f.slice(src.length)) : [t.orig];
      for (const r of list) { if ((await P.stat({ path: C.abs(r) })).exists) continue; await P.remove({ path: C.annPath(C.abs(r)) }).catch(() => {}); await P.remove({ path: C.recDirOf(r) }).catch(() => {}); for (const k of DOC_KEYS) if (m[k]) delete m[k][r]; }
    }
    await P.remove({ path: `${trashDir()}/${t.id}` }).catch(() => {});
    m.trash = m.trash.filter((x) => x.id !== t.id);
    saveMeta();
  }
  async function autoPurge() {
    const m = await meta();
    const old = m.trash.filter((t) => Date.now() - t.at > TRASH_DAYS * 864e5);
    for (const t of old) await purge(t);
  }

  // ---------- 저장 공간: 휴지통 · 가져올 때 되풀이로 생긴 중복 폴더 ----------
  // 예전 가져오기가 이 앱이 만든 백업('수업 PDF 백업')까지 가져와, 백업 안에 백업이 겹겹이 쌓였던 자리
  const IMP_RE = /\(가져옴\)( \(\d+\))?$/;
  function loopRoots() {
    const rels = Object.keys((V.tree && V.tree.all) || {}).filter(Boolean);
    const isLoop = (r) => { const s = r.split('/'), last = s[s.length - 1]; return last === '수업 PDF 백업' || (IMP_RE.test(last) && s.slice(0, -1).some((x) => IMP_RE.test(x))); };
    const hit = rels.filter(isLoop).sort((a, b) => a.length - b.length), out = [];
    for (const r of hit) if (!out.some((o) => r.startsWith(o + '/'))) out.push(r);
    return out;
  }
  const Pl = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ClassPDF;
  const sizeOf = async (abs) => { const p = Pl(); if (!p || !p.dirSize) return 0; const r = await p.dirSize({ path: abs }).catch(() => null); return r ? r.mb : 0; };
  const gb = (mb) => mb >= 1024 ? (mb / 1024).toFixed(1) + 'GB' : Math.round(mb) + 'MB';
  const ST = { at: 0, loops: [], loopMb: 0, trashMb: 0 };
  async function storageScan() {
    const loops = loopRoots();
    let loopMb = 0; for (const r of loops) loopMb += await sizeOf(C.abs(r));
    const trashMb = (L.meta && L.meta.trash && L.meta.trash.length) ? await sizeOf(trashDir()) : 0;
    Object.assign(ST, { at: Date.now(), loops, loopMb, trashMb });
    return ST;
  }
  function busyToast(text) { const t = el('div', 'ios-toast toast'); t.textContent = text; document.body.appendChild(t); return t; }
  async function emptyTrash() {
    const m = await meta();
    const n = m.trash.length; if (!n) return;
    const mb = await sizeOf(trashDir());
    if ((await C.confirmBox({ message: `휴지통의 ${n}개를 완전히 삭제할까요?`, detail: `${gb(mb)} · 필기·녹음도 함께 삭제되고 되살릴 수 없어요.`, buttons: ['휴지통 비우기', '취소'] })) !== 0) return;
    const t = busyToast('휴지통 비우는 중…');
    for (const x of [...m.trash]) await purge(x).catch(() => {});
    await P.remove({ path: trashDir() }).catch(() => {}); // 기록에 없이 남은 것까지
    t.remove();
    ST.at = 0; refresh();
  }
  async function cleanLoops() {
    const s = await storageScan();
    if (!s.loops.length) return;
    const names = s.loops.slice(0, 5).map((r) => '· ' + r.split('/').slice(-3).join('/')).join('\n') + (s.loops.length > 5 ? `\n… 외 ${s.loops.length - 5}곳` : '');
    if ((await C.confirmBox({ message: `중복 폴더 ${s.loops.length}곳(${gb(s.loopMb)})을 휴지통으로 옮길까요?`, detail: `이 앱이 만든 백업('수업 PDF 백업')이 다시 가져와지면서 겹겹이 생긴 복사본이에요. 원래 문서는 그대로 있어요.\n${names}\n\n휴지통을 비워야 공간이 비워져요.`, buttons: ['휴지통으로', '취소'] })) !== 0) return;
    const t = busyToast('옮기는 중…');
    for (const r of s.loops) await toTrash(C.abs(r), true).catch(() => {});
    t.remove();
    ST.at = 0; await refresh();
    if ((await C.confirmBox({ message: '휴지통으로 옮겼어요', detail: '지금 휴지통을 비울까요?', buttons: ['휴지통 비우기…', '나중에'] })) === 0) emptyTrash();
  }
  async function storageInfo() {
    const t = busyToast('저장 공간 재는 중…');
    const p = Pl(); const all = p && p.du ? await p.du().catch(() => null) : null;
    const s = await storageScan();
    t.remove();
    const cats = all && all.cats ? all.cats.map((c) => `· ${c.p} ${gb(c.mb)}`).join('\n') : '';
    const btns = [], acts = [];
    if (s.loops.length) { btns.push('중복 폴더 정리…'); acts.push(cleanLoops); }
    if ((L.meta.trash || []).length) { btns.push('휴지통 비우기…'); acts.push(emptyTrash); }
    btns.push('닫기');
    const k = await C.confirmBox({ message: `저장 공간${all ? ' ' + gb(all.totalMb) : ''}`, detail: `${cats}\n\n같은 파일을 복사한 것은 실제로 한 번만 차지해서, 아이패드 설정에 나오는 크기는 이보다 작을 수 있어요.`, buttons: btns });
    if (acts[k]) acts[k]();
  }
  function storageBanner(b) {
    const key = loopRoots().join('|') + '#' + ((L.meta && L.meta.trash) || []).length;
    if (!ST.at || ST.key !== key || Date.now() - ST.at > 600000) { ST.key = key; if (!ST.busy) { ST.busy = 1; storageScan().finally(() => { ST.busy = 0; if (ST.loops.length || ST.trashMb > 1024) paintBody(); }); } return; }
    if (!ST.loops.length && ST.trashMb <= 1024) return;
    const bar = el('div', 'lib-warn row');
    const parts = [ST.loops.length ? `중복 폴더 ${ST.loops.length}곳 ${gb(ST.loopMb)}` : '', ST.trashMb > 1024 ? `휴지통 ${gb(ST.trashMb)}` : ''].filter(Boolean).join(' · ');
    bar.append(el('span', '', `저장 공간을 많이 쓰고 있어요 · ${parts}`));
    const go = el('button', 'btn filled', '정리…');
    go.onclick = () => (ST.loops.length ? cleanLoops() : emptyTrash());
    bar.appendChild(go);
    b.appendChild(bar);
  }

  // 진단 기록 파일(아이클라우드 '진단' 폴더)로 — window.__say 는 Xcode 콘솔에만 감 (12/09)
  const diag = (t) => { try { if (window.__diagLog) window.__diagLog(t); else if (window.__say) window.__say(t); } catch {} };
  // ---------- 표지 (첫 쪽 작은 그림) ----------
  const thumbs = ls.get('libThumbs', {});
  let thumbSave = 0;
  const thumbQ = [];
  let thumbBusy = 0;
  // 표지: 화면에 보이는 카드부터 (큰 보관함에서 뒤쪽 것까지 한꺼번에 줄 서서 앞 표지가 늦게 나오던 것),
  // 저장해 둔 표지 그림이 지워졌으면(아이패드가 캐시 정리·앱 다시 설치) 다시 그림 (예전엔 빈 칸으로 남았음), 실패하면 한 번 더
  const thumbWant = new Map(); // img → f
  const thumbFail = {};
  let thumbIO = null;
  // (12/08 '파일이 444개라 스크롤이 끊김') 저장된 표지 그림을 카드마다 바로 다 달면 444장(장당 풀면 약 380KB, 합쳐 170MB 남짓)이 한꺼번에 풀려
  // 아이패드가 메모리를 비웠다 다시 푸느라 스크롤이 멈칫 → 화면 가까이(위아래 약 1.5화면) 온 카드만 그림을 달고, 멀어지면 떼서 메모리를 돌려줌
  // (12/09 '모든 노트' 끊김) 그림 파일은 아이패드 앱이 화면 쪽(메인 스레드)에서 읽음 → 444개 목록을 빨리 넘기면 한 장면에 수십 장이 몰려 멈칫.
  // 줄 세워 한 장면에 2장씩만 — 빨리 넘길 땐 그림이 조금 늦게 따라오고 화면은 안 끊김. 화면 안 것부터
  const loadQ = new Set();
  let loadRaf = 0;
  function kickLoad() { if (!loadRaf && loadQ.size) loadRaf = requestAnimationFrame(loadTick); }
  function loadTick() {
    loadRaf = 0;
    // (12/10 '목록보기 끊김 아직') 손가락으로 넘기는 동안(관성 포함)에는 그림을 하나도 달지 않음 — 그림 파일 읽기·풀기가 화면 쪽(메인 스레드)을 잡아
    // 446개 목록을 넘길 때 가끔 0.2초씩 멈칫했음(진단 '스크롤 멈칫 238ms · 목록 보기 · 달린 그림 34→58'). 멈추면(0.35초) 화면 안 것부터 2장씩 이어서 담
    if (Date.now() < quietUntil) return; // scrolling() 의 멈춤 타이머가 다시 부름
    const H = innerHeight;
    let picked = [];
    for (const im of loadQ) { // 화면 안 것 먼저 (getBoundingClientRect 는 줄 세운 것만)
      if (!im.isConnected || !im.__want) { loadQ.delete(im); continue; }
      const r = im.getBoundingClientRect();
      if (r.bottom > 0 && r.top < H) { picked.push(im); if (picked.length >= 2) break; }
    }
    if (picked.length < 2) for (const im of loadQ) { if (picked.length >= 2) break; if (!picked.includes(im)) picked.push(im); }
    for (const im of picked) {
      loadQ.delete(im);
      const u = im.dataset.src;
      if (u && im.getAttribute('src') !== u) im.src = u;
    }
    kickLoad();
  }
  const lazyIOs = new WeakMap(); // 스크롤 칸 → 관찰자 (칸 안 카드는 칸 밖이면 잘려서, 화면 기준으로는 미리 달기가 안 됨)
  const scrollOf = (e) => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { const o = getComputedStyle(x).overflowY; if (o === 'auto' || o === 'scroll') return x; } return null; };
  function lazyFor(root) {
    let io = lazyIOs.get(root || document);
    if (io) return io;
    io = new IntersectionObserver((es) => {
      for (const e of es) {
        const im = e.target;
        if (!im.isConnected) { io.unobserve(im); im.__want = false; continue; }
        if (e.isIntersecting) { im.__want = true; loadQ.add(im); }
        else { im.__want = false; loadQ.delete(im); if (im.getAttribute('src')) im.removeAttribute('src'); }
      }
      kickLoad();
    }, { root: root || null, rootMargin: '1400px 0px' });
    lazyIOs.set(root || document, io);
    return io;
  }
  // 안전망 (12/08 '썸네일 로딩이 안 되는 것들'): 아이패드에서 관찰자가 놓친 그림이 있으면 — 스크롤이 멈춘 뒤·다시 그린 뒤 화면 근처인데 비어 있는 표지를 직접 담
  let sweepT = 0, sweepLogged = 0;
  function sweepThumbs() {
    clearTimeout(sweepT);
    sweepT = setTimeout(() => {
      if (!V.root || !V.root.isConnected) return;
      const H = innerHeight, W = innerWidth; let n = 0;
      for (const im of V.root.querySelectorAll('img[data-src]')) {
        if (im.getAttribute('src')) continue;
        const r = im.getBoundingClientRect();
        if (!r.width || r.bottom < -600 || r.top > H + 600 || r.right < 0 || r.left > W) continue;
        im.__want = true; loadQ.add(im); n++; // 줄에 세움 (한 번에 몰지 않게)
      }
      kickLoad();
      if (n && Date.now() - sweepLogged > 5000) { sweepLogged = Date.now(); diag(`[표지] 안 붙은 그림 ${n}개를 다시 붙임 (관찰자가 놓침)`); }
    }, 350);
  }
  function lazySrc(img, url) {
    img.decoding = 'async';
    img.dataset.src = url;
    if (typeof IntersectionObserver === 'undefined') { img.removeAttribute('src'); img.src = url; return; }
    const go = () => {
      if (img.dataset.src !== url) return;
      if (!img.isConnected) { img.src = url; return; }
      const io = lazyFor(scrollOf(img));
      if (img.__lio === io) {
        // 이미 보고 있는 그림에 다시 옴 = 표지를 새로 그렸음 → 지금 달려 있으면 다시 읽음.
        // (12/09 썸네일 깨짐) 기기가 오래된 표지 파일을 치운 뒤 같은 이름으로 다시 그려도, 주소가 같다고 건너뛰어 깨진 그림이 남았음
        if (img.getAttribute('src')) { img.removeAttribute('src'); img.src = url; } else sweepThumbs();
        return;
      }
      img.__lio = io; io.observe(img);
    };
    if (img.isConnected) go(); else setTimeout(go, 0); // 카드가 화면에 붙은 뒤에
  }
  function thumb(f, img) {
    const k = f.rel, t = thumbs[k];
    img.onload = () => { img.parentElement && img.parentElement.classList.add('has-img'); };
    if (t && t.m === f.mtime) {
      img.onerror = () => { if (!img.getAttribute('src')) return; delete thumbs[k]; img.onerror = null; want(f, img); };
      lazySrc(img, C.toUrl(t.p));
      return;
    }
    if (f.cloud) { img.parentElement && img.parentElement.classList.add('cloud-img'); return; }
    want(f, img);
  }
  function want(f, img) {
    thumbWant.set(img, f);
    if (!thumbIO && typeof IntersectionObserver !== 'undefined') {
      thumbIO = new IntersectionObserver((es) => { for (const e of es) { e.target.__vis = e.isIntersecting; } pump(); }, { rootMargin: '400px' });
    }
    if (thumbIO) thumbIO.observe(img); else img.__vis = true;
    setTimeout(pump, 0); // 카드가 화면에 붙은 뒤에
  }
  let thumbDir = null;
  // (12/09 목록 보기 끊김) 스크롤하는 동안엔 표지를 새로 그리지 않음 — 큰 스캔 PDF 표지는 한 장에 0.6초까지 걸려, 스크롤 중에 수십 장을 그리면 화면이 멈칫. 멈추고 0.35초 뒤에
  let quietUntil = 0, quietT = 0;
  const scrolling = () => { quietUntil = Date.now() + 350; clearTimeout(quietT); quietT = setTimeout(() => { pump(); kickLoad(); }, 380); };
  async function pump() {
    if (Date.now() < quietUntil) return; // 스크롤이 멈추면 scrolling() 이 다시 부름
    while (thumbBusy < 4) { // 기기 쪽 표지 줄이 둘 — 저장본은 바로 오니 넉넉히
      // 붙어 있고 보이는 것 먼저, 그다음 붙어 있는 것
      let pick = null;
      for (const [img, f] of thumbWant) {
        if (!img.isConnected) { thumbWant.delete(img); if (thumbIO) thumbIO.unobserve(img); continue; }
        if (img.__vis) { pick = [img, f]; break; }
        if (!pick) pick = [img, f];
      }
      if (!pick) return;
      const [img, f] = pick;
      thumbWant.delete(img); if (thumbIO) thumbIO.unobserve(img);
      thumbBusy++;
      renderThumb(f, img).finally(() => { thumbBusy--; pump(); });
    }
  }
  // 보관함 한 화면의 표지가 다 뜨는 데 걸린 시간 (기기 기록 · 11/21 '썸네일이 너무 느리다')
  const TS = { n: 0, hit: 0, t0: 0, ms: 0, max: 0, timer: 0 };
  function thumbStat(cached, ms) {
    if (!TS.n) TS.t0 = performance.now() - ms;
    TS.n++; if (cached) TS.hit++; TS.ms += ms; TS.max = Math.max(TS.max, ms);
    clearTimeout(TS.timer);
    TS.timer = setTimeout(() => {
      diag(`[표지] ${TS.n}개 그림(저장본 ${TS.hit}) · 다 뜨는 데 ${Math.round(performance.now() - TS.t0 - 700)}ms · 하나 평균 ${Math.round(TS.ms / TS.n)}ms 최대 ${Math.round(TS.max)}ms`);
      TS.n = TS.hit = TS.ms = TS.max = 0;
    }, 700);
  }
  async function renderThumb(f, img) {
    const t = thumbs[f.rel];
    if (t && t.m === f.mtime) { lazySrc(img, C.toUrl(t.p)); return; } // 다른 카드가 그사이 그림
    try {
      const t0 = performance.now();
      const r = await P.renderPage({ path: f.path, page: 0, w: 260, q: 0.72, id: 'th' + f.rel, low: true });
      if (r && r.path) {
        // 기기 쪽이 표지를 저장 폴더(캐시/thumbs)에 바로 씀 → 그 파일을 그대로 (예전엔 한 번 더 복사해서 표지마다 왕복이 하나 더)
        let dst = r.path;
        if (!/\/(thumbs|covers)\//.test(r.path)) { // 표지는 기기 쪽 covers 폴더 (12/09)
          if (!thumbDir) thumbDir = P.mkdir({ path: `${C.cache()}/thumbs` }).catch(() => {});
          await thumbDir;
          dst = `${C.cache()}/thumbs/${C.H(f.rel + f.mtime).slice(0, 16)}.jpg`;
          await P.copy({ from: r.path, to: dst });
        }
        thumbStat(r.cached, performance.now() - t0);
        thumbs[f.rel] = { m: f.mtime, p: dst };
        // 새로 그린 표지가 아직 덜 써졌을 때 읽혀 깨지면 0.8초 뒤 한 번 더 읽음
        img.onerror = () => { img.onerror = null; setTimeout(() => { if (img.isConnected && img.dataset.src) { img.removeAttribute('src'); img.src = img.dataset.src; } }, 800); };
        lazySrc(img, C.toUrl(dst));
        clearTimeout(thumbSave); thumbSave = setTimeout(() => ls.set('libThumbs', thumbs), 800);
        return;
      }
      throw new Error((r && r.error) || 'render');
    } catch (e) {
      const n = (thumbFail[f.rel] = (thumbFail[f.rel] || 0) + 1);
      if (n <= 2 && img.isConnected) setTimeout(() => want(f, img), 1500 * n); // 바쁘거나 아직 받는 중이면 조금 뒤 다시
      else if (img.parentElement) img.parentElement.classList.add('no-img');
    }
  }

  // ---------- 작은 창 ----------
  function prompt(title, value = '', ok = '확인') {
    return new Promise((resolve) => {
      const bg = el('div', 'ios-modal');
      const box = el('div', 'ios-box dlg w420');
      const h = el('div', 'dlg-h'); h.appendChild(el('b', '', title));
      const bd = el('div', 'dlg-b');
      const inp = el('input', 'lib-inp field'); inp.value = value; bd.appendChild(inp);
      const row = el('div', 'ios-btns dlg-f');
      const no = el('button', 'btn lg', '취소'), yes = el('button', 'btn lg filled pri', ok);
      row.append(no, yes); box.append(h, bd, row); bg.appendChild(box); document.body.appendChild(bg);
      const done = (v) => { bg.remove(); resolve(v); };
      no.onclick = () => done(null);
      yes.onclick = () => done(inp.value.trim() || null);
      inp.onkeydown = (e) => { if (e.key === 'Enter') done(inp.value.trim() || null); if (e.key === 'Escape') done(null); };
      // 아이패드: 누른 그 순간(같은 이벤트 안)에 바로 focus 해야 키보드가 뜸 — 키보드 없이 포커스된 칸을 다시 누를 때 풀었다 잡는 건
      // ios-native.js '입력 칸 키보드' 지킴이가 모든 칸에 함께 해 줌 (여기서 또 하면 이중)
      inp.setAttribute('enterkeyhint', 'done'); inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'off');
      try { inp.focus({ preventScroll: true }); inp.select(); } catch {}
    });
  }
  function menu(anchor, items) {
    const bg = el('div', 'lib-menu-bg');
    const m = el('div', 'lib-menu pop');
    for (const it of items) {
      if (!it) { m.appendChild(el('hr')); continue; }
      const b = el('button', it.danger ? 'row lg danger' : 'row lg', it.label);
      if ('check' in it) b.insertAdjacentHTML('afterbegin', `<svg aria-hidden="true" class="lib-chk${it.check ? ' on' : ''}"><use href="#i-check"/></svg>`); // 고른 것 표시 (자리는 늘 같게 — 안 고른 줄은 투명)
      b.onclick = () => { bg.remove(); it.run(); };
      m.appendChild(b);
    }
    bg.appendChild(m); document.body.appendChild(bg);
    const r = anchor.getBoundingClientRect();
    const W = 220, H = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(innerWidth - W - 8, r.right - W)) + 'px';
    m.style.top = (r.bottom + H + 8 < innerHeight ? r.bottom + 4 : Math.max(8, r.top - H - 4)) + 'px';
    // 바깥 터치·Esc(키보드)로 닫힘 (11/17: Esc 로 안 닫혀 문서를 연 뒤에도 메뉴가 떠 있던 것)
    const off = () => { bg.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape' && bg.isConnected) { e.stopPropagation(); off(); } };
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('pointerdown', (e) => { if (e.target === bg) off(); });
  }
  /** 폴더 고르기 (12/02 굿노트처럼): 폴더 그림을 눌러 안으로 들어가며 고르고 [여기에 넣기]. 위 줄에서 한 단계씩 되돌아감 · 이름순/날짜순 · 지금 폴더 안에 새 폴더
   *  exclude: 고를 수 없는 폴더(옮기는 폴더 자신과 그 아래), start: 처음 보여 줄 폴더(rel) */
  function pickFolder(tree, title, exclude, start) {
    return new Promise((resolve) => {
      const ex = Array.isArray(exclude) ? exclude : exclude ? [exclude] : [];
      const bad = (d) => ex.some((e) => d.rel === e || d.rel.startsWith(e + '/'));
      let cur = (start && tree.all[start] && !bad(tree.all[start]) && tree.all[start]) || tree.root;
      let sort = ls.get('pickSort', 'name');
      const bg = el('div', 'ios-modal');
      const box = el('div', 'ios-box lib-pick dlg'); box.dataset.act = 'lib-pick';
      const h = el('div', 'dlg-h lib-pick-h');
      const back = el('button', 'btn icon sm lib-pick-back'); back.type = 'button'; back.innerHTML = '<svg aria-hidden="true"><use href="#i-prev"/></svg>'; back.title = '위 폴더로';
      const ttl = el('b', '', title);
      const sb = el('button', 'lib-sort btn sm'); sb.type = 'button';
      h.append(back, ttl, sb);
      const crumbs = el('div', 'lib-pick-crumbs');
      const grid = el('div', 'lib-pick-grid dlg-b');
      const row = el('div', 'ios-btns dlg-f');
      const nf = el('button', 'btn lg', '새 폴더'), no = el('button', 'btn lg', '취소'), ok = el('button', 'btn lg filled pri', ''); nf.type = no.type = ok.type = 'button'; ok.dataset.act = 'lib-pick-ok';
      const done = (v) => { bg.remove(); resolve(v); };
      const paint = () => {
        back.disabled = !cur.parent;
        sb.innerHTML = '<svg aria-hidden="true"><use href="#i-sort"/></svg>'; sb.append(sort === 'name' ? '이름순' : '날짜순');
        crumbs.textContent = '';
        const chain = []; for (let d = cur; d; d = d.parent) chain.unshift(d);
        chain.forEach((d, k) => {
          if (k) crumbs.appendChild(el('i', '', '›'));
          const c = noTr(el('button', 'lib-pick-crumb' + (d === cur ? ' on' : ''), d.name)); c.type = 'button';
          c.onclick = () => { cur = d; paint(); };
          crumbs.appendChild(c);
        });
        grid.textContent = '';
        const dirs = [...cur.dirs].filter((d) => !bad(d)).sort(sort === 'name' ? byName : (a, b) => (b.mtime || 0) - (a.mtime || 0) || byName(a, b));
        if (!dirs.length) grid.appendChild(el('p', 'lib-pick-empty', '이 안에는 폴더가 없어요.\n여기에 넣거나 [새 폴더]를 만들 수 있어요.'));
        for (const d of dirs) {
          const c = el('button', 'lib-card lib-folder lib-pick-card'); c.type = 'button'; c.dataset.rel = d.rel;
          c.append(folderCover(d), noTr(el('b', '', d.name)), el('small', '', d.dirs.length ? `폴더 ${d.dirs.length}개 · 문서 ${d.n || 0}개` : d.n ? `문서 ${d.n}개` : '비어 있음'));
          c.onclick = () => { cur = d; paint(); grid.scrollTop = 0; };
          grid.appendChild(c);
        }
        ok.textContent = '';
        ok.append(cur.parent ? `'${cur.name}'에 넣기` : '맨 위(문서)에 넣기');
        if (cur.parent) ok.dataset.noi18n = ''; else delete ok.dataset.noi18n;
      };
      back.onclick = () => { if (cur.parent) { cur = cur.parent; paint(); } };
      sb.onclick = () => { sort = sort === 'name' ? 'date' : 'name'; ls.set('pickSort', sort); paint(); };
      nf.onclick = async () => {
        const n = safeName(await prompt(cur.parent ? `'${cur.name}' 안에 만들 새 폴더 이름` : '새 폴더 이름'));
        if (!n) return;
        const rel = cur.rel ? cur.rel + '/' + n : n;
        if (!tree.all[rel]) {
          try { await P.mkdir({ path: C.abs(rel) }); } catch (e) { C.confirmBox && C.confirmBox({ message: '폴더를 만들지 못했어요', detail: String(e && e.message || e), buttons: ['확인'] }); return; }
          const d = { rel, name: n, dirs: [], files: [], parent: cur, mtime: Date.now(), n: 0 };
          cur.dirs.push(d); tree.all[rel] = d;
        }
        cur = tree.all[rel]; paint(); // 만든 폴더 안으로 — 바로 [넣기]
      };
      no.onclick = () => done(null);
      ok.onclick = () => done(cur);
      row.append(nf, no, ok);
      box.append(h, crumbs, grid, row); bg.appendChild(box); document.body.appendChild(bg);
      paint();
    });
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
  const noTr = (e) => { e.dataset.noi18n = ''; return e; }; // 파일·폴더 이름은 영어판에서도 그대로
  const fmtDate = (t) => { const d = new Date(t); const now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString((window.__loc || 'ko-KR'), { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString((window.__loc || 'ko-KR'), d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : undefined); };

  // ---------- 보관함 화면 ----------
  const V = { root: null, tree: null, mode: ls.get(MODE_KEY, 'gn'), tab: 'docs', cwd: '', nbSel: '*all', sort: ls.get('libSort', 'date'), q: '', select: null, tag: null };
  // 보관함 = 홈: 문서에서 '보관함'을 누르면 나오고, 파일을 고르면 들어감. 문서가 하나도 없으면 홈에 머묾
  async function open() {
    await C.ready;
    if (!V.root) { V.root = el('div', 'lib'); document.body.appendChild(V.root); }
    const was = !V.root.hidden && V.root.isConnected && V.tree;
    V.root.hidden = false;
    document.documentElement.classList.add('lib-home');
    if (!was) { V.root.classList.remove('lib-in'); void V.root.offsetWidth; V.root.classList.add('lib-in'); }
    await autoPurge().catch(() => {});
    await seedSamples().catch((e) => console.warn('[samples]', e));
    if (!was && hasDoc() && !V.q) { // 문서에서 나오면 그 문서가 있는 폴더를 보여 줌 (굿노트처럼)
      V.tree = await scan();
      const f = V.tree.files.find((x) => x.path === window.__app.S.path);
      if (f) { V.tab = 'docs'; V.cwd = f.dir.rel || ''; if (V.mode === 'nb') V.nbSel = f.dir.rel ? f.dir.rel.split('/')[0] : '*root'; }
    }
    await refresh();
    inkuHello().catch(() => {});
  }
  // 처음 깐 사람에게 예시 문서 (11/16): 문서가 하나도 없을 때 한 번만 '시작하기' 폴더에 안내·세포 그림·학습지를 넣음
  // 안내를 마지막에 써서 날짜순 맨 앞에 오게. 언어는 화면 언어대로. 지운 뒤엔 다시 넣지 않음(samplesSeeded). 이미 문서가 있는 사람(업데이트)은 건너뜀
  const SAMPLES = {
    ko: { dir: '시작하기', files: [['limits.pdf', '극한 학습지.pdf'], ['cell.pdf', '세포의 구조.pdf'], ['guide.pdf', '잉크오버 시작하기.pdf']] },
    en: { dir: 'Getting Started', files: [['limits.pdf', 'Limits Worksheet.pdf'], ['cell.pdf', 'Cell Structure.pdf'], ['guide.pdf', 'Getting Started.pdf']] },
  };
  // 11/25 새 안내(8쪽, 그림·낱말 풀이): 예전 안내(1쪽)를 받은 사람은 그 파일을 한 번만 새것으로 바꿔 줌.
  // 손대지 않은 예전 파일만(크기가 예전 그대로 · 필기 파일 없음) — 필기했거나 이름·자리를 바꾼 건 그대로 둠
  const OLD_GUIDE = { ko: [240462, 1324771], en: [89516, 919181] }; // 11/16 판 · 11/25 판 (12/14: 가림막 도구가 빠지고 막대가 바뀌어 새로 만듦)
  async function refreshGuide() {
    if (ls.get('guideV', 0) >= 3) return;
    ls.set('guideV', 3);
    for (const lang of ['ko', 'en']) {
      const S = SAMPLES[lang];
      const name = S.files.find((f) => f[0] === 'guide.pdf')[1];
      const path = `${C.docs()}/${S.dir}/${name}`;
      const st = await P.stat({ path }).catch(() => null);
      if (!st || !st.exists || !OLD_GUIDE[lang].includes(st.size)) continue;
      // 열어 보기만 했으면(보던 쪽만 저장) 필기 파일이 있어도 바꿈 — 쓴 것·가린 것이 하나라도 있으면 그대로 둠
      if ((await P.stat({ path: C.annPath(path) }).catch(() => ({}))).exists) {
        const a = await C.readJson(C.annPath(path)).catch(() => 'err');
        if (a === 'err' || a === 'pending' || (a && Array.isArray(a.pages) && a.pages.some((pg) => pg && ((pg.strokes || []).length || (pg.covers || []).length || (pg.regions || []).length || Object.keys(pg.memos || {}).length)))) continue;
        await P.remove({ path: C.annPath(path) }).catch(() => {});
      }
      const r = await fetch(`samples/${lang}/guide.pdf`).catch(() => null);
      if (!r || !r.ok) continue;
      await window.native.writeFile(path, new Uint8Array(await r.arrayBuffer()), { quiet: true }).catch(() => {});
    }
  }
  async function seedSamples() {
    await refreshGuide().catch(() => {});
    if (ls.get('samplesSeeded', false)) return;
    const tree = await scan();
    ls.set('samplesSeeded', true);
    if (tree.files.length) return;
    const S = SAMPLES[window.__i18n && window.__i18n.isEn ? 'en' : 'ko'];
    const lang = S === SAMPLES.en ? 'en' : 'ko';
    await P.mkdir({ path: `${C.docs()}/${S.dir}` }).catch(() => {});
    for (const [file, name] of S.files) { // 앱 안 파일 이름은 영어(빌드 도구가 한글 파일 이름을 못 읽는 곳이 있음), 보관함 이름은 그 나라 말
      const r = await fetch(`samples/${lang}/${file}`);
      if (!r.ok) continue;
      await window.native.writeFile(`${C.docs()}/${S.dir}/${name}`, new Uint8Array(await r.arrayBuffer()), { quiet: true });
    }
    V.cwd = S.dir; V.tab = 'docs';
  }
  const hasDoc = () => !!(window.__app && window.__app.S && window.__app.S.pdf) && !document.body.classList.contains('no-doc');
  function close(force) {
    if (!V.root) return;
    if (force !== true && (!hasDoc() || V.openGone)) return; // 들어갈 문서가 없으면 홈 그대로 (문서를 고를 때는 force)
    V.root.hidden = true; V.select = null;
    document.querySelectorAll('.lib-menu-bg').forEach((x) => x.remove()); // 보관함이 닫히면(문서 열기 등) 떠 있던 메뉴도
    document.documentElement.classList.remove('lib-home');
  }
  // 마지막 문서를 닫으면(빈 화면) 홈으로 — 처음 켤 때도 문서가 안 열리면 홈
  const homeIfEmpty = () => { if (document.body.classList.contains('no-doc') && !document.body.classList.contains('opening') && (!V.root || V.root.hidden)) open(); };
  // 다른 길로 문서가 열리면(다른 앱에서 보냄·새 노트·탭 등) 홈은 물러남
  let hadNoDoc = document.body.classList.contains('no-doc');
  new MutationObserver(() => {
    const nd = document.body.classList.contains('no-doc');
    if (hadNoDoc && !nd && V.quietReopen) V.quietReopen = false; // 옮긴 문서를 다시 연 것: 보관함 그대로
    else if (hadNoDoc && !nd && V.root && !V.root.hidden) { V.openGone = false; close(true); }
    hadNoDoc = nd;
    homeIfEmpty();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // 처음 켜면 바로 보관함 (11/13: 예전엔 '수업 PDF 열기' 빈 화면이 1.5초 보인 뒤에야 보관함으로 — 그 빈 화면은 맥·윈도우에서만)
  // 다른 앱에서 보낸 파일로 켜졌으면 문서가 열리면서 위 관찰자가 보관함을 닫음
  C.ready.then(() => { homeIfEmpty(); setTimeout(homeIfEmpty, 1500); });
  // 문서 화면 위 막대의 '열기' → '보관함' (홈으로 나가기)
  C.ready.then(() => {
    const b = document.querySelector('#toolbar [data-act="open"]');
    if (!b) return;
    b.title = '보관함 — 폴더 홈으로 나가서 다른 문서 고르기';
    b.setAttribute('aria-label', '보관함');
    b.innerHTML = '<svg aria-hidden="true"><use href="#i-home"/></svg><span>보관함</span>';
  });
  async function refresh() { V.tree = await scan(); await meta(); paint(); }
  function setMode(m) { V.mode = m; ls.set(MODE_KEY, m); V.select = null; paint(); }

  function header() {
    const h = el('div', 'lib-h');
    const t = el('b', 'lib-title', '보관함');
    const seg = el('div', 'lib-seg seg');
    for (const [k, name] of [['gn', '크게 보기'], ['nb', '목록']]) { const b = el('button', V.mode === k ? 'on' : '', name); b.onclick = () => setMode(k); seg.appendChild(b); }
    // 찾기 칸은 한 번 만든 걸 계속 씀: 보관함을 다시 그려도(표지·가져오기·동기화 등) 칸이 새로 바뀌지 않아 키보드가 닫히지 않게
    const q = V.qEl || (V.qEl = el('input', 'lib-q field'));
    if (!q._wired) { q._wired = true; q.type = 'search'; q.placeholder = '찾기'; q.setAttribute('enterkeyhint', 'search'); q.oninput = () => { V.q = q.value; paintBody(); }; q.addEventListener('blur', () => {
      if (!V.dirty) return;
      // 키보드 지킴이가 칸을 다시 누른 손가락 때문에 잠깐 풀었으면(뗄 때 다시 잡음) 0.3초 뒤 다시 봄 — 포커스가 돌아왔으면 안 그림
      const later = (ms) => setTimeout(() => {
        if (document.activeElement === q) return;
        const kp = window.__kbProbe;
        if (!ms && kp && kp.touching && kp.touching()) return later(300);
        paint();
      }, ms);
      later(0);
    }); }
    if (q.value !== V.q) q.value = V.q;
    const nf = el('button', 'btn lg', '새 폴더…');
    nf.onclick = newFolder;
    const imp = el('button', 'btn lg', '가져오기');
    imp.dataset.act = 'lib-import';
    imp.onclick = () => importSheet();
    const more = el('button', 'btn lg icon'); more.innerHTML = '<svg aria-hidden="true"><use href="#i-more"/></svg>'; more.title = '더 보기'; more.setAttribute('aria-label', '더 보기');
    more.onclick = () => backupMenu(more);
    const sel = el('button', V.select ? 'btn lg on' : 'btn lg', V.select ? '완료' : '선택');
    sel.onclick = () => { V.select = V.select ? null : new Set(); paint(); };
    const nn = el('button', 'btn lg filled pri'); nn.innerHTML = '<svg aria-hidden="true"><use href="#i-plus"/></svg>새 노트'; nn.dataset.act = 'lib-newnote';
    nn.onclick = () => window.__newNote && window.__newNote.open({ folder: curFolderRel() });
    // 설정: 문서를 안 열어도 보관함에서 바로 (설정 창은 맨 위 층이라 보관함 위로 뜸)
    const st = el('button', 'btn lg icon'); st.innerHTML = '<svg aria-hidden="true"><use href="#i-gear"/></svg>'; st.title = '설정'; st.setAttribute('aria-label', '설정'); st.dataset.act = 'lib-settings';
    st.onclick = () => window.__settings && window.__settings.open();
    // 실시간 수업 (12/10): 선생님 '내 방 열기' · 학생 '방 들어가기' 창 — room.mjs
    const lv = el('button', 'btn lg icon lib-live'); lv.innerHTML = '<svg aria-hidden="true"><use href="#i-live"/></svg>'; lv.title = '실시간 수업'; lv.setAttribute('aria-label', '실시간 수업'); lv.dataset.act = 'lib-live';
    lv.onclick = async () => { const m = await import('./room.mjs'); m.lobby(); };
    if (V.mode === 'gn') h.append(q, nf, nn, imp, sel, more, lv, st); else h.append(t, seg, q, nf, nn, imp, sel, more, lv, st);
    // 닫기 단추 없음: 보관함이 '홈' — 문서로 돌아가려면 그 문서를 고름 (맨 위 '열려 있는 문서' 줄, 또는 카드)
    return h;
  }
  async function backupMenu(anchor) {
    const B = window.__iosBackup, I = window.__iosImport;
    const c = B ? B.cfg() : {};
    const when = c.last ? new Date(c.last).toLocaleString((window.__loc || 'ko-KR'), { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '아직 없음';
    const m = await meta();
    const folders = Object.entries(m.importFolders || {}).filter(([, v]) => v.follow);
    menu(anchor, [
      { label: c.on ? `자동 백업 켜짐 · 마지막 ${when}` : '자동 백업 켜기…', run: async () => {
        if (!B) return;
        if (!c.on || !c.dir) {
          // 11/17: iCloud Drive 의 '잉크오버' 폴더로 바로 (폴더 고르기 없이) — 앱이 iCloud 를 쓸 수 있을 때
          const ic = !!P.icloudDir;
          const ok = await C.confirmBox({ message: '자동 백업', detail: `${ic ? 'iCloud Drive 의 [잉크오버] 폴더에 백업하거나, ' : ''}다른 폴더(구글 드라이브 등)를 고를 수 있어요. 폴더 구조 그대로 원본 PDF · 필기 · 필기를 합친 PDF · 녹음을 바뀐 것만 올려요. 앱을 내릴 때와 10분마다.`, buttons: ic ? ['iCloud Drive 에 백업', '다른 폴더 고르기', '취소'] : ['폴더 고르기', '취소'] });
          let picked = null;
          if (ic && ok === 0) { picked = await B.pickICloud(); if (picked && picked.error) { C.confirmBox({ message: 'iCloud Drive 를 쓸 수 없어요', detail: picked.error }); return; } }
          else if ((ic && ok === 1) || (!ic && ok === 0)) picked = await B.pick();
          else return;
          if (picked) { const r = await B.run(); C.confirmBox({ message: `백업했어요 (${r.done}개)`, detail: [picked.icloud ? '파일 앱 › iCloud Drive › 잉크오버 › 수업 PDF 백업 에 있어요.' : '', ...(r.errs || []).slice(0, 3)].filter(Boolean).join('\n') }); }
        }
        else { const ok = await C.confirmBox({ message: '자동 백업', detail: `폴더: ${c.icloud ? 'iCloud Drive › 잉크오버' : c.dir.split('/').slice(-2).join('/')}\n마지막: ${when}${c.lastErr ? '\n문제: ' + c.lastErr : ''}`, buttons: ['지금 백업', '끄기', '닫기'] }); if (ok === 0) { const r = await B.run({ all: false }); C.confirmBox({ message: `백업했어요 (바뀐 문서 ${r.done}개)` }); } else if (ok === 1) { const x = B.cfg(); x.on = false; B.save(x); } }
      } },
      { label: '백업에서 되살리기…', run: async () => {
        if (!B) return;
        // 진행 알림 (큰 책은 복사·확인에 시간이 걸림)
        const t = C.el('div', 'ios-toast toast'); t.hidden = true; document.body.appendChild(t);
        let tick = null;
        const r = await B.restore((done, total, rel, size) => {
          t.hidden = false; clearInterval(tick);
          const t0 = Date.now(), mb = Math.round((size || 0) / 1e6), base = `되살리는 중 ${done + 1}/${total} · ${rel.split('/').pop()}${mb >= 50 ? ` (${mb}MB)` : ''}`;
          t.textContent = base;
          // 큰 파일은 클라우드에서 받아 오느라 오래 걸림 — 멈춘 게 아니라는 걸 보이게 흐른 시간 표시
          tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); if (s >= 5) t.textContent = `${base} · 받아 오는 중 ${s >= 60 ? Math.floor(s / 60) + '분 ' : ''}${s % 60}초`; }, 1000);
        }).catch((e) => ({ n: 0, failed: [{ rel: '', why: String(e && e.message || e) }], total: 0 }));
        clearInterval(tick); t.remove();
        if (r == null) return;
        const bad = r.failed || [];
        const detail = ["'되살린 문서' 폴더에 필기·녹음과 함께 넣었어요."];
        if (bad.length) detail.push(`\n되살리지 못한 ${bad.length}개:\n` + bad.slice(0, 6).map((x) => `· ${x.rel.split('/').pop()} — ${x.why}`).join('\n') + (bad.length > 6 ? `\n… 외 ${bad.length - 6}개` : ''));
        if (r.same) detail.push(`이미 되살린 ${r.same}개는 건너뛰었어요.`);
        if (bad.length) detail.push('실패한 것은 [백업에서 되살리기…]를 한 번 더 누르면 남은 것만 다시 해요.');
        C.confirmBox({ message: `${r.n}개 되살렸어요${bad.length ? ` · ${bad.length}개 실패` : ''}`, detail: detail.join('\n') });
        refresh();
      } },
      null,
      ...folders.map(([p, v]) => ({ label: `따라오는 중: ${v.name} — 끊기`, run: async () => { if ((await C.confirmBox({ message: `'${v.name}' 따라오기를 끊을까요?`, detail: '이미 가져온 노트는 그대로 남아요.', buttons: ['끊기', '취소'] })) !== 0) return; delete m.importFolders[p]; saveMeta(); P.forgetImport({ path: p }).catch(() => {}); } })),
      { label: '굿노트·노타빌리티 바뀐 노트 지금 가져오기', run: async () => { if (I) { await I.follow(); refresh(); } } },
      null,
      { label: '저장 공간…', run: storageInfo },
    ]);
  }
  function curFolderRel() { return V.mode === 'gn' ? (V.tab === 'docs' ? V.cwd : '') : (V.nbSel && !V.nbSel.startsWith('*') ? V.nbSel : ''); }
  async function newFolder() {
    const n = safeName(await prompt(curFolderRel() ? `'${curFolderRel().split('/').pop()}' 안에 만들 새 폴더 이름` : '새 폴더 이름'));
    if (!n) return;
    const base = curFolderRel();
    await P.mkdir({ path: C.abs(base ? base + '/' + n : n) });
    await refresh();
  }
  // 11/30 가져오기 한 곳으로: 예전 메뉴 5줄(PDF·PPT / 굿노트·노타빌리티 / iCloud / 구글 드라이브 / 백업 폴더 연결)이 같은 일을 여러 이름으로 해서 헷갈림.
  // → 어디서 가져올지(이 아이패드·iCloud 등 '파일' / 구글 드라이브) 두 가지만 크게, 자동으로 따라오기 연결은 아래 작은 줄로.
  async function importSheet() {
    const here = curFolderRel();
    let gd = null;
    if (P.gdStatus) gd = await P.gdStatus().catch(() => null);
    const bg = el('div', 'ios-modal');
    const box = el('div', 'ios-box dlg imp-src');
    const h = el('div', 'dlg-h imp-src-h'); h.append(el('b', '', '가져오기'), el('small', '', 'PDF · PPT · 워드 · 굿노트 · 노타빌리티 — 파일 여러 개도, 폴더째도 돼요')); box.appendChild(h);
    const bd = el('div', 'dlg-b');
    const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    const card = (icon, title, sub, act, run) => {
      const b = el('button', 'imp-card'); b.type = 'button'; b.dataset.act = act;
      const ic = el('span', 'imp-card-ic'); ic.innerHTML = icon === 'i-gdrive' ? '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M8.5 3.5h7l6 10.5-3.5 6h-12L2.5 14z"/><path d="M8.5 3.5l6 10.5h7M15.5 3.5l-9.5 16.5M2.5 14h12"/></svg>' : `<svg aria-hidden="true"><use href="#${icon}"/></svg>`;
      const tx = el('span', 'imp-card-tx'); tx.append(el('b', '', title), el('small', '', sub));
      b.append(ic, tx);
      b.onclick = () => { close(); run(); };
      return b;
    };
    // 11/30 iCloud 를 따로 했다가 다시 합침 (사용자: 로그인 방식이 아니면 그냥 폴더 고르기와 같음) — 파일 앱 한 장 + 구글 드라이브 한 장
    const pickIn = (o) => () => (window.__iosImport ? window.__iosImport.files(here, null, null, null, o) : importPdfs());
    bd.appendChild(card('i-file', '파일에서 고르기', 'iCloud Drive · 나의 iPad · 드롭박스 등 파일 앱에 있는 곳', 'imp-files', pickIn({})));
    if (P.gdStatus) bd.appendChild(card('i-gdrive', '구글 드라이브', gd && gd.signedIn && gd.email ? `${gd.email}` : '구글 계정으로 로그인해서 골라요', 'imp-gdrive',
      () => window.__iosGDrive && window.__iosGDrive.open(here)));
    if (window.__iosImport && window.__iosImport.wizard) {
      const w = el('button', 'imp-link'); w.type = 'button'; w.dataset.act = 'imp-follow';
      w.append(el('b', '', '굿노트·노타빌리티 자동으로 따라오기…'), el('small', '', '백업 폴더를 연결하면 바뀐 노트를 알아서 가져와요'));
      w.onclick = () => { close(); window.__iosImport.wizard(); };
      bd.appendChild(w);
    }
    const row = el('div', 'ios-btns dlg-f'); const no = el('button', 'btn lg', '취소'); no.type = 'button'; no.onclick = close; row.appendChild(no);
    box.append(bd, row); bg.appendChild(box);
    bg.addEventListener('pointerdown', (e) => { if (e.target === bg) close(); });
    document.body.appendChild(bg);
  }
  /** 가져온 곳 보여 주기 (여러 개 가져온 뒤): 그 폴더로 들어가 목록에 바로 보이게 */
  async function show(rel) {
    rel = rel || '';
    if (V.mode === 'gn') { V.tab = 'docs'; V.cwd = rel; } else V.nbSel = rel;
    V.q = ''; await refresh();
  }
  async function importPdfs() {
    const r = await P.pickPdfs({ office: true }); // PPT·워드도 (가져오며 PDF 로 바뀜)
    if (!r || !r.paths || !r.paths.length) return;
    const dest = curFolderRel();
    if (window.__iosImport) return window.__iosImport.files(dest, r.paths); // 넣을 폴더 고르기·기존 문서에 붙이기 (굿노트처럼)
    if (dest) for (const p of r.paths) { const nm = p.split('/').pop().replace(/\.pdf$/i, ''); const to = await freePath(C.abs(dest), nm, '.pdf'); await P.move({ from: p, to }).catch(() => {}); }
    await refresh();
  }
  // 굿노트식 왼쪽 메뉴 (디자인 A): 보관함 · 문서/즐겨찾기/최근/태그/휴지통 · 아래에 보기 방식
  function nav() {
    const n = el('nav', 'lib-nav');
    n.appendChild(el('b', 'lib-title', '보관함'));
    const cnt = { docs: V.tree.files.length, fav: V.tree.files.filter((f) => L.meta.fav[f.rel]).length, trash: (L.meta.trash || []).length };
    for (const [k, name] of [['docs', '문서'], ['recent', '최근'], ['fav', '즐겨찾기'], ['tags', '태그'], ['trash', '휴지통']]) {
      const t = el('button', 'lib-nav-it row lg' + (V.tab === k ? ' on' : ''));
      t.dataset.tab = k;
      t.append(el('span', '', name), el('small', '', cnt[k] ? String(cnt[k]) : ''));
      t.onclick = () => { V.tab = k; V.tag = null; if (k === 'docs') V.cwd = V.cwd || ''; paint(); };
      n.appendChild(t);
    }
    n.appendChild(el('div', 'lib-nav-sp'));
    const box = el('div', 'lib-nav-mode');
    box.appendChild(el('small', '', '보기 방식'));
    const seg = el('div', 'lib-seg seg sm');
    for (const [k, name] of [['gn', '크게 보기'], ['nb', '목록']]) { const b = el('button', V.mode === k ? 'on' : '', name); b.onclick = () => setMode(k); seg.appendChild(b); }
    box.appendChild(seg);
    n.appendChild(box);
    return n;
  }
  function paint() {
    const r = V.root;
    // 찾기 칸에 입력 중이면 칸(머리줄)은 건드리지 않고 목록만 다시 그림 — 칸을 옮기면 포커스가 풀려 키보드가 닫히고,
    // 코드로 다시 focus 해도 아이패드는 키보드를 안 띄움. 머리줄은 칸에서 나갈 때(blur) 한 번에 다시 그림
    if (V.qEl && document.activeElement === V.qEl && V.body && V.body.isConnected) { V.dirty = true; paintBody(); return; }
    V.dirty = false;
    paint0(r);
  }
  function paint0(r) {
    r.classList.toggle('gn', V.mode === 'gn');
    if (V.mode === 'gn') {
      const main = el('div', 'lib-main');
      main.appendChild(header());
      r.replaceChildren(nav(), main);
      r.classList.remove('nb');
      r.classList.toggle('selecting', !!V.select);
      const body = el('div', 'lib-body'); main.appendChild(body);
      V.body = body;
      paintBody();
      if (V.select) r.appendChild(selectBar());
      return;
    }
    r.replaceChildren(header());
    r.classList.toggle('nb', V.mode === 'nb');
    r.classList.toggle('selecting', !!V.select);
    const body = el('div', 'lib-body'); r.appendChild(body);
    V.body = body;
    paintBody();
    if (V.select) r.appendChild(selectBar());
  }
  function paintBody() {
    const b = V.body;
    // 굿노트식은 이제 본문 전체가 같이 스크롤(배너도 올라감, 12/07): 같은 자리 다시 그리기는 스크롤을 지키고, 폴더·탭·찾기가 바뀌면 맨 위로
    const key = [V.mode, V.tab, V.cwd || '', V.q || '', V.tag || '', V.mode === 'nb' ? V.nbSel || '' : ''].join('|'), sameKey = key === V.scrollKey, nbm0 = b.querySelector('.nb-main'), keep = sameKey ? (V.mode === 'gn' ? b.scrollTop : nbm0 ? nbm0.scrollTop : 0) : 0; V.scrollKey = key;
    b.replaceChildren();
    if (V.mode === 'gn') gnView(b); else nbView(b);
    if (V.mode === 'gn') b.scrollTop = keep; else { const nbm = b.querySelector('.nb-main'); if (nbm) nbm.scrollTop = keep; }
    // 자리(폴더·탭)가 바뀌었을 때만 카드가 차례로 떠오름 — 같은 자리 다시 그리기엔 안 움직임
    b.classList.remove('nav-in'); if (!sameKey) {
      // 폴더 안으로 들어가면 오른쪽에서, 위로 나오면 왼쪽에서 살짝 밀려 들어옴 (탭·찾기는 제자리에서 떠오름)
      const pc = V.prevCwd, nc = V.cwd || ''; let nx = 0;
      if (V.mode === 'gn' && V.tab === 'docs' && !V.q && pc != null && pc !== nc) nx = (nc === '' ? false : pc === '' || nc.startsWith(pc + '/')) ? 1 : (pc.startsWith(nc === '' ? '' : nc + '/') ? -1 : 0);
      b.style.setProperty('--nx', nx * 18 + 'px');
      void b.offsetWidth; b.classList.add('nav-in');
    }
    V.prevCwd = V.mode === 'gn' && V.tab === 'docs' && !V.q ? (V.cwd || '') : null;
    setTimeout(sweepThumbs, 600); // 카드가 떠오르는 움직임이 끝난 뒤 빈 표지 확인
  }
  const matchQ = (f) => !V.q || f.name.toLowerCase().includes(V.q.trim().toLowerCase()) || ((L.meta.tags[f.rel] || []).some((t) => t.includes(V.q.trim())));
  function allTags() { const s = new Set(); for (const v of Object.values(L.meta.tags)) for (const t of v) s.add(t); return [...s].sort(); }

  // 홈 맨 위: 지금 열려 있는 문서 — 누르면 그 문서로 들어감 (예전 '닫기' 대신)
  function nowStrip(b) {
    const S = window.__app && window.__app.S;
    if (!S || !S.pdf || !S.path || V.openGone || V.q || V.select) return;
    const f = V.tree.files.find((x) => x.path === S.path);
    const c = el('button', 'lib-now row');
    c.dataset.act = 'lib-back';
    const img = el('img'); img.alt = ''; c.appendChild(img);
    const tx = el('span', 'lib-cont-tx'); tx.append(el('small', '', '열려 있는 문서'), noTr(el('b', '', f ? f.name : (S.name || '문서'))));
    const go = el('i', 'lib-now-go'); go.innerHTML = '<svg aria-hidden="true"><use href="#i-next"/></svg>';
    c.append(tx, go);
    c.onclick = () => close();
    if (f) thumb(f, img); else img.remove();
    b.appendChild(c);
  }
  // ----- 계절 컬렉션 배너 (12/07 밤): 계절 테마(theme.js)일 때 맨 위 폴더에만 — 삽화(season/<테마>.svg) + 한마디 + 문서 수. 모양은 ios.css .lib-season
  const SEASON_SAY = { spring: '꽃잎이 날리는 오후예요', summer: '파도 소리가 들리는 한낮', autumn: '은행잎이 다 지기 전에', winter: '밖에 첫눈이 와요', rain: '빗소리 듣기 좋은 날이에요', dawn: '조금만 더 하면 해가 떠요', fire: '오늘 밤은 조금 들떠도 돼요', inku: '오늘도 같이 필기해요', deco: '오늘의 문장을 우아하게', marble: '고요하게, 깊이 있게', midnight: '별을 잇듯 차근차근', library: '한 권씩, 한 장씩', cafe: '커피 한 잔 하고 시작해요', space: '오늘의 목표는 저 별까지', jeju: '바람 쐬고, 한 문제 더', deepsea: '깊이 빠져드는 시간', hanok: '처마 밑에서, 차분하게', camp: '불멍하듯 천천히, 하나씩', vinyl: '한 곡 끝날 때마다 한 문제', pixel: '레벨 업까지 조금만 더!', neon: '불 켜진 도시처럼, 오늘도', nordic: '차분하게 정리하는 하루' };
  // (12/08 보관함 버벅임) 움직이는 배너(SVG 그림 속 움직임)는 아이패드가 장면마다 배너 전체를 웹(메인 스레드)에서 다시 그림.
  // 손가락을 대거나 스크롤하는 동안, 배너가 화면 밖으로 나갔을 때는 멈춘 그림으로 바꿔 두고, 1초 쉬면 다시 움직임
  // (12/09 '모든 노트' 맨 위에서만 버벅임) 움직이는 배너가 SVG 그림 속 움직임(SMIL)이라 아이패드가 장면마다 배너 전체를 메인 스레드에서 다시 그렸음 →
  // 같은 움직임을 12초 반복 영상(season/<테마>.mp4, 끝 1.2초를 처음과 섞어 이음매 없음)으로: 영상은 기기 영상 장치가 풀고 화면 합성에서 바로 붙어 메인 스레드 일이 거의 없음.
  // 화면 밖·앱을 내렸을 땐 멈춤. 영상을 못 틀면 멈춘 그림(poster)
  const BW = { v: null, vis: true, io: null, on: false };
  function bannerApply() {
    const v = BW.v;
    if (!v || !v.isConnected) return;
    if (BW.vis && !document.hidden) { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); } else v.pause();
  }
  function bannerWatch(v) {
    Object.assign(BW, { v, vis: true });
    if (!BW.io && typeof IntersectionObserver !== 'undefined') BW.io = new IntersectionObserver((es) => { for (const e of es) if (e.target === BW.v) BW.vis = e.isIntersecting; bannerApply(); });
    if (BW.io) { BW.io.disconnect(); BW.io.observe(v); }
    if (!BW.on) { BW.on = true; document.addEventListener('visibilitychange', bannerApply); }
  }
  document.addEventListener('scroll', (e) => { if (V.root && e.target && e.target.nodeType === 1 && V.root.contains(e.target)) { scrolling(); sweepThumbs(); frameWatch(e.target); } }, { capture: true, passive: true });
  // 진단: 보관함을 스크롤하는 동안 화면이 멈춘 시간(장면 사이가 70ms 넘으면) — 기기 기록 '[보관함] 스크롤 멈칫'
  const FG = { raf: 0, last: 0, until: 0, max: 0, n: 0, logged: 0 };
  function frameWatch(sc) {
    FG.until = performance.now() + 800;
    if (FG.raf) return;
    FG.top0 = sc && sc.scrollTop != null ? sc.scrollTop : 0;
    FG.last = performance.now(); FG.max = 0; FG.n = 0;
    const tick = (t) => {
      const d = t - FG.last; FG.last = t; FG.n++;
      if (d > FG.max) FG.max = d;
      if (d > 70) FG.slow = (FG.slow || 0) + 1;
      if (t < FG.until) { FG.raf = requestAnimationFrame(tick); return; }
      FG.raf = 0;
      if (FG.max > 70 && t - FG.logged > 3000) {
        FG.logged = t;
        const mx = Math.round(FG.max), n = FG.n, slow = FG.slow; FG.slow = 0;
        const imgs = V.root ? V.root.querySelectorAll('img[src]').length : 0, rows = V.root ? V.root.querySelectorAll('.lib-row, .lib-card').length : 0;
        const say = (mb) => diag(`[보관함] 스크롤 멈칫 ${mx}ms (70ms 넘은 장면 ${slow}번 / ${n}장면 · ${V.mode === 'nb' ? '목록' : '표지'} 보기 · 줄·카드 ${rows} · 달린 그림 ${imgs} · 배너 ${BW.v && BW.v.isConnected ? (BW.v.paused ? '영상 멈춤' : '영상') : '없음'} · 맨 위에서 ${Math.round(FG.top0 || 0)}px · 표지 기다림 ${thumbWant.size}${mb ? ' · 메모리 ' + mb : ''})`);
        if (P.mem) P.mem().then((m) => say(m && m.mb > 0 ? Math.round(m.mb) + 'MB' : ''), () => say('')); else say('');
      }
    };
    FG.raf = requestAnimationFrame(tick);
  }
  const ART_RO = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((es) => { for (const e of es) { if (!e.target.isConnected) { ART_RO.unobserve(e.target); continue; } if (e.target.__fitArt) e.target.__fitArt(); } }) : null;
  function seasonBanner(b) {
    const sk = document.documentElement.dataset.skin;
    if (!SEASON_SAY[sk]) return;
    const box = el('div', 'lib-season');
    const still = 'season/' + sk + '-still.svg';
    const moving = !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    let img;
    // (12/10) 잉쿠 테마: 배경은 멈춘 그림, 잉쿠는 따로 살아 움직임(누르기·들기·던지기 — ios-inku.js)
    const liveInku = sk === 'inku' && !!window.__inkuLive;
    if (liveInku) { img = el('img'); img.alt = ''; img.src = 'season/inku-bg.svg'; img.draggable = false; }
    else if (moving) { // 배너 그림은 스스로 움직임(파도·폭죽·잉쿠…) — 영상으로. '동작 줄이기'면 멈춘 그림
      img = el('video');
      img.muted = true; img.defaultMuted = true; img.loop = true; img.autoplay = true; img.playsInline = true;
      for (const a of ['muted', 'playsinline', 'webkit-playsinline', 'disablepictureinpicture', 'disableremoteplayback']) img.setAttribute(a, '');
      img.setAttribute('aria-hidden', 'true'); img.preload = 'auto'; img.poster = still; img.src = 'season/' + sk + '.mp4';
      bannerWatch(img);
    } else { img = el('img'); img.alt = ''; img.src = still; img.draggable = false; }
    const tx = el('div', 'lib-season-tx');
    const n = V.tree.files.length, rec = V.tree.files.filter((f) => L.meta.opened[f.rel]).length;
    tx.append(el('b', '', SEASON_SAY[sk]), el('small', '', rec ? `문서 ${n}개 · 열어 본 문서 ${rec}개` : `문서 ${n}개`));
    box.append(img, tx);
    // 작은 움직임: 배너 위로 꽃잎·낙엽·눈·비·별이 몇 개 지나감 (ios.css .ss-p — 두어 번 돌고 멈춤)
    const fx = el('div', 'lib-season-fx'); for (let i = 1; i <= 7; i++) fx.appendChild(el('i', 'ss-p ss-p' + i)); box.appendChild(fx);
    b.appendChild(box);
    // (12/12 '놀이 위치가 안 맞는 경우가 많음') 그림 자리를 object-fit·object-position 에 맡기지 않고 직접 정함 — 아이패드(WebKit)의 영상은
    // 첫 장면(포스터)·멈춘 장면에서 object-position 을 따르지 않을 수 있어 놀이 계산(오른쪽 맞춤으로 꽉 채움)과 그림이 어긋났음.
    // 요소를 그림 비율(1128×220) 그대로 놓으면 어떤 방식으로 그려도 같은 자리
    box.__fitArt = () => { const W = box.clientWidth, H = box.clientHeight; if (!W || !H) return; const k = Math.max(W / 1128, H / 220); Object.assign(img.style, { left: (W - 1128 * k).toFixed(2) + 'px', top: ((H - 220 * k) / 2).toFixed(2) + 'px', width: (1128 * k).toFixed(2) + 'px', height: (220 * k).toFixed(2) + 'px', right: 'auto', bottom: 'auto', objectFit: 'fill' }); };
    box.__fitArt(); if (ART_RO) ART_RO.observe(box);
    const fxApi = bannerPlay(box, img, tx, sk);
    if (liveInku) { try { box.__inku = window.__inkuLive(box, { burst: fxApi && fxApi.burst }); } catch (err) { diag('[잉쿠] 못 띄움: ' + (err && err.message || err)); } }
  }
  // (12/09 사용자 '홈 배너도 터치나 드래그로 인터렉션') 배너를 누르면 그 자리에서 테마 것(꽃잎·은행잎·눈·빗방울 물결·물방울·별·불꽃·먹물 방울)이 톡 터지고,
  // 옆으로 끌면 손가락을 따라 흩날리며 그림이 손가락 쪽으로 살짝 기울었다가 놓으면 제자리로.
  // 스크롤이 버벅이지 않게: 배너에만 이벤트(passive), 세로로 끌면 스크롤에 맡김(touch-action: pan-y), 조각은 transform·opacity 만 움직이고 끝나면 지움(한 번에 40개까지)
  const SS_FX = {
    spring: { n: 9, cls: 'petal', life: [1300, 2100], spread: 70, fall: 110, spin: 300 },
    autumn: { n: 8, cls: 'leaf', life: [1400, 2200], spread: 64, fall: 130, spin: 420 },
    winter: { n: 12, cls: 'snow', life: [1800, 2600], spread: 50, fall: 70, spin: 0 },
    rain: { n: 6, cls: 'drop', life: [700, 1000], spread: 26, fall: -30, spin: 0, ring: 2 },
    summer: { n: 8, cls: 'bubble', life: [1100, 1700], spread: 40, fall: -90, spin: 0, ring: 1 },
    dawn: { n: 10, cls: 'star', life: [900, 1500], spread: 80, fall: 10, spin: 90 },
    fire: { n: 16, cls: 'spark', life: [900, 1300], spread: 95, fall: 40, spin: 0 },
    inku: { n: 7, cls: 'ink', life: [1100, 1700], spread: 38, fall: -70, spin: 0, ring: 1 },
    deco: { n: 10, cls: 'star', life: [900, 1500], spread: 70, fall: 10, spin: 90 }, marble: { n: 8, cls: 'spark', life: [800, 1200], spread: 50, fall: 20, spin: 0 },
    midnight: { n: 10, cls: 'star', life: [900, 1500], spread: 80, fall: 10, spin: 90 }, library: { n: 8, cls: 'spark', life: [900, 1400], spread: 50, fall: -40, spin: 0 },
    cafe: { n: 7, cls: 'bubble', life: [1100, 1700], spread: 40, fall: -90, spin: 0, ring: 1 }, space: { n: 10, cls: 'star', life: [900, 1500], spread: 80, fall: 10, spin: 90 },
    jeju: { n: 8, cls: 'leaf', life: [1300, 2000], spread: 60, fall: 110, spin: 360 }, deepsea: { n: 8, cls: 'bubble', life: [1300, 2000], spread: 40, fall: -110, spin: 0, ring: 1 },
    hanok: { n: 6, cls: 'drop', life: [700, 1000], spread: 26, fall: -30, spin: 0, ring: 2 }, camp: { n: 14, cls: 'spark', life: [900, 1400], spread: 70, fall: -60, spin: 0 },
    vinyl: { n: 8, cls: 'star', life: [900, 1400], spread: 60, fall: -30, spin: 90 }, pixel: { n: 10, cls: 'star', life: [700, 1100], spread: 70, fall: 30, spin: 0 },
    neon: { n: 14, cls: 'spark', life: [800, 1200], spread: 80, fall: 20, spin: 0 }, nordic: { n: 6, cls: 'petal', life: [1500, 2300], spread: 50, fall: 90, spin: 200 },
  };
  function bannerPlay(box, media, tx, sk) {
    const cfg = SS_FX[sk]; if (!cfg || !box.animate) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    box.classList.add('ss-touch');
    const layer = el('div', 'ss-play'); box.appendChild(layer);
    // (12/10) 그림 속 물건마다 다른 반응 — ios-scene.js. 있으면 그쪽이 먼저, 없는 테마(잉쿠)는 아래 기본 톡 터지기
    let scene = null; try { if (window.__sceneLive && sk !== 'inku') scene = window.__sceneLive(box, media, sk); } catch {}
    let alive = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const piece = (x, y, k, burst) => {
      if (alive >= 40) return;
      const i = el('i', 'ssx ssx-' + cfg.cls + (k % 3 === 2 ? ' alt' : k % 3 === 1 ? ' alt2' : ''));
      i.style.left = x + 'px'; i.style.top = y + 'px'; layer.appendChild(i); alive++;
      const a = burst ? (k / cfg.n) * Math.PI * 2 + rnd(-0.3, 0.3) : rnd(0, Math.PI * 2), r = (burst ? 1 : 0.45) * cfg.spread * rnd(0.55, 1);
      const dx = Math.cos(a) * r, dy = Math.sin(a) * r * (cfg.fall < 0 ? 0.6 : 0.8), rot = cfg.spin ? rnd(-cfg.spin, cfg.spin) : 0, s0 = rnd(0.7, 1.15);
      const life = rnd(cfg.life[0], cfg.life[1]);
      const an = i.animate([
        { transform: `translate(-50%,-50%) translate(0px,0px) rotate(0deg) scale(${s0 * 0.4})`, opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.7}px,${dy * 0.7}px) rotate(${rot * 0.3}deg) scale(${s0})`, opacity: 1, offset: 0.2 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy + cfg.fall}px) rotate(${rot}deg) scale(${s0 * (cfg.cls === 'bubble' || cfg.cls === 'ink' ? 1.2 : 0.8)})`, opacity: 0 },
      ], { duration: life, easing: 'cubic-bezier(.2,.7,.4,1)' });
      const done = () => { i.remove(); alive--; };
      an.onfinish = done; an.oncancel = done;
    };
    const ring = (x, y) => {
      for (let k = 0; k < (cfg.ring || 0); k++) {
        if (alive >= 40) return;
        const o = el('i', 'ssx ssx-ring'); o.style.left = x + 'px'; o.style.top = y + 'px'; layer.appendChild(o); alive++;
        const an = o.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.9 }, { transform: `translate(-50%,-50%) scale(${2.4 + k})`, opacity: 0 }], { duration: 700 + k * 260, delay: k * 140, easing: 'ease-out', fill: 'backwards' });
        const done = () => { o.remove(); alive--; }; an.onfinish = done; an.oncancel = done;
      }
    };
    const burst = (x, y) => { ring(x, y); for (let k = 0; k < cfg.n; k++) piece(x, y, k, true); };
    const bounce = () => { try { tx.animate([{ transform: 'none' }, { transform: 'translateY(-4px) scale(1.03)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' }); } catch {} };
    let drag = null;
    const at = (e) => { const r = box.getBoundingClientRect(), sx = r.width ? box.clientWidth / r.width : 1, sy = r.height ? box.clientHeight / r.height : 1; return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy, w: box.clientWidth, h: box.clientHeight }; }; // (12/12) 화면 px → 배너 안 px (들어오는 움직임처럼 부모가 커지는 중이어도 같은 자리)
    const tilt = (dx, dy) => { media.style.transform = `translate(${(dx * 0.06).toFixed(1)}px, ${(dy * 0.05).toFixed(1)}px) scale(1.04)`; };
    box.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || e.target.closest('button, a, input')) return;
      const p = at(e); drag = { id: e.pointerId, x0: p.x, y0: p.y, lx: p.x, ly: p.y, t: 0, moved: false };
      if (scene) { scene.down(p); bounce(); return; }
      burst(p.x, p.y); bounce();
      if (box.__inku) box.__inku.look(p.x, p.y); // 잉쿠가 누른 쪽을 봄
      media.style.transition = 'transform .25s cubic-bezier(.2,.8,.3,1)'; tilt((p.x - p.w / 2) * 0.3, (p.y - p.h / 2) * 0.3);
    }, { passive: true });
    box.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const p = at(e), now = performance.now();
      if (scene) { scene.move(p); return; }
      media.style.transition = 'none'; tilt(p.x - drag.x0, p.y - drag.y0);
      if (Math.hypot(p.x - drag.lx, p.y - drag.ly) > 26 && now - drag.t > 40) { drag.t = now; drag.lx = p.x; drag.ly = p.y; drag.moved = true; piece(p.x, p.y, Math.floor(Math.random() * 3), false); if (Math.random() < 0.5) piece(p.x, p.y, 1, false); }
    }, { passive: true });
    const up = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      if (scene) { scene.up(e && e.type === 'pointerup' ? at(e) : null); drag = null; return; }
      if (e && e.type === 'pointerup' && drag.moved) { const p = at(e); burst(p.x, p.y); }
      drag = null; media.style.transition = 'transform .6s cubic-bezier(.3,1.5,.5,1)'; media.style.transform = '';
    };
    box.addEventListener('touchmove', (e) => { if (scene && scene.locked && scene.locked()) e.preventDefault(); }, { passive: false }); // (12/12 2차) 집기·그리기·미니게임 중엔 스크롤 막음
    box.addEventListener('pointerup', up, { passive: true }); box.addEventListener('pointercancel', up, { passive: true }); box.addEventListener('lostpointercapture', up, { passive: true });
    return { burst };
  }
  // 파일 열 때: 누른 표지가 화면 쪽으로 커지며 사라짐 — 보관함은 평소대로 바로 닫히고, 그 위에 뜬 그림만 0.26초 움직임(여는 속도엔 영향 없음)
  let lastTap = null;
  document.addEventListener('pointerdown', (e) => { const t = e.target && e.target.closest && e.target.closest('.lib .lib-doc, .lib .lib-cont-it, .lib .lib-now'); lastTap = t ? { el: t, at: Date.now() } : null; }, true);
  function zoomGhost() {
    try {
      if (!lastTap || Date.now() - lastTap.at > 1500 || !lastTap.el.isConnected) return;
      if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const src = lastTap.el.querySelector('.lib-cover') || lastTap.el.querySelector('img') || lastTap.el; lastTap = null;
      const r = src.getBoundingClientRect(); if (!r.width || !r.height) return;
      const g = src.cloneNode(true); g.classList.add('ink-ghost');
      g.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:99990;pointer-events:none;`;
      const k = Math.min(innerWidth / r.width, innerHeight / r.height) * 0.9;
      g.style.setProperty('--gx', (innerWidth / 2 - (r.left + r.width / 2)) + 'px'); g.style.setProperty('--gy', (innerHeight / 2 - (r.top + r.height / 2)) + 'px'); g.style.setProperty('--gk', String(Math.max(1.2, Math.min(k, 6))));
      document.body.appendChild(g);
      const done = () => g.remove(); g.addEventListener('animationend', done); setTimeout(done, 600);
    } catch {}
  }
  // 설정에서 테마를 바꾸면 배너(그림·문장)도 바로 새 테마로 — 안 그러면 색·글꼴만 바뀌고 그림은 옛 테마로 남음 (12/07)
  let seasonSkin = document.documentElement.dataset.skin || '';
  window.addEventListener('themechange', () => {
    const sk = document.documentElement.dataset.skin || '';
    if (sk === seasonSkin) return; seasonSkin = sk;
    if (V.root && V.root.isConnected && V.tree) { try { paint(); } catch {} }
  });
  // 빈 보관함: 잉쿠(먹물 문어)가 한 번 — 화면이 비는 자리에만 씀
  function inkuEmpty(title, detail) {
    const box = el('div', 'lib-empty inku');
    const img = el('img'); img.alt = ''; img.src = 'inku/empty.svg';
    box.append(img, el('b', '', title), el('span', '', detail));
    return box;
  }
  // 잉쿠 알림 창: 그림(pose: hello·oops·search) + 제목 + 설명 + 단추. 고른 단추 번호로 풀림
  function inkuDialog({ pose = 'hello', title, detail = '', buttons = ['확인'] }) {
    return new Promise((res) => {
      const dlg = el('div', 'inku-dlg'), card = el('div', 'inku-card');
      const img = el('img'); img.alt = ''; img.src = 'inku/' + pose + '.svg';
      const row = el('div', 'inku-btns');
      buttons.forEach((t, i) => { const bt = el('button', i ? 'btn' : 'btn primary', t); bt.type = 'button'; bt.onclick = () => { dlg.remove(); res(i); }; row.appendChild(bt); });
      card.append(img, el('b', '', title), el('p', '', detail), row);
      dlg.appendChild(card);
      document.body.appendChild(dlg);
    });
  }
  // 처음 켠 사람에게 한 번만 인사 (이미 쓰던 사람도 잉쿠가 생긴 뒤 한 번은 봄)
  async function inkuHello() {
    if (ls.get('inkuHello', false)) return;
    ls.set('inkuHello', true);
    await inkuDialog({ pose: 'hello', title: '안녕하세요, 잉쿠예요', detail: '먹물 문어 잉쿠가 공부를 도와 드릴게요.\nPDF를 가져와 필기하고, 외울 곳은 테이프로 가려 복습해 보세요.', buttons: ['시작하기'] });
  }
  // ----- 굿노트식 -----
  function gnView(b) {
    if (V.tab === 'trash') return trashView(b);
    nowStrip(b);
    if (V.tab === 'docs' && !V.q && !V.cwd) seasonBanner(b);
    if (V.tab === 'docs' && !V.q && !V.cwd) storageBanner(b);
    // 이어서 하기: 맨 위 폴더에서, 최근에 연 문서 3개
    if (V.tab === 'docs' && !V.q && !V.cwd) {
      const rec = V.tree.files.filter((f) => L.meta.opened[f.rel]).sort((a, c) => L.meta.opened[c.rel] - L.meta.opened[a.rel]).slice(0, 3);
      if (rec.length) {
        const sec = el('div', 'lib-cont');
        sec.appendChild(el('small', 'lib-sec', '이어서 하기'));
        const row = el('div', 'lib-cont-row');
        for (const f of rec) {
          const c = el('button', 'lib-cont-it row');
          const img = el('img'); img.alt = ''; c.appendChild(img);
          const tx = el('span', 'lib-cont-tx'); tx.append(noTr(el('b', '', f.name)), el('small', '', fmtDate(L.meta.opened[f.rel]) + (f.dir.rel ? ' · ' + f.dir.rel : '')));
          c.appendChild(tx);
          c.onclick = () => openDoc(f);
          row.appendChild(c);
          thumb(f, img);
        }
        sec.appendChild(row);
        b.appendChild(sec);
      }
    }
    if (V.tab === 'docs' && !V.q) {
      const crumbs = el('div', 'lib-crumbs');
      if (V.cwd) { // 이전 폴더 (한 칸 위로)
        const up = el('button', 'lib-up btn sm'); up.innerHTML = '<svg aria-hidden="true"><use href="#i-prev"/></svg>위로'; up.type = 'button'; up.setAttribute('aria-label', '위 폴더로');
        up.onclick = () => { const d = V.tree.all[V.cwd]; V.cwd = d && d.parent ? d.parent.rel : ''; paintBody(); };
        crumbs.appendChild(up);
      }
      const chain = [];
      for (let d = V.tree.all[V.cwd] || V.tree.root; d; d = d.parent) chain.unshift(d);
      chain.forEach((d, i) => { const c = el('button', i === chain.length - 1 ? 'lib-crumb btn sm on' : 'lib-crumb btn sm', d.name); { const icn = d.rel && icNode(d, 15); if (icn) c.prepend(icn, ' '); } c.dataset.drop = d.rel || ''; if (d.rel) noTr(c); c.onclick = () => { V.cwd = d.rel; paintBody(); }; crumbs.appendChild(c); if (i < chain.length - 1) { const sp = el('span', 'sep'); sp.innerHTML = '<svg aria-hidden="true"><use href="#i-next"/></svg>'; crumbs.appendChild(sp); } }); // 경로 칩에도 끌어 놓기
      const bar = el('div', 'lib-bar');
      bar.append(crumbs, sortBtn());
      b.appendChild(bar);
    } else if (V.tab !== 'recent') { const bar = el('div', 'lib-bar'); bar.append(el('div', 'lib-crumbs'), sortBtn()); b.appendChild(bar); }
    const grid = el('div', 'lib-grid');
    b.appendChild(grid);
    let dirs = [], files = [];
    if (V.q) files = V.tree.files.filter(matchQ);
    else if (V.tab === 'docs') { const d = V.tree.all[V.cwd] || V.tree.root; dirs = [...d.dirs].sort(byName); files = [...d.files]; }
    else if (V.tab === 'fav') files = V.tree.files.filter((f) => L.meta.fav[f.rel]);
    else if (V.tab === 'recent') files = V.tree.files.filter((f) => L.meta.opened[f.rel]).sort((a, c) => L.meta.opened[c.rel] - L.meta.opened[a.rel]).slice(0, 40);
    else if (V.tab === 'tags') {
      const chips = el('div', 'lib-chips seg');
      for (const t of allTags()) { const c = el('button', V.tag === t ? 'on' : '', '#' + t); c.onclick = () => { V.tag = V.tag === t ? null : t; paintBody(); }; chips.appendChild(c); }
      if (!chips.children.length) chips.appendChild(el('span', 'lib-empty', '아직 태그가 없어요. 문서의 ⋯ › 태그…에서 붙여요.'));
      b.insertBefore(chips, grid);
      files = V.tag ? V.tree.files.filter((f) => (L.meta.tags[f.rel] || []).includes(V.tag)) : [];
    }
    if (V.tab !== 'recent') files.sort(sorter());
    for (const d of dirs) grid.appendChild(folderCard(d));
    for (const f of files) grid.appendChild(docCard(f));
    // 폴더 안에서도 테마 포인트: 목록 끝에 작은 삽화 하나 (계절 컬렉션만 · 잉쿠 얼굴은 안 씀)
    if (V.tab === 'docs' && !V.q && V.cwd && SEASON_SAY[document.documentElement.dataset.skin]) { const ft = el('img', 'lib-foot'); ft.alt = ''; ft.draggable = false; ft.src = 'season/' + document.documentElement.dataset.skin + '-foot.svg'; b.appendChild(ft); }
    if (!dirs.length && !files.length && V.tab === 'docs' && !V.q && !V.cwd) grid.appendChild(inkuEmpty('아직 문서가 없어요', 'PDF를 가져오면 여기에 차곡차곡 쌓여요. 위의 [가져오기]를 눌러 보세요.'));
    else if (!dirs.length && !files.length && V.tab !== 'tags') grid.appendChild(el('div', 'lib-empty', V.q ? '찾는 문서가 없어요' : V.tab === 'docs' ? '비어 있어요. [가져오기]로 PDF·굿노트·노타빌리티 파일을 넣어 보세요.' : '없어요'));
  }
  // 정렬: 기본은 보관함 전체(libSort), 진짜 폴더 안에서 고르면 그 폴더만 기억(library.json sortBy)
  const SORTS = [['date', '날짜순 (최근 수정)'], ['name', '이름순'], ['size', '크기순 (큰 것부터)']];
  const SORT_SHORT = { date: '날짜순', name: '이름순', size: '크기순' };
  const sortKey = () => { const k = V.mode === 'gn' ? (V.tab === 'docs' && !V.q ? V.cwd : '') : (V.nbSel && !V.nbSel.startsWith('*') && !V.q ? V.nbSel : ''); return k || ''; };
  const curSort = () => { const k = sortKey(); const s = (k && L.meta.sortBy && L.meta.sortBy[k]) || V.sort; return SORT_SHORT[s] ? s : 'date'; };
  function setSort(s) {
    const k = sortKey();
    if (k) { L.meta.sortBy = L.meta.sortBy || {}; L.meta.sortBy[k] = s; saveMeta(); }
    else { V.sort = s; ls.set('libSort', s); }
    paintBody();
  }
  function sortBtn() {
    const b = el('button', 'lib-sort btn sm'); b.innerHTML = '<svg aria-hidden="true"><use href="#i-sort"/></svg>'; b.append(SORT_SHORT[curSort()]);
    b.type = 'button';
    b.onclick = () => { const cur = curSort(); menu(b, SORTS.map(([k, name]) => ({ label: name, check: k === cur, run: () => setSort(k) }))); };
    return b;
  }
  const sorter = () => { const s = curSort(); return s === 'name' ? byName : s === 'size' ? (a, b) => (b.size || 0) - (a.size || 0) || byName(a, b) : (a, b) => b.mtime - a.mtime; };
  // 폴더 색: 이름으로 자동, ⋯ › 색 에서 바꾸면 기록(library.json colors)
  const FCOL = ['#4f7cff', '#ff7a59', '#22b07d', '#e9a92c', '#9b6bff', '#f0577f', '#1fa8c9', '#7d8799'];
  const hashStr = (t) => { let h = 7; for (const ch of t) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };
  // (12/08) 테마마다 폴더 디자인: 꾸미지 않은 폴더는 지금 테마의 색 묶음·무늬·스티커(또는 테이프)로. 직접 꾸민 폴더(모양·색)는 그대로
  // (12/08 '기본 폴더가 바뀌기보다 고를 수 있게') 꾸미기 판 '테마' 탭에서 폴더마다 고르고, 설정 › 화면 '모든 폴더를 테마 디자인으로'(기본 끔)를 켜면 꾸미지 않은 폴더 모두 지금 테마로
  const themeKit = () => {
    if (!ls.get('folderTheme', false) || !FL || !FL.THEMES) return null;
    const t = FL.THEMES.find((x) => x[0] === (document.documentElement.dataset.skin || ''));
    return t ? t[2] : null;
  };
  window.addEventListener('foldertheme', () => { if (V.root && V.root.isConnected && V.tree) { try { paint(); } catch {} } });
  // '모든 폴더를 테마 디자인으로'를 켜도 내 디자인을 지킬 폴더 = 꾸미기 판에서 저장했거나 ⋯ › 색 을 고른 폴더 (library.json pins).
  // 예전에 꾸며 둔 폴더(pins 없음)는 테마를 따름 — 아이콘·모양은 그대로 (12/08 '일부만 적용됨')
  const ownLook = (d) => !!(L.meta.pins && L.meta.pins[d.rel]);
  const pin = (rel, on) => { L.meta.pins = L.meta.pins || {}; if (on) L.meta.pins[rel] = 1; else delete L.meta.pins[rel]; };
  const folderColor = (d) => (themeKit() && !ownLook(d) ? themeKit().cols[hashStr(d.name) % themeKit().cols.length] : (L.meta.colors && L.meta.colors[d.rel]) || FCOL[hashStr(d.name) % FCOL.length]);
  // 폴더 아이콘(이모지)·문서 표지 색: ⋯ 메뉴에서 고르면 기록(library.json icons · docColors)
  const ICONS = ['📚', '📐', '🧪', '🧬', '🩺', '🫀', '🧠', '🦴', '💊', '🌍', '📝', '🎵', '🎸', '⚽️', '💼', '⭐️', '🔥', '💡', '📌', '🗂️', '🏫', '✏️', '📖', '🧮'];
  const folderIcon = (d) => (d && d.rel && L.meta && L.meta.icons && L.meta.icons[d.rel]) || '';
  const docColor = (f) => (L.meta && L.meta.docColors && L.meta.docColors[f.rel]) || '';
  function setIcon(rel, ic) { L.meta.icons = L.meta.icons || {}; if (ic) L.meta.icons[rel] = ic; else delete L.meta.icons[rel]; saveMeta(); if (V.body) paintBody(); }
  function setDocColor(rel, col) { L.meta.docColors = L.meta.docColors || {}; if (col) L.meta.docColors[rel] = col; else delete L.meta.docColors[rel]; saveMeta(); if (V.body) paintBody(); }
  const firstFiles = (d, n) => { const out = []; const go = (x) => { for (const f of [...x.files].sort((a, b) => b.mtime - a.mtime)) { if (out.length >= n) return; if (!f.cloud) out.push(f); } for (const y of x.dirs) { if (out.length >= n) return; go(y); } }; go(d); return out; };
  // ---------- 폴더 꾸미기 (ios-folderlook.js) ----------
  const FL = window.__folderLook;
  const iconUrl = (rel) => C.toUrl(`${C.docs()}/${rel}`);
  const folderLook = (d) => {
    const kit = themeKit();
    if (kit && !ownLook(d)) { // 테마 폴더: 무늬는 모두, 스티커와 테이프는 번갈아 (한 화면이 너무 붐비지 않게)
      const h = hashStr(d.name + '/'), alt = !kit.stk || h % 2 === 1;
      const mine = (L.meta.looks && L.meta.looks[d.rel]) || {};
      return { shape: mine.shape || 'folder', c1: folderColor(d), c2: '', pat: kit.pat, isz: mine.isz || 1, tape: alt ? kit.tape : '', stk: alt ? '' : kit.stk, ic: folderIcon(d), theme: true };
    }
    const lk = (L.meta.looks && L.meta.looks[d.rel]) || {}; return { shape: lk.shape || 'folder', c1: folderColor(d), c2: lk.c2 || '', pat: lk.pat || '', isz: lk.isz || 1, tape: lk.tape || '', stk: lk.stk || '', ic: folderIcon(d) }; };
  /** 글자 줄에 붙는 작은 폴더 아이콘 (이모지·글자·그림·사진) */
  const icNode = (d, px) => (FL && folderIcon(d) ? FL.iconNode(folderIcon(d), px, iconUrl) : null);
  async function savePhoto(file) {
    // 사진 → 360px 안쪽 JPEG → .classpdf/icons/ (보관함 기록 옆, 폴더 목록엔 안 보임)
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    if (bmp.close) bmp.close();
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.86));
    const rel = `.classpdf/icons/${C.H(String(Date.now()) + file.name + file.size).slice(0, 16)}.jpg`;
    await P.mkdir({ path: `${C.docs()}/.classpdf/icons` }).catch(() => {});
    await window.native.writeFile(`${C.docs()}/${rel}`, new Uint8Array(await blob.arrayBuffer()), { quiet: true });
    return rel;
  }
  function lookMenu(d) {
    FL.edit({
      name: d.name, n: d.n, cur: folderLook(d), iconUrl, savePhoto,
      save: (lk) => {
        L.meta.looks = L.meta.looks || {}; L.meta.colors = L.meta.colors || {}; L.meta.icons = L.meta.icons || {};
        if (!lk) { delete L.meta.looks[d.rel]; delete L.meta.colors[d.rel]; delete L.meta.icons[d.rel]; pin(d.rel, false); }
        else {
          pin(d.rel, true); // 직접 꾸민 디자인은 테마를 바꿔도 그대로
          const rest = {}; if (lk.shape && lk.shape !== 'folder') rest.shape = lk.shape; if (lk.c2) rest.c2 = lk.c2; if (lk.pat) rest.pat = lk.pat; if (lk.isz && lk.isz !== 1) rest.isz = lk.isz; if (lk.tape) rest.tape = lk.tape; if (lk.stk) rest.stk = lk.stk;
          if (Object.keys(rest).length) L.meta.looks[d.rel] = rest; else delete L.meta.looks[d.rel];
          if (lk.c1 && lk.c1 !== FCOL[hashStr(d.name) % FCOL.length]) L.meta.colors[d.rel] = lk.c1; else delete L.meta.colors[d.rel];
          if (lk.ic) L.meta.icons[d.rel] = lk.ic; else delete L.meta.icons[d.rel];
        }
        saveMeta(); paintBody();
      },
    });
  }
  /** 폴더 그림 (보관함 카드 · 폴더 고르기 창이 같이 씀) */
  function folderCover(d) {
    if (FL) return FL.cover(folderLook(d), d.n, firstFiles(d, 2).map((f) => (img) => thumb(f, img)), iconUrl);
    const ic = el('div', 'lib-cover lib-fic');
    ic.style.setProperty('--fc', folderColor(d));
    ic.append(el('i', 'fb'), el('i', 'ft'));
    firstFiles(d, 2).forEach((f, i) => { const pg = el('i', 'fp fp' + i); const img = el('img'); img.alt = ''; pg.appendChild(img); ic.appendChild(pg); thumb(f, img); });
    const front = el('i', 'ff');
    if (folderIcon(d)) { front.appendChild(el('span', 'fe', folderIcon(d))); ic.classList.add('has-ic'); }
    front.appendChild(el('span', 'fn', d.n ? `${d.n}` : '빈 폴더'));
    ic.appendChild(front);
    return ic;
  }
  function folderCard(d) {
    const c = el('div', 'lib-card lib-folder');
    const ic = folderCover(d);
    c.append(ic, noTr(el('b', '', d.name)), el('small', '', d.n ? `문서 ${d.n}개` : '비어 있음'));
    c.onclick = (e) => { if (e.target.closest('.lib-more')) return; if (V.select) return toggleSel(c, { dir: true, rel: d.rel }); V.cwd = d.rel; paintBody(); };
    c.appendChild(moreBtn(() => folderMenu(d)));
    c.dataset.drop = d.rel;
    pressDrag(c, { dir: true, rel: d.rel }, () => folderMenu(d));
    markSel(c, d.rel);
    return c;
  }
  /** 색·이모지 고르는 작은 판 (가운데 뜸). emoji 면 칸에 글자, 아니면 동그란 색 */
  function gridPick(title, items, cur, pick, none, emoji) {
    const bg = el('div', 'lib-menu-bg'), box = el('div', 'lib-menu pop wide lib-colors' + (emoji ? ' lib-emo' : ''));
    box.appendChild(el('b', 'pop-t', title));
    const row = el('div', emoji ? 'lib-swatches lib-emojis' : 'lib-swatches');
    for (const v of items) {
      const b = el('button', v === cur ? 'on' : '', emoji ? v : '');
      if (!emoji) b.style.background = v;
      b.setAttribute('aria-label', v);
      b.onclick = () => { bg.remove(); pick(v); };
      row.appendChild(b);
    }
    box.appendChild(row);
    const no = el('button', 'row lg', none); no.onclick = () => { bg.remove(); pick(null); };
    box.appendChild(no);
    bg.onclick = (e) => { if (e.target === bg) bg.remove(); };
    box.style.left = '50%'; box.style.top = '30%'; box.style.transform = 'translateX(-50%)';
    bg.appendChild(box); document.body.appendChild(bg);
  }
  function colorMenu(d) {
    gridPick(`'${d.name}' 색`, FCOL, folderColor(d), (col) => { L.meta.colors = L.meta.colors || {}; if (col) L.meta.colors[d.rel] = col; else delete L.meta.colors[d.rel]; pin(d.rel, !!col || !!(L.meta.looks && L.meta.looks[d.rel])); saveMeta(); paintBody(); }, '이름으로 자동');
  }
  function iconMenu(d) { gridPick(`'${d.name}' 아이콘`, ICONS, folderIcon(d), (ic) => setIcon(d.rel, ic), '없음', true); }
  function docColorMenu(f) { gridPick(`'${f.name}' 표지 색`, FCOL, docColor(f), (col) => setDocColor(f.rel, col), '없음'); }
  function docCard(f) {
    const c = el('div', 'lib-card lib-doc');
    const cv = el('div', 'lib-cover');
    const img = el('img'); img.alt = ''; img.loading = 'lazy'; cv.appendChild(img);
    if (docColor(f)) { cv.classList.add('has-band'); cv.style.setProperty('--dc', docColor(f)); cv.appendChild(el('i', 'lib-band')); }
    if (L.meta.fav[f.rel]) { const s = el('i', 'lib-star'); s.innerHTML = '<svg aria-hidden="true"><use href="#i-star"/></svg>'; cv.appendChild(s); }
    if (f.cloud) { const c = el('i', 'lib-cloud'); c.innerHTML = '<svg aria-hidden="true"><use href="#i-cloud"/></svg>'; cv.appendChild(c); }
    if (isOpen(f.path) && !V.openGone) { c.classList.add('is-open'); cv.appendChild(el('i', 'lib-open-tag tag', '열림')); }
    c.append(cv, noTr(el('b', '', f.name)), el('small', '', fmtDate(f.mtime) + (V.q || V.tab !== 'docs' ? ' · ' + (f.dir.rel || '문서') : '')));
    const tg = L.meta.tags[f.rel];
    if (tg && tg.length) c.appendChild(el('small', 'lib-tg', tg.map((t) => '#' + t).join(' ')));
    c.onclick = (e) => { if (e.target.closest('.lib-more')) return; if (V.select) return toggleSel(c, { rel: f.rel }); openDoc(f); };
    c.appendChild(moreBtn(() => docMenu(f)));
    pressDrag(c, { rel: f.rel }, () => docMenu(f));
    markSel(c, f.rel);
    thumb(f, img);
    return c;
  }
  // ---------- 꾹 누르기 (0.45초) → ⋯ 메뉴, 꾹 누른 채 끌면 유령 카드 → 폴더 카드·경로 칩에 놓으면 그리로 옮김 (굿노트처럼) ----------
  const LP_MS = 450;
  function pressDrag(c, item, menuFn) {
    let st = null;
    // 꾹 누른 뒤엔 목록이 안 스크롤되게: 스크롤 칸을 잠그고(넘침 숨김) 혹시 움직였으면 그 자리로 되돌림.
    // (12/08) 예전엔 카드마다 '기다려야 하는 touchmove'를 달아서 목록을 끌 때마다 스크롤이 웹의 답을 기다렸음(버벅임)
    const scroller = () => { for (let e = c.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if (o === 'auto' || o === 'scroll') return e; } return null; }; // 실제로 스크롤하는 칸
    const lock = () => { const sc = scroller(); if (!sc || !st) return; st.sc = sc; st.top = sc.scrollTop; st.left = sc.scrollLeft; sc.classList.add('lib-lock'); };
    const unlock = () => { if (st && st.sc) st.sc.classList.remove('lib-lock'); };
    const clear = () => { if (!st) return; unlock(); clearTimeout(st.timer); if (st.ghost) st.ghost.remove(); if (st.hot) st.hot.classList.remove('lib-hot'); c.classList.remove('lib-pressed'); document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', cancel, true); st = null; };
    const targetAt = (x, y) => { const t = document.elementFromPoint(x, y); const d = t && t.closest && t.closest('[data-drop]'); return d && d !== c && V.root && V.root.contains(d) ? d : null; };
    const move = (e) => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.long) { if (Math.hypot(dx, dy) > 10) clear(); return; } // 꾹 전에 움직이면 스크롤
      if (st.sc && (st.sc.scrollTop !== st.top || st.sc.scrollLeft !== st.left)) { st.sc.scrollTop = st.top; st.sc.scrollLeft = st.left; }
      if (!st.ghost && Math.hypot(dx, dy) > 8) {
        const g = el('div', 'lib-ghost');
        const cv = c.querySelector('.lib-cover'); if (cv) g.appendChild(cv.cloneNode(true));
        g.appendChild(el('b', '', (c.querySelector('b') || {}).textContent || ''));
        document.body.appendChild(g);
        st.ghost = g;
        c.classList.add('lib-dragging');
      }
      if (st.ghost) {
        st.ghost.style.transform = `translate(${e.clientX - 40}px, ${e.clientY - 50}px)`;
        const hot = targetAt(e.clientX, e.clientY);
        if (hot !== st.hot) { if (st.hot) st.hot.classList.remove('lib-hot'); if (hot) hot.classList.add('lib-hot'); st.hot = hot; }
      }
    };
    const up = (e) => {
      if (!st || e.pointerId !== st.id) return;
      const s0 = st;
      const hot = s0.ghost ? targetAt(e.clientX, e.clientY) : null;
      c.classList.remove('lib-dragging');
      clear();
      if (!s0.long) return;
      c._noClick = performance.now(); // 뒤따르는 click(열기)을 막음
      if (s0.ghost) {
        if (hot != null) { const rel = hot.dataset.drop || ''; const d = rel ? V.tree.all[rel] : V.tree.root; if (d) moveTo([item], d); }
        return;
      }
      const r = menuFn(); if (typeof r === 'function') r(c.querySelector('.lib-more') || c); // 끌지 않고 뗐으면 ⋯ 메뉴
    };
    const cancel = (e) => { if (st && e.pointerId === st.id) { c.classList.remove('lib-dragging'); clear(); } };
    c.addEventListener('pointerdown', (e) => {
      if (V.select || e.button > 0 || e.target.closest('.lib-more') || st) return;
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, long: false, ghost: null, hot: null };
      st.timer = setTimeout(() => { if (!st) return; st.long = true; lock(); c.classList.add('lib-pressed'); try { navigator.vibrate && navigator.vibrate(8); } catch {} }, LP_MS);
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', up, true);
      document.addEventListener('pointercancel', cancel, true);
    });
    c.addEventListener('click', (e) => { if (c._noClick && performance.now() - c._noClick < 600) { c._noClick = 0; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    c.addEventListener('contextmenu', (e) => e.preventDefault()); // 꾹 누르기 기본 메뉴 끔
  }
  function moreBtn(fn) { const m = el('button', 'lib-more btn icon sm'); m.innerHTML = '<svg aria-hidden="true"><use href="#i-more"/></svg>'; m.title = '더 보기'; m.setAttribute('aria-label', '더 보기'); m.onclick = (e) => { e.stopPropagation(); const r = fn(m); if (typeof r === 'function') r(m); }; return m; } // fn 이 메뉴 함수((anchor) => …)를 돌려주면 바로 부름
  async function openDoc(f) {
    if (isOpen(f.path) && !V.openGone) { close(); return; } // 이미 열린 문서: 다시 읽지 않고 바로 들어감
    V.openGone = false;
    const m = await meta(); m.opened[f.rel] = Date.now(); saveMeta();
    zoomGhost();
    close(true);
    C.openPath(f.path);
  }
  // ---------- 공유·내보내기: 열지 않고 '필기 포함 / 원본' 바로, 또는 열어서 내보내기 창 (export.mjs) ----------
  function shareMenu(f, anchor) {
    menu(anchor, [
      { label: '필기 포함해서 공유', run: () => shareDoc(f, 'ink') },
      { label: '원본 그대로 공유', run: () => shareDoc(f, 'orig') },
      { label: '잉크오버 파일로 공유 (필기 고칠 수 있게)', run: () => sharePack(f) },
      { label: '열어서 고르기… (쪽)', run: async () => {
        await openDoc(f);
        for (let i = 0; i < 60 && !(window.__app && window.__app.S && window.__app.S.path === f.path && window.__app.S.pdf); i++) await new Promise((r) => setTimeout(r, 100));
        if (window.__app && window.__app.actions && window.__app.actions.export) window.__app.actions.export();
      } },
    ]);
  }
  async function shareDoc(f, kind) {
    if (kind === 'orig') return P.share({ path: f.path });
    await flushIfOpen(f.path);
    const aj = await C.readJson(C.annPath(f.path));
    if (aj === 'pending') { C.confirmBox({ message: '필기 파일을 아직 내려받는 중이에요', detail: '잠시 뒤에 다시 해 보세요.' }); return; }
    const pages = (aj && aj.pages) || [];
    if (!pages.some((p) => p && p.strokes && p.strokes.length)) return P.share({ path: f.path }); // 필기가 없으면 원본 그대로
    const [{ buildExport, exportByAppend }, core] = await Promise.all([import('./export.mjs'), import('./core.mjs')]);
    try {
      await core.busy('필기를 합친 PDF 만드는 중…', async () => {
        const opts = { content: 'ink', covers: 'open' };
        const target = await window.native.savePdfDialog(f.name + '_필기.pdf'); // 내보내기 폴더 → 다 쓰면 공유 시트가 뜸
        // 빠른 길: 원본을 복제하고 필기만 끝에 덧붙임 (큰 책도 통째로 읽지 않음). 안 되는 PDF 는 예전처럼 통째로 다시 씀
        const src = await window.native.openFile(f.path);
        // 화면(기기 엔진)이 아는 쪽 수·쪽 크기 — 파일에서 찾은 쪽과 다르면 빠른 길을 쓰지 않음 (다른 쪽에 얹히지 않게)
        const info = window.native.pdfInfo ? await window.native.pdfInfo(f.path).catch(() => null) : null;
        const sizes = info && info.ok !== false && Array.isArray(info.sizes) && info.sizes.length
          ? info.sizes.map((z) => (Array.isArray(z) ? { w: +z[0], h: +z[1] } : { w: +(z && z.w), h: +(z && z.h) })) : null;
        if (await exportByAppend(core.PDFLib, src, pages, opts, target, sizes && sizes.every((z) => z.w > 1 && z.h > 1) ? sizes : null)) return;
        const out = await buildExport(core.PDFLib, src instanceof Uint8Array ? src : await src.all(), pages, { ...opts, noAppend: true });
        await window.native.writeFile(target, out);
      });
    } catch (e) { C.confirmBox({ message: '내보내지 못했어요', detail: String(e && e.message || e) }); }
  }
  // 잉크오버 파일(.inkover): 원본 PDF + 판서 그대로 — 받은 사람이 잉크오버에서 필기를 지우고 고칠 수 있음 (11/25)
  async function sharePack(f) {
    await flushIfOpen(f.path);
    const aj = await C.readJson(C.annPath(f.path));
    if (aj === 'pending') { C.confirmBox({ message: '필기 파일을 아직 내려받는 중이에요', detail: '잠시 뒤에 다시 해 보세요.' }); return; }
    const [{ packInkover }, core, { tapeImgEntry }] = await Promise.all([import('./lib/inkpack.mjs'), import('./core.mjs'), import('./tapeimg.mjs')]);
    try {
      await core.busy('잉크오버 파일로 묶는 중…', async () => {
        const src = await window.native.openFile(f.path);
        const info = window.native.pdfInfo ? await window.native.pdfInfo(f.path).catch(() => null) : null;
        const n = (info && Array.isArray(info.sizes) && info.sizes.length) || (aj && aj.pageCount) || ((aj && aj.pages) || []).length;
        const ink = { version: 1, pageCount: n, pages: ((aj && aj.pages) || []).map((x) => x || { strokes: [] }) };
        const target = await window.native.saveFileDialog(f.name + '.inkover', 'inkover');
        let first = true;
        await packInkover({ write: async (u) => { if (first) { await window.native.writeFile(target, u, { quiet: true }); first = false; } else await window.native.appendFile(target, u); } },
          { pdf: src, ink, meta: { name: f.name, pageCount: n }, tapeImg: tapeImgEntry });
        await window.native.exportDone(target);
      });
    } catch (e) { C.confirmBox({ message: '잉크오버 파일을 만들지 못했어요', detail: String(e && e.message || e) }); }
  }
  function docMenu(f) {
    return (anchor) => menu(anchor, [
      { label: '열기', run: () => openDoc(f) },
      { label: L.meta.fav[f.rel] ? '즐겨찾기 빼기' : '즐겨찾기', run: () => { if (L.meta.fav[f.rel]) delete L.meta.fav[f.rel]; else L.meta.fav[f.rel] = 1; saveMeta(); paintBody(); } },
      { label: '태그…', run: () => editTags(f) },
      { label: '표지 색…', run: () => docColorMenu(f) },
      { label: '이름 바꾸기', run: () => rename(f.path, f.name, false) },
      { label: '옮기기…', run: () => moveTo([{ rel: f.rel }]) },
      { label: '복제', run: async () => { const to = await freePath(f.path.slice(0, f.path.lastIndexOf('/')), f.name + ' 사본', '.pdf'); await flushIfOpen(f.path); await P.copy({ from: f.path, to }); const aj = await C.readJson(C.annPath(f.path)); const nj = { ...(aj && aj !== 'pending' ? aj : { version: 1, pages: [] }), syncKey: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }; delete nj.syncGen; delete nj.syncedAt; await C.writeJson(C.annPath(to), nj); refresh(); } }, // 사본은 동기화 짝을 끊음 — 새 짝 이름을 줌 (짝 이름이 없으면 PDF 내용 지문으로 원본 짝을 다시 찾아 섞이던 것, 11/25 검토)
      { label: '공유·내보내기…', run: () => shareMenu(f, anchor) },
      null,
      { label: '휴지통으로', danger: true, run: async () => { await toTrash(f.path, false); refresh(); } },
    ]);
  }
  function folderMenu(d) {
    return (anchor) => menu(anchor, [
      { label: '열기', run: () => { V.cwd = d.rel; V.nbSel = d.rel; V.tab = 'docs'; paintBody(); } },
      { label: '이름 바꾸기', run: () => rename(C.abs(d.rel), d.name, true) },
      { label: '옮기기…', run: () => moveTo([{ rel: d.rel, dir: true }]) },
      ...(FL ? [{ label: '색 바꾸기…', run: () => colorMenu(d) }, { label: '꾸미기 (모양·색·아이콘)…', run: () => lookMenu(d) }] : [{ label: '색 바꾸기…', run: () => colorMenu(d) }, { label: '아이콘(이모지) 바꾸기…', run: () => iconMenu(d) }]),
      null,
      { label: '휴지통으로 (안의 문서 모두)', danger: true, run: async () => { if ((await C.confirmBox({ message: `'${d.name}' 폴더와 안의 문서 ${d.n}개를 휴지통으로 옮길까요?`, detail: `${TRASH_DAYS}일 안에는 휴지통에서 되살릴 수 있어요.`, buttons: ['휴지통으로', '취소'] })) !== 0) return; await toTrash(C.abs(d.rel), true); refresh(); } },
    ]);
  }
  async function rename(absPath, cur, isDir) {
    const n = safeName(await prompt('새 이름', cur, '바꾸기'));
    if (!n || n === cur) return;
    const dir = absPath.slice(0, absPath.lastIndexOf('/'));
    const to = isDir ? `${dir}/${n}` : `${dir}/${n}.pdf`;
    if ((await P.stat({ path: to })).exists) { C.confirmBox({ message: '같은 이름이 이미 있어요' }); return; }
    await moveItem(absPath, to, isDir);
    const fix = (v) => (isDir && v && (v === relOf(absPath) || v.startsWith(relOf(absPath) + '/')) ? relOf(to) + v.slice(relOf(absPath).length) : v);
    V.cwd = fix(V.cwd); V.nbSel = fix(V.nbSel);
    refresh();
  }
  /** dest: 끌어 놓은 폴더 (없으면 고르는 창) */
  async function moveTo(items, dest) {
    const dirs = items.filter((x) => x.dir).map((x) => x.rel);
    // 고른 폴더 안에 든 것은 폴더와 같이 옮겨지므로 빼고
    items = items.filter((x) => !dirs.some((d) => x.rel !== d && x.rel.startsWith(d + '/')));
    const d = dest || await pickFolder(V.tree, items.length > 1 ? `${items.length}개 옮길 곳` : '옮길 곳', dirs);
    if (!d) return;
    for (const it of items) {
      if (it.dir && (d.rel === it.rel || d.rel.startsWith(it.rel + '/'))) continue; // 자기 안으로는 못 옮김
      const abs = C.abs(it.rel), nm = it.rel.split('/').pop();
      const destDir = d.rel ? C.abs(d.rel) : C.docs();
      if (abs.slice(0, abs.lastIndexOf('/')) === destDir) continue;
      const to = it.dir ? await freePath(destDir, nm, '') : await freePath(destDir, nm.replace(/\.pdf$/i, ''), '.pdf');
      try { await moveItem(abs, to, !!it.dir); } catch (e) { C.confirmBox({ message: '옮기지 못했어요', detail: String(e && e.message || e) }); }
    }
    V.select = null;
    refresh();
  }
  async function editTags(f) {
    const cur = (L.meta.tags[f.rel] || []).join(', ');
    const v = await prompt('태그 (쉼표로 나눔, 예: 중간고사, 미적분)', cur, '저장');
    if (v == null) return;
    const list = [...new Set(v.split(/[,，#\s]+/).map((t) => t.trim()).filter(Boolean))];
    if (list.length) L.meta.tags[f.rel] = list; else delete L.meta.tags[f.rel];
    saveMeta(); paintBody();
  }

  // ----- 선택 -----
  function markSel(c, rel) { if (V.select) { c.classList.add('selable'); if ([...V.select].some((x) => x.rel === rel)) c.classList.add('sel'); } }
  function toggleSel(c, item) {
    const hit = [...V.select].find((x) => x.rel === item.rel);
    if (hit) V.select.delete(hit); else V.select.add(item);
    c.classList.toggle('sel', !hit);
    const n = V.root.querySelector('.lib-selbar b'); if (n) n.textContent = `${V.select.size}개 고름`;
  }
  function selectBar() {
    const bar = el('div', 'lib-selbar');
    bar.appendChild(el('b', '', `${V.select.size}개 고름`));
    const mv = el('button', 'btn lg', '옮기기…'), fav = el('button', 'btn lg', '즐겨찾기'), del = el('button', 'btn lg danger', '휴지통으로');
    mv.onclick = () => V.select.size && moveTo([...V.select]);
    fav.onclick = () => { for (const it of V.select) if (!it.dir) L.meta.fav[it.rel] = 1; saveMeta(); V.select = null; paint(); };
    del.onclick = async () => { if (!V.select.size) return; const all = [...V.select]; const dirs = all.filter((x) => x.dir).map((x) => x.rel); for (const it of all) { if (dirs.some((d) => it.rel !== d && it.rel.startsWith(d + '/'))) continue; await toTrash(C.abs(it.rel), !!it.dir).catch(() => {}); } V.select = null; refresh(); };
    bar.append(mv, fav, del);
    return bar;
  }

  // ----- 휴지통 -----
  function trashView(b) {
    const list = el('div', 'lib-list');
    b.appendChild(list);
    const items = [...L.meta.trash].sort((a, c) => c.at - a.at);
    if (!items.length) { list.appendChild(el('div', 'lib-empty', '휴지통이 비어 있어요')); return; }
    const head = el('div', 'lib-warn row');
    const hs = el('span', '', `휴지통의 문서는 ${TRASH_DAYS}일 뒤에 완전히 삭제돼요.`);
    const ea = el('button', 'btn danger', '휴지통 비우기…'); ea.onclick = emptyTrash;
    head.append(hs, ea); list.appendChild(head);
    sizeOf(trashDir()).then((mb) => { if (mb) hs.textContent = `${items.length}개 · ${gb(mb)} · ${TRASH_DAYS}일 뒤에 완전히 삭제돼요.`; });
    for (const t of items) {
      const row = el('div', 'lib-row row lg');
      const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - t.at) / 864e5));
      const info = el('div', 'lib-ri');
      const tb = el('b', '', t.orig.split('/').pop().replace(/\.pdf$/i, '')); if (t.dir) tb.insertAdjacentHTML('afterbegin', '<svg aria-hidden="true"><use href="#i-open"/></svg>');
      const sm = el('small', '', `${t.orig.includes('/') ? t.orig.slice(0, t.orig.lastIndexOf('/')) : '문서'} · ${left}일 남음`);
      info.append(tb, sm);
      sizeOf(`${trashDir()}/${t.id}`).then((mb) => { if (mb >= 1) sm.textContent += ` · ${gb(mb)}`; });
      const rs = el('button', 'btn', '되살리기'), del = el('button', 'btn danger', '완전히 삭제');
      rs.onclick = async () => { await restore(t); refresh(); };
      del.onclick = async () => { if ((await C.confirmBox({ message: '완전히 삭제할까요?', detail: '필기·녹음도 함께 삭제되고 되살릴 수 없어요.', buttons: ['삭제', '취소'] })) !== 0) return; await purge(t); refresh(); };
      row.append(info, rs, del);
      list.appendChild(row);
    }
  }

  // ----- 목록 보기 (예전 '노타빌리티식', 11/25 다듬음): 왼쪽 = 폴더 나무(끝까지, 접기·펴기) · 오른쪽 = 고른 폴더의 하위 폴더 + 노트 목록 -----
  // 폴더 이름 그대로 보임 ('칸막이·과목' 같은 낱말 없음). 접은 상태는 기억(ls 'nbFold')
  const nbFold = () => ls.get('nbFold', {}) || {};
  function nbView(b) {
    if (V.nbSel && !V.nbSel.startsWith('*') && !V.tree.all[V.nbSel]) V.nbSel = '*all'; // 이름이 바뀌었거나 지운 폴더
    const side = el('div', 'nb-side'), main = el('div', 'nb-main');
    b.append(side, main);
    const go = (key) => { V.nbSel = key; V.q = ''; if (V.qEl) V.qEl.value = ''; paintBody(); };
    const item = (key, label, n, icon) => {
      const it = el('button', 'nb-it row lg' + (V.nbSel === key ? ' on' : ''));
      const nm = el('span', 'nb-nm'); nm.innerHTML = `<svg aria-hidden="true" class="nb-ic"><use href="#${icon}"/></svg>`; nm.append(label);
      it.append(nm, el('small', '', n ? String(n) : ''));
      it.onclick = () => go(key);
      side.appendChild(it);
    };
    item('*all', '모든 노트', V.tree.files.length, 'i-pages');
    item('*recent', '최근', null, 'i-timer');
    item('*fav', '즐겨찾기', V.tree.files.filter((f) => L.meta.fav[f.rel]).length, 'i-star');
    for (const t of allTags()) item('*tag:' + t, '#' + t, V.tree.files.filter((f) => (L.meta.tags[f.rel] || []).includes(t)).length, 'i-file');
    side.appendChild(el('div', 'nb-h', '폴더'));
    const root = V.tree.root;
    const fold = nbFold();
    const sel = V.nbSel;
    // 고른 폴더까지 가는 길은 늘 펴 둠. 그 밖엔: 맨 위 폴더는 펴고 더 깊은 폴더는 접은 채로 시작 (사용자가 바꾸면 그대로)
    const isOpenDir = (d, depth) => (!sel.startsWith('*') && (sel === d.rel || sel.startsWith(d.rel + '/')) && sel !== d.rel) || (fold[d.rel] != null ? !fold[d.rel] : depth === 0);
    const addDir = (d, depth) => {
      const row = el('div', 'nb-dir' + (sel === d.rel ? ' on' : ''));
      row.style.setProperty('--d', depth);
      const open = isOpenDir(d, depth);
      const tw = el('button', 'nb-tw' + (open ? ' open' : '')); tw.type = 'button';
      if (d.dirs.length) { tw.innerHTML = '<svg aria-hidden="true"><use href="#i-next"/></svg>'; tw.setAttribute('aria-label', open ? '접기' : '펴기'); tw.onclick = (e) => { e.stopPropagation(); const f = nbFold(); f[d.rel] = open; ls.set('nbFold', f); if (open && sel.startsWith(d.rel + '/')) V.nbSel = d.rel; paintBody(); }; }
      else tw.disabled = true;
      const nm = el('button', 'nb-dn'); nm.type = 'button';
      const icn = icNode(d, 18);
      // 폴더 색(꾸미기·색 바꾸기에서 고른 색, 없으면 이름으로 정해진 기본색)을 아이콘에 — 표지 보기의 폴더 색과 같음
      if (icn) { icn.classList.add('nb-ic'); nm.appendChild(icn); } else nm.insertAdjacentHTML('afterbegin', '<svg aria-hidden="true" class="nb-ic nb-fc"><use href="#i-open"/></svg>');
      nm.style.setProperty('--fc', folderColor(d));
      nm.append(noTr(el('span', '', d.name)));
      nm.onclick = () => go(d.rel);
      row.append(tw, nm, el('small', 'nb-n', d.n ? String(d.n) : ''), moreBtn(() => folderMenu(d)));
      row.dataset.drop = d.rel; // 노트·폴더를 끌어다 놓기
      pressDrag(row, { rel: d.rel, dir: true }, () => folderMenu(d));
      side.appendChild(row);
      if (open) for (const c of [...d.dirs].sort(byName)) addDir(c, depth + 1);
    };
    for (const dv of [...root.dirs].sort(byName)) addDir(dv, 0);
    if (!root.dirs.length) side.appendChild(el('p', 'nb-none', '폴더가 없어요. [새 폴더…]로 만들어 보세요.'));
    if (root.files.length) item('*root', '폴더 밖 노트', root.files.length, 'i-file');
    side.appendChild(el('div', 'nb-h', ''));
    item('*trash', '휴지통', L.meta.trash.length, 'i-trash');
    // 오른쪽
    if (V.nbSel === '*trash') return trashView(main);
    const top = el('div', 'nb-top');
    const cur = !sel.startsWith('*') ? V.tree.all[sel] : null;
    if (V.q) top.appendChild(el('b', '', `'${V.q.trim()}' 찾은 노트`));
    else if (cur) {
      // 지금 폴더까지의 길 — 누르면 그 폴더로
      const cr = el('div', 'nb-crumbs');
      const segs = sel.split('/');
      segs.forEach((nm0, i) => {
        const rel = segs.slice(0, i + 1).join('/');
        if (i) cr.appendChild(el('span', 'nb-sep', '›'));
        const bt = noTr(el('button', i === segs.length - 1 ? 'on' : '', nm0)); bt.type = 'button'; bt.onclick = () => go(rel);
        cr.appendChild(bt);
      });
      top.appendChild(cr);
    } else top.appendChild(el('b', '', sel === '*all' ? '모든 노트' : sel === '*fav' ? '즐겨찾기' : sel === '*recent' ? '최근' : sel === '*root' ? '폴더 밖 노트' : '#' + sel.slice(5)));
    if (sel !== '*recent') top.appendChild(sortBtn());
    if ((V.nbSel === '*all' || cur) && !V.q) seasonBanner(main); // 목록 보기에선 폴더를 골라도 배너가 나옴
    main.appendChild(top);
    nowStrip(main);
    if (sel === '*all' && !V.q) storageBanner(main);
    let files;
    if (V.q) files = V.tree.files.filter(matchQ);
    else if (sel === '*all') files = [...V.tree.files];
    else if (sel === '*fav') files = V.tree.files.filter((f) => L.meta.fav[f.rel]);
    else if (sel === '*recent') files = V.tree.files.filter((f) => L.meta.opened[f.rel]).sort((a, c) => L.meta.opened[c.rel] - L.meta.opened[a.rel]).slice(0, 40);
    else if (sel === '*root') files = [...root.files];
    else if (sel.startsWith('*tag:')) files = V.tree.files.filter((f) => (L.meta.tags[f.rel] || []).includes(sel.slice(5)));
    else files = [...cur.files]; // 이 폴더에 바로 든 노트만 — 하위 폴더는 위에 줄로 보이고, 눌러서 들어감 (예전엔 깊은 폴더의 노트가 한데 섞였음)
    if (sel !== '*recent') files.sort(sorter());
    const list = el('div', 'lib-list');
    main.appendChild(list);
    const subs = cur && !V.q ? [...cur.dirs].sort(byName) : [];
    for (const d of subs) {
      const row = el('div', 'lib-row nb-folder row');
      const ic = el('span', 'nb-fi'); ic.style.setProperty('--fc', folderColor(d)); const icn = icNode(d, 26); if (icn) ic.appendChild(icn); else ic.innerHTML = '<svg aria-hidden="true"><use href="#i-open"/></svg>';
      const info = el('div', 'lib-ri'); info.append(noTr(el('b', '', d.name)), el('small', '', d.n ? `노트 ${d.n}개` : '비어 있음'));
      const chev = el('i', 'nb-go'); chev.innerHTML = '<svg aria-hidden="true"><use href="#i-next"/></svg>';
      row.append(ic, info, moreBtn(() => folderMenu(d)), chev);
      row.dataset.drop = d.rel;
      pressDrag(row, { rel: d.rel, dir: true }, () => folderMenu(d));
      row.onclick = (e) => { if (e.target.closest('.lib-more')) return; if (V.select) return; go(d.rel); };
      list.appendChild(row);
    }
    if (!files.length && !subs.length) list.appendChild(el('div', 'lib-empty', V.q ? '찾은 노트가 없어요' : cur ? '이 폴더는 비어 있어요. [새 노트]나 [가져오기]로 채워 보세요.' : '노트가 없어요'));
    for (const f of files) list.appendChild(noteRow(f, cur && !V.q ? '' : (f.dir.rel ? f.dir.rel.split('/').join(' › ') : '')));  // (12/07 깔끔하게) 폴더 밖 노트에는 자리 글을 안 붙임 — 줄마다 '· 폴더 밖'이 되풀이되어 지저분했음
  }
  function noteRow(f, where) {
    const row = el('div', 'lib-row nb-note row');
    const img = el('img', 'nb-th'); img.alt = '';
    const info = el('div', 'lib-ri');
    const nmB = noTr(el('b', '', f.name)); if (L.meta.fav[f.rel]) nmB.insertAdjacentHTML('afterbegin', '<svg aria-hidden="true" class="nb-star"><use href="#i-star"/></svg>');
    if (docColor(f)) { const dot = el('i', 'lib-dot'); dot.style.background = docColor(f); nmB.prepend(dot); }
    info.append(nmB, el('small', '', [fmtDate(f.mtime), where, ...(L.meta.tags[f.rel] || []).map((t) => '#' + t)].filter(Boolean).join(' · ')));
    row.append(img, info, moreBtn(() => docMenu(f)));
    if (isOpen(f.path) && !V.openGone) { row.classList.add('is-open'); info.appendChild(el('i', 'lib-open-tag tag', '열림')); }
    pressDrag(row, { rel: f.rel }, () => docMenu(f));
    row.onclick = (e) => { if (e.target.closest('.lib-more')) return; if (V.select) return toggleSel(row, { rel: f.rel }); openDoc(f); };
    markSel(row, f.rel);
    thumb(f, img);
    return row;
  }

  window.__iosLib = { inkuDialog, open, close: (f) => close(f === undefined ? true : f), back: () => close(), hasDoc, refresh, meta, scan, moveItem, toTrash, restore, purge, loopRoots, cleanLoops, emptyTrash, storageInfo, freePath, safeName, setMode, V, setIcon, setDocColor, setSort, curSort, lookMenu, folderLook, pickFolder: (title, start) => pickFolder(V.tree, title, null, start), tree: () => V.tree, importSheet, show, openFile: (abs) => openDoc({ path: abs, rel: C.rel(abs) }) };
})();
