"use client";

import { useState } from "react";
import { Field } from "@/components/app/bits";
import { OptionSelect } from "@/components/app/controls";
import { FormDialog, useRpc } from "@/components/app/kit";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type DayRow, type EmployeeRow } from "@/lib/api";
import { dateOf, fullName, timeOf } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { useBuildings } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type Kind = "office" | "remote" | "absent" | "clear";

const KINDS: { v: Kind; label: string; hint: string }[] = [
  { v: "office", label: "In the office", hint: "Late or on time is worked out from the time." },
  { v: "remote", label: "Worked remotely", hint: "No building, no lateness." },
  { v: "absent", label: "Absent", hint: "Counts as a missed day." },
  { v: "clear", label: "Remove the record", hint: "As if nothing was recorded that day." },
];

export function CorrectDialog({
  target,
  date,
  onClose,
  onSaved,
}: {
  target: { employee: EmployeeRow; row: DayRow | null } | null;
  date: string;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  return target ? <Body key={`${target.employee.id}-${date}`} target={target} date={date} onClose={onClose} onSaved={onSaved} /> : null;
}

function hhmm(iso: string | null | undefined) {
  return iso ? timeOf(iso) : "";
}

function Body({ target, date, onClose, onSaved }: { target: { employee: EmployeeRow; row: DayRow | null }; date: string; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { employee: e, row } = target;
  const buildings = useBuildings();
  const { busy, run } = useRpc();
  const [kind, setKind] = useState<Kind>(row?.mode === "remote" ? "remote" : row?.status === "absent" ? "absent" : "office");
  const [checkIn, setCheckIn] = useState(hhmm(row?.check_in_at) || "08:00");
  const [checkOut, setCheckOut] = useState(hhmm(row?.check_out_at));
  const [building, setBuilding] = useState(e.building_id ?? "");
  const [note, setNote] = useState("");

  async function save() {
    if (note.trim().length < 3) return toast.error(messageFor("note_required"));
    const res = await run(
      () =>
        api.correctAttendance({
          employee: e.id,
          date,
          kind,
          checkIn: kind === "office" || kind === "remote" ? checkIn : undefined,
          checkOut: kind === "office" || kind === "remote" ? checkOut : undefined,
          building: kind === "office" ? building : undefined,
          note: note.trim(),
        }),
      { after: onSaved, success: `Saved. ${e.preferred_name || e.first_name} has been told.` },
    );
    if (res.ok) onClose();
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      title={`Fix ${dateOf(date, { weekday: "short", day: "numeric", month: "short" })} for ${fullName(e)}`}
      description={row?.check_in_at ? `Recorded now: in at ${timeOf(row.check_in_at)}${row.check_out_at ? `, out at ${timeOf(row.check_out_at)}` : ""}${row.building ? ` at ${row.building}` : ""}.` : "Nothing was recorded for this day."}
      submitLabel={kind === "clear" ? "Remove record" : "Save"}
      danger={kind === "clear"}
      onSubmit={save}
      busy={busy}
    >
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What happened">
        {KINDS.map((k) => (
          <button
            key={k.v}
            type="button"
            role="radio"
            aria-checked={kind === k.v}
            onClick={() => setKind(k.v)}
            className={cn(
              "rounded-[12px] border px-3 py-2.5 text-left text-sm transition-colors",
              kind === k.v ? "border-primary bg-primary-soft" : "border-border hover:bg-muted",
            )}
          >
            <span className={cn("block font-medium", kind === k.v && "text-primary")}>{k.label}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{k.hint}</span>
          </button>
        ))}
      </div>
      {kind === "office" || kind === "remote" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Clock in">
            <Input type="time" value={checkIn} onChange={(ev) => setCheckIn(ev.target.value)} required />
          </Field>
          <Field label="Clock out (optional)">
            <Input type="time" value={checkOut} onChange={(ev) => setCheckOut(ev.target.value)} />
          </Field>
        </div>
      ) : null}
      {kind === "office" ? (
        <Field label="Building">
          <OptionSelect value={building} onChange={setBuilding} placeholder="Choose a building" options={(buildings.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
      ) : null}
      <Field label="Reason for the change" hint="Kept with the record and shown in the audit log.">
        <Textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={2} maxLength={300} placeholder="e.g. Phone died, confirmed by their manager" />
      </Field>
    </FormDialog>
  );
}
