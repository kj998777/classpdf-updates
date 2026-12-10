// 영어판 (11/16): 화면 코드의 한국어 문구는 그대로 두고, 화면에 나온 글자를 사전(i18n/en.mjs)으로 바꿔 끼움
// - 언어: localStorage 'lang' = 'auto'(기본) | 'ko' | 'en'. auto 는 기기 언어가 한국어면 한국어, 아니면 영어
// - 바꾸는 곳: 글자 칸(text node)과 title·aria-label·placeholder·data-plan-note·data-drop-msg 속성. 새로 생기는 화면은 MutationObserver 로
// - 사전 찾기: 그대로 → {0} 자리가 있는 틀(숫자·이름이 들어간 문구) → ' · ' 등으로 나눈 조각마다. 못 찾으면 한국어 그대로 두고 window.__i18nMiss 에 모음
// - 사용자 글(파일 이름·문서 제목·메모·찾기 결과 등)은 건드리지 않음: SKIP 의 칸들과 data-noi18n 아래
import EN from './i18n/en.mjs';

const KEY = 'lang';
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export function langSetting() { const v = lsGet(KEY); return v === 'ko' || v === 'en' ? v : 'auto'; }
export function setLang(v) { try { localStorage.setItem(KEY, v); } catch {} }
const sysLang = () => {
  const ls = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'ko']).map((x) => String(x).toLowerCase());
  return ls[0].startsWith('ko') ? 'ko' : 'en';
};
export const LANG = (() => { const v = langSetting(); return v === 'auto' ? sysLang() : v; })();
export const isEn = LANG === 'en';
// 날짜·시각 표시 언어 (영어판은 기기 언어대로: en-US, en-GB …)
window.__loc = isEn ? ((navigator.languages && navigator.languages[0]) || navigator.language || 'en-US') : 'ko-KR';
if (isEn && /^ko/i.test(window.__loc)) window.__loc = 'en-US';

