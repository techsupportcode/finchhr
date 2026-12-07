"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Eye, EyeOff, Landmark, Loader2, Smartphone, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Avatar, CompanyPill, StatusPill } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api, type ProfileChange } from "@/lib/api";
import { dateOf, fullName, initials, mask, phone } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { BANK_KEYS, FIELD, fieldLabel, PRIVATE_FIELDS, type PrivateKey } from "@/lib/privateFields";
import { cn } from "@/lib/utils";

export function ChangeSheet({ change, onClose, canDecide }: { change: ProfileChange | null; onClose: () => void; canDecide: boolean }) {
  return (
    <Sheet open={Boolean(change)} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        {change ? <Body key={change.id} c={change} canDecide={canDecide} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function show(key: string, v: string | null | undefined, reveal: boolean) {
  if (v == null || v === "") return null;
  const f = FIELD[key as PrivateKey];
  if (f?.sensitive && !reveal) return mask(v);
  if (f?.kind === "phone") return phone(v);
  if (f?.kind === "date") return dateOf(v);
  return v;
}

function Body({ c, canDecide, onDone }: { c: ProfileChange; canDecide: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const [reveal, setReveal] = useState(false);
  const [mode, setMode] = useState<"idle" | "approve" | "decline">("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = c.status === "pending";
  const current = useQuery({ queryKey: ["private", c.employee_id], queryFn: () => api.privateDetails(c.employee_id), enabled: pending });
  const e = c.employee;

  const keys = PRIVATE_FIELDS.map((f) => f.key as string)
    .filter((k) => k in c.changes)
    .concat(Object.keys(c.changes).filter((k) => !(k in FIELD)));
  const hasSensitive = keys.some((k) => FIELD[k as PrivateKey]?.sensitive);
  const bankChange = keys.some((k) => BANK_KEYS.has(k));
  const phoneChange = keys.includes("phone_e164");

  async function act() {
    const clean = note.trim();
    if (mode === "decline" && clean.length < 3) return toast.error(messageFor("note_required"));
    setBusy(true);
    try {
      const res = await api.reviewChange(c.id, mode === "approve", clean || undefined);
      if (!res.ok) {
        toast.error(messageFor(res.error));
        return;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["changes"] }),
        qc.invalidateQueries({ queryKey: ["private", c.employee_id] }),
        qc.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      const who = e ? e.preferred_name || e.first_name : "They";
      toast.success(mode === "approve" ? `Saved to ${who}'s record. They've been told.` : `Declined. ${who} has been told.`);
      onDone();
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(false);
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
                {e?.job_title ? <span>· {e.job_title}</span> : null}
              </div>
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="flex flex-1 flex-col gap-5 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Asked in the app on {dateOf(c.created_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
            <p className="mt-0.5 text-base font-semibold">
              {keys.length} {keys.length === 1 ? "detail" : "details"} to update
            </p>
          </div>
          <StatusPill status={c.status === "pending" ? "pending_review" : c.status} />
        </div>

        {pending && bankChange ? (
          <div className="flex gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-3 text-sm">
            <Landmark className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              <span className="font-medium">Bank details are changing.</span> Call {e ? e.preferred_name || e.first_name : "them"} on a number you already have to confirm it was them before you approve. Salary goes to this
              account.
            </p>
          </div>
        ) : null}
        {pending && phoneChange ? (
          <div className="flex gap-3 rounded-[12px] border border-info/30 bg-info-soft px-4 py-3 text-sm">
            <Smartphone className="mt-0.5 size-4 shrink-0 text-info" />
            <p>Their sign-in number changes too. Their next sign-in code goes to the new number.</p>
          </div>
        ) : null}

        {c.note ? (
          <div className="rounded-[12px] bg-muted/60 px-4 py-3 text-sm">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Their note</p>
            <p className="whitespace-pre-wrap">{c.note}</p>
          </div>
        ) : null}

        {pending ? (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Changes</h3>
              {hasSensitive ? (
                <button type="button" onClick={() => setReveal((r) => !r)} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                  {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  {reveal ? "Hide numbers" : "Show numbers"}
                </button>
              ) : null}
            </div>
            <div className="overflow-hidden rounded-[12px] border border-border">
              <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-3 border-b border-border bg-muted/50 px-4 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <span>Detail</span>
                <span>Now</span>
                <span />
                <span>New</span>
              </div>
              {keys.map((k) => {
                const now = current.data ? show(k, current.data[k as PrivateKey], reveal) : null;
                const next = show(k, c.changes[k], reveal);
                return (
                  <div key={k} className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_16px_minmax(0,1fr)] items-start gap-3 border-b border-border px-4 py-3 text-sm last:border-b-0">
                    <span className="font-medium">{fieldLabel(k)}</span>
                    <span className={cn("break-words", now ? "text-muted-foreground line-through decoration-muted-foreground/40" : "italic text-muted-foreground/70")}>
                      {current.isPending ? "…" : (now ?? "Empty")}
                    </span>
                    <ArrowRight className="mt-0.5 size-4 text-muted-foreground" />
                    <span className="tabular break-words font-medium text-success">{next}</span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section>
            <h3 className="mb-2 text-sm font-semibold">Details they asked to change</h3>
            <div className="flex flex-wrap gap-1.5">
              {keys.map((k) => (
                <span key={k} className="rounded-full border border-border px-2.5 py-1 text-xs">
                  {fieldLabel(k)}
                </span>
              ))}
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {c.status === "cancelled"
                ? "They cancelled this request."
                : `${c.status === "approved" ? "Approved" : "Declined"}${c.reviewer ? ` by ${fullName(c.reviewer)}` : ""} on ${dateOf(c.reviewed_at)}.`}{" "}
              The values aren&apos;t kept once a request is closed.
            </p>
            {c.review_note ? <p className="mt-2 rounded-[12px] bg-muted/60 px-4 py-3 text-sm">&ldquo;{c.review_note}&rdquo;</p> : null}
          </section>
        )}
      </div>

      {pending && canDecide ? (
        <div className="sticky bottom-0 border-t border-border bg-background p-4">
          {mode === "idle" ? (
            <div className="flex gap-2">
              <Button variant="outline" className="h-10 flex-1 rounded-[10px]" onClick={() => setMode("decline")}>
                <X className="size-4" />
                Decline
              </Button>
              <Button className="btn-primary h-10 flex-1 rounded-[10px]" onClick={() => setMode("approve")}>
                <Check className="size-4" />
                Approve and save
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{mode === "approve" ? "Note (optional)" : "Why are you declining?"}</span>
                <Textarea
                  autoFocus
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(ev) => setNote(ev.target.value)}
                  placeholder={mode === "approve" ? "e.g. Confirmed by phone" : "e.g. Account name doesn't match yours. Send a bank letter to HR."}
                />
                <span className="text-xs text-muted-foreground">
                  {mode === "approve" ? "The new details replace the old ones on their record." : "They see this note in the app."}
                </span>
              </label>
              <div className="flex gap-2">
                <Button variant="outline" className="h-10 flex-1 rounded-[10px]" onClick={() => setMode("idle")} disabled={busy}>
                  Back
                </Button>
                <Button className={cn("h-10 flex-1 rounded-[10px]", mode === "approve" ? "btn-primary" : "bg-danger text-white hover:bg-danger/90")} onClick={act} disabled={busy}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  {mode === "approve" ? "Approve and save" : "Decline"}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
