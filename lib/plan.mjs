// 플랜(무료·공부용·수업용·둘 다)과 기능별 잠금 규칙 — 순수 함수 (맥·윈도우·아이패드·시험 공용)
// 결정(11/13): 필기·테이프로 직접 가리기·스캔본 글자 인식 검색은 무료. 이름표 자동 가리기·테이프 복습·필기 녹음은 공부용(무료는 맛보기),
//              수업 모드·문제 찾기·학습지·모음함·인쇄 묶음은 수업용. '둘 다'는 전부.
// 맛보기 한도의 숫자는 아직 미정 — 여기 TRIAL 만 고치면 됨

export const PLANS = [
  ['free', '무료'],
  ['study', '공부용'],
  ['class', '수업용'],
  ['both', '공부용 + 수업용'],
];
export const PLAN_NAME = Object.fromEntries(PLANS);

// 판매 (11/16 결정): 영구 구매 3개 + 처음 7일은 유료 기능 전부 무료 체험. 그 뒤엔 기능별 맛보기만
export const TRIAL_DAYS = 7;
// (12/10 셀링 모델) 기기 안에서 도는 기능은 한 번 사면 끝, 서버가 드는 것(실시간 수업)만 구독.
//  테마는 컬렉션마다 따로 + '테마 전체'(지금 것 + 앞으로 나올 테마). 잉쿠 테마는 무료(테마 맛보기)
export const PRODUCTS = {
  study: 'com.ieunsang.inkover.study', class: 'com.ieunsang.inkover.class', both: 'com.ieunsang.inkover.both',
  themes: 'com.ieunsang.inkover.themes', // 테마 전체 (12/08 의 '계절 테마 팩' 상품 id 를 그대로 — 산 사람은 전부)
  th_seasons: 'com.ieunsang.inkover.theme.seasons', th_moments: 'com.ieunsang.inkover.theme.moments',
  th_signature: 'com.ieunsang.inkover.theme.signature', th_story: 'com.ieunsang.inkover.theme.story',
  th_place: 'com.ieunsang.inkover.theme.place', th_taste: 'com.ieunsang.inkover.theme.taste', // (12/11) 풍경 · 취향 컬렉션
  live_m: 'com.ieunsang.inkover.live.monthly', live_y: 'com.ieunsang.inkover.live.yearly', // 자동 갱신 구독 (한 구독 묶음)
};
// 테마 컬렉션: [상품 키, 이름, 테마들]
export const COLLECTIONS = [
  ['th_seasons', '사계절 컬렉션', ['spring', 'summer', 'autumn', 'winter']],
  ['th_moments', '하루의 장면 컬렉션', ['rain', 'dawn', 'fire']],
  ['th_signature', '시그니처 컬렉션', ['deco', 'marble', 'midnight']],
  ['th_story', '이야기 컬렉션', ['library', 'cafe', 'space']],
  ['th_place', '풍경 컬렉션', ['jeju', 'deepsea', 'hanok', 'camp']],
  ['th_taste', '취향 컬렉션', ['vinyl', 'pixel', 'neon', 'nordic']],
];
export const FREE_ART_SKINS = ['inku']; // 삽화 배너가 있지만 무료 — 배너 놀이를 맛보는 테마
// 따로 파는 것 (플랜과 별개 — '둘 다'를 사도 안 들어 있음)
export const ADDONS = [['themes', '테마 전체'], ...COLLECTIONS.map(([k, n]) => [k, n]), ['live', '실시간 수업']];
export const ADDON_NAME = Object.fromEntries(ADDONS);
export const SEASON_SKINS = COLLECTIONS.flatMap((c) => c[2]); // 돈 내는 테마 전부 (이름은 예전 그대로 둠)
export const skinCollection = (skin) => { const c = COLLECTIONS.find((x) => x[2].includes(skin)); return c ? c[0] : null; };
/** 플랜 이름 또는 따로 파는 것의 이름 */
export const sellName = (k) => PLAN_NAME[k] || ADDON_NAME[k] || k;
// 스토어 가격을 못 받았을 때 보이는 값. 플랜 3개는 '출시 기념가'(지금 판매가) — 정가는 LIST_PRICE (12/10 결정)
export const PRICE_HINT = { study: '6,600원', class: '11,000원', both: '14,000원', themes: '7,700원', th_seasons: '3,300원', th_moments: '3,300원', th_signature: '4,400원', th_story: '3,300원', th_place: '3,300원', th_taste: '3,300원', live_m: '월 4,900원', live_y: '연 39,000원' };
export const LIST_PRICE = { study: '9,900원', class: '19,900원', both: '24,900원' };
export const LAUNCH_SALE = true; // 출시 기념가 기간 — 끝나면 App Store Connect 에서 가격을 정가로 바꾸고 이걸 false
// 실시간 수업: 수업용(또는 둘 다)을 사면 산 날부터 3개월 무료, 그 뒤 구독. 학생은 들어오기만 하면 늘 무료
export const LIVE_FREE_DAYS = 90;
/** 산 상품 id 들 → 플랜 */
export function planFromOwned(ids = []) {
  const has = (k) => ids.includes(PRODUCTS[k]);
  if (has('both') || (has('study') && has('class'))) return 'both';
  if (has('study')) return 'study';
  if (has('class')) return 'class';
  return 'free';
}
/** 7일 체험이 남았나 → 남은 날 (0 이면 끝, null 이면 체험 기록 없음) */
export function trialDaysLeft(st, now = Date.now()) {
  if (!st || !st.trialStart) return null;
  const left = st.trialStart + TRIAL_DAYS * 864e5 - now;
  return left > 0 ? Math.ceil(left / 864e5) : 0;
}

