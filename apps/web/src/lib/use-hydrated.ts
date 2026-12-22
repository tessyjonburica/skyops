'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => undefined;

/** False on the server and the first paint, before localStorage can say who is signed in. */
export const useHydrated = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
