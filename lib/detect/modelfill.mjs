// (12/13) 번호 찾기 모델(numdet 5판)로 빈칸 채우기 — 규칙 길이 놓친 번호만, 차례에 딱 맞을 때만 넣음
//  12/09 fill.mjs · linerule.mjs (TB3000 numdet/) 를 그대로 옮긴 것. 눈 확인 59권에서 211개 되살림·엉뚱 0, 처음 보는 자료 1,949쪽에서 17개·엉뚱 0 (12/13)
//  흐름: ① 번호 차례에 구멍이 걸친 쪽·번호 없는 쪽만 모델로 후보 상자 → ② 상자 글자 읽기(같은 수로 두 번 넘게 읽힌 것만)
//        → ③ 앞뒤 번호 사이에 들어맞고 번호 세로줄 근처인 것 → ④ 그 줄·아래 칸을 읽어 제목·정답표·글자 크기로 거름
//  기기 일(모델·글자 읽기)은 io 로 받음: io.detect(p) → [[x0,y0,x1,y1,conf]…] (쪽 좌표 0~1, 센 것부터), io.read(p, boxes, 'box'|'line'|'below') → 상자마다 [읽힌 글자…]

const TH = 0.5, MAXGAP = 6, WIN = 2, SUP = 2, INFER_C = +(globalThis.__INFER_C || 0.9), RESTART_MAX = 4;
const half = (a) => (a.x > 0.45 ? 1 : 0);
const ord = (o) => o.p * 10 + half(o) * 2 + o.y; // 쪽·단·높이
const r4 = (v) => +v.toFixed(4);
const near = (d, a) => r4(a.x) >= d[0] - 0.03 && r4(a.x) <= d[2] + 0.03 && r4(a.y) >= d[1] - 0.02 && r4(a.y) <= d[3] + 0.02;
const key = (p, n) => `${p}:${n}`;
const numbered = (l) => (l || []).filter((a) => a.n != null);

/** 찾은 번호를 읽는 차례로 */
function flatOf(A) {
  const flat = [];
  A.forEach((l, p) => (l || []).filter((a) => a.n != null && !a.sub).sort((a, b) => half(a) - half(b) || a.y - b.y)
    .forEach((a) => flat.push({ p, n: a.n, x: a.x, y: a.y, label: a.label && /[A-Z]/.test(a.label) ? a.label : undefined })));
  return flat;
}

/** 모델을 돌릴 쪽: 번호가 0개인데 앞 2쪽 안에 번호 쪽이 있는 쪽 + 번호 차례에 구멍(앞뒤 차이 2~6)이 걸친 쪽 */
export function gapPages(A) {
  const flat = flatOf(A), elig = new Set(), ap = [...new Set(flat.map((a) => a.p))];
  for (let p = 0; p < A.length; p++) if (!numbered(A[p]).length && ap.some((q) => p > q && p - q <= WIN)) elig.add(p);
  for (let i = 1; i < flat.length; i++) { const a = flat[i - 1], b = flat[i]; if (b.n - a.n > 1 && b.n - a.n <= MAXGAP) for (let p = a.p; p <= b.p; p++) elig.add(p); }
  // (12/13) 맨 끝 번호가 있는 쪽: 마지막 번호 하나가 빠지면 '구멍'으로 안 보임(뒤 번호가 없어서) — 그 쪽 한 쪽만 더 봄 (넣는 조건은 그대로: 앞 번호+1 일 때만)
  if (flat.length >= 3) elig.add(flat[flat.length - 1].p);
  // (12/14) 번호가 2~4 로 다시 시작하는 곳(새 묶음의 1 번을 못 읽음 — 신선해 '필수' 첫 문제): 그 쪽과 바로 앞 쪽
  const before = new Set(elig);
  for (let i = 0; i < flat.length; i++) { const a = flat[i - 1], b = flat[i]; if (b.n >= 2 && b.n <= RESTART_MAX && (!a || b.n < a.n)) { elig.add(b.p); if (b.p > 0 && (!a || a.p < b.p)) elig.add(b.p - 1); } }
  const out = [...elig].sort((a, b) => a - b);
  out.restartOnly = new Set(out.filter((p) => !before.has(p))); // 이 쪽들에서는 '새 묶음의 빠진 첫 번호'만 넣음 (앞 번호+1 은 안 넣음 — 개뿔유형 70쪽에 6 이 잘못 들어갔음)
  return out;
}

