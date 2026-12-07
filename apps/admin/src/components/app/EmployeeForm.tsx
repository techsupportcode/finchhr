"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type EmployeeRow, type PrivateDetails } from "@/lib/api";
import { EMPLOYMENT_TYPE_LABEL, WORK_MODE_LABEL } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { useBuildings, useCompanies, useDepartments, useEmployees, useGrades } from "@/lib/queries";
import { Field } from "./bits";
import { OptionSelect, PersonPicker } from "./controls";

const WORK_KEYS = [
  "staff_id", "first_name", "last_name", "other_names", "preferred_name", "work_email", "work_phone", "job_title",
  "company_id", "department_id", "building_id", "grade_id", "line_manager_id", "employment_type", "work_mode",
  "date_joined", "gender", "birthday_month", "birthday_day",
] as const;
type WorkKey = (typeof WORK_KEYS)[number];

const PRIVATE_KEYS = [
  "phone_e164", "personal_email", "date_of_birth", "marital_status", "home_address", "state_of_origin",
  "next_of_kin_name", "next_of_kin_phone", "next_of_kin_relationship", "emergency_contact_name", "emergency_contact_phone",
  "bank_name", "bank_account_name", "bank_account_number", "pension_pfa", "pension_rsa_pin", "tax_id", "nhf_number",
] as const;
type PrivateKey = (typeof PRIVATE_KEYS)[number];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Work = Record<WorkKey, string> & { roving: boolean };
type Priv = Record<PrivateKey, string>;

function initialWork(e?: EmployeeRow | null): Work {
  const w = Object.fromEntries(WORK_KEYS.map((k) => [k, ""])) as Record<WorkKey, string>;
  if (e) for (const k of WORK_KEYS) w[k] = e[k] == null ? "" : String(e[k]);
  if (!e) {
    w.employment_type = "full_time";
    w.work_mode = "onsite";
  }
  return { ...w, roving: e?.roving ?? false };
}

function initialPriv(p?: PrivateDetails | null): Priv {
  return Object.fromEntries(PRIVATE_KEYS.map((k) => [k, p?.[k] ?? ""])) as Priv;
}

/** Phone numbers come back as +234...; show them the way people type them. */
function localPhone(v: string) {
  return v.startsWith("+234") && v.length === 14 ? `0${v.slice(4)}` : v;
}

