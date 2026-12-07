"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState, Field, Loading, Pill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { FormDialog, useRpc } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type CompanyFull } from "@/lib/api";
import { useEmployees } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const t = (v: string | null | undefined) => (v ? v.slice(0, 5) : "");
const dayList = (d: number[]) => (d.length ? d.map((x) => DAYS[x - 1]).join(", ") : "None");

export function CompaniesTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const companies = useQuery({ queryKey: ["companies-full"], queryFn: api.companiesFull });
  const employees = useEmployees();
  const [edit, setEdit] = useState<CompanyFull | "new" | null>(null);

  if (companies.isPending) return <Loading />;
  if (companies.isError) return <ErrorState message="Could not load companies." onRetry={() => companies.refetch()} />;
  const headcount = (id: string) => (employees.data ?? []).filter((e) => e.company_id === id && e.status !== "exited").length;

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Companies and working hours</h2>
          <p className="text-sm text-muted-foreground">Shift times and clock-in hours for each company. A building can set its own shift start.</p>
        </div>
        {canEdit ? (
          <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setEdit("new")}>
            <Plus className="size-4" />
            Add company
          </Button>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Company</TableHead>
              <TableHead>Shift</TableHead>
              <TableHead>Late after</TableHead>
              <TableHead className="hidden md:table-cell">Clock-in hours</TableHead>
              <TableHead className="hidden lg:table-cell">Working days</TableHead>
              <TableHead className="hidden lg:table-cell">Hybrid staff home on</TableHead>
              <TableHead className="pr-4 text-right">Staff</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {companies.data.map((c) => (
              <TableRow key={c.id} className={cn(canEdit && "cursor-pointer")} onClick={() => canEdit && setEdit(c)}>
                <TableCell className="pl-4">
                  <span className="flex items-center gap-2.5">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: c.brand_color ?? "var(--primary)" }} />
                    <span>
                      <span className="block font-medium">{c.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.code} · {c.kind === "group" ? "Group" : c.kind === "affiliate" ? "Affiliate" : "Subsidiary"}
                        {!c.active ? " · inactive" : ""}
                      </span>
                    </span>
                  </span>
                </TableCell>
                <TableCell className="tabular">
                  {t(c.shift_start)} to {t(c.shift_end)}
                </TableCell>
                <TableCell>
                  <Pill tone="warning">{c.grace_minutes} min grace</Pill>
                </TableCell>
                <TableCell className="tabular hidden md:table-cell">
                  {t(c.check_in_from)} to {t(c.check_in_until)}
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">{dayList(c.working_days)}</TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">{dayList(c.hybrid_remote_days)}</TableCell>
                <TableCell className="tabular pr-4 text-right">{headcount(c.id)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {edit ? (
        <CompanyDialog
          company={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => Promise.all([qc.invalidateQueries({ queryKey: ["companies-full"] }), qc.invalidateQueries({ queryKey: ["companies"] })])}
        />
      ) : null}
    </div>
  );
}

function DayPicker({ value, onChange, allowed }: { value: number[]; onChange: (v: number[]) => void; allowed?: number[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {DAYS.map((d, i) => {
        const n = i + 1;
        const on = value.includes(n);
        const disabled = allowed ? !allowed.includes(n) : false;
        return (
          <button
            key={d}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== n) : [...value, n].sort())}
            className={cn(
              "h-9 w-12 rounded-[10px] border text-sm transition-colors disabled:opacity-40",
              on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted",
            )}
          >
            {d}
          </button>
        );
      })}
    </div>
  );
}

function CompanyDialog({ company, onClose, onSaved }: { company: CompanyFull | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const [name, setName] = useState(company?.name ?? "");
  const [code, setCode] = useState(company?.code ?? "");
  const [kind, setKind] = useState(company?.kind ?? "subsidiary");
  const [color, setColor] = useState(company?.brand_color ?? "#0B7FC1");
  const [shiftStart, setShiftStart] = useState(t(company?.shift_start) || "08:00");
  const [shiftEnd, setShiftEnd] = useState(t(company?.shift_end) || "17:00");
  const [grace, setGrace] = useState(String(company?.grace_minutes ?? 15));
  const [from, setFrom] = useState(t(company?.check_in_from) || "06:00");
  const [until, setUntil] = useState(t(company?.check_in_until) || "11:00");
  const [working, setWorking] = useState<number[]>(company?.working_days ?? [1, 2, 3, 4, 5]);
  const [hybrid, setHybrid] = useState<number[]>(company?.hybrid_remote_days ?? []);
  const [active, setActive] = useState(company?.active ?? true);

  async function save() {
    if (!name.trim() || !code.trim()) return toast.error("Add a name and a code.");
    if (!working.length) return toast.error("Pick at least one working day.");
    const res = await run(
      () =>
        api.saveCompany(company?.id ?? null, {
          name: name.trim(),
          code: code.trim(),
          kind,
          brand_color: color,
          shift_start: shiftStart,
          shift_end: shiftEnd,
          grace_minutes: Number(grace),
          check_in_from: from,
          check_in_until: until,
          working_days: working,
          hybrid_remote_days: hybrid.filter((h) => working.includes(h)),
          active,
        }),
      { after: onSaved, success: company ? "Saved. New clock-ins use these times." : "Company added." },
    );
    if (res.ok) onClose();
  }

  return (
    <FormDialog open onClose={onClose} title={company ? company.name : "Add company"} onSubmit={save} busy={busy} wide>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_110px_150px_70px]">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Code">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} />
        </Field>
        <Field label="Type">
          <OptionSelect
            value={kind}
            onChange={setKind}
            options={[
              { value: "group", label: "Group" },
              { value: "subsidiary", label: "Subsidiary" },
              { value: "affiliate", label: "Affiliate" },
            ]}
          />
        </Field>
        <Field label="Colour">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} className="h-10 w-full cursor-pointer rounded-[10px] border border-input bg-card p-1" aria-label="Brand colour" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Shift starts">
          <Input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} />
        </Field>
        <Field label="Shift ends" hint="Leaving before this needs a reason.">
          <Input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
        </Field>
        <Field label="Grace minutes" hint="After this, it's late.">
          <Input type="number" min={0} max={180} value={grace} onChange={(e) => setGrace(e.target.value)} />
        </Field>
        <Field label="Clock-in opens">
          <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Clock-in closes">
          <Input type="time" value={until} onChange={(e) => setUntil(e.target.value)} />
        </Field>
      </div>
      <Field label="Working days" hint="Leave counts these days only. Public holidays are skipped.">
        <DayPicker value={working} onChange={setWorking} />
      </Field>
      <Field label="Hybrid staff work from home on" hint="On these days hybrid staff clock in from anywhere.">
        <DayPicker value={hybrid} onChange={setHybrid} allowed={working} />
      </Field>
      <div className="flex items-center justify-between rounded-[12px] border border-border px-4 py-3">
        <div>
          <p className="text-sm font-medium">Active</p>
          <p className="text-xs text-muted-foreground">Inactive companies are hidden from pickers.</p>
        </div>
        <Switch checked={active} onCheckedChange={setActive} aria-label="Company active" />
      </div>
    </FormDialog>
  );
}
