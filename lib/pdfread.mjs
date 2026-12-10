// PDF 를 "필요한 조각만" 읽기 — 내보내기의 빠른 길들이 같이 씀 (pdfappend.mjs: 뒤에 덧붙이기, pdfsubset.mjs: 고른 쪽만 꺼내기)
//
// pdf-lib 로 PDF 를 열면 파일을 통째로 읽어 모든 객체를 풀어 헤침 → 시간이 파일 크기에 비례 (585MB 책: 읽기 6초 + 해석 수 초).
// 여기는 ① 파일 꼬리의 목차(xref)만 읽고 ② 쪽 나무에서 필요한 쪽만 찾아 ③ 그 쪽에 딸린 객체만 꺼냄.
// 조금이라도 낯선 PDF(암호, 깨진 목차, 모르는 압축 …)는 Unsupported 를 던짐 → 부르는 쪽이 예전 방식(통째로 읽기)으로.

export class Unsupported extends Error { constructor(m) { super(m); this.name = 'Unsupported'; } }
export const no = (m) => { throw new Unsupported(m); };

// ───────── 조각 읽기 ─────────
/**
 * src: Uint8Array(메모리에 다 있음) 또는 { length, read(b, e) → Promise<Uint8Array> } (파일에서 조각만).
 * 읽은 조각은 기억해 둠. prefetch(ranges): 곧 읽을 자리들을 한꺼번에(동시에) 읽어 둠 — 왕복 횟수를 줄임.
 */
export function makeIO(src) {
  if (src instanceof Uint8Array) return { length: src.length, reads: 0, bytes: 0, mem: true, get: async (b, e) => src.subarray(b, Math.min(e, src.length)), prefetch: async () => {} };
  const BLOCK = 65536, GAP = 16384, MAX_HELD = 64e6;
  const spans = []; // 가장 최근 것이 앞
  let held = 0;
  const find = (b, e) => {
    for (let i = 0; i < spans.length; i++) {
      const s = spans[i];
      if (b >= s.b && e <= s.e) { if (i > 8) { spans.splice(i, 1); spans.unshift(s); } return s; }
    }
    return null;
  };
  const load = async (b, e) => {
    let u = await src.read(b, e);
    if (u && !(u instanceof Uint8Array)) u = new Uint8Array(u);
    if (!u || u.length !== e - b) no('파일 조각을 못 읽음');
    io.reads++; io.bytes += u.length;
    const s = { b, e, u };
    spans.unshift(s); held += u.length;
    while (spans.length > 1 && held > MAX_HELD) held -= spans.pop().u.length;
    return s;
  };
  const io = {
    length: src.length, reads: 0, bytes: 0,
    async get(b, e) {
      e = Math.min(e, src.length);
      if (b >= e) return new Uint8Array(0);
      const s = find(b, e) || (await load(Math.floor(b / BLOCK) * BLOCK, Math.min(src.length, Math.ceil(e / BLOCK) * BLOCK)));
      return s.u.subarray(b - s.b, e - s.b);
    },
    async prefetch(ranges) {
      const need = [];
      for (let [b, e] of ranges) { b = Math.max(0, b); e = Math.min(e, src.length); if (e > b && !find(b, e)) need.push([b, e]); }
      if (!need.length) return;
      need.sort((x, y) => x[0] - y[0]);
      const merged = []; // 가까이 붙은 자리는 한 번에
      for (const r of need) { const l = merged[merged.length - 1]; if (l && r[0] - l[1] <= GAP) { if (r[1] > l[1]) l[1] = r[1]; } else merged.push([r[0], r[1]]); }
      let k = 0;
      const run = async () => { while (k < merged.length) { const [b, e] = merged[k++]; await load(b, e); } };
      await Promise.all(Array.from({ length: Math.min(8, merged.length) }, run));
    },
  };
  return io;
}

