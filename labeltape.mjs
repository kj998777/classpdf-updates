// 그림 이름표 자동 가리기: 쪽 위에서 그림을 상자로 끌어 감싸면, 그 안의 글자(이름표)마다 테이프를 붙임
// 글자 찾기: PDF 안 글자(pdf.js) → 없으면(스캔·그림 속 글자) 글자 인식(맥 Vision · 아이패드 Vision)
// 붙인 테이프는 보통 테이프와 같음 (터치 → 떼기, 테이프 복습 카드, 실행 취소)
import { S, INK, toast, pushUndo, annChanged, pageText, renderPage } from './core.mjs';
import { touchOnly, key } from './lib/keys.mjs';

let on = false, box = null;

/** 켜기/끄기 */
export function labelTape(v = !on) {
  on = !!v;
  document.body.classList.toggle('labeling', on);
  for (const b of document.querySelectorAll('[data-act="labeltape"]')) b.setAttribute('aria-pressed', String(on));
  if (on) toast(touchOnly() ? '가릴 그림을 상자로 끌어 감싸세요 — 그 안의 글자마다 테이프를 붙여요' : '가릴 그림을 상자로 끌어 감싸세요 — 그 안의 글자마다 테이프를 붙여요 (Esc: 그만)', false, 4000);
  window.dispatchEvent(new Event('lego-layout')); // 아이패드: 펜·손가락이 웹으로 오게
}

import { mergeLabels, joinLines, inkShift, labelToTape, fitTapes, cleanOcr, extendPairsByInk, splitMixed, tiltLabels, tiltAngles, rotBackLines, mergeOcrPasses } from './lib/labelfind.mjs';
import { ocrCanvas, pickEngine } from './ocrlocal.mjs';
import { SEL_HOOKS } from './ink/selection.mjs';
import { learnFix } from './lib/tapefix.mjs';
export { mergeLabels, joinLines, inkShift, labelToTape, fitTapes };

let lastShift = null;

/** 캔버스 → 회색 밝기 배열 */
function grayOf(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const g = new Uint8Array(c.width * c.height);
  for (let k = 0, j = 0; j < g.length; k += 4, j++) g[j] = (d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11) | 0;
  return g;
}
const insideBox = (r) => (t) => { const cx = t.x + t.w / 2, cy = t.y + t.h / 2; return cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1; };

/**
 * 글자층(숨은 OCR 글자일 수 있음)이 그림과 어긋나 있으면 맞춘 글자 조각을 돌려줌 — 상자보다 조금 넓게 그려서 비교.
 * 돌려주는 값: { items(상자 안, 맞춘 자리), ink(그린 회색 그림 — 놓친 짝 줄 찾기에 다시 씀) }
 */
async function alignTextLayer(page, i, r, all, items) {
  const v1 = page.getViewport({ scale: 1 });
  const pad = 0.03, R = { x0: Math.max(0, r.x0 - pad), y0: Math.max(0, r.y0 - pad), x1: Math.min(1, r.x1 + pad), y1: Math.min(1, r.y1 + pad) };
  const cw = (R.x1 - R.x0) * v1.width, ch = (R.y1 - R.y0) * v1.height;
  const sc = Math.min(3, Math.sqrt(3e6 / Math.max(1, cw * ch)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cw * sc)); c.height = Math.max(1, Math.round(ch * sc));
  // 화면에 보이는 그대로(맥·아이패드 기본 엔진) 그려서 비교 — 안 되면 pdf.js
  let drawn = false;
  try {
    const { pageBitmap } = await import('./viewer.mjs');
    const bmp = await pageBitmap(i, sc, { crop: { x: R.x0 * v1.width, y: R.y0 * v1.height, w: cw, h: ch }, pri: 0 });
    if (bmp) { c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close(); drawn = true; }
  } catch {}
  if (!drawn) await renderPage(page, c, sc, { offsetX: -R.x0 * v1.width * sc, offsetY: -R.y0 * v1.height * sc }).promise;
  const ink = { g: grayOf(c), w: c.width, h: c.height, R };
  const sh = inkShift(all.filter(insideBox(R)), ink.g, ink.w, ink.h, R);
  lastShift = sh;
  if (window.__labelDbg) console.log('[label] 자리 맞춤 살핌 ' + JSON.stringify(sh));
  if (sh.dy) {
    items = all.map((t) => ({ ...t, y: t.y + sh.dy, ...(t.q ? { q: t.q.map(([x, y]) => [x, y + sh.dy]) } : {}) })).filter(insideBox(r));
    (window.__say || console.log)(`[label] 글자층이 그림과 ${sh.lines}줄 어긋나 있어 맞춤 (글자 비율 ${sh.s0} → ${sh.best}, 낱말 ${sh.n}개)`);
  }
  return { items, ink };
}

