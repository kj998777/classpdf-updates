// 별점 부탁 (11/16): App Store 판매 앱에서만, 잘 쓰고 난 자연스러운 쉼(복습 10장 이상 끝냄 · 수업 모드 10분 이상 하고 나감)에 한 번
// - 처음 깐 뒤 3일·서로 다른 날 3일 이상 쓴 뒤부터, 한 번 띄우면 120일 쉼. Apple 도 1년에 3번까지만 실제로 띄움
// - 띄우는 건 Apple 기본 창(native.requestReview) — 별점은 사용자가 고르고, 앱은 결과를 모름
import { ls } from './lib/dom.mjs';
import { on } from './core.mjs';
import { storeAvailable } from './store.mjs';

const KEY = 'reviewAsk';
const DAY = 864e5;
const get = () => ls.get(KEY, {}) || {};
const put = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
// 이 기기 시간대의 날짜 (예전엔 UTC 라 한국에선 아침 9시에 날이 바뀌었음). 모양은 그대로 YYYY-MM-DD
const today = (t = Date.now()) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

/** 오늘 쓴 날 기록 (앱을 켤 때) */
export function markDay(now = Date.now()) {
  const r = get();
  r.first ||= now;
  r.days = [...new Set([...(r.days || []), today(now)])].slice(-30);
  put(r);
  return r;
}
/** 지금 부탁해도 되나 (순수 규칙 — 시험용으로 꺼냄) */
export function shouldAsk(r, ev, now = Date.now()) {
  if (!r || !r.first) return false;
  if (now - r.first < 3 * DAY) return false;
  if ((r.days || []).length < 3) return false;
  if (r.last && now - r.last < 120 * DAY) return false;
  if (!ev) return false;
  if (ev.what === 'study') return ev.n >= 10;
  if (ev.what === 'class') return ev.sec >= 600;
  return false;
}
export async function maybeAsk(ev, now = Date.now()) {
  const native = window.native || {};
  if (!native.requestReview || !storeAvailable()) return false;
  const r = get();
  if (!shouldAsk(r, ev, now)) return false;
  r.last = now; put(r);
  setTimeout(() => { try { native.requestReview(); } catch {} }, 1200); // 창이 닫히고 화면이 가라앉은 뒤
  return true;
}
markDay();
// 아이패드는 앱을 며칠 띄워 둔 채로 쓰므로 다시 앞으로 올 때도 기록
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') markDay(); });
on('happy', (ev) => { maybeAsk(ev).catch(() => {}); });
window.__review = { markDay, shouldAsk, maybeAsk, state: get };
