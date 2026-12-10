// 굿노트급 필기 엔진의 순수 계산 부분 (브라우저·Node 공용)
// 획(stroke) 모델:
//   { tool: 'pen'|'hl', pen: 'fountain'|'ball'|'brush', color, w,  pts: [[x,y,p?], ...],
//     pr?: true(실제 필압), shape?: 'line'|'circle'|'ellipse'|'rect'|'triangle'|'poly' }
//   좌표는 0..1 정규화(보이는 방향), w 는 페이지 대각선 대비 굵기
import { getStroke } from '../vendor/freehand.mjs';

export const PENS = {
  fountain: { label: '만년필', thinning: 0.62, smoothing: 0.55, streamline: 0.45, easing: (t) => Math.sin((t * Math.PI) / 2), start: { taper: 0, cap: true }, end: { taper: 0, cap: true } },
  ball: { label: '볼펜', thinning: 0.12, smoothing: 0.5, streamline: 0.42, easing: (t) => t, start: { cap: true }, end: { cap: true } },
  brush: { label: '붓펜', thinning: 0.82, smoothing: 0.62, streamline: 0.5, easing: (t) => t * t, start: { taper: true, cap: true }, end: { taper: true, cap: true } },
  // 특수 펜 (lib/inkops strokeOps 에서 모양을 만듦): 연필(옅고 가늘게 변함) · 점선 · 화살표(끝에 촉)
  pencil: { label: '연필', thinning: 0.35, smoothing: 0.5, streamline: 0.42, easing: (t) => t, start: { cap: true }, end: { cap: true } },
  dash: { label: '점선', thinning: 0, smoothing: 0.5, streamline: 0.42, easing: (t) => t, start: { cap: true }, end: { cap: true } },
  arrow: { label: '화살표', thinning: 0.12, smoothing: 0.5, streamline: 0.42, easing: (t) => t, start: { cap: true }, end: { cap: true } },
};
/** 펜 종류 고르기 목록 */
export const PEN_TYPES = [['fountain', '만년필'], ['ball', '볼펜'], ['brush', '붓펜'], ['pencil', '연필'], ['dash', '점선'], ['arrow', '화살표']];
export const SPECIAL_PENS = new Set(['pencil', 'dash', 'arrow']);
/** 화살표 촉 (끝 점에서 뒤로 L 만큼): [[끝],[왼],[오른]] px. 점이 모자라면 null */
export function arrowHead(P, size) {
  if (P.length < 2) return null;
  const tip = P[P.length - 1];
  const L = Math.max(9, size * 5.5);
  // 끝에서 L 만큼 거슬러 올라간 점 (방향을 손떨림 없이)
  let back = P[0], acc = 0;
  for (let i = P.length - 1; i > 0; i--) { acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); if (acc >= L * 0.8) { back = P[i - 1]; break; } }
  const dx = tip[0] - back[0], dy = tip[1] - back[1], d = Math.hypot(dx, dy);
  if (d < 1) return null;
  const ux = dx / d, uy = dy / d, bx = tip[0] - ux * L, by = tip[1] - uy * L, hw = L * 0.48;
  return [[tip[0] + ux * size * 0.6, tip[1] + uy * size * 0.6], [bx - uy * hw, by + ux * hw], [bx + uy * hw, by - ux * hw]];
}

/**
 * 획 외곽선(채워서 그리는 다각형). map: (nx,ny) → [px,py], diagPx: 화면상 페이지 대각선
 * 반환: [[x,y], ...] (px)
 */
export function strokeOutline(s, map, diagPx) {
  const preset = PENS[s.pen] || PENS.ball;
  const size = Math.max(0.6, s.w * diagPx);
  let pts = s.pts.map((p) => {
    const [x, y] = map(p[0], p[1]);
    return [x, y, p.length > 2 ? p[2] : 0.5];
  });
  const uniform = !!s.shape;
  // 펜을 대고 머뭇거리거나 뗄 때 생기는 아주 짧은 떨림 점들: 끝 방향이 엉뚱해져 외곽선이 꼬이고(끝이 동그랗게 뭉치거나 고리) → 굵기 절반보다 가까운 점은 뺌
  // 보정 없음: 같은 자리(0.6px 안)에 겹친 점만 뺌 — 끝이 뭉치지 않을 만큼만, 모양은 쓴 그대로
  if (!uniform && pts.length > 2) pts = dejitter(pts, 0.6);
  // 펜을 대고·뗄 때 끝에서 맴도는 점들: 둥근 끝(반지름 = 굵기 절반) 안에 들어가 어차피 안 보이므로 빼서 끝이 뭉치지 않게 (보이는 모양은 그대로)
  if (!uniform && pts.length > 4) pts = trimEnds(pts, size * 0.5);
  // 펜을 떼거나 댈 때 짧게 꺾여 들어간 '갈고리'(굵기 1.5배 안의 길이에서 60° 넘게 꺾임) 는 잘라냄 — 끝이 뭉치거나 고리 모양이 되던 것
  // (갈고리 자르기는 뺌 — 쓴 끝 모양이 펜을 뗀 뒤 바뀌어 보임)
  // 손떨림·펜슬 좌표 떨림 다듬기: 가까운 점끼리 가중 평균 (1·2·3·2·1) — 확대해서 써도 가장자리가 자글자글하지 않게. 시작·끝 점은 그대로
  // 빠르게 쓰면 점 사이가 벌어짐 → 점 사이를 곡선(구심 Catmull-Rom)으로 메운 뒤 다듬기 (직선으로 이으면 마디가 생김)
  // (점 사이를 곡선으로 메우던 것도 끔 — 쓴 점을 그대로 이음)
  // (예전엔 여기서 1·2·3·2·1 평균 + streamline 0.42 로 다듬었는데, 쓰는 동안 보인 선과 펜을 뗀 뒤 선이 달라져(고리가 작아지고 꺾임이 둥글어짐)
  //  '보정되는 느낌' → 쓴 그대로 남게: 평균 빼고, streamline 은 아주 약하게(240Hz 떨림만))
  return getStroke(pts, {
    size,
    thinning: uniform ? 0 : preset.thinning,
    smoothing: preset.smoothing,
    streamline: 0,
    easing: preset.easing,
    simulatePressure: !s.pr && !uniform,
    start: uniform ? { cap: true } : preset.start,
    end: uniform ? { cap: true } : preset.end,
    last: true,
  });
}

/**
 * 펜 획 = 점마다 원(반지름은 필압으로) + 이웃 원을 잇는 사다리꼴 — 아이패드에서 쓰는 동안 보이는 선(InkEngine.swift InkPreview)과
 * 똑같은 계산이라, 펜을 떼도 모양·굵기가 하나도 안 바뀜 (굿노트처럼 쓴 그대로). 반환 { P:[[x,y]…], R:[r…] } (px)
 */
const EASE = { fountain: (t) => Math.sin((t * Math.PI) / 2), brush: (t) => t * t, ball: (t) => t, pencil: (t) => t, dash: (t) => t, arrow: (t) => t };
export function penDiscs(s, map, diagPx) {
  if (s.pv === 2 && !s.shape) { const w2 = Number.isFinite(s.w) && s.w > 0 ? s.w : 0.0021; return penDiscs2(s, map, Math.max(0.6, w2 * diagPx) || 1); }
  const pen = PENS[s.pen] ? s.pen : 'ball';
  const thin = PENS[pen].thinning, ease = EASE[pen];
  // 굵기·필압이 숫자가 아니면(NaN — 예전 설정 값·늦게 온 첫 점) 반지름이 NaN 이 되어 획 전체가 안 그려짐(네이티브는 null 을 버림) → 기본값으로 (11/25 필기 사라짐 점검)
  const w = Number.isFinite(s.w) && s.w > 0 ? s.w : 0.0021;
  const size = Math.max(0.6, w * diagPx) || 1;
  const P = [], R = [];
  let pts = s.pts.map((q) => { const [x, y] = map(q[0], q[1]); const p = s.pr && q.length > 2 ? q[2] : 0.5; return [x, y, Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0.5]; });
  // 점 사이가 넓으면(마우스·데스크탑 펜은 점이 드묾) 곡선 위 점을 채움 → 꺾은선처럼 각지지 않게.
  // 아이패드 펜슬은 점이 0.2pt 마다 와서 거의 안 채워짐 (쓰는 동안 보인 선과 그대로)
  if (!s.shape && pts.length > 2) pts = splineFill(pts, Math.max(1.2, size * 0.35));
  for (const q of pts) {
    const x = q[0], y = q[1];
    const p = q[2];
    const r = Math.max(0.3, size * ease(0.5 - thin * (0.5 - p)));
    const l = P[P.length - 1];
    if (l && Math.hypot(x - l[0], y - l[1]) < 0.15) { R[R.length - 1] = Math.max(R[R.length - 1], r); continue; }
    P.push([x, y]); R.push(r);
  }
  return { P, R };
}

