"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import Link from "next/link";
import Papa from "papaparse";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, PageHeader, Pill } from "@/components/app/bits";
import { cleanCell, COLUMNS, keyForHeader, titleFor } from "@/components/importer/columns";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type ImportResult } from "@/lib/api";
import { downloadCsv } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth";

type Parsed = { file: string; keys: string[]; ignored: string[]; rows: Record<string, string>[] };

async function readFile(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
    const text = await file.text();
    const res = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    return res.data;
  }
  const { readSheet } = await import("read-excel-file/browser");
  return (await readSheet(file)) as unknown[][];
}

export default function ImportPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"read" | "check" | "import" | null>(null);
  const [drag, setDrag] = useState(false);

  async function load(file: File) {
    setBusy("read");
    setResult(null);
    try {
      const sheet = await readFile(file);
      const headerIndex = sheet.findIndex((r) => r.some((c) => c !== null && String(c).trim() !== ""));
      if (headerIndex < 0) throw new Error("empty");
      const headers = sheet[headerIndex].map((h) => String(h ?? "").trim());
      const map = headers.map((h) => keyForHeader(h));
      const rows = sheet
        .slice(headerIndex + 1)
        .map((r) => {
          const o: Record<string, string> = {};
          map.forEach((k, i) => {
            if (!k) return;
            const v = cleanCell(k, r[i]);
            if (v !== "") o[k] = v;
          });
          return o;
        })
        .filter((o) => Object.keys(o).length > 0);
      if (!map.includes("staff_id")) {
        toast.error("No Staff ID column found. Use the template headings.");
        setParsed(null);
        return;
      }
      setParsed({ file: file.name, keys: [...new Set(map.filter(Boolean) as string[])], ignored: headers.filter((h, i) => h && !map[i]), rows });
    } catch {
      toast.error("Couldn't read that file. Use .xlsx or .csv.");
    } finally {
      setBusy(null);
    }
  }

  async function send(commit: boolean) {
    if (!parsed) return;
    setBusy(commit ? "import" : "check");
    try {
      const res = await api.importEmployees(parsed.rows, commit);
      if (!res.ok) {
        toast.error(messageFor(res.error));
        return;
      }
      setResult(res);
      if (res.committed) {
        await Promise.all([qc.invalidateQueries({ queryKey: ["employees"] }), qc.invalidateQueries({ queryKey: ["departments"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
        toast.success(`Imported. ${res.created} added, ${res.updated} updated.`);
      } else if (res.errors) {
        toast.error(`${res.errors} ${res.errors === 1 ? "row needs" : "rows need"} fixing. Nothing was saved.`);
      }
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(null);
    }
  }

  function template() {
    downloadCsv("finchhr-staff-import-template.csv", [COLUMNS.map((c) => c.title), COLUMNS.map((c) => c.example)]);
  }

  if (!can("super_admin", "hr_admin")) {
    return (
      <div className="surface">
        <EmptyState title="HR only" body="Only HR admins can import staff." />
      </div>
    );
  }

  const byRow = new Map((result?.rows ?? []).map((r) => [r.row, r]));
  const previewKeys = parsed ? ["staff_id", "first_name", "last_name", "company", "department", "job_title", "line_manager", "mobile"].filter((k) => parsed.keys.includes(k)) : [];
  const ready = result && !result.committed && result.errors === 0;

  return (
    <div className="page-enter flex flex-col gap-6">
      <div>
        <Link href="/employees" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Employees
        </Link>
        <div className="mt-3">
          <PageHeader
            title="Import staff"
            description="Add or update many people at once from a spreadsheet. Existing Staff IDs are updated, new ones are added. Nothing is saved until every row checks out."
            actions={
              <Button variant="outline" className="h-10 rounded-[10px]" onClick={template}>
                <Download className="size-4" />
                Template
              </Button>
            }
          />
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) void load(f);
        }}
        className={cn("surface flex flex-col items-center gap-3 border-2 border-dashed px-6 py-10 text-center transition-colors", drag ? "border-primary bg-primary-soft" : "border-border")}
      >
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
          {busy === "read" ? <Loader2 className="size-5 animate-spin" /> : <FileSpreadsheet className="size-5" />}
        </span>
        <div>
          <p className="font-medium">{parsed ? parsed.file : "Drop an Excel or CSV file here"}</p>
          <p className="text-sm text-muted-foreground">
            {parsed ? `${parsed.rows.length} ${parsed.rows.length === 1 ? "person" : "people"} found, ${parsed.keys.length} columns recognised.` : "Headings like the template's. Company by code (FGT), line manager by Staff ID."}
          </p>
        </div>
        <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
        <Button variant="outline" onClick={() => input.current?.click()} disabled={Boolean(busy)}>
          <Upload className="size-4" />
          {parsed ? "Choose another file" : "Choose file"}
        </Button>
        {parsed?.ignored.length ? <p className="text-xs text-muted-foreground">Ignored columns: {parsed.ignored.join(", ")}</p> : null}
      </div>

      {parsed ? (
        <div className="surface overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              {!result ? (
                <p className="text-sm text-muted-foreground">Check the file first. It shows any problems without saving anything.</p>
              ) : result.committed ? (
                <p className="flex items-center gap-2 text-sm font-medium text-success">
                  <CheckCircle2 className="size-4" />
                  Done. {result.created} added, {result.updated} updated
                  {result.new_departments.length ? `, new departments: ${result.new_departments.join(", ")}` : ""}.
                </p>
              ) : result.errors ? (
                <p className="flex items-center gap-2 text-sm font-medium text-danger">
                  <AlertTriangle className="size-4" />
                  {result.errors} {result.errors === 1 ? "row needs" : "rows need"} fixing. Correct the file and choose it again.
                </p>
              ) : (
                <p className="flex items-center gap-2 text-sm font-medium text-success">
                  <CheckCircle2 className="size-4" />
                  All good: {result.created} new, {result.updated} updates
                  {result.new_departments.length ? `, ${result.new_departments.length} new departments (${result.new_departments.join(", ")})` : ""}.
                </p>
              )}
            </div>
            <div className="flex gap-2">
              {!result?.committed ? (
                <Button variant={ready ? "outline" : "default"} className={cn("h-10 rounded-[10px]", !ready && "btn-primary")} onClick={() => send(false)} disabled={Boolean(busy)}>
                  {busy === "check" ? <Loader2 className="size-4 animate-spin" /> : null}
                  Check file
                </Button>
              ) : null}
              {ready ? (
                <Button className="btn-primary h-10 rounded-[10px]" onClick={() => send(true)} disabled={Boolean(busy)}>
                  {busy === "import" ? <Loader2 className="size-4 animate-spin" /> : null}
                  Import {parsed.rows.length} {parsed.rows.length === 1 ? "person" : "people"}
                </Button>
              ) : null}
              {result?.committed ? (
                <Button asChild className="btn-primary h-10 rounded-[10px]">
                  <Link href="/employees">See employees</Link>
                </Button>
              ) : null}
            </div>
          </div>
          <div className="max-h-[560px] overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 pl-4">Row</TableHead>
                  {previewKeys.map((k) => (
                    <TableHead key={k}>{titleFor(k)}</TableHead>
                  ))}
                  <TableHead className="pr-4">{result ? "Result" : ""}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parsed.rows.map((row, i) => {
                  const r = byRow.get(i + 1);
                  return (
                    <TableRow key={i} className={r?.error ? "bg-danger-soft/40" : undefined}>
                      <TableCell className="tabular pl-4 text-muted-foreground">{i + 1}</TableCell>
                      {previewKeys.map((k) => (
                        <TableCell key={k} className={cn("max-w-[200px] truncate", r?.field === k || (r?.field === "phone_e164" && k === "mobile") ? "font-medium text-danger" : undefined)}>
                          {row[k] ?? <span className="text-muted-foreground/50">–</span>}
                        </TableCell>
                      ))}
                      <TableCell className="pr-4">
                        {r?.error ? (
                          <span className="text-sm text-danger">
                            {r.field && !r.error.startsWith("unknown_") && r.error !== "duplicate_in_file" ? `${titleFor(r.field === "phone_e164" ? "mobile" : r.field)}: ` : ""}
                            {messageFor(r.error)}
                          </span>
                        ) : r?.action ? (
                          <Pill tone={r.action === "create" ? "success" : "info"}>{r.action === "create" ? "New" : "Update"}</Pill>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : (
        <div className="surface p-5">
          <h2 className="text-base font-semibold">How it works</h2>
          <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm text-muted-foreground">
            <li>Download the template, or export from FinchTrack or SeamlessHR and match the headings.</li>
            <li>One row per person. Only Staff ID, first name, last name and company are required.</li>
            <li>Choose the file and press Check file. Fix anything flagged and choose it again.</li>
            <li>When every row is good, press Import. New departments are created for you.</li>
            <li>Mobile numbers are how staff sign in, so add them if you have them.</li>
          </ol>
        </div>
      )}
    </div>
  );
}
