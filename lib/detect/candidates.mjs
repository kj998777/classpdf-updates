// 문제 찾기 — 글자에서 번호 후보 고르기 (쪽 하나)

// 줄 맨 앞의 문제 번호: "1."  "01"  "12)"  "1. 함수…" (뒤에 바로 글자 붙은 "5 지선다형", "300문제" 는 제외)
// 문제집의 네 자리 번호 "0021" "0024 2020년 3월 학평" (앞이 0·1 → 연도 2020 등은 제외): 뒤에 띄어쓰기·글이 와도 번호
const LEAD_NUM = /^\s*(?:([01]\d{3})(?![\d.,년원명개점])|(\d{1,3})\s*(?:[.)](?!\d)|$))/;

const BARE_NUM = /^\s*(?:\d{1,3}|[01]\d{3})\s*$/;

// 교재의 딸린 문제 "3-1 다음을 계산하시오" (본 문제 3 다음) — 뒤에 글이 오거나 끝
const SUB_NUM = /^\s*(\d{1,3})\s*[-–]\s*(\d{1,2})(?=\s|$)/;

// 번호 바로 왼쪽에 붙은 표시 글("필수 문제 3", "유제 2")은 줄 맨 앞을 막지 않음
const NUM_LABEL = /(문제|예제|유제|대표|확인|연습|기본|발전|실력|필수)\s*$/;

// 글자 인식이 "필수 문제 3 다음을…" 처럼 표시 글과 번호를 한 줄로 읽은 경우: 앞의 표시 글을 떼고 번호로 봄
const LABEL_ONLY = /^\s*(?:필수\s*문제|대표\s*문제|확인\s*문제|기본\s*문제|발전\s*문제|유제|예제)\s*$/;

const LABEL_PREFIX = /^\s*(?:필수\s*문제|대표\s*문제|확인\s*문제|기본\s*문제|발전\s*문제|유제|예제)\s*(?=\d)/;

const LABEL_JUNK = /^\s*[)\]}|^'"•·(\[~]\s*(?=[가-힣])/;

const SUB_JUNK = /^\s*[)\]}|^'"•·~]\s*(?=\d)/;

export const HEADER_Y = 0.03; // 머리말 없는 시험지는 문제가 맨 위(4%)부터 시작

export const FOOTER_Y = 0.93;

/**
 * 해설 쪽인가: 맨 위 머리말(또는 맨 아래 꼬리말)에 "정답과 해설" · "정답 및 풀이" · "한눈에 보는 정답"
 * (머리말이 "정답과" + "풀이" 두 조각이기도 함. 교재 문제 쪽의 "정답과 해설 5쪽" 은 해설 위치 안내라 아님)
 */
// 빠른 정답 표: 한 줄에 "118 ④ 119 ③ 120 ④" 처럼 번호-짧은 답 짝만 둘 이상 늘어선 줄 (12/03 — 기출분석 끝쪽 정답표가 문제로 잡혀 번호가 124→118 로 되돌던 것)
const ANS_TOK = String.raw`(?:[①-⑳](?:\s*,\s*[①-⑳])*|-?\d{1,4}(?:\.\d+)?|[^\s\dA-Za-z가-힣])`;
const ANS_LINE = new RegExp(String.raw`^(?:\s*\d{1,3}\s+${ANS_TOK}){2,}\s*$`);
function answerGrid(items) {
  const body = items.filter((o) => o.y > 0.06 && o.y < 0.94 && o.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const o of body) { const L = lines.find((l) => Math.abs(l.cy - (o.y + o.h / 2)) < Math.max(o.h, l.h) * 0.5); if (L) L.items.push(o); else lines.push({ cy: o.y + o.h / 2, h: o.h, items: [o] }); }
  let grid = 0, ko = 0; const firsts = [];
  for (const L of lines) {
    const t = L.items.sort((a, b) => a.x - b.x).map((o) => o.str.trim()).join(' ');
    if (ANS_LINE.test(t)) {
      // 짝의 번호가 줄 안에서 커지고 바로 다음 번호(차이 1)가 하나는 있어야 (수 표 '2 2 8 3' · '3 2 3 4' 는 아님)
      const f = [...t.matchAll(/(?:^|\s)(\d{1,3})\s+(?:[①-⑳](?:\s*,\s*[①-⑳])*|-?\d{1,4}(?:\.\d+)?|[^\s\dA-Za-z가-힣])(?=\s|$)/g)].map((m) => +m[1]);
      // (12/07 검정고시 정답표: 세로로 읽는 표 — 한 줄이 '1 ② 11 ① 21 ①' 처럼 같은 간격(10)으로 건너뜀. 간격이 모두 같으면 한 줄로 치고, 아래 '거의 하나씩 늘어남' 검사가 표 전체를 봄)
      const dcol = f.length >= 2 && !(globalThis.__X && globalThis.__X.agc) && f.every((v, i) => i === 0 || v - f[i - 1] === f[1] - f[0]) && f[1] - f[0] >= 2 && /[①-⑳]/.test(t);
      const inc = f.length >= 2 && f.every((v, i) => i === 0 || v > f[i - 1]) && (dcol || f.some((v, i) => i > 0 && v - f[i - 1] === 1));
      if (inc) { grid++; firsts.push(...f); } else if (/[가-힣]{2}/.test(t)) ko++;
    }
    else if (/[가-힣]{2}/.test(t)) ko++;
  }
  if (grid < 2) return false;
  // 짝의 번호가 거의 하나씩 늘어나야 정답표 (연산 문제 "1 12 2 18" 같은 꼴을 덜 잡게)
  const s = [...new Set(firsts)].sort((a, b) => a - b); let step = 0; for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] <= 3) step++;
  if (step < (s.length - 1) * 0.8) return false;
  return grid >= 3 || ko <= 3;
}

