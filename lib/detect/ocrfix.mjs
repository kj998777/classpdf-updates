// 문제 찾기 — 글자 인식(스캔본) 결과 보정: 읽혔지만 빠진 번호 되살리기, 자리 추정
import { FOOTER_Y, HEADER_Y, half, ordY, isAnswerPage } from './candidates.mjs';

/**
 * 글자 인식: 읽히긴 했는데 규칙에 걸려 빠진 번호 되살리기.
 * 줄기가 이미 있으면(6개 이상) "줄기에 없는 번호 n 인데 n-1 이나 n+1 이 줄기에 있고, 그 이웃과 같은 쪽·옆 쪽에
 * 줄기 번호와 같은 크기·같은 표기(046 처럼 0 을 채운 꼴인지)의 숫자만 있는 칸" 은 번호로 넣음. 넣은 번호가 다시 이웃이 되어 이어 나감.
 * (쪽 맨 위 7% 안의 번호, 숫자 칸이 많은 쪽의 번호, 옆 단의 조금 작은 번호 — 065~071 — 등이 여기서 살아남)
 */
export function rescueWeak(pages, chain, opts = {}) {
  const base = chain.filter((a) => a.n != null && !a.sub);
  if (base.length < 3) return;
  const full = base.length >= 6; // 이웃으로 되살리기는 줄기가 6개 이상일 때만 (짧은 줄기는 끝 번호 고치기만)
  const style = chainStyle(base);
  const byN = weakCandidates(pages, chain, style);
  if (!byN.size) return;
  // 번호가 단원·묶음마다 01 부터 다시 시작하는 책(올림포스 등): 같은 번호가 여러 번 나오므로 묶음마다 따로 봄.
  // 묶음 = 읽는 차례로 번호가 작아지기 전까지. 묶음이 볼 수 있는 칸은 앞 묶음 끝 ~ 다음 묶음 시작 사이의 것만
  // (번호가 한 줄기인 문서는 묶음이 하나 → 예전과 같음)
  const segs = [];
  for (const a of base.slice().sort((p, q) => rkey(p) - rkey(q))) {
    const g = segs[segs.length - 1];
    if (g && a.n >= g[g.length - 1].n) g.push(a); else segs.push([a]);
  }
  segs.forEach((seg, k) => {
    const lo = k ? rkey(segs[k - 1][segs[k - 1].length - 1]) : -Infinity, hi = k + 1 < segs.length ? rkey(segs[k + 1][0]) : Infinity;
    const mine = new Map();
    for (const [n, list] of byN) { const l = list.filter((c) => rkey(c) > lo && rkey(c) < hi && !c.taken); if (l.length) mine.set(n, l); }
    const have = new Map(); // 번호 → 줄기의 그 번호 (되살린 것 포함)
    for (const a of seg) if (!have.has(a.n)) have.set(a.n, a);
    const before = chain.length;
    if (full && segs.length > 1 && style.padTwo) rescueHead(chain, seg, have, mine, style, opts);
    if (full) rescueByNeighbors(chain, have, mine, opts);
    if (full) rescueMisread(chain, have, mine, opts);
    rescueTail(chain, have, mine, opts);
    for (const c of chain.slice(before)) c.taken = true;
  });
}
/** 읽는 차례 (쪽 → 왼쪽·오른쪽 반 → 위에서 아래) */
const rkey = (a) => a.page * 100 + ordY(a);

/**
 * 묶음 맨 앞이 빠진 경우: 묶음이 10 부터 시작하는데 같은 쪽(또는 바로 앞 쪽) 그 앞에 02 · 04 · 05 · 06 이 같은 줄 맞춤으로 읽혀 있음
 * (07~09 를 인식이 놓쳐 줄기에 못 이어진 것). 묶음 첫 번호보다 앞에서, 번호가 거꾸로 작아지는 차례로 있는 칸을 묶음에 넣음.
 * 이웃 번호로 확인할 수 없으니 엄격하게: 0 을 채우는 책이면 한 자리는 0 을 채운 것만, 왼쪽 줄이 줄기 번호와 맞는 것만.
 */
function rescueHead(chain, seg, have, mine, style, opts) {
  const first = seg[0];
  if (first.n <= 1) return;
  const pool = [...mine.values()].flat().filter((c) => c.n < first.n && rkey(c) < rkey(first) && c.page >= first.page - 1
    && !(style.padTwo && c.n < 10 && !c.z) && style.cols.some((x) => Math.abs(x - c.x) < 0.02)).sort((a, b) => rkey(b) - rkey(a));
  let prev = first;
  for (const c of pool) {
    if (c.n >= prev.n || have.has(c.n)) continue;
    if (opts.dbg) console.log('되살림(묶음 앞)', (c.page + 1) + ':' + c.n);
    have.set(c.n, c); chain.push(c); prev = c;
  }
}

