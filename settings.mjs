import { PEN_TYPES } from './lib/ink.mjs';
// 설정 창: 켜고 끄는 설정을 한곳에 (처음 설정 / 펜·판서 / 수업·공부 모드 / 자동 정리·저장·백업)
// 각 설정은 원래 있던 곳(펜 설정 창·수업 모드 막대·모음함)과 같은 값을 바꿈 — 어디서 바꿔도 같음
import { GESTURES, ACTIONS, setGesture } from './gestures.mjs';
import { $, S, INK, emit, saveInk, toast, PALETTE, HL_PALETTE, PEN_SIZES, HL_SIZES } from './core.mjs';
import { PROFILE_FIELDS, P as PP, setProfileField } from './profiles.mjs';
import { PRESENTER_ANSWER_DEFAULT, PRESENTER_MEMO_DEFAULT } from './lib/defaults.mjs';
import { ORDER } from './lib/ink.mjs';
import { aboutLine } from './lib/about.mjs';
import { el } from './lib/dom.mjs';

const native = window.native || {};
const dlg = $('#settingsDlg');
const body = $('#st-body');

// localStorage JSON 값 읽기·쓰기 (없거나 깨지면 d)
const lsb = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lss = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };


function section(title, note) {
  const s = el('section', 'st-sec');
  s.dataset.title = title; // 탭 나누기용 원래(한국어) 이름 — 화면 글은 영어로 바뀔 수 있음
  s.appendChild(el('h3', '', title));
  if (note) s.appendChild(el('p', 'st-note', note));
  body.appendChild(s);
  return s;
}
/** 켜고 끄기 한 줄. get() 지금 값, set(v) 바꾸기(Promise 가능) */
function sw(sec, key, label, hint, get, set) {
  const row = el('label', 'st-row row lg');
  row.dataset.key = key;
  const txt = el('span', 'st-txt');
  txt.appendChild(el('b', '', label));
  if (hint) txt.appendChild(el('small', '', hint));
  const inp = el('input');
  inp.type = 'checkbox';
  inp.className = 'st-sw sw-tg';
  inp.checked = !!get();
  inp.addEventListener('change', async () => {
    inp.disabled = true;
    try { await set(inp.checked); } catch (err) { toast('설정을 못 바꿨어요: ' + err.message, true); }
    inp.checked = !!get();
    inp.disabled = false;
  });
  row.append(txt, inp);
  sec.appendChild(row);
  return inp;
}

// ---------- PDF 열 때 기본 도구 ----------
let defBox = null;
const SIZE_NAMES = ['가늘게', '보통', '굵게'];
const RANGE = { pen: [0.0004, 0.009], hl: [0.004, 0.045] }; // 펜 설정 창의 굵기 슬라이더와 같은 눈금
const toSlider = (k, w) => { const [a, b] = RANGE[k]; return Math.round((100 * Math.log(w / a)) / Math.log(b / a)); };
const fromSlider = (k, v) => { const [a, b] = RANGE[k]; return a * Math.pow(b / a, v / 100); };

function segRow(items, cur, onPick, key) {
  const s = el('div', 'seg sm');
  if (key) s.dataset.key = key;
  for (const [v, label] of items) {
    const b = el('button', v === cur ? 'on' : '', label);
    b.type = 'button';
    b.dataset.v = String(v);
    b.onclick = () => onPick(v);
    s.appendChild(b);
  }
  return s;
}
function line(label, ...ctl) {
  const r = el('div', 'st-line');
  if (label != null) r.appendChild(el('span', 'st-lbl', label));
  const c = el('div', 'st-ctl');
  c.append(...ctl);
  r.appendChild(c);
  return r;
}
/** 기본값 하나 바꾸기 → 저장하고(켜짐) 다시 그림 */
function setDef(patch) {
  Object.assign(INK.def, patch, { on: true });
  saveInk();
  const tg = body.querySelector('[data-key=defOn] input');
  if (tg) tg.checked = true;
  renderDef();
}
function colorGrid(kind) {
  const d = INK.def;
  const cur = kind === 'hl' ? d.hlColor : d.penColor;
  const list = [...new Set([...(kind === 'hl' ? INK.hlFav : INK.penFav), ...(kind === 'hl' ? HL_PALETTE : PALETTE)])];
  const g = el('div', 'st-pal');
  g.dataset.key = kind + 'Color';
  const pick = (c) => setDef(kind === 'hl' ? { hlColor: c } : { penColor: c });
  for (const c of list) {
    const b = el('button', 'sw' + (c.toLowerCase() === String(cur).toLowerCase() ? ' active' : ''));
    b.type = 'button';
    b.style.background = c;
    b.title = c;
    b.dataset.c = c;
    b.onclick = () => pick(c);
    g.appendChild(b);
  }
  if (!list.some((c) => c.toLowerCase() === String(cur).toLowerCase())) {
    const b = el('button', 'sw active');
    b.type = 'button';
    b.style.background = cur;
    g.appendChild(b);
  }
  const custom = el('label', 'sw custom');
  custom.title = '다른 색';
  const inp = el('input');
  inp.type = 'color';
  inp.value = cur;
  inp.onchange = () => pick(inp.value);
  custom.appendChild(inp);
  g.appendChild(custom);
  return g;
}
/** 굵기 단계 + 그 단계의 실제 굵기 슬라이더 + 미리보기 */
function sizeCtl(kind) {
  const d = INK.def;
  const idx = kind === 'hl' ? d.hlSize : d.penSize;
  const ws = kind === 'hl' ? INK.hlW : INK.penW;
  const base = kind === 'hl' ? HL_SIZES : PEN_SIZES;
  const color = kind === 'hl' ? d.hlColor : d.penColor;
  const wrap = el('div', 'st-size');
  wrap.appendChild(segRow(SIZE_NAMES.map((n, i) => [i, n]), idx, (v) => setDef(kind === 'hl' ? { hlSize: v } : { penSize: v }), kind + 'Size'));
  const row = el('div', 'st-wrow');
  const sl = el('input');
  sl.type = 'range'; sl.min = 0; sl.max = 100;
  sl.dataset.key = kind + 'W';
  sl.value = toSlider(kind, ws[idx] || base[idx]);
  const cv = el('canvas', 'st-prev');
  cv.width = 150; cv.height = 30;
  const draw = () => {
    const c = cv.getContext('2d');
    c.clearRect(0, 0, 150, 30);
    c.strokeStyle = color;
    c.lineCap = 'round';
    c.lineWidth = Math.max(1, (ws[idx] || base[idx]) * 1100);
    c.globalAlpha = kind === 'hl' ? 0.45 : 1;
    c.beginPath();
    if (kind === 'hl') { c.moveTo(12, 15); c.lineTo(138, 15); } else { c.moveTo(12, 20); c.bezierCurveTo(50, 2, 90, 30, 138, 11); }
    c.stroke();
  };
  sl.oninput = () => { ws[idx] = +fromSlider(kind, +sl.value).toPrecision(3); saveInk(); draw(); };
  row.append(el('small', '', `'${SIZE_NAMES[idx]}' 굵기`), sl);
  wrap.append(row, cv);
  draw();
  return wrap;
}
function renderDef() {
  if (!defBox) return;
  const d = INK.def;
  defBox.replaceChildren();
  defBox.classList.toggle('off', !d.on);
  defBox.appendChild(line('시작 도구', segRow([['pen', '펜'], ['hl', '형광펜']], d.tool, (v) => setDef({ tool: v }), 'def-tool')));
  defBox.appendChild(el('h4', '', '펜'));
  defBox.appendChild(line('색', colorGrid('pen')));
  defBox.appendChild(line('종류', segRow(PEN_TYPES, d.penType, (v) => setDef({ penType: v }), 'penType')));
  defBox.appendChild(line('굵기', sizeCtl('pen')));
  defBox.appendChild(el('h4', '', '형광펜'));
  defBox.appendChild(line('색', colorGrid('hl')));
  defBox.appendChild(line('굵기', sizeCtl('hl')));
  // 지우개 크기·방식은 PDF 를 열어도 마지막에 쓰던 그대로 (기본값으로 덮지 않음 — core applyInkDefaults)
  const now = el('button', 'btn sm outline st-btn', '지금 쓰는 펜·형광펜을 기본값으로');
  now.type = 'button';
  now.dataset.key = 'defFromNow';
  now.onclick = () => {
    setDef({ penColor: S.penColor, hlColor: S.hlColor, penSize: S.penSize, hlSize: S.hlSize, penType: INK.penType, tool: S.tool === 'hl' ? 'hl' : 'pen' });
    toast('지금 도구를 기본값으로 정했어요', false, 1600);
  };
  defBox.appendChild(el('p', 'st-note', "굵기 막대는 펜 막대의 '가늘게·보통·굵게' 칸 굵기도 같이 바꿔요."));
  defBox.appendChild(now);
}

