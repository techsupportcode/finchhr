"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, Loading, PageHeader, Pill } from "@/components/app/bits";
import { OptionSelect, PersonPicker } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { api, type AuditRow, type EmployeeRow } from "@/lib/api";
import { dateOf, fullName, STATUS_LABEL, timeOf } from "@/lib/format";
import { useEmployees } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth";

const ENTITY: Record<string, string> = {
  employees: "Employee record",
  employee_private: "Personal details",
  role_assignments: "Console access",
  devices: "Phone",
  attendance: "Attendance",
  leave_requests: "Leave request",
  leave_entitlements: "Leave entitlement",
  leave_types: "Leave type",
  companies: "Company",
  buildings: "Building",
  departments: "Department",
  grades: "Grade",
  public_holidays: "Public holiday",
  announcements: "Announcement",
};
const ACTION: Record<string, { label: string; tone: "success" | "info" | "danger" }> = {
  insert: { label: "Added", tone: "success" },
  update: { label: "Changed", tone: "info" },
  delete: { label: "Removed", tone: "danger" },
  import: { label: "Imported", tone: "success" },
};
const SKIP = new Set(["updated_at", "created_at", "last_seen_at"]);

function changed(r: AuditRow) {
  const b = r.before ?? {};
  const a = r.after ?? {};
  const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
  return [...keys].filter((k) => !SKIP.has(k) && JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null));
}

function show(v: unknown) {
  if (v === null || v === undefined || v === "") return "empty";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return `${dateOf(v, { day: "numeric", month: "short", year: "numeric" })}, ${timeOf(v)}`;
  if (typeof v === "string" && STATUS_LABEL[v]) return STATUS_LABEL[v];
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "none";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function subject(r: AuditRow, people: Map<string, EmployeeRow>) {
  const row = (r.after ?? r.before ?? {}) as Record<string, unknown>;
  const empId = r.entity === "employees" ? r.entity_id : (row.employee_id as string | undefined);
  const e = empId ? people.get(empId) : undefined;
  if (e) return fullName(e);
  if (r.entity === "employees") return `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() || "Employee";
  if (r.action === "import") return `${Number(row.added ?? 0).toLocaleString("en-GB")} days for ${Number(row.people ?? 0).toLocaleString("en-GB")} people`;
  return (row.name as string) ?? (row.title as string) ?? (row.code as string) ?? (row.leave_type as string) ?? "";
}

export default function AuditPage() {
  const { can } = useAuth();
  const allowed = can("super_admin", "internal_audit");
  const employees = useEmployees();
  const people = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);
  const [entity, setEntity] = useState("");
  const [actor, setActor] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  const log = useInfiniteQuery({
    queryKey: ["audit", entity, actor],
    queryFn: ({ pageParam }) => api.audit({ before: pageParam ?? undefined, entity: entity || undefined, actor: actor || undefined }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.length === 100 ? last[last.length - 1].id : undefined),
    enabled: allowed,
  });
  const rows = log.data?.pages.flat() ?? [];

  if (!allowed) {
    return (
      <div className="page-enter flex flex-col gap-6">
        <PageHeader title="Audit log" />
        <div className="surface">
          <EmptyState title="Super admins and internal audit only" body="The audit log shows every change made in FinchHR." />
        </div>
      </div>
    );
  }

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader title="Audit log" description="Every change to people, access, leave, attendance and settings: who made it and when. Bank numbers are never stored here." />
      <div className="surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row">
          <OptionSelect value={entity} onChange={setEntity} noneLabel="Everything" options={Object.entries(ENTITY).map(([value, label]) => ({ value, label }))} className="sm:w-56" />
          <div className="sm:w-72">
            <PersonPicker value={actor} onChange={setActor} people={employees.data ?? []} placeholder="Changes by anyone" />
          </div>
        </div>
        {log.isPending ? (
          <Loading label="Loading the log" />
        ) : log.isError ? (
          <div className="p-4">
            <ErrorState message="Could not load the audit log." onRetry={() => log.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="Nothing here yet" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const keys = changed(r);
              const by = r.actor_employee_id ? people.get(r.actor_employee_id) : null;
              const a = ACTION[r.action] ?? { label: r.action, tone: "info" as const };
              const expanded = open === r.id;
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => setOpen(expanded ? null : r.id)} className="flex w-full items-start gap-4 px-4 py-3 text-left hover:bg-muted/50" aria-expanded={expanded}>
                    <span className="tabular w-28 shrink-0 text-xs text-muted-foreground">
                      {dateOf(r.created_at, { day: "numeric", month: "short" })}
                      <br />
                      {timeOf(r.created_at)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm">
                        <Pill tone={a.tone}>{a.label}</Pill>
                        <span className="font-medium">{ENTITY[r.entity] ?? r.entity}</span>
                        {subject(r, people) ? <span className="text-muted-foreground">· {subject(r, people)}</span> : null}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        By {by ? fullName(by) : r.actor_employee_id ? "someone no longer listed" : "the system"}
                        {r.action === "update" && keys.length ? ` · ${keys.slice(0, 4).join(", ").replace(/_/g, " ")}${keys.length > 4 ? ` and ${keys.length - 4} more` : ""}` : ""}
                      </span>
                    </span>
                    <ChevronDown className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
                  </button>
                  {expanded ? (
                    <div className="px-4 pb-4 sm:pl-36">
                      <div className="overflow-hidden rounded-[12px] border border-border text-sm">
                        {(r.action === "update" ? keys : Object.keys((r.after ?? r.before) as object).filter((k) => !SKIP.has(k))).map((k) => (
                          <div key={k} className="grid grid-cols-[minmax(0,160px)_1fr] gap-3 border-b border-border px-3 py-2 last:border-b-0">
                            <span className="text-muted-foreground">{k.replace(/_/g, " ")}</span>
                            {r.action === "update" ? (
                              <span className="flex min-w-0 flex-wrap items-center gap-2 break-all">
                                <span className="text-muted-foreground line-through decoration-muted-foreground/40">{show(r.before?.[k])}</span>
                                <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                                <span className="font-medium">{show(r.after?.[k])}</span>
                              </span>
                            ) : (
                              <span className="break-all">{show(((r.after ?? r.before) as Record<string, unknown>)[k])}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {log.hasNextPage ? (
          <div className="border-t border-border p-3 text-center">
            <Button variant="ghost" onClick={() => log.fetchNextPage()} disabled={log.isFetchingNextPage}>
              {log.isFetchingNextPage ? "Loading" : "Show older"}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
