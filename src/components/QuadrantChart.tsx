'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, XAxis, YAxis, ZAxis,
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
  { key: 'buy', label: 'Buy', tags: ['strong_buy', 'buy'], color: '#0b8a3c' },
  { key: 'sell', label: 'Sell', tags: ['strong_sell', 'sell'], color: '#d6003f' },
  { key: 'core', label: 'Elite core', tags: ['elite_core'], color: '#4a3fc8' },
  { key: 'other', label: 'Hold / fade', tags: ['hold', 'fade'], color: '#7a6f8f' },
];

/** Production percentile (x) against market value percentile (y). Click a dot to open that player. */
export default function QuadrantChart({ points, baseQuery, selected, onSelect }: { points: ChartPoint[]; baseQuery: string; selected: string | null; onSelect?: (id: string) => void }) {
  const router = useRouter();
  const [hover, setHover] = useState<ChartPoint | null>(null);
  const byId = new Map(points.map((p) => [p.id, p]));
  const shown = hover ?? (selected ? byId.get(selected) ?? null : null);
  const open = (id: string) => onSelect ? onSelect(id) : router.push(`/explore?${baseQuery}${baseQuery ? '&' : ''}player=${encodeURIComponent(id)}`, { scroll: false });

  return (
    <div className="border-[3px] border-ink bg-white p-2">
      <div className="relative">
        <span className="pointer-events-none absolute left-14 top-2 z-10 font-pixel text-[0.5rem] uppercase text-red-600">Sell high</span>
        <span className="pointer-events-none absolute bottom-12 right-6 z-10 font-pixel text-[0.5rem] uppercase text-emerald-600">Buy low</span>
        <ResponsiveContainer width="100%" height={380}>
          <ScatterChart margin={{ top: 10, right: 16, bottom: 24, left: 4 }}>
            <CartesianGrid stroke="#1d2b53" strokeDasharray="2 4" opacity={0.25} />
            <XAxis stroke="#14121f" tick={{ fontFamily: 'VT323, monospace', fontSize: 16, fill: '#14121f' }} type="number" dataKey="x" domain={[0, 100]} name="Production" tickCount={6}
              label={{ value: 'Production percentile →', position: 'insideBottom', offset: -12, fontSize: 16, fontFamily: 'VT323, monospace', fill: '#14121f' }} />
            <YAxis stroke="#14121f" tick={{ fontFamily: 'VT323, monospace', fontSize: 16, fill: '#14121f' }} type="number" dataKey="y" domain={[0, 100]} name="Market value" tickCount={6}
              label={{ value: 'Market value percentile →', angle: -90, position: 'insideLeft', fontSize: 16, fontFamily: 'VT323, monospace', fill: '#14121f' }} />
            <ZAxis range={[50, 50]} />
            <ReferenceLine x={50} stroke="#14121f" strokeDasharray="4 4" />
            <ReferenceLine y={50} stroke="#14121f" strokeDasharray="4 4" />
            {GROUPS.map((g) => (
              <Scatter
                key={g.key}
                name={g.label}
                data={points.filter((p) => g.tags.includes(p.tag))}
                fill={g.color}
                fillOpacity={1}
                shape={(props: any) => {
                  const p = byId.get(props.id ?? props.payload?.id);
                  if (!p) return <g />;
                  return (
                    <g style={{ cursor: 'pointer' }} data-pid={p.id}
                      onPointerEnter={() => setHover(p)} onPointerLeave={() => setHover(null)}
                      onClick={() => { setHover(p); open(p.id); }}>
                      <rect x={props.cx - 12} y={props.cy - 12} width={24} height={24} fill="transparent" />
                      <rect x={props.cx - 5} y={props.cy - 5} width={10} height={10} fill={g.color} />
                    </g>
                  );
                }}
                isAnimationActive={false}
              />
            ))}
            <Scatter
              name="Selected"
              data={points.filter((p) => p.id === selected)}
              fill="#ffec27"
              stroke="#14121f"
              strokeWidth={3}
              shape={(props: any) => <rect x={props.cx - 7} y={props.cy - 7} width={14} height={14} fill="#ffec27" stroke="#14121f" strokeWidth={3} style={{ pointerEvents: 'none' }} />}
              tooltipType="none"
              legendType="none"
              isAnimationActive={false}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="min-h-[2.75rem] border-t-[3px] border-ink px-2 py-1 text-base" aria-live="polite" data-testid="chart-readout">
        {shown ? (<><span className="font-medium">{shown.name} · {shown.pos}</span> — Production {Math.round(shown.x)} · Value {Math.round(shown.y)}</>) : 'Tap a dot to see the player.'}
      </div>
      <div className="flex flex-wrap gap-3 px-2 pb-1 text-base">
        {GROUPS.map((g) => (
          <span key={g.key} className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 border-2 border-ink" style={{ background: g.color }} />
            {g.label}
          </span>
        ))}
      </div>
    </div>
  );
}
