// 문제 찾기 — 시험지 방식 (문서 전체에서 가장 긴 번호 줄기) + 방식 고르기
import { clusterX, half, ordY, ordCmp, READ, isAnswerPage, pageCandidates, resolveWild, isExercisePage, hasLessonMark } from './candidates.mjs';
import { bigNumberChain, dropLonelyTail, inferSingles, rescueByCodes, rescueWeak } from './ocrfix.mjs';
import { cueRate, textbookAnchors } from './textbook.mjs';
import { templatePass } from './template.mjs';

// 해설 쪽 같음: 풀이 말투(따라서·이므로·그러므로·답 ②) 4번 넘게, 묻는 말(구하시오·값은?·것은?) 은 그 1/3 밑
const SOL_RE = /따라서|이므로|그러므로|∴|답\s*[①-⑤]|정답\s*[①-⑤\d]|[①-⑤]\s*답\b/g;
const ASK_RE = /구하시오|값은\s*\??\s*$|것은\s*\??\s*$|고르시오|옳은 것만|최댓값은|최솟값은|개수는\s*\??\s*$/g;
function solScore(items) {
  const t = items.map((o) => o.str).join('\n');
  // (12/03 99%) 'SOLUTION OF 04' 머리 (문제를 다시 싣고 그 아래 풀이 — 로비스트): 풀이 말투가 문제 글과 섞여도 풀이 쪽
  if (items.some((o) => /S?OLUTION\s+(OF\s+)?\d{1,3}\b/i.test(o.str))) return 1;
  const s = (t.match(SOL_RE) || []).length, q = (t.match(ASK_RE) || []).length;
  return s >= 4 && s >= q * 3 + 2 ? 1 : s <= 1 ? -1 : 0;
}
/**
 * 책 끝 해설 묶음이 시작하는 쪽 (없으면 -1). ans: 쪽마다 isAnswerPage.
 * ① 문서 뒤쪽 70% 안의 '빠른 정답'·'정답과 해설' 쪽 k 뒤로 글 있는 쪽의 60% 넘게가 풀이 말투면 k 부터
 * ② 표시가 없으면: 풀이 말투 쪽이 세 쪽 잇달아 시작하고 그 뒤 끝까지 85% 넘게 풀이 말투인 가장 앞 쪽
 *    (빈칸 채우기 증명 문제는 문제 쪽에도 '이므로·따라서' 가 많음 — 위클리콤 96~100번 — 그래서 세 쪽 잇달아 + 85%)
 * 그 앞 본문에 풀이 말투 쪽이 많으면(개념서 예제 풀이) 끝 묶음으로 보지 않음
 */
export function solutionTail(pages, ans) {
  const n = pages.length;
  // (12/14) 짧은 시험지(12쪽 미만) 끝의 해설: '정답 및 해설' 쪽 k 뒤로 글 있는 쪽이 모두 풀이 말투면 k 부터 (All Day 미니 — 해설의 4. 5. … 가 문제로 잡혔음)
  if (n < 12) {
    if (!ans || n < 4 || (globalThis.__X || {}).shortsol) return -1;
    const sc0 = pages.map((p) => solScore(p.items || []));
    for (let k = Math.ceil(n * 0.4); k < n - 1; k++) {
      if (!ans[k]) continue;
      let c = 0, ok = true; for (let j = k + 1; j < n; j++) if ((pages[j].items || []).length >= 5) { c++; if (sc0[j] !== 1) ok = false; }
      // 해설은 앞에 나온 번호를 되풀이함 — 뒤쪽 번호가 앞쪽 최댓값을 넘으면 이어지는 문제 쪽(풀이 말투 많은 증명 문제)이라 자르지 않음
      const nums = (from, to) => { const o = []; for (let j = from; j < to; j++) for (const q of pages[j].items || []) { const m = /^\s*(\d{1,2})\s*[.)]/.exec(q.str); if (m) o.push(+m[1]); } return o; };
      const before = nums(0, k), after = nums(k + 1, n);
      if (!before.length || !after.length || Math.max(...after) > Math.max(...before) || after.filter((v) => before.includes(v)).length < 2) ok = false;
      if (ok && c >= 2 && sc0.slice(0, k).filter((v) => v === 1).length === 0) return k;
    }
    return -1;
  }
  const sc = pages.map((p) => solScore(p.items || []));
  const content = pages.map((p) => (p.items || []).length >= 5);
  const ratio = (k) => { let c = 0, s1 = 0; for (let j = k; j < n; j++) if (content[j]) { c++; if (sc[j] === 1) s1++; } return c >= 4 ? s1 / c : 0; };
  let start = -1;
  // 바로 뒤 글 있는 6쪽 중 4쪽 넘게가 정답·풀이 쪽이어야 (문제 쪽 머리말에 해설 안내가 있는 책에서 엉뚱한 곳부터 자르지 않게)
  const soon = (k) => { let c = 0, s1 = 0; for (let j = k; j < n && c < 6; j++) if (content[j]) { c++; if (sc[j] === 1 || (ans && ans[j])) s1++; } return c >= 3 && s1 >= Math.min(4, c); };
  for (let k = Math.floor(n * 0.3); k < n - 4 && start < 0; k++) if (ans && ans[k] && ratio(k) >= 0.6 && soon(k)) start = k;
  if (start < 0) for (let i = Math.floor(n * 0.3); i < n - 4 && start < 0; i++) if (sc[i] === 1 && sc[i + 1] === 1 && sc[i + 2] === 1 && ratio(i) >= 0.85) start = i;
  // ③ 'SOLUTION OF 04' 머리가 5쪽 넘게 있고 첫 머리가 문서 앞 25% 뒤면 거기부터 (풀이 쪽과 다음 문제 다시 싣기가 번갈아 — 세 쪽 잇달아가 안 됨)
  if (start < 0) { const mk = []; pages.forEach((p, i) => { if ((p.items || []).some((o) => /S?OLUTION\s+(OF\s+)?\d{1,3}\b/i.test(o.str))) mk.push(i); }); if (mk.length >= 5 && mk[0] >= n * 0.25) start = mk[0]; }
  if (start < 0) return -1;
  const bSol = sc.slice(0, start).filter((v) => v === 1).length;
  if (bSol > Math.max(3, start * 0.12)) return -1;
  return start;
}

/**
 * (12/03 99%) 번호 줄에서 벗어난 짧은 묶음 빼기 — 차례('01 · 평면좌표')·단원 표지·개념 정리('1. 수직선 위의 두 점 사이의 거리')의 1·2·3 이
 * 문제 번호 줄(왼쪽 여백·가운데) 밖 x 에 따로 모여 문제로 잡히던 것 (고쟁이 공통수학2·미적분Ⅰ). 글자 인식 문서, 번호 30개 넘을 때만.
 */
function dropOffColumnRuns(A, opts) {
  if (!opts.ocr) return A;
  const half = (a) => (a.x > 0.45 ? 1 : 0);
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null) flat.push({ a, p, k: p * 100 + ordY(a) }); }));
  if (flat.length < 30) return A;
  flat.sort((u, v) => u.k - v.k);
  const bins = new Map(); for (const f of flat) { const b = Math.round(f.a.x / 0.02); bins.set(b, (bins.get(b) || 0) + 1); }
  const cols = [...bins].filter(([b]) => { let c = 0; for (let d = -1; d <= 1; d++) c += bins.get(b + d) || 0; return c >= flat.length * 0.1; }).map(([b]) => b * 0.02);
  if (!cols.length) return A;
  const off = flat.map((f) => Math.min(...cols.map((c) => Math.abs(c - f.a.x))) > 0.06);
  const nOff = off.filter(Boolean).length;
  if (!nOff || nOff > flat.length * 0.15) return A;
  const drop = new Set();
  for (let i = 0; i < flat.length; ) {
    if (!off[i]) { i++; continue; }
    let j = i; while (j < flat.length && off[j] && (j === i || flat[j].a.n > flat[j - 1].a.n)) j++; // 번호가 되돌면 다른 묶음
    const run = flat.slice(i, j), prev = flat[i - 1], next = flat[j];
    // 앞뒤 번호 사이에 차례대로 끼면 진짜 문제(자리만 다른 쪽) — 둘레와 이어지지 않는 1·2·3 만 뺌
    const fits = run.every((f, q) => q === 0 || f.a.n > run[q - 1].a.n) && (!prev || run[0].a.n > prev.a.n) && (!next || run[run.length - 1].a.n < next.a.n);
    if (run.length <= 12 && Math.min(...run.map((f) => f.a.n)) <= 3 && !fits) for (const f of run) drop.add(f.a);
    i = j;
  }
  if (opts.dbg && drop.size) console.log('번호 줄 밖 묶음 뺌', [...drop].map((a) => a.n).join(','));
  return drop.size ? A.map((l) => l.filter((a) => !drop.has(a))) : A;
}

/**
 * (12/07 처음 보는 수능·모의평가 134개) 쪽 번호 빼기 — 2022학년도부터의 수능 문제지는 쪽 위 구석에 큰 쪽 번호('2' 왼쪽·'3' 오른쪽)가 있고,
 * 이것이 쪽마다 문제 번호로 하나씩 잡혔음(국어·수학·제2외국어 15개 파일, 쪽마다 엉뚱 1개).
 * 쪽 위·아래 띠에 혼자 있는 숫자(같은 줄 가까이에 다른 글 없음)가 3쪽 넘게 '쪽이 하나 늘 때 숫자도 하나' 로 이어지면 쪽 번호 → 글자에서 뺌.
 * (한 쪽에 한 문제인 자료의 문제 번호는 바로 옆에 문제 글이 이어져 '혼자'가 아니라 남음)
 */
