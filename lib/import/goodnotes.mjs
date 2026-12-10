// 굿노트 5·6 .goodnotes 읽기 (zip + protobuf + 애플 LZ4 + tpl) — 시제품: /home/claude/fmt/goodnotes (MIT 공개 분석 자료 참고: Kaih1825/parser-for-goodnotes, cable729/inkterop)
// 좌표: 굿노트 단위(1인치 = 132) → pt 는 × 72/132
export function readVarint(buf, pos) {
  let v = 0n, shift = 0n;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new Error('truncated varint');
    const b = buf[pos++];
    v |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) return [v, pos];
    shift += 7n;
  }
  throw new Error('varint too long');
}
const rv = (buf, pos) => { const [v, p] = readVarint(buf, pos); return [Number(v), p, v]; };

// Decode one message -> array of {n, wt, v} ; v is Number/BigInt (varint), Uint8Array (len), Uint32 raw (fixed32), etc.
export function decodeMsg(buf, strict = true) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    const [key, p1] = rv(buf, pos); pos = p1;
    const n = key >>> 3, wt = key & 7;
    if (n === 0) throw new Error('field 0');
    if (wt === 0) { const [v, p, big] = rv(buf, pos); pos = p; out.push({ n, wt, v: big > BigInt(Number.MAX_SAFE_INTEGER) ? big : v }); }
    else if (wt === 1) { if (pos + 8 > buf.length) throw new Error('trunc64'); const dv = new DataView(buf.buffer, buf.byteOffset + pos, 8); out.push({ n, wt, v: dv.getFloat64(0, true), raw: buf.subarray(pos, pos + 8) }); pos += 8; }
    else if (wt === 2) { const [len, p] = rv(buf, pos); pos = p; if (pos + len > buf.length) throw new Error('trunclen'); out.push({ n, wt, v: buf.subarray(pos, pos + len) }); pos += len; }
    else if (wt === 5) { if (pos + 4 > buf.length) throw new Error('trunc32'); const dv = new DataView(buf.buffer, buf.byteOffset + pos, 4); out.push({ n, wt, v: dv.getFloat32(0, true), u: dv.getUint32(0, true) }); pos += 4; }
    else throw new Error('bad wire type ' + wt);
  }
  return out;
}
export function tryMsg(buf) { try { return buf.length ? decodeMsg(buf) : null; } catch { return null; } }
export function decodeDelimited(buf) {
  const recs = []; let pos = 0;
  while (pos < buf.length) { const [len, p] = rv(buf, pos); pos = p; recs.push(decodeMsg(buf.subarray(pos, pos + len))); pos += len; }
  return recs;
}
const td = new TextDecoder('utf-8', { fatal: true });
export function str(b) { try { return td.decode(b); } catch { return null; } }
export const get = (m, n) => m && m.find(f => f.n === n);
export const all = (m, n) => (m ? m.filter(f => f.n === n) : []);
export const getStr = (m, n) => { const f = get(m, n); return f && f.wt === 2 ? str(f.v) : null; };
export const getMsg = (m, n) => { const f = get(m, n); return f && f.wt === 2 ? tryMsg(f.v) : null; };