/** 줄기 번호들의 모양: 글자 높이(가운데 값), 0 을 채운 표기("046")인지, (안 채운 문서면) 번호들의 왼쪽 줄 */
function chainStyle(base) {
  const hs = base.map((a) => a.h).sort((x, y) => x - y);
  const zr = base.filter((a) => a.z).length / base.length;
  // "01 02 … 09 10 11" 처럼 한 자리만 0 을 채우는 책 (두 자리부터는 0 이 없음)
  const one = base.filter((a) => a.n < 10);
  const padTwo = one.length >= 3 && one.filter((a) => a.z).length >= one.length * 0.7 && base.some((a) => a.n >= 10 && !a.z);
  return {
    mh: hs[hs.length >> 1],
    padded: padTwo || zr >= 0.7 ? true : zr <= 0.1 ? false : null, // 섞였으면 안 따짐
    padTwo,
    colX: zr <= 0.1 ? [...new Set(base.map((a) => Math.round(a.x * 100) / 100))] : [],
    cols: [...new Set(base.map((a) => Math.round(a.x * 100) / 100))],
  };
}

// 숫자만 있는 칸: "046" · "055'" · "*030"
const WEAK_BARE = /^[^\d가-힣A-Za-z]{0,2}(\d{1,4})[^\d가-힣A-Za-z]{0,3}$/;
// 번호 뒤 꼬리표: "078②서술형" (0 을 채웠거나 세 자리일 때만), "0136 중" · "0135중서술형"
const WEAK_TAGGED3 = /^(0\d{2}|[1-9]\d{2})(?=[^\d\s.,=+\-×÷])[^\d]{1,8}$/;
const WEAK_TAGGED4 = /^([01]\d{3})(?:\s*[^\d\s]{1,8}){0,3}$/;
// 줄 맨 앞 번호의 점·띄어쓰기를 잘못 읽은 줄: "6.1보다 큰 두 실수"(6. 1보다) · "10 실수 a에 대하여"(10. 실수)
const WEAK_LINE = /^(\d{1,3})(?:[.)]\s*(?=\S)|\s+(?=[가-힣]{2}))/;

/** 번호일 수도 있는 칸들을 번호별로 모음 (줄기 번호와 같은 크기·표기, 줄 맨 앞, 이미 줄기에 있는 자리는 제외) */
// 번호 뒤에 한 칸 띄고 식·글이 한 조각으로 읽힌 줄: "13 f(x)=-x2+4" · "18 다항함수f(x)가" · "04 f(x)=" (줄기 번호와 왼쪽 줄이 맞을 때만 봄)
const WEAK_LEAD = /^(\d{1,3})\s+(?=\S)(?!\d+\s*$)/;

function weakCandidates(pages, chain, { mh, padded, padTwo, colX, cols }) {
  const byN = new Map();
  const lined = (it, tol) => colX.some((x) => Math.abs(x - it.x) < tol);
  const linedAny = (it, tol) => cols.some((x) => Math.abs(x - it.x) < tol);
  pages.forEach((pg, pi) => {
    const items = pg.items || [];
    for (const it of items) {
      const t = it.str.trim();
      // 보기 번호 뒤 숫자 "④ 12" 는 번호가 아님
      if (/^[①-⑳]/.test(t)) continue;
      let m = WEAK_BARE.exec(t) || WEAK_TAGGED3.exec(t) || WEAK_TAGGED4.exec(t);
      // 0 을 안 채운 문서: 줄기 번호들과 왼쪽 줄이 맞는 칸만 (풀이 속 숫자 제외). 잘못 읽은 줄 꼴(WEAK_LINE)도 이때만 봄
      let loose = !m && colX.length ? WEAK_LINE.exec(t) : null;
      // 번호 뒤 점을 잘못 읽은 줄: "24.1 …"(점 뒤 숫자) · "271 두 상수"(점 → 1). 앞뒤 번호가 다 있을 때만 씀 (dotfix, 11/16 이해원 모의고사)
      let dotfix = false;
      if (!m && colX.length && !padTwo) { const d = /^(\d{1,2})(?:\.\d|[1l](?=\s+[^\d\s]))/.exec(t); if (d && lined(it, 0.02) && (!loose || loose[1] === d[1])) { loose = d; dotfix = true; } }
      if (loose && !lined(it, 0.02)) continue;
      if (!m && !loose && padTwo) { loose = WEAK_LEAD.exec(t); if (loose && !linedAny(it, 0.02)) continue; }
      if (m && colX.length && !lined(it, 0.03)) continue;
      // 번호 앞자리 위에 풀이 낙서가 겹쳐 한 글자 한글로 읽힌 줄: "고2.. 좌표평면의" (12) · "김4일 양수 k에" (14) — 학생이 쓴 시험지 스캔 (12/03).
      // 몇 번인지 모르니 잘못 읽은 번호 되살리기(앞뒤 번호 사이에 빠진 개수만큼 딱 있을 때)에만 씀
      if (!m && !loose && colX.length && !padTwo) {
        const sc = /^([가-힣])(\d)(?:\.|[가-힣]\s)/.exec(t);
        if (sc && lined(it, 0.02) && it.h >= mh * 0.7 && it.h <= mh * 1.5 && it.y >= HEADER_Y && it.y <= FOOTER_Y && !onChain(chain, pi, it)) {
          if (!byN.has(-1)) byN.set(-1, []);
          byN.get(-1).push({ n: -1, x: it.x, y: it.y, h: it.h, w: it.w, z: false, page: pi, rescued: true, raw: '?' + sc[2], scrib: true });
        }
        continue;
      }
      m = m || loose;
      if (!m || it.y < HEADER_Y || it.y > FOOTER_Y) continue;
      const raw = m[1], z = raw[0] === '0', n = parseInt(raw, 10);
      // 한 자리만 0 을 채우는 책: 두 자리부터는 0 이 없는 게 맞고, 0 없이 읽힌 한 자리("8" ← 08)는 왼쪽 줄이 맞을 때만
      if (padTwo ? n < 1 || (n >= 10 && z) || (n < 10 && !z && !(linedAny(it, 0.02) && /^\d$/.test(t))) : n < 1 || (padded != null && z !== padded && !(padded && raw.length >= 3 && n >= 100))) continue;
      const [hMin, hMax] = dotfix ? [0.55, 2.2] : loose ? [0.55, 1.7] : [padTwo ? 0.65 : z || colX.length ? 0.7 : 0.85, 1.4];
      if (it.h < mh * hMin || it.h > mh * hMax) continue;
      // 같은 줄 바로 왼쪽에 글이 붙어 있으면 줄 맨 앞이 아님
      const cy = it.y + it.h / 2;
      const before = items.some((o) => o !== it && o.str.trim() && Math.abs(o.y + o.h / 2 - cy) < Math.max(o.h, it.h) * 0.6 && o.x < it.x
        && o.x + o.w > it.x - (raw.length >= 3 || loose ? 0.012 : o.w > 0.3 ? 0.008 : 0.025) && o.x + o.w < it.x + 0.01);
      if (before || onChain(chain, pi, it)) continue;
      if (!byN.has(n)) byN.set(n, []);
      byN.get(n).push({ n, x: it.x, y: it.y, h: it.h, w: it.w, z, page: pi, rescued: true, raw, ...(loose && !dotfix ? { line: true } : {}), ...(padTwo && n < 10 && !z ? { unpad: true } : {}), ...(dotfix ? { unpad: true } : {}) });
    }
  });
  return byN;
}
const onChain = (chain, page, it) => chain.some((c) => c.page === page && Math.abs(c.y - it.y) < 0.012 && Math.abs(c.x - it.x) < 0.04);

