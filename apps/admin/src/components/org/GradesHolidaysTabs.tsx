"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CompanyPill, EmptyState, ErrorState, Field, Loading, Pill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { FormDialog, useRpc } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Grade, type HolidayRow } from "@/lib/api";
import { dateOf, isoDow, lagosToday } from "@/lib/format";
import { useCompanies, useEmployees, useGrades } from "@/lib/queries";

export function GradesTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const grades = useGrades();
  const employees = useEmployees();
  const [edit, setEdit] = useState<Grade | "new" | null>(null);
  const { run } = useRpc();
  const refresh = () => qc.invalidateQueries({ queryKey: ["grades"] });
  const count = (id: string) => (employees.data ?? []).filter((e) => e.grade_id === id && e.status !== "exited").length;

  if (grades.isPending) return <Loading />;
  if (grades.isError) return <ErrorState message="Could not load grades." onRetry={() => grades.refetch()} />;

  return (
    <div className="surface overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-base font-semibold">Grades</h2>
          <p className="text-sm text-muted-foreground">Job levels, lowest first.</p>
        </div>
        {canEdit ? (
          <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setEdit("new")}>
            <Plus className="size-4" />
            Add grade
          </Button>
        ) : null}
      </div>
      {grades.data.length === 0 ? (
        <EmptyState title="No grades yet" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Level</TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="text-right">Staff</TableHead>
              {canEdit ? <TableHead className="w-12 pr-4" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {grades.data.map((g) => (
              <TableRow key={g.id} className={canEdit ? "cursor-pointer" : undefined} onClick={() => canEdit && setEdit(g)}>
                <TableCell className="tabular pl-4">{g.level}</TableCell>
                <TableCell className="font-medium">{g.code}</TableCell>
                <TableCell>{g.name}</TableCell>
                <TableCell className="tabular text-right">{count(g.id)}</TableCell>
                {canEdit ? (
                  <TableCell className="pr-4 text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-danger"
                      disabled={count(g.id) > 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Delete grade ${g.code}?`)) void run(() => api.deleteGrade(g.id), { after: refresh, success: "Grade deleted." });
                      }}
                      aria-label={`Delete ${g.code}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {edit ? <GradeDialog grade={edit === "new" ? null : edit} next={(grades.data.at(-1)?.level ?? 0) + 1} onClose={() => setEdit(null)} onSaved={refresh} /> : null}
    </div>
  );
}

function GradeDialog({ grade, next, onClose, onSaved }: { grade: Grade | null; next: number; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const [code, setCode] = useState(grade?.code ?? `G${next}`);
  const [name, setName] = useState(grade?.name ?? "");
  const [level, setLevel] = useState(String(grade?.level ?? next));
  async function save() {
    if (!code.trim() || !name.trim()) return toast.error("Add a code and a name.");
    const res = await run(() => api.saveGrade(grade?.id ?? null, code.trim(), name.trim(), Number(level)), { after: onSaved, success: "Grade saved." });
    if (res.ok) onClose();
  }
  return (
    <FormDialog open onClose={onClose} title={grade ? `Grade ${grade.code}` : "Add grade"} onSubmit={save} busy={busy}>
      <div className="grid grid-cols-[100px_1fr_90px] gap-3">
        <Field label="Code">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Senior officer" />
        </Field>
        <Field label="Level">
          <Input type="number" min={0} max={100} value={level} onChange={(e) => setLevel(e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

export function HolidaysTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const thisYear = Number(lagosToday().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const holidays = useQuery({ queryKey: ["holidays-full", year], queryFn: () => api.holidaysFull(year) });
  const companies = useCompanies();
  const companyById = useMemo(() => new Map((companies.data ?? []).map((c) => [c.id, c])), [companies.data]);
  const [edit, setEdit] = useState<HolidayRow | "new" | null>(null);
  const { run } = useRpc();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["holidays-full"] }), qc.invalidateQueries({ queryKey: ["holidays"] })]);
  const today = lagosToday();

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Public holidays</h2>
          <p className="text-sm text-muted-foreground">No clock-in needed and leave doesn&apos;t count these days. Add new ones as the government announces them.</p>
        </div>
        <div className="flex gap-2">
          <OptionSelect value={String(year)} onChange={(v) => setYear(Number(v))} options={[thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }))} className="w-28" />
          {canEdit ? (
            <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setEdit("new")}>
              <Plus className="size-4" />
              Add holiday
            </Button>
          ) : null}
        </div>
      </div>
      {holidays.isPending ? (
        <Loading />
      ) : holidays.isError ? (
        <div className="p-4">
          <ErrorState message="Could not load holidays." onRetry={() => holidays.refetch()} />
        </div>
      ) : holidays.data.length === 0 ? (
        <EmptyState title={`No holidays for ${year}`} body="Add the public holidays for this year." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Date</TableHead>
              <TableHead>Holiday</TableHead>
              <TableHead>Applies to</TableHead>
              {canEdit ? <TableHead className="w-12 pr-4" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {holidays.data.map((h) => {
              const c = h.company_id ? companyById.get(h.company_id) : null;
              const past = h.holiday_date < today;
              return (
                <TableRow key={h.id} className={canEdit ? "cursor-pointer" : undefined} onClick={() => canEdit && setEdit(h)}>
                  <TableCell className={past ? "pl-4 text-muted-foreground" : "pl-4"}>
                    {dateOf(h.holiday_date, { weekday: "short", day: "numeric", month: "short" })}
                    {isoDow(h.holiday_date) > 5 ? <span className="ml-2 text-xs text-muted-foreground">weekend</span> : null}
                  </TableCell>
                  <TableCell className={past ? "text-muted-foreground" : "font-medium"}>{h.name}</TableCell>
                  <TableCell>{c ? <CompanyPill code={c.code} color={c.brand_color} /> : <Pill tone="info">Whole group</Pill>}</TableCell>
                  {canEdit ? (
                    <TableCell className="pr-4 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-danger"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm(`Remove ${h.name}?`)) void run(() => api.deleteHoliday(h.id), { after: refresh, success: "Holiday removed." });
                        }}
                        aria-label={`Remove ${h.name}`}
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
      {edit ? <HolidayDialog holiday={edit === "new" ? null : edit} year={year} onClose={() => setEdit(null)} onSaved={refresh} /> : null}
    </div>
  );
}

function HolidayDialog({ holiday, year, onClose, onSaved }: { holiday: HolidayRow | null; year: number; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const companies = useCompanies();
  const [date, setDate] = useState(holiday?.holiday_date ?? `${year}-01-01`);
  const [name, setName] = useState(holiday?.name ?? "");
  const [company, setCompany] = useState(holiday?.company_id ?? "");
  async function save() {
    if (!date || !name.trim()) return toast.error("Add a date and a name.");
    const res = await run(() => api.saveHoliday(holiday?.id ?? null, date, name.trim(), company || null), { after: onSaved, success: "Holiday saved." });
    if (res.ok) onClose();
  }
  return (
    <FormDialog open onClose={onClose} title={holiday ? holiday.name : "Add holiday"} onSubmit={save} busy={busy}>
      <Field label="Date">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Eid-el-Fitr" />
      </Field>
      <Field label="Applies to">
        <OptionSelect value={company} onChange={setCompany} noneLabel="Whole group" options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
      </Field>
    </FormDialog>
  );
}
