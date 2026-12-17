/**
 * A tiny, explicit state machine: every allowed transition is listed, everything else is rejected.
 * Used for flight legs, bookings and recovery plans so illegal changes can never be saved.
 */
export type Transitions<S extends string> = Readonly<Record<S, readonly S[]>>;

export class IllegalTransitionError extends Error {
  constructor(
    readonly machine: string,
    readonly from: string,
    readonly to: string,
  ) {
    super(`${machine}: cannot go from ${from} to ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

export function defineMachine<S extends string>(name: string, transitions: Transitions<S>) {
  return {
    name,
    canTransition(from: S, to: S): boolean {
      return transitions[from].includes(to);
    },
    assertTransition(from: S, to: S): void {
      if (!transitions[from].includes(to)) throw new IllegalTransitionError(name, from, to);
    },
    next(from: S): readonly S[] {
      return transitions[from];
    },
  };
}
