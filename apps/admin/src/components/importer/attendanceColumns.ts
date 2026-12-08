/** Attendance history template columns, in order. key = what hr_import_attendance expects. */
export const ATTENDANCE_COLUMNS: { key: string; title: string; example: string; aliases?: string[] }[] = [
  { key: "staff_id", title: "Staff ID", example: "FGL0123", aliases: ["staffid", "employee id", "employee code", "id"] },
  { key: "date", title: "Date", example: "2026-11-03", aliases: ["work date", "day", "work_date"] },
  { key: "check_in", title: "Clock in", example: "08:05", aliases: ["check in", "clock in time", "time in", "in"] },
  { key: "check_out", title: "Clock out", example: "17:10", aliases: ["check out", "clock out time", "time out", "out"] },
  { key: "mode", title: "Mode", example: "Office", aliases: ["work mode", "type", "checkin type"] },
  { key: "status", title: "Status", example: "on_time", aliases: ["attendance status"] },
  { key: "building", title: "Building", example: "AVH", aliases: ["building code", "clock in building", "location"] },
  { key: "check_out_building", title: "Clock-out building", example: "AVH", aliases: ["clock out building", "check out building"] },
  { key: "usual_building", title: "Usual building", example: "AVH", aliases: ["home building", "assigned building"] },
  { key: "reason", title: "Reason", example: "", aliases: ["clock in reason", "check in reason", "different building reason"] },
  { key: "early_reason", title: "Early clock-out reason", example: "", aliases: ["early reason", "early checkout reason", "early check out reason"] },
  { key: "note", title: "Note", example: "", aliases: ["notes", "comment"] },
  { key: "auto_check_out", title: "Auto clock-out", example: "", aliases: ["auto checkout", "auto check out", "auto clock out"] },
  { key: "source", title: "Source", example: "import", aliases: [] },
  { key: "in_lat", title: "In latitude", example: "", aliases: ["check in lat", "checkin lat"] },
  { key: "in_lng", title: "In longitude", example: "", aliases: ["check in lng", "checkin lng"] },
  { key: "in_accuracy", title: "In accuracy (m)", example: "", aliases: ["accuracy"] },
  { key: "in_distance", title: "In distance (m)", example: "", aliases: ["distance"] },
  { key: "out_lat", title: "Out latitude", example: "", aliases: ["check out lat", "checkout lat"] },
  { key: "out_lng", title: "Out longitude", example: "", aliases: ["check out lng", "checkout lng"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[_\-.()]/g, " ").replace(/\s+/g, " ").trim();

const LOOKUP = new Map<string, string>();
for (const c of ATTENDANCE_COLUMNS) {
  LOOKUP.set(norm(c.key), c.key);
  LOOKUP.set(norm(c.title), c.key);
  for (const a of c.aliases ?? []) LOOKUP.set(norm(a), c.key);
}

export const attendanceKeyForHeader = (h: string) => LOOKUP.get(norm(h)) ?? null;
export const attendanceTitleFor = (key: string) => ATTENDANCE_COLUMNS.find((c) => c.key === key)?.title ?? key;

const pad = (n: number) => String(n).padStart(2, "0");
const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const hhmm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
// Excel stores days since 30 Dec 1899; times are the fraction of a day.
const fromSerial = (n: number) => new Date(Math.round((n - 25569) * 86400000));

/** Turns a spreadsheet cell into the text FinchHR expects. Fixes what Excel does to dates and times. */
export function cleanAttendanceCell(key: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  const isTime = key === "check_in" || key === "check_out";
  if (v instanceof Date) {
    if (key === "date") return isoDate(v);
    if (isTime) return v.getUTCFullYear() < 1901 ? hhmm(v) : `${isoDate(v)} ${hhmm(v)}`;
    return isoDate(v);
  }
  if (typeof v === "number") {
    if (key === "date" && v > 20000 && v < 80000) return isoDate(fromSerial(v));
    if (isTime && v >= 0 && v < 1) return hhmm(fromSerial(25569 + v));
    if (isTime && v > 20000 && v < 80000) {
      const d = fromSerial(v);
      return `${isoDate(d)} ${hhmm(d)}`;
    }
  }
  let s = String(v).trim();
  if (key === "date") {
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // 03/11/2026 (day first, as in Nigeria)
    if (m) s = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  }
  if (key === "staff_id") s = s.replace(/\s/g, "").toUpperCase();
  return s;
}

/** What to tell HR about a row the import can't take. */
export function attendanceProblem(error: string, field?: string | null): string {
  switch (error) {
    case "unknown_staff":
      return "No one in FinchHR has this Staff ID. Import staff first.";
    case "not_allowed":
      return "You can't manage this person's attendance.";
    case "invalid_date":
      return "Use a real date that isn't in the future, like 2026-11-03.";
    case "duplicate_in_file":
      return "This person and date appear twice in the file.";
    case "unknown_building":
      return `${field === "check_out_building" ? "Clock-out building" : field === "usual_building" ? "Usual building" : "Building"} not found. Use its code, like AVH.`;
    case "missing_fields":
      if (field === "staff_id") return "Staff ID is missing.";
      if (field === "date") return "Date is missing.";
      return "Clock in is missing. Leave it blank only on absent days.";
    case "invalid_value":
      if (field === "mode") return "Mode should be Office or Remote.";
      if (field === "status") return "Status should be on time, grace, late, remote or absent. Absent days have no clock in.";
      if (field === "check_in") return "Clock in should be a time, like 08:05.";
      if (field === "check_out") return "Clock out should be a time after the clock in.";
      return "Check this row.";
    default:
      return "Check this row.";
  }
}
