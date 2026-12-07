"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/app/bits";
import { EmployeeForm } from "@/components/app/EmployeeForm";
import { useAuth } from "@/providers/auth";

export default function NewEmployeePage() {
  const { can } = useAuth();

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <Link href="/employees" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Employees
        </Link>
        <div className="mt-3">
          <PageHeader title="Add employee" description="They can sign in to the FinchHR app once they have a Staff ID and mobile number." />
        </div>
      </div>
      {can("super_admin", "hr_admin") ? (
        <EmployeeForm />
      ) : (
        <div className="surface">
          <EmptyState title="HR only" body="Only HR admins can add employees." />
        </div>
      )}
    </div>
  );
}
