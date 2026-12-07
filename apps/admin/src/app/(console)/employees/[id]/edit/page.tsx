"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { EmptyState, ErrorState, Loading, PageHeader } from "@/components/app/bits";
import { EmployeeForm } from "@/components/app/EmployeeForm";
import { api } from "@/lib/api";
import { fullName } from "@/lib/format";
import { useEmployee } from "@/lib/queries";

export default function EditEmployeePage() {
  const { id } = useParams<{ id: string }>();
  const emp = useEmployee(id);
  const priv = useQuery({ queryKey: ["private", id], queryFn: () => api.privateDetails(id) });

  const loading = emp.isPending || priv.isPending;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <Link href={`/employees/${id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          {emp.data ? fullName(emp.data) : "Back"}
        </Link>
        <div className="mt-3">
          <PageHeader title="Edit employee" description={emp.data ? `${emp.data.staff_id} · ${emp.data.company?.name ?? ""}` : undefined} />
        </div>
      </div>
      {loading ? (
        <Loading />
      ) : emp.isError || priv.isError ? (
        <ErrorState message="Could not load this employee." onRetry={() => (emp.refetch(), priv.refetch())} />
      ) : !emp.data ? (
        <div className="surface">
          <EmptyState title="Not found" body="This person doesn't exist or you can't see them." />
        </div>
      ) : emp.data.status === "exited" ? (
        <div className="surface">
          <EmptyState title="This person has exited" body="Reactivate them from their profile before editing." />
        </div>
      ) : (
        <EmployeeForm key={emp.data.id} employee={emp.data} privateDetails={priv.data} />
      )}
    </div>
  );
}
