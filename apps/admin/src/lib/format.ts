const TZ = "Africa/Lagos";

export const fullName = (e: { first_name: string; last_name: string; preferred_name?: string | null }) =>
  `${e.preferred_name || e.first_name} ${e.last_name}`;

export const initials = (e: { first_name: string; last_name: string }) => `${e.first_name[0] ?? ""}${e.last_name[0] ?? ""}`.toUpperCase();

export function timeOf(iso: string | null | undefined) {
  if (!iso) return "–";
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
}

export function dateOf(date: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!date) return "–";
  const d = date.length === 10 ? new Date(`${date}T12:00:00Z`) : new Date(date);
  return d.toLocaleDateString("en-GB", { ...opts, timeZone: date.length === 10 ? "UTC" : TZ });
}

export function lagosToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function tenure(joined: string | null | undefined) {
  if (!joined) return null;
  const months = Math.max(0, Math.floor((Date.now() - new Date(`${joined}T00:00:00Z`).getTime()) / (30.44 * 86400000)));
  if (months < 1) return "New this month";
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"}`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return m ? `${y}y ${m}m` : `${y} ${y === 1 ? "year" : "years"}`;
}

export function mask(v: string | null | undefined) {
  if (!v) return "–";
  return v.length <= 4 ? "••••" : `•••• ${v.slice(-4)}`;
}

export function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  probation: "Probation",
  on_leave: "On leave",
  notice: "Notice",
  exited: "Exited",
  on_time: "On time",
  grace: "In grace",
  late: "Late",
  remote: "Remote",
  absent: "Absent",
  holiday: "Holiday",
  pending: "With manager",
  manager_approved: "With HR",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  pending_review: "Waiting for HR",
};

export const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "info" | "violet" | "neutral"> = {
  active: "success",
  probation: "info",
  on_leave: "violet",
  notice: "warning",
  exited: "neutral",
  on_time: "success",
  grace: "warning",
  late: "danger",
  remote: "violet",
  absent: "danger",
  holiday: "info",
  pending: "warning",
  manager_approved: "info",
  approved: "success",
  declined: "danger",
  cancelled: "neutral",
  pending_review: "warning",
};

export const WORK_MODE_LABEL = { onsite: "In office", hybrid: "Hybrid", remote: "Remote" } as const;
export const EMPLOYMENT_TYPE_LABEL = { full_time: "Full-time", contract: "Contract", intern: "Intern", nysc: "NYSC" } as const;

export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}

/** +2348031234567 → +234 803 123 4567. Other numbers are returned as stored. */
export function phone(v: string | null | undefined) {
  if (!v) return null;
  const m = v.match(/^\+234(\d{3})(\d{3})(\d{4})$/);
  return m ? `+234 ${m[1]} ${m[2]} ${m[3]}` : v;
}

/** ISO weekday, Monday = 1 ... Sunday = 7, for a YYYY-MM-DD date. */
export function isoDow(date: string) {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Every date from start to end inclusive (YYYY-MM-DD). */
export function datesBetween(start: string, end: string) {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function dateRange(start: string, end: string) {
  if (start === end) return dateOf(start, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${dateOf(start, sameYear ? { day: "numeric", month: "short" } : undefined)} to ${dateOf(end)}`;
}

export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const blob = new Blob([`﻿${toCsv(rows)}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} day${n === 1 ? "" : "s"}`;