function dropPageNumbers(pages, opts) {
  const mhc = new Map(); const mhOf = (pg) => { if (!mhc.has(pg)) { const hs = pg.items.map((o) => o.h).filter((h) => h > 0).sort((x, y) => x - y); mhc.set(pg, hs.length ? hs[hs.length >> 1] : 0); } return mhc.get(pg); };
  const cand = pages.map((pg) => ((pg && pg.items) || []).filter((o) => {
    if (!/^\s*\d{1,3}\s*$/.test(String(o.str)) || !(o.y < 0.12 || o.y > 0.9)) return false;
    // 본문 글자보다 훨씬 큰 숫자만 (수능 문제지의 쪽 번호는 본문의 2.5배) — 본문 크기의 숫자는 진짜 번호일 수 있어 안 건드림 (관문 det3/00049)
    if (!(o.h > 1.6 * (mhOf(pg) || 1))) return false;
    const r = o.x + (o.w || 0);
    // 옆 글과의 틈: 본문의 2.2배 넘게 큰 숫자는 0.1 만 떨어져도(쪽 머리 제목 '…6월 모의평가 문제지' 옆 쪽 번호) 쪽 번호 후보
    const near = o.h > 2.2 * (mhOf(pg) || 1) ? 0.1 : 0.25;
    // (옆의 글이 또 다른 큰 숫자 — 선택과목 쪽의 '전체 쪽 번호 17' 옆 '과목 쪽 번호 1' — 이면 글로 안 침)
    const bigNum = (u) => /^\s*\d{1,3}\s*$/.test(String(u.str)) && u.h > 1.6 * (mhOf(pg) || 1);
    return !pg.items.some((u) => u !== o && !bigNum(u) && Math.abs(u.y - o.y) < Math.max(0.012, (o.h || 0.01) * 0.6) && String(u.str).trim() && ((u.x >= r - 0.005 && u.x < r + near) || (u.x + (u.w || 0) <= o.x + 0.005 && u.x + (u.w || 0) > o.x - near)));
  }));
  const val = (o) => parseInt(o.str, 10), drop = new Set();
  // 쪽 번호는 책 바깥쪽 구석이라 쪽마다 왼쪽·오른쪽이 번갈아 바뀜 — 같은 자리에 이어지는 숫자는 '한 쪽에 한 문제'인 자료의 문제 번호일 수 있어 안 건드림
  const link = (p, o, d) => (cand[p + d] || []).find((u) => val(u) === val(o) + d && Math.abs(u.y - o.y) < 0.03 && Math.abs(u.x - o.x) > 0.4);
  for (let p = 0; p < pages.length; p++) for (const o of cand[p]) {
    if (drop.has(o)) continue;
    const chain = [o]; let q = p, c = o;
    while ((c = link(q, c, 1))) { chain.push(c); q++; }
    if (chain.length >= 3) for (const u of chain) drop.add(u);
  }
  if (!drop.size) return pages;
  // 뺀 쪽 번호와 겹쳐 찍힌 또 다른 큰 숫자(선택과목 첫 쪽의 '17' 위 '1')도 함께
  for (const pg of pages) { const it = (pg && pg.items) || [], d = it.filter((o) => drop.has(o)); if (!d.length) continue; for (const u of it) if (!drop.has(u) && /^\s*\d{1,3}\s*$/.test(String(u.str)) && u.h > 1.6 * (mhOf(pg) || 1) && d.some((o) => Math.abs(o.y - u.y) < 0.01 && Math.abs(o.x - u.x) < 0.06)) drop.add(u); }
  if (opts.dbg) console.log('쪽 번호 뺌', drop.size);
  return pages.map((pg) => (pg && pg.items && pg.items.some((o) => drop.has(o)) ? { ...pg, items: pg.items.filter((o) => !drop.has(o)) } : pg));
}

export function findProblemAnchors(pages, opts = {}) {
  if (!(globalThis.__X && globalThis.__X.pn)) pages = dropPageNumbers(pages, opts);
  const prev = READ.row;
  READ.row = opts.row != null ? !!opts.row : rowMajor(pages, opts);
  if (READ.row && opts.dbg) console.log('가로로 읽는 책');
  try {
    const A = dropOffColumnRuns(findProblemAnchors0(pages, opts), opts);
    const out = templatePass(pages, codeLabelAnchors(pages, A, opts) || A, opts);
    if (READ.row) out.rowMajor = true;
    return out;
  } finally { READ.row = prev; }
}

/** (12/03) 가로로 읽는 책인가: 두 단에 번호가 3개 넘는 쪽들에서, 위 줄→아래 줄 차례로 읽을 때 '+1 로 이어지는 짝'이 세로 차례보다 뚜렷이 많으면 */
function rowMajor(pages, opts) {
  let col = 0, row = 0;
  const prev = READ.row;
  for (const pg of pages) {
    const c = pageCandidates(pg.items || [], opts).filter((a) => a.n != null && !a.sub);
    if (c.length < 3 || !c.some((a) => half(a)) || !c.some((a) => !half(a))) continue;
    const run = (l) => l.slice(1).filter((a, i) => a.n === l[i].n + 1).length;
    READ.row = false; col += run(c.slice().sort(ordCmp));
    READ.row = true; row += run(c.slice().sort(ordCmp));
  }
  READ.row = prev;
  return row >= 8 && row > col * 1.5;
}

/**
 * (12/03 99%) 번호 대신 'J02-04' 꼴 문항 코드로 문제를 붙인 기출 문제집(너기출 미적분 — 단원 J02 의 4번): 번호 줄기는 흩어진 숫자 몇 개(엉뚱한 것)만 잡힘.
 *  글자 인식 문서에서 그 꼴 코드가 20개 넘고, 대부분(70%) 두 세로줄(단 왼쪽)에 모여 있고, 번호 줄기보다 두 배 넘게 많으면 코드를 문제 자리로 — 단원(J02)마다 묶음
 */