/** 상자 r 안에 그림(이미지)이 쪽 넓이의 2% 넘게 놓여 있나 (pdf.js 그리기 명령에서 이미지 자리만 봄 — 그리지는 않음) */
async function regionHasImage(page, r) {
  const { OPS } = await import('./vendor/pdfjs/pdf.mjs');
  const vp = page.getViewport({ scale: 1 }), ol = await page.getOperatorList();
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm = vp.transform.slice(); const st = [];
  for (let k = 0; k < ol.fnArray.length; k++) {
    const fn = ol.fnArray[k], a = ol.argsArray[k];
    if (fn === OPS.save) st.push(ctm.slice());
    else if (fn === OPS.restore) ctm = st.pop() || ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, a);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [(ctm[0] * x + ctm[2] * y + ctm[4]) / vp.width, (ctm[1] * x + ctm[3] * y + ctm[5]) / vp.height]);
      const x0 = Math.max(r.x0, Math.min(...pts.map((q) => q[0]))), x1 = Math.min(r.x1, Math.max(...pts.map((q) => q[0])));
      const y0 = Math.max(r.y0, Math.min(...pts.map((q) => q[1]))), y1 = Math.min(r.y1, Math.max(...pts.map((q) => q[1])));
      if (x1 > x0 && y1 > y0 && (x1 - x0) * (y1 - y0) >= 0.02) return true;
    }
  }
  return false;
}

