// 기본 스티커 (이 앱에서 직접 그린 것): 공부·수업에서 자주 붙이는 표시. w·h 는 붙일 때 크기(pt)
// 넣을 때 3배 PNG 로 그려 획 안에 저장 (photo.mjs builtinPic)
const F = `font-family="Apple SD Gothic Neo, Malgun Gothic, Noto Sans KR, sans-serif" font-weight="800"`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
// 도장 모양 이름표: 둥근 네모 + 글자 (살짝 기울여 손으로 찍은 느낌)
const label = (id, name, text, color, w = 84) => ({
  id, name, w, h: 36,
  svg: svg(w, 36, `<g transform="rotate(-4 ${w / 2} 18)"><rect x="4" y="5" width="${w - 8}" height="26" rx="8" fill="${color}"/><rect x="6.5" y="7.5" width="${w - 13}" height="21" rx="6" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.4"/><text x="${w / 2}" y="23.6" text-anchor="middle" font-size="15" fill="#fff" ${F}>${text}</text></g>`),
});
export const STICKERS = [
  label('imp', '중요', '중요', '#e5383b', 64),
  label('mem', '암기', '암기', '#f08c00', 64),
  label('exam', '시험 출제', '시험 출제', '#2f6fe0', 92),
  label('again', '다시 보기', '다시 보기', '#8a5cf6', 92),
  label('core', '핵심', '핵심', '#16a36b', 64),
  label('q', '질문', '질문 ?', '#0f9fb5', 78),
  {
    id: 'star', name: '별', w: 40, h: 40,
    svg: svg(40, 40, `<path d="M20 3.5l4.9 10.4 11.3 1.4-8.3 7.8 2.1 11.2L20 28.8l-10 5.5 2.1-11.2-8.3-7.8 11.3-1.4z" fill="#ffd23f" stroke="#f08c00" stroke-width="2.2" stroke-linejoin="round"/>`),
  },
  {
    id: 'check', name: '체크', w: 38, h: 38,
    svg: svg(38, 38, `<circle cx="19" cy="19" r="16.5" fill="#16a36b"/><path d="M11 19.5l5.6 5.6L27.5 13" fill="none" stroke="#fff" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>`),
  },
  {
    id: 'warn', name: '주의', w: 38, h: 38,
    svg: svg(38, 38, `<circle cx="19" cy="19" r="16.5" fill="#e5383b"/><rect x="16.6" y="8.5" width="4.8" height="14" rx="2.4" fill="#fff"/><circle cx="19" cy="27.6" r="2.7" fill="#fff"/>`),
  },
  {
    id: 'heart', name: '하트', w: 38, h: 36,
    svg: svg(38, 36, `<path d="M19 32.5S4 23.6 4 13.3C4 8.3 7.9 4.5 12.6 4.5c2.9 0 5.2 1.5 6.4 3.6 1.2-2.1 3.5-3.6 6.4-3.6 4.7 0 8.6 3.8 8.6 8.8C34 23.6 19 32.5 19 32.5z" fill="#f0577f" stroke="#c2185b" stroke-width="1.6" stroke-linejoin="round"/>`),
  },
  {
    id: 'arrow', name: '화살표', w: 60, h: 32,
    svg: svg(60, 32, `<path d="M4 12.5h33V5l19 11-19 11v-7.5H4z" fill="#2f6fe0" stroke="#1d4fb8" stroke-width="1.6" stroke-linejoin="round"/>`),
  },
  {
    id: 'good', name: '참 잘했어요', w: 64, h: 64,
    svg: svg(64, 64, `<g transform="rotate(-10 32 32)"><circle cx="32" cy="32" r="28.5" fill="none" stroke="#e5383b" stroke-width="3.4"/><circle cx="32" cy="32" r="23.5" fill="none" stroke="#e5383b" stroke-width="1.4"/><text x="32" y="29" text-anchor="middle" font-size="12" fill="#e5383b" ${F}>참</text><text x="32" y="43" text-anchor="middle" font-size="11" fill="#e5383b" ${F}>잘했어요</text></g>`),
  },
];
