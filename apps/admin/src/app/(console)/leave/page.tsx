"use client";

import { CalendarPlus } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { BalancesTab } from "@/components/leave/BalancesTab";
import { CalendarTab } from "@/components/leave/CalendarTab";
import { useOpenLeave } from "@/components/leave/data";
import { PolicyTab } from "@/components/leave/PolicyTab";
import { RecordLeaveDialog } from "@/components/leave/RecordLeaveDialog";
import { RequestsTab } from "@/components/leave/RequestsTab";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LeaveRequest } from "@/lib/api";
import { lagosToday } from "@/lib/format";
import { useAuth } from "@/providers/auth";

export default function LeavePage() {
  const { me, can } = useAuth();
  const thisYear = Number(lagosToday().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [tab, setTab] = useState("requests");
  const [recording, setRecording] = useState(false);
  const open = useOpenLeave();

  const isHr = can("super_admin", "hr_admin");
  const canDecide = (r: LeaveRequest) => isHr && r.employee_id !== me?.id;
  const waiting = open.data?.filter((r) => r.status === "manager_approved").length ?? 0;
  const years = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map((y) => ({ value: String(y), label: String(y) }));

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Leave"
        description={waiting ? `${waiting} request${waiting === 1 ? "" : "s"} waiting for HR` : "Requests, who's away, balances and policy"}
        actions={
          isHr ? (
            <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setRecording(true)}>
              <CalendarPlus className="size-4" />
              Record leave
            </Button>
          ) : null
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="w-fit max-w-full overflow-x-auto">
            <TabsTrigger value="requests">Requests</TabsTrigger>
            <TabsTrigger value="calendar">Calendar</TabsTrigger>
            <TabsTrigger value="balances">Balances</TabsTrigger>
            <TabsTrigger value="policy">Policy</TabsTrigger>
          </TabsList>
          {tab !== "calendar" ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              Year
              <OptionSelect value={String(year)} onChange={(v) => setYear(Number(v))} options={years} className="h-9 w-28" />
            </div>
          ) : null}
        </div>
        <TabsContent value="requests" className="mt-0">
          <RequestsTab year={year} canDecide={canDecide} />
        </TabsContent>
        <TabsContent value="calendar" className="mt-0">
          <CalendarTab canDecide={canDecide} />
        </TabsContent>
        <TabsContent value="balances" className="mt-0">
          <BalancesTab year={year} canEdit={isHr} />
        </TabsContent>
        <TabsContent value="policy" className="mt-0">
          <PolicyTab year={year} canEdit={isHr} />
        </TabsContent>
      </Tabs>

      <RecordLeaveDialog open={recording} onClose={() => setRecording(false)} />
    </div>
  );
}
