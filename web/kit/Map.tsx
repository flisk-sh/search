// One thing in the middle, what it leads to around it, and a line to each. Pick one and it moves to the middle, so a way through
// never has to end. Every point is an Astryx button. This is the one file that may put things at a place and draw a line
// (docs/adr/0002-only-astryx.md), because Astryx has no component for it. Show the same points as a list next to it.
import { useLayoutEffect, useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { place, type Sized, type Spot } from './place.ts';

const COLORS = ['blue', 'orange', 'purple', 'teal'] as const;
export interface MapPoint {
  id: string;
  label: string;
  /** How many things are behind it. */
  count?: number;
  /** The group it belongs to, 0 to 3. The words must say it too. */
  group?: number;
  /** The way back to the point before. Drawn with a dashed line. */
  isBack?: boolean;
  /** The next level, shown smaller. Left out on a narrow screen. */
  next?: MapPoint[];
}
export interface MapProps { label: string; mid: MapPoint; around: MapPoint[]; onPick: (id: string) => void }

const ink = (group?: number) => (group === undefined ? 'var(--color-text-secondary)' : `var(--color-data-categorical-${COLORS[group % COLORS.length]})`);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Fills its parent. */
function PointMap({ label, mid, around, onPick }: MapProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [spots, setSpots] = useState<Spot[]>([]);
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)');
  const isNarrow = size.w < 620;
  const outer = isNarrow ? [] : around.flatMap((p) => (p.next ?? []).map((n) => ({ ...n, from: p.id })));
  const all = [{ ...mid, level: 0, from: '' }, ...around.map((p) => ({ ...p, level: 1, from: mid.id })), ...outer.map((p) => ({ ...p, level: 2 }))];
  const key = all.map((p) => p.id + p.label).join('|');

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || !size.w) return;
    const lay = () => {
      const of = new Map([...el.querySelectorAll<HTMLElement>('[data-point]')].map((e) => [e.dataset.point ?? '', e]));
      const sized = (p: MapPoint): Sized => ({ id: p.id, w: of.get(p.id)?.offsetWidth ?? 0, h: of.get(p.id)?.offsetHeight ?? 0, next: p.next?.filter((n) => of.has(n.id)).map(sized) });
      setSpots(place(sized({ ...mid, next: undefined }), around.map(sized), size.w, size.h));
    };
    lay();
    let isOn = true;
    // The typeface can arrive later and is wider or narrower.
    void document.fonts?.ready.then(() => { if (isOn) lay(); });
    return () => { isOn = false; };
  }, [key, size, mid, around]);

  const at = new Map(spots.map((s) => [s.id, s]));
  const center = { x: size.w / 2, y: size.h / 2 };
  const move = isStill ? undefined : 'transform 450ms cubic-bezier(0.22, 1, 0.36, 1), opacity 250ms';
  return (
    <div ref={frame} role="group" aria-label={label} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <svg width={size.w} height={size.h} aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
        {all.slice(1).map((p) => {
          const a = at.get(p.from), b = at.get(p.id);
          return a && b && (
            <line key={p.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={ink(p.group)} strokeOpacity={0.55}
              strokeWidth={p.level === 2 ? 1 : Math.min(8, 1.5 + Math.sqrt(p.count ?? 0) * 0.45)} strokeDasharray={p.isBack ? '5 6' : undefined} />
          );
        })}
      </svg>
      {all.map((p) => {
        const s = at.get(p.id);
        const { x, y } = s ?? center;
        const text = short(p.label, p.level === 2 ? 24 : isNarrow ? 18 : 30);
        const said = p.isBack ? `Back to ${p.label}` : p.count ? `${p.label}, ${p.count}` : p.label;
        return (
          <div key={p.id} data-point={p.id} style={{ position: 'absolute', left: 0, top: 0, zIndex: p.level ? 1 : 2, opacity: s ? 1 : 0, transform: `translate(${x}px, ${y}px) translate(-50%, -50%)`, transition: move, background: 'var(--color-background-surface)', borderRadius: 'var(--radius-element)' }}>
            <Button label={said} tooltip={text === p.label ? undefined : p.label} size={p.level === 0 ? 'lg' : p.level === 1 ? 'md' : 'sm'} variant={p.level === 0 ? 'primary' : p.level === 1 ? 'secondary' : 'ghost'}
              endContent={p.level && p.count ? <Badge label={String(p.count)} variant={p.group === undefined ? 'neutral' : COLORS[p.group % COLORS.length]} /> : undefined}
              onClick={() => { if (p.level) onPick(p.id); }}>{text}</Button>
          </div>
        );
      })}
    </div>
  );
}

export { PointMap as Map };
