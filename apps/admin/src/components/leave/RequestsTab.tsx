"use client";

import { Download, Paperclip, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading, StatusPill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LeaveRequest } from "@/lib/api";
import { dateOf, dateRange, downloadCsv, fullName, initials, STATUS_LABEL } from "@/lib/format";
import { useCompanies } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useLeaveBetween, useLeaveTypes, useOpenLeave } from "./data";
import { RequestSheet } from "./RequestSheet";

type View = "hr" | "manager" | "approved" | "declined" | "cancelled" | "all";

function ago(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
}

export function RequestsTab({ year, canDecide }: { year: number; canDecide: (r: LeaveRequest) => boolean }) {
  const open = useOpenLeave();
  const range = useLeaveBetween(`${year}-01-01`, `${year}-12-31`);
  const companies = useCompanies();
  const types = useLeaveTypes();

  const [view, setView] = useState<View>("hr");
  const [q, setQ] = useState("");
  const [company, setCompany] = useState("");
  const [type, setType] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const all = useMemo(() => {
    const map = new Map<string, LeaveRequest>();
    for (const r of range.data ?? []) map.set(r.id, r);
    for (const r of open.data ?? []) map.set(r.id, r);
    return [...map.values()];
  }, [open.data, range.data]);

  const counts = useMemo(() => {
    const c = { hr: 0, manager: 0, approved: 0, declined: 0, cancelled: 0, all: range.data?.length ?? 0 };
    for (const r of open.data ?? []) {
      if (r.status === "manager_approved") c.hr++;
      else c.manager++;
    }
    for (const r of range.data ?? []) if (r.status === "approved" || r.status === "declined" || r.status === "cancelled") c[r.status]++;
    return c;
  }, [open.data, range.data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const source = view === "hr" || view === "manager" ? (open.data ?? []) : (range.data ?? []);
    return source
      .filter((r) => (view === "hr" ? r.status === "manager_approved" : view === "manager" ? r.status === "pending" : view === "all" || r.status === view))
      .filter((r) => !company || r.employee?.company_id === company)
      .filter((r) => !type || r.leave_type === type)
      .filter((r) => !term || `${r.employee ? fullName(r.employee) : ""} ${r.employee?.first_name ?? ""} ${r.employee?.staff_id ?? ""} ${r.reason}`.toLowerCase().includes(term))
      .sort((a, b) => (view === "hr" || view === "manager" ? a.created_at.localeCompare(b.created_at) : b.start_date.localeCompare(a.start_date)));
  }, [open.data, range.data, view, q, company, type]);

  const selected = all.find((r) => r.id === selectedId) ?? null;
  const loading = view === "hr" || view === "manager" ? open.isPending : range.isPending;
  const failed = view === "hr" || view === "manager" ? open.isError : range.isError;

  const chips: { v: View; label: string }[] = [
    { v: "hr", label: "Needs HR" },
    { v: "manager", label: "With managers" },
    { v: "approved", label: "Approved" },
    { v: "declined", label: "Declined" },
    { v: "cancelled", label: "Cancelled" },
    { v: "all", label: `All ${year}` },
  ];

  function exportCsv() {
    downloadCsv(`finchhr-leave-${view}-${year}.csv`, [
      ["Staff ID", "Name", "Company", "Department", "Leave type", "Start", "End", "Working days", "Status", "Reason", "Requested", "Manager", "HR note"],
      ...rows.map((r) => [
        r.employee?.staff_id,
        r.employee ? fullName(r.employee) : "",
        r.employee?.company?.name,
        r.employee?.department?.name,
        r.type?.name ?? r.leave_type,
        r.start_date,
        r.end_date,
        r.working_days,
        STATUS_LABEL[r.status] ?? r.status,
        r.reason,
        r.created_at.slice(0, 10),
        r.manager ? fullName(r.manager) : "",
        r.hr_note,
      ]),
    ]);
  }

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter requests">
          {chips.map((c) => (
            <button
              key={c.v}
              type="button"
              role="tab"
              aria-selected={view === c.v}
              onClick={() => setView(c.v)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
                view === c.v ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {c.label}
              <span className={cn("tabular rounded-full px-1.5 text-xs", view === c.v ? "bg-primary text-primary-foreground" : "bg-muted")}>{counts[c.v]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, Staff ID or reason" className="bg-card pl-9" aria-label="Search leave" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex">
            <OptionSelect value={company} onChange={setCompany} noneLabel="All companies" options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} className="lg:w-52" />
            <OptionSelect value={type} onChange={setType} noneLabel="All leave types" options={(types.data ?? []).map((t) => ({ value: t.code, label: t.name }))} className="lg:w-44" />
            <Button variant="outline" className="h-10 rounded-[10px]" onClick={exportCsv} disabled={!rows.length}>
              <Download className="size-4" />
              Export
            </Button>
          </div>
        </div>
      </div>

      {loading ? (
        <Loading label="Loading leave" />
      ) : failed ? (
        <div className="p-4">
          <ErrorState message="Could not load leave requests." onRetry={() => (open.refetch(), range.refetch())} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={view === "hr" ? "Nothing waiting for HR" : view === "manager" ? "Nothing with managers" : "No requests here"}
          body={view === "hr" ? "New requests show up here once a manager recommends them, or straight away for staff without a manager." : "Try another filter."}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Employee</TableHead>
              <TableHead>Leave</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead className="text-right">Days</TableHead>
              <TableHead className="hidden md:table-cell">Status</TableHead>
              <TableHead className="hidden pr-4 lg:table-cell">{view === "hr" || view === "manager" ? "Waiting" : "Requested"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => setSelectedId(r.id)}>
                <TableCell className="pl-4">
                  <button type="button" className="flex items-center gap-3 text-left outline-none" onClick={(ev) => (ev.stopPropagation(), setSelectedId(r.id))}>
                    {r.employee ? <Avatar text={initials(r.employee)} size={34} /> : null}
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.employee ? fullName(r.employee) : "Unknown"}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.employee?.staff_id}
                        {r.employee?.company ? ` · ${r.employee.company.code}` : ""}
                        {r.employee?.department ? ` · ${r.employee.department.name}` : ""}
                      </span>
                    </span>
                  </button>
                </TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-1.5">
                    {r.type?.name ?? r.leave_type}
                    {r.attachment_path ? <Paperclip className="size-3.5 text-muted-foreground" aria-label="Has a document" /> : null}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap">{dateRange(r.start_date, r.end_date)}</TableCell>
                <TableCell className="tabular text-right">{Number(r.working_days)}</TableCell>
                <TableCell className="hidden md:table-cell">
                  {r.status === "pending" && r.manager ? (
                    <span className="text-sm text-muted-foreground">With {fullName(r.manager)}</span>
                  ) : (
                    <StatusPill status={r.status} />
                  )}
                </TableCell>
                <TableCell className="hidden pr-4 text-muted-foreground lg:table-cell">
                  {view === "hr" || view === "manager" ? ago(r.created_at) : dateOf(r.created_at, { day: "numeric", month: "short" })}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <RequestSheet request={selected} onClose={() => setSelectedId(null)} others={all} canDecide={canDecide} />
    </div>
  );
}
