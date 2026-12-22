// 수업 PDF 아이패드 앱: 맥·윈도우 앱의 window.native(일렉트론) 자리를 아이패드용으로 채움
// - 파일: 앱 문서 폴더(파일 앱 → 나의 iPad → 수업 PDF)의 PDF, 판서는 그 안 .classpdf/
// - 동기화: 고른 iCloud Drive 폴더의 "ClassPDF 동기화" (맥 앱과 같은 형식·같은 병합 규칙)
// - 인쇄·내보내기: 공유 시트(에어프린트·파일에 저장·에어드롭)
// - 손가락은 넘기기·확대, 펜슬로 쓰기 (설정에서 손가락으로도 쓰기)
(function () {
  'use strict';
  const Cap = window.Capacitor;
  const P = Cap && Cap.Plugins && Cap.Plugins.ClassPDF;
  const toUrl = (p) => (Cap && Cap.convertFileSrc ? Cap.convertFileSrc(p) : 'file://' + p);
  const SM = () => window.SyncMerge;
  const H = (s) => SM().hashOf(String(s));
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  document.documentElement.classList.add('ios');
  // 하드웨어 키보드를 쓰면(글 칸 밖에서 키를 누르면) 키 안내를 보임 — 화면 키보드로 글 칸에 쓰는 건 셈하지 않음
  document.addEventListener('keydown', (e) => { const t = e.target; if (!(t && t.closest && t.closest('input, textarea, [contenteditable="true"], [contenteditable=""]'))) document.documentElement.classList.add('kbd-used'); }, true);

  // ---------- 진단 로그 (설정 › 정보 › 진단 정보 내보내기) ----------
  // 아이패드엔 맥 main.log 같은 파일 로그가 없음(Swift dlog 는 Debug 빌드 콘솔에만) → 화면 쪽 경고·오류를 최근 400줄만 메모리에 모아 둠
  const diagLog = [];
  // 11/25: 메모리에만 두면 앱을 끄거나 내보내기를 늦게 하면 사라짐('진단을 보냈는데 정작 그 순간 기록이 없음') →
  // 이번 실행의 기록을 파일로도 이어 씀: iCloud Drive › 잉크오버 › 진단 (맥에서도 바로 보임), iCloud 가 안 되면 문서 폴더 .classpdf/diag
  // 30초마다, 경고(⚠︎)가 생기면 3초 뒤. 한 실행에 4000줄까지. 2주 지난 기록 파일은 지움
  const runLog = [];
  const runStamp = (() => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; })();
  let runTimer = 0, runDue = 0, runDir = null, runLocal = null, runHead = null, runBusy = false, runDirty = false;
  let runLast = 0;
  async function runFlush() {
    runTimer = 0; runDue = 0;
    if (runBusy) { runDirty = true; return; }
    if (Date.now() - runLast < 5000) { runSoon(5000 - (Date.now() - runLast)); return; } // 너무 자주 쓰지 않게
    runLast = Date.now();
    runBusy = true; runDirty = false;
    try {
      await ready;
      if (runDir === null) {
        runDir = '';
        // 앱 문서 폴더에 늘 쓰고(맥에 연결하면 바로 꺼낼 수 있음), iCloud 가 되면 거기에도 (맥 iCloud 로 옴 — 동기화가 늦을 수 있음)
        runLocal = `${DOCS}/.classpdf/diag`;
        await P.mkdir({ path: runLocal }).catch(() => {});
        const ic = P.icloudDir ? await P.icloudDir().catch(() => null) : null;
        const base = ic && ic.path ? `${ic.path}/진단` : runLocal;
        if (base !== runLocal) await P.mkdir({ path: base }).catch(() => {});
        runDir = base;
        // 2주 지난 기록 지우기
        for (const d of new Set([runLocal, base])) {
          try {
            const ls0 = await P.listDir({ path: d });
            const cut = Date.now() - 14 * 864e5;
            for (const f of (ls0 && ls0.files) || []) {
              const m = /진단-(\d{4})(\d{2})(\d{2})-/.exec(f.name || '');
              if (m && new Date(+m[1], +m[2] - 1, +m[3]).getTime() < cut) await P.remove({ path: `${d}/${f.name}` }).catch(() => {});
            }
          } catch {}
        }
      }
      if (!runDir) return;
      if (!runHead) {
        const info = P.appInfo ? await P.appInfo().catch(() => null) : null;
        runHead = ['잉크오버 진단 기록 (아이패드 · 자동 저장)', `시작: ${new Date().toISOString()}`, ...Object.entries(info || {}).map(([k, v]) => `${k}: ${v}`), `화면: ${screen.width}x${screen.height} @${window.devicePixelRatio}`, '----'];
      }
      const text = runHead.concat(runLog, ['']).join('\n');
      await P.writeText({ path: `${runLocal}/잉크오버-진단-${runStamp}.txt`, text }).catch(() => {});
      if (runDir !== runLocal) await P.writeText({ path: `${runDir}/잉크오버-진단-${runStamp}.txt`, text }).catch(() => {});
    } catch {} finally {
      runBusy = false;
      if (runDirty) runSoon(3000);
    }
  }
  function runSoon(ms) {
    const due = Date.now() + ms;
    if (runTimer && runDue <= due) return;
    clearTimeout(runTimer);
    runDue = due;
    runTimer = setTimeout(runFlush, ms);
  }
  addEventListener('pagehide', () => { if (runLog.length) { runLast = 0; runFlush(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && runLog.length) { runLast = 0; runFlush(); } }); // 앱을 내릴 때 바로
  const dl = (kind, a) => {
    try {
      const t = a.map((v) => (v instanceof Error ? (v.stack || v.message) : typeof v === 'string' ? v : (() => { try { return JSON.stringify(v); } catch { return String(v); } })())).join(' ');
      const line = `[${new Date().toISOString()}] ${kind} ${t.slice(0, 2000)}`;
      diagLog.push(line);
      if (diagLog.length > 400) diagLog.splice(0, diagLog.length - 400);
      runLog.push(line);
      if (runLog.length > 4000) runLog.splice(0, runLog.length - 4000);
      runSoon(t.includes('⚠') ? 3000 : kind !== 'note' ? 10000 : 30000);
    } catch {}
  };
  for (const k of ['warn', 'error']) { const f = console[k]; console[k] = function (...a) { dl(k, a); return f.apply(this, a); }; }
  window.addEventListener('error', (e) => dl('onerror', [e.message, (e.filename || '').split('/').pop() + ':' + e.lineno, e.error || '']));
  window.addEventListener('unhandledrejection', (e) => dl('unhandledrejection', [e.reason]));
  dl('start', [navigator.userAgent]);
  window.__diagLog = (t) => dl('note', [t]);

  // ---------- 경로 ----------
  let DOCS = '', CACHE = '';
  const ready = (async () => {
    if (!P) return;
    const r = await P.paths();
    DOCS = r.docs; CACHE = r.cache;
    await P.mkdir({ path: DOCS + '/PDF' }).catch(() => {});
    await P.mkdir({ path: DOCS + '/.classpdf/annotations' }).catch(() => {});
  })();
  // 앱을 다시 깔면 문서 폴더 경로가 바뀌어서, 저장은 문서 폴더 기준 상대 경로로
  const rel = (p) => (DOCS && p.startsWith(DOCS + '/') ? p.slice(DOCS.length + 1) : p);
  const abs = (r) => (r.startsWith('/') ? r : DOCS + '/' + r);
  const tcPath = (p) => `${DOCS}/.classpdf/textcache/${H(rel(p))}.json`;
  const annPath = (p) => `${DOCS}/.classpdf/annotations/${H(rel(p))}.json`;
  const tcDir = (p) => `${DOCS}/.classpdf/textcache/${H(rel(p))}`;
  const TC_N = 25; // 조각 하나에 쪽 수
  const tcShard = (k) => { const m = /^(b?)(\d+)$/.exec(k); return m ? `${m[1] || 'c'}${Math.floor(+m[2] / TC_N)}` : 'x'; };
  const tcMem = new Map(), tcQ = new Map(); // 문서 → { sig, data } · 문서별 쓰기 줄
  async function tcSig(p) { const st = await P.stat({ path: p }); return st && st.exists !== false ? `${st.size}:${Math.round(st.mtime)}` : null; }
  async function tcLoad(p) {
    await ready;
    const sig = await tcSig(p);
    if (!sig) return null;
    const m0 = tcMem.get(p);
    if (m0 && m0.sig === sig) return m0;
    const m = { sig, data: {} };
    const dir = tcDir(p);
    const meta = await readJson(`${dir}/meta.json`).catch(() => null);
    if (meta && meta !== 'pending' && meta.sig === sig) {
      let items = []; try { items = (await P.list({ path: dir })).items || []; } catch {}
      for (const it of items) {
        if (it.dir || !/\.json$/.test(it.name)) continue;
        const j = await readJson(`${dir}/${it.name}`).catch(() => null);
        if (j && j !== 'pending' && j.pages) Object.assign(m.data, j.pages);
      }
    } else {
      // 예전 한 파일 저장본: 작으면 옮겨 오고, 크면(꺼짐의 원인) 읽지 않고 버림
      const old = tcPath(p);
      const st = await P.stat({ path: old }).catch(() => null);
      if (st && st.exists !== false && st.size) {
        if (st.size < 6e6) { const j = await readJson(old).catch(() => null); if (j && j !== 'pending' && j.sig === sig && j.pages) Object.assign(m.data, j.pages); }
        await P.remove({ path: old }).catch(() => {});
      }
      await P.remove({ path: dir }).catch(() => {}); // 파일이 바뀌었으면 옛 조각은 버림
      if (Object.keys(m.data).length) await tcWrite(p, m, Object.keys(m.data));
    }
    tcMem.clear(); // 메모리엔 문서 하나만
    tcMem.set(p, m);
    return m;
  }
  async function tcWrite(p, m, keys) {
    const dir = tcDir(p);
    await P.mkdir({ path: dir }).catch(() => {});
    const shards = new Set(keys.map(tcShard));
    for (const sh of shards) {
      const pages = {};
      for (const k of Object.keys(m.data)) if (tcShard(k) === sh) pages[k] = m.data[k];
      await writeText(`${dir}/${sh}.json`, JSON.stringify({ pages }));
    }
    await writeText(`${dir}/meta.json`, JSON.stringify({ sig: m.sig, n: TC_N }));
  }
  async function tcPut(p, pages) {
    const m = await tcLoad(p);
    if (!m) return false;
    const keys = Object.keys(pages || {});
    if (!keys.length) return true;
    Object.assign(m.data, pages);
    await tcWrite(p, m, keys);
    return true;
  }
  const base = (p) => p.split('/').pop();
  const dirOf = (p) => p.slice(0, p.lastIndexOf('/'));

  // ---------- 파일 도우미 ----------
  async function readText(p) { const r = await P.readText({ path: p }); if (r.pending) return 'pending'; if (r.missing) return null; return r.text; }
  async function readJson(p) { const t = await readText(p).catch(() => null); if (t === 'pending') return 'pending'; if (!t) return null; try { return JSON.parse(t); } catch { return null; } }
  const writeText = (p, text) => P.writeText({ path: p, text });
  const writeJson = (p, v) => writeText(p, JSON.stringify(v));
  function b64(bytes) {
    let s = '';
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  async function writeBytes(p, bytes, append = false) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    // 큰 파일은 4MB씩 나눠서 (다리 하나로 한꺼번에 넘기면 느리고 메모리를 많이 씀)
    const N = 4 << 20;
    const put = async (q, app) => { for (let i = 0; i < Math.max(1, u.length); i += N) await P.writeBase64({ path: q, data: b64(u.subarray(i, i + N)), append: app || i > 0 }); };
    // 덧붙이기(녹음 조각)이거나 옛 앱(replaceFile 없음)이면 그 자리에 바로
    if (append || !P.replaceFile) return put(p, append);
    // 원본에 바로 쓰다 중간에 끊기면 PDF 가 잘림 → 옆 '.saving' 에 다 쓰고 끝나면 바꿔 끼움
    const tmp = p + '.saving';
    try { await put(tmp, false); await P.replaceFile({ from: tmp, to: p }); }
    catch (e) { P.remove({ path: tmp }).catch(() => {}); throw e; }
  }
  async function readBytes(p) {
    const r = await fetch(toUrl(p));
    if (!r.ok) throw new Error('파일을 못 읽었어요');
    return new Uint8Array(await r.arrayBuffer());
  }
  async function listPdfs() {
    const out = [];
    const walk = async (d, depth) => {
      let items = [];
      try { items = (await P.list({ path: d })).items || []; } catch { return; }
      for (const it of items) {
        if (it.name.startsWith('.')) continue;
        const p = d + '/' + it.name;
        if (it.dir) { if (depth < 4) await walk(p, depth + 1); }
        else if (/\.pdf$/i.test(it.name)) out.push({ path: p, name: it.name, size: it.size, mtime: it.mtime });
      }
    };
    await walk(DOCS, 0);
    return out;
  }

  // ---------- 고르기 창·확인 창 (작은 HTML) ----------
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function confirmBox(opts = {}) {
    return new Promise((resolve) => {
      // 창 모양은 ui.css .dlg 한 벌 (폭 600 아래에선 아래 시트 — ios.css)
      const bg = el('div', 'ios-modal');
      const box = el('div', 'ios-box dlg w420');
      const h = el('div', 'dlg-h'); h.appendChild(el('b', '', opts.message || '')); box.appendChild(h);
      if (opts.detail) { const bd = el('div', 'dlg-b'); bd.appendChild(el('p', '', opts.detail)); box.appendChild(bd); }
      const row = el('div', 'ios-btns dlg-f');
      (opts.buttons || ['확인']).forEach((t, i) => {
        const b = el('button', i === 0 ? 'btn lg filled pri' : 'btn lg', t);
        b.onclick = () => { bg.remove(); resolve(i); };
        row.appendChild(b);
      });
      box.appendChild(row);
      bg.appendChild(box);
      document.body.appendChild(bg);
    });
  }
  // 보관함·가져오기·녹음(ios-library.js, ios-import.js)이 같이 쓰는 도구
  window.__iosCore = {
    P, ready, ls, el, confirmBox, readJson, writeJson, readText, writeText, readBytes, writeBytes, toUrl, H,
    docs: () => DOCS, cache: () => CACHE, rel, abs, annPath, base, dirOf,
    recDirOf: (r) => `${DOCS}/.classpdf/rec/${H(r)}`, // 문서마다 녹음 폴더 (경로 기준 — 옮기면 같이 옮김)
    openPath: (p) => openPath(p),
  };
  async function openLibrary() {
    await ready;
    if (window.__iosLib) return window.__iosLib.open(); // 새 보관함 (ios-library.js)
    const bg = el('div', 'ios-modal');
    const box = el('div', 'ios-box ios-lib dlg w760');
    const head = el('div', 'ios-lib-h dlg-h');
    head.appendChild(el('b', '', '내 PDF'));
    const q = el('input', 'field'); q.placeholder = '이름으로 찾기'; q.type = 'search';
    const imp = el('button', 'btn lg filled pri', '파일 가져오기…');
    const x = el('button', 'btn lg', '닫기');
    head.append(q, imp, x);
    const list = el('div', 'ios-lib-l dlg-b');
    box.append(head, list, el('p', 'ios-hint', '파일 앱 › 나의 iPad › 잉크오버 폴더에 넣은 PDF도 여기 보여요.'));
    bg.appendChild(box);
    document.body.appendChild(bg);
    const close = () => bg.remove();
    x.onclick = close;
    bg.addEventListener('pointerdown', (e) => { if (e.target === bg) close(); });
    imp.onclick = async () => { const r = await P.pickPdfs(); if (r && r.paths && r.paths.length) { close(); openPath(r.paths[0]); } };
    const all = (await listPdfs()).sort((a, b) => b.mtime - a.mtime);
    const paint = () => {
      list.replaceChildren();
      const k = q.value.trim().toLowerCase();
      const items = all.filter((f) => !k || f.name.toLowerCase().includes(k));
      if (!items.length) list.appendChild(el('div', 'ios-empty', all.length ? '찾는 PDF가 없어요' : '아직 PDF가 없어요. [파일 가져오기…]를 눌러 주세요.'));
      for (const f of items) {
        const b = el('button', 'ios-it row lg');
        b.append(el('b', '', f.name.replace(/\.pdf$/i, '')), el('small', '', `${rel(dirOf(f.path)) === dirOf(f.path) ? '' : rel(dirOf(f.path)) + ' · '}${new Date(f.mtime).toLocaleDateString((window.__loc || 'ko-KR'))} · ${(f.size / 1048576).toFixed(1)}MB`));
        b.onclick = () => { close(); openPath(f.path); };
        list.appendChild(b);
      }
    };
    q.oninput = paint;
    paint();
  }
  function openPath(p) { if (window.__app && window.__app.openPath) window.__app.openPath(p); else pendingOpen = p; }
  let pendingOpen = null;

  // ---------- 판서 동기화 (맥 앱 sync.js 와 같은 형식) ----------
  const SUB = 'ClassPDF 동기화';
  const sync = {
    cfg: Object.assign({ enabled: false, deviceId: null }, ls.get('iosSync', {})),
    folder: null, // 고른 폴더 경로
    keyOf: new Map(), gen: new Map(), pre: new Map(), seen: new Map(), timers: new Map(), busy: new Map(),
    status: { last: null, lastError: null, docs: 0 },
    listeners: [],
  };
  if (!sync.cfg.deviceId) { sync.cfg.deviceId = (document.documentElement.classList.contains('android') ? 'android-' : 'ipad-') + Math.random().toString(36).slice(2, 10); ls.set('iosSync', sync.cfg); }
  const syncRoot = () => (sync.folder ? (base(sync.folder) === SUB ? sync.folder : sync.folder + '/' + SUB) : null);
  const syncActive = () => !!(sync.cfg.enabled && syncRoot());
  const baseFile = (key, p) => `${DOCS}/.classpdf/sync-base/${key}-${H(rel(p)).slice(0, 12)}.json`;
  // 안드로이드(11/17): 고른 폴더는 'saf:' 가짜 경로 → 화면에는 폴더 이름(label)으로
  const ANDROID = document.documentElement.classList.contains('android');
  const syncInfo = () => ({ enabled: !!sync.cfg.enabled, dir: sync.folder, root: syncRoot(), label: sync.folder && sync.name ? `${sync.name} › ${SUB}` : null, deviceId: sync.cfg.deviceId, candidates: [], ios: !ANDROID, android: ANDROID, ...sync.status });
  ready.then(async () => { try { const r = await P.syncFolder(); sync.folder = r.path || null; sync.name = r.name || null; } catch {} startPoll(); });

  async function docKey(p, local) {
    if (local && local.syncKey) return local.syncKey;
    if (sync.keyOf.has(p)) return sync.keyOf.get(p);
    const { fp } = await P.fingerprint({ path: p });
    if (!fp) return null;
    const a = await readJson(`${syncRoot()}/alias/${fp}.json`);
    return a && a !== 'pending' && a.key ? a.key : fp;
  }
  async function syncDoc(p, reason) {
    if (!syncActive() || !p) return null;
    const prev = sync.busy.get(p);
    if (prev) await prev.catch(() => {});
    // 같은 문서의 판서 저장과 차례를 맞춤 (11/25 검토): 동기화가 읽은 뒤 저장된 새 획을 옛 판으로 덮어써 잃던 것.
    // 앞의 저장이 끝난 뒤 읽고, 동기화 도중에 온 저장은 이것이 끝난 뒤(syncGen 으로 합쳐) 씀
    const prevQ = annQ.get(p);
    const job = (async () => {
      if (prevQ) await prevQ.catch(() => {});
      try {
        const local = await readJson(annPath(p));
        const { fp } = await P.fingerprint({ path: p });
        if (!fp) return null;
        const key = await docKey(p, local);
        sync.keyOf.set(p, key);
        const rf = `${syncRoot()}/docs/${key}.json`;
        const remote = await readJson(rf);
        if (remote === 'pending') return null;
        const b = local ? await readJson(baseFile(key, p)) : null;
        const lp = (local && local.pages) || [], rp = (remote && remote.pages) || [];
        if (!lp.length && !rp.length) return null;
        const m = SM().mergePages(lp, rp, b && b !== 'pending' ? b.pages : null);
        const pageCount = Math.max((local && local.pageCount) || 0, (remote && remote.pageCount) || 0, m.pages.length);
        if (m.changedRemote || !remote) await writeJson(rf, { version: 1, key, name: base(p), pageCount, updatedAt: Date.now(), device: sync.cfg.deviceId, pages: m.pages });
        try { sync.seen.set(key, (await P.stat({ path: rf })).mtime); } catch {}
        let out = null;
        if (m.changedLocal || !local || local.syncKey !== key) {
          if (m.changedLocal) { sync.pre.set(p, lp); sync.gen.set(p, (sync.gen.get(p) || 0) + 1); }
          await writeJson(annPath(p), { ...(local || { version: 1, pageCount }), pages: m.pages, syncKey: key, syncedAt: Date.now(), syncGen: sync.gen.get(p) || 0 });
          if (m.changedLocal) out = m.pages;
        }
        await writeJson(baseFile(key, p), { key, at: Date.now(), pages: SM().baseOf(m.pages) });
        const ap = `${syncRoot()}/alias/${fp}.json`;
        if (!(await P.stat({ path: ap })).exists) await writeJson(ap, { key, name: base(p) });
        sync.status.last = Date.now(); sync.status.lastError = null;
        return out;
      } catch (err) { sync.status.lastError = String(err && err.message || err); return null; }
    })();
    sync.busy.set(p, job);
    annQ.set(p, job);
    job.then(() => { if (annQ.get(p) === job) annQ.delete(p); }, () => { if (annQ.get(p) === job) annQ.delete(p); });
    try { return await job; } finally { if (sync.busy.get(p) === job) sync.busy.delete(p); }
  }
  const notify = (p, pages) => { for (const cb of sync.listeners) { try { cb(p, pages, sync.gen.get(p) || 0); } catch (e) { console.error(e); } } };
  let openDoc = null; // 지금 연 PDF
  function syncSaved(p) {
    if (!syncActive()) return;
    clearTimeout(sync.timers.get(p));
    sync.timers.set(p, setTimeout(async () => { sync.timers.delete(p); const pages = await syncDoc(p, 'save'); if (pages) notify(p, pages); }, 2000));
  }
  let pollT = 0;
  function startPoll() {
    clearInterval(pollT);
    if (!syncActive()) return;
    pollT = setInterval(async () => {
      const p = openDoc;
      if (!p || document.hidden) return;
      const key = sync.keyOf.get(p);
      if (!key) { const pages = await syncDoc(p, 'poll-first'); if (pages) notify(p, pages); return; }
      let m = 0;
      try { m = (await P.stat({ path: `${syncRoot()}/docs/${key}.json` })).mtime; } catch { return; }
      if (m && m !== sync.seen.get(key)) { const pages = await syncDoc(p, 'poll'); if (pages) notify(p, pages); }
    }, 15000);
  }
  // 화면 안 꺼짐(keepAwake)은 수업 모드 동안만. 앱이 뒤로 가면 풀고(가방 속 배터리), 돌아올 때 수업 모드면 다시 켬
  let classAwake = false, roomAwake = false; // (12/11) 실시간 수업 방에 있는 동안도 (손대지 않고 듣기만 하면 화면이 꺼져 수업이 끊겼음)
  document.addEventListener('visibilitychange', () => { if (P) P.keepAwake({ on: !document.hidden && (classAwake || roomAwake) }).catch(() => {}); }); // 브라우저(학생 웹 참여)엔 P 가 없음
  document.addEventListener('visibilitychange', () => { if (!document.hidden && openDoc && syncActive()) syncDoc(openDoc, 'resume').then((pages) => { if (pages) notify(openDoc, pages); }); });

  // ---------- 녹화 파일 ----------
  const recs = new Map();
  const pad2 = (n) => String(n).padStart(2, '0');
  async function recDir(now = new Date()) { const d = `${DOCS}/수업 녹화/${now.getFullYear()}-${pad2(now.getMonth() + 1)}/${pad2(now.getMonth() + 1)}.${pad2(now.getDate())}`; await P.mkdir({ path: d }); return d; }

  // ---------- window.native ----------
  let docTempLast = '';
  const annQ = new Map(); // 경로 → 진행 중인 판서 저장 (차례 지키기)
  const impl = {
    platform: 'ios',
    // PDF 쪽을 네이티브(CoreGraphics, 화면 스레드 밖)로 그려 JPEG 로 — 맥 앱의 '맥 기본 엔진' 자리 (viewer.mjs nativeRender)
    async nativeRender(job) { // rstat: 쪽 그림 시간 (점검 기록)
      const c = job.crop;
      const tR = performance.now();
      const r = await P.renderPage({ path: job.path, page: job.page, w: job.w, q: job.q || 0.9, id: job.id || '', low: job.pri === 'lo', ...(c ? { cx: c.x, cy: c.y, cw: c.w, ch: c.h } : {}) });
      if (r && r.path) { const ms = performance.now() - tR; const R = window.rstat || (window.rstat = { n: 0, sum: 0, max: 0 }); R.n++; R.sum += ms; R.max = Math.max(R.max, ms); }
      if (!r || !r.path) return r && r.cancelled ? { cancelled: true } : null;
      const res = await fetch(toUrl(r.path));
      if (!res.ok) return null;
      return { bytes: new Uint8Array(await res.arrayBuffer()), w: r.w, h: r.h };
    },
    cropRender: true, // nativeRender 가 crop{x,y,w,h} 을 받음 (크게 확대했을 때 보이는 칸만 — viewer.mjs ensureTile)
    // 네이티브 문서 화면 (DocView.swift, nativedoc.mjs): 쪽 그림·스크롤·확대는 iOS 가, 판서는 명령으로
    async docPing() { try { const r = await P.inkPing(); return !!(r && r.doc) && !ls.get('ndocOff', false); } catch { return false; } },
    docSet: (o) => P.docSet(o),
    // 쪽을 돌리거나 지우는 등 고쳐서 디스크 파일과 달라진 문서: 임시 파일로 써서 네이티브가 그것을 그리게
    async docTemp(bytes, ver) {
      await ready;
      const dir = `${CACHE}/ndoc`;
      await P.mkdir({ path: dir }).catch(() => {});
      const p = `${dir}/v${ver}-${Date.now() % 1e6}.pdf`;
      await writeBytes(p, bytes);
      if (docTempLast && docTempLast !== p) P.remove({ path: docTempLast }).catch(() => {});
      docTempLast = p;
      return p;
    },
    docInk: (o) => P.docInk(o),
    docImage: (o) => P.docImage(o),
    docView: (o) => P.docView(o),
    docGate: (o) => P.docGate(o),
    docVisible: (o) => P.docVisible(o),
    nativeCancel(ids) { if (ids && ids.length) P.renderCancel({ ids }).catch(() => {}); },
    async getInitialPath() {
      // 지난번에 보던 PDF 로 시작
      await ready;
      const r = ls.get('iosLast', null);
      if (r) { const p = abs(r); try { if ((await P.stat({ path: p })).exists) return p; } catch {} }
      return null;
    },
    async openDialogMulti() { return openLibrary(); },
    async openPdfDialog() { await ready; const r = await P.pickPdfs(); return r && r.paths ? r.paths : []; },
    async openPaths(paths) { if (paths && paths[0]) openPath(paths[0]); return true; },
    async readFile(p) { await ready; return readBytes(p); },
    // 전문가용 메모리 보기: 앱 전체(iOS 가 재는 값) · 더 쓸 수 있는 양 — 웹 화면(WebContent)은 따로 프로세스라 앱 값에 안 들어감
    // 글자 인식 (Vision): 맥 ocrPages 와 같은 모양 — 쪽마다 [{str,x,y,w,h,conf}]
    async ocrPages(pngs) {
      await ready;
      if (!P.ocrImage) return { error: '이 버전에선 글자 인식이 없어요 (앱 업데이트 필요)' };
      const out = [];
      for (const b of pngs) { const r = await P.ocrImage({ data: b64(b instanceof Uint8Array ? b : new Uint8Array(b)) }).catch((e) => ({ error: String(e && e.message || e) })); if (r.error) return r; out.push(r.items || []); }
      return out;
    },
    // (12/07 속도) PDF 쪽·띠를 네이티브가 바로 그려 글자 인식 — 그림을 웹과 주고받지 않음. 옛 앱(플러그인에 없음)이면 null → 예전 길
    async ocrPdfPage(job) {
      await ready;
      if (!P.ocrPdfPage) return null;
      return P.ocrPdfPage(job).catch((e) => ({ error: String(e && e.message || e) }));
    },
    // (12/13) 문제 찾기 — 번호 찾기 모델로 빈칸 채우기 (NumFill.swift). 옛 앱·모델 없는 앱이면 null / { ok:false }
    async numFill(job) {
      await ready;
      if (!P.numFill) return null;
      return P.numFill(job).catch((e) => ({ error: String(e && e.message || e) }));
    },
    // 전문가용 '필기 지연' (promode.mjs): 네이티브가 잰 최근 50획
    async inkStats() { if (!P || !P.inkStats) return null; return P.inkStats().catch(() => null); },
    async memUsage() { await ready; if (!P.memInfo) return null; const r = await P.memInfo().catch(() => null); return r ? { totalMB: r.appMB, availMB: r.availMB, deviceMB: r.totalMB } : null; },
    // 쪽수·쪽 크기·암호 여부를 기기 엔진(CoreGraphics)이 바로 읽음 → pdf.js 를 기다리지 않고 화면부터 (app.mjs openPath)
    // ok:false 면 기기 엔진이 이 파일을 못 여는 것 → 네이티브 문서 화면이 흰 쪽만 보이므로 웹(pdf.js)으로 그림
    // 암호 PDF 풀기 · 쪽 링크 · 바깥 앱으로 주소 열기 (ClassPDFPlugin.swift)
    // 암호 푼 사본 이름 (안드로이드: 기기 엔진이 암호를 못 받아 화면 쪽이 사본을 만듦) — 'X (암호 해제).pdf', 있으면 2·3…
    async unlockName(p) { const b = p.replace(/\.pdf$/i, ''); for (let k = 1; k < 100; k++) { const out = `${b} (암호 해제${k > 1 ? ' ' + k : ''}).pdf`; if (!(await impl.exists(out))) return out; } return `${b} (암호 해제 ${Date.now()}).pdf`; },
    async unlockPdf(p, password) { await ready; if (!P.unlockPdf) return { ok: false, error: '앱 업데이트가 필요해요' }; return P.unlockPdf({ path: p, password }); },
    async pdfLinks(p, page) { await ready; if (!P.pdfLinks) return null; return P.pdfLinks({ path: p, page }); },
    async openUrl(u) { await ready; if (!P.openUrl) return null; const r = await P.openUrl({ url: u }).catch(() => null); return r && r.ok ? true : null; },
    async pdfInfo(p) {
      await ready;
      if (!P.pdfInfo) return null; // 옛 앱 (플러그인에 없음) → pdf.js 로
      const r = await P.pdfInfo({ path: p });
      if (!r || r.pending) return null;
      return r;
    },
    // 문서 열기: 큰 파일(8MB+)은 통째로 읽지 않고, pdf.js 가 필요한 조각만 파일에서 읽음 (국소해부학처럼 수백 MB 책도 메모리 적게·빨리)
    // 조각은 앱 안 파일 주소(capacitor://…/_capacitor_file_/)에 Range 요청으로 — 이진 그대로 와서 base64 를 거치지 않음. 안 되면 플러그인(readBase64)으로
    async openFile(p) {
      await ready;
      const st = await P.stat({ path: p }).catch(() => null);
      if (!st || !st.exists || !(st.size >= (window.__lazyMin ?? 8e6))) return readBytes(p); // (__lazyMin: 시험에서 작은 파일도 조각 읽기로)
      const size = st.size;
      const dec = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
      let rangeOk = true; // Range 요청이 한 번 안 되면 그 뒤론 플러그인으로
      const viaPlugin = async (b, e) => { const r = await P.readBase64({ path: p, offset: b, length: e - b }); if (!r || r.pending) throw new Error('아직 내려받는 중'); return dec(r.data); };
      const viaRange = async (b, e) => {
        const res = await fetch(toUrl(p) + `?r=${b}-${e}`, { headers: { Range: `bytes=${b}-${e - 1}` }, cache: 'no-store' });
        if (res.status === 206) { const u = new Uint8Array(await res.arrayBuffer()); if (u.length !== e - b) throw new Error('range short'); return u; }
        if (res.status === 200) { const u = new Uint8Array(await res.arrayBuffer()); if (u.length === size) { rangeOk = false; return u.slice(b, e); } throw new Error('range 200 size'); }
        throw new Error('range ' + res.status);
      };
      return {
        lazy: true, path: p, length: size, byteLength: size, chunk: 131072,
        async read(b, e) {
          e = Math.min(e, size);
          if (rangeOk) { try { return await viaRange(b, e); } catch (err) { rangeOk = false; console.warn('range fetch → plugin', err && err.message); } }
          return viaPlugin(b, e);
        },
        all: () => readBytes(p),
      };
    },
    async writeFile(p, bytes, o) {
      await ready;
      await writeBytes(p, bytes);
      // 내보내기·인쇄용으로 만든 파일은 바로 공유 시트 (인쇄·파일에 저장·에어드롭). quiet: 아직 띄우지 않음 — 부르는 쪽이 확인한 뒤 exportDone 으로
      if (!(o && o.quiet) && p.startsWith(DOCS + '/내보내기/')) P.share({ path: p }).catch(() => {});
      return true;
    },
    // 내보낸 파일을 다 확인한 뒤: 공유 시트 (export.mjs exportByAppend 가 부름)
    async exportDone(p) { await ready; if (p.startsWith(DOCS + '/내보내기/')) P.share({ path: p }).catch(() => {}); return true; },
    // 내보내기 빠른 길 (맥의 export-append 와 같은 일): 원본을 복사하고(같은 저장소면 iOS 가 바로 복제) 그 끝에 필기 구역만 이어 씀
    // — 수백 MB 책도 통째로 읽어 왔다가 다시 써 보내지 않음. size: 덧붙일 구역을 계산할 때의 원본 길이 (그사이 바뀌었으면 그만둠)
    // 공유 시트는 여기서 띄우지 않음 — 부르는 쪽이 결과를 기기 엔진으로 열어 본 뒤 exportDone 으로
    async exportAppend(src, target, bytes, size) {
      await ready;
      const st = await P.stat({ path: src });
      if (!st || !st.exists || st.size !== size) throw new Error('원본 파일이 그사이 바뀜');
      await P.copy({ from: src, to: target });
      try { if (bytes && bytes.length) await writeBytes(target, bytes, true); }
      catch (e) { P.remove({ path: target }).catch(() => {}); throw e; }
      return true;
    },
    async exists(p) { await ready; try { return (await P.stat({ path: p })).exists; } catch { return false; } },
    async savePdfDialog(def) { await ready; const n = base(def || '문서.pdf'); await P.mkdir({ path: DOCS + '/내보내기' }); return `${DOCS}/내보내기/${n}`; },
    // 사진·잉크오버 파일 내보내기 (11/25): 내보내기 폴더에 같은 이름이 있으면 덮어씀 (공유 시트로 바로 나감)
    async saveFileDialog(def, ext) { await ready; const n = base(def || ('문서.' + (ext || 'bin'))); await P.mkdir({ path: DOCS + '/내보내기' }); return `${DOCS}/내보내기/${n}`; },
    async appendFile(p, bytes) { await ready; await writeBytes(p, bytes, true); return true; },
    async shareFiles(paths) { await ready; paths = (paths || []).filter(Boolean); if (paths.length) P.share({ path: paths[0], paths }).catch(() => {}); return true; },
    confirm: confirmBox,
    async annLoad(p) {
      await ready;
      openDoc = p;
      ls.set('iosLast', rel(p));
      // 동기화(iCloud 폴더 읽기)는 기다리지 않음 — 먼저 이 기기의 판서로 열고, 다른 기기 것이 합쳐지면 onAnnRemote 로 (예전엔 최대 2.5초 멈춤)
      // 합쳐진 결과가 여는 도중에 와도 app.mjs 가 열린 뒤에 반영함
      if (syncActive()) syncDoc(p, 'open').then((pages) => { if (pages) notify(p, pages); });
      const j = await readJson(annPath(p));
      return j === 'pending' ? null : j;
    },
    annSave(p, data) {
      // 같은 문서의 저장은 차례로 — 먼저 보낸 것이 나중에 끝나 옛 판서가 디스크에 남지 않게
      const run = (annQ.get(p) || Promise.resolve()).catch(() => {}).then(() => impl._annSaveNow(p, data));
      annQ.set(p, run);
      run.then(() => { if (annQ.get(p) === run) annQ.delete(p); }, () => { if (annQ.get(p) === run) annQ.delete(p); });
      return run;
    },
    async _annSaveNow(p, data) {
      await ready;
      // 문서가 옮겨졌거나 휴지통으로 갔으면 옛 자리에 판서 파일을 다시 만들지 않음 (같은 이름 새 문서가 물려받던 것 — 11/25 검토)
      try { const st = await P.stat({ path: p }); if (st && st.exists === false) { console.warn('[ann] 문서가 없어 저장 안 함', p); return true; } } catch {}
      let text = typeof data === 'string' ? data : JSON.stringify(data);
      if (syncActive()) {
        try {
          let d = JSON.parse(text);
          const cur = sync.gen.get(p) || 0;
          let changed = false;
          if (!d.syncKey && sync.keyOf.get(p)) { d.syncKey = sync.keyOf.get(p); changed = true; }
          if ((d.syncGen || 0) < cur && sync.pre.get(p)) {
            const now = await readJson(annPath(p));
            if (now && now !== 'pending') { const m = SM().mergePages(d.pages || [], now.pages || [], SM().baseOf(sync.pre.get(p))); d = { ...d, pages: m.pages, syncGen: cur }; changed = true; notify(p, m.pages); }
          }
          if (changed) text = JSON.stringify(d);
        } catch (e) { console.error(e); }
      }
      await writeText(annPath(p), text);
      syncSaved(p);
      return true;
    },
    onAnnRemote(cb) { sync.listeners.push(cb); },
    // 문서를 옮기거나 버리면 그 경로의 동기화 짝 기억을 지움 (같은 이름 새 문서가 옛 짝을 물려받던 것 — 11/25 검토)
    syncForget(p) { sync.keyOf.delete(p); sync.gen.delete(p); sync.pre.delete(p); return true; },
    // 최근 문서: 보관함 '최근'과 같은 기준 — 연 시각(library.json opened) 순, 연 적 없는 건 그 뒤에 고친 시각 순
    async recentGet() {
      await ready;
      const all = await listPdfs();
      let opened = {};
      try { const m = window.__iosLib && await window.__iosLib.meta(); if (m && m.opened) opened = m.opened; } catch {}
      const at = (f) => opened[rel(f.path)] || 0;
      return all.sort((a, b) => (at(b) - at(a)) || (b.mtime - a.mtime)).slice(0, 30).map((f) => ({ path: f.path, name: f.name }));
    },
    async recentAdd() { return true; },
    async setTitle(t) { document.title = t; },
    async setDirty() {}, async setDocPath(p) { openDoc = p; }, async collectSeen() {},
    // 설정 › 정보 (C5): Swift appInfo {version, build, model, system, systemVersion} — 옛 앱(메서드 없음)이면 null → 줄 숨김
    async appInfo() { if (!P || !P.appInfo) return null; try { return await P.appInfo(); } catch { return null; } },
    // 인앱 결제 (Store.swift, src/store.mjs): 옛 앱·안드로이드(없는 메서드)는 판매 안 함
    async storeInfo(a) { try { return await P.storeInfo(a || {}); } catch { return { available: false }; } },
    storeOwned: () => P.storeOwned(),
    storeBuy: (a) => P.storeBuy(a),
    storeRestore: () => P.storeRestore(),
    requestReview: () => P.requestReview().catch(() => ({ ok: false })),
    // 진단 정보 내보내기 (E1): 앱 정보 + 메모리 + 최근 경고·오류 로그를 .txt 로 → 공유 시트 (파일에 저장·에어드롭·메일)
    async diagExport() {
      await ready;
      const info = await impl.appInfo();
      const mem = P.memInfo ? await P.memInfo().catch(() => null) : null;
      const d = new Date();
      const lines = [
        '잉크오버 진단 정보 (아이패드)',
        `만든 시각: ${d.toISOString()}`,
        ...Object.entries(info || { appInfo: '없음 (옛 앱)' }).map(([k, v]) => `${k}: ${v}`),
        mem ? `메모리: 앱 ${mem.appMB}MB · 더 쓸 수 있음 ${mem.availMB}MB · 기기 ${mem.totalMB}MB` : '',
        `화면: ${screen.width}x${screen.height} @${window.devicePixelRatio}`,
        `동기화: ${syncActive() ? '켜짐' : '꺼짐'}`,
        '',
        `---- 최근 로그 ${diagLog.length}줄 (파일 이름이 들어 있을 수 있어요 — 믿을 만한 사람에게만 보내세요) ----`,
        ...diagLog,
        '',
      ];
      const dir = `${CACHE}/diag`;
      await P.mkdir({ path: dir }).catch(() => {});
      const pad = (n) => String(n).padStart(2, '0');
      const p = `${dir}/수업PDF-진단-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
      await writeText(p, lines.filter((l) => l !== null).join('\n'));
      const btn = document.querySelector('#st-body [data-key=diag]');
      const r = btn ? btn.getBoundingClientRect() : null;
      await P.share({ path: p, ...(r ? { x: r.left + r.width / 2, y: r.bottom } : {}) });
      return { ok: true, path: p };
    },
    async setFullscreen(v) { classAwake = !!v; P.keepAwake({ on: classAwake || roomAwake }).catch(() => {}); return true; }, // 수업 모드 동안만 화면 안 꺼짐
    async setRoomAwake(v) { if (!P) return false; roomAwake = !!v; P.keepAwake({ on: classAwake || roomAwake }).catch(() => {}); return true; }, // 실시간 수업 방에 있는 동안 (브라우저면 false → 화면 쪽이 Wake Lock 으로)
    async classState() {}, async focusSelf() {}, async setThrottle() {},
    async classInkOn() { return true; },
    async classInkDir(ym, md) { await ready; const d = `${DOCS}/수업 판서/${ym}/${md}`; await P.mkdir({ path: d }); return d; },
    async micAccess() { return true; },
    async recStart(meta = {}) {
      await ready;
      const now = new Date();
      const ext = meta.ext === 'webm' ? 'webm' : 'mp4';
      const b0 = String(meta.name || '수업').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
      let p = `${await recDir(now)}/${b0}_${pad2(now.getHours())}${pad2(now.getMinutes())}.${ext}`;
      for (let i = 2; (await P.stat({ path: p })).exists; i++) p = p.replace(/(_\d+)?\.(mp4|webm)$/, `_${i}.$2`);
      const id = String(Date.now());
      recs.set(id, { path: p, bytes: 0, meta, q: Promise.resolve() });
      return { id, path: p };
    },
    async recChunk(id, bytes) { const r = recs.get(id); if (!r) return false; r.q = r.q.catch(() => {}).then(() => writeBytes(r.path, bytes, r.bytes > 0)); r.bytes += bytes.length; await r.q; return r.bytes; }, // (12/11) 한 번 실패해도 줄이 막히지 않게 — 실패는 이번 조각만 오류로
    async recStop(id, info = {}) {
      const r = recs.get(id); if (!r) return null; recs.delete(id); await r.q;
      await writeJson(r.path.replace(/\.(mp4|webm)$/, '.json'), { version: 1, pdf: r.meta.pdf || null, name: r.meta.name || '', startedAt: r.meta.startedAt || null, duration: info.duration || null, chapters: info.chapters || [], mime: r.meta.mime || '' });
      return r.bytes ? { path: r.path, bytes: r.bytes } : null;
    },
    async recList() {
      await ready;
      const out = [];
      const walk = async (d, depth) => {
        let items = []; try { items = (await P.list({ path: d })).items || []; } catch { return; }
        for (const it of items) {
          const p = d + '/' + it.name;
          if (it.dir) { if (depth < 3) await walk(p, depth + 1); }
          else if (/\.(mp4|webm)$/i.test(it.name)) out.push({ path: p, name: it.name, size: it.size, mtime: it.mtime, side: await readJson(p.replace(/\.(mp4|webm)$/i, '.json')).catch(() => null) });
        }
      };
      await walk(`${DOCS}/수업 녹화`, 0);
      return out.sort((a, b) => b.mtime - a.mtime);
    },
    async recReadSide(p) { return readJson(p.replace(/\.(mp4|webm)$/i, '.json')); },
    async recReveal(p) { return P.share({ path: p }); },
    recUrl: (p) => toUrl(p),
    // 녹음 + 필기 (noterec.mjs): 문서마다 .classpdf/rec/<경로해시>/ 에 소리 파일 + index.json
    async noteRecList(p) { await ready; const j = await readJson(`${window.__iosCore.recDirOf(rel(p))}/index.json`); return j && j !== 'pending' ? j.recs || [] : []; },
    async noteRecSave(p, rec, bytes) {
      await ready;
      const dir = window.__iosCore.recDirOf(rel(p));
      await P.mkdir({ path: dir });
      await writeBytes(`${dir}/${rec.file}`, bytes);
      let j = await readJson(`${dir}/index.json`);
      for (let i = 0; j === 'pending' && i < 20; i++) { await new Promise((r) => setTimeout(r, 500)); j = await readJson(`${dir}/index.json`); }
      if (j === 'pending') throw new Error('녹음 목록을 아직 내려받는 중이에요');
      j = j || { version: 1, recs: [] };
      const recs = (j.recs || []).filter((r) => r.id !== rec.id).concat([rec]);
      await writeJson(`${dir}/index.json`, { version: 1, recs });
      return true;
    },
    noteRecUrl(p, file) { return toUrl(`${window.__iosCore.recDirOf(rel(p))}/${file}`); },
    async noteRecRead(p, file) { await ready; return readBytes(`${window.__iosCore.recDirOf(rel(p))}/${file}`); },
    // 녹음 내보내기 (11/18): '<문서> - <녹음 이름>.<확장자>' 로 임시 복사 → 공유 창 (파일에 저장·카톡·메일·에어드롭)
    async noteRecExport(p, id, r) {
      await ready;
      const C = window.__iosCore;
      const recDir = C.recDirOf(rel(p));
      const idx = await readJson(`${recDir}/index.json`).catch(() => null);
      const rec = idx && idx !== 'pending' ? (idx.recs || []).find((x) => x.id === id) : null;
      if (!rec) return { ok: false, error: '녹음을 찾지 못했어요' };
      const ext = (/\.([a-z0-9]+)$/i.exec(rec.file) || [, 'm4a'])[1].toLowerCase();
      const doc = base(p).replace(/\.pdf$/i, '');
      const nm = `${doc} - ${rec.name || '녹음'}`.replace(/\//g, '-').replace(/:/g, '.').replace(/[\\*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      const out = `${C.cache()}/rec-out/${nm}.${ext}`;
      await P.remove({ path: `${C.cache()}/rec-out` }).catch(() => {});
      await P.mkdir({ path: `${C.cache()}/rec-out` }).catch(() => {});
      await P.copy({ from: `${recDir}/${rec.file}`, to: out });
      const s = await P.share({ path: out, ...(r ? { x: r.left + r.width / 2, y: r.bottom } : {}) });
      return { ok: true, shared: !!(s && s.done) };
    },
    // 고른 녹음 여러 개 (11/20, 쪽 목록 '녹음' 탭): 한 번에 공유 창 (파일에 저장·에어드롭·카톡…)
    async noteRecExportMany(p, ids, r) {
      await ready;
      const C = window.__iosCore;
      const recDir = C.recDirOf(rel(p));
      const idx = await readJson(`${recDir}/index.json`).catch(() => null);
      const recs = idx && idx !== 'pending' ? (idx.recs || []).filter((x) => (ids || []).includes(x.id)) : [];
      if (!recs.length) return { ok: false, error: '녹음을 찾지 못했어요' };
      const doc = base(p).replace(/\.pdf$/i, '');
      const dir = `${C.cache()}/rec-out`;
      await P.remove({ path: dir }).catch(() => {});
      await P.mkdir({ path: dir }).catch(() => {});
      const outs = [], used = new Set();
      for (const rec of recs) {
        const ext = (/\.([a-z0-9]+)$/i.exec(rec.file) || [, 'm4a'])[1].toLowerCase();
        let nm = `${doc} - ${rec.name || '녹음'}`.replace(/\//g, '-').replace(/:/g, '.').replace(/[\\*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120), k = 2;
        while (used.has(nm)) nm = `${nm.replace(/ \(\d+\)$/, '')} (${k++})`;
        used.add(nm);
        const out = `${dir}/${nm}.${ext}`;
        try { await P.copy({ from: `${recDir}/${rec.file}`, to: out }); outs.push(out); } catch {}
      }
      if (!outs.length) return { ok: false, error: '녹음 파일이 없어요' };
      const s = await P.share({ path: outs[0], paths: outs, ...(r ? { x: r.left + r.width / 2, y: r.bottom } : {}) });
      return { ok: true, n: outs.length, shared: !!(s && s.done) };
    },
    // 받아쓰기 (11/18): 애플 기기 음성 인식(SpeechAnalyzer) — 안 되면 { ok:false } 로 돌려주고 화면이 Whisper 로 넘어감
    async noteRecTranscribe(p, rec, onProgress) {
      await ready;
      let h = null;
      try { h = await P.addListener('trProgress', (e) => { try { onProgress && onProgress(e || {}); } catch {} }); } catch {}
      try { return await P.trNative({ path: `${window.__iosCore.recDirOf(rel(p))}/${rec.file}`, lang: 'ko-KR' }); }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
      finally { try { h && h.remove(); } catch {} }
    },
    async noteRecUpdate(p, id, patch) {
      await ready;
      const dir = window.__iosCore.recDirOf(rel(p));
      const j = await readJson(`${dir}/index.json`); if (!j || j === 'pending') return false;
      j.recs = (j.recs || []).map((r) => (r.id === id ? { ...r, ...patch } : r));
      await writeJson(`${dir}/index.json`, j); return true;
    },
    async noteRecDelete(p, id) {
      await ready;
      const dir = window.__iosCore.recDirOf(rel(p));
      const j = await readJson(`${dir}/index.json`); if (!j || j === 'pending') return false;
      const r = (j.recs || []).find((x) => x.id === id);
      if (r) await P.remove({ path: `${dir}/${r.file}` }).catch(() => {});
      j.recs = (j.recs || []).filter((x) => x.id !== id);
      await writeJson(`${dir}/index.json`, j); return true;
    },
    async syncInfo() { await ready; return syncInfo(); },
    async syncSet(v = {}) {
      await ready;
      if (typeof v.enabled === 'boolean') sync.cfg.enabled = v.enabled;
      if (sync.cfg.enabled && !sync.folder) { const r = await P.pickFolder(); if (r && r.path) { sync.folder = r.path; sync.name = r.name || null; } else sync.cfg.enabled = false; }
      ls.set('iosSync', sync.cfg);
      if (syncActive()) { await P.mkdir({ path: syncRoot() + '/docs' }).catch(() => {}); await P.mkdir({ path: syncRoot() + '/alias' }).catch(() => {}); }
      startPoll();
      return syncInfo();
    },
    async syncPickDir() { await ready; const r = await P.pickFolder(); if (r && r.path) { sync.folder = r.path; sync.name = r.name || null; sync.cfg.enabled = true; ls.set('iosSync', sync.cfg); if (syncActive()) { await P.mkdir({ path: syncRoot() + '/docs' }).catch(() => {}); await P.mkdir({ path: syncRoot() + '/alias' }).catch(() => {}); } } startPoll(); return syncInfo(); },
    async syncNow() { if (openDoc && syncActive()) { const pages = await syncDoc(openDoc, 'now'); if (pages) notify(openDoc, pages); } return syncInfo(); },
    // 펜슬 두 번 터치: 시스템 설정 값(pref)을 같이 받아 둠 → gestures.mjs '시스템 설정 따름'
    onPencilDoubleTap(cb) { if (P) P.addListener('pencilDoubleTap', (d) => { window.__pencilPref = (d && d.pref) || ''; cb(); if (window.__inkArmSoon) window.__inkArmSoon(); }); }, // 도구가 바뀌었으면 미리보기 모양도
    async displays() { return []; },
    async answerFiles() { return []; },
    async mfStatus() { return null; },
    // 스캔본 글자 인식 결과를 문서마다 기억 (.classpdf/textcache/<문서>/) — 다음 검색은 바로. 파일(크기·시각)이 바뀌면 버림
    // (11/16) 예전엔 한 파일에 통째로 두고 4쪽마다 통째로 읽고 다시 써서, 775쪽 책을 글자 인식하다 저장본이 40MB 가 되자
    //  네이티브 다리(JSON)가 메모리를 못 얻어 앱이 꺼졌음 → 25쪽씩 나눈 조각 파일 + 메모리에 한 번만 읽어 둠, 쓸 때는 바뀐 조각만
    textCacheGet(p) { return tcLoad(p).then((m) => (m ? m.data : {})).catch(() => ({})); },
    textCachePut(p, pages) {
      const run = (tcQ.get(p) || Promise.resolve()).then(() => tcPut(p, pages)).catch((e) => { console.warn('[textcache]', e); return false; });
      tcQ.set(p, run);
      return run;
    },
    async printSets() { return []; },
    async recentRemove() { return true; },
  };
  // 아이패드에 없는 기능: undefined 여야 화면 코드가 그 기능을 건너뜀 (있는지 보고 쓰는 것들)
  const NONE = new Set(['rwOpen', 'rwRender', 'rwDone', 'rwCancel', 'ocrPages', 'ocrPdfPages', 'captureView', 'pdfThumb', 'annTwin', 'annCopy', 'textTwin', 'projectorTarget', 'printSetPreview', 'printerMedia', 'mfSet', 'mfRun', 'mfPickRoot', 'mfClean', 'pathForFile', 'mergeWindows']);
  window.native = new Proxy(impl, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string' || NONE.has(k)) return undefined;
      if (k.startsWith('on')) return () => {};
      return async () => null;
    },
  });

  // ---------- 인쇄 단추 → 판서 합친 PDF 를 공유 시트로 (에어프린트) ----------
  let printBusy = false; // 두 번 터치: 인쇄용 PDF(보안 PDF 면 쪽마다 그림 변환)·공유 시트가 두 벌 돌던 것
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-act^="print"]');
    if (!b || !window.__app || !window.__app.S.pdf) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (printBusy) return;
    printBusy = true;
    try {
      const bytes = await window.__app.printableBytes();
      await P.mkdir({ path: CACHE + '/print' });
      const p = `${CACHE}/print/${(window.__app.S.name || '인쇄').replace(/\.pdf$/i, '')}_인쇄.pdf`;
      await writeBytes(p, bytes);
      const r = b.getBoundingClientRect();
      await P.share({ path: p, x: r.left + r.width / 2, y: r.bottom });
    } catch (err) { confirmBox({ message: '인쇄할 PDF 를 못 만들었어요', detail: String(err && err.message || err) }); }
    finally { printBusy = false; }
  }, true);

  // (점검용) 손가락·펜슬이 어떻게 들어오는지 Xcode 기록에 남김
  if (ls.get('iosDebugPtr', false)) {
    let n = 0;
    const log = (e, extra) => { if (n++ < 400) console.log('[ptr]', e.type, extra || '', (e.target && (e.target.id || e.target.className || e.target.tagName)) + ''); };
    document.addEventListener('pointerdown', (e) => log(e, `type=${e.pointerType} p=${(e.pressure || 0).toFixed(2)} w=${e.width} tilt=${e.tiltX},${e.tiltY} id=${e.pointerId} primary=${e.isPrimary}`), true);
    document.addEventListener('pointerup', (e) => log(e, `type=${e.pointerType}`), true);
    document.addEventListener('pointercancel', (e) => log(e, `type=${e.pointerType}`), true);
    document.addEventListener('touchstart', (e) => log(e, [...e.changedTouches].map((t) => `touchType=${t.touchType} force=${(t.force || 0).toFixed(2)} r=${t.radiusX}`).join(' | ')), { capture: true, passive: true });
  }
  // (점검용) 펜슬 획 하나의 입력 요약을 Xcode 기록에 한 줄로 (localStorage iosDebugPtr 켤 때만)
  if (ls.get('iosDebugPtr', false)) {
    let mv = null;
    document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'pen') mv = { n: 0, co: 0, z: 0, pr: [], st: [], x: e.clientX, y: e.clientY, t0: performance.now(), dpr: devicePixelRatio, hasCo: typeof e.getCoalescedEvents === 'function' }; }, true);
    document.addEventListener('pointermove', (e) => {
      if (!mv || e.pointerType !== 'pen') return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      mv.n++; mv.co += evs.length;
      for (const c of evs.length ? evs : [e]) {
        if (!(c.pressure > 0)) mv.z++;
        mv.pr.push(+c.pressure.toFixed(3));
        mv.st.push(+Math.hypot(c.clientX - mv.x, c.clientY - mv.y).toFixed(2));
        mv.x = c.clientX; mv.y = c.clientY;
      }
    }, true);
    document.addEventListener('pointerup', (e) => {
      if (!mv || e.pointerType !== 'pen') return;
      const m = mv; mv = null;
      const dp = m.pr.slice(1).map((p, i) => Math.abs(p - m.pr[i]));
      const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
      console.log('[penstat]', JSON.stringify({ ms: Math.round(performance.now() - m.t0), moves: m.n, coalesced: m.co, hasCo: m.hasCo, dpr: m.dpr, zeroP: m.z,
        pMin: Math.min(...m.pr), pMax: Math.max(...m.pr), pAvg: +avg(m.pr).toFixed(3), dpAvg: +avg(dp).toFixed(3), dpBig: dp.filter((d) => d > 0.1).length,
        stepAvg: +avg(m.st).toFixed(2), stepMax: Math.max(...m.st), stepTiny: m.st.filter((d) => d < 1).length, zoom: window.__app && window.__app.S.zoom,
        pr40: m.pr.slice(0, 40).join(','), st40: m.st.slice(0, 40).join(',') }));
      // 저장된 그 획(앞 60점)과 그 쪽의 판서 캔버스 크기
      setTimeout(() => {
        try {
          const S = window.__app.S, i = S.current, st = S.ann[i] && S.ann[i].strokes.at(-1);
          const c = document.querySelectorAll('.page')[i] && document.querySelectorAll('.page')[i].querySelector('canvas.ink');
          if (st) console.log('[penpts]', JSON.stringify({ w: st.w, pen: st.pen, pr: st.pr, n: st.pts.length, cw: c && c.width, ch: c && c.height, css: c && Math.round(c.getBoundingClientRect().width), pts: st.pts.slice(0, 60).map((q) => q.map((v) => +v.toFixed(5))) }));
        } catch (err) { console.log('[penpts] err', err.message); }
      }, 300);
    }, true);
  }
  // ---------- 성능 기록 (실기기 수치를 Xcode 콘솔로) ----------
  // 손가락 동작(확대·스크롤)이 시작되면 프레임 간격을 재고, 끝나면 한 줄로: fps·95%·최대·긴 프레임 수 + 그동안 앱이 한 일(횟수)
  const perf = { on: false, t: [], last: 0, counts: {}, name: '', raf: 0 };
  const perfTick = (t) => { if (perf.on) { if (perf.last) perf.t.push(t - perf.last); perf.last = t; perf.raf = requestAnimationFrame(perfTick); } else perf.raf = 0; };
  // 웹 멈춤 지켜보기 (12/03 필기 사라짐: 확대 뒤 웹이 펜 닿음을 1.3초 늦게 받음 — 그동안 무엇을 했는지 진단 기록에)
  const stall = { c: {}, t: performance.now(), n: 0 };
  setInterval(() => {
    const now = performance.now(), gap = now - stall.t - 250;
    if (gap > 450 && gap < 30000 && !document.hidden) { // (12/07) 30초 넘는 값은 앱이 뒤에 가 있던 시간 — 멈춤이 아님
      stall.n++;
      const m = `[보기] ⚠︎ 웹 멈춤 ${Math.round(gap)}ms · 그 사이 ${JSON.stringify(stall.c)} · ${stall.n}번째`;
      if (window.__diagLog && (stall.n <= 20 || stall.n % 20 === 0)) window.__diagLog(m); else console.log(m);
    }
    stall.t = now; stall.c = {};
  }, 250);
  window.__perf = {
    count(k) { perf.counts[k] = (perf.counts[k] || 0) + 1; stall.c[k] = (stall.c[k] || 0) + 1; },
    begin(name) { if (perf.on) return; perf.on = true; perf.name = name; perf.t = []; perf.last = 0; perf.counts = {}; if (!perf.raf) perf.raf = requestAnimationFrame(perfTick); },
    end(tail = 700) {
      if (!perf.on) return;
      // 뗀 뒤 잠깐(다시 그리는 동안)까지 포함해서 잼
      setTimeout(() => {
        perf.on = false;
        const a = perf.t.slice().sort((x, y) => x - y);
        if (!a.length) return;
        const sum = a.reduce((s, v) => s + v, 0);
        const line = `[perf] ${perf.name} ${a.length}f fps ${(1000 / (sum / a.length)).toFixed(0)} p95 ${a[Math.floor(a.length * 0.95)].toFixed(0)}ms max ${a[a.length - 1].toFixed(0)}ms long(>33) ${a.filter((v) => v > 33).length} ${JSON.stringify(perf.counts)}`;
        // 기기 기록(Xcode 콘솔)엔 끊김이 있을 때만 — 매끄러운 스크롤 줄이 다른 기록을 밀어 올려 읽을 수 없었음
        console.log(line); if (window.__say && a.some((v) => v > 33)) window.__say(line);
        try { const l = JSON.parse(localStorage.getItem('perfLog') || '[]'); l.push(line); while (l.length > 40) l.shift(); localStorage.setItem('perfLog', JSON.stringify(l)); } catch {}
      }, tail);
    },
  };
  // ---------- 손가락: 넘기기·확대 / 펜슬: 쓰기 ----------
  const fingerDraw = () => { if (window.__app && window.__app.INK) return !!window.__app.INK.fingerDraw; try { return !!JSON.parse(localStorage.getItem('ink') || '{}').fingerDraw; } catch { return false; } }; // 앱 설정 먼저 (nativedoc.mjs 와 같은 방식)
  const fingers = new Map();
  let pinch = null;
  const stageOf = (t) => t && t.closest && t.closest('#cm-stage');
  // 수업 무대 위에 떠 있는 메모·정답·격자 창, 메뉴, 입력 칸·단추는 손가락을 휠로 바꾸지 않음 (눌러야 하니까)
  const NO_WHEEL = '#cm-memo, #cm-ans, #cm-grid, .sel-menu, .ink-pop, input, textarea, select, button';
  const noWheel = (t) => !!(t && t.closest && t.closest(NO_WHEEL));
  const fire = (target, init) => target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaMode: 0, ...init }));
  // 손가락 확대: 앱은 ctrl+휠 deltaY 가 50 넘으면 마우스 휠 한 칸(1.15배)으로 봄 → 빠르게 벌려도 정확한 배율이 되게 나눠서 보냄
  // 터치는 120Hz 로 들어오지만 화면은 60Hz → 한 프레임 안의 배율 변화는 모아서 한 번에 (앱 쪽 일이 반으로)
  let pq = null, pqRaf = 0;
  const firePinch = (target, ratio, x, y) => {
    if (pq && pq.target === target) { pq.ratio *= ratio; pq.x = x; pq.y = y; }
    else { if (pq) flushPinch(); pq = { target, ratio, x, y }; }
    if (!pqRaf) pqRaf = requestAnimationFrame(flushPinch);
  };
  const flushPinch = () => {
    if (pqRaf) { cancelAnimationFrame(pqRaf); pqRaf = 0; }
    const q = pq; pq = null;
    if (!q || Math.abs(q.ratio - 1) < 1e-5) return;
    const dy = -Math.log(q.ratio) * 100;
    const n = Math.max(1, Math.ceil(Math.abs(dy) / 40));
    for (let i = 0; i < n; i++) fire(q.target, { ctrlKey: true, deltaY: dy / n, clientX: q.x, clientY: q.y });
  };
  // 확대하는 동안(손가락이 닿아 있는 동안) 앱이 중간에 다시 그리지 않게 알려 줌 → 손을 떼면 'cp-pinchend' 로 한 번에 선명하게
  const pinchOn = () => { window.__cpPinch = true; window.__perf.begin(document.getElementById('cm-stage') && !document.getElementById('classmode').hidden ? 'pinch-class' : 'pinch-view'); };
  const pinchOff = () => { flushPinch(); if (window.__cpPinch) { window.__cpPinch = false; window.dispatchEvent(new Event('cp-pinchend')); window.__perf.end(); } };
  // 손가락으로 터치: 테이프 떼기/붙이기·가림막 열기 (굿노트처럼). 끌거나 두 손가락이면 아님
  let tapC = null;
  const touchIds = new Set();
  // 11/30 사용자: 손바닥 대부분이 베젤에 닿고 일부만 화면에 닿으면 자국이 잘려 손끝 크기로 보임 → 자리로 거름 (네이티브 UITouch.edgeClipped 와 같은 기준)
  // 앱이 화면을 다 쓸 때만 (나눠 쓰면 창 가장자리가 베젤이 아님)
  const edgeGap = (e) => {
    const sw = screen.width, sh = screen.height, W = innerWidth, H = innerHeight;
    const land = W > H, fw = land ? Math.max(sw, sh) : Math.min(sw, sh), fh = land ? Math.min(sw, sh) : Math.max(sw, sh);
    let d = 1e9;
    if (Math.abs(W - fw) < 2) d = Math.min(d, e.clientX, W - e.clientX);
    if (Math.abs(H - fh) < 2) d = Math.min(d, e.clientY, H - e.clientY);
    return d;
  };
  const edgeClip = (e) => edgeGap(e) < Math.max(20, Math.min(48, Math.max(e.width, e.height) / 2 * 0.9));
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    // 11/30 사용자('테이프가 손 터치로 갑자기 안 열림'): 뗌(pointerup)이 한 번이라도 안 오면(창·공유 창이 뜨며 끊김 등) 그 손가락이 계속 '닿아 있는 것'으로 남아
    // 이후 모든 터치가 '두 손가락'으로 걸러졌음 → 첫 손가락(isPrimary)이 닿을 땐 남은 기록을 비움
    if (e.isPrimary && touchIds.size) { if (window.__diagLog) window.__diagLog(`[터치] 안 떼진 손가락 기록 ${touchIds.size}개를 비움`); touchIds.clear(); }
    touchIds.add(e.pointerId);
    const t = e.target;
    const surf = t && t.closest && (t.closest('#cm-stage') || t.closest('.page'));
    // 손바닥(넓게 닿음)은 터치가 아님 — 쓰려고 손을 올렸다가 테이프가 떼어지던 것.
    // 기준은 지름 128pt(반지름 64 — 네이티브 PALM_R 과 같게. 기기 기록: 손가락 끝 반지름 20~52, 손바닥 83~94).
    // 예전 50 은 보통 손가락 끝(지름 60~100)도 손바닥으로 봐서 손가락 터치로 테이프가 안 떼어졌음
    const why = touchIds.size > 1 ? '두 손가락' : fingerDraw() ? '손가락 쓰기 켜짐' : !surf ? '쪽 밖' : noWheel(t) ? '단추·창 위' : penDown ? '펜 닿아 있음' : performance.now() < penUntil ? '펜 막 뗌' : (e.width > 128 || e.height > 128) ? `손바닥(${Math.round(e.width)}×${Math.round(e.height)})` : edgeClip(e) ? `가장자리에 걸친 손(끝에서 ${Math.round(edgeGap(e))}pt)` : '';
    if (why) { tapC = null; if (surf && window.__say) window.__say(`[tap1] 손가락 터치 아님: ${why}`); if (surf && window.__diagLog && why !== '두 손가락') window.__diagLog(`[터치] 손가락 터치로 안 봄: ${why}`); return; }
    tapC = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    // 꾹(0.5초, 안 움직임): PDF 링크 열기 (links.mjs). 열었으면 뗄 때 터치로 치지 않음
    const mine = tapC;
    clearTimeout(holdT);
    holdT = setTimeout(() => {
      if (tapC !== mine || touchIds.size !== 1 || !window.__cpHoldAt) return;
      Promise.resolve(window.__cpHoldAt(mine.x, mine.y)).then((r) => { if (r && window.__say) window.__say('[hold] 손가락 꾹 → 링크 엶'); }).catch(() => {});
    }, 500);
  }, true);
  let holdT = 0;
  document.addEventListener('pointermove', (e) => {
    if (tapC && e.pointerId === tapC.id && Math.hypot(e.clientX - tapC.x, e.clientY - tapC.y) > 10) tapC = null;
  }, true);
  document.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch') return;
    touchIds.delete(e.pointerId);
    const c = tapC;
    tapC = null;
    if (!c || c.id !== e.pointerId || performance.now() - c.t > 400 || Math.hypot(e.clientX - c.x, e.clientY - c.y) > 10) return;
    const r = window.__cpTapAt ? window.__cpTapAt(c.x, c.y) : false;
    if (window.__say) window.__say(`[tap1] 손가락 터치 → ${r ? '테이프·가림막 바꿈' : '그 자리에 테이프·가림막 없음'}`);
    if (window.__diagLog) window.__diagLog(`[터치] 손가락 터치 → ${r ? '테이프·가림막 바꿈' : '그 자리에 테이프·가림막 없음'}`);
  }, true);
  document.addEventListener('pointercancel', (e) => { touchIds.delete(e.pointerId); if (tapC && tapC.id === e.pointerId) tapC = null; }, true);
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || fingerDraw() || noWheel(e.target)) return;
    const st = stageOf(e.target);
    const onPage = e.target.closest && e.target.closest('.page');
    if (!st && !onPage) return;
    // 펜으로 쓰는 중에 닿은 손바닥은 넘기기·확대도 안 함
    if (penDown || performance.now() < penUntil) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    // 손가락은 쓰지 않음 (보기 화면은 스크롤 그대로, 수업 모드는 아래에서 휠로 바꿔 넘김·확대)
    e.stopImmediatePropagation();
    if (!st) return;
    if (window.__ndOwns && window.__ndOwns(e.target)) return; // 네이티브 문서 화면이 손가락을 맡음 (이어 보기)
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, target: st });
    if (fingers.size === 1) window.__perf.begin('scroll-class');
    if (fingers.size === 2 && !(window.__ndActive && window.__ndActive())) { const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; pinchOn(); }
  }, true);
  document.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    e.stopImmediatePropagation();
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX; f.y = e.clientY;
    if (fingers.size >= 2 && window.__ndActive && window.__ndActive()) return; // 두 손가락 확대는 네이티브 문서 화면이 직접
    if (fingers.size >= 2 && pinch) {
      const [a, b] = [...fingers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 0 && d > 0) firePinch(f.target, d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.d = d;
      return;
    }
    fire(f.target, { deltaX: -dx, deltaY: -dy, clientX: e.clientX, clientY: e.clientY });
  }, true);
  const up = (e) => { if (fingers.delete(e.pointerId)) { e.stopImmediatePropagation(); if (fingers.size < 2) { if (pinch) pinchOff(); pinch = null; } if (!fingers.size && !window.__cpPinch) window.__perf.end(400); } };
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', up, true);
  // 펜슬로 쓸 때 스크롤 막기: 아이패드 웹 화면은 쓰는 칸(.page)에서도 손가락 스크롤을 허용해 두어서(touch-action)
  // 펜슬도 같이 스크롤해 버림 → 펜슬 터치는 touchstart 에서 기본 동작(스크롤)을 막음.
  // 펜으로 쓰는 동안(뗀 뒤 0.4초까지) 닿는 손바닥·손가락도 스크롤·넘기기 안 하게 막음 (손바닥 무시)
  let penUntil = 0, penDown = 0;
  // 11/25: 쪽 안에 떠 있는 단추·창(올가미 메뉴 복제·복사·삭제, 색 판, 쪽 북마크 등)은 필기 칸이 아님 — 예전엔 펜슬로 누르면 필기로 가져가
  // 가짜 포인터만 흘리고 click 은 안 생겨 '눌러도 아무 일 없음'. 손바닥 막기(guardTouch)도 손가락 터치을 막았음
  const UI_ON_PAGE = 'button, a, input, select, textarea, label, [role="button"], .sel-menu, .sel-colors, .pop, .popover, .mh';
  // 펜슬로 쓰는 곳: 쪽·수업 판·메모 칸·테이프 복습 카드. 단 그 위의 단추·메뉴·입력칸은 눌러지게 (11/25 선택 메뉴 단추가 안 눌리던 것)
  // 메모 칸(글 칸 textarea 가 깔려 있음)·복습 카드(role=button 카드)는 안의 단추만 빼고 언제나 필기
  const onSurface = (t) => {
    if (!t || !t.closest) return false;
    if (t.closest('.memo-sheet') || t.closest('.sd-card')) return !t.closest('button');
    if (t.closest(UI_ON_PAGE)) return false;
    return !!(t.closest('.page') || t.closest('#cm-stage'));
  };
  const stylusIn = (list) => [...list].some((t) => t.touchType === 'stylus');
  const guardTouch = (e) => {
    if (!onSurface(e.target)) return; // 단추·막대는 그대로 (눌러야 하니까)
    const pen = stylusIn(e.touches) || stylusIn(e.changedTouches);
    // 글 모드 메모(.memo-box 가 mode-ink 아님) 안 손가락은 막지 않음 — 글자를 누르고 커서를 옮겨야 하니까
    if (!pen && e.target.closest && e.target.closest('.memo-box:not(.mode-ink)')) return;
    if (pen) { penDown = pen && e.type !== 'touchend' ? 1 : 0; penUntil = performance.now() + 400; }
    if (pen || fingerDraw() || penDown || performance.now() < penUntil) { if (e.cancelable) e.preventDefault(); }
  };
  // (12/08 보관함 버벅임) 예전엔 문서 전체에 '기다려야 하는(passive:false)' 터치 듣기를 달아서, 보관함 목록을 손가락으로 끌 때도
  // 스크롤이 시작되기 전에 늘 웹(메인 스레드)의 답을 기다렸음 → 배너 그림·표지 그리기로 바쁠 때 끌기 시작이 0.2초씩 멈칫.
  // 이제 필기하는 곳(문서 보기·수업 모드·테이프 복습)에만 닮. 보관함·메뉴·창은 기기가 바로 스크롤
  const guarded = new WeakSet();
  const guardOn = (el) => {
    if (!el || guarded.has(el)) return;
    guarded.add(el);
    el.addEventListener('touchstart', guardTouch, { capture: true, passive: false });
    el.addEventListener('touchmove', guardTouch, { capture: true, passive: false });
  };
  window.__guardTouchOn = guardOn;
  const guardRoots = () => { for (const id of ['body', 'classmode', 'study']) guardOn(document.getElementById(id)); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', guardRoots); else guardRoots();
  // 테이프 복습 판(#study)은 처음 열 때 생김 → 생기면 바로 닮
  new MutationObserver(() => { const s = document.getElementById('study'); if (s && !guarded.has(s)) guardOn(s); }).observe(document.body || document.documentElement, { childList: true });
  // 펜이 떨어짐: touchend 뿐 아니라 touchcancel(시스템·다른 인식기가 가져감)에도 — 안 그러면 '펜 닿아 있음'으로 남아 그 뒤 손가락 터치(테이프·가림막)이 모두 무시됨
  const penOff = (why) => { if (penDown && window.__say && why) window.__say(`[pen] 펜 닿음 표시 풂: ${why}`); penDown = 0; penUntil = performance.now() + 400; };
  for (const ev of ['touchend', 'touchcancel']) document.addEventListener(ev, (e) => { if (stylusIn(e.changedTouches)) penOff(ev === 'touchcancel' ? 'touchcancel' : ''); }, { capture: true, passive: true });
  window.addEventListener('pointercancel', (e) => { if (e.pointerType === 'pen') penOff('pointercancel'); }, true);
  window.addEventListener('pointerup', (e) => { if (e.pointerType === 'pen') penOff(''); }, true);
  window.__penOff = penOff; // 네이티브 획이 끝났을 때(ink 'u'·'c')도 부름
  // 펜으로 쓰는 중에 들어온 손가락(손바닥) 포인터는 아예 무시
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'pen') { penDown = 1; penUntil = performance.now() + 400; return; }
    if (e.pointerType === 'touch' && (penDown || performance.now() < penUntil) && onSurface(e.target) && !fieldOf(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } // 입력 칸은 손바닥 막기에서 뺌
  }, true);
  document.addEventListener('pointerup', (e) => { if (e.pointerType === 'pen') { penDown = 0; penUntil = performance.now() + 400; } }, true);
  // 진단: 파란 점(도형 꼭짓점)이 떠 있을 때 펜이 어디에 닿았나 (꼭짓점 안 잡힘 — 11/09)
  document.addEventListener('pointerdown', (e) => {
    const dots = document.querySelector('.shape-dots');
    if (!dots || !window.__say) return;
    const t = e.target, near = [...dots.querySelectorAll('.sdot')].map((d) => { const r = d.getBoundingClientRect(); return Math.round(Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2))); });
    window.__say(`[pen↓] ${e.pointerType} 닿음 → ${t && t.className && t.className.baseVal === undefined ? String(t.className).slice(0, 30) : t && t.tagName} · 가까운 점까지 ${near.length ? Math.min(...near) : '-'}px · 점 ${dots.classList.contains('auto') ? '도형 직후' : '고른 도형'}`);
  }, true);

  // ---------- 입력 칸 키보드 ----------
  // WKWebView: 코드로 focus() 하면(손가락 이벤트 안이 아니면) 키보드 없이 포커스만 잡히고, 그 뒤 그 칸을 눌러도 이미 포커스라 키보드가 안 뜸.
  // label(찾기 칸의 돋보기)을 눌러 포커스될 때도 키보드가 안 뜨는 경우가 있음.
  // → 손가락을 떼는 그 이벤트(touchend) 안에서 동기로 focus() — 그러면 키보드가 뜸. 이미 포커스인데 키보드가 없고 아직 아무것도 안 쳤으면 먼저 풀었다가 다시 잡음.
  const vv = window.visualViewport;
  const kbVisible = () => !!(vv && vv.height < window.innerHeight - 80); // 화면 키보드가 떠 있음 (외장·떠 있는 키보드는 아님)
  const isTextField = (f) => !!f && (f.tagName === 'TEXTAREA' || f.isContentEditable || (f.tagName === 'INPUT' && !/^(checkbox|radio|range|color|file|button|submit|reset|hidden|image)$/i.test(f.type || ''))) && !f.disabled && !f.readOnly;
  const fieldOf = (t) => {
    if (!t || !t.closest) return null;
    const f = t.closest('input, textarea, [contenteditable]');
    if (f) return isTextField(f) ? f : null;
    if (t.closest('button, select, a[href], [role=button]')) return null; // label 안의 단추(지우기 ×·이전/다음 등)는 그 단추 동작만 — 칸에 포커스 안 줌
    // 글 모드 메모: 종이(.memo-sheet) 아무 데나 눌러도 그 안 글 칸 (펜 모드면 아님)
    const sh = t.closest('.memo-sheet');
    if (sh && !sh.closest('.mode-ink')) { const ta = sh.querySelector('textarea'); return isTextField(ta) ? ta : null; }
    const l = t.closest('label');
    if (!l) return null;
    const c = l.control || (l.htmlFor ? document.getElementById(l.htmlFor) : null) || l.querySelector('input, textarea');
    return isTextField(c) ? c : null;
  };
  const inField = (f, t) => f === t || (f.isContentEditable && f.contains(t)); // 칸 자체를 눌렀나 (label·아이콘이 아니라)
  // 지금 포커스 칸 { el, typed: 친 적 있음, kbSeen: 이 칸에서 화면 키보드를 본 적 있음 }
  // kbVisible() 만으론 떠 있는·나눈 키보드, Stage Manager 창에서 틀림 → 칸마다 본 것을 기억
  let kbFocus = null;
  // byPen: 펜슬로 눌러 잡은 칸 — iOS 는 그때 화면 키보드 대신 손글씨 입력(작은 막대)만 띄움. 나중에 손가락으로 눌러도 이미 잡힌 칸이라 키보드가 안 뜨던 것
  let penTapAt = -1e9;
  document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'pen') penTapAt = performance.now(); }, true);
  const kbBig = () => !!vv && window.innerHeight - vv.height - vv.offsetTop > 200; // 진짜 화면 키보드(손글씨 막대·단축 막대는 그보다 낮음)
  document.addEventListener('focusin', (e) => { kbFocus = isTextField(e.target) ? { el: e.target, typed: false, kbSeen: kbVisible(), byPen: penTapAt > fingerAt && performance.now() - penTapAt < 1000 } : null; }, true);
  let fingerAt = -1e9; // 마지막 손가락 터치 — 그 뒤에 잡힌 포커스는 손가락으로 잡은 것
  document.addEventListener('touchstart', (e) => { if (!stylusIn(e.touches)) fingerAt = performance.now(); }, { capture: true, passive: true });
  document.addEventListener('focusout', () => { kbFocus = null; }, true);
  for (const ev of ['keydown', 'input', 'compositionstart']) document.addEventListener(ev, (e) => { if (kbFocus && kbFocus.el === e.target) { kbFocus.typed = true; kbFocus.kbSeen = true; } }, true);
  // 화면 키보드가 올라오면 보이는 높이가 줄어듦 (창 크기는 그대로) → 지금 칸은 키보드를 봄
  let vvH = vv ? vv.height : 0, winH = window.innerHeight;
  if (vv) vv.addEventListener('resize', () => {
    if (kbFocus && vv.height < vvH - 60 && Math.abs(window.innerHeight - winH) < 2) kbFocus.kbSeen = true;
    vvH = vv.height; winH = window.innerHeight;
    cmLift();
  });
  // 수업 모드 번호 칸(#cm-jump 등 #cm-bar 안 글 칸)에 쓰는 동안 화면 키보드가 뜨면 막대를 키보드 위로 (K8). 풀리면 원래 자리(CSS bottom)로
  function cmLift() {
    const bar = document.getElementById('cm-bar');
    if (!bar) return;
    const f = document.activeElement;
    const kb = vv ? window.innerHeight - vv.height - vv.offsetTop : 0;
    if (f && bar.contains(f) && isTextField(f) && kb > 80) { bar.style.bottom = (kb + 16) + 'px'; /* 16 = styles.css #cm-bar bottom (간격 토큰 s4) */ bar.dataset.kbLift = '1'; }
    else if (bar.dataset.kbLift) { bar.style.bottom = ''; delete bar.dataset.kbLift; }
  }
  document.addEventListener('focusin', () => cmLift(), true);
  document.addEventListener('focusout', () => setTimeout(cmLift, 0), true); // focusout 동안엔 activeElement 가 아직 그 칸
  let kbTouch = null;
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || stylusIn(e.touches)) { kbTouch = null; return; }
    const f = fieldOf(e.target);
    kbTouch = f ? { f, x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() } : null;
    // 키보드 없이 잡힌 포커스(키보드를 본 적도, 친 적도 없는 칸)는 풀어서 뗄 때 다시 잡게 (외장 키보드로 치던 칸은 그대로 — 커서 자리 안 튀게)
    // 펜슬로 잡은 칸은 진짜 키보드가 안 떠 있으면 언제나 다시 잡음 (손글씨 막대 때문에 kbSeen 이 켜졌어도)
    // (11/16) 손글씨 막대가 보이는 높이를 줄여 kbSeen 이 켜진 경우도: 진짜 키보드가 없고 아직 아무것도 안 쳤으면 다시 잡음. 기억이 없는 포커스도
    const stale = !kbFocus || kbFocus.el !== f || (!kbFocus.kbSeen && !kbFocus.typed) || ((kbFocus.byPen || !kbFocus.typed) && !kbBig());
    if (f && document.activeElement === f && window.__say) window.__say(`[kb] 포커스된 칸 손가락 터치 · 다시 잡기 ${stale ? '함' : '안 함'} · ${kbFocus ? `친 적 ${kbFocus.typed} · 키보드 본 적 ${kbFocus.kbSeen} · 펜슬로 잡음 ${!!kbFocus.byPen}` : '기억 없음'} · 아래 가림 ${vv ? Math.round(window.innerHeight - vv.height - vv.offsetTop) : '-'}px`);
    if (f && document.activeElement === f && stale) { window.__kbReblur = true; f.blur(); }
  }, { capture: true, passive: true });
  document.addEventListener('touchend', (e) => {
    const k = kbTouch; kbTouch = null;
    if (!k || !e.changedTouches.length || !k.f.isConnected) return;
    const t = e.changedTouches[0];
    if (performance.now() - k.t > 700 || Math.hypot(t.clientX - k.x, t.clientY - k.y) > 12) return; // 끌기·길게 누르기는 아님
    if (document.activeElement !== k.f) { try { k.f.focus({ preventScroll: true }); } catch {} }
    if (window.__say) { const f = k.f; setTimeout(() => window.__say(`[kb] 터치 뒤 0.6초: 포커스 ${document.activeElement === f ? '그 칸' : '아님'} · 아래 가림 ${vv ? Math.round(window.innerHeight - vv.height - vv.offsetTop) : '-'}px`), 600); }
    // label·돋보기를 눌렀으면 뒤따르는 가짜 mousedown/click 을 없앰 (그게 포커스를 풀어 버림). 칸 자체는 그대로 — 커서 옮기기
    if (!inField(k.f, e.target) && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  // 그래도 오는 가짜 mousedown(마우스·트랙패드 포함): 포커스된 칸의 label·아이콘이면 기본 동작(포커스 풀기)을 막음
  document.addEventListener('mousedown', (e) => {
    const f = fieldOf(e.target);
    if (f && document.activeElement === f && !inField(f, e.target)) e.preventDefault();
  }, true);
  // dialog 가 열리며 저절로 포커스된 글 칸은 풂 — 원치 않는 키보드·깜빡임 방지 (사용자가 그 칸을 누르면 위 지킴이가 키보드를 띄움)
  new MutationObserver((ms) => {
    for (const m of ms) {
      const d = m.target;
      if (d.tagName !== 'DIALOG' || m.oldValue !== null || !d.hasAttribute('open')) continue;
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (kbTouch || !isTextField(a) || !d.contains(a) || (kbFocus && kbFocus.el === a && kbFocus.typed)) return;
        window.__kbReblur = true; a.blur();
      });
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
  window.__kbProbe = { kbVisible, fieldOf, touching: () => !!kbTouch, state: () => kbFocus && { typed: kbFocus.typed, kbSeen: kbFocus.kbSeen, byPen: !!kbFocus.byPen } }; // 점검용

  // 보기 화면 한 손가락 스크롤(브라우저 스크롤)도 잼
  document.addEventListener('touchstart', (e) => { if (e.touches.length === 1 && !stylusIn(e.touches) && e.target.closest && e.target.closest('#viewer')) window.__perf.begin('scroll-view'); }, { capture: true, passive: true });
  document.addEventListener('touchend', (e) => { if (!e.touches.length && !window.__cpPinch) window.__perf.end(900); }, { capture: true, passive: true });

  // ---------- 펜슬 네이티브 입력 (InkEngine.swift) ----------
  // 웹 포인터 이벤트는 60Hz·거친 좌표라 빠르게 쓰면 선이 마디짐 → 필기 칸에 닿은 펜슬은
  // 네이티브가 읽은 240Hz·소수점 좌표 점들로 포인터 이벤트를 다시 만들어 흘려 보냄 (앱의 필기 코드는 그대로).
  // 펜·형광펜 획이면 쓰는 동안의 선은 네이티브가 바로 그리고(지연 적음), 펜을 떼면 앱이 그린 최종 획으로 바뀜.
  const ink = { on: false, by: {}, n: 0, cur: null };
  window.__penModel = 2; // 펜 모델 2: 네이티브(InkEngine PenModel)가 필압을 보정해 보냄 — 웹·네이티브 같이 배포
  const PID0 = 9000; // 만든 포인터 번호 (9000~9999)
  const isSynth = (id) => id >= PID0 && id < PID0 + 1000;
  for (const [k, f] of [['setPointerCapture', () => undefined], ['releasePointerCapture', () => undefined], ['hasPointerCapture', () => true]]) {
    const orig = Element.prototype[k];
    Element.prototype[k] = function (id) { return isSynth(id) ? f() : orig.call(this, id); };
  }
  const realPen = new Map(); // 진짜 펜 포인터 id → 'native'(막음) | 'pass'(그대로)
  function synth(c, type, x, y, p) {
    const ev = new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true, view: window,
      pointerId: c.pid, pointerType: 'pen', isPrimary: true,
      clientX: x, clientY: y, screenX: x, screenY: y,
      pressure: type === 'pointerup' || type === 'pointercancel' ? 0 : p,
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1, width: 1, height: 1,
    });
    // 예전 웹킷(iPadOS 18 등)은 만든 포인터 이벤트의 clientX/Y 를 정수로 버림 → 확정 획이 쓴 자리보다 평균 0.5pt 왼쪽 위로 (11/20 아이패드 10 친구 진단 기록:
    // 배율과 상관없이 dx≈-0.5 dy≈-0.5, 거의 모든 획). 소수 자리를 이벤트에 직접 붙여 둠 (요즘 웹킷은 이미 소수라 그대로)
    if (ev.clientX !== x || ev.clientY !== y) {
      try {
        const vx = { value: x }, vy = { value: y };
        Object.defineProperties(ev, { clientX: vx, clientY: vy, x: vx, y: vy, pageX: vx, pageY: vy, screenX: vx, screenY: vy, getCoalescedEvents: { value: () => [] }, getPredictedEvents: { value: () => [] } });
        if (!ink.fracNoted) { ink.fracNoted = true; if (window.__diagLog) window.__diagLog('[펜] 이 웹킷은 포인터 좌표를 정수로 버림 → 소수 자리를 직접 붙임'); }
      } catch {}
    }
    // 쓰는 도중 처음 누른 칸이 다시 만들어졌으면(가림막 다시 그리기 등) 그 자리 요소로 — document 로 보내면 획이 끝나지 않고 매달렸음 (11/25 검토)
    if (c.target && !c.target.isConnected) c.target = (c.host && c.host.isConnected ? c.host : null) || document.elementFromPoint(x, y) || null; // 쓰던 쪽(판) 요소가 먼저 — 펜이 쪽 밖이어도 끝(pointerup)이 그 쪽에 감
    (c.target && c.target.isConnected ? c.target : document).dispatchEvent(ev);
  }
  function inkEnd(c) {
    ink.native.active = false;
    if (ink.cur === c) ink.cur = null;
    setTimeout(() => { delete ink.by[c.tok]; }, 3000);
    armSoon(); // 쓴 뒤 도구·창이 바뀌었을 수 있음
  }
  window.__inkIn = (tok, kind, a) => {
    const c = ink.by[tok];
    if (!c || c.done) return;
    if (kind === 'a') { c.az = Array.isArray(a) && a.length === 2 ? [+a[0], +a[1]] : null; return; } // 펜슬이 누운 방향 (첫 점보다 먼저 옴 — 만년필 펜촉)
    if (kind === 'p') {
      for (let i = 0; i + 2 < a.length; i += 3) {
        const x = a[i], y = a[i + 1], p = a[i + 2];
        if (!c.down) {
          c.down = true;
          ink.native.active = true; ink.native.tok = tok;
          window.__inkAzCur = c.az || null; // ink/input.mjs 가 펜 모델 2 획에 az 로 저장
          synth(c, 'pointerdown', x, y, p > 0 ? p : 0.12);
          // 펜 획이 아니면(지우개·올가미·단추·바깥 터치로 창 닫기 등) 네이티브가 미리 그린 선을 숨김
          const sw = window.__penSwallow;
          if (sw && sw.id === c.pid && performance.now() - sw.t < 1000) P.inkLive({ token: tok, clear: true }).catch(() => {});
          else if (!c.styled) P.inkLive({ token: tok, hide: true }).catch(() => {});
        } else synth(c, 'pointermove', x, y, p);
        c.x = x; c.y = y; ink.lastXY = [x, y];
      }
    } else {
      c.done = true;
      c.upAt = performance.now(); // 진단: 펜 뗀 소식을 받은 때 (확정 획 지연을 나눠 봄)
      if (c.down) synth(c, kind === 'u' ? 'pointerup' : 'pointercancel', c.x, c.y, 0);
      if (window.__penOff) window.__penOff(''); // 네이티브가 획이 끝났다고 알림 → 펜 닿음 표시도 확실히 풂
      inkEnd(c);
    }
  };
  // ink/input.mjs 의 captureStroke 가 부름: 이 획 모양을 네이티브에 알려 쓰는 동안 네이티브가 그리게
  ink.native = {
    active: false, tok: '',
    begin(st) {
      if (!this.active || !st) return false;
      const c = ink.by[this.tok];
      if (!c || c.styled) return false;
      const rgb = toRgb(st.color);
      if (!rgb) return false;
      c.styled = true;
      c.hl = !!st.hl;
      P.inkStyle({ token: c.tok, color: rgb, size: st.size, thin: st.thin || 0, ease: st.ease || 0, alpha: st.alpha || 1, hl: !!st.hl, clip: st.clip, ...(st.cap ? { cap: st.cap } : {}), ...(st.dash ? { dash: st.dash } : {}), ...(st.over ? { over: true } : {}), ...(st.model ? { model: st.model, pen: st.pen } : {}) }).catch(() => {});
      return true;
    },
    // 지우개: 동그라미(반지름 웹 px)를 네이티브가 펜 끝에 그림
    cursor(r) {
      if (!this.active || !P.inkCursor) return false;
      const c = ink.by[this.tok];
      if (!c) return false;
      P.inkCursor({ token: c.tok, r }).catch(() => {});
      return true;
    },
    shaped() { const c = ink.by[this.tok]; if (c && c.styled) P.inkLive({ token: c.tok, hide: true }).catch(() => {}); },
    // 최종 획이 화면에 그려진 뒤 네이티브 선을 지움
    end(tok) {
      const t = tok || this.tok;
      // 형광펜 + 네이티브 문서 화면: 확정 획은 네이티브가 받는 즉시 덮개(곱하기)로 그림 → 미리보기를 두 장면+20ms 남겼다 80ms 에 걸쳐 지우면
      // 그동안 두 번 곱해져 진하게 번쩍였음 (11/25 깜빡임). 네이티브가 확정 획을 받은 뒤(ndSettled — 같은 차례로 처리됨) 페이드 없이 숨기고 치움
      const c = ink.by[t];
      const onDoc = c && c.host && c.host.isConnected && (c.host.classList.contains('page') || c.host.id === 'cm-stage'); // (메모·복습 카드는 웹 캔버스 — 예전대로)
      if (c && c.hl && onDoc && window.__ndActive && window.__ndActive() && window.__ndSettled) {
        const off = () => { P.inkLive({ token: t, hide: true }).catch(() => {}); P.inkLive({ token: t, clear: true }).catch(() => {}); };
        window.__ndSettled().then(off, off);
        return;
      }
      const clear = () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => P.inkLive({ token: t, clear: true }).catch(() => {}), 20)));
      // 11/25 필기 사라짐: 쪽(네이티브 문서 화면)에 쓴 획은 확정 획이 네이티브에 닿은 뒤에 미리 그린 선을 치움 — 예전엔 두 장면 뒤 무조건 치워서,
      // 웹이 바쁘거나(큰 판서 쪽을 통째로 다시 보냄) 확정 획이 네이티브에 못 갔으면 그 사이·그 뒤로 획이 안 보였음.
      // 못 간 것을 알면(nativedoc checkInk) 다시 보내므로 한 번 더 기다림. 길어야 3초
      if (c && onDoc && window.__ndActive && window.__ndActive() && window.__ndSettled) {
        const t0 = performance.now();
        let done = false;
        const fin = () => { if (done) return; done = true; clearTimeout(cap); clear(); };
        const cap = setTimeout(() => { if (!done && window.__diagLog) window.__diagLog(`[펜] ⚠︎ 확정 획이 3초 동안 네이티브에 반영되지 않음 → 미리 그린 선을 치움`); fin(); }, 3000);
        window.__ndSettled().then(() => new Promise((r) => setTimeout(r, 0))).then(() => window.__ndSettled()).then(() => {
          const ms = performance.now() - t0;
          if (ms > 400 && window.__diagLog) window.__diagLog(`[펜] 확정 획이 네이티브에 닿기까지 ${Math.round(ms)}ms (그동안 미리 그린 선을 둠) · 펜 뗀 뒤 웹이 보내기까지 ${Math.round(t0 - (c.upAt || t0))}ms · ${window.__ndInkWhy ? window.__ndInkWhy(t0 - 3000) : ''}`);
          fin();
        }, fin);
        return;
      }
      clear();
    },
  };
  const rgbCtx = document.createElement('canvas').getContext('2d');
  function toRgb(col) {
    try {
      rgbCtx.fillStyle = '#000'; rgbCtx.fillStyle = col;
      const s = rgbCtx.fillStyle;
      if (s[0] === '#') return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
      const m = s.match(/[\d.]+/g);
      return m ? m.slice(0, 3).map(Number) : null;
    } catch { return null; }
  }
  window.__inkNative = ink.native;
  function claim(e) {
    const c = { tok: 'k' + ++ink.n, pid: PID0 + (ink.n % 1000), target: e.target, host: e.target && e.target.closest ? e.target.closest('.page, #cm-stage, .memo-sheet, .sd-card') : null, rid: e.pointerId, real: e, down: false, done: false };
    ink.by[c.tok] = c; ink.cur = c;
    const fallback = () => {
      // 네이티브 쪽 획을 못 찾음 → 예전처럼 웹 포인터 이벤트 그대로 (막아 둔 첫 이벤트는 다시 보냄)
      if (c.down || c.done) return;
      c.done = true; delete ink.by[c.tok];
      realPen.set(c.rid, 'pass');
      synth({ pid: c.rid, target: c.target }, 'pointerdown', e.clientX, e.clientY, e.pressure > 0 ? e.pressure : 0.12);
    };
    P.inkClaim({ token: c.tok, x: e.clientX, y: e.clientY, t: e.timeStamp }).then((r) => { if (!r || !r.ok) fallback(); }, fallback);
  }

  // ---------- 선제 미리보기 (InkEngine.inkArm): 지금 펜 모양과 쓸 수 있는 칸(보이는 쪽)을 미리 알려 둠 ----------
  // → 펜슬이 닿는 순간 네이티브가 바로 그림 (claim·inkStyle 왕복을 기다리지 않아 획 머리가 늦게 나타나던 것)
  // 보기 화면의 펜·형광펜·테이프·함수 도구일 때만. 수업 모드·창이 떠 있을 때·다른 도구면 off (그땐 예전처럼 claim 뒤에 그림)
  let armMods = null, armSig = '', armT = 0;
  const loadArmMods = () => armMods || (armMods = Promise.all([import('./core.mjs'), import('./ink/input.mjs')]).then(([core, inp]) => ({ core, inp })).catch(() => null));
  const ARM_BLOCK = '.rfix, dialog[open], .ios-modal, .lib:not([hidden]), .ink-pop, .ph-pop, .sel-box, .sel-menu, .popover, .lego-menu, .lego-gpop, #collect:not([hidden])';
  function armCompute(m) {
    const A = window.__app, S = A && A.S;
    if (!S || !S.pdf || !m || !m.inp.nativeStyle) return { off: true };
    const cm = document.getElementById('classmode');
    if ((cm && !cm.hidden) || document.querySelector(ARM_BLOCK)) return { off: true };
    const rects = [], near = [];
    const sd = document.querySelector('#study:not([hidden])');
    if (sd) {
      // 테이프 복습: 쓸 수 있는 칸은 카드의 필기 칸 하나 (확대하면 그 크기 그대로 — 굵기도 따라감)
      const c = sd.querySelector('.sd-ink'), r = c && c.getBoundingClientRect();
      if (!r || r.width < 4 || sd.querySelector('.sd-done, .sd-cfgp')) return { off: true };
      near.push(r);
    } else {
      const viewer = document.getElementById('viewer');
      const pages = document.querySelectorAll('#pages .page');
      if (!viewer || !pages.length) return { off: true };
      const vr = viewer.getBoundingClientRect();
      const cur = S.current | 0;
      for (let i = Math.max(0, cur - 2); i <= Math.min(pages.length - 1, cur + 3); i++) {
        const r = pages[i].getBoundingClientRect();
        if (r.width < 4 || r.bottom < vr.top || r.top > vr.bottom || r.right < vr.left || r.left > vr.right) continue;
        near.push(r);
      }
    }
    if (!near.length) return { off: true };
    const tool = S.tool === 'fn' ? 'pen' : S.tool;
    if (tool === 'eraser') {
      if (sd) return { off: true }; // 복습 카드 지우개 동그라미는 닿은 뒤에 (크기를 카드 배율로 따로 셈)
      const INK = A.INK, ew = (INK.eraserW || [])[INK.eraserSize] || 0.018;
      return { off: true, eraser: +(ew * Math.max(0.6, Math.min(2, 1.5 / (S.zoom || 1))) * near[0].width).toFixed(1) };
    }
    if (!['pen', 'hl', 'tape'].includes(tool)) return { off: true };
    const col0 = m.core.currentColor(), w = m.core.currentWidth();
    let color = col0;
    const INK = A.INK;
    if (tool === 'tape' && String(INK.tapePat || '').startsWith('img:')) { const e = (INK.tapeImgs || []).find((x) => x.id === INK.tapePat.slice(4)); if (e) color = e.avg; }
    const base = m.inp.nativeStyle(tool, color, w, INK.penType, 1, 1);
    const rgb = base && toRgb(base.color);
    if (!rgb) return { off: true };
    for (const r of near) {
      const st = m.inp.nativeStyle(tool, color, w, INK.penType, Math.hypot(r.width, r.height), 1);
      rects.push({ x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), s: +st.size.toFixed(2), ...(st.dash ? { d: st.dash } : {}) });
    }
    const st0 = m.inp.nativeStyle(tool, color, w, INK.penType, Math.hypot(near[0].width, near[0].height), 1);
    return { color: rgb, thin: st0.thin || 0, ease: st0.ease || 0, alpha: st0.alpha || 1, hl: !!st0.hl, ...(st0.cap ? { cap: st0.cap } : {}), ...(st0.dash ? { dash: st0.dash } : {}), ...(st0.over ? { over: true } : {}), ...(st0.model ? { model: st0.model, pen: st0.pen } : {}), rects };
  }
  function armSoon() {
    if (!ink.on || !P || !P.inkArm) return;
    clearTimeout(armT);
    armT = setTimeout(async () => {
      if (!window.__app || !window.__app.S) return; // 앱 모듈이 다 뜬 뒤에만 (먼저 import 하면 모듈 순서가 바뀜 — nativedoc.mjs 주석)
      const m = await loadArmMods();
      let a;
      try { a = armCompute(m); } catch { a = { off: true }; }
      const sig = JSON.stringify(a);
      if (sig === armSig) return;
      armSig = sig;
      ink.arm = a;
      P.inkArm(a).catch(() => {});
    }, 60);
  }
  window.__inkArmSoon = armSoon;
  // 펜슬 프로 쥐기: 펜 끝 자리(호버 자리, 없으면 마지막 펜 자리)에 펜 고르기 판을 띄우라고 알림 (inkui 쪽이 'pencilsqueeze' 를 받아 띄움)
  if (P && P.addListener) P.addListener('pencilSqueeze', (d) => {
    const xy = d && d.x != null ? [d.x, d.y] : ink.lastXY || [innerWidth / 2, innerHeight / 2];
    window.dispatchEvent(new CustomEvent('pencilsqueeze', { detail: { x: xy[0], y: xy[1], pref: (d && d.pref) || '' } }));
  });
  window.__inkArmNow = () => { clearTimeout(armT); armSig = ''; armSoon(); }; // 점검용
  for (const t of ['pointerup', 'keyup', 'change', 'resize', 'lego-layout']) addEventListener(t, armSoon, true);
  document.addEventListener('scroll', armSoon, { capture: true, passive: true }); // 보기 화면 스크롤(웹 그리기)로 쪽 자리가 바뀜
  if (P && P.addListener) { try { P.addListener('storeUpdate', (d) => window.dispatchEvent(new CustomEvent('store-update', { detail: d }))); } catch {} } // 다른 기기 구매·환불
  if (P && P.inkPing) P.inkPing().then((r) => { ink.on = !!(r && r.ok); window.__inkOn = ink.on; if (ink.on) armSoon(); }, () => {});
  addEventListener('pointerdown', (e) => {
    if (!ink.on || !e.isTrusted || e.pointerType !== 'pen') return;
    if (!onSurface(e.target)) { if (ink.arm && !ink.arm.off) P.inkLive({ drop: true }).catch(() => {}); return; } // 단추·막대 위: 미리 그린 선 지움
    e.stopImmediatePropagation();
    e.preventDefault();
    penDown = 1; penUntil = performance.now() + 400;
    realPen.set(e.pointerId, 'native');
    claim(e);
  }, true);
  for (const t of ['pointermove', 'pointerup', 'pointercancel']) {
    addEventListener(t, (e) => {
      if (!e.isTrusted || e.pointerType !== 'pen') return;
      const st = realPen.get(e.pointerId);
      if (!st) return;
      if (t !== 'pointermove') realPen.delete(e.pointerId);
      if (st === 'native') e.stopImmediatePropagation();
    }, true);
  }

  // 보기 화면 두 손가락 확대: 네이티브(InkEngine.swift)가 손가락 두 개를 직접 보고 알려 줌 — 스크롤하던 손가락에 하나 더 대도 바로
  // (사파리 gesture 이벤트는 그 경우 늦게 시작해서 '스크롤 후 확대 딜레이'가 있었음). 네이티브가 없으면 아래 gesture 이벤트로
  let np = null;
  window.__pinchIn = (ph, a, b, c) => {
    if (ph === 'b') {
      const t = document.elementFromPoint(a, b);
      const v = t && t.closest && t.closest('#viewer');
      // 펜슬로 쓰는 중(손바닥이 닿음)·손가락 필기·수업 모드 그림판이면 안 함
      if (!v || fingerDraw() || penDown || performance.now() < penUntil || (t.closest && t.closest('#cm-stage'))) { np = null; return; }
      np = { v };
      pinchOn();
      return;
    }
    if (!np) return;
    if (ph === 'm') { if (a > 0) firePinch(np.v, a, b, c); return; }
    if (ph === 'e') { np = null; pinchOff(); }
  };
  // 사파리 gesture 이벤트 → 트랙패드 확대와 같은 휠 (네이티브 확대 중이면 무시)
  // 네이티브 문서 화면(DocView)이 켜져 있으면 손가락 확대는 iOS 스크롤뷰가 직접 → 사파리 gesture 이벤트로 또 확대하면 안 됨 (두 번 움직여 출렁임)
  const ndActive = () => !!(window.__ndActive && window.__ndActive());
  let gs = 1;
  // (네이티브 문서 화면일 땐 preventDefault 도 하지 않음 — 웹킷이 그걸 '기본 동작 막음'으로 보고 iOS 쪽 확대 인식기까지 막아 버림)
  document.addEventListener('gesturestart', (e) => { if (ndActive()) return; e.preventDefault(); gs = 1; if (np) return; if (!fingers.size) pinchOn(); }, { passive: false });
  document.addEventListener('gestureend', () => { if (np || ndActive()) return; if (!fingers.size) pinchOff(); });
  document.addEventListener('gesturechange', (e) => {
    if (ndActive()) return;
    e.preventDefault();
    if (np) { gs = e.scale; return; }
    if (fingers.size) return; // 수업 모드는 위에서 처리
    const v = document.getElementById('viewer');
    if (!v) return;
    firePinch(v, e.scale / gs, e.clientX || innerWidth / 2, e.clientY || innerHeight / 2);
    gs = e.scale;
  }, { passive: false });

  // 앱 준비 뒤: 열려던 파일
  addEventListener('load', () => setTimeout(() => { if (pendingOpen) { const p = pendingOpen; pendingOpen = null; openPath(p); } }, 500));
  window.__ios = { openLibrary, sync, listPdfs, readJson, annPath };
})();

// 점검용: 필기 지연·확대/스크롤 기록을 Xcode 콘솔에 [cpdf] 한 줄로 (획 수가 바뀔 때만)
window.rstat = window.rstat || { n: 0, sum: 0, max: 0 };
(function () {
  const Pl = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ClassPDF;
  if (!Pl || !Pl.say) return;
  window.__say = (t) => { try { Pl.say({ t: String(t) }).catch(() => {}); } catch {} };
  let lastN = -1;
  setInterval(async () => {
    if (!Pl.inkStats) return;
    const s = await Pl.inkStats().catch(() => null);
    if (!s || !s.first || s.first.n === lastN) return;
    lastN = s.first.n;
    const f = (o) => (o && o.n ? `${o.avg}/${o.max}` : '-');
    window.__say(`[inkstat] 획 ${s.first.n} · 첫 점 ${f(s.first)} · 확정 ${f(s.done)} · 묶음 ${f(s.batch)} · claim ${f(s.claim)} (평균/최대 ms)`);
  }, 2000);
  // 켜지고 10초 뒤 한 번: 앱 저장 공간을 어디서 쓰나
  setTimeout(async () => {
    if (!Pl.du) return;
    const r = await Pl.du().catch(() => null);
    if (!r) return;
    const sz = (mb) => mb >= 1024 ? (mb / 1024).toFixed(1) + 'GB' : Math.round(mb) + 'MB';
    // 맨 아래(콘솔이 붙어 있는 곳)에 요약이 오게: 큰 파일 → 폴더 → 종류별 → 합계 순
    for (const f of (r.big || []).slice(0, 6).reverse()) window.__say(`[du] 큰 파일 ${sz(f.mb)} · …${f.p.slice(-60)}`);
    for (const g of (r.groups || []).slice(0, 10).reverse()) window.__say(`[du] 폴더 ${sz(g.mb)} · ${g.p.slice(0, 70)}`);
    window.__say(`[du] 종류별 · ${(r.cats || []).map((c) => c.p + ' ' + sz(c.mb)).join(' · ')}`);
    window.__say(`[du] 합계 ${sz(r.totalMb)} · 파일 ${r.files}개`);
  }, 10000);
  // 1분마다: 메모리 · 쪽 그림 시간 · 지금 하는 일
  setInterval(async () => {
    const m = Pl.mem ? await Pl.mem().catch(() => null) : null;
    const R = window.rstat; const rs = R && R.n ? `쪽 그림 ${R.n}장 평균 ${Math.round(R.sum / R.n)}ms 최대 ${Math.round(R.max)}ms` : '쪽 그림 0장';
    if (R) { R.n = 0; R.sum = 0; R.max = 0; }
    const a = window.__app && window.__app.S;
    const doing = [a && a.path ? 'doc ' + String(a.path).split('/').pop() : '보관함', document.body.classList.contains('class-mode') || document.querySelector('#classmode:not([hidden])') ? '수업 모드' : '', document.querySelector('.imp-bar, .imp-toast') ? '가져오는 중' : ''].filter(Boolean).join(' · ');
    window.__say(`[mem] ${m && m.mb >= 0 ? Math.round(m.mb) + 'MB' : '?'}${m && m.avail >= 0 ? ` · 여유 ${(m.avail / 1024).toFixed(1)}GB` : ''}${m && m.cache != null ? ` · 보관 그림 ${m.cache}MB` : ''}${m && m.trims ? ` · 비움 ${m.trims}번` : ''} · ${rs} · ${doing}${m && m.scan ? ` · ${m.scan}` : ''}`);
    for (const d of (m && m.dump) || []) window.__say(`[scan] ${d}`);
  }, 60000);
})();
