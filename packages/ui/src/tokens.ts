/**
 * SkyOps colour tokens, mirrored in tokens.css for Tailwind.
 * Rule: components use tokens only, never raw hex values.
 */
export const colors = {
  brand: {
    navy: '#0B1F3A',
    sky: '#2E7DF6',
    sunrise: '#F2A33A',
  },
  light: {
    bg: '#F7F9FC',
    text: '#0B1F3A',
  },
  ops: {
    bg: '#0A0F17',
    surface: '#111826',
    border: '#1F2A3A',
    text: '#E6EDF5',
    muted: '#8A97A8',
  },
  status: {
    ontime: '#22C55E',
    airborne: '#38BDF8',
    delayed: '#F59E0B',
    cancelled: '#EF4444',
    diverted: '#A78BFA',
    scheduled: '#64748B',
  },
} as const;

/** Every status is shown with a colour, an icon name and a text label, never colour alone. */
export const legStatusStyle = {
  SCHEDULED: { color: colors.status.scheduled, icon: 'clock', label: 'Scheduled' },
  DELAYED: { color: colors.status.delayed, icon: 'alert-triangle', label: 'Delayed' },
  BOARDING: { color: colors.status.airborne, icon: 'door-open', label: 'Boarding' },
  DEPARTED: { color: colors.status.airborne, icon: 'plane-takeoff', label: 'Departed' },
  AIRBORNE: { color: colors.status.airborne, icon: 'plane', label: 'Airborne' },
  DIVERTED: { color: colors.status.diverted, icon: 'route', label: 'Diverted' },
  LANDED: { color: colors.status.ontime, icon: 'plane-landing', label: 'Landed' },
  ARRIVED: { color: colors.status.ontime, icon: 'check-circle', label: 'Arrived' },
  CANCELLED: { color: colors.status.cancelled, icon: 'x-circle', label: 'Cancelled' },
} as const;