/** 줄기에 없는 번호 n 의 이웃(n-1, n+1)이 줄기에 있고, 그 이웃과 읽는 차례가 맞는 칸이 딱 하나면 번호로. 넣은 번호가 다시 이웃이 됨 */
function rescueByNeighbors(chain, have, byN, opts) {
  const fits = (c, lo, hi) => {
    // 앞뒤 번호가 다 있으면 그 사이(읽는 차례)에만 있으면 됨 — 쪽이 떨어져 있어도 (107 … 단원 표지 3쪽 … 108 109)
    if (lo && hi) return rkey(c) > rkey(lo) && rkey(c) < rkey(hi);
    if (lo && (c.page < lo.page || c.page > lo.page + 1 || (c.page === lo.page && half(c) === half(lo) && c.y <= lo.y) || (c.page === lo.page && half(c) < half(lo)))) return false;
    if (hi && (c.page > hi.page || c.page < hi.page - 1 || (c.page === hi.page && half(c) === half(hi) && c.y >= hi.y) || (c.page === hi.page && half(c) > half(hi)))) return false;
    return true;
  };
  for (let more = true, guard = 0; more && guard < 400; guard++) {
    more = false;
    for (const [n, list] of byN) {
      if (have.has(n)) continue;
      const lo = have.get(n - 1), hi = have.get(n + 1);
      if (!lo && !hi) continue;
      // (0 없이 읽힌 한 자리 "8" 은 앞뒤 번호가 다 있을 때만 — 그래프 눈금·보기 숫자와 헷갈리므로)
      const fit = list.filter((c) => fits(c, lo, hi) && !(c.unpad && !(lo && hi)));
      if (fit.length !== 1) continue;
      if (opts.dbg) console.log('되살림', (fit[0].page + 1) + ':' + n);
      have.set(n, fit[0]); chain.push(fit[0]); more = true;
    }
  }
}

/** 읽은 숫자 raw 가 번호 n 과 한 글자만 다르거나(111 → "171") 한 글자 빠졌나(0196 → "019") */
function misreadOf(raw, n) {
  // 두 자리 번호 앞의 가는 "1" 을 못 읽음: "3. 실수 집합…" ← 13 (12/03 학교 시험지 스캔)
  if (raw.length === 1 && n >= 10 && n < 20 && String(n)[1] === raw) return true;
  const t = String(n).padStart(raw.length, '0');
  if (t.length === raw.length && [...t].filter((ch, k) => ch !== raw[k]).length <= 1) return true;
  const t2 = String(n).padStart(raw.length + 1, '0');
  return raw.length >= 3 && t2.length === raw.length + 1 && [...t2].some((_, k) => t2.slice(0, k) + t2.slice(k + 1) === raw);
}