// ---------- 펜 모델 2 (12/03 필기감 업데이트) ----------
// 사용자 기기 기록: 펜슬 필압(force ÷ 최대 force)이 거의 다 0.02~0.13 에 몰림 → 예전 식(thinning)으로는 만년필 굵기 변화가 7% 안이라 '필압이 안 먹는' 느낌.
// 새 획(pv:2)은 필압을 보정 곡선(penCal)으로 0~1 에 펴서 저장하고, 펜마다 성격이 다른 굵기 식을 씀. 아이패드 쓰는 동안 선(InkEngine.swift InkPreview)도
// 같은 순서·같은 수(점마다 앞 점만 보고 정함)로 계산 → 펜을 떼도 모양이 그대로. 예전 획(pv 없음)은 예전 식 그대로 (이미 쓴 필기는 안 바뀜)
/** 펜슬 필압 보정: f = force ÷ 최대 force (0~1). 로그 곡선 — 가볍게 쓰는 손(0.02~0.13 → 0.17~0.56)도 세게 누르는 손(0.3~0.6 → 0.8~1)도 변화가 남게
 *  (처음엔 직선 곡선이었는데 세게 쓰는 볼펜 획(0.3 이상)이 전부 1 에 붙어 다시 일정한 굵기가 됐음) */
export const PEN_CAL = { a: 0.03, top: 0.6 };
export function penCal(f, sens = 1) {
  if (!(f > 0)) return 0;
  const a = PEN_CAL.a / Math.max(0.3, Math.min(3, sens || 1));
  return Math.max(0.03, Math.min(1, Math.log(1 + f / a) / Math.log(1 + PEN_CAL.top / a)));
}
/** 필압을 획 따라 부드럽게 (0 이면 앞 값) — 웹(input.mjs prOf)·네이티브 같은 식. 반환: 다음 값 */
export function penPrStep(last, raw, sens = 1) {
  const c = raw > 0 ? penCal(raw, sens) : last >= 0 ? last : 0.3;
  return last < 0 ? c : last * 0.7 + c * 0.3;
}
// ---------- 펜 모델 2 · 2차 (12/03 오후): 아이패드 기본 메모(PencilKit)를 맥에서 재 본 방식 ----------
// 1차(점마다 원 + 앞 점만 본 방향)는 점이 듬성할 때 마디·구슬이 보이고, 가볍게 쓴 얇은 쪽은 머리카락처럼 가늘어져 '끊겨' 보였음.
// PencilKit: 점들을 균일 3차 B-스플라인(양 끝은 반사점)으로 이은 매끈한 곡선 위를 촘촘히 칠함, 만년필은 펜슬 기울기(azimuth) 방향으로
// 놓인 납작한 타원 펜촉 — 펜슬이 누운 방향으로 그으면 가늘고 직각이면 굵음 (짧은 축 ≈ ¼). 여기서는 짧은 축 0.35, 가장 가는 곳도 굵기의 30% 밑으로 안 내려감.
const AZ0 = [Math.SQRT1_2, Math.SQRT1_2]; // 기울기를 모르는 획(1차 때 쓴 획 등): 오른손으로 쥔 펜슬이 오른쪽 아래로 누운 방향
/** 펜별 반지름 (굵기 = size). p: 보정된 필압 0~1, c2: 진행 방향과 펜슬 누운 방향 사이 cos², run: 시작에서 온 길이 */
export function penR2(pen, size, p, c2, run) {
  let k;
  switch (pen) {
    case 'fountain': {
      // c2 = cos²(진행 방향과 펜슬 누운 방향 사이 각) — 0.5 면 모름
      const f = Math.sqrt(Math.max(0, 1 - 0.8775 * c2)); // 누운 방향과 나란히 0.35 ~ 직각 1 (타원 펜촉의 폭)
      k = Math.max(0.3, 1.05 * f * (0.6 + 0.8 * p));
      break;
    }
    case 'brush': // 붓펜: 필압이 크게, 처음은 조금 가늘게 들어감
      k = Math.max(0.2, (0.15 + 1.6 * Math.pow(p, 1.15)) * Math.min(1, 0.35 + 0.65 * run / (2 * size)));
      break;
    case 'pencil': k = 0.62 + 0.6 * p; break;
    default: k = 0.8 + 0.42 * p; // 볼펜·화살표: 거의 일정, 세게 누르면 조금 굵게
  }
  return Math.max(0.25, (size / 2) * k);
}
/** 곡선 위 점 사이 간격 (px) — 굵기에 비례, 아주 가는 펜도 0.4px */
export const penStep2 = (size) => Math.max(0.4, size * 0.2);
/**
 * 균일 3차 B-스플라인 마디 k (점 Q[k] 근처 ~ Q[k+1] 근처). Q: [[x,y,p]…]. 양 끝 밖의 점은 반사(2Q0−Q1) — 그래서 곡선이 첫 점·끝 점에서 시작·끝남.
 * 필압은 끝 밖을 반사하지 않고 끝 값 그대로. 반환: [[x,y,p,tx,ty]…] (t = 0, 1/m, …; last 면 t = 1 까지). 네이티브 InkEngine PenModel.seg 와 같은 식.
 */
export function penSeg2(Q, k, step, last) {
  const n = Q.length;
  const g = (i) => (i < 0 ? [2 * Q[0][0] - Q[1][0], 2 * Q[0][1] - Q[1][1], Q[0][2]] : i >= n ? [2 * Q[n - 1][0] - Q[n - 2][0], 2 * Q[n - 1][1] - Q[n - 2][1], Q[n - 1][2]] : Q[i]);
  const A = g(k - 1), B = g(k), C = g(k + 1), D = g(k + 2);
  const m = Math.max(1, Math.min(32, Math.ceil(Math.hypot(C[0] - B[0], C[1] - B[1]) / step)));
  const out = [];
  const J = last ? m : m - 1;
  for (let j = 0; j <= J; j++) {
    const t = j / m, u = 1 - t, t2 = t * t, t3 = t2 * t;
    const b0 = (u * u * u) / 6, b1 = (3 * t3 - 6 * t2 + 4) / 6, b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, b3 = t3 / 6;
    const d0 = -(u * u) / 2, d1 = (3 * t2 - 4 * t) / 2, d2 = (-3 * t2 + 2 * t + 1) / 2, d3 = t2 / 2;
    out.push([
      b0 * A[0] + b1 * B[0] + b2 * C[0] + b3 * D[0],
      b0 * A[1] + b1 * B[1] + b2 * C[1] + b3 * D[1],
      b0 * A[2] + b1 * B[2] + b2 * C[2] + b3 * D[2],
      d0 * A[0] + d1 * B[0] + d2 * C[0] + d3 * D[0],
      d0 * A[1] + d1 * B[1] + d2 * C[1] + d3 * D[1],
    ]);
  }
  return out;
}
/** 곡선 점 하나를 원으로: st = { d, run, l } (진행 방향·온 길이·앞 점) 를 이어 받음 — 쓰는 동안 선(네이티브)은 굳은 마디까지의 st 를 간직 */
// 자글자글 다듬기 (12/03 오후 2): 펜슬 좌표의 잔떨림(0.03~0.1pt)이 곡선 접선을 흔들어 만년필 굵기(방향에 따라 바뀜)가 점마다 들쭉날쭉 → 가장자리가 자글자글.
// 방향은 '두 배 각'(진행 방향 ±가 같은 펜촉 폭)으로 길이 PEN_DIRL×굵기 동안 부드럽게, 반지름도 PEN_RL×굵기 동안 부드럽게 (앞만 보고 → 쓰는 동안 선과 같음)
export const PEN_SMOOTH = { dirL: 0.8, rL: 0.35 };
export function penDisc2(q, pen, size, az, st, P, R) {
  const ds = st.l ? Math.hypot(q[0] - st.l[0], q[1] - st.l[1]) : 0;
  st.run += ds;
  const L = Math.hypot(q[3], q[4]);
  if (L > 1e-6) {
    const ux = q[3] / L, uy = q[4] / L, vx = ux * ux - uy * uy, vy = 2 * ux * uy; // (cos 2θ, sin 2θ)
    if (!st.v) st.v = [vx, vy];
    else { const a = Math.min(1, ds / (PEN_SMOOTH.dirL * size)); st.v = [st.v[0] + (vx - st.v[0]) * a, st.v[1] + (vy - st.v[1]) * a]; }
  }
  st.l = q;
  let c2 = 0.5;
  if (st.v) { const a = az || AZ0, wx = a[0] * a[0] - a[1] * a[1], wy = 2 * a[0] * a[1]; c2 = Math.min(1, Math.max(0, (1 + st.v[0] * wx + st.v[1] * wy) / 2)); }
  const r = penR2(pen, size, q[2], c2, st.run);
  st.r = st.r == null ? r : st.r + (r - st.r) * Math.min(1, ds / (PEN_SMOOTH.rL * size));
  P.push([q[0], q[1]]); R.push(st.r);
}
/** 점들(Q, px) → 곡선 위 원들 { P, R } */
/**
 * 곡선을 만들 점 (12/03 '의도한 필기가 보정됨' 뒤): 쓴 모양은 그대로 두고 잔떨림만 덜기.
 * - 점 사이가 촘촘할 때만(굵기의 0.35배 안) 이웃과 1·2·1 로 섞음 — 듬성할수록(빠르게 쓴 획) 덜 섞어 모서리가 안 무너지게, 45° 넘게 꺾인 점은 안 섞음
 * - 60° 넘게 꺾인 점(앞뒤로 굵기 0.4배 넘게 떨어짐)은 세 번 넣음 → B-스플라인이 그 점을 정확히 지나 모서리가 뾰족하게 남음 (둥글게 깎이지 않음)
 * 점 j 는 j+1 이 와야 정해짐 → 쓰는 동안 선은 마지막 점만 바뀜. 반환에 들어간 점 수는 원래보다 많을 수 있음
 */