/** 스캔·그림 속 글자: 상자 부분만 크게 그려서 글자 인식. 돌려주는 값: { items, how, ink } (그리기·인식 실패면 items 빈 배열) */
async function ocrLabels(page, i, r) {
  const vp = page.getViewport({ scale: 1 });
  const cw = (r.x1 - r.x0) * vp.width, ch = (r.y1 - r.y0) * vp.height;
  // 상자 부분만 그림 (쪽 전체를 6배로 그리면 아이패드 캔버스 한도를 넘어 빈 그림이 됨)
  // 12/02 (처음 보는 강의 슬라이드 세 벌(960×540pt)로 잼): 슬라이드를 통째로 고르면 가로 1800px(1.9배)로 그려 읽었는데, 글씨가 아주 작은 슬라이드는 더 크게 그려야 더 읽음.
  //  쪽 전체 가로 px 별 '믿을 만한 조각' 수 — 슬라이드 A 네 쪽: 980px 201 · 1630px 336 · 2400px 332 · 3170px 331 · 4800px 335 (1630px 부터 같음)
  //                                         슬라이드 B 두 쪽(글씨 아주 작음): 960px 21 · 1630px 146 · 3170px 184 · 4800px 146 (너무 키우면 도로 줄어듦)
  //    슬라이드 B 여섯 쪽 더: 1800px 513 · 2400px 568 · 3000px 541 — 2400px 이 가장 많이 읽음. 걸리는 시간은 세 크기 모두 쪽마다 0.55초(맥)로 같음
  //  → 가로로 긴 쪽(슬라이드)은 '쪽 전체가 2400px' 이 되는 배율 이상으로. 세로로 긴 책 쪽은 예전 그대로(1800px = 3배 — 더 키워도 읽는 줄 수가 같았음, 12/01)
  const old = 1800 / Math.max(40, cw);
  const want = vp.width > vp.height * 1.1 ? Math.max(old, 2400 / vp.width) : old;
  const sc = Math.min(6, want, Math.sqrt(12e6 / Math.max(1, cw * ch)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cw * sc)); c.height = Math.max(1, Math.round(ch * sc));
  try { await renderPage(page, c, sc, { offsetX: -r.x0 * vp.width * sc, offsetY: -r.y0 * vp.height * sc }).promise; }
  catch (e) { toast('그림을 그리지 못했어요: ' + String(e && e.message || e), true, 3500); return { items: [], how: 'ocr', ink: null }; }
  // 기기 인식(Vision) 또는 잉크오버 자체 인식 (설정 '글자 인식')
  if (pickEngine() === 'local') toast('그림 속 글자를 읽는 중이에요… (잉크오버 자체 인식, 처음엔 몇 초 더)', false, 6000);
  const res = await ocrCanvas(c, { tag: `label#${i}` });
  const how = res.engine === 'local' ? 'ocr-local' : 'ocr';
  let ink = null;
  try { ink = { g: grayOf(c), w: c.width, h: c.height, R: r }; } catch {}
  if (res.error) { toast('글자 인식을 못 했어요: ' + res.error, true, 4000); return { items: [], how, ink: null }; }
  // 그림 선·무늬를 글자로 읽은 조각 빼기 (글자·숫자 없음, 자신 없는 한두 글자, 선처럼 길쭉함)
  // 12/02: 기기 인식의 자신감은 0.3·0.5·1.0 세 단계뿐인데 '0.3 초과'로 걸러 맨 아래 단계를 통째로 버리고 있었음 →
  //  '긴모음근', 'gracilis m.', '장딴지신경 sural n.', '오금동맥 popliteal a.' 처럼 멀쩡히 읽은 이름표가 테이프 없이 남던 가장 큰 원인 (세 책 1,601개 견줌: 한 테이프 96.1 → 97.2%, 국소해부학 못 덮음 12 → 0).
  //  잡티(한두 글자·선)는 아래 cleanOcr 가 자신감으로 따로 거름
  // (12/03) 기울어진 이름표가 있으면 그 기울기만큼 그림을 돌려 다시 읽음 (기울기 묶음 3개까지) — 돌려야 읽히는 줄이 많음
  //  (대뇌 그림: 첫 판에 못 읽은 'Postcentral gyrus'·'Superior parietal lobule'·'Middle temporal gyrus' 가 돌린 판에서 읽힘 — 사용자 화면에서 '중심뒤이랑' 이름표가 안 가려졌던 것)
  let lines = res.lines;
  if (res.engine !== 'local') {
    let added = 0; const ths = tiltAngles(lines, c.width, c.height, 3);
    for (const th of ths) {
      try {
        const D = Math.ceil(Math.hypot(c.width, c.height)), s = Math.min(1, 3000 / D), Ds = Math.max(1, Math.round(D * s));
        const rc = document.createElement('canvas'); rc.width = Ds; rc.height = Ds;
        const g = rc.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, Ds, Ds);
        g.scale(s, s); g.translate(D / 2, D / 2); g.rotate(-th * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
        const r2 = await ocrCanvas(rc, { tag: `label#${i}@${th}` });
        rc.width = rc.height = 1;
        if (r2.error || !r2.lines) continue;
        const m = mergeOcrPasses(lines, rotBackLines(r2.lines, th, c.width, c.height, D, s), c.width, c.height);
        lines = m.lines; added += m.added;
      } catch (e) { console.log('[label] 돌려 읽기 실패', e && e.message); }
    }
    if (ths.length) (window.__say || console.log)(`[label] 기울기 ${ths.join('°, ')}° 로 돌려 다시 읽어 ${added}줄 더 찾음`);
  }
  const RW = r.x1 - r.x0, RH = r.y1 - r.y0;
  const raw = lines.filter((t) => (t.conf == null || t.conf >= 0.25)).map((t) => {
    const o = { str: t.str, conf: t.conf, x: r.x0 + t.x * RW, y: r.y0 + t.y * RH, w: t.w * RW, h: t.h * RH };
    // (12/03) 기울어진 이름표: 기기 인식이 준 네 꼭짓점으로 기울기 — 10° 넘으면 기울어진 테이프 (사용자: 대각선 이름표에 큰 가로 테이프가 지저분하고 잘 안 가려짐)
    if (Array.isArray(t.q) && t.q.length === 8 && t.q.every(Number.isFinite)) {
      const q = []; for (let k = 0; k < 8; k += 2) q.push([r.x0 + t.q[k] * RW, r.y0 + t.q[k + 1] * RH]);
      const rot = Math.atan2((q[1][1] - q[0][1]) * vp.height, (q[1][0] - q[0][0]) * vp.width) * 180 / Math.PI;
      if (Math.abs(rot) > 100) o.flip = true; // 거꾸로 읽힌 줄 = 뒷면이 비친 글자
      else if (Math.abs(rot) >= 10) { o.q = q; o.rot = rot; }
    }
    return o;
  }).filter((o) => !o.flip);
  return { items: cleanOcr(raw, vp.height / vp.width), how, ink };
}