/** 기능 → 들어 있는 플랜, 이름, 한 줄 설명, 무료 맛보기 */
export const FEATURES = {
  labeltape: { plan: 'study', name: '이름표 자동 가리기', desc: '그림을 상자로 감싸면 안의 이름표마다 테이프를 자동으로 붙여요.', trial: { kind: 'perDoc', n: 10, unit: '장', what: '문서마다 이름표 10장까지' }, value: (n) => `이 문서에서 이름표 ${n}장을 자동으로 가렸어요. 손으로 하나씩 붙였다면 ${Math.max(1, Math.round(n * 15 / 60))}분쯤 걸렸을 거예요.` },
  study: { plan: 'study', name: '테이프 복습', desc: '가린 테이프를 카드처럼, 잊을 때쯤 다시 보여 줘요.', trial: { kind: 'perDay', n: 10, unit: '장', what: '하루 10장까지' }, value: (n) => `오늘 테이프 ${n}장을 복습했어요. 잊을 때쯤 다시 꺼내 주는 복습은 플랜이면 매일 제한 없이 이어져요.` },
  transcribe: { plan: 'study', name: '녹음 받아쓰기', desc: '녹음을 기기 안에서 글로 받아써요. 글을 누르면 그 순간부터 들어요.', trial: { kind: 'perDay', n: 1, unit: '번', what: '하루 1번까지' }, value: (n) => `오늘 녹음 ${n}번을 기기 안에서 글로 받아썼어요. 강의를 손으로 옮겨 적으면 녹음 길이의 몇 배가 걸려요.` },
  seasonTheme: { plan: 'themes', name: '테마 컬렉션', desc: '삽화 배너·한 줄 문장·배너 놀이·테마 아이콘이 든 테마예요.' },
  th_seasons: { plan: 'th_seasons', name: '사계절 컬렉션', desc: '봄 벚꽃 오후 · 여름 한낮의 바다 · 가을 은행나무 길 · 겨울 첫눈 내린 밤 — 삽화 배너·한 줄 문장·배너 놀이·테마 아이콘.' },
  th_moments: { plan: 'th_moments', name: '하루의 장면 컬렉션', desc: '비 오는 거리 · 시험 기간 새벽 책상 · 여름밤 불꽃놀이 — 삽화 배너·한 줄 문장·배너 놀이·테마 아이콘.' },
  th_signature: { plan: 'th_signature', name: '시그니처 컬렉션', desc: '아르데코 금빛 밤 · 대리석과 황동 서재 · 자정의 천문대 — 차분하고 고급스러운 테마.' },
  th_story: { plan: 'th_story', name: '이야기 컬렉션', desc: '밤의 도서관 · 카페 창가 오후 · 우주 여행 — 삽화 배너·한 줄 문장·배너 놀이·테마 아이콘.' },
  th_place: { plan: 'th_place', name: '풍경 컬렉션', desc: '제주 바다와 귤밭 · 심해 수족관 · 한옥 처마 밑 빗소리 · 숲속 캠핑 모닥불 — 삽화 배너·한 줄 문장·배너 놀이·테마 아이콘.' },
  th_taste: { plan: 'th_taste', name: '취향 컬렉션', desc: '합주실과 LP · 레트로 픽셀 게임 · 네온 도시 야경 · 북유럽 린넨 방 — 삽화 배너·한 줄 문장·배너 놀이·테마 아이콘.' },
  live: { plan: 'live', name: '실시간 수업', desc: '1대1 화상과 같은 문서 필기로 수업해요(선생님 방 열기). 학생은 무료로 들어와요.' },
  noterec: { plan: 'study', name: '필기 녹음', desc: '쓰는 동안 녹음하고, 필기를 누르면 그 순간부터 다시 들어요.', trial: { kind: 'perUse', n: 300, unit: '초', what: '한 번에 5분까지' }, value: () => '5분 동안 필기와 녹음을 함께 남겼어요. 수업 하나를 통째로 녹음하려면 플랜이 필요해요.' },
  classmode: { plan: 'class', name: '수업 모드', desc: '판서 화면·레이저·타이머·답 가리기로 수업해요.' },
  detect: { plan: 'class', name: '문제 찾기', desc: '쪽에서 문제 영역을 자동으로 찾고, 번호로 바로 가요. 확실하지 않은 곳은 먼저 짚어 주고, 눌러서 바로 고쳐요.' },
  worksheet: { plan: 'class', name: '학습지 만들기', desc: '고른 문제로 학습지를 만들어요.' },
  collect: { plan: 'class', name: '모음함', desc: '여러 파일을 모아 한꺼번에 인쇄해요.' },
  printset: { plan: 'class', name: '인쇄 묶음', desc: '자주 쓰는 인쇄 설정을 묶어 한 번에 인쇄해요.' },
};

