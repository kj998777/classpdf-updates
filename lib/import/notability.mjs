// 노타빌리티 .note(예전: bplist + NSKeyedArchiver) / .ntb(새: FlatBuffers) 읽기 — 시제품: /home/claude/fmt/notability
// (공개 분석 자료 참고: nokcha0/Notability-notes-converter, cable729/inkterop, PsychQuant/note-core-swift)

/* ------------------------------------------------------------------ bplist00 */
export function parseBplist(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (String.fromCharCode(...u8.subarray(0, 8)) !== 'bplist00') throw new Error('not bplist00');
  const t = u8.length - 32;
  const offSize = u8[t + 6], refSize = u8[t + 7];
  const numObjects = Number(dv.getBigUint64(t + 8));
  const topObject = Number(dv.getBigUint64(t + 16));
  const offTable = Number(dv.getBigUint64(t + 24));
  // 망가진 파일 막기 (터무니없는 개수로 메모리가 넘치지 않게)
  if (!(offSize >= 1 && offSize <= 8 && refSize >= 1 && refSize <= 8) || topObject >= numObjects || offTable + numObjects * offSize > t || numObjects > t) throw new Error('망가진 plist');
  const readUInt = (pos, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + u8[pos + i]; return v; };
  const offsets = new Array(numObjects);
  for (let i = 0; i < numObjects; i++) { offsets[i] = readUInt(offTable + i * offSize, offSize); if (offsets[i] >= t) throw new Error('망가진 plist'); }
  const cache = new Map();
  const readCount = (pos, low) => {
    if (low !== 0xf) return [low, pos + 1];
    const m = u8[pos + 1], n = 1 << (m & 0xf);
    if (n > 8) throw new Error('망가진 plist');
    return [readUInt(pos + 2, n), pos + 2 + n];
  };
  // 개수가 남은 바이트보다 많으면 망가진 것 (터무니없는 개수로 끝없이 돌며 메모리가 넘치지 않게)
  const counted = (pos, lo, each) => { const [n, p] = readCount(pos, lo); if (!(n >= 0) || n * each > t - p) throw new Error('망가진 plist'); return [n, p]; };
  const obj = (idx) => {
    if (cache.has(idx)) return cache.get(idx);
    const pos = offsets[idx], m = u8[pos], hi = m >> 4, lo = m & 0xf;
    let v;
    switch (hi) {
      case 0x0: v = lo === 8 ? false : lo === 9 ? true : null; break;
      case 0x1: { const n = 1 << lo;
        v = n === 8 ? Number(dv.getBigInt64(pos + 1)) : n === 16 ? Number(dv.getBigInt64(pos + 9)) : readUInt(pos + 1, n); break; }
      case 0x2: v = lo === 2 ? dv.getFloat32(pos + 1) : dv.getFloat64(pos + 1); break;
      case 0x3: v = new Date((978307200 + dv.getFloat64(pos + 1)) * 1000); break;
      case 0x4: { const [n, p] = counted(pos, lo, 1); v = u8.slice(p, p + n); break; }
      case 0x5: { const [n, p] = counted(pos, lo, 1); v = new TextDecoder('latin1').decode(u8.subarray(p, p + n)); break; }
      case 0x6: { const [n, p] = counted(pos, lo, 2); let s = '';
        for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(p + 2 * i)); v = s; break; }
      case 0x8: v = { UID: readUInt(pos + 1, lo + 1) }; break;
      case 0xa: { const [n, p] = counted(pos, lo, refSize); v = [];
        cache.set(idx, v);
        for (let i = 0; i < n; i++) v.push(obj(readUInt(p + i * refSize, refSize))); return v; }
      case 0xd: { const [n, p] = counted(pos, lo, 2 * refSize); v = {};
        cache.set(idx, v);
        for (let i = 0; i < n; i++) v[obj(readUInt(p + i * refSize, refSize))] = obj(readUInt(p + (n + i) * refSize, refSize));
        return v; }
      default: throw new Error('bplist marker 0x' + m.toString(16));
    }
    cache.set(idx, v);
    return v;
  };
  return obj(topObject);
}