export function penPreAt2(Q, j, size, out) {
  const a = Q[j - 1], b = Q[j], c = Q[j + 1];
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
  const d1 = Math.hypot(ux, uy), d2 = Math.hypot(vx, vy);
  const cos = d1 > 1e-9 && d2 > 1e-9 ? (ux * vx + uy * vy) / (d1 * d2) : 1;
  if (cos < 0.5 && d1 >= 0.4 * size && d2 >= 0.4 * size) { out.push(b, b, b); return; }
  let al = Math.min(1, Math.max(0, (0.9 * size - Math.max(d1, d2)) / (0.55 * size)));
  if (cos < 0.7 && d1 >= 0.15 * size && d2 >= 0.15 * size) al = 0;
  if (al <= 0) { out.push(b); return; }
  out.push([b[0] + al * ((a[0] + 2 * b[0] + c[0]) / 4 - b[0]), b[1] + al * ((a[1] + 2 * b[1] + c[1]) / 4 - b[1]), b[2]]);
}
export function penPre2(Q, size) {
  const n = Q.length;
  if (n < 3) return Q;
  const F = [Q[0]];
  for (let j = 1; j < n - 1; j++) penPreAt2(Q, j, size, F);
  F.push(Q[n - 1]);
  return F;
}
export function penCurve2(Q0, pen, size, az) {
  const P = [], R = [], st = { v: null, run: 0, l: null, r: null };
  const Q = penPre2(Q0, size);
  if (!Q.length) return { P, R };
  if (Q.length === 1) { penDisc2([Q[0][0], Q[0][1], Q[0][2], 0, 0], pen, size, az, st, P, R); return { P, R }; }
  const step = penStep2(size);
  for (let k = 0; k < Q.length - 1; k++) for (const q of penSeg2(Q, k, step, k === Q.length - 2)) penDisc2(q, pen, size, az, st, P, R);
  return { P, R };
}
/**
 * 펜을 대고·뗄 때 튄 '갈고리' 다듬기: 끝에서 size×1.0 안의 짧은 꼬리가 획 방향과 95° 넘게(되돌아 꺾임) 꺾여 있으면 잘라냄 (글씨 끝이 지저분하게 뭉치던 것).
 * 획이 짧으면(전체 길이 < size×7) 안 건드림 — 점·짧은 획은 쓴 그대로. 반환: [처음 남길 번호, 끝 남길 번호]
 */
export function penHooks2(P, size) {
  const n = P.length;
  if (n < 6) return [0, n - 1];
  let total = 0;
  for (let i = 1; i < n; i++) total += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  const L = size * 1.0;
  if (total < size * 7) return [0, n - 1];
  const at = (from, step, len) => { // from 에서 step 방향으로 길이 len 만큼 간 점 번호
    let acc = 0, i = from;
    while (i + step >= 0 && i + step < n && acc < len) { acc += Math.hypot(P[i + step][0] - P[i][0], P[i + step][1] - P[i][1]); i += step; }
    return i;
  };
  const turn = (a, b, c) => { // a→b 와 b→c 사이 꺾인 각(도)
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (lu < 1e-6 || lv < 1e-6) return 0;
    return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180) / Math.PI;
  };
  const side = (s0, step) => {
    const lim = at(s0, step, L); // 갈고리일 수 있는 범위 끝
    let cut = s0;
    for (let k = s0 + step; k !== lim + step && k >= 0 && k < n; k += step) {
      const far = at(k, step, L * 1.5);
      if (far === k) break;
      if (Math.hypot(P[k][0] - P[s0][0], P[k][1] - P[s0][1]) < size * 0.3) continue; // 아직 펜 끝 둥근 자리 안
      if (turn(P[s0], P[k], P[far]) > 95) cut = k;
    }
    return cut;
  };
  const a = side(0, 1), b = side(n - 1, -1);
  return b - a >= 2 ? [a, b] : [0, n - 1];
}
/** 펜 모델 2 의 원·반지름 (px) — penDiscs 가 pv:2 획에 씀. s.az: 펜슬이 누운 방향 (네이티브가 펜 닿을 때 잼) */
function penDiscs2(s, map, size) {
  const pen = PENS[s.pen] ? s.pen : 'ball';
  const pts = s.pts.map((q) => { const [x, y] = map(q[0], q[1]); const p = q.length > 2 && Number.isFinite(q[2]) ? Math.min(1, Math.max(0, q[2])) : 0.5; return [x, y, p]; });
  // 같은 자리(0.15px 안) 점은 하나로 (필압은 큰 쪽) — 쓰는 동안 선도 0.2pt 안 점은 안 받음
  const Q = [];
  for (const q of pts) { const l = Q[Q.length - 1]; if (l && Math.hypot(q[0] - l[0], q[1] - l[1]) < 0.15) { l[2] = Math.max(l[2], q[2]); continue; } Q.push(q); }
  // (12/03) 끝 갈고리 자르기(penHooks2)는 뺌 — 획의 21%가 펜을 뗄 때 끝이 굵기만큼 잘려 '쓴 게 보정됨'. 쓴 그대로 둠
  const az = Array.isArray(s.az) && s.az.length === 2 && Number.isFinite(s.az[0]) && Number.isFinite(s.az[1]) && Math.hypot(s.az[0], s.az[1]) > 0.5 ? s.az : null;
  return penCurve2(Q, pen, size, az);
}

/** 테이프 외곽선: 펜과 같은 다듬기(떨림 빼기·곡선 메우기·고르게)로, 굵기는 일정하게(필압 무시), 끝은 둥글게 */
export function tapeOutline(s, map, diagPx) {
  const size = Math.max(3, s.w * diagPx);
  let pts = s.pts.map((p) => { const [x, y] = map(p[0], p[1]); return [x, y, 0.5]; });
  // 그린 그대로 (11/04): 예전엔 떨림 빼기(굵기 ¼)·곡선 메우기·평균 다듬기·streamline 0.35 로 다듬어서 테이프가 그린 길에서 벗어나 둥글게 '보정'됐음
  // → 펜과 같게: 겹친 점(0.6px)만 빼고, 끝에서 맴도는 점은 둥근 끝 안이라 빼고, 쓴 점을 그대로 이음
  if (pts.length > 2) pts = dejitter(pts, 0.6);
  if (pts.length > 4) pts = trimEnds(pts, size * 0.5);
  return getStroke(pts, { size, thinning: 0, smoothing: 0.5, streamline: 0, simulatePressure: false, start: { cap: true }, end: { cap: true }, last: true });
}

function trimEnds(P, r) {
  const n = P.length, last = P[n - 1], first = P[0];
  let b = n - 2;
  while (b > 1 && Math.hypot(P[b][0] - last[0], P[b][1] - last[1]) < r) b--;
  let a = 1;
  while (a < b && Math.hypot(P[a][0] - first[0], P[a][1] - first[1]) < r) a++;
  if (a === 1 && b === n - 2) return P;
  return [first, ...P.slice(a, b + 1), last];
}

/** 앞 점과 minD 보다 가까운 점을 뺌 (압력은 큰 쪽을 남김). 끝점은 남기되, 바로 앞 점과 너무 가까우면 앞 점을 대신함 */
function dejitter(P, minD) {
  const out = [P[0].slice()];
  for (let i = 1; i < P.length; i++) {
    const q = out[out.length - 1], p = P[i];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= minD) out.push(p.slice());
    else if (p[2] > q[2] && out.length === 1) q[2] = p[2]; // 처음 머뭇거린 동안 올라간 필압
  }
  const last = P[P.length - 1];
  const tail = out[out.length - 1];
  if (tail[0] !== last[0] || tail[1] !== last[1]) {
    if (out.length > 1) out[out.length - 1] = [last[0], last[1], Math.max(last[2], tail[2] * 0.6)];
    else out.push(last.slice());
  }
  return out;
}