function codeLabelAnchors(pages, A, opts) {
  if (!opts.ocr) return null;
  const RE = /^([A-Z]{1,2}\d{1,2})\s*[-–]\s*(\d{1,3})$/;
  // (12/11) 'K06' 을 'KO6'(영문 O)로 읽은 코드는 K06 으로
  // (12/11) 숫자만인 단원-번호 코드 '12-07'(차영진 기출무한적용): 앞에 붙은 책 그림 아이콘을 글자 인식이 'DL'·'그니'·'|' 로 읽고, '-' 를 '.' 로 읽기도 함 — 둘째 수는 0 을 채운 두 자리만
  //  구분자를 ':' 로 읽거나 빼먹은 '1215' 도 — 빼먹은 꼴은 앞에 아이콘 글자가 있을 때만(네 자리 문제 번호 '0154' 와 헷갈리지 않게)
  const RE2 = /^(?:\S{1,3}\s+|[|│]\s*)?(\d{1,2})\s*[-–.:]\s*(\d{2})$|^(?:\S{1,3}\s+)(\d{2})(\d{2})$/;
  const got = pages.map((pg) => (pg.items || []).map((o) => {
    const t = String(o.str || '').trim(), m = RE.exec(t), m2 = m ? null : RE2.exec(t);
    if (!(o.y > 0.02 && o.y < 0.92)) return null;
    if (m) return { o, sec: m[1].replace(/^([A-Z])O(\d)/, '$10$2'), n: parseInt(m[2], 10) };
    if (m2 && m2[3]) { m2[1] = m2[3]; m2[2] = m2[4]; m2.loose = true; }
    if (m2 && +m2[1] >= 1 && +m2[2] >= 1) { const off = t.length - t.replace(/^(?:\S{1,3}\s+|[|│]\s*)/, '').length; return { o: off ? { ...o, x: o.x + (o.w || 0) * off / Math.max(1, t.length) } : o, sec: String(+m2[1]), n: parseInt(m2[2], 10), loose: !!m2.loose }; }
    return null;
  }).filter(Boolean));
  // 구분자 없는 '1213' 꼴은 앞뒤 쪽(±1)에 구분자 있는 같은 단원 코드가 있을 때만 (문제 속 연도 '2013' 이 '20-13' 이 되던 것)
  for (let p = 0; p < got.length; p++) got[p] = got[p].filter((g) => !g.loose || [p - 1, p, p + 1].some((q) => (got[q] || []).some((h) => !h.loose && h.sec === g.sec)));
  const all = got.flat();
  const nA = A.reduce((s, l) => s + l.filter((a) => !a.sub).length, 0);
  if (all.length < 20 || all.length < nA * 2) return null;
  const bins = new Map(); for (const g of all) { const b = Math.round(g.o.x / 0.03); bins.set(b, (bins.get(b) || 0) + 1); }
  const top = [...bins.values()].sort((x, y) => y - x);
  if ((top[0] || 0) + (top[1] || 0) + (top[2] || 0) + (top[3] || 0) < all.length * 0.7) return null;
  // 같은 단원 안에서 번호가 대체로 커지는지 (코드가 문제 머리라는 증거)
  let up = 0, pairs = 0; for (let i = 1; i < all.length; i++) if (all[i].sec === all[i - 1].sec) { pairs++; if (all[i].n > all[i - 1].n) up++; }
  if (pairs < 10 || up < pairs * 0.6) return null;
  if (opts.dbg) console.log('문항 코드로 문제 자리', all.length, '개 (번호 줄기', nA, ')');
  // (12/06) 코드 세로줄(가장 많은 네 자리 ±한 칸) 밖의 코드는 글 속에서 코드를 가리킨 것(안내 쪽 'J06-02 를 풀 때…') → 문제 자리 아님
  const topBins = new Set([...bins].sort((x, y) => y[1] - x[1]).slice(0, 4).flatMap(([b]) => [b - 1, b, b + 1]));
  const codes = got.map((l) => l.filter((g) => topBins.has(Math.round(g.o.x / 0.03))).map((g) => ({ x: g.o.x, y: g.o.y, w: g.o.w, h: g.o.h, n: g.n, sec: g.sec, label: g.sec + '-' + String(g.n).padStart(2, '0'), code: true })).sort((a, b) => (a.x > 0.45) - (b.x > 0.45) || a.y - b.y));
  // (12/11) 코드가 하나도 없는 쪽에서 번호 줄기가 둘 넘게 이어 붙은 묶음(앞쪽 '최신 경향 분석'의 02·04·05·07 — 차영진)은 그대로 둠
  const flatA = []; A.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub) flatA.push({ p, a }); }));
  const keep = new Set();
  for (let i = 0; i < flatA.length; i++) {
    let j = i; while (j + 1 < flatA.length && flatA[j + 1].a.n > flatA[j].a.n && flatA[j + 1].a.n - flatA[j].a.n <= 3 && flatA[j + 1].p - flatA[j].p <= 2 && !codes[flatA[j + 1].p].length) j++;
    if (j - i + 1 >= 2 && flatA.slice(i, j + 1).every((m) => !codes[m.p].length)) for (let k = i; k <= j; k++) keep.add(flatA[k].a);
    i = j;
  }
  return codes.map((l, p) => (l.length ? l : (A[p] || []).filter((a) => keep.has(a))));
}
function findProblemAnchors0(pages, opts = {}) {
  // 해설 쪽 사이에 낀 쪽도 해설 쪽 (머리말·꼬리말이 한쪽 걸러 있는 해설지: 짝수 쪽엔 "정답 및 풀이", 홀수 쪽엔 단원 이름)
  {
    const ans = pages.map((p) => isAnswerPage(p.items || []));
    // (12/03) 문서 끝의 정답 쪽 다음 쪽(정답표가 이어짐 — 제목 없음)에 본문 한글이 없으면 그 쪽도 정답 쪽 ("97 7/6x-1/12y" 처럼 답이 식이라 정답표 꼴로 안 잡히는 것)
    const noKo = (it) => !it.some((o) => o.y > 0.08 && o.y < 0.9 && /[가-힣]{3}/.test(o.str));
    for (let i = 1; i < pages.length; i++) if (!ans[i] && ans[i - 1] && i >= pages.length - 3 && noKo(pages[i].items || [])) ans[i] = true;
    // (12/03) 문서 끝 두 쪽의 답안지(QR 로 답 입력하는 '01 ~ 23' 칸): 번호만 8개 넘게 세로로 늘어서고 그 줄에 글이 하나도 없음 — 문제 쪽은 번호 옆에 늘 묻는 말이 있음
    const omr = (it) => {
      const nums = it.filter((o) => /^\s*\d{1,2}\s*$/.test(o.str) && o.y > 0.12 && o.y < 0.9);
      if (nums.length < 8) return false;
      const withText = nums.filter((n) => it.some((o) => o !== n && /[가-힣A-Za-z]{2}/.test(o.str) && Math.abs(o.y + o.h / 2 - (n.y + n.h / 2)) < n.h * 0.7 && o.x > n.x && o.x - n.x < 0.4));
      if (withText.length > 1) return false;
      // (12/07 수능 스캔 흉내: 마지막 쪽 문제 속 표의 숫자(15·24·5·4 …) 11개 때문에 17~20번 쪽이 답안지로 빠졌음)
      //  답안지는 번호가 한 세로줄에 1 씩 늘며 늘어섬 — 같은 세로줄(±0.02)에 6개 넘게, 그 절반 넘게가 +1 로 이어질 때만. 묻는 말이 둘 넘게 있는 쪽은 문제 쪽
      if (globalThis.__X && globalThis.__X.omr) return true;
      if (it.filter((o) => /것은\s*[?？]|시오\s*[.]?\s*$|\[\s*\d\s*점\s*\]/.test(o.str)).length >= 2) return false;
      const cols = []; for (const o of nums.slice().sort((u, v) => u.x - v.x)) { const c = cols[cols.length - 1]; if (c && o.x - c[c.length - 1].x <= 0.02) c.push(o); else cols.push([o]); }
      return cols.some((c) => { if (c.length < 6) return false; const v = c.slice().sort((u, w) => u.y - w.y).map((o) => parseInt(o.str, 10)); let up = 0; for (let i = 1; i < v.length; i++) if (v[i] === v[i - 1] + 1) up++; return up >= (v.length - 1) * 0.5; });
    };
    for (let i = Math.max(1, pages.length - 2); i < pages.length; i++) if (!ans[i] && omr(pages[i].items || [])) ans[i] = true;
    // (12/03 99%) 책 뒤쪽 해설 묶음: 머리말이 없어도 쪽마다 '따라서·이므로·답 ②' 가 많고 '구하시오·값은?' 은 거의 없는 쪽이 끝까지 이어지면 해설
    // (고쟁이 미적분Ⅰ: 해설 219쪽의 풀이 속 '7.' 같은 번호가 문제로 잡히고, 그 번호와 겹친 본문 114번 뒤가 통째로 빠졌음)
    // (12/03 99%) 스캔본의 단원 표지 쪽(색 바탕에 'STEP 4' 와 단계 번호 1~5 만 — Rebirth 147쪽): 번호가 문제로 잡히고 그 뒤 번호 293 을 놓쳤음.
    //  글자 인식 조각이 10개 이하이고 글다운 조각(한글 3자·로마자 5자 — STEP·PART 같은 머리말 낱말 빼고)이 하나도 없으면 문제 쪽이 아님
    if (opts.ocr) {
      const HEAD = /^(STEP|PART|CHAPTER|UNIT|LEVEL|SECTION|THEME|STAGE|ROUND)$/i;
      const wordy = (o) => /[가-힣]{3}/.test(o.str) || String(o.str).split(/[^A-Za-z]+/).some((w) => w.length >= 5 && !HEAD.test(w));
      for (let i = 0; i < pages.length; i++) {
        const it = pages[i].items || [];
        if (it.length && it.length <= 10 && !it.some(wordy) && it.some((o) => /^\s*\d{1,2}\s*$/.test(o.str))) { if (opts.dbg) console.log('표지 쪽', i + 1); pages = pages.map((p, k) => (k === i ? { items: [] } : p)); }
      }
    }
    const sol = solutionTail(pages, ans);
    if (sol >= 0) { if (opts.dbg) console.log('해설 묶음', sol, '쪽부터'); pages = pages.map((p, i) => (i >= sol ? { items: [] } : p)); for (let i = sol; i < pages.length; i++) ans[i] = true; }
    if (ans.some(Boolean)) pages = pages.map((p, i) => (ans[i] && i >= pages.length - 3 && ans.slice(i).every(Boolean)) || (!ans[i] && ans[i - 1] && ans[i + 1]) || (!ans[i] && i === pages.length - 1 && ans[i - 1] && ans[i - 2]) ? { items: [] } : p);
  }
  pages = dropRunningHeads(pages, opts);
  const chain = fillDupGaps(pages, findChainAnchors(pages, opts), opts);
  if (opts.noTextbook) return chain;
  if (opts.ocr) {
    // (12/02) 스캔한 개념 교재: 예전엔 글자 인식이면 교재 방식을 아예 안 써서 개념 Check·필수 예제를 놓치고 차례·풀이 속 숫자를 잡았음.
    // 크기 묶음을 넉넉히 해서 교재 방식도 돌려 보고, 모양 묶음이 둘 이상 통과하고 시험지 방식만큼(85%) 찾았을 때만 교재 방식
    let candsO = pages.map((p) => pageCandidates(p.items || [], opts));
    // 머리글("개념 Check") 아래에서 찾은 '번호+문장' 줄의 왼쪽 자리를 모아, 머리글이 없는 쪽(연습문제가 다음 쪽으로 이어짐)에서도 같은 자리의 줄을 후보로
    const xs = new Map();
    for (const c of candsO) for (const a of c) if (a.chk) { const k = Math.round(a.x / 0.008); xs.set(k, (xs.get(k) || 0) + 1); }
    const chkX = [...xs].filter(([, n]) => n >= 4).map(([k]) => k * 0.008);
    // 연습문제가 다음 쪽으로 이어짐: 연습문제 쪽 다음 쪽들은 개념·예제 표시가 나올 때까지 연습문제 쪽
    const ex = []; pages.forEach((p, i) => { const it = p.items || []; ex[i] = isExercisePage(it) || (i > 0 && ex[i - 1] && !hasLessonMark(it) && it.length >= 8); });
    if (chkX.length || ex.some(Boolean)) candsO = pages.map((p, i) => pageCandidates(p.items || [], { ...opts, chkX, exAll: ex[i] }));
    candsO = candsO.map((c) => resolveWild(c)); // 번호를 못 읽은 "필수 예제" 표시는 아래 딸린 번호(04-1)·앞 번호로
    const tbO = textbookAnchors(pages, candsO, opts);
    const cntO = (A) => A.reduce((s, l) => s + l.length, 0);
    const ncO = cntO(chain), ntO = cntO(tbO.anchors), okO = tbO.classes.filter((c) => c.ok).length;
    if (opts.dbg) console.log('교재 방식(글자 인식) 묶음', JSON.stringify(tbO.classes), '시험지', ncO, '교재', ntO);
    // (12/03 99%) 85% → 95%: 올림포스 확률과통계(예제·유제가 1 부터 다시 시작하는 문제집)는 시험지 방식 303개·교재 방식 258개(85.1%)로 교재 방식이 되어
    //  짝수 쪽 왼쪽 단 번호(13·14·15 …)를 통째로 놓쳤음 (교재 방식 224/340 → 시험지 방식 256/261). 스캔 교재(det3 00037)는 교재 방식이 더 많아 그대로
    // (12/07 수능 스캔 흉내: 마지막 문제 속 목록 1~8 이 '모양 묶음'이 되어 교재 방식으로 — 목록이 문제로 잡힘)
    //  시험지 방식이 1 부터 빠짐없이 이어지고(10개 넘게) 거의 다 묻는 말이면 시험지 그대로
    if (!(globalThis.__X && globalThis.__X.pureo) && ncO >= 10) {
      const fl = chain.flat().filter((a) => a.n != null && !a.sub);
      if (fl.length === ncO && fl.every((a, i) => a.n === i + 1) && cueRate(pages, chain) >= 0.9) return fixOddSingles(chain, opts);
    }
    if (okO >= 2 && ntO >= 12 && ntO >= ncO * 0.95 && tbO.classes.some((c) => c.ok && /[sL]/.test(c.key))) return fixOddSingles(tbO.anchors, opts);
    // 교재 꼴이 뚜렷한데(모양 묶음 둘 이상) 시험지 방식을 골랐으면, 시험지 방식이 하나도 못 찾은 쪽에만 교재 방식 번호를 더함 (올림포스 '기본 유형 익히기' 쪽의 유제 1~6)
    if (okO >= 2 && ntO >= 12 && ntO >= ncO * 0.6 && tbO.classes.some((c) => c.ok && /[sL]/.test(c.key))) {
      const mix = chain.map((l, i) => (l.length ? l : tbO.anchors[i] || []));
      if (opts.dbg) console.log('빈 쪽에 교재 방식 더함', mix.reduce((s, l, i) => s + (chain[i].length ? 0 : l.length), 0));
      return fixOddSingles(mix, opts);
    }
    return fixOddSingles(chain, opts);
  }
  const cands = pages.map((p) => pageCandidates(p.items || [], opts));
  const tb = textbookAnchors(pages, cands, opts);
  const cnt = (A) => A.reduce((s, l) => s + l.length, 0);
  const nc = cnt(chain), nt = cnt(tb.anchors);
  if (opts.dbg) console.log('교재 방식 묶음', JSON.stringify(tb.classes), '시험지', nc, '교재', nt);
  if (nt < 3) return plausible(pages, chain, opts) ? chain : pages.map(() => []);
  // 시험지 방식이 잘 맞는 문서(번호 뒤가 거의 다 묻는 말)는 그대로 — 시험지·학습지·문제집
  const rc = nc ? cueRate(pages, chain) : 0;
  if (opts.dbg) console.log('시험지 방식 묻는 말 비율', rc.toFixed(2));
  // 모양이 다른 문제 묶음이 둘 이상(개념 Check · 필수 예제 · 딸린 문제 · 연습문제)이고 더 많이 찾았으면 교재
  const okN = tb.classes.filter((c) => c.ok).length;
  // (12/02: '더 많이'를 '비슷하게(85% 이상)'로 — 개념유형 공통수학1 은 시험지 방식이 풀이 속 숫자를 주워 813개, 교재 방식 799개라
  //  시험지 방식으로 가서 책 전체가 엉뚱한 상자였음. 모양 묶음이 둘 이상 통과했으면 교재라는 증거가 충분)
  // (12/07 수능 제2외국어: 13번 속 설문지 목록 '1. 2. 3. 4. 5.'(본문보다 작은 글씨)가 '모양 묶음 둘'이 되어 교재 방식으로 갔음)
  //  시험지 방식이 1 부터 빠짐없이 이어지고(10개 넘게) 거의 다 묻는 말이면, 더 작은 글씨의 딸린 묶음이 조금(시험지 번호의 1/4 안) 더해진 것만으로 교재로 보지 않음
  if (!(globalThis.__X && globalThis.__X.pure) && nc >= 10 && rc >= 0.9) {
    const fl = chain.flat().filter((a) => a.n != null && !a.sub), small = nt - nc <= nc * 0.25;
    // (딸린 묶음이 많아도 글씨가 훨씬 작으면(0.85배 밑 — 그림·표 속 숫자) 마찬가지: 수능 생명과학 가계도·그래프 눈금 14개)
    if (fl.length === nc && fl.every((a, i) => a.n === i + 1) && tb.classes.filter((c) => c.ok).every((c) => c.n >= nc * 0.8 || c.h < medH(fl) * (small ? 0.95 : 0.85))) return chain;
  }
  if (okN >= 2 && nt >= nc * 0.85) return tb.anchors;
  if (nc >= 3 && rc >= 0.7 && nc >= nt * 0.8) return chain;
  return tb.anchors;
}