// ───────── 낱말 읽기 (필요한 만큼만 하는 작은 PDF 문법 해석기) ─────────
export const WS = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256); for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;
export const latin1 = (u, s, e) => { let r = ''; for (let i = s; i < e; i += 8192) r += String.fromCharCode.apply(null, u.subarray(i, Math.min(e, i + 8192))); return r; };
export const enc = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
/** 값의 원문 바이트 */
export const raw = (v) => v.u.subarray(v.s, v.e);
const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
class Need { constructor(want = 0) { this.want = want; } } // 버퍼가 모자람 — 더 읽어서 다시

export class Lex {
  /** u[pos..end) 를 읽음. whole: 이 버퍼가 전부(더 읽어 올 것이 없음) */
  constructor(u, pos = 0, end = u.length, whole = false) { this.u = u; this.p = pos; this.end = end; this.whole = whole; }
  need(want) { if (this.whole) no('PDF 문법이 잘림'); throw new Need(want); }
  ws() {
    const u = this.u;
    for (;;) {
      while (this.p < this.end && WS[u[this.p]]) this.p++;
      if (this.p < this.end && u[this.p] === 37) { while (this.p < this.end && u[this.p] !== 10 && u[this.p] !== 13) this.p++; continue; }
      return;
    }
  }
  /** 값 하나: { t: 'num'|'ref'|'name'|'str'|'arr'|'dict'|'bool'|'null'|'kw', …, u, s, e } (u[s..e) 가 원문) */
  value() {
    this.ws();
    const u = this.u, s = this.p, end = this.end;
    if (s >= end) this.need();
    const c = u[s];
    if (c === 47) { // /이름
      let p = s + 1;
      while (p < end && !WS[u[p]] && !DELIM[u[p]]) p++;
      if (p >= end && !this.whole) this.need();
      this.p = p;
      const t = latin1(u, s + 1, p);
      return { t: 'name', v: t.indexOf('#') < 0 ? t : t.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), u, s, e: p };
    }
    if (c === 60) { // << 사전 또는 <16진 글>
      if (s + 1 >= end) this.need();
      if (u[s + 1] === 60) return this.dict();
      let p = s + 1;
      while (p < end && u[p] !== 62) p++;
      if (p >= end) this.need();
      this.p = p + 1;
      return { t: 'str', hex: true, u, s, e: p + 1 };
    }
    if (c === 40) { // (글)
      let p = s + 1, depth = 1;
      while (p < end && depth) { const ch = u[p]; if (ch === 92) p += 2; else { if (ch === 40) depth++; else if (ch === 41) depth--; p++; } }
      if (depth || p > end) this.need();
      this.p = p;
      return { t: 'str', hex: false, u, s, e: p };
    }
    if (c === 91) { // [배열]
      this.p = s + 1;
      const items = [];
      for (;;) {
        this.ws();
        if (this.p >= end) this.need();
        if (u[this.p] === 93) { this.p++; break; }
        const v = this.value();
        if (v.t === 'kw') no('PDF 문법: 배열 안 ' + v.v);
        items.push(v);
      }
      return { t: 'arr', items, u, s, e: this.p };
    }
    let p = s;
    while (p < end && !WS[u[p]] && !DELIM[u[p]]) p++;
    if (p >= end && !this.whole) this.need();
    if (p === s) no('PDF 문법: ' + String.fromCharCode(c));
    const tok = latin1(u, s, p);
    this.p = p;
    if (NUM_RE.test(tok)) {
      const v = +tok;
      if (c >= 48 && c <= 57 && tok.indexOf('.') < 0) { // "12 0 R" 인지 앞을 내다봄
        let q = p;
        while (q < end && WS[u[q]]) q++;
        const g0 = q;
        while (q < end && u[q] >= 48 && u[q] <= 57) q++;
        if (q >= end) { if (!this.whole) this.need(); }
        else if (q > g0 && q - g0 <= 5 && WS[u[q]]) {
          let r = q;
          while (r < end && WS[u[r]]) r++;
          if (r >= end) { if (!this.whole) this.need(); }
          else if (u[r] === 82) {
            if (r + 1 >= end) { if (!this.whole) this.need(); this.p = r + 1; return { t: 'ref', num: v, gen: +latin1(u, g0, q), u, s, e: r + 1 }; }
            if (WS[u[r + 1]] || DELIM[u[r + 1]]) { this.p = r + 1; return { t: 'ref', num: v, gen: +latin1(u, g0, q), u, s, e: r + 1 }; }
          }
        }
      }
      return { t: 'num', v, u, s, e: p };
    }
    if (tok === 'true' || tok === 'false') return { t: 'bool', v: tok === 'true', u, s, e: p };
    if (tok === 'null') return { t: 'null', u, s, e: p };
    return { t: 'kw', v: tok, u, s, e: p }; // obj · endobj · stream · xref · trailer …
  }
  dict() {
    const u = this.u, s = this.p;
    this.p += 2;
    const map = new Map();
    for (;;) {
      this.ws();
      if (this.p + 1 >= this.end) this.need();
      if (u[this.p] === 62 && u[this.p + 1] === 62) { this.p += 2; break; }
      const k = this.value();
      if (k.t !== 'name') no('PDF 문법: 사전 키');
      const v = this.value();
      if (v.t === 'kw') no('PDF 문법: 사전 값 ' + v.v);
      v.k = k; // 키 원문 (다시 쓸 때 그대로)
      map.set(k.v, v);
    }
    return { t: 'dict', map, u, s, e: this.p };
  }
  /** "12 0 obj 값 [stream…" → { num, gen, val, stream: 스트림 자료가 시작하는 자리(버퍼 안, 없으면 -1) } */
  indirect(num) {
    const a = this.value(), b = this.value(), k = this.value();
    if (a.t !== 'num' || b.t !== 'num' || k.t !== 'kw' || k.v !== 'obj') no('객체 머리가 아님');
    if (num != null && a.v !== num) no('목차와 객체 번호가 다름');
    const val = this.value();
    if (val.t === 'kw') no('PDF 문법: 객체 값 ' + val.v);
    let stream = -1;
    if (val.t === 'dict') {
      this.ws();
      const u = this.u;
      if (this.p + 8 > this.end && !this.whole) this.need();
      if (this.p + 6 <= this.end && latin1(u, this.p, this.p + 6) === 'stream') {
        let p = this.p + 6;
        if (u[p] === 13) p++;
        if (u[p] === 10) p++;
        stream = p;
      }
    }
    return { num: a.v, gen: b.v, val, stream };
  }
}

