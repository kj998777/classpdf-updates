// 인앱 결제 (11/16): App Store 영구 구매 3개(공부용·수업용·둘 다) + 처음 7일 무료 체험
// 네이티브(아이패드 Swift StoreKit 2)가 storeInfo 로 '판매 중'이라고 알려 줄 때만 잠금을 켬 — 맥·윈도우·안드로이드·개발 빌드는 그대로 다 열림
// native.storeInfo() → { available, products:[{ id, price, title }] } · storeBuy({id}) → { ok, owned, cancelled, pending, error }
// native.storeRestore() → { owned } · native.storeOwned() → { owned } · 이벤트 'store-update' { owned }
import { toast } from './core.mjs';
import { planState, setPlanState } from './plan.mjs';
import { PRODUCTS, PRICE_HINT, planFromOwned } from './lib/plan.mjs';

const native = window.native || {};
const S = { available: false, products: {}, busy: false };

function applyOwned(owned, since) {
  if (!Array.isArray(owned)) return;
  const v = { owned, plan: planFromOwned(owned) };
  if (since && typeof since === 'object') v.since = since; // { 상품 id: 산 시각 ms } — 수업용 산 날부터 실시간 수업 3개월 무료
  setPlanState(v);
}

/** 앱을 켤 때: 판매 중이면 잠금 켬 + 체험 시작 기록 + 산 것 반영 */
export async function storeInit() {
  if (!native.storeInfo) return false;
  let r = null;
  const st = planState();
  // 체험 시작일: 기기 키체인(앱을 지워도 남음)과 이 화면 저장 중 이른 쪽 — 다시 깔아서 체험을 새로 받지 못하게
  try { r = await native.storeInfo(st.trialStart ? { trialStart: st.trialStart } : {}); } catch { r = null; }
  if (!r || !r.available) return false;
  S.available = true;
  for (const p of r.products || []) S.products[p.id] = p;
  const kept = Number.isFinite(r.trialStart) && r.trialStart > 0 ? r.trialStart : null;
  const start = Math.min(...[st.trialStart, kept].filter(Boolean), kept || st.trialStart ? Infinity : Date.now());
  setPlanState({ enforce: true, trialStart: start });
  try { const o = await native.storeOwned(); if (o) applyOwned(o.owned, o.since); } catch {}
  return true;
}
export const storeAvailable = () => S.available;
/** 화면에 보일 가격 (스토어 가격 → 없으면 정해 둔 값) */
export const priceOf = (plan) => (S.products[PRODUCTS[plan]] && S.products[PRODUCTS[plan]].price) || PRICE_HINT[plan];

/** 사기: plan = 'study' | 'class' | 'both' | 'themes' | 'th_*' | 'live_m' | 'live_y' (lib/plan.mjs PRODUCTS 의 키) */
export async function buy(plan) {
  if (!S.available || S.busy) return false;
  S.busy = true;
  try {
    const r = await native.storeBuy({ id: PRODUCTS[plan] });
    if (r && r.owned) applyOwned(r.owned, r.since);
    if (r && r.ok) { toast('고마워요! 이제 제한 없이 써요', false, 2500); return true; }
    if (r && r.pending) toast('결제 승인을 기다리는 중이에요 (가족 공유 승인 등) — 승인되면 바로 열려요', false, 4000);
    else if (r && r.error) toast('결제를 못 했어요: ' + r.error, true, 4000);
    return false;
  } catch (e) { toast('결제를 못 했어요: ' + String(e && e.message || e), true, 4000); return false; }
  finally { S.busy = false; }
}
/** 구매 복원 (다른 기기·다시 설치) */
export async function restore() {
  if (!S.available) return false;
  try {
    const r = await native.storeRestore();
    if (r && r.owned) { applyOwned(r.owned, r.since); toast(r.owned.length ? '산 플랜을 되살렸어요' : '되살릴 구매가 없어요', false, 2500); return true; }
    if (r && r.error) toast('복원하지 못했어요: ' + r.error, true, 4000);
  } catch (e) { toast('복원하지 못했어요: ' + String(e && e.message || e), true, 4000); }
  return false;
}
// 다른 기기에서 산 것·가족 공유 승인·환불이 들어오면
window.addEventListener('store-update', (e) => { if (S.available && e.detail) applyOwned(e.detail.owned, e.detail.since); });

window.__store = { init: storeInit, buy, restore, available: storeAvailable, priceOf, state: () => ({ ...S }) };
