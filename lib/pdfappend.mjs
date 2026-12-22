// PDF 뒤에 덧붙이기(증분 갱신)로 필기 입히기
//
// 예전 내보내기는 PDF 를 통째로 읽어 풀어 헤친 뒤 처음부터 다시 썼음 → 시간이 파일 크기에 비례 (585MB 책: 읽기 6초 + 쓰기 4초).
// PDF 는 "원본 바이트는 그대로 두고, 바뀐 객체와 새 목차만 파일 끝에 덧붙이는" 저장을 정식으로 지원함 (증분 갱신).
// 필기를 입힐 때 바뀌는 것은 필기가 있는 쪽의 쪽 정보(내용 목록·자원)와 새 필기 그림뿐이므로:
//   ① 파일 꼬리의 목차(xref)를 읽고  ② 쪽 나무에서 필기 있는 쪽만 찾아  ③ 그 쪽 정보 + 필기 그림 + 새 목차를 만들어
//   ④ 원본을 복제한 파일 끝에 붙임
// → 걸리는 시간이 파일 크기가 아니라 필기 양에만 비례. 파일은 필요한 조각만 읽음.
//
// 조금이라도 낯선 PDF(암호, 깨진 목차, 모르는 압축 …)는 Unsupported 를 던짐 → 부르는 쪽이 예전 방식으로.
// 필기 그림은 예전과 같은 그리기 코드(compose.mjs drawAnnotations)를 임시 문서에 그려 그 결과를 옮겨 씀 (모양이 달라지지 않게).
import { drawAnnotations, prepareAnnImages, displayToUserMatrix } from './compose.mjs';
import { Unsupported, no, makeIO, openPdf, locatePages, pageGeom, raw, enc } from './pdfread.mjs';

export { Unsupported, makeIO };

