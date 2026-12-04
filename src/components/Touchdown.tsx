'use client';

import { useEffect, useState } from 'react';
import { usePrefs } from './PrefsProvider';

const SHOW_MS = 2600;
const PIECES = 36;
const COLORS = ['#ff004d', '#ffec27', '#29adff', '#00e436', '#ffa300', '#fff1e8'];

/** Fixed positions from the index, so nothing random is rendered and the server and browser agree. */
const piece = (i: number) => ({
  left: `${(i * 37) % 100}%`,
  delay: `${((i * 53) % 90) / 100}s`,
  color: COLORS[i % COLORS.length],
  size: 6 + ((i * 7) % 3) * 2,
});

/**
 * "TOUCHDOWN!" banner with pixel confetti. Shows once when the page opens with ?celebrate=..., then removes that
 * parameter so a reload does not repeat it. Click anywhere on it to dismiss.
 */
export default function Touchdown({ title = 'TOUCHDOWN!', sub }: { title?: string; sub?: string }) {
  const [show, setShow] = useState(false);
  const { play } = usePrefs();

  useEffect(() => {
    setShow(true);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('celebrate')) {
        url.searchParams.delete('celebrate');
        window.history.replaceState(null, '', url.pathname + url.search);
      }
    } catch {
      /* leave the address alone */
    }
    const id = window.setTimeout(() => setShow(false), SHOW_MS);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (show) play('touchdown');
    // Play only when the banner first appears; later preference changes must not replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  if (!show) return null;
  return (
    <div className="td-overlay" role="status" aria-live="polite" onClick={() => setShow(false)}>
      <div className="td-confetti" aria-hidden="true">
        {Array.from({ length: PIECES }, (_, i) => {
          const p = piece(i);
          return <span key={i} style={{ left: p.left, animationDelay: p.delay, background: p.color, width: p.size, height: p.size }} />;
        })}
      </div>
      <div className="td-card">
        <div className="td-title">{title}</div>
        {sub && <div className="td-sub">{sub}</div>}
      </div>
    </div>
  );
}