/** 점 사이 간격이 step 보다 넓으면 구심 Catmull-Rom 곡선 위 점을 채워 넣음 (압력은 직선 보간) */
function splineFill(P, step) {
  const out = [P[0]];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.min(24, Math.floor(d / step));
    if (n >= 1) {
      // 구심(alpha 0.5) 매개변수 — 뾰족한 꺾임에서 고리·넘침이 안 생김
      const t01 = Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), 0.5) || 1e-4;
      const t12 = Math.pow(d, 0.5) || 1e-4;
      const t23 = Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]), 0.5) || 1e-4;
      const m1 = [0, 1].map((k) => (p2[k] - p1[k] + t12 * ((p1[k] - p0[k]) / t01 - (p2[k] - p0[k]) / (t01 + t12))));
      const m2 = [0, 1].map((k) => (p2[k] - p1[k] + t12 * ((p3[k] - p2[k]) / t23 - (p3[k] - p1[k]) / (t12 + t23))));
      for (let j = 1; j <= n; j++) {
        const t = j / (n + 1), t2 = t * t, t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        out.push([
          h00 * p1[0] + h10 * m1[0] + h01 * p2[0] + h11 * m2[0],
          h00 * p1[1] + h10 * m1[1] + h01 * p2[1] + h11 * m2[1],
          p1[2] + (p2[2] - p1[2]) * t,
        ]);
      }
    }
    out.push(p2);
  }
  return out;
}

/** 외곽선 → SVG path d (PDF 내보내기용) */
export function outlineToSvgPath(poly) {
  if (!poly.length) return '';
  const f = (n) => n.toFixed(2);
  let d = `M${f(poly[0][0])} ${f(poly[0][1])}`;
  for (let i = 1; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    d += ` Q${f(x0)} ${f(y0)} ${f((x0 + x1) / 2)} ${f((y0 + y1) / 2)}`;
  }
  return d + ' Z';
}

// ---------------- 기하 도우미 ----------------
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ramer–Douglas–Peucker */
export function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= eps) return [pts[0], pts[pts.length - 1]];
  const a = rdp(pts.slice(0, idx + 1), eps);
  const b = rdp(pts.slice(idx), eps);
  return a.slice(0, -1).concat(b);
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function pathLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

/** 선분 위를 촘촘하게 다시 찍기 */
function sampleSegments(corners, closed, step) {
  const out = [];
  const n = corners.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = corners[i], b = corners[(i + 1) % n];
    const k = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  out.push(closed ? corners[0].slice() : corners[n - 1].slice());
  return out;
}

/**
 * 그리고 멈추면 도형으로 (굿노트 "Draw & Hold")
 * pts: 정규화 좌표, aspect: 높이/너비 (y 를 x 단위로 맞춤)
 * 반환: { shape, pts } (정규화) 또는 null
 */
export function recognizeShape(rawPts, aspect = 1) {
  if (rawPts.length < 4) return null;
  const P = rawPts.map((p) => [p[0], p[1] * aspect]);
  const bb = bbox(P);
  const diag = Math.hypot(bb.w, bb.h);
  if (diag < 0.008) return null;
  const L = pathLen(P);
  const back = (pts) => pts.map(([x, y]) => [x, y / aspect]);
  const step = diag / 40;

  // 1) 직선 — 길이는 떨림을 걸러 낸 길로 잼 (펜슬을 떼지 않고 멈춰 있는 동안의 작은 떨림이 길이를 늘려 직선으로 안 잡히던 것)
  const chord = dist(P[0], P[P.length - 1]);
  const Lline = pathLen(rdp(P, diag * 0.03));
  let maxOff = 0;
  for (const p of P) maxOff = Math.max(maxOff, segDist(p, P[0], P[P.length - 1]));
  if (chord > 0.6 * Lline && maxOff < Math.max(0.1 * chord, diag * 0.04)) {
    let a = P[0], b = P[P.length - 1];
    // 거의 수평/수직이면 딱 맞춤
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(ang - snap) < 0.09) {
      const len = dist(a, b);
      b = [a[0] + Math.cos(snap) * len, a[1] + Math.sin(snap) * len];
    }
    return { shape: 'line', pts: back(sampleSegments([a, b], false, step)) };
  }

  // 닫힌 도형인지: 끝점이 아니어도, 그린 길이의 60% 뒤에 처음 점 가까이 돌아온 곳이 있으면 닫힘
  // (손으로 원을 그리면 시작점을 지나 더 그리거나 조금 덜 그리는 일이 많음 → 넘친 부분은 잘라 냄)
  let cut = P.length - 1, back0 = chord, acc = 0;
  for (let i = 1; i < P.length; i++) {
    acc += dist(P[i - 1], P[i]);
    if (acc < L * 0.6) continue;
    const d = dist(P[0], P[i]);
    if (d < back0) { back0 = d; cut = i; }
  }
  const closed = back0 < Math.max(0.3 * diag, 0.12 * L);
  if (!closed) return null;
  if (cut < P.length - 1) return recognizeClosed(P.slice(0, cut + 1), back, step, aspect);
  return recognizeClosed(P, back, step, aspect);
}

/** 닫힌 길을 같은 간격 n 점으로 다시 찍기 (마지막 점 → 첫 점 이음 포함) */
function resampleLoop(P, n) {
  const Q = P.concat([P[0]]);
  const L = pathLen(Q);
  const out = [];
  let acc = 0, i = 1;
  for (let k = 0; k < n; k++) {
    const want = (k / n) * L;
    while (i < Q.length - 1 && acc + dist(Q[i - 1], Q[i]) < want) { acc += dist(Q[i - 1], Q[i]); i++; }
    const seg = dist(Q[i - 1], Q[i]) || 1e-12, u = Math.min(1, Math.max(0, (want - acc) / seg));
    out.push([Q[i - 1][0] + (Q[i][0] - Q[i - 1][0]) * u, Q[i - 1][1] + (Q[i][1] - Q[i - 1][1]) * u]);
  }
  return out;
}

/**
 * 닫힌 도형 가리기 (좌표는 가로 단위):
 *  1) 같은 간격으로 다시 찍고 점마다 꺾인 정도를 잼 → 꺾임이 몇 곳에 몰려 있으면 다각형, 고르게 퍼져 있으면 둥근 도형
 *  2) 둥근 도형은 기울어진 타원까지 맞춤(분산의 주축). 가로·세로 비가 0.78 넘으면 원(손으로 그린 원은 조금 찌그러짐)
 */
