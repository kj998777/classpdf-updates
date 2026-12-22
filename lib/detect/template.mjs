// (12/03 99% 2단계) 번호 틀: 줄기(이어지는 번호)가 정해진 뒤, 자료 안의 번호 자리·크기를 배워
//  ① 틀린 증거가 뚜렷한 번호를 빼고 ② 줄기 사이 빈칸(빠진 번호)을 그 자리·크기의 조각에서 채움.
//  줄기를 고른 뒤에 하므로 줄기 고르기는 흔들지 않음 (후보 단계에서 빼면 줄기가 통째로 바뀌는 자료가 있었음)
import { half, ordCmp, pageCandidates } from './candidates.mjs';

const X = () => globalThis.__X || {};
let TEXTPDF = false; // 이번 판이 글자 PDF 인지 (isHeading 의 아랫줄 규칙용)
const sameLine = (o, it, k = 0.7) => Math.abs(o.y + o.h / 2 - (it.y + it.h / 2)) < Math.max(o.h, it.h) * k;
const itemOf = (items, a) => items.find((o) => Math.abs(o.x - a.x) < 0.004 && Math.abs(o.y - a.y) < 0.004);
const bkey = (p, o) => p + ':' + (+o.x).toFixed(3) + ':' + (+o.y).toFixed(3);
const med = (v) => (v.length ? v.slice().sort((x, y) => x - y)[v.length >> 1] : null);

/** 틀린 증거가 뚜렷한 번호인가 (번호 조각 it, 같은 쪽 조각들 items) */
function badAnchor(it, a, items) {
  const s = String(it.str).trim();
  const bare = /^0?\d{1,3}$/.test(s);
  const line = items.filter((o) => sameLine(o, it)).sort((p, q) => p.x - q.x), i = line.indexOf(it);
  const rest = s.replace(/^\s*0?\d{1,3}\s*[.)]?\s*/, '');
  const next = rest || (line[i + 1] ? String(line[i + 1].str).trim() : '');
  // 쪽 아래 꼬리말 '05 통계적 추정 75'(단원 번호·단원 이름·쪽 번호)
  if (!X().ft && a.y > 0.86 && /^\d{1,2}\s+[가-힣][가-힣\s·]{1,15}\s+\d{1,3}$/.test(s)) return 'footer';
  if (!X().frag && /^\d+\)\s*[ivxⅰ-ⅹ]+\)/i.test(s)) return 'fragment'; // '2) i)의 경우'
  // 식 조각: '01(0)=2.5…'(f(0)=…), '2.m'(sin 2.m 의 2), 숫자 나열 '7) 13.5.7.9…', 보기 '1) ㄱ'
  if (!X().frag && (/^\d+\s*\(\d*\)\s*=/.test(s) || (/^\d\.[a-z]/.test(s) && s.length <= 4) || /^\d+\)\s*\d+[.,]\d/.test(s) || /^\d+\)\s*[ㄱ-ㅎ](\s|$|[,.])/.test(s))) return 'fragment';
  // 아주 큰 숫자(쪽 높이의 7% 넘음 — 단원 표지 '02')
  if (!X().huge && /^0?\d{1,2}$/.test(s) && (a.h || it.h) > 0.07) return 'huge';
  // 쪽 가운데 큰 번호 하나(단원 표지 '1')
  if (!X().bigc && /^0?\d{1,2}$/.test(s) && (a.h || it.h) > 0.03 && Math.abs(it.x + (it.w || 0) / 2 - 0.5) < 0.08) return 'chapter';
  // 아주 작은 글씨(높이 0.0065 밑 — 웹 화면 갈무리의 목록 번호 등)
  if (!X().tiny && (a.h || it.h) > 0 && (a.h || it.h) < 0.0065) return 'tiny';
  // 모의고사 해설 '1. [출제의도] #지수함수의 뜻' · 해설 '24. 답②'
  if (!X().sm && /^\[?\s*출제\s*의도|^답\s*[①-⑤]/.test(next)) return 'solutionMark';
  // 제목꼴 번호 ('1. 연속함수의 성질' · '9. 적분' · '01 순열과 조합, 이항정리')
  if (!X().hd && isHeading(it, items)) return 'heading';
  // 선지 줄에서 ① 이 안 읽혀 '18' 만 남음: 바로 오른쪽 조각이 '② 21'
  const r1 = line[i + 1];
  //  (0 채운 '0139' 는 번호, 바로 붙은 '15 ③'(해설의 번호+답)은 번호 — 선지 값과 다음 동그라미 사이엔 틈이 있음, 줄에 동그라미가 둘 이상)
  const gap1 = r1 ? r1.x - (it.x + (it.w || 0)) : 1;
  const circ = line.filter((o) => /[①②③④⑤]/.test(o.str)).length;
  if (!X().cr && bare && !/^0/.test(s) && r1 && /^\s*[②③④⑤]/.test(r1.str) && gap1 > 0.015 && gap1 < 0.2 && circ >= 2) return 'choiceRow';
  // 정답표 한 줄 '1 343 2 60 3 321 4 125': 옆이 답(숫자)이고 그 옆이 다음(앞) 번호
  if (!X().ar && bare) {
    const isN = (o, n) => !!o && new RegExp('^\\s*0?' + n + '\\s*[.)]?\\s*$').test(o.str);
    const val = (o) => !!o && /^\s*[-+]?\d+(\.\d+)?\s*$/.test(o.str) && Math.abs(o.h / it.h - 1) < 0.3 && Math.abs(o.y - it.y) < it.h * 0.5;
    if ((val(line[i + 1]) && isN(line[i + 2], a.n + 1)) || (val(line[i - 1]) && isN(line[i - 2], a.n - 1))) return 'answerRow';
  }
  return null;
}