let MF = null; // 수업 판서 자동 저장·필기 백업 상태 (main 이 들고 있음)

// 차례로만 (11/25 검토: 설정 단추를 빨리 두 번 누르면 두 번의 build 가 섞여 칸이 두 벌씩 생기던 것)
let buildChain = Promise.resolve();
function build() { buildChain = buildChain.then(build0, build0); return buildChain; }
async function build0() {
  body.replaceChildren();
  try { MF = native.mfStatus ? await native.mfStatus() : null; } catch { MF = null; }

  // 도구 막대: 꾸미기 · 써 본 만큼 제안 · 도움말 풍선
  // 간소화·단추 이름·설정 창 간단히(쉬운 보기)는 도구 막대 꾸미기 › '모양' 줄에서
  if (window.__starter || window.__lego) {
    const W = window.__starter;
    // 11/18: '프리셋 다시 고르기'(처음 설정 창)는 없앰 — 도구 막대 꾸미기에서 끌어 놓기로
    const ss = section('도구 막대', '단추를 끌어 놓아 바꾸고, ⋯ 안의 도구를 막대로 꺼내요. 간소화·단추 이름은 꾸미기의 "모양"에서 바꿔요.');
    if (window.__lego) {
      const b = el('button', 'btn sm outline st-btn', '도구 막대 꾸미기…'); b.type = 'button'; b.dataset.key = 'lego';
      b.onclick = () => { dlg.close(); window.__lego.edit(true); };
      ss.appendChild(line('도구 막대', b));
      // 도구 칸 줄 수 (11/19): 1줄 = 넘치면 옆으로 밀어 봄 · 2·3줄 = 그 줄 수 그대로. 도구를 바꿔도 칸 높이가 그대로라 쪽 크기가 흔들리지 않음
      const L = window.__lego;
      const rowsBox = el('div');
      const rowsSeg = () => segRow([[1, '1줄'], [2, '2줄'], [3, '3줄']], Math.max(1, Math.min(3, +L.get().rows || 1)), (v) => { L.set({ rows: v }); rowsBox.replaceChildren(rowsSeg()); }, 'pillRows');
      rowsBox.appendChild(rowsSeg());
      const rr = line('도구 칸 줄 수', rowsBox); rr.dataset.key = 'pillRows'; ss.appendChild(rr);
      ss.appendChild(el('p', 'st-note', '1줄은 단추가 넘치면 옆으로 밀어서 봐요. 도구를 바꿔도 칸 높이가 그대로예요.'));
    }
    // 도움말을 다시 켜면 처음부터 다시 보여 줌 (예전 '도움말 처음부터 다시' 단추를 합침)
    if (window.__grow) sw(ss, 'grow', '써 본 만큼 제안', '⋯ 안 도구를 자주 쓰면 막대에 꺼낼지, 익숙해지면 다음 단계로 넘어갈지 한 번씩 물어봐요', () => window.__grow.on(), (v) => window.__grow.set(v));
    if (W) sw(ss, 'tips', '도움말 풍선', '처음 쓰는 기능마다 한 번씩 짧게 알려 줘요 — 다시 켜면 처음부터', () => W.tipsOn(), (v) => { if (v && !W.tipsOn()) { try { localStorage.removeItem('tipsSeen'); } catch {} } W.setTips(v); });
  }
  // 화면 테마
  const th = section('화면', '밝게·어둡게는 기기 설정을 따라가게(자동) 두거나 하나로 정해요.');
  // 언어 (11/16): 자동 = 기기 언어가 한국어면 한국어, 아니면 English. 바꾸면 다시 불러옴
  if (window.__i18n) {
    const I = window.__i18n;
    const lgBox = el('div');
    let lgSeg = () => segRow([['auto', '자동'], ['ko', '한국어'], ['en', 'English']], I.langSetting(), (v) => {
      if (v === I.langSetting()) return;
      I.setLang(v);
      lgBox.replaceChildren(lgSeg());
      setTimeout(() => location.reload(), 150);
    }, 'lang');
    const lgSeg0 = lgSeg;
    lgSeg = () => { const n = lgSeg0(); for (const b of n.querySelectorAll('button')) if (b.textContent === '한국어') b.dataset.noi18n = ''; return n; }; // '한국어'는 영어판에서도 그대로
    lgBox.appendChild(lgSeg());
    const r = line('언어 · Language', lgBox); r.dataset.key = 'lang'; th.appendChild(r);
  }
  const thSeg = () => segRow([['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']], window.__theme ? window.__theme.get() : 'auto', (v) => { if (window.__theme) window.__theme.set(v); thBox.replaceChildren(thSeg()); }, 'theme');
  const thBox = el('div');
  thBox.appendChild(thSeg());
  th.appendChild(line('화면 테마', thBox));
  // 꾸미기 테마 (12/07): 바탕·칸·강조색 한 벌을 통째로 — 밝게·어둡게마다 어울리는 색이 따로 있음
  if (window.__theme && window.__theme.setSkin) {
    // [id, 이름, 밝게(바탕·칸·강조), 어둡게(바탕·칸·강조)] — 미리보기 색 (실제 값은 styles.css html[data-skin])
    const SKINS = [['', '기본', ['#E6E9EE', '#FFFFFF', '#0B8A6A'], ['#0F1113', '#17191C', '#5FD3B0']], ['cream', '크림', ['#EADCC3', '#FAF3E3', '#C0503A'], ['#241D14', '#2E261B', '#F0A58F']], ['blossom', '벚꽃', ['#F3D5DD', '#FFF3F6', '#D0406F'], ['#2A1820', '#35202A', '#FF9DBF']], ['sage', '세이지', ['#D3DFCD', '#F3F8EE', '#4A7856'], ['#162018', '#1F2B21', '#A3D1A8']], ['lavender', '라벤더', ['#DAD3F0', '#F6F3FF', '#7355C8'], ['#1C1830', '#27213F', '#B9A4FF']], ['sky', '하늘', ['#CFE2F2', '#F2F8FD', '#2877B8'], ['#101E2B', '#182938', '#7CC4F5']], ['mocha', '모카', ['#DBC9B8', '#F6EEE5', '#8B5A3C'], ['#241A12', '#30241A', '#D9A77F']], ['inku', '잉쿠', ['#F7F5FF', '#DCD6FF', '#6657D6'], ['#17183A', '#DCD6FF', '#A99DFF']]];
    // 문구 컬렉션 (12/07): 종이와 필기구 5종 — 밤에 장식을 걷어내고 색·여백만 남김 (2차 시안)
    const CRAFT = [['wongoji', '원고지', ['#FAF7F0', '#FFFFFF', '#B8402E'], ['#1D1916', '#26211D', '#E5735C']], ['blueprint', '청사진', ['#E8EFF7', '#FBFDFF', '#1B5FB5'], ['#1C3F7A', '#18376C', '#FFFFFF']], ['chalk', '칠판', ['#EDF0F1', '#FFFFFF', '#1E6FD9'], ['#243B33', '#1E322B', '#F6E27A']], ['kraft', '크라프트', ['#CDB088', '#DCC4A0', '#2A2118'], ['#1E1A17', '#29241F', '#D9B26A']], ['hanji', '한지와 먹', ['#F3F1EC', '#FFFFFF', '#1A1A1A'], ['#151413', '#1D1C1A', '#D24A3D']]];
    // 계절 컬렉션 (12/07): 보관함 맨 위에 그 계절의 삽화 배너와 한마디가 붙는 테마 + 먹물 문어 잉쿠
    // (12/10) 컬렉션마다 따로 판매: 사계절 4 · 하루의 장면 3 (예전 '계절 컬렉션' 8종을 나눔, 잉쿠는 무료로 '꾸미기 테마' 줄에)
    const SEASON = [['spring', '봄 · 벚꽃 오후', ['#FFF7F5', '#F7C6D2', '#D9517B'], ['#2A1B20', '#F7C6D2', '#FF8FB0']], ['summer', '여름 · 한낮의 바다', ['#F4FBFD', '#BFE8F4', '#FF6B4A'], ['#0C2630', '#BFE8F4', '#FF8A6E']], ['autumn', '가을 · 은행나무 길', ['#FFF9EE', '#F6D58C', '#D9631F'], ['#241A10', '#F6D58C', '#F2A03D']], ['winter', '겨울 · 첫눈 내린 밤', ['#EEF2FA', '#131A2E', '#3B5BB5'], ['#1B2440', '#131A2E', '#FFD98A']]];
    const MOMENTS = [['rain', '장마 · 비 오는 거리', ['#EEF3F4', '#7C99A3', '#2F6877'], ['#18282D', '#7C99A3', '#F2C230']], ['dawn', '새벽 · 시험 기간 책상', ['#F4F1FB', '#2B2752', '#6A56C8'], ['#231F47', '#2B2752', '#FBC98E']], ['fire', '여름밤 · 불꽃놀이', ['#F5F3FF', '#161338', '#D9517B'], ['#1B1844', '#161338', '#FF8FA3']]];
    // (12/10) 시그니처 컬렉션: 차분하고 고급스럽게 — 아르데코·대리석·천문대 / 이야기 컬렉션: 도서관·카페·우주. 둘 다 테마 팩
    const SIG = [['deco', '아르데코 · 금빛 밤', ['#F7F3EA', '#0F1F1C', '#A8843E'], ['#0F1F1C', '#16302B', '#D4B06A']], ['marble', '대리석 · 황동 서재', ['#F4F1EC', '#EEE9E1', '#9A7442'], ['#1E1C1A', '#EEE9E1', '#D2B27A']], ['midnight', '자정의 천문대', ['#F2F4FA', '#0B1230', '#3B4C8F'], ['#0B1230', '#121A3F', '#C9D3E8']]];
    const STORY = [['library', '밤의 도서관', ['#F8F1E6', '#2B1D18', '#A8452F'], ['#2B1D18', '#352520', '#E0A85A']], ['cafe', '카페 창가 오후', ['#FBF4EA', '#F3E2CC', '#B96F3E'], ['#241A14', '#F3E2CC', '#E7A46B']], ['space', '우주 여행', ['#F4F2FC', '#0E0B2E', '#6A4FD0'], ['#0E0B2E', '#16123C', '#FFB37A']]];
    // (12/11) 풍경 컬렉션: 제주·심해·한옥·캠핑 / 취향 컬렉션: 합주실·픽셀·네온·북유럽
    const PLACE = [['jeju', '제주 바다 · 귤밭', ['#F7F8F2', '#EAF6F4', '#E07F1A'], ['#0F2A30', '#163A40', '#F2A04A']], ['deepsea', '심해 수족관', ['#F2F8FB', '#0B3A5C', '#1E8FA8'], ['#05203A', '#0B2E4C', '#7FD6E8']], ['hanok', '한옥 · 비 오는 마당', ['#F5F2EA', '#E9E2D2', '#8A5A35'], ['#1C2024', '#262B30', '#D9B07A']], ['camp', '숲속 캠핑 · 모닥불', ['#F3F5EF', '#1C3A3A', '#D9572C'], ['#0F1E22', '#18302F', '#FF9A4A']]];
    const TASTE = [['vinyl', '합주실 · LP', ['#F8F2F4', '#2B1E36', '#C8352B'], ['#1A1220', '#251A2E', '#F0645A']], ['pixel', '레트로 픽셀 게임', ['#F2F9FD', '#7EC8F0', '#6657D6'], ['#14143A', '#1E1E4A', '#8C7BFF']], ['neon', '네온 도시 야경', ['#F5F2FB', '#201445', '#D6307F'], ['#0B0A1E', '#16123A', '#FF4FA3']], ['nordic', '북유럽 · 린넨', ['#F7F4EE', '#EDE6DA', '#A86E52'], ['#1E1D1B', '#292724', '#D9A48A']]];
    const PAID = SEASON.concat(MOMENTS, SIG, STORY, PLACE, TASTE);
    const skBox = el('div', 'st-skins'); skBox.dataset.key = 'skin';
    const skBox4 = el('div', 'st-skins st-season'); skBox4.dataset.key = 'skin-signature';
    const skBox6 = el('div', 'st-skins st-season'); skBox6.dataset.key = 'skin-moments';
    const skBox5 = el('div', 'st-skins st-season'); skBox5.dataset.key = 'skin-story';
    const skBox3 = el('div', 'st-skins st-season'); skBox3.dataset.key = 'skin-season';
    const skBox7 = el('div', 'st-skins st-season'); skBox7.dataset.key = 'skin-place';
    const skBox8 = el('div', 'st-skins st-season'); skBox8.dataset.key = 'skin-taste';
    const skBox2 = el('div', 'st-skins st-craft'); skBox2.dataset.key = 'skin-craft';
    const drawSk = () => {
      skBox.replaceChildren(); skBox2.replaceChildren(); skBox3.replaceChildren(); skBox4.replaceChildren(); skBox5.replaceChildren(); skBox6.replaceChildren(); skBox7.replaceChildren(); skBox8.replaceChildren();
      const cur = window.__theme.skin(), dark = window.__theme.resolved() !== 'light';
      for (const [id, name, L, D] of SKINS.concat(CRAFT, SEASON, MOMENTS, SIG, STORY, PLACE, TASTE)) {
        const craft = CRAFT.some((c) => c[0] === id), season = PAID.some((c) => c[0] === id);
        const home = PLACE.some((c) => c[0] === id) ? skBox7 : TASTE.some((c) => c[0] === id) ? skBox8 : SIG.some((c) => c[0] === id) ? skBox4 : STORY.some((c) => c[0] === id) ? skBox5 : MOMENTS.some((c) => c[0] === id) ? skBox6 : season ? skBox3 : craft ? skBox2 : skBox;
        const c = dark ? D : L;
        const b = el('button', 'st-skin' + (cur === id ? ' on' : '')); b.type = 'button'; b.dataset.v = id || 'default'; b.setAttribute('aria-label', name);
        const sw = el('i'); sw.style.background = c[0]; sw.style.setProperty('--sk-panel', c[1]); sw.style.setProperty('--sk-accent', c[2]);
        b.append(sw, el('span', '', name));
        if (craft) sw.dataset.pat = id;
        b.onclick = () => { if (season && window.__plan && !window.__plan.gateSkin(id)) return; const was = window.__theme.skin(); window.__theme.setSkin(id); drawSk(); if (typeof drawAcc === 'function') drawAcc(); if (id !== was) askFolders(id, name, home); }; // 계절·시그니처·이야기 컬렉션은 테마 팩(따로 판매)
        home.appendChild(b);
      }
    };
    // (12/08) 테마를 바꿀 때 폴더 색·디자인도 같이 바꿀지 묻기 — 창 대신 고른 칸 바로 아래 한 줄 (아이패드 보관함만, 폴더 디자인이 있는 테마만)
    let foldAsk = null, foldSw = null;
    const askFolders = (id, name, box) => {
      if (foldAsk) { foldAsk.remove(); foldAsk = null; }
      const FLk = window.__folderLook;
      if (!window.__iosLib || !FLk || !FLk.THEMES || !FLk.THEMES.some((x) => x[0] === id)) return;
      const nm = String(name).split(' · ')[0];
      foldAsk = el('div', 'st-foldask');
      const yes = el('button', 'btn primary', '바꾸기'), no = el('button', 'btn', '그대로');
      yes.type = no.type = 'button';
      const done = (on) => { lss('folderTheme', on); dispatchEvent(new Event('foldertheme')); if (foldSw) foldSw.checked = on; foldAsk.replaceChildren(el('span', '', on ? `폴더도 '${nm}' 디자인으로 바꿨어요 (직접 꾸민 폴더는 그대로)` : '폴더는 그대로 둘게요')); setTimeout(() => { if (foldAsk) { foldAsk.remove(); foldAsk = null; } }, 2600); };
      yes.onclick = () => done(true); no.onclick = () => done(false);
      foldAsk.append(el('span', '', `폴더 색·디자인도 '${nm}'(으)로 바꿀까요?`), el('span', 'st-foldask-b'));
      foldAsk.lastChild.append(no, yes);
      (box.closest('.st-line') || box).after(foldAsk);
    };
    drawSk();
    addEventListener('themechange', () => { if (skBox.isConnected) drawSk(); });
    th.appendChild(line('꾸미기 테마', skBox));
    th.appendChild(line('문구 컬렉션', skBox2));
    th.appendChild(line('사계절 컬렉션', skBox3));
    th.appendChild(line('하루의 장면 컬렉션', skBox6));
    th.appendChild(line('시그니처 컬렉션', skBox4));
    th.appendChild(line('이야기 컬렉션', skBox5));
    th.appendChild(line('풍경 컬렉션', skBox7));
    th.appendChild(line('취향 컬렉션', skBox8));
    // 폴더 디자인 (12/08): 기본은 그대로 — 켜면 직접 꾸미지 않은 폴더 모두 지금 테마의 색·무늬·스티커로 (아이패드 보관함)
    if (window.__iosLib) foldSw = sw(th, 'folderTheme', '모든 폴더를 테마 디자인으로', '직접 꾸민 폴더는 그대로예요. 폴더 하나만 바꾸려면 ⋯ › 꾸미기 › 테마', () => lsb('folderTheme', false), (v) => { lss('folderTheme', !!v); dispatchEvent(new Event('foldertheme')); });
  }
  // 강조색 (테마 색): 고르면 밝게·어둡게에 맞춰 밝기를 알아서 고침
  const ACCENTS = [[null, '민트 (기본)', '#5FD3B0'], ['#4C8DFF', '파랑'], ['#9B7BFF', '보라'], ['#FF6FAE', '분홍'], ['#FF8A3D', '주황'], ['#F5C542', '노랑'], ['#EF5350', '빨강'], ['#3FB8E0', '하늘'], ['#9AA1AB', '회색']];
  const accBox = el('div', 'st-acc'); accBox.dataset.key = 'accent';
  const drawAcc = () => {
    accBox.replaceChildren();
    const cur = window.__theme && window.__theme.accent();
    for (const [v, name, show] of ACCENTS) {
      const b = el('button', 'st-accsw' + ((cur || null) === v ? ' on' : '')); b.type = 'button'; b.title = name; b.setAttribute('aria-label', name);
      b.dataset.v = v || 'default';
      b.style.background = v || show;
      b.onclick = () => { window.__theme && window.__theme.setAccent(v); drawAcc(); };
      accBox.appendChild(b);
    }
    const custom = el('label', 'st-accsw custom' + (cur && !ACCENTS.some(([v]) => v === cur) ? ' on' : '')); custom.title = '직접 고르기';
    const inp = el('input'); inp.type = 'color'; inp.value = cur || '#5FD3B0'; inp.setAttribute('aria-label', '강조색 직접 고르기');
    inp.oninput = () => { window.__theme && window.__theme.setAccent(inp.value); };
    inp.onchange = () => drawAcc();
    custom.appendChild(inp);
    accBox.appendChild(custom);
  };
  drawAcc();
  th.appendChild(line('테마 색', accBox));
  // 글자 크기
  {
    const fsBox = el('div');
    const fsSeg = () => segRow([['s', '작게'], ['m', '보통'], ['l', '크게'], ['xl', '아주 크게']], window.__theme && window.__theme.fs ? window.__theme.fs() : 'm', (v) => { if (window.__theme) window.__theme.setFs(v); fsBox.replaceChildren(fsSeg()); }, 'uiFs');
    fsBox.appendChild(fsSeg());
    const r = line('글자 크기', fsBox); r.dataset.key = 'uiFs'; th.appendChild(r);
  }

  // PDF 열 때 기본 도구
  const ds = section('PDF 열 때 기본 도구', '새로 연 PDF가 여기서 정한 펜·형광펜·지우개로 시작해요. 끄면 마지막에 쓰던 그대로 시작해요.');
  sw(ds, 'defOn', 'PDF를 열면 이 값으로 시작', '값을 하나라도 바꾸면 저절로 켜져요', () => INK.def.on, (v) => { INK.def.on = v; saveInk(); renderDef(); });
  defBox = el('div', 'st-def');
  ds.appendChild(defBox);
  renderDef();

  // 펜·판서
  const pen = section('펜·필기', '모든 펜에 똑같이 쓰이는 설정이에요. 색·굵기·지우개 방식은 도구 막대의 펜 단추(연필 그림)를 한 번 더 누르면 나오는 창에서 바꿔요.');
  const ink = (k, label, hint) => sw(pen, k, label, hint, () => INK[k], (v) => { INK[k] = v; saveInk(); });
  ink('scribbleErase', '낙서로 지우기', '쓴 글씨 위를 지그재그로 박박 그으면 그 글씨가 지워져요 (빈 곳에 그은 지그재그는 그대로 남아요)');
  ink('eraserBack', '지우고 나면 펜으로 돌아가기', '지우개로 한 번 지우고 손을 떼면 쓰던 펜으로 바로 돌아와요');
  ink('shapeHold', '그리고 멈추면 도형으로', '선·원·네모·세모를 그리고 펜을 떼지 않고 잠깐 멈추면 반듯하게');
  ink('tapeStraight', '테이프: 그리고 멈추면 곧은 줄', '끄면(기본) 멈춰도 그린 그대로 남아요');
  sw(pen, 'tapeOnTop', '테이프가 늘 글씨 위', '끄면 테이프를 붙인 뒤에 쓴 글씨는 테이프 위로 써져요', () => !!INK.tapeOnTop, (v) => { INK.tapeOnTop = v; ORDER.tapeOnTop = v; saveInk(); emit('ann', null); });
  {
    const sel = el('select', 'field st-sel'); sel.dataset.key = 'favN';
    for (const n of [3, 4, 5, 6, 8]) { const o = el('option', '', n + '칸'); o.value = String(n); sel.appendChild(o); }
    sel.value = String(INK.favN || 3);
    sel.onchange = () => { INK.favN = +sel.value; saveInk(); emit('inkfav'); };
    const r = line('즐겨찾는 색 칸 수', sel); r.dataset.key = 'favN'; pen.appendChild(r);
  }
  {
    // 기화펜: 사라지는 시간·방식·굵기
    const mk = (key, opts, get, set) => {
      const sel = el('select', 'field st-sel'); sel.dataset.key = key;
      for (const [v, name] of opts) { const o = el('option', '', name); o.value = String(v); sel.appendChild(o); }
      sel.value = String(get());
      sel.onchange = () => { set(sel.value); saveInk(); };
      return sel;
    };
    const row = el('div', 'st-vanish');
    row.append(
      mk('vanishSec', [[1, '1초'], [2, '2초'], [3, '3초'], [5, '5초'], [10, '10초']], () => INK.vanishSec || 3, (v) => { INK.vanishSec = +v; }),
      mk('vanishMode', [['group', '다 쓰고 한꺼번에'], ['each', '획마다 따로']], () => INK.vanishMode || 'group', (v) => { INK.vanishMode = v; }),
      mk('vanishW', [[2, '가늘게'], [4, '보통'], [7, '굵게'], [11, '아주 굵게']], () => INK.vanishW || 4, (v) => { INK.vanishW = +v; }),
    );
    const r = line('기화펜 (K) — 사라지는 시간·방식·굵기', row);
    r.dataset.key = 'vanish';
    pen.appendChild(r);
  }
  ink('hoverTip', '펜 끝 미리보기', '펜을 대기 전에 찍힐 자리를 점으로');
  ink('hoverLaser', '펜슬을 띄우면 레이저', '호버되는 아이패드+펜슬(사이드카)');
  ink('penTapTape', '펜으로 터치해도 테이프 떼기', '끄면(기본) 펜으로 터치는 점 찍기 — 테이프는 손가락이나 마우스로 눌러 떼요');
  // 손가락으로 쓰기는 아래 '모드 1 · 모드 2' 표에서 (모드마다 따로)
  if (native.platform === 'ios' && native.docPing) {
    sw(pen, 'ndoc', '아이패드 기본 엔진으로 문서 보기', '쪽 그림·스크롤·확대를 iOS 가 직접 (굿노트 방식). 바꾸면 앱을 다시 열어야 해요', () => !lsb('ndocOff', false), (v) => { try { localStorage.setItem('ndocOff', JSON.stringify(!v)); } catch {} toast('앱을 완전히 닫았다가 다시 열면 적용돼요'); });
  }

  // 손가락·펜슬 동작
  const gList = GESTURES.filter(([k]) => native.platform === 'ios' || k === 'pencil2');
  const onlyPencil = gList.length === 1 && gList[0][0] === 'pencil2'; // 데스크탑: 펜슬 두 번 터치 하나뿐
  const gs = section(onlyPencil ? '애플 펜슬' : '손가락·펜슬 동작', native.platform === 'ios' ? '여러 손가락으로 터치하거나 애플펜슬 옆면을 두 번 터치 할 때 할 일' : '애플펜슬(사이드카) 옆면을 두 번 터치 할 때 할 일 — 손가락 동작은 아이패드 앱에서');
  for (const [k, label] of gList) {
    const sel = el('select', 'field st-sel');
    for (const [a, name] of ACTIONS) { if (a === 'system' && k !== 'pencil2') continue; const o = el('option', '', name); o.value = a; sel.appendChild(o); } // '시스템 설정 따름'은 펜슬 두 번 터치에만
    sel.value = INK.gestures[k] === 'system' && k !== 'pencil2' ? 'none' : INK.gestures[k];
    sel.onchange = () => setGesture(k, sel.value);
    const r = line(label, sel);
    r.dataset.key = 'g-' + k;
    gs.appendChild(r);
  }

  // 글자 인식 (그림 이름표 자동 테이프 등): 기기 것(맥·아이패드 Vision) / 잉크오버 자체(PP-OCR, 기기 상관없이 같음)
  {
    const { ENGINES, ocrEngine, setOcrEngine } = await import('./ocrlocal.mjs');
    const hasDev = !!(native.ocrPages && (native.platform === 'darwin' || native.platform === 'ios'));
    const os = section('글자 인식', hasDev ? '그림 속 글자(스캔·사진)를 읽을 때 쓰는 엔진이에요. 자동은 기기 것을 쓰고, 잉크오버 자체는 어느 기기에서나 같은 결과예요(처음 한 번 몇 초 더 걸림).' : '그림 속 글자(스캔·사진)를 읽을 때 잉크오버 자체 인식을 써요. 인터넷 없이 이 기기 안에서 읽어요.');
    const paint = () => {
      const cur = ocrEngine();
      const r = line('엔진', segRow(ENGINES.filter(([v]) => hasDev || v !== 'device'), cur, (v) => { setOcrEngine(v); paint(); }, 'ocr-engine'));
      r.dataset.key = 'ocr-engine';
      const old = os.querySelector('[data-key=ocr-engine].st-line');
      if (old) old.replaceWith(r); else os.appendChild(r);
    };
    paint();
    // 이름표 자동 가리기: 같은 뜻 영어·한글 이름이 위아래로 붙어 있으면 테이프 하나로 (11/13)
    sw(os, 'labelPair', '영어·한글 이름 함께 가리기', "이름표 자동 가리기에서 'Teres major' 아래 '큰원근'처럼 붙은 두 줄을 테이프 하나로 가려요. 서로 다른 이름이 붙어 있는 그림이면 꺼 주세요", () => { try { return localStorage.getItem('labelPair') !== '0'; } catch { return true; } }, (v) => { try { localStorage.setItem('labelPair', v ? '1' : '0'); } catch {} });
  }

  // 보기·수업 모드 기본값 (11/19: 모드 1·2 바꾸기를 없애고 한 벌로)
  const pr = section('보기 · 수업 모드', '문서를 열 때의 보기 방식과 수업 모드의 기본값이에요. 수업 모드는 문제를 한 문제씩 화면 가득 크게 띄워 설명하는 화면이에요.');
  const pgrid = el('div', 'prof-grid');
  const k = PP.active;
  for (const [f, label, opts, hint] of PROFILE_FIELDS) {
    const l = el('span', 'pf-lbl', label);
    if (hint) l.title = hint;
    const sel = el('select', 'field st-sel');
    sel.dataset.prof = 'cur'; sel.dataset.field = f;
    opts.forEach(([v, n], i) => { const o = el('option', '', n); o.value = String(i); if (PP[k][f] === v) o.selected = true; sel.appendChild(o); });
    sel.onchange = () => setProfileField(PP.active, f, opts[+sel.value][0]);
    pgrid.append(l, sel);
  }
  pr.appendChild(pgrid);

  const cls = pr;
  cls.appendChild(el('h4', '', '수업 모드'));
  if (window.__cmQuitSide) { // 나가기 단추 자리 (11/25)
    const Q = window.__cmQuitSide;
    const qs = () => segRow([['left', '왼쪽 위'], ['right', '오른쪽 위 (왼손잡이)']], Q.get(), (v) => { Q.set(v); qrow.querySelector('.st-ctl').replaceChildren(qs()); }, 'cmQuitSide');
    const qrow = line('나가기 단추 자리', qs());
    cls.appendChild(qrow);
  }
  if (native.platform === 'darwin') sw(cls, 'scanPre', '스캔본을 열면 문제 번호 미리 읽어 두기', '스캔한 교재를 열면 뒤에서 조용히 글자를 읽어 둬서, [문제 찾기]를 누르면 기다리지 않아요. 끄면 누를 때 읽어요', () => { try { return localStorage.getItem('scan-pre') !== '0'; } catch { return true; } }, (v) => { try { localStorage.setItem('scan-pre', v ? '1' : '0'); } catch { /* 저장 못 함 */ } });
  sw(cls, 'cmKeepZoom', '문제를 넘겨도 확대 유지', '확대해서 쓰다가 다음 문제로 넘기면 새 문제도 같은 배율로(왼쪽 위에서) 시작해요. 끄면 문제마다 한 화면 크기로 돌아가요', () => { try { return localStorage.getItem('cmKeepZoom') === '1'; } catch { return false; } }, (v) => { try { localStorage.setItem('cmKeepZoom', v ? '1' : '0'); } catch { /* 저장 못 함 */ } });
  sw(cls, 'presenterAnswer', '발표자 화면: 정답 창 바로 열기', '발표자 화면(모니터 단추 → 발표자 화면)을 켜면 선생님 화면에 정답·해설 창을 바로 띄워요', () => lsb('presenterAnswer', PRESENTER_ANSWER_DEFAULT), (v) => lss('presenterAnswer', v));
  sw(cls, 'presenterMemo', '발표자 화면: 메모 창 바로 열기', '문제별 메모(J)를 선생님 화면에 바로 — 학생 화면·녹화엔 안 나가요', () => lsb('presenterMemo', PRESENTER_MEMO_DEFAULT), (v) => lss('presenterMemo', v));
  { // 실시간 수업 (12/08 시험판 → 12/10 입구 창): 선생님 '내 방 열기' · 학생 '방 들어가기' — room.mjs lobby()
    const rw = el('div', 'st-room');
    const ob = el('button', 'btn sm outline st-btn', '실시간 수업 열기…'); ob.type = 'button'; ob.dataset.key = 'roomLobby';
    const shut = () => { try { dlg.close(); } catch {} }; // 입구 창·방 판은 설정 창 밖에 뜸 → 설정 창은 닫음
    ob.onclick = async () => { const m = await import('./room.mjs'); shut(); m.lobby(); };
    rw.append(ob);
    const rl = line('실시간 수업 (시험판)', rw); rl.dataset.key = 'room';
    cls.appendChild(rl);
    cls.appendChild(el('p', 'st-note', '1대1 화상 + 같은 문서에 같이 필기해요. 선생님이 연 PDF를 학생이 받아 열 수 있어요. 녹화는 없고, 일부 와이파이에서는 연결이 안 될 수 있어요.'));
  }
  if (MF) sw(cls, 'classInk', '수업 판서 PDF 자동 저장', "수업 모드를 끝낼 때 '수업 판서/년-월/월.일/파일_판서.pdf'로 (꺼도 문서의 필기는 그대로)", () => MF.classInk !== false, async (v) => { MF = await native.mfSet({ classInk: v }); });

  // 동기화
  if (native.syncInfo) {
    const sy = section('동기화 · 필기를 다른 기기와', 'iCloud Drive·구글 드라이브 같은 클라우드 폴더를 거쳐 맥·윈도우·아이패드가 필기·문제 영역·메모를 주고받아요. PDF는 각 기기에 같은 파일이 있으면 돼요(경로가 달라도 알아봐요).');
    let SY = null;
    try { SY = await native.syncInfo(); } catch {}
    // 폴더 고르기·지금 맞추기가 실패해도(권한·폴더 없음) 단추가 꺼진 채 남지 않게, 알림도 (값이 안 오면 그대로)
    const syncRun = async (fn) => { try { const r = await fn(); if (r) SY = r; } catch (err) { toast('동기화를 못 했어요: ' + (err && err.message || err), true); } tg.checked = !!(SY && SY.enabled); paint(); };
    const line2 = el('div', 'st-sync');
    const paint = () => {
      line2.replaceChildren();
      if (!SY) return;
      const where = el('div', 'st-sync-dir');
      where.append(el('b', '', '폴더 '), el('span', '', SY.label || SY.root || '(아직 안 고름)'));
      line2.appendChild(where);
      const st = el('div', 'st-sync-st');
      st.textContent = !SY.enabled ? '꺼짐' : SY.lastError ? '문제: ' + SY.lastError : SY.last ? `마지막으로 맞춤 ${new Date(SY.last).toLocaleTimeString((window.__loc || 'ko-KR'), { hour: 'numeric', minute: '2-digit' })} · 문서 ${SY.docs}개` : '켜짐 — PDF를 열거나 필기하면 맞춰요';
      line2.appendChild(st);
      const btns = el('div', 'st-sync-btns');
      for (const c of SY.candidates || []) {
        const b = el('button', 'btn sm outline st-btn' + (SY.dir === c.dir ? ' on' : ''), c.kind);
        b.type = 'button';
        b.title = c.dir;
        b.dataset.key = 'sync-' + c.kind;
        b.onclick = () => syncRun(() => native.syncSet({ dir: c.dir, enabled: true }));
        btns.appendChild(b);
      }
      const pick = el('button', 'btn sm outline st-btn', SY.android ? '구글 드라이브 등 폴더 고르기…' : SY.ios ? 'iCloud Drive 폴더 고르기…' : '다른 폴더…');
      pick.type = 'button';
      pick.onclick = () => syncRun(() => native.syncPickDir());
      const now = el('button', 'btn sm outline st-btn', '지금 맞추기');
      now.type = 'button';
      now.dataset.key = 'syncNow';
      now.disabled = !SY.enabled;
      now.onclick = () => { now.disabled = true; syncRun(async () => { const r = await native.syncNow(); toast('필기를 맞췄어요', false, 1400); return r; }); };
      btns.append(pick, now);
      line2.appendChild(btns);
    };
    const tg = sw(sy, 'syncOn', '필기 동기화', '켜면 처음엔 iCloud Drive(없으면 찾은 클라우드 폴더)를 써요', () => SY && SY.enabled, async (v) => { SY = await native.syncSet({ enabled: v }); paint(); });
    sy.appendChild(line2);
    paint();
  }

  // 백업
  if (MF) {
    const set = (k) => async (v) => { MF = await native.mfSet({ [k]: v }); };
    const bk = section('백업');
    sw(bk, 'inkBackup', '필기 백업', '필기 기록을 구글 드라이브(없으면 iCloud)에 6시간마다·앱 끌 때', () => MF.inkBackup, set('inkBackup'));
  }

  // 드라이브 가져오기(굿노트·노타빌리티)는 첫 화면 단추·파일 메뉴에서 (설정에서 뺌)
  // 전문가용
  {
    const pro = window.__pro;
    if (pro) {
      const ps = section('전문가용', '느릴 때 원인을 찾거나 큰 PDF를 시험할 때 쓰는 보기예요. 끄면 아래 보기도 모두 숨겨요.');
      const subBox = el('div', 'st-pro');
      const drawSub = () => {
        subBox.replaceChildren();
        subBox.hidden = !pro.get().on;
        sw(subBox, 'proMem', '메모리 실시간 보기', '앱 전체·이 창·JS 메모리와 더 쓸 수 있는 양을 1초마다 오른쪽 아래에', () => pro.get().mem, (v) => pro.set('mem', v));
        sw(subBox, 'proFps', '화면 움직임(프레임) 보기', '초당 프레임과 가장 느린 프레임 — 넘기기·확대가 버벅일 때', () => pro.get().fps, (v) => pro.set('fps', v));
        sw(subBox, 'proOpen', '문서 열기 시간 보기', 'PDF를 열 때 파일 읽기·pdf.js·쪽 크기에 걸린 시간', () => pro.get().open, (v) => pro.set('open', v));
        if (native.setDevToolsOk) sw(subBox, 'proDevtools', '개발자 도구 허용 (F12)', '문제를 찾을 때만 켜세요. 켜면 F12로 개발자 도구가 열려요', () => pro.get().devtools, (v) => pro.set('devtools', v));
        if (native.platform === 'ios') sw(subBox, 'proInk', '필기 지연 보기', '펜슬이 닿고 선이 보이기까지·펜을 뗀 뒤 확정까지 걸린 시간(최근 50획 평균·최대)', () => pro.get().ink !== false, (v) => pro.set('ink', v));
      };
      sw(ps, 'proOn', '전문가용 옵션 켜기', '켜면 아래 보기들을 고를 수 있어요', () => pro.get().on, (v) => { pro.set('on', v); drawSub(); });
      ps.appendChild(subBox);
      drawSub();
    }
  }

  // 플랜 (11/13, 1단계): 지금 플랜·기능 표. 결제가 준비되기 전이라 잠금은 꺼져 있고, '잠금 시험'으로만 켜 봄
  {
    const { planState, setPlanState } = await import('./plan.mjs');
    const { PLANS, PLAN_NAME, FEATURES, ADDON_NAME, PRODUCTS, COLLECTIONS, LIST_PRICE, LAUNCH_SALE, hasLiveSub, liveFreeDaysLeft } = await import('./lib/plan.mjs');
    const st = planState();
    const store = await import('./store.mjs');
    const { trialDaysLeft } = await import('./lib/plan.mjs');
    const selling = store.storeAvailable();
    const tl = trialDaysLeft(st);
    const head = !st.enforce ? '필기·테이프로 가리기·스캔본 글자 찾기는 늘 무료예요. 아직 판매 전이라 모든 기능이 열려 있어요.'
      : st.plan !== 'free' ? `지금 플랜: ${PLAN_NAME[st.plan]}`
      : tl > 0 ? `무료 체험 중 — 유료 기능을 ${tl}일 더 모두 써 볼 수 있어요`
      : '지금 플랜: 무료 (필기·테이프로 가리기·스캔본 글자 찾기)';
    const ps = section('플랜', head);
    ps.dataset.key = 'plan';
    // 사기·복원 (App Store 판매 빌드에서만)
    if (selling) {
      const buyRow = el('div', 'st-plan-buy');
      for (const k of ['study', 'class', 'both']) {
        const have = st.plan === 'both' || st.plan === k;
        const b = el('button', 'btn outline st-btn st-buy' + (k === 'both' ? ' filled' : ''), '');
        b.type = 'button';
        b.dataset.key = 'buy-' + k;
        // (12/10) 출시 기념가: 원화 가격이면 정가를 줄 그어 같이 보여 줌
        const pr = store.priceOf(k), krw = /₩|원/.test(pr), sale = LAUNCH_SALE && krw && LIST_PRICE[k];
        const sm = el('small', '', have ? '갖고 있어요' : '');
        if (!have) { if (sale) { sm.append(el('s', 'st-list', /^₩/.test(pr.trim()) ? '₩' + LIST_PRICE[k].replace('원', '') : LIST_PRICE[k]), ' '); } sm.append(pr + (sale ? ' 출시 기념가' : '') + ' · 한 번 사면 계속'); } // (12/11) 정가도 스토어 가격과 같은 꼴(₩6,600 이면 ₩9,900)
        b.append(el('b', '', PLAN_NAME[k]), sm);
        b.disabled = have || (k !== 'both' && st.plan === 'both');
        b.onclick = async () => { b.disabled = true; await store.buy(k); build(); };
        buyRow.appendChild(b);
      }
      ps.appendChild(buyRow);
      // 따로 파는 것 (12/10): 테마 컬렉션 4 + 테마 전체 · 실시간 수업 구독
      const owned = st.owned || [];
      const allT = owned.includes(PRODUCTS.themes);
      const tr = el('div', 'st-plan-buy st-plan-themes');
      const addBuy = (row, k, title, sub, have) => {
        const b = el('button', 'btn outline st-btn st-buy' + (k === 'themes' ? ' filled' : ''), ''); b.type = 'button'; b.dataset.key = 'buy-' + k;
        b.append(el('b', '', title), el('small', '', have ? '갖고 있어요' : sub)); b.disabled = !!have;
        b.onclick = async () => { b.disabled = true; await store.buy(k); build(); };
        row.appendChild(b);
      };
      for (const [k, n, skins] of COLLECTIONS) addBuy(tr, k, n, `${store.priceOf(k)} · ${skins.length}종`, allT || owned.includes(PRODUCTS[k]));
      addBuy(tr, 'themes', ADDON_NAME.themes, `${store.priceOf('themes')} · 지금 것 + 앞으로 나올 테마`, allT);
      ps.appendChild(el('b', 'st-buy-h', '테마 컬렉션'));
      ps.appendChild(tr);
      const lr = el('div', 'st-plan-buy');
      const sub = hasLiveSub(owned), free = liveFreeDaysLeft(st);
      addBuy(lr, 'live_m', '실시간 수업 · 월', store.priceOf('live_m'), sub);
      addBuy(lr, 'live_y', '실시간 수업 · 연', store.priceOf('live_y'), sub);
      ps.appendChild(el('b', 'st-buy-h', '실시간 수업 (구독)'));
      ps.appendChild(lr);
      ps.appendChild(el('p', 'st-note', sub ? '실시간 수업을 구독 중이에요. 해지는 기기 설정 › Apple ID › 구독에서 해요.' : free > 0 ? `${PLAN_NAME.class} 플랜 덕분에 실시간 수업이 ${free}일 더 무료예요. 학생은 늘 무료로 들어와요.` : `${PLAN_NAME.class}(또는 ${PLAN_NAME.both}) 플랜을 사면 실시간 수업이 3개월 무료예요. 학생은 늘 무료로 들어와요.`));
      const rs = el('button', 'btn sm st-btn', '구매 복원');
      rs.type = 'button';
      rs.dataset.key = 'restore';
      rs.title = '다른 기기에서 샀거나 앱을 다시 깔았을 때';
      rs.onclick = async () => { rs.disabled = true; await store.restore(); build(); };
      ps.appendChild(rs);
      // App Store 구독 규정(3.1.2): 사는 화면에 자동 갱신 안내 + 이용 약관·개인정보 처리방침 링크
      ps.appendChild(el('p', 'st-note', '실시간 수업 구독은 기간이 끝나기 24시간 전까지 해지하지 않으면 자동으로 갱신되고 Apple 계정으로 결제돼요. 플랜과 테마는 한 번 사면 계속 써요.'));
      const lg = el('p', 'st-note');
      const link = (t, u) => { const a = el('button', 'btn sm st-btn', t); a.type = 'button'; a.onclick = () => { const n = window.native; Promise.resolve(n && n.openUrl ? n.openUrl(u) : null).then((r) => { if (r == null || r === false) window.open(u, '_blank', 'noopener'); }).catch(() => window.open(u, '_blank', 'noopener')); }; return a; };
      lg.append(link('이용 약관', 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/'), ' ', link('개인정보 처리방침', 'https://kj998777.github.io/inkover/privacy.html'));
      ps.appendChild(lg);
    }
    const g = el('div', 'st-plan-grid');
    g.append(el('span', 'ph', ''), el('span', 'ph', '무료'), el('span', 'ph', PLAN_NAME.study), el('span', 'ph', PLAN_NAME.class));
    for (const f of Object.values(FEATURES)) {
      if (ADDON_NAME[f.plan]) continue; // 따로 파는 것은 표 아래 한 줄로
      g.append(el('span', 'pn', f.name), el('span', 'pc', f.trial ? '맛보기' : ''), el('span', 'pc' + (f.plan === 'study' ? ' on' : ''), f.plan === 'study' ? '○' : ''), el('span', 'pc' + (f.plan === 'class' ? ' on' : ''), f.plan === 'class' ? '○' : ''));
    }
    ps.appendChild(g);
    ps.appendChild(el('p', 'st-note', '테마 컬렉션과 실시간 수업은 플랜과 따로예요. 기본 색 테마·문구 컬렉션·잉쿠 테마·폴더 꾸미기는 늘 무료예요.'));
    ps.appendChild(el('p', 'st-note', `${PLAN_NAME.both}는 둘 다 들어 있어요. 한 번 사면 계속 쓰고, 플랜이 없어도 이미 만든 테이프·녹음은 그대로 보여요.`));
    // 개발용: 플랜을 바꿔 잠김을 확인 (판매 빌드에선 숨김)
    if (!selling) {
    const dev = el('details', 'st-dev');
    dev.appendChild(el('summary', '', '잠금 시험 (개발용)'));
    ps.appendChild(dev);
    sw(dev, 'plan-enforce', '잠금 켜기', '켜면 아래 고른 플랜처럼 기능이 잠겨요', () => planState().enforce, (v) => setPlanState({ enforce: v }));
    const pr = line('플랜', segRow(PLANS, st.plan, (v) => { setPlanState({ plan: v }); build(); }, 'plan-pick'));
    dev.appendChild(pr);
    // 아이패드 개발 빌드: Xcode 결제 시험 파일(Inkover.storekit)로 사기·복원·7일 체험을 켜 봄
    if (native.platform === 'ios' && native.storeInfo) {
      const tb = el('button', 'btn sm outline st-btn', '결제 시험 켜기 (Xcode 결제 시험 파일)');
      tb.type = 'button';
      tb.dataset.key = 'storeTest';
      tb.onclick = async () => { await native.storeInfo({ test: true }); const ok = await store.storeInit(); toast(ok ? '결제 시험을 켰어요 — 7일 체험부터 시작해요' : '상품을 못 받았어요 (Xcode 에서 결제 시험 파일을 골랐는지 확인)', !ok, 3500); build(); };
      dev.appendChild(tb);
    }
    if (st.enforce) dev.open = true;
    }
  }

  // 정보 (맨 아래): 버전 줄 · 진단 정보 내보내기 · 오픈소스 라이선스
  await buildAbout();
}

async function buildAbout() {
  const sec = section('정보');
  sec.dataset.key = 'about';
  // 앱 정보: 맥은 preload appInfo(IPC app-info), 아이패드는 Swift appInfo — 없으면(브라우저 흉내 등) 줄을 숨김
  let info = null;
  try { info = native.appInfo ? await native.appInfo() : null; } catch { info = null; }
  const txt = aboutLine(info);
  if (txt) {
    const r = el('div', 'st-about');
    r.dataset.key = 'appInfo';
    r.appendChild(el('b', '', txt));
    const sub = [info.build && `빌드 ${info.build}`, info.model, info.electron && `Electron ${info.electron}`].filter(Boolean).join(' · ');
    if (sub) r.appendChild(el('small', '', sub));
    sec.appendChild(r);
  }
  // 진단 정보 내보내기 (맥: zip 저장 / 아이패드: 공유 시트)
  if (native.diagExport) {
    const b = el('button', 'btn sm outline st-btn', '진단 정보 내보내기');
    b.type = 'button';
    b.dataset.key = 'diag';
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await native.diagExport();
        if (r && r.ok) toast(native.platform === 'ios' ? '진단 정보를 공유 시트로 보냈어요' : '진단 정보를 저장했어요', false, 1800);
        else if (r && r.error) toast('진단 정보를 못 만들었어요: ' + r.error, true);
      } catch (err) { toast('진단 정보를 못 만들었어요: ' + err.message, true); }
      b.disabled = false;
    };
    const r = line(null, b);
    r.dataset.key = 'diagRow';
    sec.appendChild(r);
    sec.appendChild(el('p', 'st-note st-diag-warn', '로그에 파일 이름이 들어 있어요 — 믿을 만한 사람에게만 보내세요.'));
  }
  // 오픈소스 라이선스: 펼치면 src/licenses.txt (scripts/collect-licenses.js 가 npm run vendor 때 만듦)
  const fold = el('details', 'st-fold st-lic');
  fold.dataset.key = 'licenses';
  fold.appendChild(el('summary', 'st-fold-s', '오픈소스 라이선스'));
  const pre = el('pre', 'st-lic-txt');
  fold.appendChild(pre);
  fold.addEventListener('toggle', async () => {
    if (!fold.open || pre.dataset.loaded) return;
    pre.textContent = '불러오는 중…';
    try {
      const res = await fetch('licenses.txt');
      if (!res.ok) throw new Error(String(res.status));
      pre.textContent = await res.text();
      pre.dataset.loaded = '1';
    } catch { pre.textContent = '라이선스 글을 못 읽었어요.'; }
  });
  sec.appendChild(fold);
  applyTabs();
}

