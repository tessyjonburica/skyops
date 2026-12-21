'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL } from './api';
import type { PositionsUpdate } from './api/types';
import { authFetch, useSession } from './session';

/** Events the API pushes to the ops room besides positions. */
export const OPS_CHANGE_EVENTS = [
  'leg.status_changed',
  'leg.delayed',
  'gate.changed',
  'crew.legality_changed',
  'disruption.raised',
  'recovery.proposed',
  'recovery.applied',
  'recovery.rolled_back',
] as const;

export type SocketState = 'connecting' | 'live' | 'offline';

/**
 * Joins the ops room over Socket.IO (which starts the API's feed: poll only when watched).
 * `onChange` runs when a flight, gate, crew verdict or recovery plan changes, so pages can refetch.
 */
export function useOpsSocket(onChange?: (event: string) => void): {
  positions: PositionsUpdate | null;
  state: SocketState;
} {
  const session = useSession();
  const token = session?.accessToken ?? null;
  const [positions, setPositions] = useState<PositionsUpdate | null>(null);
  const [state, setState] = useState<SocketState>('connecting');
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!token) return;
    const socket: Socket = io(`${API_URL}/ops`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnectionDelayMax: 10_000,
    });
    socket.on('connect', () => setState('live'));
    socket.on('disconnect', () => setState('offline'));
    socket.on('connect_error', () => setState('offline'));
    // A refused token: refresh the session (authFetch does) so this effect reconnects.
    socket.on('ops.error', () => void authFetch('/api/v1/ops/feed'));
    socket.on('positions.updated', (u: PositionsUpdate) => setPositions(u));
    for (const e of OPS_CHANGE_EVENTS) socket.on(e, () => onChangeRef.current?.(e));
    return () => {
      socket.close();
    };
  }, [token]);

  return { positions, state: token ? state : 'offline' };
}
