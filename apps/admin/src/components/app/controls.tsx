"use client";

import { Check, ChevronsUpDown, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { EmployeeRow } from "@/lib/api";
import { fullName, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar } from "./bits";

const NONE = "__none__";
const TRIGGER = "h-10 rounded-[10px] bg-card";

export type Option = { value: string; label: string; hint?: string };

/** Select that allows an empty value ("" means none). */
export function OptionSelect({
  value,
  onChange,
  options,
  placeholder = "Select",
  noneLabel,
  disabled,
  invalid,
  className,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  noneLabel?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <Select value={value || (noneLabel ? NONE : undefined)} onValueChange={(v) => onChange(v === NONE ? "" : v)} disabled={disabled}>
      <SelectTrigger id={id} className={cn(TRIGGER, invalid && "border-danger", className)} aria-invalid={invalid || undefined}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {noneLabel ? (
          <SelectItem value={NONE}>
            <span className="text-muted-foreground">{noneLabel}</span>
          </SelectItem>
        ) : null}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
            {o.hint ? <span className="ml-1.5 text-muted-foreground">{o.hint}</span> : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Searchable picker for a person (line manager). */
export function PersonPicker({
  value,
  onChange,
  people,
  excludeId,
  invalid,
  placeholder = "No line manager",
}: {
  value: string;
  onChange: (id: string) => void;
  people: EmployeeRow[];
  excludeId?: string;
  invalid?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const selected = people.find((p) => p.id === value) ?? null;

  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    return people
      .filter((p) => p.id !== excludeId && p.status !== "exited")
      .filter((p) => !term || `${fullName(p)} ${p.first_name} ${p.staff_id} ${p.job_title ?? ""}`.toLowerCase().includes(term))
      .slice(0, 40);
  }, [people, q, excludeId]);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ("");
      }}
    >
      <div className="relative">
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-10 w-full items-center justify-between gap-2 rounded-[10px] border border-input bg-card px-3 text-left text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              invalid && "border-danger",
            )}
          >
            {selected ? (
              <span className="flex min-w-0 items-center gap-2 pr-6">
                <Avatar text={initials(selected)} size={22} />
                <span className="truncate">{fullName(selected)}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{selected.staff_id}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">{placeholder}</span>
            )}
            {!selected ? <ChevronsUpDown className="size-4 shrink-0 opacity-50" /> : null}
          </button>
        </PopoverTrigger>
        {selected ? (
          <button
            type="button"
            onClick={() => onChange("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Clear"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-[300px] p-0" align="start">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name or Staff ID"
            className="h-10 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <ul className="max-h-72 overflow-y-auto p-1" role="listbox">
          {matches.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted-foreground">No one found.</li> : null}
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={p.id === value}
                onClick={() => {
                  onChange(p.id);
                  setOpen(false);
                  setQ("");
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <Avatar text={initials(p)} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{fullName(p)}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.staff_id}
                    {p.job_title ? ` · ${p.job_title}` : ""}
                    {p.company ? ` · ${p.company.code}` : ""}
                  </span>
                </span>
                {p.id === value ? <Check className="size-4 text-primary" /> : null}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