/**
 * 시험지 방식으로 찾은 번호가 정말 문제인가.
 * 필기 노트·개념 정리의 "1) 2) 3)" 나열은 번호가 두세 개씩 짧게 끊기고 뒤에 묻는 말도 없음 → 문제가 아님.
 * (연산 학습지는 묻는 말이 없어도 1~100 이 길게 이어지고, 시험지는 묻는 말이 있음)
 */
// (12/03) 번호 하나가 빠졌는데 그 자리에 바로 앞 번호가 한 번 더 찍혀 있으면(문서의 글자층이 "59" 를 두 번 — 학습지 59·59·61) 그것을 빠진 번호로
function fillDupGaps(pages, A, opts) {
  if (!A.some((l) => l.length)) return A;
  const key = (p, a) => p * 100 + ordY(a);
  const flat = []; A.forEach((l, p) => l.forEach((a) => flat.push({ p, a })));
  flat.sort((u, v) => key(u.p, u.a) - key(v.p, v.a));
  let cands = null; const add = [];
  for (let i = 1; i < flat.length; i++) {
    const u = flat[i - 1], v = flat[i];
    if (u.a.sub || v.a.sub || v.a.n !== u.a.n + 2 || v.p - u.p > 1) continue;
    cands ||= pages.map((pg) => pageCandidates(pg.items || [], opts));
    const hit = [];
    for (let p = u.p; p <= v.p; p++) for (const c of cands[p]) {
      if (c.n !== u.a.n || c.sub || (p === u.p && Math.abs(c.x - u.a.x) < 0.01 && Math.abs(c.y - u.a.y) < 0.01)) continue;
      const k = key(p, c); if (k > key(u.p, u.a) && k < key(v.p, v.a) && Math.abs(c.h / u.a.h - 1) < 0.2) hit.push({ p, c });
    }
    if (hit.length === 1) add.push({ p: hit[0].p, a: { ...hit[0].c, n: u.a.n + 1, label: undefined, dupFix: true } });
  }
  if (!add.length) return A;
  const out = A.map((l) => [...l]);
  for (const { p, a } of add) { out[p].push(a); out[p].sort(ordCmp); }
  return out;
}

function plausible(pages, anchors, opts = {}) {
  const flat = [];
  anchors.forEach((l, pi) => l.slice().sort(ordCmp).forEach((a) => flat.push({ ...a, page: pi })));
  if (flat.length < 12) return true; // 몇 개 안 되면 판단하지 않음
  let runs = 1;
  for (let i = 1; i < flat.length; i++) { const d = flat[i].n - flat[i - 1].n; if (!(d === 1 || (d === 0 && flat[i].sub))) runs++; }
  const avg = flat.length / runs, rc = cueRate(pages, anchors);
  if (opts.dbg) console.log('시험지 방식 믿음성: 줄기 평균 길이', avg.toFixed(1), '묻는 말', rc.toFixed(2));
  return !(avg < 4 && rc < 0.3);
}

function findChainAnchors(pages, opts = {}) {
  let cands = pages.map((p) => resolveWild(pageCandidates(p.items || [], opts)));
  if (opts.ocr) cands = dropUnpaddedSingles(cands, opts);
  // (12/03 99%) 스캔본의 번호 표 쪽(쎈의 유형별 문제 번호표): 한 쪽에 네 자리 번호가 12개 넘게 네 세로줄 넘게 바둑판처럼 — 문제 쪽은 두 단
  cands = cands.map((c) => {
    const nums = c.filter((a) => a.n != null && !a.sub && a.four);
    if (!opts.ocr || nums.length < 12) return c;
    const xs = []; for (const a of nums.map((a) => a.x).sort((x, y) => x - y)) if (!xs.length || a - xs[xs.length - 1] > 0.04) xs.push(a);
    if (xs.length < 4) return c;
    // 다음 번호(n+1)가 대개 같은 줄 오른쪽에 있음 = 가로로 읽는 표 (문제 쪽은 아래로 이어짐 — 네 단짜리 연산 문제 쪽도)
    const byN = new Map(nums.map((a) => [a.n, a]));
    let pairs = 0, rows = 0;
    for (const a of nums) { const b = byN.get(a.n + 1); if (!b) continue; pairs++; if (Math.abs(b.y - a.y) < 0.006 && b.x > a.x) rows++; }
    if (pairs < 8 || rows < pairs * 0.6) return c;
    if (opts.dbg) console.log('번호 표 쪽 뺌', nums.length, '개', xs.length, '줄');
    return [];
  });
  const fourCount = cands.reduce((s, c) => s + c.filter((a) => a.four).length, 0);
  if (fourCount < 3) return anchorChain(pages, cands, opts);
  // 네 자리 번호("0021")를 쓰는 문제집이면 한두 자리 "2." 는 [보기] ㄱ.ㄴ.ㄷ.ㄹ. 을 잘못 읽은 것일 수 있어 빼고도 찾아 봄.
  // 둘 중 더 많이 이어지는 쪽으로 (본문 번호가 1, 2, 3… 인 교재에 "1011" 같은 숫자가 몇 개 섞인 경우는 전부 쪽)
  const onlyFour = anchorChain(pages, cands.map((c) => c.filter((a) => a.four)), opts);
  const all = anchorChain(pages, cands, opts);
  const n = (A) => A.reduce((s, l) => s + l.length, 0);
  return n(all) > n(onlyFour) * 1.1 ? all : onlyFour;
}

/**
 * 글자 인식: 한 자리 번호를 "01" 처럼 0 을 채워 쓰는 책이면, 0 없이 읽힌 한 자리 숫자("1." "2" …)는 문제 번호가 아님
 * — 개념 설명 제목 "1. 함수의 연속", 차례·구성 쪽의 숫자, 보기·그래프 속 숫자.
 * (인식이 0 을 놓친 진짜 번호 "8" 은 뒤에서 앞뒤 번호로 되살림 — ocrfix rescueWeak)
 */
function dropUnpaddedSingles(cands, opts) {
  const one = cands.flat().filter((a) => a.n != null && a.n < 10 && !a.sub && !a.labeled && !a.four);
  const z = one.filter((a) => a.z).length;
  if (z < 8 || z < one.length * 0.5) return cands;
  if (opts.dbg) console.log('0 을 채운 번호를 쓰는 책: 한 자리', one.length, '개 중 0 채움', z);
  return cands.map((l) => l.filter((a) => !(a.n != null && a.n < 10 && !a.z && !a.sub && !a.labeled && !a.four)));
}

const medH = (l) => { const h = l.map((a) => a.h).sort((x, y) => x - y); return h[h.length >> 1] || 0; };
const readingOrder = (a, b) => a.page - b.page || ordCmp(a, b);

/**
 * 시험지 방식: 문서 전체 후보에서 번호 줄기를 고름.
 *   ① 쪽별 후보를 읽는 차례로 한 줄로 (정답표 같은 촘촘한 목록은 뺌)
 *   ② 가장 긴 줄기 (chainOnce)
 *   ③ 줄기 밖에 남은 묶음 더하기 — 교재면 같은 모양의 다른 줄기, 아니면 끊긴 줄기
 *   ④ 글자 인식이면 보정 (ocrfix)
 *   ⑤ 쪽별로 다시 나눔
 */
