"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Avatar, EmptyState, ErrorState, Field, Loading, PageHeader, Pill } from "@/components/app/bits";
import { OptionSelect, PersonPicker } from "@/components/app/controls";
import { FormDialog, useRpc } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ROLE_LABELS, type Role, type RoleAssignment } from "@/lib/api";
import { fullName, initials } from "@/lib/format";
import { useBuildings, useCompanies, useDepartments, useEmployees } from "@/lib/queries";
import { useAuth } from "@/providers/auth";

const ROLE_HELP: Record<Role, { scope: "none" | "company" | "company_optional" | "department" | "building"; text: string }> = {
  super_admin: { scope: "none", text: "Everything, including giving access to others." },
  hr_admin: { scope: "company_optional", text: "Manage staff, leave, attendance and settings. Pick a company to limit it, or leave it for the whole group." },
  gmd: { scope: "none", text: "Sees everyone across the group. Read only." },
  internal_audit: { scope: "none", text: "Sees everyone and the audit log. Read only." },
  operations_admin: { scope: "none", text: "Sees everyone across the group. Read only." },
  subsidiary_head: { scope: "company", text: "Sees everyone in one company." },
  department_head: { scope: "department", text: "Sees everyone in one department. To approve their leave, also make them the department head under Organisation." },
  branch_manager: { scope: "building", text: "Sees everyone based at one building." },
};
const ORDER: Role[] = ["super_admin", "hr_admin", "gmd", "internal_audit", "operations_admin", "subsidiary_head", "department_head", "branch_manager"];

