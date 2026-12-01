'use client';

import { useRouter } from 'next/navigation';
import {
  CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';

export interface ChartPoint {
  id: string;
  name: string;
  pos: string;
  tag: string;
  x: number; // production percentile
  y: number; // value percentile
}

const GROUPS: Array<{ key: string; label: string; tags: string[]; color: string }> = [
  { key: 'buy', label: 'Buy', tags: ['strong_buy', 'buy'], color: '#059669' },
  { key: 'sell', label: 'Sell', tags: ['strong_sell', 'sell'], color: '#dc2626' },
  { key: 'core', label: 'Elite core', tags: ['elite_core'], color: '#4f46e5' },
  { key: 'other', label: 'Hold / fade', tags: ['hold', 'fade'], color: '#a1a1aa' },
];

/** Production percentile (x) against market value percentile (y). Click a dot to open that player. */
export default function QuadrantChart({ points, baseQuery, selected }: { points: ChartPoint[]; baseQuery: string; selected: string | null }) {
  const router = useRouter();
  const open = (id: string) => router.push(`/explore?${baseQuery}${baseQuery ? '&' : ''}player=${encodeURIComponent(id)}`, { scroll: false });

  return (
    <div className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
      <div className="relative">
        <span className="pointer-events-none absolute left-14 top-2 z-10 text-xs font-medium text-red-600/80">Sell high</span>
        <span className="pointer-events-none absolute bottom-12 right-6 z-10 text-xs font-medium text-emerald-600/80">Buy low</span>
        <ResponsiveContainer width="100%" height={380}>
          <ScatterChart margin={{ top: 10, right: 16, bottom: 24, left: 4 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis type="number" dataKey="x" domain={[0, 100]} name="Production" tickCount={6}
              label={{ value: 'Production percentile →', position: 'insideBottom', offset: -12, fontSize: 12 }} />
            <YAxis type="number" dataKey="y" domain={[0, 100]} name="Market value" tickCount={6}
              label={{ value: 'Market value percentile →', angle: -90, position: 'insideLeft', fontSize: 12 }} />
            <ZAxis range={[40, 40]} />
            <ReferenceLine x={50} stroke="#71717a" strokeDasharray="4 4" />
            <ReferenceLine y={50} stroke="#71717a" strokeDasharray="4 4" />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const p = active && payload?.[0]?.payload as ChartPoint | undefined;
                if (!p) return null;
                return (
                  <div className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs shadow dark:border-zinc-700 dark:bg-zinc-900">
                    <div className="font-medium">{p.name} · {p.pos}</div>
                    <div>Production {Math.round(p.x)} · Value {Math.round(p.y)}</div>
                  </div>
                );
              }}
            />
            {GROUPS.map((g) => (
              <Scatter
                key={g.key}
                name={g.label}
                data={points.filter((p) => g.tags.includes(p.tag) && p.id !== selected)}
                fill={g.color}
                fillOpacity={0.75}
                isAnimationActive={false}
                cursor="pointer"
                onClick={(d: any) => open((d?.payload ?? d).id)}
              />
            ))}
            <Scatter
              name="Selected"
              data={points.filter((p) => p.id === selected)}
              fill="#f59e0b"
              stroke="#111827"
              strokeWidth={2}
              shape="circle"
              isAnimationActive={false}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-3 px-2 pb-1 text-xs text-zinc-500">
        {GROUPS.map((g) => (
          <span key={g.key} className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: g.color }} />
            {g.label}
          </span>
        ))}
      </div>
    </div>
  );
}