// '· 한 번 더 누르면 …' 처럼 앞에 · 가 붙은 말은 · 없는 것도 같이 (' · ' 로 나눈 조각에서 찾게)
for (const [k, v] of Object.entries(EN)) {
  const m = /^·\s*(.+)$/.exec(k);
  if (m && !Object.prototype.hasOwnProperty.call(EN, m[1])) EN[m[1]] = String(v).replace(/^·\s*/, '');
}
const H = /[가-힣]/;
const norm = (s) => s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
// 틀: '{0}쪽' → /^(.+?)쪽$/
const TPL = [];
for (const [k, v] of Object.entries(EN)) {
  if (!/\{\d\}/.test(k)) continue;
  const parts = k.split(/(\{\d\})/).filter((x) => x !== '');
  const order = [];
  const re = parts.map((p, i, a) => { const m = /^\{(\d)\}$/.exec(p); if (m) { order.push(+m[1]); return a[i + 1] && /^\{\d\}$/.test(a[i + 1]) ? '(.+)' : '(.*?)'; } return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('');
  // 따옴표 안 자리가 사용자 글(찾는 말·파일·폴더·노트·탭 이름 등)인 틀은 그 자리를 번역 안 함 ('함수' 를 찾을 때 'Function' 이 되지 않게). 도구·묶음 이름이 든 틀은 번역
  const raw = new Set(/찾|곳|Esc|파일|폴더|노트|탭|문서|종이|양식|세트|녹음|스티커|PDF|되살|따라오기|가져오|뒤에 붙/.test(k) ? [...k.matchAll(/['"「“‘](\{\d\})['"」”’]/g)].map((m) => m[1]) : []);
  TPL.push({ re: new RegExp('^' + re + '$'), order, v, raw, n: k.replace(/\{\d\}/g, '').length });
}
TPL.sort((a, b) => b.n - a.n); // 글자(자리 빼고)가 긴 = 구체적인 틀 먼저
const miss = new Set();
window.__i18nMiss = miss;

/** 한국어 → 영어 (영어판이 아니거나 못 찾으면 그대로) */
export function t(s) {
  if (!isEn || typeof s !== 'string' || !H.test(s)) return s;
  const lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0];
  const r = tr(norm(s), 0);
  return r == null ? s : lead + r + tail;
}
function tr(k, depth) {
  if (Object.prototype.hasOwnProperty.call(EN, k)) return EN[k];
  for (const T of TPL) {
    const m = T.re.exec(k);
    if (!m) continue;
    // 자리에 든 한국어도 바꿈 (앞뒤 빈칸은 그대로). 글자가 짧은 틀('{0}쪽')은 자리 글이 다 바뀔 때만 씀 — 긴 문장을 잘못 삼키지 않게
    let out = T.v, bad = false;
    T.order.forEach((idx, j) => {
      const val = m[j + 1] || '';
      let tv = val;
      if (H.test(val) && !T.raw.has('{' + idx + '}')) {
        const core = val.trim(), r = depth < 2 ? tr(core, depth + 1) : null;
        if (r != null) tv = val.replace(core, r); else if (T.n < 4) bad = true;
      }
      out = out.split('{' + idx + '}').join(tv);
    });
    if (bad) continue;
    return out;
  }
  if (depth < 2) {
    // 조각마다: '수업 모드 · 문제 찾기', '열기 — 보관함', 줄바꿈
    for (const sep of ['\n', ' · ', ' — ', ' – ', ' | ', ' / ', ', ', ' (', ') ', ': ']) {
      if (!k.includes(sep)) continue;
      const ps = k.split(sep);
      const ts = ps.map((p) => (H.test(p) ? tr(p.trim(), depth + 1) : p));
      if (ts.every((x) => x != null)) return ts.join(sep);
    }
  }
  if (depth === 0) miss.add(k);
  return null;
}

// ---------- 화면 바꿔 끼우기 ----------
// 사용자 글이 들어가는 칸 (파일·폴더 이름, 문서 제목, 탭, 메모, 찾기 결과 글, 문제 메모, 학습지 제목 입력 등)
const SKIP = '[data-noi18n], [contenteditable="true"], textarea, input, script, style, .lib-name, .lib-card .nm, .lib-file-name, .lc-name, .doc-title b, #dt-name, .tab-t, .tab .t, .fl-snip, .fl-row .snip, .memo-text, .pm-text, .cm-memo, #toast .user, .study-card .q, .rec-name';
const ATTRS = ['title', 'aria-label', 'placeholder', 'data-plan-note', 'data-drop-msg', 'alt'];
const done = new WeakMap(); // 글자 칸 → 바꾼 뒤 글 (같은 글이면 다시 안 함)
function skip(el) { return !!(el && el.closest && el.closest(SKIP)); }
function doText(n) {
  const v = n.nodeValue;
  if (!v || !H.test(v) || done.get(n) === v) return;
  if (skip(n.parentElement)) return;
  const w = t(v);
  done.set(n, w);
  if (w !== v) n.nodeValue = w;
}
function doAttrs(el) {
  if (skip(el) && !(/^(INPUT|TEXTAREA)$/.test(el.tagName) && !(el.parentElement && skip(el.parentElement)))) return;
  for (const a of ATTRS) {
    const v = el.getAttribute && el.getAttribute(a);
    if (v && H.test(v)) { const w = t(v); if (w !== v) el.setAttribute(a, w); }
  }
}
function walk(root) {
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) { if (skip(root)) { doAttrs(root); return; } doAttrs(root); }
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.nodeType === 1 && skip(n) ? (/^(INPUT|TEXTAREA)$/.test(n.tagName) ? (doAttrs(n), NodeFilter.FILTER_REJECT) : NodeFilter.FILTER_REJECT) : NodeFilter.FILTER_ACCEPT) });
  for (let n = it.nextNode(); n; n = it.nextNode()) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
}
export function translateNow(root = document.body) { if (isEn && root) walk(root); }

if (isEn) {
  document.documentElement.lang = 'en';
  document.documentElement.classList.add('lang-en');
  if (document.title && H.test(document.title)) document.title = t(document.title);
  const start = () => {
    walk(document.body);
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
}

window.__i18n = { t, LANG, isEn, miss: () => [...miss], setLang, langSetting, translateNow };
