// 처음 시작 (입문 프리셋): 처음 켜면 "어떻게 쓸지" 하나만 고르면 도구 막대·펜·손가락 동작·보기 방식이 맞춰짐
// + 쉬운 보기(ui-easy: 단추 이름 보이기·펜 설정은 자주 쓰는 것만) + 도움말 풍선(처음 한 번씩)
// 저장: localStorage 'starter' = { k: 고른 프리셋, at }, 'uiEasy' = '1', 'tips' = '0'(끔), 'tipsSeen' = [id…]
// 11/18: 처음 화면은 이제 저절로 뜨지 않음 (설정에서도 뺌) — 함수는 시험·예전 코드용으로 남김
import { INK, saveInk, on, toast } from './core.mjs';
import { applyConfig, BAR_A, PILL_A, PRESETS, BASIC } from './lego.mjs';
import { P as PROF, setProfileField, setActiveProfile } from './profiles.mjs';
import { el } from './lib/dom.mjs';

const ls = { get: (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} } };
const touch = () => !!(window.__iosCore || (navigator.maxTouchPoints > 1 && /Mac|iPad/.test(navigator.userAgent)));
// 막대에 꺼내 둘 위 막대 단추(우리 앱만의 기능: 문제 찾기·테이프 복습 등) — 기본(A)은 서랍에 있어서 zones 도 옮김
const withBar = (ids) => { const z = JSON.parse(JSON.stringify(PRESETS.A.zones)); for (const k of Object.keys(z)) z[k] = z[k].filter((x) => !ids.includes(x)); const i = z.bar.indexOf('jump'); z.bar.splice(i >= 0 ? i + 1 : z.bar.length, 0, ...ids.filter((x) => !z.bar.includes(x))); return z; };
// 위 막대에서 after 바로 뒤에 ids 를 넣고 다른 칸(서랍 등)에서는 뺌 — 단계별 도구 막대 편집판(11/09)에서 정한 순서대로
const barAfter = (zones, after, ids) => { const z = JSON.parse(JSON.stringify(zones)); for (const k of Object.keys(z)) z[k] = z[k].filter((x) => !ids.includes(x)); const i = z.bar.indexOf(after); z.bar.splice(i >= 0 ? i + 1 : z.bar.length, 0, ...ids); return z; };
const base = (o) => ({ ...JSON.parse(JSON.stringify(PRESETS.A)), look: { alpha: 1, radius: 28, shadow: 'soft', border: true, blur: true, label: false }, bs: {}, groups: {}, extra: [], ...o });