export function isAnswerPage(items) {
  // 쪽 위쪽 큰 제목 "빠른정답" (머리말 자리가 아니어도 — 기출분석 맨 끝 정답 쪽은 쪽 1/4 쯤에 있음)
  if (items.some((o) => o.y < 0.4 && /^\s*(한눈에\s*보는|빠른)\s*정답\s*$/.test(o.str))) return true;
  // (12/14) 제목이 두 조각으로 읽힌 것('한눈에 보는' + '정답' — 수능특강 끝쪽 정답표의 번호 3 이 문제로 잡혔음)
  if (!(globalThis.__X || {}).ans2 && items.some((o) => o.y < 0.4 && /^\s*(한눈에\s*보는|빠른)\s*$/.test(o.str) && items.some((q) => q !== o && Math.abs(q.y - o.y) < Math.max(o.h, q.h || 0) * 0.6 && q.x > o.x && q.x - (o.x + (o.w || 0)) < 0.08 && /^\s*정답\s*$/.test(q.str)))) return true;
  if (answerGrid(items)) return true;
  // (12/07 수능 정답표: 표 머리 '문항 번호 · 정답 · 배점' 이 두 벌 넘게 나란한 쪽)
  if (!(globalThis.__X && globalThis.__X.anshead)) { const c = (re) => items.filter((o) => re.test(String(o.str))).length; if (c(/^\s*정\s*답\s*$/) >= 2 && c(/^\s*배\s*점\s*$/) >= 2 && c(/^\s*문항(\s*번호)?\s*$/) >= 2 && c(/^\s*\S{1,3}\s*$/) >= items.length * 0.8) return true; }
  // (12/07 검정고시 정답표: 배점 칸 없이 '문항번호 · 정 답' 만 두 벌 넘게 나란하고 나머지가 거의 다 짧은 칸)
  if (!(globalThis.__X && globalThis.__X.anshead2)) { const c = (re) => items.filter((o) => re.test(String(o.str))).length; if (c(/^\s*정\s*답\s*$/) >= 2 && c(/^\s*문항\s*번호\s*$/) >= 2 && c(/^\s*\S{1,3}\s*$/) >= items.length * 0.75) return true; }
  const edge = items.filter((o) => (o.y < 0.1 || o.y > 0.9) && o.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const o of edge) { const L = lines[lines.length - 1]; if (L && Math.abs(L.y - o.y) < Math.max(o.h, L.h) * 0.6) L.items.push(o); else lines.push({ y: o.y, h: o.h, items: [o] }); }
  for (const L of lines) {
    const t = L.items.sort((a, b) => a.x - b.x).map((o) => o.str).join('').replace(/\s+/g, '');
    if (/(한눈에보는|빠른)정답/.test(t)) return true;
    const m = /정답(과|및)(해설|풀이)/.exec(t);
    // ("정답과 풀이 91쪽" 은 풀이 쪽 안내 — 글자 인식이 숫자를 틀려도("?1쪽") 안내로 봄)
    // (12/02: "정답 및 풀이 • 2쪽" 처럼 사이에 점·화살표가 낀 안내도 — 쎈은 문제 쪽마다 이 안내가 있어 책 전체가 해설 쪽으로 빠졌음)
    if (m && !/^[^0-9A-Za-z가-힣?!|]{0,3}(p\.?)?(?=[^쪽p]{0,4}\d)[\d?!lIOo|가-힣]?[\d?!lIOo|]{1,4}(쪽|p)/i.test(t.slice(m.index + m[0].length))
      && !/^[^0-9A-Za-z가-힣]{0,3}p\.?[\d?!lIOo|]{1,4}(?![\d가-힣])/i.test(t.slice(m.index + m[0].length))) return true; // (12/03 99%) '정답과 풀이 p.124' 도 쪽 안내 — 고쟁이는 문제 쪽마다 있어 문제 쪽 절반이 해설 쪽으로 빠졌음 // (12/03: 글자 인식이 '71쪽'을 '거1쪽'으로 — 숫자 앞 한 글자는 잘못 읽힌 숫자일 수 있음)
  }
  return false;
}

// ───────── 쪽 하나의 번호 후보 ─────────
// pageCandidates 가 하는 일 (차례대로):
//   ① 쪽 전체가 번호 목록·해설이면 후보 없음
//   ② 두세 조각으로 나뉜 딸린 번호("01 -" + "1") 짝짓기
//   ③ 글자 조각마다: 번호 읽기(readNumber) → 번호가 아닌 것 거르기(rejects) → 후보
//   ④ 표시 글("필수 문제 3")이 있는 쪽에서 줄이 안 맞는 번호 빼기

const sameLine = (o, it, k = 0.7) => Math.abs(o.y + o.h / 2 - (it.y + it.h / 2)) < Math.max(o.h, it.h) * k;
const right = (o) => o.x + (o.w || 0);
const inBody = (it) => it.y >= HEADER_Y && it.y <= FOOTER_Y;

