// 함수 그리기: 손으로 대충 그린 곡선을 고른 함수 꼴에 맞춰 반듯한 그래프로 바꿈 (도형 자동 완성처럼)
//   poly : 다항함수 y = c0 + c1 x + … (1~5차, 그린 모양에 맞게 차수 자동)
//   trig : 삼각함수 y = A sin(ωx + φ) + D
//   explog : 지수함수 y = a·e^(kx) + c  또는 로그함수(= 지수함수를 x·y 바꾼 꼴) x = a·e^(ky) + c → y = ln((x−c)/a)/k
// 좌표: 입력·출력 모두 0..1 정규화 [x,y(,p)] (페이지 기준), aspect = 세로/가로 — 계산은 가로·세로 같은 단위로
// 브라우저·Node 공용 (순수 계산)

export const FN_KINDS = [
  ['poly', '다항함수'],
  ['trig', '삼각함수'],
  ['explog', '지수·로그'],
];

/** 최소제곱: rows[i]·c ≈ ys[i] (정규방정식 + 아주 작은 릿지) → { c, rms } */
function lsq(rows, ys) {
  const m = rows[0].length;
  const A = Array.from({ length: m }, () => new Float64Array(m + 1));
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    for (let a = 0; a < m; a++) {
      for (let b = 0; b < m; b++) A[a][b] += r[a] * r[b];
      A[a][m] += r[a] * ys[i];
    }
  }
  let tr = 0;
  for (let a = 0; a < m; a++) tr += A[a][a];
  for (let a = 0; a < m; a++) A[a][a] += 1e-12 * (tr || 1);
  // 가우스 소거 (부분 피벗)
  for (let col = 0; col < m; col++) {
    let piv = col;
    for (let r = col + 1; r < m; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]];
    const d = A[col][col];
    if (Math.abs(d) < 1e-300) return null;
    for (let r = 0; r < m; r++) {
      if (r === col) continue;
      const f = A[r][col] / d;
      if (!f) continue;
      for (let k = col; k <= m; k++) A[r][k] -= f * A[col][k];
    }
  }
  const c = A.map((row, i) => row[m] / row[i]);
  let e = 0;
  for (let i = 0; i < rows.length; i++) {
    let v = 0;
    for (let a = 0; a < m; a++) v += rows[i][a] * c[a];
    e += (v - ys[i]) ** 2;
  }
  return { c, rms: Math.sqrt(e / rows.length) };
}

/** 길이 기준으로 고르게 n 점 다시 뽑기 (빨리 그린 곳·천천히 그린 곳 무게를 같게) */
function resample(P, n) {
  const L = [0];
  for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const tot = L[L.length - 1];
  if (!(tot > 0)) return null;
  const out = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const s = (tot * k) / (n - 1);
    while (j < P.length - 1 && L[j] < s) j++;
    const t = (s - L[j - 1]) / (L[j] - L[j - 1] || 1);
    out.push([P[j - 1][0] + (P[j][0] - P[j - 1][0]) * t, P[j - 1][1] + (P[j][1] - P[j - 1][1]) * t]);
  }
  return out;
}

/** 한 방향으로 가는지: 거꾸로 간 거리 비율 (0 = 완전히 한 방향) */
function backtrack(vals) {
  const dir = Math.sign(vals[vals.length - 1] - vals[0]) || 1;
  let fwd = 0, back = 0;
  for (let i = 1; i < vals.length; i++) {
    const d = (vals[i] - vals[i - 1]) * dir;
    if (d >= 0) fwd += d; else back -= d;
  }
  return back / (fwd + back || 1);
}

const range = (a) => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };

/** 1변수 최솟값: 격자로 훑은 뒤 가장 좋은 칸 주변을 황금분할로 다듬기 */
function minimize1(f, grid) {
  let best = 0, bv = Infinity;
  const vals = grid.map((g) => f(g));
  vals.forEach((v, i) => { if (v < bv) { bv = v; best = i; } });
  let a = grid[Math.max(0, best - 1)], b = grid[Math.min(grid.length - 1, best + 1)];
  const R = 0.6180339887;
  let x1 = b - R * (b - a), x2 = a + R * (b - a), f1 = f(x1), f2 = f(x2);
  for (let it = 0; it < 40; it++) {
    if (f1 < f2) { b = x2; x2 = x1; f2 = f1; x1 = b - R * (b - a); f1 = f(x1); }
    else { a = x1; x1 = x2; f1 = f2; x2 = a + R * (b - a); f2 = f(x2); }
  }
  const x = f1 < f2 ? x1 : x2, v = Math.min(f1, f2);
  return v <= bv ? { x, v } : { x: grid[best], v: bv };
}
const logGrid = (lo, hi, n) => Array.from({ length: n }, (_, i) => lo * Math.pow(hi / lo, i / (n - 1)));

