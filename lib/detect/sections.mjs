// 문제 찾기 — 단답형·서답형 문항, 선택과목 이름 붙이기
import { clusterX, ordCmp } from './candidates.mjs';

// 학교 시험지의 "[단답형 3]" "[서답형 2]" "서술형 1" 같은 문항 표시
const SUB_RE = /^\s*[\[(]?\s*(단답형|서답형|서술형|논술형)\s*([0-9]{1,2}|[기ㄱ])?\s*[\])]?/;

/**
 * 객관식 번호 뒤에 오는 단답형·서답형 문항을 찾아 이어 붙임: n = 마지막 객관식 번호 + k, label = "단답형 k"
 * pages: [{items}], anchors: findProblemAnchors 결과
 */
export function addSubAnchors(pages, anchors) {
  const flat = [];
  anchors.forEach((l, p) => l.forEach((a) => flat.push({ p, a })));
  if (!flat.length) return anchors;
  const lastMain = Math.max(...flat.map((f) => f.a.n));
  const lastPage = Math.max(...flat.filter((f) => f.a.n === lastMain).map((f) => f.p));
  const subs = [];
  pages.forEach((pg, p) => {
    if (p < lastPage) return;
    for (const it of pg.items || []) {
      const m = SUB_RE.exec(it.str);
      if (!m) continue;
      // 표지·안내문("단답형 : (7) 문항") 제외: 줄이 짧고 번호 뒤에 다른 말이 거의 없음
      const rest = it.str.slice(m[0].length).trim();
      // ("[서답형 1]-단답형: 답만 쓰시오." 처럼 표시 바로 뒤에 문항 종류·답 쓰는 법이 붙은 줄은 문항 — 12/03 단대부고)
      if (rest.length > 2 && !/^[0-9]/.test(rest) && !/^([-–]\s*(단답형|서술형|논술형)|(단답형|서술형|논술형)\s*[:：.])/.test(rest) && !(m[2] && /^[.)]\s*[가-힣A-Za-z]/.test(rest))) continue; // "서술형3. 좌표평면 위의…"
      if (/문항|점\)/.test(it.str)) continue;
      if (!m[2]) continue; // 번호 없는 "서답형" 제목은 제외
      const k = /^[기ㄱ]$/.test(m[2]) ? 7 : parseInt(m[2], 10);
      subs.push({ p, it, kind: m[1], k });
    }
  });
  if (subs.length < 2) return anchors;
  subs.sort((u, v) => u.p - v.p || (u.it.x > 0.45) - (v.it.x > 0.45) || u.it.y - v.it.y);
  // 종류마다 1,2,3… (못 읽은 번호는 순서로)
  const out = anchors.map((l) => l.slice());
  const seen = {};
  let extra = 0;
  for (const s of subs) {
    const k = s.k || (seen[s.kind] || 0) + 1;
    if (seen[s.kind] && k <= seen[s.kind]) continue;
    if (!seen[s.kind] && Object.keys(seen).length) extra = Math.max(...Object.values(seen)) + extra;
    seen[s.kind] = k;
    out[s.p].push({ x: s.it.x, y: s.it.y, h: s.it.h, w: Math.min(0.06, s.it.w), n: lastMain + extra + k, label: `${s.kind} ${k}` });
  }
  for (const l of out) { l.sort((a, b) => (a.x > 0.45) - (b.x > 0.45) || a.y - b.y); clusterX(l, 0.03); }
  return out;
}

// 선택과목 이름 (같은 번호대가 여러 번 나오는 수능형 시험지)
const SEC_NAMES = [['확률과통계', '확률과 통계'], ['미적분', '미적분'], ['기하', '기하']];

export const SEC_SHORT = { '확률과 통계': '확통', 미적분: '미적', 기하: '기하', 공통: '공통' };

/**
 * 쪽 위쪽 제목에서 과목 이름을 읽어 문제 번호마다 sec 를 붙임 (번호가 겹칠 때만).
 * pages: [{items}], anchors: 페이지별 번호
 */
/**
 * 단원마다 1번부터 다시 시작하는 책(드릴·신기해·N제): 번호가 겹치므로 묶음마다 "1단원" "2단원" … 을 sec 로 붙임 (12/02).
 * 번호로 가기("3단원 5")·수업 모드 이름·상자 표시가 이걸로 구별함. 과목 이름(선택과목)을 읽은 문서는 그쪽이 먼저.
 * 개념 교재처럼 쪽마다 1 2 3 이 다시 나오는 책(묶음이 짧고 많음)은 건드리지 않음.
 */
export function addChapters(anchors) {
  const half = (a) => (a.x > 0.45 ? 1 : 0);
  const flat = [];
  anchors.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => flat.push(a)));
  const main = flat.filter((a) => a.n != null && !a.sub);
  if (main.length < 12 || anchors.length < 24) return anchors; // (시험지처럼 얇은 문서의 서답형 1~4 는 단원이 아님)
  const runOf = new Map();
  let k = 1, prev = null, len = 0; const lens = [];
  for (const a of main) {
    if (prev != null && a.n < prev && a.n <= 2 && prev - a.n >= 3) { lens.push(len); k++; len = 0; }
    runOf.set(a, k); prev = a.n; len++;
  }
  lens.push(len);
  if (k < 2 || k > 40 || main.length / k < 6 || lens.filter((n) => n < 3).length > k * 0.3) return anchors;
  // 딸린 번호(3-1)는 바로 앞 본 번호의 단원
  let cur = 1;
  for (const a of flat) { if (runOf.has(a)) cur = runOf.get(a); else runOf.set(a, cur); }
  return anchors.map((l) => l.map((a) => ({ ...a, sec: `${runOf.get(a) || 1}단원` })));
}

export function addSections(pages, anchors) {
  const seen = new Map();
  let dup = false;
  anchors.flat().forEach((a) => { if (seen.has(a.n)) dup = true; seen.set(a.n, 1); });
  if (!dup) return anchors;
  let cur = null, any = false;
  const secs = pages.map((p) => {
    // 쪽 위 제목에서 과목 이름: "수학 영역(미적분)", "(기하)" 처럼 괄호 안이거나 그 이름만 있는 줄일 때만 (본문 "기하급수" 같은 낱말 제외)
    const tops = (p.items || []).filter((t) => t.y < 0.2).map((t) => t.str.replace(/\s+/g, ''));
    const hit = SEC_NAMES.find(([k]) => tops.some((t) => t === k || t.includes('(' + k + ')') || t.includes('（' + k + '）') || t === k + '영역'));
    if (hit) { cur = hit[1]; any = true; }
    return cur;
  });
  if (!any) return addChapters(anchors);
  return anchors.map((l, i) => l.map((a) => ({ ...a, sec: secs[i] || '공통' })));
}
