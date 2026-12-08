import { supabase } from "./supabase";

export type Role =
  | "super_admin"
  | "hr_admin"
  | "gmd"
  | "subsidiary_head"
  | "department_head"
  | "branch_manager"
  | "operations_admin"
  | "internal_audit";

export const CONSOLE_ROLES: Role[] = ["super_admin", "hr_admin", "gmd", "internal_audit", "operations_admin", "subsidiary_head", "department_head", "branch_manager"];
export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super admin",
  hr_admin: "HR admin",
  gmd: "GMD",
  subsidiary_head: "Subsidiary head",
  department_head: "Department head",
  branch_manager: "Branch manager",
  operations_admin: "Operations admin",
  internal_audit: "Internal audit",
};

export type Me = {
  id: string;
  staff_id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  job_title: string | null;
  company: { id: string; code: string; name: string; color: string | null };
  roles: Role[];
};

export type Dashboard = {
  date: string;
  working_day: boolean;
  headcount: number;
  signed_up: number;
  clocked_in: number;
  on_time: number;
  late: number;
  remote: number;
  on_leave: number;
  not_in: number;
  new_joiners: number;
  pending_leave_hr: number;
  pending_leave_manager: number;
  pending_profile_changes: number;
  failed_attempts: number;
  companies: { id: string; code: string; name: string; color: string | null; headcount: number; in: number; late: number }[];
  trend: { date: string; present: number; late: number }[];
};

export type Company = { id: string; code: string; name: string; kind: string; brand_color: string | null; working_days: number[] };
export type Department = { id: string; name: string; company_id: string };
export type Building = { id: string; name: string; code: string | null; latitude: number | null; longitude: number | null };
export type Grade = { id: string; code: string; name: string; level: number };

export type EmploymentStatus = "active" | "probation" | "on_leave" | "notice" | "exited";
export type WorkMode = "onsite" | "hybrid" | "remote";
export type EmploymentType = "full_time" | "contract" | "intern" | "nysc";

export type EmployeeRow = {
  id: string;
  staff_id: string;
  first_name: string;
  last_name: string;
  other_names: string | null;
  preferred_name: string | null;
  job_title: string | null;
  work_email: string | null;
  work_phone: string | null;
  status: EmploymentStatus;
  work_mode: WorkMode;
  employment_type: EmploymentType;
  roving: boolean;
  gender: "female" | "male" | null;
  date_joined: string | null;
  exit_date: string | null;
  exit_reason: string | null;
  birthday_month: number | null;
  birthday_day: number | null;
  auth_user_id: string | null;
  company_id: string;
  department_id: string | null;
  building_id: string | null;
  grade_id: string | null;
  line_manager_id: string | null;
  company: { code: string; name: string; brand_color: string | null } | null;
  department: { name: string } | null;
  building: { name: string } | null;
  grade: { name: string } | null;
  manager: { id: string; first_name: string; last_name: string } | null;
};

export type PrivateDetails = Record<
  | "phone_e164" | "personal_email" | "date_of_birth" | "marital_status" | "home_address" | "state_of_origin"
  | "next_of_kin_name" | "next_of_kin_phone" | "next_of_kin_relationship" | "emergency_contact_name" | "emergency_contact_phone"
  | "bank_name" | "bank_account_name" | "bank_account_number" | "pension_pfa" | "pension_rsa_pin" | "tax_id" | "nhf_number",
  string | null
>;

export type AttendanceRow = {
  id: string;
  work_date: string;
  status: string;
  mode: string;
  check_in_at: string | null;
  check_out_at: string | null;
  checkin_reason: string | null;
  early_checkout_reason: string | null;
  flags: string[];
  building: { name: string } | null;
};

export type LeaveRow = {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  working_days: number;
  status: string;
  reason: string;
  created_at: string;
  type: { name: string } | null;
};

export type LeaveBalance = { leave_type: string; name: string; entitled: number; taken: number; pending: number; remaining: number; counts_balance: boolean };
export type DeviceRow = { id: string; platform: string; model: string | null; app_version: string | null; bound_at: string; last_seen_at: string; revoked_at: string | null; revoke_reason: string | null };
export type RoleRow = { id: string; role: Role; company: { code: string } | null; department: { name: string } | null; building: { name: string } | null };
export type LeaveType = {
  code: string;
  name: string;
  default_days: number;
  paid: boolean;
  counts_balance: boolean;
  requires_attachment: boolean;
  gender: "female" | "male" | null;
  sort: number;
};

