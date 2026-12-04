'use client';

import { useEffect, useRef } from 'react';
import { jerseyById } from './field/jerseys';
import { drawScene } from './field/scene';
import { usePrefs } from './PrefsProvider';

/** Height of the sticky page header in CSS pixels; the scene starts underneath it. */
const HEADER_PX = 56;

/**
 * Fixed full-screen retro football field with two pixel players throwing a ball.
 * Drawn on a tiny canvas and scaled up with nearest-neighbour filtering for crisp pixels.
 * Honors reduced-motion (one still frame) and pauses automatically in background tabs.
 */
export default function FieldBackground({ freezeAt }: { freezeAt?: number } = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { jersey } = usePrefs();
  const teamsRef = useRef(jerseyById(jersey).teams);
  const redraw = useRef<() => void>(() => {});

  // A new jersey choice applies on the next frame; with motion off there is no next frame, so redraw once.
  useEffect(() => {
    teamsRef.current = jerseyById(jersey).teams;
    redraw.current();
  }, [jersey]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduced = freezeAt == null && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let scale = 4;
    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;
    const start = performance.now();

    const size = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      scale = vw < 640 ? 3 : Math.max(3, Math.min(6, Math.floor(vh / 200)));
      w = Math.ceil(vw / scale);
      h = Math.ceil(vh / scale);
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w * scale}px`;
      canvas.style.height = `${h * scale}px`;
      ctx.imageSmoothingEnabled = false;
    };

    const frame = (t: number) => drawScene(ctx, { w, h, top: Math.ceil(HEADER_PX / scale) }, t, teamsRef.current);
    redraw.current = () => {
      if (reduced || freezeAt != null) frame(freezeAt ?? 0.6);
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 1000 / 30) return; // 30 fps is plenty for pixel art
      last = now;
      frame((now - start) / 1000);
    };

    size();
    const onResize = () => {
      size();
      if (reduced || freezeAt != null) frame(freezeAt ?? 0.6);
    };
    window.addEventListener('resize', onResize);

    if (reduced || freezeAt != null) frame(freezeAt ?? 0.6);
    else raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [freezeAt]);

  return <canvas ref={ref} aria-hidden="true" className="field-canvas" />;
}
