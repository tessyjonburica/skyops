import { fingerprint } from './fingerprint.js';

describe('plan fingerprint', () => {
  it('is the same for the same data in any order, and changes when anything changes', () => {
    const a = fingerprint(['leg:1:3:SCHEDULED', 'booking:b:2']);
    expect(fingerprint(['booking:b:2', 'leg:1:3:SCHEDULED'])).toBe(a);
    expect(fingerprint(['leg:1:4:SCHEDULED', 'booking:b:2'])).not.toBe(a);
    expect(Number.isInteger(a)).toBe(true);
    expect(Math.abs(a)).toBeLessThan(2 ** 31);
  });
});
