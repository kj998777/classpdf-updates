// 큰 PDF 에서 고른 쪽만 꺼내 작은 PDF 로 — 파일은 그 쪽들에 딸린 조각만 읽음
//
// 예전에는 몇 쪽만 내보내거나 인쇄할 때도 PDF 를 통째로 읽어(585MB 책: 6초) pdf-lib 로 전부 풀어 헤친 뒤 쪽을 골랐음.
// 여기는 목차와 쪽 나무로 고른 쪽을 찾고, 그 쪽에서 참조를 따라가며 닿는 객체(내용·글꼴·그림 …)만 읽어 새 문서에 옮김.
// 스트림(그림·글꼴 등)은 풀지 않고 압축된 그대로 옮김. 낯선 PDF 는 Unsupported → 부르는 쪽이 예전 방식으로.
import { openPdf, locatePages, pageGeom, pageCount, INHERIT, no, latin1 } from './pdfread.mjs';
import { SAVE_OPTS } from './compose.mjs';

// 쪽 정보에서 옮기지 않는 것 — Parent: 원래 쪽 나무(따라가면 문서 전체가 딸려 옴), B: 글 흐름(다른 쪽들로 이어짐)
const SKIP_PAGE_KEYS = new Set(['Parent', 'B', 'Contents']);
const STREAM_BATCH = 24e6; // 스트림 자료를 미리 읽어 둘 때 한 묶음의 크기

/** 원본 열기(목차만 읽음) → { io, doc, count(쪽 수) } */
export async function openSource(src) {
  const { io, doc } = await openPdf(src);
  return { io, doc, count: await pageCount(doc) };
}

/** 고른 쪽들의 회전·크기 (compose.mjs pageInfo 와 같은 값) — order 순서대로 */
export async function pageGeoms(opened, order) {
  const uniq = [...new Set(order)].sort((a, b) => a - b);
  const found = await locatePages(opened.doc, uniq, null);
  const geom = new Map();
  for (const i of uniq) geom.set(i, await pageGeom(opened.doc, found.get(i)));
  return order.map((i) => geom.get(i));
}

/**
 * 쪽 order(0 기반, 이 순서대로. 같은 쪽이 또 나와도 됨)만 담은 pdf-lib 문서.
 * src: Uint8Array 또는 { length, read(b,e) }. opened: openSource 결과(이미 열었으면).
 * → { doc: PDFDocument, reads: 파일을 읽은 횟수, readBytes: 읽은 양 }
 */
