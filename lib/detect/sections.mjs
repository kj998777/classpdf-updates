// 문제 찾기 — 단답형·서답형 문항, 선택과목 이름 붙이기
import { clusterX, ordCmp } from './candidates.mjs';

// 학교 시험지의 "[단답형 3]" "[서답형 2]" "서술형 1" 같은 문항 표시
const SUB_RE = /^\s*[\[(]?\s*(단답형|서답형|서술형|논술형)\s*([0-9]{1,2}|[기ㄱ])?\s*[\])]?/;

// 배점 표시: '[4.7점]' '(3점)' '(배점: 3.8점)' — 글자 인식은 괄호를 '|' 로 읽기도 함
const PT_RE = /[\[(|｜]\s*\d{1,2}(?:\.\d)?\s*점\s*[\])|｜]|배점\s*[:：]?\s*\d/;
/**
 * (12/14) 문제마다 배점을 적는 시험지: 번호 하나의 구간(그 번호 ~ 다음 번호)에 배점 표시가 둘이고 둘째가 다른 단에 있으면,
 *  그 단 맨 위에서 시작하는 문제의 번호를 못 읽은 것 — 그 단 위쪽에 '앞 번호+1' 을 짐작으로 넣음 (중앙여고·사대부고: 선택형 마지막 19번).
 *  번호 구간의 60% 넘게 배점 표시가 있는 문서에서만, 앞뒤 번호 사이에 빈 번호가 있거나 마지막 번호 뒤일 때만. 같은 단에 둘이면(한 문제의 (1)(2) 배점) 건드리지 않음
 */