/** 입문 프리셋. keep = 보이는 단추 (나머지는 ⋯ 안에) */
export const STARTERS = [
  {
    k: 'easy', icon: 'leaf', name: '처음이에요', sub: '꼭 필요한 것만, 크게',
    what: ['펜 · 지우개 · 올가미 · 되돌리기 + 이름표 가리기 · 테이프 복습', '단추 밑에 이름이 써 있어요', '나머지 도구(문제 찾기 등)는 ⋯ 안에 — 자주 쓰면 막대에 꺼내 드려요'],
    // 위 막대 오른쪽: 이름표 가리기 · 테이프 복습 · 쪽 필기 지우기 · 내보내기 · ⋯ · 설정 (문제 찾기는 ⋯ 안, 11/09 선생님이 정함)
    lego: base({ simple: true, scale: 1.2, zones: barAfter(PRESETS.A.zones, 'labeltape', ['study']), keep: ['side', 'open', 'newnote', 'title', 'tabs', 'spacer', 'study', ...BASIC, 'undo', 'redo', 'addpage', 'tool-pen', 'tool-eraser', 'tool-lasso', 'swatches', 'settings', 'more'], look: { alpha: 1, radius: 28, shadow: 'soft', border: true, blur: true, label: true } }),
    easy: true, tips: true, favN: 3, prof: { on: { class: false, personal: true }, active: 'personal', set: { dir: 'v', side: false, tool: 'pen' } },
    gestures: { tap2: 'none', dtap2: 'undo', tap3: 'redo' }, ink: { eraserBack: true },
  },
  {
    k: 'study', icon: 'memo', name: '필기 · 공부', sub: '굿노트처럼 노트 정리·암기',
    what: ['옆으로 한 장씩 넘겨요', '새 노트 · 쪽 추가 · 테이프 복습이 바로', '두 손가락 두 번 터치 = 되돌리기'],
    lego: base({ simple: true, zones: withBar(['detect', 'study', 'noterec']), keep: ['side', 'open', 'newnote', 'collect', 'title', 'tabs', 'spacer', 'jump', 'detect', 'study', 'noterec', ...BASIC, 'undo', 'redo', 'addpage', 'tool-pen', 'tool-eraser', 'tool-lasso', 'tool-select', 'swatches', 'settings', 'more'] }),
    easy: false, tips: true, favN: 5, prof: { on: { class: false, personal: true }, active: 'personal', set: { dir: 'h', side: false } },
    gestures: { tap2: 'none', dtap2: 'undo', tap3: 'redo' },
  },
  {
    k: 'teach', icon: 'board', name: '수업 · 발표', sub: '학원·학교 수업에서 필기',
    what: ['수업 모드 · 레이저 · 기화펜 · 가림막', '문제 찾기 · 인쇄가 막대에', '모드 1·모드 2를 둘 다 켜 둬요'],
    lego: base({ simple: true, scale: 1.1, zones: withBar(['detect']), keep: ['side', 'open', 'title', 'tabs', 'spacer', 'jump', 'detect', ...BASIC, 'undo', 'redo', 'tool-pen', 'tool-eraser', 'tool-lasso', 'tool-laser', 'tool-vanish', 'tool-cover', 'swatches', 'print', 'settings', 'present', 'classmode', 'more'] }),
    easy: false, tips: true, favN: 4, prof: { on: { class: true, personal: true }, active: 'class', set: {} },
    gestures: null,
  },
  {
    k: 'all', icon: 'apps', name: '전부 보기', sub: '익숙해요 — 모든 도구를 막대에',
    what: ['모든 단추가 보여요', '도움말 풍선 없음', '설정에서 직접 꾸며 쓰기'],
    // 테이프 복습은 막대(이름표 가리기 뒤, 11/09), A4/B4 바로 인쇄·수업 녹화는 서랍(⋯·꾹 누르기 메뉴)에
    lego: base({ simple: false, zones: barAfter({ bar: BAR_A, pill: PILL_A, tray: [...PRESETS.A.zones.tray] }, 'labeltape', ['study']) }),
    easy: false, tips: false, favN: null, prof: null, gestures: null,
  },
];

export const uiEasy = () => ls.get('uiEasy') === '1';
export function setEasy(v) { ls.set('uiEasy', v ? '1' : null); document.body.classList.toggle('ui-easy', !!v); }
// 도움말: 입문 프리셋(처음이에요·필기·수업)을 고른 사람만 기본으로 켬 — 이미 쓰던 사람·건너뛴 사람은 설정에서 켤 때만
export const tipsOn = () => { const t = ls.get('tips'); if (t === '1') return true; if (t === '0') return false; return ['easy', 'study', 'teach'].includes(starterKey()); };
export function setTips(v) { ls.set('tips', v ? '1' : '0'); if (!v) hideTip(); }
export const starterKey = () => { try { return JSON.parse(ls.get('starter') || 'null')?.k || null; } catch { return null; } };

/** 프리셋 적용 */
export function applyStarter(k, { finger } = {}) {
  const s = STARTERS.find((x) => x.k === k);
  if (!s) return false;
  applyConfig(s.lego);
  setEasy(s.easy);
  setTips(s.tips);
  if (s.tips) ls.set('tipsSeen', null); // 도움말을 처음부터 다시
  if (s.favN) INK.favN = s.favN;
  if (s.gestures) { INK.gestures = { ...(INK.gestures || {}), ...s.gestures }; }
  Object.assign(INK, { eraserBack: false }, s.ink || {});
  saveInk();
  if (s.prof) {
    setActiveProfile(s.prof.active);
    for (const [f, v] of Object.entries(s.prof.set || {})) setProfileField(s.prof.active, f, v);
  }
  if (finger != null) for (const p of ['class', 'personal']) setProfileField(p, 'fingerDraw', !!finger);
  // 전문가용 보기는 끔 (입문)
  if (k !== 'all') { try { const pr = JSON.parse(localStorage.getItem('pro') || '{}'); if (pr.on) { pr.on = false; localStorage.setItem('pro', JSON.stringify(pr)); window.__pro && window.__pro.set && window.__pro.set('on', false); } } catch {} }
  ls.set('starter', JSON.stringify({ k, at: Date.now() }));
  window.dispatchEvent(new Event('resize'));
  return true;
}

