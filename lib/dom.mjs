// 화면 요소 만들기 도우미 (여러 화면 파일이 똑같은 것을 저마다 갖고 있던 것을 한곳으로)

/** el('div', 'cls', '글') → <div class="cls">글</div> (cls·글은 없어도 됨) */
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** 설정 저장소(localStorage)에 JSON 으로 넣고 꺼내기 — 못 쓰는 환경이면 조용히 기본값 */
export const ls = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

/** 초 → '분:초' (1시간 넘으면 '시:분:초'). ceil: 남은 시간(카운트다운)은 올림 */
export function mmss(sec, ceil = false) {
  const t = Math.max(0, ceil ? Math.ceil(sec) : Math.floor(sec));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 성능 계수기 (진단용 창 window.__perf 가 있을 때만 셈) */
export const perfCount = (k) => { const p = window.__perf; if (p) p.count(k); };
