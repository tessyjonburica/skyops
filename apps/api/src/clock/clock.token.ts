/** Inject with @Inject(CLOCK). Never call `new Date()` for business time anywhere else. */
export const CLOCK = Symbol('CLOCK');
