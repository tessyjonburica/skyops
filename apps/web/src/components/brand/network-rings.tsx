import { AIRPORTS } from '@/lib/airports';

/*
 * The network drawn as an adire cloth. Every airport sits at its true bearing from Lagos; the
 * distance scale is squeezed further out so that Dubai fits on the same cloth as Accra.
 */
const SCALE: Array<[km: number, r: number]> = [
  [0, 0],
  [250, 150],
  [500, 262],
  [1000, 372],
  [6000, 470],
];

const rad = (deg: number) => (deg * Math.PI) / 180;
const fix = (n: number) => Number(n.toFixed(1));

function radiusOf(km: number): number {
  const i = Math.max(
    1,
    SCALE.findIndex(([k]) => k >= km),
  );
  const [k0, r0] = SCALE[i - 1]!;
  const [k1, r1] = SCALE[i]!;
  return r0 + ((km - k0) / (k1 - k0)) * (r1 - r0);
}

const HUB = AIRPORTS.find((a) => a.iata === 'LOS')!;

/** Great-circle distance and first bearing from Lagos, as a point on the drawing. */
function place(a: { lat: number; lon: number }) {
  const [p1, p2, dl] = [rad(HUB.lat), rad(a.lat), rad(a.lon - HUB.lon)];
  const cos = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl);
  const r = radiusOf(6371 * Math.acos(Math.min(1, cos)));
  const bearing = Math.atan2(
    Math.sin(dl) * Math.cos(p2),
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl),
  );
  return {
    x: r * Math.sin(bearing),
    y: -r * Math.cos(bearing),
    bearing: (bearing * 180) / Math.PI,
  };
}

/** Hand-dyed marks are never quite even: a small, fixed wobble per mark. */
const wobble = (i: number, amount: number) => Math.sin(i * 12.9898) * amount;

function Band({
  count,
  r,
  children,
}: {
  count: number;
  r: number;
  children: (i: number) => React.ReactNode;
}) {
  return Array.from({ length: count }, (_, i) => (
    <g
      key={i}
      transform={`rotate(${fix((i * 360) / count + wobble(i, 0.7))}) translate(0 ${fix(-r + wobble(i + 7, 1.6))})`}
    >
      {children(i)}
    </g>
  ));
}

/** The cloth alone: rings, dots, teeth and leaves around Lagos. */
function Cloth() {
  return (
    <g className="fill-brand-dye stroke-brand-dye" strokeWidth="0">
      <g fill="none" strokeWidth="3">
        <circle r="66" />
        <circle r="150" strokeWidth="5" />
        <circle r="162" strokeWidth="1.5" />
        <circle r="262" strokeWidth="5" />
        <circle r="274" strokeWidth="1.5" />
        <circle r="372" strokeWidth="5" />
        <circle r="470" strokeWidth="8" />
        <circle r="486" strokeWidth="2" />
      </g>
      <Band count={16} r={84}>
        {() => <circle r="5" />}
      </Band>
      <Band count={24} r={104}>
        {() => <path d="M-7 0 0 -34 7 0z" />}
      </Band>
      <Band count={60} r={178}>
        {() => <circle r="3.4" />}
      </Band>
      <Band count={36} r={194}>
        {() => <path d="M0 0c13-14 13-38 0-54-13 16-13 40 0 54z" />}
      </Band>
      <Band count={72} r={290}>
        {(i) => <circle r={i % 2 ? 5.5 : 3} />}
      </Band>
      <Band count={90} r={306}>
        {() => <path d="M-2.4 0h4.8v-48h-4.8z" />}
      </Band>
      <Band count={48} r={386}>
        {() => <path d="M-19 0 0 -36 19 0z" />}
      </Band>
      <Band count={96} r={446}>
        {() => <circle r="4" />}
      </Band>
      <Band count={120} r={500}>
        {() => <path d="M-3 0h6v-22h-6z" />}
      </Band>
    </g>
  );
}

const PLANE =
  'M0-13c1.6 0 2.4 2 2.4 4v5L13 3v3L2.4 3.2V9L6 12v2l-6-1.5L-6 14v-2l3.6-3V3.2L-13 6V3L-2.4-4v-5c0-2 .8-4 2.4-4z';

/** Which side of its dot a label goes, so none sits on a neighbour's line. */
const LABEL_LEFT = new Set(['ACC', 'KAN']);

export function NetworkRings({ className }: { className?: string }) {
  const cities = AIRPORTS.filter((a) => a.iata !== 'LOS').map((a) => ({ ...a, ...place(a) }));
  return (
    <svg
      viewBox="-530 -530 1060 1060"
      role="img"
      aria-label={`The SkyOps Air network from Lagos: ${cities.map((c) => c.city).join(', ')}`}
      className={className}
    >
      <Cloth />
      <g className="stroke-white" strokeWidth="2.5" fill="none">
        {cities.map((c) => (
          <path key={c.iata} d={`M0 0L${fix(c.x)} ${fix(c.y)}`} />
        ))}
      </g>
      {cities.map((c, i) => {
        const along = [0.62, 0.55, 0.74, 0.6, 0.5, 0.86][i] ?? 0.6;
        return (
          <path
            key={c.iata}
            d={PLANE}
            className="fill-brand-sunrise stroke-brand-indigo"
            strokeWidth="5"
            paintOrder="stroke"
            transform={`translate(${fix(c.x * along)} ${fix(c.y * along)}) rotate(${fix(c.bearing)}) scale(1.5)`}
          />
        );
      })}
      <g
        className="fill-white stroke-brand-indigo"
        strokeWidth="9"
        paintOrder="stroke"
        fontSize="25"
      >
        {cities.map((c) => (
          <g key={c.iata} transform={`translate(${fix(c.x)} ${fix(c.y)})`}>
            <circle r="8" />
            <text
              x={LABEL_LEFT.has(c.iata) ? -18 : 18}
              y="9"
              textAnchor={LABEL_LEFT.has(c.iata) ? 'end' : 'start'}
              fontWeight="700"
            >
              {c.city}
            </text>
          </g>
        ))}
        <circle r="13" />
        <text y="48" textAnchor="middle" fontWeight="700" fontSize="30">
          Lagos
        </text>
      </g>
    </svg>
  );
}

/** The cloth as a quiet crop for page headers. Decoration only. */
export function RingPattern({ className }: { className?: string }) {
  return (
    <svg viewBox="-530 -530 1060 1060" aria-hidden className={className}>
      <Cloth />
    </svg>
  );
}
