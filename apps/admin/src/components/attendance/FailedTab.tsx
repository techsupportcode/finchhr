"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, EmptyState, ErrorState, Loading, Pill } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { dateOf, fullName, initials, timeOf } from "@/lib/format";
import { useEmployees } from "@/lib/queries";

const REASONS: Record<string, { label: string; tone: "warning" | "danger" | "info" | "neutral" }> = {
  outside_geofence: { label: "Not at a building", tone: "warning" },
  window_closed: { label: "Outside clock-in hours", tone: "info" },
  device_not_registered: { label: "Unknown phone", tone: "danger" },
  mock_location: { label: "Fake GPS app", tone: "danger" },
};

export function FailedTab() {
  const [days, setDays] = useState("7");
  const attempts = useQuery({
    queryKey: ["clock-attempts", days],
    queryFn: () => api.clockAttempts(new Date(Date.now() - Number(days) * 86_400_000).toISOString()),
  });
  const employees = useEmployees();
  const people = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);
  const [reason, setReason] = useState("");

  const rows = (attempts.data ?? []).filter((a) => !reason || a.error === reason);
  const repeat = useMemo(() => {
    const n = new Map<string, number>();
    for (const a of attempts.data ?? []) n.set(a.employee_id, (n.get(a.employee_id) ?? 0) + 1);
    return n;
  }, [attempts.data]);

  return (
    <div className="surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Failed clock-ins</h2>
          <p className="text-sm text-muted-foreground">Every time the app refused a clock-in or out, and why. Useful for spotting a building pin in the wrong place or someone trying to clock in from home.</p>
        </div>
        <div className="flex gap-3">
          <OptionSelect value={reason} onChange={setReason} noneLabel="Any reason" options={Object.entries(REASONS).map(([value, r]) => ({ value, label: r.label }))} className="w-48" />
          <OptionSelect
            value={days}
            onChange={setDays}
            options={[
              { value: "1", label: "Last 24 hours" },
              { value: "7", label: "Last 7 days" },
              { value: "30", label: "Last 30 days" },
            ]}
            className="w-40"
          />
        </div>
      </div>
      {attempts.isPending ? (
        <Loading />
      ) : attempts.isError ? (
        <div className="p-4">
          <ErrorState message="Could not load failed clock-ins." onRetry={() => attempts.refetch()} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="No failed clock-ins" body="Nobody was turned away in this period." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">When</TableHead>
              <TableHead>Employee</TableHead>
              <TableHead>What happened</TableHead>
              <TableHead className="hidden md:table-cell">Nearest building</TableHead>
              <TableHead className="hidden pr-4 text-right lg:table-cell">Location</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => {
              const e = people.get(a.employee_id);
              const r = REASONS[a.error] ?? { label: a.error, tone: "neutral" as const };
              return (
                <TableRow key={a.id}>
                  <TableCell className="whitespace-nowrap pl-4">
                    <span className="block">{dateOf(a.attempted_at, { weekday: "short", day: "numeric", month: "short" })}</span>
                    <span className="tabular text-xs text-muted-foreground">{timeOf(a.attempted_at)}</span>
                  </TableCell>
                  <TableCell>
                    {e ? (
                      <Link href={`/employees/${e.id}`} className="flex items-center gap-3 hover:text-primary">
                        <Avatar text={initials(e)} size={30} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{fullName(e)}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {e.staff_id}
                            {(repeat.get(e.id) ?? 0) > 2 ? ` · ${repeat.get(e.id)} tries` : ""}
                          </span>
                        </span>
                      </Link>
                    ) : (
                      "Unknown"
                    )}
                  </TableCell>
                  <TableCell>
                    <Pill tone={r.tone}>
                      {r.label} ({a.kind === "in" ? "in" : "out"})
                    </Pill>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {a.nearest ? `${a.nearest.name}${a.nearest_distance_m != null ? `, ${Math.round(a.nearest_distance_m)} m away` : ""}` : "–"}
                  </TableCell>
                  <TableCell className="hidden pr-4 text-right lg:table-cell">
                    {a.latitude != null && a.longitude != null ? (
                      <a
                        href={`https://www.google.com/maps?q=${a.latitude},${a.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        Map
                        {a.accuracy_m != null ? <span className="text-muted-foreground">±{Math.round(a.accuracy_m)} m</span> : null}
                        <ExternalLink className="size-3.5" />
                      </a>
                    ) : (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
