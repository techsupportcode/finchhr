"use client";

import { BarChart3, CalendarClock, CalendarDays, Clock, Download, Loader2, Smartphone, UserPlus, Users } from "lucide-react";
import { useState, type ComponentType, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { monthRange, recentMonths } from "@/components/attendance/SummaryTab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type EmployeeRow } from "@/lib/api";
import { addDays, downloadCsv, EMPLOYMENT_TYPE_LABEL, fullName, lagosToday, STATUS_LABEL } from "@/lib/format";
import { useEmployees } from "@/lib/queries";

type Rows = (string | number | null | undefined)[][];

function Card({
  icon: Icon,
  title,
  description,
  controls,
  build,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  controls?: ReactNode;
  build: () => Promise<{ name: string; rows: Rows } | null>;
}) {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const out = await build();
      if (!out) return;
      if (out.rows.length <= 1) {
        toast("Nothing to report for that period.");
        return;
      }
      downloadCsv(out.name, out.rows);
      toast.success(`Downloaded ${out.rows.length - 1} rows.`);
    } catch {
      toast.error("Couldn't build the report. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Icon className="size-5" />
        </span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-end gap-2">
        {controls}
        <Button className="btn-primary ml-auto h-10 rounded-[10px]" onClick={go} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          Download CSV
        </Button>
      </div>
    </section>
  );
}

const person = (e: EmployeeRow) => [e.staff_id, fullName(e), e.company?.name, e.department?.name, e.job_title];

export default function ReportsPage() {
  const employees = useEmployees();
  const months = recentMonths();
  const thisYear = Number(lagosToday().slice(0, 4));
  const [attMonth, setAttMonth] = useState(months[0].value);
  const [lateMonth, setLateMonth] = useState(months[0].value);
  const [leaveYear, setLeaveYear] = useState(String(thisYear));
  const [from, setFrom] = useState(addDays(lagosToday(), -90));
  const [to, setTo] = useState(lagosToday());

  const all = async () => employees.data ?? (await api.employees());
  const byId = async () => new Map((await all()).map((e) => [e.id, e]));

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader title="Reports" description="Download spreadsheets for management, payroll and audits. They open in Excel or Google Sheets." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card
          icon={Users}
          title="Headcount"
          description="Current staff by company and department, split by gender and employment type."
          build={async () => {
            const list = (await all()).filter((e) => e.status !== "exited");
            const groups = new Map<string, EmployeeRow[]>();
            for (const e of list) {
              const k = `${e.company?.name ?? "No company"}|${e.department?.name ?? "No department"}`;
              groups.set(k, [...(groups.get(k) ?? []), e]);
            }
            const types = Object.keys(EMPLOYMENT_TYPE_LABEL) as (keyof typeof EMPLOYMENT_TYPE_LABEL)[];
            const rows: Rows = [["Company", "Department", "Headcount", "Female", "Male", ...types.map((t) => EMPLOYMENT_TYPE_LABEL[t]), "Using the app"]];
            for (const [k, g] of [...groups.entries()].sort()) {
              const [c, d] = k.split("|");
              rows.push([c, d, g.length, g.filter((e) => e.gender === "female").length, g.filter((e) => e.gender === "male").length, ...types.map((t) => g.filter((e) => e.employment_type === t).length), g.filter((e) => e.auth_user_id).length]);
            }
            rows.push(["Total", "", list.length, list.filter((e) => e.gender === "female").length, list.filter((e) => e.gender === "male").length, ...types.map((t) => list.filter((e) => e.employment_type === t).length), list.filter((e) => e.auth_user_id).length]);
            return { name: `finchhr-headcount-${lagosToday()}.csv`, rows };
          }}
        />
        <Card
          icon={BarChart3}
          title="Monthly attendance"
          description="Per person: working days, present, late, remote, leave, absent and average arrival time."
          controls={<OptionSelect value={attMonth} onChange={setAttMonth} options={months} className="w-48" />}
          build={async () => {
            const { start, end } = monthRange(attMonth);
            const [rows, people] = await Promise.all([api.attendanceSummary(start, end), byId()]);
            return {
              name: `finchhr-attendance-${attMonth}.csv`,
              rows: [
                ["Staff ID", "Name", "Company", "Department", "Job title", "Working days", "Present", "On time", "Late", "Minutes late", "Remote", "On leave", "Absent", "Attendance %", "Average arrival"],
                ...rows
                  .map((s) => ({ s, e: people.get(s.employee_id) }))
                  .filter((x) => x.e)
                  .sort((a, b) => a.e!.first_name.localeCompare(b.e!.first_name))
                  .map(({ s, e }) => [...person(e!), s.expected, s.present, s.on_time, s.late, s.minutes_late, s.remote, s.on_leave, s.absent, s.expected ? Math.round(((s.present + s.on_leave) / s.expected) * 100) : "", s.avg_check_in ?? ""]),
              ],
            };
          }}
        />
        <Card
          icon={Clock}
          title="Lateness"
          description="Everyone who was late in the month, most often late first, with total minutes."
          controls={<OptionSelect value={lateMonth} onChange={setLateMonth} options={months} className="w-48" />}
          build={async () => {
            const { start, end } = monthRange(lateMonth);
            const [rows, people] = await Promise.all([api.attendanceSummary(start, end), byId()]);
            return {
              name: `finchhr-lateness-${lateMonth}.csv`,
              rows: [
                ["Staff ID", "Name", "Company", "Department", "Job title", "Times late", "Out of days present", "Total minutes late", "Average minutes late"],
                ...rows
                  .filter((s) => s.late > 0 && people.get(s.employee_id))
                  .sort((a, b) => b.late - a.late || b.minutes_late - a.minutes_late)
                  .map((s) => [...person(people.get(s.employee_id)!), s.late, s.present, s.minutes_late, Math.round(s.minutes_late / s.late)]),
              ],
            };
          }}
        />
        <Card
          icon={CalendarDays}
          title="Leave balances"
          description="Days entitled, taken, pending and left for every leave type."
          controls={
            <OptionSelect value={leaveYear} onChange={setLeaveYear} options={[thisYear, thisYear - 1].map((y) => ({ value: String(y), label: String(y) }))} className="w-28" />
          }
          build={async () => {
            const [rows, people, types] = await Promise.all([api.hrBalances(Number(leaveYear)), byId(), api.leaveTypes()]);
            const name = new Map(types.map((t) => [t.code, t.name]));
            return {
              name: `finchhr-leave-balances-${leaveYear}.csv`,
              rows: [
                ["Staff ID", "Name", "Company", "Department", "Job title", "Leave type", "Entitled", "Taken", "Pending", "Left", "Set just for them"],
                ...rows
                  .filter((b) => people.get(b.employee_id))
                  .sort((a, b) => people.get(a.employee_id)!.first_name.localeCompare(people.get(b.employee_id)!.first_name))
                  .map((b) => [...person(people.get(b.employee_id)!), name.get(b.leave_type) ?? b.leave_type, b.entitled, b.taken, b.pending, b.remaining, b.overridden ? "Yes" : ""]),
              ],
            };
          }}
        />
        <Card
          icon={UserPlus}
          title="Joiners and leavers"
          description="Who joined and who left between two dates, with exit reasons."
          controls={
            <>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 w-40" aria-label="From" />
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 w-40" aria-label="To" />
            </>
          }
          build={async () => {
            const list = await all();
            const joined = list.filter((e) => e.date_joined && e.date_joined >= from && e.date_joined <= to);
            const left = list.filter((e) => e.exit_date && e.exit_date >= from && e.exit_date <= to);
            const data: Rows = [
              ...joined.map((e) => ["Joined", e.date_joined, ...person(e), EMPLOYMENT_TYPE_LABEL[e.employment_type], STATUS_LABEL[e.status], ""]),
              ...left.map((e) => ["Left", e.exit_date, ...person(e), EMPLOYMENT_TYPE_LABEL[e.employment_type], STATUS_LABEL[e.status], e.exit_reason]),
            ].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
            return {
              name: `finchhr-joiners-leavers-${from}-to-${to}.csv`,
              rows: [["Movement", "Date", "Staff ID", "Name", "Company", "Department", "Job title", "Employment type", "Status", "Exit reason"], ...data],
            };
          }}
        />
        <Card
          icon={Smartphone}
          title="Not using the app yet"
          description="Current staff who haven't signed in to FinchHR. Send this to managers to chase."
          build={async () => {
            const list = (await all()).filter((e) => e.status !== "exited" && !e.auth_user_id).sort((a, b) => (a.company?.name ?? "").localeCompare(b.company?.name ?? ""));
            return {
              name: `finchhr-not-signed-up-${lagosToday()}.csv`,
              rows: [["Staff ID", "Name", "Company", "Department", "Job title", "Line manager", "Work email"], ...list.map((e) => [...person(e), e.manager ? `${e.manager.first_name} ${e.manager.last_name}` : "", e.work_email])],
            };
          }}
        />
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <CalendarClock className="size-3.5" />
        Reports only include people you&apos;re allowed to see. Personal and bank details are never in these files.
      </p>
    </div>
  );
}
