'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import type { DateStripDay } from '@/lib/api/types';
import { formatDay, formatMoney } from '@/lib/format';

/** Seven days around the searched date with the cheapest fare on each; click to move the search. */
export function DateStrip({
  days,
  selected,
  hrefFor,
  label,
}: {
  days: DateStripDay[];
  selected: string;
  hrefFor: (date: string) => string;
  label: string;
}) {
  const navRef = useRef<HTMLElement>(null);
  const selectedRef = useRef<HTMLSpanElement>(null);
  // On narrow screens, centre the searched day in the strip (horizontally only, never the page).
  useEffect(() => {
    const nav = navRef.current;
    const day = selectedRef.current;
    if (!nav || !day) return;
    const centre = () => {
      nav.scrollLeft = day.offsetLeft - (nav.clientWidth - day.offsetWidth) / 2;
    };
    centre();
    // Styles and fonts can land after the first paint; centre again when the strip's size settles.
    const observer = new ResizeObserver(centre);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [selected]);

  return (
    <nav ref={navRef} aria-label={label} className="relative -mx-1 overflow-x-auto">
      <ol className="grid min-w-[44rem] grid-cols-7 gap-2 px-1">
        {days.map((d) => {
          const isSelected = d.date === selected;
          const content = (
            <>
              <span className="block text-xs">{formatDay(d.date)}</span>
              <span className="mt-0.5 block figure text-base">
                {d.cheapestMinor === null ? '—' : formatMoney(d.cheapestMinor)}
              </span>
            </>
          );
          const base = 'block rounded-xl border px-3 py-2.5 text-center transition-colors';
          return (
            <li key={d.date}>
              {isSelected ? (
                <span
                  ref={selectedRef}
                  aria-current="date"
                  className={`${base} border-brand-indigo bg-brand-indigo text-white`}
                >
                  {content}
                </span>
              ) : (
                <Link
                  href={hrefFor(d.date)}
                  scroll={false}
                  className={`${base} border-brand-navy/10 bg-white hover:border-brand-sky ${
                    d.cheapestMinor === null ? 'text-light-text/60' : 'text-light-text'
                  }`}
                  aria-label={`${formatDay(d.date, { weekday: 'long', month: 'long' })}: ${
                    d.cheapestMinor === null ? 'no fares' : `from ${formatMoney(d.cheapestMinor)}`
                  }`}
                >
                  {content}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