/* ------------------------------------------------------- NSKeyedArchiver */
// Returns the decoded root object graph; class name in `$class`.
export function unarchive(plist) {
  const objs = plist.$objects;
  const memo = new Map();
  const isUID = (v) => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array) && 'UID' in v && Object.keys(v).length === 1;
  const res = (v) => {
    if (isUID(v)) return decode(v.UID);
    if (Array.isArray(v)) return v.map(res);
    return v;
  };
  function decode(i) {
    if (memo.has(i)) return memo.get(i);
    const o = objs[i];
    if (o === '$null') { memo.set(i, null); return null; }
    if (o === null || typeof o !== 'object' || o instanceof Uint8Array || o instanceof Date) { memo.set(i, o); return o; }
    if (Array.isArray(o)) { const a = []; memo.set(i, a); o.forEach((x) => a.push(res(x))); return a; }
    const cls = o.$class ? objs[o.$class.UID]?.$classname : undefined;
    if ('NS.objects' in o && !('NS.keys' in o)) { const a = []; memo.set(i, a); o['NS.objects'].forEach((x) => a.push(res(x))); return a; }
    if ('NS.keys' in o) { const d = {}; memo.set(i, d);
      o['NS.keys'].forEach((k, j) => { d[res(k)] = res(o['NS.objects'][j]); }); return d; }
    if ('NS.data' in o) { const v = res(o['NS.data']); memo.set(i, v); return v; }
    if ('NS.bytes' in o && /String/.test(cls || '')) { const v = new TextDecoder().decode(res(o['NS.bytes'])); memo.set(i, v); return v; }
    if ('NS.string' in o) { const v = res(o['NS.string']); memo.set(i, v); return v; }
    if ('NS.time' in o) { const v = new Date((978307200 + o['NS.time']) * 1000); memo.set(i, v); return v; }
    const d = { $class: cls }; memo.set(i, d);
    for (const [k, v] of Object.entries(o)) if (k !== '$class') d[k] = res(v);
    return d;
  }
  const top = plist.$top;
  return res(top.$0 ?? top.root ?? Object.values(top)[0]);
}

/* ------------------------------------------------------------- helpers */
const f32arr = (b) => b ? Array.from(new Float32Array(b.slice().buffer, 0, b.byteLength >> 2)) : [];
const i32arr = (b) => b ? Array.from(new Int32Array(b.slice().buffer, 0, b.byteLength >> 2)) : [];
const u16arr = (b) => b ? Array.from(new Uint16Array(b.slice().buffer, 0, b.byteLength >> 1)) : [];
const hex2 = (n) => n.toString(16).padStart(2, '0');
const rgbaToHex = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);
const uuidHex = (b, i) => Array.from(b.subarray(i * 16, i * 16 + 16), hex2).join('');
const LEGACY_TOOL = { 3: 'pen', 4: 'highlighter', 5: 'pencil', 6: 'not-exported' };
const parseCGPoint = (s) => { const m = typeof s === 'string' && s.match(/-?[\d.e+-]+/g); return m ? m.map(Number) : null; };

