"use client";

import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { RpcResult } from "@/lib/api";
import { messageFor } from "@/lib/messages";
import { cn } from "@/lib/utils";

/** Pill-shaped filter tabs with counts. */
export function Chips<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { v: T; label: string; n?: number }[]; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={label}>
      {items.map((c) => (
        <button
          key={c.v}
          type="button"
          role="tab"
          aria-selected={value === c.v}
          onClick={() => onChange(c.v)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
            value === c.v ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {c.label}
          {c.n !== undefined ? <span className={cn("tabular rounded-full px-1.5 text-xs", value === c.v ? "bg-primary text-primary-foreground" : "bg-muted")}>{c.n}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Runs an RPC, shows the error or success toast, and refreshes after success. */
export function useRpc() {
  const [busy, setBusy] = useState(false);
  async function run(call: () => Promise<RpcResult>, opts: { success?: string; after?: () => unknown } = {}) {
    setBusy(true);
    try {
      const res = await call();
      if (!res.ok) {
        toast.error(messageFor(res.error));
        return res;
      }
      await opts.after?.();
      if (opts.success) toast.success(opts.success);
      return res;
    } catch {
      toast.error(messageFor("server_error"));
      return { ok: false, error: "server_error" } as RpcResult;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** A dialog with a form body and a save button. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  children,
  submitLabel = "Save",
  onSubmit,
  busy,
  danger,
  disabled,
  wide,
  extra,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  submitLabel?: string;
  onSubmit: () => void;
  busy?: boolean;
  danger?: boolean;
  disabled?: boolean;
  wide?: boolean;
  extra?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}>
      <DialogContent className={wide ? "sm:max-w-2xl" : "sm:max-w-md"}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          {children ? <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto px-0.5 pb-1">{children}</div> : null}
          <DialogFooter className="gap-2 sm:justify-between">
            {extra ?? <span />}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || disabled} className={danger ? "bg-danger text-white hover:bg-danger/90" : "btn-primary"}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {submitLabel}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ago(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
}

export const field = "h-10 rounded-[10px] bg-card";
