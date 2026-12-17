import {
  layoutSeatNumbers,
  type SeatMapLayout,
  type SeatStatus,
} from '@skyops/domain';

/**
 * Initial status of every seat on a leg. Seats the layout blocks stay BLOCKED, and when the
 * layout has more seats than the type sells (a 777 drawn 6 abreast has 276 for 274), the
 * surplus at the back is blocked too, so open seats never exceed fare-bucket capacity.
 */
export function initialSeats(
  layout: SeatMapLayout,
  seatsTotal: number,
): Array<{ seatNo: string; status: SeatStatus }> {
  const blocked = new Set(layout.blockedSeats.map((s) => s.toUpperCase()));
  let open = 0;
  return layoutSeatNumbers(layout).map((seatNo) => {
    if (blocked.has(seatNo) || open >= seatsTotal) {
      return { seatNo, status: 'BLOCKED' as const };
    }
    open += 1;
    return { seatNo, status: 'OPEN' as const };
  });
}

/** Column headers with "" for each aisle: "ABC-DEF" → A B C "" D E F. */
export function layoutColumns(layout: SeatMapLayout): string[] {
  return layout.layout.split('').map((c) => (c === '-' ? '' : c));
}

/** Seat number → [row, letter]. */
export function splitSeat(seatNo: string): [number, string] {
  return [Number.parseInt(seatNo.slice(0, -1), 10), seatNo.slice(-1)];
}
