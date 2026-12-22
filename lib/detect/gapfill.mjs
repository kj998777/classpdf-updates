// (12/11) 번호 차례 빈칸 메우기: 찾은 번호 줄기에서 n 다음이 n+2~n+5 로 건너뛰면,
//  그 사이(읽는 차례로 두 번호 사이)에서 ① 빠진 번호 글자가 번호 세로줄 자리에 있으면 그것을,
//  ② 없으면 번호 세로줄 바로 오른쪽에서 '새 문제가 시작하는 줄'(위가 비고 글로 시작)을 찾아
//     빠진 개수와 딱 맞을 때만 차례대로 붙임 (짐작 — guessed 로 표시해 화면에서 확인을 받음)
import { half } from './candidates.mjs';
import { pointsFill } from './sections.mjs';

// 번호 글자: 'N.' 'N)' · 0 채운 '0N' · 'N 함수…'(번호 뒤 빈칸+글) — 맨 숫자 'N' 하나는 수식 속 숫자일 때가 많아 뺌
const NUMRE = (n) => new RegExp('^[^\\d가-힣A-Za-z]{0,2}(?:0*' + n + '\\s*[.)]|0+' + n + '(?!\\d)|' + n + '\\s+[가-힣])');
const CHOICE = /^[\s]*[①②③④⑤⑥⑦⑧⑨⑩ㄱㄴㄷㄹ]|^\s*\(\s*[가나다라마ㄱㄴㄷ]\s*\)|^\s*[가나다라]\s*[.)]|^\s*\[\s*\d|^\s*<|^\s*보\s*기/;
// 글자 인식이 번호를 흐트러뜨린 꼴 되살리기: '1 7.' → '17.', '〕' '.6.' → '16.', 'O5' → '05'
const fixNum = (t) => t.replace(/^[\]〕｝}|lI|!]/, '1').replace(/^[Oo]/, '0').replace(/^(\d)\s+(\d)/, '$1$2').replace(/^(\d)\.(\d)/, '$1$2');
const CUE = /[?？]|시오|\[\s*\d+(\.\d+)?\s*점|것은|구하여라|값을|몇 개/;
const HEADBOX = /^(단\s*답|서\s*답|서\s*술|주\s*관|객\s*관|선\s*택|5\s*지)/;
// 0 채운 네 자리 번호의 한 글자가 흐트러진 꼴('08%6' = 0896): 길이가 같고 한 자리만 다르면
const fuzzy = (raw, n) => { const t = String(raw).split(/\s/)[0]; if (t.length < 3 || t.length > 4) return false; const w = String(n).padStart(t.length, '0'); if (w.length !== t.length) return false; let d = 0; for (let i = 0; i < t.length; i++) if (t[i] !== w[i]) d++; return d === 1 && /^\d/.test(t) && /\d$/.test(t); };
// 'N.' 꼴인데 한 자리가 흐트러진 것('23.' → '25.'): 빈칸이 하나뿐일 때만 씀
const fuzzyDot = (raw, n) => { const m = /^(\d{1,2})\s*[.)]/.exec(String(raw)); if (!m || m[1].length !== String(n).length || m[1].length < 2) return false; let d = 0; for (let i = 0; i < m[1].length; i++) if (m[1][i] !== String(n)[i]) d++; return d === 1; };
const ELECTIVE = /선택\s*과목|\(\s*(확률과\s*통계|미적분|기하)\s*\)|영역\s*\(?\s*(확률과\s*통계|미적분|기하)/;
const med = (v) => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

export function gapFill(pages, A, opts = {}) { return twinFirst(pages, pointsFill(pages, gapFill0(pages, A, opts)), opts); }

/**
 * (12/14) 같은 번호를 두 쪽에 찍는 책(신선해: 문제 머리 쪽에 큰 번호, 다음 쪽 본문 옆에 같은 번호 한 번 더):
 *  둘째 번호는 읽혔는데 머리 쪽 번호(분홍 바탕 흰 글씨)를 못 읽은 곳 → 머리 쪽의 늘 같은 자리에 그 번호를 짐작으로 넣음.
 *  두 번 찍힌 짝이 다섯 넘고, 첫째·둘째 자리가 저마다 한곳에 모여 있고 서로 달라야 함. 앞 쪽에 번호가 하나도 없고 글이 있을 때만
 */
export function twinFirst(pages, A, opts = {}) {
  if (globalThis.__X && globalThis.__X.tf) return A;
  const flat = []; A.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub && !a.label && !a.code) flat.push({ p, a }); }));
  const pairs = []; for (const s of flat) { const f = flat.find((u) => u.p === s.p - 1 && u.a.n === s.a.n); if (f) pairs.push([f.a, s.a]); }
  if (pairs.length < 5) return A;
  const fx = med(pairs.map((q) => q[0].x)), fy = med(pairs.map((q) => q[0].y)), sx = med(pairs.map((q) => q[1].x)), sy = med(pairs.map((q) => q[1].y)), fh = med(pairs.map((q) => q[0].h || 0.03));
  const tight = pairs.filter((q) => Math.abs(q[0].y - fy) < 0.02 && Math.abs(q[0].x - fx) < 0.02 && Math.abs(q[1].y - sy) < 0.02 && Math.abs(q[1].x - sx) < 0.02).length;
  if (tight < pairs.length * 0.7 || Math.abs(fy - sy) < 0.03) return A;
  const out = A.map((l) => l.slice()); let n = 0;
  for (const { p, a } of flat) {
    if (p < 1 || Math.abs(a.y - sy) > 0.012 || Math.abs(a.x - sx) > 0.02) continue;
    if (flat.some((u) => u.p === p - 1) || flat.filter((u) => u.p === p).length !== 1) continue;
    if (((pages[p - 1] && pages[p - 1].items) || []).length < 3) continue;
    out[p - 1].push({ n: a.n, x: fx, y: fy, h: fh, w: a.w || 0.03, guessed: true, twin: 1, ...(a.sec ? { sec: a.sec } : {}) }); n++;
  }
  if (opts.dbg && n) console.log('두 번 찍는 책: 머리 쪽 번호 짐작', n);
  return n ? out : A;
}