export type LeaveStatus = "pending" | "manager_approved" | "approved" | "declined" | "cancelled";

type Person = { first_name: string; last_name: string; preferred_name?: string | null };

export type LeaveRequest = {
  id: string;
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  working_days: number;
  reason: string;
  status: LeaveStatus;
  attachment_path: string | null;
  manager_id: string | null;
  manager_decided_at: string | null;
  manager_note: string | null;
  hr_decided_at: string | null;
  hr_note: string | null;
  cancelled_at: string | null;
  created_at: string;
  created_by: string | null;
  employee: (Person & {
    id: string;
    staff_id: string;
    company_id: string;
    department_id: string | null;
    company: { code: string; name: string; brand_color: string | null } | null;
    department: { name: string } | null;
  }) | null;
  type: { name: string; paid: boolean; counts_balance: boolean } | null;
  manager: Person | null;
  hr: Person | null;
  relief: Person | null;
};

export type BalanceRow = { employee_id: string; leave_type: string; entitled: number; overridden: boolean; taken: number; pending: number; remaining: number };
export type Entitlement = { id: string; leave_type: string; year: number; days: number; company_id: string | null; employee_id: string | null };
export type Holiday = { holiday_date: string; name: string; company_id: string | null };

export type ProfileChange = {
  id: string;
  employee_id: string;
  changes: Record<string, string | null>;
  note: string | null;
  status: "pending" | "approved" | "declined" | "cancelled";
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  employee: (Person & {
    id: string;
    staff_id: string;
    company_id: string;
    job_title: string | null;
    company: { code: string; name: string; brand_color: string | null } | null;
    department: { name: string } | null;
  }) | null;
  reviewer: Person | null;
};

export type DayRow = {
  employee_id: string;
  status: string;
  attendance_id: string | null;
  check_in_at: string | null;
  check_out_at: string | null;
  building: string | null;
  mode: string | null;
  checkin_reason: string | null;
  early_checkout_reason: string | null;
  flags: string[];
  source: string | null;
  note: string | null;
  minutes_late: number | null;
  failed_attempts: number;
  last_failure: string | null;
};

export type SummaryRow = {
  employee_id: string;
  expected: number;
  present: number;
  on_time: number;
  late: number;
  remote: number;
  on_leave: number;
  absent: number;
  minutes_late: number;
  avg_check_in: string | null;
};

export type ClockAttempt = {
  id: string;
  employee_id: string;
  attempted_at: string;
  kind: "in" | "out";
  error: string;
  accuracy_m: number | null;
  nearest_distance_m: number | null;
  latitude: number | null;
  longitude: number | null;
  nearest: { name: string } | null;
};

export type CompanyFull = Company & {
  timezone: string;
  shift_start: string;
  shift_end: string;
  grace_minutes: number;
  check_in_from: string;
  check_in_until: string;
  hybrid_remote_days: number[];
  active: boolean;
};

export type BuildingFull = Building & {
  address: string | null;
  geofence_radius_m: number;
  shift_start: string | null;
  grace_minutes: number | null;
  active: boolean;
};

export type DepartmentFull = Department & { head_employee_id: string | null };
export type HolidayRow = Holiday & { id: string };

export type RoleAssignment = {
  id: string;
  employee_id: string;
  role: Role;
  company_id: string | null;
  department_id: string | null;
  building_id: string | null;
  created_at: string;
  employee: { id: string; staff_id: string; first_name: string; last_name: string; preferred_name: string | null; status: string; job_title: string | null } | null;
  company: { code: string; name: string } | null;
  department: { name: string } | null;
  building: { name: string } | null;
};

export type Announcement = {
  id: string;
  title: string;
  body: string;
  company_id: string | null;
  pinned: boolean;
  published_at: string;
  expires_at: string | null;
  created_by: string | null;
  company: { code: string; name: string } | null;
  author: { first_name: string; last_name: string } | null;
};
export type AnnouncementStat = { announcement_id: string; audience: number; reads: number };

