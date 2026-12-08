import { useColorScheme } from 'react-native';

// FinchTrack's staff attendance look (its .staff-ui theme), so the screen
// feels exactly like the app staff already use.
const light = {
  page: '#F6F6F6',
  card: '#FFFFFF',
  text: '#121212',
  muted: '#505050',
  soft: '#F0F0F0',
  border: '#E6E6E6',
  primary: '#00AEEE',
  onPrimary: '#FFFFFF',
  success: '#2FD787',
  danger: '#F14D5C',
  warning: '#F5A623',
  logHeader: '#9B9B9D',
};

const dark: typeof light = {
  page: '#0B0D10',
  card: '#16191F',
  text: '#FFFFFF',
  muted: '#8A94A6',
  soft: '#16191F',
  border: '#232830',
  primary: '#4C8BF5',
  onPrimary: '#FFFFFF',
  success: '#2FD787',
  danger: '#F14D5C',
  warning: '#F5A623',
  logHeader: '#3A3F48',
};

export type Look = typeof light;

export function useLook(): Look & { dark: boolean } {
  const isDark = useColorScheme() === 'dark';
  return { ...(isDark ? dark : light), dark: isDark };
}

// The clock button's greens, straight from FinchTrack.
export const CLOCK_GREEN = ['#4FA07A', '#24614A'] as const;
export const DONE_GREEN = ['#3FD68F', '#15803D'] as const;
export const REMOTE_PURPLE = ['#7C4DD6', '#8A6FE0'] as const;

const TZ = 'Africa/Lagos';

/** Minutes and seconds since midnight in Lagos. */
export function lagosSeconds(d = new Date()): number {
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .format(d)
    .split(':')
    .map(Number);
  return (h % 24) * 3600 + m * 60 + s;
}

/** "17:00" -> seconds since midnight. */
export const hhmmSeconds = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 3600 + (m || 0) * 60;
};

/** "17:00" -> "5:00 PM" */
export const label12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

/** ISO -> "8:02 AM" in Lagos. */
export const time12 = (iso: string) => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

/** ISO -> "08:02" in Lagos, or "--". */
export const time24 = (iso?: string | null) =>
  iso ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '--';

/** Hours between two times, as FinchTrack shows them: "9h03m", or "--". */
export function workHours(inAt?: string | null, outAt?: string | null): string {
  if (!inAt || !outAt) return '--';
  const mins = Math.max(0, Math.round((new Date(outAt).getTime() - new Date(inAt).getTime()) / 60000));
  if (!mins) return '--';
  return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}m`;
}

/** Hours and minutes between two times: "9h 3m". */
export function workHoursLong(inAt: string, outAt: string): string {
  const mins = Math.max(0, Math.round((new Date(outAt).getTime() - new Date(inAt).getTime()) / 60000));
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export const weekday = (date: string, style: 'long' | 'short' = 'long') =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: style, timeZone: 'UTC' });

export const dayMonth = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