const YEAR = /^\s*([1-9]\d?|[|Il])\s*((?:19|20)\d\d)\s*학년도/;
/** 빈칸 채우기: 조각이 번호 m 으로 읽히는가 (틀 자리·크기는 따로 봄) */
function readsAs(it, m) {
  const s = String(it.str);
  const y = YEAR.exec(s);
  if (y) return (/\d/.test(y[1]) ? parseInt(y[1], 10) : 1) === m;
  if (!new RegExp('^\\s*0{0,2}' + m + '(?:\\s*[.)]|\\s+\\S|\\s*$)').test(s)) {
    // (12/07 수능 스캔 흉내) 글자 인식이 숫자를 닮은 글자로 읽은 번호: '34.' → 'S4.' · '6.' → 'b.' — 점이 붙고 바로 뒤가 글일 때만 (채우기는 번호 줄 자리·빈 번호일 때만 부름)
    if (TEXTPDF || X().conf) return false;
    const C = { 0: 'OoD', 1: 'lI|i', 2: 'Zz', 3: 'S', 5: 'Ss', 6: 'bG', 8: 'B', 9: 'gq' };
    const pat = String(m).split('').map((d) => '[' + d + (C[d] || '') + ']').join('');
    const mm = new RegExp('^\\s*(' + pat + ')\\s*\\.\\s*(\\S?)').exec(s);
    return !!mm && mm[1] !== String(m) && (String(m).length === 1 || /\d/.test(mm[1])) && /^[가-힣A-Za-z(<\[]?$/.test(mm[2]) && s.trim().length >= 2;
  }
  // 번호 뒤가 숫자로 시작하면 식일 수 있음 — 바로 이어 한글 문장이면 번호 ('12 1학년 학생 2명' · '19 1층에서' · '9 2 이상의 자연수')
  const after = s.replace(new RegExp('^\\s*0{0,2}' + m + '\\s*[.)]?\\s*'), '');
  return !/^\d/.test(after) || /^[\d,.\s]{1,10}[가-힣]/.test(after);
}

/** 묶음 첫 번호 채우기는 위쪽 경계가 없어 더 엄하게: 0 채운 꼴('02')은 뒤 번호도 같은 꼴일 때, 아니면 번호 뒤가 한글 문장(제목 같은 짧은 이름·식 빼고) */
function headOk(o, hiIt) {
  const s = String(o.str).trim();
  if (/^0\d$/.test(s)) return !!hiIt && /^\s*0\d\b/.test(hiIt.str);
  const t = s.replace(/^\d{1,2}\s*[.)]?\s*/, '');
  if (YEAR.test(s)) return true;
  if (!/[가-힣]{2}/.test(t) || /^[-+=<>≤≥(A-Za-z]/.test(t)) return false;
  return t.length >= 12 && !/^[가-힣\s·•,()?]{1,22}$/.test(t);
}

export function templatePass(pages, A, opts = {}) {
  TEXTPDF = !opts.ocr;
  // 틀이 뺀 번호 자리 — 뒤의 채우기 단계가 같은 조각을 다시 번호로 넣지 않게
  opts = { ...opts, banned: new Set() };
  const out = templatePass0(pages, A, opts);
  // 글자로 읽은 번호로 다 채운 뒤에 남은 빈 칸만 칸 자리로
  const res = lastDrop(pages, opts.ocr && !X().off ? slotFill(pages, out, opts) : out, opts);
  // 틀이 번호가 아니라고 뺀 자리들 — 뒤의 '띠 다시 읽기'(scanread)가 같은 글자를 다시 번호로 넣지 않게 알려 줌 (12/06: 제목 '4. 샌드위치 정리'·보기 ㄱ 이 다시 들어왔음)
  res.banned = [...opts.banned].map((k) => { const [p, x, y] = k.split(':').map(Number); return { p, x, y }; });
  return res;
}

function templatePass0(pages, A, opts = {}) {
  if (X().off) return A;
  const items = (p) => pages[p]?.items || [];
  // 개념 목록 '1. 같은 확률분포 / 2. 분산의 계산 / 3. …' · 단원 요약 '1. 극대극소 2. 최대최소 …': 한 쪽에서 같은 왼쪽 자리에 셋 넘게
  //  촘촘히(줄 사이 0.08 안) 늘어선 번호가 모두 짧은 이름(한글 이름만, 식·숫자·묻는 말 없음) → 문제가 아니라 목록
  if (!X().li) A = A.map((l, p) => {
    const its = items(p);
    const nm = l.map((a) => { if (a.sub || a.n == null || a.code) return null; const it = itemOf(its, a); if (!it) return null; const t = String(it.str).trim().replace(/^0?\d{1,2}\s*[.)]?\s*/, ''); return /^[가-힣][가-힣\s·•,()?N축A-Za-z+]{1,22}$/.test(t) && !/\d|[=<>]|구하|은\?|는\?|값|하시오|일 때/.test(t) ? it : null; });
    const drop = new Set();
    for (let i = 0; i < l.length; i++) {
      if (!nm[i]) continue;
      let j = i; while (j + 1 < l.length && nm[j + 1] && l[j + 1].n === l[j].n + 1 && Math.abs(l[j + 1].x - l[j].x) < 0.015 && l[j + 1].y - l[j].y > 0 && l[j + 1].y - l[j].y < 0.09) j++;
      if (j - i >= 2) for (let k = i; k <= j; k++) drop.add(l[k]);
      i = j;
    }
    for (const a of drop) opts.banned?.add(bkey(p, a));
    if (drop.size && opts.dbg) console.log('틀: 목록 뺌 p' + (p + 1), [...drop].map((a) => a.n).join(','));
    return drop.size ? l.filter((a) => !drop.has(a)) : l;
  });
  // ① 빼기
  let dropped = 0; const droppedN = new Set();
  // (12/07 수능 수리 '20. 로그부등식' + 아래 식: 한 낱말 뒤가 식이라 제목 꼴) 글자 PDF 에서, 읽는 차례로 바로 앞·뒤가 n-1·n+1 번(둘 다 멀쩡한 번호)인 번호는 제목이 아님
  //  — 개념 정리의 제목 '1. … 2. … 3. …' 은 앞뒤도 함께 제목이라 그대로 빠짐
  const keepHead = new Set();
  if (!opts.ocr && !X().kh) {
    const fl = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) { const it = itemOf(items(p), a); fl.push({ a, why: it ? badAnchor(it, a, items(p)) : null }); } }));
    fl.forEach((f, i) => { const pv = fl[i - 1], nx = fl[i + 1]; if (f.why === 'heading' && pv && nx && !pv.why && !nx.why && pv.a.n === f.a.n - 1 && nx.a.n === f.a.n + 1) keepHead.add(f.a); });
  }
  A = A.map((l, p) => l.filter((a) => {
    if (a.sub || a.n == null || a.code) return true;
    const it = itemOf(items(p), a); if (!it) return true;
    let why = keepHead.has(a) ? null : badAnchor(it, a, items(p));
    // (관문 d4n/00022: 해설 쪽에 혼자 잡힌 '12' — 바로 아랫줄이 '답①') 그 쪽에 번호가 이것 하나뿐이고, 맨숫자 바로 아래(두 줄 안·같은 자리)가 '답 ①' 이면 해설의 번호
    if (!why && !X().sm2 && l.filter((b) => !b.sub && b.n != null).length === 1 && /^\s*0?\d{1,3}\s*$/.test(String(it.str)) && items(p).some((o) => o !== it && /^답\s*[①-⑤]/.test(String(o.str).trim()) && o.y > it.y && o.y - it.y < (it.h || 0.012) * 2.2 && Math.abs(o.x - it.x) < 0.02)) why = 'solutionMark';
    if (why) { dropped++; droppedN.add(a.n); opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 뺌', why, 'p' + (p + 1), a.n, JSON.stringify(String(it.str).slice(0, 20))); }
    return !why;
  }));
  // (12/07 수능 직업탐구) 상자 속 번호 목록('1. … / 2. … / 5. 교육 내용' — 한 줄씩 바짝 붙은 셋 이상)이 문제 1~5 로 잡히고 진짜 1~5 번이 통째로 빠졌음.
  //  다른 번호들보다 글씨가 작고 번호 세로줄에서도 벗어나 있으면 목록 → 뺌 (진짜 번호는 아래 채우기가 찾음). 한 줄짜리 문제만 있는 연산 문제집은 모두 같은 꼴이라 안 걸림
  if (!X().tl && !opts.ocr) { // 글자 PDF 만 (글자 인식 자료는 크기·자리가 흔들려 진짜 번호를 잃었음 — 관문 det3/00009)
    const all = []; A.forEach((l) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) all.push(a); }));
    const listPages = [];
    if (all.length >= 12) A = A.map((l, p) => {
      const c = l.filter((a) => !a.sub && a.n != null && !a.code).slice().sort((u, v) => u.y - v.y), drop = new Set();
      for (let i = 0; i < c.length; i++) {
        let j = i; while (j + 1 < c.length && c[j + 1].n === c[j].n + 1 && Math.abs(c[j + 1].x - c[j].x) < 0.008 && c[j + 1].y - c[j].y > 0.004 && c[j + 1].y - c[j].y < (X().tl2 ? 0.022 : 0.032)) j++;
        // 셋 넘게 바짝 이어진 목록이면, 같은 자리·같은 크기로 조금 더 떨어져(0.06 안) 이어지는 다음 번호도 목록 (두 줄짜리 항목 뒤의 '4')
        if (j - i >= 2 && !X().tl4) while (j + 1 < c.length && c[j + 1].n === c[j].n + 1 && Math.abs(c[j + 1].x - c[j].x) < 0.008 && c[j + 1].y - c[j].y > 0.004 && c[j + 1].y - c[j].y < 0.06 && Math.abs(c[j + 1].h / c[j].h - 1) < 0.08) j++;
        if (j - i >= 2) {
          const run = c.slice(i, j + 1), rest = all.filter((a) => !run.includes(a));
          const mh = med(rest.map((a) => a.h).filter(Boolean)), cols = [0, 1].map((hf) => med(rest.filter((a) => half(a) === hf).map((a) => a.x)));
          const offCol = cols.every((x) => x == null || Math.abs(x - run[0].x) > 0.015);
          if (rest.length >= 8 && mh && run.every((a) => a.h && a.h < mh * 0.93) && offCol) for (const a of run) drop.add(a);
        }
        i = j;
      }
      for (const a of drop) { dropped++; droppedN.add(a.n); opts.banned?.add(bkey(p, a)); listPages.push([p, a]); }
      if (drop.size && opts.dbg) console.log('틀: 바짝 붙은 목록 뺌 p' + (p + 1), [...drop].map((a) => a.n).join(','));
      return drop.size ? l.filter((a) => !drop.has(a)) : l;
    });
    // 목록이 진짜 번호 자리를 차지하고 있었으면(목록 1·2·3 뒤가 6번 — 5번이 밀려남) 목록 앞뒤 번호 사이에 빈 번호도 채울 번호로
    if (listPages.length && !X().tl3) {
      const rk = (pp, a) => pp * 100 + half(a) * 10 + a.y, rest = []; A.forEach((l, pp) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) rest.push({ k: rk(pp, a), n: a.n }); })); rest.sort((u, v) => u.k - v.k);
      for (const [pp, a] of listPages) { const k = rk(pp, a), lo = rest.filter((r) => r.k < k).pop(), hi = rest.find((r) => r.k > k); if (lo && hi && hi.n - lo.n >= 2 && hi.n - lo.n <= 6) for (let m = lo.n + 1; m < hi.n; m++) droppedN.add(m); }
    }
  }
  // (12/07 수능 스캔 흉내) 글자 인식: 문제 속 번호 목록(1~5)이 줄기 한가운데 끼어든 것 — 앞 번호(14)보다 작은 1 부터 바짝(0.04 안) 셋 넘게 이어지고,
  //  목록 바로 뒤 번호가 앞 번호에서 그대로 이어지면(15·16) 목록. (크기·자리만으로 빼면 진짜 번호를 잃어서 — 관문 det3/00009 — 차례가 끊기는 것까지 봄)
  if (opts.ocr && !X().tlo) {
    const fl = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) fl.push({ p, a }); }));
    const drop = new Set();
    if (opts.dbg && X().tlodbg) console.log('TLO', fl.map((f) => f.p + ':' + f.a.n + '@' + f.a.x.toFixed(2) + ',' + f.a.y.toFixed(2)).join(' '));
    for (let i = 1; i < fl.length; i++) {
      if (fl[i].a.n !== 1) continue;
      let j = i; while (j + 1 < fl.length && fl[j + 1].p === fl[i].p && fl[j + 1].a.n === fl[j].a.n + 1 && Math.abs(fl[j + 1].a.x - fl[j].a.x) < 0.012 && fl[j + 1].a.y - fl[j].a.y > 0.004 && fl[j + 1].a.y - fl[j].a.y < 0.04) j++;
      const pv = fl[i - 1], nx = fl[j + 1];
      if (j - i >= 2 && pv.a.n >= fl[j].a.n + 1 && pv.p >= fl[i].p - 1 && (!nx || (nx.a.n >= pv.a.n && nx.a.n <= pv.a.n + 3)) && Math.abs(pv.a.x - fl[i].a.x) > 0.015) for (let k = i; k <= j; k++) drop.add(fl[k].a);
      i = j;
    }
    if (drop.size) {
      A = A.map((l, p) => l.filter((a) => { if (!drop.has(a)) return true; dropped++; opts.banned?.add(bkey(p, a)); return false; }));
      if (opts.dbg) console.log('틀: 줄기에 낀 목록 뺌', [...drop].map((a) => a.n).join(','));
    }
  }
  A = dropJunkTail(A, opts);
  A = sparseDoc(pages, A, opts);
  A = seqOutlier(A, opts);
  if (!opts.ocr) A = offRunText(A, opts);
  A = digitsOutlier(A, opts);
  A = truncRelabel(A, opts);
  A = refRows(pages, A, opts);
  // 옆 띠 'Day 14' · 표 '4 합계' (꼬리 정리 뒤에 — 앞에서 빼면 꼬리 셈이 달라짐)
  if (!X().day) A = A.map((l, p) => l.filter((a) => {
    if (a.sub || a.n == null || a.code) return true;
    const its = items(p), it = itemOf(its, a); if (!it) return true;
    const line = its.filter((o) => sameLine(o, it)).sort((u, v) => u.x - v.x), nx = line[line.indexOf(it) + 1];
    const bad = its.some((o) => o !== it && /^day\.?$/i.test(String(o.str).trim()) && Math.abs(o.x - it.x) < 0.04 && Math.abs(o.y - it.y) < 0.03) || (/^\s*\d{1,2}\s*$/.test(it.str) && nx && /^합계/.test(String(nx.str).trim()));
    if (bad) opts.banned?.add(bkey(p, a));
    return !bad;
  }));
  // (12/07 수능 기출) 글자 PDF: 거의 모든 번호가 'N.' 꼴(점)인데 점 없이 더 작은 글씨로 혼자 있는 번호는 표·그림 속 숫자 (과학탐구 마지막 쪽 표의 22·25)
  if (!opts.ocr && !X().nodot) {
    const all = []; A.forEach((l) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) all.push(a); }));
    const dots = all.filter((a) => a.dot), mhD = med(dots.map((a) => a.h).filter(Boolean));
    const maxD = Math.max(...dots.map((a) => a.n)); // 점 붙은 번호의 마지막보다 큰 번호, 또는 같은 번호가 점 붙은 꼴로 따로 있는 것만 (그 안쪽 번호는 진짜일 수 있음 — 관문 d4n/00052 의 27. 12/07 수능 사회탐구 표의 7·9·11)
    const colsD = [0, 1].map((hf) => med(dots.filter((a) => half(a) === hf).map((a) => a.x)));
    if (all.length >= 10 && dots.length >= all.length * 0.85 && mhD) A = A.map((l, p) => l.filter((a) => {
      const bad = !a.sub && a.n != null && !a.code && !a.dot && a.h && a.h < mhD * 0.82 && (a.n > maxD || (!X().nd2 && dots.some((d) => d.n === a.n))) && colsD.every((x) => x == null || Math.abs(x - a.x) > 0.03); // 번호 세로줄에서도 벗어나 있을 때만
      if (bad) { opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 뺌 점 없는 작은 번호', 'p' + (p + 1), a.n); }
      return !bad;
    }));
  }
  // (12/07 수능 스캔 흉내) 글자 인식: 거의 모든 번호가 'N. 글…' 꼴인 자료에서, 숫자만 덩그러니 있고 번호 줄 두 자리 모두에서 멀리(0.08 넘게) 떨어진 번호는 표·그림 속 숫자 (마지막 쪽 표의 21·22·23)
  if (opts.ocr && !X().nodoto) {
    const all = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) all.push({ p, a, it: itemOf(items(p), a) }); }));
    const dotted = all.filter((z) => z.it && /^\s*0?\d{1,3}\s*[.,]\s*\S/.test(String(z.it.str)));
    const cols = [0, 1].map((hf) => med(dotted.filter((z) => half(z.a) === hf).map((z) => z.a.x)));
    if (all.length >= 10 && dotted.length >= all.length * 0.85) {
      const maxDot = Math.max(...dotted.map((z) => z.a.n)), lastP = Math.max(...dotted.map((z) => z.p)); // 점 붙은 마지막 번호와 같은 쪽에서만 (뒤쪽 쪽들의 주관식 19·21·23 은 진짜 — 관문 det3/00014)
      const bad = new Set(all.filter((z) => z.it && /^\s*\d{1,3}\s*$/.test(String(z.it.str)) && !z.a.tpl && z.a.n > maxDot && z.p === lastP && cols.every((x) => x == null || Math.abs(x - z.a.x) > 0.08)).map((z) => z.a)); // 점 붙은 번호의 마지막보다 큰 번호만 (그 안쪽은 진짜일 수 있음 — 관문 d4n/00073)
      if (bad.size) { A = A.map((l, p) => l.filter((a) => { if (!bad.has(a)) return true; opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 뺌 번호 줄 밖 맨숫자', 'p' + (p + 1), a.n); return false; })); }
    }
  }
  // 글자 PDF 는 채우기를 안 하지만, 위에서 뺀 번호(상자 속 목록 '5. 교육 내용' 을 5번으로 잡았던 것)의 진짜 자리는 찾아 채움 (12/07: 직업탐구 5번이 통째로 빠졌음)
  if (X().nofill || (!opts.ocr && (!droppedN.size || X().tf))) return A;
  if (opts.ocr) { A = realSeven(pages, A, opts); A = swapOffColumn(pages, A, opts); A = yearRuns(pages, A, opts); }
  // ② 틀 배우기: 반(왼·오른) 마다 번호 왼쪽 자리, 번호 높이
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  if (flat.length < 8) return A;
  flat.sort((u, v) => u.p - v.p || ordCmp(u.a, v.a));
  if (opts.dbg && X().filldbg) console.log('FILL', flat.map((f) => f.p + ':' + f.a.n + '@' + f.a.x.toFixed(2) + ',' + f.a.y.toFixed(2)).join(' '));
  const cx = [0, 1].map((hf) => med(flat.filter((f) => half(f.a) === hf).map((f) => f.a.x)));
  const mh = med(flat.map((f) => f.a.h).filter(Boolean)) || 0.015;
  const fitX = (o) => { const c = cx[half(o)]; return c != null && Math.abs(o.x - c) < 0.03; };
  const fitH = (o) => o.h > mh * 0.6 && o.h < mh * 1.7;
  const added = [];
  // 한 구간(lo 뒤 ~ hi 앞)에서 want 번호들을 틀 자리·크기 조각으로 채움. mode: gap | head | tail
  const fillRegion = (lo, hi, want, mode, hiIt) => {
    const between = [];
    for (let p = lo.p; p <= hi.p; p++) for (const o of items(p)) {
      if (p === lo.p && ordCmp(o, lo.a) <= 0) continue;
      if (p === hi.p && ordCmp(o, hi.a) >= 0) continue;
      if (opts.banned?.has(bkey(p, o)) || isHeading(o, items(p))) continue;
      if (o.y < 0.03 || o.y > 0.93 || !fitX(o) || !(fitH(o) || (YEAR.test(o.str) && o.h < mh * 2.4))) continue; // 연도 붙은 줄은 출처 상자까지 한 조각이라 큼
      between.push({ p, o });
    }
    between.sort((u, v) => u.p - v.p || ordCmp(u.o, v.o));
    let k = 0;
    for (const b of between) {
      // 글자 PDF 는 번호('1.')와 문제 글이 따로 떨어진 조각 → 머리·끝 판정은 바로 오른쪽 조각을 이어 붙여서 봄
      let ho = b.o;
      if (!opts.ocr && /^\s*0?\d{1,3}\s*[.)]?\s*$/.test(String(b.o.str))) { const nx = items(b.p).filter((o) => o !== b.o && sameLine(o, b.o, 0.6) && o.x > b.o.x && o.x - (b.o.x + (b.o.w || 0)) < 0.03).sort((u, v) => u.x - v.x)[0]; if (nx) ho = { ...b.o, str: String(b.o.str).trim() + ' ' + String(nx.str).trim() }; }
      const sure = !opts.ocr && /^\s*\d{1,2}\s*\.\s*$/.test(String(b.o.str)); // 글자 PDF 의 'N.' 조각(번호 세로줄·같은 크기)은 그대로 믿음
      const m = want.slice(k).find((w) => readsAs(b.o, w) && (sure || ((mode !== 'head' || headOk(ho, hiIt)) && (mode !== 'tail' || headOk(ho, null)))));
      if (m == null) continue;
      // 차례 줄('01 스탠다드 리뷰문항 1-40 ······ 02'): 같은 줄 오른쪽 끝에 쪽 번호만 있는 조각이 있으면 문제 아님
      { const ln = items(b.p).filter((o) => o !== b.o && sameLine(o, b.o)); const t = String(b.o.str).replace(/^\s*\d{1,3}\s*[.)]?\s*/, '');
        if (!X().toc && t.length <= 24 && ln.length <= 3 && ln.some((o) => o.x > 0.7 && o.x > b.o.x + 0.3 && /^\s*\d{1,3}\s*$/.test(o.str))) continue; }
      // 묶음 끝 채우기는 바로 다음 번호부터 한 칸 넘게 건너뛰지 않음
      if (mode === 'tail' && want.indexOf(m) > k + 1) continue;
      // 같은 번호로 읽히는 조각이 그 사이에 둘 이상이면 못 믿음
      if (between.filter((c) => c !== b && readsAs(c.o, m) && !(sure && !/^\s*\d{1,2}\s*\.\s*$/.test(String(c.o.str)))).length) { // 글자 PDF: 'N.' 꼴 하나와 점 없는 숫자(표·그림 속)가 같이 있으면 'N.' 을 믿음
        if (opts.dbg) console.log('틀: 같은 번호 조각 여럿', m, between.filter((c) => readsAs(c.o, m)).map((c) => JSON.stringify([c.o.str, +c.o.x.toFixed(3), +c.o.y.toFixed(3), c.p]))); continue; }
      added.push({ p: b.p, a: { n: m, x: b.o.x, y: b.o.y, h: YEAR.test(b.o.str) ? mh : b.o.h, w: b.o.w, tpl: true } });
      k = want.indexOf(m) + 1;
      if (opts.dbg) console.log('틀: 채움(' + mode + ')', 'p' + (b.p + 1), m, JSON.stringify(String(b.o.str).slice(0, 24)));
    }
  };
  const inferAfterChoices = (lo, hi, m) => {
    // 읽는 차례는 늘 '왼 단 위→아래, 오른 단 위→아래' 로 (가로로 읽는 책 판정과 상관없이 — 선지·문제 글은 단 안에서 아래로 이어짐)
    const rk = (o) => half(o) * 10 + o.y, reg = [];
    for (let p = lo.p; p <= hi.p; p++) for (const o of items(p)) {
      if ((p === lo.p && rk(o) <= rk(lo.a)) || (p === hi.p && rk(o) >= rk(hi.a)) || o.y < 0.05 || o.y > 0.93 || !String(o.str).trim()) continue;
      reg.push({ p, o });
    }
    reg.sort((u, v) => u.p - v.p || rk(u.o) - rk(v.o));
    const ends = reg.filter((r) => /⑤/.test(r.o.str));
    if (ends.length !== 2) return; // 앞 문제의 ⑤ 와 빈 번호 문제의 ⑤ — 꼭 둘일 때만
    const e = ends[0]; let S = null;
    // ⑤ 아래 그 단에 남은 줄이 두 줄뿐이면(쪽 끝의 꼬리 글) 새 문제는 다음 단·다음 쪽 맨 위에서 시작
    const sameCol = (r) => r.p === e.p && half(r.o) === half(e.o), tail = reg.filter((r) => sameCol(r) && r.o.y > e.o.y + 0.008).length;
    for (let k = reg.indexOf(e) + 1; k < reg.length; k++) { const r = reg[k]; if (sameCol(r) && (Math.abs(r.o.y - e.o.y) < 0.008 || tail < 3)) continue; S = r; break; }
    // 첫 줄 다음에 문제 글이 이어져야 (같은 단에서 둘째 ⑤ 까지 세 줄 넘게)
    if (S && reg.filter((r) => r.p === S.p && half(r.o) === half(S.o) && r.o.y > S.o.y + 0.008 && (ends[1].p !== S.p || half(ends[1].o) !== half(S.o) || r.o.y <= ends[1].o.y)).length < 3) return;
    if (!S || opts.banned?.has(bkey(S.p, S.o))) return;
    const c = cx[half(S.o)], t = String(S.o.str).trim(); if (c == null) return;
    if (S.o.x < c - 0.012 || S.o.x > c + 0.04 || t.length < 8 || !/[가-힣]{2}.*[가-힣]{2}/.test(t) || /^[①-⑤ㄱ-ㅎ<〈\[(]|^보\s*기|물음에\s*답하|글을\s*읽고|～\s*\d|~\s*\d/.test(t) || !fitH(S.o)) return; // '[8～10] 다음 글을 읽고 물음에 답하시오' 는 지문 머리 — 문제 첫 줄이 아님
    added.push({ p: S.p, a: { n: m, x: Math.min(c, S.o.x), y: S.o.y, h: mh, w: 0.02, tpl: true, infer: true } });
    if (opts.dbg) console.log('틀: 선지 끝 다음 줄을 번호 자리로', 'p' + (S.p + 1), m, JSON.stringify(t.slice(0, 24)));
  };
  // (12/07 수능 스캔 흉내: 남은 엉뚱 자리의 대부분) 번호 글자는 못 읽혔는데 문제 속 다른 줄('3. …' 목록·보기)이 그 번호로 들어간 것:
  //  번호 줄에서 벗어나 있고(0.018 넘게) 앞뒤 번호가 n-1·n+1 인 번호를 잠깐 들어내고 '선지 끝 다음 줄'로 찾은 자리가 다른 곳이면 그 자리로 옮김
  const moved = new Set();
  if (opts.ocr && !X().inf2) for (let i = 1; i + 1 < flat.length; i++) {
    const f = flat[i], lo = flat[i - 1], hi = flat[i + 1], c0 = cx[half(f.a)];
    if (f.a.tpl || c0 == null || Math.abs(f.a.x - c0) <= 0.018 || lo.a.n !== f.a.n - 1 || hi.a.n !== f.a.n + 1 || hi.p - lo.p > 1) continue;
    const n0 = added.length; inferAfterChoices(lo, hi, f.a.n);
    if (added.length === n0) continue;
    const g = added[added.length - 1];
    if (g.p === f.p && Math.abs(g.a.y - f.a.y) < 0.02) { added.pop(); continue; }
    moved.add(f.a); opts.banned?.add(bkey(f.p, f.a));
    if (opts.dbg) console.log('틀: 벗어난 번호를 선지 끝 다음 줄로 옮김 p' + (f.p + 1), f.a.n);
  }
  if (moved.size) A = A.map((l) => l.filter((a) => !moved.has(a)));
  for (let i = 0; i < flat.length; i++) {
    const lo = flat[i - 1], hi = flat[i];
    if (lo && hi.a.n > lo.a.n) {
      // 줄기 사이 빈칸 (쪽마다 한 문제인 책은 쪽 수도 그만큼)
      const miss = hi.a.n - lo.a.n - 1;
      if (miss < 1 || miss > 6 || hi.p - lo.p > Math.max(4, miss + 2)) continue;
      const want = []; for (let m = lo.a.n + 1; m < hi.a.n; m++) if (opts.ocr || droppedN.has(m)) want.push(m);
      const nAdd = added.length;
      if (want.length) fillRegion(lo, hi, want, 'gap');
      // (12/07 수능 스캔 흉내 591개: 남은 놓침의 대부분은 글자 인식이 번호 글자만 못 읽은 것 — '그림 (가)는 …' 처럼 문제 글은 읽힘)
      //  번호 하나가 비고, 그 사이에 선지 끝(⑤)이 꼭 두 번(앞 문제 것·빈 번호 문제 것) 있으면, 첫 ⑤ 다음 줄(번호 줄 자리에서 조금 들여쓴 글)이 빈 번호의 첫 줄
      if (opts.ocr && !X().inf && miss === 1 && added.length === nAdd && hi.p - lo.p <= 1) inferAfterChoices(lo, hi, lo.a.n + 1);
      continue;
    }
    // 묶음 끝: 다음 묶음이 다시 작은 수로 시작하기 전까지 3쪽 안에서 lo+1 … lo+4 (수분감 '63 · 64 65 66 | 1 2 3' 에서 연한 64~66)
    if (opts.ocr && lo && !X().tail && hi.p - lo.p <= 4 && lo.a.n >= 3) {
      const want = []; for (let m = lo.a.n + 1; m <= lo.a.n + 4; m++) want.push(m);
      fillRegion(lo, hi, want, 'tail');
    }
    // 묶음 첫 번호들: 다시 1 부터 시작하는 묶음이 2~7 부터 잡힘 → 그 앞(앞 번호 뒤, 3쪽 안)에서 1 …
    if (hi.a.n < 2 || hi.a.n > 7) continue;
    const want = []; for (let m = 1; m < hi.a.n; m++) if (opts.ocr || droppedN.has(m)) want.push(m); // 글자 PDF 는 위에서 뺀 번호만
    if (!want.length) continue;
    const p0 = Math.max(lo ? lo.p : 0, hi.p - 3);
    fillRegion({ p: p0, a: lo && lo.p === p0 ? lo.a : { x: 0, y: -1 } }, hi, want, 'head', itemOf(items(hi.p), hi.a));
  }
  if (!added.length) return A;
  const out = A.map((l) => l.slice());
  for (const { p, a } of added) out[p].push(a);
  return out.map((l) => l.sort(ordCmp));
}

/** (12/03 99% 2단계) 책 끝 해설 쪽의 흩어진 숫자: 긴 줄기(5개 넘게 이어짐)가 끝난 뒤 두 쪽 넘게,
 *  셋 이상 이어지는 번호가 하나도 없이 띄엄띄엄(1 · 4 · 1 · 2 3 · 6 7 …) 남은 번호는 풀이 속 숫자 (모의고사 14회 해설 '[Step 1]' 쪽) */
function dropJunkTail(A, opts) {
  if (X().jt) return A;
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  if (flat.length < 12) return A;
  flat.sort((u, v) => u.p - v.p || ordCmp(u.a, v.a));
  // 이어지는 토막: 다음 번호가 +1 (쪽 3장 안)
  const runId = new Array(flat.length).fill(0); let len = []; let r = 0; len[0] = 1;
  for (let i = 1; i < flat.length; i++) { if (flat[i].a.n === flat[i - 1].a.n + 1 && flat[i].p - flat[i - 1].p <= 3) { runId[i] = r; len[r]++; } else { r++; runId[i] = r; len[r] = 1; } }
  let last = -1; for (let i = 0; i < flat.length; i++) if (len[runId[i]] >= 5) last = i;
  if (last < 0 || last === flat.length - 1) return A;
  const tail = flat.slice(last + 1);
  if (tail.length > 12 || tail.some((f, k) => len[runId[last + 1 + k]] >= 3)) return A;
  if (tail[tail.length - 1].p - tail[0].p < 2) return A;
  if (tail[0].p - flat[last].p < 1) return A;
  // 앞 줄기에서 이어지는 번호가 아니라 작은 수로 되돌아가고(풀이 속 1 · 2 · 3), 그 안에서도 다시 작아짐
  if (tail[0].a.n >= flat[last].a.n || tail.some((f) => f.a.n > 12) || !tail.some((f, k) => k && f.a.n < tail[k - 1].a.n)) return A;
  const drop = new Set(tail.map((f) => f.a));
  for (const f of tail) opts.banned?.add(bkey(f.p, f.a));
  if (opts.dbg) console.log('틀: 끝 흩어진 번호 뺌', tail.map((f) => 'p' + (f.p + 1) + ':' + f.a.n).join(' '));
  return A.map((l) => l.filter((a) => !drop.has(a)));
}

/** (12/03 99% 2단계) 기출 문제집에서 단원 하나가 통째로 '번호+출처 연도' 한 조각('3 2006학년도 수능' · '42007학년도 6월 평가원')으로만 읽힌 경우:
 *  그런 조각이 차례대로(+1, 쪽 2장 안) 넷 넘게 이어지면 그 번호들을 문제로 — 같은 쪽 같은 번호가 이미 있으면 그대로 */
function yearRuns(pages, A, opts) {
  if (X().yr) return A;
  const ys = [];
  pages.forEach((pg, p) => (pg.items || []).forEach((o) => { const m = YEAR.exec(String(o.str)); if (m && o.y > 0.03 && o.y < 0.93 && !opts.banned?.has(bkey(p, o))) ys.push({ p, o, n: /\d/.test(m[1]) ? parseInt(m[1], 10) : 1 }); }));
  if (ys.length < 4) return A;
  ys.sort((u, v) => u.p - v.p || ordCmp(u.o, v.o));
  const hs = []; A.forEach((l) => l.forEach((a) => { if (!a.sub && a.n != null && a.h) hs.push(a.h); }));
  const mh = med(hs);
  const runs = []; let cur = [ys[0]];
  for (let i = 1; i < ys.length; i++) { const a = cur[cur.length - 1], b = ys[i]; if (b.n === a.n + 1 && b.p - a.p <= 2) cur.push(b); else { runs.push(cur); cur = [b]; } }
  runs.push(cur);
  // 이미 찾은 번호가 있는 쪽 범위 안에서만 (책 뒤 해설도 같은 '번호 + 출처' 머리를 씀)
  let lastP = -1; A.forEach((l, p) => { if (l.some((a) => !a.sub && a.n != null)) lastP = p; });
  const out = A.map((l) => l.slice()); let add = 0;
  for (const r0 of runs) {
    const r = r0.filter((y) => y.p <= lastP);
    if (r.length < 4) continue;
    for (const { p, o, n } of r) {
      if (out[p].some((a) => a.n === n && !a.sub)) continue;
      if (out[p].some((a) => !a.sub && Math.abs(a.y - o.y) < 0.02 && half(a) === half(o))) continue;
      // 키는 다른 번호들 가운데 값으로 (출처 상자까지 한 조각이라 커서, 그대로 두면 뒤의 띠 다시 읽기가 번호 크기를 크게 잡아 작은 '1' 을 버림 — 맥에서 잰 것)
      out[p].push({ n, x: o.x, y: o.y, h: mh || o.h, w: o.w, tpl: true, yr: true }); add++;
    }
  }
  if (!add) return A;
  if (opts.dbg) console.log('틀: 연도 붙은 번호 줄', add);
  return out.map((l) => l.sort(ordCmp));
}

/** (12/07 수능 스캔 흉내) 보기 'ㄱ.' 을 '7.' 로 읽은 것이 7번 자리에 들어가 있고(아래 같은 세로줄에 ㄴ·ㄷ), 앞뒤 번호 사이(읽는 차례)에
 *  번호 줄 자리(±0.012)의 진짜 '7.' 조각이 따로 있으면 그리로 옮김 — 채우기 전에 (6번도 함께 빠져 있으면 뒤의 lastDrop 은 못 고침: 5 → ㄱ7 → 8) */
function realSeven(pages, A, opts) {
  if (X().real7b) return A;
  const flat = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  if (flat.length < 8) return A;
  const cx = [0, 1].map((hf) => med(flat.filter((f) => half(f.a) === hf && f.a.n !== 7).map((f) => f.a.x)));
  const rk = (pp, o) => pp * 100 + (o.x > 0.45 ? 10 : 0) + o.y;
  const bogi = (its, o) => { const bl = (re, dy) => its.some((u) => u !== o && re.test(String(u.str).trim()) && Math.abs(u.x - o.x) < 0.012 && u.y > o.y && u.y - o.y < dy); return bl(/^[ㄴL]\s*[.,]/, Math.max(0.06, (o.h || 0) * 4)) && bl(/^[ㄷC]\s*[.,]/, 0.15); };
  const out = A.map((l) => l.slice()); let k = 0;
  flat.forEach((f, i) => {
    const { p, a } = f; if (a.n !== 7) return;
    const its = pages[p]?.items || [], it = itemOf(its, a); if (!it || !/^0?7\s*[.,]/.test(String(it.str).trim()) || !bogi(its, it)) return;
    const c0 = cx[half(a)]; if (c0 != null && Math.abs(a.x - c0) < 0.012) return; // 번호 줄 자리에 있으면 진짜일 수 있음
    if (flat.some((z) => z.a !== a && z.a.n === 7 && Math.abs(z.p - p) <= 1)) return; // 가까이에 7번이 또 있으면 뒤 단계에 맡김
    const pv = flat[i - 1], nx = flat[i + 1];
    if (!pv || pv.a.n < 4 || pv.a.n > 6 || p - pv.p > 1 || (nx && nx.a.n <= 7)) return;
    const lo = rk(pv.p, pv.a), hi = nx && nx.p - p <= 1 ? rk(nx.p, nx.a) : rk(p + 1, { x: 1, y: 1 });
    const cand = [];
    for (let q = pv.p; q <= Math.min(pages.length - 1, p + 1); q++) for (const o of pages[q]?.items || []) {
      const st = String(o.str).trim();
      if (o === it || !/^0?7(\s*[.,]|\s+[가-힣A-Za-z(])/.test(st)) continue;
      const kk = rk(q, o); if (kk <= lo || kk >= hi) continue;
      const cq = cx[half(o)]; if (cq == null || Math.abs(o.x - cq) > 0.012 || bogi(pages[q].items, o) || opts.banned?.has(bkey(q, o))) continue;
      cand.push({ q, o, kk });
    }
    if (!cand.length && !X().real7c) {
      // 진짜 7번 조각이 안 읽혔을 때: 이 보기에서 위로 줄을 따라 올라가 (0.06 넘는 틈 없이) 앞 번호(6번)의 첫 줄에 닿으면 6번의 보기 → 뺌 (7번은 채우기가 ⑤ 다음 줄로 찾음)
      const hf = half(it), up = its.filter((o) => o !== it && half(o) === hf && o.y < it.y).sort((u, v) => v.y - u.y);
      let cur = it.y, hit = false;
      for (const o of up) { if (cur - o.y > 0.06) break; if (pv.p === p && half(pv.a) === hf && Math.abs(pv.a.y - o.y) < 0.01) { hit = true; break; } cur = o.y; }
      if (hit) { out[p] = out[p].filter((b) => b !== a); opts.banned?.add(bkey(p, a)); k++; if (opts.dbg) console.log('틀: 보기 ㄱ 뺌(앞 번호의 보기) p' + (p + 1)); }
      return;
    }
    if (cand.length !== 1) return;
    const { q, o } = cand[0];
    out[p] = out[p].filter((b) => b !== a); opts.banned?.add(bkey(p, a));
    out[q] = out[q].concat([{ ...a, x: o.x, y: o.y, w: o.w, h: o.h, tpl: true, moved: 'real7' }]).sort(ordCmp); k++;
    if (opts.dbg) console.log('틀: 보기 ㄱ 대신 진짜 7번(채우기 전) p' + (q + 1), o.y.toFixed(2));
  });
  return k ? out : A;
}

/** (12/04) 번호 줄 자리에서 벗어난 번호가 줄기에 들어가 있고, 같은 쪽 번호 줄 자리에 앞뒤 사이에 맞는 다른 후보가 꼭 하나 있으면 바꿈
 *  (수분감: 식 속 '7'(x 0.13)이 6 다음으로 들어가 진짜 '9'(x 0.06)가 밀려남 — 길이가 같아 줄기 고르기가 7 을 고름)
 *  번호 자리가 쪽마다 들쭉날쭉한 책(벗어난 번호가 15% 넘음)은 안 건드림 */
function swapOffColumn(pages, A, opts) {
  if (X().sw) return A;
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  if (flat.length < 12) return A;
  // 펼침면 책은 짝·홀 쪽 번호 자리가 다름 → 짝·홀 따로 (그 무리에 8개 넘을 때)
  // 번호 줄 자리: 가운데값이 아니라 '가장 여러 쪽에 걸친 가로 자리 무리(±0.012)'의 가운데값 — 한 쪽의 목록 6개가 그 단 번호의 절반이면 가운데값이 목록 쪽으로 끌려감 (12/07 수능 스캔 흉내)
  const colX = (hf) => {
    const v = flat.filter((f) => half(f.a) === hf).sort((u, w) => u.a.x - w.a.x); if (!v.length) return null;
    if (X().cxm) return med(v.map((f) => f.a.x));
    const groups = []; for (const f of v) { const g = groups[groups.length - 1]; if (g && f.a.x - g[g.length - 1].a.x <= 0.012) g.push(f); else groups.push([f]); }
    const score = (g) => new Set(g.map((f) => f.p)).size * 1000 + g.length;
    const best = groups.reduce((a, g) => (score(g) > score(a) ? g : a));
    return med(best.map((f) => f.a.x));
  };
  const cx0 = [0, 1].map(colX);
  const cxp = [0, 1].map((par) => [0, 1].map((hf) => { const v = flat.filter((f) => half(f.a) === hf && f.p % 2 === par).map((f) => f.a.x); return v.length >= 8 ? med(v) : cx0[hf]; }));
  let P = 0; const cxOf = (o) => cxp[P % 2][half(o)];
  const off = (o) => { const c = cxOf(o); return c != null && Math.abs(o.x - c) > 0.035; };
  const on = (o) => { const c = cxOf(o); return c != null && Math.abs(o.x - c) < 0.02; };
  const nOff = flat.filter((f) => { P = f.p; return off(f.a); }).length, many = nOff > flat.length * 0.15;
  if (many && (X().sw2 || nOff > flat.length * 0.45)) return A; // (벗어난 번호가 15% 넘으면 아래 '하나 바꾸기'는 안 하고, 45% 까지는 '같은 번호 자리 옮기기'만)
  const out = A.map((l) => l.slice());
  const seq = () => { const f = []; out.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) f.push({ p, a }); })); return f.sort((u, v) => u.p - v.p || ordCmp(u.a, v.a)); };
  const fits = (p, c) => {
    const f = seq(); let pr = null, nx = null;
    for (const z of f) { if (z.p < p || (z.p === p && ordCmp(z.a, c) < 0)) pr = z.a; else if (!nx && (z.p > p || ordCmp(z.a, c) > 0)) nx = z.a; }
    return !!pr && !!nx && pr.n < c.n && c.n < nx.n;
  };
  let k = 0;
  for (let p = 0; p < out.length && !many; p++) {
    P = p;
    const bad = out[p].filter((a) => !a.sub && a.n != null && !a.code && off(a));
    if (bad.length !== 1) continue;
    const a = bad[0];
    out[p] = out[p].filter((b) => b !== a);
    const have = new Set(out[p].filter((b) => !b.sub).map((b) => b.n));
    const alt = pageCandidates(pages[p]?.items || [], opts).filter((c) => c.n != null && !c.sub && on(c) && !have.has(c.n) && !opts.banned?.has(bkey(p, c)) && fits(p, c));
    if (alt.length === 1 && alt[0].n !== a.n) { out[p] = out[p].concat([{ ...alt[0], tpl: true }]).sort(ordCmp); k++; if (opts.dbg) console.log('틀: 바꿈 p' + (p + 1), a.n, '→', alt[0].n); }
    else out[p] = out[p].concat([a]).sort(ordCmp);
  }
  // (12/07 수능 스캔 흉내: 문제 속 목록 '1. 2. 3.'(번호 줄에서 0.025 안쪽)이 줄기에 들어가고 진짜 1·2·3 번이 밀려남 — 길이가 같고 목록끼리 자리가 맞아 줄기 고르기가 목록을 고름)
  //  번호 줄에서 벗어난(0.018 넘게) 번호마다, 같은 쪽에 같은 번호가 번호 줄 자리(±0.012)에 꼭 하나 따로 읽혀 있으면 그 자리로 옮김
  if (!X().sw2) for (let p = 0; p < out.length; p++) {
    P = p;
    const cands = pageCandidates(pages[p]?.items || [], opts).filter((c) => c.n != null && !c.sub && !opts.banned?.has(bkey(p, c)));
    // 번호 줄 자리: 짝·홀 쪽 무리가 넉넉할(16개 넘게) 때만 따로, 아니면 문서 전체 (짧은 시험지는 한 쪽의 목록 7개가 그 무리의 가운데값을 끌고 감)
    const cx2 = (o) => { const par = flat.filter((f) => half(f.a) === half(o) && f.p % 2 === p % 2).length; return par >= 16 ? cxp[p % 2][half(o)] : cx0[half(o)]; };
    for (const a of out[p].slice()) {
      if (a.sub || a.n == null || a.code) continue;
      const c0 = cx2(a); if (c0 == null || Math.abs(a.x - c0) <= 0.018) continue;
      const alt = cands.filter((c) => c.n === a.n && (Math.abs(c.x - a.x) > 0.01 || Math.abs(c.y - a.y) > 0.01) && cx2(c) != null && Math.abs(c.x - cx2(c)) < 0.012 && !out[p].some((b) => b !== a && Math.abs(b.x - c.x) < 0.01 && Math.abs(b.y - c.y) < 0.01));
      if (alt.length !== 1) continue;
      out[p] = out[p].filter((b) => b !== a).concat([{ ...alt[0], tpl: true }]).sort(ordCmp); k++;
      if (opts.dbg) console.log('틀: 같은 번호 번호 줄 자리로 p' + (p + 1), a.n, a.y.toFixed(2), '→', alt[0].y.toFixed(2));
    }
  }
  // 옮기고 남은 벗어난 번호 묶음(목록의 5·6·보기 ㄱ 7 — 진짜 5·6·7 은 다음 쪽): 읽는 차례로 그 묶음을 들어내면 앞 번호(4)와 뒤 번호(5)가 그대로 이어질 때만 뺌
  //  (같은 번호가 가까이 있다는 것만으로 빼면 단원마다 1 부터 다시 시작하는 책의 진짜 번호를 잃음 — 관문 det3/00049·00062)
  if ((k || !X().sw4) && !X().sw3) {
    const f = seq(), offP = (a, pp) => { const c0 = cx0[half(a)], c1 = flat.filter((z) => half(z.a) === half(a) && z.p % 2 === pp % 2).length >= 16 ? cxp[pp % 2][half(a)] : null; return c0 != null && Math.abs(a.x - c0) > 0.018 && (c1 == null || Math.abs(a.x - c1) > 0.018) && !a.tpl; }, drop = new Set();
    const pOf = new Map(f.map((z) => [z.a, z.p])), offA = (a) => offP(a, pOf.get(a)); // 펼침면 책(짝·홀 쪽 번호 자리가 다름)은 두 자리 모두에서 벗어나야
    for (let i = 1; i < f.length; i++) {
      if (!offA(f[i].a)) continue;
      let j = i; while (j + 1 < f.length && offA(f[j + 1].a)) j++;
      const pv = f[i - 1], nx = f[j + 1];
      if (nx && !offA(pv.a) && nx.a.n === pv.a.n + 1 && nx.p - pv.p <= 1 && j - i < 8) for (let q = i; q <= j; q++) drop.add(f[q]);
      // 뒤 번호가 바로 이어지지 않아도(4 → 목록 5·6 → 진짜 7): 묶음 번호마다 앞뒤 번호 사이에 번호 줄 자리(±0.012)의 같은 번호 조각이 따로 있으면(뒤 번호와 겹치는 것 포함) 묶음을 빼고 채우기에 맡김
      else if (nx && !offA(pv.a) && !X().sw5 && nx.a.n > pv.a.n && nx.p - pv.p <= 1 && j - i < 8 && j - i >= 1 && f.slice(i, j + 1).every((z) => z.a.n > pv.a.n && z.a.n <= nx.a.n)) {
        const rk = (pp, o) => pp * 100 + (o.x > 0.45 ? 10 : 0) + o.y, lo = rk(pv.p, pv.a), hi = rk(nx.p, nx.a);
        const hasAlt = (z) => z.a.n === nx.a.n || [pv.p, nx.p].some((q) => (pages[q]?.items || []).some((o) => { const kk = rk(q, o), c0 = cx0[half(o)]; return kk > lo && kk < hi && c0 != null && Math.abs(o.x - c0) < 0.012 && readsAs(o, z.a.n) && !(q === z.p && Math.abs(o.x - z.a.x) < 0.01 && Math.abs(o.y - z.a.y) < 0.01) && !opts.banned?.has(bkey(q, o)); }));
        if (f.slice(i, j + 1).every(hasAlt)) for (let q = i; q <= j; q++) drop.add(f[q]);
      }
      i = j;
    }
    for (const z of drop) { out[z.p] = out[z.p].filter((b) => b !== z.a); opts.banned?.add(bkey(z.p, z.a)); k++; }
    if (drop.size && opts.dbg) console.log('틀: 차례 밖 벗어난 번호 뺌', [...drop].map((z) => (z.p + 1) + ':' + z.a.n).join(' '));
  }
  return k ? out : A;
}