/** 글자를 읽을 후보 상자: 믿음 0.5 넘고, 이미 찾은 번호 자리가 아닌 것 (io.read 'box' 에 이 차례 그대로 넘김) */
export function candBoxes(A, p, dets) {
  const an = numbered(A[p]);
  return (dets || []).filter((d) => d[4] >= TH && !an.some((a) => near(d, a)));
}

// 읽힌 글자들 → 같은 수로 두 번 넘게 읽힌 수. 짧은 번호꼴(0B·O1·I2)은 헷갈리는 글자를 숫자로
const CONF = { O: '0', o: '0', D: '0', Q: '0', B: '8', I: '1', l: '1', '|': '1', S: '5', Z: '2', G: '6', T: '7' };
function nums(ss) {
  const s = new Map();
  for (let t of ss) {
    t = String(t).replace(/^[~^]/, '').trim();
    if (/^[0-9OoDQBIl|SZGT]{1,3}[.)]?$/.test(t) && /\d/.test(t)) t = t.replace(/[OoDQBIl|SZGT]/g, (c) => CONF[c]);
    const m = t.replace(/\s+/g, ' ').match(/^\D{0,6}?(\d{1,4})(?!\d)/);
    if (m) s.set(+m[1], (s.get(+m[1]) || 0) + 1);
  }
  const r = [...s].filter(([, c]) => c >= SUP).map(([n]) => n); r.sup = s; return r;
}

// ── 줄 글자로 '문제 번호 아님' 가르기 (linerule.mjs) ──
const TITLE_END = /(정의|성질|원리|법칙|정리|공식|조건|이유|활용|계산|표준화|평균|분산|분포|극대|극소|판정|방법|관계|개념|종류|순열|조합|연산|미분|적분|극한|확률|하기|미분법|그래프|최대와 최소|최댓값과 최솟값|추정|의 수|기댓값|삼각형|일반항|중항|넓이|실수배|해설|풀이|정답|답안|목차|차례)$/;
const HEAD_END = /(해석|정의|성질|원리|법칙|정리|공식|개념|미분|적분|극한|확률|순열|조합|미분법|적분법|그래프|활용)$/;
const STEM = /대하여|에 대한 |일 때|그림과 같이|다음|구하|시오|[?=]|것은|있다|이다|한다|이고|이며|라 하자|만족/;
export function lineReject(ss, n) {
  const s = String((ss || [])[0] || '').trim();
  if (!s) return null;
  // (12/13) 줄이 번호만이고 바로 다음 조각이 단원 제목('09' + '함수해석' — 개념 쪽 머리띠): 처음 보는 자료 78개 중 하나뿐인 엉뚱. '해설'·'풀이' 꼬리표가 붙은 진짜 번호는 그대로
  if (/^[~^]?\(?\d{1,4}\)?[.)]?$/.test(s) && ss.length > 1) { const u = String(ss[1]).trim(); if (/^[가-힣]{2,8}$/.test(u) && HEAD_END.test(u)) return '단원 제목'; }
  if (/^\d{1,3}\s*\/\s*\d{1,3}$/.test(s)) return '쪽 번호(n/m)';
  if (/^[①-⑳❶-❿➀-➉]/.test(s) || /^\(\d{1,2}\)/.test(s)) return '동그라미·괄호 제목';
  const m = /^[~^]?(\(?\d{1,4}\)?)\s*([.)]?)\s*(.*)$/.exec(s);
  if (!m) return null;
  if (n != null && +m[1].replace(/[()]/g, '') !== +n) return null; // 줄 첫 조각이 이 번호로 시작할 때만 봄
  const rest = m[3].trim();
  if (/^[가-힣]/.test(rest) && !m[2] && !/\s/.test(s.slice(m[1].length, m[1].length + 1))) return '숫자에 붙은 말'; // '2가 구간' · '6번 삭제'
  if (/^[A-Za-z]/.test(rest) && !m[2] && s[m[1].length] !== ' ') return '숫자에 붙은 글자';
  const t = rest.replace(/\s*[(（][^)）]{0,8}[)）]\s*$/, '').trim();
  if (t.length >= 2 && t.length <= 26 && /^[가-힣]/.test(t) && TITLE_END.test(t) && !STEM.test(t)) return '제목';
  // '3. 독립시행의 확률 = P(A∩B)/P(A)' 꼴: 제목 뒤에 정의식이 붙은 개념 노트 줄
  const eq = t.search(/[=⇒→]/);
  if (eq >= 2) { const left = t.slice(0, eq).trim(); if (left.length <= 26 && /^[가-힣]/.test(left) && TITLE_END.test(left) && !/대하여|일 때|구하|시오|\?|것은|라 하자|만족/.test(left)) return '제목+식'; }
  return null;
}
// 잘못 읽은 것으로 볼 만큼 가까운 수: 같거나, 두 자리 넘는 수에서 한 글자만 다르거나(11 ↔ 17 — 한 자리 수는 어느 수와도 한 글자 차이라 뺌), 앞자리를 놓친 것(12 → 2)
const offBy1 = (v, want) => { const a = String(v), b = String(want); if (a === b) return true; if (a.length === b.length) return a.length >= 2 && [...a].filter((ch, i) => ch !== b[i]).length === 1; return b.length === a.length + 1 && b.endsWith(a); };
// (문제 머리의 출처 줄 '2014년 7월 교육청 모의고사' '2018학년도 수능' 도 문제 글 — 신선해 125쪽 11)
const ASKS = /구하|하시오|하여라|값은|것은|인가|\?|옳은|고르|보이|증명|\[\s*\d(?:\.\d)?\s*점\s*\]|대하여|일\s*때|라\s*할\s*때|만족|\d{4}\s*(?:학년도|년)|모의고사|수능|평가원|교육청|학력평가/;
// 글자 크기: 이 자료에서 앱 번호와 겹친 모델 상자 높이의 가운데값과 너무 다르면 번호 아님 (기준 상자 20개 넘을 때만)
function sizeReject(h, ref) { if (!ref || ref.n < 20) return null; const r = h / ref.med; return r < 0.7 ? '작은 글씨' : r > 1.8 ? '큰 글씨(단원 번호)' : null; }