// ---------- 처음 화면 ----------
let dlg = null;
export function openStarter({ first = false } = {}) {
  if (dlg) return;
  let pick = starterKey() || 'easy';
  let finger = PROF[PROF.active] && PROF[PROF.active].fingerDraw;
  dlg = el('dialog', 'sw-dlg dlg w760');
  dlg.autofocus = true;
  const head = el('div', 'sw-h dlg-h');
  head.append(el('b', '', first ? '잉크오버에 오신 걸 환영해요' : '처음 설정 다시 고르기'), el('p', '', '어떻게 쓰실지 하나만 고르세요. 도구 막대·펜·손가락 동작을 거기에 맞춰 둘게요. 나중에 설정에서 언제든 바꿀 수 있어요.'));
  const grid = el('div', 'sw-grid');
  const cards = STARTERS.map((s) => {
    const c = el('button', 'sw-card'); c.type = 'button'; c.dataset.k = s.k;
    const ul = el('ul'); for (const w of s.what) ul.appendChild(el('li', '', w));
    const swi = el('i', 'sw-ic'); swi.innerHTML = `<svg aria-hidden="true"><use href="#i-${s.icon}"/></svg>`;
    c.append(swi, el('b', '', s.name), el('small', '', s.sub), ul);
    c.onclick = () => { pick = s.k; paint(); };
    c.ondblclick = () => { pick = s.k; go(); };
    grid.appendChild(c);
    return c;
  });
  const opts = el('div', 'sw-opts');
  let fingerRow = null;
  if (touch()) {
    fingerRow = el('div', 'sw-seg seg');
    for (const [v, l, ic] of [[false, '펜슬로만 쓰기 (손가락은 넘기기)', 'pen'], [true, '손가락으로도 쓰기', 'hand']]) {
      const b = el('button', ''); b.innerHTML = `<svg aria-hidden="true"><use href="#i-${ic}"/></svg>`; b.append(l); b.type = 'button'; b.dataset.v = String(v);
      b.onclick = () => { finger = v; paint(); };
      fingerRow.appendChild(b);
    }
    opts.appendChild(fingerRow);
  }
  const foot = el('div', 'sw-foot dlg-f');
  const later = el('button', 'sw-later btn', first ? '나중에 (지금 그대로)' : '닫기'); later.type = 'button';
  const ok = el('button', 'sw-go btn filled', '이걸로 시작'); ok.type = 'button';
  later.onclick = () => { if (first) ls.set('starter', JSON.stringify({ k: 'skip', at: Date.now() })); close(); };
  ok.onclick = () => go();
  foot.append(later, ok);
  const mid = el('div', 'dlg-b'); mid.append(grid, opts);
  dlg.append(head, mid, foot);
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => { if (dlg) { dlg.remove(); dlg = null; } });
  dlg.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); go(); } });
  dlg.showModal();
  paint();
  function paint() {
    for (const c of cards) c.classList.toggle('on', c.dataset.k === pick);
    if (fingerRow) for (const b of fingerRow.children) b.classList.toggle('on', b.dataset.v === String(!!finger));
    ok.textContent = `'${STARTERS.find((s) => s.k === pick).name}'(으)로 시작`;
  }
  function go() {
    applyStarter(pick, { finger: fingerRow ? !!finger : undefined });
    close();
    const s = STARTERS.find((x) => x.k === pick);
    toast(`'${s.name}' 으로 맞췄어요 — 숨은 도구는 ⋯, 바꾸려면 설정 › 처음 설정`, false, 4500);
    setTimeout(nextTip, 600);
  }
  function close() { if (dlg) { const d = dlg; dlg = null; d.close(); d.remove(); } }
}

