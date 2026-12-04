'use client';

import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import type { ValuePoint } from '@/lib/players/series';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** FantasyCalc value over time. The readout under the chart follows the dot you hover or tap. */
export default function ValueChart({ points }: { points: ValuePoint[] }) {
  const [i, setI] = useState<number | null>(null);
  const shown = points[i ?? points.length - 1];
  return (
    <div className="border-[3px] border-ink bg-white p-2">
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={points} margin={{ top: 10, right: 16, bottom: 4, left: 4 }}
          onMouseMove={(s: any) => { const n = Number(s?.activeIndex); if (Number.isFinite(n)) setI(n); }} onMouseLeave={() => setI(null)}>
          <CartesianGrid stroke="#1d2b53" strokeDasharray="2 4" opacity={0.25} />
          <XAxis dataKey="at" tickFormatter={day} minTickGap={40} stroke="#14121f" tick={{ fontFamily: 'VT323, monospace', fontSize: 16, fill: '#14121f' }} />
          <YAxis domain={['auto', 'auto']} width={48} stroke="#14121f" tick={{ fontFamily: 'VT323, monospace', fontSize: 16, fill: '#14121f' }} />
          <Line type="stepAfter" dataKey="value" stroke="#d6003f" strokeWidth={3} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
      <div className="border-t-[3px] border-ink px-2 py-1 text-base" aria-live="polite">
        {shown ? <>{day(shown.at)}: value <span className="font-medium">{shown.value}</span></> : null}
      </div>
    </div>
  );
}
