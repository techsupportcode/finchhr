"use client";

import { useState } from "react";
import { PageHeader } from "@/components/app/bits";
import { BuildingsTab } from "@/components/org/BuildingsTab";
import { CompaniesTab } from "@/components/org/CompaniesTab";
import { DepartmentsTab } from "@/components/org/DepartmentsTab";
import { GradesTab, HolidaysTab } from "@/components/org/GradesHolidaysTabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/providers/auth";

export default function OrganisationPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState("buildings");
  const isHr = can("super_admin", "hr_admin");

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader title="Organisation" description="Buildings, companies, departments, grades and public holidays. These decide how clock-in and leave work." />
      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-4">
        <TabsList className="w-fit max-w-full overflow-x-auto">
          <TabsTrigger value="buildings">Buildings</TabsTrigger>
          <TabsTrigger value="companies">Companies</TabsTrigger>
          <TabsTrigger value="departments">Departments</TabsTrigger>
          <TabsTrigger value="grades">Grades</TabsTrigger>
          <TabsTrigger value="holidays">Holidays</TabsTrigger>
        </TabsList>
        <TabsContent value="buildings" className="mt-0">
          <BuildingsTab canEdit={isHr} />
        </TabsContent>
        <TabsContent value="companies" className="mt-0">
          <CompaniesTab canEdit={isHr} />
        </TabsContent>
        <TabsContent value="departments" className="mt-0">
          <DepartmentsTab canEdit={isHr} />
        </TabsContent>
        <TabsContent value="grades" className="mt-0">
          <GradesTab canEdit={isHr} />
        </TabsContent>
        <TabsContent value="holidays" className="mt-0">
          <HolidaysTab canEdit={isHr} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
