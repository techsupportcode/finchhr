"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarOff, CheckCircle2, Clock, FileEdit, MapPinOff, Smartphone, UserCheck, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErrorState, Loading, PageHeader, Pill, StatCard } from "@/components/app/bits";
import { api, type Dashboard } from "@/lib/api";
import { dateOf, greeting } from "@/lib/format";
import { useAuth } from "@/providers/auth";

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

export default function DashboardPage() {
  const { me } = useAuth();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard, refetchInterval: 60_000 });

  const name = me ? me.preferred_name || me.first_name : "";

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        description={q.data ? `${dateOf(q.data.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}${q.data.working_day ? "" : " · not a working day"}` : "Today across the group"}
        actions={
          <Link href="/employees/new" className="btn-primary inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-medium">
            <UserPlus className="size-4" />
            Add employee
          </Link>
        }
      />

      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState message="Could not load today's numbers." onRetry={() => q.refetch()} />
      ) : (
        <Body d={q.data} />
      )}
    </div>
  );
}

function Body({ d }: { d: Dashboard }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Headcount" value={d.headcount} sub={d.new_joiners ? `${d.new_joiners} joined in the last 30 days` : "Active staff"} icon={Users} tone="info" />
        <StatCard label="In today" value={d.clocked_in} sub={`${pct(d.clocked_in, d.headcount - d.on_leave)}% of staff expected in`} icon={UserCheck} tone="success" />
        <StatCard label="Late" value={d.late} sub={d.clocked_in ? `${pct(d.late, d.clocked_in)}% of those in` : "No one in yet"} icon={Clock} tone="danger" />
        <StatCard label="On leave" value={d.on_leave} sub={d.remote ? `${d.remote} working remotely` : "Approved leave today"} icon={CalendarOff} tone="violet" />
        <StatCard label="Not in yet" value={d.not_in} sub={d.working_day ? "Expected but not clocked in" : "Not a working day"} icon={MapPinOff} tone="warning" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section className="surface p-5 xl:col-span-2">
          <TrendChart trend={d.trend} />
        </section>
        <section className="surface flex flex-col gap-4 p-5">
          <h2 className="text-base font-semibold">Needs attention</h2>
          <Attention d={d} />
          <Adoption signedUp={d.signed_up} headcount={d.headcount} />
        </section>
      </div>

      <section className="surface p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">By company</h2>
          <span className="text-xs text-muted-foreground">Clocked in today out of headcount</span>
        </div>
        <Companies companies={d.companies} />
      </section>
    </>
  );
}

function Attention({ d }: { d: Dashboard }) {
  const items: { label: string; count: number; icon: ComponentType<{ className?: string }>; tone: "warning" | "info" | "danger"; href?: string }[] = [
    { label: "Leave waiting for HR", count: d.pending_leave_hr, icon: CalendarOff, tone: "warning", href: "/leave" },
    { label: "Profile changes to review", count: d.pending_profile_changes, icon: FileEdit, tone: "info", href: "/requests" },
    { label: "Failed clock-ins today", count: d.failed_attempts, icon: MapPinOff, tone: "danger" },
    { label: "Leave waiting for managers", count: d.pending_leave_manager, icon: Clock, tone: "info", href: "/leave" },
  ];
  const open = items.filter((i) => i.count > 0);
  if (!open.length) {
    return (
      <div className="flex items-center gap-3 rounded-[12px] bg-success-soft px-4 py-3 text-sm text-success">
        <CheckCircle2 className="size-4" />
        All clear. Nothing is waiting on you.
      </div>
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-border">
      {open.map((i) => (
        <li key={i.label}>
          {i.href ? (
            <Link href={i.href} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted">
              <i.icon className="size-4 text-muted-foreground" />
              <span className="flex-1 text-sm">{i.label}</span>
              <Pill tone={i.tone}>{i.count}</Pill>
            </Link>
          ) : (
            <div className="flex items-center gap-3 py-2.5">
              <i.icon className="size-4 text-muted-foreground" />
              <span className="flex-1 text-sm">{i.label}</span>
              <Pill tone={i.tone}>{i.count}</Pill>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Adoption({ signedUp, headcount }: { signedUp: number; headcount: number }) {
  const p = pct(signedUp, headcount);
  return (
    <div className="mt-auto rounded-[12px] border border-border p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Smartphone className="size-4 text-primary" />
        Using the app
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="tabular text-2xl font-semibold">{signedUp}</span>
        <span className="text-sm text-muted-foreground">of {headcount} staff ({p}%)</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label="Staff using the app">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

function Companies({ companies }: { companies: Dashboard["companies"] }) {
  const rows = companies.filter((c) => c.headcount > 0);
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">No staff added yet.</p>;
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-4 md:grid-cols-2">
      {rows.map((c) => {
        const p = pct(c.in, c.headcount);
        return (
          <div key={c.id} className="min-w-0">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color ?? "var(--primary)" }} />
                <span className="truncate font-medium">{c.name}</span>
              </span>
              <span className="tabular shrink-0 text-muted-foreground">
                {c.in}/{c.headcount}
                {c.late ? <span className="text-danger"> · {c.late} late</span> : null}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${p}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

type TrendPoint = { label: string; date: string; onTime: number; late: number };

function TrendChart({ trend }: { trend: Dashboard["trend"] }) {
  const data: TrendPoint[] = trend.map((t) => ({
    date: t.date,
    label: dateOf(t.date, { day: "numeric", month: "short" }),
    onTime: Math.max(0, t.present - t.late),
    late: t.late,
  }));
  const empty = data.every((p) => p.onTime + p.late === 0);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Attendance</h2>
          <p className="text-xs text-muted-foreground">Staff clocked in, last {data.length} working days</p>
        </div>
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <LegendKey color="var(--chart-ontime)" label="On time" />
          <LegendKey color="var(--chart-late)" label="Late" />
        </div>
      </div>
      {empty ? (
        <p className="flex h-[260px] items-center justify-center text-sm text-muted-foreground">No clock-ins yet. The chart fills as staff start using the app.</p>
      ) : (
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} interval="preserveStartEnd" />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} width={40} />
              <Tooltip cursor={{ fill: "var(--muted)" }} content={(props) => <TrendTooltip active={props.active} payload={props.payload} />} />
              <Bar dataKey="onTime" name="On time" stackId="a" fill="var(--chart-ontime)" stroke="var(--card)" strokeWidth={2} />
              <Bar dataKey="late" name="Late" stackId="a" fill="var(--chart-late)" stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  );
}

function LegendKey({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function TrendTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as TrendPoint;
  return (
    <div className="rounded-[10px] border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <div className="mb-1.5 font-medium">{dateOf(p.date, { weekday: "short", day: "numeric", month: "short" })}</div>
      <Row color="var(--chart-ontime)" label="On time" value={p.onTime} />
      <Row color="var(--chart-late)" label="Late" value={p.late} />
      <div className="mt-1.5 flex justify-between gap-6 border-t border-border pt-1.5 text-muted-foreground">
        <span>Total in</span>
        <span className="tabular font-medium text-foreground">{p.onTime + p.late}</span>
      </div>
    </div>
  );
}

function Row({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-6 py-0.5">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 rounded-[2px]" style={{ backgroundColor: color }} />
        {label}
      </span>
      <span className="tabular font-medium">{value}</span>
    </div>
  );
}