/** 숫자를 잘못 읽은 번호: 이웃 번호 lo·hi 사이(읽는 차례)에 같은 모양의 숫자 칸이 빠진 개수만큼 딱 있으면 차례대로 그 번호 */
function rescueMisread(chain, have, byN, opts) {
  const cols = [...have.values()].map((a) => a.x);
  const pool = [...byN.values()].flat().filter((c) => have.get(c.n) !== c && cols.some((x) => Math.abs(x - c.x) < 0.03));
  const key = (a) => a.page * 100 + ordY(a);
  const ns = [...have.keys()].sort((a, b) => a - b);
  for (let i = 0; i + 1 < ns.length; i++) {
    const lo = have.get(ns[i]), hi = have.get(ns[i + 1]), miss = ns[i + 1] - ns[i] - 1;
    if (miss < 1 || miss > 3 || hi.page - lo.page > 1 || key(hi) <= key(lo)) continue;
    const near = (c) => { for (let n = ns[i] + 1; n < ns[i + 1]; n++) if (misreadOf(c.raw, n)) return true; return false; };
    const mid = pool.filter((c) => near(c) && key(c) > key(lo) && key(c) < key(hi) && !onChain(chain, c.page, c)).sort((a, b) => key(a) - key(b));
    // 후보가 더 많으면: 번호 뒤에 문장이 이어지는 줄("1. 두 직선 …" ← 9)만 — 덩그러니 있는 숫자(그림 눈금·보기)는 빼고 (12/03)
    if (mid.length > miss) { const ln = mid.filter((c) => c.line || c.scrib); if (ln.length === miss) mid.splice(0, mid.length, ...ln); }
    // 그래도 많으면: 번호 세로줄에 딱 붙은 것만 (<보기>의 "ㄱ." 을 "7." 로 읽은 줄은 조금 안쪽)
    if (mid.length > miss) {
      const colOf = (c) => { const v = [...have.values()].filter((a) => half(a) === half(c)).map((a) => a.x).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : c.x; };
      const tight = mid.filter((c) => (c.line || c.scrib) && Math.abs(c.x - colOf(c)) < 0.01);
      if (tight.length === miss) mid.splice(0, mid.length, ...tight);
    }
    if (mid.length !== miss) continue;
    mid.forEach((c, j) => { c.n = ns[i] + 1 + j; if (opts.dbg) console.log('되살림(잘못 읽음)', (c.page + 1) + ':' + c.n); chain.push(c); });
  }
}

/** 끝 번호 잘못 읽음 */
function rescueTail(chain, have, byN, opts) {
  const cols = [...have.values()].map((a) => a.x);
  const pool = [...byN.values()].flat().filter((c) => have.get(c.n) !== c && cols.some((x) => Math.abs(x - c.x) < 0.03));
  const key = (a) => a.page * 100 + ordY(a);
  const ns = [...have.keys()].sort((a, b) => a - b);
  // 묶음 맨 끝: 마지막 번호 바로 아래(같은 쪽·같은 세로줄·같은 크기)에 다음 번호를 한 글자 틀리게 읽은 칸이 딱 하나 ("10" 아래 "17" → 11)
  if (ns.length >= 2) {
    const last = have.get(ns[ns.length - 1]), want = ns[ns.length - 1] + 1;
    const tail = pool.filter((c) => c.page === last.page && key(c) > key(last) && Math.abs(c.x - last.x) < 0.012 && c.h / last.h > 0.8 && c.h / last.h < 1.25
      && c.n !== want && String(c.raw).length >= 2 && misreadOf(c.raw, want) && !onChain(chain, c.page, c));
    const others = pool.filter((c) => c.page === last.page && key(c) > key(last) && Math.abs(c.x - last.x) < 0.012 && !tail.includes(c));
    if (tail.length === 1 && !others.length) { const c = tail[0]; c.n = want; if (opts.dbg) console.log('되살림(끝 번호 잘못 읽음)', (c.page + 1) + ':' + c.n); chain.push(c); }
  }
}

// 문항 코드: EBS 교재(올림포스·수능특강 등)는 문제 번호 바로 옆에 "26457-0042" 같은 일련번호가 문제마다 하나씩 붙음
const ITEM_CODE = /^\D{0,2}(\d{4,6})\s*[-–]\s*(\d{3,4})\D{0,2}$/;

/**
 * 글자 인식: 문제마다 번호 옆에 일련번호(문항 코드)가 붙는 책에서, 번호는 못 읽었는데 코드는 읽힌 문제.
 * 줄기 번호 대부분(6개 이상, 60% 이상) 옆에 코드가 있으면 그런 책으로 보고, 주인 없는 코드 자리마다 문제를 하나 놓음.
 * 번호는 코드 차이로 셈: 코드가 3 큰 문제는 번호도 3 큼 (번호가 01 부터 다시 시작하는 경계에서는 뒤쪽 이웃 기준이 1 이상이면 그쪽)
 */
