"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CompanyPill, EmptyState, ErrorState, Field, Loading } from "@/components/app/bits";
import { OptionSelect, PersonPicker } from "@/components/app/controls";
import { FormDialog, useRpc } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type DepartmentFull } from "@/lib/api";
import { fullName } from "@/lib/format";
import { useCompanies, useEmployees } from "@/lib/queries";

export function DepartmentsTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const departments = useQuery({ queryKey: ["departments-full"], queryFn: api.departmentsFull });
  const companies = useCompanies();
  const employees = useEmployees();
  const [company, setCompany] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<DepartmentFull | "new" | null>(null);
  const { run } = useRpc();

  const people = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of employees.data ?? []) if (e.department_id && e.status !== "exited") m.set(e.department_id, (m.get(e.department_id) ?? 0) + 1);
    return m;
  }, [employees.data]);
  const companyById = useMemo(() => new Map((companies.data ?? []).map((c) => [c.id, c])), [companies.data]);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["departments-full"] }), qc.invalidateQueries({ queryKey: ["departments"] })]);

  if (departments.isPending) return <Loading />;
  if (departments.isError) return <ErrorState message="Could not load departments." onRetry={() => departments.refetch()} />;

  const term = q.trim().toLowerCase();
  const rows = departments.data
    .filter((d) => (!company || d.company_id === company) && (!term || d.name.toLowerCase().includes(term)))
    .sort((a, b) => (companyById.get(a.company_id)?.name ?? "").localeCompare(companyById.get(b.company_id)?.name ?? "") || a.name.localeCompare(b.name));

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search departments" className="bg-card pl-9" aria-label="Search departments" />
        </div>
        <OptionSelect value={company} onChange={setCompany} noneLabel="All companies" options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} className="lg:w-56" />
        {canEdit ? (
          <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setEdit("new")}>
            <Plus className="size-4" />
            Add department
          </Button>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No departments" body="Add departments so staff can be grouped and heads can approve leave." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Department</TableHead>
              <TableHead>Company</TableHead>
              <TableHead className="hidden md:table-cell">Head</TableHead>
              <TableHead className="text-right">Staff</TableHead>
              {canEdit ? <TableHead className="w-12 pr-4" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((d) => {
              const c = companyById.get(d.company_id);
              const head = d.head_employee_id ? people.get(d.head_employee_id) : null;
              const n = counts.get(d.id) ?? 0;
              return (
                <TableRow key={d.id} className={canEdit ? "cursor-pointer" : undefined} onClick={() => canEdit && setEdit(d)}>
                  <TableCell className="pl-4 font-medium">{d.name}</TableCell>
                  <TableCell>{c ? <CompanyPill code={c.code} color={c.brand_color} /> : "–"}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{head ? fullName(head) : "–"}</TableCell>
                  <TableCell className="tabular text-right">{n}</TableCell>
                  {canEdit ? (
                    <TableCell className="pr-4 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-danger"
                        disabled={n > 0}
                        title={n > 0 ? "Move staff out first" : "Delete"}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm(`Delete ${d.name}?`)) void run(() => api.deleteDepartment(d.id), { after: refresh, success: "Department deleted." });
                        }}
                        aria-label={`Delete ${d.name}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {edit ? <DepartmentDialog department={edit === "new" ? null : edit} defaultCompany={company} onClose={() => setEdit(null)} onSaved={refresh} /> : null}
    </div>
  );
}

function DepartmentDialog({ department, defaultCompany, onClose, onSaved }: { department: DepartmentFull | null; defaultCompany: string; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const companies = useCompanies();
  const employees = useEmployees();
  const [name, setName] = useState(department?.name ?? "");
  const [company, setCompany] = useState(department?.company_id ?? defaultCompany);
  const [head, setHead] = useState(department?.head_employee_id ?? "");

  async function save() {
    if (!name.trim() || !company) return toast.error("Add a name and pick a company.");
    const res = await run(() => api.saveDepartment(department?.id ?? null, { name: name.trim(), company_id: company, head_employee_id: head }), {
      after: onSaved,
      success: department ? "Department saved." : "Department added.",
    });
    if (res.ok) onClose();
  }

  return (
    <FormDialog open onClose={onClose} title={department ? department.name : "Add department"} onSubmit={save} busy={busy}>
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ticketing" />
      </Field>
      <Field label="Company">
        <OptionSelect
          value={company}
          onChange={(v) => {
            setCompany(v);
            setHead("");
          }}
          placeholder="Choose a company"
          options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
        />
      </Field>
      <Field label="Head of department" hint="Approves leave for staff with no line manager.">
        <PersonPicker value={head} onChange={setHead} people={(employees.data ?? []).filter((e) => e.company_id === company)} placeholder="No head" />
      </Field>
    </FormDialog>
  );
}