export function pointsFill(pages, anchors) {
  if (globalThis.__X && globalThis.__X.pf) return anchors;
  const hf = (o) => (o.x > 0.45 ? 1 : 0), ord = (p, o) => p * 100 + hf(o) * 10 + o.y;
  const main = []; anchors.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub && !a.label) main.push({ p, a }); }));
  if (main.length < 6) return anchors;
  main.sort((u, v) => ord(u.p, u.a) - ord(v.p, v.a));
  const marks = []; pages.forEach((pg, p) => ((pg && pg.items) || []).forEach((o) => { if (PT_RE.test(String(o.str || ''))) marks.push({ p, o, k: ord(p, o) }); }));
  if (marks.length < main.length * 0.6) return anchors;
  // 마지막 번호 뒤는 첫 단답형·서답형 표시까지만
  let end = Infinity; pages.forEach((pg, p) => ((pg && pg.items) || []).forEach((o) => { if (SUB_RE.test(String(o.str || '')) && /^\s*[\[(]?\s*(단답형|서답형|서술형|논술형)/.test(String(o.str || ''))) { const k = ord(p, o); if (k > ord(main[main.length - 1].p, main[main.length - 1].a) && k < end) end = k; } }));
  const segs = main.map((m, i) => { const lo = ord(m.p, m.a), nx = main[i + 1], hi = nx ? ord(nx.p, nx.a) : end; return { m, nx, ms: marks.filter((q) => q.k >= lo - 0.012 && q.k < hi - 0.002).sort((u, v) => u.k - v.k) }; });
  if (segs.filter((g) => g.ms.length >= 1).length < main.length * 0.6) return anchors;
  // 단 맨 위 번호의 흔한 높이·번호 세로줄 자리
  const firstInCol = []; anchors.forEach((l) => { for (const h of [0, 1]) { const c = l.filter((a) => a.n != null && !a.sub && hf(a) === h).sort((u, v) => u.y - v.y)[0]; if (c && c.y < 0.2) firstInCol.push(c.y); } });
  firstInCol.sort((u, v) => u - v); const topY = firstInCol.length >= 3 ? firstInCol[firstInCol.length >> 1] : null;
  const colX = [0, 1].map((h) => { const v = main.filter((m) => hf(m.a) === h).map((m) => m.a.x).sort((u, w) => u - w); return v.length ? v[v.length >> 1] : null; });
  const out = anchors.map((l) => l.slice()); let n = 0;
  for (const g of segs) {
    if (g.ms.length !== 2) continue;
    if (g.nx ? g.nx.a.n - g.m.a.n !== 2 : end === Infinity && g.ms[1].p > g.m.p + 1) continue; // 빈 번호가 딱 하나일 때만 (여럿이면 어느 번호인지 모름 — 남녕고 11 · 15 사이)
    const [m1, m2] = g.ms, h2 = hf(m2.o);
    if (m1.p === m2.p && hf(m1.o) === h2) continue; // 같은 단: 한 문제 안의 배점 둘
    if (m2.p !== m1.p && !(m2.p === m1.p + 1 && h2 === 0)) continue; // 다른 쪽이면 다음 쪽 왼쪽 단일 때만
    if (colX[h2] == null) continue;
    const above = ((pages[m2.p] && pages[m2.p].items) || []).filter((o) => hf(o) === h2 && o.y < m2.o.y + 0.002 && o.y > 0.03 && String(o.str || '').trim());
    if (!above.length || out[m2.p].some((a) => a.n != null && hf(a) === h2 && a.y <= m2.o.y)) continue;
    const y1 = Math.min(...above.map((o) => o.y)), y = topY != null && Math.abs(y1 - topY) < 0.08 ? Math.min(y1, topY) : y1;
    const nn = g.m.a.n + 1;
    // 마지막 번호 뒤에 넣었으면 그 뒤 단답형·서답형의 속 번호(n)를 하나씩 미룸 (이름표는 그대로)
    if (!g.nx) for (const l of out) for (let i = 0; i < l.length; i++) if (l[i].label && l[i].n >= nn) l[i] = { ...l[i], n: l[i].n + 1 };
    out[m2.p].push({ n: nn, x: colX[h2], y, h: g.m.a.h || 0.015, w: 0.03, guessed: true, pts: 1 }); n++;
  }
  if (!n) return anchors;
  for (const l of out) l.sort((a, b) => (a.x > 0.45) - (b.x > 0.45) || a.y - b.y);
  return out;
}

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
    // (12/11) 좁은 단에서 '단답' / '형1. 연속함수…' 처럼 두 줄로 갈린 표시는 이어 붙여 봄 (사대부고 디지털 시험지)
    const its = (pg.items || []).map((it) => {
      // 글자층이 '[서답형' '1' ']' '최고차항의…' 처럼 조각난 줄은 같은 줄 오른쪽 조각을 이어 붙임 (12/11 메딕 변형 시험지)
      if (/^\s*[\[(]?\s*(단답|서답|서술|논술)형?\s*\d{0,2}\s*$/.test(it.str)) {
        let str = it.str, end = it.x + (it.w || 0);
        const row = (pg.items || []).filter((q) => q !== it && q.x > it.x && Math.abs(q.y - it.y) < (it.h || 0.01) * 0.6).sort((a, b) => a.x - b.x);
        for (const q of row) { if (q.x - end > 0.015 || str.length > 40) break; str += String(q.str); end = q.x + (q.w || 0); }
        if (str !== it.str) it = { ...it, str };
      }
      if (!/^\s*[\[(]?\s*(단답|서답|서술|논술)\s*$/.test(it.str)) return it;
      const below = (pg.items || []).find((q) => q !== it && /^\s*형/.test(q.str) && q.y > it.y && q.y - it.y < 0.03 && Math.abs(q.x - it.x) < 0.03);
      return below ? { ...it, str: it.str.trim() + below.str.trim() } : it;
    });
    for (const it of its) {
      const m = SUB_RE.exec(it.str);
      if (!m) continue;
      // 표지·안내문("단답형 : (7) 문항") 제외: 줄이 짧고 번호 뒤에 다른 말이 거의 없음
      const rest = it.str.slice(m[0].length).trim();
      // ("[서답형 1]-단답형: 답만 쓰시오." 처럼 표시 바로 뒤에 문항 종류·답 쓰는 법이 붙은 줄은 문항 — 12/03 단대부고)
      if (rest.length > 2 && !/^[0-9]/.test(rest) && !/^([-–]\s*(단답형|서술형|논술형)|(단답형|서술형|논술형)\s*[:：.])/.test(rest) && !(m[2] && /^[.)]\s*[가-힣A-Za-z0-9(]/.test(rest)) && !(m[2] && /\]\s*$/.test(m[0]) && /^[가-힣A-Za-z]/.test(rest))) continue; // (12/11) '[서답형 1] 최고차항의…'·'서술형1. 30의 양의 약수' // "서술형3. 좌표평면 위의…"
      if (/문항|점\)/.test(it.str)) continue;
      // (12/14) '[단답형고]' — 괄호 안에 번호 자리 한 글자를 못 읽은 표시(1 을 '고' 로)는 문항. 번호는 아래에서 차례로 매김 (사대부고: 단답형 1 이 빠졌음)
      if (!m[2] && /^\s*[\[(]\s*(?:단답형|서답형|서술형|논술형)\s*[^\s\d\])\[(:：.,·]\s*[\])]\s*$/.test(it.str)) { subs.push({ p, it, kind: m[1], k: 0 }); continue; }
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