function anchorChain(pages, cands, opts = {}) {
  const all = collectCandidates(pages, cands);
  if (!all.length) return pages.map(() => []);
  const chain = chainOnce(all, pages, opts);
  if (opts.ocr) dropFrontJunk(chain, pages, opts);
  // (12/02) 책 앞쪽(구성·특징 쪽)의 숫자 몇 개가 본문 1번 앞에 붙은 것: 5개 이하이고, 그 뒤가 1 로 다시 시작하며 쪽이 3쪽 넘게 떨어져 있고 본문이 30개 넘으면 뺌 (쎈 6쪽의 10~13)
  // (12/02) 딸린 번호가 거의 없는 문제집(쎈·일등급)에서 몇 개 잡힌 "1-1 · 1-2" 는 개념 쪽 소제목("01-1 함수의 극한") — 뺌
  if (opts.ocr && chain.length >= 40) {
    const subs = chain.filter((a) => a.sub);
    if (subs.length && subs.length < chain.length * 0.05) {
      if (opts.dbg) console.log('소제목으로 보고 뺌', subs.map((a) => (a.page + 1) + ':' + a.n + '-' + a.sub).join(' '));
      for (const a of subs) chain.splice(chain.indexOf(a), 1);
    }
  }
  if (opts.ocr && chain.length > 35) {
    const k = chain.findIndex((a, i) => i > 0 && a.n === 1 && !a.sub);
    if (k >= 1 && k <= 5 && chain[k].page - chain[k - 1].page >= 3 && !chain.slice(0, k).some((a) => a.sub || a.labeled || (a.n === 1 && k > 1))) {
      if (opts.dbg) console.log('앞쪽 숫자 뺌(본문 1번 앞)', chain.slice(0, k).map((a) => (a.page + 1) + ':' + a.n).join(' '));
      chain.splice(0, k);
    }
  }
  // (12/03 99%) 줄기 속 '다시 시작한' 짧은 토막(1 · 3 · 5 가 133·140·154쪽에 흩어짐 — 머리말 '1. 다항함수의', 풀이 속 '3)'·'5.')이
  //  그 쪽들을 차지해, 사이의 진짜 끊긴 줄기(266~292)를 못 붙였음 (Rebirth 27문제).
  //  1 씩 이어지지 않고(건너뜀) 3개 이하이며 쪽마다 아주 드문(한 번호에 4쪽 넘게) 토막은, 뒤 번호가 앞 번호보다 크거나(앞 줄기가 그대로 이어짐) 줄기 끝이면 뺌
  if (opts.ocr && chain.length >= 20) {
    chain.sort(readingOrder);
    const segs = []; let cur = [];
    for (const a of chain) { if (a.sub || a.n == null) { cur.push(a); continue; } const last = cur.filter((x) => !x.sub && x.n != null).pop(); if (last && a.n < last.n - 2) { segs.push(cur); cur = []; } cur.push(a); }
    if (cur.length) segs.push(cur);
    for (let k = 1; k < segs.length; k++) {
      const g = segs[k].filter((a) => !a.sub && a.n != null);
      if (!g.length || g.length > 3 || g.length !== segs[k].length) continue;
      const steps = g.slice(1).map((a, i) => a.n - g[i].n);
      if (g.length > 1 && steps.every((d) => d === 1)) continue;
      const span = g[g.length - 1].page - g[0].page + 1;
      if (g.length > 1 && span < g.length * 4) continue;
      const p = segs[k - 1].filter((a) => !a.sub && a.n != null).pop(), q = (segs[k + 1] || []).find((a) => !a.sub && a.n != null);
      if (q && !(p && q.n > p.n)) continue;
      if (g.length === 1 && q && q.n === g[0].n + 1) continue;
      if (opts.dbg) console.log('흩어진 다시 시작 토막 뺌', g.map((a) => (a.page + 1) + ':' + a.n).join(' '), '앞', p && p.n, '뒤', q && q.n);
      for (const a of g) chain.splice(chain.indexOf(a), 1);
    }
  }
  if (opts.dbg) console.log('mainH', medH(chain));
  // (교재 표시: "3-1" 딸린 문제나 "필수 문제" 표시가 여럿 있는 문서만 — 시험지는 번호가 한 줄기)
  const textbook = chain.filter((a) => a.sub || a.labeled).length >= 4;
  if (chain.length >= 6 && textbook) addSideRuns(chain, all, opts);
  else if (chain.length >= 6) addBrokenRuns(chain, all, opts);
  if (opts.ocr) {
    const bigN = bigNumberChain(pages, chain, opts);
    if (bigN) { chain.length = 0; chain.push(...bigN); }
    else { rescueWeak(pages, chain, opts); rescueByCodes(pages, chain, opts); inferSingles(pages, chain, opts); }
  }
  if (opts.ocr && chain.length >= 8) dropStrays(chain, opts);
  chain.sort(readingOrder);
  if (opts.ocr && !chain.some((a) => a.rescued && a.h >= 0.026)) dropLonelyTail(pages, chain, opts);
  // 한두 개뿐인 문서(문제 1~2개짜리)도 허용, 그 외엔 최소 2개 이상 이어진 것만
  const out = pages.map(() => []);
  for (const a of chain) out[a.page].push(a);
  for (const list of out) clusterX(list, 0.03);
  return out;
}

/**
 * 글자 인식: 앞뒤 번호는 이어지는데(앞 < 뒤, 차이 3 이하) 혼자 차례에서 벗어난 번호 (12/03 — 새 자료 100개의 스캔본)
 *  · 앞뒤와 한참 먼 번호(28 · 10 · 29, 51 · 1 · 52, 18 · 999 · 19) — 풀이 낙서·그림 속 숫자 → 뺌
 *  · 앞뒤 사이에 딱 하나 빈 자리인데 한 글자만 다르게 읽힌 번호(8 · "7" · 10) → 그 번호로
 * 번호가 1 부터 다시 시작하는 곳(51 · 1 · 2)은 뒤가 앞보다 작아 그대로. 그런 곳이 10% 넘으면 읽는 차례가 다른 책이라 안 건드림
 */
function fixOddSingles(A, opts) {
  const ord = [];
  A.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub && !a.label) ord.push({ p, a }); }));
  if (ord.length < 12) return A;
  ord.sort((u, v) => u.p - v.p || ordCmp(u.a, v.a));
  const drop = new Set(), fix = [];
  // (12/14) 같은 번호를 다음 쪽에 한 번 더 찍는 책(문제 쪽·이어지는 쪽에 같은 큰 번호 — 신선해: 5·5, 6·6, 9·9 …)에서는 앞과 같은 번호를 '잘못 읽은 다음 번호'로 고치지 않음 (6·6·8 의 둘째 6 이 7 로 바뀌었음)
  let twins = 0; for (let i = 1; i < ord.length; i++) if (ord[i].a.n === ord[i - 1].a.n && ord[i].p !== ord[i - 1].p) twins++;
  for (let i = 1; i + 1 < ord.length; i++) {
    const P = ord[i - 1].a, a = ord[i].a, Q = ord[i + 1].a;
    if (!(P.n < Q.n && Q.n - P.n <= 3) || (a.n > P.n && a.n < Q.n)) continue;
    if (twins >= 3 && !(globalThis.__X && globalThis.__X.tw) && ((a.n === P.n && ord[i].p !== ord[i - 1].p) || (a.n === Q.n && ord[i].p !== ord[i + 1].p))) continue; // (뒤와 같은 번호 = 두 번 찍힌 것의 앞쪽: 3 · [5] · 5 의 5 가 4 로 바뀌었음)
    if (Q.n - P.n === 2 && String(a.n).length === String(P.n + 1).length && [...String(a.n)].filter((ch, k) => ch !== String(P.n + 1)[k]).length === 1) fix.push([a, P.n + 1]);
    else if (Math.abs(a.n - P.n) > 3 && Math.abs(a.n - Q.n) > 3) {
      // 앞자리를 못 읽은 번호(21 · "2" · 24 ← 22): 빈 번호 중 끝자리가 같은 것으로
      const gap = []; for (let k = P.n + 1; k < Q.n; k++) gap.push(k);
      const k = gap.find((g) => String(g).endsWith(String(a.n)) && String(g).length > String(a.n).length);
      if (k != null) fix.push([a, k]); else drop.add(a);
    }
  }
  if (!drop.size && !fix.length) return A;
  if (drop.size + fix.length > ord.length * 0.1) return A;
  if (opts.dbg) console.log('차례 밖 번호', '뺌', [...drop].map((a) => a.n).join(' '), '고침', fix.map(([a, n]) => a.n + '→' + n).join(' '));
  for (const [a, n] of fix) a.n = n;
  return A.map((l) => l.filter((a) => !drop.has(a)));
}

/**
 * 글자 인식: 번호 세로줄에서 한참 안쪽에 혼자 떨어진 숫자 — 보기 "1)" "3)", 풀이 낙서 속 숫자 (12/03 학교 시험지 스캔).
 * 같은 반(왼쪽·오른쪽) 번호들의 가운데 자리보다 0.08 넘게(작은 글자면 0.05) 안쪽이고, 그 자리에 다른 번호가 거의 없고, 같은 번호가 줄기에 또 있을 때만 뺌
 * (세 단 책의 셋째 단처럼 번호가 여럿 모인 자리는 그대로)
 */
function dropStrays(chain, opts) {
  const mh = medH(chain);
  const med = [0, 1].map((hf) => { const v = chain.filter((a) => half(a) === hf && !a.sub && !a.labeled).map((a) => a.x).sort((x, y) => x - y); return v.length >= 3 ? v[v.length >> 1] : null; });
  const out = chain.filter((a) => {
    const m = med[half(a)];
    if (m == null || a.sub || a.labeled || a.four) return false;
    const off = a.x - m;
    if (!(off > 0.08 || (off > 0.05 && a.h < mh * 0.75))) return false;
    // 같은 번호가 줄기에 이미 있을 때만 (번호 자리가 들쭉날쭉한 N제·학습지의 진짜 번호는 하나뿐)
    return chain.some((b) => b !== a && b.n === a.n && !b.sub) && chain.filter((b) => b !== a && half(b) === half(a) && Math.abs(b.x - a.x) < 0.02).length <= 1;
  });
  if (!out.length || out.length > chain.length * 0.25) return;
  if (opts.dbg) console.log('세로줄 밖 숫자 뺌', out.map((a) => (a.page + 1) + ':' + a.n).join(' '));
  for (const a of out) chain.splice(chain.indexOf(a), 1);
}

/**
 * 글자 인식: 줄기 맨 앞의 짧은 토막(3개 이하)이 1 에서 시작하지 않고 본문과 쪽이 떨어져 있으면 차례·구성 쪽의 숫자 — 뺌.
 * (책 앞쪽 "구성과 특징"의 11 12 13, 차례의 08 09 가 본문 10 11 … 앞에 붙던 것)
 */
function dropFrontJunk(chain, pages, opts) {
  if (chain.length < 12) return;
  // 토막: 번호가 작아지거나 두 쪽 넘게 건너뛰기 전까지
  const runs = [];
  for (let k = 0; k < chain.length && runs.length < 5;) { let e = k + 1; while (e < chain.length && chain[e].n >= chain[e - 1].n && chain[e].page - chain[e - 1].page < 2) e++; runs.push([k, e]); k = e; }
  // 첫 본문 토막: 6개 이상이고 한 쪽에 여러 문제 (한 쪽 한 문제씩 띄엄띄엄 있는 책 — N제 — 은 본문 토막이 없어 건드리지 않음)
  const gappy = ([k, e]) => chain.slice(k + 1, e).filter((a, i) => a.n - chain[k + i].n !== 1).length >= 2;
  const dense = ([k, e]) => e - k >= 6 && e - k >= new Set(chain.slice(k, e).map((a) => a.page)).size * 2 && !(k === 0 && chain[k].n > 1 && gappy([k, e]) && (pages[chain[k].page].items || []).filter((o) => /^\s*\d{1,3}\s*$/.test(o.str)).length >= 8);
  const b = runs.findIndex(dense);
  if (b < 1) return;
  const front = runs.slice(0, b);
  // (12/03 99%) 차례 쪽의 쪽 번호 줄(102 103 104 105 107 108 111 — 건너뜀이 잦음)은 6개 넘어도 토막으로 봄 (올림포스 미적분Ⅰ: 7·102~111 이 본문 앞에 붙어 '빠짐' 100여 개로 보이던 것)
  if (front.some(([k, e]) => (e - k > 5 && !(e - k <= 15 && gappy([k, e]))) || chain[k].n <= 1 || chain.slice(k, e).some((a) => a.sub || a.labeled))) return;
  // 차례·구성 쪽은 숫자만 있는 칸이 잔뜩(8개 이상) — 그런 쪽의 토막만 뺌. 보통 문제 쪽의 105 106 107 (다음 단원 표지를 사이에 두고 108 로 이어짐)은 문제
  const listy = (pi) => (pages[pi].items || []).filter((o) => /^\s*\d{1,3}\s*$/.test(o.str)).length >= 8;
  if (!chain.slice(0, runs[b][0]).every((a) => listy(a.page))) return;
  const cut = runs[b][0];
  if (opts.dbg) console.log('앞쪽 숫자 뺌', chain.slice(0, cut).map((a) => (a.page + 1) + ':' + a.n).join(' '));
  chain.splice(0, cut);
}

