"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Pencil, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading, StatusPill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Chips } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type DayRow, type EmployeeRow } from "@/lib/api";
import { addDays, dateOf, downloadCsv, fullName, initials, lagosToday, STATUS_LABEL, timeOf } from "@/lib/format";
import { useCompanies, useEmployees } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { CorrectDialog } from "./CorrectDialog";

type View = "all" | "in" | "late" | "missing" | "on_leave" | "remote";
const IN = ["on_time", "grace", "late", "remote"];

export const DAY_STATUS_LABEL: Record<string, string> = { ...STATUS_LABEL, not_in: "Not in yet", off_day: "Day off" };
const FAILURE: Record<string, string> = {
  outside_geofence: "outside every building",
  window_closed: "outside clock-in hours",
  device_not_registered: "from an unknown phone",
  mock_location: "with a fake GPS app",
};

export function DayTab({ canFix }: { canFix: boolean }) {
  const qc = useQueryClient();
  const today = lagosToday();
  const [date, setDate] = useState(today);
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const [company, setCompany] = useState("");
  const [fix, setFix] = useState<{ employee: EmployeeRow; row: DayRow | null } | null>(null);

  const day = useQuery({ queryKey: ["attendance-day", date], queryFn: () => api.attendanceDay(date), refetchInterval: date === today ? 60_000 : false });
  const employees = useEmployees();
  const companies = useCompanies();
  const people = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);

  const scoped = useMemo(
    () => (day.data ?? []).filter((r) => !company || people.get(r.employee_id)?.company_id === company),
    [day.data, company, people],
  );
  const counts = useMemo(() => {
    const c = { all: 0, in: 0, late: 0, missing: 0, on_leave: 0, remote: 0, expected: 0 };
    for (const r of scoped) {
      if (r.status === "off_day" || r.status === "holiday") continue;
      c.all++;
      if (r.status !== "on_leave") c.expected++;
      if (IN.includes(r.status)) c.in++;
      if (r.status === "late") c.late++;
      if (r.status === "remote") c.remote++;
      if (r.status === "on_leave") c.on_leave++;
      if (r.status === "not_in" || r.status === "absent") c.missing++;
    }
    return c;
  }, [scoped]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const order: Record<string, number> = { late: 0, not_in: 1, absent: 1, grace: 2, on_time: 3, remote: 4, on_leave: 5, holiday: 6, off_day: 7 };
    return scoped
      .filter((r) =>
        view === "all"
          ? true
          : view === "in"
            ? IN.includes(r.status)
            : view === "missing"
              ? r.status === "not_in" || r.status === "absent"
              : r.status === view,
      )
      .filter((r) => {
        if (!term) return true;
        const e = people.get(r.employee_id);
        return e ? `${fullName(e)} ${e.first_name} ${e.staff_id}`.toLowerCase().includes(term) : false;
      })
      .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || (people.get(a.employee_id)?.first_name ?? "").localeCompare(people.get(b.employee_id)?.first_name ?? ""));
  }, [scoped, view, q, people]);

  function exportCsv() {
    downloadCsv(`finchhr-attendance-${date}.csv`, [
      ["Date", "Staff ID", "Name", "Company", "Department", "Status", "Minutes late", "In", "Out", "Where", "Reason", "Left early because", "Note"],
      ...rows.map((r) => {
        const e = people.get(r.employee_id);
        return [
          date,
          e?.staff_id,
          e ? fullName(e) : "",
          e?.company?.name,
          e?.department?.name,
          DAY_STATUS_LABEL[r.status] ?? r.status,
          r.minutes_late ?? "",
          r.check_in_at ? timeOf(r.check_in_at) : "",
          r.check_out_at ? timeOf(r.check_out_at) : "",
          r.mode === "remote" ? "Remote" : r.building,
          r.checkin_reason,
          r.early_checkout_reason,
          r.note,
        ];
      }),
    ]);
  }

  const isToday = date === today;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label={isToday ? "Expected today" : "Expected"} value={counts.expected} />
        <Kpi label="In" value={counts.in} sub={counts.expected ? `${Math.round((counts.in / counts.expected) * 100)}%` : undefined} tone="text-success" />
        <Kpi label="Late" value={counts.late} tone="text-danger" />
        <Kpi label={isToday ? "Not in yet" : "Absent"} value={counts.missing} tone="text-warning" />
        <Kpi label="On leave" value={counts.on_leave} tone="text-violet" />
      </div>

      <div className="surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" className="size-9 rounded-[10px]" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
              <ChevronLeft className="size-4" />
            </Button>
            <Input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 w-40 bg-card" aria-label="Day" />
            <Button variant="outline" size="icon" className="size-9 rounded-[10px]" onClick={() => setDate(addDays(date, 1))} disabled={isToday} aria-label="Next day">
              <ChevronRight className="size-4" />
            </Button>
            <span className="ml-1 text-sm font-medium">{dateOf(date, { weekday: "long", day: "numeric", month: "long" })}</span>
            {!isToday ? (
              <Button variant="ghost" size="sm" onClick={() => setDate(today)}>
                Today
              </Button>
            ) : null}
          </div>
          <Chips
            label="Filter by status"
            value={view}
            onChange={setView}
            items={[
              { v: "all", label: "Everyone", n: counts.all },
              { v: "in", label: "In", n: counts.in },
              { v: "late", label: "Late", n: counts.late },
              { v: "missing", label: isToday ? "Not in yet" : "Absent", n: counts.missing },
              { v: "remote", label: "Remote", n: counts.remote },
              { v: "on_leave", label: "On leave", n: counts.on_leave },
            ]}
          />
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or Staff ID" className="bg-card pl-9" aria-label="Search" />
            </div>
            <OptionSelect value={company} onChange={setCompany} noneLabel="All companies" options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} className="lg:w-52" />
            <Button variant="outline" className="h-10 rounded-[10px]" onClick={exportCsv} disabled={!rows.length}>
              <Download className="size-4" />
              Export
            </Button>
          </div>
        </div>

        {day.isPending || employees.isPending ? (
          <Loading label="Loading attendance" />
        ) : day.isError ? (
          <div className="p-4">
            <ErrorState message="Could not load attendance." onRetry={() => day.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No one here" body="Try another filter or day." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Employee</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead className="hidden md:table-cell">Where</TableHead>
                <TableHead className="hidden lg:table-cell">Notes</TableHead>
                {canFix ? <TableHead className="w-12 pr-4" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const e = people.get(r.employee_id);
                if (!e) return null;
                const notes = [
                  r.checkin_reason,
                  r.early_checkout_reason ? `Left early: ${r.early_checkout_reason}` : null,
                  r.flags.includes("corrected") ? `Fixed by HR${r.note ? `: ${r.note}` : ""}` : null,
                  r.flags.includes("low_gps_accuracy") ? "Weak GPS" : null,
                ].filter(Boolean);
                return (
                  <TableRow key={r.employee_id}>
                    <TableCell className="pl-4">
                      <Link href={`/employees/${e.id}`} className="flex items-center gap-3 hover:text-primary">
                        <Avatar text={initials(e)} size={32} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{fullName(e)}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {e.staff_id}
                            {e.company ? ` · ${e.company.code}` : ""}
                          </span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        {r.status === "not_in" ? (
                          <span className="text-sm text-muted-foreground">Not in yet</span>
                        ) : r.status === "off_day" ? (
                          <span className="text-sm text-muted-foreground">Day off</span>
                        ) : (
                          <StatusPill status={r.status} />
                        )}
                        {r.minutes_late ? <span className="tabular text-xs text-danger">{r.minutes_late} min after start</span> : null}
                        {r.failed_attempts ? (
                          <span className="inline-flex items-center gap-1 text-xs text-warning" title={r.last_failure ?? undefined}>
                            <AlertTriangle className="size-3" />
                            {r.failed_attempts} failed {r.last_failure && FAILURE[r.last_failure] ? FAILURE[r.last_failure] : "try"}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="tabular">{r.check_in_at ? timeOf(r.check_in_at) : "–"}</TableCell>
                    <TableCell className="tabular">{r.check_out_at ? timeOf(r.check_out_at) : "–"}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{r.mode === "remote" ? "Remote" : (r.building ?? "–")}</TableCell>
                    <TableCell className={cn("hidden max-w-[300px] text-muted-foreground lg:table-cell")}>
                      <span className="line-clamp-2">{notes.join(" · ") || "–"}</span>
                    </TableCell>
                    {canFix ? (
                      <TableCell className="pr-4 text-right">
                        {r.status !== "on_leave" && r.status !== "holiday" ? (
                          <Button variant="ghost" size="icon" className="size-8" onClick={() => setFix({ employee: e, row: r })} aria-label={`Fix attendance for ${fullName(e)}`}>
                            <Pencil className="size-4" />
                          </Button>
                        ) : null}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <CorrectDialog
        target={fix}
        date={date}
        onClose={() => setFix(null)}
        onSaved={() => Promise.all([qc.invalidateQueries({ queryKey: ["attendance-day"] }), qc.invalidateQueries({ queryKey: ["attendance-summary"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })])}
      />
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: string }) {
  return (
    <div className="surface px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className={cn("tabular text-2xl font-semibold", tone)}>{value}</span>
        {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
      </div>
    </div>
  );
}
