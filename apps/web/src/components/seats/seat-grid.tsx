import { Ban, Check, Clock, X, type LucideIcon } from 'lucide-react';
import type { SeatMap, SeatMapSeat } from '@/lib/api/types';

export type SeatLook = 'open' | 'picked' | 'held' | 'sold' | 'blocked';

/** Status is never colour alone: each look has an icon and a label (shown in the legend too). */
export const SEAT_LOOKS: Record<
  SeatLook,
  { label: string; icon: LucideIcon | null; className: string }
> = {
  open: {
    label: 'Available',
    icon: null,
    className: 'border-brand-sky/50 bg-white text-brand-navy hover:bg-brand-sky/10',
  },
  picked: {
    label: 'Your seat',
    icon: Check,
    className: 'border-brand-sky bg-brand-sky text-white',
  },
  held: {
    label: 'Held by someone else',
    icon: Clock,
    className: 'border-status-delayed/40 bg-status-delayed/10 text-status-delayed',
  },
  sold: {
    label: 'Taken',
    icon: X,
    className: 'border-brand-navy/10 bg-brand-navy/10 text-brand-navy/50',
  },
  blocked: {
    label: 'Not available',
    icon: Ban,
    className: 'border-brand-navy/10 bg-light-bg text-brand-navy/30',
  },
};

export function lookOf(seat: SeatMapSeat, picked: Set<string>): SeatLook {
  if (picked.has(seat.seatNo)) return 'picked';
  switch (seat.status) {
    case 'OPEN':
      return 'open';
    case 'HELD':
      return seat.mine ? 'open' : 'held';
    case 'SOLD':
      return 'sold';
    default:
      return 'blocked';
  }
}

export function SeatLegend() {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm text-light-text/80 lg:grid-cols-1">
      {(Object.keys(SEAT_LOOKS) as SeatLook[]).map((look) => {
        const { label, icon: Icon, className } = SEAT_LOOKS[look];
        return (
          <li key={look} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className={`inline-flex size-5 items-center justify-center rounded border ${className}`}
            >
              {Icon && <Icon className="size-3" />}
            </span>
            {label}
          </li>
        );
      })}
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className="tabular text-[10px] font-semibold text-brand-navy">
          EXIT
        </span>
        Exit row
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span
          aria-hidden
          className="inline-flex size-5 rounded border-2 border-t-[5px] border-brand-sky/60 bg-white"
        />
        Extra legroom
      </li>
    </ul>
  );
}

/** The cabin, front at the top. Clicking an available seat picks it. */
export function SeatGrid({
  map,
  picked,
  onToggle,
  disabled,
}: {
  map: SeatMap;
  picked: Set<string>;
  onToggle: (seatNo: string) => void;
  disabled: boolean;
}) {
  // Seats shrink a little so that a single-aisle cabin fits a phone; wide-bodies still scroll.
  const template = `var(--label) ${map.columns.map((c) => (c ? 'minmax(1.75rem, 2.25rem)' : 'var(--aisle)')).join(' ')} var(--label)`;
  return (
    <div className="overflow-x-auto">
      <div
        role="group"
        aria-label={`Seat map, ${map.flightNo} ${map.origin} to ${map.destination}`}
        className="relative mx-auto grid w-full max-w-max min-w-min gap-1 rounded-t-[8rem] rounded-b-[2.5rem] border border-brand-navy/15 bg-light-bg px-1.5 pt-20 pb-8 [--aisle:0.6rem] [--label:1.5rem] sm:gap-1.5 sm:px-5 sm:[--aisle:1rem] sm:[--label:2rem]"
        style={{ gridTemplateColumns: template }}
      >
        <p className="absolute inset-x-0 top-9 text-center text-xs font-medium text-light-text/70">
          Front of the aircraft
        </p>
        <div className="contents">
          <span />
          {map.columns.map((c, i) => (
            <span
              key={`h${i}`}
              aria-hidden
              className="tabular text-center text-xs font-medium text-light-text/70"
            >
              {c}
            </span>
          ))}
          <span />
        </div>
        {map.rows.map((row) => (
          <div key={row.row} className="contents">
            <RowLabel row={row.row} exit={row.exit} />
            {row.seats.map((seat, i) =>
              seat ? (
                <SeatButton
                  key={seat.seatNo}
                  seat={seat}
                  look={lookOf(seat, picked)}
                  extraLegroom={row.extraLegroom}
                  disabled={disabled}
                  onToggle={onToggle}
                />
              ) : (
                <span key={`a${row.row}-${i}`} aria-hidden />
              ),
            )}
            <RowLabel row={row.row} exit={row.exit} />
          </div>
        ))}
      </div>
    </div>
  );
}

function RowLabel({ row, exit }: { row: number; exit: boolean }) {
  return (
    <span
      aria-hidden
      className={`tabular flex items-center justify-center text-[10px] font-semibold ${
        exit ? 'text-brand-navy' : 'text-light-text/60'
      }`}
    >
      {exit ? 'EXIT' : row}
    </span>
  );
}

function SeatButton({
  seat,
  look,
  extraLegroom,
  disabled,
  onToggle,
}: {
  seat: SeatMapSeat;
  look: SeatLook;
  extraLegroom: boolean;
  disabled: boolean;
  onToggle: (seatNo: string) => void;
}) {
  const { label, icon: Icon, className } = SEAT_LOOKS[look];
  const choosable = look === 'open' || look === 'picked';
  return (
    <button
      type="button"
      aria-pressed={look === 'picked'}
      aria-label={`${seat.seatNo}, ${label}${extraLegroom ? ', extra legroom' : ''}`}
      title={`${seat.seatNo} · ${label}${extraLegroom ? ' · extra legroom' : ''}`}
      disabled={disabled || !choosable}
      onClick={() => onToggle(seat.seatNo)}
      className={`tabular flex aspect-square w-full items-center justify-center rounded-md border text-[11px] font-medium transition-colors disabled:cursor-not-allowed ${className} ${
        extraLegroom && look === 'open' ? 'border-2 border-t-[5px]' : ''
      }`}
    >
      {Icon ? <Icon aria-hidden className="size-4" /> : seat.seatNo}
    </button>
  );
}
