'use client';

import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibre, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { colors } from '@skyops/ui/tokens';
import type { Position } from '@/lib/api/types';

/** OpenFreeMap's dark style: free OpenStreetMap vector tiles, attribution shown on the map. */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
/** Copied into public/ by scripts/copy-maplibre-worker.mjs (the bundler does not emit it). */
const WORKER_URL = '/maplibre/maplibre-gl-worker.mjs';

/** The SkyOps network's airports, for labels on the map. */
export const MAP_AIRPORTS: Array<{ iata: string; lat: number; lon: number }> = [
  { iata: 'LOS', lat: 6.5774, lon: 3.3212 },
  { iata: 'ABV', lat: 9.0068, lon: 7.2632 },
  { iata: 'PHC', lat: 5.0155, lon: 6.9496 },
  { iata: 'KAN', lat: 12.0476, lon: 8.5246 },
  { iata: 'ENU', lat: 6.4743, lon: 7.562 },
  { iata: 'ACC', lat: 5.6052, lon: -0.1668 },
];

const PLANE_PATH =
  'M12 2c.8 0 1.5.7 1.5 1.5V9l7.5 4.5v2L13.5 13v5l2.5 2v1.5L12 20.5 8 21.5V20l2.5-2v-5L3 15.5v-2L10.5 9V3.5C10.5 2.7 11.2 2 12 2z';

function colourOf(p: Position): string {
  if (p.legId) return colors.brand.sunrise; // SkyOps flight (real or simulated)
  if (p.source === 'opensky') return colors.status.airborne;
  return colors.ops.muted; // replay traffic
}

function planeEl(p: Position, selected: boolean): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'ops-plane';
  el.style.cssText =
    'background:none;border:0;padding:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;';
  el.innerHTML = `
    <svg width="${selected ? 26 : 20}" height="${selected ? 26 : 20}" viewBox="0 0 24 24" aria-hidden="true"
      style="transform:rotate(${p.heading ?? 0}deg);filter:drop-shadow(0 0 2px #000)">
      <path d="${PLANE_PATH}" fill="${colourOf(p)}" stroke="${selected ? colors.ops.text : 'none'}" stroke-width="1"/>
    </svg>`;
  if (p.legId || selected) {
    const label = document.createElement('span');
    label.textContent = `${p.flightNo ?? p.callsign ?? ''}${p.source === 'simulated' ? ' · SIM' : ''}`;
    label.style.cssText = `font:600 10px 'JetBrains Mono Variable',monospace;color:${colors.ops.text};background:${colors.ops.surface}cc;padding:0 3px;border-radius:3px;margin-top:1px;white-space:nowrap`;
    el.appendChild(label);
  }
  el.setAttribute(
    'aria-label',
    `${p.flightNo ?? p.callsign ?? p.icao24}, ${p.source === 'simulated' ? 'simulated' : p.source}`,
  );
  return el;
}

/**
 * The live map: OpenSky (or replay) traffic around Lagos plus SkyOps's own flights, matched by
 * callsign or simulated from the schedule (labelled SIM). Clicking a SkyOps flight selects it.
 */
export function OpsMap({
  positions,
  selectedLegId,
  onSelectLeg,
}: {
  positions: Position[];
  selectedLegId: string | null;
  onSelectLeg: (legId: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const onSelect = useRef(onSelectLeg);
  useEffect(() => {
    onSelect.current = onSelectLeg;
  }, [onSelectLeg]);

  useEffect(() => {
    if (!container.current) return;
    maplibregl.setWorkerUrl(new URL(WORKER_URL, window.location.origin).href);
    const m = new maplibregl.Map({
      container: container.current,
      style: STYLE_URL,
      center: [4.6, 7.4],
      zoom: 5.4,
      attributionControl: { compact: true },
    });
    // Tiles unreachable (offline, blocked): fall back to a plain dark map so aircraft still show.
    let fellBack = false;
    m.on('error', () => {
      if (fellBack || m.isStyleLoaded()) return;
      fellBack = true;
      m.setStyle({
        version: 8,
        sources: {},
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': colors.ops.bg } },
        ],
      });
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    for (const a of MAP_AIRPORTS) {
      const el = document.createElement('div');
      el.textContent = a.iata;
      el.style.cssText = `font:600 11px 'JetBrains Mono Variable',monospace;color:${colors.ops.muted};border:1px solid ${colors.ops.border};background:${colors.ops.bg}cc;padding:0 4px;border-radius:4px`;
      new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 4] })
        .setLngLat([a.lon, a.lat])
        .addTo(m);
    }
    map.current = m;
    const current = markers.current;
    return () => {
      current.clear();
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    for (const p of positions) {
      const key = `${p.source}:${p.icao24}`;
      seen.add(key);
      markers.current.get(key)?.remove();
      const el = planeEl(p, p.legId !== null && p.legId === selectedLegId);
      if (p.legId) {
        const legId = p.legId;
        el.addEventListener('click', () => onSelect.current(legId));
      }
      markers.current.set(
        key,
        new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(m),
      );
    }
    for (const [key, marker] of markers.current) {
      if (!seen.has(key)) {
        marker.remove();
        markers.current.delete(key);
      }
    }
  }, [positions, selectedLegId]);

  // MapLibre's CSS makes its container position: relative, so size it from a wrapper.
  return (
    <div className="absolute inset-0">
      <div
        ref={container}
        className="h-full w-full"
        role="region"
        aria-label="Live map around Lagos"
      />
    </div>
  );
}