// ───────── 덧붙일 구역 쓰기 ─────────
class Out {
  constructor(base) { this.base = base; this.parts = []; this.len = 0; this.offs = new Map(); }
  get pos() { return this.base + this.len; }
  put(x) { const u = typeof x === 'string' ? enc(x) : x; this.parts.push(u); this.len += u.length; }
  /** 객체 하나: body 는 글·바이트의 목록 */
  obj(num, gen, body) {
    this.offs.set(num, { off: this.pos, gen });
    this.put(`${num} ${gen} obj\n`);
    for (const b of body) this.put(b);
    this.put('\nendobj\n');
  }
  bytes() { const u = new Uint8Array(this.len); let p = 0; for (const x of this.parts) { u.set(x, p); p += x.length; } return u; }
}
async function deflate(u) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    w.write(u).catch(() => {}); w.close().catch(() => {});
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  } catch { return null; }
}
/** 스트림 객체의 몸: 되면 압축해서 */
async function streamBody(data) {
  const z = data.length > 64 ? await deflate(data) : null;
  return z && z.length < data.length
    ? [`<< /Length ${z.length} /Filter /FlateDecode >>\nstream\n`, z, '\nendstream']
    : [`<< /Length ${data.length} >>\nstream\n`, data, '\nendstream'];
}
/** 쪽의 내용 목록: [ q 원래-내용… Q 필기 ] — 원래 내용이 남긴 그리기 상태가 필기에 묻지 않게 q/Q 로 감쌈 */
async function contentsParts(doc, pg, qNum, QNum, inkNum) {
  const c = pg.dict.map.get('Contents');
  let items = [];
  if (c && c.t === 'ref') {
    const o = await doc.obj(c.num);
    if (!o || o.val.t === 'null') items = [];
    else if (o.val.t === 'arr') items = o.val.items;
    else if (o.val.t === 'dict' && o.streamAbs >= 0) items = [c];
    else no('쪽 내용(Contents)이 스트림이 아님');
  } else if (c && c.t === 'arr') items = c.items;
  else if (c && c.t !== 'null') no('쪽 내용(Contents) 모양');
  if (!items.length) return [`[ ${inkNum} 0 R ]`];
  const parts = [`[ ${qNum} 0 R`];
  for (const it of items) { if (it.t !== 'ref') no('쪽 내용 항목이 참조가 아님'); parts.push(' ', raw(it)); }
  parts.push(` ${QNum} 0 R ${inkNum} 0 R ]`);
  return parts;
}
/** 쪽의 원래 자원(물려받은 것 포함)과, 그 안에서 필기가 항목을 보탤 두 갈래(투명도 ExtGState · 그림 XObject)를 읽어 둠 */
const ADD_KEYS = ['ExtGState', 'XObject'];
async function pageResources(doc, pg) {
  let base = pg.dict.map.has('Resources') ? pg.dict.map.get('Resources') : pg.inh.Resources;
  base = base ? await doc.resolve(base) : null;
  if (base && base.t !== 'dict' && base.t !== 'null') no('자원(Resources) 모양');
  const sub = {};
  for (const k of ADD_KEYS) {
    const v = base && base.t === 'dict' && base.map.get(k) ? await doc.resolve(base.map.get(k)) : null;
    if (v && v.t !== 'dict' && v.t !== 'null') no('자원 ' + k + ' 모양');
    sub[k] = v && v.t === 'dict' ? v : null;
  }
  return { base: base && base.t === 'dict' ? base : null, sub };
}
/** 새로 지은 이름이 그 쪽에 이미 있는 이름과 겹치는지 (이름은 "/GS-123" 꼴) */
const clashes = (res, add) => ADD_KEYS.some((k) => res.sub[k] && add[k].some(([n]) => res.sub[k].map.has(n.slice(1))));
/** 쪽의 자원 사전: 원래 것을 그대로 옮기고 필기가 쓰는 투명도·그림 항목만 더함 */
function resourceParts(res, add) {
  const parts = ['<<'];
  const done = new Set();
  if (res.base) {
    for (const [k, v] of res.base.map) {
      const extra = add[k];
      if (!extra || !extra.length) { parts.push('\n', raw(v.k), ' ', raw(v)); continue; }
      parts.push('\n', raw(v.k), ' <<');
      if (res.sub[k]) for (const v2 of res.sub[k].map.values()) parts.push('\n', raw(v2.k), ' ', raw(v2));
      for (const [n, text] of extra) parts.push(`\n${n} ${text}`);
      parts.push('\n>>');
      done.add(k);
    }
  }
  for (const k of ADD_KEYS) {
    if (done.has(k) || !add[k].length) continue;
    parts.push(`\n/${k} <<`);
    for (const [n, text] of add[k]) parts.push(`\n${n} ${text}`);
    parts.push('\n>>');
  }
  parts.push('\n>>');
  return parts;
}
/** 새 목차 + 꼬리. 원본의 가장 새 목차가 스트림이면 스트림으로, 표면 표로 (읽는 프로그램이 섞인 것을 싫어할 수 있어 같은 꼴로) */
function writeXref(out, x, size) {
  const tr = x.trailer.map;
  const keep = ['Root', 'Info', 'ID'].filter((k) => tr.has(k));
  if (!tr.has('Root')) no('Root 없음');
  const groupsOf = (nums) => { const g = []; for (const n of nums) { const l = g[g.length - 1]; if (l && l[l.length - 1] === n - 1) l.push(n); else g.push([n]); } return g; };
  if (!x.lastIsStream) {
    const pos = out.pos;
    const nums = [...out.offs.keys()].sort((a, b) => a - b);
    let s = 'xref\n0 1\n0000000000 65535 f\r\n';
    for (const g of groupsOf(nums)) {
      s += `${g[0]} ${g.length}\n`;
      for (const n of g) { const e = out.offs.get(n); s += String(e.off).padStart(10, '0') + ' ' + String(e.gen).padStart(5, '0') + ' n\r\n'; }
    }
    out.put(s + `trailer\n<< /Size ${size}`);
    for (const k of keep) { out.put(` /${k} `); out.put(raw(tr.get(k))); }
    out.put(` /Prev ${x.first} >>\nstartxref\n${pos}\n%%EOF\n`);
    return;
  }
  const self = size; // 목차 스트림 자신도 객체 하나
  const pos = out.pos;
  out.offs.set(self, { off: pos, gen: 0 });
  const nums = [...out.offs.keys()].sort((a, b) => a - b);
  const w1 = pos < 0xffffffff ? 4 : 6;
  const data = new Uint8Array(nums.length * (1 + w1 + 2));
  let p = 0;
  for (const n of nums) {
    const e = out.offs.get(n);
    data[p++] = 1;
    let o = e.off;
    for (let k = w1 - 1; k >= 0; k--) { data[p + k] = o % 256; o = Math.floor(o / 256); }
    p += w1;
    data[p++] = (e.gen >> 8) & 255; data[p++] = e.gen & 255;
  }
  out.put(`${self} 0 obj\n<< /Type /XRef /Size ${self + 1} /W [ 1 ${w1} 2 ] /Index [ ${groupsOf(nums).map((g) => g[0] + ' ' + g.length).join(' ')} ]`);
  for (const k of keep) { out.put(` /${k} `); out.put(raw(tr.get(k))); }
  out.put(` /Prev ${x.first} /Length ${data.length} >>\nstream\n`);
  out.put(data);
  out.put(`\nendstream\nendobj\nstartxref\n${pos}\n%%EOF\n`);
}