function recognizeClosed(P, back, step0) {
  const bb = bbox(P);
  const diag = Math.hypot(bb.w, bb.h);
  const step = Math.min(step0, diag / 40);
  const N = 72;
  const R = resampleLoop(P, N);
  // 점마다 꺾인 각 (앞뒤 k 칸 방향 차이)
  const k = 2;
  const turn = R.map((_, i) => {
    const a = R[(i - k + N) % N], c = R[i], b = R[(i + k) % N];
    const a1 = Math.atan2(c[1] - a[1], c[0] - a[0]), a2 = Math.atan2(b[1] - c[1], b[0] - c[0]);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  });
  const total = turn.reduce((s, t) => s + Math.abs(t), 0) || 1;
  // 꼭짓점 후보: 꺾임이 크고(30°↑) 근처(±3칸)에서 가장 큰 곳
  const cand = [];
  for (let i = 0; i < N; i++) {
    const t = Math.abs(turn[i]);
    if (t < 0.52) continue;
    let peak = true;
    for (let j = -3; j <= 3 && peak; j++) if (j && Math.abs(turn[(i + j + N) % N]) > t) peak = false;
    if (peak) cand.push(i);
  }
  // 꼭짓점 둘레(±3칸)에 몰린 꺾임 비율
  let sharp = 0;
  const near = new Set();
  for (const i of cand) for (let j = -3; j <= 3; j++) near.add((i + j + N) % N);
  for (const i of near) sharp += Math.abs(turn[i]);
  const sharpShare = sharp / total;
  // 변이 곧은지: 꼭짓점 사이 점들이 선분에서 얼마나 떨어졌나
  let polyErr = Infinity;
  let C = cand.map((i) => R[i]);
  // 거의 일직선인 꼭짓점(흔들려서 생긴 것)은 빼기: 양쪽 변 사이 각이 150°보다 넓으면
  for (let changed = true; changed && C.length > 3;) {
    changed = false;
    for (let i = 0; i < C.length; i++) {
      const a = C[(i - 1 + C.length) % C.length], c = C[i], b = C[(i + 1) % C.length];
      const v1 = [a[0] - c[0], a[1] - c[1]], v2 = [b[0] - c[0], b[1] - c[1]];
      const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
      if (cos < -0.866) { C.splice(i, 1); changed = true; break; }
    }
  }
  if (C.length >= 3) {
    polyErr = 0;
    for (const p of R) {
      let m = Infinity;
      for (let i = 0; i < C.length; i++) m = Math.min(m, segDist(p, C[i], C[(i + 1) % C.length]));
      polyErr += m;
    }
    polyErr = polyErr / R.length / (diag / 2);
  }
  // 타원 맞추기: 가운데 = 평균, 축 = 분산의 주축 (기울어진 타원도)
  let cx = 0, cy = 0;
  for (const [x, y] of R) { cx += x; cy += y; }
  cx /= N; cy /= N;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of R) { const dx = x - cx, dy = y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= N; syy /= N; sxy /= N;
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  // 반지름 = 그 축 방향으로 끝에서 끝까지의 반 (가운데도 그 한가운데로)
  let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
  for (const [x, y] of R) { const X = (x - cx) * ux + (y - cy) * uy, Y = -(x - cx) * uy + (y - cy) * ux; xa = Math.min(xa, X); xb = Math.max(xb, X); ya = Math.min(ya, Y); yb = Math.max(yb, Y); }
  let rx = (xb - xa) / 2, ry = (yb - ya) / 2;
  { const mx = (xa + xb) / 2, my = (ya + yb) / 2; cx += mx * ux - my * uy; cy += mx * uy + my * ux; }
  if (ry > rx) { const t = rx; rx = ry; ry = t; ang += Math.PI / 2; }
  // 원인지는 분산 비로 (손떨림에 덜 흔들림)
  const tr = sxx + syy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - (sxx * syy - sxy * sxy)));
  const ratio = Math.sqrt(Math.max(0, tr / 2 - disc) / ((tr / 2 + disc) || 1e-12));
  // 타원 오차 (반지름 대비)
  const vx = Math.cos(ang), vy = Math.sin(ang);
  let ellErr = 0;
  for (const [x, y] of R) {
    const dx = x - cx, dy = y - cy, X = dx * vx + dy * vy, Y = -dx * vy + dy * vx;
    ellErr += Math.abs(Math.hypot(X / (rx || 1e-9), Y / (ry || 1e-9)) - 1);
  }
  ellErr /= N;

  // 네모를 손으로 그리면 모서리가 둥글거나 한 모서리에서 펜이 머뭇거려 꼭짓점 후보가 5~6개 됨 → 가까운 후보(대각선의 15% 안)는 하나로
  if (C.length > 4) {
    for (let changed = true; changed && C.length > 4;) {
      changed = false;
      for (let i = 0; i < C.length; i++) {
        const j = (i + 1) % C.length, a = C[i], b = C[j];
        if (dist(a, b) >= diag * 0.15) continue;
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        C = C.filter((_, q) => q !== i && q !== j);
        C.splice(Math.min(i, C.length), 0, m);
        changed = true;
        break;
      }
    }
    if (C.length >= 3) {
      polyErr = 0;
      for (const p of R) { let m = Infinity; for (let i = 0; i < C.length; i++) m = Math.min(m, segDist(p, C[i], C[(i + 1) % C.length])); polyErr += m; }
      polyErr = polyErr / R.length / (diag / 2);
    }
  }
  const nC = C.length;
  // 네모(꼭짓점 4)는 더 널널하게 (11/09: "직사각형 좀 더 널널하게") — 둥근 모서리는 꺾임이 퍼져 몰림 비율이 낮음
  const isPoly = nC >= 3 && nC <= 6 && sharpShare > (nC === 3 ? 0.45 : nC === 4 ? 0.42 : 0.6) && polyErr < (nC === 4 ? 0.1 : 0.07) && (nC <= 4 || polyErr < ellErr * 0.6) && (nC !== 4 || polyErr < ellErr * 1.2);
  if (isPoly) {
    if (nC === 4) {
      // 각이 거의 직각이면 반듯한 직사각형 (기울어졌으면 그 기울기대로, 거의 수평이면 수평으로)
      const right = C.every((c, i) => {
        const a = C[(i + 3) % 4], b = C[(i + 1) % 4];
        const v1 = [a[0] - c[0], a[1] - c[1]], v2 = [b[0] - c[0], b[1] - c[1]];
        return Math.abs((v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1)) < 0.45; // 직각에서 ±27° 까지 (예전 ±17°)
      });
      if (right) {
        // 변 방향 평균 (90° 단위로 접어서)
        let sx = 0, sy = 0;
        for (let i = 0; i < 4; i++) { const a = C[i], b = C[(i + 1) % 4]; const t = Math.atan2(b[1] - a[1], b[0] - a[0]) * 4; sx += Math.cos(t); sy += Math.sin(t); }
        let th = Math.atan2(sy, sx) / 4;
        if (Math.abs(th) < (8 * Math.PI) / 180) th = 0;
        const c = Math.cos(th), sn = Math.sin(th);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [x, y] of R) { const u = x * c + y * sn, v = -x * sn + y * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
        const toW = ([u, v]) => [u * c - v * sn, u * sn + v * c];
        const r = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(toW);
        return { shape: 'rect', pts: back(sampleSegments(r, true, step)) };
      }
    }
    return { shape: nC === 3 ? 'triangle' : 'poly', pts: back(sampleSegments(C, true, step)) };
  }
  if (ellErr < 0.2) {
    const circle = ratio > 0.76;
    if (circle) { const r = (rx + ry) / 2; rx = r; ry = r; ang = 0; }
    else {
      // 거의 가로·세로면 딱 맞춤
      const snap = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(ang - snap) < (8 * Math.PI) / 180) ang = snap;
    }
    const c = Math.cos(ang), sn = Math.sin(ang);
    const pts = [];
    for (let i = 0; i <= 72; i++) {
      const t = (i / 72) * Math.PI * 2, X = rx * Math.cos(t), Y = ry * Math.sin(t);
      pts.push([cx + X * c - Y * sn, cy + X * sn + Y * c]);
    }
    return { shape: circle ? 'circle' : 'ellipse', pts: back(pts) };
  }
  return null;
}

// ---------------- 도형 점 편집 (굿노트처럼 파란 점) ----------------
/**
 * 도형 획의 모양 읽기 — 옮기고·돌리고·크기를 바꾼 뒤에도 점(pts)에서 다시 읽음
 * 좌표는 가로 단위(y × aspect). 반환:
 *   { type:'line', v:[a,b] } · { type:'poly', v:[꼭짓점…], rect } · { type:'ellipse', c, rx, ry, a(라디안), circle }
 */
export function shapeGeom(s, aspect = 1) {
  if (!s || !s.shape || s.shape === 'fn' || !s.pts || s.pts.length < 2) return null;
  const P = s.pts.map((p) => [p[0], p[1] * aspect]);
  if (s.shape === 'line') return { type: 'line', v: [P[0], P[P.length - 1]] };
  const Q = dist(P[0], P[P.length - 1]) < 1e-9 ? P.slice(0, -1) : P;
  if (s.shape === 'circle' || s.shape === 'ellipse') {
    let cx = 0, cy = 0;
    for (const [x, y] of Q) { cx += x; cy += y; }
    cx /= Q.length; cy /= Q.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of Q) { const dx = x - cx, dy = y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const a = s.shape === 'circle' ? 0 : 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const u = [Math.cos(a), Math.sin(a)], v = [-Math.sin(a), Math.cos(a)];
    let rx = 0, ry = 0;
    for (const [x, y] of Q) { const dx = x - cx, dy = y - cy; rx = Math.max(rx, Math.abs(dx * u[0] + dy * u[1])); ry = Math.max(ry, Math.abs(dx * v[0] + dy * v[1])); }
    if (s.shape === 'circle') rx = ry = Math.max(rx, ry);
    return { type: 'ellipse', c: [cx, cy], rx, ry, a, circle: s.shape === 'circle' };
  }
  const bb = bbox(P);
  const diag = Math.hypot(bb.w, bb.h) || 1e-6;
  let V = rdp(P, diag * 0.01);
  if (V.length > 2 && dist(V[0], V[V.length - 1]) < diag * 0.02) V.pop();
  V = V.filter((c, i) => {
    const a = V[(i - 1 + V.length) % V.length], b = V[(i + 1) % V.length];
    const v1 = [a[0] - c[0], a[1] - c[1]], v2 = [b[0] - c[0], b[1] - c[1]];
    return (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1) > -0.995;
  });
  return { type: 'poly', v: V, rect: s.shape === 'rect' && V.length === 4 };
}