export function rescueByCodes(pages, chain, opts = {}) {
  const base = chain.filter((a) => a.n != null && !a.sub);
  if (base.length < 6) return;
  const codes = pages.map((pg) => (pg.items || []).map((it) => { const m = ITEM_CODE.exec(it.str.trim()); return m ? { it, pre: m[1], code: parseInt(m[2], 10) } : null; }).filter(Boolean));
  if (codes.reduce((s, l) => s + l.length, 0) < 6) return;
  const used = new Set(), tagged = [];
  for (const a of base) {
    const c = codes[a.page].find((c) => !used.has(c) && Math.abs(c.it.y + c.it.h / 2 - (a.y + a.h / 2)) < Math.max(a.h, c.it.h) * 0.8 && c.it.x > a.x && c.it.x - a.x < 0.09);
    if (c) { used.add(c); tagged.push({ a, c }); }
  }
  if (tagged.length < 6 || tagged.length < base.length * 0.6) return;
  // 코드 앞자리(책 번호)가 다수와 같은 것만
  const preCount = new Map();
  for (const t of tagged) preCount.set(t.c.pre, (preCount.get(t.c.pre) || 0) + 1);
  const pre = [...preCount].sort((p, q) => q[1] - p[1])[0][0];
  const med = (v) => v.slice().sort((p, q) => p - q)[v.length >> 1];
  const dx = med(tagged.map((t) => t.c.it.x - t.a.x)), dy = med(tagged.map((t) => t.c.it.y - t.a.y)), mh = med(tagged.map((t) => t.a.h)), mw = med(tagged.map((t) => t.a.w || 0.03));
  const known = tagged.filter((t) => t.c.pre === pre).map((t) => ({ code: t.c.code, n: t.a.n })).sort((p, q) => p.code - q.code);
  const add = [];
  pages.forEach((pg, pi) => {
    for (const c of codes[pi]) {
      if (used.has(c) || c.pre !== pre || c.it.y < HEADER_Y || c.it.y > FOOTER_Y) continue;
      const pos = { x: c.it.x - dx, y: c.it.y - dy };
      if (chain.some((k) => k.page === pi && Math.abs(k.y - pos.y) < 0.015 && Math.abs(k.x - pos.x) < 0.05)) continue;
      if (known.some((k) => k.code === c.code) || add.some((k) => k.code === c.code)) continue; // 같은 코드가 또 읽힘
      const lo = known.filter((k) => k.code < c.code).pop(), hi = known.find((k) => k.code > c.code);
      const byHi = hi && hi.code - c.code <= 12 ? hi.n - (hi.code - c.code) : 0, byLo = lo && c.code - lo.code <= 12 ? lo.n + (c.code - lo.code) : 0;
      const n = byHi >= 1 ? byHi : byLo;
      if (n < 1) continue;
      if (opts.dbg) console.log('되살림(문항 코드)', (pi + 1) + ':' + n, c.it.str.trim());
      add.push({ code: c.code, a: { n, x: pos.x, y: pos.y, h: mh, w: mw, z: n < 10, page: pi, rescued: true, inferred: true } });
    }
  });
  for (const k of add) chain.push(k.a);
}

/**
 * 글자 인식: 한 쪽에 한 문제씩 같은 자리에 번호가 있는 책(N제·드릴)에서 번호를 못 읽은 쪽.
 * 앞 쪽이 n-1, 뒤 쪽이 n+1 이고 그 쪽에 번호 자리 아래로 글이 있으면 같은 자리에 n.
 */
export function inferSingles(pages, chain, opts = {}) {
  const by = new Map();
  for (const a of chain) { if (!by.has(a.page)) by.set(a.page, []); by.get(a.page).push(a); }
  const single = [...by.values()].filter((l) => l.length === 1).map((l) => l[0]);
  if (single.length < 5 || single.length < by.size * 0.7) return;
  const med = (v) => v.slice().sort((p, q) => p - q)[v.length >> 1];
  // 번호 자리: 모든 쪽이 같은 자리거나, 펼침면 책이라 짝수 쪽·홀수 쪽이 서로 다른 자리 (이해원 N제 — 12/02)
  const spotOf = (l) => ({ x: med(l.map((a) => a.x)), y: med(l.map((a) => a.y)), h: med(l.map((a) => a.h)) });
  const fits = (l, sp) => l.filter((a) => Math.abs(a.x - sp.x) < 0.04 && Math.abs(a.y - sp.y) < 0.03).length >= l.length * 0.7;
  let spot;
  const all1 = spotOf(single);
  if (fits(single, all1)) spot = () => all1;
  else {
    const ev = single.filter((a) => a.page % 2 === 0), od = single.filter((a) => a.page % 2 === 1);
    if (ev.length < 3 || od.length < 3) return;
    const se = spotOf(ev), so = spotOf(od);
    if (!fits(ev, se) || !fits(od, so)) return;
    spot = (p) => (p % 2 === 0 ? se : so);
  }
  // (12/02) 문제 쪽 사이에 설명 쪽이 끼는 책(드릴: 문제 · Comment · 문제 …)은 문제가 두 쪽마다 — 쪽 간격(step)을 재서 같은 방식으로
  const ord = single.slice().sort((p, q) => p.page - q.page);
  const steps = [];
  for (let k = 1; k < ord.length; k++) if (ord[k].n - ord[k - 1].n === 1) steps.push(ord[k].page - ord[k - 1].page);
  const step = steps.length >= 4 ? med(steps) : 1;
  if (step < 1 || step > 3 || (steps.length >= 4 && steps.filter((d) => d === step).length < steps.length * 0.7)) return;
  const body = (p) => {
    const items = pages[p].items || [], sp = spot(p);
    if (isAnswerPage(items)) return false;
    return items.filter((o) => o.y > sp.y + 0.015 && o.y < sp.y + 0.14 && o.x < sp.x + 0.25 && o.x > sp.x - 0.05 && o.str.trim().length >= 4).length >= 2;
  };
  const put = (n, p) => { const sp = spot(p); return { n, x: sp.x, y: sp.y, h: sp.h, w: 0.03, page: p, inferred: true }; };
  const add = [];
  // 빈 번호 1~3개: 앞뒤 번호 사이의 쪽 수가 딱 맞고(번호 하나에 step 쪽) 그 쪽마다 번호 자리 아래로 글이 있으면 채움
  for (let k = 1; k < ord.length; k++) {
    const lo = ord[k - 1], hi = ord[k], miss = hi.n - lo.n - 1;
    if (lo.sub || hi.sub || miss < 1 || miss > 3 || hi.page - lo.page !== step * (miss + 1)) continue;
    const ps = []; for (let m = 1; m <= miss; m++) ps.push(lo.page + step * m);
    if (ps.some((p) => by.has(p) || !body(p))) continue;
    if (opts.dbg) console.log('자리 추정', ps.map((p, m) => (p + 1) + ':' + (lo.n + 1 + m)).join(' '));
    ps.forEach((p, m) => add.push(put(lo.n + 1 + m, p)));
  }
  // 묶음 맨 앞의 1 을 못 읽은 쪽: 2 로 시작하는 묶음의 한 간격 앞 쪽에, 번호 자리에 (잘못 읽힌) 큰 글자가 있고 아래로 글이 있으면 1
  // (테두리만 있는 큰 숫자 "01" 을 "어" 로 읽음 — 드릴)
  for (let k = 0; k < ord.length; k++) {
    const a = ord[k], p = a.page - step;
    if (a.n !== 2 || a.sub || p < 0 || by.has(p) || (k > 0 && ord[k - 1].n === 1) || !body(p)) continue;
    const sp = spot(p);
    const hitSpot = (pages[p].items || []).some((o) => Math.abs(o.x - sp.x) < 0.04 && Math.abs(o.y - sp.y) < 0.03 && o.h > sp.h * 0.6 && o.str.trim().length <= 3);
    if (!hitSpot) continue;
    if (opts.dbg) console.log('자리 추정(맨 앞)', (p + 1) + ':1');
    add.push(put(1, p));
  }
  chain.push(...add);
  // 책 앞쪽(구성·일러두기)의 숫자: 번호 자리가 뚜렷한 책인데, 자리에 맞는 첫 번호보다 앞 쪽에 있고 자리가 안 맞는 번호는 뺌 (이해원 N제 7·10·11쪽의 "1 2 5 · 7 · 1 2 3")
  const conf = (a) => { const sp = spot(a.page); return Math.abs(a.x - sp.x) < 0.04 && Math.abs(a.y - sp.y) < 0.03; };
  const firstOk = Math.min(...chain.filter(conf).map((a) => a.page));
  const junk = chain.filter((a) => a.page < firstOk && !conf(a));
  if (junk.length && junk.length <= 12 && junk.length < chain.length * 0.25) {
    if (opts.dbg) console.log('앞쪽 숫자 뺌(자리 안 맞음)', junk.map((a) => (a.page + 1) + ':' + a.n).join(' '));
    for (const a of junk) chain.splice(chain.indexOf(a), 1);
  }
}