// ---------- 도움말 풍선 (처음 한 번씩) ----------
const seen = () => { try { return new Set(JSON.parse(ls.get('tipsSeen') || '[]')); } catch { return new Set(); } };
const markSeen = (id) => { const s = seen(); s.add(id); ls.set('tipsSeen', JSON.stringify([...s])); };
const vis = (sel) => [...document.querySelectorAll(sel)].find((e) => e.offsetParent && !e.closest('.lego-off, .lego-tray, [hidden]'));
const G = () => INK.gestures || {};
/** id, 언제(조건), 가리킬 단추, 글 */
const TIPS = [
  { id: 'pen2', when: () => !!vis('.tool[data-tool="pen"], .tool[data-ink]'), at: () => vis('.tool[data-tool="pen"], .tool[data-ink]'), text: '이 연필 그림이 「펜 단추」예요. 펜을 쓰는 중에 이 단추를 한 번 더 누르면 색·굵기·펜 종류를 고르는 창이 열려요' },
  { id: 'fav', when: () => !!vis('#swatches'), at: () => vis('#swatches'), text: '자주 쓰는 색이에요. 지금 고른 색을 한 번 더 누르면 그 칸을 다른 색으로 바꿀 수 있어요' },
  { id: 'undo2', when: () => touch() && G().dtap2 === 'undo', at: () => vis('[data-act="undo"]'), text: '두 손가락으로 화면을 두 번 연달아 터치하면 되돌리기, 세 손가락으로 한 번 터치하면 다시 실행이에요' },
  { id: 'hold', when: () => !!vis('[data-act="undo"]'), at: () => vis('[data-act="undo"]'), text: '되돌리기 단추(↶)를 꾹 누르고 있으면 계속 되돌려요. 펜·지우개 단추를 꾹 누르면 그 도구의 설정 창이 바로 열려요' },
  { id: 'detect', when: () => !!vis('[data-act="detect"]'), at: () => vis('[data-act="detect"]'), text: '문제 찾기 단추예요. 누르면 이 쪽에서 문제를 찾아 번호를 붙여요. 번호를 누르면 그 문제로 바로 가고, 수업 모드에서 한 문제씩 크게 볼 수 있어요' },
  { id: 'study', when: () => !!vis('[data-act="study"]'), at: () => vis('[data-act="study"]'), text: '테이프 복습 단추예요. 테이프는 외울 곳을 가리는 색 띠예요. 펜 단추를 한 번 더 눌러 펜 종류에서 「테이프」를 고르고 외울 곳 위에 그어 보세요. 이 단추를 누르면 가린 곳을 카드처럼 하나씩 보며 외워요' },
  { id: 'more', when: () => document.body.classList.contains('lego-simple') && !!vis('[data-blk="more"]'), at: () => vis('[data-blk="more"]'), text: '레이저·가림막·인쇄 같은 다른 도구는 이 ⋯ 단추 안에 있어요' },
];
const TOOL_TIPS = {
  lasso: '올가미: 고르고 싶은 필기를 동그랗게 둘러 그리면 골라져요. 고른 필기는 옮기기·크기 바꾸기·색 바꾸기·복사를 할 수 있어요',
  eraser: '지우개를 고르지 않아도 돼요. 펜으로 글씨 위를 지그재그로 빠르게 문지르면 지워져요',
  tape: '테이프는 외울 곳을 가리는 색 띠예요. 가린 곳을 손가락으로 터치하면 떼어지고, 다시 터치하면 붙어요. 위쪽 「테이프 복습」에서 카드처럼 외워요',
  laser: '레이저: 그은 선이 잠깐 보였다가 사라져요. 수업할 때 화면을 가리키는 데 써요',
  vanish: '기화펜: 쓰고 몇 초 뒤에 저절로 사라지는 펜이에요',
};
let bub = null, bubId = null, tipAnchor = null;
/** 풍선을 단추 옆에 (도구 막대가 자리를 옮기면 따라감) */
function placeTip() {
  if (!bub || !tipAnchor) return;
  if (!tipAnchor.isConnected || !tipAnchor.offsetParent || document.querySelector('dialog[open]')) { hideTip(); return; }
  const r = tipAnchor.getBoundingClientRect(), bw = bub.offsetWidth, bh = bub.offsetHeight;
  const below = r.bottom + bh + 14 < innerHeight;
  bub.classList.toggle('up', !below);
  const x = Math.max(8, Math.min(innerWidth - bw - 8, r.left + r.width / 2 - bw / 2));
  bub.style.left = x + 'px';
  bub.style.top = (below ? r.bottom + 10 : r.top - bh - 10) + 'px';
  bub.style.setProperty('--ax', Math.max(14, Math.min(bw - 14, r.left + r.width / 2 - x)) + 'px');
}
setInterval(() => { if (bub) placeTip(); }, 400);
addEventListener('resize', () => placeTip());
export function hideTip() { if (bub) { bub.remove(); bub = null; bubId = null; tipAnchor = null; document.removeEventListener('pointerdown', outTip, true); window.dispatchEvent(new Event('lego-layout')); } }
function outTip(e) { if (bub && !bub.contains(e.target)) { markSeen(bubId); hideTip(); } }
function showTip(id, anchor, text) {
  hideTip();
  if (!anchor) return false;
  bubId = id;
  bub = el('div', 'tip-bubble');
  bub.setAttribute('role', 'status');
  const t = el('span', '', text);
  const ok = el('button', 'tip-ok btn xs', '알겠어요'); ok.type = 'button';
  const off = el('button', 'tip-off btn xs', '도움말 그만'); off.type = 'button';
  ok.onclick = () => { markSeen(id); hideTip(); setTimeout(nextTip, 400); };
  off.onclick = () => { setTips(false); toast('도움말을 껐어요 — 설정 › 도구 막대에서 다시 켜요'); };
  const row = el('div', 'tip-row'); row.append(off, ok);
  bub.append(t, row);
  document.body.appendChild(bub);
  tipAnchor = anchor; placeTip();
  setTimeout(() => document.addEventListener('pointerdown', outTip, true), 0);
  window.dispatchEvent(new Event('lego-layout')); // 아이패드: 풍선이 손가락을 받게
  return true;
}
/** 아직 안 본 도움말 하나 */
export function nextTip() {
  if (!tipsOn() || bub || dlg || document.querySelector('dialog[open]') || document.body.classList.contains('no-doc')) return;
  const s = seen();
  for (const t of TIPS) { if (s.has(t.id) || !t.when()) continue; if (showTip(t.id, t.at(), t.text)) return; }
}
// 도구를 처음 고르면 그 도구 도움말
let lastTool = null;
new MutationObserver(() => {
  const m = /\btool-(\w+)/.exec(document.body.className);
  const t = m && m[1];
  if (t === lastTool) return;
  lastTool = t;
  if (!t || !TOOL_TIPS[t] || !tipsOn() || seen().has('tool-' + t) || dlg) return;
  setTimeout(() => { if (lastTool === t && !bub) showTip('tool-' + t, vis(`.tool[data-tool="${t}"]`) || vis('.tool[data-ink]'), TOOL_TIPS[t]); }, 250);
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });
on('docloaded', () => setTimeout(nextTip, 1200));

// ---------- 시작 ----------
document.body.classList.toggle('ui-easy', uiEasy());
// 11/18: 처음 켤 때 '어떻게 쓸지' 고르는 창은 없앰 — 도구 막대 묶음 '기본'으로 시작해서 필요한 도구를 ⋯ 에서 끌어 오는 게 더 알기 쉬움
// (예전에 고른 프리셋·도움말 풍선 설정은 그대로 둠)

window.__starter = { open: openStarter, apply: applyStarter, list: STARTERS, easy: uiEasy, setEasy, tipsOn, setTips, nextTip, hideTip, key: starterKey };