function gapFill0(pages, A, opts = {}) {
  const main = [];
  A.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub && !a.label && !a.code) main.push({ p, a }); }));
  if (main.length < 3) return A;
  // 교재 꼴(딸린 번호 '4-1'·꼬리표가 여럿)은 단원마다 번호가 다시 시작해 빈칸이 빈칸이 아님
  if (A.flat().filter((a) => a.sub || a.labeled || a.code).length >= 4) return A;
  const ord = (p, a) => p * 100 + half(a) * 10 + a.y;
  main.sort((u, v) => ord(u.p, u.a) - ord(v.p, v.a));
  // 번호가 자주 1 로 되돌아가는 문서(필기 노트의 '1 2 3' 나열·테마마다 새로 시작)는 빈칸이 빈칸이 아닐 때가 많음
  const restarts = main.filter((m, i) => i && m.a.n < main[i - 1].a.n).length;
  if (restarts >= 4 && restarts > main.length / 15) return A;
  // 번호 세로줄 자리: (반쪽, 쪽 홀짝)마다 번호 왼쪽 x 의 가운데 값 (양쪽 펼침 책은 홀짝 쪽 여백이 다름)
  const colX = {};
  for (const h of [0, 1]) for (const par of [0, 1]) {
    const xs = main.filter((m) => half(m.a) === h && m.p % 2 === par).map((m) => m.a.x);
    const all = main.filter((m) => half(m.a) === h).map((m) => m.a.x);
    colX[h + ':' + par] = xs.length >= 3 ? med(xs) : all.length ? med(all) : null;
  }
  const spread = (h) => { const xs = main.filter((m) => half(m.a) === h).map((m) => m.a.x); if (xs.length < 3) return 0.03; const c = med(xs); return Math.min(0.05, Math.max(0.015, med(xs.map((x) => Math.abs(x - c))) * 3)); };
  const tolX = [spread(0), spread(1)];
  const mh = med(main.map((m) => m.a.h || 0.012)) || 0.012;
  // 머리말 띠: 문서에서 번호가 나온 가장 위보다 더 위는 문제 시작이 아님
  const ys = main.map((m) => m.a.y).sort((a, b) => a - b), topY = ys[0] - 0.015;
  const bodyH = (it) => med(it.map((o) => o.h || 0).filter((h) => h > 0)) || mh;
  const out = A.map((l) => [...l]);
  let added = 0, startTextOnly = false;
  // (12/11) 번호 세로줄에서 한참 벗어난 번호(문제 속 분수 '1/2' 를 1·2 번으로)인데, 같은 쪽 번호 세로줄에 같은 숫자 'N' 이
  //  홀로(같은 줄에 앞 글자 없이) 서 있고 앞뒤 번호 사이에 들어맞으면 그 자리로 옮김 (제주여고 공통수학2)
  for (let i = 0; i < main.length; i++) {
    const { p, a } = main[i], cxa = colX[half(a) + ':' + (p % 2)];
    if (cxa == null || Math.abs(a.x - cxa) < 0.08) continue;
    const prev = main[i - 1], next = main[i + 1];
    const lo2 = prev && !(prev.a.x != null && Math.abs(prev.a.x - colX[half(prev.a) + ':' + (prev.p % 2)]) >= 0.08) ? ord(prev.p, prev.a) : p * 100 - 1;
    const hi2 = next && !(Math.abs(next.a.x - colX[half(next.a) + ':' + (next.p % 2)]) >= 0.08) ? ord(next.p, next.a) : p * 100 + 99;
    const re = new RegExp('^0*' + a.n + '\\s*[.)]?$');
    const hits = ((pages[p] && pages[p].items) || []).filter((o) => { const cx = colX[half(o) + ':' + (p % 2)]; return cx != null && Math.abs(o.x - cx) < tolX[half(o)] + 0.01 && re.test(String(o.str || '').trim()) && ord(p, o) > lo2 && ord(p, o) < hi2; });
    if (hits.length !== 1) continue;
    const o = hits[0], k = out[p].indexOf(a);
    if (k < 0) continue;
    out[p][k] = { ...a, x: o.x, y: o.y, w: o.w || a.w, h: o.h || a.h, moved: 1 };
    main[i] = { p, a: out[p][k] };
    added++;
  }
  main.sort((u, v) => ord(u.p, u.a) - ord(v.p, v.a));
  // (12/11) 맨 앞 번호가 빠진 문서(2 부터 시작): 첫 번호 앞(같은 쪽·앞 쪽)을 '0 번' 뒤의 빈칸처럼 봄
  const firstContent = pages.findIndex((pg) => ((pg && pg.items) || []).length >= 5);
  if (main[0].a.n >= 2 && main[0].a.n <= 4) {
    const f = main[0], p0 = Math.max(0, f.p - 1);
    // 문서 앞쪽(첫 글 쪽에서 둘째 쪽까지)이 아니면 글자로 찾은 번호만 (짐작은 안 함 — 앞 쪽 그림 속 번호를 못 읽은 것일 수 있음)
    if (f.p - Math.max(0, firstContent) > 1) startTextOnly = true;
    main.unshift({ p: p0, a: { n: 0, x: colX['0:' + (p0 % 2)] ?? f.a.x, y: f.p === p0 ? topY : 0, h: mh, virt: 1, sec: f.a.sec } });
  }
  // (12/11) 중간에 다시 시작하는 묶음의 첫 번호가 빠진 것: 선택과목 쪽(머리말 '(기하)' 등)에서 24·25 로 시작하면 23 부터, 2~4 로 다시 시작하면 1 부터
  //  — 글자로 찾은 번호만 (짐작 안 함). 2027 Killing Camp: 기하 첫 쪽 '23.' 을 글자 인식이 '25.' 로 읽어 23 이 빠졌음
  for (let i = main.length - 1; i >= 1; i--) {
    const u = main[i - 1], v = main[i];
    if (v.a.n >= u.a.n || v.a.virt) continue;
    const elect = ((pages[v.p] && pages[v.p].items) || []).some((o) => o.y < 0.16 && ELECTIVE.test(String(o.str || '')));
    const base = v.a.n >= 2 && v.a.n <= 4 ? 0 : elect && v.a.n >= 24 && v.a.n <= 25 ? 22 : null;
    if (base == null) continue;
    main.splice(i, 0, { p: v.p, a: { n: base, x: colX['0:' + (v.p % 2)] ?? v.a.x, y: 0, h: mh, virt: 1, textOnly: 1, sec: v.a.sec } });
  }
  for (let i = 1; i < main.length; i++) {
    const u = main[i - 1], v = main[i];
    const d = v.a.n - u.a.n;
    if (d < 2 || d > 5 || v.p - u.p > 1) continue;
    if ((u.a.sec || null) !== (v.a.sec || null)) continue;
    const lo = ord(u.p, u.a), hi = ord(v.p, v.a);
    const inRegion = (p, o) => { const k = ord(p, o); return k > lo + 0.005 && k < hi - 0.005; };
    const want = []; for (let n = u.a.n + 1; n < v.a.n; n++) want.push(n);
    const got = new Map();
    const pagesIn = u.p === v.p ? [u.p] : [u.p, v.p];
    // ① 빠진 번호 글자
    for (const n of want) {
      const re = NUMRE(n), hits = [];
      for (const p of pagesIn) { const its = (pages[p] && pages[p].items) || []; for (const o of its) {
        if (!inRegion(p, o)) continue;
        const cx = colX[half(o) + ':' + (p % 2)]; if (cx == null) continue;
        if (Math.abs(o.x - cx) > tolX[half(o)] + 0.01) continue;
        // 같은 줄 바로 오른쪽 조각을 이어 붙여서도 봄 ('〕' + '.6.')
        const nx = its.filter((q) => q !== o && Math.abs(q.y - o.y) < (o.h || mh) * 0.6 && q.x > o.x && q.x - (o.x + (o.w || 0)) < 0.012).sort((a, b) => a.x - b.x)[0];
        const raw = String(o.str || '').trim(), joined = nx ? raw + String(nx.str || '').trim() : raw;
        if (![raw, joined].some((t) => re.test(t) || re.test(fixNum(t))) && !fuzzy(raw, n) && !(want.length === 1 && fuzzyDot(raw, n))) continue;
        if (o.h && (o.h < mh * 0.6 || o.h > mh * 2.6)) continue;
        hits.push({ p, o });
      } }
      if (hits.length === 1) got.set(n, { ...hits[0], how: 'text' });
    }
    // 차례가 맞는지 (작은 번호가 먼저)
    const seq = want.filter((n) => got.has(n)).map((n) => ord(got.get(n).p, got.get(n).o));
    if (seq.some((k, j) => j && k < seq[j - 1])) got.clear();
    // ② 새 문제가 시작하는 줄 (짐작)
    const rest = want.filter((n) => !got.has(n));
    // 한 반쪽에 번호 세로줄이 둘 넘는 쪽(네 칸 바둑판 연산 문제)은 자리 짐작이 어긋남
    const multiCol = pagesIn.some((p) => [0, 1].some((h) => { const xs = A[p].filter((a) => half(a) === h && a.n != null).map((a) => a.x); return xs.length >= 2 && Math.max(...xs) - Math.min(...xs) > 0.12; }));
    if (rest.length && !opts.noGuess && !multiCol && !(u.a.virt && (startTextOnly || u.a.textOnly))) {
      const starts = [];
      for (const p of pagesIn) {
        const it = ((pages[p] && pages[p].items) || []).filter((o) => o.y > Math.max(0.04, topY) && o.y < 0.93);
        const bh = bodyH(it);
        for (const o of it) {
          if (!inRegion(p, o)) continue;
          const h = half(o), cx = colX[h + ':' + (p % 2)]; if (cx == null) continue;
          if (o.x < cx - tolX[h] || o.x > cx + 0.06) continue;
          const s = String(o.str || '').trim();
          if (s.length < 2 || CHOICE.test(s) || HEADBOX.test(s) || !/[가-힣].*[가-힣]|^\d{1,3}\s*[.)]/.test(s)) continue;
          if (/^\d\s+[가-힣]/.test(s) || (o.h && o.h > bh * 1.35 && s.length < 25)) continue; // 단원 머리글('3 정점을 지나는 …')·큰 제목
          // 위로 같은 세로줄(번호 자리~본문)에 가까운 줄이 있으면 문제 중간
          const above = it.filter((q) => q !== o && half(q) === h && q.y < o.y - (o.h || mh) * 0.5 && o.y - q.y < Math.max(0.03, mh * 2.6) && q.x < cx + 0.4 && q.x + (q.w || 0) > cx - 0.02);
          if (above.length) continue;
          // 묻는 말('…값은?' '구하시오' '[3점]')이 바로 아래(0.2 안)에 있어야 문제 시작 — 풀이 낙서·보기 줄을 거름
          if (!it.some((q) => half(q) === h && q.y >= o.y - 0.005 && q.y - o.y < 0.2 && CUE.test(String(q.str || '')))) continue;
          // 다음 번호 바로 위(번호 위에 붙은 '☆빈출' 같은 표시)는 새 문제 시작이 아님
          if (p === v.p && half(o) === half(v.a) && v.a.y - o.y > 0 && v.a.y - o.y < 0.035) continue;
          // 다음 번호 바로 위·앞 번호 바로 아래는 빼지 않음 — 범위로 이미 걸러짐
          starts.push({ p, o });
        }
      }
      // 같은 줄(높이 차 < 줄 높이)에 여러 조각이면 왼쪽 하나만
      starts.sort((x, y) => ord(x.p, x.o) - ord(y.p, y.o));
      const uniq = []; for (const s of starts) { const l = uniq[uniq.length - 1]; if (l && l.p === s.p && half(l.o) === half(s.o) && Math.abs(l.o.y - s.o.y) < mh * 1.2) { if (s.o.x < l.o.x) uniq[uniq.length - 1] = s; } else uniq.push(s); }
      // 이미 ①로 찾은 자리와 겹치면 뺌
      const free = uniq.filter((s) => ![...got.values()].some((g) => g.p === s.p && Math.abs(g.o.y - s.o.y) < mh * 2));
      if (opts.dbg) console.log('빈칸', u.p, u.a.n, '→', v.p, v.a.n, '글자', [...got.keys()], '시작 줄', free.map((s) => s.p + ':' + s.o.x.toFixed(3) + ',' + s.o.y.toFixed(3) + ' ' + String(s.o.str).slice(0, 14)));
      if (free.length === rest.length) rest.forEach((n, j) => got.set(n, { ...free[j], how: 'guess' }));
    }
    for (const [n, g] of got) {
      const cx = colX[half(g.o) + ':' + (g.p % 2)];
      out[g.p].push({ n, x: g.how === 'text' ? g.o.x : cx, y: g.o.y, w: g.how === 'text' ? g.o.w : mh, h: g.how === 'text' ? g.o.h : mh, gap: 1, ...(g.how === 'guess' ? { guessed: true } : {}), ...(u.a.sec ? { sec: u.a.sec } : {}) });
      added++;
    }
  }
  // (12/11) 번호가 쪽마다 같은 자리에 있는 책(원 속 흰 번호·연분홍 큰 숫자 — 글자 인식이 못 읽음): 앞뒤 번호 사이의 빈 쪽에서
  //  '번호 자리 틀'(번호가 네 쪽 넘게 같은 자리 ±0.02 에 있던 곳)이 비어 있고 그 아래 글이 이어지면, 빠진 개수와 빈 자리 수가 딱 맞을 때만 차례로 짐작해 붙임
  //  번호가 거의 홀수 쪽(또는 짝수 쪽)에만 있던 책은 그 쪽들에서만 (사이의 풀이·메모 쪽 제외)
  if (!opts.noGuess) {
    const all = []; out.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub && !a.label && !a.code) all.push({ p, a }); }));
    all.sort((u, v) => ord(u.p, u.a) - ord(v.p, v.a));
    const bins = new Map();
    for (const m of all) { const k = Math.round(m.a.x / 0.02) + ':' + Math.round(m.a.y / 0.02); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(m); }
    const slots0 = [...bins.values()].filter((ms) => new Set(ms.map((m) => m.p)).size >= 4).map((ms) => ({ x: med(ms.map((m) => m.a.x)), y: med(ms.map((m) => m.a.y)), h: med(ms.map((m) => m.a.h || mh)), k: ms.length })).sort((a, b) => b.k - a.k);
    // 칸 경계에 걸쳐 둘로 갈린 같은 자리(0.03 안)는 하나로
    const slots = []; for (const sl of slots0) if (!slots.some((t) => Math.abs(t.x - sl.x) < 0.03 && Math.abs(t.y - sl.y) < 0.03)) slots.push(sl);
    const pagesWith = new Set(all.map((m) => m.p));
    const odd = [...pagesWith].filter((p) => p % 2).length, par = odd >= pagesWith.size * 0.85 ? 1 : odd <= pagesWith.size * 0.15 ? 0 : null;
    // 번호 거의 전부(85%)가 그 자리들에 있는 책만 — 시험지처럼 단 중간에도 번호가 있는 문서는 자리 짐작이 틀림(콘스탄트)
    const onSlot = all.filter((m) => slots.some((sl) => Math.abs(m.a.x - sl.x) < 0.03 && Math.abs(m.a.y - sl.y) < 0.03)).length;
    if (slots.length && all.length >= 6 && onSlot >= all.length * 0.85) for (let i = 1; i < all.length; i++) {
      const u = all[i - 1], v = all[i], d = v.a.n - u.a.n;
      if (d < 2 || d > 5 || v.p - u.p > 8 || (u.a.sec || null) !== (v.a.sec || null)) continue;
      const free = [];
      for (let p = u.p; p <= v.p; p++) {
        if (par != null && p % 2 !== par) continue;
        const its = (pages[p] && pages[p].items) || [];
        for (const sl of slots) {
          const k = ord(p, sl);
          if (k <= ord(u.p, u.a) + 0.005 || k >= ord(v.p, v.a) - 0.005) continue;
          if (out[p].some((a) => Math.abs(a.x - sl.x) < 0.05 && Math.abs(a.y - sl.y) < 0.05)) continue;
          // 그 자리 바로 아래·오른쪽(0.25 안)에 글이 있어야 (빈 칸·메모 쪽 제외) — 묻는 말까지 있으면 더 좋지만 필수는 아님
          const body = its.filter((o) => half(o) === half(sl) && o.y > sl.y - 0.02 && o.y < sl.y + 0.25 && String(o.str || '').trim().length >= 4);
          if (body.length < 2) continue;
          if (!its.some((o) => half(o) === half(sl) && o.y > sl.y - 0.02 && o.y < sl.y + 0.45 && (CUE.test(String(o.str || '')) || /값은|^\s*①/.test(String(o.str || ''))))) continue;
          free.push({ p, sl });
        }
      }
      if (free.length !== d - 1) continue;
      free.sort((a, b) => ord(a.p, a.sl) - ord(b.p, b.sl));
      free.forEach((f, j) => { out[f.p].push({ n: u.a.n + 1 + j, x: f.sl.x, y: f.sl.y, w: mh, h: f.sl.h, gap: 1, guessed: true, slot: 1, ...(u.a.sec ? { sec: u.a.sec } : {}) }); added++; });
      if (opts.dbg) console.log('번호 자리 틀', u.p, u.a.n, '→', v.p, v.a.n, free.map((f) => f.p));
    }
  }
  // (12/11) 줄기가 문서 중간에서 끊긴 뒤 이어지는 번호(제목을 단 번호 '13 루트절댓값을 포함한 극한의 해석' — 0 을 채운 '09 …' 만 번호로 읽히던 책, 리사이트):
  //  마지막 번호 다음(쪽 셋 안)에서, 번호 세로줄 자리(±0.015)에 'N+1 한글…' 또는 'N+1' 만 있는 조각이 차례로 있으면 이어 붙임 — 글자로만
  {
    const all = []; out.forEach((l, p) => l.forEach((a) => { if (a.n != null && !a.sub && !a.label && !a.code) all.push({ p, a }); }));
    all.sort((u, v) => ord(u.p, u.a) - ord(v.p, v.a));
    for (let i = 0; i < all.length; i++) {
      const u = all[i], nx = all[i + 1];
      if (nx && nx.a.n > u.a.n && nx.a.n - u.a.n <= 5 && nx.p - u.p <= 3) continue; // 줄기가 이어짐(빈칸은 위에서)
      // 앞 번호들의 세로줄 자리·높이
      const run = all.slice(Math.max(0, i - 6), i + 1).filter((m) => half(m.a) === half(u.a));
      if (run.length < 3) continue;
      const cx = med(run.map((m) => m.a.x)), hh = med(run.map((m) => m.a.h || mh));
      if (opts.dbg) console.log("꼬리", u.p, u.a.n, cx.toFixed(3), hh.toFixed(4));
      let last = u, n = u.a.n + 1, guard = 0;
      while (guard++ < 40) {
        let got = null;
        for (let p = last.p; p <= last.p + 3 && p < pages.length && !got; p++) {
          const its = ((pages[p] && pages[p].items) || []).filter((o) => Math.abs(o.x - cx) < 0.015 && (!o.h || (o.h > hh * 0.55 && o.h < hh * 2.2)) && ord(p, o) > ord(last.p, last.a) + 0.005);
          const re = new RegExp('^\\s*0*' + n + '(?!\\d)(?:\\S?\\s*[가-힣]|\\s*[.)]|\\s*$)');
          // 문제 쪽인지: 바로 아래(0.3 안) 같은 반쪽에 묻는 말('…값은?' '구하시오' '[4점]')이 있어야 — 풀이·정답 쪽의 번호로 번지지 않게
          const all2 = (pages[p] && pages[p].items) || [];
          const asks = (o) => all2.some((q) => half(q) === half(o) && q.y >= o.y - 0.005 && q.y - o.y < 0.3 && CUE.test(String(q.str || '')));
          const hit = its.filter((o) => re.test(String(o.str || '')) && asks(o)).sort((a, b) => ord(p, a) - ord(p, b))[0];
          if (hit) got = { p, o: hit };
        }
        if (!got) break;
        if (nx && ord(got.p, got.o) >= ord(nx.p, nx.a)) break; // 다음 줄기 자리를 넘지 않음
        const a = { n, x: got.o.x, y: got.o.y, w: got.o.w, h: got.o.h, gap: 1, tail: 1, ...(u.a.sec ? { sec: u.a.sec } : {}) };
        out[got.p].push(a); added++;
        last = { p: got.p, a }; n++;
      }
    }
  }
  if (opts.dbg && added) console.log('번호 빈칸 메움', added);
  return added ? out.map((l) => l.sort((a, b) => half(a) - half(b) || a.y - b.y)) : A;
}

