"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type BalanceRow, type EmployeeRow } from "@/lib/api";
import { downloadCsv, fullName, initials } from "@/lib/format";
import { useCompanies, useEmployees } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useHrBalances, useLeaveTypes } from "./data";
import { EditDaysDialog, type DaysEdit } from "./EditDaysDialog";

const PAGE = 50;

export function BalancesTab({ year, canEdit }: { year: number; canEdit: boolean }) {
  const qc = useQueryClient();
  const balances = useHrBalances(year);
  const employees = useEmployees();
  const companies = useCompanies();
  const types = useLeaveTypes();

  const [q, setQ] = useState("");
  const [company, setCompany] = useState("");
  const [low, setLow] = useState(false);
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<DaysEdit | null>(null);

  const columns = (types.data ?? []).filter((t) => t.counts_balance);

  const byPerson = useMemo(() => {
    const m = new Map<string, Map<string, BalanceRow>>();
    for (const b of balances.data ?? []) {
      const inner = m.get(b.employee_id) ?? new Map<string, BalanceRow>();
      inner.set(b.leave_type, b);
      m.set(b.employee_id, inner);
    }
    return m;
  }, [balances.data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (employees.data ?? [])
      .filter((e) => byPerson.has(e.id))
      .filter((e) => !company || e.company_id === company)
      .filter((e) => !term || `${fullName(e)} ${e.first_name} ${e.staff_id}`.toLowerCase().includes(term))
      .filter((e) => !low || [...(byPerson.get(e.id)?.values() ?? [])].some((b) => b.leave_type === "annual" && Number(b.remaining) <= 3));
  }, [employees.data, byPerson, q, company, low]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE, current * PAGE + PAGE);

  function openEdit(e: EmployeeRow, b: BalanceRow, typeName: string) {
    setEdit({
      title: `${typeName} for ${e.preferred_name || e.first_name}`,
      description: b.overridden
        ? `${year}: ${Number(b.entitled)} days, set just for them. ${Number(b.taken)} taken, ${Number(b.pending)} pending.`
        : `${year}: ${Number(b.entitled)} days from the company or group default. Set a personal number, for example for carried-over days.`,
      current: Number(b.entitled),
      clearLabel: b.overridden ? "Use the default" : null,
      save: (days) => api.setEntitlement(b.leave_type, year, days, { employee: e.id }),
    });
  }

  function exportCsv() {
    downloadCsv(`finchhr-leave-balances-${year}.csv`, [
      ["Staff ID", "Name", "Company", ...columns.flatMap((t) => [`${t.name} entitled`, `${t.name} taken`, `${t.name} pending`, `${t.name} left`])],
      ...rows.map((e) => {
        const m = byPerson.get(e.id);
        return [
          e.staff_id,
          fullName(e),
          e.company?.name,
          ...columns.flatMap((t): (number | string)[] => {
            const b = m?.get(t.code);
            return b ? [Number(b.entitled), Number(b.taken), Number(b.pending), Number(b.remaining)] : ["", "", "", ""];
          }),
        ];
      }),
    ]);
  }

  const loading = balances.isPending || employees.isPending || types.isPending;

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder="Search name or Staff ID"
            className="bg-card pl-9"
            aria-label="Search balances"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex">
          <OptionSelect
            value={company}
            onChange={(v) => {
              setCompany(v);
              setPage(0);
            }}
            noneLabel="All companies"
            options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            className="lg:w-52"
          />
          <OptionSelect
            value={low ? "low" : ""}
            onChange={(v) => {
              setLow(v === "low");
              setPage(0);
            }}
            noneLabel="Everyone"
            options={[{ value: "low", label: "3 or fewer annual days left" }]}
            className="lg:w-60"
          />
          <Button variant="outline" className="h-10 rounded-[10px]" onClick={exportCsv} disabled={!rows.length}>
            <Download className="size-4" />
            Export
          </Button>
        </div>
      </div>

      {loading ? (
        <Loading label="Working out balances" />
      ) : balances.isError || employees.isError ? (
        <div className="p-4">
          <ErrorState message="Could not load balances." onRetry={() => (balances.refetch(), employees.refetch())} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="No one matches" body="Try a different search or company." />
      ) : (
        <>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Employee</TableHead>
                  {columns.map((t) => (
                    <TableHead key={t.code} className="text-center">
                      {t.name.replace(/ leave$/i, "")}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((e) => {
                  const m = byPerson.get(e.id);
                  return (
                    <TableRow key={e.id}>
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
                      {columns.map((t) => {
                        const b = m?.get(t.code);
                        if (!b) return <TableCell key={t.code} className="text-center text-muted-foreground/50">–</TableCell>;
                        const left = Number(b.remaining);
                        const cell = (
                          <>
                            <span className={cn("tabular text-[15px] font-semibold", left < 0 ? "text-danger" : left <= 3 && t.code === "annual" ? "text-warning" : "")}>{left}</span>
                            <span className="tabular text-xs text-muted-foreground"> / {Number(b.entitled)}</span>
                            {b.overridden ? <span className="ml-1 inline-block size-1.5 -translate-y-1.5 rounded-full bg-primary" title="Set just for them" /> : null}
                            {Number(b.pending) > 0 ? <span className="block text-[11px] text-muted-foreground">{Number(b.pending)} pending</span> : null}
                          </>
                        );
                        return (
                          <TableCell key={t.code} className="p-1 text-center">
                            {canEdit && e.status !== "exited" ? (
                              <button
                                type="button"
                                onClick={() => openEdit(e, b, t.name)}
                                className="w-full rounded-lg px-2 py-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={`${t.name} for ${fullName(e)}: ${left} of ${Number(b.entitled)} days left. Change entitlement`}
                              >
                                {cell}
                              </button>
                            ) : (
                              <div className="px-2 py-1.5">{cell}</div>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground">
            <span>
              Days left / entitled for {year}. <span className="inline-block size-1.5 -translate-y-0.5 rounded-full bg-primary" /> means set just for that person.
              {canEdit ? " Click a number to change it." : ""}
            </span>
            {pages > 1 ? (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="size-8" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="tabular px-1">
                  {current + 1} / {pages}
                </span>
                <Button variant="ghost" size="icon" className="size-8" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            ) : null}
          </div>
        </>
      )}

      <EditDaysDialog edit={edit} onClose={() => setEdit(null)} onSaved={() => Promise.all([qc.invalidateQueries({ queryKey: ["hr-balances"] }), qc.invalidateQueries({ queryKey: ["balances"] })])} />
    </div>
  );
}
