import { useColorScheme } from 'react-native';

// FinchHR design tokens, matched to the web prototype (techsupportcode/hrms).
const light = {
  bg: '#F4F7FA',
  card: '#FFFFFF',
  cardAlt: '#F7FAFC',
  border: '#E5ECF2',
  text: '#0F1E2E',
  textMuted: '#66788B',
  textFaint: '#97A6B5',
  primary: '#0B7FC1',
  primaryPressed: '#096CA4',
  primarySoft: '#E7F3FA',
  onPrimary: '#FFFFFF',
  success: '#1E9C68',
  successSoft: '#E5F6EE',
  warning: '#C2711A',
  warningSoft: '#FCF1E3',
  danger: '#C8372D',
  dangerSoft: '#FCEBEA',
  info: '#6A4FC9',
  infoSoft: '#EFEBFB',
  hero: '#0B7FC1',
  heroText: '#FFFFFF',
  heroMuted: 'rgba(255,255,255,0.72)',
  tabBar: '#FFFFFF',
};

const dark: typeof light = {
  bg: '#0C141C',
  card: '#141F2A',
  cardAlt: '#182533',
  border: '#22313F',
  text: '#EAF1F7',
  textMuted: '#93A4B5',
  textFaint: '#66788B',
  primary: '#4EB1E8',
  primaryPressed: '#3A9DD4',
  primarySoft: '#123047',
  onPrimary: '#06121C',
  success: '#3CC48A',
  successSoft: '#0F2E22',
  warning: '#E3A04F',
  warningSoft: '#33240F',
  danger: '#EE6B61',
  dangerSoft: '#3A1715',
  info: '#A18CF0',
  infoSoft: '#231C3D',
  hero: '#0F2B40',
  heroText: '#FFFFFF',
  heroMuted: 'rgba(255,255,255,0.68)',
  tabBar: '#101A24',
};

export type Colors = typeof light;

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };
export const type = {
  hero: { fontSize: 30, fontWeight: '700' as const, letterSpacing: -0.6 },
  title: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.3 },
  heading: { fontSize: 17, fontWeight: '600' as const, letterSpacing: -0.2 },
  body: { fontSize: 15, fontWeight: '400' as const },
  label: { fontSize: 13, fontWeight: '600' as const },
  caption: { fontSize: 12, fontWeight: '500' as const },
};

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

export const statusTone = {
  on_time: 'success',
  grace: 'warning',
  late: 'danger',
  remote: 'info',
  on_leave: 'info',
  holiday: 'info',
  absent: 'danger',
  not_in: 'neutral',
  pending: 'warning',
  manager_approved: 'warning',
  approved: 'success',
  declined: 'danger',
  cancelled: 'neutral',
} as const;

export const statusLabel: Record<string, string> = {
  on_time: 'On time',
  grace: 'In grace',
  late: 'Late',
  remote: 'Remote',
  on_leave: 'On leave',
  holiday: 'Holiday',
  absent: 'Absent',
  not_in: 'Not in yet',
  pending: 'With manager',
  manager_approved: 'With HR',
  approved: 'Approved',
  declined: 'Declined',
  cancelled: 'Cancelled',
};