/**
 * (12/11) 번호 줄기를 못 만든 짧은 문서(문제 한두 개를 찍은 폰 사진): 쪽마다 '0697' '1113' 처럼 세·네 자리 숫자만 있는 조각이
 *  바로 아래 줄(같은 왼쪽 자리)에 글이 이어지면 그것을 문제 번호로. 쪽마다 둘까지만.
 */
export function photoNumbers(pages) {
  return pages.map((pg) => {
    const it = (pg && pg.items) || [];
    const out = [];
    for (const o of it) {
      const s = String(o.str || '').trim();
      if (!/^0?\d{3,4}$/.test(s) || o.y > 0.9) continue;
      const below = it.find((q) => q !== o && q.y > o.y && q.y - o.y < 0.08 && Math.abs(q.x - o.x) < 0.04 && /[가-힣]{2}/.test(String(q.str)));
      if (!below) continue;
      out.push({ n: parseInt(s, 10), x: o.x, y: o.y, w: o.w, h: o.h, photo: 1 });
    }
    return out.length <= 2 ? out : [];
  });
}

// (12/11) 사진 속 번호의 상자: 폰 사진은 바탕이 회색이라 잉크로 상자를 못 그릴 때가 있음 → 그 번호 아래 글자들(다음 번호 전까지)을 감싸는 상자
export function photoRegions(anchors, items) {
  const it = items || [];
  const list = [...anchors].sort((a, b) => a.y - b.y);
  return list.map((a, i) => {
    const yEnd = i + 1 < list.length ? list[i + 1].y - 0.005 : 0.97;
    const own = it.filter((t) => t.y >= a.y - 0.005 && t.y < yEnd && t.x > a.x - 0.05 && String(t.str || '').trim());
    if (!own.length) return null;
    const x0 = Math.max(0, Math.min(a.x, ...own.map((t) => t.x)) - 0.01);
    const x1 = Math.min(1, Math.max(...own.map((t) => t.x + (t.w || 0))) + 0.01);
    const y0 = Math.max(0, a.y - 0.008);
    const y1 = Math.min(1, Math.max(...own.map((t) => t.y + (t.h || 0))) + 0.01);
    return { x: +x0.toFixed(4), y: +y0.toFixed(4), w: +(x1 - x0).toFixed(4), h: +(y1 - y0).toFixed(4), n: a.n };
  }).filter(Boolean);
}