/* ----------------------------------------------- legacy .note (Session.plist) */
function strokesFromSpatialHash(sh, transform, out, source) {
  if (!sh.curvespoints) return;
  const counts = i32arr(sh.curvesnumpoints);
  const pts = f32arr(sh.curvespoints);
  const n = Math.min(sh.numcurves | 0, counts.length); // 망가진 개수로 빈 획을 수십억 개 만들지 않게
  if (!(n > 0)) return;
  const widths = f32arr(sh.curveswidth);
  const colors = sh.curvescolors;
  const styles = sh.curvesstyles;
  const fw = f32arr(sh.curvesfractionalwidths);
  const forces = f32arr(sh.curvesforces);
  const tokens = i32arr(sh.eventTokens);
  const uuids = sh.curveUUIDs;
  // Per-curve sample count = number of Bezier anchors when count == 1+3k.
  const anchors = counts.map((c) => (c > 0 && (c - 1) % 3 === 0 ? (c - 1) / 3 + 1 : c));
  const anchorTotal = anchors.reduce((a, b) => a + b, 0);
  const fwAligned = fw.length === anchorTotal;
  const [a, b, c, d, tx, ty] = transform || [1, 0, 0, 1, 0, 0];
  const wScale = transform ? Math.sqrt(Math.abs(a * d - b * c)) : 1;
  let p = 0, q = 0;
  for (let i = 0; i < n; i++) {
    const cnt = counts[i];
    if (!(cnt >= 0) || p + 2 * cnt > pts.length) break; // 점 자료보다 많다고 하면 거기서 멈춤
    const points = [];
    for (let k = 0; k < cnt; k++, p += 2) {
      const x = pts[p], y = pts[p + 1];
      points.push([a * x + c * y + tx, b * x + d * y + ty]);
    }
    const s = {
      source, points,
      bezier: (cnt - 1) % 3 === 0, // points = [P0, C1, C2, P1, C1, C2, P2, ...]
      color: colors ? rgbaToHex(colors[i * 4], colors[i * 4 + 1], colors[i * 4 + 2]) : '#000000',
      alpha: colors ? +(colors[i * 4 + 3] / 255).toFixed(3) : 1,
      width: (widths[i] ?? 1) * wScale,
      tool: styles ? (LEGACY_TOOL[styles[i]] ?? 'style' + styles[i]) : undefined,
    };
    if (fwAligned) {
      s.anchorWidths = fw.slice(q, q + anchors[i]).map((v) => +v.toFixed(4));
      if (forces.length === anchorTotal) s.anchorForces = forces.slice(q, q + anchors[i]).map((v) => +v.toFixed(4));
      q += anchors[i];
    }
    if (tokens.length === n) s.eventToken = tokens[i]; // -1 = no audio event
    if (uuids && uuids.length >= (i + 1) * 16) s.uuid = uuidHex(uuids, i);
    out.push(s);
  }
}

