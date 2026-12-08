"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/app/bits";
import { DayTab } from "@/components/attendance/DayTab";
import { FailedTab } from "@/components/attendance/FailedTab";
import { SummaryTab } from "@/components/attendance/SummaryTab";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/providers/auth";

export default function AttendancePage() {
  const { can } = useAuth();
  const [tab, setTab] = useState("day");

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Attendance"
        description="Who's in, who's late, and how each month adds up. Fix a day when the app got it wrong."
        actions={
          can("super_admin", "hr_admin") ? (
            <Button asChild variant="outline" className="h-10 rounded-[10px]">
              <Link href="/attendance/import">
                <Upload className="size-4" />
                Import history
              </Link>
            </Button>
          ) : null
        }
      />
      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-4">
        <TabsList className="w-fit max-w-full overflow-x-auto">
          <TabsTrigger value="day">Day</TabsTrigger>
          <TabsTrigger value="summary">Monthly summary</TabsTrigger>
          <TabsTrigger value="failed">Failed clock-ins</TabsTrigger>
        </TabsList>
        <TabsContent value="day" className="mt-0">
          <DayTab canFix={can("super_admin", "hr_admin")} />
        </TabsContent>
        <TabsContent value="summary" className="mt-0">
          <SummaryTab />
        </TabsContent>
        <TabsContent value="failed" className="mt-0">
          <FailedTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