const own = (owned, k) => Array.isArray(owned) && owned.includes(PRODUCTS[k]);
/** 이 테마를 쓸 수 있는 것을 샀나 (그 컬렉션 또는 테마 전체). 무료 테마는 늘 됨 */
export function ownsSkin(owned, skin) { const c = skinCollection(skin); return !c || own(owned, c) || own(owned, 'themes'); }
/** 실시간 수업 구독 중인가 */
export const hasLiveSub = (owned) => own(owned, 'live_m') || own(owned, 'live_y');
/** 수업용(둘 다) 산 날부터 3개월 무료가 남았나 → 남은 날 (since = { 상품 id: 산 시각 ms }) */
export function liveFreeDaysLeft(st, now = Date.now()) {
  const since = (st && st.since) || {};
  const t = Math.min(...['class', 'both'].map((k) => since[PRODUCTS[k]]).filter((x) => Number.isFinite(x)), Infinity);
  if (!Number.isFinite(t)) return 0;
  const left = t + LIVE_FREE_DAYS * 864e5 - now;
  return left > 0 ? Math.ceil(left / 864e5) : 0;
}

/** 그 플랜에 이 기능이 들어 있나 */
export function hasFeature(plan, feature, owned = []) {
  const f = FEATURES[feature];
  if (!f) return true; // 모르는 기능은 무료
  if (f.plan === 'live') return hasLiveSub(owned);
  if (f.plan.startsWith('th_')) return own(owned, f.plan) || own(owned, 'themes');
  if (ADDON_NAME[f.plan]) return own(owned, f.plan); // 따로 파는 것은 그 상품을 샀을 때만
  if (plan === 'both') return true;
  return plan === f.plan;
}

/**
 * 지금 이 기능을 쓸 수 있나.
 * st = { plan, enforce } — enforce 가 꺼져 있으면(결제가 준비되기 전) 늘 됨
 * used = 맛보기로 이미 쓴 양 (perDoc: 이 문서에서 가린 장 수, perDay: 오늘 본 장 수, perUse: 이번 녹음 초)
 * → { ok, full } (full: 플랜에 있음) | { ok: true, trial: true, left } | { ok: false, trial?: true(맛보기를 다 씀), need }
 */
export function canUse(st, feature, used = 0, now = Date.now()) {
  const f = FEATURES[feature];
  if (!f || !st || !st.enforce || hasFeature(st.plan, feature, st.owned)) return { ok: true, full: true };
  if (trialDaysLeft(st, now) > 0) return { ok: true, full: true, freeTrial: true }; // 처음 7일 무료 체험
  if (feature === 'live') { const d = liveFreeDaysLeft(st, now); if (d > 0) return { ok: true, full: true, liveFree: d }; } // 수업용 산 뒤 3개월
  if (!f.trial) return { ok: false, need: f.plan };
  const left = Math.max(0, f.trial.n - (used || 0));
  return left > 0 ? { ok: true, trial: true, left } : { ok: false, trial: true, need: f.plan };
}

/** 저장해 둔 플랜 상태 읽기 (깨졌거나 없으면 잠금 꺼짐·무료) */
export function normState(v) {
  const plan = v && PLAN_NAME[v.plan] ? v.plan : 'free';
  const out = { plan, enforce: !!(v && v.enforce) };
  if (v && Number.isFinite(v.trialStart) && v.trialStart > 0) out.trialStart = v.trialStart;
  if (v && Array.isArray(v.owned)) out.owned = v.owned.filter((x) => typeof x === 'string');
  if (v && v.since && typeof v.since === 'object') { out.since = {}; for (const [k, t] of Object.entries(v.since)) if (typeof k === 'string' && Number.isFinite(t)) out.since[k] = t; }
  return out;
}

/** 맛보기 사용량 칸 이름 (perDoc 은 문서별, perDay 는 날짜별) */
export function usageKey(feature, { doc = '', day = '' } = {}) {
  const f = FEATURES[feature];
  if (!f || !f.trial) return null;
  if (f.trial.kind === 'perDoc') return `planUse:${feature}:${doc}`;
  if (f.trial.kind === 'perDay') return `planUse:${feature}:${day}`;
  return null; // perUse 는 그때그때 (저장 안 함)
}
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** 이 테마를 지금 쓸 수 있나 → canUse 와 같은 모양 (need = 컬렉션 상품 키) */
export function canSkin(st, skin, now = Date.now()) {
  const c = skinCollection(skin);
  if (!c || !st || !st.enforce || ownsSkin(st.owned, skin)) return { ok: true, full: true };
  if (trialDaysLeft(st, now) > 0) return { ok: true, full: true, freeTrial: true };
  return { ok: false, need: c };
}
