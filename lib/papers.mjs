// 용지 크기 (mm). B4 는 한국·일본에서 쓰는 JIS B4(257×364).
export const PAPERS = {
  A4: { label: 'A4', w: 210, h: 297 },
  B4: { label: 'B4', w: 257, h: 364 },
  A3: { label: 'A3', w: 297, h: 420 },
  B5: { label: 'B5', w: 182, h: 257 },
  '8절': { label: '8절', w: 272, h: 394 },
  'B4-ISO': { label: 'B4 (ISO)', w: 250, h: 353 },
};

export const MM = 72 / 25.4; // 1mm = 2.8346pt
export const mm2pt = (mm) => mm * MM;

export const DEFAULT_PRINT = {
  paper: 'B4',
  orientation: 'auto', // auto | portrait | landscape
  nUp: 1, // 1 | 2
  marginMm: 8,
  fit: 'fit', // fit(용지에 맞춤) | actual(원래 크기, 넘치면 축소)
  includeInk: true,
  whiteoutCovers: false,
  cleanScan: true, // 스캔 쪽 배경을 하얗게 해서 인쇄 (빨라짐 · 색은 그대로)
  range: 'all', // all | current | selected | custom
  custom: '',
};
