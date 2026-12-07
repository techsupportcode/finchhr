"use client";

import { ChevronLeft, ChevronRight, Download, Search, Smartphone, Upload, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar, CompanyPill, EmptyState, ErrorState, Loading, PageHeader, StatusPill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { EmployeeRow } from "@/lib/api";
import { downloadCsv, EMPLOYMENT_TYPE_LABEL, fullName, initials, lagosToday, STATUS_LABEL, WORK_MODE_LABEL } from "@/lib/format";
import { useCompanies, useEmployees } from "@/lib/queries";
import { useAuth } from "@/providers/auth";

const PAGE = 50;
const STATUS_FILTERS = [
  { value: "current", label: "Current staff" },
  { value: "active", label: "Active" },
  { value: "probation", label: "Probation" },
  { value: "on_leave", label: "On leave" },
  { value: "notice", label: "Notice" },
  { value: "exited", label: "Exited" },
  { value: "all", label: "Everyone" },
];
const APP_FILTERS = [
  { value: "signed_up", label: "Using the app" },
  { value: "not_signed_up", label: "Not signed up" },
];

function matches(e: EmployeeRow, term: string) {
  if (!term) return true;
  return [fullName(e), e.first_name, e.last_name, e.other_names, e.staff_id, e.work_email, e.job_title, e.department?.name]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(term);
}

export default function EmployeesPage() {
  const router = useRouter();
  const { can } = useAuth();
  const employees = useEmployees();
  const companies = useCompanies();

  const [q, setQ] = useState("");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState("current");
  const [app, setApp] = useState("");
  const [page, setPage] = useState(0);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (employees.data ?? []).filter(
      (e) =>
        (status === "all" || (status === "current" ? e.status !== "exited" : e.status === status)) &&
        (!company || e.company_id === company) &&
        (!app || (app === "signed_up") === Boolean(e.auth_user_id)) &&
        matches(e, term),
    );
  }, [employees.data, q, company, status, app]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE, current * PAGE + PAGE);
  const filtered = Boolean(q || company || app || status !== "current");

  const reset = (fn: () => void) => {
    fn();
    setPage(0);
  };

  function exportCsv() {
    const header = ["Staff ID", "First name", "Last name", "Preferred name", "Company", "Department", "Job title", "Grade", "Line manager", "Work email", "Work phone", "Work mode", "Employment type", "Date joined", "Status", "Using the app"];
    const body = rows.map((e) => [
      e.staff_id,
      e.first_name,
      e.last_name,
      e.preferred_name,
      e.company?.name,
      e.department?.name,
      e.job_title,
      e.grade?.name,
      e.manager ? `${e.manager.first_name} ${e.manager.last_name}` : "",
      e.work_email,
      e.work_phone,
      WORK_MODE_LABEL[e.work_mode],
      EMPLOYMENT_TYPE_LABEL[e.employment_type],
      e.date_joined,
      STATUS_LABEL[e.status] ?? e.status,
      e.auth_user_id ? "Yes" : "No",
    ]);
    downloadCsv(`finchhr-employees-${lagosToday()}.csv`, [header, ...body]);
  }

  const canHire = can("super_admin", "hr_admin");

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Employees"
        description={employees.data ? `${employees.data.filter((e) => e.status !== "exited").length} current staff across the group` : "Everyone across the group"}
        actions={
          <>
            <Button variant="outline" className="h-10 rounded-[10px]" onClick={exportCsv} disabled={!rows.length}>
              <Download className="size-4" />
              Export
            </Button>
            {canHire ? (
              <Button asChild variant="outline" className="h-10 rounded-[10px]">
                <Link href="/employees/import">
                  <Upload className="size-4" />
                  Import
                </Link>
              </Button>
            ) : null}
            {canHire ? (
              <Link href="/employees/new" className="btn-primary inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-medium">
                <UserPlus className="size-4" />
                Add employee
              </Link>
            ) : null}
          </>
        }
      />

      <div className="surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => reset(() => setQ(e.target.value))} placeholder="Search name, Staff ID, email or job title" className="bg-card pl-9" aria-label="Search employees" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex">
            <OptionSelect
              value={company}
              onChange={(v) => reset(() => setCompany(v))}
              noneLabel="All companies"
              options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
              className="lg:w-52"
            />
            <OptionSelect value={status} onChange={(v) => reset(() => setStatus(v || "current"))} options={STATUS_FILTERS} className="lg:w-40" />
            <OptionSelect value={app} onChange={(v) => reset(() => setApp(v))} noneLabel="App: any" options={APP_FILTERS} className="lg:w-40" />
          </div>
        </div>

        {employees.isPending ? (
          <Loading label="Loading staff" />
        ) : employees.isError ? (
          <div className="p-4">
            <ErrorState message="Could not load employees." onRetry={() => employees.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={filtered ? "No one matches" : "No employees yet"}
            body={filtered ? "Try a different search or clear the filters." : "Add your first employee to get started."}
            action={
              filtered ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() =>
                    reset(() => {
                      setQ("");
                      setCompany("");
                      setStatus("current");
                      setApp("");
                    })
                  }
                >
                  Clear filters
                </Button>
              ) : null
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Employee</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead className="hidden md:table-cell">Department</TableHead>
                  <TableHead className="hidden lg:table-cell">Line manager</TableHead>
                  <TableHead className="hidden sm:table-cell">App</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((e) => (
                  <TableRow key={e.id} className="cursor-pointer" onClick={() => router.push(`/employees/${e.id}`)}>
                    <TableCell className="pl-4">
                      <Link href={`/employees/${e.id}`} className="flex items-center gap-3 outline-none" onClick={(ev) => ev.stopPropagation()}>
                        <Avatar text={initials(e)} size={34} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{fullName(e)}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {e.staff_id}
                            {e.job_title ? ` · ${e.job_title}` : ""}
                          </span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>{e.company ? <CompanyPill code={e.company.code} color={e.company.brand_color} /> : "–"}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{e.department?.name ?? "–"}</TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{e.manager ? `${e.manager.first_name} ${e.manager.last_name}` : "–"}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {e.auth_user_id ? (
                        <span className="inline-flex items-center gap-1 text-xs text-success">
                          <Smartphone className="size-3.5" />
                          Signed up
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not yet</span>
                      )}
                    </TableCell>
                    <TableCell className="pr-4">
                      <StatusPill status={e.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
              <span className="tabular">
                {current * PAGE + 1}–{Math.min(rows.length, (current + 1) * PAGE)} of {rows.length}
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
      </div>
    </div>
  );
}