export async function parseNote(zip) {
  const sessionPath = Object.keys(zip.files).find((f) => /(^|\/)Session\.plist$/.test(f));
  const root = sessionPath.replace(/Session\.plist$/, '');
  const session = unarchive(parseBplist(await zip.file(sessionPath).async('uint8array')));
  const rt = session.richText || {};
  const pageWidth = rt.reflowState?.pageWidthInDocumentCoordsKey ?? null;
  const paperAttrs = session.NBNoteTakingSessionDocumentPaperLayoutModelKey?.documentPaperAttributes;
  const sh = rt['Handwriting Overlay']?.SpatialHash;
  const strokes = [];
  if (sh) {
    strokesFromSpatialHash(sh, null, strokes, 'main');
    // Grouped (lasso-transformed) ink: each group is a nested bplist
    for (const g of Array.isArray(sh.groupsArrays) ? sh.groupsArrays : []) {
      try {
        const gp = parseBplist(g);
        const ig = gp.inkGroup; if (!ig) continue;
        for (const ent of ig.inkGroupObjects || []) {
          if (!(ent.object instanceof Uint8Array)) continue;
          const nested = unarchive(parseBplist(ent.object));
          strokesFromSpatialHash(nested, ig.transform, strokes, 'group');
        }
      } catch (e) { /* ignore malformed group */ }
    }
  }
  // Page layout: PDF backgrounds per page
  const pla = rt.pageLayoutArray; const pdfPages = (Array.isArray(pla) ? pla : pla && typeof pla === "object" ? Object.values(pla) : []).filter((e) => e && typeof e === "object").map((e) => ({
    page: (e.kPageLayoutDocumentPageNumberKey ?? 1) - 1,
    pdf: e.kPageLayoutPDFFileNameKey ? root + 'PDFs/' + e.kPageLayoutPDFFileNameKey : null,
    pdfPage: (e.kPageLayoutPDFPageNumberKey ?? 1) - 1,
  }));
  // Page height: letter ratio for paper notes, else first PDF page ratio (needs PDF parse), else thumbnail ratio.
  const ratio = 11 / 8.5;
  const pageHeight = pageWidth ? Math.floor(pageWidth * ratio) : null;
  for (const s of strokes) {
    let y0 = Infinity; for (const p of s.points) if (p[1] < y0) y0 = p[1]; // Math.min(...) 은 점이 많으면 인자 한도에 걸림
    s.page = pageHeight ? Math.floor(y0 / pageHeight) : 0; // continuous scroll -> page index
  }
  // Images (mediaObjects)
  const images = [];
  const asList = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
  for (const m of asList(rt.mediaObjects)) {
    const o = parseCGPoint(m?.documentOrigin), sz = parseCGPoint(m?.unscaledContentSize);
    const find = (x, depth = 0) => {
      if (!x || typeof x !== 'object' || depth > 6) return null;
      for (const [k, v] of Object.entries(x)) {
        if (typeof v === 'string' && /\.(png|jpe?g|gif|heic)$/i.test(v)) return v;
        if (v && typeof v === 'object' && !(v instanceof Uint8Array)) { const r = find(v, depth + 1); if (r) return r; }
      }
      return null;
    };
    images.push({ class: m?.$class, origin: o, size: sz, rotation: m?.rotationDegrees, file: find(m), zIndex: m?.zIndex });
  }
  // Audio + timeline
  const em = session.contentPlaybackEventManager || {};
  const nEv = em.NBCPTimeManagerSOANumEventsKey | 0;
  const timeline = {
    numEvents: nEv,
    timestamps: f32arr(em.NBCPTimeManagerSOATimestampsKey),
    durations: f32arr(em.NBCPTimeManagerSOADurationsKey),
    recordingIDs: u16arr(em.NBCPTimeManagerSOARecordingIDsKey),
    eventIDs: i32arr(em.NBCPTimeManagerSOAEventIDsKey), // older notes; matched to curve eventTokens [inferred]
    eventUUIDs: em.NBCPTimeManagerSOAEventUUIDsKey ? Array.from({ length: em.NBCPTimeManagerSOAEventUUIDsKey.byteLength / 16 }, (_, i) => uuidHex(em.NBCPTimeManagerSOAEventUUIDsKey, i)) : [],
  };
  const byUUID = new Map(), byID = new Map();
  for (let i = 0; i < nEv; i++) {
    const ev = { t: timeline.timestamps[i], dur: timeline.durations[i], recording: timeline.recordingIDs[i] };
    if (timeline.eventUUIDs[i]) byUUID.set(timeline.eventUUIDs[i], ev);
    if (timeline.eventIDs[i] !== undefined) byID.set(timeline.eventIDs[i], ev);
  }
  for (const s of strokes) {
    const ev = (s.uuid && byUUID.get(s.uuid)) || (s.eventToken >= 0 && byID.get(s.eventToken));
    if (ev) s.audio = ev;
  }
  let recordings = {};
  const lib = zip.file(root + 'Recordings/library.plist');
  if (lib) { const u = await lib.async('uint8array'); try { recordings = parseBplist(u).recordings; } catch { recordings = new TextDecoder().decode(u).includes('<dict/>') ? {} : '(xml plist: ' + new TextDecoder().decode(u).length + ' chars, parse with DOMParser)'; } }
  const audioFiles = Object.keys(zip.files).filter((f) => f.startsWith(root + 'Recordings/') && /\.(m4a|caf|aac|mp3|wav)$/i.test(f));
  return {
    format: 'note', title: session.name, created: session.creationDate,
    page: { width: pageWidth, heightGuess: pageHeight, paper: paperAttrs ? { size: paperAttrs.paperSize, sizing: paperAttrs.paperSizingBehavior, lines: paperAttrs.lineStyle2, id: paperAttrs.paperIdentifier } : null },
    pdfBackgrounds: pdfPages, pdfFiles: Object.keys(zip.files).filter((f) => f.startsWith(root + 'PDFs/') && f.endsWith('.pdf')),
    images, imageFiles: Object.keys(zip.files).filter((f) => f.startsWith(root + 'Images/') && !f.endsWith('/')),
    recordings, audioFiles, timeline: { numEvents: nEv },
    strokes,
  };
}