// ---------------- 함수 꼴별 맞추기 (모두 같은 단위 좌표 Q 위에서) ----------------

/** 다항식 계수 곱 (c[k] = u^k 계수) */
function pmul(a, b) {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
  return out;
}
const peval = (c, u) => { let v = 0; for (let k = c.length - 1; k >= 0; k--) v = v * u + c[k]; return v; };

/**
 * 그린 선의 기울기 모양 읽기 (교과서 개형의 정류점):
 *   ext    기울기 부호가 바뀌는 곳 (극대·극소)
 *   flat   부호는 안 바뀌는데 기울기가 거의 0 까지 내려가는 곳 (삼중근 같은 안장점 후보)
 * 반환: [{ u, kind, y }] (u: [-1,1] 좌표, 왼쪽부터), smax
 */
function slopeFeatures(U, Y) {
  const G = 161, h = 0.07; // 국소 직선 맞추기 (가우스 무게, 폭 = 전체의 3.5%)
  const gu = [], gy = [], gs = [];
  for (let g = 0; g < G; g++) {
    const u0 = -1 + (2 * g) / (G - 1);
    let sw = 0, su = 0, sy = 0, suu = 0, suy = 0;
    for (let i = 0; i < U.length; i++) {
      const d = U[i] - u0;
      const w = Math.exp(-(d * d) / (2 * h * h));
      if (w < 1e-4) continue;
      sw += w; su += w * d; sy += w * Y[i]; suu += w * d * d; suy += w * d * Y[i];
    }
    const den = sw * suu - su * su;
    const b = Math.abs(den) > 1e-18 ? (sw * suy - su * sy) / den : 0;
    gu.push(u0); gy.push((sy - b * su) / (sw || 1)); gs.push(b);
  }
  const lo = Math.round(G * 0.04), hi = G - 1 - lo; // 양 끝(펜 대고 뗀 자리)은 빼고
  let smax = 0;
  for (let g = lo; g <= hi; g++) smax = Math.max(smax, Math.abs(gs[g]));
  if (!(smax > 0)) return { feats: [], smax: 0 };
  const strong = 0.05 * smax, weak = 0.12 * smax;
  const feats = [];
  let sign = 0, lastStrong = lo;
  for (let g = lo; g <= hi; g++) {
    const v = gs[g];
    if (Math.abs(v) < strong) continue;
    const sg = Math.sign(v);
    if (sign && sg !== sign) {
      // 부호가 바뀜 → 그 사이 기울기가 가장 작은 곳이 극점
      let best = lastStrong;
      for (let k = lastStrong; k <= g; k++) if (Math.abs(gs[k]) < Math.abs(gs[best])) best = k;
      feats.push({ u: gu[best], kind: 'ext', y: gy[best], g: best });
    } else if (sign) {
      // 같은 부호 사이 기울기가 거의 0 까지 내려간 골 → 안장점 후보
      let best = lastStrong;
      for (let k = lastStrong; k <= g; k++) if (Math.abs(gs[k]) < Math.abs(gs[best])) best = k;
      if (Math.abs(gs[best]) < weak && best > lastStrong && best < g) feats.push({ u: gu[best], kind: 'flat', y: gy[best], g: best, r: Math.abs(gs[best]) / smax });
    }
    sign = sg; lastStrong = g;
  }
  // 같은 부호 구간 안에서 기울기 크기가 골짜기처럼 내려가는 곳도 (strong 을 계속 넘는 완만한 안장)
  for (let g = lo + 2; g <= hi - 2; g++) {
    const a = Math.abs(gs[g]);
    if (a >= weak || a < strong) continue;
    if (!(a <= Math.abs(gs[g - 1]) && a <= Math.abs(gs[g + 1]) && a < Math.abs(gs[g - 2]) && a < Math.abs(gs[g + 2]))) continue;
    if (feats.some((f) => Math.abs(f.g - g) < 8)) continue;
    feats.push({ u: gu[g], kind: 'flat', y: gy[g], g, r: a / smax });
  }
  feats.sort((p, q) => p.u - q.u);
  return { feats, smax, yr: Math.max(...gy) - Math.min(...gy) };
}