export type AuditRow = {
  id: number;
  actor_employee_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
};

export type ImportRowResult = { row: number; staff_id: string; action?: "create" | "update"; error?: string; field?: string | null };
export type ImportResult = {
  ok: boolean;
  error?: string;
  committed: boolean;
  created: number;
  updated: number;
  errors: number;
  new_departments: string[];
  rows: ImportRowResult[];
};

export type AttendanceImportProblem = { row: number; staff_id: string; date: string; error: string; field: string | null };
export type AttendanceImportResult = {
  ok: boolean;
  error?: string;
  committed: boolean;
  rows: number;
  ready: number;
  skipped: number;
  added: number;
  errors: number;
  people: number;
  from: string | null;
  to: string | null;
  problems: AttendanceImportProblem[];
};

export type RpcResult = { ok: boolean; error?: string; field?: string; [k: string]: unknown };

function unwrap<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

const EMPLOYEE_SELECT =
  "id, staff_id, first_name, last_name, other_names, preferred_name, job_title, work_email, work_phone, status, work_mode, employment_type, roving, gender, date_joined, exit_date, exit_reason, birthday_month, birthday_day, auth_user_id, company_id, department_id, building_id, grade_id, line_manager_id, " +
  "company:companies(code, name, brand_color), department:departments!employees_department_id_fkey(name), building:buildings(name), grade:grades(name), manager:employees!employees_line_manager_id_fkey(id, first_name, last_name)";