/** (12/04) 칸 채우기: 번호가 늘 같은 높이 칸(단 위·가운데)에 오는 책에서, 인식기가 번호 글자를 아예 못 읽은 칸
 *  (얇은 밑줄 번호 '11' · '25' — 기출 문제집 두 권에서 100개 넘게 빠짐).
 *  앞뒤 번호 사이에 빈 칸이 빠진 번호 수와 꼭 같고, 그 칸마다 바로 아래 단 왼쪽에서 글이 시작할 때만 채움 */
function slotFill(pages, A, opts) {
  if (X().slot) return A;
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  if (flat.length < 20) return A;
  flat.sort((u, v) => u.p - v.p || ordCmp(u.a, v.a));
  const items = (p) => pages[p]?.items || [];
  const slots = [0, 1].map((hf) => {
    const ys = flat.filter((f) => half(f.a) === hf).map((f) => f.a.y).sort((a, b) => a - b);
    const cl = []; for (const y of ys) { const c = cl.find((c) => Math.abs(c.y - y) < 0.025); if (c) { c.v.push(y); c.y = med(c.v); } else cl.push({ y, v: [y] }); }
    return cl.filter((c) => c.v.length >= Math.max(4, ys.length * 0.1));
  });
  const inSlot = flat.filter((f) => slots[half(f.a)].some((c) => Math.abs(c.y - f.a.y) < 0.025)).length;
  if (inSlot < flat.length * 0.8) return A;
  const cx = [0, 1].map((hf) => med(flat.filter((f) => half(f.a) === hf).map((f) => f.a.x)));
  // 펼침면 책은 짝·홀 쪽 번호 자리가 다름 — 채운 번호도 그 쪽 자리에 둬야 뒤의 띠 다시 읽기 자리가 안 흔들림
  const cxp = [0, 1].map((par) => [0, 1].map((hf) => { const v = flat.filter((f) => half(f.a) === hf && f.p % 2 === par).map((f) => f.a.x); return v.length >= 8 ? med(v) : cx[hf]; }));
  const mh = med(flat.map((f) => f.a.h).filter(Boolean)) || 0.015;
  // 번호 아래 글이 시작하는 자리(번호 왼쪽 기준 차이)
  const dx = [], dy = [];
  for (const { p, a } of flat) { const b = items(p).filter((o) => o.y > a.y + 0.004 && o.y < a.y + 0.08 && Math.abs(o.x - a.x) < 0.05 && String(o.str).trim().length >= 4).sort((u, v) => u.y - v.y)[0]; if (b) { dx.push(b.x - a.x); dy.push(b.y - a.y); } }
  if (dx.length < flat.length * 0.6) return A;
  const bdx = med(dx), bdy = med(dy);
  const body = (p, x, y) => items(p).some((o) => Math.abs(o.x - (x + bdx)) < 0.02 && o.y > y + bdy - 0.025 && o.y < y + bdy + 0.03 && String(o.str).trim().length >= 4 && !/^\s*[①-⑳]/.test(o.str));
  const bannedAt = (p, hf, y) => [...(opts.banned || [])].some((k) => { const [bp, bx, by] = k.split(':').map(Number); return bp === p && half({ x: bx }) === hf && Math.abs(by - y) < 0.04; });
  const occupied = (p, hf, y) => bannedAt(p, hf, y) || A[p].some((b) => !b.sub && half(b) === hf && Math.abs(b.y - y) < 0.04) || items(p).some((o) => half(o) === hf && Math.abs(o.x - cx[hf]) < 0.03 && Math.abs(o.y - y) < 0.015 && /^\s*\d/.test(o.str));
  const added = [];
  for (let i = 0; i + 1 < flat.length; i++) {
    const lo = flat[i], hi = flat[i + 1], k = hi.a.n - lo.a.n - 1;
    if (k < 1 || k > 4 || hi.p - lo.p > 2) continue;
    const cand = [];
    for (let p = lo.p; p <= hi.p; p++) for (const hf of [0, 1]) for (const c of slots[hf]) {
      if (cx[hf] == null) continue;
      const o = { x: cx[hf], y: c.y };
      if (p === lo.p && ordCmp(o, lo.a) <= 0) continue;
      if (p === hi.p && ordCmp(o, hi.a) >= 0) continue;
      if (occupied(p, hf, c.y)) continue;
      cand.push({ p, hf, o, ok: body(p, o.x, o.y) });
    }
    const ok = cand.filter((c) => c.ok);
    if (ok.length !== k) continue;
    ok.sort((u, v) => u.p - v.p || ordCmp(u.o, v.o));
    ok.forEach((c, j) => added.push({ p: c.p, a: { n: lo.a.n + 1 + j, x: cxp[c.p % 2][c.hf], y: c.o.y, h: mh, w: 0.02, tpl: true, slot: true } }));
    if (opts.dbg) console.log('틀: 칸 채움', ok.map((c, j) => 'p' + (c.p + 1) + ':' + (lo.a.n + 1 + j)).join(' '));
  }
  if (!added.length) return A;
  const out = A.map((l) => l.slice());
  for (const { p, a } of added) out[p].push(a);
  return out.map((l) => l.sort(ordCmp));
}

