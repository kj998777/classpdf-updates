// 테이프 복습 일정 (안키처럼, SM-2 를 줄인 것). 순수 함수 — 테스트·아이패드·맥 공용
// 카드 상태는 테이프 획에 붙여 저장: s.srs = { due(ms), ivl(일), ease, reps, lapses, last(ms) }
// 단추: 1 다시 · 2 어려움 · 3 알맞음 · 4 쉬움
export const DAY = 864e5;
const MIN = 6e4;
export const RATINGS = [[1, '다시'], [2, '어려움'], [3, '알맞음'], [4, '쉬움']];

export const isNew = (c) => !c || (!c.reps && !c.last && !c.lapses); // '다시'로 다시 배우는 카드는 새 카드 아님
/** 지금 복습할 때가 됐나 (새 카드도 '할 것') */
export const isDue = (c, now = Date.now()) => isNew(c) || (c.due || 0) <= now;

/** 간격 설정 (복습 화면 ⚙ 에서 바꿈). again: 다시(분) · first/second: 처음·두 번째 간격(일, 단추 2·3·4) · hardMul: 어려움 배율 · easyBonus: 쉬움 덤
 *  units: 칸마다 보여 줄 단위 ('m' 분 · 'h' 시간 · 'd' 일) — 값은 그대로 again=분, 나머지=일로 저장 (11/18) */
// newLimit: 하루 새 카드 수, 0 = 제한 없음 (12/02 부터 기본 — 예전 기본은 30)
export const SRS_DEF = { again: 10, first: { 2: 1, 3: 1, 4: 4 }, second: { 2: 2, 3: 3, 4: 6 }, hardMul: 1.2, easyBonus: 1.3, newLimit: 0, timeLimit: 0, units: {}, shuffle: true }; // shuffle: 순서 섞기 (11/19 기본 켜짐)
/** 간격 칸 이름과 기본 단위 */
export const GAP_KEYS = { again: 'm', 'first.2': 'd', 'first.3': 'd', 'first.4': 'd', 'second.2': 'd', 'second.3': 'd', 'second.4': 'd' };
/** 단위 1 이 몇 분인가 */
export const UNIT_MIN = { m: 1, h: 60, d: 1440 };
const MIN_DAY = 1 / 1440; // 1분 (일 단위)
export function srsCfg(c) {
  const d = SRS_DEF, x = c || {};
  const num = (v, def, lo, hi) => { const n = +v; return Number.isFinite(n) && n >= lo && n <= hi ? n : def; };
  return {
    again: num(x.again, d.again, 1, 365 * 1440), // 1분 ~ 365일 (분)
    first: { 2: num(x.first && x.first[2], d.first[2], MIN_DAY, 365), 3: num(x.first && x.first[3], d.first[3], MIN_DAY, 365), 4: num(x.first && x.first[4], d.first[4], MIN_DAY, 365) },
    second: { 2: num(x.second && x.second[2], d.second[2], MIN_DAY, 365), 3: num(x.second && x.second[3], d.second[3], MIN_DAY, 365), 4: num(x.second && x.second[4], d.second[4], MIN_DAY, 365) },
    units: Object.fromEntries(Object.keys(GAP_KEYS).map((k) => [k, x.units && UNIT_MIN[x.units[k]] ? x.units[k] : GAP_KEYS[k]])),
    hardMul: num(x.hardMul, d.hardMul, 1, 3), easyBonus: num(x.easyBonus, d.easyBonus, 1, 3),
    newLimit: num(x.newLimit, d.newLimit, 0, 999), timeLimit: num(x.timeLimit, d.timeLimit, 0, 3600),
    shuffle: typeof x.shuffle === 'boolean' ? x.shuffle : d.shuffle,
  };
}

/** 평가 → 다음 상태. 다시: n분 뒤(같은 날 다시 나옴), 나머지: 일 단위 간격 */
export function schedule(card, r, now = Date.now(), cfg0) {
  const cfg = srsCfg(cfg0);
  const c = { ease: 2.5, ivl: 0, reps: 0, lapses: 0, ...(card || {}) };
  let ivl;
  if (r === 1) {
    c.lapses += c.reps ? 1 : 0;
    c.ease = Math.max(1.3, c.ease - 0.2);
    c.ivl = 0;
    c.reps = 0; // 다시 배우는 중
    c.due = now + cfg.again * MIN;
    c.last = now;
    return c;
  }
  if (c.reps === 0) ivl = cfg.first[r];
  else if (c.reps === 1) ivl = cfg.second[r];
  else ivl = r === 2 ? c.ivl * cfg.hardMul : r === 3 ? c.ivl * c.ease : c.ivl * c.ease * cfg.easyBonus;
  if (r === 2) c.ease = Math.max(1.3, c.ease - 0.15);
  if (r === 4) c.ease = Math.min(3.5, c.ease + 0.15);
  // 하루 넘는 간격은 0.1일 단위, 그보다 짧으면(시간·분으로 정한 간격) 분 단위로 — 가장 짧게 1분 (11/18: 예전엔 0.1일로 반올림해 시·분 간격이 안 됐음)
  c.ivl = ivl >= 1 ? Math.round(ivl * 10) / 10 : Math.max(MIN_DAY, Math.round(ivl * 1440) / 1440);
  c.reps += 1;
  c.due = now + c.ivl * DAY;
  // 하루 이상 간격은 그날 새벽 4시로 맞춤 (안키의 하루 경계처럼 — 밤 11시에 본 카드가 다음 날 밤 11시까지 안 나오던 것)
  if (c.ivl >= 1) { const d = new Date(c.due); d.setHours(4, 0, 0, 0); c.due = d.getTime(); }
  c.last = now;
  return c;
}

/** 단추 아래 보여 줄 간격 글자 */
export function preview(card, r, now = Date.now(), cfg) {
  const n = schedule(card, r, now, cfg);
  return fmtGap(n.ivl >= 1 ? n.ivl * DAY : n.due - now); // 일 단위는 간격 그대로 (4시 맞춤으로 '0일'·'2일'이 되지 않게)
}
export function fmtGap(ms) {
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))}분`;
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))}시간`;
  const d = ms / DAY;
  if (d < 30) return `${Math.round(d)}일`;
  if (d < 365) return `${Math.round(d / 30)}달`;
  return `${(d / 365).toFixed(1)}년`;
}

/** 오늘 할 카드: 때가 된 것(오래된 순) + 새 카드(문서 순서, 하루 newLimit 개) */
export function queue(cards, { now = Date.now(), newLimit = 30, all = false, shuffle = false, rand = Math.random } = {}) {
  if (all) return shuffle ? mix(cards.slice(), rand) : cards.slice();
  const due = cards.filter((x) => !isNew(x.srs) && (x.srs.due || 0) <= now).sort((a, b) => a.srs.due - b.srs.due);
  // 새 카드 한도는 쪽 순서로 자른 뒤 섞음 (오늘 볼 새 카드 묶음은 그대로, 나오는 순서만 섞기)
  const fresh = cards.filter((x) => isNew(x.srs) && !(x.srs && x.srs.due > now)).slice(0, newLimit);
  return shuffle ? mix([...due, ...fresh], rand) : [...due, ...fresh];
}
/** 순서 섞기 (피셔-예이츠) */
export function mix(a, rand = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** 출제 범위 (11/19): pages = 고른 쪽 번호(0부터) 배열, 비었거나 없으면 전체 */
export function inRange(cards, pages) {
  if (!Array.isArray(pages) || !pages.length) return cards;
  const set = new Set(pages);
  return cards.filter((c) => set.has(c.page));
}
