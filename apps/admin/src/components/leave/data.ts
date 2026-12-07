"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const useLeaveTypes = () => useQuery({ queryKey: ["leave-types"], queryFn: api.leaveTypes, staleTime: 5 * 60_000 });
export const useOpenLeave = () => useQuery({ queryKey: ["leave-open"], queryFn: api.openLeave, refetchInterval: 60_000 });
export const useLeaveBetween = (start: string, end: string) =>
  useQuery({ queryKey: ["leave-range", start, end], queryFn: () => api.leaveBetween(start, end) });
export const useHolidays = (start: string, end: string) =>
  useQuery({ queryKey: ["holidays", start, end], queryFn: () => api.holidays(start, end), staleTime: 60 * 60_000 });
export const useHrBalances = (year: number) => useQuery({ queryKey: ["hr-balances", year], queryFn: () => api.hrBalances(year) });
export const useCompanyEntitlements = (year: number) =>
  useQuery({ queryKey: ["company-entitlements", year], queryFn: () => api.companyEntitlements(year) });

/** Refresh everything a leave decision can change. */
export function refreshLeave(qc: QueryClient, employeeId?: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["leave-open"] }),
    qc.invalidateQueries({ queryKey: ["leave-range"] }),
    qc.invalidateQueries({ queryKey: ["hr-balances"] }),
    qc.invalidateQueries({ queryKey: ["dashboard"] }),
    ...(employeeId
      ? [qc.invalidateQueries({ queryKey: ["leave", employeeId] }), qc.invalidateQueries({ queryKey: ["balances", employeeId] })]
      : []),
  ]);
}

export const yearOf = (date: string) => Number(date.slice(0, 4));