/** ① 쪽별 후보 → 문서 전체 한 줄 (읽는 차례). 정답표처럼 한 단에 촘촘한 번호 목록은 문제가 아니라 뺌 */
function collectCandidates(pages, cands) {
  const all = [];
  pages.forEach((p, pi) => {
    const c = cands[pi].map((a) => ({ ...a }));
    clusterX(c);
    const byCol = new Map();
    for (const a of c) { if (!byCol.has(a.col)) byCol.set(a.col, []); byCol.get(a.col).push(a); }
    for (const list of byCol.values()) {
      list.sort((a, b) => a.y - b.y);
      let keep = list;
      if (list.length >= 6) {
        const gaps = list.slice(1).map((a, i) => a.y - list[i].y).sort((a, b) => a - b);
        if (gaps[gaps.length >> 1] < 0.035) {
          // (12/03) 촘촘한 까닭이 본문 속 작은 숫자(분수·식 조각)일 때 그 단의 진짜 번호(더 큰 글자 17·18)까지 통째로 버리던 것
          //  → 글자 크기 묶음마다 따로 봐서, 촘촘한 묶음만 버림
          const groups = [];
          for (const a of list.slice().sort((x, y) => x.h - y.h)) { const g = groups[groups.length - 1]; if (g && a.h <= g[0].h * 1.12) g.push(a); else groups.push([a]); }
          // (12/07 수능 영어 27·28번: 안내문 속 목록 '1. 2. 3.' 이 같은 단·같은 크기라 그 단의 진짜 번호까지 통째로 버렸음)
          //  → 촘촘한 묶음은 가로 자리(±0.012)로 한 번 더 나눠, 자리가 다른 몇 개(문제 번호 세로줄)는 남김
          const dense = (g) => { if (g.length < 6) return false; const s2 = g.slice().sort((x, y) => x.y - y.y), gp = s2.slice(1).map((a, i) => a.y - s2[i].y).sort((x, y) => x - y); return gp[gp.length >> 1] < 0.035; };
          const byX = (g) => { if (globalThis.__X && globalThis.__X.dx) return [g]; const out = []; for (const a of g.slice().sort((x, y) => x.x - y.x)) { const q = out[out.length - 1]; if (q && a.x - q[q.length - 1].x <= 0.012) q.push(a); else out.push([a]); } return out; };
          if (groups.length < 2 && byX(groups[0]).length < 2) continue;
          keep = groups.flatMap((g) => (dense(g) ? byX(g).filter((q) => q.length < g.length && !dense(q) && q.length <= 3) : [g])).flat().sort((a, b) => a.y - b.y);
        }
      }
      for (const a of keep) all.push({ ...a, page: pi });
    }
  });
  all.sort(readingOrder);
  all.forEach((a, i) => { a.firstOnPage = i === 0 || all[i - 1].page !== a.page; });
  // 그 쪽에서 점 붙은('35.') 첫 번호 — 앞에 지문 속 숫자·쪽 번호 같은 점 없는 후보가 있어도 (12/07 수능 국어 선택과목 첫 쪽: '[35～36]'·'24' 뒤의 '35.')
  { const seenDot = new Set(); for (const a of all) { a.firstDot = !!a.dot && !seenDot.has(a.page); if (a.dot) seenDot.add(a.page); } }
  return all;
}

/** ③-교재: 번호 줄기가 여럿 섞인 경우(개념 쪽 "필수 문제 1~5" 사이사이에 "개념 익히기 1~6").
 *  가장 긴 줄기 밖에 남은 것 중, 같은 모양(글자 크기·줄 맞춤)으로 1씩 커지며 3개 이상 이어지는 묶음도 문제로 */
function addSideRuns(chain, all, opts) {
  const used = new Set(chain);
  const near = (a) => chain.some((c) => c.page === a.page && Math.abs(c.y - a.y) < 0.02 && half(c) === half(a));
  const rest = all.filter((a) => !used.has(a) && !near(a));
  for (const g of strictRuns(rest)) {
    if (medH(g) < medH(chain) * 0.6) continue; // 수식 속 작은 숫자들
    // 한 쪽에 하나씩 흩어진 숫자(쪽 구석 표시 등)가 아니라, 적어도 한 쪽에 2개 이상 모인 묶음
    const per = new Map();
    for (const a of g) per.set(a.page, (per.get(a.page) || 0) + 1);
    if (Math.max(...per.values()) < 2) continue;
    if (opts.dbg) console.log('RUN', g.map((a) => (a.page + 1) + ':' + (a.label || a.n) + '@' + a.x.toFixed(2) + ',' + a.y.toFixed(2) + 'h' + a.h.toFixed(3) + (a.labeled ? 'L' : '')).join(' '));
    chain.push(...g);
  }
}

/** ③-끊긴 줄기: 가장 긴 줄기와 같은 모양(글자 크기·왼쪽 줄)으로 4개 이상 차례로 이어지는 묶음도 문제
 *  (문제집에서 개념 쪽을 사이에 두고 번호가 건너뛴 경우 — 056~062 … 072~115 — 앞 묶음을 버리지 않게) */
function addBrokenRuns(chain, all, opts) {
  const used = new Set(chain), mh = medH(chain);
  const xs = [0, 1].map((hf) => [...new Set(chain.filter((c) => half(c) === hf).map((c) => Math.round(c.x * 50) / 50))]);
  const lined = (a) => xs[half(a)].some((x) => Math.abs(x - a.x) < 0.035);
  const rest = all.filter((a) => !used.has(a) && !a.sub && a.h >= mh * 0.8 && a.h <= mh * 1.25 && lined(a) && !chain.some((c) => c.page === a.page && half(c) === half(a) && Math.abs(c.y - a.y) < 0.02));
  const B = [];
  for (const g of strictRuns(rest)) {
    // (단원이 바뀌어 01 부터 다시 시작하는 묶음은 3개여도 — 줄기보다 뒤쪽 쪽에서)
    if (g.length < 4 && !(opts.ocr && g.length === 3 && g[0].n === 1 && g[0].page > Math.max(...chain.map((c) => c.page)))) continue;
    const pg = new Set(g.map((a) => a.page));
    if (chain.some((c) => pg.has(c.page))) continue; // 가장 긴 줄기가 이미 있는 쪽의 다른 번호(보기·풀이 속 숫자)는 건드리지 않음
    if (opts.dbg) console.log('끊긴 줄기', g.map((a) => (a.page + 1) + ':' + a.n).join(' '));
    chain.push(...g); B.push(...g);
  }
  // 끊긴 줄기 사이에 글자 인식이 한두 번호를 놓쳐 끊어진 번호(45 · 47 48 · 49)를 이어 붙임
  for (let more = B.length > 0, guard = 0; more && guard < 60; guard++) {
    more = false;
    for (const a of rest) {
      if (B.includes(a) || B.some((c) => c.n === a.n) || chain.some((c) => !B.includes(c) && c.page === a.page)) continue;
      const lo = B.filter((c) => c.n < a.n).sort((p, q) => q.n - p.n)[0], hi = B.filter((c) => c.n > a.n).sort((p, q) => p.n - q.n)[0];
      if (!((lo && a.n - lo.n <= 3) || (hi && hi.n - a.n <= 3))) continue;
      if ((lo && lo.page > a.page) || (hi && hi.page < a.page) || (lo && a.page - lo.page > 1 && !(hi && hi.page - a.page <= 1))) continue;
      chain.push(a); B.push(a); more = true;
    }
  }
}

/** 같은 모양(글자 크기·왼쪽 줄)으로 번호가 1씩(또는 3 → 3-1) 커지며 3개 이상 이어지는 묶음들 */
function strictRuns(rest) {
  const runs = [];
  const left = rest.slice();
  for (let guard = 0; guard < 200 && left.length >= 3; guard++) {
    const N = left.length;
    const best = new Array(N).fill(1), prev = new Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      const b = left[i];
      for (let j = Math.max(0, i - 80); j < i; j++) {
        const a = left[j];
        const step = a.n === b.n ? (b.sub || 0) === (a.sub || 0) + 1 : (b.sub || 0) <= 1 && b.n - a.n === 1;
        if (!step || b.page - a.page > 1) continue;
        if (b.page === a.page && half(a) === half(b) && b.y - a.y < 0.03) continue;
        const hr = b.h / a.h;
        if (hr > 1.25 || hr < 0.8) continue;
        if (half(a) === half(b) && Math.abs(a.x - b.x) > 0.05) continue;
        if (best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; }
      }
    }
    let end = 0;
    for (let i = 1; i < N; i++) if (best[i] > best[end]) end = i;
    if (best[end] < 3) break;
    const g = [];
    for (let i = end; i >= 0; i = prev[i]) g.push(left[i]);
    runs.push(g.reverse());
    const gs = new Set(g);
    for (let i = left.length - 1; i >= 0; i--) if (gs.has(left[i])) left.splice(i, 1);
  }
  return runs;
}