// ---------- 탭 (12/08): 설정이 길어져서 묶음으로 나눔. 고른 탭의 묶음만 보임 ----------
const TABS = [['look', '화면'], ['ink', '필기'], ['class', '보기 · 수업'], ['sync', '동기화 · 백업'], ['plan', '플랜'], ['info', '정보']];
const TAB_OF = [['도구 막대', 'look'], ['화면', 'look'], ['PDF 열 때 기본 도구', 'ink'], ['펜·필기', 'ink'], ['글자 인식', 'ink'], ['보기 · 수업 모드', 'class'], ['동기화', 'sync'], ['백업', 'sync'], ['전문가용', 'info'], ['플랜', 'plan'], ['정보', 'info']];
let curTab = (() => { try { const v = localStorage.getItem('stTab'); return TABS.some((t) => t[0] === v) ? v : 'look'; } catch { return 'look'; } })();
function applyTabs(want) {
  const secs = [...body.querySelectorAll(':scope > .st-sec')];
  for (const s of secs) {
    if (s.dataset.tab) continue;
    const h = s.querySelector('h3'), t = s.dataset.title || (h ? h.textContent : '');
    const hit = TAB_OF.find(([name]) => t.startsWith(name));
    s.dataset.tab = hit ? hit[1] : 'info';
  }
  const have = TABS.filter(([k]) => secs.some((s) => s.dataset.tab === k)); // 이 기기에 없는 묶음(동기화 등)의 탭은 안 보임
  if (want && have.some((t) => t[0] === want)) curTab = want;
  if (!have.some((t) => t[0] === curTab)) curTab = have.length ? have[0][0] : 'look';
  let bar = body.querySelector(':scope > .st-tabs');
  if (!bar) { bar = el('div', 'st-tabs'); bar.setAttribute('role', 'tablist'); body.prepend(bar); }
  bar.replaceChildren();
  for (const [k, name] of have) {
    const b = el('button', 'st-tab' + (k === curTab ? ' on' : ''), name); b.type = 'button'; b.dataset.tab = k; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === curTab ? 'true' : 'false');
    b.onclick = () => { applyTabs(k); body.scrollTop = 0; };
    bar.appendChild(b);
  }
  for (const s of secs) s.hidden = s.dataset.tab !== curTab;
  try { localStorage.setItem('stTab', curTab); } catch {}
}

