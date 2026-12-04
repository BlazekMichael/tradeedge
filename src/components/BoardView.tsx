'use client';

import { useEffect, useState } from 'react';
import { pages, type BoardRow } from '@/lib/board';

/** The stadium scoreboard: league records, flipping to the next page of leagues every few seconds. */
export default function BoardView({ rows }: { rows: BoardRow[] }) {
  const all = pages(rows, 2);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (all.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % all.length), 4000);
    return () => clearInterval(t);
  }, [all.length]);
  const page = all[i % Math.max(all.length, 1)] ?? [];
  return (
    <div className="stadium-board" role="img" aria-label={`League records: ${rows.map((r) => `${r.name} ${r.record}`).join(', ')}`}>
      <div className="stadium-board-head"><span>Scoreboard</span><span>{all.length > 1 ? `${(i % all.length) + 1}/${all.length}` : 'W-L'}</span></div>
      {page.map((r) => (
        <div key={r.name} className="stadium-board-row"><span>{r.name}</span><span>{r.record}</span></div>
      ))}
    </div>
  );
}