/**
 * 글자 인식: 번호가 다시 작아지며 시작하는 한두 개짜리 꼬리(1~24 뒤의 "1." "3.")가 글 없이 숫자만 덩그러니면
 * 손글씨·풀이 속 숫자 — 뺌. chain 은 읽는 차례로 정렬돼 있어야 함 (그 자리에서 줄임)
 */
export function dropLonelyTail(pages, chain, opts = {}) {
  if (chain.length < 8) return;
  const lonely = (a) => {
    const items = pages[a.page].items || [];
    const it = items.find((o) => Math.abs(o.x - a.x) < 0.004 && Math.abs(o.y - a.y) < 0.004);
    if (!it || !/^\s*\d{1,3}\s*[.)]?\s*$/.test(it.str) || /^\s*0\d\s*$/.test(it.str)) return false; // ("01" 처럼 0 을 채운 번호는 손글씨·풀이 속 숫자가 아님)
    const cy = it.y + it.h / 2;
    return !items.some((o) => o !== it && Math.abs(o.y + o.h / 2 - cy) < Math.max(o.h, it.h) * 0.7 && o.x > it.x && o.x - (it.x + it.w) < 0.1 && /[가-힣]{2}/.test(o.str));
  };
  for (let i = chain.length - 1; i > 0; i--) {
    if (chain[i].n == null || chain[i - 1].n == null || chain[i].n >= chain[i - 1].n) continue;
    const tail = chain.slice(i);
    if (tail.length <= 2 && i >= 8 && tail.every((a) => !a.sub && !a.labeled && lonely(a))) { if (opts.dbg) console.log('꼬리 뺌', tail.map((a) => a.n).join(',')); chain.length = i; }
    break;
  }
}

/**
 * 글자 인식: 문제 번호가 본문보다 훨씬 큰 숫자(2배 안팎)로 쪽 왼쪽 같은 자리에 찍힌 책 (한 쪽에 한두 문제, 옆은 풀이 칸).
 * 번호가 연한 색이라 인식이 자주 틀리고(11 → "17", 12 → "2") 줄기가 안 이어져, 대신 체크리스트·꼬리말 숫자가 줄기로 뽑히던 것.
 * 큰 숫자 칸이 같은 왼쪽 줄에 5개 이상(4쪽 이상)이고 지금 줄기가 그 칸들과 거의 안 겹치면, 큰 숫자 칸들을 문제로 삼음.
 * 번호는 읽는 차례에 맞춰 고침: 이웃 다수가 가리키는 차례(번호 − 순서)를 따름. 돌려주는 값: 새 줄기 또는 null
 */