export function EmployeeForm({ employee, privateDetails }: { employee?: EmployeeRow | null; privateDetails?: PrivateDetails | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const isNew = !employee;

  const companies = useCompanies();
  const departments = useDepartments();
  const buildings = useBuildings();
  const grades = useGrades();
  const people = useEmployees();

  const start = useMemo(() => {
    const p = initialPriv(privateDetails);
    for (const k of ["phone_e164", "next_of_kin_phone", "emergency_contact_phone"] as const) p[k] = localPhone(p[k]);
    return { work: initialWork(employee), priv: p };
  }, [employee, privateDetails]);

  const [work, setWork] = useState<Work>(start.work);
  const [priv, setPriv] = useState<Priv>(start.priv);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);

  const setW = (k: WorkKey | "roving", v: string | boolean) => {
    setWork((w) => ({ ...w, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const setP = (k: PrivateKey, v: string) => {
    setPriv((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const deptOptions = (departments.data ?? []).filter((d) => d.company_id === work.company_id).map((d) => ({ value: d.id, label: d.name }));

  function onCompany(id: string) {
    setWork((w) => ({
      ...w,
      company_id: id,
      department_id: departments.data?.some((d) => d.id === w.department_id && d.company_id === id) ? w.department_id : "",
    }));
    setErrors((e) => ({ ...e, company_id: undefined, department_id: undefined }));
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const missing: Record<string, string> = {};
    if (!work.staff_id.trim()) missing.staff_id = "Required";
    if (!work.first_name.trim()) missing.first_name = "Required";
    if (!work.last_name.trim()) missing.last_name = "Required";
    if (!work.company_id) missing.company_id = "Required";
    if (Object.keys(missing).length) {
      setErrors(missing);
      toast.error("Fill in the required fields.");
      return;
    }

    const workOut: Record<string, unknown> = {};
    for (const k of WORK_KEYS) if (isNew ? work[k] !== "" : work[k] !== start.work[k]) workOut[k] = work[k];
    if (isNew ? work.roving : work.roving !== start.work.roving) workOut.roving = work.roving;
    const privOut: Record<string, string> = {};
    for (const k of PRIVATE_KEYS) if (isNew ? priv[k].trim() !== "" : priv[k] !== start.priv[k]) privOut[k] = priv[k];

    if (!isNew && !Object.keys(workOut).length && !Object.keys(privOut).length) {
      toast("Nothing to save.");
      return;
    }

    setSaving(true);
    try {
      const res = await api.saveEmployee(employee?.id ?? null, workOut, privOut);
      if (!res.ok) {
        const msg = messageFor(res.error);
        if (res.field) setErrors({ [res.field]: msg });
        else if (res.error === "staff_id_taken") setErrors({ staff_id: msg });
        else if (res.error === "phone_in_use") setErrors({ phone_e164: msg });
        else if (res.error === "department_mismatch") setErrors({ department_id: msg });
        else if (res.error === "invalid_manager") setErrors({ line_manager_id: msg });
        toast.error(msg);
        return;
      }
      const id = String(res.id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["employees"] }),
        qc.invalidateQueries({ queryKey: ["employee", id] }),
        qc.invalidateQueries({ queryKey: ["private", id] }),
        qc.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      toast.success(isNew ? `${work.first_name.trim()} has been added.` : "Changes saved.");
      router.push(`/employees/${id}`);
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setSaving(false);
    }
  }

  const text = (k: WorkKey, label: string, opts: { required?: boolean; placeholder?: string; type?: string; hint?: string; upper?: boolean } = {}) => (
    <Field label={`${label}${opts.required ? " *" : ""}`} error={errors[k]} hint={opts.hint}>
      <Input
        type={opts.type ?? "text"}
        value={work[k]}
        onChange={(e) => setW(k, opts.upper ? e.target.value.toUpperCase() : e.target.value)}
        placeholder={opts.placeholder}
        aria-invalid={Boolean(errors[k]) || undefined}
        className={errors[k] ? "border-danger bg-card" : "bg-card"}
      />
    </Field>
  );
  const ptext = (k: PrivateKey, label: string, opts: { placeholder?: string; type?: string; hint?: string; inputMode?: "tel" | "numeric" | "email" } = {}) => (
    <Field label={label} error={errors[k]} hint={opts.hint}>
      <Input
        type={opts.type ?? "text"}
        inputMode={opts.inputMode}
        value={priv[k]}
        onChange={(e) => setP(k, e.target.value)}
        placeholder={opts.placeholder}
        autoComplete="off"
        aria-invalid={Boolean(errors[k]) || undefined}
        className={errors[k] ? "border-danger bg-card" : "bg-card"}
      />
    </Field>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 pb-24" noValidate>
      <Section title="Identity" description="How this person appears across FinchHR.">
        {text("staff_id", "Staff ID", { required: true, placeholder: "e.g. FGT0123", upper: true, hint: isNew ? "They sign in with this." : undefined })}
        {text("first_name", "First name", { required: true })}
        {text("last_name", "Last name", { required: true })}
        {text("other_names", "Other names")}
        {text("preferred_name", "Preferred name", { hint: "Used in greetings, if different." })}
        <Field label="Gender" hint="Used for gender-specific leave." error={errors.gender}>
          <OptionSelect value={work.gender} onChange={(v) => setW("gender", v)} noneLabel="Not set" options={[{ value: "female", label: "Female" }, { value: "male", label: "Male" }]} />
        </Field>
        <Field label="Birthday" hint="Day and month only, for celebrations." error={errors.birthday_month ?? errors.birthday_day}>
          <div className="grid grid-cols-[1fr_90px] gap-2">
            <OptionSelect value={work.birthday_month} onChange={(v) => setW("birthday_month", v)} noneLabel="Month" placeholder="Month" options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
            <Input type="number" min={1} max={31} value={work.birthday_day} onChange={(e) => setW("birthday_day", e.target.value)} placeholder="Day" className="bg-card" aria-label="Birthday day" />
          </div>
        </Field>
      </Section>

      <Section title="Role and placement" description="Where they work and who they report to.">
        <Field label="Company *" error={errors.company_id}>
          <OptionSelect value={work.company_id} onChange={onCompany} placeholder="Choose a company" invalid={Boolean(errors.company_id)} options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Department" error={errors.department_id} hint={work.company_id && !deptOptions.length ? "No departments set up for this company yet." : undefined}>
          <OptionSelect value={work.department_id} onChange={(v) => setW("department_id", v)} noneLabel="No department" disabled={!work.company_id} invalid={Boolean(errors.department_id)} options={deptOptions} />
        </Field>
        {text("job_title", "Job title")}
        <Field label="Grade" error={errors.grade_id}>
          <OptionSelect value={work.grade_id} onChange={(v) => setW("grade_id", v)} noneLabel="No grade" options={(grades.data ?? []).map((g) => ({ value: g.id, label: g.name, hint: g.code }))} />
        </Field>
        <Field label="Line manager" error={errors.line_manager_id} hint="Approves their leave first.">
          <PersonPicker value={work.line_manager_id} onChange={(v) => setW("line_manager_id", v)} people={people.data ?? []} excludeId={employee?.id} invalid={Boolean(errors.line_manager_id)} />
        </Field>
        {text("date_joined", "Date joined", { type: "date" })}
        <Field label="Employment type" error={errors.employment_type}>
          <OptionSelect value={work.employment_type} onChange={(v) => setW("employment_type", v)} options={Object.entries(EMPLOYMENT_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        </Field>
      </Section>

      <Section title="Attendance" description="How clock-in works for them.">
        <Field label="Work mode" error={errors.work_mode} hint={work.work_mode === "hybrid" ? "Remote on the company's hybrid days." : work.work_mode === "remote" ? "Clocks in from anywhere." : "Clocks in at a building."}>
          <OptionSelect value={work.work_mode} onChange={(v) => setW("work_mode", v)} options={Object.entries(WORK_MODE_LABEL).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Assigned building" error={errors.building_id} hint="Clocking in elsewhere asks for a reason.">
          <OptionSelect value={work.building_id} onChange={(v) => setW("building_id", v)} noneLabel="None" options={(buildings.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
        <div className="flex items-center justify-between gap-4 rounded-[12px] border border-border px-4 py-3 sm:col-span-2">
          <div>
            <p className="text-sm font-medium">Roving</p>
            <p className="text-xs text-muted-foreground">Moves between buildings. No reason needed at other sites.</p>
          </div>
          <Switch checked={work.roving} onCheckedChange={(v) => setW("roving", v)} aria-label="Roving" />
        </div>
      </Section>

      <Section title="Contact" description="The mobile number is where sign-in codes go.">
        {ptext("phone_e164", "Mobile number (sign-in)", { placeholder: "0803 123 4567", inputMode: "tel", hint: "Must be unique to this person." })}
        {text("work_email", "Work email", { type: "email", placeholder: "name@finchglowholdings.com" })}
        {text("work_phone", "Work phone")}
        {ptext("personal_email", "Personal email", { type: "email", inputMode: "email" })}
      </Section>

      <Section title="Personal" description="Visible to the employee and HR only.">
        {ptext("date_of_birth", "Date of birth", { type: "date" })}
        {ptext("marital_status", "Marital status", { placeholder: "e.g. Single, Married" })}
        {ptext("state_of_origin", "State of origin")}
        <Field label="Home address" error={errors.home_address}>
          <Textarea value={priv.home_address} onChange={(e) => setP("home_address", e.target.value)} rows={2} className="bg-card" />
        </Field>
        {ptext("next_of_kin_name", "Next of kin")}
        {ptext("next_of_kin_relationship", "Relationship", { placeholder: "e.g. Spouse, Parent" })}
        {ptext("next_of_kin_phone", "Next of kin phone", { inputMode: "tel" })}
        <span className="hidden sm:block" />
        {ptext("emergency_contact_name", "Emergency contact")}
        {ptext("emergency_contact_phone", "Emergency contact phone", { inputMode: "tel" })}
      </Section>

      <Section title="Pay and statutory" description="Bank, pension and tax details. Visible to the employee and HR only.">
        {ptext("bank_name", "Bank")}
        {ptext("bank_account_name", "Account name")}
        {ptext("bank_account_number", "Account number", { inputMode: "numeric", placeholder: "10 digits (NUBAN)" })}
        {ptext("pension_pfa", "Pension fund administrator")}
        {ptext("pension_rsa_pin", "RSA PIN")}
        {ptext("tax_id", "Tax ID (TIN)")}
        {ptext("nhf_number", "NHF number")}
      </Section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/90 backdrop-blur lg:left-[264px]">
        <div className="mx-auto flex max-w-5xl items-center justify-end gap-2 px-4 py-3 sm:px-6">
          <Button type="button" variant="outline" className="h-10 rounded-[10px]" asChild>
            <Link href={employee ? `/employees/${employee.id}` : "/employees"}>Cancel</Link>
          </Button>
          <Button type="submit" className="btn-primary h-10 rounded-[10px] px-5" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {isNew ? "Add employee" : "Save changes"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="surface grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[220px_1fr]">
      <header>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </header>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}