// ───────── 필기 그림 만들기 ─────────
/**
 * 임시 문서에 예전과 같은 코드로 그려서, 쪽마다 내용 글·투명도 상태·그림 참조를 거둬 감.
 * 그리기 코드(pdf-lib)는 투명도·그림에 "GS-1234567890" 같은 이름을 지어 쪽의 자원에 올림. 이 이름이 그 쪽에 이미 있는 이름과 겹치면 안 됨:
 *   - pdf-lib 는 문서마다 같은 순서로 이름을 지으므로, 한 번 내보낸 파일에 또 필기해 내보내면 같은 이름이 나오기 쉬움
 *     → seed(파일 길이에서 만든 값)로 이름 순서를 파일마다 다르게 시작
 *   - 그래도 겹치면(t.res 로 확인) 그 쪽만 다시 그림 (이름은 그릴 때마다 새로 지어짐)
 */
async function makeInk(L, targets, opts, seed, each) {
  const sdoc = await L.PDFDocument.create();
  const rng = sdoc.context.rng;
  if (rng && typeof rng.seed === 'number') rng.seed = seed;
  const sp = sdoc.addPage([612, 792]);
  await prepareAnnImages(L, sdoc, targets.map((t) => t.pa));
  const take = (cat) => {
    const r = sp.node.Resources();
    const d = r && r.lookupMaybe(L.PDFName.of(cat), L.PDFDict);
    if (!d) return [];
    const list = d.entries().map(([k, v]) => [k.toString(), v]);
    for (const [k] of d.entries()) d.delete(k);
    return list;
  };
  take('ExtGState'); take('XObject');
  for (const t of targets) {
    for (let attempt = 0; ; attempt++) {
      sp.contentStream = undefined; // 쪽마다 새 내용 스트림에 그리게
      drawAnnotations(L, sp, t.pa, t.geom.Wd, t.geom.Hd, displayToUserMatrix(t.geom), opts);
      const cs = sp.contentStream;
      if (!cs) break; // 그릴 것이 없던 쪽
      // 내용 글: 연산자를 줄바꿈으로 이은 것 (pdf-lib 의 getUnencodedContents 와 같은 결과 — 글자 하나씩 옮기지 않고 한 번에)
      let content = null;
      try {
        let s = '';
        for (const o of cs.operators) s += (o.rawText !== undefined ? o.rawText : o.toString()) + '\n';
        const u = new TextEncoder().encode(s);
        if (u.length === s.length) content = u; // (전부 ASCII 일 때만)
      } catch { content = null; }
      if (!content) content = cs.getUnencodedContents();
      const add = { ExtGState: take('ExtGState'), XObject: take('XObject') };
      // 임시 문서에 쌓이지 않게 치움 (쪽 수천 장이어도 메모리가 늘지 않게)
      try { if (sp.contentStreamRef) sdoc.context.delete(sp.contentStreamRef); sp.node.set(L.PDFName.of('Contents'), sdoc.context.obj([])); } catch {}
      sp.contentStream = undefined;
      if (clashes(t.res, add)) { if (attempt >= 5) no('자원 이름이 겹침'); continue; }
      await each(t, content, add);
      break;
    }
  }
  return sdoc;
}

/**
 * 필기(와 닫힌 가림막)를 입힌 PDF 를 만들 때 원본 뒤에 덧붙일 바이트.
 * src: Uint8Array 또는 { length, read(b,e) }, ann: 쪽별 판서, sizes: 화면이 아는 쪽 크기 [{w,h}] (있으면 맞는지 확인)
 * → { append: Uint8Array(원본 뒤에 그대로 붙이면 됨, 그릴 것이 없으면 길이 0), base: 원본 길이, pages: 고친 쪽 수, reads·readBytes: 파일을 읽은 횟수·양 }
 * 낯선 PDF 면 Unsupported 를 던짐.
 */
