// 레고 블록 끌어 옮기기 (도구 막대·도구 칸·서랍·수업 모드 막대 공용)
// - 손가락 아래 칸에서 가장 가까운 블록 앞/뒤로 바로 끼움
// - 떨림 방지: 방금 옮긴 자리에서 10px 이상 움직여야 다시 옮김 · 내 자리(흐린 블록) 위에선 그대로
// - 안 보이는 블록(간소화로 숨김 등, 크기 0)은 기준으로 안 씀
// - 옆 블록은 부드럽게 비켜남 (FLIP, translate 만 써서 흔들림 애니메이션(transform)과 안 겹침)
const shown = (k) => k.getClientRects().length > 0 && (k.offsetWidth > 0 || k.offsetHeight > 0);
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** zones(): [{ el, kind: 'row'|'col'|'grid', vfirst?(격자: 세로로 먼저 채움), pad?, accept?(blk) }] */
export function dropper(zones, { hyst = 10 } = {}) {
  let anchor = null;
  function zoneAt(x, y) {
    for (const z of zones()) {
      if (!z.el) continue;
      const r = z.el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const p = z.pad ?? 6;
      if (x >= r.left - p && x <= r.right + p && y >= r.top - p && y <= r.bottom + p) return z;
    }
    return null;
  }
  function flip(els, change) {
    const before = new Map();
    if (!still()) for (const k of els) before.set(k, k.getBoundingClientRect());
    change();
    for (const [k, a] of before) {
      const b = k.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if ((Math.abs(dx) < 1 && Math.abs(dy) < 1) || !k.animate) continue;
      try { k.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 160, easing: 'cubic-bezier(.2,.8,.2,1)' }); } catch {}
    }
  }
  return {
    reset() { anchor = null; },
    /** 끄는 중 한 번씩: 옮겼으면 true */
    move(blk, x, y) {
      if (anchor && Math.hypot(x - anchor[0], y - anchor[1]) < hyst) return false;
      const z = zoneAt(x, y);
      if (!z || (z.accept && !z.accept(blk))) return false;
      const zone = z.el;
      if (blk.parentElement === zone) {
        const br = blk.getBoundingClientRect();
        if (x >= br.left && x <= br.right && y >= br.top && y <= br.bottom) return false; // 내 자리 위
      }
      const kids = [...zone.children].filter((k) => k !== blk && k.dataset && k.dataset.blk && shown(k));
      let ref = null;
      if (kids.length) {
        let target = null, best = Infinity, bf = true;
        for (const k of kids) {
          const r = k.getBoundingClientRect();
          const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
          const d = z.kind === 'row' ? dx + dy * 3 : z.kind === 'col' ? dy + dx * 3 : Math.hypot(dx, dy);
          if (d < best - 0.01) {
            best = d; target = k;
            const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            if (z.kind === 'row') bf = x < cx;
            else if (z.kind === 'col') bf = y < cy;
            else bf = z.vfirst ? (y < r.top || (y <= r.bottom && x < cx)) : (x < r.left || (x <= r.right && y < cy)); // 격자: 세로로 먼저 / 가로로 먼저 채움
          }
        }
        ref = bf ? target : target.nextSibling;
        while (ref === blk) ref = ref.nextSibling;
      }
      // 이미 그 자리면 그대로
      if (blk.parentElement === zone && (ref ? blk.nextSibling === ref || (blk.nextSibling && blk.nextSibling === ref) : !blk.nextElementSibling)) return false;
      const from = blk.parentElement;
      const els = [...zone.children, ...(from && from !== zone ? from.children : [])].filter((k) => k !== blk && k.dataset && k.dataset.blk);
      flip(els, () => { if (ref && ref.parentElement === zone) zone.insertBefore(blk, ref); else zone.appendChild(blk); });
      anchor = [x, y];
      return true;
    },
  };
}