/* ------------------------------------------------------- .ntb (FlatBuffers) */
class FB {
  constructor(u8) { this.u8 = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); }
  field(t, i) { const vt = t - this.dv.getInt32(t, true); const len = this.dv.getUint16(vt, true);
    const e = 4 + 2 * i; if (e + 2 > len) return null; const o = this.dv.getUint16(vt + e, true); return o ? t + o : null; }
  ind(t, i) { const p = this.field(t, i); return p == null ? null : p + this.dv.getUint32(p, true); }
  u8f(t, i) { const p = this.field(t, i); return p == null ? null : this.u8[p]; }
  u32f(t, i) { const p = this.field(t, i); return p == null ? null : this.dv.getUint32(p, true); }
  u64f(t, i) { const p = this.field(t, i); return p == null ? null : Number(this.dv.getBigUint64(p, true)); }
  f32f(t, i, n = 1) { const p = this.field(t, i); if (p == null) return null; const a = []; for (let k = 0; k < n; k++) a.push(this.dv.getFloat32(p + 4 * k, true)); return n === 1 ? a[0] : a; }
  bytes(t, i, n) { const p = this.field(t, i); return p == null ? null : this.u8.subarray(p, p + n); }
  str(t, i) { const s = this.ind(t, i); if (s == null) return null; const n = this.dv.getUint32(s, true); return new TextDecoder().decode(this.u8.subarray(s + 4, s + 4 + n)); }
  bvec(t, i) { const s = this.ind(t, i); if (s == null) return null; const n = this.dv.getUint32(s, true); return this.u8.subarray(s + 4, s + 4 + n); }
  tvec(t, i) { const s = this.ind(t, i); if (s == null) return null; const n = this.dv.getUint32(s, true); const out = [];
    for (let k = 0; k < n; k++) { const e = s + 4 + 4 * k; out.push(e + this.dv.getUint32(e, true)); } return out; }
}
function f16(h) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024); if (e === 31) return f ? NaN : s * Infinity; return s * 2 ** (e - 15) * (1 + f / 1024); }

// Ink path blob -> array of sub-paths (eraser splits create several).
function decodeNtbPath(b, ox, oy, sx, sy) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const fmt = b[0], count = dv.getUint16(1, true), kind = b[3];
  const cs = fmt ? 4 : 2, rd = (o) => (fmt ? dv.getFloat32(o, true) : f16(dv.getUint16(o, true)));
  let cur = fmt ? 12 : 8;
  const paths = [];
  if (kind === 7) { // polyline: [cmd u8][x][y]; 6 = lineTo, 7 = moveTo
    let pts = [[ox, oy]];
    for (let i = 1; i < count; i++) { const cmd = b[cur]; const p = [ox + rd(cur + 1) * sx, oy + rd(cur + 1 + cs) * sy];
      if (cmd === 7) { paths.push({ points: pts, bezier: false }); pts = [p]; } else pts.push(p); cur += 1 + 2 * cs; }
    paths.push({ points: pts, bezier: false }); return paths;
  }
  if (kind !== 3) return paths;
  // cubic chain: record = [f16 a][f16 b][u8 opacity][u8 ?][u8 cmd] + coords; cmd 0 = curveTo (6 coords), 3 = moveTo (2 coords)
  let pts = [[ox, oy]], wa = [], wb = [], op = [];
  for (let i = 1; i < count; i++) {
    wa.push(f16(dv.getUint16(cur, true))); wb.push(f16(dv.getUint16(cur + 2, true)));
    const cmd = b[cur + 6]; const nc = cmd === 0 ? 6 : 2; const v = [];
    for (let k = 0; k < nc; k++) v.push(rd(cur + 7 + k * cs));
    if (cmd === 0) { op.push(b[cur + 4] / 255); pts.push([ox + v[0] * sx, oy + v[1] * sy], [ox + v[2] * sx, oy + v[3] * sy], [ox + v[4] * sx, oy + v[5] * sy]); }
    else if (cmd === 3) { paths.push({ points: pts, bezier: true, a: wa, b: wb, opacity: op }); pts = [[ox + v[0] * sx, oy + v[1] * sy]]; wa = []; wb = []; op = []; }
    else throw new Error('unknown ntb path cmd ' + cmd);
    cur += 7 + nc * cs;
  }
  wa.push(f16(dv.getUint16(cur, true))); wb.push(f16(dv.getUint16(cur + 2, true)));
  paths.push({ points: pts, bezier: true, a: wa, b: wb, opacity: op });
  return paths;
}

