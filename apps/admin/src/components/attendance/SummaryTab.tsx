"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDownWideNarrow, Download, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { addDays, downloadCsv, fullName, initials, lagosToday } from "@/lib/format";
import { useCompanies, useDepartments, useEmployees } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Sort = "name" | "late" | "absent" | "rate";

export function monthRange(ym: string) {
  const start = `${ym}-01`;
  const next = new Date(`${start}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, end: addDays(next.toISOString().slice(0, 10), -1) };
}

export function recentMonths(n = 13) {
  const out: { value: string; label: string }[] = [];
  const d = new Date(`${lagosToday().slice(0, 7)}-01T12:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push({ value: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) });
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}

export function SummaryTab() {
  const months = recentMonths();
  const [ym, setYm] = useState(months[0].value);
  const [q, setQ] = useState("");
  const [company, setCompany] = useState("");
  const [department, setDepartment] = useState("");
  const [sort, setSort] = useState<Sort>("late");
  const { start, end } = monthRange(ym);

  const summary = useQuery({ queryKey: ["attendance-summary", start, end], queryFn: () => api.attendanceSummary(start, end) });
  const employees = useEmployees();
  const companies = useCompanies();
  const departments = useDepartments();
  const people = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (summary.data ?? [])
      .map((s) => ({ s, e: people.get(s.employee_id) }))
      .filter(({ e }) => e && (!company || e.company_id === company) && (!department || e.department_id === department))
      .filter(({ e }) => !term || `${fullName(e!)} ${e!.first_name} ${e!.staff_id}`.toLowerCase().includes(term))
      .map(({ s, e }) => ({ s, e: e!, rate: s.expected ? Math.round(((s.present + s.on_leave) / s.expected) * 100) : null }))
      .sort((a, b) =>
        sort === "late"
          ? b.s.late - a.s.late || b.s.minutes_late - a.s.minutes_late
          : sort === "absent"
            ? b.s.absent - a.s.absent
            : sort === "rate"
              ? (a.rate ?? 101) - (b.rate ?? 101)
              : a.e.first_name.localeCompare(b.e.first_name),
      );
  }, [summary.data, people, q, company, department, sort]);

  const totals = rows.reduce(
    (t, r) => ({ expected: t.expected + r.s.expected, present: t.present + r.s.present, late: t.late + r.s.late, absent: t.absent + r.s.absent, leave: t.leave + r.s.on_leave }),
    { expected: 0, present: 0, late: 0, absent: 0, leave: 0 },
  );

  function exportCsv() {
    downloadCsv(`finchhr-attendance-summary-${ym}.csv`, [
      ["Month", "Staff ID", "Name", "Company", "Department", "Working days", "Present", "On time", "Late", "Minutes late", "Remote", "On leave", "Absent", "Attendance %", "Average arrival"],
      ...rows.map(({ s, e, rate }) => [ym, e.staff_id, fullName(e), e.company?.name, e.department?.name, s.expected, s.present, s.on_time, s.late, s.minutes_late, s.remote, s.on_leave, s.absent, rate ?? "", s.avg_check_in ?? ""]),
    ]);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Attendance" value={totals.expected ? `${Math.round(((totals.present + totals.leave) / totals.expected) * 100)}%` : "–"} sub="present or on leave" />
        <Stat label="Late arrivals" value={totals.late} sub={totals.present ? `${Math.round((totals.late / totals.present) * 100)}% of clock-ins` : undefined} tone="text-danger" />
        <Stat label="Days absent" value={totals.absent} tone="text-warning" />
        <Stat label="Days on leave" value={totals.leave} tone="text-violet" />
      </div>

      <div className="surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
          <OptionSelect value={ym} onChange={setYm} options={months} className="lg:w-48" />
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or Staff ID" className="bg-card pl-9" aria-label="Search" />
          </div>
          <OptionSelect
            value={company}
            onChange={(v) => {
              setCompany(v);
              setDepartment("");
            }}
            noneLabel="All companies"
            options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            className="lg:w-48"
          />
          <OptionSelect
            value={department}
            onChange={setDepartment}
            noneLabel="All departments"
            options={(departments.data ?? []).filter((d) => !company || d.company_id === company).map((d) => ({ value: d.id, label: d.name }))}
            className="lg:w-44"
          />
          <Button variant="outline" className="h-10 rounded-[10px]" onClick={exportCsv} disabled={!rows.length}>
            <Download className="size-4" />
            Export
          </Button>
        </div>

        {summary.isPending || employees.isPending ? (
          <Loading label="Adding up the month" />
        ) : summary.isError ? (
          <div className="p-4">
            <ErrorState message="Could not load the summary." onRetry={() => summary.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No one here" body="Try another month or filter." />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SortHead label="Employee" k="name" sort={sort} setSort={setSort} className="pl-4 text-left" />
                  <TableHead className="text-right">Days</TableHead>
                  <TableHead className="text-right">Present</TableHead>
                  <SortHead label="Late" k="late" sort={sort} setSort={setSort} />
                  <TableHead className="hidden text-right md:table-cell">Min late</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Remote</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Leave</TableHead>
                  <SortHead label="Absent" k="absent" sort={sort} setSort={setSort} />
                  <SortHead label="Rate" k="rate" sort={sort} setSort={setSort} />
                  <TableHead className="hidden pr-4 text-right lg:table-cell">Avg arrival</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ s, e, rate }) => (
                  <TableRow key={e.id}>
                    <TableCell className="pl-4">
                      <Link href={`/employees/${e.id}`} className="flex items-center gap-3 hover:text-primary">
                        <Avatar text={initials(e)} size={30} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{fullName(e)}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {e.staff_id}
                            {e.department ? ` · ${e.department.name}` : ""}
                          </span>
                        </span>
                      </Link>
                    </TableCell>
                    <Num v={s.expected} />
                    <Num v={s.present} />
                    <Num v={s.late} tone={s.late ? "text-danger font-semibold" : undefined} />
                    <Num v={s.minutes_late} className="hidden md:table-cell" muted />
                    <Num v={s.remote} className="hidden md:table-cell" muted />
                    <Num v={s.on_leave} className="hidden md:table-cell" muted />
                    <Num v={s.absent} tone={s.absent ? "text-warning font-semibold" : undefined} />
                    <TableCell className="text-right">
                      {rate === null ? (
                        <span className="text-muted-foreground">–</span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted sm:inline-block">
                            <span className={cn("block h-full rounded-full", rate >= 90 ? "bg-success" : rate >= 75 ? "bg-warning" : "bg-danger")} style={{ width: `${Math.min(100, rate)}%` }} />
                          </span>
                          <span className="tabular">{rate}%</span>
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="tabular hidden pr-4 text-right text-muted-foreground lg:table-cell">{s.avg_check_in ?? "–"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
          Days counts working days, not weekends or public holidays, from {start} to {end > lagosToday() ? "today" : end}. Rate is days present or on approved leave. Minutes late are counted from shift start.
        </p>
      </div>
    </div>
  );
}

function SortHead({ label, k, sort, setSort, className }: { label: string; k: Sort; sort: Sort; setSort: (s: Sort) => void; className?: string }) {
  return (
    <TableHead className={cn("text-right", className)}>
      <button type="button" onClick={() => setSort(k)} className={cn("inline-flex items-center gap-1 hover:text-foreground", sort === k && "text-foreground")}>
        {label}
        {sort === k ? <ArrowDownWideNarrow className="size-3.5" /> : null}
      </button>
    </TableHead>
  );
}

function Num({ v, tone, className, muted }: { v: number; tone?: string; className?: string; muted?: boolean }) {
  return <TableCell className={cn("tabular text-right", muted && "text-muted-foreground", tone, className)}>{v}</TableCell>;
}

function Stat({ label, value, sub, tone }: { label: string; value: number | string; sub?: string; tone?: string }) {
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
