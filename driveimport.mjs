// 드라이브 연동 (맥·윈도우): 이 컴퓨터에 로그인된 구글 드라이브·원드라이브·드롭박스·iCloud 폴더를 찾아
// 그 안의 굿노트·노타빌리티 자동 백업 폴더를 바로 보여 주고, 골라서 한 번에 가져옴 (필기는 지울 수 있는 판서로, 녹음도 같이)
// 가져온 곳: 문서/수업 PDF/가져온 노트/<드라이브 백업 폴더 이름>/… (폴더 구조 그대로) → 모음함에 연결
// 다시 가져오면 바뀐 것만 (localStorage 'driveImports': 원본 경로 → { mtime, to })
import { PDFLib, toast } from './core.mjs';
import { el, ls } from './lib/dom.mjs';

const APP = { goodnotes: '굿노트', notability: '노타빌리티' };
const KEY = 'driveImports';
const done0 = () => ls.get(KEY, {}) || {};
const kindOf = (n) => (/\.goodnotes$/i.test(n) ? 'goodnotes' : /\.(note|ntb)$/i.test(n) ? 'notability' : null);
const sep = () => (window.native.platform === 'win32' ? '\\' : '/');
const join = (...a) => { const s = a.join(sep()); const unc = /^\\\\/.test(s) ? '\\\\' : ''; return unc + s.slice(unc.length).replace(/[\\/]+/g, sep()); }; // 윈도우 네트워크 경로(\\서버\공유) 앞 \\ 는 그대로
const safe = (s) => String(s).replace(/[\\/:*?"<>|]/g, '_').trim() || '노트';

let dlg = null;
function close() { if (dlg) { dlg.close(); dlg.remove(); dlg = null; } }

export async function openDriveImport() {
  const N = window.native;
  if (!N || !N.driveList) { toast('이 기기에서는 드라이브 연동을 쓸 수 없어요', true); return; }
  close();
  dlg = el('dialog', 'drv-dlg');
  const head = el('div', 'drv-h');
  head.append(el('b', '', '드라이브에서 가져오기'), el('span', 'drv-sp'));
  const x = el('button', 'drv-x'); x.innerHTML = '<svg><use href="#i-close"/></svg>'; x.title = '닫기'; x.type = 'button'; x.onclick = close; x.setAttribute('aria-label', '닫기');
  head.appendChild(x);
  const body = el('div', 'drv-body');
  body.appendChild(el('p', 'drv-note', '이 컴퓨터에 로그인된 드라이브를 찾는 중…'));
  dlg.append(head, body);
  document.body.appendChild(dlg);
  dlg.showModal();
  let drives = [];
  try { drives = await N.driveList(); } catch (e) { drives = []; }
  if (!dlg) return;
  body.replaceChildren();
  body.appendChild(el('p', 'drv-note', '구글 드라이브·원드라이브·드롭박스·iCloud 앱으로 이 컴퓨터에 로그인돼 있으면, 그 계정의 굿노트·노타빌리티 자동 백업을 바로 가져와요. 필기는 지우고 고칠 수 있는 획으로, 녹음도 같이 들어와요.'));
  if (!drives.length) body.appendChild(el('p', 'drv-empty', '연결된 드라이브를 못 찾았어요. 구글 드라이브 데스크톱 앱 등을 설치·로그인하거나, 아래 "다른 폴더 고르기"를 쓰세요.'));
  for (const d of drives) {
    const card = el('div', 'drv-card');
    card.append(el('b', '', d.kind), el('small', 'drv-path', d.dir));
    if (!d.backups.length) card.appendChild(el('div', 'drv-none', '굿노트·노타빌리티 백업 폴더 없음'));
    for (const b of d.backups) {
      const row = el('div', 'drv-bk');
      row.append(el('span', 'drv-app ' + b.app, APP[b.app] || b.app), el('span', 'drv-bn', b.name), el('small', '', `노트 ${b.files}개`));
      const go = el('button', 'drv-go', '가져오기'); go.type = 'button'; go.dataset.dir = b.dir;
      go.disabled = !b.files;
      go.onclick = () => runImport(b.dir, `${d.kind} ${b.name}`, body);
      row.appendChild(go);
      card.appendChild(row);
    }
    body.appendChild(card);
  }
  const other = el('button', 'drv-other', '다른 폴더 고르기…'); other.type = 'button';
  other.onclick = async () => { const p = await N.drivePick(); if (p) runImport(p, p.split(/[\\/]/).pop(), body); };
  body.appendChild(other);
}

/** 백업 폴더 하나 가져오기 */
export async function runImport(dir, label, body) {
  try { return await runImport0(dir, label, body); } catch (e) {
    if (body) { body.replaceChildren(); const p = el('p', 'drv-empty', '가져오지 못했어요: ' + String(e && e.message || e)); const cl = el('button', 'drv-other', '닫기'); cl.type = 'button'; cl.onclick = close; body.append(p, cl); }
    else toast('가져오지 못했어요: ' + String(e && e.message || e), true);
    return { ok: 0, same: 0, bad: [String(e)], root: null };
  }
}
// 획만 비교 (앱이 저장하며 빈 covers·regions 를 붙여도 같게)
const sig = (pages) => { const t = JSON.stringify((pages || []).map((p) => (p && p.strokes) || [])); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return t.length + ':' + h; };
async function runImport0(dir, label, body) {
  const N = window.native;
  const files = (await N.driveFiles(dir)) || [];
  const box = el('div', 'drv-prog');
  const t = el('b', '', `${label} 가져오는 중…`), msg = el('small', '', ''), bar = el('div', 'drv-bar'), fill = el('i');
  bar.appendChild(fill); box.append(t, bar, msg);
  if (body) { body.replaceChildren(box); }
  const root = join(await N.importRoot(), safe(label));
  const rec = done0();
  let ok = 0, same = 0; const bad = [];
  let cv = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    fill.style.width = ((i / files.length) * 100).toFixed(1) + '%';
    msg.textContent = `${i + 1}/${files.length} · ${f.rel}`;
    const prev = rec[f.path];
    if (prev && prev.mtime === f.mtime && (await N.exists(prev.to))) { same++; continue; }
    try {
      if (!cv) cv = await import('./lib/import/convert.mjs');
      const bytes = await N.readFile(f.path);
      const src = await cv.readForeign(bytes, kindOf(f.path), PDFLib);
      const d = await cv.buildDoc(PDFLib, src);
      const relDir = f.rel.split('/').slice(0, -1).map(safe);
      const outDir = join(root, ...relDir);
      await N.mkdirp(outDir);
      let to = prev && prev.to ? prev.to : join(outDir, safe(f.rel.split('/').pop().replace(/\.(goodnotes|note|ntb|zip)$/i, '')) + '.pdf');
      // 지난번 가져온 뒤 이 앱에서 판서를 고쳤으면 덮어쓰지 않고 새 이름으로 (여기서 쓴 필기를 지키려고)
      if (prev && prev.to && prev.h && N.annLoad) {
        const cur = await N.annLoad(prev.to).catch(() => null);
        if (cur && cur.pages && sig(cur.pages) !== prev.h) { let k = 2; do { to = prev.to.replace(/\.pdf$/i, ` (다시 가져옴${k > 2 ? ' ' + (k - 1) : ''}).pdf`); k++; } while (await N.exists(to)); }
      }
      await N.writeFile(to, d.pdf);
      await N.annSave(to, { version: 1, pageCount: d.pages.length, pages: d.pages, importedFrom: { kind: src.kind, name: f.rel, at: Date.now() } });
      for (const a of d.audio || []) await N.noteRecSave(to, { id: a.id, file: `${a.id}.${a.ext}`, name: a.name, at: Date.now(), from: src.kind }, a.bytes);
      rec[f.path] = { mtime: f.mtime, to, h: sig(d.pages) };
      try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch {}
      ok++;
    } catch (e) { bad.push(`${f.rel}: ${String(e && e.message || e).slice(0, 80)}`); }
    if (!dlg && body) return; // 닫음
  }
  fill.style.width = '100%';
  try { await N.collectAddPath(root); } catch {}
  t.textContent = ok ? `${ok}개 가져왔어요` : same ? '새로 가져올 게 없어요 (바뀐 것만 가져와요)' : '가져오지 못했어요';
  msg.textContent = [same ? `바뀌지 않은 ${same}개는 그대로` : '', bad.length ? `못 가져온 ${bad.length}개 — ${bad.slice(0, 3).join(' / ')}` : '', `저장한 곳: ${root} (모음함에 연결)`].filter(Boolean).join(' · ');
  const row = el('div', 'drv-end');
  const show = el('button', 'drv-go', '폴더 열기'); show.type = 'button'; show.onclick = () => N.reveal(root);
  const cl = el('button', 'drv-other', '닫기'); cl.type = 'button'; cl.onclick = close;
  row.append(show, cl); box.appendChild(row);
  return { ok, same, bad, root };
}

window.__drive = { open: openDriveImport, run: runImport };
