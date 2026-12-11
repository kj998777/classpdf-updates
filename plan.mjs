// 플랜 잠금 (1단계: 앱 안 틀만 — 계정·결제는 아직 없음)
// 지금은 잠금이 꺼져 있어서(enforce false) 모든 기능이 그대로 됨. 설정 › 플랜의 '잠금 시험'으로만 켜서 확인.
// 나중(2단계)에 서버가 서명한 구매 확인서를 받으면 setPlanState 로 plan·enforce 를 넣음
// 저장: localStorage 'planState' = { plan, enforce }, 맛보기 사용량 'planUse:<기능>:<문서|날짜>' = 숫자
import { S, toast } from './core.mjs';
import { canUse, canSkin, normState, usageKey, dayKey, FEATURES, PLAN_NAME, ADDON_NAME, sellName, SEASON_SKINS, PRICE_HINT } from './lib/plan.mjs';

const KEY = 'planState';
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

export function planState() { try { return normState(JSON.parse(lsGet(KEY) || 'null')); } catch { return normState(null); } }
export function setPlanState(v) {
  lsSet(KEY, JSON.stringify(normState({ ...planState(), ...v })));
  markLocks();
  window.dispatchEvent(new Event('plan-change'));
}

const docKey = () => S.syncKey || S.path || '';
function usedOf(feature) {
  const k = usageKey(feature, { doc: docKey(), day: dayKey() });
  return k ? +(lsGet(k) || 0) : 0;
}
/** 맛보기로 n 만큼 썼다고 적음 (플랜에 있으면 적지 않음) */
export function useTrial(feature, n = 1) {
  const r = canUse(planState(), feature, usedOf(feature));
  if (!r.trial) return;
  const k = usageKey(feature, { doc: docKey(), day: dayKey() });
  if (k) lsSet(k, String(usedOf(feature) + n));
}
/** 지금 쓸 수 있나 (창은 안 띄움) */
export const check = (feature) => canUse(planState(), feature, usedOf(feature));
/** 맛보기로 남은 양 (플랜에 있거나 잠금이 꺼져 있으면 Infinity) */
export function trialLeft(feature) { const r = check(feature); if (!r.ok) return 0; return r.trial ? r.left : Infinity; } // 맛보기를 다 쓴 것({ok:false, trial})은 0 — left 가 없어서 undefined 가 되던 것

/**
 * 기능을 시작해도 되나. 안 되면 안내 창을 띄우고 false.
 * 맛보기 중이면 처음 한 번(기능별·하루) 남은 양을 알려 줌
 */
/** 이 테마를 골라도 되나 (컬렉션을 샀거나 테마 전체·체험 중). 안 되면 그 컬렉션 안내 창 */
export function gateSkin(skin) {
  const r = canSkin(planState(), skin);
  if (r.ok) return true;
  lockedDialog(r.need, { ok: false, need: r.need });
  return false;
}
export function gate(feature) {
  const r = check(feature);
  if (r.ok) {
    if (r.trial) trialNote(feature, r.left);
    return true;
  }
  lockedDialog(feature, r);
  return false;
}
function trialNote(feature, left) {
  const f = FEATURES[feature];
  const k = `planNote:${feature}:${dayKey()}`;
  if (lsGet(k)) return;
  lsSet(k, '1');
  toast(`${f.name}: 무료 맛보기 (${f.trial.what}) · ${PLAN_NAME[f.plan]} 플랜이면 제한 없이 써요`, false, 4000);
}

