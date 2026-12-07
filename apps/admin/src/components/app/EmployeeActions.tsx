"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2, MoreHorizontal, Pencil, RotateCcw, Smartphone, UserCog, UserMinus } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type EmployeeRow, type EmploymentStatus, type RpcResult } from "@/lib/api";
import { fullName, lagosToday, STATUS_LABEL } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { Field } from "./bits";
import { OptionSelect } from "./controls";

type Mode = "exit" | "reactivate" | "status" | "device" | null;

export function EmployeeActions({ employee, hasDevice, isSelf }: { employee: EmployeeRow; hasDevice: boolean; isSelf: boolean }) {
  const [mode, setMode] = useState<Mode>(null);
  const exited = employee.status === "exited";

  return (
    <>
      {!exited ? (
        <Button asChild variant="outline" className="h-10 rounded-[10px]">
          <Link href={`/employees/${employee.id}/edit`}>
            <Pencil className="size-4" />
            Edit
          </Link>
        </Button>
      ) : null}
      {!isSelf ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="size-10 rounded-[10px]" aria-label="More actions">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {exited ? (
              <DropdownMenuItem onSelect={() => setMode("reactivate")}>
                <RotateCcw className="size-4" />
                Reactivate
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem onSelect={() => setMode("status")}>
                  <UserCog className="size-4" />
                  Change status
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMode("device")} disabled={!hasDevice}>
                  <Smartphone className="size-4" />
                  Reset phone
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setMode("exit")} className="text-danger focus:text-danger">
                  <UserMinus className="size-4" />
                  Exit employee
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <ExitDialog employee={employee} open={mode === "exit"} onClose={() => setMode(null)} />
      <ReactivateDialog employee={employee} open={mode === "reactivate"} onClose={() => setMode(null)} />
      <StatusDialog employee={employee} open={mode === "status"} onClose={() => setMode(null)} />
      <DeviceDialog employee={employee} open={mode === "device"} onClose={() => setMode(null)} />
    </>
  );
}

function useRun(employee: EmployeeRow, onClose: () => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function run(call: () => Promise<RpcResult>, success: string) {
    setBusy(true);
    try {
      const res = await call();
      if (!res.ok) {
        toast.error(messageFor(res.error));
        return;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["employee", employee.id] }),
        qc.invalidateQueries({ queryKey: ["employees"] }),
        qc.invalidateQueries({ queryKey: ["devices", employee.id] }),
        qc.invalidateQueries({ queryKey: ["leave", employee.id] }),
        qc.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      toast.success(success);
      onClose();
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

function Shell({
  open,
  onClose,
  title,
  description,
  children,
  action,
  onAction,
  busy,
  danger,
  disabled,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: ReactNode;
  children?: ReactNode;
  action: string;
  onAction: () => void;
  busy: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children ? <div className="flex flex-col gap-4">{children}</div> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={onAction} disabled={busy || disabled} className={danger ? "bg-danger text-white hover:bg-danger/90" : "btn-primary"}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExitDialog({ employee, open, onClose }: { employee: EmployeeRow; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(lagosToday());
  const { busy, run } = useRun(employee, () => {
    setReason("");
    onClose();
  });
  const ok = reason.trim().length >= 3 && Boolean(date);
  return (
    <Shell
      open={open}
      onClose={onClose}
      title={`Exit ${fullName(employee)}?`}
      description="They are signed out of the app, their phone is unlinked and any pending leave is cancelled. Their records stay."
      action="Exit employee"
      danger
      busy={busy}
      disabled={!ok}
      onAction={() => run(() => api.setStatus(employee.id, "exited", reason.trim(), date), `${employee.first_name} has been exited.`)}
    >
      <Field label="Reason">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="e.g. Resigned, end of contract" maxLength={300} />
      </Field>
      <Field label="Last day">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
    </Shell>
  );
}

function ReactivateDialog({ employee, open, onClose }: { employee: EmployeeRow; open: boolean; onClose: () => void }) {
  const { busy, run } = useRun(employee, onClose);
  return (
    <Shell
      open={open}
      onClose={onClose}
      title={`Reactivate ${fullName(employee)}?`}
      description="They become Active again and can sign in to the app on a phone."
      action="Reactivate"
      busy={busy}
      onAction={() => run(() => api.setStatus(employee.id, "active"), `${employee.first_name} is active again.`)}
    />
  );
}

const STATUS_CHOICES: EmploymentStatus[] = ["active", "probation", "on_leave", "notice"];

function StatusDialog({ employee, open, onClose }: { employee: EmployeeRow; open: boolean; onClose: () => void }) {
  const [status, setStatus] = useState("");
  const { busy, run } = useRun(employee, () => {
    setStatus("");
    onClose();
  });
  return (
    <Shell
      open={open}
      onClose={onClose}
      title="Change status"
      description={`Currently ${STATUS_LABEL[employee.status]?.toLowerCase() ?? employee.status}. To remove someone, use Exit employee.`}
      action="Save"
      busy={busy}
      disabled={!status}
      onAction={() => run(() => api.setStatus(employee.id, status as EmploymentStatus), "Status updated.")}
    >
      <Field label="New status">
        <OptionSelect
          value={status}
          onChange={setStatus}
          placeholder="Choose a status"
          options={STATUS_CHOICES.filter((s) => s !== employee.status).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
        />
      </Field>
    </Shell>
  );
}

function DeviceDialog({ employee, open, onClose }: { employee: EmployeeRow; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, run } = useRun(employee, () => {
    setReason("");
    onClose();
  });
  return (
    <Shell
      open={open}
      onClose={onClose}
      title="Reset phone"
      description={`${employee.first_name}'s current phone is unlinked. They can then sign in on a new one.`}
      action="Reset phone"
      busy={busy}
      disabled={reason.trim().length < 3}
      onAction={() => run(() => api.resetDevice(employee.id, reason.trim()), "Phone reset. They can sign in on a new phone.")}
    >
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. New phone, lost phone" maxLength={200} />
      </Field>
    </Shell>
  );
}
