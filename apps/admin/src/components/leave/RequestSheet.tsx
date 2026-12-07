"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileText, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Avatar, CompanyPill, StatusPill } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api, type LeaveRequest } from "@/lib/api";
import { dateOf, dateRange, days, fullName, initials } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { cn } from "@/lib/utils";
import { refreshLeave, yearOf } from "./data";

type Mode = "idle" | "approve" | "decline" | "cancel";

export function RequestSheet({
  request,
  onClose,
  others,
  canDecide,
}: {
  request: LeaveRequest | null;
  onClose: () => void;
  others: LeaveRequest[];
  canDecide: (r: LeaveRequest) => boolean;
}) {
  return (
    <Sheet open={Boolean(request)} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        {request ? <Body key={request.id} r={request} others={others} canDecide={canDecide(request)} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function Body({ r, others, canDecide, onDone }: { r: LeaveRequest; others: LeaveRequest[]; canDecide: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const year = yearOf(r.start_date);
  const balance = useQuery({ queryKey: ["balances", r.employee_id, year], queryFn: () => api.balances(r.employee_id, year) });
  const bal = balance.data?.find((b) => b.leave_type === r.leave_type);
  const e = r.employee;
  const open = r.status === "pending" || r.status === "manager_approved";

  const overlapping = useMemo(
    () =>
      others.filter(
        (o) =>
          o.id !== r.id &&
          o.employee_id !== r.employee_id &&
          ["pending", "manager_approved", "approved"].includes(o.status) &&
          o.start_date <= r.end_date &&
          o.end_date >= r.start_date &&
          (r.employee?.department_id ? o.employee?.department_id === r.employee.department_id : o.employee?.company_id === r.employee?.company_id),
      ),
    [others, r],
  );

  async function act() {
    const clean = note.trim();
    if ((mode === "decline" || mode === "cancel") && clean.length < 3) {
      toast.error(messageFor("note_required"));
      return;
    }
    setBusy(true);
    try {
      const res = mode === "cancel" ? await api.cancelLeave(r.id, clean) : await api.decideLeave(r.id, mode === "approve", clean || undefined);
      if (!res.ok) {
        toast.error(messageFor(res.error));
        if (res.error === "already_decided") await refreshLeave(qc, r.employee_id);
        return;
      }
      await refreshLeave(qc, r.employee_id);
      const who = e ? e.preferred_name || e.first_name : "They";
      toast.success(mode === "approve" ? `Approved. ${who} has been told.` : mode === "decline" ? `Declined. ${who} has been told.` : `Leave cancelled. ${who} has been told.`);
      onDone();
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(false);
    }
  }

  async function openAttachment() {
    if (!r.attachment_path) return;
    const tab = window.open("", "_blank");
    try {
      const url = await api.attachmentUrl(r.attachment_path);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch {
      tab?.close();
      toast.error("Couldn't open the document.");
    }
  }

  return (
    <>
      <SheetHeader className="border-b border-border p-5 pr-12 text-left">
        <div className="flex items-start gap-3">
          {e ? <Avatar text={initials(e)} size={44} /> : null}
          <div className="min-w-0">
            <SheetTitle className="text-lg">
              {e ? (
                <Link href={`/employees/${e.id}`} className="hover:text-primary">
                  {fullName(e)}
                </Link>
              ) : (
                "Unknown"
              )}
            </SheetTitle>
            <SheetDescription asChild>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {e?.company ? <CompanyPill code={e.company.code} color={e.company.brand_color} /> : null}
                <span>{e?.staff_id}</span>
                {e?.department ? <span>· {e.department.name}</span> : null}
              </div>
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="flex flex-1 flex-col gap-6 p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">{r.type?.name ?? r.leave_type}{r.type && !r.type.paid ? " (unpaid)" : ""}</p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{dateRange(r.start_date, r.end_date)}</p>
            <p className="tabular mt-0.5 text-sm text-muted-foreground">{days(Number(r.working_days))} off work</p>
          </div>
          <StatusPill status={r.status} />
        </div>

        <div className="rounded-[12px] bg-muted/60 px-4 py-3 text-sm">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Reason</p>
          <p className="whitespace-pre-wrap">{r.reason}</p>
          {r.relief ? <p className="mt-2 text-muted-foreground">Relief: {fullName(r.relief)}</p> : null}
        </div>

        {r.attachment_path ? (
          <button type="button" onClick={openAttachment} className="flex items-center gap-3 rounded-[12px] border border-border px-4 py-3 text-left text-sm hover:bg-muted">
            <span className="inline-flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <FileText className="size-4" />
            </span>
            <span className="flex-1">
              <span className="block font-medium">Supporting document</span>
              <span className="block text-xs text-muted-foreground">Opens in a new tab. The link lasts 5 minutes.</span>
            </span>
          </button>
        ) : null}

        {r.type?.counts_balance ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">{r.type.name} balance {year}</h3>
            {balance.isPending ? (
              <p className="text-sm text-muted-foreground">Loading balance</p>
            ) : bal ? (
              <div className="grid grid-cols-4 gap-2 text-center">
                <Num label="Entitled" value={bal.entitled} />
                <Num label="Taken" value={bal.taken} />
                <Num label="Pending" value={bal.pending} />
                <Num label="Left" value={bal.remaining} tone={bal.remaining < 0 ? "text-danger" : "text-primary"} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No balance for this type.</p>
            )}
            {open && bal ? <p className="mt-2 text-xs text-muted-foreground">{"Pending days, including this request, are already held back from what's left."}</p> : null}
          </section>
        ) : null}

        <section>
          <h3 className="mb-2 text-sm font-semibold">Also away from {r.employee?.department ? r.employee.department.name : "their company"}</h3>
          {overlapping.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody else is off on these days.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {overlapping.slice(0, 8).map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3">
                  <span className="truncate">{o.employee ? fullName(o.employee) : "Someone"}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {dateRange(o.start_date, o.end_date)}
                    {o.status !== "approved" ? " · not yet approved" : ""}
                  </span>
                </li>
              ))}
              {overlapping.length > 8 ? <li className="text-muted-foreground">and {overlapping.length - 8} more</li> : null}
            </ul>
          )}
        </section>

        <section>
          <h3 className="mb-3 text-sm font-semibold">History</h3>
          <Timeline r={r} />
        </section>
      </div>

      {canDecide && (open || r.status === "approved") ? (
        <div className="sticky bottom-0 border-t border-border bg-background p-4">
          {mode === "idle" ? (
            open ? (
              <div className="flex flex-col gap-2">
                {r.status === "pending" ? (
                  <p className="text-xs text-muted-foreground">
                    {r.manager ? `${fullName(r.manager)} hasn't responded yet.` : "Waiting for their manager."} Your decision is final.
                  </p>
                ) : null}
                <div className="flex gap-2">
                  <Button variant="outline" className="h-10 flex-1 rounded-[10px]" onClick={() => setMode("decline")}>
                    <X className="size-4" />
                    Decline
                  </Button>
                  <Button className="btn-primary h-10 flex-1 rounded-[10px]" onClick={() => setMode("approve")}>
                    <Check className="size-4" />
                    Approve
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="outline" className="h-10 w-full rounded-[10px] text-danger hover:text-danger" onClick={() => setMode("cancel")}>
                Cancel this leave
              </Button>
            )
          ) : (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">
                  {mode === "approve" ? "Note (optional)" : mode === "decline" ? "Why are you declining?" : "Why are you cancelling it?"}
                </span>
                <Textarea
                  autoFocus
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(ev) => setNote(ev.target.value)}
                  placeholder={mode === "approve" ? "e.g. Enjoy your break" : mode === "decline" ? "e.g. Month-end close, pick other dates" : "e.g. Came back early"}
                />
                <span className="text-xs text-muted-foreground">
                  {mode === "cancel" ? "The days go back to their balance. They get a notification." : "They get a notification with this note."}
                </span>
              </label>
              <div className="flex gap-2">
                <Button variant="outline" className="h-10 flex-1 rounded-[10px]" onClick={() => setMode("idle")} disabled={busy}>
                  Back
                </Button>
                <Button
                  className={cn("h-10 flex-1 rounded-[10px]", mode === "approve" ? "btn-primary" : "bg-danger text-white hover:bg-danger/90")}
                  onClick={act}
                  disabled={busy}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  {mode === "approve" ? "Approve leave" : mode === "decline" ? "Decline leave" : "Cancel leave"}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}

function Num({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-[10px] border border-border px-2 py-2.5">
      <div className={cn("tabular text-lg font-semibold", tone)}>{Number(value)}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Step({ done, title, children, tone = "neutral" }: { done: boolean; title: string; children?: ReactNode; tone?: "neutral" | "good" | "bad" }) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      <span
        className={cn(
          "relative z-10 mt-1 size-2.5 shrink-0 rounded-full ring-4 ring-background",
          !done ? "border-2 border-border bg-background" : tone === "good" ? "bg-success" : tone === "bad" ? "bg-danger" : "bg-primary",
        )}
      />
      <div className="min-w-0 text-sm">
        <p className={cn("font-medium", !done && "text-muted-foreground")}>{title}</p>
        {children ? <div className="mt-0.5 text-muted-foreground">{children}</div> : null}
      </div>
    </li>
  );
}

function Timeline({ r }: { r: LeaveRequest }) {
  const recorded = Boolean(r.created_by) && r.created_by !== r.employee_id;
  const stamp = (iso: string | null) => (iso ? dateOf(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

  return (
    <ol className="relative before:absolute before:left-[4.5px] before:top-2 before:bottom-2 before:w-px before:bg-border">
      <Step done title={recorded ? `Recorded by ${r.hr ? fullName(r.hr) : "HR"}` : "Requested in the app"}>{stamp(r.created_at)}</Step>
      {!recorded ? (
        r.manager_decided_at ? (
          <Step done tone={r.status === "declined" && !r.hr_decided_at ? "bad" : "good"} title={`${r.status === "declined" && !r.hr_decided_at ? "Declined" : "Recommended"} by ${r.manager ? fullName(r.manager) : "manager"}`}>
            {stamp(r.manager_decided_at)}
            {r.manager_note ? <p className="mt-1 text-foreground">&ldquo;{r.manager_note}&rdquo;</p> : null}
          </Step>
        ) : r.manager_id ? (
          <Step done={false} title={r.status === "pending" ? `Waiting for ${r.manager ? fullName(r.manager) : "their manager"}` : `Skipped ${r.manager ? fullName(r.manager) : "manager"}`} />
        ) : (
          <Step done title="No line manager, sent straight to HR" />
        )
      ) : null}
      {r.hr_decided_at && !recorded ? (
        <Step done tone={r.status === "declined" ? "bad" : "good"} title={`${r.status === "declined" ? "Declined" : "Approved"} by ${r.hr ? fullName(r.hr) : "HR"}`}>
          {stamp(r.hr_decided_at)}
          {r.hr_note && !r.cancelled_at ? <p className="mt-1 text-foreground">&ldquo;{r.hr_note}&rdquo;</p> : null}
        </Step>
      ) : r.status === "manager_approved" ? (
        <Step done={false} title="Waiting for HR" />
      ) : null}
      {r.cancelled_at ? (
        <Step done tone="bad" title="Cancelled">
          {stamp(r.cancelled_at)}
          {r.hr_note && r.hr_note !== "Recorded by HR" ? <p className="mt-1 text-foreground">&ldquo;{r.hr_note}&rdquo;</p> : null}
        </Step>
      ) : null}
    </ol>
  );
}