/** 은/는: 마지막 글자에 받침이 있으면 '은' (수업 모드는 · 모음함은) */
const josa = (w) => { const c = String(w).trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '은' : '는'; };
/** 잠긴 기능 안내 창 */
export function lockedDialog(feature, r = check(feature)) {
  const f = FEATURES[feature];
  if (!f || document.querySelector('.plan-bg')) return;
  const bg = document.createElement('div');
  bg.className = 'pw-bg plan-bg ios-modal'; // ios-modal: 아이패드 네이티브 문서 화면이 이 창 위 손가락을 웹에 넘김
  const addon = !!ADDON_NAME[f.plan];
  const plan = sellName(f.plan), both = PLAN_NAME.both;
  bg.innerHTML = `<div class="dlg plan-dlg" role="dialog" aria-modal="true" aria-labelledby="plan-t">
    <div class="dlg-h"><b id="plan-t"></b></div>
    <div class="dlg-b"><p class="plan-desc"></p><p class="plan-why"></p></div>
    <div class="dlg-f"><button class="btn lg" data-a="no">닫기</button><button class="btn lg filled pri" data-a="plans">플랜 보기</button></div></div>`;
  const theme = f.plan.startsWith('th_'), live = f.plan === 'live';
  // (12/11) 가격은 스토어가 알려 준 값(나라별 통화) — 못 받았으면 정해 둔 원화 값
  const price = (k) => { try { const St = window.__store; if (St && St.available()) return St.priceOf(k); } catch { /* 아래 */ } return PRICE_HINT[k]; };
  const en = !!(window.__i18n && window.__i18n.isEn);
  const liveP = (k, per) => { const v = price(k); if (/^[월연]/.test(v)) return v; return en ? `${v}/${per === '월' ? 'month' : 'year'}` : `${per} ${v}`; }; // (12/11) 영어판은 '$4.99/month'
  bg.querySelector('#plan-t').textContent = r.trial ? `${f.name} 맛보기를 다 썼어요` : theme ? `${f.name}의 테마예요` : live ? '실시간 수업은 구독으로 열어요' : addon ? `${f.name}${josa(f.name)} ${plan}에 들어 있어요` : `${f.name}${josa(f.name)} ${plan} 플랜 기능이에요`;
  // (12/10) 맛보기를 다 썼을 때: 먼저 '써 본 만큼 아낀 것'을 보여 주고, 그다음 플랜
  bg.querySelector('.plan-desc').textContent = r.trial && f.value ? f.value(f.trial.n) : f.desc;
  bg.querySelector('.plan-why').textContent = r.trial
    ? `무료로는 ${f.trial.what} 써 볼 수 있어요. ${plan} 또는 ${both} 플랜이면 제한 없이, 한 번 사면 계속 써요.`
    : theme ? `${plan}: ${price(f.plan)} · 한 번 사면 계속 써요. 지금 있는 테마와 앞으로 나올 테마를 모두 쓰려면 '테마 전체'(${price('themes')}). 잉쿠 테마와 기본 테마·폴더 꾸미기는 늘 무료예요.`
    : live ? `${liveP('live_m', '월')} · ${liveP('live_y', '연')}. ${PLAN_NAME.class}(또는 ${both}) 플랜을 사면 3개월 동안 무료예요. 학생은 방 번호로 늘 무료로 들어와요.`
    : addon ? `${plan}${josa(plan)} 플랜과 따로예요. 한 번 사면 계속 써요. 기본 테마와 폴더 꾸미기는 늘 무료예요.`
    : `${plan} 또는 ${both} 플랜에 들어 있어요. 한 번 사면 계속 써요. 지금까지 만든 것은 무료에서도 그대로 보여요.`;
  document.body.appendChild(bg);
  const done = () => { bg.remove(); document.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } };
  document.addEventListener('keydown', esc, true);
  bg.addEventListener('click', (e) => { if (e.target === bg) done(); });
  bg.querySelector('[data-a=no]').onclick = done;
  bg.querySelector('[data-a=plans]').onclick = () => { done(); if (window.__settings) window.__settings.open('plan'); };
  bg.querySelector('[data-a=plans]').focus();
}

// 잠긴 기능 단추에 자물쇠 표시 (숨기지 않음 — 무엇이 있는지는 보이게). 맛보기 중이면 작은 점
const ACT = { labeltape: 'labeltape', study: 'study', noterec: 'noterec', classmode: 'classmode', detect: 'detect', collect: 'collect' };
export function markLocks() {
  for (const [feature, act] of Object.entries(ACT)) {
    const r = check(feature);
    for (const b of document.querySelectorAll(`[data-act="${act}"], .lego-menu-it[data-blk="${act}"]`)) {
      b.classList.toggle('plan-locked', !r.ok);
      b.classList.toggle('plan-trial', !!(r.ok && r.trial));
      if (!r.ok || r.trial) b.dataset.planNote = r.ok ? '맛보기' : `${sellName(FEATURES[feature].plan)} 플랜`;
      else delete b.dataset.planNote;
    }
  }
}
// 단추는 나중에 생기기도 함(꾸미기·더 보기 메뉴) → 화면이 바뀔 때 다시
let markT = 0;
const markSoon = () => { clearTimeout(markT); markT = setTimeout(markLocks, 120); };
if (typeof MutationObserver !== 'undefined' && document.body) {
  const mo = new MutationObserver(markSoon);
  mo.observe(document.body, { childList: true }); // 더 보기 메뉴·창
  for (const id of ['toolbar', 'toolpill', 'lego-tray']) { const e = document.getElementById(id); if (e) mo.observe(e, { childList: true, subtree: true }); }
}
window.addEventListener('lego-layout', markSoon);
setTimeout(markLocks, 300);

window.__plan = { state: planState, set: setPlanState, gate, gateSkin, check, useTrial, trialLeft, dialog: lockedDialog, mark: markLocks };

// 테마 컬렉션 (12/08 → 12/10 컬렉션별): 체험이 끝났거나 환불됐는데 그 테마를 쓰고 있으면 기본 테마로 돌려놓음 (한 번 알림)
function dropLockedSkin() {
  try {
    const T = window.__theme; if (!T || !SEASON_SKINS.includes(T.skin())) return;
    const r = canSkin(planState(), T.skin());
    if (r.ok) return;
    T.setSkin('');
    toast(`테마 체험이 끝나 기본 테마로 돌아왔어요 — 설정 › 플랜에서 ${sellName(r.need)}을(를) 볼 수 있어요`, false, 5000);
  } catch {}
}
window.addEventListener('plan-change', dropLockedSkin);
