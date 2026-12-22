// 문제 영역 자동 찾기
// 1) 페이지 이미지에서 2단(좌/우) 여부를 판단
// 2) 각 단에서 왼쪽 끝에 붙은 "문제 번호" 텍스트를 찾아 문제 시작점으로 삼음
// 3) 번호를 못 찾으면(스캔본 등) 빈 줄 간격으로 덩어리를 나눔
// 결과: [{x,y,w,h}] 정규화 좌표, 읽는 순서(왼쪽 단 위→아래, 오른쪽 단 위→아래)
//
// 이 파일은 창구: 실제 코드는 detect/ 아래에 역할별로 나뉘어 있음
//   pixels.mjs     쪽 그림(픽셀)에서 — 2단 판단, 덩어리, 번호 자리 → 문제 상자, 스캔본 번호 모양
//   candidates.mjs 글자에서 번호 후보 고르기 (쪽 하나)
//   chain.mjs      시험지 방식(가장 긴 번호 줄기) + 방식 고르기(findProblemAnchors)
//   textbook.mjs   개념 교재 방식
//   ocrfix.mjs     글자 인식(스캔본) 결과 보정
//   sections.mjs   단답형·서답형, 선택과목
//   gapfill.mjs    번호 차례 빈칸 메우기·벗어난 번호 제자리로·폰 사진 한 문제
export { buildInk, findColumnSplit, detectRegions, regionsFromAnchors, despeckle, scannedAnchors, numberScannedAnchors, fillAnchorGaps } from './detect/pixels.mjs';
export { isAnswerPage, pageCandidates as _pageCandidates } from './detect/candidates.mjs';
export { textbookAnchors, cueRate } from './detect/textbook.mjs';
export { findProblemAnchors, realTextCounts, needsScan, pageGarbled, imageNumberBook, betterByCue } from './detect/chain.mjs';
export { addSubAnchors, addSections, SEC_SHORT } from './detect/sections.mjs';
export { gapFill, photoNumbers, photoRegions, dupPages, withoutDup, copyDupAnchors } from './detect/gapfill.mjs';