/** 읽는 순서로 정렬된 후보 all 에서 번호가 이어지는 가장 긴 줄기 */
function chainOnce(all, pages, opts) {
  const N = all.length;
  const best = new Array(N).fill(1), prev = new Array(N).fill(-1), score = new Array(N).fill(0), seg = new Array(N).fill(1), segN = all.map((a) => a.n);
  const pageFirstN = {}; for (const a of all) if (a.firstOnPage) pageFirstN[a.page] = a.n; // 쪽마다 맨 앞 번호
  // 선택과목 쪽: 위쪽에 '(확률과 통계)·(미적분)·(기하)' 또는 '선택과목' 머리말
  const elective = (pages || []).map((p) => (p.items || []).some((o) => o.y < 0.16 && /선택\s*과목|\(\s*(확률과\s*통계|미적분|기하)\s*\)|영역\s*\(?\s*(확률과\s*통계|미적분|기하)/.test(o.str)));
  for (let i = 0; i < N; i++) {
    for (let j = Math.max(0, i - 400); j < i; j++) {
      const sa = all[j].sub || 0, sb = all[i].sub || 0;
      // 3 → 3-1 → 3-2 → 4 (딸린 문제), 3-1 → 4-1 (4 를 못 찾은 경우)
      const d = all[i].n === all[j].n ? (sb === sa + 1 ? 1 : 0) : sb <= 1 ? all[i].n - all[j].n : 0;
      // 다시 1부터: 다음 페이지에서, 앞 묶음이 3문제 이상일 때만 (표지의 "1." 같은 것과 안 이어지게)
      // 선택과목처럼 새 쪽 첫 번호가 앞보다 작게 다시 시작(23~)하는 것도: 그 쪽 맨 앞 번호이고 앞 묶음이 3문제 이상일 때
      // (줄기가 이미 길면 2문제짜리 묶음 — "1등급 도전 01·02" — 뒤에서도 다시 시작할 수 있음)
      const restart = all[i].page > all[j].page && (seg[j] >= 3 || (seg[j] >= 2 && best[j] >= 8)) && !all[i].sub && (all[i].n === 1 || (all[j].n - all[i].n >= 4 && (all[i].firstOnPage || (!opts.ocr && all[i].firstDot && !(globalThis.__X && globalThis.__X.fd))) && all[i].n >= 2 && all[i].n >= all[j].n * 0.5)
        // 글자 인식: 새 단원의 "01" 을 못 읽어 "02" 부터 보이는 책(드릴) — 앞 묶음 번호와 같은 자리·같은 크기의 0 채운 02 면 다시 시작 (1 은 inferSingles 가 채움)
        || (opts.ocr && all[i].n === 2 && all[i].z && all[i].firstOnPage && seg[j] >= 5 && Math.abs(all[i].x - all[j].x) < 0.02 && all[i].h / all[j].h > 0.8 && all[i].h / all[j].h < 1.25)
        // (12/03 99%) 선택과목 둘째·셋째 쪽: 앞 묶음(확통 28·29)이 시작한 번호로 그 쪽 맨 앞에서 다시 (미적분 28·29, 기하 28·29) — 앞 묶음이 짧아도
        || (elective[all[i].page] && all[i].firstOnPage && all[i].n >= 2 && all[i].n === pageFirstN[all[j].page] && all[i].n < all[j].n && all[j].n - all[i].n <= 3 && seg[j] >= 2 && best[j] >= 8));
      // 스캔본: 쪽이 빠지거나 같은 쪽이 두 번 든 파일(스캔 실수)은 번호가 4~12 건너뜀 → 다음 쪽의 같은 세로줄·같은 크기 번호면 이어 줌
      const hr0 = all[i].h / all[j].h;
      const skip = !restart && opts.ocr && d >= 4 && d <= 12 && !sa && !sb && all[i].page > all[j].page && all[i].page - all[j].page <= 2 && seg[j] >= 3
        && hr0 > 0.75 && hr0 < 1.33 && all.some((a, k) => k <= j && k > j - 12 && Math.abs(a.x - all[i].x) < 0.02) && !!all[i].z === !!all[j].z;
      // (12/03 99%) 네 자리 번호(0154 → 0161)는 그 자체로 믿을 만함: 사이 쪽 번호를 못 읽었어도(쎈 기본 다잡기 쪽 다음) 글자 크기와 상관없이 이어 줌
      const skip4 = !restart && !skip && d >= 4 && d <= 30 && all[i].four && all[j].four && !sa && !sb && all[i].page > all[j].page && all[i].page - all[j].page <= 3;
      if (!((d >= 1 && d <= 3) || restart || skip || skip4)) continue;
      // 스캔본에서 점도 0 도 없는 맨 숫자 "1" 로 다시 시작하려면 앞 묶음 번호들과 같은 세로줄에 있어야 (손글씨 "1" 이 새 묶음이 되지 않게)
      if (restart && opts.ocr && all[i].n === 1 && !all[i].dot && !all[i].z && !all[i].labeled && !all[i].four) {
        let ok = false;
        for (let k = j, c = 0; k >= 0 && c < 20 && !ok; k = prev[k], c++) ok = Math.abs(all[k].x - all[i].x) < 0.03;
        if (!ok) continue;
      }
      // (12/07 수능 스캔 흉내: 마지막 쪽 자료 상자의 목록 '1. 2. 3.'(번호 줄에서 0.03 넘게 안쪽)으로 다시 시작해 17~20 을 밀어냄)
      //  글자 인식: 점 붙은 '1.' 이라도 앞 줄기 번호들(20개)과 같은 단에서 가로 자리가 0.015 넘게 다르면 다시 시작이 아님 (같은 단 번호가 줄기에 있을 때만 따짐)
      if (restart && opts.ocr && !(globalThis.__X && globalThis.__X.rso) && all[i].n === 1 && all[i].dot && !all[i].z && !all[i].labeled && !all[i].four) {
        let seen = 0, ok = false;
        for (let k = j, c = 0; k >= 0 && c < 20 && !ok; k = prev[k], c++) if (half(all[k]) === half(all[i])) { seen++; ok = Math.abs(all[k].x - all[i].x) < 0.015; } // (목록은 번호 줄에서 0.02~0.03 안쪽 — 0.015 넘게 다르면 다른 자리)
        // (자리만 다르다고 막으면 단원 첫 쪽 꼴이 다른 문제집의 1번을 잃음 — 관문 d4n/00076·det3/00049) 바로 아래(0.04 안) 같은 자리에 '2' 가 붙어 있는 목록 꼴일 때만
        const listy = all.some((b) => b.page === all[i].page && b.n === 2 && Math.abs(b.x - all[i].x) < 0.012 && b.y - all[i].y > 0.004 && b.y - all[i].y < 0.04);
        // 그리고 앞 줄기는 띄엄띄엄(같은 단 번호 사이가 대개 0.08 넘음)일 때만 — 한 줄짜리 문제가 촘촘한 연산 문제집(관문 d4n/00033)은 촘촘한 게 정상
        const gaps = []; for (let k = j, c = 0; k >= 0 && prev[k] >= 0 && c < 20; k = prev[k], c++) { const q = prev[k]; if (all[q].page === all[k].page && half(all[q]) === half(all[k])) gaps.push(all[k].y - all[q].y); }
        gaps.sort((x, y) => x - y);
        if (seen >= 3 && !ok && listy && gaps.length >= 4 && gaps[gaps.length >> 1] >= 0.08) continue;
      }
      // (12/03) 글자 PDF 도: 맨 숫자 "1" 로 다시 시작하려면 앞 묶음과 같은 세로줄이거나 같은 크기의 그 쪽 첫 번호여야 (분수 "1/4" 의 1 이 새 묶음이 되어 22번을 밀어내던 것)
      if (restart && !opts.ocr && all[i].n === 1 && !all[i].labeled && !all[i].sub) {
        let ok = all[i].firstOnPage && hr0 > 0.9 && hr0 < 1.15;
        // (12/07 수능 직업탐구 마지막 쪽: 자료 상자 목록 '1. 2.'(번호 줄에서 0.024 안쪽, 더 작은 글씨)로 다시 시작해 17~20 을 밀어냄 → 글자 PDF 는 자리가 정확하니 ±0.012, 크기도 비슷해야)
        const rx = globalThis.__X && globalThis.__X.rx ? 0.03 : 0.012;
        for (let k = j, c = 0; k >= 0 && c < 20 && !ok; k = prev[k], c++) ok = Math.abs(all[k].x - all[i].x) < rx || (Math.abs(all[k].x - all[i].x) < 0.03 && all[i].h / all[k].h > 0.85 && all[i].h / all[k].h < 1.18);
        if (!ok) continue;
      }
      // 글자 크기가 너무 다르면 다른 종류의 번호
      // (글자 인식 결과는 줄 높이가 수식 따라 들쭉날쭉해서 넉넉히)
      const hr = all[i].h / all[j].h;
      // (새 묶음이 1부터 다시 시작할 때는 번호 모양이 바뀌어도 됨: 개념 문제 → 개념 익히기 연습 문제 등)
      const hk = restart ? 1.2 : 1;
      if (!skip4 && (opts.ocr ? hr < 0.4 / hk || hr > 2.5 * hk : hr < 0.7 / hk || hr > 1.43 * hk)) continue;
      const s = score[j] + (d === 1 ? 3 : restart ? 1 : skip ? 0 : 2) + (all[i].page === all[j].page ? 1 : 0) + (Math.abs(all[i].x - all[j].x) < 0.02 ? 1 : 0) + (hr > 0.8 && hr < 1.25 ? 1 : 0); // 글자 크기가 비슷하면 같은 종류 번호
      if (best[j] + 1 > best[i] || (best[j] + 1 === best[i] && s > score[i])) { best[i] = best[j] + 1; prev[i] = j; score[i] = s; seg[i] = restart ? 1 : seg[j] + 1; segN[i] = restart ? all[i].n : segN[j]; }
    }
  }
  if (opts.trace) for (let i = 0; i < N; i++) if (all[i].page >= opts.trace[0] && all[i].page <= opts.trace[1]) console.log('T', all[i].page + 1, all[i].label || all[i].n, 'best', best[i], 'score', score[i], 'prev', prev[i] >= 0 ? (all[prev[i]].page + 1) + ':' + (all[prev[i]].label || all[prev[i]].n) : '-');
  let end = 0;
  for (let i = 1; i < N; i++) if (best[i] > best[end] || (best[i] === best[end] && score[i] > score[end])) end = i;
  const chain = [];
  for (let i = end; i >= 0; i = prev[i]) chain.push(all[i]);
  return chain.reverse();
}

/**
 * 글자로 문제를 못 찾는 문서인가? (전부 스캔본이거나, 표지만 글자고 본문은 스캔한 학교 시험지 등)
 * pages: [{items}], textAnchors: findProblemAnchors 결과
 */
/** 쪽마다 똑같이 찍힌 글(필기 앱 워터마크 "This Document has been modified with Flexcil…", 스캔 앱 꼬리말)을 뺀 글자 수 */
export function realTextCounts(pages) {
  const seen = new Map();
  for (const p of pages) for (const s of new Set((p.items || []).map((o) => o.str.trim()).filter(Boolean))) seen.set(s, (seen.get(s) || 0) + 1);
  const lim = Math.max(3, pages.length * 0.5);
  return pages.map((p) => (p.items || []).filter((o) => o.str.trim() && !(pages.length >= 4 && seen.get(o.str.trim()) >= lim && o.str.trim().length >= 6)).length);
}

/** (12/07) 이 쪽의 글자층이 깨졌나 — 글자 대응표가 틀려 한글이 한자·낯선 글자·사용자 영역 글자로 나오는 쪽 (한글이 5% 밑이고 그런 글자가 30% 넘음, 50자 넘을 때) */
export function pageGarbled(items) {
  let all = 0, bad = 0, han = 0, ko = 0, non = 0;
  for (const o of items || []) for (const ch of String(o.str)) { if (ch === ' ') continue; all++; const c = ch.codePointAt(0); if (c >= 128) non++; if (c < 32 || (c >= 0xe000 && c <= 0xf8ff) || c === 0xfffd) bad++; else if ((c >= 0x3400 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0x1100 && c <= 0x11ff) || (c >= 0x0800 && c <= 0x2fff && !(c >= 0x2000 && c <= 0x22ff) && !(c >= 0x2460 && c <= 0x25ff)) || (c >= 0x0180 && c <= 0x036f) || (c >= 0x0500 && c <= 0x07ff)) han++; else if (c >= 0xac00 && c <= 0xd7a3) ko++; }
  if (all < 50 || ko >= all * 0.05) return false;
  // 낯선 글자가 전체의 30% 넘거나, (본문이 로마자인 외국어 문제지) 로마자 아닌 글자의 60% 넘게가 낯선 글자(30자 넘게)
  return han + bad > all * 0.3 || (han + bad >= 30 && han + bad > non * 0.6);
}

export function needsScan(pages, textAnchors) {
  const real = realTextCounts(pages);
  const empty = real.filter((c) => c < 1).length;
  if (empty === pages.length) return true;
  const found = textAnchors ? textAnchors.reduce((s, a) => s + a.length, 0) : 0;
  // (12/07 검정고시 정답표 문서) 글자로 읽힌 쪽의 절반 넘게가 정답표면 스캔본이 아니라 문제가 없는 문서 — 글자 인식으로 다시 읽지 않음
  if (found < 3 && !(globalThis.__X && globalThis.__X.nsa) && pages.filter((p) => (p.items || []).length >= 8 && isAnswerPage(p.items)).length >= pages.length / 2) return false;
  if (found < 3 && empty >= pages.length / 2) return true;
  // (12/03 수학문제지 100) 글꼴에 글자 대응표가 없어 글자층이 전부 깨진 PDF ('\u0001\u0001 …' · 사용자 영역 글자): 번호를 못 찾았고 글자의 절반 넘게가 깨진 것
  if (found < 3) {
    let all = 0, bad = 0, han = 0, ko = 0;
    for (const p of pages) for (const o of p.items || []) for (const ch of o.str) { if (ch === ' ') continue; all++; const c = ch.codePointAt(0); if (c < 32 || (c >= 0xe000 && c <= 0xf8ff) || c === 0xfffd) bad++; else if ((c >= 0x3400 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0x1100 && c <= 0x11ff) || (c >= 0x0800 && c <= 0x2fff && !(c >= 0x2000 && c <= 0x22ff) && !(c >= 0x2460 && c <= 0x25ff)) || (c >= 0x0180 && c <= 0x036f) || (c >= 0x0500 && c <= 0x07ff)) han++; else if (c >= 0xac00 && c <= 0xd7a3) ko++; }
    if (all >= 50 && bad > all * 0.5) return true;
    // (12/07 수능 옛 문제지) 글자 대응표가 틀려 한글이 뜻 없는 한자·낯선 글자로 나오는 PDF ('寥枩畅樉甹…'): 한글이 거의 없고(5% 밑) 절반 넘게가 한자·낯선 글자
    if (all >= 50 && ko < all * 0.05 && han + bad > all * 0.3) return true;
  }
  // (12/03 수학문제지 100 · 수분감) 스캐너가 넣은 엉터리 글자층: 한글을 영문 조각으로 읽어 넣음('2006qfEE' ← 2006학년도) — 글자는 많은데 한글이 거의 없고
  // 번호도 쪽 수에 비해 드묾(쪽당 0.8개 미만) → 글자 인식으로. (영어로만 된 문서도 글자 인식은 잘 읽으므로 손해는 시간뿐)
  if (pages.length >= 4) {
    let letters = 0, ko = 0, tok = 0, odd = 0;
    for (const p of pages) for (const o of p.items || []) {
      for (const ch of o.str) { if (/[가-힣]/.test(ch)) { ko++; letters++; } else if (/[A-Za-z]/.test(ch)) letters++; }
      for (const w of o.str.split(/\s+/)) {
        if (w.length < 3 || !/[A-Za-z]/.test(w)) continue;
        tok++;
        // 낱말 같지 않은 조각: 글자 사이 숫자·기호('2ozoL1', 'zJ4E', 'Tt^.lOl') 또는 소문자 뒤 대문자('qfEE', 'tiEllR')
        if (/[A-Za-z][0-9@^|{}<>*+=#$%&\\][A-Za-z0-9]|[0-9][A-Za-z]+[0-9]|[a-z][A-Z]/.test(w)) odd++;
      }
    }
    if (letters >= pages.length * 100 && ko < letters * 0.03 && (found < pages.length * 0.8 || (tok >= 100 && odd > tok * 0.3))) return true;
  }
  // (12/03) 쪽마다 쪽번호·워터마크 한두 조각만 글자인 스캔본 ("1 / 8", 내려받은 사람 표시): 번호를 못 찾았고 거의 모든 쪽이 30자 미만
  // (12/03 수학문제지 100) 쪽마다 되풀이되는 표시('STLTH_879682_MARK', '879682' 여러 번)는 빼고 셈
  { const rep = new Map(); for (const p of pages) for (const t of new Set((p.items || []).map((o) => o.str.trim()).filter(Boolean))) rep.set(t, (rep.get(t) || 0) + 1);
    const lim = Math.max(3, pages.length * 0.5);
    const ch = pages.map((p) => (p.items || []).reduce((t, o) => { const x = o.str.trim(); return t + (pages.length >= 4 && (rep.get(x) || 0) >= lim ? 0 : x.length); }, 0));
    if (found < 3 && ch.filter((c) => c < 30).length >= pages.length * 0.8) return true; }
  // (12/03) 스캔본에 다른 프로그램이 넣은 엉성한 글자층(낱말·낱자 조각, 번호가 깨짐 — 'DAY|01|□|세|두|양수'): 번호를 못 찾았고 6쪽 이상이며 조각 대부분이 두 글자 이하
  if (found < 3 && pages.length >= 6 && pages.filter((p) => isAnswerPage(p.items || [])).length < pages.length * 0.2) { // (정답만 있는 문서는 짧은 조각이 많은 것이 당연)
    const sh = pages.map((p) => { const it = (p.items || []).filter((o) => o.str.trim()); return it.length >= 20 ? it.filter((o) => o.str.trim().length <= 2).length / it.length : -1; }).filter((v) => v >= 0).sort((a, b) => a - b);
    if (sh.length >= pages.length * 0.5 && sh[sh.length >> 1] > 0.5) return true;
  }
  // 인쇄된 글은 그림이고 글자층엔 필기 앱이 손글씨를 읽어 넣은 것만 있는 스캔본 (필기한 교재를 내보낸 PDF):
  // 어느 쪽에도 글이 제대로 없음 — 빈 쪽이 많고, 쪽마다 글자 수가 적고(70% 이상이 150자 미만), 400자 넘는 쪽이 하나도 없음
  const chars = pages.map((p) => (p.items || []).reduce((t, o) => t + o.str.trim().length, 0));
  // (머리말만 글자인 교재 — 쪽마다 글자가 조금씩 다 있음 — 는 지금 길이 더 잘 찾아서 그대로: 빈 쪽이 30% 이상일 때만)
  return pages.length >= 4 && empty >= pages.length * 0.3 && chars.filter((c) => c < 150).length >= pages.length * 0.7 && !chars.some((c) => c >= 400);
}

/**
 * (12/06) 번호만 그림인 글자 PDF 인가 (N티켓·4전 준비: 문제 글은 글자인데 번호는 색 배지 그림 'DAY 01 / 03'·'실전문제 04').
 * 글자는 넉넉한데(조각 8개 넘게) 번호를 못 찾은 쪽 가운데 '[4점]·구하시오·값은?' 같은 묻는 말이 있는 쪽이 많으면(6쪽 넘고 글자 쪽의 1/4 넘게) 그렇다고 봄.
 * 이런 책은 글자로 찾은 번호가 표·식 속 숫자뿐이라, 쪽을 글자 인식으로 다시 읽어야 함 (scanread.mjs)
 */
const Q_CUE = /\[\s*\d(\.\d)?\s*점\s*\]|구하시오|구하여라|고르시오|값은\s*\?|것은\s*\?/;
export function imageNumberBook(texts, anchors) {
  let tp = 0, ch = 0;
  texts.forEach((t, i) => {
    const it = t.items || []; if (it.length < 8) return;
    tp++;
    if (!(anchors[i] || []).length && it.some((o) => Q_CUE.test(o.str))) ch++;
  });
  return ch >= Math.max(6, tp * 0.25);
}
/** 글자 인식으로 다시 읽은 결과(mixed·a2)를 쓸 만한가: 번호 여섯 넘게, 번호 뒤에 묻는 말이 대부분(60%)이고 글자로 찾은 것보다 뚜렷이 나음 */
export function betterByCue(texts, anchors, mixed, a2) {
  const n2 = a2.reduce((s, l) => s + l.length, 0);
  if (n2 < 6) return false;
  const c1 = anchors.some((l) => l.length) ? cueRate(texts, anchors) : 0, c2 = cueRate(mixed, a2);
  return c2 >= 0.6 && c2 >= c1 + 0.3;
}

/**
 * (12/06) 쪽 머리의 단원 번호('CHAPTER 01' 의 01 이 쪽마다 같은 자리에): 맨 위(y<0.08)의 숫자만 있는 조각이 같은 자리(x ±0.015)에 여섯 번 넘게 나오고,
 * 그 절반 넘게가 앞뒤 두 쪽 안에 같은 값으로 또 나오면 머리말 번호 → 그 띠(y ±0.012, x ±0.06)의 숫자 조각을 후보에서 뺌.
 * (문제 번호는 쪽이 바뀌면 값이 바뀜. 4전 준비: 머리 번호 9·10 이 문제 번호 줄에 끼어 뒤 번호가 하나씩 밀렸음)
 */
function dropRunningHeads(pages, opts) {
  const isNum = (o) => /^\s*0?\d{1,2}\s*$/.test(String(o.str)) && o.y < 0.08;
  const tops = []; pages.forEach((pg, p) => (pg.items || []).forEach((o) => { if (isNum(o)) tops.push({ p, o, v: parseInt(o.str, 10) }); }));
  if (tops.length < 6) return pages;
  const bands = [];
  for (const t of tops) {
    if (bands.some((b) => Math.abs(b.x - t.o.x) < 0.015 && Math.abs(b.y - t.o.y) < 0.012)) continue;
    const g = tops.filter((u) => Math.abs(u.o.x - t.o.x) < 0.015 && Math.abs(u.o.y - t.o.y) < 0.012);
    if (g.length < 6) continue;
    const rep = g.filter((u) => g.some((w) => w !== u && w.v === u.v && Math.abs(w.p - u.p) <= 2 && w.p !== u.p)).length;
    if (rep >= g.length * 0.5) bands.push({ x: t.o.x, y: t.o.y });
  }
  if (!bands.length) return pages;
  if (opts.dbg) console.log('쪽 머리 번호 띠', JSON.stringify(bands));
  const inBand = (o) => isNum(o) && bands.some((b) => Math.abs(b.y - o.y) < 0.012 && Math.abs(b.x - o.x) < 0.06);
  return pages.map((pg) => ((pg.items || []).some(inBand) ? { ...pg, items: pg.items.filter((o) => !inBand(o)) } : pg));
}