/** 파일의 off 자리부터 읽어 fn(lex) — 버퍼가 모자라면 더 크게 읽어 다시 */
export const PROBE = 4096;
async function parseAt(io, off, fn) {
  let size = PROBE;
  for (;;) {
    const end = Math.min(io.length, off + size);
    const u = await io.get(off, end);
    try { return fn(new Lex(u, 0, u.length, end >= io.length), off); }
    catch (e) {
      if (!(e instanceof Need)) throw e;
      if (end >= io.length || size >= (1 << 28)) no('객체가 잘림');
      size = Math.max(size * 4, e.want || 0);
    }
  }
}

// ───────── 압축 풀기 (목차 스트림·객체 스트림용) ─────────
async function inflate(u) {
  if (typeof DecompressionStream !== 'function') no('압축 풀기 기능이 없는 기기');
  try {
    const ds = new DecompressionStream('deflate');
    const w = ds.writable.getWriter();
    w.write(u).catch(() => {}); w.close().catch(() => {});
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  } catch { return no('압축 풀기 실패'); }
}
/** PNG 예측기 되돌리기 (목차 스트림이 흔히 씀) */
function unPng(d, columns, colors, bpc) {
  const bpp = Math.max(1, (colors * bpc + 7) >> 3), row = (columns * colors * bpc + 7) >> 3, n = Math.floor(d.length / (row + 1));
  const out = new Uint8Array(n * row);
  for (let r = 0; r < n; r++) {
    const ft = d[r * (row + 1)], si = r * (row + 1) + 1, oi = r * row;
    for (let i = 0; i < row; i++) {
      const x = d[si + i], a = i >= bpp ? out[oi + i - bpp] : 0, b = r ? out[oi - row + i] : 0, c = r && i >= bpp ? out[oi - row + i - bpp] : 0;
      let v;
      if (ft === 0) v = x;
      else if (ft === 1) v = x + a;
      else if (ft === 2) v = x + b;
      else if (ft === 3) v = x + ((a + b) >> 1);
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else no('모르는 PNG 예측기');
      out[oi + i] = v & 255;
    }
  }
  return out;
}
/** 스트림 자료 풀기. res(v): 참조를 값으로 (목차를 읽는 중에는 참조를 못 따라감) */
async function decodeStream(dict, data, res) {
  const one = async (v) => (v ? res(v) : null);
  const f = await one(dict.map.get('Filter')), dp = await one(dict.map.get('DecodeParms'));
  const filters = !f || f.t === 'null' ? [] : f.t === 'arr' ? f.items : [f];
  const parms = !dp || dp.t === 'null' ? [] : dp.t === 'arr' ? dp.items : [dp];
  for (let i = 0; i < filters.length; i++) {
    const name = await res(filters[i]);
    if (!name || name.t !== 'name' || (name.v !== 'FlateDecode' && name.v !== 'Fl')) no('모르는 압축 ' + (name && name.v));
    data = await inflate(data);
    const p = parms[i] ? await res(parms[i]) : null;
    if (p && p.t === 'dict') {
      const n = async (k, d) => { const v = p.map.get(k) ? await res(p.map.get(k)) : null; return v && v.t === 'num' ? v.v : d; };
      const pred = await n('Predictor', 1);
      if (pred >= 10) data = unPng(data, await n('Columns', 1), await n('Colors', 1), await n('BitsPerComponent', 8));
      else if (pred !== 1) no('모르는 예측기 ' + pred);
    }
  }
  return data;
}
const direct = async (v) => (v.t === 'ref' ? no('목차 안의 참조') : v);