const NTB_MAX_PAGE = 5000;
export async function parseNtb(zip) {
  const buf = await zip.file('noteBundle').async('uint8array');
  const fb = new FB(buf);
  const root = fb.dv.getUint32(0, true);
  const events = fb.tvec(root, 6) || [];
  const out = { format: 'ntb', title: null, created: fb.u64f(root, 4), uuid: fb.str(root, 5), page: { width: 612, height: 792 }, strokes: [], images: [], eventTypes: {} };
  try { out.appVersion = JSON.parse(await zip.file('manifest.json').async('string')).appVersion; } catch {}
  out.skipped = 0;
  for (const ev of events) try {
    const type = fb.u8f(ev, 4); out.eventTypes[type] = (out.eventTypes[type] || 0) + 1;
    const pl = fb.ind(ev, 5); if (pl == null) continue;
    if (type === 1) {
      const tt = fb.ind(pl, 0); if (tt != null) out.title = fb.str(tt, 0);
      const pt = fb.ind(pl, 1); const pa = pt != null ? fb.ind(pt, 0) : null;
      const sz = pa != null ? fb.f32f(pa, 3, 2) : null; if (sz) out.page = { width: sz[0], height: sz[1], margins: fb.f32f(pa, 4, 4) };
    } else if (type === 15) {
      const [ox, oy] = fb.f32f(pl, 1, 2);
      const sc = fb.f32f(pl, 3, 2) || [1, 1];
      const rot = fb.f32f(pl, 2) || 0;
      const toolId = fb.u8f(pl, 4) ?? 0;
      const [r, g, b, a] = fb.bytes(pl, 7, 4) || [0, 0, 0, 255];
      const width = fb.f32f(pl, 8);
      const pageField = fb.field(pl, 0); const page = pageField != null ? fb.dv.getUint32(pageField + 8, true) : 0;
      if (page >= NTB_MAX_PAGE) throw new Error('ntb page ' + page); // 망가진 쪽 번호로 빈 쪽을 수없이 만들지 않게
      const tOp = fb.u64f(ev, 1), tStart = fb.u64f(ev, 3), tEnd = fb.u64f(ev, 2);
      const blob = fb.bvec(pl, 9);
      for (const sp of decodeNtbPath(blob, ox, oy, sc[0], sc[1])) {
        if (rot) { const c = Math.cos(rot), s = Math.sin(rot); sp.points = sp.points.map(([x, y]) => [ox + (x - ox) * c - (y - oy) * s, oy + (x - ox) * s + (y - oy) * c]); }
        out.strokes.push({ page, points: sp.points, bezier: sp.bezier, color: rgbaToHex(r, g, b), alpha: +(a / 255).toFixed(3),
          width: width * (Math.abs(sc[0]) + Math.abs(sc[1])) / 2, tool: ['pen', 'pencil', 'highlighter'][toolId] ?? 'tool' + toolId,
          anchorWidths: sp.a?.map((v) => +v.toFixed(4)), anchorB: sp.b?.map((v) => +v.toFixed(4)), segOpacity: sp.opacity,
          opTimeMs: tOp, penDownMs: tStart, penUpMs: tEnd });
      }
    } else if (type === 22) {
      const media = fb.ind(pl, 10); const asset = media != null ? fb.ind(media, 0) : null;
      if (asset != null) {
        const hp = fb.field(asset, 0); const hash = Array.from(buf.subarray(hp, hp + 64), hex2).join('');
        const pageField = fb.field(pl, 0);
        const pf2 = fb.field(pl, 2);
        const ipg = pf2 != null ? fb.dv.getUint32(pf2 + 8, true) : 0;
        if (ipg >= NTB_MAX_PAGE) throw new Error('ntb page ' + ipg);
        out.images.push({ hash, mime: fb.str(asset, 2), page: ipg,
          origin: fb.f32f(pl, 3, 2), size: fb.f32f(pl, 6, 2), rotation: fb.f32f(pl, 4), crop: fb.f32f(pl, 11, 4),
          file: Object.keys(zip.files).find((f) => f.startsWith('assets/' + hash)) });
      }
    }
  } catch { out.skipped++; } // 모르는 모양의 획 하나 때문에 전체가 멈추지 않게
  out.assets = Object.keys(zip.files).filter((f) => f.startsWith('assets/') && !f.endsWith('/'));
  out.pdfBackgrounds = out.assets.filter((f) => f.endsWith('.pdf'));
  out.audioFiles = out.assets.filter((f) => /\.(m4a|caf|aac|mp3|wav)$/i.test(f));
  return out;
}

export async function parseNotability(zip) {
  if (zip.file('noteBundle')) return parseNtb(zip);
  if (Object.keys(zip.files).some((f) => /(^|\/)Session\.plist$/.test(f))) return parseNote(zip);
  throw new Error('not a Notability .note/.ntb');
}