/**
 * 정류점 구조대로 맞추기: f′(u) = k ∏ (u − s_i)^{m_i} · q(u) → f(u) = k ∫₀ᵘ + C, s_i 는 넬더–미드로 다듬음.
 * flex 면 q(u) = 1 + αu + βu² + γu³ (그린 범위에서 늘 양수 → 정류점 구조는 그대로) — 선생님 개형은 비율이 교과서 식과
 * 달라서(한쪽 팔이 덜 가파르게 등) 순수 n차 식으론 안 맞을 때, 구조(안장·극점 자리·수평)는 지키면서 모양만 맞춤
 */
function fitStruct(U, Y, ms, s0, flex = false) {
  const nS = ms.length;
  const build = (V) => {
    const S = V.slice(0, nS);
    let P = flex ? [1, V[nS], V[nS + 1], V[nS + 2]] : [1];
    S.forEach((s, i) => { for (let m = 0; m < ms[i]; m++) P = pmul(P, [-s, 1]); });
    const F = [0, ...P.map((c, k) => c / (k + 1))];
    return F;
  };
  const solve = (V) => {
    const S = V.slice(0, nS);
    const F = build(V);
    const r = lsq(U.map((u) => [peval(F, u), 1]), Y);
    if (!r) return { rms: Infinity };
    // 정류점이 그린 범위 밖으로 나가면 벌점, q 가 0 에 가까워지면(새 정류점) 벌점
    let pen = 0;
    for (const s of S) pen += Math.max(0, Math.abs(s) - 1.15) * 10;
    for (let i = 1; i < S.length; i++) if (S[i] < S[i - 1]) pen += (S[i - 1] - S[i]) * 10;
    if (flex) {
      const qc = [1, V[nS], V[nS + 1], V[nS + 2]];
      let qm = Infinity, qM = 0;
      for (let k = 0; k <= 24; k++) { const v = peval(qc, -1.05 + (2.1 * k) / 24); qm = Math.min(qm, v); qM = Math.max(qM, v); }
      pen += Math.max(0, 0.2 - qm) * 20;
      // 너무 심한 비틀림은 막음 (q 가 한쪽에서 거의 0 이면 새 '거의 수평' 자리가 생겨 구조가 흐려짐)
      pen += Math.max(0, qM / Math.max(qm, 0.05) - (nS ? 15 : 10)) * 0.1;
    }
    return { rms: r.rms * (1 + pen), raw: r.rms, F, k: r.c[0], C: r.c[1] };
  };
  if (!ms.length && !flex) return null; // 정류점 없음 = 유연한 꼴로만 (극값 없는 삼차 같은 단조 곡선)
  // 넬더–미드
  const v0 = flex ? [...s0, 0, 0, 0] : s0.slice();
  const n = v0.length;
  let simplex = [v0];
  for (let i = 0; i < n; i++) { const v = v0.slice(); v[i] += i < nS ? 0.08 : 0.4; simplex.push(v); }
  let vals = simplex.map((v) => solve(v).rms);
  for (let it = 0; it < 60 * (n + 1); it++) {
    const idx = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
    simplex = idx.map((i) => simplex[i]); vals = idx.map((i) => vals[i]);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i][j] / n;
    const w = simplex[n];
    const pt = (t) => c.map((cj, j) => cj + t * (w[j] - cj));
    const xr = pt(-1), fr = solve(xr).rms;
    if (fr < vals[0]) { const xe = pt(-2), fe = solve(xe).rms; if (fe < fr) { simplex[n] = xe; vals[n] = fe; } else { simplex[n] = xr; vals[n] = fr; } }
    else if (fr < vals[n - 1]) { simplex[n] = xr; vals[n] = fr; }
    else {
      const xc = pt(0.5), fc = solve(xc).rms;
      if (fc < vals[n]) { simplex[n] = xc; vals[n] = fc; }
      else { for (let i = 1; i <= n; i++) { simplex[i] = simplex[i].map((v, j) => simplex[0][j] + 0.5 * (v - simplex[0][j])); vals[i] = solve(simplex[i]).rms; } }
    }
    if (Math.abs(vals[n] - vals[0]) < 1e-12) break;
  }
  const V = simplex[0];
  const r = solve(V);
  if (!isFinite(r.rms) || r.rms > r.raw * 1.3) return null; // 벌점이 큰 채로 끝나면(구조를 못 지킴) 버림
  return { ms, S: V.slice(0, nS), rms: r.raw, ev: (u) => r.k * peval(r.F, u) + r.C, d: 1 + ms.reduce((a, b) => a + b, 0), flex };
}