/** Reads every row, 1,000 at a time (Supabase caps a single response). */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = unwrap<T[]>(await page(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const LEAVE_SELECT =
  "id, employee_id, leave_type, start_date, end_date, working_days, reason, status, attachment_path, manager_id, manager_decided_at, manager_note, hr_decided_at, hr_note, cancelled_at, created_at, created_by, " +
  "employee:employees!leave_requests_employee_id_fkey(id, staff_id, first_name, last_name, preferred_name, company_id, department_id, company:companies(code, name, brand_color), department:departments!employees_department_id_fkey(name)), " +
  "type:leave_types(name, paid, counts_balance), manager:employees!leave_requests_manager_id_fkey(first_name, last_name), " +
  "hr:employees!leave_requests_hr_decided_by_fkey(first_name, last_name), relief:employees!leave_requests_relief_employee_id_fkey(first_name, last_name)";

const CHANGE_SELECT =
  "id, employee_id, changes, note, status, reviewed_at, review_note, created_at, " +
  "employee:employees!profile_change_requests_employee_id_fkey(id, staff_id, first_name, last_name, preferred_name, company_id, job_title, company:companies(code, name, brand_color), department:departments!employees_department_id_fkey(name)), " +
  "reviewer:employees!profile_change_requests_reviewed_by_fkey(first_name, last_name)";

export const api = {
  me: async () => unwrap<Me>(await supabase.rpc("my_profile")),
  dashboard: async () => unwrap<Dashboard>(await supabase.rpc("dashboard_today")),

  companies: async () => unwrap<Company[]>(await supabase.from("companies").select("id, code, name, kind, brand_color, working_days").eq("active", true).order("name")),
  departments: async () => unwrap<Department[]>(await supabase.from("departments").select("id, name, company_id").order("name")),
  buildings: async () => unwrap<Building[]>(await supabase.from("buildings").select("id, name, code, latitude, longitude").eq("active", true).order("name")),
  grades: async () => unwrap<Grade[]>(await supabase.from("grades").select("id, code, name, level").order("level")),

  employees: () =>
    readAll<EmployeeRow>((from, to) => supabase.from("employees").select(EMPLOYEE_SELECT).order("first_name").order("last_name").range(from, to)),

  employee: async (id: string) => unwrap<EmployeeRow | null>(await supabase.from("employees").select(EMPLOYEE_SELECT).eq("id", id).maybeSingle()),

  privateDetails: async (id: string) =>
    unwrap<PrivateDetails | null>(
      await supabase
        .from("employee_private")
        .select(
          "phone_e164, personal_email, date_of_birth, marital_status, home_address, state_of_origin, next_of_kin_name, next_of_kin_phone, next_of_kin_relationship, emergency_contact_name, emergency_contact_phone, bank_name, bank_account_name, bank_account_number, pension_pfa, pension_rsa_pin, tax_id, nhf_number",
        )
        .eq("employee_id", id)
        .maybeSingle(),
    ),

  attendance: async (id: string, from: string) =>
    unwrap<AttendanceRow[]>(
      await supabase
        .from("attendance")
        .select("id, work_date, status, mode, check_in_at, check_out_at, checkin_reason, early_checkout_reason, flags, building:buildings!attendance_building_id_fkey(name)")
        .eq("employee_id", id)
        .gte("work_date", from)
        .order("work_date", { ascending: false }),
    ),

  leave: async (id: string) =>
    unwrap<LeaveRow[]>(
      await supabase
        .from("leave_requests")
        .select("id, leave_type, start_date, end_date, working_days, status, reason, created_at, type:leave_types(name)")
        .eq("employee_id", id)
        .order("start_date", { ascending: false })
        .limit(100),
    ),

  balances: async (id: string, year?: number) => unwrap<LeaveBalance[]>(await supabase.rpc("leave_balances", { _emp: id, _year: year ?? null })),
  devices: async (id: string) =>
    unwrap<DeviceRow[]>(
      await supabase
        .from("devices")
        .select("id, platform, model, app_version, bound_at, last_seen_at, revoked_at, revoke_reason")
        .eq("employee_id", id)
        .order("bound_at", { ascending: false }),
    ),
  roles: async (id: string) =>
    unwrap<RoleRow[]>(
      await supabase
        .from("role_assignments")
        .select("id, role, company:companies(code), department:departments(name), building:buildings(name)")
        .eq("employee_id", id),
    ),

  saveEmployee: async (id: string | null, work: Record<string, unknown>, priv: Record<string, string>) =>
    unwrap<RpcResult>(await supabase.rpc("hr_save_employee", { _id: id, _work: work, _private: priv })),
  setStatus: async (id: string, status: EmploymentStatus, reason?: string, date?: string) =>
    unwrap<RpcResult>(await supabase.rpc("hr_set_employment_status", { _id: id, _status: status, _reason: reason ?? null, _date: date ?? null })),
  leaveTypes: async () =>
    unwrap<LeaveType[]>(
      await supabase.from("leave_types").select("code, name, default_days, paid, counts_balance, requires_attachment, gender, sort").eq("active", true).order("sort").order("name"),
    ),
  /** Every request still waiting on someone, from any year. */
  openLeave: () =>
    readAll<LeaveRequest>((from, to) =>
      supabase.from("leave_requests").select(LEAVE_SELECT).in("status", ["pending", "manager_approved"]).order("created_at").range(from, to),
    ),
  /** Requests that touch a date range (any status). */
  leaveBetween: (start: string, end: string) =>
    readAll<LeaveRequest>((from, to) =>
      supabase.from("leave_requests").select(LEAVE_SELECT).lte("start_date", end).gte("end_date", start).order("start_date").range(from, to),
    ),
  hrBalances: (year: number) =>
    readAll<BalanceRow>((from, to) => supabase.rpc("hr_leave_balances", { _year: year }).range(from, to)),
  companyEntitlements: async (year: number) =>
    unwrap<Entitlement[]>(await supabase.from("leave_entitlements").select("id, leave_type, year, days, company_id, employee_id").eq("year", year).is("employee_id", null)),
  holidays: async (start: string, end: string) =>
    unwrap<Holiday[]>(await supabase.from("public_holidays").select("holiday_date, name, company_id").gte("holiday_date", start).lte("holiday_date", end).order("holiday_date")),
  attachmentUrl: async (path: string) => {
    const { data, error } = await supabase.storage.from("leave-attachments").createSignedUrl(path, 300);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  },
  decideLeave: async (id: string, approve: boolean, note?: string) =>
    unwrap<RpcResult>(await supabase.rpc("hr_decide_leave", { _id: id, _approve: approve, _note: note ?? null })),
  cancelLeave: async (id: string, note: string) => unwrap<RpcResult>(await supabase.rpc("cancel_leave", { _id: id, _note: note })),
  recordLeave: async (employee: string, type: string, start: string, end: string, reason: string) =>
    unwrap<RpcResult>(await supabase.rpc("hr_record_leave", { _employee: employee, _leave_type: type, _start: start, _end: end, _reason: reason })),
  setEntitlement: async (type: string, year: number, days: number | null, scope: { company?: string; employee?: string }) =>
    unwrap<RpcResult>(
      await supabase.rpc("hr_set_entitlement", { _leave_type: type, _year: year, _days: days, _company: scope.company ?? null, _employee: scope.employee ?? null }),
    ),
  setLeaveDefault: async (type: string, days: number) => unwrap<RpcResult>(await supabase.rpc("hr_set_leave_default", { _leave_type: type, _days: days })),

  pendingChanges: () =>
    readAll<ProfileChange>((from, to) => supabase.from("profile_change_requests").select(CHANGE_SELECT).eq("status", "pending").order("created_at").range(from, to)),
  decidedChanges: async () =>
    unwrap<ProfileChange[]>(
      await supabase.from("profile_change_requests").select(CHANGE_SELECT).neq("status", "pending").order("created_at", { ascending: false }).limit(300),
    ),
  reviewChange: async (id: string, approve: boolean, note?: string) =>
    unwrap<RpcResult>(await supabase.rpc("review_profile_change", { _id: id, _approve: approve, _note: note ?? null })),

  // Attendance
  attendanceDay: async (date: string) => unwrap<DayRow[]>(await supabase.rpc("attendance_day", { _date: date })),
  attendanceSummary: async (from: string, to: string) => unwrap<SummaryRow[]>(await supabase.rpc("attendance_summary", { _from: from, _to: to })),
  clockAttempts: async (from: string) =>
    unwrap<ClockAttempt[]>(
      await supabase
        .from("clock_attempts")
        .select("id, employee_id, attempted_at, kind, error, accuracy_m, nearest_distance_m, latitude, longitude, nearest:buildings(name)")
        .gte("attempted_at", from)
        .order("attempted_at", { ascending: false })
        .limit(500),
    ),
  correctAttendance: async (p: { employee: string; date: string; kind: string; checkIn?: string; checkOut?: string; building?: string; note: string }) =>
    unwrap<RpcResult>(
      await supabase.rpc("hr_correct_attendance", {
        _employee: p.employee,
        _date: p.date,
        _kind: p.kind,
        _check_in: p.checkIn || null,
        _check_out: p.checkOut || null,
        _building: p.building || null,
        _note: p.note,
      }),
    ),

  // Organisation
  companiesFull: async () =>
    unwrap<CompanyFull[]>(
      await supabase
        .from("companies")
        .select("id, code, name, kind, brand_color, working_days, timezone, shift_start, shift_end, grace_minutes, check_in_from, check_in_until, hybrid_remote_days, active")
        .order("name"),
    ),
  buildingsFull: async () =>
    unwrap<BuildingFull[]>(
      await supabase.from("buildings").select("id, name, code, address, latitude, longitude, geofence_radius_m, shift_start, grace_minutes, active").order("name"),
    ),
  departmentsFull: async () => unwrap<DepartmentFull[]>(await supabase.from("departments").select("id, name, company_id, head_employee_id").order("name")),
  holidaysFull: async (year: number) =>
    unwrap<HolidayRow[]>(
      await supabase.from("public_holidays").select("id, holiday_date, name, company_id").gte("holiday_date", `${year}-01-01`).lte("holiday_date", `${year}-12-31`).order("holiday_date"),
    ),
  saveCompany: async (id: string | null, data: Record<string, unknown>) => unwrap<RpcResult>(await supabase.rpc("hr_save_company", { _id: id, _data: data })),
  saveBuilding: async (id: string | null, data: Record<string, unknown>) => unwrap<RpcResult>(await supabase.rpc("hr_save_building", { _id: id, _data: data })),
  saveDepartment: async (id: string | null, data: Record<string, unknown>) => unwrap<RpcResult>(await supabase.rpc("hr_save_department", { _id: id, _data: data })),
  deleteDepartment: async (id: string) => unwrap<RpcResult>(await supabase.rpc("hr_delete_department", { _id: id })),
  saveGrade: async (id: string | null, code: string, name: string, level: number) =>
    unwrap<RpcResult>(await supabase.rpc("hr_save_grade", { _id: id, _code: code, _name: name, _level: level })),
  deleteGrade: async (id: string) => unwrap<RpcResult>(await supabase.rpc("hr_delete_grade", { _id: id })),
  saveHoliday: async (id: string | null, date: string, name: string, company: string | null) =>
    unwrap<RpcResult>(await supabase.rpc("hr_save_holiday", { _id: id, _date: date, _name: name, _company: company })),
  deleteHoliday: async (id: string) => unwrap<RpcResult>(await supabase.rpc("hr_delete_holiday", { _id: id })),

  // Roles
  roleAssignments: async () =>
    unwrap<RoleAssignment[]>(
      await supabase
        .from("role_assignments")
        .select(
          "id, employee_id, role, company_id, department_id, building_id, created_at, employee:employees!role_assignments_employee_id_fkey(id, staff_id, first_name, last_name, preferred_name, status, job_title), company:companies(code, name), department:departments(name), building:buildings(name)",
        )
        .order("created_at"),
    ),
  grantRole: async (employee: string, role: string, scope: { company?: string | null; department?: string | null; building?: string | null }) =>
    unwrap<RpcResult>(
      await supabase.rpc("hr_grant_role", { _employee: employee, _role: role, _company: scope.company ?? null, _department: scope.department ?? null, _building: scope.building ?? null }),
    ),
  revokeRole: async (id: string) => unwrap<RpcResult>(await supabase.rpc("hr_revoke_role", { _id: id })),

  // Announcements
  announcements: async () =>
    unwrap<Announcement[]>(
      await supabase
        .from("announcements")
        .select("id, title, body, company_id, pinned, published_at, expires_at, created_by, company:companies(code, name), author:employees!announcements_created_by_fkey(first_name, last_name)")
        .order("published_at", { ascending: false })
        .limit(200),
    ),
  announcementStats: async () => unwrap<AnnouncementStat[]>(await supabase.rpc("announcement_stats")),
  postAnnouncement: async (p: { title: string; body: string; company: string | null; pinned: boolean; expiresAt: string | null }) =>
    unwrap<RpcResult>(
      await supabase.rpc("hr_post_announcement", { _title: p.title, _body: p.body, _company: p.company, _pinned: p.pinned, _expires_at: p.expiresAt }),
    ),
  updateAnnouncement: async (id: string, pinned: boolean | null, endNow = false) =>
    unwrap<RpcResult>(await supabase.rpc("hr_update_announcement", { _id: id, _pinned: pinned, _end_now: endNow })),
  deleteAnnouncement: async (id: string) => unwrap<RpcResult>(await supabase.rpc("hr_delete_announcement", { _id: id })),

  // Audit
  audit: async (p: { before?: number; entity?: string; actor?: string; from?: string; to?: string }) => {
    let q = supabase.from("audit_log").select("id, actor_employee_id, action, entity, entity_id, before, after, created_at").order("id", { ascending: false }).limit(100);
    if (p.before) q = q.lt("id", p.before);
    if (p.entity) q = q.eq("entity", p.entity);
    if (p.actor) q = q.eq("actor_employee_id", p.actor);
    if (p.from) q = q.gte("created_at", p.from);
    if (p.to) q = q.lt("created_at", p.to);
    return unwrap<AuditRow[]>(await q);
  },

  // Import
  importEmployees: async (rows: Record<string, string>[], commit: boolean) =>
    unwrap<ImportResult>(await supabase.rpc("hr_import_employees", { _rows: rows, _commit: commit })),

  importAttendance: async (rows: Record<string, string>[], commit: boolean) =>
    unwrap<AttendanceImportResult>(await supabase.rpc("hr_import_attendance", { _rows: rows, _commit: commit })),

  resetDevice: async (id: string, reason: string) => unwrap<RpcResult>(await supabase.rpc("reset_device", { _employee_id: id, _reason: reason })),
};
