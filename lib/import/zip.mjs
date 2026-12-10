// 아주 작은 zip 읽기 (JSZip 과 같은 모양: zip.files, zip.file(name).async('uint8array'|'string'))
// 압축 방식: 0 저장, 8 deflate (브라우저 DecompressionStream('deflate-raw') — 사파리 16.4+, 크롬, 일렉트론, 노드 18+)
// 11/07: 통째로 받은 바이트(Uint8Array) 말고 '읽기 도구' { size, read(offset, length) → Promise<Uint8Array> } 도 받음
//   → 큰 굿노트(수백 MB)도 끝의 목록과 필요한 조각만 읽음. extract(name, sink) 는 풀면서 조각마다 sink 로 넘김(파일로 바로 쓰기)
async function inflateRaw(u8) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([u8]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
const memReader = (u8) => ({ size: u8.length, read: async (o, l) => u8.subarray(o, Math.min(u8.length, o + l)) });
const dvOf = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
const CHUNK = 4 << 20;

export async function openZip(src) {
  const R = src instanceof Uint8Array ? memReader(src) : src;
  const size = R.size;
  // 끝에서 '중앙 목록 끝' 표시(0x06054b50) 찾기
  const tailLen = Math.min(size, 65557 + 22);
  const tailAt = size - tailLen;
  const tail = await R.read(tailAt, tailLen);
  const tv = dvOf(tail);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip 파일이 아니에요');
  let n = tv.getUint16(eocd + 10, true), cdSize = tv.getUint32(eocd + 12, true), cd = tv.getUint32(eocd + 16, true);
  // zip64
  if (cd === 0xffffffff || n === 0xffff || cdSize === 0xffffffff) {
    const locAbs = tailAt + eocd - 20;
    const loc = locAbs >= tailAt ? tail.subarray(eocd - 20, eocd) : await R.read(locAbs, 20);
    const lv = dvOf(loc);
    if (loc.length === 20 && lv.getUint32(0, true) === 0x07064b50) {
      const z64 = Number(lv.getBigUint64(8, true));
      const rec = dvOf(await R.read(z64, 56));
      n = Number(rec.getBigUint64(32, true)); cdSize = Number(rec.getBigUint64(40, true)); cd = Number(rec.getBigUint64(48, true));
    }
  }
  const cdb = cd >= tailAt && cd + cdSize <= size ? tail.subarray(cd - tailAt, cd - tailAt + cdSize) : await R.read(cd, cdSize);
  const dv = dvOf(cdb);
  const files = {};
  const td = new TextDecoder();
  let p = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > cdb.length || dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    let csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    let off = dv.getUint32(p + 42, true);
    const name = td.decode(cdb.subarray(p + 46, p + 46 + nl));
    // zip64 추가 정보
    if (csize === 0xffffffff || usize === 0xffffffff || off === 0xffffffff) {
      let q = p + 46 + nl; const qe = q + xl;
      while (q + 4 <= qe) {
        const id = dv.getUint16(q, true), len = dv.getUint16(q + 2, true);
        if (id === 1) { let r = q + 4; if (usize === 0xffffffff) { usize = Number(dv.getBigUint64(r, true)); r += 8; } if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(r, true)); r += 8; } if (off === 0xffffffff) { off = Number(dv.getBigUint64(r, true)); } }
        q += 4 + len;
      }
    }
    files[name] = { name, dir: name.endsWith('/'), method, csize, size: usize, off };
    p += 46 + nl + xl + cl;
  }
  const startOf = async (f) => {
    if (f.start != null) return f.start;
    const h = dvOf(await R.read(f.off, 30));
    if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Error('zip 이 망가졌어요');
    f.start = f.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    if (f.start + f.csize > size) throw new Error('zip 이 잘려 있어요');
    return f.start;
  };
  const data = async (f) => {
    const start = await startOf(f);
    const raw = await R.read(start, f.csize);
    if (raw.length < f.csize) throw new Error('zip 이 잘려 있어요');
    if (f.method === 0) return raw;
    if (f.method === 8) { const out = await inflateRaw(raw); if (f.size && out.length !== f.size) throw new Error('zip 자료가 망가졌어요'); return out; }
    throw new Error('지원하지 않는 압축 방식 ' + f.method);
  };
  /** 풀면서 조각마다 sink(Uint8Array) — 큰 첨부도 메모리에 다 올리지 않음. 다 넘긴 바이트 수를 돌려줌 */
  const extract = async (f, sink) => {
    const start = await startOf(f);
    let got = 0;
    if (f.method === 0) {
      for (let o = 0; o < f.csize; o += CHUNK) { const b = await R.read(start + o, Math.min(CHUNK, f.csize - o)); if (!b.length) throw new Error('zip 이 잘려 있어요'); await sink(b); got += b.length; }
      return got;
    }
    if (f.method !== 8) throw new Error('지원하지 않는 압축 방식 ' + f.method);
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter(), rd = ds.readable.getReader();
    // sink 가 던지면 읽는 쪽을 끊어야 w.write 가 영영 안 끝나는 일이 없음
    let perr = null;
    const pump = (async () => { try { for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length; await sink(value); } } catch (e) { perr = e; rd.cancel(e).catch(() => {}); throw e; } })();
    pump.catch(() => {});
    try {
      for (let o = 0; o < f.csize; o += CHUNK) { const b = await R.read(start + o, Math.min(CHUNK, f.csize - o)); if (!b.length) throw new Error('zip 이 잘려 있어요'); await w.write(b); }
      await w.close();
    } catch (e) { try { await w.abort(e); } catch {} await pump.catch(() => {}); throw perr || e; }
    await pump;
    if (f.size && got !== f.size) throw new Error('zip 자료가 망가졌어요');
    return got;
  };
  return {
    files,
    size,
    file(name) {
      const f = files[name];
      if (!f || f.dir) return null;
      return { name, size: f.size, async: async (type) => { const b = await data(f); return type === 'string' ? td.decode(b) : b; } };
    },
    extract(name, sink) { const f = files[name]; if (!f || f.dir) throw new Error('zip 안에 없어요: ' + name); return extract(f, sink); },
    /** 항목이 파일 안 어디 있는지 (기기가 직접 풀게): { start, csize, size, method } */
    async locate(name) { const f = files[name]; if (!f || f.dir) throw new Error('zip 안에 없어요: ' + name); return { start: await startOf(f), csize: f.csize, size: f.size, method: f.method }; },
  };
}
