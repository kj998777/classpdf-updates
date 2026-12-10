// 화면 안내에 나오는 키 이름을 기기에 맞게 (11/21 사용감 점검)
// - 맥: ⌘Z · 윈도우: Ctrl+Z · 아이패드: 하드웨어 키보드를 쓰기 전에는 키 안내를 아예 안 보임(html.kbd-used 는 ios-native.js 가 첫 키 입력 때 붙임)
const plat = () => (typeof window !== 'undefined' && window.native && window.native.platform) || '';
/** 아이패드에서 아직 키보드를 안 씀 → 키 안내 빼기 */
export const touchOnly = () => plat() === 'ios' && typeof document !== 'undefined' && !document.documentElement.classList.contains('kbd-used');
/** 맥 표기(⌘Z, ⌘V)를 그 기기 표기로 — 맥·아이패드 키보드는 그대로, 윈도우는 Ctrl+ */
export const key = (mac) => (plat() === 'darwin' || plat() === 'ios' ? mac : mac.replace(/⌘/g, 'Ctrl+').replace(/⇧/g, 'Shift+'));
