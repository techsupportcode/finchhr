"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field } from "@/components/app/bits";
import { OptionSelect, PersonPicker } from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { datesBetween, days, isoDow, lagosToday } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { useCompanies, useEmployees } from "@/lib/queries";
import { useAuth } from "@/providers/auth";
import { refreshLeave, useHolidays, useLeaveTypes, yearOf } from "./data";

export function RecordLeaveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-lg">{open ? <Body onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const people = useEmployees();
  const companies = useCompanies();
  const types = useLeaveTypes();

  const [person, setPerson] = useState("");
  const [type, setType] = useState("");
  const [start, setStart] = useState(lagosToday());
  const [end, setEnd] = useState(lagosToday());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const emp = people.data?.find((p) => p.id === person);
  const year = yearOf(start || lagosToday());
  const holidays = useHolidays(`${year}-01-01`, `${year}-12-31`);
  const balance = useQuery({ queryKey: ["balances", person, year], queryFn: () => api.balances(person, year), enabled: Boolean(person) });

  const typeOptions = (types.data ?? []).filter((t) => !t.gender || !emp || t.gender === emp.gender);
  const chosen = types.data?.find((t) => t.code === type);
  const bal = balance.data?.find((b) => b.leave_type === type);

  const company = companies.data?.find((c) => c.id === emp?.company_id);
  const validRange = Boolean(start && end && end >= start && start.slice(0, 4) === end.slice(0, 4));
  const workDays = company?.working_days ?? [1, 2, 3, 4, 5];
  const count = validRange
    ? datesBetween(start, end).filter(
        (d) => workDays.includes(isoDow(d)) && !holidays.data?.some((h) => h.holiday_date === d && (!h.company_id || h.company_id === emp?.company_id)),
      ).length
    : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!person || !type) return toast.error("Pick a person and a leave type.");
    if (reason.trim().length < 3) return toast.error(messageFor("reason_required"));
    setBusy(true);
    try {
      const res = await api.recordLeave(person, type, start, end, reason.trim());
      if (!res.ok) {
        toast.error(
          res.error === "insufficient_balance" ? `Only ${Number(res.remaining)} days left, and this needs ${Number(res.requested)}.` : messageFor(res.error),
        );
        return;
      }
      await refreshLeave(qc, person);
      toast.success(`Recorded ${days(Number(res.working_days))} for ${emp?.preferred_name || emp?.first_name}. They've been told.`);
      onClose();
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Record leave</DialogTitle>
        <DialogDescription>{"For leave agreed outside the app, or days already taken. It's approved straight away and comes off their balance."}</DialogDescription>
      </DialogHeader>

      <Field label="Employee">
        <PersonPicker
          value={person}
          onChange={(id) => {
            setPerson(id);
            const p = people.data?.find((x) => x.id === id);
            if (chosen?.gender && p && p.gender !== chosen.gender) setType("");
          }} people={(people.data ?? []).filter((p) => p.id !== me?.id)} placeholder="Choose someone" />
      </Field>
      <Field label="Leave type">
        <OptionSelect
          value={type}
          onChange={setType}
          placeholder="Choose a type"
          options={typeOptions.map((t) => ({ value: t.code, label: t.name, hint: t.counts_balance ? `${t.default_days} days` : undefined }))}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First day">
          <Input
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              if (e.target.value > end) setEnd(e.target.value);
            }}
          />
        </Field>
        <Field label="Last day">
          <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>

      <div className="rounded-[12px] bg-muted/60 px-4 py-3 text-sm">
        {!validRange ? (
          <span className="text-danger">{start.slice(0, 4) !== end.slice(0, 4) ? messageFor("spans_years") : messageFor("invalid_dates")}</span>
        ) : (
          <>
            <span className="tabular font-semibold">{days(count)}</span>
            <span className="text-muted-foreground"> off work, not counting weekends and public holidays.</span>
            {chosen?.counts_balance && bal ? (
              <span className="mt-1 block text-muted-foreground">
                {Number(bal.remaining)} {chosen.name.toLowerCase()} days left in {year}
                {Number(bal.remaining) - count < 0 ? <span className="text-danger">, not enough for this.</span> : `, ${Number(bal.remaining) - count} after this.`}
              </span>
            ) : null}
          </>
        )}
      </div>

      <Field label="Reason">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Sick, agreed by phone with their manager" />
      </Field>

      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" className="btn-primary" disabled={busy || !validRange || !person || !type}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Record leave
        </Button>
      </DialogFooter>
    </form>
  );
}