/** shapeGeom 모양 → 획 점들(정규화) */
export function geomPts(g, aspect = 1) {
  const back = (pts) => pts.map(([x, y]) => [x, y / aspect]);
  if (g.type === 'ellipse') {
    const u = [Math.cos(g.a), Math.sin(g.a)], v = [-Math.sin(g.a), Math.cos(g.a)];
    const out = [];
    for (let i = 0; i <= 72; i++) {
      const t = (i / 72) * Math.PI * 2, X = g.rx * Math.cos(t), Y = g.ry * Math.sin(t);
      out.push([g.c[0] + X * u[0] + Y * v[0], g.c[1] + X * u[1] + Y * v[1]]);
    }
    return back(out);
  }
  const bb = bbox(g.v);
  const step = Math.max(1e-4, Math.hypot(bb.w, bb.h) / 40);
  return back(sampleSegments(g.v, g.type === 'poly', step));
}

/** 모양의 가운데 (돌리기 기준) */
export function geomCenter(g) {
  if (g.type === 'ellipse') return g.c.slice();
  let x = 0, y = 0;
  for (const p of g.v) { x += p[0]; y += p[1]; }
  return [x / g.v.length, y / g.v.length];
}

/** 파란 점 자리 (가로 단위 좌표): 선은 두 끝, 다각형은 꼭짓점, 원·타원은 축 끝 네 곳 */
export function geomHandles(g) {
  if (g.type === 'ellipse') {
    const u = [Math.cos(g.a), Math.sin(g.a)], v = [-Math.sin(g.a), Math.cos(g.a)];
    return [[g.c[0] + u[0] * g.rx, g.c[1] + u[1] * g.rx], [g.c[0] - u[0] * g.rx, g.c[1] - u[1] * g.rx], [g.c[0] + v[0] * g.ry, g.c[1] + v[1] * g.ry], [g.c[0] - v[0] * g.ry, g.c[1] - v[1] * g.ry]];
  }
  return g.v.map((p) => p.slice());
}

/**
 * 파란 점 k 를 P 로 끌었을 때의 새 모양 (g0 는 누른 순간의 모양, 바꾸지 않음)
 * 선: 그 끝만 (가로·세로·45° 근처면 딱) · 사각형: 반대쪽 모서리 고정하고 크기(직사각형 유지)
 * 삼각형·다각형: 그 꼭짓점만 · 원: 반지름 · 타원: 그 축 반지름
 */
export function geomDrag(g0, k, P, minLen = 0.004) {
  const g = structuredClone(g0);
  if (g.type === 'line') {
    const o = g.v[1 - k];
    let dx = P[0] - o[0], dy = P[1] - o[1];
    const L = Math.max(minLen, Math.hypot(dx, dy));
    let ang = Math.atan2(dy, dx);
    const st = Math.PI / 4, sn = Math.round(ang / st) * st;
    if (Math.abs(ang - sn) < (3 * Math.PI) / 180) ang = sn;
    g.v[k] = [o[0] + Math.cos(ang) * L, o[1] + Math.sin(ang) * L];
    return g;
  }
  if (g.type === 'ellipse') {
    const u = [Math.cos(g.a), Math.sin(g.a)], v = [-Math.sin(g.a), Math.cos(g.a)];
    const d = [P[0] - g.c[0], P[1] - g.c[1]];
    if (g.circle) { g.rx = g.ry = Math.max(minLen, Math.hypot(d[0], d[1])); return g; }
    if (k < 2) g.rx = Math.max(minLen, Math.abs(d[0] * u[0] + d[1] * u[1]));
    else g.ry = Math.max(minLen, Math.abs(d[0] * v[0] + d[1] * v[1]));
    return g;
  }
  if (g.rect) {
    const n = 4, o = g.v[(k + 2) % n], A = g.v[(k + 1) % n], B = g.v[(k + 3) % n];
    const unit = (p) => { const l = Math.hypot(p[0] - o[0], p[1] - o[1]) || 1; return [(p[0] - o[0]) / l, (p[1] - o[1]) / l]; };
    const dA = unit(A), dB = unit(B);
    const d = [P[0] - o[0], P[1] - o[1]];
    const a = Math.max(minLen, d[0] * dA[0] + d[1] * dA[1]), b = Math.max(minLen, d[0] * dB[0] + d[1] * dB[1]);
    g.v[(k + 1) % n] = [o[0] + dA[0] * a, o[1] + dA[1] * a];
    g.v[(k + 3) % n] = [o[0] + dB[0] * b, o[1] + dB[1] * b];
    g.v[k] = [o[0] + dA[0] * a + dB[0] * b, o[1] + dA[1] * a + dB[1] * b];
    return g;
  }
  g.v[k] = [P[0], P[1]];
  return g;
}

/** 모양 돌리기 (가운데 기준 th 라디안) */
export function geomRotate(g0, th, c = geomCenter(g0)) {
  const g = structuredClone(g0);
  const cs = Math.cos(th), sn = Math.sin(th);
  const rot = ([x, y]) => [c[0] + (x - c[0]) * cs - (y - c[1]) * sn, c[1] + (x - c[0]) * sn + (y - c[1]) * cs];
  if (g.type === 'ellipse') { g.c = rot(g.c); g.a += th; } else g.v = g.v.map(rot);
  return g;
}

/** 형광펜 직선: 시작과 끝을 잇는 곧은 줄 (거의 수평이면 수평으로) */
export function straighten(rawPts, aspect = 1) {
  if (rawPts.length < 2) return rawPts;
  const a = [rawPts[0][0], rawPts[0][1] * aspect];
  let b = [rawPts[rawPts.length - 1][0], rawPts[rawPts.length - 1][1] * aspect];
  if (Math.abs(b[1] - a[1]) < Math.abs(b[0] - a[0]) * 0.12) b = [b[0], a[1]];
  return sampleSegments([a, b], false, dist(a, b) / 30 || 0.01).map(([x, y]) => [x, y / aspect]);
}

// ---------------- 지우개 ----------------
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.ceil(d / step);
    for (let j = 1; j < k; j++) {
      const t = j / k;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a.length > 2 ? a[2] + ((b[2] ?? a[2]) - a[2]) * t : undefined].filter((v) => v !== undefined));
    }
    out.push(b);
  }
  return out;
}

/**
 * 지우개 한 번 (x,y 에서 반지름 r, 정규화·x단위).
 * opts: { partial: 부분 지우개(획을 잘라냄), kinds: {pen,hl,shape,fn,tape} 지울 것(false 면 그대로), hlOnly: 형광펜만(예전), aspect }
 * 반환: { strokes, changed }
 */
/** 획 종류 (지우개로 지울 것 고르기): tape · hl · fn(함수 그래프) · shape(도형) · pen */
export function strokeKind(s) {
  if (s.tool === 'img') return 'img';
  if (s.tool === 'tape') return 'tape';
  if (s.tool === 'hl') return 'hl';
  if (s.shape === 'fn') return 'fn';
  if (s.shape) return 'shape';
  return 'pen';
}

