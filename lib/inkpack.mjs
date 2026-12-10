// 잉크오버 파일 (.inkover) — 원본 PDF + 필기를 한 파일로 (11/25)
// 모양: 압축 안 한(저장 방식) zip. 항목 순서 inkover.json → ink.json → patterns/* → document.pdf
//   inkover.json : { format: 'inkover', v: 1, name, pageCount, sizes, app, at, patterns?: [{ id, file, avg, w, h }] }
//   ink.json     : 앱이 쓰는 판서 파일과 같은 모양 { version: 1, pageCount, lastPage, pages: [...] } (사진·스티커는 data URL 로 들어 있음)
//   patterns/<id>.jpg|png : 판서에 쓴 사진 테이프 무늬('img:<id>', 기기마다 따로 저장) — 쓴 것만, 작은 그림 바이트 그대로
//   document.pdf : 쪽 편집까지 반영된 지금 PDF 바이트 그대로
// 다른 기기·다른 사람에게 보내면 잉크오버에서 필기를 지우고 고칠 수 있는 그대로 열림. 압축 프로그램으로 풀면 PDF 도 바로 꺼낼 수 있음.

export const INKOVER_EXT = 'inkover';
export const INKOVER_MAGIC = 'inkover';

let T = null;
function crcTable() {
  if (T) return T;
  T = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  return T;
}
/** 이어서 셀 수 있는 CRC-32 (처음엔 crc 를 빼고 부름) */
export function crc32(u8, crc = 0) {
  const t = crcTable();
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < u8.length; i++) c = t[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const te = new TextEncoder();
const u16 = (v, x) => { v.push(x & 0xff, (x >>> 8) & 0xff); };
const u32 = (v, x) => { v.push(x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, (x >>> 24) & 0xff); };
const DOS_TIME = (d) => ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
const DOS_DATE = (d) => (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;

function localHeader(name, crc, size, flags, now) {
  const nb = te.encode(name), v = [];
  u32(v, 0x04034b50); u16(v, 20); u16(v, flags | 0x0800); u16(v, 0); u16(v, DOS_TIME(now)); u16(v, DOS_DATE(now));
  u32(v, crc); u32(v, size); u32(v, size); u16(v, nb.length); u16(v, 0);
  const o = new Uint8Array(v.length + nb.length); o.set(v); o.set(nb, v.length); return o;
}
function centralDir(ents, at, now) {
  const parts = []; let len = 0;
  for (const e of ents) {
    const nb = te.encode(e.name), v = [];
    u32(v, 0x02014b50); u16(v, 20); u16(v, 20); u16(v, e.flags | 0x0800); u16(v, 0); u16(v, DOS_TIME(now)); u16(v, DOS_DATE(now));
    u32(v, e.crc); u32(v, e.size); u32(v, e.size); u16(v, nb.length); u16(v, 0); u16(v, 0); u16(v, 0); u16(v, 0); u32(v, 0); u32(v, e.off);
    const o = new Uint8Array(v.length + nb.length); o.set(v); o.set(nb, v.length); parts.push(o); len += o.length;
  }
  const v = [];
  u32(v, 0x06054b50); u16(v, 0); u16(v, 0); u16(v, ents.length); u16(v, ents.length); u32(v, len); u32(v, at); u16(v, 0);
  parts.push(new Uint8Array(v));
  return parts;
}

/**
 * .inkover 만들기. out: { write(u8) } 로 순서대로 조각을 넘김 (파일에 이어 쓰기 또는 모으기)
 * pdf: Uint8Array 또는 조각 읽기 도구 { length, read(b, e) }
 */
export async function packInkover(out, { pdf, ink, meta, tapeImg = null }) {
  const now = new Date();
  const ents = [];
  let off = 0;
  const put = async (u8) => { await out.write(u8); off += u8.length; };
  // 사진 테이프 무늬: 판서가 쓰는 것만 찾아 그림 파일로 같이 (받은 기기엔 이 무늬가 없어서 평균색 띠로만 보이던 것)
  const pats = tapeImg ? patternFiles(tapeImgIds(ink), tapeImg) : { files: [], list: [] };
  const head = { format: INKOVER_MAGIC, v: 1, ...meta, ...(pats.list.length ? { patterns: pats.list } : {}), at: Date.now() };
  for (const [name, b] of [['inkover.json', te.encode(JSON.stringify(head))], ['ink.json', te.encode(JSON.stringify(ink))], ...pats.files]) {
    const c = crc32(b);
    ents.push({ name, crc: c, size: b.length, off, flags: 0 });
    await put(localHeader(name, c, b.length, 0, now));
    await put(b);
  }
  // PDF: 크기·CRC 를 다 읽은 뒤에 알게 되므로 뒤에 데이터 설명(비트 3)으로 — 큰 책도 조각씩 읽어 바로 씀
  const size = pdf.length ?? pdf.byteLength;
  if (size >= 0xffffffff) throw new Error('4GB 넘는 PDF 는 잉크오버 파일로 못 묶어요');
  const pe = { name: 'document.pdf', crc: 0, size, off, flags: 0x0008 };
  ents.push(pe);
  await put(localHeader(pe.name, 0, 0, 0x0008, now));
  let crc = 0, got = 0;
  if (pdf instanceof Uint8Array) { crc = crc32(pdf); await put(pdf); got = pdf.length; }
  else {
    const CH = 4 << 20;
    for (let b = 0; b < size; b += CH) {
      const u = await pdf.read(b, Math.min(size, b + CH));
      if (!u || !u.length) throw new Error('PDF 를 끝까지 읽지 못했어요');
      crc = crc32(u, crc); await put(u); got += u.length;
    }
  }
  if (got !== size) throw new Error('PDF 크기가 맞지 않아요');
  pe.crc = crc;
  const dd = []; u32(dd, 0x08074b50); u32(dd, crc); u32(dd, size); u32(dd, size);
  await put(new Uint8Array(dd));
  const at = off;
  if (at >= 0xffffffff) throw new Error('4GB 넘는 파일은 잉크오버 파일로 못 묶어요');
  for (const p of centralDir(ents, at, now)) await put(p);
  return { bytes: off };
}

/** 열린 zip(openZip 결과)이 잉크오버 파일인지 보고 meta·ink 를 읽음 */
export async function readInkoverMeta(zip) {
  const mf = zip.file('inkover.json');
  if (!mf || !zip.file('document.pdf')) return null;
  const meta = JSON.parse(await mf.async('string'));
  if (!meta || meta.format !== INKOVER_MAGIC) return null;
  const inf = zip.file('ink.json');
  const ink = inf ? JSON.parse(await inf.async('string')) : null;
  // 사진 테이프 무늬 → { id, data(dataURL), avg, w, h } (망가진 항목은 건너뜀 — 그 테이프는 평균색으로)
  const patterns = [];
  for (const p of Array.isArray(meta.patterns) ? meta.patterns : []) {
    try {
      if (!p || typeof p.id !== 'string' || !/^[\w-]{1,40}$/.test(p.id)) continue;
      const f = typeof p.file === 'string' && zip.file(p.file);
      if (!f) continue;
      const u = await f.async('uint8array');
      const mime = u[0] === 0x89 && u[1] === 0x50 ? 'image/png' : u[0] === 0xff && u[1] === 0xd8 ? 'image/jpeg' : null;
      if (!mime || u.length > 2e6) continue;
      patterns.push({ id: p.id, data: `data:${mime};base64,${b64(u)}`, avg: /^#[0-9a-f]{6}$/i.test(p.avg || '') ? p.avg : '#cccccc', w: +p.w || 0, h: +p.h || 0 });
    } catch {}
  }
  return { meta, ink, patterns };
}

// ---------- 사진 테이프 무늬 ----------
const IMG_PAT = 'img:';
/** 판서(ink.json 모양) 안에서 쓰인 사진 테이프 무늬 id 들 — 쪽 획·문제 둘레 판서(margins) 등 어디에 있든 (점 배열·사진 자료는 건너뜀) */
export function tapeImgIds(ink) {
  const ids = new Set();
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x === 'object') walk(x); return; }
    if (v.tool === 'tape' && typeof v.pat === 'string' && v.pat.startsWith(IMG_PAT)) ids.add(v.pat.slice(IMG_PAT.length));
    for (const k in v) if (k !== 'pts' && k !== 'src' && v[k] && typeof v[k] === 'object') walk(v[k]);
  };
  walk(ink && ink.pages);
  return [...ids];
}
function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function dataBytes(d) {
  const m = /^data:image\/(png|jpeg);base64,/.exec(d || '');
  if (!m) return null;
  const bin = atob(d.slice(m[0].length));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { u, ext: m[1] === 'png' ? 'png' : 'jpg' };
}
/** id 들 → zip 에 넣을 [이름, 바이트] 와 inkover.json 의 patterns 목록. lookup(id) → { data, avg, w, h } | null (이 기기에 없으면 빠짐) */
export function patternFiles(ids, lookup) {
  const files = [], list = [];
  for (const id of ids) {
    if (!/^[\w-]{1,40}$/.test(id)) continue;
    const e = lookup(id);
    const b = e && dataBytes(e.data);
    if (!b) continue;
    const file = `patterns/${id}.${b.ext}`;
    files.push([file, b.u]);
    list.push({ id, file, avg: e.avg, w: e.w, h: e.h });
  }
  return { files, list };
}
/** 받은 판서의 무늬 이름 바꾸기 (이 기기에 같은 id 의 다른 무늬가 있을 때). remap: Map(옛 id → 새 id) */
function remapPats(v, remap) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) if (x && typeof x === 'object') remapPats(x, remap); return; }
  if (v.tool === 'tape' && typeof v.pat === 'string' && v.pat.startsWith(IMG_PAT)) { const n = remap.get(v.pat.slice(IMG_PAT.length)); if (n) v.pat = IMG_PAT + n; }
  for (const k in v) if (k !== 'pts' && k !== 'src' && v[k] && typeof v[k] === 'object') remapPats(v[k], remap);
}

/** 받은 판서를 이 기기 판서 파일로: 다른 기기 동기화 표시는 빼고(다른 문서로 섞이지 않게), 쪽 수를 맞춤 */
export function inkForImport(ink, pageCount, remap = null) {
  const pages = Array.isArray(ink && ink.pages) ? ink.pages.slice(0, pageCount || undefined) : [];
  if (remap && remap.size) remapPats(pages, remap);
  const n = pageCount || pages.length;
  while (pages.length < n) pages.push({ strokes: [] });
  // 새 동기화 짝 이름: 같은 PDF(같은 교재)가 이미 있으면 내용 지문으로 그 문서와 짝지어 필기가 섞이던 것 막음
  const o = { version: 1, pageCount: n, pages: pages.map((p) => p || { strokes: [] }), syncKey: 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) };
  if (ink && Number.isInteger(ink.lastPage) && ink.lastPage < n) o.lastPage = ink.lastPage;
  if (ink && ink.view) o.view = ink.view;
  return o;
}