// Apple libcompression LZ4 framing: bv41/bv4- blocks, bv4$ end.
export function appleLz4(buf) {
  const out = []; let total = 0; let pos = 0; const chunks = [];
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
  let hist = new Uint8Array(0);
  while (true) {
    if (pos + 4 > buf.length) throw new Error('LZ4 끝 표시가 없어요');
    const magic = String.fromCharCode(...buf.subarray(pos, pos + 4)); pos += 4;
    if (magic === 'bv4$') break;
    if (magic === 'bv41') {
      const usz = dv.getUint32(pos, true), csz = dv.getUint32(pos + 4, true); pos += 8;
      // 망가진 파일: 터무니없는 크기면 멈춤 (메모리가 넘치지 않게)
      if (csz > buf.length - pos || usz > csz * 255 + 64 || usz > (256 << 20)) throw new Error('망가진 LZ4 조각');
      const blk = lz4Block(buf.subarray(pos, pos + csz), usz, hist); pos += csz;
      chunks.push(blk); hist = blk;
    } else if (magic === 'bv4-') {
      const usz = dv.getUint32(pos, true); pos += 4; // stored block: only one size field per Apple spec
      if (usz > buf.length - pos) throw new Error('망가진 LZ4 조각');
      const blk = buf.subarray(pos, pos + usz); pos += usz; chunks.push(blk); hist = blk;
    } else throw new Error('bad lz4 magic ' + magic);
  }
  for (const c of chunks) total += c.length;
  const res = new Uint8Array(total); let o = 0; for (const c of chunks) { res.set(c, o); o += c.length; }
  return { data: res, consumed: pos };
}
function lz4Block(src, usz, dict) {
  const dl = dict.length; const out = new Uint8Array(dl + usz); out.set(dict, 0);
  let ip = 0, op = dl;
  while (ip < src.length) {
    const tok = src[ip++]; let lit = tok >> 4;
    if (lit === 15) { let b; do { b = src[ip++]; lit += b; } while (b === 255); }
    if (op + lit > out.length) throw new Error('망가진 LZ4 자료');
    out.set(src.subarray(ip, ip + lit), op); ip += lit; op += lit;
    if (ip >= src.length) break;
    const off = src[ip] | (src[ip + 1] << 8); ip += 2;
    let ml = tok & 15; if (ml === 15) { let b; do { b = src[ip++]; ml += b; } while (b === 255); } ml += 4;
    if (!off || off > op || op + ml > out.length) throw new Error('망가진 LZ4 자료');
    let mp = op - off; for (let i = 0; i < ml; i++) out[op++] = out[mp++];
  }
  return out.subarray(dl, op);
}

// tpl (troydhanson) image: "tpl" flags u32 size, format string NUL, then packed data.
// Arrays: u32 count then elements. Scalars: v=u16, u=u32 (we read as float32), f=double, others per tpl.
const SZ = { c: 1, j: 2, v: 2, i: 4, u: 4, I: 8, U: 8, f: 8 };
export function decodeTpl(buf) {
  if (buf[0] !== 0x74 || buf[1] !== 0x70 || buf[2] !== 0x6c) throw new Error('not tpl');
  let p = 8; let fmt = '';
  while (p < buf.length && buf[p] !== 0) fmt += String.fromCharCode(buf[p++]);
  if (p >= buf.length) throw new Error('망가진 tpl');
  p++;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
  // parse format into tree
  let i = 0;
  function parseSeq(end) {
    const items = [];
    while (i < fmt.length && fmt[i] !== end) {
      const c = fmt[i++];
      if (c === 'A' || c === 'S') { i++; /* ( */ const sub = parseSeq(')'); i++; items.push({ t: c, sub }); }
      else items.push({ t: c });
    }
    return items;
  }
  const tree = parseSeq(undefined);
  function readScalar(t) {
    let v;
    switch (t) {
      case 'v': v = dv.getUint16(p, true); break;
      case 'j': v = dv.getInt16(p, true); break;
      case 'c': v = dv.getInt8(p); break;
      case 'i': v = dv.getInt32(p, true); break;
      case 'u': v = dv.getFloat32(p, true); break; // GoodNotes stores float32 bits in 'u'
      case 'f': v = dv.getFloat64(p, true); break;
      case 'I': case 'U': v = Number(dv.getBigUint64(p, true)); break;
      case 's': { const l = dv.getUint32(p, true); p += 4; v = new TextDecoder().decode(buf.subarray(p, p + l)); p += l; return v; }
      default: throw new Error('tpl type ' + t);
    }
    p += SZ[t]; return v;
  }
  // tpl stores non-array top-level scalars first, then arrays in order (tpl "A" are separate data sections) —
  // in practice for these images the layout is in-order: scalars inline, arrays as count+elements.
  function readItem(it) {
    if (it.t === 'S') return it.sub.map(readItem);
    if (it.t === 'A') { const n = dv.getUint32(p, true); p += 4; const arr = new Array(n); for (let k = 0; k < n; k++) arr[k] = it.sub.length === 1 ? readItem(it.sub[0]) : it.sub.map(readItem); return arr; }
    return readScalar(it.t);
  }
  const values = tree.map(readItem);
  return { fmt, values, residual: buf.length - p };
}

