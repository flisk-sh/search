// Where the points of a <Map> go: a ring around the middle, the next level outside of it, and nothing on top of anything else. Pure.
export interface Spot { id: string; x: number; y: number }
/** One point with the size it has on screen. `next` are the points that it leads to. */
export interface Sized { id: string; w: number; h: number; next?: Sized[] }

const GAP = 14, EDGE = 10;

export function place(mid: Sized, around: Sized[], width: number, height: number): Spot[] {
  const cx = width / 2, cy = height / 2;
  type Box = Spot & { w: number; h: number; isFixed?: boolean };
  const boxes: Box[] = [{ ...mid, x: cx, y: cy, isFixed: true }];
  const isDeep = around.some((p) => p.next?.length);
  around.forEach((p, i) => {
    const turn = Math.PI + 0.3 + (i * 2 * Math.PI) / around.length;
    // Points with more behind them sit closer in, to leave room.
    const far = p.next?.length ? 0.55 : isDeep ? 0.74 : around.length > 7 && i % 2 ? 0.8 : 1;
    boxes.push({ ...p, x: cx + Math.cos(turn) * (cx - p.w / 2 - EDGE) * far, y: cy + Math.sin(turn) * (cy - p.h / 2 - EDGE) * far });
    const fan = Math.min(0.42, (1.6 * Math.PI) / around.length / Math.max(1, p.next?.length ?? 1));
    p.next?.forEach((n, j, all) => {
      const t = turn + (j - (all.length - 1) / 2) * fan;
      boxes.push({ ...n, x: cx + Math.cos(t) * (cx - n.w / 2 - EDGE), y: cy + Math.sin(t) * (cy - n.h / 2 - EDGE) });
    });
  });
  // Push apart what overlaps, along the shorter way, and stay inside.
  for (let round = 0; round < 200; round++) {
    let isMoved = false;
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
      const x = (a.w + b.w) / 2 + GAP - Math.abs(a.x - b.x), y = (a.h + b.h) / 2 + GAP - Math.abs(a.y - b.y);
      if (x <= 0.5 || y <= 0.5) continue;
      isMoved = true;
      const axis = y < x ? 'y' : 'x', step = (Math.min(x, y) / (a.isFixed || b.isFixed ? 1 : 2)) * (b[axis] >= a[axis] ? 1 : -1);
      if (!a.isFixed) a[axis] -= step;
      if (!b.isFixed) b[axis] += step;
    }
    for (const b of boxes) if (!b.isFixed) {
      b.x = Math.max(b.w / 2 + EDGE, Math.min(width - b.w / 2 - EDGE, b.x));
      b.y = Math.max(b.h / 2 + EDGE, Math.min(height - b.h / 2 - EDGE, b.y));
    }
    if (!isMoved) break;
  }
  return boxes.map(({ id, x, y }) => ({ id, x, y }));
}