/**
 * 다항함수: 교과서 개형의 구조(극점·삼중근 안장점·사중근 평평한 바닥)를 그린 선의 기울기에서 읽어
 * f′ = k∏(x−s)^m 꼴로 맞춤 → 안장점·바닥이 정확히 수평. 구조가 안 읽히면(극값 없는 삼차 등) 1~5차 최소제곱 중 고름.
 */
function fitPoly(Q, D) {
  // 왼쪽→오른쪽 순서로 (그린 방향은 나중에 되돌림)
  const ord = Q.map((q, i) => i).sort((a, b) => Q[a][0] - Q[b][0]);
  const X = ord.map((i) => Q[i][0]), Y = ord.map((i) => Q[i][1]);
  const x0 = X[0], x1 = X[X.length - 1];
  const cx = (x0 + x1) / 2, hw = (x1 - x0) / 2 || 1e-9;
  const U = X.map((x) => (x - cx) / hw);
  // 일반 최소제곱 (1~5차)
  const fits = [];
  for (let d = 1; d <= 5; d++) {
    const r = lsq(U.map((u) => Array.from({ length: d + 1 }, (_, k) => u ** k)), Y);
    if (r) fits.push({ d, rms: r.rms, ev: (u) => peval(r.c, u) });
  }
  if (!fits.length) return null;
  const minRms = Math.min(...fits.map((f) => f.rms));
  const generic = fits.find((f) => f.rms <= Math.max(0.02 * D, 1.6 * minRms)) || fits[fits.length - 1];
  let pick = { ...generic, kind: 'ls' };

  // 구조 읽기
  const { feats, yr } = slopeFeatures(U, Y);

  if (feats.length) {
    let F = feats.map((f) => ({ ...f, m: f.kind === 'ext' ? 1 : 2 }));
    const total = (L) => L.reduce((a, f) => a + f.m, 0);
    // 5차까지: 정류점 겹침수 합 ≤ 4 — 넘치면 가장 약한 안장 후보부터 뺌
    while (total(F) > 4 && F.some((f) => f.kind === 'flat')) F.splice(F.findIndex((f) => f.kind === 'flat'), 1);
    while (total(F) > 4) F.pop();
    // 구조 L 로 맞추기: 순수 n차 꼴이 충분히 맞으면 그것, 아니면 구조를 지키는 유연한 꼴 (구조끼리 비교도 같은 조건으로)
    const tight = Math.max(0.006 * D, 1.15 * minRms);
    const fitOf = (L) => {
      if (!L.length) return fitStruct(U, Y, [], [], true);
      const a = fitStruct(U, Y, L.map((f) => f.m), L.map((f) => f.u));
      if (a && a.rms <= tight) return a;
      const b = fitStruct(U, Y, L.map((f) => f.m), a ? a.S : L.map((f) => f.u), true);
      return b && (!a || b.rms < a.rms) ? b : a;
    };
    let cur = fitOf(F);
    if (cur) {
      // ① 가까이 붙은 극대·극소 한 쌍(작은 혹)이면 안장점(삼중근) 하나로 — 비슷하게 맞으면 이쪽
      for (let i = 0; i + 1 < F.length; i++) {
        const a = F[i], b = F[i + 1];
        if (a.kind !== 'ext' || b.kind !== 'ext' || a.m !== 1 || b.m !== 1) continue;
        if (b.u - a.u > 0.45 || Math.abs(a.y - b.y) > 0.1 * yr) continue;
        const L = [...F.slice(0, i), { u: (a.u + b.u) / 2, kind: 'flat', m: 2, y: (a.y + b.y) / 2 }, ...F.slice(i + 2)];
        const t = fitOf(L);
        if (t && t.rms <= Math.max(1.3 * cur.rms, cur.rms + 0.006 * D)) { F = L; cur = t; i = -1; }
      }
      // ② 안장점 후보가 사실은 필요 없으면(완만한 곳일 뿐) 뺌
      for (let i = 0; i < F.length; i++) {
        if (F[i].kind !== 'flat') continue;
        if (F[i].r != null && F[i].r < 0.05) continue; // 기울기가 거의 0 까지 → 분명한 안장점, 남김
        const L = F.filter((_, j) => j !== i);
        const t = fitOf(L);
        if (t && t.rms <= 1.05 * cur.rms) { F = L; cur = t; i = -1; }
      }
      // ③ 극점이 넓고 평평하면 사중근 같은 바닥(겹침 3)
      for (let i = 0; i < F.length; i++) {
        if (F[i].m !== 1 || total(F) + 2 > 4) continue;
        const L = F.map((f, j) => (j === i ? { ...f, m: 3 } : f));
        // 바닥 모양 비교는 비틀지 않은 순수 꼴끼리 (유연한 꼴은 보통 극점으로도 바닥을 흉내 내서)
        const p1 = fitStruct(U, Y, F.map((f) => f.m), F.map((f) => f.u));
        const p3 = fitStruct(U, Y, L.map((f) => f.m), L.map((f) => f.u));
        if (p1 && p3 && p3.rms < 0.75 * p1.rms) { const t = fitOf(L); if (t) { F = L; cur = t; } }
      }
      // 구조 맞추기가 일반 최소제곱만큼 맞으면 구조 쪽 (안장·바닥이 정확히 수평)
      // 극대·극소(기울기 부호 바뀜)가 분명히 있는 구조는 그린 것과 조금 달라도(선생님 개형은 비율이 대충) 구조를 지킴
      const hasExt = F.some((f) => f.kind === 'ext');
      const ok = cur && (cur.rms <= Math.max(0.012 * D, 1.25 * generic.rms) || (cur.rms <= Math.max(0.02 * D, 1.6 * minRms) && cur.d <= generic.d + 1) || (hasExt && cur.rms <= 0.035 * D));
      if (ok) pick = { d: cur.d, rms: cur.rms, ev: cur.ev, kind: 'struct', ms: cur.ms, S: cur.S };
    }
  }
  const sgn = Math.sign(Q[Q.length - 1][0] - Q[0][0]) || 1;
  const out = [];
  const n = 60 + pick.d * 20;
  for (let i = 0; i <= n; i++) { const u = sgn * (-1 + (2 * i) / n); out.push([cx + u * hw, pick.ev(u)]); }
  return { pts: out, rms: pick.rms, info: { degree: pick.d, how: pick.kind, ...(pick.ms ? { mult: pick.ms, at: pick.S.map((s) => +s.toFixed(3)) } : {}) } };
}

