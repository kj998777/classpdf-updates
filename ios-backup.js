// 우리 앱 자동 백업 (아이패드): 고른 폴더(iCloud Drive·구글 드라이브 등)에 폴더 구조 그대로
//   <백업 폴더>/수업 PDF 백업/<폴더>/<이름>.pdf              원본 PDF
//   …/<이름>.pdf.classpdf.json                              판서(우리 형식 — 되살리기용)
//   …/<이름> (판서).pdf                                      판서를 합친 PDF (다른 앱에서도 보이게)
//   …/<이름>.pdf.rec/                                        녹음
// 바뀐 문서만 (판서 파일·PDF 의 수정 시각으로 앎). 앱을 내릴 때·10분마다.
(function () {
  'use strict';
  const C = window.__iosCore;
  if (!C || !C.P) return;
  const { P, ls } = C;
  const ROOT = '수업 PDF 백업';
  const cfg = () => Object.assign({ on: false, dir: null, flat: true, last: 0 }, ls.get('iosBackup', {}));
  const save = (c) => ls.set('iosBackup', c);
  let running = null;

  async function pick() {
    const r = await P.pickImport(); // 폴더 기억(보안 범위 북마크) — 가져오기 폴더와 같은 방식
    if (!r || !r.path) return null;
    const c = cfg(); c.dir = r.path; c.on = true; save(c);
    return c;
  }
  /** 앱의 iCloud Drive 폴더(파일 앱 › iCloud Drive › 잉크오버)로 — 폴더를 고를 필요 없음 (11/17) */
  async function pickICloud() {
    if (!P.icloudDir) return { error: '이 버전에선 안 돼요 (앱 업데이트 필요)' };
    const r = await P.icloudDir().catch((e) => ({ error: String(e && e.message || e) }));
    if (!r || !r.path) return { error: (r && r.error) || 'iCloud Drive 를 열 수 없어요' };
    const c = cfg(); c.dir = r.path; c.on = true; c.icloud = true; save(c);
    return c;
  }
  async function stamp(p) { try { const s = await P.stat({ path: p }); return s.exists ? Math.round(s.mtime) : 0; } catch { return 0; } }
  // 이 기기 표시 — 같은 백업 폴더(앱 iCloud 폴더는 기기마다 같음)를 쓰는 다른 기기의 더 새 백업을 덮지 않으려고
  const devId = () => { let d = ls.get('iosBackupDev', null); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 8); ls.set('iosBackupDev', d); } return d; };
  const BIG = 8e6; // 이보다 큰 문서는 백그라운드에서 통째로 읽지 않음 (600MB 책을 읽다 앱이 꺼지던 것)
  /**
   * 판서를 합친 PDF: 원본을 복제하고 필기 구역만 끝에 덧붙임 (내보내기 빠른 길과 같음 — lib/pdfappend.mjs).
   * 파일은 필요한 조각만 읽음. 덧붙이기가 안 되는 PDF 는 작은 파일만 예전처럼 통째로, 큰 파일은 건너뜀 (원본 + .classpdf.json 으로 되살릴 수 있음)
   * 돌려줌: 'append' | 'none'(그릴 필기 없음) | 'full' | 'skip'
   */
  async function writeFlat(L, Cm, f, pages, out) {
    const tmp = out + '.part';
    const src = window.native && window.native.openFile ? await window.native.openFile(f.path) : await C.readBytes(f.path);
    let r = null;
    try {
      const { appendAnnotations } = await import('./lib/pdfappend.mjs');
      r = await appendAnnotations(L, src instanceof Uint8Array ? src : { length: src.length, read: (b, e) => src.read(b, e) }, pages, { includeInk: true });
    } catch (e) { if (!(e && e.name === 'Unsupported')) console.warn('[backup] 덧붙이기 실패', e); r = null; }
    if (r && !r.append.length) { await P.remove({ path: out }).catch(() => {}); return 'none'; } // 필기를 다 지웠으면 옛 (판서) 사본도 치움
    if (r) {
      try {
        await window.native.exportAppend(f.path, tmp, r.append, r.base); // 복제(같은 저장소면 APFS 복제) + 끝에 덧붙이기
        const info = P.pdfInfo ? await P.pdfInfo({ path: tmp }).catch(() => null) : null;
        if (info && info.ok === false) throw new Error('덧붙인 PDF 를 기기 엔진이 못 읽음');
        if (P.replaceFile) await P.replaceFile({ from: tmp, to: out }); else { await P.copy({ from: tmp, to: out }); P.remove({ path: tmp }).catch(() => {}); }
        return 'append';
      } catch (e) { P.remove({ path: tmp }).catch(() => {}); console.warn('[backup] 복제+덧붙이기 실패', e); }
    }
    if (!(src instanceof Uint8Array) || src.length > BIG) return 'skip';
    const flat = await Cm.flattenToOriginal(L, src, pages, { includeInk: true });
    await C.writeBytes(out, flat);
    return 'full';
  }

  async function run(opts = {}) {
    if (running) return running;
    running = (async () => {
      const c = cfg();
      if (!c.dir) return { done: 0, err: '백업 폴더를 고르지 않았어요' };
      const root = `${c.dir}/${ROOT}`;
      await P.mkdir({ path: root }).catch(() => {});
      const marks = ls.get('iosBackupMarks', {});
      const tree = await window.__iosLib.scan();
      let done = 0;
      const errs = [];
      const L = opts.flat !== false && c.flat ? await import('./vendor/pdf-lib.mjs').catch(() => null) : null;
      const Cm = L ? await import('./lib/compose.mjs').catch(() => null) : null;
      for (const f of tree.files) {
        if (f.cloud) continue;
        if (f.rel.split('/').includes(ROOT)) continue; // 보관함에 들어온 백업 사본(예전 가져오기)은 다시 백업하지 않음 — 백업 안에 백업이 끝없이 깊어지던 것
        const ann = C.annPath(f.path), recDir = C.recDirOf(f.rel);
        const key = `${Math.round(f.mtime)}|${await stamp(ann)}|${await stamp(recDir + '/index.json')}`;
        if (marks[f.rel] === key && !opts.all) continue;
        try {
          let dst = `${root}/${f.rel}`;
          const aj = await C.readJson(ann);
          // 같은 자리 백업이 다른 기기 것이고 더 새것이면 덮지 않고 '<기기> 기기/' 아래로 (11/25 검토)
          const old = await C.readJson(`${dst}.classpdf.json`).catch(() => null);
          if (old && old !== 'pending' && old.backupDev && old.backupDev !== devId() && (old.savedAt || 0) > ((aj && aj !== 'pending' && aj.savedAt) || 0)) dst = `${root}/${devId()} 기기/${f.rel}`;
          await P.copy({ from: f.path, to: dst });
          if (aj && aj !== 'pending') {
            await C.writeJson(`${dst}.classpdf.json`, { ...aj, backupDev: devId() });
            // 합친 PDF 는 덤 — 실패해도 원본+판서 백업은 됐으니 표시는 남김 (예전엔 실패하면 10분마다 600MB 를 다시 읽었음)
            if (L && Cm) {
              try { await writeFlat(L, Cm, f, (aj.pages || []).map((p) => ({ strokes: [], covers: [], regions: [], ...(p || {}) })), `${dst.replace(/\.pdf$/i, '')} (판서).pdf`); }
              catch (e) { console.warn('[backup] 판서 합친 PDF 실패', f.rel, e); }
            }
          }
          const ri = await C.readJson(recDir + '/index.json');
          if (ri && ri !== 'pending' && (ri.recs || []).length) {
            await P.mkdir({ path: `${dst}.rec` }).catch(() => {});
            await C.writeJson(`${dst}.rec/index.json`, ri);
            for (const r of ri.recs) await P.copy({ from: `${recDir}/${r.file}`, to: `${dst}.rec/${r.file}` }).catch(() => {});
          }
          marks[f.rel] = key; done++;
        } catch (e) { errs.push(f.rel + ': ' + (e && e.message || e)); }
      }
      ls.set('iosBackupMarks', marks);
      c.last = Date.now(); c.lastErr = errs[0] || null; save(c);
      return { done, errs };
    })().finally(() => { running = null; });
    return running;
  }

  /**
   * 백업 폴더에서 되살리기: 우리 형식(.classpdf.json)이 있는 문서를 판서·녹음과 함께.
   * 파일마다 따로 처리해서 하나가 실패해도(아직 iCloud 에서 안 내려받음·손상) 나머지는 되살림.
   * 복사한 뒤 크기가 원본과 같은지, 기기 엔진이 열 수 있는지 확인 — 큰 책이 반만 내려받힌 채 복사돼 흰 쪽으로 열리던 것을 막음.
   * 돌려줌: { n, failed: [{ rel, why }], total } (onProgress(done, total, rel) 로 진행 알림)
   */
  async function restore(onProgress) {
    const r = await P.pickImport();
    if (!r || !r.path) return null;
    let root = r.path;
    try { const items = (await P.list({ path: root })).items || []; if (items.some((i) => i.dir && i.name === ROOT)) root += '/' + ROOT; } catch {}
    const found = [], jsons = new Set();
    const walk = async (d, rel, depth) => {
      let items = []; try { items = (await P.list({ path: d })).items || []; } catch { return; }
      for (const it of items) {
        const p = d + '/' + it.name, rr = rel ? rel + '/' + it.name : it.name;
        if (it.dir) { if (!/\.rec$/.test(it.name) && it.name !== ROOT && depth < 24) await walk(p, rr, depth + 1); } // 백업 안에 또 들어간 백업(예전 가져오기 되풀이)은 건너뜀
        else if (/\.pdf$/i.test(it.name) && !/ \(판서\)\.pdf$/.test(it.name)) found.push({ p, rel: rr, size: it.size || 0, cloud: !!it.cloud });
        else if (/\.pdf\.classpdf\.json$/i.test(it.name)) jsons.add(p);
      }
    };
    await walk(root, '', 0);
    let n = 0, same = 0;
    const failed = [];
    const say = (m) => { try { window.__say && window.__say(m); } catch {} };
    // 판서 JSON: iCloud 에서 아직 안 내려받았으면 받을 때까지 기다림 (예전엔 못 읽으면 판서 없이 '성공'으로 세고, 다시 눌러도 같은 크기라 건너뜀)
    const readAnn = async (f) => {
      const jp = `${f.p}.classpdf.json`;
      if (!jsons.has(jp)) return null;
      for (let t = 0; t < 120; t++) {
        try { return JSON.parse(new TextDecoder().decode(await window.__iosImport.readAll(jp))); }
        catch (e) { if (!(e && e.pending)) throw new Error('판서 파일을 읽지 못했어요 (' + (e && e.message || e) + ')'); await P.stat({ path: jp }).catch(() => null); await new Promise((res) => setTimeout(res, 1000)); }
      }
      throw new Error('판서 파일을 iCloud 에서 아직 내려받지 못했어요');
    };
    const putAnn = async (dst, aj, keep) => {
      delete aj.syncKey; delete aj.syncGen; delete aj.syncedAt; delete aj.backupDev;
      aj.syncKey = keep || 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); // 새 짝 이름 — 없으면 PDF 지문으로 원본 짝을 찾아 판서가 섞임 (복제와 같은 문제)
      await C.writeJson(C.annPath(dst), aj);
    };
    say(`[restore] 시작 ${found.length}개 · ${root.split('/').slice(-2).join('/')}`);
    for (const f of found) {
      if (onProgress) { try { onProgress(n + same + failed.length, found.length, f.rel, f.size); } catch {} }
      let dst = null;
      const t0 = Date.now();
      try {
        // 다시 눌렀을 때: 이미 되살린 같은 크기 파일은 건너뜀 (멈췄던 데서 이어 감)
        const want = `${C.docs()}/되살린 문서/${f.rel}`;
        const had = await P.stat({ path: want }).catch(() => null);
        if (had && had.exists && f.size && had.size === f.size) {
          // PDF 는 그대로여도 판서가 더 새 백업이면(또는 지난번에 판서 쓰기 전에 멈췄으면) 판서만 되살림 — 되살린 뒤 고친 판서는 덮지 않음
          const aj = await readAnn(f).catch(() => null), cur = await C.readJson(C.annPath(want)).catch(() => null);
          if (aj && (!cur || (cur !== 'pending' && (aj.savedAt || 0) > (cur.savedAt || 0)))) await putAnn(want, aj, cur && cur.syncKey);
          same++; continue;
        }
        dst = await window.__iosLib.freePath(`${C.docs()}/되살린 문서${f.rel.includes('/') ? '/' + f.rel.slice(0, f.rel.lastIndexOf('/')) : ''}`, f.rel.split('/').pop().replace(/\.pdf$/i, ''), '.pdf');
        say(`[restore] ${n + same + failed.length + 1}/${found.length} ${Math.round((f.size || 0) / 1e6)}MB · ${f.rel}`);
        if (f.cloud) {
          // 아직 iCloud 에서 안 내려받은 파일: 내려받기를 걸고 기다림 (복사가 반쪽 파일을 만들지 않게)
          let st = null;
          for (let t = 0; t < 120; t++) { st = await P.stat({ path: f.p }).catch(() => null); if (st && st.exists) break; await new Promise((res) => setTimeout(res, 1000)); }
          if (!st || !st.exists) throw new Error('iCloud 에서 아직 내려받지 못했어요 — 파일 앱에서 내려받은 뒤 다시 해 보세요');
          f.size = st.size || f.size;
        }
        // 클라우드에서 받아 오는 시간: 2분 + 1MB 당 0.5초 (700MB ≈ 8분). 넘으면 이 파일만 건너뛰고 다음으로
        await P.copy({ from: f.p, to: dst, timeout: 120 + (f.size || 0) / 2e6 });
        const got = await P.stat({ path: dst }).catch(() => null);
        if (!got || !got.exists) throw new Error('복사된 파일이 없어요');
        if (f.size && got.size !== f.size) throw new Error(`복사가 덜 됐어요 (${Math.round(got.size / 1e6)}/${Math.round(f.size / 1e6)}MB)`);
        if (P.pdfInfo) {
          const info = await P.pdfInfo({ path: dst }).catch(() => null);
          if (info && info.ok === false && !info.encrypted) throw new Error('PDF 가 손상돼 열 수 없어요' + (info.error ? ` (${info.error})` : ''));
        }
        const aj = await readAnn(f); // 못 읽으면 이 파일은 실패로 (판서 없는 사본을 '성공'으로 남기지 않음)
        if (aj) await putAnn(dst, aj); // 되살린 사본은 동기화 짝을 끊음
        const ri = await window.__iosImport.readAll(`${f.p}.rec/index.json`).then((b) => JSON.parse(new TextDecoder().decode(b))).catch(() => null);
        if (ri) { const rd = C.recDirOf(C.rel(dst)); await P.mkdir({ path: rd }); await C.writeJson(`${rd}/index.json`, ri); for (const x of ri.recs || []) await P.copy({ from: `${f.p}.rec/${x.file}`, to: `${rd}/${x.file}`, timeout: 300 }).catch(() => {}); }
        n++;
        say(`[restore]   끝 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
      } catch (e) {
        failed.push({ rel: f.rel, why: String(e && e.message || e) });
        say(`[restore]   실패 ${((Date.now() - t0) / 1000).toFixed(1)}초 · ${String(e && e.message || e)}`);
        if (dst) P.remove({ path: dst }).catch(() => {}); // 반쪽 파일은 남기지 않음
      }
    }
    say(`[restore] 끝 · 새로 ${n} · 이미 있음 ${same} · 실패 ${failed.length}`);
    return { n, same, failed, total: found.length };
  }

  // 자동: 앱을 내릴 때 + 10분마다 (바뀐 것만)
  const auto = () => { const c = cfg(); if (c.on && c.dir && window.__iosLib) run().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (window.__app && window.__app.flushAnn) window.__app.flushAnn().catch(() => {}).then(auto); else auto(); } });
  setInterval(auto, 10 * 60 * 1000);

  window.__iosBackup = { cfg, save, pick, pickICloud, run, restore };
})();
