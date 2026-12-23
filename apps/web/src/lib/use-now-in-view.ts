'use client';

import { useCallback, useRef } from 'react';

/**
 * Ref for a timeline that scrolls sideways: the first time "now" is known, it scrolls there, so a
 * phone opens on the current hour and not on midnight. `nowLeft` is a percentage of the day.
 */
export function useNowInView(nowLeft: number | null) {
  const done = useRef(false);
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el || nowLeft === null || done.current) return;
      done.current = true;
      if (nowLeft <= 0 || nowLeft >= 100) return;
      el.scrollLeft = (el.scrollWidth * nowLeft) / 100 - el.clientWidth / 4;
    },
    [nowLeft],
  );
}
