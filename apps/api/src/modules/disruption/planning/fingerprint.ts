/**
 * A plan's data version: a 32-bit FNV-1a hash of the state it was built on (leg versions,
 * booking versions, who holds each roster assignment). Apply recomputes it; any difference
 * means something changed since the plan was proposed, so the plan is stale.
 */
export function fingerprint(parts: string[]): number {
  let h = 0x811c9dc5;
  for (const part of [...parts].sort()) {
    for (let i = 0; i < part.length; i++) {
      h ^= part.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x7c; // separator
    h = Math.imul(h, 0x01000193);
  }
  // Signed 32-bit, to fit the Int column.
  return h | 0;
}
