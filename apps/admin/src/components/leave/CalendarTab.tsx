"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { LeaveRequest } from "@/lib/api";
import { addDays, datesBetween, fullName, initials, isoDow, lagosToday } from "@/lib/format";
import { useCompanies, useDepartments } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useHolidays, useLeaveBetween } from "./data";
import { RequestSheet } from "./RequestSheet";

const ACTIVE = ["pending", "manager_approved", "approved"];

function monthBounds(ym: string) {
  const start = `${ym}-01`;
  const next = new Date(`${start}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, end: addDays(next.toISOString().slice(0, 10), -1) };
}

function shiftMonth(ym: string, by: number) {
  const d = new Date(`${ym}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

export function CalendarTab({ canDecide }: { canDecide: (r: LeaveRequest) => boolean }) {
  const today = lagosToday();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [company, setCompany] = useState("");
  const [department, setDepartment] = useState("");
  const [showPending, setShowPending] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { start, end } = monthBounds(ym);
  const leave = useLeaveBetween(start, end);
  const holidays = useHolidays(start, end);
  const companies = useCompanies();
  const departments = useDepartments();

  const days = datesBetween(start, end);
  const workDays = companies.data?.find((c) => c.id === company)?.working_days ?? [1, 2, 3, 4, 5];
  const holidayOn = (d: string) => holidays.data?.find((h) => h.holiday_date === d && (!h.company_id || !company || h.company_id === company));

  const requests = useMemo(
    () =>
      (leave.data ?? []).filter(
        (r) =>
          ACTIVE.includes(r.status) &&
          (showPending || r.status === "approved") &&
          (!company || r.employee?.company_id === company) &&
          (!department || r.employee?.department_id === department),
      ),
    [leave.data, showPending, company, department],
  );

  const people = useMemo(() => {
    const map = new Map<string, { id: string; name: string; sub: string; initials: string; items: LeaveRequest[] }>();
    for (const r of requests) {
      if (!r.employee) continue;
      const p = map.get(r.employee_id) ?? {
        id: r.employee_id,
        name: fullName(r.employee),
        sub: [r.employee.company?.code, r.employee.department?.name].filter(Boolean).join(" · "),
        initials: initials(r.employee),
        items: [],
      };
      p.items.push(r);
      map.set(r.employee_id, p);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [requests]);

  const perDay = days.map((d) => requests.filter((r) => r.start_date <= d && r.end_date >= d && workDays.includes(isoDow(d)) && !holidayOn(d)).length);
  const busiest = Math.max(0, ...perDay);
  const busiestDay = busiest ? days[perDay.indexOf(busiest)] : null;

  const monthLabel = new Date(`${start}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const cols = `200px repeat(${days.length}, minmax(26px, 1fr))`;
  const deptOptions = (departments.data ?? []).filter((d) => !company || d.company_id === company).map((d) => ({ value: d.id, label: d.name }));

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="size-9 rounded-[10px]" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Previous month">
            <ChevronLeft className="size-4" />
          </Button>
          <h2 className="min-w-40 text-center text-base font-semibold">{monthLabel}</h2>
          <Button variant="outline" size="icon" className="size-9 rounded-[10px]" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="Next month">
            <ChevronRight className="size-4" />
          </Button>
          {ym !== today.slice(0, 7) ? (
            <Button variant="ghost" size="sm" onClick={() => setYm(today.slice(0, 7))}>
              Today
            </Button>
          ) : null}
        </div>
        <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-3 lg:flex">
          <OptionSelect
            value={company}
            onChange={(v) => {
              setCompany(v);
              setDepartment("");
            }}
            noneLabel="All companies"
            options={(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            className="lg:w-52"
          />
          <OptionSelect value={department} onChange={setDepartment} noneLabel="All departments" options={deptOptions} className="lg:w-48" />
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={showPending} onCheckedChange={setShowPending} aria-label="Show requests not yet approved" />
            Not yet approved
          </label>
        </div>
      </div>

      {leave.isPending ? (
        <Loading label="Loading calendar" />
      ) : leave.isError ? (
        <div className="p-4">
          <ErrorState message="Could not load the calendar." onRetry={() => leave.refetch()} />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 pt-4 text-sm">
            <span>
              <span className="tabular font-semibold">{people.length}</span> <span className="text-muted-foreground">{people.length === 1 ? "person" : "people"} away this month</span>
            </span>
            {busiestDay ? (
              <span className="text-muted-foreground">
                Busiest day:{" "}
                <span className="font-medium text-foreground">
                  {new Date(`${busiestDay}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
                </span>{" "}
                ({busiest} off)
              </span>
            ) : null}
            <span className="ml-auto flex items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-5 rounded-[3px] bg-primary" />
                Approved
              </span>
              <span className="flex items-center gap-1.5">
                <span className="leave-pending h-2.5 w-5 rounded-[3px] border border-primary" />
                Not yet approved
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-5 rounded-[3px] bg-warning-soft" />
                Public holiday
              </span>
            </span>
          </div>

          {people.length === 0 ? (
            <EmptyState title="Nobody is away" body="No leave this month for the people you picked." />
          ) : (
            <div className="overflow-x-auto p-4">
              <div className="text-xs" style={{ display: "grid", gridTemplateColumns: cols, minWidth: 200 + days.length * 28 }}>
                <div className="sticky left-0 z-20 bg-card" />
                {days.map((d) => {
                  const off = !workDays.includes(isoDow(d));
                  const hol = holidayOn(d);
                  return (
                    <div
                      key={d}
                      title={hol?.name}
                      className={cn(
                        "flex flex-col items-center rounded-t-md pb-1.5 pt-1",
                        off && "text-muted-foreground/60",
                        hol && "bg-warning-soft text-warning",
                        d === today && "font-semibold text-primary",
                      )}
                    >
                      <span className="uppercase">{new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "narrow", timeZone: "UTC" })}</span>
                      <span className={cn("tabular mt-0.5 inline-flex size-6 items-center justify-center rounded-full text-[13px]", d === today && "bg-primary text-primary-foreground")}>
                        {Number(d.slice(8))}
                      </span>
                    </div>
                  );
                })}

                {people.map((p) => (
                  <Row key={p.id} p={p} days={days} workDays={workDays} holidayOn={holidayOn} today={today} start={start} end={end} onOpen={setSelectedId} />
                ))}

                <div className="sticky left-0 z-20 border-t border-border bg-card py-2 pr-3 text-right text-muted-foreground">Off that day</div>
                {perDay.map((n, i) => (
                  <div key={days[i]} className={cn("tabular border-t border-border py-2 text-center", n === 0 ? "text-muted-foreground/50" : n === busiest ? "font-semibold text-danger" : "font-medium")}>
                    {n || "·"}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <RequestSheet request={requests.find((r) => r.id === selectedId) ?? null} onClose={() => setSelectedId(null)} others={leave.data ?? []} canDecide={canDecide} />
    </div>
  );
}

function Row({
  p,
  days,
  workDays,
  holidayOn,
  today,
  start,
  end,
  onOpen,
}: {
  p: { id: string; name: string; sub: string; initials: string; items: LeaveRequest[] };
  days: string[];
  workDays: number[];
  holidayOn: (d: string) => unknown;
  today: string;
  start: string;
  end: string;
  onOpen: (id: string) => void;
}) {
  return (
    <>
      <div className="sticky left-0 z-20 flex min-w-0 items-center gap-2.5 border-t border-border bg-card py-2 pr-3">
        <Avatar text={p.initials} size={28} />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">{p.name}</span>
          <span className="block truncate text-muted-foreground">{p.sub}</span>
        </span>
      </div>
      <div className="relative border-t border-border" style={{ gridColumn: "2 / -1", display: "grid", gridTemplateColumns: `repeat(${days.length}, minmax(26px, 1fr))` }}>
        {days.map((d, i) => (
          <div
            key={d}
            style={{ gridColumn: i + 1, gridRow: 1 }}
            className={cn("h-full", !workDays.includes(isoDow(d)) && "bg-muted/60", Boolean(holidayOn(d)) && "bg-warning-soft/70", d === today && "border-x border-primary/30")}
          />
        ))}
        {p.items.map((r) => {
          const s = r.start_date < start ? start : r.start_date;
          const e = r.end_date > end ? end : r.end_date;
          const from = days.indexOf(s) + 1;
          const to = days.indexOf(e) + 2;
          const approved = r.status === "approved";
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onOpen(r.id)}
              title={`${r.type?.name ?? r.leave_type}: ${r.start_date} to ${r.end_date}${approved ? "" : " (not yet approved)"}`}
              style={{ gridColumn: `${from} / ${to}`, gridRow: 1 }}
              className={cn(
                "relative z-10 mx-0.5 my-2 flex min-w-0 items-center overflow-hidden rounded-md px-1.5 text-left text-[11px] font-medium transition-[filter] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                approved ? "bg-primary text-primary-foreground" : "leave-pending border border-primary text-primary",
                r.start_date < start && "rounded-l-none",
                r.end_date > end && "rounded-r-none",
              )}
            >
              <span className="truncate">{r.type?.name.replace(/ leave$/i, "") ?? r.leave_type}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
