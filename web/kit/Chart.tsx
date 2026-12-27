// Lines or bars over time, in the data colors of Astryx. The numbers are also in a table for people who cannot see the picture.
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Text as Drawn, Tooltip, XAxis, YAxis } from 'recharts';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { StopIcon } from '@heroicons/react/24/solid';

// The first four are the ones that charts and maps share. The others are for a race of more than four.
const COLORS = ['blue', 'orange', 'purple', 'teal', 'pink', 'green', 'indigo', 'brown', 'cyan', 'red'] as const;
const ink = (i: number) => `var(--color-data-categorical-${COLORS[i % COLORS.length]})`;
const tick = { fontSize: 12, fill: 'var(--color-text-secondary)' };

export interface ChartSeries { key: string; label: string }
export interface ChartProps {
  /** What the picture shows, in words. */
  label: string;
  /** Rows with "at" for the bottom axis and one number for each series. */
  rows: { at: string; [key: string]: string | number }[];
  series: ChartSeries[];
  /** "rank": who is first, second, third at each moment. Give the places as numbers, 1 for the first; the name stands at the end of its line. */
  kind?: 'line' | 'bar' | 'rank';
  /** One series to look at. The others step back. */
  focus?: string;
  /** The numbers in words, for the box that follows the pointer: 1200 -> "1.2k". */
  say?: (n: number) => string;
  height?: number;
}

function Hover({ active, payload, label, say = String }: { say?: (n: number) => string; active?: boolean; label?: string | number; payload?: readonly { name?: string | number; value?: unknown }[] }) {
  if (!active || !payload?.length) return null;
  return (
    <Card padding={3} elevation="med">
      <VStack gap={1}>
        <Text type="supporting" color="secondary">{label}</Text>
        {payload.map((p) => <Text key={p.name} type="supporting" hasTabularNumbers>{p.name}: {typeof p.value === 'number' ? say(p.value) : String(p.value)}</Text>)}
      </VStack>
    </Card>
  );
}

/** The name at the end of a line in a race. Recharts calls it for every point. */
function EndName({ x, y, index, last, name, isDim }: { x?: number | string; y?: number | string; index?: number; last: number; name: string; isDim: boolean }) {
  if (index !== last) return null;
  return <Drawn x={Number(x) + 14} y={Number(y)} verticalAnchor="middle" fontSize={13} fill={isDim ? 'var(--color-text-secondary)' : 'var(--color-text-primary)'} stroke="none" fillOpacity={isDim ? 0.5 : 1}>{name}</Drawn>;
}

/** A line without axes, for a row in a table or a card. Always put the number next to it. */
export function Spark({ label, values, color = 0, height = 32, width = 110 }: { label: string; values: number[]; color?: number; height?: number; width?: number | `${number}%` }) {
  const low = Math.min(...values), high = Math.max(...values);
  return (
    <HStack role="img" aria-label={label}>
      <ResponsiveContainer width={width} height={height}>
        <LineChart data={values.map((n, at) => ({ at, n }))} margin={{ top: 3, right: 3, bottom: 3, left: 3 }} accessibilityLayer={false}>
          <YAxis hide domain={low === high ? [low - 1, high + 1] : [low, high]} />
          <Line dataKey="n" stroke={ink(color)} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </HStack>
  );
}

export default function Chart({ label, rows, series, kind = 'line', height = 260, focus, say }: ChartProps) {
  const isRank = kind === 'rank';
  const Frame = kind === 'bar' ? BarChart : LineChart;
  const dim = (key: string) => Boolean(focus) && focus !== key;
  return (
    <VStack gap={3} role="group" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <Frame data={rows} margin={{ top: 8, right: isRank ? 150 : 8, bottom: 0, left: isRank ? 12 : 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={isRank} horizontal={!isRank} stroke="var(--color-border)" />
          <XAxis dataKey="at" tick={tick} tickLine={false} axisLine={false} minTickGap={24} />
          {isRank ? <YAxis hide reversed domain={[0.5, series.length + 0.5]} /> : <YAxis tick={tick} tickLine={false} axisLine={false} width={44} allowDecimals={false} tickFormatter={say} />}
          <Tooltip content={<Hover say={say} />} cursor={{ stroke: 'var(--color-border)', fill: 'var(--color-background-muted)' }} />
          {series.map((s, i) => (kind !== 'bar'
            ? (
              <Line key={s.key} dataKey={s.key} name={s.label} type={isRank ? 'monotone' : 'linear'} stroke={ink(i)} strokeOpacity={dim(s.key) ? 0.2 : 1} strokeWidth={isRank ? 5 : 2} strokeLinecap="round"
                dot={isRank ? { r: 3, fill: ink(i), strokeWidth: 0, fillOpacity: dim(s.key) ? 0.2 : 1 } : false} isAnimationActive={false}
                label={isRank ? <EndName last={rows.length - 1} name={s.label} isDim={dim(s.key)} /> : undefined} />
            )
            : <Bar key={s.key} dataKey={s.key} name={s.label} fill={ink(i)} radius={[4, 4, 0, 0]} isAnimationActive={false} />))}
        </Frame>
      </ResponsiveContainer>
      {series.length > 1 && !isRank && (
        <HStack gap={4} wrap="wrap">
          {series.map((s, i) => <HStack key={s.key} gap={1} vAlign="center"><Icon icon={(p) => <StopIcon {...p} fill={ink(i)} />} size="xsm" /><Text type="supporting" color="secondary">{s.label}</Text></HStack>)}
        </HStack>
      )}
      <VisuallyHidden>
        <Table data={rows} idKey="at" columns={[{ key: 'at', header: 'When' }, ...series.map((s) => ({ key: s.key, header: s.label }))]} />
      </VisuallyHidden>
    </VStack>
  );
}