/** 설정 창 열기. key 를 주면 그 줄(data-key)로 스크롤하고 잠깐 강조 */
export async function openSettings(key) {
  await build();
  if (!dlg.open) dlg.showModal();
  if (typeof key !== 'string') return;
  const row = body.querySelector(`[data-key="${key}"]`);
  if (!row) return;
  { const sc = row.closest('.st-sec'); if (sc && sc.dataset.tab) applyTabs(sc.dataset.tab); else if (row.dataset.tab) applyTabs(row.dataset.tab); } // 그 줄이 든 탭으로
  const fold = row.closest('details');
  if (fold) fold.open = true;
  row.scrollIntoView({ block: 'center' });
  row.classList.add('st-flash');
  setTimeout(() => row.classList.remove('st-flash'), 1600);
}

// 창(.dlg[autofocus])이 열릴 때 브라우저가 첫 단추(닫기 × 등)에 포커스를 주면 그 자리에 링이 먼저 떠 보임 → 창 자체로 옮김.
// 입력칸·코드가 일부러 고른 단추(.focus())는 그대로 둠
{
  const showModal0 = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function (...a) {
    const r = showModal0.apply(this, a);
    const f = document.activeElement;
    if (this.classList.contains('dlg') && this.hasAttribute('autofocus') && (!f || f === document.body || (f.tagName === 'BUTTON' && this.contains(f)))) {
      if (!this.hasAttribute('tabindex')) this.tabIndex = -1;
      this.focus({ preventScroll: true });
    }
    return r;
  };
}

export function setupSettings() {
  $('#st-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  if (native.onOpenSettings) native.onOpenSettings(() => openSettings());
}

window.__settings = { open: openSettings };
