"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CalendarRange, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, UserCheck, UserX, Users } from "lucide-react";
import Link from "next/link";
import Papa from "papaparse";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, PageHeader, StatCard } from "@/components/app/bits";
import { ATTENDANCE_COLUMNS, attendanceKeyForHeader, attendanceProblem, cleanAttendanceCell } from "@/components/importer/attendanceColumns";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type AttendanceImportProblem } from "@/lib/api";
import { downloadCsv } from "@/lib/format";
import { messageFor } from "@/lib/messages";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth";

// The database takes up to 5,000 rows a call; smaller chunks keep each request light.
const CHUNK = 2000;

type Parsed = { file: string; ignored: string[]; rows: Record<string, string>[] };
type Check = { ready: number; skipped: number; errors: number; problems: AttendanceImportProblem[] };

async function readFile(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
    const text = await file.text();
    return Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data;
  }
  const { readSheet } = await import("read-excel-file/browser");
  return (await readSheet(file)) as unknown[][];
}

const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
const n = (v: number) => v.toLocaleString("en-GB");
const niceDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function AttendanceImportPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [added, setAdded] = useState<number | null>(null);
  const [busy, setBusy] = useState<"read" | "check" | "import" | null>(null);
  const [progress, setProgress] = useState(0);
  const [drag, setDrag] = useState(false);

  async function load(file: File) {
    setBusy("read");
    setCheck(null);
    setAdded(null);
    try {
      const sheet = await readFile(file);
      const headerIndex = sheet.findIndex((r) => r.some((c) => c !== null && String(c).trim() !== ""));
      if (headerIndex < 0) throw new Error("empty");
      const headers = sheet[headerIndex].map((h) => String(h ?? "").trim());
      const map = headers.map((h) => attendanceKeyForHeader(h));
      if (!map.includes("staff_id") || !map.includes("date")) {
        toast.error("No Staff ID or Date column found. Use the template headings.");
        setParsed(null);
        return;
      }
      const rows = sheet
        .slice(headerIndex + 1)
        .map((r) => {
          const o: Record<string, string> = {};
          map.forEach((k, i) => {
            if (!k) return;
            const v = cleanAttendanceCell(k, r[i]);
            if (v !== "") o[k] = v;
          });
          return o;
        })
        .filter((o) => Object.keys(o).length > 0);
      setParsed({ file: file.name, ignored: headers.filter((h, i) => h && !map[i]), rows });
    } catch {
      toast.error("Couldn't read that file. Use .xlsx or .csv.");
    } finally {
      setBusy(null);
    }
  }

  async function runCheck() {
    if (!parsed) return;
    setBusy("check");
    setProgress(0);
    try {
      const total: Check = { ready: 0, skipped: 0, errors: 0, problems: [] };
      let offset = 0;
      for (const part of chunks(parsed.rows)) {
        const res = await api.importAttendance(part, false);
        if (!res.ok) {
          toast.error(messageFor(res.error));
          return;
        }
        total.ready += res.ready;
        total.skipped += res.skipped;
        total.errors += res.errors;
        total.problems.push(...res.problems.map((p) => ({ ...p, row: p.row + offset })));
        offset += part.length;
        setProgress(offset);
      }
      setCheck(total);
      if (total.errors) toast.error(`${n(total.errors)} ${total.errors === 1 ? "row needs" : "rows need"} fixing. Nothing was saved.`);
    } catch {
      toast.error(messageFor("server_error"));
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    if (!parsed || !check || check.errors) return;
    setBusy("import");
    setProgress(0);
    let count = 0;
    let done = 0;
    try {
      for (const part of chunks(parsed.rows)) {
        const res = await api.importAttendance(part, true);
        if (!res.ok || !res.committed) {
          toast.error(res.ok ? `Stopped at row ${n(done + 1)}. Check the file again.` : messageFor(res.error));
          break;
        }
        count += res.added;
        done += part.length;
        setProgress(done);
      }
      setAdded(count);
      await Promise.all([qc.invalidateQueries({ queryKey: ["attendance"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
      if (done === parsed.rows.length) toast.success(`Imported ${n(count)} days.`);
    } catch {
      toast.error(`${messageFor("server_error")} ${n(count)} days were saved. Run the same file again to finish; saved days are skipped.`);
      setAdded(count);
    } finally {
      setBusy(null);
    }
  }

  if (!can("super_admin", "hr_admin")) {
    return (
      <div className="surface">
        <EmptyState title="HR only" body="Only HR admins can import attendance." />
      </div>
    );
  }

  const rows = parsed?.rows ?? [];
  const people = new Set(rows.map((r) => r.staff_id).filter(Boolean)).size;
  const dates = rows.map((r) => r.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? "")).sort();
  const absences = rows.filter((r) => !r.check_in).length;
  const ready = check && !check.errors && added === null;
  const preview = check?.problems.length ? null : rows.slice(0, 25);

  return (
    <div className="page-enter flex flex-col gap-6">
      <div>
        <Link href="/attendance" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Attendance
        </Link>
        <div className="mt-3">
          <PageHeader
            title="Import attendance history"
            description="Bring past clock-ins and absences over from FinchTrack or a spreadsheet, so each person's record carries on. Days that already have a record here are skipped, never overwritten."
            actions={
              <Button variant="outline" className="h-10 rounded-[10px]" onClick={() => downloadCsv("finchhr-attendance-import-template.csv", [ATTENDANCE_COLUMNS.map((c) => c.title), ATTENDANCE_COLUMNS.map((c) => c.example)])}>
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
            {parsed ? `${n(rows.length)} ${rows.length === 1 ? "day" : "days"} found.` : "One row per person per day. The FinchTrack export already uses these headings."}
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
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="People" value={n(people)} icon={Users} tone="info" />
            <StatCard label="Clock-ins" value={n(rows.length - absences)} icon={UserCheck} tone="success" />
            <StatCard label="Absences" value={n(absences)} icon={UserX} tone="danger" />
            <StatCard
              label="Dates"
              value={dates.length ? niceDate(dates[0]).replace(/ \d{4}$/, "") : "–"}
              sub={dates.length ? `to ${niceDate(dates[dates.length - 1])}` : undefined}
              icon={CalendarRange}
              tone="violet"
            />
          </div>

          <div className="surface overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                {busy === "check" || busy === "import" ? (
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    {busy === "check" ? "Checking" : "Importing"} {n(progress)} of {n(rows.length)} rows…
                  </p>
                ) : added !== null ? (
                  <p className="flex items-center gap-2 font-medium text-success">
                    <CheckCircle2 className="size-4" />
                    Done. {n(added)} {added === 1 ? "day" : "days"} added
                    {check?.skipped ? `, ${n(check.skipped)} already in FinchHR skipped` : ""}.
                  </p>
                ) : !check ? (
                  <p className="text-muted-foreground">Check the file first. It shows any problems without saving anything.</p>
                ) : check.errors ? (
                  <p className="flex items-center gap-2 font-medium text-danger">
                    <AlertTriangle className="size-4" />
                    {n(check.errors)} {check.errors === 1 ? "row needs" : "rows need"} fixing. Correct the file and choose it again.
                  </p>
                ) : (
                  <p className="flex items-center gap-2 font-medium text-success">
                    <CheckCircle2 className="size-4" />
                    All good: {n(check.ready)} {check.ready === 1 ? "day" : "days"} to add
                    {check.skipped ? `, ${n(check.skipped)} already in FinchHR (skipped)` : ""}.
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                {added === null ? (
                  <Button variant={ready ? "outline" : "default"} className={cn("h-10 rounded-[10px]", !ready && "btn-primary")} onClick={runCheck} disabled={Boolean(busy)}>
                    {busy === "check" ? <Loader2 className="size-4 animate-spin" /> : null}
                    Check file
                  </Button>
                ) : null}
                {ready && check.ready > 0 ? (
                  <Button className="btn-primary h-10 rounded-[10px]" onClick={runImport} disabled={Boolean(busy)}>
                    {busy === "import" ? <Loader2 className="size-4 animate-spin" /> : null}
                    Import {n(check.ready)} {check.ready === 1 ? "day" : "days"}
                  </Button>
                ) : null}
                {added !== null ? (
                  <Button asChild className="btn-primary h-10 rounded-[10px]">
                    <Link href="/attendance">See attendance</Link>
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="max-h-[560px] overflow-auto">
              {check?.problems.length ? (
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-card">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-16 pl-4">Row</TableHead>
                      <TableHead>Staff ID</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="pr-4">Problem</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {check.problems.map((p) => (
                      <TableRow key={p.row} className="bg-danger-soft/40">
                        <TableCell className="tabular pl-4 text-muted-foreground">{p.row}</TableCell>
                        <TableCell className={cn("font-medium", p.field === "staff_id" && "text-danger")}>{p.staff_id || "–"}</TableCell>
                        <TableCell className={cn("tabular", p.field === "date" && "text-danger")}>{p.date || "–"}</TableCell>
                        <TableCell className="pr-4 text-sm text-danger">{attendanceProblem(p.error, p.field)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : preview ? (
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-card">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-16 pl-4">Row</TableHead>
                      <TableHead>Staff ID</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Clock in</TableHead>
                      <TableHead>Clock out</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-4">Building</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.map((r, i) => (
                      <TableRow key={i}>
                        <TableCell className="tabular pl-4 text-muted-foreground">{i + 1}</TableCell>
                        <TableCell className="font-medium">{r.staff_id ?? "–"}</TableCell>
                        <TableCell className="tabular">{r.date ?? "–"}</TableCell>
                        <TableCell className="tabular">{r.check_in ?? "–"}</TableCell>
                        <TableCell className="tabular">{r.check_out ?? "–"}</TableCell>
                        <TableCell>{r.status ? r.status.replace(/_/g, " ") : r.check_in ? "worked out" : "absent"}</TableCell>
                        <TableCell className="pr-4">{r.building ?? (r.mode?.toLowerCase() === "remote" ? "Remote" : "–")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : null}
              {preview && rows.length > preview.length ? <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Showing the first {preview.length} of {n(rows.length)} rows.</p> : null}
            </div>
          </div>
        </>
      ) : (
        <div className="surface p-5">
          <h2 className="text-base font-semibold">How it works</h2>
          <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm text-muted-foreground">
            <li>Import staff first. Attendance is matched to people by Staff ID.</li>
            <li>Run the FinchTrack attendance export, or fill in the template. One row per person per day.</li>
            <li>Clock in and out are times on that date, like 08:05. Leave clock in blank and set status to absent for absent days.</li>
            <li>Leave status blank and it&apos;s worked out from the clock-in time and the building&apos;s shift.</li>
            <li>Press Check file, fix anything flagged, then Import. Running the same file again adds nothing new.</li>
          </ol>
        </div>
      )}
    </div>
  );
}
