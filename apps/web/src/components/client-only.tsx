'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;

/** For parts that read sessionStorage on first render: shows the fallback until in the browser. */
export function ClientOnly({
  fallback,
  children,
}: {
  fallback: React.ReactNode;
  children: React.ReactNode;
}) {
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return inBrowser ? children : fallback;
}