// 이 후보 자리에 번호가 들어갈 수 있나 (글자를 읽기 전에 아는 것만): fillPass 의 '앞뒤 번호 사이'·'번호 세로줄' 조건과 같음
function canFill(flat, xs, p, d) {
  const o = { p, x: d[0], y: d[1] }, o2 = ord(o);
  let prev = null, next = null; for (const a of flat) { if (ord(a) < o2) prev = a; else { next = a; break; } }
  if (prev && next && next.n > prev.n && next.n - prev.n <= 1) return false; // 바로 이어진 두 번호 사이
  return xs.filter((x) => Math.abs(x - o.x) <= 0.035).length >= 3 || xs.length < 6;
}

/**
 * 채우기 한 번. C: Map(쪽 → 모델 후보), OC: Map(쪽 → candBoxes 차례의 읽힌 글자), LINES: null(거름 없이 — 줄을 읽을 후보 고르기) 또는 Map('p:n' → { L, B })
 * → { adds: [{ p, n, x, y, c, h, sup, box, label }], rej: [['p:n', 까닭]] }
 */
export function fillPass(A, C, OC, LINES = null, opt = {}) {
  const flat = flatOf(A);
  const found = new Set(flat.map((a) => key(a.p, a.n)));
  const all = [];
  for (let p = 0; p < A.length; p++) {
    const c = C.get(p), oc = OC.get(p); if (!c || !oc) continue;
    const cs = candBoxes(A, p, c);
    cs.forEach((d, i) => {
      const cx = (d[0] + d[2]) / 2, cy = (d[1] + d[3]) / 2;
      if (cs.some((e, j) => j < i && cx >= e[0] - 0.01 && cx <= e[2] + 0.01 && cy >= e[1] - 0.01 && cy <= e[3] + 0.01)) return; // 더 센 후보 상자 안
      all.push({ p, x: d[0], y: d[1], c: d[4], h: d[3] - d[1], box: d.slice(0, 4), ns: nums(oc[i] || []) });
    });
  }
  const gp = gapPages(A), elig = new Set(gp), restartOnly = gp.restartOnly || new Set();
  for (let i = all.length - 1; i >= 0; i--) if (!elig.has(all[i].p)) all.splice(i, 1);
  all.sort((a, b) => ord(a) - ord(b));
  const xs = flat.map((a) => a.x);
  // 거름 기준: 앱 번호와 겹친 모델 상자의 높이·겹치는 비율
  let ref = null, agree = 1, nAn = 0;
  const ansPage = new Set();
  if (LINES) {
    const hs = [];
    for (let p = 0; p < A.length; p++) {
      const c = C.get(p), an = numbered(A[p]);
      if (opt.anchorCountAll) nAn += an.length; // (대조용) 12/11 자동 정답표 검증 때처럼 모든 쪽의 번호를 셈
      if (!c) continue;
      if (!opt.anchorCountAll) nAn += an.length;
      for (const d of c) if (d[4] >= 0.5 && an.some((a) => near(d, a))) hs.push(d[3] - d[1]);
    }
    hs.sort((a, b) => a - b); ref = { med: hs[hs.length >> 1], n: hs.length }; agree = nAn ? hs.length / nAn : 0;
    for (const [k, o] of LINES) if ((o.B || []).some((s) => /정답|^답\b|^답\s*[①-⑤]/.test(s))) ansPage.add(+k.split(':')[0]);
  }
  const adds = [], rej = [];
  // (12/14) 빈칸마다 번호 세로줄 자리에 있는 후보 수 — '읽히지는 않지만 자리가 뚜렷한 후보'를 차례로 넣을 때 씀 (아래 inferred)
  const colOf = (o) => xs.filter((x) => Math.abs(x - o.x) <= 0.035).length >= 3 || xs.length < 6;
  const gapKey = (o) => { const o2 = ord(o); let pv = null, nx = null; for (const a of flat0) { if (ord(a) < o2) pv = a; else { nx = a; break; } } return pv && nx ? key(pv.p, pv.n) + '>' + key(nx.p, nx.n) : null; };
  const flat0 = flat.slice();
  // 이름표 번호('09-17' 'K15-13') 책은 차례만으로 번호를 알 수 없음 — 차례로 넣기 안 함
  const allA = A.flat().filter((a) => a && a.n != null && !a.sub), labelDoc = allA.filter((a) => a.label).length > allA.length * 0.2;
  // 한 칸 빈 자리의 번호: '앞p:n>뒤p:n' 에서 앞 n + 1
  const wantOf = (g) => +g.split('>')[0].split(':')[1] + 1;
  //  후보 갈래: '가깝게 읽힘'(두 번 넘게 읽힌 수가 모두 빠진 번호와 한 글자 차이 — 11 을 '17' 로) · '못 읽음'(두 번 넘게 읽힌 수가 없음).
  //  다른 수로 뚜렷이 읽힌 후보(쪽 머리의 'THEME 4' 상자 등)는 경쟁 후보가 아님
  const singles = (o) => [...(o.ns.sup || new Map()).keys()];
  const kindOf = (o, want) => (o.ns.length ? (o.ns.every((v) => offBy1(v, want)) ? 'near' : null) : (singles(o).every((v) => offBy1(v, want)) ? 'unread' : null));
  const inGapN = new Map(), inGapU = new Map();
  if (!opt.noInfer && !globalThis.__NOINFER) for (const o of all) { if (!colOf(o) || o.c < 0.5) continue; const g = gapKey(o); if (!g) continue; const k = kindOf(o, wantOf(g)); if (k === 'near') inGapN.set(g, (inGapN.get(g) || 0) + 1); else if (k === 'unread') inGapU.set(g, (inGapU.get(g) || 0) + 1); }
  for (const o of all) {
    const p = o.p, o2 = ord(o);
    let prev = null, next = null; for (const a of flat) { if (ord(a) < o2) prev = a; else { next = a; break; } }
    const restart = next && prev && next.n <= prev.n;
    // 앞뒤 번호 사이 빈칸에 맞는 수만 (다음 번호가 새로 시작하면 앞 번호+1 만)
    //  (12/14) 다음 번호가 2~4 로 다시 시작하면 그 앞(같은 쪽·바로 앞 쪽)의 1 ~ 다음 번호-1 도 맞음 — 새 묶음의 빠진 첫 번호
    const newSet = !globalThis.__NONEWSET && next && next.n >= 2 && next.n <= RESTART_MAX && (!prev || next.n < prev.n) && p >= next.p - 1;
    const fits = (n) => !found.has(key(p, n)) && ((newSet && n >= 1 && n < next.n)
      || (!restartOnly.has(p) && (prev ? n > prev.n && n - prev.n <= MAXGAP : n <= MAXGAP) && (next && !restart ? n < next.n : n === (prev ? prev.n + 1 : 1))));
    // 번호 세로줄: 이 자료에서 찾은 번호들의 x 자리(3번 넘게 나온 곳) 근처여야 함
    const colOk = xs.filter((x) => Math.abs(x - o.x) <= 0.035).length >= 3 || xs.length < 6;
    const ok = colOk ? o.ns.filter(fits) : [];
    const tr = opt.trace ? { p, x: +o.x.toFixed(3), y: +o.y.toFixed(3), c: o.c, sup: o.ns.sup ? [...o.ns.sup] : [], prev: prev ? [prev.p, prev.n] : null, next: next ? [next.p, next.n] : null, restart: !!restart, colOk, ok } : null;
    if (tr) opt.trace.push(tr);
    // (12/14) 글자는 못 읽었지만(연한 번호·손글씨에 가린 번호) 모델이 아주 뚜렷하게 번호 자리라고 본 후보: 앞뒤 번호 사이에 빠진 번호가 딱 하나이고
    //  그 빈칸의 번호 세로줄 후보도 이것 하나뿐이면 그 번호로 넣음 (신선해 11 · 12 사이). 줄 거름(제목·정답 쪽·크기)은 그대로 거침
    const inferred = !opt.noInfer && !globalThis.__NOINFER && !ok.length && colOk && o.c >= INFER_C && prev && next && !restart && next.n - prev.n === 2 && !found.has(key(p, prev.n + 1))
      && (p === prev.p || p === next.p || (p > prev.p && p < next.p)) && (() => {
        const g = gapKey(o), k = kindOf(o, prev.n + 1), nN = inGapN.get(g) || 0, nU = inGapU.get(g) || 0;
        return k === 'unread' && nN + nU === 1 && !labelDoc; // 못 읽은 후보가 경쟁 후보 없이 하나일 때만. (가깝게 읽힌 후보 — '24.' 를 14 로, '28-1' 을 29 로 — 는 그림으로 보니 틀림: 안 넣음)
      })();
    if (inferred) ok.push(prev.n + 1);
    if (ok.length !== 1) continue;
    const n = ok[0], sup = o.ns.sup ? o.ns.sup.get(n) : 0;
    if (LINES) {
      const li = LINES.get(key(p, n)), Ls = (li && li.L) || [], first = String(Ls[0] || '').trim();
      const m = /^[~^]?\(?0*(\d{1,4})\)?\s*[.)]?(\s|$)/.exec(first); const starts = !!m && +m[1] === n;
      const dupRight = (A[p] || []).some((a) => a.n != null && Math.abs(a.y - o.y) < 0.015 && o.x > a.x && o.x - a.x < 0.12);
      const why = !li ? '줄 못 읽음' : lineReject(Ls, n) || sizeReject(o.h, ref) || (ansPage.has(p) ? '정답 쪽' : null)
        || (nAn >= 20 && agree < 0.3 ? '모델이 이 자료 번호꼴을 모름' : null) || (/^\(?\d+\.\d/.test(first) ? '소수점꼴' : null)
        || (!(starts || inferred || (sup >= 4 && o.c >= 0.9)) ? '줄 첫머리가 번호 아님' : null) || (dupRight ? '같은 줄 번호 오른쪽' : null)
        // 차례로 넣는 번호(글자 못 읽음)는 그 줄·아래 줄에 문제 글('…구하시오' '…값은?' '…에 대하여' '[4점]')이 있어야
        // 차례로 넣는 번호는 더 깐깐히: 이 자료의 번호 상자와 크기가 비슷해야 하고(기준 5개부터), 모델이 이 자료 번호의 절반은 알아봤어야 함 (큰 제목 'Analysis'·돌아간 쪽에 넣던 것)
        || (inferred && ref && ref.n >= 5 && (o.h / ref.med < 0.7 || o.h / ref.med > 1.6) ? '차례로 넣기: 크기 다름' : null)
        || (inferred && nAn >= 8 && agree < 0.5 ? '차례로 넣기: 모델이 이 자료 번호를 잘 모름' : null)
        || (inferred && !starts && !ASKS.test([...Ls, ...((li && li.B) || [])].join(' ')) ? '문제 글이 안 보임' : null);
      if (why) { rej.push([key(p, n), why]); if (tr) { tr.why = why; tr.line = Ls.slice(0, 2); } continue; }
    }
    found.add(key(p, n));
    // 앞 번호에 이름표(J05-09)가 있으면 같은 꼴(J05-10)로
    const lab0 = prev && prev.label && /^(.*?)(\d+)$/.exec(prev.label);
    const label = lab0 ? lab0[1] + String(n).padStart(lab0[2].length, '0') : undefined;
    adds.push({ p, n, x: o.x, y: o.y, c: o.c, h: o.h, sup, box: o.box, label, ...(inferred ? { inferred: 1 } : {}) });
    if (tr) { tr.add = n; if (inferred) tr.inferred = 1; }
    flat.push({ p, n, x: o.x, y: o.y, label }); flat.sort((a, b) => ord(a) - ord(b));
  }
  return { adds, rej };
}