/** 삼각함수: 각진동수 ω 를 훑고(주기 = 그린 폭의 1/8 ~ 3배), ω 마다 sin·cos·상수는 최소제곱 */
function fitTrig(Q, D) {
  const X = Q.map((q) => q[0]), Y = Q.map((q) => q[1]);
  const [x0, x1] = range(X);
  const W = x1 - x0 || 1e-9;
  const U = X.map((x) => (x - x0) / W);
  const solve = (w) => lsq(U.map((u) => [Math.sin(w * u), Math.cos(w * u), 1]), Y);
  const err = (w) => { const r = solve(w); return r ? r.rms : Infinity; };
  const { x: w } = minimize1(err, logGrid((2 * Math.PI) / 3, 2 * Math.PI * 8, 160));
  const r = solve(w);
  if (!r) return null;
  const [s, c, d] = r.c;
  const sgn = Math.sign(X[X.length - 1] - X[0]) || 1;
  const out = [];
  const n = Math.max(80, Math.round((w / (2 * Math.PI)) * 60));
  for (let i = 0; i <= n; i++) { const u = sgn > 0 ? i / n : 1 - i / n; out.push([x0 + u * W, s * Math.sin(w * u) + c * Math.cos(w * u) + d]); }
  const amp = Math.hypot(s, c);
  return { pts: out, rms: r.rms, info: { period: ((2 * Math.PI) / w) * W, amp } };
}

