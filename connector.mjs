// Claude 커넥터가 이 창에 시키는 일 (메인 프로세스가 window.__connector.call 로 부름)
import { S, pageText } from './core.mjs';
import { PAPERS, DEFAULT_PRINT } from './lib/papers.mjs';
import { P, sendToPrinter } from './printing.mjs';
import { pageBitmap, viewerDiag } from './viewer.mjs';
import { parsePageRange } from './lib/geometry.mjs';

let app = null; // window.__app (app.mjs 가 채움)
export function setupConnector(a) { app = a; }

const need = () => { if (!S.pdf) throw new Error('열린 PDF가 없어요'); };

function problems() {
  const out = [];
  S.ann.forEach((a, page) => a.regions.forEach((r) => out.push({ page: page + 1, n: r.n || null, label: r.label || null, sec: r.sec || null, y: r.y, id: r.id, x: r.x, w: r.w, h: r.h })));
  out.sort((a, b) => a.page - b.page || (a.x > 0.45) - (b.x > 0.45) || a.y - b.y);
  return out.map(({ page, n, label, sec, id }) => ({ page, n, label, sec, id }));
}

function state() {
  const pr = S.pdf ? problems() : [];
  return {
    path: S.path || null,
    name: S.name || null,
    pages: S.pdf ? S.sizes.length : 0,
    currentPage: S.pdf ? S.current + 1 : null,
    problems: pr.length,
    sections: [...new Set(pr.map((p) => p.sec).filter(Boolean))],
    classMode: !document.getElementById('classmode').hidden,
    unsavedPageEdits: !!S.dirty,
  };
}

/** "미적 23" 같은 지정 → 그 문제가 있는 쪽 (1부터) */
function problemPages(list) {
  const all = problems();
  const pages = new Set();
  const missing = [];
  for (const q of list || []) {
    const n = typeof q === 'number' ? q : +q.n;
    const sec = typeof q === 'object' && q.sec ? String(q.sec) : null;
    const hit = all.filter((p) => p.n === n && (!sec || (p.sec || '').startsWith(sec) || (p.sec || '').includes(sec)));
    if (!hit.length) missing.push(sec ? `${sec} ${n}` : String(n));
    for (const h of hit) pages.add(h.page);
  }
  return { pages: [...pages].sort((a, b) => a - b), missing };
}

/** 커넥터 인쇄 설정: 선생님이 인쇄 창에서 마지막에 고른 부수·양면·2쪽 모아 등을 물려받지 않음 (용지만 기본으로 마지막 용지) */
const sidesOf = (v) => (v === 'duplex' || v === 'two-sided' ? 'two-sided-long-edge' : v === 'duplex-short' ? 'two-sided-short-edge' : v === 'one-sided' || v === 'single' ? 'one-sided' : v);
function printOpts(p) {
  const o = { ...DEFAULT_PRINT, paper: PAPERS[P.paper] ? P.paper : DEFAULT_PRINT.paper, copies: 1, sides: 'one-sided', newSheetPerFile: true, printer: '' };
  if (p.paper) { if (!PAPERS[p.paper]) throw new Error('용지는 ' + Object.keys(PAPERS).join(', ') + ' 중 하나'); o.paper = p.paper; }
  if (p.nUp) o.nUp = p.nUp === 2 ? 2 : 1;
  if (p.includeInk != null) o.includeInk = !!p.includeInk;
  if (p.whiteoutCovers != null) o.whiteoutCovers = !!p.whiteoutCovers;
  o.cleanScan = p.cleanScan != null ? !!p.cleanScan : P.cleanScan !== false; // 스캔 쪽 배경 하얗게: 인쇄 창에서 고른 대로
  if (p.orientation) o.orientation = p.orientation;
  if (p.marginMm != null) o.marginMm = +p.marginMm;
  if (p.copies) o.copies = Math.max(1, Math.min(999, p.copies | 0));
  if (p.sides) o.sides = sidesOf(p.sides);
  if (p.printer) o.printer = p.printer;
  return o;
}

