// 받아쓴 글을 문서 낱말로 고치기 (12/03) — 순수 함수 (node 에서 시험)
// 강의 녹음은 보던 문서의 전문 낱말을 말함 ('섬모체', '해면정맥굴', '궁둥항문오목'). 음성 인식은 그런 낱말을 소리가 비슷한 다른 글자로 씀('선모체', '해명정맥굴').
// → 받아쓴 낱말이 문서에 없고, 문서에 자모 한두 개만 다른 낱말이 여러 번 나오면 그 낱말로 바꿈. 짧은 낱말(두 글자)은 흔한 말과 헷갈려 건드리지 않음
const SB = 0xac00;
/** 한글 글자 → 자모 (초성 c·중성 v·종성 j, 받침 없음은 뺌) */
function jamo(s) {
  const out = [];
  for (const ch of s) {
    const k = ch.charCodeAt(0) - SB;
    if (k < 0 || k > 11171) { out.push(ch); continue; }
    out.push('c' + Math.floor(k / 588), 'v' + Math.floor((k % 588) / 28));
    if (k % 28) out.push('j' + (k % 28));
  }
  return out;
}
function ed(a, b, max) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > max) return max + 1;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i]; let lo = i;
    for (let j = 1; j <= n; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < lo) lo = cur[j]; }
    if (lo > max) return max + 1;
    prev = cur;
  }
  return prev[n];
}
const JOSA = /(?:으로써|으로서|으로|에서|에게|부터|까지|처럼|보다|이라고|라고|이라|이며|이고|하고|에는|에도|은|는|이|가|을|를|의|에|와|과|도|만|로)$/;
const split = (w) => { const m = JOSA.exec(w); return m && w.length - m[0].length >= 2 ? [w.slice(0, -m[0].length), m[0]] : [w, '']; };
/** 문서 글들 → 낱말 사전 (낱말 → 나온 수, 조사 뗀 꼴도) */
export function buildLex(texts) {
  const lex = new Map();
  const add = (w) => lex.set(w, (lex.get(w) || 0) + 1);
  for (const t of texts) for (const w of String(t || '').match(/[가-힣]{2,}/g) || []) { add(w); const [s, j] = split(w); if (j) add(s); }
  // 길이별로 미리 나눠 둠 (고칠 때 같은 길이 근처만 봄)
  const byLen = new Map();
  for (const [w, n] of lex) { if (w.length < 3 || n < 2) continue; const L = byLen.get(w.length) || []; L.push({ w, n, j: jamo(w) }); byLen.set(w.length, L); }
  return { lex, byLen };
}
/** 낱말 하나 고치기: 문서에 있으면 그대로. 네 글자 넘는 낱말만, 자모 거리 1(세 글자)·2(다섯 글자부터)까지, 가장 가까운 것이 하나뿐이고 두 번 넘게 나온 낱말일 때 */
function fixWord(w, L) {
  const { lex, byLen } = L;
  if (lex.has(w)) return w;
  const [stem, tail] = split(w);
  if (lex.has(stem) || stem.length < 4) return w; // (세 글자는 '달린다→달리다'·'손상시→손상이' 처럼 끝말만 바뀌어 틀리기 쉬움)
  const max = stem.length >= 5 ? 2 : 1, js = jamo(stem);
  let best = null, bd = max + 1, tie = false;
  for (const len of [stem.length - 1, stem.length, stem.length + 1]) for (const c of byLen.get(len) || []) {
    const d = ed(js, c.j, Math.min(bd, max));
    if (d < bd) { bd = d; best = c; tie = false; } else if (d === bd && best && c.w !== best.w) { if (c.n > best.n * 3) best = c; else if (best.n <= c.n * 3) tie = true; }
  }
  return best && bd <= max && !tie ? best.w + tail : w;
}
/** 받아쓴 글 고치기 (L = buildLex 결과). 바꾼 수도 돌려줌 */
export function fixText(s, L) {
  let n = 0;
  const out = String(s || '').replace(/[가-힣]{3,}/g, (w) => { const f = fixWord(w, L); if (f !== w) n++; return f; });
  return { text: out, n };
}
