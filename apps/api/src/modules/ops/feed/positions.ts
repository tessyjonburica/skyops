import type { LegStatus, PositionView } from '@skyops/domain';
import type { RawPosition } from './opensky-client.js';

/*
 * Positions on the map: real ones (OpenSky or replay) matched to SkyOps flights by callsign, and
 * simulated ones for SkyOps flights in the air with no real match, flown along the great circle
 * on the business clock and labelled "simulated". Pure, so it is tested.
 */

const MIN = 60_000;
const EARTH_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface Point {
  lat: number;
  lon: number;
}

/** Great-circle distance in km. */
export function distanceKm(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, degrees clockwise from north. */
export function bearing(a: Point, b: Point): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** The point a fraction f (0–1) of the way along the great circle from a to b. */
export function interpolate(a: Point, b: Point, f: number): Point {
  const d = distanceKm(a, b) / EARTH_KM;
  if (d === 0) return { ...a };
  const A = Math.sin((1 - f) * d) / Math.sin(d);
  const B = Math.sin(f * d) / Math.sin(d);
  const x =
    A * Math.cos(rad(a.lat)) * Math.cos(rad(a.lon)) +
    B * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon));
  const y =
    A * Math.cos(rad(a.lat)) * Math.sin(rad(a.lon)) +
    B * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon));
  const z = A * Math.sin(rad(a.lat)) + B * Math.sin(rad(b.lat));
  return {
    lat: deg(Math.atan2(z, Math.sqrt(x * x + y * y))),
    lon: deg(Math.atan2(y, x)),
  };
}

/** A SkyOps leg as the map needs it. */
export interface MapLeg {
  id: string;
  flightNo: string;
  tail: string | null;
  status: LegStatus;
  origin: Point;
  destination: Point;
  std: Date;
  sta: Date;
  etd: Date | null;
  eta: Date | null;
  atd: Date | null;
}

const AIRBORNE: LegStatus[] = ['DEPARTED', 'AIRBORNE', 'DIVERTED', 'LANDED'];
const CRUISE_M = 11_000;

/** Where a SkyOps flight would be now, flying its estimated times along the great circle. */
export function simulatedPosition(leg: MapLeg, now: Date): PositionView | null {
  if (!AIRBORNE.includes(leg.status)) return null;
  const dep = (leg.atd ?? leg.etd ?? leg.std).getTime();
  const block = leg.sta.getTime() - leg.std.getTime();
  const arr = leg.atd
    ? leg.atd.getTime() + block
    : (leg.eta ?? leg.sta).getTime();
  const span = arr - dep;
  if (span <= 0) return null;
  const f = Math.min(1, Math.max(0, (now.getTime() - dep) / span));
  const p = interpolate(leg.origin, leg.destination, f);
  const ahead = interpolate(leg.origin, leg.destination, Math.min(1, f + 0.01));
  const km = distanceKm(leg.origin, leg.destination);
  // Climb over the first 20 minutes, descend over the last 25.
  const fromDep = (now.getTime() - dep) / MIN;
  const toArr = (arr - now.getTime()) / MIN;
  const altitude = Math.max(
    0,
    Math.min(CRUISE_M, (fromDep / 20) * CRUISE_M, (toArr / 25) * CRUISE_M),
  );
  return {
    icao24: `sim-${leg.tail ?? leg.flightNo}`.toLowerCase(),
    callsign: leg.flightNo,
    lat: p.lat,
    lon: p.lon,
    altitudeM: Math.round(altitude),
    speedMs: Math.round(((km * 1000) / (span / 1000)) * 10) / 10,
    heading: Math.round(bearing(p, f < 1 ? ahead : leg.destination)),
    onGround: altitude === 0,
    observedAt: now.toISOString(),
    source: 'simulated',
    legId: leg.id,
    flightNo: leg.flightNo,
  };
}

/**
 * The SkyOps flight a real callsign belongs to: the airborne leg whose flight number matches,
 * as "SKO123" or by number under the mirrored carrier's prefix ("APK123").
 */
export function matchLeg(
  callsign: string | null,
  legs: MapLeg[],
): MapLeg | null {
  if (!callsign) return null;
  const m = /^(SKO|APK)0*(\d{1,4})[A-Z]?$/.exec(callsign.trim().toUpperCase());
  if (!m) return null;
  const number = Number(m[2]);
  return (
    legs.find(
      (l) =>
        AIRBORNE.includes(l.status) &&
        Number(l.flightNo.replace(/^\D+/, '')) === number,
    ) ?? null
  );
}

/** Everything on the map: real positions (matched where possible), then simulated SkyOps flights. */
export function mapPositions(
  real: RawPosition[],
  source: 'opensky' | 'replay',
  legs: MapLeg[],
  now: Date,
): PositionView[] {
  const matched = new Set<string>();
  const out: PositionView[] = real.map((p) => {
    const leg = matchLeg(p.callsign, legs);
    if (leg) matched.add(leg.id);
    return {
      icao24: p.icao24,
      callsign: p.callsign,
      lat: p.lat,
      lon: p.lon,
      altitudeM: p.altitudeM,
      speedMs: p.speedMs,
      heading: p.heading,
      onGround: p.onGround,
      observedAt: p.observedAt.toISOString(),
      source,
      legId: leg?.id ?? null,
      flightNo: leg?.flightNo ?? null,
    };
  });
  for (const leg of legs) {
    if (matched.has(leg.id)) continue;
    const sim = simulatedPosition(leg, now);
    if (sim) out.push(sim);
  }
  return out;
}

/** Approach and landing allowance added to the straight-line time to go. */
export const APPROACH_MIN = 8;
/** Only a new estimate this much later than the current one counts as a detected delay. */
export const DETECT_THRESHOLD_MIN = 10;

/**
 * Delay detection from a live position: time to go at the current ground speed, plus an
 * approach allowance, against the flight's current estimate. Returns the new arrival estimate
 * when it is at least DETECT_THRESHOLD_MIN later, else null.
 */
export function detectArrivalDelay(
  leg: MapLeg,
  position: Pick<PositionView, 'lat' | 'lon' | 'speedMs' | 'onGround'>,
  now: Date,
): Date | null {
  if (leg.status !== 'AIRBORNE' || position.onGround) return null;
  const speed = position.speedMs ?? 0;
  if (speed < 50) return null; // Too slow to trust (or on approach).
  const km = distanceKm(position, leg.destination);
  const toGo = ((km * 1000) / speed) * 1000 + APPROACH_MIN * MIN;
  const estimate = new Date(now.getTime() + toGo);
  const current = leg.eta ?? leg.sta;
  return estimate.getTime() - current.getTime() >= DETECT_THRESHOLD_MIN * MIN
    ? estimate
    : null;
}