// 획마다 둘레 상자(점 배열 → {n, x0,y0,x1,y1}) — 지우개가 먼 획은 선분을 하나하나 재지 않고 건너뜀 (11/25: 3000획 쪽에서 한 번에 5ms → 0.1ms)
const BOX = new WeakMap();
function ptsBox(pts) {
  let b = BOX.get(pts);
  if (b && b.n === pts.length) return b;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  b = { n: pts.length, x0, y0, x1, y1 };
  BOX.set(pts, b);
  return b;
}
export function eraseAt(strokes, x, y, r, opts = {}) {
  const aspect = opts.aspect || 1;
  let changed = false;
  const out = [];
  const hit = (p) => Math.hypot(p[0] - x, (p[1] - y) * aspect) <= r;
  const hid = tapeHiddenSet(strokes);
  for (const s of strokes) {
    if (hid.has(s)) { out.push(s); continue; } // 뗀 테이프와 같이 숨은 글씨는 안 지움
    if (s.tool === 'img') { out.push(s); continue; } // 사진·스티커는 지우개로 안 지움 (올가미로 골라 지우기 — 굿노트처럼)
    if (opts.hlOnly && s.tool !== 'hl') { out.push(s); continue; }
    if (opts.kinds && opts.kinds[strokeKind(s)] === false) { out.push(s); continue; }
    const tol = r + (s.w || 0) * 0.5;
    if (s.pts.length) {
      const b = ptsBox(s.pts);
      const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0, dy = (y < b.y0 ? b.y0 - y : y > b.y1 ? y - b.y1 : 0) * aspect;
      if (dx * dx + dy * dy > tol * tol) { out.push(s); continue; }
    }
    const near = (p) => Math.hypot(p[0] - x, (p[1] - y) * aspect) <= tol;
    // 빠른 거르기: 획의 어떤 선분도 지우개 안에 안 들어오면 그대로
    let touches = s.pts.length === 1 ? near(s.pts[0]) : false;
    for (let i = 1; i < s.pts.length && !touches; i++) {
      const a = [s.pts[i - 1][0], s.pts[i - 1][1] * aspect], b = [s.pts[i][0], s.pts[i][1] * aspect];
      if (segDist([x, y * aspect], a, b) <= tol) touches = true;
    }
    if (!touches) { out.push(s); continue; }
    if (!opts.partial || s.tool === 'tape') { changed = true; continue; } // 획 통째로 (테이프는 부분 지우기여도 통째로)
    // 부분 지우개: 지우개 안의 점을 빼고 남은 조각으로 나눔
    // 닫힌 도형(사각형·원·삼각형…)은 고리: 끝→처음 변까지 지울 수 있게 잇고, 조각은 열린 선으로 (shape 를 떼야 지운 틈이 다시 이어지지 않음)
    const ring = CLOSED.has(s.shape) && s.pts.length > 2;
    const src = ring && dist(s.pts[0], s.pts[s.pts.length - 1]) > 1e-9 ? [...s.pts, s.pts[0]] : s.pts;
    const dense = densify(src, Math.max(r / 3, 0.0008));
    let seg = [];
    const pieces = [];
    for (const p of dense) {
      if (hit(p)) { if (seg.length) pieces.push(seg); seg = []; } else seg.push(p);
    }
    if (seg.length) pieces.push(seg);
    // 실제로 지운 점이 없음(굵기 가장자리만 닿음) → 그대로 — 예전엔 '바뀜'으로 보고 점을 잘게 나눈 사본(2점 → 481점)으로 바꾸고 저장까지 했음 (11/25 검토)
    if (pieces.length === 1 && pieces[0].length === dense.length) { out.push(s); continue; }
    changed = true;
    if (ring) {
      // 고리라서 처음과 끝이 둘 다 남았으면 마지막 조각과 첫 조각은 이어진 한 길
      if (pieces.length > 1 && !hit(dense[0]) && !hit(dense[dense.length - 1])) pieces[0] = [...pieces.pop(), ...pieces[0].slice(1)];
    }
    const lastPt = s.pts[s.pts.length - 1];
    for (const pc of pieces) {
      if (pc.length < 2 && s.pts.length > 1) continue;
      const { shape: shape0, ...rest } = s;
      const shape = ring ? undefined : shape0;
      // 화살표 펜: 촉은 원래 끝점이 남은 조각에만
      if (rest.pen === 'arrow') { const e = pc[pc.length - 1]; if (Math.abs(e[0] - lastPt[0]) > 1e-9 || Math.abs(e[1] - lastPt[1]) > 1e-9) rest.pen = 'ball'; }
      out.push({ ...rest, ...(shape ? { shape } : {}), pts: pc });
    }
  }
  return { strokes: out, changed };
}

/** (x,y) 를 누른 테이프 (위에 있는 것 먼저) — 없으면 -1. aspect: 세로/가로, 좌표는 정규화 */
export function tapeAt(strokes, x, y, aspect = 1, slack = 0.004, diagN = Math.hypot(1, aspect)) {
  // diagN: 굵기 기준 길이(보통 쪽 대각선)를 가로 = 1 단위로 — 옆 백지·둘레·메모처럼 기준이 다르면 넘겨 줌
  for (let k = strokes.length - 1; k >= 0; k--) {
    const s = strokes[k];
    if (!s || s.tool !== 'tape' || !s.pts || s.pts.length < 2) continue;
    const tol = (s.w * diagN) / 2 + slack;
    for (let i = 1; i < s.pts.length; i++) {
      const a = [s.pts[i - 1][0], s.pts[i - 1][1] * aspect], b = [s.pts[i][0], s.pts[i][1] * aspect];
      if (segDist([x, y * aspect], a, b) <= tol) return k;
    }
  }
  return -1;
}
/** 테이프 붙이기/떼기 → 바꿨으면 true */
export function toggleTapeAt(strokes, x, y, aspect = 1, diagN) {
  const k = tapeAt(strokes, x, y, aspect, 0.004, diagN);
  if (k < 0) return false;
  const s = strokes[k];
  if (s.open) delete s.open; else s.open = true;
  return true;
}

// ---------------- 올가미 ----------------
export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 올가미 안에 절반 이상 들어간 획의 번호 */
export function lassoSelect(strokes, poly) {
  const sel = [];
  const hid = tapeHiddenSet(strokes);
  strokes.forEach((s, i) => {
    if (hid.has(s)) return;
    let n = 0;
    for (const p of s.pts) if (pointInPoly(p[0], p[1], poly)) n++;
    if (n > 0 && n >= s.pts.length * 0.5) sel.push(i);
  });
  return sel;
}

const CLOSED = new Set(['rect', 'circle', 'ellipse', 'triangle', 'poly']);
/**
 * 올가미로 톡 누른 곳의 획 하나 (도형 다시 고르기): 선 가까이 있는 것 중 나중에 그린 것 →
 * 없으면 그 점을 감싼 닫힌 도형 중 가장 작은 것. 없으면 -1. tol 은 가로 비율 단위.
 */
export function hitStroke(strokes, x, y, tol = 0.015, aspect = 1) {
  const Y = y * aspect;
  let best = -1, bd = Infinity;
  for (let i = strokes.length - 1; i >= 0; i--) {
    const pts = strokes[i].pts;
    if (!pts || !pts.length) continue;
    let d = Infinity;
    for (let k = 0; k < pts.length; k++) {
      const ax = pts[k][0], ay = pts[k][1] * aspect;
      const b = pts[k + 1] || pts[k];
      const bx = b[0], by = b[1] * aspect;
      const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * vx + (Y - ay) * vy) / L)) : 0;
      d = Math.min(d, Math.hypot(x - ax - t * vx, Y - ay - t * vy));
    }
    if (d < tol && d < bd - 1e-9) { bd = d; best = i; }
  }
  if (best >= 0) return best;
  let area = Infinity;
  strokes.forEach((s, i) => {
    if (!(CLOSED.has(s.shape) || s.tool === 'img') || !s.pts || s.pts.length < 3 || !pointInPoly(x, y, s.pts)) return;
    const b = strokesBounds([s]);
    const a = b.w * b.h;
    if (a < area) { area = a; best = i; }
  });
  return best;
}

/** 획 돌리기: (cx,cy) 기준 th 라디안. 가로·세로 비율(aspect = 높이/너비)을 맞춰서 돌려 모양이 안 찌그러짐 */
export function rotateStrokes(strokes, th, cx, cy, aspect = 1) {
  const c = Math.cos(th), sn = Math.sin(th);
  return strokes.map((s) => ({
    ...s,
    pts: s.pts.map((p) => {
      const dx = p[0] - cx, dy = (p[1] - cy) * aspect;
      const q = [cx + dx * c - dy * sn, cy + (dx * sn + dy * c) / aspect];
      if (p.length > 2) q.push(p[2]);
      return q;
    }),
  }));
}

export function strokesBounds(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const p of s.pts) {
    if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1];
  }
  if (x0 === Infinity) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 획 옮기기·크기 바꾸기: (x,y) → (ox + (x-ox)*k + dx, oy + (y-oy)*k + dy) */
export function transformStrokes(strokes, { dx = 0, dy = 0, k = 1, ox = 0, oy = 0 } = {}) {
  return strokes.map((s) => ({
    ...s,
    w: s.w * k,
    pts: s.pts.map((p) => {
      const q = [ox + (p[0] - ox) * k + dx, oy + (p[1] - oy) * k + dy];
      if (p.length > 2) q.push(p[2]);
      return q;
    }),
  }));
}

/** 그리는 순서. tapeOnTop=false(기본): 형광펜 먼저, 그다음은 쓴 순서대로 (테이프 뒤에 쓴 글씨는 테이프 위).
 *  tapeOnTop=true: 테이프를 늘 맨 위 (글씨를 가림). */