// ───────── 목차(xref) 읽기 ─────────
/** 옛 방식 목차 표: "xref / 0 6 / 0000000000 65535 f …" + trailer 사전 */
function parseTable(lx) {
  const kw = lx.value();
  if (kw.t !== 'kw' || kw.v !== 'xref') no('목차 표가 아님');
  const entries = [];
  const u = lx.u;
  for (;;) {
    const a = lx.value();
    if (a.t === 'kw' && a.v === 'trailer') break;
    const b = lx.value();
    if (a.t !== 'num' || b.t !== 'num' || b.v < 0 || b.v > 5e6) no('목차 표 구역');
    const first = a.v, count = b.v;
    // 빠른 길: 항목마다 정확히 20바이트 ("0000000017 00000 n" + 줄바꿈 2글자)
    let p = lx.p;
    while (p < lx.end && (u[p] === 32 || u[p] === 13 || u[p] === 10)) p++;
    if (p + count * 20 > lx.end && !lx.whole) lx.need(p + count * 20 + 4096);
    let fast = p + count * 20 <= lx.end;
    if (fast) {
      for (let i = 0; i < count; i++) {
        const q = p + i * 20, t = u[q + 17];
        if (u[q + 10] !== 32 || u[q + 16] !== 32 || (t !== 110 && t !== 102)) { fast = false; break; }
      }
    }
    if (fast) {
      for (let i = 0; i < count; i++) {
        const q = p + i * 20;
        if (u[q + 17] === 102) { entries.push([first + i, { type: 0 }]); continue; }
        let off = 0, gen = 0;
        for (let k = 0; k < 10; k++) off = off * 10 + (u[q + k] - 48);
        for (let k = 11; k < 16; k++) gen = gen * 10 + (u[q + k] - 48);
        entries.push([first + i, { type: 1, off, gen }]);
      }
      lx.p = p + count * 20;
    } else { // 줄 길이가 어긋난 표: 낱말로
      for (let i = 0; i < count; i++) {
        const o = lx.value(), g = lx.value(), t = lx.value();
        if (o.t !== 'num' || g.t !== 'num' || t.t !== 'kw' || (t.v !== 'n' && t.v !== 'f')) no('목차 표 항목');
        entries.push([first + i, t.v === 'n' ? { type: 1, off: o.v, gen: g.v } : { type: 0 }]);
      }
    }
  }
  const trailer = lx.value();
  if (trailer.t !== 'dict') no('trailer');
  return { entries, trailer };
}
/** 요즘 방식 목차: 스트림 객체 (/Type /XRef) */
async function parseXrefStream(io, off) {
  const o = await parseAt(io, off, (lx, base) => { const r = lx.indirect(null); r.streamAbs = r.stream < 0 ? -1 : base + r.stream; return r; });
  const d = o.val.t === 'dict' ? o.val.map : null;
  if (!d || o.streamAbs < 0 || !d.get('Type') || d.get('Type').v !== 'XRef') no('목차 스트림이 아님');
  const num = (k, def) => { const v = d.get(k); if (!v) return def; if (v.t !== 'num') no('목차 스트림 ' + k); return v.v; };
  const len = num('Length');
  if (!(len >= 0)) no('목차 스트림 길이');
  const rawData = await io.get(o.streamAbs, o.streamAbs + len);
  if (rawData.length !== len) no('목차 스트림이 잘림');
  const data = await decodeStream(o.val, rawData, direct);
  const W = d.get('W');
  if (!W || W.t !== 'arr' || W.items.length < 3 || W.items.some((x) => x.t !== 'num' || x.v < 0 || x.v > 8)) no('목차 스트림 W');
  const [w0, w1, w2] = W.items.map((x) => x.v), rowLen = w0 + w1 + w2;
  if (!rowLen) no('목차 스트림 W');
  const size = num('Size', 0);
  const idx = d.get('Index');
  const index = idx ? (idx.t === 'arr' && idx.items.length % 2 === 0 && idx.items.every((x) => x.t === 'num') ? idx.items.map((x) => x.v) : no('목차 스트림 Index')) : [0, size];
  const entries = [];
  let p = 0;
  const field = (w) => { let v = 0; for (let k = 0; k < w; k++) v = v * 256 + data[p++]; return v; };
  for (let s = 0; s < index.length; s += 2) {
    const first = index[s], count = index[s + 1];
    for (let i = 0; i < count; i++) {
      if (p + rowLen > data.length) break; // (끝이 조금 모자란 스트림은 있는 데까지)
      const t = w0 ? field(w0) : 1, f2 = field(w1), f3 = field(w2);
      entries.push([first + i, t === 1 ? { type: 1, off: f2, gen: f3 } : t === 2 ? { type: 2, stm: f2, idx: f3 } : { type: 0 }]);
    }
  }
  return { entries, dict: o.val };
}
/** 파일 꼬리부터 목차를 거슬러 모두 읽음 → { map: 번호 → 항목, trailer(가장 새 것), first(가장 새 목차 자리), lastIsStream, maxNum } */
export async function loadXref(io) {
  const head = await io.get(0, Math.min(io.length, 16));
  if (latin1(head, 0, 5) !== '%PDF-') no('PDF 머리말이 맨 앞이 아님');
  const tn = Math.min(io.length, 2048);
  const ts = latin1(await io.get(io.length - tn, io.length), 0, tn);
  const k = ts.lastIndexOf('startxref');
  const m = k < 0 ? null : /^startxref\s+(\d+)/.exec(ts.slice(k));
  if (!m) no('startxref 없음');
  const first = +m[1];
  const map = new Map();
  let trailer = null, lastIsStream = false, maxNum = 0;
  const seen = new Set(), queue = [first];
  const put = (list, keepFree) => {
    const frees = [];
    for (const [n, e] of list) {
      if (n > maxNum) maxNum = n;
      if (e.type === 0 && keepFree) { frees.push(n); continue; }
      if (!map.has(n)) map.set(n, e); // 새 목차부터 읽으므로 먼저 적힌 것이 이김
    }
    return frees;
  };
  while (queue.length) {
    const off = queue.shift();
    if (seen.has(off)) continue;
    seen.add(off);
    if (seen.size > 1024) no('목차가 너무 많이 이어짐');
    if (!(off > 0 && off < io.length)) no('목차 자리가 파일 밖');
    const probe = await io.get(off, Math.min(io.length, off + 24));
    let i = 0;
    while (i < probe.length && WS[probe[i]]) i++;
    const isTable = latin1(probe, i, Math.min(probe.length, i + 4)) === 'xref';
    let tr;
    if (isTable) {
      const t = await parseAt(io, off, (lx) => parseTable(lx));
      tr = t.trailer;
      // 표와 스트림을 섞어 쓴 파일(옛 프로그램도 읽게 표를 두고, 압축해 넣은 객체는 딸린 목차 스트림 XRefStm 에 적음 — 파워포인트·워드가 만든 PDF 에 흔함):
      // 표에서 '비었음'으로 적힌 번호가 딸린 스트림에 있을 수 있음 → 표의 쓰는 항목, 딸린 스트림, 그다음에 빈 항목 순서로
      const frees = put(t.entries, true);
      const xs = tr.map.get('XRefStm');
      if (xs && xs.t === 'num') put((await parseXrefStream(io, xs.v)).entries.filter(([, e]) => e.type !== 0), false);
      for (const n of frees) if (!map.has(n)) map.set(n, { type: 0 });
    } else {
      const s2 = await parseXrefStream(io, off);
      tr = s2.dict;
      put(s2.entries, false);
    }
    if (!trailer) { trailer = tr; lastIsStream = !isTable; }
    const prev = tr.map.get('Prev');
    if (prev && prev.t === 'num') queue.push(prev.v);
  }
  return { map, trailer, first, lastIsStream, maxNum };
}