/**
 * 모델로 빈칸 채우기. A: 쪽마다 번호 목록(규칙 길 결과). 돌려주는 값: { anchors, added, pages, why }
 *  opt.budgetMs: 모델·글자 읽기에 쓸 시간(넘으면 읽은 데까지만), opt.progress(i, n): 진행 알림, opt.alive(): false 면 그만둠
 *  넣는 번호에는 model:1 · guessed:1 (화면에서 '확인 필요'로 보여 줌)
 */
export async function modelFill(A, io, opt = {}) {
  const out = { anchors: A, added: [], pages: 0, why: '' };
  if (!A || !io || !io.detect || !io.read) return out;
  // (12/13) 규칙 길이 '짐작'으로 메운 번호(guessed·filled)는 찾은 것으로 치지 않음 — 짐작이 차례를 메워 버리면 모델이 볼 빈칸이 안 남고,
  //  짐작한 자리가 틀렸을 때(bench200 엉뚱 21개 중 다수) 고칠 길이 없음. 모델이 그 번호를 찾으면 짐작을 그것으로 바꾸고, 못 찾으면 짐작 그대로 둠
  const A0 = A;
  const soft = (a) => !!(a.guessed || a.filled);
  if (!opt.keepGuess && A.some((l) => (l || []).some(soft))) { const H = A.map((l) => (l || []).filter((a) => !soft(a))); for (const k of Object.keys(A)) if (!/^\d+$/.test(k)) H[k] = A[k]; A = H; }
  // (12/13) 번호가 없는 쪽인데 앞쪽 끝 번호와 뒤쪽 첫 번호가 바로 이어지면(…7 | 빈 쪽 | 8…) 들어갈 수가 없음 → 모델도 안 돌림 (결과 같음)
  const flatP = flatOf(A);
  const noRoom = (p) => { if (numbered(A[p]).length) return false; let prev = null, next = null; for (const a of flatP) { if (a.p < p) prev = a; else if (a.p > p) { next = a; break; } } return !!(prev && next && next.n > prev.n && next.n - prev.n <= 1); };
  const pages = gapPages(A).filter((p) => !noRoom(p));
  if (!pages.length) { out.why = '빈칸 없음'; return out; }
  const t0 = Date.now(), over = () => (opt.budgetMs ? Date.now() - t0 > opt.budgetMs : false), alive = () => (opt.alive ? opt.alive() : true);
  const C = new Map(), OC = new Map();
  const flat0 = flatOf(A), xs0 = flat0.map((a) => a.x);
  for (let i = 0; i < pages.length; i++) {
    if (!alive()) { out.why = '그만둠'; return out; }
    if (over()) { out.why = '시간 넘김'; break; }
    const p = pages[i];
    if (opt.progress) opt.progress(i, pages.length);
    const d = await io.detect(p); if (!d) continue;
    C.set(p, d);
    const cs = candBoxes(A, p, d);
    // (12/13) 읽어 봐야 못 넣을 후보는 읽지 않음: 앞뒤 번호가 이미 이어져 있거나(사이에 들어갈 수가 없음) 번호 세로줄에서 벗어난 것 — 결과는 같고 시간만 줄어듦(bench200 에서 넣는 것 없이 쓰던 시간이 대부분 이것)
    const want = cs.filter((b) => canFill(flat0, xs0, p, b));
    if (want.length) { const r = await io.read(p, want.map((b) => b.slice(0, 4)), 'box'); if (r) { const m = new Map(want.map((b, k) => [b, r[k] || []])); OC.set(p, cs.map((b) => m.get(b) || [])); } }
    out.read = (out.read || 0) + want.length; out.skipped = (out.skipped || 0) + cs.length - want.length;
  }
  out.pages = C.size;
  if (!OC.size) return out;
  // 거름 없이 한 번 → 넣을 만한 후보의 줄·아래 칸을 읽음 → 거름 넣어 다시
  if (opt.trace) out.trace = { pages: [...C.keys()], cands: [...OC].map(([p, r]) => [p, r.length]), first: [], fin: [] };
  const first = fillPass(A, C, OC, null, opt.trace ? { trace: out.trace.first } : {});
  if (!first.adds.length) return out;
  // (넣을 만한 후보가 있을 때만 — 없으면 기준 쪽을 더 돌릴 까닭이 없음)
  // 거름의 기준(이 자료 번호의 글자 높이)은 '앱 번호와 겹친 모델 상자'가 20개는 넘어야 섬 → 빈칸 쪽만으로 모자라면 번호 있는 쪽을 고르게 몇 쪽 더 돌림
  //  (빈칸 쪽만 보면 눈 확인 59권에서 큰 단원 번호·작은 글씨 엉뚱 3개가 들어감 — 12/13 대조)
  const REF_N = opt.refN || 60, REF_PAGES = opt.refPages || 24;
  const overlap = () => { let n = 0; for (const [p, c] of C) { const an = numbered(A[p]); for (const d of c) if (d[4] >= 0.5 && an.some((a) => near(d, a))) n++; } return n; };
  if (overlap() < REF_N) {
    const rest = []; for (let p = 0; p < A.length; p++) if (!C.has(p) && numbered(A[p]).length) rest.push(p);
    const m = Math.min(rest.length, REF_PAGES), pick = [...new Set(Array.from({ length: m }, (_, k) => rest[Math.floor(k * rest.length / m)]))];
    for (const p of pick) {
      if (!alive()) { out.why = '그만둠'; return out; }
      const d = await io.detect(p); if (d) C.set(p, d);
      if (overlap() >= REF_N) break;
    }
  }
  const by = new Map(); for (const a of first.adds) { if (!by.has(a.p)) by.set(a.p, []); by.get(a.p).push(a); }
  const LINES = new Map();
  for (const [p, as] of by) {
    if (!alive()) { out.why = '그만둠'; return out; }
    const boxes = as.map((a) => a.box);
    const L = await io.read(p, boxes, 'line'), B = await io.read(p, boxes, 'below');
    if (!L) continue; // 줄을 못 읽으면 그 후보는 안 넣음
    as.forEach((a, i) => LINES.set(key(a.p, a.n), { L: L[i] || [], B: (B && B[i]) || [] }));
  }
  const fin = fillPass(A, C, OC, LINES, opt.trace ? { ...opt, trace: out.trace.fin } : opt);
  out.rej = fin.rej;
  if (!fin.adds.length) return out;
  const A2 = A0.map((l) => (l || []).slice());
  out.replaced = 0;
  for (const a of fin.adds) {
    // 같은 번호의 짐작이 그 쪽·앞뒤 쪽에 있으면 뺌 (모델이 찾은 자리로 바꿈)
    for (let q = Math.max(0, a.p - 1); q <= Math.min(A2.length - 1, a.p + 1); q++) { const n0 = A2[q].length; A2[q] = A2[q].filter((s) => !(soft(s) && !s.sub && s.n === a.n)); out.replaced += n0 - A2[q].length; }
    A2[a.p].push({ n: a.n, sub: 0, x: +a.x.toFixed(3), y: +a.y.toFixed(3), f: 0, ...(a.label ? { label: a.label } : {}), model: 1, guessed: 1 });
    out.added.push([a.p, a.n]);
  }
  for (const p of new Set(fin.adds.map((a) => a.p))) A2[p].sort((a, b) => half(a) - half(b) || a.y - b.y);
  // 배열에 붙어 있던 딸린 값(banned 등)은 그대로
  for (const k of Object.keys(A0)) if (!/^\d+$/.test(k)) A2[k] = A0[k];
  out.anchors = A2;
  return out;
}
