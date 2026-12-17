// Fixture: parsing and copying dates is fine.
export const parsed = new Date('2027-01-15T05:00:00Z');
export const copy = (d: Date) => new Date(d.getTime());
