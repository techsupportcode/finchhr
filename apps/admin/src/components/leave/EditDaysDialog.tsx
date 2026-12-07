"use client";

import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Field } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { RpcResult } from "@/lib/api";
import { messageFor } from "@/lib/messages";

export type DaysEdit = {
  title: string;
  description: ReactNode;
  current: number;
  /** Label for the "remove my value" action, or null when there is nothing to fall back to. */
  clearLabel: string | null;
  save: (days: number | null) => Promise<RpcResult>;
};

export function EditDaysDialog({ edit, onClose, onSaved }: { edit: DaysEdit | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  return (
    <Dialog open={Boolean(edit)} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-sm">{edit ? <Body key={edit.title} edit={edit} onClose={onClose} onSaved={onSaved} /> : null}</DialogContent>
    </Dialog>
  );
}

function Body({ edit, onClose, onSaved }: { edit: DaysEdit; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [value, setValue] = useState(String(edit.current));
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);

  async function run(days: number | null) {
    if (days !== null && (!Number.isFinite(days) || days < 0 || days > 366)) {
      toast.error("Enter a number of days between 0 and 366.");
      return;
    }
    setBusy(days === null ? "clear" : "save");
    try {
      const res = await edit.save(days);
      if (!res.ok) {
        toast.error(messageFor(res.error));
        return;
      }
      await onSaved();
      toast.success("Saved.");
      onClose();
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{edit.title}</DialogTitle>
        <DialogDescription>{edit.description}</DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(Number(value));
        }}
        className="flex flex-col gap-4"
      >
        <Field label="Days per year" hint="Working days. Half days are fine, like 12.5.">
          <Input type="number" inputMode="decimal" min={0} max={366} step={0.5} value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        </Field>
        <DialogFooter className="gap-2 sm:justify-between">
          {edit.clearLabel ? (
            <Button type="button" variant="ghost" onClick={() => run(null)} disabled={Boolean(busy)}>
              {busy === "clear" ? <Loader2 className="size-4 animate-spin" /> : null}
              {edit.clearLabel}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={Boolean(busy)}>
              Cancel
            </Button>
            <Button type="submit" className="btn-primary" disabled={Boolean(busy) || value === ""}>
              {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : null}
              Save
            </Button>
          </div>
        </DialogFooter>
      </form>
    </>
  );
}
