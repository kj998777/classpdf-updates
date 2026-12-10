// 문제 찾기 — 개념 교재 방식 (번호를 모양별로 묶어 문제다운 묶음만)
import { clusterX, half, ordCmp } from './candidates.mjs';

// ───────── 교재(개념서) 방식 (11/13) ─────────
// 시험지·학습지는 번호가 문서 처음부터 끝까지 한 줄기로 이어지지만, 개념 교재는 한 쪽에도 번호 줄기가 여럿 섞임:
//   개념 설명 제목 ❶❷❸ · 개념 Check 1, 2 · 필수 예제 01 · 딸린 문제 01-1, 01-2 · 연습문제 1~20 · 풀이 속 숫자들
// 가장 긴 줄기 하나를 고르는 방식은 여기서 설명 번호나 풀이 속 숫자를 잇고 진짜 문제를 놓침.
// → 번호를 '모양'(글자 크기, 딸린 번호인지)별로 묶고, 묶음마다 '문제다운가'를 내용으로 판단:
//   ① 번호가 차례로 이어지는가  ② 번호 뒤 글이 묻는 말로 끝나는가("…구하시오", "…것은?")
//   설명 제목은 ①은 맞아도 ②가 아니고, 풀이 속 숫자는 ①이 아님.
const Q_CUE = /(?:하시오|하여라|하여\s*라|고르시오|고르면|고른\s*것은|쓰시오|써라|서술하시오|나타내시오|나타내어라|풀어라|푸시오|보이시오|보여라|답하시오|그리시오|구하면|인가|일까|\?|것은|값은|개수는|합은|넓이는|길이는|크기는|범위는)/;

/** 번호 a 의 문제 글: 그 줄부터 아래로(같은 묶음의 다음 번호 전까지, 쪽 높이의 0.3 까지) */
function blockText(items, a, yEnd, x0, x1) {
  const y0 = a.y - a.h * 0.6;
  let t = '';
  for (const o of items) {
    if (o.y < y0 || o.y >= yEnd) continue;
    if (o.x < x0 || o.x >= x1) continue;
    t += o.str;
    if (t.length > 600) break;
  }
  return t;
}

function hClusters(all, ratio = 1.08) {
  const hs = all.map((a) => a.h).sort((p, q) => p - q);
  const cuts = [];
  for (let i = 1; i < hs.length; i++) if (hs[i] / hs[i - 1] > ratio) cuts.push((hs[i] + hs[i - 1]) / 2);
  return (h) => { let k = 0; while (k < cuts.length && h > cuts[k]) k++; return k; };
}

