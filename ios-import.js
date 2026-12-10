// 굿노트·노타빌리티에서 옮기기 (아이패드)
// - 파일 가져오기: .goodnotes / .note / .ntb / .pdf / .zip 을 골라서 → 우리 PDF + 판서(지울 수 있는 획) + 녹음
// - 백업 폴더 연결: 굿노트·노타빌리티 자동 백업 폴더(구글 드라이브 등)를 한 번 고르면 폴더 구조 그대로 가져오고,
//   '계속 따라오기'를 켜 두면 앱을 열 때마다 새로 생기거나 바뀐 노트만 다시 가져옴
(function () {
  'use strict';
  const C = window.__iosCore;
  if (!C || !C.P) return;
  const { P, el } = C;
  const EXT = /\.(inkover|goodnotes|note|ntb|pdf|zip|pptx?|ppsx?|potx?|docx?|dotx|rtf)$/i;
  const OFFICE = /\.(pptx?|ppsx?|potx?|docx?|dotx|rtf)$/i; // PPT·워드 → 기기(WebKit)로 PDF 로 바꿔 넣음 (11/17)
  const OUR_BACKUP = '수업 PDF 백업'; // ios-backup.js ROOT
  let mods = null;
  async function load() {
    if (!mods) mods = Promise.all([import('./vendor/pdf-lib.mjs'), import('./lib/import/convert.mjs')]).then(([L, cv]) => ({ L, cv }));
    return mods;
  }
  /** 바깥 폴더(파일 제공자) 파일도 읽기 — 4MB 씩 */
  async function readAll(p) {
    const N = 4 << 20;
    const first = await P.readBase64({ path: p, offset: 0, length: N });
    if (first.pending) throw PendingErr(p);
    const out = new Uint8Array(first.size || 0);
    let o = 0;
    const put = (b64) => { const s = atob(b64); const n = Math.min(s.length, out.length - o); for (let i = 0; i < n; i++) out[o + i] = s.charCodeAt(i); o += n; };
    put(first.data);
    for (let off = N; off < first.size; off += N) put((await P.readBase64({ path: p, offset: off, length: N })).data); // 조각마다 바로 풀어 넣음 (예전엔 전부 모았다가 풀어서 파일 크기의 3배 넘게 씀)
    return o === out.length ? out : out.subarray(0, o);
  }
  // 아직 기기에 없는 파일(iCloud·구글 드라이브에만 있음): stat 할 때마다 내려받기를 요청하고, 받아질 때까지 기다림
  const PendingErr = (p) => { const e = new Error('아직 내려받는 중이에요'); e.pending = true; e.path = p; return e; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function ensureLocal(p, ms = 90000, onTick) {
    const t0 = Date.now();
    let miss = 0;
    for (let i = 0; ; i++) {
      let st = null;
      try { st = await P.stat({ path: p }); } catch {}
      if (st && st.exists && !st.pending) return st;
      // 파일도 없고 받는 중도 아님(지워짐) → 두 번 연속이면 바로 포기 (2분씩 기다리지 않게)
      if (st && !st.exists && !st.pending) { if (++miss >= 2) return null; } else miss = 0;
      if (Date.now() - t0 > ms) return null;
      if (onTick) onTick(Math.round((Date.now() - t0) / 1000));
      await wait(Math.min(3000, 700 + i * 300));
    }
  }
  // 가져오다 앱이 꺼지면(큰 노트로 메모리가 모자라 화면이 다시 시작) 어떤 파일이었는지 남겨 둠 → 다음에 그 파일은 건너뛰고 나머지를 이어서
  const INFL = 'importInflight', CRASH = 'importCrashed';
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const crashVer = (m) => (!m ? 0 : typeof m === 'object' ? m.v || 1 : 1); // 예전 기록(횟수 숫자)은 예전 방식(1)에서 꺼진 것
  // 확장자 없이 받은 PDF(메신저로 받은 서식 등): 앞 1KB 에 '%PDF-' 가 있으면 PDF 로 봄 (11/25)
  async function sniffPdf(p) {
    try { const r = await P.readBase64({ path: p, offset: 0, length: 1024 }); return !!(r && r.data && atob(r.data).includes('%PDF-')); } catch { return false; }
  }
  const kindOf = (name) => /\.inkover$/i.test(name) ? 'inkover' : OFFICE.test(name) ? 'office' : /\.goodnotes$/i.test(name) ? 'goodnotes' : /\.(note|ntb)$/i.test(name) ? 'notability' : /\.pdf$/i.test(name) ? 'pdf' : /\.zip$/i.test(name) ? 'zip' : null;

  // ---------- 기기 엔진으로 가져오기 (P.buildPdf 가 있는 앱) ----------
  const NATIVE = () => !!(P && P.buildPdf);
  // 지금 파일에서 하는 일 (진행 창에 보임 — 큰 파일이 멈춘 건지 하는 중인지 알게)
  let phase = '';
  const setPhase = (x) => { phase = x; };
  const say = (t) => { try { window.__say && window.__say(t); } catch {} };
  // PPT 바꾸기 진행 (기기가 알려 줌: 여는 중 / 슬라이드 n/총)
  let officeStep = null;
  if (P && P.addListener) { try { P.addListener('officeProgress', (e) => { officeStep = e && e.total ? `${e.done}/${e.total}쪽` : (e && e.stage) || null; }); } catch {} }
  const IMP_VER = () => (NATIVE() ? 3 : 1); // 가져오는 방식 판 — 예전 방식에서 꺼진 파일은 새 방식으로 한 번 더 해 봄 (3: 쪽마다 바로 파일에 씀 — 큰 노트 메모리)
  const dec64 = (b64) => { const s = atob(b64 || ''); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  /** 바깥 폴더 파일을 조각으로 읽는 도구 (zip.mjs openZip 에 넘김) */
  function fileReader(p, size) {
    return { size, read: async (o, l) => { const r = await P.readBase64({ path: p, offset: o, length: l }); if (!r || r.pending) throw PendingErr(p); return dec64(r.data); } };
  }
  /** zip 안 항목을 파일로 풀기. 기기가 할 수 있으면(P.unzipEntry) 원본 파일에서 바로 풀어 씀 — 큰 첨부가 웹(자바스크립트)을 아예 안 거침.
   *  못 하면 4MB 씩 읽어 풀고 모아 덧붙여 씀 */
  async function extractTo(zip, entry, path, srcPath) {
    if (P.unzipEntry && srcPath && zip.locate) {
      const loc = await zip.locate(entry);
      if (loc.method === 0 || loc.method === 8) { const r = await P.unzipEntry({ path: srcPath, start: loc.start, csize: loc.csize, size: loc.size, method: loc.method, to: path }); if (r && r.pending) throw PendingErr(srcPath); return (r && r.size) || 0; }
    }
    let parts = [], n = 0, first = true;
    const flush = async () => {
      if (!n && !first) return;
      const u = parts.length === 1 ? parts[0] : (() => { const o = new Uint8Array(n); let k = 0; for (const x of parts) { o.set(x, k); k += x.length; } return o; })();
      await P.writeBase64({ path, data: b64(u), append: !first });
      first = false; parts = []; n = 0;
    };
    const total = await zip.extract(entry, async (c) => { parts.push(c); n += c.length; if (n >= (4 << 20)) await flush(); });
    await flush();
    return total;
  }
  async function importNative(srcPath, size, kind, to, rel, name, cv) {
    const tmp = `${C.cache()}/import-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await P.mkdir({ path: tmp }).catch(() => {});
    try {
      const got = new Map();
      let k = 0;
      const fileOf = async (entry, ext) => {
        if (!entry) return null;
        if (!got.has(entry)) got.set(entry, (async () => { const p = `${tmp}/a${k++}.${ext}`; try { await extractTo(src0.zip, entry, p, srcPath); return p; } catch (e) { console.warn('extract', entry, e); return null; } })());
        return got.get(entry);
      };
      let src0 = null;
      const measure = async (entry) => {
        const f = await fileOf(entry, 'pdf');
        if (!f) return null;
        const info = await P.pdfInfo({ path: f }).catch(() => null);
        return info && info.ok && Array.isArray(info.sizes) ? info.sizes.map((s) => (Array.isArray(s) ? s : [s.w, s.h])) : null;
      };
      // readForeign 이 measure 를 부를 때 zip 이 필요 → openZip 결과를 먼저 잡아 둠
      setPhase('노트 받아 오는·여는 중');
      const reader = fileReader(srcPath, size);
      const { openZip } = await import('./lib/import/zip.mjs');
      const zip = await openZip(reader);
      src0 = { zip };
      const src = await cv.readForeign(reader, kind, null, { measure });
      src0 = src;
      setPhase(`PDF 만드는 중${src && src.pages && src.pages.length ? ` (${src.pages.length}쪽)` : ''}`);
      const recDir = C.recDirOf(rel);
      const recFiles = [];
      const d = await cv.buildDocNative(src, {
        tmp, fileOf, to,
        extract: (z, entry, p) => extractTo(z, entry, p, srcPath),
        buildPdf: (o) => P.buildPdf(o),
        audioTo: (a) => { const f = `${a.id}.${a.ext}`; recFiles.push(f); return `${recDir}/${f}`; },
      });
      // 원본 쪽 글자를 따로 저장 (11/16): 기기가 쪽을 다시 그리면 한글 글자층이 깨져 찾기가 안 됨 → 원본 PDF 에서 줄마다 글자를 읽어
      // 이 문서의 글자 저장본에 넣고 _twin 표시 — 찾기는 이 글자를 씀 (임시 폴더를 지우기 전에)
      if (d.bgMap && d.bgMap.some(Boolean) && P.pdfPageTexts && window.native && window.native.textCachePut) {
        setPhase('원본 글자 옮기는 중');
        try {
          const N = d.bgMap.length, B = 25;
          let first = true;
          for (let a = 0; a < N; a += B) {
            const idx = [], want = [];
            for (let i = a; i < Math.min(N, a + B); i++) if (d.bgMap[i]) { idx.push(i); want.push(d.bgMap[i]); }
            if (!want.length) continue;
            const r = await P.pdfPageTexts({ pages: want });
            const put = {};
            (r && r.texts || []).forEach((items, k) => { if (Array.isArray(items) && items.length) put[idx[k]] = items; });
            if (first) { put._twin = 1; first = false; }
            if (Object.keys(put).length) await window.native.textCachePut(to, put);
          }
        } catch (e) { console.warn('[import] 원본 글자 옮기기 실패', e); }
      }
      setPhase('필기·녹음 저장 중');
      if (d.audio.length || recFiles.length) await P.mkdir({ path: recDir }).catch(() => {});
      return finishImport(to, rel, name, src, d, d.audio.map((a) => ({ id: a.id, file: `${a.id}.${a.ext}`, name: a.name, at: Date.now(), from: src.kind })));
    } finally { P.remove({ path: tmp }).catch(() => {}); }
  }
  async function finishImport(to, rel, name, src, d, recs) {
    if (recs.length) {
      const dir = C.recDirOf(rel);
      const old = await C.readJson(`${dir}/index.json`).catch(() => null);
      const keep = old && old !== 'pending' ? (old.recs || []).filter((r) => !r.from && !recs.some((x) => x.id === r.id)) : [];
      await C.writeJson(`${dir}/index.json`, { version: 1, recs: keep.concat(recs) });
    }
    await C.writeJson(C.annPath(to), { version: 1, pageCount: d.pages.length, pages: d.pages, importedFrom: { kind: src.kind, name, at: Date.now() } });
    return { path: to, kind: src.kind, stats: d.stats, audio: recs.length };
  }

  /** 파일 하나 → 문서 폴더 destDirAbs 에 PDF·판서·녹음으로. 만든 PDF 경로를 돌려줌 */
  /** pptx 안: 보이는 슬라이드 수 · 세로/가로 비율 */
  async function pptxMeta(p, size) {
    const { openZip } = await import('./lib/import/zip.mjs');
    const zip = await openZip(fileReader(p, size));
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    let hidden = 0;
    for (const n of names) { try { const x = await zip.file(n).async('string'); if (/<p:sld\b[^>]*\bshow="0"/.test(x.slice(0, 2000))) hidden++; } catch {} }
    const pres = zip.file('ppt/presentation.xml');
    const xml = pres ? await pres.async('string') : '';
    const m = /<p:sldSz\b[^>]*>/.exec(xml);
    const cx = m && /\bcx="(\d+)"/.exec(m[0]), cy = m && /\bcy="(\d+)"/.exec(m[0]);
    const aspect = cx && cy ? +cy[1] / +cx[1] : 0;
    return { slides: Math.max(0, names.length - hidden), slidesAll: names.length, aspect };
  }
  /** PPT·워드 → PDF (기기의 WebKit). 슬라이드 수·비율을 알려 주면 슬라이드마다 정확히 한 쪽 */
  async function officeConvert(srcPath, to, name, waitMs) {
    const t0 = Date.now();
    const st = await ensureLocal(srcPath, waitMs || 120000);
    if (!st) throw PendingErr(srcPath);
    // pptx: 슬라이드 수·비율을 기기에 알려 줌 → 슬라이드마다 정확히 한 쪽으로 자름 (11/17 — 모르면 A4 로 잘려 슬라이드가 두 쪽에 걸쳤음)
    let meta = {};
    if (/\.(pptx|ppsx|potx)$/i.test(name)) { try { meta = await pptxMeta(srcPath, st.size); } catch (e) { console.warn('pptx 정보', e); } }
    const t1 = Date.now();
    const r = await P.officeToPdf({ path: srcPath, to, ...meta });
    say(`[office] ${name} ${Math.round((st.size || 0) / 1e6)}MB · 슬라이드 ${meta.slides || '?'} · 정보 ${((t1 - t0) / 1000).toFixed(1)}초 · 바꾸기 ${((Date.now() - t1) / 1000).toFixed(1)}초 · ${r && r.ok ? r.pages + '쪽 ' + (r.how || '') : (r && r.error)}`);
    if (r && r.ok) r.slides = meta.slides || 0;
    return r;
  }
  // 받은 PPT·워드를 '어디에 넣을까요?' 창이 떠 있는 동안 미리 바꿔 둠 — 고르고 나면 바로 끝나게 (한 번에 하나씩)
  const preOffice = new Map();
  let preTail = Promise.resolve();
  function preConvert(paths) {
    if (!P.officeToPdf || !P.move) return;
    for (const p of paths) {
      const name = p.split('/').pop().replace(/^[0-9A-F]{8}-/i, '');
      if (kindOf(name) !== 'office' || preOffice.has(p)) continue;
      const tmp = `${C.cache()}/import-pre/${p.split('/').pop().replace(/\.[^.]+$/, '')}.pdf`;
      const job = preTail.then(async () => {
        await P.mkdir({ path: `${C.cache()}/import-pre` }).catch(() => {});
        try { const r = await officeConvert(p, tmp, name); return r && r.ok ? { ok: true, tmp, pages: r.pages, how: r.how, slides: r.slides } : { ok: false, error: (r && r.error) || 'PDF로 바꾸지 못했어요' }; }
        catch (e) { return { ok: false }; } // 받아 오기 실패 등은 가져올 때 다시 해 봄
      });
      preTail = job.catch(() => {});
      preOffice.set(p, job);
    }
  }
  function dropPre(paths) {
    for (const p of paths) { const j = preOffice.get(p); if (!j) continue; preOffice.delete(p); j.then((r) => { if (r && r.tmp) P.remove({ path: r.tmp }).catch(() => {}); }); }
  }
  // 잉크오버 파일(.inkover = 원본 PDF + 필기): PDF 는 기기가 zip 에서 바로 풀고, 필기는 판서 파일로 (11/25)
  async function importInkover(srcPath, to, opts) {
    setPhase('잉크오버 파일 푸는 중');
    const st = await ensureLocal(srcPath, opts.waitMs || 120000);
    if (!st) throw PendingErr(srcPath);
    const [{ openZip }, ik] = await Promise.all([import('./lib/import/zip.mjs'), import('./lib/inkpack.mjs')]);
    const zip = await openZip(fileReader(srcPath, st.size));
    const r = await ik.readInkoverMeta(zip);
    if (!r) throw new Error('잉크오버 파일이 아니거나 망가졌어요');
    // 옆 '.part' 에 다 푼 뒤 제 이름으로 (중간에 끊기면 반쪽 PDF 가 보관함에 남던 것 — 11/25 검토)
    const part = to + '.part';
    try {
      await extractTo(zip, 'document.pdf', part, srcPath);
      // 계속 따라오기로 다시 가져올 때는 같은 이름이 이미 있음 → 바꿔 끼움
      const ex = (await P.stat({ path: to }).catch(() => ({}))).exists;
      if (ex && P.replaceFile) await P.replaceFile({ from: part, to });
      else { if (ex) await P.remove({ path: to }).catch(() => {}); await P.move({ from: part, to }); }
    }
    catch (e) { await P.remove({ path: part }).catch(() => {}); throw e; }
    const n = (r.meta && r.meta.pageCount) || (r.ink && r.ink.pageCount) || 0;
    // 사진 테이프 무늬: 이 기기에 등록 (같은 id 의 다른 그림이 이미 있으면 새 id 로 바꿔 판서에 반영)
    let remap = null;
    if (r.patterns && r.patterns.length) { try { remap = await (await import('./tapeimg.mjs')).addReceivedTapeImgs(r.patterns); } catch (e) { console.warn('[inkover] 테이프 무늬 등록 실패', e); } }
    if (r.ink && Array.isArray(r.ink.pages) && r.ink.pages.some(Boolean)) await C.writeJson(C.annPath(to), ik.inkForImport(r.ink, n, remap));
    return { path: to, kind: 'inkover', stats: { pages: n || null } };
  }
  async function importOne(srcPath, destDirAbs, opts = {}) {
    const name = opts.name || srcPath.split('/').pop().replace(/^[0-9A-F]{8}-/i, ''); // 고르기·받기로 온 파일만 앞의 임시 번호를 뗌
    const base = window.__iosLib.safeName(name.replace(EXT, '')) || '가져온 노트';
    let kind = kindOf(name);
    await P.mkdir({ path: destDirAbs }).catch(() => {});
    const to = opts.to || await window.__iosLib.freePath(destDirAbs, base, '.pdf');
    if (kind === 'office') {
      if (!P.officeToPdf) throw new Error('이 버전에선 PPT·워드를 못 바꿔요 (앱 업데이트 필요) — 파워포인트·키노트에서 PDF로 보내 주세요');
      setPhase('PDF로 바꾸는 중 (애니메이션은 빠져요)');
      // 받자마자 미리 바꿔 두던 것(어디에 넣을지 고르는 동안)이 있으면 그 결과를 옮기기만 함 (11/17)
      const pre = preOffice.get(srcPath);
      if (pre) {
        preOffice.delete(srcPath);
        const r = await pre;
        if (r && r.ok) {
          const mv = await P.move({ from: r.tmp, to }).catch(() => null);
          if (mv !== null && (await P.stat({ path: to }).catch(() => ({}))).exists) return { path: to, kind, stats: { pages: r.pages || null, how: r.how || '', slides: r.slides || 0 } };
        } else if (r && r.error) throw new Error(r.error);
      }
      const r = await officeConvert(srcPath, to, name, opts.waitMs);
      if (!r || !r.ok) throw new Error((r && r.error) || 'PDF로 바꾸지 못했어요');
      return { path: to, kind, stats: { pages: r.pages || null, how: r.how || '', slides: r.slides || 0 } };
    }
    if (kind === 'inkover') return importInkover(srcPath, to, opts);
    if (kind === 'pdf') {
      setPhase('PDF 받아 오는·복사하는 중');
      if (!(await ensureLocal(srcPath, opts.waitMs || 120000))) throw PendingErr(srcPath);
      const cr = await P.copy({ from: srcPath, to });
      if (cr && cr.pending) throw PendingErr(srcPath);
      return { path: to, kind, stats: { pages: null } };
    }
    const st0 = await ensureLocal(srcPath, opts.waitMs || 120000);
    if (!st0) throw PendingErr(srcPath);
    if (kind === 'zip') kind = null; // 노타빌리티 공유 zip 등 — 안을 보고 앎
    const { L, cv } = await load();
    const rel = C.rel(to);
    // 기기 엔진으로 만들기 (새 앱): zip 은 필요한 조각만 읽고, 첨부는 파일로 바로 풀고, PDF 는 기기가 만듦 → 수백 MB 노트도 메모리에 다 안 올림
    if (NATIVE() && !opts.legacy) {
      try { return await importNative(srcPath, st0.size, kind, to, rel, name, cv); }
      catch (e) { if (e && e.pending) throw e; if (!(st0.size < (60 << 20))) throw e; console.warn('native import → pdf-lib', e); } // 작은 파일만 예전 길로 다시
    }
    const bytes = await readAll(srcPath);
    const src = await cv.readForeign(bytes, kind, L);
    const d = await cv.buildDoc(L, src);
    await C.writeBytes(to, d.pdf);
    // 녹음: 문서의 녹음 폴더에 (획마다 시각이 이어져 있음)
    const recs = [];
    if (d.audio.length) {
      const dir = C.recDirOf(rel);
      await P.mkdir({ path: dir }).catch(() => {});
      for (const a of d.audio) { const f = `${a.id}.${a.ext}`; await C.writeBytes(`${dir}/${f}`, a.bytes); recs.push({ id: a.id, file: f, name: a.name, at: Date.now(), from: src.kind }); }
      // 다시 가져올 때 이 앱에서 한 녹음은 남김
      const old = await C.readJson(`${dir}/index.json`).catch(() => null);
      const keep = old && old !== 'pending' ? (old.recs || []).filter((r) => !r.from && !recs.some((x) => x.id === r.id)) : [];
      await C.writeJson(`${dir}/index.json`, { version: 1, recs: keep.concat(recs) });
    }
    await C.writeJson(C.annPath(to), { version: 1, pageCount: d.pages.length, pages: d.pages, importedFrom: { kind: src.kind, name, at: Date.now() } });
    return { path: to, kind: src.kind, stats: d.stats, audio: recs.length };
  }

  // 가져오기는 한 번에 하나씩 (같은 이름 자리를 둘이 잡거나 파일이 섞여 써지지 않게)
  let qTail = Promise.resolve();
  const serial = (fn) => (...a) => { const r = qTail.then(() => fn(...a)); qTail = r.catch(() => {}); return r; };

  // ---------- 진행 창 ----------
  function progress(title) {
    const bg = el('div', 'ios-modal');
    const box = el('div', 'ios-box dlg w420');
    const h = el('div', 'dlg-h'), bd = el('div', 'dlg-b');
    const t = el('b', '', title), msg = el('p', '', ''), sub = el('p', 'imp-sub', ''), bar = el('div', 'imp-bar'), fill = el('i');
    bar.appendChild(fill);
    h.appendChild(t); bd.append(msg, sub, bar); box.append(h, bd); bg.appendChild(box); document.body.appendChild(bg);
    return { set(i, n, text, note) { fill.style.width = (n ? (i / n) * 100 : 0) + '%'; msg.textContent = text || ''; sub.textContent = note || ''; sub.hidden = !note; }, close() { bg.remove(); } };
  }

  // ---------- 어디에 넣을까 (굿노트처럼): 새 문서로 (폴더 고르기) / 기존 문서 뒤에 붙이기 ----------
  function chooseDest(destRel, n, fromFolder) {
    const L = window.__iosLib;
    return new Promise((resolve) => {
      let folder = destRel || '가져온 노트';
      const bg = el('div', 'ios-modal');
      const box = el('div', 'ios-box imp-dest dlg');
      const h = el('div', 'dlg-h'); h.appendChild(el('b', '', fromFolder ? `'${fromFolder}' 폴더 (파일 ${n}개)를 어디에 넣을까요?` : n > 1 ? `파일 ${n}개를 어디에 넣을까요?` : '어디에 넣을까요?')); box.appendChild(h);
      const bd = el('div', 'dlg-b');
      const done = (v) => { bg.remove(); resolve(v); };
      const fname = () => folder ? folder.split('/').pop() : '문서 (맨 위)';
      // 1) 새 문서로
      const a = el('div', 'imp-opt');
      a.appendChild(el('b', '', '넣을 폴더'));
      const fb = el('button', 'imp-folder row lg'); const fbPaint = () => { fb.innerHTML = '<svg aria-hidden="true"><use href="#i-open"/></svg>'; fb.append(el('span', 'imp-folder-nm', fname()), el('small', 'imp-folder-chg', '바꾸기')); }; fbPaint(); fb.type = 'button';
      fb.onclick = async () => { if (!L || !L.pickFolder) return; const d = await L.pickFolder('넣을 폴더', folder); if (d) { folder = d.rel; fbPaint(); } };
      const go = el('button', 'btn lg filled pri', n > 1 ? `${n}개 가져오기` : '가져와서 열기'); go.type = 'button'; go.dataset.act = 'imp-go';
      go.onclick = () => done({ mode: 'new', dest: folder });
      a.append(fb, go);
      // 2) 기존 문서에 합치기
      // 11/30: 붙이기는 가끔 쓰는 일 → 접어 두고 [기존 문서 뒤에 붙이기…]를 누를 때만 펼침 (처음 창이 한눈에 들어오게)
      const b = el('div', 'imp-opt imp-merge');
      const bt = el('button', 'imp-more row lg'); bt.type = 'button'; bt.dataset.act = 'imp-merge-open';
      bt.append(el('span', '', '기존 문서 뒤에 붙이기…'));
      b.appendChild(bt);
      const bx = el('div', 'imp-merge-bx'); bx.hidden = true;
      bx.appendChild(el('p', '', '고른 문서의 마지막 쪽 뒤에 쪽을 이어 붙여요 (필기·녹음도 같이).'));
      const q = el('input', 'imp-q field'); q.type = 'search'; q.placeholder = '문서 이름 찾기';
      const list = el('div', 'imp-docs');
      const all = (() => { const t = L && L.tree && L.tree(); return t ? [] .concat(...Object.values(t.all).map((d) => d.files)) : []; })();
      const paint = () => {
        list.replaceChildren();
        const k = q.value.trim().toLowerCase();
        const fs = all.filter((f) => !k || f.rel.toLowerCase().includes(k)).sort((x, y) => (y.mtime || 0) - (x.mtime || 0)).slice(0, 60);
        if (!fs.length) list.appendChild(el('p', 'imp-none', all.length ? '맞는 문서가 없어요' : '보관함에 문서가 없어요'));
        for (const f of fs) {
          const it = el('button', 'imp-doc row lg'); it.type = 'button';
          it.append(el('b', '', f.name), el('small', '', f.dir && f.dir.rel ? f.dir.rel : '문서'));
          it.onclick = () => done({ mode: 'merge', target: f.rel, name: f.name });
          list.appendChild(it);
        }
      };
      q.oninput = paint;
      bx.append(q, list); b.appendChild(bx);
      bt.onclick = () => { bx.hidden = !bx.hidden; bt.classList.toggle('on', !bx.hidden); if (!bx.hidden) { paint(); q.focus(); } };
      const row = el('div', 'ios-btns dlg-f'); const no = el('button', 'btn lg', '취소'); no.type = 'button'; no.onclick = () => done(null); row.appendChild(no);
      bd.append(a, b); box.append(bd, row); bg.appendChild(box); document.body.appendChild(bg);
    });
  }

  /** 가져온 PDF(+판서·녹음) 를 기존 문서 뒤에 붙임 */
  async function mergeInto(targetRel, part) {
    const to = C.abs(targetRel);
    let before, added;
    if (P.mergePdf) {
      const r = await P.mergePdf({ to, from: [part.path] });
      before = r.before; added = r.added[0];
    } else { // 시뮬·데스크톱: pdf-lib
      const { L } = await load();
      const A = await L.PDFDocument.load(await readAll(to), { ignoreEncryption: true });
      const B = await L.PDFDocument.load(await readAll(part.path), { ignoreEncryption: true });
      before = A.getPageCount();
      for (const pg of await A.copyPages(B, B.getPageIndices())) A.addPage(pg);
      added = B.getPageCount();
      await C.writeBytes(to, await A.save());
    }
    // 판서: 앞 문서 쪽 수에 맞춰 이어 붙임
    const ta = await C.readJson(C.annPath(to)).catch(() => null);
    const sa = await C.readJson(C.annPath(part.path)).catch(() => null);
    const tp = (ta && ta !== 'pending' && ta.pages) || [];
    const sp = (sa && sa !== 'pending' && sa.pages) || [];
    // 녹음: 가져온 녹음 id 는 늘 nb0·gn0… → 붙일 문서에 같은 id 가 있으면 새 id 로 (안 그러면 녹음 파일을 덮어쓰거나 빠뜨림)
    const sd = C.recDirOf(C.rel(part.path)), td = C.recDirOf(targetRel);
    const si = await C.readJson(`${sd}/index.json`).catch(() => null);
    const srecs = si && si !== 'pending' ? si.recs || [] : [];
    const ti = srecs.length ? await C.readJson(`${td}/index.json`).catch(() => null) : null;
    const old = ti && ti !== 'pending' ? ti.recs || [] : [];
    const ren = new Map();
    {
      const used = new Set(old.map((o) => o.id)), usedF = new Set(old.map((o) => o.file));
      for (const r of srecs) {
        if (!used.has(r.id) && !usedF.has(r.file)) { used.add(r.id); usedF.add(r.file); continue; }
        let nid;
        do nid = r.id + '-' + Math.random().toString(36).slice(2, 7); while (used.has(nid));
        used.add(nid);
        const file = String(r.file || '').startsWith(r.id) ? nid + r.file.slice(r.id.length) : nid + '-' + r.file;
        usedF.add(file);
        ren.set(r.id, { id: nid, file });
      }
    }
    const reRec = (pa) => (!pa || !ren.size || !Array.isArray(pa.strokes) ? pa : { ...pa, strokes: pa.strokes.map((st) => (st && st.rec && ren.has(st.rec.id) ? { ...st, rec: { ...st.rec, id: ren.get(st.rec.id).id } } : st)) });
    const pages = [];
    for (let i = 0; i < before; i++) pages.push(tp[i] || null);
    for (let i = 0; i < added; i++) pages.push(reRec(sp[i]) || null);
    if (pages.some(Boolean)) await C.writeJson(C.annPath(to), { ...(ta && ta !== 'pending' ? ta : { version: 1 }), version: 1, pageCount: before + added, pages: pages.map((x) => x || { strokes: [] }) });
    // 녹음: 붙인 문서의 녹음 폴더로 옮기고 목록 합치기
    if (srecs.length) {
      await P.mkdir({ path: td }).catch(() => {});
      const moved = srecs.map((r) => (ren.has(r.id) ? { ...r, ...ren.get(r.id) } : r));
      for (let i = 0; i < srecs.length; i++) await P.move({ from: `${sd}/${srecs[i].file}`, to: `${td}/${moved[i].file}` }).catch(() => {});
      await C.writeJson(`${td}/index.json`, { version: 1, recs: old.concat(moved) });
    }
    await P.remove({ path: part.path }).catch(() => {});
    await P.remove({ path: C.annPath(part.path) }).catch(() => {});
    await P.remove({ path: sd }).catch(() => {});
    return { before, added };
  }

  /** [가져오기] → 파일 고르기 → 어디에 넣을지 */
  async function files(destRel, given, pick, givenRels, pickOpts) {
    const r = given ? { paths: given, rels: givenRels || undefined } : await P.pickFiles(pickOpts || {});
    if (!r || !r.paths || !r.paths.length) {
      // 폴더를 골랐는데 가져올 파일이 없었음 (사진·문서만 있는 폴더 등)
      if (r && r.paths && !r.canceled && !given) await C.confirmBox({ message: '가져올 파일이 없어요', detail: '고른 곳에 잉크오버·굿노트·노타빌리티·PDF·PPT·워드 파일이 없어요.' }).catch(() => {});
      return;
    }
    // 폴더째 고름(11/25): rels[i] = '폴더이름/하위/파일' → 보관함에도 같은 폴더 구조로
    const rels = Array.isArray(r.rels) && r.rels.length === r.paths.length ? r.rels : null;
    const subOf = (i) => { if (!rels || !rels[i]) return ''; const segs = rels[i].split('/').slice(0, -1).map((x) => (window.__iosLib && window.__iosLib.safeName(x)) || x).filter(Boolean); return segs.join('/'); };
    // 받을 수 없는 파일(사진·영상 등)만 왔으면 '어디에 넣을까요?'를 묻기 전에 알려 줌 (11/25 검토)
    {
      const okOne = async (p) => EXT.test(p) || (await sniffPdf(p));
      const oks = [];
      for (const p of r.paths) oks.push(await okOne(p));
      if (!oks.some(Boolean)) {
        for (const p of r.paths) if (!given) P.remove({ path: p }).catch(() => {});
        await C.confirmBox({ message: '가져올 수 없는 파일이에요', detail: '잉크오버·굿노트·노타빌리티·PDF·PPT·워드 파일을 가져올 수 있어요.' }).catch(() => {});
        return;
      }
    }
    const where = pick || await chooseDest(destRel, r.paths.length, rels && rels[0] ? rels[0].split('/')[0] : null);
    if (!where) { dropPre(r.paths); for (const p of r.paths) if (!given) P.remove({ path: p }).catch(() => {}); return; }
    if (where.mode === 'merge') return mergeFiles(where, r.paths);
    const dest = where.dest ? C.abs(where.dest) : C.docs();
    const pg = progress('가져오는 중');
    const done = [], bad = [];
    for (let i = 0; i < r.paths.length; i++) {
      const p = r.paths[i];
      const nm = p.split('/').pop().replace(/^[0-9A-F]{8}-/i, '');
      let asName = null;
      if (!EXT.test(p)) { if (await sniffPdf(p)) asName = nm + '.pdf'; else { bad.push([p, '잉크오버·굿노트·노타빌리티·PDF·PPT·워드 파일이 아니에요']); continue; } }
      lsSet(INFL, { root: null, path: p, rel: nm, at: Date.now(), v: IMP_VER() });
      const t0 = Date.now(); setPhase(''); officeStep = null;
      const show = () => { const s = Math.round((Date.now() - t0) / 1000); pg.set(i, r.paths.length, nm, [phase, officeStep, s >= 3 ? `${s}초째` : ''].filter(Boolean).join(' · ')); };
      show(); const tick = setInterval(show, 500);
      const sub = subOf(i);
      try { done.push(await importOne(p, sub ? `${dest}/${sub}` : dest, asName ? { name: asName } : {})); } catch (e) { bad.push([p, String(e && e.message || e)]); }
      finally { clearInterval(tick); }
      lsSet(INFL, null);
      P.remove({ path: p }).catch(() => {});
    }
    pg.close();
    await finish(done, bad);
  }
  /** 가져오기 끝 (11/30): 하나면 그 문서를 바로 열고, 여럿이면 넣은 폴더를 보여 줌. 알릴 게 많을 때(못 가져온 것)만 창으로, 나머지는 잠깐 뜨는 알림으로 */
  async function finish(done, bad, res = {}) {
    const Lb = window.__iosLib;
    if (!done.length || bad.length || (res.later || []).length) { await report(done, bad, res); if (Lb) await Lb.refresh(); if (done.length === 1) openDoc(done[0].path); return; }
    const off = done.filter((d) => d.kind === 'office').length;
    const strokes = done.reduce((a, d) => a + ((d.stats && d.stats.strokes) || 0), 0);
    const au = done.reduce((a, d) => a + (d.audio || 0), 0);
    const tapes = done.reduce((a, d) => a + ((d.stats && d.stats.tapes) || 0), 0); // 굿노트 테이프 (12/02: 옮겨졌는지 바로 알 수 있게)
    const note = [strokes ? `필기 ${strokes.toLocaleString()}획 되살림` : '', tapes ? `테이프 ${tapes}개` : '', au ? `녹음 ${au}개` : '', off ? 'PPT·워드는 PDF로 바꿈' : ''].filter(Boolean).join(' · ');
    if (done.length === 1) {
      if (Lb) await Lb.refresh();
      openDoc(done[0].path);
      toast(`가져왔어요${note ? ' · ' + note : ''}`);
      return;
    }
    // 여럿: 가져온 문서들이 같이 있는 가장 가까운 폴더로 (폴더째 가져왔으면 그 폴더)
    const dirs = done.map((d) => C.rel(d.path).split('/').slice(0, -1));
    let common = dirs[0] || [];
    for (const d of dirs) { let i = 0; while (i < common.length && i < d.length && common[i] === d[i]) i++; common = common.slice(0, i); }
    if (Lb && Lb.show) await Lb.show(common.join('/')); else if (Lb) await Lb.refresh();
    toast(`${done.length}개 가져왔어요${note ? ' · ' + note : ''}`);
  }
  function openDoc(abs) { const Lb = window.__iosLib; if (Lb && Lb.openFile) return Lb.openFile(abs); if (C.openPath) C.openPath(abs); } // 보관함을 닫고 '최근'에도 남김
  async function mergeFiles(where, paths) {
    const tmp = `${C.docs()}/.classpdf/merge-tmp`;
    const pg = progress(`'${where.name || where.target}' 뒤에 붙이는 중`);
    let pages = 0; const bad = [];
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      pg.set(i, paths.length, p.split('/').pop().replace(/^[0-9A-F]{8}-/i, ''));
      let asName = null;
      if (!EXT.test(p)) { if (await sniffPdf(p)) asName = p.split('/').pop().replace(/^[0-9A-F]{8}-/i, '') + '.pdf'; else { bad.push([p, '잉크오버·굿노트·노타빌리티·PDF·PPT·워드 파일이 아니에요']); continue; } }
      try { const part = await importOne(p, tmp, asName ? { name: asName } : {}); pages += (await mergeInto(where.target, part)).added; }
      catch (e) { bad.push([p, String(e && e.message || e)]); }
      P.remove({ path: p }).catch(() => {});
    }
    pg.close();
    await C.confirmBox({ message: pages ? `${pages}쪽을 '${where.name || where.target}' 뒤에 붙였어요` : '붙이지 못했어요', detail: bad.map(([p, m]) => `· ${p.split('/').pop()}: ${m}`).join('\n') });
    if (window.__iosLib) window.__iosLib.refresh();
    if (pages && window.__app && window.__app.openPath) window.__app.openPath(C.abs(where.target)); // 붙인 문서 열기 (열려 있었으면 새로 읽음)
  }
  // 건너뛴 것: 이 앱의 백업·노트가 아닌 파일은 한 줄로 묶고, 손이 필요한 것(멈춘 노트·폴더 모양 노트 등)만 하나씩
  const short = (r) => { const a = String(r || '').split('/'); return a.length > 2 ? '…/' + a.slice(-2).join('/') : r; };
  function skipLines(sk) {
    const by = (k) => sk.filter((x) => (x.kind || 'misc') === k);
    const ours = by('ourbackup'), other = by('other'), loop = by('loop');
    const need = sk.filter((x) => !['ourbackup', 'other', 'loop'].includes(x.kind));
    const exts = {};
    for (const x of other) { const e = (/\.([^./]+)$/.exec(x.rel) || [, '기타'])[1].toLowerCase(); exts[e] = (exts[e] || 0) + 1; }
    const extTxt = Object.entries(exts).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([e, n]) => `${e} ${n}`).join(', ');
    return [
      ours.length ? `'수업 PDF 백업' 폴더${ours.length > 1 ? ` ${ours.length}곳` : ''}은 이 앱이 만든 백업이라 건너뛰었어요 (보관함에 이미 있는 문서예요 — 다른 기기로 옮길 땐 ⋯ → 백업에서 되살리기).` : '',
      other.length ? `노트가 아닌 파일 ${other.length}개는 건너뛰었어요${extTxt ? ` (${extTxt})` : ''}.` : '',
      loop.length ? `예전에 가져온 폴더가 그 안에 또 들어 있는 ${loop.length}곳은 되풀이라 건너뛰었어요.` : '',
      need.length ? `손봐야 할 것 ${need.length}개:` : '',
      ...need.slice(0, 6).map((x) => `· ${short(x.rel)}: ${x.why}`),
      need.length > 6 ? `· … 외 ${need.length - 6}개` : '',
    ];
  }
  async function report(done, bad, res = {}) {
    const strokes = done.reduce((a, d) => a + ((d.stats && d.stats.strokes) || 0), 0);
    const au = done.reduce((a, d) => a + (d.audio || 0), 0);
    const nm = (p) => p.split('/').pop().replace(/^[0-9A-F]{8}-/i, '');
    const sk = res.skipped || [];
    const off = done.filter((d) => d.kind === 'office').length;
    const tapes = done.reduce((a, d) => a + ((d.stats && d.stats.tapes) || 0), 0);
    const lines = [
      done.length > off ? `필기 ${strokes.toLocaleString()}획은 지우개로 지우고 고칠 수 있는 획으로 되살렸어요.` : '',
      tapes ? `굿노트 테이프 ${tapes}개도 톡 하면 열리는 테이프로 옮겼어요.` : '',
      off ? `PPT·워드 ${off}개는 PDF로 바꿔 넣었어요. 애니메이션은 빠지고, 아이패드에 없는 글꼴은 비슷한 글꼴로 보여요. 모양이 다르면 파워포인트·키노트에서 'PDF로 보내기'를 해서 가져오세요.` : '',
      ...done.filter((d) => d.kind === 'office' && d.stats).slice(0, 4).map((d) => `· ${nm(d.path)}: ${d.stats.slides ? `슬라이드 ${d.stats.slides}장 → ` : ''}${d.stats.pages || '?'}쪽${d.stats.how ? ` (${d.stats.how})` : ''}`),
      au ? `녹음 ${au}개도 같이 (필기와 시각이 이어져 있어요).` : '',
      res.same ? `이미 가져온 ${res.same}개는 바뀐 게 없어서 그대로 뒀어요.` : '',
      res.twins ? `같은 이름의 굿노트 파일이 있는 PDF ${res.twins}개는 굿노트 파일로 가져왔어요 (필기를 살리려고).` : '',
      (res.later || []).length ? `아직 내려받는 중인 ${res.later.length}개는 다 받아지면 저절로 마저 가져와요 (앱을 켜 두세요). ${res.later.slice(0, 3).map((f) => f.rel).join(', ')}${res.later.length > 3 ? ' …' : ''}` : '',
      bad.length ? `못 가져온 것 ${bad.length}개:` : '',
      ...bad.slice(0, 6).map(([p, m]) => `· ${nm(p)}: ${m}`),
      bad.length > 6 ? `· … 외 ${bad.length - 6}개` : '',
      ...skipLines(sk),
    ];
    await C.confirmBox({ message: done.length ? `${done.length}개 가져왔어요` : (res.later || []).length ? '아직 내려받는 중이에요' : (res.same ? '새로 가져올 게 없어요' : '가져오지 못했어요'), detail: lines.filter(Boolean).join('\n') });
  }

  // ---------- 백업 폴더 연결 ----------
  /** 드라이브 안 굿노트·노타빌리티 백업 폴더 찾기 (깊이 3까지) → [{ app, rel }] */
  async function findBackups(root, maxDepth = 3) {
    const out = [];
    const walk = async (d, rel, depth) => {
      if (depth > maxDepth || out.length >= 6) return;
      let items = [];
      try { items = (await P.list({ path: d })).items || []; } catch { return; }
      for (const it of items) {
        if (!it.dir || it.name.startsWith('.') || /\.(goodnotes|note|ntb)$/i.test(it.name)) continue;
        const r = rel ? rel + '/' + it.name : it.name;
        const app = /goodnotes/i.test(it.name) ? 'goodnotes' : /notability/i.test(it.name) ? 'notability' : null;
        if (app) out.push({ app, rel: r });
        else await walk(d + '/' + it.name, r, depth + 1);
      }
    };
    await walk(root, '', 0);
    return out;
  }
  async function scanFolder(root) {
    const out = [], skipped = [];
    const JUNK = /^(\.|~\$|Thumbs\.db$|desktop\.ini$|Icon\r?$)/i;
    const walk = async (d, rel, depth) => {
      let items = [];
      try { items = (await P.list({ path: d })).items || []; } catch (e) { skipped.push({ rel: rel || '(맨 위)', kind: 'open', why: '폴더를 열지 못했어요' }); return; }
      for (const it of items) {
        if (JUNK.test(it.name)) continue;
        const p = d + '/' + it.name, r = rel ? rel + '/' + it.name : it.name;
        if (it.dir) {
          // 이 앱이 만든 백업('수업 PDF 백업')은 남의 노트가 아님 — 이미 보관함에 있는 문서라 가져오면 두 벌이 되고, 백업 안에 또 백업이 들어가 끝없이 깊어졌음
          if (it.name === OUR_BACKUP) { skipped.push({ rel: r, kind: 'ourbackup', why: '이 앱의 백업' }); continue; }
          // 예전에 가져온 폴더('… (가져옴)')가 그 안에 또 있으면 되풀이 — 조용히 건너뜀
          if (/ \(가져옴\)$/.test(it.name) && (rel || '').split('/').includes(it.name)) { skipped.push({ rel: r, kind: 'loop', why: '되풀이 폴더' }); continue; }
          if (/\.(goodnotes|note|ntb)$/i.test(it.name)) skipped.push({ rel: r, kind: 'pkg', why: '파일이 아니라 폴더 모양이라 못 읽어요 — 쓰던 앱에서 파일로 내보내 주세요' });
          else if (depth < 30) await walk(p, r, depth + 1);
          else skipped.push({ rel: r, kind: 'deep', why: '폴더가 너무 깊어요 (30단계 넘음)' });
        } else if (/\.(goodnotes|note|ntb|pdf)$/i.test(it.name)) out.push({ path: p, rel: r, name: it.name, size: it.size, mtime: it.mtime, cloud: !!it.cloud, kind: kindOf(it.name) });
        else skipped.push({ rel: r, kind: 'other', why: '노트가 아닌 파일' });
      }
    };
    await walk(root, '', 0);
    // 굿노트 '둘 다' 백업: 같은 이름의 .goodnotes 와 .pdf 가 있으면 .goodnotes 만 (필기를 살릴 수 있어서)
    const keys = new Set(out.filter((f) => f.kind !== 'pdf').map((f) => f.rel.replace(EXT, '').toLowerCase()));
    const list = out.filter((f) => f.kind !== 'pdf' || !keys.has(f.rel.replace(EXT, '').toLowerCase()));
    const pdfBy = new Map(out.filter((f) => f.kind === 'pdf').map((f) => [f.rel.replace(EXT, '').toLowerCase(), f]));
    list.twins2 = {};
    for (const f of list) if (f.kind !== 'pdf') { const t = pdfBy.get(f.rel.replace(EXT, '').toLowerCase()); if (t) list.twins2[f.path] = t; }
    list.skipped = skipped;
    list.twins = out.length - list.length;
    return list;
  }
  // 아직 못 받은 파일이 있으면 1분 뒤부터 몇 번 다시 (받아진 것만 조용히 가져옴)
  const retries = new Map();
  function retryLater(root) {
    const n = (retries.get(root) || 0) + 1;
    if (n > 15) { retries.delete(root); return; }
    retries.set(root, n);
    setTimeout(async () => {
      try {
        const r = await serialSync(root, { quiet: true });
        if (r.done.length && window.__iosLib) { window.__iosLib.refresh(); toast(`내려받은 노트 ${r.done.length}개를 마저 가져왔어요${r.later.length ? ` · 남은 ${r.later.length}개는 받는 중` : ''}`); }
        if (!r.later.length) retries.delete(root);
      } catch {}
    }, Math.min(10, n) * 60000);
  }
  async function imports() { const m = await window.__iosLib.meta(); m.imports ||= {}; return m.imports; }

  /** 폴더 하나를 (처음 또는 다시) 가져오기. 바뀐 것만. */
  async function syncFolder(root, opts = {}) {
    const m = await window.__iosLib.meta();
    const conf = ((m.importFolders ||= {})[root] ||= { dest: null, follow: true, name: root.split('/').pop() });
    const destRoot = conf.dest ? C.abs(conf.dest) : await window.__iosLib.freePath(C.docs(), conf.name + ' (가져옴)', '');
    if (!conf.dest) conf.dest = C.rel(destRoot);
    const map = await imports();
    const list = opts.list || await scanFolder(conf.sub ? root + '/' + conf.sub : root); // 드라이브 전체를 골랐으면 그 안의 백업 폴더만
    // 바뀐 것만. 직접 다시 가져오기(opts.again)면 우리 쪽에서 지웠거나 없어진 것도 다시
    const gone = async (k) => !k.dest || !(await P.stat({ path: C.abs(k.dest) }).catch(() => ({ exists: false }))).exists;
    const todo = [];
    let same = 0;
    const crashed = lsGet(CRASH, {});
    const crashSkip = [];
    for (let f of list) {
      if (crashVer(crashed[f.path]) >= IMP_VER()) { // 지금 방식으로도 꺼졌던 파일만 건너뜀 (예전 방식에서 꺼진 건 새 방식으로 다시)
        const twin = (list.twins2 || {})[f.path];
        if (twin && crashVer(crashed[twin.path]) < IMP_VER()) f = twin; // 굿노트 파일이 너무 커서 꺼졌으면 같은 이름 PDF 백업으로 (필기는 그림으로 남음)
        else { crashSkip.push({ rel: f.rel, kind: 'crash', why: '가져오다 앱이 멈췄던 노트라 건너뜀 — 쓰던 앱에서 PDF로 내보내 가져오면 돼요' }); continue; }
      }
      const k = map[f.path];
      if (!k || k.mtime !== f.mtime || k.size !== f.size) todo.push(f);
      else if (opts.again && await gone(k)) { delete map[f.path]; todo.push(f); }
      else same++;
    }
    const say = (t) => { try { window.__say && window.__say(t); } catch {} };
    say(`[import] '${conf.name}' 살펴봄: 전체 ${list.length} · 그대로 ${same} · 새로/바뀜 ${todo.length}${opts.quiet ? ' (자동)' : ''}`);
    for (const f of todo.slice(0, 8)) { const k = map[f.path]; say(`[import]   바뀜? ${f.rel} — 기록 ${k ? `${k.mtime}/${k.size}` : '없음'} · 지금 ${f.mtime}/${f.size}${f.cloud ? ' (아직 클라우드)' : ''}`); }
    const done = [], bad = [], later = [];
    // 아직 기기에 없는 파일은 한꺼번에 내려받기 요청 → 있는 것부터 가져오고 받아지는 대로 이어서
    const cloudN = todo.filter((f) => f.cloud).length;
    if (cloudN) { await Promise.all(todo.filter((f) => f.cloud).map((f) => P.stat({ path: f.path }).catch(() => {}))); todo.sort((a, b) => (a.cloud ? 1 : 0) - (b.cloud ? 1 : 0)); }
    const pg = opts.quiet ? null : progress(`'${conf.name}' 가져오는 중`);
    for (let i = 0; i < todo.length; i++) {
      let f = todo[i];
      if (pg) pg.set(i, todo.length, `${i + 1}/${todo.length} · ${f.rel}`);
      if (f.cloud) {
        const st = await ensureLocal(f.path, opts.waitMs || (opts.quiet ? 15000 : 120000), (s) => { if (pg) pg.set(i, todo.length, `${i + 1}/${todo.length} · 내려받는 중 ${s}초 · ${f.rel}`); });
        if (!st) { later.push(f); continue; } // 아직 못 받음 → 기록하지 않고 나중에 다시
        f = { ...f, cloud: false, size: st.size, mtime: st.mtime }; // 받은 뒤 진짜 크기·시각으로 기록 (안 그러면 다음에 또 가져옴)
        // 기기에서 내려 둔(.icloud) 파일은 목록 크기·시각이 자리표시 값 → 받아서 보니 기록과 같으면 그대로 (두 벌 안 만듦)
        const k0 = map[f.path];
        if (k0 && k0.mtime === f.mtime && k0.size === f.size) {
          if (!(opts.again && await gone(k0))) { same++; continue; }
          delete map[f.path];
        }
      }
      const destDir = destRoot + (f.rel.includes('/') ? '/' + f.rel.slice(0, f.rel.lastIndexOf('/')) : '');
      const prev = map[f.path];
      lsSet(INFL, { root, path: f.path, rel: f.rel, at: Date.now(), v: IMP_VER() });
      try {
        let to;
        if (prev && prev.dest) {
          // 다시 가져오기: 우리 앱에서 판서·녹음을 고치지 않았으면 덮어씀, 고쳤으면 새 사본으로 (우리 것을 잃지 않게)
          const cur = C.abs(prev.dest);
          if (window.__app && window.__app.S && window.__app.S.path === cur) { lsSet(INFL, null); continue; } // 지금 열어 둔 문서는 다음에 (보는 중에 바꾸면 덮어써짐) — 꺼짐 기록은 지움
          const st = await P.stat({ path: C.annPath(cur) });
          const rs = await P.stat({ path: C.recDirOf(prev.dest) + '/index.json' });
          const edited = (st.exists && st.mtime > prev.at + 2000) || (rs.exists && rs.mtime > prev.at + 2000);
          if ((await P.stat({ path: cur })).exists && !edited) to = cur;
        }
        if (!prev && !to) {
          // 기록이 없는데 같은 이름으로 가져온 노트가 이미 있으면(예전에 가져오다 꺼진 경우) 사본을 또 만들지 않고 그 자리에
          const base = window.__iosLib.safeName(f.name.replace(EXT, '')) || '가져온 노트';
          const cand = `${destDir}/${base}.pdf`;
          if ((await P.stat({ path: cand })).exists) {
            const aj = await C.readJson(C.annPath(cand)).catch(() => null);
            if (aj && aj !== 'pending' && aj.importedFrom && aj.importedFrom.name === f.name) to = cand;
            else if (f.kind === 'pdf' && !(await P.stat({ path: C.annPath(cand) })).exists) to = cand;
          }
        }
        const t0 = Date.now();
        say(`[import]   시작 ${f.rel} ${Math.round((f.size || 0) / 1e6)}MB`);
        const fmb = Math.round((f.size || 0) / 1e6);
        setPhase('');
        const show = () => {
          if (!pg) return;
          const s = Math.round((Date.now() - t0) / 1000);
          pg.set(i, todo.length, `${i + 1}/${todo.length} · ${f.rel.split('/').pop()}${fmb >= 20 ? ` (${fmb}MB)` : ''}`, `${phase || '가져오는 중'}${s >= 3 ? ` · ${s >= 60 ? Math.floor(s / 60) + '분 ' : ''}${s % 60}초째` : ''}${fmb >= 200 && s >= 20 ? ' — 큰 파일은 몇 분 걸려요' : ''}`);
        };
        show();
        const tick = setInterval(show, 1000);
        let r;
        try { r = await importOne(f.path, destDir, { to, name: f.name, waitMs: opts.waitMs }); }
        catch (e) {
          // 굿노트 노트가 너무 커서 메모리가 모자라면: 같은 이름 PDF 백업이 있으면 그걸로 (필기는 그림으로 남음)
          const twin = (list.twins2 || {})[f.path];
          if (!(twin && /메모리/.test(String(e && e.message || e)))) throw e;
          say(`[import]   메모리 모자람 → 같은 이름 PDF 로: ${twin.rel}`);
          r = await importOne(twin.path, destDir, { to, name: twin.name, waitMs: opts.waitMs });
        } finally { clearInterval(tick); }
        say(`[import]   가져옴 ${f.rel} ${((Date.now() - t0) / 1000).toFixed(1)}초`);
        map[f.path] = { mtime: f.mtime, size: f.size, dest: C.rel(r.path), at: Date.now() };
        done.push(r);
        // 하나 끝날 때마다 기록 저장 (중간에 꺼져도 다음에 이어서)
        const lm = await window.__iosLib.meta(); lm.imports = map;
        await C.writeJson(`${C.docs()}/.classpdf/library.json`, lm).catch(() => {});
      } catch (e) { if (e && e.pending) later.push(f); else { bad.push([f.path, String(e && e.message || e)]); say(`[import]   실패 ${f.rel} · ${String(e && e.message || e)}`); } }
      lsSet(INFL, null);
    }
    if (later.length) retryLater(root);
    if (pg) pg.close();
    // 저장 (library.json)
    const lm = await window.__iosLib.meta(); lm.imports = map;
    await C.writeJson(`${C.docs()}/.classpdf/library.json`, lm);
    return { done, bad, later, total: list.length, conf, same, skipped: crashSkip.concat(list.skipped || []), twins: list.twins || 0 };
  }

  const serialFiles = serial((...a) => files(...a));
  const serialSync = serial((...a) => syncFolder(...a));
  const serialWizard = serial(() => wizard());
  async function wizard() {
    const step1 = await C.confirmBox({
      message: '굿노트·노타빌리티 백업 폴더 연결',
      detail: '먼저 쓰던 앱에서 자동 백업을 켜 주세요.\n· 굿노트: 설정 → 백업 → 자동 백업 → 구글 드라이브(또는 원드라이브·드롭박스), 형식은 "Goodnotes" (필기를 살려서 가져와요)\n· 노타빌리티: 설정 → 자동 백업 → 구글 드라이브 등, 형식은 "Note"\n그다음 [폴더 고르기]에서 백업 폴더 안으로 들어가 [열기]를 눌러 주세요. 드라이브 맨 위(첫 화면)에선 [열기]가 꺼져 있어요.\n· iCloud Drive·이 iPad: 폴더를 연결해서 바뀐 노트를 계속 가져와요.\n· 구글 드라이브 등: 그 앱이 폴더 고르기를 막아 둬서, 폴더 안의 백업 파일들을 골라(오른쪽 위 ⋯ › 선택) [열기] — 한 번 가져와요.',
      buttons: ['폴더 고르기', '취소'],
    });
    if (step1 !== 0) return;
    const r = await P.pickImport({ files: true });
    // 구글 드라이브 등은 폴더를 고를 수 없어서(그 앱이 막아 둠) 백업 파일을 골라 옴 → 연결 없이 한 번 가져오기
    if (r && r.files) {
      if (!r.files.length) return;
      await files('', r.files);
      await C.confirmBox({ message: '고른 파일을 가져왔어요', detail: '구글 드라이브는 폴더를 연결할 수 없어서(구글 드라이브 앱이 폴더 고르기를 막아 둠) 이번에 고른 파일만 가져왔어요.\n바뀐 노트를 자동으로 계속 가져오려면 굿노트·노타빌리티 자동 백업을 iCloud Drive 로 바꾼 뒤, 여기서 그 폴더를 골라 주세요.' }).catch(() => {});
      return;
    }
    if (!r || !r.path) return;
    const pg = progress('폴더 살펴보는 중');
    pg.set(0, 1, r.name);
    // 드라이브 맨 위(예: 구글 드라이브 '내 드라이브')를 골라도: 그 안의 굿노트·노타빌리티 백업 폴더를 찾아서 고르게
    let subRel = '';
    if (!/goodnotes|notability/i.test(r.name)) {
      const found = await findBackups(r.path);
      if (found.length) {
        pg.close();
        const pick = await C.confirmBox({
          message: `'${r.name}' 안에서 백업 폴더를 찾았어요`,
          detail: found.map((f) => `· ${f.app === 'goodnotes' ? '굿노트' : '노타빌리티'}: ${f.rel}`).join('\n') + '\n어느 것을 가져올까요?',
          buttons: [...found.slice(0, 3).map((f) => `${f.app === 'goodnotes' ? '굿노트' : '노타빌리티'} — ${f.rel.split('/').pop()}`), `'${r.name}' 전체`, '취소'],
        });
        const nb = Math.min(3, found.length);
        if (pick == null || pick === nb + 1) return;
        if (pick < nb) subRel = found[pick].rel;
        pg.set(0, 1, subRel || r.name);
      }
    }
    const list = await scanFolder(subRel ? r.path + '/' + subRel : r.path);
    pg.close();
    const n = { goodnotes: 0, notability: 0, pdf: 0 };
    for (const f of list) n[f.kind]++;
    const dirs = new Set(list.map((f) => f.rel.includes('/') ? f.rel.slice(0, f.rel.indexOf('/')) : '')).size;
    if (!list.length) { await C.confirmBox({ message: '가져올 노트가 없어요', detail: [`'${r.name}' 안에서 .goodnotes · .note · .ntb · .pdf 파일을 못 찾았어요. 백업 폴더가 맞는지, 백업이 끝났는지 확인해 주세요.`, ...(list.skipped || []).slice(0, 6).map((x) => `· ${x.rel}: ${x.why}`)].join('\n') }); return; }
    const cloud = list.filter((f) => f.cloud).length;
    const ok = await C.confirmBox({
      message: `'${r.name}'에서 노트 ${list.length}개를 찾았어요`,
      detail: [`굿노트 ${n.goodnotes} · 노타빌리티 ${n.notability} · PDF ${n.pdf}`, `폴더 구조 그대로 '${r.name} (가져옴)' 폴더에 넣어요.`, cloud ? `${cloud}개는 아직 기기에 없어서 내려받으면서 가져와요 (조금 걸려요).` : '', (list.skipped || []).length ? `다른 형식 등 ${list.skipped.length}개는 건너뛰어요 (끝나면 목록을 보여 드려요).` : '', '[계속 따라오기]를 고르면, 다른 앱에서 노트를 새로 쓰거나 고쳐도 이 앱을 열 때 바뀐 것만 다시 가져와요.'].filter(Boolean).join('\n'),
      buttons: ['가져오고 계속 따라오기', '한 번만 가져오기', '취소'],
    });
    if (ok === 2 || ok == null) return;
    const m = await window.__iosLib.meta();
    const prevConf = (m.importFolders || {})[r.path];
    (m.importFolders ||= {})[r.path] = { dest: prevConf && (prevConf.sub || '') === subRel ? prevConf.dest : null, follow: ok === 0, name: subRel ? subRel.split('/').pop() : r.name, ...(subRel ? { sub: subRel } : {}) }; // 다시 연결하면 같은 폴더로
    const res = await syncFolder(r.path, { list, again: true });
    if (ok === 1) { m.importFolders[r.path].follow = false; const bk = window.__iosBackup && window.__iosBackup.cfg().dir; if (bk !== r.path) P.forgetImport({ path: r.path }).catch(() => {}); }
    await report(res.done, res.bad, res);
    if (window.__iosLib) { window.__iosLib.V.cwd = res.conf.dest || ''; window.__iosLib.V.nbSel = res.conf.dest || '*all'; window.__iosLib.refresh(); }
  }

  /** 계속 따라오기: 앱을 열 때·보관함을 열 때 조용히 */
  let following = null;
  async function follow() {
    if (following) return following;
    following = (async () => {
      await C.ready;
      let folders = [];
      try { folders = (await P.importFolders()).folders || []; } catch { return; }
      const m = await window.__iosLib.meta();
      let changed = 0;
      for (const f of folders) {
        const conf = (m.importFolders || {})[f.path];
        if (!conf || !conf.follow) continue;
        try { const r = await serialSync(f.path, { quiet: true }); changed += r.done.length; } catch {}
      }
      if (changed && window.__iosLib) { window.__iosLib.refresh(); toast(`굿노트·노타빌리티에서 바뀐 노트 ${changed}개를 가져왔어요`); }
    })().finally(() => { following = null; });
    return following;
  }
  function toast(t) { const d = el('div', 'imp-toast toast', t); document.body.appendChild(d); setTimeout(() => d.remove(), 4000); }
  async function recover() {
    const inf = lsGet(INFL, null);
    if (!inf) return false;
    lsSet(INFL, null);
    const cr = lsGet(CRASH, {}); cr[inf.path] = { v: inf.v || 1, n: ((cr[inf.path] && cr[inf.path].n) || +cr[inf.path] || 0) + 1 }; lsSet(CRASH, cr);
    await C.ready;
    const nm = (inf.rel || inf.path).split('/').pop();
    const ok = await C.confirmBox({ message: '가져오다 멈췄어요', detail: `'${nm}' 노트가 너무 커서 아이패드 메모리가 모자랐어요. 이 파일은 건너뛰고(같은 이름 PDF 백업이 있으면 그걸로) 나머지를 이어서 가져올까요?\n이미 가져온 노트는 그대로 있어요.`, buttons: ['이어서 가져오기', '나중에'] });
    if (ok !== 0 || !inf.root) return true;
    const res = await serialSync(inf.root, {});
    await report(res.done, res.bad, res);
    if (window.__iosLib) window.__iosLib.refresh();
    return true;
  }
  setTimeout(() => recover().catch(() => {}).then((did) => { if (!did) follow().catch(() => {}); }), 2500);
  // 다른 앱에서 '수업 PDF로 보내기'한 파일 → '가져온 노트' 폴더로
  const seenIn = new Set(); // 같은 파일이 이벤트와 대기열로 두 번 와도 한 번만
  // 다른 앱(카카오톡 등)이 PPT·워드를 스스로 PDF 로 바꿔 보낸 파일('….pptx.pdf'): A4 로 잘려 슬라이드가 두 쪽에 걸침 → 원본으로 가져오는 길을 알려 줌 (11/17)
  const PRINTED = /\.(pptx?|ppsx?|potx?|key|docx?)\.pdf$/i;
  const incoming = async (paths) => {
    paths = (paths || []).filter((p) => !seenIn.has(p) && seenIn.add(p));
    if (!paths.length) return;
    preConvert(paths);
    await serialFiles('', paths);
    const printed = paths.filter((p) => PRINTED.test(p.split('/').pop()));
    if (printed.length) {
      await C.confirmBox({
        message: '보낸 앱이 PPT를 PDF로 바꿔서 보냈어요',
        detail: `'${printed[0].split('/').pop().replace(/^[0-9A-F]{8}-/i, '')}'는 카카오톡 같은 보낸 앱이 A4 크기로 잘라 만든 PDF라 슬라이드가 두 쪽에 걸쳐 잘릴 수 있어요.\n슬라이드 한 장씩 깔끔하게 가져오려면: 카카오톡에서 파일을 열고 공유 › '파일에 저장'으로 원본(.pptx)을 저장한 뒤, 잉크오버 보관함 › [PDF·PPT 파일 가져오기]로 고르세요.`,
      }).catch(() => {});
    }
  };
  C.ready.then(async () => {
    if (P.addListener) P.addListener('openFiles', (e) => incoming(e && e.paths).catch(() => {}));
    if (P.pendingFiles) { try { const r = await P.pendingFiles(); await incoming(r && r.paths); } catch {} }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => follow().catch(() => {}), 1500); });

  // 가져오다 앱이 꺼지면 임시 폴더(Caches/import-…)가 남음 — 앱을 켤 때 지움 (켜는 순간엔 가져오는 중인 게 없음)
  // import-in(다른 앱에서 받은 파일)·import-pre(미리 바꾼 PPT)는 지금 쓰는 중일 수 있어 남김
  (C.ready || Promise.resolve()).then(async () => { try { for (const it of (await P.list({ path: C.cache() })).items || []) if (it.dir && /^import-(?!in$|pre$)/.test(it.name)) await P.remove({ path: `${C.cache()}/${it.name}` }).catch(() => {}); } catch {} });
  window.__iosImport = { files: serialFiles, chooseDest, mergeInto, findBackups, wizard: serialWizard, follow, importOne, scanFolder, syncFolder: serialSync, readAll, recover };
})();