// ───────── 객체 꺼내기 ─────────
export class Doc {
  constructor(io, x) { this.io = io; this.x = x; this.cache = new Map(); this.stms = new Map(); }
  /** 번호로 객체: { num, gen, val, streamAbs(스트림 자료 자리, 없으면 -1) } 또는 null */
  async obj(num) {
    if (this.cache.has(num)) return this.cache.get(num);
    const e = this.x.map.get(num);
    let r = null;
    if (e && e.type === 1) {
      r = await parseAt(this.io, e.off, (lx, base) => { const o = lx.indirect(num); o.streamAbs = o.stream < 0 ? -1 : base + o.stream; return o; });
      r.gen = e.gen;
    } else if (e && e.type === 2) r = await this.fromStm(e.stm, num);
    this.cache.set(num, r);
    return r;
  }
  /** 곧 읽을 객체들의 자리를 한꺼번에 읽어 둠 (조각 읽기일 때 왕복을 줄임 — 파일 안에 흩어진 쪽 정보 수백 개를 하나씩 기다리지 않게) */
  async prefetch(nums) {
    if (this.io.mem) return;
    const ranges = [];
    for (const n of nums) {
      if (this.cache.has(n)) continue;
      const e = this.x.map.get(n);
      if (e && e.type === 1) ranges.push([e.off, e.off + PROBE]);
    }
    if (ranges.length > 1) await this.io.prefetch(ranges);
  }
  /** 객체 스트림(여러 객체를 한 스트림에 압축해 넣은 것) 안의 객체 */
  async fromStm(stmNum, num) {
    let s = this.stms.get(stmNum);
    if (!s) {
      const e = this.x.map.get(stmNum);
      if (!e || e.type !== 1) no('객체 스트림 자리');
      const o = await this.obj(stmNum);
      if (!o || o.val.t !== 'dict' || o.streamAbs < 0) no('객체 스트림이 아님');
      const len = await this.num(o.val.map.get('Length'));
      const rawData = await this.io.get(o.streamAbs, o.streamAbs + len);
      if (rawData.length !== len) no('객체 스트림이 잘림');
      const data = await decodeStream(o.val, rawData, (v) => this.resolve(v));
      const N = await this.num(o.val.map.get('N')), First = await this.num(o.val.map.get('First'));
      const lx = new Lex(data, 0, Math.min(First, data.length), true);
      const offs = new Map();
      for (let i = 0; i < N; i++) {
        const a = lx.value(), b = lx.value();
        if (a.t !== 'num' || b.t !== 'num') no('객체 스트림 머리');
        offs.set(a.v, First + b.v);
      }
      s = { data, offs };
      this.stms.set(stmNum, s);
    }
    const off = s.offs.get(num);
    if (off == null) return null;
    const val = new Lex(s.data, off, s.data.length, true).value();
    if (val.t === 'kw') no('객체 스트림 안의 값');
    return { num, gen: 0, val, streamAbs: -1 };
  }
  async resolve(v) {
    for (let i = 0; v && v.t === 'ref'; i++) {
      if (i > 32) no('참조가 돌고 돎');
      const o = await this.obj(v.num);
      v = o ? o.val : { t: 'null' };
    }
    return v;
  }
  async num(v, def) {
    v = v ? await this.resolve(v) : null;
    if (!v || v.t !== 'num') { if (def !== undefined) return def; no('숫자여야 하는 값'); }
    return v.v;
  }
  /** 스트림 객체의 자료를 압축된 그대로. 적힌 길이(/Length) 뒤에 endstream 이 오는지 확인 (길이가 틀린 파일은 다루지 않음) */
  async streamRaw(o) {
    if (!o || o.val.t !== 'dict' || o.streamAbs < 0) no('스트림이 아님');
    const len = await this.num(o.val.map.get('Length'));
    if (!(len >= 0) || o.streamAbs + len > this.io.length) no('스트림 길이');
    const u = await this.io.get(o.streamAbs, Math.min(this.io.length, o.streamAbs + len + 32));
    let p = len;
    while (p < u.length && WS[u[p]]) p++;
    if (latin1(u, p, Math.min(u.length, p + 9)) !== 'endstream') no('스트림 길이가 실제와 다름');
    return u.subarray(0, len);
  }
}