/** 프린터로 보내기 — 저장된 인쇄 설정(P)은 건드리지 않음 */
function send(bytes, sheetMm, paper, title, o, extra = {}) {
  return sendToPrinter({ bytes, sheetMm, paper, title, copies: o.copies, sides: o.sides, printer: o.printer || undefined, ...extra });
}

const methods = {
  state,
  diag() { return { hidden: document.hidden, ...viewerDiag(), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, lastOpen: window.__app && window.__app.lastOpenT ? window.__app.lastOpenT() : null }; },
  problems() { need(); return { file: S.name, problems: problems() }; },

  async makeWorksheet(p = {}) {
    need();
    const r = await app.makeWorksheet(p.problems, { paper: p.paper, cols: p.cols, includeInk: p.includeInk, open: p.open !== false });
    if (p.print) {
      const bytes = await window.native.readFile(r.path);
      const res = { bytes, sheetMm: { w: PAPERS[r.paper].w, h: PAPERS[r.paper].h } };
      const o = printOpts({ ...p, paper: r.paper });
      const s = await send(new Uint8Array(bytes), res.sheetMm, r.paper, r.path.split('/').pop().replace(/\.pdf$/i, ''), o, { ticket: p.ticket });
      Object.assign(r, { ok: !!(s && s.ok), printed: !!(s && s.ok), copies: o.copies, sides: o.sides, jobId: s && s.jobId, printError: s && s.error, error: s && !s.ok ? '학습지는 만들었지만 인쇄 실패: ' + (s.error || '') : undefined });
    }
    return r;
  },

  async detect(p = {}) {
    need();
    const pages = p.pages ? parsePageRange(String(p.pages), S.sizes.length) : S.sizes.map((_, i) => i);
    await app.detectProblems(pages);
    return { file: S.name, problems: problems() };
  },

  async print(p = {}) {
    need();
    const opts = printOpts(p);
    let range = null;
    let note = '';
    if (p.problems && p.problems.length) {
      if (!S.ann.some((a) => a.regions.length)) await app.detectProblems(S.sizes.map((_, i) => i));
      const r = problemPages(p.problems);
      if (!r.pages.length) throw new Error('그 번호의 문제를 못 찾았어요: ' + r.missing.join(', '));
      range = r.pages.join(',');
      note = `문제가 있는 쪽 ${range}쪽을 인쇄` + (r.missing.length ? ` (못 찾은 번호: ${r.missing.join(', ')})` : '');
    } else if (p.pages) range = String(p.pages);
    const o = { ...opts, range: range ? 'custom' : 'all', custom: range || '' };
    const t0 = performance.now();
    const res = await app.composeFor(o);
    const composeMs = Math.round(performance.now() - t0);
    const r = await send(res.bytes, res.sheetMm, o.paper, (S.name || '잉크오버').replace(/\.pdf$/i, ''), o, { ticket: p.ticket, composeMs });
    return { ok: !!(r && r.ok), error: r && r.error, paper: PAPERS[o.paper].label, copies: o.copies, sides: o.sides, sheets: res.sheets, pages: range || 'all', note, jobId: r && r.jobId, media: r && r.media, tray: r && r.tray, composeMs };
  },

  async printFiles(p = {}) {
    const items = (p.paths || []).map((x) => ({ path: x, name: x.split(/[\\/]/).pop() }));
    if (!items.length) throw new Error('인쇄할 파일이 없어요');
    const o = printOpts(p);
    // 파일 하나면 그 파일만 맞춰서 바로(문서 인쇄와 같은 길), 여럿이면 순서대로 하나로 묶어 한 작업으로 (2부 이상일 때 한 벌씩 나오게)
    const t0 = performance.now();
    const res = await window.__collect.buildCombined(items, o);
    const composeMs = Math.round(performance.now() - t0);
    const title = items.length === 1 ? items[0].name.replace(/\.pdf$/i, '') : `잉크오버 묶음 ${items.length}개`;
    const r = await send(res.bytes, res.sheetMm, o.paper, title, o, { ticket: p.ticket, composeMs });
    if (r && r.ok) await window.native.collectMark(items.map((i) => i.path), { printed: true });
    return { ok: !!(r && r.ok), error: r && r.error, files: items.length, missing: p.missing && p.missing.length ? p.missing : undefined, sheets: res.sheets, paper: PAPERS[o.paper].label, copies: o.copies, sides: o.sides, nUp: o.nUp, jobId: r && r.jobId, media: r && r.media, tray: r && r.tray, composeMs };
  },

  async classMode(p = {}) {
    need();
    const on = !document.getElementById('classmode').hidden;
    if (p.action === 'stop') { if (on) document.dispatchEvent(new CustomEvent('classmode-exit')); return state(); }
    if (!on) await app.startClass();
    if (p.goto) { await new Promise((r) => setTimeout(r, 300)); await app.jump(String(p.goto)); }
    return state();
  },

  async goto(p = {}) {
    need();
    const ok = await app.jump(String(p.to || p.goto || ''));
    return { ...state(), moved: ok !== false };
  },

  async text(p = {}) {
    need();
    const pages = p.pages ? parsePageRange(String(p.pages), S.sizes.length) : S.sizes.map((_, i) => i).slice(0, 30);
    const out = [];
    for (const i of pages.slice(0, 60)) {
      const items = await pageText(await S.pdf.getPage(i + 1));
      // 위→아래, 왼→오른 줄로
      const lines = [];
      // 2단 시험지: 왼쪽 단을 다 읽고 오른쪽 단
      const right = items.filter((it) => it.x >= 0.48).length, left = items.filter((it) => it.x < 0.45).length;
      const twoCol = right >= 5 && left >= 5;
      const col = (it) => (twoCol && it.x >= 0.47 ? 1 : 0);
      for (const it of items.slice().sort((a, b) => col(a) - col(b) || a.y - b.y || a.x - b.x)) {
        const last = lines[lines.length - 1];
        if (last && last.c === col(it) && Math.abs(last.y - it.y) < 0.006) last.t += ' ' + it.str;
        else lines.push({ y: it.y, c: col(it), t: it.str });
      }
      out.push({ page: i + 1, text: lines.map((l) => l.t.trim()).filter(Boolean).join('\n') });
    }
    return { file: S.name, pages: out, note: out.every((x) => !x.text) ? '글자가 없는 스캔본이에요 (쪽 그림으로 보세요)' : undefined };
  },

  async render(p = {}) {
    need();
    let page = (p.page || S.current + 1) - 1;
    let crop = null;
    if (p.problem != null) {
      const q = typeof p.problem === 'object' ? p.problem : { n: +p.problem, sec: p.sec };
      const all = [];
      S.ann.forEach((a, i) => a.regions.forEach((r) => all.push({ i, r })));
      const hit = all.find(({ r }) => r.n === +q.n && (!q.sec || (r.sec || '').includes(q.sec)));
      if (!hit) throw new Error('그 번호의 문제 영역이 없어요 (먼저 문제 찾기)');
      page = hit.i;
      const { w: Wd, h: Hd } = S.sizes[page];
      crop = { x: hit.r.x * Wd, y: hit.r.y * Hd, w: hit.r.w * Wd, h: hit.r.h * Hd };
    }
    if (page < 0 || page >= S.sizes.length) throw new Error('쪽 번호가 범위를 벗어나요 (1~' + S.sizes.length + ')');
    const W = Math.min(1600, Math.max(300, p.width || 1100));
    const scale = W / (crop ? crop.w : S.sizes[page].w);
    const bmp = await pageBitmap(page, scale, { crop, pri: 0 });
    if (!bmp) throw new Error('그리는 사이 문서가 바뀌었어요 — 다시 시도해 주세요');
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    const url = c.toDataURL('image/jpeg', 0.85);
    return { image: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg', page: page + 1 };
  },
};

window.__connector = {
  async call(method, params) {
    const fn = methods[method];
    if (!fn) throw new Error('모르는 명령: ' + method);
    return fn(params || {});
  },
};