/** (12/05) 제목꼴 번호: '1. 연속함수의 성질' · '9. 적분' · '01 순열과 조합, 이항정리' — 번호 뒤가 짧은 이름(한글 낱말만, 식·숫자·물음 없음)이고
 *  말이 이어지는 꼴(…같이 · …에 대하여 · 조사로 끝남)이 아니며, 같은 줄 오른쪽에 다른 조각(식·글)이 없을 때 */
// 'N. …정의/성질/원리/조건/이유/계산/표준화/분산/극소/하기' 처럼 제목 낱말로 끝나는 짧은 줄 — 조사('있는'·'따르는')나 영문·숫자('aX+6의 평균과 분산', '(N축)')가 섞여도 제목.
//  문제 첫머리 낱말(대하여·일 때·그림과 같이·다음·구하…)이 있거나 같은 줄 오른쪽에 글이 이어지면 아님. 점 없는 'N 제목' 은 제목 붙은 문제집(리사이트)이 있어 안 봄
const TITLE_END = /(정의|성질|원리|법칙|정리|공식|조건|이유|활용|계산|표준화|평균|분산|분포|극대|극소|판정|방법|관계|개념|종류|순열|조합|연산|미분|적분|극한|확률|하기)$/;
const STEM_WORD = /대하여|에 대한 |일 때|그림과 같이|좌표평면|매개변수|닫힌구간|열린구간|다음|구하|시오|[?=]|것은|있다|이다|한다/;
function titleNoun(it, s, items) {
  const m = /^0?(\d{1,2})\s*\.\s*(.+)$/.exec(s); if (!m) return false;
  const t = m[2].trim().replace(/\s*[(（][^)）]{1,8}[)）]\s*$/, '');
  if (t.length < 4 || t.length > 30 || !/^[가-힣A-Za-z]/.test(t)) return false;
  if (!TITLE_END.test(t) || STEM_WORD.test(t)) return false;
  // (12/07 수능 과탐 '5. 그림은 캘빈 회로에서 물질 전환 과정의' — '과정의' 가 '…정의' 로 끝나 제목으로 봤음) '정의' 는 낱말로 떨어져 있을 때만
  if (/[가-힣]정의$/.test(t) && !/의\s*정의$/.test(t)) return false;
  return !items.some((o) => o !== it && Math.abs(o.y + o.h / 2 - (it.y + it.h / 2)) < Math.max(o.h, it.h) * 0.6 && o.x > it.x + (it.w || 0) - 0.005 && (o.x > 0.47) === (it.x > 0.47));
}
export function isHeading(it, items) {
  let s = String(it.str).trim();
  // '1.' 과 '연속함수의 성질' 이 따로 읽힌 꼴: 바로 붙은(0.03 안) 오른쪽 조각을 이어서 봄
  if (/^0?\d{1,2}\s*\.$/.test(s)) {
    const nx = items.filter((o) => o !== it && sameLine(o, it, 0.6) && o.x > it.x && o.x - (it.x + (it.w || 0)) < 0.03).sort((u, v) => u.x - v.x)[0];
    if (!nx) return null;
    const w = nx.x + (nx.w || 0) - it.x;
    return isHeading({ ...it, str: s + ' ' + String(nx.str).trim(), w, th: nx.h, tx: nx.x }, items.filter((o) => o !== nx && o !== it));
  }
  // (12/07 수능·모의평가 341개: 진짜 문제 첫 줄 '9. 그림과 같이 균일한 전기장 영역' · '8. 올바른 문장이 되도록 바르게 배열한 것은?' 을 제목으로 보고 뺐음)
  //  ① 묻는 말(…것은? · 구하시오 · 고르시오)이 있으면 문제  ② 줄이 단 오른쪽 끝까지 차 있으면(다음 줄로 이어지는 문장) 문제 — 제목은 짧게 끝남
  if (!X().wrap) {
    if (/[?？]\s*$|것은|시오|구하|고르|옳은|알맞은/.test(s)) return null;
    const hf = it.x > 0.47, edge = Math.max(0, ...items.filter((o) => (o.x > 0.47) === hf && o.y > 0.1 && o.y < 0.9).map((o) => o.x + (o.w || 0)));
    if (edge - (hf ? 0.5 : 0.05) > 0.3 && it.x + (it.w || 0) > edge - 0.035) return null;
    // ③ 바로 아랫줄(줄 간격 안)이 같은 글자 크기로 이어지면 문장 — 그림 옆 좁은 단이라 줄이 일찍 끝난 문제 첫 줄. 제목은 아래가 비거나 본문보다 큼
    const th = it.th || it.h, tx = it.tx ?? it.x;
    if (!X().wrap2 && TEXTPDF) {
      const below = items.filter((o) => (o.x > 0.47) === hf && o.y - it.y > th * 0.9 && o.y - it.y < th * 2.2 && o.x > it.x - 0.01 && o.x < it.x + (it.w || 0) + 0.05);
      if (below.length && Math.min(...below.map((o) => o.x)) < tx + 0.04 && below.some((o) => Math.abs(o.h - th) < th * 0.08 && /[가-힣]{2}/.test(String(o.str)))) return null;
    }
  }
  // (12/07 수능 스캔 흉내) 문제 첫머리 말로 시작하면 제목이 아님 — '10. 그림과 같이 무한히 긴 직선 도선' · '9. 어느 공장에서 생산되는 병의 내압강도는 정규분포'
  if (!X().st2 && /^0?\d{1,2}\s*[.)]?\s*(그림과\s*같이|그림은|그림\s*\(|다음은|다음\s*\(|표는|어느\s|어떤\s|위\s*(글|자료|그림|대화))/.test(s)) return null;
  if (!X().t2 && titleNoun(it, s, items)) return 'heading';
  if (/^\d{3}/.test(s)) return null; // '001 빈출' · '010 교육청 기출' 꼴 문제 번호
  const m = /^0?(\d{1,2})\s*[.)]?\s+(.+)$/.exec(s); if (!m) return null;
  const t = m[2].trim();
  if (t.length < 2 || t.length > 26) return null;
  // 점 없는 한 낱말('8 극한')은 문제 첫 줄일 수 있음 — 점이 있거나('9. 적분') 0 채운 꼴('01 …')만
  if (!/^\s*\d{1,2}\s*\./.test(s) && !/^\s*0\d/.test(s) && !/\s/.test(t) && t.length <= 3) return null;
  if (!/^[가-힣][가-힣\s·•,()?+\-]*$/.test(t) || /,$/.test(t)) return null;
  // 주어·목적어 조사가 붙은 낱말이 있으면 문장(문제) — '의' 는 제목에도 흔함
  if (/[가-힣](가|을|를|은|는|에|에서|로|으로)\s/.test(t)) return null;
  if (/[=<>≤≥]|\d/.test(t)) return null;
  // 문장이 이어지는 꼴(문제 첫 줄): 조사·어미로 끝나거나 문제 첫머리 낱말
  if (!/[가-힣]문제$/.test(t) && /빈출|반출|빈품|빈졸|출제|서술|서출|난이|중요|필수|대표|기본|발전|심화|등급|교육청|평가원|수능|기출|기술|제율|제옮|제울/.test(t) || /•\s*•|•\s*$/.test(t)) return null; // 문제 옆 꼬리표
  if (/(같이|대하여|위하여|때|에서|에게|에|을|를|은|는|이|가|와|과|로|으로|며|고|면|서|중|각각|모두|다음|어떤)$/.test(t)) return null;
  if (/^(두|세|네|다섯|여섯|한|어느|다음|그림|함수|방정식|좌표평면|수열|실수|자연수|정수|상수|집합|곡선|직선|원|확률변수|주머니|상자|이차함수|삼차함수|다항식|등차수열|등비수열|부등식|이차방정식|삼차방정식|연립방정식|양수|음수|첫째항|공차|공비|점|사각형|삼각형|정사각형|좌표공간|벡터|평면|구|타원|포물선|쌍곡선|학생|어떤|모든|서로)(\s|$)/.test(t)) return null;
  // 같은 줄 오른쪽(같은 단)에 다른 조각이 이어지면 문장의 첫 조각
  const right = items.filter((o) => o !== it && Math.abs(o.y + o.h / 2 - (it.y + it.h / 2)) < Math.max(o.h, it.h) * 0.6 && o.x > it.x + (it.w || 0) - 0.005 && o.x < it.x + (it.w || 0) + 0.15 && (o.x > 0.47) === (it.x > 0.47));
  if (right.length) return null;
  return 'heading';
}