/** PDF 열기(목차만 읽음) → { io, x, doc }. 암호 걸린 PDF 는 다루지 않음 */
export async function openPdf(src) {
  const io = makeIO(src);
  if (!(io.length > 64) || io.length >= 9.9e9) no('파일 크기');
  const x = await loadXref(io);
  if (x.trailer.map.has('Encrypt')) no('암호 걸린 PDF');
  return { io, x, doc: new Doc(io, x) };
}

// ───────── 쪽 찾기 ─────────
export const INHERIT = ['Resources', 'MediaBox', 'CropBox', 'Rotate'];
async function pagesRoot(doc) {
  const root = await doc.resolve(doc.x.trailer.map.get('Root'));
  if (!root || root.t !== 'dict') no('문서 뿌리(Root)');
  const pagesRef = root.map.get('Pages');
  if (!pagesRef || pagesRef.t !== 'ref') no('쪽 나무(Pages)');
  return pagesRef;
}
/** 문서의 쪽 수 (쪽 나무 뿌리에 적힌 수 — 화면(pdf.js)이 쓰는 값) */
export async function pageCount(doc) {
  const o = await doc.obj((await pagesRoot(doc)).num);
  if (!o || o.val.t !== 'dict') no('쪽 나무 마디가 사전이 아님');
  if (!o.val.map.has('Kids')) return 1;
  const n = await doc.num(o.val.map.get('Count'), -1);
  if (!(n >= 0 && n < 5e6)) no('쪽 수(Count) 없음');
  return n;
}
/**
 * 쪽 나무에서 wanted(0 부터, 오름차순, 겹치지 않게) 쪽의 객체를 찾음 → Map: 쪽 번호 → { num, gen, dict, inh(물려받는 값) }
 * 화면(pdf.js)이 쪽을 찾는 방식 그대로: 가지에 적힌 쪽 수(Count)로 찾는 쪽이 없는 가지는 건너뛰고,
 * 들어간 가지에서는 아이를 앞에서부터 하나씩 읽어 쪽인지 가지인지 확인하며 셈 (아이 수 = 쪽 수여도 넘겨짚지 않음 — 빈 가지가 낀 파일에서 한 쪽씩 밀리지 않게).
 * 마지막으로 찾는 쪽까지만 읽고 그 뒤는 읽지 않음. 끝까지 읽은 가지는 실제 쪽 수가 Count 와 맞는지 확인. 전체 쪽 수가 total 과 다르면 그만둠.
 */