const f32pair = (m) => m ? [get(m, 1)?.v ?? 0, get(m, 2)?.v ?? 0] : null;
const uuidMinus1 = (u) => { const h = u.slice(24); const n = (BigInt('0x' + h) - 1n).toString(16).toUpperCase().padStart(12, '0'); return u.slice(0, 24) + n; };
// ---- stroke geometry
function geometry(t) {
  const v = t.values, fmt = t.fmt; const subpaths = []; let width = null;
  const push = (pts) => { if (pts.length) subpaths.push(pts); };
  if (fmt.startsWith('vuA(v)A(S(uu))A(S(uuuu))')) { // constant width: ball pen / highlighter
    width = v[1]; const start = v[3][0]; const segs = v[4];
    if (start && segs.length) { const pts = [[start[0], start[1]]]; for (const s of segs) pts.push([s[2], s[3]]); push(pts); }
    // NOTE: segments are (x1,y1,x2,y2); we chain endpoints.
  } else if (fmt.startsWith('vuA(v)A(S(uuuuu))A(S(uuuuuuuuuuu))')) { // pencil
    width = v[1]; const st = v[3][0]; const segs = v[4]; let pts = [];
    if (st) pts.push([st[0], st[1], st[4]]);
    for (const s of segs) pts.push([s[6], s[7], s[10]]); // [x, y, pressure-like]
    push(pts);
  } else if (/^vu?A\(v\)A\(u\)A\(u\)/.test(fmt)) { // pressure pens: fountain/brush/marker (+ variant with leading u)
    const s = fmt.startsWith('vu') ? 1 : 0; const flags = v[1 + s]; const path = v[3 + s];
    const tilt = flags.some(x => x & 4);
    let pts = [];
    const add = (x, y, w) => { if (Math.abs(x) < 1e-3 && Math.abs(y) < 1e-3) { push(pts); pts = []; } else pts.push([x, y, w]); };
    if (s === 1 && flags.some(x => x & 2) && path.length % 6 === 0) { // pen-4 variant: (x1,y1,x2,y2,w1,w2) [inferred]
      for (let i = 0; i < path.length; i += 6) { if (i === 0) add(path[0], path[1], path[4]); add(path[i + 2], path[i + 3], path[i + 5]); }
    } else if (tilt && path.length % 9 === 0) {
      for (let i = 0; i < path.length; i += 9) { add(path[i], path[i + 1], path[i + 2]); add(path[i + 3], path[i + 4], path[i + 5]); }
    } else for (let i = 0; i + 2 < path.length; i += 3) add(path[i], path[i + 1], path[i + 2]);
    push(pts);
  }
  return { subpaths, width };
}


