import { QueryClient, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { addDays, lagosToday } from '../lib/format';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

export const keys = {
  profile: ['profile'] as const,
  today: ['today'] as const,
  balances: ['leave', 'balances'] as const,
  myLeave: ['leave', 'mine'] as const,
  approvals: ['leave', 'approvals'] as const,
  team: ['team'] as const,
  history: ['attendance', 'history'] as const,
  notifications: ['notifications'] as const,
  announcements: ['announcements'] as const,
  directory: ['directory'] as const,
  privateDetails: ['me', 'private'] as const,
  changes: ['me', 'changes'] as const,
  leaveTypes: ['leave', 'types'] as const,
};

export const useProfile = () => useQuery({ queryKey: keys.profile, queryFn: api.profile, staleTime: 5 * 60_000 });
export const useToday = () => useQuery({ queryKey: keys.today, queryFn: api.today, refetchInterval: 60_000 });
export const useBalances = () => useQuery({ queryKey: keys.balances, queryFn: api.leaveBalances });
export const useApprovals = () => useQuery({ queryKey: keys.approvals, queryFn: api.pendingApprovals });
export const useTeam = (enabled: boolean) => useQuery({ queryKey: keys.team, queryFn: api.teamToday, enabled, refetchInterval: 60_000 });
export const useNotifications = () => useQuery({ queryKey: keys.notifications, queryFn: api.notifications });
export const useAnnouncements = () => useQuery({ queryKey: keys.announcements, queryFn: api.announcements });
export const useDirectory = () => useQuery({ queryKey: keys.directory, queryFn: api.directory, staleTime: 10 * 60_000 });

export const useLeaveTypes = () => useQuery({ queryKey: keys.leaveTypes, queryFn: api.leaveTypes, staleTime: 60 * 60_000 });

export function usePrivateDetails(employeeId?: string) {
  return useQuery({ queryKey: keys.privateDetails, queryFn: () => api.myPrivate(employeeId!), enabled: !!employeeId });
}

export function useMyChanges(employeeId?: string) {
  return useQuery({ queryKey: keys.changes, queryFn: () => api.myChanges(employeeId!), enabled: !!employeeId });
}

export function useMyLeave(employeeId?: string) {
  return useQuery({ queryKey: keys.myLeave, queryFn: () => api.myLeave(employeeId!), enabled: !!employeeId });
}

export function useHistory(employeeId?: string, days = 60) {
  return useQuery({
    queryKey: [...keys.history, days],
    queryFn: () => api.attendanceHistory(employeeId!, addDays(lagosToday(), -days)),
    enabled: !!employeeId,
  });
}

export function invalidateAfterClock() {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.today }),
    queryClient.invalidateQueries({ queryKey: keys.history }),
  ]);
}

export function invalidateProfile() {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['me'] }),
    queryClient.invalidateQueries({ queryKey: keys.notifications }),
  ]);
}

export function invalidateLeave() {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['leave'] }),
    queryClient.invalidateQueries({ queryKey: keys.notifications }),
    queryClient.invalidateQueries({ queryKey: keys.team }),
  ]);
}
