/**
 * SkyOps colour tokens, mirrored in tokens.css for Tailwind. For code that can't read CSS
 * variables, such as the map and the boarding pass QR code. `status` is the set for dark areas.
 * Rule: components use tokens only, never raw hex values.
 */
export const colors = {
  brand: {
    navy: '#1C1360',
    indigo: '#2A1D9E',
    dye: '#4A3CCF',
    sky: '#3527D6',
    sunrise: '#FF6A3D',
  },
  light: {
    bg: '#F3F1FA',
    text: '#1C1360',
  },
  ops: {
    bg: '#0B0918',
    surface: '#141126',
    raised: '#1E1A36',
    border: '#2C2747',
    text: '#ECEAF7',
    muted: '#A29DBD',
    accent: '#B4ACFF',
  },
  status: {
    ontime: '#3DD68C',
    airborne: '#56C2FF',
    delayed: '#FFC53D',
    cancelled: '#FF6B7D',
    diverted: '#EE8DF2',
    scheduled: '#9A95B8',
  },
} as const;

/** A status colour as its CSS variable, so it follows the light or dark area it sits in. */
const statusVar = (name: keyof typeof colors.status) => `var(--color-status-${name})`;

/** Every status is shown with a colour, an icon name and a text label, never colour alone. */
export const legStatusStyle = {
  SCHEDULED: { color: statusVar('scheduled'), icon: 'clock', label: 'Scheduled' },
  DELAYED: { color: statusVar('delayed'), icon: 'alert-triangle', label: 'Delayed' },
  BOARDING: { color: statusVar('airborne'), icon: 'door-open', label: 'Boarding' },
  DEPARTED: { color: statusVar('airborne'), icon: 'plane-takeoff', label: 'Departed' },
  AIRBORNE: { color: statusVar('airborne'), icon: 'plane', label: 'Airborne' },
  DIVERTED: { color: statusVar('diverted'), icon: 'route', label: 'Diverted' },
  LANDED: { color: statusVar('ontime'), icon: 'plane-landing', label: 'Landed' },
  ARRIVED: { color: statusVar('ontime'), icon: 'check-circle', label: 'Arrived' },
  CANCELLED: { color: statusVar('cancelled'), icon: 'x-circle', label: 'Cancelled' },
} as const;