// 번호가 드문드문(쪽당 0.4개 안)한 자료(해설책·노트·골라 뽑은 학습지 등): 번호 자리가 들쭉날쭉하니 꼴로 거름
//  번호 바로 뒤에 식(= + - …)이 오거나('N.' 뒤 식은 다른 번호들과 같은 자리가 아닐 때만), 다른 번호들과 같은 자리(x ±0.02 에 둘 넘게)도 아니면서 그 쪽 그 단(왼·오른)의 글 시작 자리보다
//  안쪽(0.04 넘게)에 있고 글자도 본문보다 작으면(0.85배 밑) 식·그림 속 숫자로 보고 뺌. 'N. 한글…' 문제 첫머리는 남김
function sparseDoc(pages, A, opts) {
  if (X().sp) return A;
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  if (A.length < 15 || !flat.length || flat.length >= A.length * 0.4) return A;
  const marginOf = (p, hf) => {
    const xs = (pages[p]?.items || []).filter((o) => (o.x > 0.47) === (hf === 1) && String(o.str).trim().length >= 4).map((o) => o.x).sort((u, v) => u - v);
    return xs.length >= 5 ? xs[Math.floor(xs.length * 0.1)] : null;
  };
  const isFormula = (p, a, dot) => { const it = itemOf(pages[p]?.items || [], a); return !!it && (dot ? /^\s*\d+\s*\.\s*[-=+×÷<>^*/~]/ : /^\s*\d+\s*[-=+×÷<>^*/~]/).test(String(it.str)); };
  return A.map((l, p) => l.filter((a) => {
    if (a.sub || a.n == null || a.code) return true;
    const it = itemOf(pages[p]?.items || [], a); if (!it) return true;
    const m = marginOf(p, a.x > 0.47 ? 1 : 0);
    const same = flat.filter((f) => f.a !== a && !isFormula(f.p, f.a) && Math.abs(f.a.x - a.x) < 0.025).length;
    const hr = (a.h || it.h) / (med((pages[p]?.items || []).map((o) => o.h).filter(Boolean)) || 1);
    const stem = /^\s*\d{1,2}\s*\.\s*[가-힣]{2}/.test(String(it.str));
    const why = isFormula(p, a) || (same < 2 && isFormula(p, a, 1)) ? '식' : same < 2 && !stem && hr < 0.85 && m != null && a.x > m + 0.04 ? '안쪽' : null;
    if (why) { opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 드문 자료 뺌', why, 'p' + (p + 1), a.n); }
    return !why;
  }));
}

// (12/07 검정고시, 글자 PDF) 앞 번호 P 와 바로 다음 번호 N(=P+1) 사이에 낀 번호 묶음(4개까지)이 번호 줄 자리에서 0.05 넘게 안쪽이면 문제 속 목록
//  '10. … 실천 사항 : 1. … / 2. … / 3. …' 의 2·3 (1 은 줄 가운데라 후보가 아님) → 10, 2, 3, 11 로 읽히던 것
function offRunText(A, opts) {
  if (X().ort) return A;
  const flat = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  const drop = new Set();
  const far = (c, r) => half(c.a) !== half(r.a) || c.p !== r.p || c.a.x - r.a.x > 0.05;
  for (let i = 1; i + 1 < flat.length; i++) {
    const P = flat[i - 1];
    if (drop.has(P.a) || flat[i].a.n === P.a.n + 1) continue;
    let j = i; while (j - i < 4 && j + 1 < flat.length && flat[j].a.n !== P.a.n + 1) j++;
    const N = flat[j];
    if (j === i || N.a.n !== P.a.n + 1 || N.p - P.p > 1) continue;
    const run = flat.slice(i, j);
    // 묶음은 모두 한 쪽·한 단에, 앞 번호(같은 단이면)와 뒤 번호(같은 단이면)보다 0.05 넘게 안쪽. 묶음 안에 '1' 이 있으면(새 단원일 수 있음) 그대로 둠
    if (!run.every((c) => c.p === run[0].p && half(c.a) === half(run[0].a) && c.a.n !== 1 && far(c, P) && far(c, N))) continue;
    if (!(run[0].p === P.p && half(run[0].a) === half(P.a)) && !(run[0].p === N.p && half(run[0].a) === half(N.a))) continue;
    for (const c of run) { drop.add(c.a); opts.banned?.add(bkey(c.p, c.a)); }
    if (opts.dbg) console.log('틀: 문제 속 목록 뺌 p' + (run[0].p + 1), run.map((c) => c.a.n).join(','), '(앞', P.a.n, '뒤', N.a.n + ')');
    i = j - 1;
  }
  return drop.size ? A.map((l) => l.filter((a) => !drop.has(a))) : A;
}

// 앞뒤 번호가 이어지는데(앞 P(5 넘음), 뒤 N: N-P 1~6, 3쪽 안) 그 사이에 낀 번호가 P~N 밖이면(새 단원 첫 1 은 빼고) 본문 속 다른 숫자로 봄
//  '18 … 4. a, b, c, d라 할 때 … 21' 의 4
function seqOutlier(A, opts) {
  if (X().so) return A;
  const flat = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  const drop = new Set();
  let twins = 0; for (let i = 1; i < flat.length; i++) if (flat[i].a.n === flat[i - 1].a.n && flat[i].p !== flat[i - 1].p) twins++;
  for (let i = 1; i + 1 < flat.length; i++) {
    const P = flat[i - 1], N = flat[i + 1], c = flat[i];
    if (drop.has(P.a)) continue;
    const d = N.a.n - P.a.n;
    if (d < 1 || d > 6 || N.p - P.p > 3 || P.a.n < 5) continue;
    if (c.a.n > P.a.n && c.a.n < N.a.n) continue;
    if (c.a.n === 1 || c.a.n === P.a.n + 1 || c.a.n === N.a.n - 1) continue;
    // (12/14) 같은 번호를 다음 쪽에 한 번 더 찍는 책(신선해: 10·10)의 앞쪽 것은 차례 밖이 아님
    if (twins >= 3 && !X().tw && ((c.a.n === N.a.n && c.p !== N.p) || (c.a.n === P.a.n && c.p !== P.p))) continue;
    // 따로 가는 다른 번호 줄(왼쪽 '1, 2' · 오른쪽 '171…')의 다음 번호면 남김
    if (flat.some((f) => f.a.n === c.a.n - 1 && f.p <= c.p && f.p >= c.p - 2)) continue;
    drop.add(c.a); opts.banned?.add(bkey(c.p, c.a));
    if (opts.dbg) console.log('틀: 차례 밖 뺌 p' + (c.p + 1), c.a.n, '(앞', P.a.n, '뒤', N.a.n + ')');
  }
  return drop.size ? A.map((l) => l.filter((a) => !drop.has(a))) : A;
}

// 맨 끝 손보기(채우기가 이 자리를 앞뒤 경계로 써서 진짜 번호를 채운 뒤):
//  · 보기 'ㄱ.' 을 '7.' 로 잘못 읽은 것(바로 아래 같은 자리에 'ㄴ.'(또는 'L.')·'ㄷ.'):
//    읽는 차례로 바로 앞이 6 이면 진짜 7번 문제 안의 보기 → 번호 자리를 그 문제 글 맨 위로 옮김(진짜 '7' 은 글자로 못 읽은 것)
//    6·8 이 없으면 다른 문제의 보기 → 뺌
//  · 'a, b, c, d라' 의 'a,' 를 '4.' 로 읽은 것 → 뺌
function lastDrop(pages, A, opts) {
  if (X().giyeok) return A;
  // 읽는 차례로 바로 앞·뒤 번호
  const flat = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  const nb = (a) => { const i = flat.findIndex((f) => f.a === a); return [flat[i - 1], flat[i + 1]]; };
  // 0 을 둘 넘게 채운 번호('008'·'0008')가 이 자료에 그것 하나뿐(다른 번호는 0 을 안 채움)이고 다른 번호들의 세로줄(±0.02 에 셋 넘게)도 아니면 손글씨·그림 눈금
  const padded = flat.filter((f) => { const it = itemOf(pages[f.p]?.items || [], f.a); return it && /^\s*0\d/.test(String(it.str)); }).length;
  const pad00 = flat.filter((f) => { const it = itemOf(pages[f.p]?.items || [], f.a); return it && /^\s*00\d+\s*$/.test(String(it.str)); }).length;
  const moves = []; // 다른 쪽으로 옮길 번호 [쪽, 자리]
  const rk = (pp, o) => pp * 100 + (o.x > 0.45 ? 10 : 0) + o.y;
  const out = A.map((l, p) => l.flatMap((a) => {
    if (a.sub || a.n == null || a.code) return [a];
    const its = pages[p]?.items || [], it = itemOf(its, a); if (!it) return [a];
    const s = String(it.str).trim();
    if (!X().pad && /^00\d+$/.test(s) && pad00 === 1 && flat.filter((f) => f.a !== a && Math.abs(f.a.x - a.x) < 0.02).length < 3 && padded <= Math.max(1, flat.length * 0.25) && flat.length >= 5) { opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 혼자 0 채운 번호 뺌 p' + (p + 1), s); return []; }
    if (/^\s*\d\s*[.,]\s*[a-zA-Z]\s*[.,]\s*[a-zA-Z]\s*[.,]/.test(s)) { if (opts.dbg) console.log('틀: 글자 줄 뺌 p' + (p + 1), a.n); return []; }
    // (12/07) 글자 PDF 는 'ㄱ.' 이 글자로 있으니 이 규칙을 안 씀 — 수능 '7. 윗글에서 … <보기>에서' 처럼 진짜 7번 아래(0.15 안)에 제 보기 ㄴ·ㄷ 이 있어 7번을 6번 자리로 올렸음.
    //  글자 인식도 ㄴ·ㄷ 이 같은 세로줄(±0.012)이고 ㄴ 이 바로 아랫줄들(0.06 안)일 때만 (보기는 ㄱ·ㄴ·ㄷ 이 한 줄씩 붙어 있음)
    const tight = !X().bg2;
    if (tight && !opts.ocr) return [a];
    const below = (re, dy = 0.15) => its.some((o) => o !== it && re.test(String(o.str).trim()) && Math.abs(o.x - it.x) < (tight ? 0.012 : 0.025) && o.y > it.y && o.y - it.y < dy);
    if (!(a.n === 7 && /^0?7\s*[.,]/.test(s) && below(/^[ㄴL]\s*[.,]/, tight ? Math.max(0.06, (it.h || 0) * 4) : 0.15) && below(/^ㄷ\s*[.,]/))) return [a];
    const [pv, nx] = nb(a);
    // 바로 앞이나 뒤에 7번이 따로 있으면(진짜 7번이 이미 잡힘) 이 보기 ㄱ 은 그냥 뺌
    if (!X().b7 && ((nx && nx.a.n === 7) || (pv && pv.a.n === 7))) { opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 보기 ㄱ 뺌(7번 따로 있음) p' + (p + 1)); return []; }
    if (!(pv && pv.a.n === 6 && p - pv.p <= 2)) { opts.banned?.add(bkey(p, a)); if (opts.dbg) console.log('틀: 보기 ㄱ 뺌 p' + (p + 1)); return []; }
    // (12/07 수능 스캔 흉내 134개: 진짜 '7.' 이 다른 단·다음 쪽 맨 위에 따로 읽혀 있는데 보기 ㄱ 자리에서 위로만 올렸음 — 7번 13개가 엉뚱한 자리)
    //  6번과 다음 번호 사이(읽는 차례)에, 보기가 아니고(아래 ㄴ·ㄷ 없음) 번호 세로줄(같은 단의 다른 번호와 ±0.03)에 있는 '7.' 조각이 있으면 그 자리가 7번
    if (!X().real7) {
      const lo = rk(pv.p, pv.a), hi = nx ? rk(nx.p, nx.a) : rk(p + 1, { x: 1, y: 1 });
      const cand = [];
      for (let q = pv.p; q <= Math.min(pages.length - 1, nx ? nx.p : p + 1); q++) for (const o of pages[q]?.items || []) {
        const st = String(o.str).trim(), dotted = /^0?7\s*[.,]/.test(st);
        if (o === it || !(dotted || /^0?7\s+[가-힣A-Za-z(]/.test(st))) continue; // 점을 못 읽은 '7 인산화를 …' 도 (번호 줄에 더 바짝 맞을 때만)
        const k = rk(q, o); if (k <= lo || k >= hi) continue;
        const qi = pages[q].items, bl = (re) => qi.some((u) => u !== o && re.test(String(u.str).trim()) && Math.abs(u.x - o.x) < 0.012 && u.y > o.y && u.y - o.y < 0.1);
        if (bl(/^[ㄴL]\s*[.,]/) || bl(/^[ㄷC]\s*[.,]/)) continue;
        if (!flat.some((f) => f.a !== a && (f.a.x > 0.45) === (o.x > 0.45) && Math.abs(f.a.x - o.x) < (dotted ? 0.03 : 0.012))) continue;
        cand.push({ q, o, k });
      }
      cand.sort((u, v) => u.k - v.k);
      if (cand.length) { const { q, o } = cand[0]; if (opts.dbg) console.log('틀: 보기 ㄱ 대신 진짜 7번 자리로 p' + (q + 1), o.y.toFixed(2)); moves.push([q, { ...a, x: o.x, y: o.y, w: o.w, h: o.h, moved: 'real7' }]); return []; }
    }
    const hf = it.x > 0.47;
    const up = its.filter((o) => o !== it && (o.x > 0.47) === hf && o.y < it.y).sort((u, v) => v.y - u.y);
    let cur = it.y, top = it, x = it.x;
    for (const o of up) { if (cur - o.y > 0.06 || l.some((b) => b !== a && Math.abs(b.y - o.y) < 0.01 && (b.x > 0.47) === hf)) break; cur = o.y; top = o; x = Math.min(x, o.x); }
    if (opts.dbg) console.log('틀: 보기 ㄱ → 7번 글 맨 위로 p' + (p + 1), top.y.toFixed(2));
    return [{ ...a, x, y: top.y, moved: 'bogi' }];
  }));
  for (const [q, a] of moves) out[q] = [...out[q], a].sort(ordCmp);
  return out;
}

// 세 자리 번호가 이어지는 사이(앞 P·뒤 N 모두 100 넘고 N 이 P 뒤 40 안, 8쪽 안)에 낀 한두 자리 번호 — 본문 속 숫자 ('188 … 10 … 209')
function digitsOutlier(A, opts) {
  if (X().dg) return A;
  const flat = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  const drop = new Set();
  for (let i = 1; i + 1 < flat.length; i++) {
    const P = flat[i - 1], N = flat[i + 1], c = flat[i];
    if (drop.has(P.a) || P.a.n < 100 || N.a.n <= P.a.n || N.a.n - P.a.n > 40 || N.p - P.p > 8 || c.a.n >= 100 || c.a.n === 1) continue;
    drop.add(c.a); opts.banned?.add(bkey(c.p, c.a));
    if (opts.dbg) console.log('틀: 자릿수 다른 번호 뺌 p' + (c.p + 1), c.a.n);
  }
  return drop.size ? A.map((l) => l.filter((a) => !drop.has(a))) : A;
}
// 두 자리 번호의 앞 글자만 읽힌 것('27' → '2'): 앞의 번호 셋이 같은 자리(±0.03)·같은 쪽 간격 s 로 +1 씩 이어졌고, 이 번호도 그 자리에서 s 의 k배(1~3) 뒤 쪽에 있으며
//  앞 번호 + k 가 이 숫자로 시작하면 그 번호로 바로잡음. 뒤 번호가 그 줄기를 이을 때만 (한 쪽에 한 문제씩인 책 — 드릴: 26 · '2' · '2' · 30 → 26 · 27 · 29 · 30)
function truncRelabel(A, opts) {
  if (X().tr) return A;
  const flat = []; A.forEach((l, p) => l.slice().sort(ordCmp).forEach((a) => { if (!a.sub && a.n != null && !a.code) flat.push({ p, a }); }));
  const near = (u, v) => Math.abs(u.a.x - v.a.x) < 0.03 && Math.abs(u.a.y - v.a.y) < 0.03;
  const fix = new Map(); let fstep = 0;
  const nOf = (f) => (fix.has(f.a) ? fix.get(f.a) : f.a.n);
  for (let i = 3; i < flat.length; i++) {
    const c = flat[i], P = flat[i - 1], Q = flat[i - 2], R = flat[i - 3];
    if (c.a.n >= 10 || nOf(P) < 10) continue;
    const s = P.p - Q.p;
    const ok3 = fix.has(P.a) || (s >= 1 && Q.p - R.p === s && nOf(P) === nOf(Q) + 1 && nOf(Q) === nOf(R) + 1 && near(P, Q) && near(Q, R));
    const step = fix.has(P.a) ? fstep : s;
    if (!ok3 || !near(c, P) || !step) continue;
    const k = (c.p - P.p) / step; if (!Number.isInteger(k) || k < 1 || k > 3) continue;
    const n2 = nOf(P) + k, N = flat[i + 1];
    // 뒤 번호가 그 줄기를 잇거나(n2 보다 크고 6 안, 6쪽 안) 뒤 번호도 같은 꼴로 잘린 것이어야 함 — 새 묶음의 진짜 1·2 를 14·20 으로 바꾸지 않게
    const cont = (M) => M && M.p - c.p <= 4 * step + 2 && ((M.a.n > n2 && M.a.n - n2 <= 6) || (M.a.n < 10 && near(M, c) && String(n2 + 1).startsWith(String(M.a.n)) && cont(flat[flat.indexOf(M) + 1])));
    if (!String(n2).startsWith(String(c.a.n)) || !cont(N)) continue;
    fix.set(c.a, n2); fstep = step;
    if (opts.dbg) console.log('틀: 앞 글자만 읽힌 번호 바로잡음 p' + (c.p + 1), c.a.n, '→', n2);
  }
  return fix.size ? A.map((l) => l.map((a) => (fix.has(a) ? { ...a, n: fix.get(a), relabel: true } : a))) : A;
}
// 분석표·정답표의 번호 칸: 한 쪽에 숫자만 있는 조각이 같은 세로줄(±0.02)에 셋 넘게 차례로 촘촘히(번호 하나에 줄 간격 0.07 안, 사이 번호 둘까지는 못 읽혀도 됨) 이어지고, 그 쪽에서 잡힌 번호가 모두 그 줄의 숫자이며
//  앞 15쪽 안에서 이미 문제 번호로 나온 번호들이면 → 문제를 되짚는 표 ('33 분모에 a_n 이 있음 → …')
function refRows(pages, A, opts) {
  if (X().rr) return A;
  const seen = new Map(); // 번호 → 마지막으로 나온 쪽
  return A.map((l, p) => {
    const mine = l.filter((a) => !a.sub && a.n != null && !a.code);
    let out = l;
    if (mine.length) {
      const nums = (pages[p]?.items || []).filter((o) => /^\s*\d{1,3}\s*$/.test(String(o.str))).map((o) => ({ o, n: parseInt(o.str, 10) })).sort((u, v) => u.o.y - v.o.y);
      let best = [];
      for (let i = 0; i < nums.length; i++) {
        const run = [nums[i]];
        for (let j = i + 1; j < nums.length; j++) { const last = run[run.length - 1]; const dn = nums[j].n - last.n; if (Math.abs(nums[j].o.x - last.o.x) < 0.02 && dn >= 1 && dn <= 3 && nums[j].o.y - last.o.y < 0.07 * dn && nums[j].o.y > last.o.y) run.push(nums[j]); }
        if (run.length > best.length) best = run;
      }
      const inRun = (a) => best.some((r) => Math.abs(r.o.x - a.x) < 0.004 && Math.abs(r.o.y - a.y) < 0.004);
      if (best.length >= 3 && mine.every(inRun) && mine.every((a) => seen.has(a.n) && p - seen.get(a.n) <= 15)) {
        for (const a of mine) opts.banned?.add(bkey(p, a));
        if (opts.dbg) console.log('틀: 되짚는 표 번호 뺌 p' + (p + 1), mine.map((a) => a.n).join(','));
        out = l.filter((a) => !mine.includes(a));
      }
    }
    for (const a of out) if (!a.sub && a.n != null && !a.code) seen.set(a.n, p);
    return out;
  });
}
