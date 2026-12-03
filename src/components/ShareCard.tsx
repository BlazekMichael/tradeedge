'use client';

import { useEffect, useRef, useState } from 'react';
import { drawTradeCard, type CardData } from './share/card';

/** A pixel-style picture of a trade idea. Drawn in the browser, so nothing leaves the page until you share it. */
export default function ShareCard({ data }: { data: CardData }) {
  const [open, setOpen] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        await Promise.all([document.fonts.load('8px "Press Start 2P"'), document.fonts.load('16px VT323')]);
      } catch {
        /* fall back to the monospace stack */
      }
      if (!cancelled && ref.current) drawTradeCard(ref.current, data, 3);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, data]);

  const blob = () => new Promise<Blob | null>((res) => (ref.current ? ref.current.toBlob(res, 'image/png') : res(null)));

  useEffect(() => {
    try {
      const probe = new File([''], 'x.png', { type: 'image/png' });
      setCanShare(typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [probe] }));
    } catch {
      setCanShare(false);
    }
  }, []);

  const download = async () => {
    const b = await blob();
    if (!b) return;
    const url = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tradeedge-trade.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const share = async () => {
    const b = await blob();
    if (!b) return;
    try {
      await navigator.share({ files: [new File([b], 'tradeedge-trade.png', { type: 'image/png' })], text: 'A trade idea from TradeEdge' });
    } catch {
      /* the share sheet was closed */
    }
  };

  return (
    <div className="mt-2">
      <button type="button" className="pixel-btn-ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? 'Hide card' : 'Share card'}
      </button>
      {open && (
        <div className="mt-3">
          <canvas ref={ref} className="max-w-full border-[3px] border-ink" style={{ width: 320, imageRendering: 'pixelated' }} aria-label="Trade card preview" />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="pixel-btn" onClick={download}>Download PNG</button>
            {canShare && <button type="button" className="pixel-btn-ghost" onClick={share}>Share...</button>}
          </div>
        </div>
      )}
    </div>
  );
}