export async function locatePages(doc, wanted, total) {
  const pagesRef = await pagesRoot(doc);
  const out = new Map(), visited = new Set();
  if (!wanted.length) return out;
  const last = wanted[wanted.length - 1];
  let cur = 0, wi = 0, stopped = false, rootCount = -1;
  const walk = async (ref, inh, depth) => {
    if (depth > 64 || visited.has(ref.num)) no('쪽 나무가 돌고 돎 (또는 같은 쪽이 두 번)');
    visited.add(ref.num);
    const o = await doc.obj(ref.num);
    if (!o || o.val.t !== 'dict') no('쪽 나무 마디가 사전이 아님');
    const d = o.val.map;
    const kids = d.get('Kids') ? await doc.resolve(d.get('Kids')) : null;
    if (!kids || kids.t === 'null') { // 잎 = 쪽
      const ty = d.get('Type') ? await doc.resolve(d.get('Type')) : null;
      if (ty && ty.t === 'name' && ty.v !== 'Page') no('쪽이 아닌 잎');
      if (depth === 0) rootCount = 1;
      if (wanted[wi] === cur) { out.set(cur, { num: ref.num, gen: o.gen, dict: o.val, inh }); wi++; }
      cur++;
      return;
    }
    if (kids.t !== 'arr') no('Kids 가 배열이 아님');
    const count = await doc.num(d.get('Count'), -1);
    if (!(count >= 0)) no('쪽 수(Count) 없음');
    if (depth === 0) rootCount = count;
    else if (cur + count <= wanted[wi]) { cur += count; return; } // 이 가지엔 찾는 쪽이 없음
    const inh2 = { ...inh };
    for (const k of INHERIT) if (d.has(k)) inh2[k] = d.get(k);
    const before = cur;
    // 이 가지에서 읽게 될 아이들(마지막으로 찾는 쪽까지)을 미리 한꺼번에 읽어 둠
    await doc.prefetch(kids.items.slice(0, Math.max(0, last - cur + 1)).filter((k) => k.t === 'ref').map((k) => k.num));
    for (const kid of kids.items) {
      if (wi >= wanted.length) { stopped = true; return; } // 다 찾음 — 뒤는 읽지 않음
      if (kid.t !== 'ref') no('Kids 항목이 참조가 아님');
      await walk(kid, inh2, depth + 1);
      if (stopped) return;
    }
    if (cur - before !== count) no('쪽 수(Count)가 실제와 다름');
  };
  await walk(pagesRef, {}, 0);
  if (wi !== wanted.length) no('쪽을 다 찾지 못함');
  if (total != null && rootCount !== total) no(`쪽 수가 화면과 다름 (${rootCount} ≠ ${total})`);
  return out;
}
/** 쪽의 회전·크기 — compose.mjs pageInfo 와 같은 값 (물려받는 값 포함, CropBox 없으면 MediaBox) */
export async function pageGeom(doc, pg) {
  const get = (k) => (pg.dict.map.has(k) ? pg.dict.map.get(k) : pg.inh[k]);
  const box = async (v) => {
    v = v ? await doc.resolve(v) : null;
    if (!v || v.t !== 'arr' || v.items.length < 4) return null;
    const n = [];
    for (let i = 0; i < 4; i++) n.push(await doc.num(v.items[i]));
    return { x: n[0], y: n[1], width: n[2] - n[0], height: n[3] - n[1] };
  };
  const media = await box(get('MediaBox'));
  if (!media) no('쪽 크기(MediaBox) 없음');
  const crop = (await box(get('CropBox'))) || media;
  const rot = (((await doc.num(get('Rotate'), 0)) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  return { rot, crop, Wd: swap ? crop.height : crop.width, Hd: swap ? crop.width : crop.height };
}