/** 지수함수 꼴 t → a·e^(k t) + c 를 (T: 0..1, V) 에 맞춤 */
function fitExp1(T, V) {
  const solve = (k) => lsq(T.map((t) => [Math.exp(k * t), 1]), V);
  const err = (k) => { const r = solve(k); return r ? r.rms : Infinity; };
  const mags = logGrid(0.3, 16, 60);
  const pos = minimize1(err, mags), neg = minimize1((k) => err(-k), mags);
  const k = pos.v <= neg.v ? pos.x : -neg.x;
  const r = solve(k);
  return r ? { k, a: r.c[0], c: r.c[1], rms: r.rms } : null;
}

/** 지수·로그: 가로 방향 지수(점근선 가로) / 세로 방향 지수(= 로그, 점근선 세로) 둘 다 맞춰 보고 오차 작은 쪽 */
function fitExpLog(Q, D) {
  const X = Q.map((q) => q[0]), Y = Q.map((q) => q[1]);
  const [x0, x1] = range(X), [y0, y1] = range(Y);
  const W = x1 - x0 || 1e-9, H = y1 - y0 || 1e-9;
  const cands = [];
  if (backtrack(X) < 0.12) {
    const f = fitExp1(X.map((x) => (x - x0) / W), Y);
    if (f) cands.push({ ...f, axis: 'x' });
  }
  if (backtrack(Y) < 0.12) {
    const f = fitExp1(Y.map((y) => (y - y0) / H), X);
    if (f) cands.push({ ...f, axis: 'y' });
  }
  if (!cands.length) return null;
  const f = cands.sort((a, b) => a.rms - b.rms)[0];
  const n = 120, out = [];
  if (f.axis === 'x') {
    const sgn = Math.sign(X[X.length - 1] - X[0]) || 1;
    for (let i = 0; i <= n; i++) { const t = sgn > 0 ? i / n : 1 - i / n; out.push([x0 + t * W, f.a * Math.exp(f.k * t) + f.c]); }
  } else {
    const sgn = Math.sign(Y[Y.length - 1] - Y[0]) || 1;
    for (let i = 0; i <= n; i++) { const t = sgn > 0 ? i / n : 1 - i / n; out.push([f.a * Math.exp(f.k * t) + f.c, y0 + t * H]); }
  }
  return { pts: out, rms: f.rms, info: { type: f.axis === 'x' ? 'exp' : 'log', k: f.k } };
}

/**
 * 손으로 그린 점들 → 함수 그래프 점들.
 * 반환: { pts: [[x,y],…] (정규화), kind, info } 또는 null (함수 꼴로 볼 수 없으면: 너무 작음·x 로 되돌아감·너무 안 맞음)
 */
export function fitFunction(rawPts, kind, aspect = 1) {
  if (!rawPts || rawPts.length < 4) return null;
  const P = rawPts.map((p) => [p[0], p[1] * aspect]);
  const Q = resample(P, 120);
  if (!Q) return null;
  const [x0, x1] = range(Q.map((q) => q[0])), [y0, y1] = range(Q.map((q) => q[1]));
  const D = Math.hypot(x1 - x0, y1 - y0);
  if (D < 0.01) return null;
  let r = null;
  if (kind === 'explog') r = fitExpLog(Q, D);
  else {
    // 다항·삼각은 y = f(x) 꼴: 가로로 한 방향으로 그려야 함
    if (backtrack(Q.map((q) => q[0])) > 0.12) return null;
    r = kind === 'trig' ? fitTrig(Q, D) : fitPoly(Q, D);
  }
  if (!r || !(r.rms <= 0.12 * D) || r.pts.some((p) => !isFinite(p[0]) || !isFinite(p[1]))) return null;
  return { kind, pts: r.pts.map(([x, y]) => [x, y / aspect]), info: r.info, rms: r.rms / D };
}
