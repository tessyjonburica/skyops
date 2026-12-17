import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isoWeekday,
  localDate,
  localTime,
  utcOffsetMinutes,
  utcTime,
  zonedTimeToUtc,
} from './time.js';

describe('time zones', () => {
  it('converts Lagos local time to UTC (UTC+1, no daylight saving)', () => {
    expect(zonedTimeToUtc('2027-01-15', '06:30', 'Africa/Lagos').toISOString()).toBe(
      '2027-01-15T05:30:00.000Z',
    );
  });

  it('converts Dubai local time to UTC (UTC+4)', () => {
    expect(zonedTimeToUtc('2027-01-15', '02:10', 'Asia/Dubai').toISOString()).toBe(
      '2027-01-14T22:10:00.000Z',
    );
  });

  it('handles daylight saving (London in July is UTC+1)', () => {
    expect(zonedTimeToUtc('2027-07-01', '09:00', 'Europe/London').toISOString()).toBe(
      '2027-07-01T08:00:00.000Z',
    );
    expect(utcOffsetMinutes(new Date('2027-01-01T12:00:00Z'), 'Europe/London')).toBe(0);
  });

  it('formats a UTC instant as local date and time', () => {
    const t = new Date('2027-01-15T23:30:00Z');
    expect(localDate(t, 'Africa/Lagos')).toBe('2027-01-16');
    expect(localTime(t, 'Africa/Lagos')).toBe('00:30');
    expect(utcTime(t)).toBe('23:30Z');
  });

  it('does calendar arithmetic on date strings', () => {
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(isoWeekday('2027-01-17')).toBe(7); // Sunday
    expect(isoWeekday('2027-01-18')).toBe(1); // Monday
    expect(daysBetween('2027-01-15', '2027-01-17')).toBe(2);
  });

  it('rejects malformed input', () => {
    expect(() => zonedTimeToUtc('2027-1-5', '6:30', 'Africa/Lagos')).toThrow(RangeError);
  });
});
