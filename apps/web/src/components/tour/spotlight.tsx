'use client';

import { useEffect, useState } from 'react';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 6;
const MEASURE_MS = 200;

/**
 * A ring around the first element with `data-tour={target}`. It follows the element while the page
 * loads, scrolls and changes, scrolls to it once if it is off screen, and never catches clicks.
 */
export function Spotlight({ target }: { target: string }) {
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    let shown = false;
    const measure = () => {
      const el = document.querySelector(`[data-tour="${target}"]`);
      const r = el?.getBoundingClientRect();
      if (!el || !r || r.width === 0) {
        setBox(null);
        return;
      }
      if (!shown) {
        shown = true;
        // Something taller than the screen, such as a list on a phone, is shown from its top.
        const tall = r.height > window.innerHeight * 0.75;
        const middle = tall ? r.top : r.top + r.height / 2;
        if (middle < 0 || middle > window.innerHeight * 0.75) {
          const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({
            block: tall ? 'start' : 'center',
            behavior: calm ? 'auto' : 'smooth',
          });
        }
      }
      setBox((b) =>
        b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height
          ? b
          : { top: r.top, left: r.left, width: r.width, height: r.height },
      );
    };
    const first = setTimeout(measure, 0);
    const timer = setInterval(measure, MEASURE_MS);
    window.addEventListener('scroll', measure, { passive: true, capture: true });
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener('scroll', measure, { capture: true });
      window.removeEventListener('resize', measure);
    };
  }, [target]);

  if (!box) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-40 rounded-xl ring-4 ring-brand-sunrise motion-safe:animate-pulse"
      style={{
        top: box.top - PAD,
        left: box.left - PAD,
        width: box.width + PAD * 2,
        height: box.height + PAD * 2,
      }}
    />
  );
}
