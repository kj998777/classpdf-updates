// 쪽 목록·쪽 크게 보기 그림에 필기도 같이 (11/19)
// PDF 쪽 그림(미리보기·기기가 그린 작은 그림) 위에 그 쪽 판서(펜·형광펜·테이프·사진)를 덧그린 그림을 만들어 돌려줌.
// - 판서가 없는 쪽은 받은 그림 그대로 (일을 안 함)
// - 같은 쪽·같은 판서·같은 크기면 만들어 둔 것을 다시 씀. 판서가 바뀌면 그 쪽만 새로
import { S, on, drawStrokes } from './core.mjs';
import { ORDER, REPLAY, appendSafe, tapeHiddenSet } from './lib/ink.mjs';
import { perfCount } from './lib/dom.mjs';

const ids = new WeakMap();
let nid = 0;
const sid = (s) => { let v = ids.get(s); if (!v) { v = ++nid; ids.set(s, v); } return v; };
/** 그 쪽 판서 지문: 획 묶음·획 점 수·테이프 열림이 바뀌면 달라짐 (북마크처럼 판서와 상관없는 변경엔 그대로) */
export function inkSig(i) {
  const a = S.ann && S.ann[i];
  const st = a && a.strokes;
  if (!st || !st.length) return '';
  let h = 5381;
  for (const s of st) {
    if (!s) continue;
    const k = sid(s) * 31 + (s.pts ? s.pts.length : 0) * 7 + (s.open ? 3 : 0);
    h = ((h << 5) + h + k) | 0;
  }
  return st.length + ':' + (h >>> 0).toString(36);
}

const made = new Map(); // `${docVersion}:${i}:${base}` → { sig, url }
on('docloaded', () => { for (const m of made.values()) if (m.url) URL.revokeObjectURL(m.url); made.clear(); for (const r of keep.values()) r.c.width = r.c.height = 0; keep.clear(); });

// 그린 캔버스를 최근 몇 장만 들고 있다가, 같은 쪽 뒤에 획만 붙었으면 새 획만 덧그림 (11/25 성능)
// 3000획 쪽에서 쓰다 쉴 때마다 쪽 판서 전체를 다시 그리고 래스터(130~180ms)하던 것 → 새 획만 (몇 ms). 통째로 그린 것과 같은 그림
const KEEP = 3;
const keep = new Map(); // key → { c, arr, n, snap, pts, ord, tape, lazy }
const ordKey = () => (ORDER.tapeOnTop ? 1 : 0) + (ORDER.hlOver ? 2 : 0);
const tapeKey = (st) => { let k = ''; for (const x of st) if (x && x.tool === 'tape') k += x.open ? '1' : '0'; return k; }; // 테이프 열림은 그 자리에서 바뀜
const lazyImg = (x) => x && (x.tool === 'img' || (x.tool === 'tape' && String(x.pat || '').startsWith('img:'))); // 나중에 읽히는 사진 → 덧그리기 안 함
function keepPut(key, c, st) {
  const o = keep.get(key);
  if (o && o.c !== c) o.c.width = o.c.height = 0;
  keep.delete(key);
  keep.set(key, { c, arr: st, n: st.length, snap: st.slice(), pts: st.map((x) => x && x.pts), ord: ordKey(), tape: tapeKey(st), lazy: REPLAY.on || st.some(lazyImg) });
  while (keep.size > KEEP) { const [k0, r0] = keep.entries().next().value; keep.delete(k0); r0.c.width = r0.c.height = 0; }
}
/** 들고 있는 그림 뒤에 붙은 획들 (없으면 []), 덧그리면 안 되면 null — viewer.mjs inkAdded 와 같은 조건 */
function addedSince(r, st) {
  if (!r || r.lazy || REPLAY.on || r.arr !== st || st.length < r.n || r.ord !== ordKey() || r.tape !== tapeKey(st)) return null;
  for (let k = 0; k < r.n; k++) { const x = st[k]; if (x !== r.snap[k] || (x && x.pts !== r.pts[k])) return null; }
  const add = st.slice(r.n);
  if (!add.length) return add;
  if (!appendSafe(st) || add.some((x) => !x || lazyImg(x))) return null;
  if (!ORDER.hlOver && add.some((x) => x.tool === 'hl') && st.some((x) => x.tool !== 'hl')) return null; // 형광펜은 글씨 아래로
  const hid = tapeHiddenSet(st);
  if (hid.size && add.some((x) => hid.has(x))) return null;
  return add;
}
function paint(c, strokes) {
  const W = c.width, H = c.height, x = c.getContext('2d');
  x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
  drawStrokes(x, strokes, (px, py) => [px * W, py * H], Math.hypot(W, H));
  x.restore();
}

async function loadImg(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}
/** base(쪽 그림 주소) 위에 i 쪽 판서를 그린 그림 주소. 판서가 없거나 실패하면 base 그대로 */
// 만드는 중인 것은 같이 기다림 — 쪽 목록이 같은 쪽을 두 군데(보일 때·미리보기 준비)에서 불러 3000획 쪽을 두 번 그리던 것 (11/25)
const pend = new Map(); // `${key}|${sig}` → Promise
export async function withInk(i, base) {
  if (!base) return base;
  const sig = inkSig(i);
  if (!sig) return base;
  const key = `${S.docVersion}:${i}:${base}`;
  const m = made.get(key);
  if (m && m.sig === sig) return m.url;
  const pk = key + '|' + sig;
  let pr = pend.get(pk);
  if (!pr) { pr = makeInk(i, base, sig, key).finally(() => pend.delete(pk)); pend.set(pk, pr); }
  return pr;
}
async function makeInk(i, base, sig, key) {
  const v = S.docVersion;
  try {
    let c;
    const st = S.ann[i].strokes, r = keep.get(key), add = addedSince(r, st);
    if (add) { c = r.c; if (add.length) paint(c, add); keepPut(key, c, st); perfCount('thumbAdd'); } // 새 획만
    else {
      const img = await loadImg(base);
      if (v !== S.docVersion || inkSig(i) !== sig) return base; // 그 사이 바뀜 → 다음에 다시
      const W = img.naturalWidth, H = img.naturalHeight;
      if (!W || !H) return base;
      c = document.createElement('canvas');
      c.width = W; c.height = H;
      c.getContext('2d').drawImage(img, 0, 0);
      paint(c, S.ann[i].strokes);
      perfCount('thumbFull');
      keepPut(key, c, S.ann[i].strokes);
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    if (!blob) return base;
    const url = URL.createObjectURL(blob);
    const old = made.get(key);
    if (old && old.url) URL.revokeObjectURL(old.url);
    made.set(key, { sig, url });
    // 너무 많이 쌓이지 않게 (오래된 것부터 정리)
    if (made.size > 600) { const k0 = made.keys().next().value; const o = made.get(k0); if (o && o.url) URL.revokeObjectURL(o.url); made.delete(k0); }
    return url;
  } catch { return base; }
}
/** 판서가 바뀐 쪽 번호들을 모아 잠시 뒤 한 번에 알림 (쓰는 동안 획마다 그림을 새로 만들지 않게) */
export function onInkChange(fn, ms = 600) {
  let t = 0, pend = new Set(), all = false;
  on('ann', (pages) => {
    if (!pages) all = true; else for (const p of pages) pend.add(p);
    clearTimeout(t);
    t = setTimeout(() => { const list = all ? null : [...pend]; pend = new Set(); all = false; fn(list); }, ms);
  });
}
