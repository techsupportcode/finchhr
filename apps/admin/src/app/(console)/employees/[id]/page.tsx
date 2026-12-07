"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft, Eye, EyeOff, Smartphone } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Avatar, CompanyPill, DetailGrid, EmptyState, ErrorState, Loading, Pill, StatusPill } from "@/components/app/bits";
import { EmployeeActions } from "@/components/app/EmployeeActions";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ROLE_LABELS, type DeviceRow, type EmployeeRow, type PrivateDetails } from "@/lib/api";
import { addDays, dateOf, EMPLOYMENT_TYPE_LABEL, fullName, initials, lagosToday, mask, phone, tenure, timeOf, WORK_MODE_LABEL } from "@/lib/format";
import { useEmployee } from "@/lib/queries";
import { useAuth } from "@/providers/auth";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function EmployeePage() {
  const { id } = useParams<{ id: string }>();
  const { me, can } = useAuth();
  const emp = useEmployee(id);
  const devices = useQuery({ queryKey: ["devices", id], queryFn: () => api.devices(id) });

  if (emp.isPending) return <Loading />;
  if (emp.isError) return <ErrorState message="Could not load this employee." onRetry={() => emp.refetch()} />;
  if (!emp.data)
    return (
      <div className="surface">
        <EmptyState title="Not found" body="This person doesn't exist or you can't see them." action={<Link href="/employees" className="mt-2 text-sm font-medium text-primary">Back to employees</Link>} />
      </div>
    );

  const e = emp.data;
  const activeDevice = devices.data?.find((d) => !d.revoked_at) ?? null;
  const isHr = can("super_admin", "hr_admin");

  return (
    <div className="flex flex-col gap-6">
      <Link href="/employees" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        Employees
      </Link>

      <header className="surface flex flex-col gap-5 p-5 sm:p-6 md:flex-row md:items-center">
        <Avatar text={initials(e)} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{fullName(e)}</h1>
            <StatusPill status={e.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {[e.job_title, e.department?.name].filter(Boolean).join(" · ") || "No job title yet"}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {e.company ? <CompanyPill code={e.company.code} color={e.company.brand_color} /> : null}
            <span className="tabular text-muted-foreground">{e.staff_id}</span>
            {e.manager ? (
              <span className="text-muted-foreground">
                Reports to{" "}
                <Link href={`/employees/${e.manager.id}`} className="font-medium text-foreground hover:text-primary">
                  {e.manager.first_name} {e.manager.last_name}
                </Link>
              </span>
            ) : null}
            <span className={e.auth_user_id ? "inline-flex items-center gap-1 text-success" : "inline-flex items-center gap-1 text-muted-foreground"}>
              <Smartphone className="size-3.5" />
              {activeDevice ? `On ${activeDevice.model ?? activeDevice.platform}` : e.auth_user_id ? "Signed up, no phone linked" : "Not signed up yet"}
            </span>
          </div>
        </div>
        {isHr ? (
          <div className="flex items-center gap-2">
            <EmployeeActions employee={e} hasDevice={Boolean(activeDevice)} isSelf={me?.id === e.id} />
          </div>
        ) : null}
      </header>

      {e.status === "exited" ? (
        <div className="rounded-[12px] border border-border bg-muted px-4 py-3 text-sm">
          Exited on {dateOf(e.exit_date)}. {e.exit_reason ? <span className="text-muted-foreground">Reason: {e.exit_reason}</span> : null}
        </div>
      ) : null}

      <Tabs defaultValue="overview" className="flex flex-col gap-4">
        <TabsList className="w-fit max-w-full overflow-x-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="personal">Personal</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="access">Phone and access</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <Overview e={e} />
        </TabsContent>
        <TabsContent value="personal">
          <Personal id={e.id} isHr={isHr} />
        </TabsContent>
        <TabsContent value="attendance">
          <Attendance id={e.id} />
        </TabsContent>
        <TabsContent value="leave">
          <Leave id={e.id} />
        </TabsContent>
        <TabsContent value="access">
          <Access id={e.id} devices={devices} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Card({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="surface p-5 sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Overview({ e }: { e: EmployeeRow }) {
  return (
    <div className="flex flex-col gap-4">
      <Card title="Work">
        <DetailGrid
          items={[
            { label: "Company", value: e.company?.name },
            { label: "Department", value: e.department?.name },
            { label: "Job title", value: e.job_title },
            { label: "Grade", value: e.grade?.name },
            { label: "Employment type", value: EMPLOYMENT_TYPE_LABEL[e.employment_type] },
            { label: "Date joined", value: e.date_joined ? `${dateOf(e.date_joined)} (${tenure(e.date_joined)})` : null },
            { label: "Line manager", value: e.manager ? `${e.manager.first_name} ${e.manager.last_name}` : null },
            { label: "Work email", value: e.work_email },
            { label: "Work phone", value: e.work_phone },
          ]}
        />
      </Card>
      <Card title="Attendance setup">
        <DetailGrid
          items={[
            { label: "Work mode", value: WORK_MODE_LABEL[e.work_mode] },
            { label: "Assigned building", value: e.building?.name },
            { label: "Roving", value: e.roving ? "Yes, any building" : "No" },
            { label: "Gender", value: e.gender ? e.gender[0].toUpperCase() + e.gender.slice(1) : null },
            { label: "Birthday", value: e.birthday_month && e.birthday_day ? `${e.birthday_day} ${MONTHS[e.birthday_month - 1]}` : null },
          ]}
        />
      </Card>
    </div>
  );
}

const PRIVATE_GROUPS: { title: string; fields: { key: keyof PrivateDetails; label: string; sensitive?: boolean; date?: boolean; tel?: boolean }[] }[] = [
  {
    title: "Contact and personal",
    fields: [
      { key: "phone_e164", label: "Mobile (sign-in)", tel: true },
      { key: "personal_email", label: "Personal email" },
      { key: "date_of_birth", label: "Date of birth", date: true },
      { key: "marital_status", label: "Marital status" },
      { key: "state_of_origin", label: "State of origin" },
      { key: "home_address", label: "Home address" },
    ],
  },
  {
    title: "Next of kin and emergency",
    fields: [
      { key: "next_of_kin_name", label: "Next of kin" },
      { key: "next_of_kin_relationship", label: "Relationship" },
      { key: "next_of_kin_phone", label: "Next of kin phone", tel: true },
      { key: "emergency_contact_name", label: "Emergency contact" },
      { key: "emergency_contact_phone", label: "Emergency phone", tel: true },
    ],
  },
  {
    title: "Pay and statutory",
    fields: [
      { key: "bank_name", label: "Bank" },
      { key: "bank_account_name", label: "Account name" },
      { key: "bank_account_number", label: "Account number", sensitive: true },
      { key: "pension_pfa", label: "Pension administrator" },
      { key: "pension_rsa_pin", label: "RSA PIN", sensitive: true },
      { key: "tax_id", label: "Tax ID (TIN)", sensitive: true },
      { key: "nhf_number", label: "NHF number", sensitive: true },
    ],
  },
];

function Personal({ id, isHr }: { id: string; isHr: boolean }) {
  const [reveal, setReveal] = useState(false);
  const q = useQuery({ queryKey: ["private", id], queryFn: () => api.privateDetails(id), enabled: isHr });

  if (!isHr) {
    return (
      <div className="surface">
        <EmptyState title="HR only" body="Personal and bank details are visible to the employee and HR." />
      </div>
    );
  }
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorState message="Could not load personal details." onRetry={() => q.refetch()} />;
  if (!q.data) {
    return (
      <div className="surface">
        <EmptyState title="Nothing on file yet" body="Add details from Edit, or the employee can request changes in the app." />
      </div>
    );
  }
  const p = q.data;
  return (
    <div className="flex flex-col gap-4">
      {PRIVATE_GROUPS.map((g) => (
        <Card
          key={g.title}
          title={g.title}
          aside={
            g.fields.some((f) => f.sensitive) ? (
              <button type="button" onClick={() => setReveal((r) => !r)} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                {reveal ? "Hide" : "Show"}
              </button>
            ) : null
          }
        >
          <DetailGrid
            items={g.fields.map((f) => ({
              label: f.label,
              value: f.sensitive && !reveal ? (p[f.key] ? mask(p[f.key]) : null) : f.date ? (p[f.key] ? dateOf(p[f.key]) : null) : f.tel ? phone(p[f.key]) : p[f.key],
            }))}
          />
        </Card>
      ))}
    </div>
  );
}

function Attendance({ id }: { id: string }) {
  const from = addDays(lagosToday(), -60);
  const q = useQuery({ queryKey: ["attendance", id, from], queryFn: () => api.attendance(id, from) });
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorState message="Could not load attendance." onRetry={() => q.refetch()} />;
  const rows = q.data;
  const count = (s: string) => rows.filter((r) => r.status === s).length;

  return (
    <Card title="Last 60 days" aside={<span className="text-xs text-muted-foreground">{rows.length} records</span>}>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tally label="On time" value={count("on_time") + count("grace")} tone="text-success" />
        <Tally label="Late" value={count("late")} tone="text-danger" />
        <Tally label="Remote" value={count("remote")} tone="text-violet" />
        <Tally label="Absent" value={count("absent")} tone="text-muted-foreground" />
      </div>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No clock-ins in this period.</p>
      ) : (
        <div className="-mx-5 sm:-mx-6">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5 sm:pl-6">Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead className="hidden md:table-cell">Where</TableHead>
                <TableHead className="hidden pr-5 lg:table-cell sm:pr-6">Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-5 sm:pl-6">{dateOf(r.work_date, { weekday: "short", day: "numeric", month: "short" })}</TableCell>
                  <TableCell>
                    <StatusPill status={r.status} />
                  </TableCell>
                  <TableCell className="tabular">{timeOf(r.check_in_at)}</TableCell>
                  <TableCell className="tabular">{timeOf(r.check_out_at)}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{r.mode === "remote" ? "Remote" : (r.building?.name ?? "–")}</TableCell>
                  <TableCell className="hidden max-w-[280px] truncate pr-5 text-muted-foreground lg:table-cell sm:pr-6">
                    {[r.checkin_reason, r.early_checkout_reason ? `Left early: ${r.early_checkout_reason}` : null].filter(Boolean).join(" · ") || "–"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
  );
}

function Tally({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-[12px] border border-border px-4 py-3">
      <div className={`tabular text-xl font-semibold ${tone}`}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Leave({ id }: { id: string }) {
  const balances = useQuery({ queryKey: ["balances", id], queryFn: () => api.balances(id) });
  const requests = useQuery({ queryKey: ["leave", id], queryFn: () => api.leave(id) });

  return (
    <div className="flex flex-col gap-4">
      <Card title={`Balances ${new Date().getFullYear()}`}>
        {balances.isPending ? (
          <Loading />
        ) : balances.isError ? (
          <ErrorState message="Could not load balances." onRetry={() => balances.refetch()} />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {balances.data
              .filter((b) => b.counts_balance)
              .map((b) => {
                const used = b.entitled > 0 ? Math.min(100, ((b.taken + b.pending) / b.entitled) * 100) : 0;
                return (
                  <div key={b.leave_type} className="rounded-[12px] border border-border p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">{b.name}</span>
                      <span className="tabular text-sm">
                        <span className="text-lg font-semibold">{b.remaining}</span>
                        <span className="text-muted-foreground"> / {b.entitled} left</span>
                      </span>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${used}%` }} />
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      {b.taken} taken{b.pending ? ` · ${b.pending} pending` : ""}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </Card>
      <Card title="Requests">
        {requests.isPending ? (
          <Loading />
        ) : requests.isError ? (
          <ErrorState message="Could not load leave requests." onRetry={() => requests.refetch()} />
        ) : requests.data.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No leave requests yet.</p>
        ) : (
          <div className="-mx-5 sm:-mx-6">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5 sm:pl-6">Type</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Days</TableHead>
                  <TableHead className="hidden md:table-cell">Reason</TableHead>
                  <TableHead className="pr-5 sm:pr-6">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-5 font-medium sm:pl-6">{r.type?.name ?? r.leave_type}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {dateOf(r.start_date, { day: "numeric", month: "short" })} to {dateOf(r.end_date)}
                    </TableCell>
                    <TableCell className="tabular">{r.working_days}</TableCell>
                    <TableCell className="hidden max-w-[320px] truncate text-muted-foreground md:table-cell">{r.reason}</TableCell>
                    <TableCell className="pr-5 sm:pr-6">
                      <StatusPill status={r.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Access({ id, devices }: { id: string; devices: UseQueryResult<DeviceRow[]> }) {
  const roles = useQuery({ queryKey: ["roles", id], queryFn: () => api.roles(id) });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Phones">
        {devices.isPending ? (
          <Loading />
        ) : devices.isError ? (
          <ErrorState message="Could not load phones." onRetry={() => devices.refetch()} />
        ) : !devices.data?.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No phone linked yet. It links on first sign-in.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {devices.data.map((d) => (
              <li key={d.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Smartphone className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{d.model ?? (d.platform === "ios" ? "iPhone" : "Android phone")}</span>
                    {d.revoked_at ? <Pill>Unlinked</Pill> : <Pill tone="success">Active</Pill>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {d.platform === "ios" ? "iOS" : "Android"}
                    {d.app_version ? ` · app ${d.app_version}` : ""} · linked {dateOf(d.bound_at)}
                    {d.revoked_at ? ` · unlinked ${dateOf(d.revoked_at)}${d.revoke_reason ? ` (${d.revoke_reason})` : ""}` : ` · last seen ${dateOf(d.last_seen_at)}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Console roles">
        {roles.isPending ? (
          <Loading />
        ) : roles.isError ? (
          <ErrorState message="Could not load roles." onRetry={() => roles.refetch()} />
        ) : !roles.data.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Staff access only. No admin roles.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {roles.data.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-[12px] border border-border px-4 py-3">
                <span className="font-medium">{ROLE_LABELS[r.role]}</span>
                <span className="text-sm text-muted-foreground">{r.company?.code ?? r.department?.name ?? r.building?.name ?? "Whole group"}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
