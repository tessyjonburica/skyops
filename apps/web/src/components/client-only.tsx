'use client';

import { useHydrated } from '@/lib/use-hydrated';

/** For parts that read sessionStorage on first render: shows the fallback until in the browser. */
export function ClientOnly({
  fallback,
  children,
}: {
  fallback: React.ReactNode;
  children: React.ReactNode;
}) {
  return useHydrated() ? children : fallback;
}
