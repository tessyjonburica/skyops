import { SeatMapLayout } from '@skyops/domain';
import { initialSeats, layoutColumns, splitSeat } from './seat-layout.js';

const narrow = (rows: number, blockedSeats: string[] = []) =>
  SeatMapLayout.parse({ layout: 'ABC-DEF', rows, blockedSeats });

describe('seat layout', () => {
  it('opens every seat when the layout matches the sellable count', () => {
    const seats = initialSeats(narrow(20), 120);
    expect(seats).toHaveLength(120);
    expect(seats.every((s) => s.status === 'OPEN')).toBe(true);
  });

  it('blocks surplus seats at the back (777 drawn 6 abreast: 276 for 274)', () => {
    const seats = initialSeats(narrow(46), 274);
    const blocked = seats
      .filter((s) => s.status === 'BLOCKED')
      .map((s) => s.seatNo);
    expect(blocked).toEqual(['46E', '46F']);
  });

  it('keeps listed seats blocked without reducing what can be sold below the cabin', () => {
    const seats = initialSeats(narrow(2, ['1a']), 11);
    expect(seats.find((s) => s.seatNo === '1A')?.status).toBe('BLOCKED');
    expect(seats.filter((s) => s.status === 'OPEN')).toHaveLength(11);
  });

  it('marks aisles in column headers and splits seat numbers', () => {
    expect(layoutColumns(narrow(1))).toEqual([
      'A',
      'B',
      'C',
      '',
      'D',
      'E',
      'F',
    ]);
    expect(splitSeat('12A')).toEqual([12, 'A']);
  });
});
