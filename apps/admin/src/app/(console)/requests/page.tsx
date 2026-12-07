"use client";

import { useQuery } from "@tanstack/react-query";
import { Landmark, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading, PageHeader, StatusPill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { ChangeSheet } from "@/components/requests/ChangeSheet";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type ProfileChange } from "@/lib/api";
import { dateOf, fullName, initials } from "@/lib/format";
import { BANK_KEYS, fieldLabel } from "@/lib/privateFields";
import { useCompanies } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth";

function ago(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
}

export default function StaffRequestsPage() {
  const { me, can } = useAuth();
  const pending = useQuery({ queryKey: ["changes", "pending"], queryFn: api.pendingChanges, refetchInterval: 60_000 });
  const decided = useQuery({ queryKey: ["changes", "decided"], queryFn: api.decidedChanges });
  const companies = useCompanies();

  const [view, setView] = useState<"waiting" | "decided">("waiting");
  const [q, setQ] = useState("");
  const [company, setCompany] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const source = view === "waiting" ? pending : decided;
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (source.data ?? []).filter(
      (c) =>
        (!company || c.employee?.company_id === company) &&
        (!term || `${c.employee ? fullName(c.employee) : ""} ${c.employee?.first_name ?? ""} ${c.employee?.staff_id ?? ""}`.toLowerCase().includes(term)),
    );
  }, [source.data, q, company]);

  const all = [...(pending.data ?? []), ...(decided.data ?? [])];
  const selected: ProfileChange | null = all.find((c) => c.id === selectedId) ?? null;
  const isHr = can("super_admin", "hr_admin");
  const count = pending.data?.length ?? 0;

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Staff requests"
        description={count ? `${count} change${count === 1 ? "" : "s"} to personal details waiting for you` : "Changes staff ask for in the app to their personal, bank and next of kin details"}
      />

      <div className="surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
          <div className="flex gap-1.5" role="tablist" aria-label="Filter requests">
            {(
              [
                ["waiting", "Waiting", pending.data?.length ?? 0],
                ["decided", "Closed", decided.data?.length ?? 0],
              ] as const
            ).map(([v, label, n]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
                  view === v ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {label}
                <span className={cn("tabular rounded-full px-1.5 text-xs", view === v ? "bg-primary text-primary-foreground" : "bg-muted")}>{n}</span>
              </button>
            ))}
          </div>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or Staff ID" className="bg-card pl-9" aria-label="Search requests" />
          </div>
          <OptionSelect value={company} onChange={setCompany} noneLabel="All companies" options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} className="lg:w-52" />
        </div>

        {source.isPending ? (
          <Loading label="Loading requests" />
        ) : source.isError ? (
          <div className="p-4">
            <ErrorState message="Could not load requests." onRetry={() => source.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={view === "waiting" ? "Nothing waiting" : "No closed requests"}
            body={view === "waiting" ? "When staff ask to change their details in the app, it shows up here for you to check." : "Approved, declined and cancelled requests show here."}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Employee</TableHead>
                <TableHead>Wants to change</TableHead>
                <TableHead className="hidden lg:table-cell">Their note</TableHead>
                <TableHead className="pr-4 text-right">{view === "waiting" ? "Sent" : "Outcome"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => {
                const keys = Object.keys(c.changes);
                const bank = keys.some((k) => BANK_KEYS.has(k));
                return (
                  <TableRow key={c.id} className="cursor-pointer" onClick={() => setSelectedId(c.id)}>
                    <TableCell className="pl-4">
                      <button type="button" className="flex items-center gap-3 text-left outline-none" onClick={(ev) => (ev.stopPropagation(), setSelectedId(c.id))}>
                        {c.employee ? <Avatar text={initials(c.employee)} size={34} /> : null}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{c.employee ? fullName(c.employee) : "Unknown"}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {c.employee?.staff_id}
                            {c.employee?.company ? ` · ${c.employee.company.code}` : ""}
                          </span>
                        </span>
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {bank && view === "waiting" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
                            <Landmark className="size-3" />
                            Bank change
                          </span>
                        ) : null}
                        {keys.slice(0, 3).map((k) => (
                          <span key={k} className="rounded-full border border-border px-2 py-0.5 text-xs">
                            {fieldLabel(k)}
                          </span>
                        ))}
                        {keys.length > 3 ? <span className="text-xs text-muted-foreground">+{keys.length - 3} more</span> : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[280px] truncate text-muted-foreground lg:table-cell">{c.note ?? "–"}</TableCell>
                    <TableCell className="pr-4 text-right">
                      {view === "waiting" ? (
                        <span className="text-muted-foreground">{ago(c.created_at)}</span>
                      ) : (
                        <span className="inline-flex flex-col items-end gap-0.5">
                          <StatusPill status={c.status} />
                          <span className="text-xs text-muted-foreground">{dateOf(c.reviewed_at ?? c.created_at, { day: "numeric", month: "short" })}</span>
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <ChangeSheet change={selected} onClose={() => setSelectedId(null)} canDecide={isHr && selected?.employee_id !== me?.id} />
    </div>
  );
}
