// 펜 띄움(호버): 펜 끝이 화면에 닿기 전에
//  - 펜·형광펜: 잉크가 찍힐 자리를 지금 색·굵기 점으로 미리 보여 줌 (INK.hoverTip)
//  - 펜슬을 띄운 채 움직이면 레이저 포인터 (INK.hoverLaser, 펜슬만 — 마우스·트랙패드는 해당 없음)
// 맥에서는 사이드카 펜슬·펜 태블릿이 띄운 위치를 보내 줄 때 동작 (마우스는 커서 위치로 점만)
import { INK } from './core.mjs';
import { laserAt } from './laser.mjs';

/** 띄운 상태의 움직임인가 (펜슬 = 버튼 안 눌린 pen, 마우스 = 버튼 안 눌림) */
export const isHover = (e) => !e.buttons && (e.pointerType === 'pen' || e.pointerType === 'mouse');

export function makeTip(parent = document.body) {
  const el = document.createElement('div');
  el.className = 'pen-tip';
  el.hidden = true;
  parent.appendChild(el);
  let lastPen = 0;
  return {
    el,
    /** 띄운 움직임 처리. 그 위치·도구 정보: {tool:'pen'|'hl', color, px(선 굵기 화면 px)} 또는 null(점 안 보임) */
    move(e, info) {
      if (!isHover(e) || !info) { el.hidden = true; return false; }
      if (e.pointerType === 'pen') lastPen = performance.now();
      // 터치패드가 펜 뒤에 바로 마우스 움직임을 흉내 내는 경우 무시
      else if (performance.now() - lastPen < 400) return false;
      if (INK.hoverLaser && e.pointerType === 'pen') { el.hidden = true; laserAt(e.clientX, e.clientY); return true; }
      if (!INK.hoverTip) { el.hidden = true; return false; }
      const d = Math.max(4, Math.min(80, info.px + (info.tool === 'hl' ? 0 : 2)));
      el.hidden = false;
      el.classList.toggle('hl', info.tool === 'hl');
      Object.assign(el.style, {
        left: e.clientX - d / 2 + 'px', top: e.clientY - d / 2 + 'px', width: d + 'px', height: d + 'px', background: info.color,
      });
      return true;
    },
    hide() { el.hidden = true; },
  };
}