export async function loadSubset(L, src, order, opened = null) {
  const { io, doc: rd, count } = opened || (await openSource(src));
  if (!order || !order.length) no('고른 쪽이 없음');
  for (const i of order) if (!(Number.isInteger(i) && i >= 0 && i < count)) no('없는 쪽 번호');
  const uniq = [...new Set(order)].sort((a, b) => a - b);
  const found = await locatePages(rd, uniq, null);

  const out = await L.PDFDocument.create();
  const ctx = out.context;
  const N = (s) => L.PDFName.of(s);
  const key = (v) => N(latin1(v.k.u, v.k.s + 1, v.k.e));
  const refOf = new Map(); // 원본 객체 번호 → 새 참조
  const queue = []; // 아직 옮기지 않은 원본 객체 번호
  const pageRef = new Map(); // 쪽 번호 → 새 참조 (고른 쪽끼리의 링크가 이어지게 먼저 정해 둠)
  for (const i of uniq) { const r = ctx.nextRef(); pageRef.set(i, r); refOf.set(found.get(i).num, r); }
  const mapRef = (num) => { let r = refOf.get(num); if (!r) { r = ctx.nextRef(); refOf.set(num, r); queue.push(num); } return r; };
  /** 읽은 값 → pdf-lib 객체 (pdf-lib 가 파일을 읽을 때 만드는 것과 같은 꼴). 참조는 새 번호로 바꾸고 줄을 세움 */
  const conv = (v) => {
    switch (v.t) {
      case 'num': return L.PDFNumber.of(v.v);
      case 'name': return N(latin1(v.u, v.s + 1, v.e));
      case 'str': return v.hex ? L.PDFHexString.of(latin1(v.u, v.s + 1, v.e - 1)) : L.PDFString.of(latin1(v.u, v.s + 1, v.e - 1));
      case 'bool': return v.v ? L.PDFBool.True : L.PDFBool.False;
      case 'null': return L.PDFNull;
      case 'ref': return mapRef(v.num);
      case 'arr': { const a = L.PDFArray.withContext(ctx); for (const it of v.items) a.push(conv(it)); return a; }
      case 'dict': { const d = L.PDFDict.withContext(ctx); for (const it of v.map.values()) d.set(key(it), conv(it)); return d; }
      default: return no('값 모양');
    }
  };
  /** 쪽의 내용 스트림들 (참조 목록) */
  const contentRefs = async (pg) => {
    const c = pg.dict.map.get('Contents');
    if (!c || c.t === 'null') return [];
    let items;
    if (c.t === 'arr') items = c.items;
    else if (c.t === 'ref') {
      const o = await rd.obj(c.num);
      if (!o || o.val.t === 'null') items = [];
      else if (o.val.t === 'arr') items = o.val.items;
      else if (o.val.t === 'dict' && o.streamAbs >= 0) items = [c];
      else no('쪽 내용(Contents)이 스트림이 아님');
    } else no('쪽 내용(Contents) 모양');
    for (const it of items) if (it.t !== 'ref') no('쪽 내용 항목이 참조가 아님');
    return items.map((it) => mapRef(it.num));
  };

  // 쪽 정보: 물려받던 값(자원·크기·회전)을 쪽에 직접 적고, 내용 목록은 쪽마다 따로 둠 (필기를 얹을 때 쪽끼리 섞이지 않게)
  await rd.prefetch(uniq.map((i) => found.get(i).dict.map.get('Contents')).filter((v) => v && v.t === 'ref').map((v) => v.num)); // (내용 목록 객체를 한꺼번에 읽어 둠)
  const leaves = new Map();
  for (const i of uniq) {
    const pg = found.get(i);
    const map = new Map();
    for (const it of pg.dict.map.values()) if (!SKIP_PAGE_KEYS.has(it.k.v)) map.set(key(it), conv(it));
    for (const k of INHERIT) if (!pg.dict.map.has(k) && pg.inh[k]) map.set(N(k), conv(pg.inh[k]));
    map.set(N('Type'), N('Page'));
    const cr = await contentRefs(pg);
    if (cr.length) map.set(N('Contents'), ctx.obj(cr));
    const leaf = L.PDFPageLeaf.fromMapWithContext(map, ctx);
    ctx.assign(pageRef.get(i), leaf);
    leaves.set(i, leaf);
  }

  // 참조를 따라가며 닿는 객체를 옮김 (한 물결씩: 읽을 자리를 모아 한꺼번에 읽어 둠)
  const isPageNode = async (val) => {
    if (val.t !== 'dict') return false;
    const t = val.map.get('Type') ? await rd.resolve(val.map.get('Type')) : null;
    if (t && t.t === 'name') return t.v === 'Page' || t.v === 'Pages';
    return val.map.has('Kids') && val.map.has('Count'); // 이름표 없는 쪽 나무 가지
  };
  const put = async (num, o) => {
    const ref = refOf.get(num);
    if (!o || o.val.t === 'null') { ctx.assign(ref, L.PDFNull); return; }
    if (await isPageNode(o.val)) { ctx.assign(ref, L.PDFNull); return; } // 고르지 않은 쪽·쪽 나무로 가는 참조(링크의 목적지 등)는 끊음
    if (o.val.t === 'dict' && o.streamAbs >= 0) {
      const data = await rd.streamRaw(o);
      const d = L.PDFDict.withContext(ctx);
      for (const it of o.val.map.values()) if (it.k.v !== 'Length') d.set(key(it), conv(it));
      d.set(N('Length'), L.PDFNumber.of(data.length));
      ctx.assign(ref, L.PDFRawStream.of(d, data));
      return;
    }
    ctx.assign(ref, conv(o.val));
  };
  let guard = 0;
  while (queue.length) {
    const wave = queue.splice(0);
    if ((guard += wave.length) > 4e6) no('객체가 너무 많음');
    await rd.prefetch(wave);
    const objs = [];
    for (const num of wave) objs.push([num, await rd.obj(num)]);
    for (let k = 0; k < objs.length;) {
      // 묶음 [k, m): 스트림 자료를 미리 한꺼번에 읽어 둠 (조각 읽기일 때)
      const ranges = [];
      let sum = 0, m = k;
      for (; m < objs.length; m++) {
        const o = objs[m][1];
        if (!io.mem && o && o.val.t === 'dict' && o.streamAbs >= 0) {
          const len = await rd.num(o.val.map.get('Length'));
          if (sum && sum + len > STREAM_BATCH) break;
          sum += len;
          ranges.push([o.streamAbs, o.streamAbs + len + 32]);
        }
      }
      if (ranges.length > 1) await io.prefetch(ranges);
      for (; k < m; k++) await put(objs[k][0], objs[k][1]);
    }
  }

  // 쪽을 순서대로 넣음. 같은 쪽이 또 나오면 쪽 정보만 하나 더 (내용 목록도 따로)
  const used = new Set();
  for (const i of order) {
    let leaf = leaves.get(i), ref = pageRef.get(i);
    if (used.has(i)) {
      leaf = leaf.clone(ctx);
      const c = leaf.get(N('Contents'));
      if (c instanceof L.PDFArray) leaf.set(N('Contents'), ctx.obj(c.asArray()));
      ref = ctx.register(leaf);
    }
    used.add(i);
    out.addPage(L.PDFPage.of(leaf, ref, out));
  }
  return { doc: out, reads: io.reads, readBytes: io.bytes };
}