export function bigNumberChain(pages, chain, opts = {}) {
  const big = [];
  pages.forEach((pg, pi) => {
    const items = pg.items || [];
    if (isAnswerPage(items)) return;
    const hs = items.filter((o) => o.str.trim().length >= 6).map((o) => o.h).sort((p, q) => p - q);
    const body = hs.length ? hs[hs.length >> 1] : 0.015;
    for (const it of items) {
      const m = /^[^\d가-힣A-Za-z]?(\d{1,3})[^\d가-힣A-Za-z]?$/.exec(it.str.trim());
      if (!m || it.y < HEADER_Y + 0.02 || it.y > FOOTER_Y - 0.03) continue;
      if (it.h < Math.max(0.026, body * 1.7)) continue;
      big.push({ n: parseInt(m[1], 10), x: it.x, y: it.y, h: it.h, w: it.w, page: pi, z: m[1][0] === '0' });
    }
  });
  if (big.length < 5) return null;
  // 가장 많이 모인 왼쪽 줄 (쪽의 왼쪽·오른쪽 반마다 따로 — 펼침면 두 쪽이 한 장인 책)
  const colOf = (a) => Math.round(a.x / 0.03);
  const count = new Map();
  for (const a of big) for (const k of [colOf(a) - 1, colOf(a), colOf(a) + 1]) count.set(k, (count.get(k) || 0) + 1);
  const best = [...count].sort((p, q) => q[1] - p[1])[0][0];
  let g = big.filter((a) => Math.abs(colOf(a) - best) <= 1);
  // (12/02) 손글씨가 많은 쪽은 '본문 글자 높이'가 커져 같은 번호가 큰 숫자로 안 잡힘(신선해 12번) → 같은 왼쪽 줄·같은 크기의 숫자 칸을 한 번 더 모음
  if (g.length >= 5) {
    const hs = g.map((a) => a.h).sort((p, q) => p - q), mh = hs[hs.length >> 1];
    const xs = g.map((a) => a.x).sort((p, q) => p - q), mx = xs[xs.length >> 1];
    pages.forEach((pg, pi) => {
      const items = pg.items || [];
      if (isAnswerPage(items)) return;
      for (const it of items) {
        const m = /^[^\d가-힣A-Za-z]?(\d{1,3})[^\d가-힣A-Za-z]?$/.exec(it.str.trim());
        if (!m || it.y < HEADER_Y + 0.02 || it.y > FOOTER_Y - 0.03) continue;
        if (Math.abs(it.x - mx) > 0.02 || it.h < mh * 0.8 || it.h > mh * 1.25) continue;
        if (g.some((a) => a.page === pi && Math.abs(a.y - it.y) < 0.01)) continue;
        g.push({ n: parseInt(m[1], 10), x: it.x, y: it.y, h: it.h, w: it.w, page: pi, z: m[1][0] === '0' });
      }
    });
  }
  g.sort((a, b) => rkey(a) - rkey(b));
  const pagesWith = new Set(g.map((a) => a.page)).size;
  if (g.length < 5 || pagesWith < 4 || g.length > pagesWith * 4 || g.length < big.length * 0.6) return null; // (big 에는 다른 줄의 큰 숫자도 있음)
  // 지금 줄기가 이 칸들과 얼마나 겹치나 — 많이 겹치면 줄기가 이미 맞게 찾은 것
  const hit = chain.filter((c) => g.some((a) => a.page === c.page && Math.abs(a.y - c.y) < 0.02 && Math.abs(a.x - c.x) < 0.05)).length;
  // (줄기가 전부 이 칸들이고 빠진 칸만 있으면 — 번호를 잘못 읽어 줄기에 못 든 것 — 그때도 큰 숫자 칸 전체로)
  const subset = hit === chain.length && g.length >= hit + 2; // (하나만 더 있는 건 표지·단원 쪽의 큰 숫자일 수 있어 건드리지 않음)
  // (12/02) 큰 번호 칸이 뚜렷한 책(12칸 이상)인데 줄기가 그중 일부만 잡고 작은 글씨 숫자(손글씨 정리의 1 2 3)를 섞어 잡은 경우:
  // 큰 번호 칸만 남김 (신선해: 줄기가 17·18 대신 필기 속 5·7 을 잡음)
  const inG = (c) => g.some((a) => a.page === c.page && Math.abs(a.y - c.y) < 0.02 && Math.abs(a.x - c.x) < 0.05);
  // 줄기에만 있는 번호들이 한 세로줄에 모여 있으면(두 단 책의 오른쪽 단 등) 진짜 번호 — 흩어져 있으면 필기·풀이 속 숫자
  const ex = chain.filter((c) => !inG(c));
  const exs = ex.map((c) => c.x).sort((p, q) => p - q), exm = exs[exs.length >> 1];
  const lined = ex.length && ex.filter((c) => Math.abs(c.x - exm) < 0.03).length >= ex.length * 0.7;
  if (opts.dbg) console.log('큰 번호 칸', g.length, '줄기', chain.length, '겹침', hit, '줄기에만', ex.length, lined ? '(한 줄)' : '(흩어짐)');
  const mixed = !subset && chain.length && hit >= chain.length * 0.5 && g.length >= 12 && g.length - hit >= 3 && ex.length >= 3 && !lined;
  if (chain.length && !subset && !mixed && (hit >= chain.length * 0.5 || g.length < chain.length * 0.6)) return null;
  // 번호 고치기: c = 번호 − 순서. 앞뒤 2칸씩에서 가장 많은 c 를 따름 (둘 이상이 같을 때만)
  // 번호 고치기. 믿는 번호 = 읽는 차례로 "같거나(풀이 쪽에 문제가 한 번 더 실림) 건너뛴 칸 수 이하로 커지는" 가장 긴 줄.
  // 나머지는 앞뒤 믿는 번호에 맞춤. 단, 앞보다 작아진 번호는 새 묶음이 1 부터 다시 시작한 것일 수 있어 그대로 둠
  const N = g.length, len = new Array(N).fill(1), prev = new Array(N).fill(-1);
  // ("0]" 처럼 0 으로 읽힌 칸은 번호를 못 읽은 것 — 믿는 줄에 넣지 않고 아래에서 앞뒤에 맞춤)
  for (let i = 0; i < N; i++) { if (g[i].n < 1) { len[i] = 0; continue; } for (let j = 0; j < i; j++) { if (g[j].n < 1) continue; const d = g[i].n - g[j].n; if (d >= 0 && d <= i - j + 2 && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; } } }
  let end = 0; for (let i = 1; i < N; i++) if (len[i] > len[end]) end = i;
  const trust = new Set(); for (let i = end; i >= 0; i = prev[i]) trust.add(i);
  const fixed = g.map((a, i) => {
    if ((trust.has(i) || trust.size < 3) && a.n >= 1) return a;
    let ip = i - 1; while (ip >= 0 && !trust.has(ip)) ip--;
    let iq = i + 1; while (iq < N && !trust.has(iq)) iq++;
    const p = ip >= 0 ? g[ip].n : null, q = iq < N ? g[iq].n : null;
    let n = a.n;
    // (12/02: 앞뒤 믿는 번호 사이에 칸 수가 딱 맞을 때만 고침 — 10 [17] [2] 13 → 11 12.
    //  딱 안 맞으면 주제마다 번호가 다시 시작하는 책(신선해: … 19 20 | 2 3 | 13 14 …)이라 읽은 그대로 둠. 예전엔 전부 20 으로 바뀌었음)
    //  (12/14) 다만 믿는 줄 밖 번호끼리 연달아 이어지면(15 [21] [22] 18 …) 잘못 읽은 게 아니라 쪽 차례가 섞인 것 — 두 칸을 따로 잘못 읽어 우연히 이어질 일은 거의 없음 → 읽은 그대로 (드릴7: 21·22 가 16·17 로 바뀌었음)
    const runs = (i > 0 && !trust.has(i - 1) && g[i - 1].n >= 1 && a.n - g[i - 1].n === 1) || (i + 1 < N && !trust.has(i + 1) && g[i + 1].n - a.n === 1);
    if (p != null && q != null) { if (q - p === iq - ip && !(runs && !(globalThis.__X && globalThis.__X.rn))) n = p + (i - ip); }
    // (맨 앞은 견줄 앞 번호가 없어 읽은 그대로 둠 — 쪽 순서가 섞인 스캔에서 07 이 1 로 바뀌던 것, 12/02)
    // (12/03: 'p + 1' 이면 믿는 줄 뒤의 칸이 모두 같은 번호(47 47 47 …)가 됐음 — 스텝1 수학1 137~156쪽) → 칸 수만큼 이어서
    else if (p != null && a.n > p + (i - ip)) n = p + (i - ip); // 맨 뒤: 너무 크게 뛴 번호만 (작아진 번호는 다시 시작)
    if (a.n < 1) n = i > 0 && g[i - 1].n >= 1 ? g[i - 1].n + 1 : i + 1 < N && g[i + 1].n > 1 ? g[i + 1].n - 1 : 1; // 0 으로 읽힌 칸: 바로 앞 번호에 이어서
    return n === a.n ? a : { ...a, n, rescued: true };
  });
  // 묶음이 2 로 시작하면: 같은 쪽 위나 바로 앞 쪽에, 같은 왼쪽 줄·같은 크기인데 숫자로 안 읽힌 짧은 칸("이" ← 테두리만 있는 01)이 있으면 1 (신기해 — 12/02)
  {
    const hs2 = g.map((a) => a.h).sort((p, q) => p - q), mh2 = hs2[hs2.length >> 1];
    const xs2 = g.map((a) => a.x).sort((p, q) => p - q), mx2 = xs2[xs2.length >> 1];
    for (let i = 0; i < fixed.length; i++) {
      const a = fixed[i];
      if (a.n !== 2 || (i > 0 && fixed[i - 1].n === 1)) continue;
      let hit = null;
      for (const pi of [a.page, a.page - 1]) {
        if (hit || pi < 0 || (i > 0 && fixed[i - 1].page === pi && pi !== a.page)) continue;
        for (const it of (pages[pi].items || [])) {
          const t = it.str.trim();
          if (t.length > 2 || /^\d/.test(t) || Math.abs(it.x - mx2) > 0.02 || it.h < mh2 * 0.8 || it.h > mh2 * 1.25) continue;
          if (pi === a.page && it.y > a.y - 0.05) continue;
          if (it.y < HEADER_Y + 0.02 || it.y > FOOTER_Y - 0.03) continue;
          hit = { n: 1, x: it.x, y: it.y, h: it.h, w: it.w, page: pi, z: true, rescued: true };
        }
      }
      if (hit) { fixed.splice(i, 0, hit); i++; }
    }
  }
  if (opts.dbg) console.log('큰 번호 책' + (mixed ? '(섞임)' : '') + ':', fixed.map((a, i) => (a.page + 1) + ':' + a.n + (a.rescued ? '*' : '')).join(' '));
  return fixed;
}