export default function RolesPage() {
  const qc = useQueryClient();
  const { me, can } = useAuth();
  const isSuper = can("super_admin");
  const roles = useQuery({ queryKey: ["role-assignments"], queryFn: api.roleAssignments });
  const [q, setQ] = useState("");
  const [granting, setGranting] = useState(false);
  const { run } = useRpc();
  const refresh = () => qc.invalidateQueries({ queryKey: ["role-assignments"] });

  const people = useMemo(() => {
    const m = new Map<string, { person: NonNullable<RoleAssignment["employee"]>; roles: RoleAssignment[] }>();
    for (const r of roles.data ?? []) {
      if (!r.employee) continue;
      const p = m.get(r.employee_id) ?? { person: r.employee, roles: [] };
      p.roles.push(r);
      m.set(r.employee_id, p);
    }
    const term = q.trim().toLowerCase();
    return [...m.values()]
      .filter((p) => !term || `${fullName(p.person)} ${p.person.staff_id}`.toLowerCase().includes(term))
      .sort((a, b) => ORDER.indexOf(a.roles[0].role) - ORDER.indexOf(b.roles[0].role) || a.person.first_name.localeCompare(b.person.first_name));
  }, [roles.data, q]);

  const scopeOf = (r: RoleAssignment) => r.company?.name ?? r.department?.name ?? r.building?.name ?? (r.role === "hr_admin" ? "Whole group" : null);

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Roles and access"
        description="Who can use this console and what they can see. Everyone else only uses the staff app."
        actions={
          isSuper ? (
            <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setGranting(true)}>
              <Plus className="size-4" />
              Give access
            </Button>
          ) : null
        }
      />
      {!isSuper ? (
        <div className="flex items-center gap-3 rounded-[12px] border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          <Lock className="size-4" />
          Only super admins can change access.
        </div>
      ) : null}

      <div className="surface overflow-hidden">
        <div className="border-b border-border p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" className="bg-card pl-9" aria-label="Search people" />
          </div>
        </div>
        {roles.isPending ? (
          <Loading />
        ) : roles.isError ? (
          <div className="p-4">
            <ErrorState message="Could not load access." onRetry={() => roles.refetch()} />
          </div>
        ) : people.length === 0 ? (
          <EmptyState title="No one has console access" />
        ) : (
          <ul className="divide-y divide-border">
            {people.map(({ person, roles: rs }) => (
              <li key={person.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
                <Link href={`/employees/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3 hover:text-primary">
                  <Avatar text={initials(person)} size={36} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {fullName(person)}
                      {person.id === me?.id ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span> : null}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {person.staff_id}
                      {person.job_title ? ` · ${person.job_title}` : ""}
                      {person.status === "exited" ? " · exited, can't sign in" : ""}
                    </span>
                  </span>
                </Link>
                <div className="flex flex-wrap gap-1.5 sm:justify-end">
                  {rs.map((r) => (
                    <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pl-3 pr-1.5 text-xs">
                      <span className="font-medium">{ROLE_LABELS[r.role]}</span>
                      {scopeOf(r) ? <span className="text-muted-foreground">· {scopeOf(r)}</span> : null}
                      {isSuper ? (
                        <button
                          type="button"
                          className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-danger"
                          aria-label={`Remove ${ROLE_LABELS[r.role]} from ${fullName(person)}`}
                          onClick={() => {
                            if (window.confirm(`Remove ${ROLE_LABELS[r.role]} access from ${fullName(person)}?`)) void run(() => api.revokeRole(r.id), { after: refresh, success: "Access removed." });
                          }}
                        >
                          <X className="size-3.5" />
                        </button>
                      ) : (
                        <span className="w-1" />
                      )}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="surface p-5">
        <h2 className="mb-3 text-base font-semibold">What each role can do</h2>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
          {ORDER.map((r) => (
            <div key={r} className="flex gap-3">
              <dt className="w-36 shrink-0">
                <Pill tone={r === "super_admin" ? "danger" : r === "hr_admin" ? "info" : "neutral"}>{ROLE_LABELS[r]}</Pill>
              </dt>
              <dd className="text-sm text-muted-foreground">{ROLE_HELP[r].text}</dd>
            </div>
          ))}
        </dl>
      </div>

      {granting ? <GrantDialog onClose={() => setGranting(false)} onSaved={refresh} /> : null}
    </div>
  );
}

function GrantDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const employees = useEmployees();
  const companies = useCompanies();
  const departments = useDepartments();
  const buildings = useBuildings();
  const [person, setPerson] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [scope, setScope] = useState("");
  const help = role ? ROLE_HELP[role] : null;

  async function save() {
    if (!person || !role) return toast.error("Pick a person and a role.");
    if (help && help.scope !== "none" && help.scope !== "company_optional" && !scope) return toast.error("Pick where this role applies.");
    const res = await run(
      () =>
        api.grantRole(person, role, {
          company: help?.scope === "company" || help?.scope === "company_optional" ? scope || null : null,
          department: help?.scope === "department" ? scope : null,
          building: help?.scope === "building" ? scope : null,
        }),
      { after: onSaved, success: "Access given. They've been told." },
    );
    if (res.ok) onClose();
  }

  const scopeOptions =
    help?.scope === "department"
      ? (departments.data ?? []).map((d) => ({ value: d.id, label: d.name, hint: companies.data?.find((c) => c.id === d.company_id)?.code }))
      : help?.scope === "building"
        ? (buildings.data ?? []).map((b) => ({ value: b.id, label: b.name }))
        : (companies.data ?? []).map((c) => ({ value: c.id, label: c.name }));

  return (
    <FormDialog open onClose={onClose} title="Give console access" description="They sign in to the console with their Staff ID and a code, like the app." submitLabel="Give access" onSubmit={save} busy={busy}>
      <Field label="Person">
        <PersonPicker value={person} onChange={setPerson} people={employees.data ?? []} placeholder="Choose someone" />
      </Field>
      <Field label="Role" hint={help?.text}>
        <OptionSelect
          value={role}
          onChange={(v) => {
            setRole(v as Role);
            setScope("");
          }}
          placeholder="Choose a role"
          options={ORDER.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
        />
      </Field>
      {help && help.scope !== "none" ? (
        <Field label={help.scope === "department" ? "Department" : help.scope === "building" ? "Building" : "Company"}>
          <OptionSelect value={scope} onChange={setScope} noneLabel={help.scope === "company_optional" ? "Whole group" : undefined} placeholder="Choose" options={scopeOptions} />
        </Field>
      ) : null}
    </FormDialog>
  );
}