export const ORDER = { tapeOnTop: false, hlOver: false }; // hlOver: 형광펜이 글씨 위에 덮임(보통 섞기, 쓴 순서대로)
/** 녹음 다시 듣기 (noterec.mjs): id 녹음의 t(ms) 뒤에 쓴 획은 흐린 회색으로 */
export const REPLAY = { id: null, t: 0, on: false };
const fadeCache = new WeakMap();
function fadedOf(s) {
  let c = fadeCache.get(s);
  if (!c || c.pts !== s.pts || c.w !== s.w || c.base !== s.color) { c = { ...s, color: s.tool === 'hl' ? '#e4e6ea' : '#c4c8cf', faded: true, base: s.color }; fadeCache.set(s, c); }
  return c;
}
export function inkOrder(strokes, opts) {
  const hl = [], rest = [], tape = [], img = [];
  const hid = tapeHiddenSet(strokes);
  const rp = REPLAY.on && REPLAY.id && opts && opts.screen; // 흐리게는 화면에서만 (PDF 내보내기·인쇄엔 원래 색)
  for (let s of strokes) {
    if (hid.has(s)) continue;
    if (rp && s.tool !== 'tape' && s.rec && s.rec.id === REPLAY.id && s.rec.t > REPLAY.t) s = fadedOf(s); // 녹음 다시 듣기: 아직 안 쓴 필기는 흐리게
    (s.tool === 'img' ? img : s.tool === 'hl' && !ORDER.hlOver ? hl : ORDER.tapeOnTop && s.tool === 'tape' ? tape : rest).push(s);
  }
  return img.length ? img.concat(hl, rest, tape) : hl.concat(rest, tape); // 사진·스티커는 맨 아래 (그 위에 필기)
}
/** 뗀 테이프 위에 썼던 글씨 (테이프와 같이 숨김) */
const NONE = new Set();
export function tapeHiddenSet(strokes) {
  let open = null;
  for (const s of strokes) if (s.tool === 'tape' && s.open && s.id) (open ||= new Set()).add(s.id);
  if (!open) return NONE;
  const out = new Set();
  for (const s of strokes) if (s.on && open.has(s.on)) out.add(s);
  return out;
}
/** 붙어 있는 테이프 위에 쓴 획이면 그 테이프에 묶음 (점 절반 이상이 테이프 안) → 테이프를 떼면 같이 숨고 붙이면 같이 보임 */
export function linkToTape(strokes, s, aspect = 1, diagN) {
  if (!s || s.tool === 'tape' || s.tool === 'hl' || !s.pts || !s.pts.length) return;
  if (!strokes.some((t) => t.tool === 'tape' && !t.open)) return;
  const closed = strokes.filter((t) => t.tool === 'tape' && !t.open);
  const cnt = new Map();
  for (const q of s.pts) {
    const k = tapeAt(closed, q[0], q[1], aspect, 0, diagN);
    if (k >= 0) cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  let best = -1, n = 0;
  for (const [k, c] of cnt) if (c > n) { n = c; best = k; }
  if (best < 0 || n < s.pts.length * 0.5) return;
  const t = closed[best];
  t.id ||= 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  s.on = t.id;
}
/** 새 획을 뒤에 그냥 덧그려도 순서가 맞는지 (테이프가 늘 위가 아니면 늘 맞음) */
export const appendSafe = (strokes) => {
  // 새 형광펜은 다른 획 아래로 들어가야 해서, 앞에 형광펜 아닌 획이 있으면 통째로 다시
  const last = strokes[strokes.length - 1];
  if (last && last.tool === 'hl' && strokes.some((s) => s.tool !== 'hl')) return false;
  return !ORDER.tapeOnTop || !strokes.some((s) => s.tool === 'tape');
};

// ---------- 테이프 영역 = 지나간 길의 합집합 (겹쳐 칠해도 바깥 테두리만) ----------
// 테이프는 굵기가 일정한 펜이라 '길에서 굵기 절반 안의 모든 점'. 외곽선 한 장(perfect-freehand)은 길이 겹치면 안쪽에 선이 생기고
// (뗀 테이프의 점선 테두리가 지나간 길마다 보이던 것) 겹친 곳에 작은 구멍도 생김 → 거리 격자 + marching squares 로 합집합의 경계를 구함.
// 돌려주는 것: 고리 목록 [[ [x,y], … ], …] — 바깥 고리와 구멍 고리의 방향이 반대라 nonzero 로 채우면 구멍은 비움
const regionCache = new WeakMap();
export function tapeRegion(s, map, diagPx) {
  const size = Math.max(3, s.w * diagPx), half = size / 2;
  const o = map(0, 0), u = map(1, 1);
  const key = `${s.pts.length}|${s.w}|${(u[0] - o[0]).toFixed(3)}|${(u[1] - o[1]).toFixed(3)}|${s.pts[s.pts.length - 1][0]}`;
  const p0 = map(s.pts[0][0], s.pts[0][1]);
  const hit = regionCache.get(s);
  if (hit && hit.key === key) return hit.rel.map((L) => L.map(([x, y]) => [x + p0[0], y + p0[1]]));
  let P = s.pts.map((p) => map(p[0], p[1]));
  if (P.length > 2) P = dejitter(P.map(([x, y]) => [x, y, 0.5]), 0.6).map(([x, y]) => [x, y]);
  if (P.length === 1) P = [P[0], [P[0][0] + 0.01, P[0][1]]];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const W = x1 - x0 + size, H = y1 - y0 + size;
  let c = Math.max(0.6, Math.min(half / 4, 2));
  c = Math.max(c, Math.sqrt((W * H) / 220000)); // 격자 칸 수 상한
  const pad = half + 2 * c, ox = x0 - pad, oy = y0 - pad;
  const nx = Math.ceil((x1 - x0 + 2 * pad) / c) + 1, ny = Math.ceil((y1 - y0 + 2 * pad) / c) + 1;
  const v = new Float32Array(nx * ny).fill(c * 4);
  for (let k = 0; k < P.length - 1; k++) {
    const a = P[k], b = P[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - half - 2 * c - ox) / c)), i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0]) + half + 2 * c - ox) / c));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - half - 2 * c - oy) / c)), j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], b[1]) + half + 2 * c - oy) / c));
    for (let j = j0; j <= j1; j++) {
      const py = oy + j * c;
      for (let i = i0; i <= i1; i++) {
        const px = ox + i * c;
        const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L2));
        const d = Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy) - half;
        const at = j * nx + i;
        if (d < v[at]) v[at] = d;
      }
    }
  }
  // marching squares: 칸마다 경계 선분(변 id 두 개) → 이어서 고리로
  const V = (i, j) => v[j * nx + i];
  const pt = new Map(); // 변 id → 점
  const adj = new Map(); // 변 id → 이웃 변 id 들
  const edgeP = (kind, i, j) => {
    const id = kind + (j * nx + i);
    if (!pt.has(id)) {
      const va = V(i, j), vb = kind === 'h' ? V(i + 1, j) : V(i, j + 1);
      const t = va / (va - vb);
      pt.set(id, kind === 'h' ? [ox + (i + t) * c, oy + j * c] : [ox + i * c, oy + (j + t) * c]);
    }
    return id;
  };
  const link = (e1, e2) => { (adj.get(e1) || adj.set(e1, []).get(e1)).push(e2); (adj.get(e2) || adj.set(e2, []).get(e2)).push(e1); };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = V(i, j) < 0, b = V(i + 1, j) < 0, cc = V(i + 1, j + 1) < 0, d = V(i, j + 1) < 0;
      const idx = (a ? 8 : 0) | (b ? 4 : 0) | (cc ? 2 : 0) | (d ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const T = () => edgeP('h', i, j), B = () => edgeP('h', i, j + 1), Lf = () => edgeP('v', i, j), R = () => edgeP('v', i + 1, j);
      const mid = (V(i, j) + V(i + 1, j) + V(i + 1, j + 1) + V(i, j + 1)) / 4 < 0;
      switch (idx) {
        case 1: case 14: link(Lf(), B()); break;
        case 2: case 13: link(B(), R()); break;
        case 3: case 12: link(Lf(), R()); break;
        case 4: case 11: link(T(), R()); break;
        case 6: case 9: link(T(), B()); break;
        case 7: case 8: link(T(), Lf()); break;
        case 5: if (mid) { link(T(), Lf()); link(R(), B()); } else { link(T(), R()); link(Lf(), B()); } break;
        case 10: if (mid) { link(T(), R()); link(Lf(), B()); } else { link(T(), Lf()); link(R(), B()); } break;
      }
    }
  }
  const seen = new Set(), loops = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let prev = null, cur = start;
    for (let guard = 0; guard < 1e6; guard++) {
      seen.add(cur); loop.push(pt.get(cur));
      const nb = adj.get(cur) || [];
      const nxt = nb.find((e) => e !== prev && !seen.has(e)) ?? null;
      if (nxt == null) break;
      prev = cur; cur = nxt;
    }
    if (loop.length >= 3) loops.push(simplifyLoop(loop, c * 0.2));
  }
  // 방향: 바깥 고리는 한쪽, 구멍(다른 고리 안)은 반대쪽 → nonzero 로 채우면 구멍이 빔
  const area = (L) => { let a = 0; for (let k = 0; k < L.length; k++) { const p = L[k], q = L[(k + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  const inside = (p, L) => { let w = false; for (let k = 0, m = L.length - 1; k < L.length; m = k++) { const a = L[k], b = L[m]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) w = !w; } return w; };
  for (const L of loops) {
    const depth = loops.reduce((n, M) => n + (M !== L && inside(L[0], M) ? 1 : 0), 0);
    if ((area(L) > 0) !== (depth % 2 === 0)) L.reverse();
  }
  regionCache.set(s, { key, rel: loops.map((L) => L.map(([x, y]) => [x - p0[0], y - p0[1]])) });
  return loops;
}
function simplifyLoop(L, eps) {
  if (L.length < 8) return L;
  const out = [L[0]];
  let last = L[0];
  for (let k = 1; k < L.length; k++) { const p = L[k]; if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= eps * 4 || k === L.length - 1) { out.push(p); last = p; } }
  return out;
}