/**
 * (12/11) 같은 쪽이 두 번 든 스캔(스캔 실수)·풀이 쪽에 문제를 다시 실은 책: 앞 쪽(1~2쪽 앞)의 글 줄 대부분이 같은 자리에 또 있으면 '겹친 쪽'.
 *  겹친 쪽은 번호 줄기에서 빼고(앞 번호가 또 나와 줄기가 끊기거나 엉뚱한 번호가 붙음), 끝난 뒤 앞 쪽 번호를 같은 자리에 붙임.
 *  → Map(겹친 쪽 → 원래 쪽)
 */
const lineKey = (s) => String(s || '').replace(/[\s|·.,:;'"`~^_\-–—()[\]{}<>]/g, '').slice(0, 8);
export function dupPages(pages) {
  // 문서 곳곳에 되풀이되는 줄(머리말·꼬리말·'다음을 구하시오' 같은 틀 글)은 빼고, 두 쪽까지만 나오는 줄로만 견줌
  const freq = new Map();
  for (const pg of pages) for (const k of new Set(((pg && pg.items) || []).map((o) => lineKey(o.str)))) freq.set(k, (freq.get(k) || 0) + 1);
  const keyed = pages.map((pg) => ((pg && pg.items) || []).map((o) => ({ o, k: lineKey(o.str) })).filter((t) => t.k.length >= 5 && freq.get(t.k) <= 2));
  const out = new Map();
  for (let p = 1; p < pages.length; p++) {
    const A = keyed[p];
    if (A.length < 6) continue;
    for (const q of [p - 1, p - 2]) {
      if (q < 0 || out.has(q)) continue;
      const B = keyed[q];
      if (B.length < 6) continue;
      // q 의 줄이 p 에 같은 높이(±0.06)로 또 있는지
      let hit = 0; const dys = [];
      for (const b of B) { const m = A.find((a) => a.k === b.k && Math.abs(a.o.y - b.o.y) < 0.06); if (m) { hit++; dys.push(m.o.y - b.o.y); } }
      if (!(hit >= 6 && hit >= B.length * 0.6 && hit >= A.length * 0.5)) continue;
      // 번호처럼 생긴 조각(맨 앞 숫자)도 같아야 — 틀이 같은 연산 학습지(13~18 / 19~24)는 겹친 쪽이 아님
      const num = (pg) => ((pg && pg.items) || []).map((o) => { const m = /^\s*0*(\d{1,4})(?!\d)/.exec(String(o.str || '')); return m ? { n: m[1], y: o.y } : null; }).filter(Boolean);
      const nq = num(pages[q]), np = num(pages[p]);
      if (nq.length >= 2 && nq.filter((a) => np.some((b) => b.n === a.n && Math.abs(b.y - a.y) < 0.06)).length < nq.length * 0.6) continue;
      out.set(p, q); break;
    }
  }
  return out;
}
/** 겹친 쪽의 글을 비운 사본 (번호 찾기용) */
export function withoutDup(pages, dup) {
  if (!dup || !dup.size) return pages;
  return pages.map((pg, p) => (dup.has(p) ? { ...pg, items: [] } : pg));
}
/** 끝난 번호를 겹친 쪽에 옮겨 붙임 — 원래 쪽 번호 자리의 글 줄을 겹친 쪽에서 찾아 그 자리로, 못 찾으면 맞은 줄들의 평균 어긋남만큼 */
export function copyDupAnchors(pages, A, dup) {
  if (!dup || !dup.size) return A;
  const out = A.map((l) => [...l]);
  for (const [p, q] of dup) {
    const src = out[q] || [];
    if (!src.length) { out[p] = []; continue; }
    const P = ((pages[p] && pages[p].items) || []), Q = ((pages[q] && pages[q].items) || []);
    const dys = [], dxs = [];
    for (const b of Q) { const k = lineKey(b.str); if (k.length < 5) continue; const m = P.find((a) => lineKey(a.str) === k && Math.abs(a.y - b.y) < 0.06); if (m) { dys.push(m.y - b.y); dxs.push(m.x - b.x); } }
    const md = (v) => { const s = v.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
    const dy = md(dys), dx = md(dxs);
    out[p] = src.map((a) => {
      const own = Q.find((o) => Math.abs(o.y - a.y) < 0.012 && Math.abs(o.x - a.x) < 0.03);
      const k = own && lineKey(own.str);
      const m = k && k.length >= 2 ? P.find((o) => lineKey(o.str) === k && Math.abs(o.y - (a.y + dy)) < 0.03) : null;
      const x = m ? m.x + (a.x - own.x) : a.x + dx, y = m ? m.y + (a.y - own.y) : a.y + dy;
      return { ...a, x, y, dup: 1 };
    });
  }
  return out;
}
