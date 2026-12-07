"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import { useState } from "react";
import { ErrorState, Loading, Pill } from "@/components/app/bits";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Company, type LeaveType } from "@/lib/api";
import { useCompanies } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useCompanyEntitlements, useLeaveTypes } from "./data";
import { EditDaysDialog, type DaysEdit } from "./EditDaysDialog";

export function PolicyTab({ year, canEdit }: { year: number; canEdit: boolean }) {
  const qc = useQueryClient();
  const types = useLeaveTypes();
  const companies = useCompanies();
  const ents = useCompanyEntitlements(year);
  const [edit, setEdit] = useState<DaysEdit | null>(null);

  if (types.isPending || companies.isPending || ents.isPending) return <Loading label="Loading leave policy" />;
  if (types.isError || companies.isError || ents.isError) return <ErrorState message="Could not load leave policy." onRetry={() => (types.refetch(), ents.refetch())} />;

  const groupYear = (code: string) => ents.data.find((e) => e.leave_type === code && !e.company_id);
  const companyValue = (code: string, company: string) => ents.data.find((e) => e.leave_type === code && e.company_id === company);
  const groupDefault = (t: LeaveType) => Number(groupYear(t.code)?.days ?? t.default_days);

  function editDefault(t: LeaveType) {
    setEdit({
      title: `${t.name}: group default`,
      description: "Applies to every company that doesn't set its own number, in every year.",
      current: Number(t.default_days),
      clearLabel: null,
      save: (days) => api.setLeaveDefault(t.code, days ?? 0),
    });
  }

  function editCompany(t: LeaveType, c: Company) {
    const own = companyValue(t.code, c.id);
    setEdit({
      title: `${t.name} at ${c.code}`,
      description: own
        ? `${c.name} gives ${Number(own.days)} days in ${year}. The group default is ${groupDefault(t)}.`
        : `${c.name} uses the group default of ${groupDefault(t)} days. Set a number for ${year} just for ${c.code}.`,
      current: Number(own?.days ?? groupDefault(t)),
      clearLabel: own ? "Use the group default" : null,
      save: (days) => api.setEntitlement(t.code, year, days, { company: c.id }),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="surface overflow-hidden">
        <div className="border-b border-border p-4">
          <h2 className="text-base font-semibold">Entitlements for {year}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Working days per year. A company number replaces the group default for that company. A personal number, set on the Balances tab, beats both.
          </p>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Leave type</TableHead>
                <TableHead className="text-center">Group default</TableHead>
                {companies.data.map((c) => (
                  <TableHead key={c.id} className="text-center" title={c.name}>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ backgroundColor: c.brand_color ?? "var(--primary)" }} />
                      {c.code}
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.data.map((t) => (
                <TableRow key={t.code} className="hover:bg-transparent">
                  <TableCell className="pl-4">
                    <div className="font-medium">{t.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {!t.paid ? <Pill>Unpaid</Pill> : null}
                      {t.gender ? <Pill tone="violet">{t.gender === "female" ? "Women" : "Men"}</Pill> : null}
                      {t.requires_attachment ? (
                        <Pill tone="info">
                          <Paperclip className="size-3" />
                          Document needed
                        </Pill>
                      ) : null}
                    </div>
                  </TableCell>
                  {!t.counts_balance ? (
                    <TableCell colSpan={companies.data.length + 1} className="text-center text-sm text-muted-foreground">
                      No limit. Not counted against a balance.
                    </TableCell>
                  ) : (
                    <>
                      <Cell value={groupDefault(t)} strong onClick={canEdit ? () => editDefault(t) : undefined} label={`${t.name} group default`} />
                      {companies.data.map((c) => {
                        const own = companyValue(t.code, c.id);
                        return (
                          <Cell
                            key={c.id}
                            value={Number(own?.days ?? groupDefault(t))}
                            strong={Boolean(own)}
                            onClick={canEdit ? () => editCompany(t, c) : undefined}
                            label={`${t.name} at ${c.code}`}
                          />
                        );
                      })}
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
          Bold numbers are set for that company. Faded numbers follow the group default.{canEdit ? " Click a number to change it." : ""}
        </p>
      </div>

      <EditDaysDialog
        edit={edit}
        onClose={() => setEdit(null)}
        onSaved={() =>
          Promise.all([
            qc.invalidateQueries({ queryKey: ["leave-types"] }),
            qc.invalidateQueries({ queryKey: ["company-entitlements"] }),
            qc.invalidateQueries({ queryKey: ["hr-balances"] }),
            qc.invalidateQueries({ queryKey: ["balances"] }),
          ])
        }
      />
    </div>
  );
}

function Cell({ value, strong, onClick, label }: { value: number; strong?: boolean; onClick?: () => void; label: string }) {
  const content = <span className={cn("tabular text-[15px]", strong ? "font-semibold" : "text-muted-foreground")}>{value}</span>;
  return (
    <TableCell className="p-1 text-center">
      {onClick ? (
        <button type="button" onClick={onClick} className="w-full rounded-lg px-2 py-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`${label}: ${value} days. Change`}>
          {content}
        </button>
      ) : (
        <div className="px-2 py-2">{content}</div>
      )}
    </TableCell>
  );
}
