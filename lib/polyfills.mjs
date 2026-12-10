// 옛 브라우저 엔진에 없는 새 자바스크립트 기능 채우기 (11/21, 12/09 iOS 15 까지 넓힘)
// (12/09 사용자 '낮은 iOS 버전에서 앱이 먹통') 앱 최소 버전은 iOS 15.0 — index.html 에서 다른 스크립트보다 먼저 보통 스크립트로 읽고,
//  모듈(core.mjs)·pdf.js 일꾼(pdfworker.mjs)에서도 한 번 더 불러옴(이미 있으면 건드리지 않음). import·export 를 쓰지 않아 어디서 불러도 됨.
// 아이패드 10 (iPadOS 18 = 사파리 18): pdf.js 6.4 가 Map.prototype.getOrInsertComputed · Math.sumPrecise 를 그냥 씀
//  → 글자층 읽기·글꼴 그리기가 중간에 깨져, 그림 이름표 가리기가 '상자 안에서 글자를 못 찾았어요'로 끝났음.
// 화면(app·core 맨 처음)과 pdf.js 일꾼(pdfworker.mjs) 둘 다에서 먼저 불러옴. 이미 있으면 건드리지 않음.
// 보통 스크립트로도 읽으므로 이름이 전역에 새지 않게 블록 안에 둠
{
const def = (o, k, v) => { if (o && typeof o[k] !== 'function') { try { Object.defineProperty(o, k, { value: v, writable: true, configurable: true }); } catch {} } };

for (const C of [typeof Map === 'function' ? Map : null, typeof WeakMap === 'function' ? WeakMap : null]) {
  if (!C) continue;
  def(C.prototype, 'getOrInsert', function getOrInsert(k, v) { if (this.has(k)) return this.get(k); this.set(k, v); return v; });
  def(C.prototype, 'getOrInsertComputed', function getOrInsertComputed(k, f) { if (this.has(k)) return this.get(k); const v = f(k); this.set(k, v); return v; });
}

// 정확한 합 (Neumaier 보정 합) — 글꼴 크기 계산 정도라 이 정도면 충분
def(Math, 'sumPrecise', function sumPrecise(items) {
  let s = 0, c = 0, n = 0;
  for (const x of items) {
    if (typeof x !== 'number') throw new TypeError('Math.sumPrecise: 숫자가 아님');
    const t = s + x;
    c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s;
    s = t; n++;
  }
  return n ? s + c : -0;
});

// 사파리 18.2 아래 (iPadOS 18.0·18.1)
def(Promise, 'try', function (f, ...a) { return new Promise((res) => res(f(...a))); });
if (typeof Uint8Array === 'function') {
  def(Uint8Array.prototype, 'toHex', function toHex() { let s = ''; for (let i = 0; i < this.length; i++) s += this[i].toString(16).padStart(2, '0'); return s; });
  def(Uint8Array.prototype, 'toBase64', function toBase64() { let s = ''; for (let i = 0; i < this.length; i += 0x8000) s += String.fromCharCode.apply(null, this.subarray(i, i + 0x8000)); return btoa(s); });
  def(Uint8Array, 'fromBase64', function fromBase64(b64) { const s = atob(String(b64).replace(/[\s]/g, '')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; });
  def(Uint8Array, 'fromHex', function fromHex(h) { const u = new Uint8Array(h.length >> 1); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return u; });
}

// ── 12/09: iOS 15~17 에 없는 것 (앱 코드가 쓰는 것. pdf.js 는 옛 엔진용 판(legacy)으로 바꿔 스스로 채움) ──
const G = typeof globalThis !== 'undefined' ? globalThis : self;
// 사파리 17.4 아래
def(Promise, 'withResolvers', function withResolvers() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; });
// 사파리 15.4 아래 (iOS 15.0~15.3)
const atFn = function at(i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return i < 0 || i >= this.length ? undefined : this[i]; };
def(Array.prototype, 'at', atFn); def(String.prototype, 'at', atFn);
const TA = typeof Int8Array === 'function' ? Object.getPrototypeOf(Int8Array.prototype) : null;
if (TA) def(TA, 'at', atFn);
def(Array.prototype, 'findLast', function findLast(f, t) { for (let i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return this[i]; return undefined; });
def(Array.prototype, 'findLastIndex', function findLastIndex(f, t) { for (let i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return i; return -1; });
if (TA) { def(TA, 'findLast', Array.prototype.findLast); def(TA, 'findLastIndex', Array.prototype.findLastIndex); }
def(Object, 'hasOwn', function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
// 사파리 16 아래
def(Array.prototype, 'toSorted', function toSorted(f) { return this.slice().sort(f); });
def(Array.prototype, 'toReversed', function toReversed() { return this.slice().reverse(); });
// structuredClone (15.4): 판서·설정에 쓰는 보통 값(객체·배열·Date·Map·Set·형식 배열·ArrayBuffer)만 깊게 복사
if (typeof G.structuredClone !== 'function') {
  const clone = (v, seen) => {
    if (v === null || typeof v !== 'object') return v;
    if (seen.has(v)) return seen.get(v);
    let out;
    if (Array.isArray(v)) { out = new Array(v.length); seen.set(v, out); for (let i = 0; i < v.length; i++) out[i] = clone(v[i], seen); return out; }
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof RegExp) return new RegExp(v.source, v.flags);
    if (v instanceof ArrayBuffer) return v.slice(0);
    if (ArrayBuffer.isView(v)) return v instanceof DataView ? new DataView(v.buffer.slice(0), v.byteOffset, v.byteLength) : new v.constructor(v);
    if (v instanceof Map) { out = new Map(); seen.set(v, out); for (const [k, x] of v) out.set(clone(k, seen), clone(x, seen)); return out; }
    if (v instanceof Set) { out = new Set(); seen.set(v, out); for (const x of v) out.add(clone(x, seen)); return out; }
    if (typeof Blob !== 'undefined' && v instanceof Blob) return v;
    out = {}; seen.set(v, out); for (const k of Object.keys(v)) out[k] = clone(v[k], seen); return out;
  };
  try { Object.defineProperty(G, 'structuredClone', { value: function structuredClone(v) { return clone(v, new Map()); }, writable: true, configurable: true }); } catch {}
}
// 사파리에는 아예 없음 — 다음 틈에 부름
if (typeof G.requestIdleCallback !== 'function') {
  try {
    G.requestIdleCallback = function requestIdleCallback(f, o) { const t0 = Date.now(); return setTimeout(() => f({ didTimeout: false, timeRemaining: () => Math.max(0, 50 - (Date.now() - t0)) }), Math.min(50, (o && o.timeout) || 1)); };
    G.cancelIdleCallback = function cancelIdleCallback(id) { clearTimeout(id); };
  } catch {}
}
if (G.crypto && typeof G.crypto.randomUUID !== 'function' && typeof G.crypto.getRandomValues === 'function') {
  def(G.crypto, 'randomUUID', function randomUUID() { const b = G.crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; });
}
// 화면에서만: 둥근 네모(사파리 16 아래), <dialog> 창(사파리 15.4 아래)
if (typeof document !== 'undefined') {
  const rr = function roundRect(x, y, w, h, r) {
    let rad = Array.isArray(r) ? (r[0] ?? 0) : (r ?? 0); if (typeof rad === 'object') rad = rad.x || 0;
    rad = Math.max(0, Math.min(Math.abs(w) / 2, Math.abs(h) / 2, rad));
    this.moveTo(x + rad, y); this.arcTo(x + w, y, x + w, y + h, rad); this.arcTo(x + w, y + h, x, y + h, rad); this.arcTo(x, y + h, x, y, rad); this.arcTo(x, y, x + w, y, rad); this.closePath();
  };
  if (typeof CanvasRenderingContext2D !== 'undefined') def(CanvasRenderingContext2D.prototype, 'roundRect', rr);
  if (typeof Path2D !== 'undefined') def(Path2D.prototype, 'roundRect', rr);
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') def(OffscreenCanvasRenderingContext2D.prototype, 'roundRect', rr);
  const D = typeof HTMLDialogElement !== 'undefined' ? HTMLDialogElement.prototype : HTMLElement.prototype;
  if (typeof D.showModal !== 'function') {
    const css = () => { if (document.getElementById('dlg-poly-css')) return; const st = document.createElement('style'); st.id = 'dlg-poly-css'; st.textContent = 'dialog:not([open]){display:none}dialog[open]{display:block;position:fixed;inset:0;margin:auto;z-index:2147483000;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto}.dlg-poly-bd{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:2147482999}'; (document.head || document.documentElement).appendChild(st); };
    def(D, 'show', function show() { css(); this.setAttribute('open', ''); });
    def(D, 'showModal', function showModal() { css(); if (!this.__bd) { const bd = document.createElement('div'); bd.className = 'dlg-poly-bd'; this.__bd = bd; } this.parentNode && this.parentNode.insertBefore(this.__bd, this); this.setAttribute('open', ''); });
    def(D, 'close', function close(v) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); if (this.__bd) this.__bd.remove(); if (v !== undefined) this.returnValue = v; this.dispatchEvent(new Event('close')); });
    if (!('open' in D)) { try { Object.defineProperty(D, 'open', { get() { return this.hasAttribute('open'); }, set(v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open'); }, configurable: true }); } catch {} }
  }
}

}