/** zip(openZip 결과) → 원래 모양 그대로의 페이지·획·사진·녹음 */
export async function parseGoodnotes(zip) {
  const read = async (n) => (zip.file(n) ? zip.file(n).async('uint8array') : null);
  // ---- schema / indexes
  const schema = decodeMsg((await read('schema.pb')) || new Uint8Array())[0]?.v;
  const notesIndex = decodeDelimited(await read('index.notes.pb') || new Uint8Array()).map(r => ({ uuid: getStr(r, 1), path: getStr(r, 2) }));
  const attIndex = decodeDelimited(await read('index.attachments.pb') || new Uint8Array()).map(r => ({ uuid: getStr(r, 1), path: getStr(r, 2) }));
  const attPath = Object.fromEntries(attIndex.map(a => [a.uuid, a.path]));

  // ---- events journal (later records override earlier ones)
  const events = decodeDelimited(await read('index.events.pb') || new Uint8Array());
  const papers = {}, pageEntities = {}, deletedPages = new Set(), recordings = {}, deletedRec = new Set(), attachmentsMeta = {};
  for (const r of events) {
    for (const f of r) {
      const m = f.wt === 2 ? tryMsg(f.v) : null; if (!m) continue;
      if (f.n === 2) { // paper / background definition
        papers[getStr(m, 2)] = { attachment: getStr(m, 4), pdfPage: get(m, 5)?.v ?? 1, size: f32pair(getMsg(m, 8)), name: getStr(m, 9) };
      } else if (f.n === 54) { // page created / updated
        const ent = getStr(m, 2); const prev = pageEntities[ent] || {};
        pageEntities[ent] = { ...prev, paper: getStr(getMsg(m, 3), 1) ?? prev.paper, order: getStr(getMsg(m, 4), 1) ?? prev.order };
      } else if (f.n === 56) { const u = getStr(m, 1) || getStr(m, 2); if (u) deletedPages.add(u); }
      else if (f.n === 6) { attachmentsMeta[getStr(m, 1)] = { bytes: get(m, 5)?.v }; }
      else if (f.n === 160) { // audio recording session
        const sync = all(getMsg(m, 5), 1).map(x => tryMsg(x.v)).filter(Boolean).map(x => {
          const t = getMsg(x, 2); return { stroke: getStr(x, 1), tNs: Number(get(t, 1)?.v ?? 0), pageEntity: getStr(t, 2) };
        });
        recordings[getStr(m, 1)] = { id: getStr(m, 1), attachment: getStr(m, 2), durationNs: Number(get(m, 4)?.v ?? 0), sync };
      } else if (f.n === 163) deletedRec.add(getStr(m, 1));
    }
  }

  // ---- audio: duration from mp4 mvhd, timestamps scaled to the real audio length
  function mp4Duration(b) {
    let i = -1; for (let k = 0; k + 4 < b.length; k++) if (b[k] === 0x6d && b[k + 1] === 0x76 && b[k + 2] === 0x68 && b[k + 3] === 0x64) { i = k; break; }
    if (i < 0) return null;
    const dv = new DataView(b.buffer, b.byteOffset + i + 4); const ver = dv.getUint8(0);
    return ver === 0 ? dv.getUint32(16) / dv.getUint32(12) : Number(dv.getBigUint64(24)) / dv.getUint32(20);
  }
  // 큰 녹음은 통째로 읽지 않고 풀면서 'mvhd' 만 찾음 (녹음 수십 개짜리 노트에서 메모리)
  async function durationOf(p) {
    const f = zip.files && zip.files[p];
    if (!f) return null;
    if (!zip.extract || f.size < (8 << 20)) { try { const b = await read(p); const d = b ? mp4Duration(b) : null; return Number.isFinite(d) && d > 0 ? d : null; } catch { return null; } } // 망가진 녹음 하나로 가져오기 전체가 멈추지 않게
    let carry = new Uint8Array(0), found = null;
    const STOP = new Error('stop');
    try {
      await zip.extract(p, async (c) => {
        const u = new Uint8Array(carry.length + c.length); u.set(carry); u.set(c, carry.length);
        let d = null; try { d = mp4Duration(u); } catch {}
        if (d != null && Number.isFinite(d) && d > 0) { found = d; throw STOP; }
        carry = u.slice(Math.max(0, u.length - 64));
      });
    } catch (e) { if (e !== STOP) return null; }
    return found;
  }
  const audio = [];
  for (const rec of Object.values(recordings)) {
    if (deletedRec.has(rec.id)) continue;
    const p = attPath[rec.attachment] || `attachments/${rec.attachment}`;
    const dur = await durationOf(p); const evSec = rec.durationNs / 1e9;
    const scale = dur && evSec ? dur / evSec : 625 / 441;
    audio.push({ id: rec.id, file: p, durationSec: dur, eventDurationSec: evSec, clockScale: scale,
      strokeTimes: rec.sync.map(s => ({ stroke: s.stroke, tSec: +(s.tNs / 1e9 * scale).toFixed(3), pageEntity: s.pageEntity })).sort((a, b) => a.tSec - b.tSec) });
  }

  // ---- stroke geometry
  function geometry(t) {
    const v = t.values, fmt = t.fmt; const subpaths = []; let width = null;
    const push = (pts) => { if (pts.length) subpaths.push(pts); };
    if (fmt.startsWith('vuA(v)A(S(uu))A(S(uuuu))')) { // constant width: ball pen / highlighter
      width = v[1]; const start = v[3][0]; const segs = v[4];
      if (start && segs.length) { const pts = [[start[0], start[1]]]; for (const s of segs) pts.push([s[2], s[3]]); push(pts); }
      // NOTE: segments are (x1,y1,x2,y2); we chain endpoints.
    } else if (fmt.startsWith('vuA(v)A(S(uuuuu))A(S(uuuuuuuuuuu))')) { // pencil
      width = v[1]; const st = v[3][0]; const segs = v[4]; let pts = [];
      if (st) pts.push([st[0], st[1], st[4]]);
      for (const s of segs) pts.push([s[6], s[7], s[10]]); // [x, y, pressure-like]
      push(pts);
    } else if (/^vu?A\(v\)A\(u\)A\(u\)/.test(fmt)) { // pressure pens: fountain/brush/marker (+ variant with leading u)
      const s = fmt.startsWith('vu') ? 1 : 0; const flags = v[1 + s]; const path = v[3 + s];
      // 테이프 도구 (12/02, 사용자 표본으로 확인): 굵은 일정 굵기 획인데 열째 값(v[9])에 점마다 7칸(x, y, ·, 굵기, 각1, 각2, 0)짜리 가운뎃줄이 따로 들어 있음
      //  — 보통 펜에는 이 값이 비어 있음. 넷째 값(path)에는 (0,0,·) 표시가 섞여 있어 그대로 쓰면 테이프가 토막 남 → v[9] 를 씀
      const tp = v[9 + s];
      if (s === 0 && Array.isArray(tp) && tp.length >= 14 && tp.length % 7 === 0) {
        const pts = []; let w = 0;
        for (let i = 0; i < tp.length; i += 7) { if (Math.abs(tp[i]) < 1e-3 && Math.abs(tp[i + 1]) < 1e-3) continue; pts.push([tp[i], tp[i + 1]]); w = Math.max(w, tp[i + 3]); }
        if (pts.length >= 2 && w > 1.5) { push(pts); return { subpaths, width: w, tape: true }; } // 넷째 칸이 테이프 굵기 (두 배로 했더니 굿노트보다 두 배 굵어 옆 줄까지 덮음 — 사용자 화면으로 확인)
      }
      const tilt = flags.some(x => x & 4);
      let pts = [];
      const add = (x, y, w) => { if (Math.abs(x) < 1e-3 && Math.abs(y) < 1e-3) { push(pts); pts = []; } else pts.push([x, y, w]); };
      if (s === 1 && flags.some(x => x & 2) && path.length % 6 === 0) { // pen-4 variant: (x1,y1,x2,y2,w1,w2) [inferred]
        for (let i = 0; i < path.length; i += 6) { if (i === 0) add(path[0], path[1], path[4]); add(path[i + 2], path[i + 3], path[i + 5]); }
      } else if (tilt && path.length % 9 === 0) {
        for (let i = 0; i < path.length; i += 9) { add(path[i], path[i + 1], path[i + 2]); add(path[i + 3], path[i + 4], path[i + 5]); }
      } else for (let i = 0; i + 2 < path.length; i += 3) add(path[i], path[i + 1], path[i + 2]);
      push(pts);
    }
    return { subpaths, width };
  }

  // ---- pages
  const pageOrder = notesIndex.map(n => n.uuid);
  const pages = [];
  for (const [idx, n] of notesIndex.entries()) {
    const entity = uuidMinus1(n.uuid); const pe = pageEntities[entity] || {};
    if (deletedPages.has(entity) || deletedPages.has(n.uuid)) continue;
    const paper = papers[pe.paper] || Object.values(papers)[0] || {};
    const page = { uuid: n.uuid, entity, order: pe.order ?? null, size: paper.size || [834.24, 1078.825],
      background: paper.attachment ? { attachment: attPath[paper.attachment] || paper.attachment, pdfPage: paper.pdfPage, paperName: paper.name } : null,
      strokes: [], images: [], deletedCount: 0, unknownRecords: 0 };
    const recs = decodeDelimited(await read(n.path) || new Uint8Array());
    let header = null;
    for (const r of recs) {
      if (get(r, 16) && get(r, 1) && get(r, 2)?.wt === 2) { header = r; continue; } // journal header
      const deleted = get(header, 3)?.v === 1;
      const sm = getMsg(r, 7);
      if (sm) {
        if (deleted || get(sm, 14)?.v === 1) { page.deletedCount++; continue; }
        const geo = get(sm, 2);
        let t = null; try { t = geo && geo.v.length ? decodeTpl(appleLz4(geo.v).data) : null; } catch (e) { }
        if (!t) { page.unknownRecords++; continue; }
        const c = getMsg(sm, 4); const rgba = [1, 2, 3, 4].map(k => get(c, k)?.v ?? 0);
        const off = f32pair(getMsg(sm, 6)) || [0, 0]; // lasso move offset
        const { subpaths, width, tape } = geometry(t);
        const shp = getMsg(sm, 9);
        if (!subpaths.length && shp) { // snapped shape: 9.1 = polyline {1:[{1:x,2:y}...]}, 9.2 = 3-point arc {1:p0,2:mid,3:p2}; 9.15 = width
          const P = (m) => f32pair(m); const off = f32pair(getMsg(sm, 6)) || [0, 0];
          const c = getMsg(sm, 4); const rgba = [1, 2, 3, 4].map(k => get(c, k)?.v ?? 0);
          const w = get(shp, 15)?.v ?? width;
          let pts = null, kind = null;
          if (getMsg(shp, 1)) { kind = 'polyline'; pts = all(getMsg(shp, 1), 1).map(x => P(tryMsg(x.v))); }
          else if (getMsg(shp, 2)) { kind = 'arc3'; const a = getMsg(shp, 2); pts = [1, 2, 3].map(k => P(getMsg(a, k))); }
          if (pts) { page.strokes.push({ id: getStr(sm, 1), pen: get(sm, 5)?.v === 1 ? 'highlighter' : 'shape', shape: kind, color: rgba, width: w, points: pts.map(p => [p[0] + off[0], p[1] + off[1]]) }); continue; }
        }
        if (!subpaths.length) { if (shp) page.unknownRecords++; continue; }
        const penField = get(sm, 3)?.v ?? 0;
        const pen = tape ? 'tape' : get(sm, 5)?.v === 1 ? 'highlighter' : penField === 5 ? 'pencil' : penField === 1 ? (getMsg(sm, 20) ? 'marker' : 'fountain/brush') : penField === 0 ? 'ballpen' : 'pen' + penField;
        for (const sp of subpaths) page.strokes.push({ id: getStr(sm, 1), pen, color: rgba, width, tplFormat: t.fmt,
          points: sp.map(p => [+(p[0] + off[0]).toFixed(2), +(p[1] + off[1]).toFixed(2), ...(p.length > 2 ? [+p[2].toFixed(3)] : [])]) });
        continue;
      }
      const im = getMsg(r, 1);
      if (im && getStr(im, 4)) {
        if (deleted) { page.deletedCount++; continue; }
        const fr = getMsg(im, 2), cr = getMsg(im, 3);
        page.images.push({ id: getStr(im, 1), attachment: attPath[getStr(im, 4)] || getStr(im, 4),
          frame: { origin: f32pair(getMsg(fr, 1)), size: f32pair(getMsg(fr, 2)) },
          crop: cr ? { center: f32pair(getMsg(cr, 1)), size: f32pair(getMsg(cr, 2)) } : null });
        continue;
      }
      page.unknownRecords++;
    }
    pages.push(page);
  }
  pages.forEach((p, i) => { p._i = i; });
  pages.sort((a, b) => (a.order && b.order && a.order !== b.order ? (a.order < b.order ? -1 : 1) : a._i - b._i));


  return { schema, pages, audio, attachments: attIndex, read };
}