/** 고른 쪽만 담은 작은 PDF 바이트 (compose.mjs pickPages 와 같은 일 — 통째로 읽지 않고) */
export async function subsetBytes(L, src, order, opened = null) {
  const r = await loadSubset(L, src, order, opened);
  return r.doc.save(SAVE_OPTS);
}

/**
 * 문서의 일부 쪽만 쓰는 작업(인쇄 범위·인쇄 미리보기·학습지 만들기 …)을 위해 그 쪽만 담은 작은 PDF 로 좁힘.
 * pages: 쓰는 쪽 번호들(0 기반, 순서·겹침 상관없음)
 * → { bytes: 작은 PDF, order: 담긴 쪽(원래 번호, 오름차순), index: Map(원래 번호 → 작은 PDF 에서의 번호) }
 *   또는 null — 문서의 쪽을 다 쓰거나(좁힐 것이 없음) 안 되는 PDF (부르는 쪽이 예전처럼 통째로)
 */
export async function narrowTo(L, src, pages) {
  try {
    const op = await openSource(src instanceof Uint8Array ? src : { length: src.length, read: (b, e) => src.read(b, e) });
    const order = [...new Set((pages || []).filter((i) => Number.isInteger(i) && i >= 0 && i < op.count))].sort((a, b) => a - b);
    if (!order.length || order.length >= op.count) return null;
    const bytes = await subsetBytes(L, null, order, op);
    return { bytes, order, index: new Map(order.map((p, k) => [p, k])), reads: op.io.reads, readBytes: op.io.bytes };
  } catch (e) {
    if (e && e.name === 'Unsupported') console.log('[pdf] 조각 읽기가 안 되는 PDF → 통째로:', e.message);
    else console.warn('[pdf] 조각 읽기 실패 → 통째로', e);
    return null;
  }
}
