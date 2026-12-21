'use client';

import dynamic from 'next/dynamic';

/** MapLibre needs the browser (WebGL), so the map loads on the client only. */
export const OpsMapLazy = dynamic(() => import('./ops-map').then((m) => m.OpsMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-ops-muted">
      Loading map…
    </div>
  ),
});