/** 쪽 하나를 볼 때 여러 규칙이 같이 쓰는 것들 (한 번만 계산) */
function pageContext(items, opts) {
  const ocr = !!opts.ocr;
  // 글자 인식이 번호 배지 모서리를 ")" "^" "(" 등으로 읽어 줄 앞에 붙이는 경우
  const lbl = (t) => (ocr ? t.replace(LABEL_JUNK, '') : t);
  // 표시 글 후보는 쪽마다 한 번만 골라 둠 — 글자 조각이 많은 쪽에서 글자×글자로 도는 것을 피함
  const labelItems = items.filter((o) => LABEL_ONLY.test(lbl(o.str)));
  let bodyH = 0;
  return {
    items, ocr, lbl,
    // 숫자만 있는 칸이 많은 쪽(답안표·점수표) — 글자 인식일 때 그런 쪽의 맨숫자는 번호로 안 봄
    crowded: ocr && items.filter((o) => /^\s*\d{1,3}\s*$/.test(o.str) && o.y > 0.075 && o.y < 0.88).length > 5,
    // 0 을 채운 번호("01 …" "05/ …")가 셋 이상인 쪽 — 이런 쪽의 두 자리 번호("13 f'(x)=…" "10/ …")도 한 조각으로 읽힘 (글자 인식, 11/16)
    padH: (() => { if (!ocr) return 0; const hs = items.filter((o) => /^\s*0[1-9](?:\s+\S|[\/(\[|∫])/.test(o.str)).map((o) => o.h).sort((x, y) => x - y); return hs.length >= 3 ? hs[hs.length >> 1] : 0; })(),
    /** 본문 글자 높이 (6자 이상인 조각들의 가운데 값) */
    bodyH() {
      if (!bodyH) { const hs = items.filter((o) => o.str.trim().length >= 6).map((o) => o.h).sort((p, q) => p - q); bodyH = hs.length ? hs[hs.length >> 1] : 0.015; }
      return bodyH;
    },
    /** 같은 줄 바로 왼쪽에 "필수 문제" 같은 표시 글이 따로 있는 번호 (표시 글과 번호 사이엔 배지 그림만) */
    labelLeft: (it) => labelItems.some((o) => o !== it && sameLine(o, it) && o.x < it.x && it.x - right(o) < 0.12),
  };
}

/** ② 교재의 딸린 문제 번호가 조각나 있는 경우: "01 -" + "1" (앞은 작은 글자, 뒤는 큰 글자), "06" + "-" + "2" → 01-1
 *  돌려주는 값: { sub: 앞 조각 → 뒤 조각, skip: 따로 번호로 보면 안 되는 조각들 } */
function splitSubNumbers(items) {
  const sub = new Map(), skip = new Set();
  for (const it of items) {
    let m0 = /^\s*(\d{1,3})\s*[-–]\s*$/.exec(it.str), end = right(it), dash = null;
    if (!inBody(it)) continue;
    if (!m0 && /^\s*\d{1,3}\s*$/.test(it.str)) { // 세 조각: "06" + "-" + "2"
      dash = items.find((o) => o !== it && /^\s*[-–]\s*$/.test(o.str) && sameLine(o, it, 0.9) && o.x >= end - 0.004 && o.x - end < 0.012);
      if (dash) { m0 = [it.str]; end = right(dash); }
    }
    if (!m0) continue;
    const nx = items.find((o) => o !== it && o !== dash && /^\s*\d{1,2}\s*$/.test(o.str) && sameLine(o, it, 0.9) && o.x > it.x && o.x >= end - 0.004 && o.x - end < 0.02);
    if (!nx) continue;
    if (dash) skip.add(dash);
    const left = items.some((o) => o !== it && o !== nx && o.str.trim() && sameLine(o, nx) && o.x < it.x && o.x + o.w > it.x - 0.025);
    if (left) continue;
    sub.set(it, nx); skip.add(nx);
  }
  return { sub, skip };
}

/** ③-가. 글자 조각 맨 앞에서 번호 읽기. 번호가 없으면 null.
 *  { n, sub, four(네 자리 "0021"), bare(숫자만), labeled(표시 글이 붙음), str, rest(번호 뒤 글) } */
function readNumber(it, cx) {
  const lp = LABEL_PREFIX.exec(cx.lbl(it.str));
  const labeled = !!lp || cx.labelLeft(it);
  let str0 = lp ? cx.lbl(it.str).slice(lp[0].length) : it.str;
  // 글자 인식: 번호 뒤 점을 쌍점·쉼표로 읽은 줄 "17: 함수 f(x)에 대하여" → "17. 함수 …" (뒤에 한글 문장이 올 때만 — 12/02 이해원 모의고사)
  if (cx.ocr) str0 = str0.replace(/^(\s*\d{1,3})\s*[:;,](?=\s+[가-힣])/, '$1.');
  // 글자 인식: 단 사이 세로줄·테두리를 번호 앞에 붙여 읽은 줄 "|17. 점 A(a,b)를…" (12/03 학교 시험지 스캔)
  const bar = cx.ocr && /^\s*[|ㅣ]\s*(?=\d{1,3}\s*[.)]\s*[가-힣(])/.test(str0);
  if (bar) str0 = str0.replace(/^\s*[|ㅣ]\s*/, '');
  const subStr = cx.ocr ? str0.replace(SUB_JUNK, '') : str0;
  const ms = SUB_NUM.exec(subStr);
  const str = ms ? subStr : str0;
  // "필수 문제 3 다음을…" 은 번호 뒤에 바로 문장이 와도 번호
  // 글자 인식: "01 f(x)=x-2" · "05 함수f(x)=" 처럼 0 을 채운 두 자리 번호 뒤에 한 칸 띄고 식·글이 한 조각으로 읽힌 줄 (개념 확인 문제)
  const m = ms || LEAD_NUM.exec(str) || (labeled ? /^\s*()(\d{1,3})(?=\s|$)/.exec(str) : null) || (cx.ocr ? /^\s*()(0[1-9]|0\d{2})(?:\s+(?=\S)(?!\d+\s*$)|(?=[\/(\[|∫]\s*\S))/.exec(str) : null)
    // 글자 인식: 번호와 바로 옆 문항 코드가 한 조각으로 읽힌 줄 "19 26457-0019" · "10 26457335" (EBS 올림포스 — 맥·아이패드 기기 인식)
    || (cx.ocr ? /^\s*()(\d{1,3})\s+(?=\d{4,6}\s*[-–]?\s*\d{3,5}\D{0,2}$)/.exec(str) : null)
    // 같은 쪽에 0 채운 번호가 있으면: 같은 크기의 두 자리 번호 + 식·글 (개념 확인 쪽 10~19번)
    || (cx.padH && it.h > cx.padH * 0.6 && it.h < cx.padH * 1.6 ? /^\s*()([1-9]\d)(?:\s+(?=[^\d\s])|(?=[\/(\[|∫]\s*\S))/.exec(str) : null);
  if (!m) return null;
  const n = ms ? parseInt(ms[1], 10) : parseInt(m[1] || m[2], 10);
  return { n, sub: ms ? parseInt(ms[2], 10) : 0, four: !ms && !!m[1], bare: BARE_NUM.test(str), labeled, str, rest: str.slice(m[0].length).trim(), bar, dot: !ms && /^\s*\d{1,3}\s*[.)]/.test(str) };
}

/** ③-나. 번호처럼 읽혔지만 문제 번호가 아닌 것. 하나라도 맞으면 버림 (위에서부터 차례로 봄) */
const REJECTS = [
  // 숫자만 덩그러니 있는 쪽번호: 아래쪽(글자 인식이면 위쪽도) — "0021" 같은 네 자리 번호는 쪽번호가 아님
  // (쪽번호는 작음 — 큰 숫자는 쪽 맨 아래 문제 번호)
  function pageNumber(it, num, cx) {
    // (글자 PDF: 쪽 아래 0.88~0.93 에서 본문 글자만큼 크고 같은 줄에 글이 이어지면 쪽 맨 아래 문제 — 개념 Check 2 "2 등식 … 구하시오.")
    if (!cx.ocr && num.bare && !num.four && it.y > 0.88 && it.y <= 0.915 && it.h < 0.02 && it.h >= cx.bodyH() && num.after.length && /[가-힣]/.test(num.after.map((o) => o.str).join(''))) return false;
    // (12/02: 쪽 맨 위의 0 채운 번호 "015" 는 쪽번호가 아니라 그 단의 첫 문제 — 메가스터디 N제. 쪽번호는 0 을 채우지 않음)
    const padded = /^\s*0\d{1,2}\s*$/.test(it.str);
    return num.bare && !num.four && ((it.y > 0.88 && (cx.ocr || it.h < 0.02)) || (cx.ocr && it.y < 0.075 && !(padded && it.y > 0.04)));
  },
  // 같은 줄 바로 왼쪽에 다른 글자가 붙어 있으면 줄 맨 앞이 아님 (보기 번호, 본문 속 숫자)
  //  · 큰 번호 왼쪽의 작은 옆 글(여백 설명)은 바짝 붙어 있을 때만
  //  · 글자 인식: 옆 단 줄이 이쪽으로 겹쳐 넘어오는 일이 있어 이 번호보다 앞에서 끝나는 글만 보고,
  //    옆 단의 긴 줄 끝이 단 사이 틈까지 온 것은 '줄 앞 글'이 아님
  function textBefore(it, num, cx) {
    if (num.bar) return false; // 단 사이 세로줄 바로 뒤 번호 — 왼쪽 글은 옆 단
    const cy = it.y + it.h / 2;
    // (12/07 검정고시: 단 사이가 좁은 시험지 — 옆 단 줄 끝 '표시' 와 '23.' 사이가 0.023 이라 줄 앞 글로 보고 23번을 버렸음)
    //  글자 PDF 에서 점 찍은 번호가 같은 x 에 둘 더 있으면(그 단의 번호 줄 자리) 왼쪽 글은 낱말 사이 틈(0.012)보다 가까울 때만 줄 앞 글
    const colNum = !cx.ocr && !(globalThis.__X && globalThis.__X.cg) && /^\s*\d{1,3}\s*\.\s*$/.test(it.str)
      && cx.items.filter((o) => o !== it && Math.abs(o.x - it.x) < 0.003 && /^\s*\d{1,3}\s*\.\s*$/.test(o.str)).length >= 2;
    return cx.items.some((o) => {
      if (o === it || !o.str.trim() || NUM_LABEL.test(o.str)) return false;
      if (!(Math.abs(o.y + o.h / 2 - cy) < Math.max(o.h, it.h) * 0.6 && o.x < it.x)) return false;
      // 글자 인식이 점선·세로줄·테두리를 읽은 조각("…" "|" "·")은 글이 아님
      if (cx.ocr && /^[\s…·.‥_|ㅣ―—–-]+$/.test(o.str)) return false;
      // 한 줄에 나란한 문제: 왼쪽 조각이 바로 앞 번호의 문제("0116 직선 x=6" 옆의 "0117 …")면 줄 앞 글이 아님 (12/02)
      if (cx.ocr && num.four) { const mp = /^\s*([01]\d{3})(?!\d)/.exec(o.str); if (mp && parseInt(mp[1], 10) === num.n - 1) return false; }
      // 글자 인식: 0 을 채운 큰 번호("02") 왼쪽의 훨씬 작은 글(옆 단의 출처 표시가 단 사이 틈까지 온 것)은 바짝 붙었을 때만
      const bigPadded = cx.ocr && num.bare && /^\s*0\d\s*$/.test(it.str) && it.h >= o.h * 1.5;
      const reach = !cx.ocr && it.h >= o.h * 1.8 ? 0.012 : bigPadded ? 0.004 : cx.ocr && o.w > 0.3 ? 0.008 : colNum ? 0.012 : 0.025;
      // (12/07 수능 세계지리: 옆 단 지도 속 지명 '길베스톤 만'(작은 글씨)이 단 사이를 넘어 '14.' 위까지 겹쳐 찍힘 — 글자 PDF 에서 번호와 겹치는 더 작은 글은 그림 속 글)
      if (!cx.ocr && !(globalThis.__X && globalThis.__X.ovl) && o.x + o.w > it.x + 0.004 && it.h >= o.h * 1.25 && /^\s*\d{1,2}\s*\.\s*$/.test(it.str)) return false;
      return o.x + o.w > it.x - reach && (!cx.ocr || o.x + o.w < it.x + 0.01);
    });
  },
  // (12/03) 보기 ①~⑤ 바로 뒤 분수의 분자("① 21/2" 의 21 — 줄보다 반 줄 위에 찍혀 '줄 앞 글' 검사에 안 걸림): 왼쪽 가까이에 보기 표시가 있거나, 바로 아래에 분모 숫자가 있으면 번호 아님
  function fractionTop(it, num, cx) {
    if (!num.bare || num.four) return false;
    const cy = it.y + it.h / 2;
    const choice = cx.items.some((o) => /^\s*[①-⑮]\s*$/.test(o.str) && o.x < it.x && it.x - (o.x + (o.w || 0)) < 0.035 && Math.abs(o.y + o.h / 2 - cy) < Math.max(o.h, it.h) * 1.3);
    if (choice) return true;
    return !num.after.length && cx.items.some((o) => o !== it && /^\s*\d{1,3}\s*$/.test(o.str) && Math.abs(o.x - it.x) < 0.012 && o.y > it.y && o.y - (it.y + it.h) < it.h * 0.8 && Math.abs(o.h / it.h - 1) < 0.15) && !cx.items.some((o) => o !== it && o.x > it.x + (it.w || 0) && o.x - it.x < 0.06 && Math.abs(o.y + o.h / 2 - cy) < it.h * 0.5 && /[가-힣]{2}/.test(o.str));
  },
  // 시험지의 안내문 "* 서술형 작성 시 주의사항" 아래 "1. 서답형 답안은 …" "2. 풀이 과정에서 …" (12/03 상문고)
  function noticeList(it, num, cx) {
    if (num.n > 9 || num.sub) return false;
    // (12/07 수능 직업탐구: 앞 문제의 자료 상자 '[유의사항]' 아래 선지(①~⑤)를 지나 나오는 '9.' 는 다음 문제 — 안내문과 번호 사이에 선지가 있으면 안내문 목록이 아님)
    return cx.items.some((o) => o !== it && /(주의\s*사항|유의\s*사항|작성\s*요령|응시\s*요령)/.test(o.str) && Math.abs(o.x - it.x) < 0.05 && o.y < it.y && it.y - o.y < 0.2
      && !((globalThis.__X && globalThis.__X.nt2) ? false : cx.items.some((u) => /[①②③④⑤]/.test(u.str) && u.y > o.y && u.y < it.y && (u.x > 0.47) === (it.x > 0.47))));
  },
  // 해설지: "01 정답 ③" / "1. 해설" 처럼 번호 바로 뒤가 정답·해설 ("0001 답⃞ ⑴ 5" — 답 뒤 네모는 해설지의 답 표시)
  function answerAfter(it, num) {
    // ("98 PAGE" 쪽 표시 딱지도 — 12/03)
    return /^(\[?\s*)?(정답|해설|풀이|답\s*[:：⃞□▢◻]|답\s*$|Answer|PAGE\b)/.test(num.next);
  },
  // 교재 해설: 큰 번호 바로 아래 줄이 "정답 ①" / "해설"
  function answerBelow(it, num, cx) {
    return cx.items.some((o) => o !== it && /^\s*(정답|해설)/.test(o.str) && Math.abs(o.x - it.x) < 0.02 && o.y > it.y + it.h * 0.5 && o.y - (it.y + it.h) < 0.03);
  },
  // "3-1" 은 뒤가 비었거나 한글 문장일 때만 (계산식 "5-1=4" 등 제외)
  // (본문보다 큰 글자의 "8-1" 뒤에 숫자로 시작하는 문장 "5 %의 소금물…" 은 번호)
  function formulaNotSub(it, num) {
    const a0 = num.after[0];
    // (0 을 채운 "06-1" 은 식이 아니라 딸린 문제 번호 — 옆 글이 식으로 시작해도. 12/02 스캔한 개념 교재)
    if (num.sub && /^\s*0\d{1,2}\s*[-–]\s*\d{1,2}(\s|$)/.test(it.str)) return false; // (12/03 99%: 세 자리 '003-1' 도 — 혼자서 때려잡기)
    return !!(num.sub && num.next && !/^[가-힣(\[]/.test(num.next) && !(!num.rest && a0 && it.h >= a0.h * 1.25 && !/^\s*[=+×÷]/.test(num.next)));
  },
  // 글자 인식: 점 없는 숫자만 있는 칸이 많은 쪽(답안표·점수표)의 맨숫자. 아래 셋 중 하나면 번호로 살림
  //  · 바로 옆에 글이 이어짐
  //  · 본문보다 훨씬 큰 숫자가 줄에 혼자 있음 (큰 번호 아래에 문제가 시작하는 문제집. 보기 속 분수·답 숫자는 본문 크기 이하)
  //  · 줄에 혼자(또는 같은 줄 멀리 꼬리표만) 있고 바로 아래에서 문장이 시작
  function tableDigit(it, num, cx) {
    // 표시 글(필수 예제) 옆의 번호, 본문보다 훨씬 큰 0 채운 번호("04")는 표 속 숫자가 아님 (12/02)
    if (cx.ocr && (num.labeled || /^\s*0\d{2}\s*$/.test(it.str) || (/^\s*0\d\s*$/.test(it.str) && it.h >= cx.bodyH() * 1.4))) return false; // (세 자리로 0 채운 "017" 은 문제 번호 — 일등급)
    if (!(cx.ocr && num.bare && !num.four && cx.crowded)) return false;
    const a0 = num.after[0];
    if (a0 && a0.x - (it.x + it.w) < 0.04 && a0.str.trim().length > 2) return false;
    if (it.h >= cx.bodyH() * 1.5 && !num.after.length) return false;
    // (번호 바로 옆의 짧은 꼬리표 "중요" · "서술형" · "빈출" 은 있어도 됨 — 숫자가 든 것은 표의 옆 칸)
    const tagOnly = a0 && !/\d/.test(a0.str) && a0.str.trim().length <= 6;
    if ((!num.after.length || a0.x - (it.x + it.w) > 0.25 || tagOnly) && headsText(it, cx.items)) return false;
    return true;
  },
  // 글자 인식: 분수의 분자·분모 (본문보다 작은 숫자 둘이 위아래로 붙어 있음, "06" 처럼 0 으로 시작하면 번호)
  function fraction(it, num, cx) {
    if (!(cx.ocr && num.bare && !num.four)) return false;
    return it.h < cx.bodyH() * 0.8 && !/^\s*0/.test(it.str) && cx.items.some((o) => o !== it && /^\s*[1-9]\d{0,2}\s*$/.test(o.str) && Math.abs(o.x - it.x) < 0.015 && Math.abs(o.y - it.y) > it.h * 0.5 && Math.abs(o.y - it.y) < it.h * 1.6);
  },
];

/** 번호가 줄에 혼자 있고 바로 아래 같은 자리에서 문장이 시작 ("04" 아래에 "그림과 같이 상수 a 에 대하여…")
 *  ("01" 처럼 0 을 채운 번호는 아래 글이 짧아도) */
function headsText(it, items) {
  const zero = /^\s*0\d\s*$/.test(it.str);
  return items.some((o) => o !== it && Math.abs(o.x - it.x) < 0.02 && o.y > it.y + it.h * 0.5 && o.y - (it.y + it.h) < 0.03
    && (zero ? /[가-힣]{2}/.test(o.str) : o.str.trim().length >= 4 && /[가-힣]{3}/.test(o.str)));
}

/** 페이지별 번호 후보: 줄의 첫 글자이고 머리말/꼬리말 밖 */
/** 연습문제 쪽인가: 쪽 위에 "연습문제" · "실전 문제" · "단원 마무리" 머리글 */
export function isExercisePage(items) {
  return items.some((o) => o.y < 0.2 && /^[\s•·∙●○▶▷◆■□-]*(연습\s*문제|실전\s*문제|실력\s*문제|종합\s*문제|(중|대)?단원\s*(마무리|평가|종합)[가-힣\s]{0,6})\s*$/.test(o.str));
}
/** 개념·예제 쪽 표시가 있는가 (연습문제가 끝났다는 표시) */
export function hasLessonMark(items) {
  return items.some((o) => /^[\s•·∙●○▶▷◆■□-]*(개념\s*(Check|체크|확인|Plus)|필수|예제|유제)\s*$/i.test(o.str));
}
export function pageCandidates(items, opts = {}) {
  const out = [];
  // ① 차례 쪽("01 제곱근과 그 성질 P. 08 ~ 15" 아래 "1 제곱근의 뜻" …): 번호 목록이지 문제가 아님
  if (items.filter((o) => /^\s*P\.\s*\d/.test(o.str)).length >= 2) return out;
  // (12/11) 쪽 위에 '차례'·'목차'·'Contents' 만 있는 큰 제목 — 차례 쪽의 '01 함수의 극한 … 8' 은 문제가 아님 (일등급만들기)
  if (items.some((o) => o.y < 0.2 && /^\s*(차\s*례|목\s*차|contents)\s*$/i.test(o.str))) return out;
  // (12/14) '이 책의 구성과 특징' 쪽: 줄여 실은 본문 그림 속 번호(1·2·4·8·11 …)가 문제로 잡혔음 (올림포스 기출·수능특강)
  if (!(globalThis.__X || {}).struct && items.some((o) => o.y < 0.25 && (o.h || 0) >= 0.017 && /구성과\s*특징/.test(o.str))) return out;
  if (isAnswerPage(items)) return out;
  const cx = pageContext(items, opts);
  const split = splitSubNumbers(items);
  const chk = opts.ocr ? items.filter((o) => /^[\s•·∙●○▶▷◆■□-]*(개념\s*(Check|체크|확인)|Check|확인\s*(문제|학습)|기본\s*문제|유제)\s*$/i.test(o.str)) : [];
  // 연습문제 쪽(쪽 위에 "연습문제" · "실전 문제" · "단원 마무리"): 단 왼쪽 끝에서 "15 다음은 …" · "16 a+b=-2 …" 처럼 번호와 글이 한 조각으로 읽힌 줄
  const exPage = (opts.ocr && isExercisePage(items)) || !!opts.exAll;
  const colLeft = [0, 1].map((hf) => { const v = items.filter((o) => (o.x > 0.45 ? 1 : 0) === hf && o.str.trim().length >= 6 && o.h > 0.011 && o.y > 0.08 && o.y < 0.92).map((o) => o.x).sort((p, q) => p - q); return v.length >= 3 ? v[Math.floor(v.length * 0.1)] : null; });
  for (const it of items) {
    if (split.skip.has(it)) continue;
    if (split.sub.has(it)) {
      const nx = split.sub.get(it), n = parseInt(it.str, 10), sub = parseInt(nx.str, 10);
      if (n >= 1 && sub >= 1) out.push({ n, sub, label: `${n}-${sub}`, x: it.x, y: Math.min(it.y, nx.y), h: Math.max(it.h, nx.h), w: right(nx) - it.x, split: true });
      continue;
    }
    // 번호가 그림(파란 원 속 흰 숫자)이라 글자 인식이 "필수 문제" 만 읽은 줄: 번호는 뒤에서 앞뒤 번호로 정함
    // (오른쪽에 번호가 따로 읽혔으면 그 번호를 씀)
    // (쪽 머리의 큰 제목 "개념 확인 문제"는 표시 글이 아님 — 표시 글로 보면 그 쪽의 줄 안 맞는 번호가 통째로 빠짐)
    const heading = it.y < 0.1 && it.h >= cx.bodyH() * 1.5;
    if (cx.ocr && LABEL_ONLY.test(cx.lbl(it.str)) && heading) continue;
    if (cx.ocr && LABEL_ONLY.test(cx.lbl(it.str)) && it.y > HEADER_Y && it.y < FOOTER_Y) {
      const numRight = items.some((o) => o !== it && sameLine(o, it) && o.x > it.x && o.x - right(it) < 0.12 && /^\s*\d/.test(o.str));
      if (!numRight) out.push({ n: null, wild: true, labeled: true, x: it.x, y: it.y, h: it.h, w: it.w });
      continue;
    }
    let num = readNumber(it, cx);
    // (12/02) 글자 인식: "개념 Check" · "확인 문제" 같은 머리글 아래, 같은 왼쪽 줄에서 "1 다음 나눗셈에서 …" 처럼 번호와 문장이 한 조각으로 읽힌 줄
    if (!num && cx.ocr && (chk.length || exPage || (opts.chkX && opts.chkX.length))) {
      const m0 = /^\s*([1-9]\d?)\s+(?=[가-힣(])/.exec(it.str);
      const mC = /^\s*([1-9]\d?)\s+(?=\S)(?!\d+\s*$)/.exec(it.str);
      const underChk = chk.some((c) => it.x - c.x > -0.02 && it.x - c.x < 0.05 && it.y > c.y && it.y - c.y < 0.6);
      const mE = exPage ? /^\s*([1-9]\d?)\s+(?=\S)(?!\d+\s*$)/.exec(it.str) : null;
      const cl = colLeft[it.x > 0.45 ? 1 : 0];
      if (mE && !m0 && cl != null && Math.abs(it.x - cl) < 0.015 && it.y > 0.08) num = { n: parseInt(mE[1], 10), sub: 0, four: false, bare: false, labeled: false, str: it.str, rest: it.str.slice(mE[0].length).trim(), dot: false, chk: true };
      else if (mC && !m0 && underChk && chk.some((c) => it.x - c.x > 0.005)) num = { n: parseInt(mC[1], 10), sub: 0, four: false, bare: false, labeled: false, str: it.str, rest: it.str.slice(mC[0].length).trim(), dot: false, chk: true };
      else if (m0 && ((exPage && cl != null && Math.abs(it.x - cl) < 0.015) || underChk || (opts.chkX || []).some((x) => Math.abs(x - it.x) < 0.008))) num = { n: parseInt(m0[1], 10), sub: 0, four: false, bare: false, labeled: false, str: it.str, rest: it.str.slice(m0[0].length).trim(), dot: false, chk: true };
    }
    // (12/03 99%) 내어쓰기 줄: "20 1부터 6까지의 …" 처럼 번호와 문장이 한 조각이고, 바로 아랫줄들이 번호 너비만큼 들여 시작(수분감·수학2 기출)
    //  — 번호 없는 본문 줄은 아랫줄과 왼쪽이 같아서 안 걸림
    if (!num && cx.ocr) {
      const mH = /^\s*([1-9]\d?)\s+(?=[가-힣A-Za-z(])/.exec(it.str);
      if (mH && it.str.trim().length >= 6) {
        const below = items.filter((o) => o !== it && o.y > it.y + it.h * 0.5 && o.y - it.y < it.h * 2.6 && o.x > it.x - 0.01 && o.x < it.x + 0.12 && o.str.trim().length >= 4).sort((a, b) => a.y - b.y);
        const b0 = below[0];
        const above = items.some((o) => o !== it && o.y < it.y - it.h * 0.3 && it.y - o.y < it.h * 2 && Math.abs(o.x - it.x) < 0.008 && o.str.trim().length >= 4);
        if (b0 && b0.x - it.x >= 0.02 && b0.x - it.x <= 0.07 && !above) num = { n: parseInt(mH[1], 10), sub: 0, four: false, bare: false, labeled: false, str: it.str, rest: it.str.slice(mH[0].length).trim(), dot: false, hang: true };
      }
    }
    // (12/11) 제목을 단 번호: 같은 쪽 같은 세로줄(±0.012)에 0 을 채운 '09 절댓값을 포함한 …' 이 있으면 '10 절댓값을 포함한 …' 도 번호 (리사이트)
    if (!num && cx.ocr) {
      const mT = /^\s*([1-9]\d)\s+(?=[가-힣])/.exec(it.str);
      if (mT && it.str.trim().length >= 6 && items.some((o) => o !== it && Math.abs(o.x - it.x) < 0.012 && /^\s*0[1-9]\s+[가-힣]/.test(o.str) && o.str.trim().length >= 6)) num = { n: parseInt(mT[1], 10), sub: 0, four: false, bare: false, labeled: false, str: it.str, rest: it.str.slice(mT[0].length).trim(), dot: false, title: true };
    }
    if (!num || !inBody(it) || num.n < 1) continue;
    // 번호 뒤에 오는 글: 같은 조각 안의 나머지, 없으면 같은 줄 오른쪽 조각
    const cy = it.y + it.h / 2;
    num.after = items.filter((o) => o !== it && Math.abs(o.y + o.h / 2 - cy) < Math.max(o.h, it.h) * 0.7 && o.x > it.x && o.x < it.x + it.w + 0.12).sort((a, b) => a.x - b.x);
    num.next = num.rest || (num.after[0] ? num.after[0].str.trim() : '');
    const rej = REJECTS.find((rule) => rule(it, num, cx));
    if (rej) { if (opts.why) console.log('  버림', JSON.stringify(it.str), it.x.toFixed(3), it.y.toFixed(3), rej.name); continue; }
    const { n, sub, four, labeled } = num;
    out.push({ n, x: it.x, y: it.y, h: it.h, w: it.w, four, z: /^\s*0/.test(num.str), ...(num.chk ? { chk: true } : {}), ...(num.dot ? { dot: true } : {}), ...(labeled ? { labeled } : {}), ...(sub ? { sub, label: `${n}-${sub}` } : {}) });
    // (12/02) 글자 인식: 한 줄에 문제가 둘("0116 직선 x=6    0117 직선 y=-2")인데 한 조각으로 읽힌 줄 → 뒤 번호도 후보 (자리는 글자 수로 어림)
    if (cx.ocr && four && !sub && num.rest) {
      const wd = (t) => { let u = 0; for (const ch of t) u += /[가-힣ㄱ-ㅎ①-⑮]/.test(ch) ? 2 : 1; return u; };
      const re = /\s([01]\d{3})(?=\s+\S)/g; let m2;
      const head = it.str.length - it.str.trimStart().length + it.str.trim().length - num.rest.length;
      while ((m2 = re.exec(num.rest))) {
        const n2 = parseInt(m2[1], 10);
        if (n2 !== n + 1 && n2 !== n + 2) continue;
        const off = wd(it.str.slice(0, head + m2.index + 1)) / Math.max(1, wd(it.str));
        if (off < 0.25) continue;
        out.push({ n: n2, x: it.x + it.w * off, y: it.y, h: it.h, w: it.w * (1 - off), four: true, z: true, inline: true });
      }
    }
  }
  // ④ "필수 문제 3" 처럼 표시 글이 붙은 번호가 있는 쪽: 같은 반(왼/오)에서 그 번호들과 줄이 안 맞는 표시 없는 번호
  // (개념 제목 "4 분모의 유리화" 의 4 등)는 문제 번호가 아님
  const lab = out.filter((a) => a.labeled || a.sub);
  if (lab.some((a) => a.labeled)) {
    // (12/03: 훨씬 작은 글자의 표시 번호(풀이 속 '(문제 3)' 따위)는 점 찍힌 본문 큰 번호('11.')의 줄 기준이 못 됨 — '11.' '12.' '13.' 이 통째로 빠지던 것)
    return sameLineOrder(out.filter((a) => { const L = a.dot ? lab.filter((b) => b.h >= a.h * 0.75) : lab; return a.labeled || a.sub || !L.some((b) => half(b) === half(a)) || L.some((b) => half(b) === half(a) && Math.abs(b.x - a.x) <= 0.05); }), opts);
  }
  return sameLineOrder(out, opts);
}
/**
 * (12/14) 글자 인식: 한 단 안에 한 줄로 나란한 짧은 문제 둘("0102 평행하다.   0103 수직이다.")은 읽은 높이가 0.001 쯤 어긋남.
 * 오른쪽 것이 살짝 위로 읽히면 읽는 차례가 0103 → 0102 로 뒤집혀 줄기가 0103 을 버렸음 (쎈 103·106·390).
 * 같은 반(왼/오)·같은 줄(높이 차이가 글자 높이의 0.3배 안)·같은 크기인 네 자리 번호는 오른쪽 것의 y 를 왼쪽 것보다 아주 조금 아래로 맞춤
 */
function sameLineOrder(out, opts) {
  if (!opts || !opts.ocr || (globalThis.__X && globalThis.__X.sl)) return out;
  const L = out.filter((a) => a.four && !a.sub).sort((p, q) => p.x - q.x);
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j];
    if (half(a) !== half(b) || b.x - a.x < 0.05 || b.y > a.y) continue;
    if (a.y - b.y < Math.min(a.h, b.h) * 0.3 && Math.max(a.h, b.h) < Math.min(a.h, b.h) * 1.6) b.y = a.y + 0.0002; // (1.4 → 1.6: '1094 -' 0.013 · '1095-' 0.019)
  }
  return out;
}

/** x 좌표를 tol 이내로 묶어 단(열) 번호 매기기 */
export function clusterX(cands, tol = 0.03) {
  const xs = [...new Set(cands.map((c) => c.x))].sort((a, b) => a - b);
  const groups = [];
  for (const x of xs) {
    const g = groups[groups.length - 1];
    if (g && x - g.max <= tol) g.max = x; else groups.push({ min: x, max: x });
  }
  for (const c of cands) c.col = groups.findIndex((g) => c.x >= g.min - 1e-9 && c.x <= g.max + 1e-9);
  return groups;
}

/**
 * 문서 전체에서 진짜 문제 번호 고르기.
 * pages: [{items:[{str,x,y,w,h}]}]  →  페이지별 [{n,x,y,h,w,col}]
 * 규칙: 읽는 순서(페이지 → 단 → 위→아래)로 번호가 1씩(최대 3) 커지는 가장 긴 줄기.
 *       새 단원처럼 다음 페이지에서 1부터 다시 시작하는 것도 이어 줌.
 */
export const half = (a) => (a.x > 0.45 ? 1 : 0); // 읽는 순서: 왼쪽 반 → 오른쪽 반
/**
 * 쪽 안 읽는 차례 값 (작을수록 먼저). 보통은 왼쪽 단 위→아래, 그다음 오른쪽 단.
 * (12/03) 가로로 읽는 책(01 왼위 · 02 오른위 · 03 왼아래 · 04 오른아래 — 강윤구 기출)은 문서마다 READ.row 를 켜서 위 줄 → 아래 줄 (같은 줄은 왼쪽 먼저).
 * 세로 차례로만 보면 03 이 01 · 02 사이에 끼어 줄기가 한 쪽에 하나씩 버렸음
 */
export const READ = { row: false };
export const ordY = (a) => (READ.row ? a.y + half(a) * 0.045 : half(a) * 10 + a.y);
export const ordCmp = (a, b) => ordY(a) - ordY(b);

/** "필수 문제"(번호 못 읽음) → 바로 다음이 "3-1" 이면 3, 아니면 바로 앞 번호 + 1 */
export function resolveWild(list) {
  const ord = list.slice().sort(ordCmp);
  const out = [];
  for (let k = 0; k < ord.length; k++) {
    const a = ord[k];
    if (!a.wild) { out.push(a); continue; }
    const nx = ord.slice(k + 1).find((c) => !c.wild);
    const pv = out[out.length - 1];
    if (nx && nx.sub === 1) out.push({ ...a, n: nx.n, wild: false, guessed: true });
    else if (pv && pv.n != null) out.push({ ...a, n: pv.n + 1, wild: false, guessed: true });
  }
  return out;
}
