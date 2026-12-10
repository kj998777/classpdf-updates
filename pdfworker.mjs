// pdf.js 일꾼: 옛 엔진에 없는 기능을 먼저 채우고(lib/polyfills.mjs) pdf.js 일꾼을 불러옴 (11/21 아이패드 10)
// 일꾼을 못 띄울 때 pdf.js 가 이 파일을 화면 안에서 불러 쓰므로 내보내기도 그대로
import './lib/polyfills.mjs';
export * from './vendor/pdfjs/pdf.worker.mjs';