/** 교재 방식으로 문제 번호 고르기 → { anchors: 쪽별 목록, classes: 묶음 통계 } */
export function textbookAnchors(pages, cands, opts = {}) {
  const all = [];
  cands.forEach((c, pi) => { for (const a of c) if (!a.wild && a.n != null && a.h >= 0.0065) all.push({ ...a, page: pi }); }); // 아주 작은 글자(책 소개 쪽의 축소 그림 속 번호)는 뺌
  const empty = { anchors: pages.map(() => []), classes: [] };
  if (all.length < 3) return empty;
  // 글자 인식은 줄 높이가 수식·받침 따라 들쭉날쭉 → 크기 묶음을 넉넉히 (12/02: 스캔한 개념 교재도 교재 방식으로)
  const hk = hClusters(all, opts.ocr ? (opts.hRatio || 1.25) : 1.08);
  const groups = new Map();
  for (const a of all) {
    // (글자 인식: 크기 묶음이 넉넉해 본문 속 숫자와 문제 번호가 한 묶음이 됨 → 표시 없는 번호는 왼쪽 줄 자리로도 나눔)
    const key = hk(a.h) + (a.sub ? 's' : a.labeled ? 'L' : 'n') + (opts.ocr && !a.sub && !a.labeled ? '@' + Math.round(a.x / 0.04) : '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  const out = pages.map(() => []);
  const classes = [];
  for (const [key, g] of groups) {
    g.sort((a, b) => a.page - b.page || ordCmp(a, b));
    if (g.length < 3) continue;
    // 차례: 앞이나 뒤가 이웃 번호 (쪽이 하나 넘어가도 됨)
    const step = (a, b) => b.page - a.page <= 1 && (a.sub || b.sub ? (a.n === b.n ? (b.sub || 0) === (a.sub || 0) + 1 : (b.sub || 0) <= 1 && b.n - a.n === 1 && b.n > a.n) : b.n - a.n === 1);
    g.forEach((a, i) => {
      a.seq = (i > 0 && step(g[i - 1], a)) || (i + 1 < g.length && step(a, g[i + 1]));
      // 묻는 말: 같은 쪽·같은 단의 다음 번호 전까지
      const items = pages[a.page].items || [];
      const two = g.some((b) => b.page === a.page && half(b) !== half(a));
      const nx = g.slice(i + 1).find((b) => b.page === a.page && half(b) === half(a));
      const yEnd = Math.min(nx ? nx.y - nx.h * 0.6 : 1, a.y + 0.3);
      const x0 = two && half(a) ? 0.45 : 0, x1 = two && !half(a) ? 0.5 : 1.01;
      a.cue = Q_CUE.test(blockText(items, a, yEnd, Math.max(x0, a.x - 0.01), x1));
    });
    const N = g.length;
    const seqR = g.filter((a) => a.seq).length / N, cueR = g.filter((a) => a.cue).length / N;
    const startR = g.filter((a) => a.seq || (a.n === 1 && (a.sub || 0) <= 1) || a.sub === 1).length / N;
    // 몇 개 안 되는 묶음은 우연히 맞기 쉬워 더 엄격히 (전부 차례대로 · 전부 묻는 말)
    const ok = N < 4 ? cueR === 1 && seqR === 1 : N < 6 ? cueR >= 0.6 && seqR === 1 : cueR >= 0.6 && (seqR >= 0.5 || startR >= 0.85); // (4~5개: 전부 차례대로면 묻는 말은 60% — 단원 하나만 잘라 연 교재의 개념 Check)
    classes.push({ key, n: N, seqR: +seqR.toFixed(2), startR: +startR.toFixed(2), cueR: +cueR.toFixed(2), ok, h: g[N >> 1].h });
    if (!ok) continue;
    // 차례·단원 표지의 목록("1 지수 / 2 로그 / 3 …"): 묻는 말이 없는 번호가 촘촘히 붙어 있음 → 문제가 아님
    const listy = (a, i) => !a.cue && [g[i - 1], g[i + 1]].some((b) => b && b.page === a.page && !b.cue && Math.abs(b.y - a.y) < 0.045 && Math.abs(b.x - a.x) < 0.03);
    g.forEach((a, i) => { if ((a.seq || a.cue) && !listy(a, i)) out[a.page].push(a); });
  }
  for (const list of out) {
    list.sort(ordCmp);
    clusterX(list, 0.03);
  }
  return { anchors: out, classes };
}

/** 고른 번호들 가운데 '묻는 말'이 있는 비율 (시험지 방식 결과가 믿을 만한지 볼 때) */
export function cueRate(pages, anchors) {
  let n = 0, c = 0;
  anchors.forEach((list, pi) => {
    const items = pages[pi].items || [];
    const L = list.slice().sort(ordCmp);
    const two = L.some((a) => half(a)) && L.some((a) => !half(a));
    L.forEach((a, i) => {
      const nx = L.slice(i + 1).find((b) => half(b) === half(a));
      const yEnd = Math.min(nx ? nx.y - nx.h * 0.6 : 1, a.y + 0.3);
      n++;
      if (Q_CUE.test(blockText(items, a, yEnd, Math.max(two && half(a) ? 0.45 : 0, a.x - 0.01), two && !half(a) ? 0.5 : 1.01))) c++;
    });
  });
  return n ? c / n : 0;
}