/** 글자층 조각 중 글자·숫자·흔한 기호가 아닌 것의 비율 */
export function junkRatio(items) {
  const t = items.map((o) => String(o.str || '')).join('').replace(/\s+/g, '');
  if (!t) return 1;
  const bad = t.replace(/[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9.,:;()[\]{}\-–—·/'’"“”%+=~<>*&?!]/g, '');
  return bad.length / t.length;
}
const textLayerBad = (items, r) => junkRatio(items) > 0.15 || (items.length <= 2 && (r.x1 - r.x0) * (r.y1 - r.y0) > 0.05);
/** 기울어진 글자층 조각: x·y·w·h 를 네 꼭짓점을 감싸는 상자로 (이름표 가리기에서만) */
const tiltBox = (t) => { if (!t.q) return t; const xs = t.q.map((p) => p[0]), ys = t.q.map((p) => p[1]); return { ...t, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
/** 상자 r = {x0,y0,x1,y1}(0..1) 안 이름표 찾기: PDF 글자층 → 없으면 글자 인식 → 줄·짝 합치기 */
async function findLabels(i, r) {
  const page = await S.pdf.getPage(i + 1);
  let items = [], all = [], how = 'pdf', ink = null;
  try { all = (await pageText(page)).map(tiltBox); items = all.filter(insideBox(r)); } catch {}
  // 글자층이 깨진 PDF(글꼴 대응이 없는 'OCR 판' 등: "o ¦r2$m&2 6ebus"): 이상한 글자가 많거나, 큰 상자에 글자가 한두 조각뿐이면 글자 인식으로 (11/16)
  // 글자층 한글이 엉뚱한 글자인 문서(굿노트에서 가져오며 다시 그린 OCR 판 등): 글자는 멀쩡해 보여도 자리·내용이 그림과 달라
  //  한글 줄은 못 가리고 영어 줄만 가리던 것 (11/16) → 문서 단위로 한 번 확인하고 글자 인식으로
  let koBad = false;
  if (items.length) { try { koBad = await (await import('./search.mjs')).koLayerUnreliable(); } catch {} }
  if (items.length && koBad) {
    const o = await ocrLabels(page, i, r);
    if (o.items.length) { console.log(`[label] 이 문서는 글자층 한글이 깨져 있어 글자 인식으로 (${items.length} → ${o.items.length}줄)`); items = o.items; how = o.how; ink = o.ink; all = []; }
  } else if (items.length && textLayerBad(items, r)) {
    const o = await ocrLabels(page, i, r);
    if (o.items.length >= Math.min(2, items.length) || junkRatio(items) > 0.15) { console.log(`[label] 글자층이 깨져 보여 글자 인식으로 (${items.length} → ${o.items.length}줄)`); items = o.items; how = o.how; ink = o.ink; all = []; }
  }
  if (items.length && how === 'pdf') {
    try { ({ items, ink } = await alignTextLayer(page, i, r, all, items)); } catch (e) { console.log('[label] 자리 맞추기 실패', e && e.message); }
  }
  // (12/06) 글자층이 있는 쪽이라도 상자 안에 그림(이미지)이 있으면 그 그림 속 이름표는 글자층에 없음 → 상자를 글자 인식으로도 읽어,
  //  글자층 글자와 겹치지 않는 줄만 더함. (정리 노트·슬라이드에 넣은 도판: 제목 글자만 가려지고 그림 속 이름표 10~20개가 통째로 남던 것)
  let ocrInk = null;
  if (items.length && how === 'pdf') {
    try {
      if (await regionHasImage(page, r)) {
        const o = await ocrLabels(page, i, r);
        const ovl = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? (w * h) / Math.max(1e-9, Math.min(a.w * a.h, b.w * b.h)) : 0; };
        const extra = o.items.filter((t) => !all.some((u) => ovl(t, u) > 0.3) && !items.some((u) => ovl(t, u) > 0.3));
        if (extra.length) { for (const t of extra) t.fromOcr = true; items = items.concat(extra); ocrInk = o.ink; console.log(`[label] 상자 안 그림에서 글자층에 없는 줄 ${extra.length}개를 글자 인식으로 더 찾음`); }
      }
    } catch (e) { console.log('[label] 그림 속 글자 더 찾기 실패', e && e.message); }
  }
  if (!items.length) {
    const o = await ocrLabels(page, i, r);
    if (!o.items.length && !o.ink) return { items: [], how: o.how };
    ({ items, how, ink } = o);
  }
  if (window.__labelTestDrop) items = items.filter((t) => !window.__labelTestDrop.test(t.str)); // 시험용: 글자 인식이 놓친 줄 흉내
  const v1 = page.getViewport({ scale: 1 });
  let pairOn = true; try { pairOn = localStorage.getItem('labelPair') !== '0'; } catch {}
  // 기울어진 줄은 따로 (가로 줄 합치기·짝 찾기는 가로 줄만)
  const tilted = items.filter((t) => t.q), flat = items.filter((t) => !t.q);
  items = flat;
  if (how !== 'pdf') items = splitMixed(items, ink); // 글자 인식이 옆 이름표 둘을 한 줄로 읽은 것 나누기
  else if (ocrInk) { items = flat.filter((t) => !t.fromOcr).concat(splitMixed(flat.filter((t) => t.fromOcr), ocrInk)); if (!ink) ink = ocrInk; }
  if (window.__labelDbg) console.log('[label] DUMP ' + JSON.stringify({ aspect: v1.height / v1.width, how, items: items.map((t) => ({ str: t.str, x: +t.x.toFixed(5), y: +t.y.toFixed(5), w: +t.w.toFixed(5), h: +t.h.toFixed(5), ...(t.lh ? { lh: +t.lh.toFixed(5) } : {}), ...(t.conf != null ? { conf: t.conf } : {}), ...(t.fromOcr ? { fromOcr: true } : {}) })) }));
  const merged = mergeLabels(items, v1.height / v1.width, { pair: pairOn, ink, learn: learnOf(S.path) }); // 설정 › 글자 인식 › 영어·한글 이름 함께 가리기
  // 영어·한글 짝 그림에서 한쪽 줄을 못 읽은 이름표: 그림에 보이는 바로 아래(위) 글자 줄까지 넓힘
  if (pairOn && ink) {
    try {
      const k = extendPairsByInk(merged, items, ink.g, ink.w, ink.h, ink.R, window.__labelDbg ? (m) => console.log('[label] ' + m) : null);
      if (k) {
        console.log(`[label] 못 읽은 짝 줄 ${k}곳을 그림에서 찾아 함께 가림: ` + merged.filter((m) => m.inkPair).map((m) => m.str).join(' | '));
        if (window.__say) window.__say(`[label] 못 읽은 짝 줄 ${k}곳을 그림에서 찾아 함께 가림`);
      }
    } catch (e) { console.log('[label] 짝 줄 찾기 실패', e && e.message); }
  }
  if (tilted.length) { const tl = tiltLabels(tilted, v1.width, v1.height, pairOn); merged.push(...tl); console.log(`[label] 기울어진 이름표 ${tl.length}개 (${tilted.length}줄)`); }
  // 기록 (11/16): 아이패드는 Xcode 기록으로 — 어떤 조각을 이름표로 봤는지 (그림 무늬를 글자로 읽은 것 찾기)
  try {
    const say = window.__say || console.log;
    say(`[label] ${how} 조각 ${items.length}: ` + items.map((t) => `${JSON.stringify(t.str)}${t.conf != null ? '~' + (+t.conf).toFixed(2) : ''}`).join(' ').slice(0, 900));
    say(`[label] 이름표 ${merged.length}: ` + merged.map((m) => `${JSON.stringify(m.str)}@${m.x.toFixed(3)},${m.y.toFixed(3)}`).join(' ').slice(0, 900));
  } catch {}
  return { items: merged, how };
}

// ---------- 고친 것 기억하기 (12/01) ----------
// 테이프를 합치거나 나눠 고치면 그 틈(줄 높이 단위)을 문서마다 기억 → 그 문서의 다음 이름표 가리기에 반영. 기기 안(localStorage)에만, 문서 200개까지
const LEARN_KEY = 'labelLearn';
function learnAll() { try { return JSON.parse(localStorage.getItem(LEARN_KEY) || '{}') || {}; } catch { return {}; } }
export function learnOf(path) { const a = learnAll(), v = path && a[path]; return v ? { join: v.join, split: v.split } : null; }
SEL_HOOKS.tapeFix = (kind, gap) => {
  if (!S.path || gap == null) { toast(kind === 'join' ? '테이프를 합쳤어요' : '테이프를 나눴어요', false, 1800); return; }
  const a = learnAll(), v = learnFix(a[S.path], kind, gap);
  a[S.path] = { ...v, at: Date.now() };
  const keys = Object.keys(a);
  if (keys.length > 200) for (const k of keys.sort((p, q) => (a[p].at || 0) - (a[q].at || 0)).slice(0, keys.length - 200)) delete a[k];
  try { localStorage.setItem(LEARN_KEY, JSON.stringify(a)); } catch {}
  if (window.__say) window.__say(`[label] 고친 틈 기억: ${kind} ${gap.toFixed(2)}줄 → ${JSON.stringify(v)}`);
  toast(kind === 'join' ? '테이프를 합쳤어요 — 이 문서에서는 다음부터 이만큼 떨어진 줄도 한 이름표로 볼게요' : '테이프를 나눴어요 — 이 문서에서는 다음부터 이만큼 떨어진 줄은 따로 볼게요', false, 3200);
};

/** 쪽 i 의 상자 r 안 이름표를 테이프로 */
export async function hideLabels(i, r) {
  if (!S.pdf || !S.ann[i]) return 0;
  const pdf0 = S.pdf, ver0 = S.docVersion;
  const { items, how } = await findLabels(i, r);
  // 글자 인식(몇 초) 동안 다른 문서로 바꿨으면 그만 — 테이프가 새 문서의 같은 쪽에 붙던 것 (11/25 검토)
  if (S.pdf !== pdf0 || S.docVersion !== ver0 || !S.ann[i]) return 0;
  if (!items.length) { toast(how.startsWith('ocr') ? '상자 안에서 글자를 못 찾았어요' : '상자 안에 글자가 없어요', true, 3000); return 0; }
  // 플랜 맛보기(무료: 문서마다 10장): 남은 만큼만 가리고 다 쓰면 안내
  const P = window.__plan, left = P ? P.trialLeft('labeltape') : Infinity;
  if (left <= 0) { P.dialog('labeltape'); return 0; }
  const cut = items.length > left;
  if (cut) items.splice(left);
  const { w: W, h: H } = S.sizes[i];
  pushUndo(i);
  const pat = INK.tapePat && !String(INK.tapePat).startsWith('img:') ? INK.tapePat : 'stripe';
  const tapes = fitTapes(items.map((t) => labelToTape(t, W, H, { color: S.tapeColor, pat })), W, H);
  for (const s of tapes) {
    if (+INK.tapeAlpha > 0 && +INK.tapeAlpha < 1) s.ta = +INK.tapeAlpha;
    S.ann[i].strokes.push(s);
  }
  annChanged([i]);
  if (P && left !== Infinity) P.useTrial('labeltape', items.length);
  if (cut) { toast(`이름표 ${items.length}개만 가렸어요 — 무료 맛보기는 문서마다 10장까지예요`, true, 4500); setTimeout(() => P.dialog('labeltape'), 600); return items.length; }
  toast(touchOnly() ? `이름표 ${items.length}개를 테이프로 가렸어요 — 터치하면 떼고, 테이프 복습에도 나와요` : `이름표 ${items.length}개를 테이프로 가렸어요 — 터치하면 떼고, 테이프 복습에도 나와요 (${key('⌘Z')} 되돌리기)`, false, 4500);
  return items.length;
}

// ---------- 상자 끌기 (보기 화면 쪽 위에서) ----------
function pageAt(x, y) {
  for (const el of document.querySelectorAll('#viewer .page')) {
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { el, r, i: +el.dataset.i };
  }
  return null;
}
document.addEventListener('pointerdown', (e) => {
  if (!on || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (e.pointerType === 'touch' && !INK.fingerDraw) return; // 손가락은 넘기기 (펜슬·마우스로 상자)
  const pg = pageAt(e.clientX, e.clientY);
  if (!pg || !e.target.closest('#viewer')) return;
  e.preventDefault(); e.stopPropagation();
  const sx = e.clientX, sy = e.clientY;
  box = document.createElement('div'); box.className = 'label-box';
  document.body.appendChild(box);
  const put = (x, y) => { const l = Math.min(sx, x), t = Math.min(sy, y); Object.assign(box.style, { left: l + 'px', top: t + 'px', width: Math.abs(x - sx) + 'px', height: Math.abs(y - sy) + 'px' }); };
  put(sx, sy);
  const mv = (ev) => { if (ev.pointerId === e.pointerId) put(ev.clientX, ev.clientY); };
  const up = async (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    const b = box; box = null;
    if (ev.type === 'pointercancel') { b.remove(); return; } // 취소(손바닥·제스처)면 상자만 치움 — 글자 읽기·테이프 붙이기는 안 함
    const R = pg.el.getBoundingClientRect();
    const nx = (x) => Math.min(1, Math.max(0, (x - R.left) / R.width)), ny = (y) => Math.min(1, Math.max(0, (y - R.top) / R.height));
    const r = { x0: nx(Math.min(sx, ev.clientX)), x1: nx(Math.max(sx, ev.clientX)), y0: ny(Math.min(sy, ev.clientY)), y1: ny(Math.max(sy, ev.clientY)) };
    if ((r.x1 - r.x0) * R.width < 12 || (r.y1 - r.y0) * R.height < 12) { b.remove(); return; }
    b.classList.add('busy');
    try { await hideLabels(pg.i, r); } catch (e) { toast('이름표를 가리지 못했어요: ' + String(e && e.message || e), true, 3500); } finally { b.remove(); }
    labelTape(false);
  };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}, true);
document.addEventListener('keydown', (e) => { if (on && e.key === 'Escape') { e.preventDefault(); labelTape(false); } }, true);

window.__labelTape = { toggle: labelTape, hide: hideLabels, merge: mergeLabels, extend: extendPairsByInk, toTape: labelToTape, fit: fitTapes, shift: inkShift, lastShift: () => lastShift, on: () => on };