export async function appendAnnotations(L, src, ann, { includeInk = true, whiteoutCovers = false, whiteTape = whiteoutCovers, sizes = null } = {}) {
  const { io, x, doc } = await openPdf(src);
  const wanted = [];
  (ann || []).forEach((pa, i) => { if (pa && ((includeInk && pa.strokes && pa.strokes.length) || (whiteoutCovers && pa.covers && pa.covers.length) || (whiteTape && (pa.strokes || []).some((s) => s && s.tool === 'tape' && !s.open)))) wanted.push(i); });
  const nothing = () => ({ append: new Uint8Array(0), base: io.length, pages: 0, reads: io.reads, readBytes: io.bytes });
  if (!wanted.length) return nothing();
  const found = await locatePages(doc, wanted, sizes ? sizes.length : null);
  // 쪽마다 따로 떨어져 있는 객체(자원·내용 목록·크기)를 하나씩 기다리며 읽지 않게, 읽을 자리를 모아 한꺼번에 읽어 둠 (조각 읽기일 때)
  const pick = (pg, k) => (pg.dict.map.has(k) ? pg.dict.map.get(k) : pg.inh[k]);
  const refsOf = (list) => list.filter((v) => v && v.t === 'ref').map((v) => v.num);
  await doc.prefetch(refsOf(wanted.flatMap((i) => ['Resources', 'Contents', 'MediaBox', 'CropBox', 'Rotate'].map((k) => pick(found.get(i), k)))));
  const subRefs = [];
  for (const i of wanted) {
    const base = pick(found.get(i), 'Resources') ? await doc.resolve(pick(found.get(i), 'Resources')) : null;
    if (base && base.t === 'dict') for (const k of ADD_KEYS) subRefs.push(base.map.get(k));
  }
  await doc.prefetch(refsOf(subRefs));
  const targets = [];
  for (const i of wanted) {
    const pg = found.get(i);
    const geom = await pageGeom(doc, pg);
    if (sizes && sizes[i] && (Math.abs(geom.Wd - sizes[i].w) > 1 || Math.abs(geom.Hd - sizes[i].h) > 1)) no('쪽 크기가 화면과 다름');
    targets.push({ i, pg, geom, pa: ann[i], res: await pageResources(doc, pg) });
  }
  const out = new Out(io.length);
  out.put('\n');
  const sizeV = x.trailer.map.get('Size');
  let next = Math.max(x.maxNum + 1, sizeV && sizeV.t === 'num' ? sizeV.v : 0);
  if (!(next > 0) || next + targets.length + 4096 > 8388607) no('객체 번호가 너무 큼'); // (PDF 가 정한 객체 번호 한계)
  const qNum = next++, QNum = next++;
  const pagesToWrite = [];
  const sdoc = await makeInk(L, targets, { includeInk, whiteoutCovers, whiteTape }, 1e7 + (io.length % 1e9), async (t, content, add) => {
    const inkNum = next++;
    out.obj(inkNum, 0, await streamBody(content));
    pagesToWrite.push({ t, inkNum, add });
  });
  if (!pagesToWrite.length) return nothing();
  out.obj(qNum, 0, ['<< /Length 1 >>\nstream\nq\nendstream']);
  out.obj(QNum, 0, ['<< /Length 1 >>\nstream\nQ\nendstream']);
  // 필기 속 사진: 임시 문서에 넣어 둔 것을 새 번호로 옮김
  const isRef = (v) => v instanceof L.PDFRef;
  let imgRef = () => no('그림 참조');
  if (pagesToWrite.some((p) => ADD_KEYS.some((k) => p.add[k].some(([, v]) => isRef(v))))) {
    await sdoc.flush();
    const dest = L.PDFContext.create();
    dest.largestObjectNumber = next - 1;
    const copier = L.PDFObjectCopier.for(sdoc.context, dest);
    const memo = new Map();
    imgRef = (ref) => { const key = ref.toString(); if (!memo.has(key)) memo.set(key, copier.copy(ref).toString()); return memo.get(key); };
    for (const p of pagesToWrite) for (const k of ADD_KEYS) for (const [, v] of p.add[k]) if (isRef(v)) imgRef(v);
    for (const [ref, o] of dest.enumerateIndirectObjects()) {
      const u = new Uint8Array(o.sizeInBytes());
      o.copyBytesInto(u, 0);
      out.obj(ref.objectNumber, ref.generationNumber, [u]);
    }
    next = dest.largestObjectNumber + 1;
  }
  const text = (v) => (isRef(v) ? imgRef(v) : v.toString());
  for (const p of pagesToWrite) {
    const pg = p.t.pg;
    const add = {};
    for (const k of ADD_KEYS) add[k] = p.add[k].map(([n, v]) => [n, text(v)]);
    const body = ['<<'];
    for (const [k, v] of pg.dict.map) { if (k === 'Contents' || k === 'Resources') continue; body.push('\n', raw(v.k), ' ', raw(v)); }
    body.push('\n/Contents ', ...(await contentsParts(doc, pg, qNum, QNum, p.inkNum)));
    body.push('\n/Resources ', ...resourceParts(p.t.res, add));
    body.push('\n>>');
    out.obj(pg.num, pg.gen, body);
  }
  writeXref(out, x, next);
  return { append: out.bytes(), base: io.length, pages: pagesToWrite.length, reads: io.reads, readBytes: io.bytes };
}
