// 뒤에서 읽는 pdf.js 문서 (core.mjs 에서 다시 내보냄) — 순수 모듈이라 node 단위 시험 가능
/**
 * 뒤에서 읽는 pdf.js 문서 — 쪽수·쪽 크기는 기기 엔진(아이패드 CoreGraphics·맥 PDFKit)이 바로 주고,
 * pdf.js 는 정말 필요할 때(찾기·문제 찾기·쪽 편집·인쇄·글자 쪽 크게 보기) 처음으로 읽음.
 * 화면 코드가 쓰는 pdf.js 문서의 모양(numPages·getPage·getMetadata·loadingTask.destroy)을 그대로 흉내 냄.
 * 1,000쪽 스캔 책도 열 때 쪽마다 pdf.js 를 기다리지 않음 (조각 읽기 수천 번 → 0번).
 */
export class LazyDoc {
  /** info: { sizes:[{w,h}], encrypted, keywords } — 기기 엔진이 읽은 것. load(): pdf.js 문서 Promise */
  constructor(info, load) {
    this.numPages = info.sizes.length;
    this.info = info;
    this._load = load;
    this._p = null;
    this._real = null;
    this._dead = false;
    this.lazyDoc = true;
    const self = this;
    this.loadingTask = { destroy: () => self.destroy(), get promise() { return self.ready(); } };
  }
  /** pdf.js 문서 (처음 부르면 그때 읽기 시작) */
  ready() {
    if (this._dead) return Promise.reject(new Error('닫힌 문서'));
    if (!this._p) {
      const p = (this._p = this._load().then((d) => {
        if (this._dead) { d.loadingTask.destroy().catch(() => {}); throw new Error('닫힌 문서'); }
        this._real = d;
        // 기기 엔진과 쪽수가 다르면 경고만 하지 않고 앱에 알림(앱이 pdf.js 기준으로 다시 올림) — 엉뚱한 쪽 그림·판서 어긋남 방지
        if (d.numPages !== this.numPages) {
          console.warn('pdf.js 쪽수', d.numPages, '≠ 기기 엔진', this.numPages);
          if (this.onMismatch) { try { this.onMismatch(d); } catch (e) { console.error(e); } }
        }
        return d;
      }));
      // 읽기에 실패하면 기억하지 않음 → 다음 getPage 가 다시 시도 (잠깐의 읽기 오류로 문서가 영영 못 쓰이게 되지 않게)
      p.catch(() => { if (this._p === p) this._p = null; });
    }
    return this._p;
  }
  /** 이미 읽어 둔 pdf.js 문서 (없으면 null) */
  get loaded() { return this._real; }
  getPage(n) { return this.ready().then((d) => d.getPage(n)); }
  getMetadata() {
    // 기기 엔진이 준 것으로 답할 수 있으면 pdf.js 를 깨우지 않음 (암호 여부·종이 규격 Keywords)
    if (!this._p && this.info) return Promise.resolve({ info: { Keywords: this.info.keywords || '', ...(this.info.encrypted ? { EncryptFilterName: 'Standard' } : {}) }, metadata: null });
    return this.ready().then((d) => d.getMetadata());
  }
  getData() { return this.ready().then((d) => d.getData()); }
  destroy() {
    this._dead = true;
    const p = this._p;
    this._p = null;
    return p ? p.then((d) => d.loadingTask.destroy()).catch(() => {}) : Promise.resolve();
  }
}

