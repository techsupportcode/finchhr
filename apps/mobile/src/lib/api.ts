import { supabase } from './supabase';

export type Profile = {
  id: string;
  staff_id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  job_title: string | null;
  work_email: string | null;
  work_mode: 'onsite' | 'hybrid' | 'remote';
  roving: boolean;
  status: string;
  date_joined: string | null;
  photo_path: string | null;
  gender: 'female' | 'male' | null;
  company: { id: string; code: string; name: string; color: string | null };
  department: string | null;
  building: string | null;
  grade: string | null;
  line_manager: { id: string; name: string; job_title: string | null } | null;
  roles: string[];
  is_manager: boolean;
};

export type AttendanceStatus = 'on_time' | 'grace' | 'late' | 'remote' | 'absent' | 'on_leave' | 'holiday';

export type Today = {
  date: string;
  local_time: string;
  work_mode: Profile['work_mode'];
  remote_today: boolean;
  working_day: boolean;
  holiday: string | null;
  on_leave: boolean;
  window: { from: string; until: string };
  shift: { start: string; end: string; grace: number };
  attendance: null | {
    status: AttendanceStatus;
    mode: 'office' | 'remote';
    check_in_at: string | null;
    check_out_at: string | null;
    building: string | null;
  };
};

export type RpcResult = { ok: boolean; error?: string; [key: string]: unknown };

export type LeaveBalance = {
  leave_type: string;
  name: string;
  entitled: number;
  taken: number;
  pending: number;
  remaining: number;
  counts_balance: boolean;
  paid: boolean;
};

export type LeaveStatus = 'pending' | 'manager_approved' | 'approved' | 'declined' | 'cancelled';

export type LeaveRequest = {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  working_days: number;
  reason: string;
  status: LeaveStatus;
  manager_note: string | null;
  hr_note: string | null;
  created_at: string;
  leave_types: { name: string } | null;
};

export type PendingApproval = {
  id: string;
  employee_id: string;
  employee_name: string;
  staff_id: string;
  leave_type: string;
  leave_type_name: string;
  start_date: string;
  end_date: string;
  working_days: number;
  reason: string;
  status: LeaveStatus;
  stage: 'manager' | 'hr';
  created_at: string;
};

export type TeamMember = {
  employee_id: string;
  name: string;
  staff_id: string;
  job_title: string | null;
  photo_path: string | null;
  status: AttendanceStatus | 'not_in';
  check_in_at: string | null;
  check_out_at: string | null;
  building: string | null;
};

export type AttendanceRow = {
  id: string;
  work_date: string;
  status: AttendanceStatus;
  mode: 'office' | 'remote';
  check_in_at: string | null;
  check_out_at: string | null;
  buildings: { name: string } | null;
};

export type AppNotification = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
};

export type Announcement = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  published_at: string;
};

export type DirectoryEntry = {
  id: string;
  staff_id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  job_title: string | null;
  work_email: string | null;
  work_phone: string | null;
  companies: { code: string; color: string | null } | null;
  departments: { name: string } | null;
};

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

export const api = {
  profile: async () => unwrap<Profile>(await supabase.rpc('my_profile')),
  today: async () => unwrap<Today>(await supabase.rpc('my_today')),

  clockIn: async (p: { lat: number | null; lng: number | null; accuracy: number | null; deviceId: string; mocked: boolean; reason?: string }) =>
    unwrap<RpcResult>(
      await supabase.rpc('clock_in', {
        _lat: p.lat,
        _lng: p.lng,
        _accuracy: p.accuracy,
        _device_id: p.deviceId,
        _mocked: p.mocked,
        _reason: p.reason ?? null,
      }),
    ),

  clockOut: async (p: { lat: number | null; lng: number | null; accuracy: number | null; deviceId: string; mocked: boolean; earlyReason?: string }) =>
    unwrap<RpcResult>(
      await supabase.rpc('clock_out', {
        _lat: p.lat,
        _lng: p.lng,
        _accuracy: p.accuracy,
        _device_id: p.deviceId,
        _mocked: p.mocked,
        _early_reason: p.earlyReason ?? null,
      }),
    ),

  attendanceHistory: async (employeeId: string, from: string) =>
    unwrap<AttendanceRow[]>(
      await supabase
        .from('attendance')
        .select('id, work_date, status, mode, check_in_at, check_out_at, buildings!attendance_building_id_fkey(name)')
        .eq('employee_id', employeeId)
        .gte('work_date', from)
        .order('work_date', { ascending: false })
        .returns<AttendanceRow[]>(),
    ),

  leaveBalances: async () => unwrap<LeaveBalance[]>(await supabase.rpc('leave_balances')),

  myLeave: async (employeeId: string) =>
    unwrap<LeaveRequest[]>(
      await supabase
        .from('leave_requests')
        .select('id, leave_type, start_date, end_date, working_days, reason, status, manager_note, hr_note, created_at, leave_types(name)')
        .eq('employee_id', employeeId)
        .order('start_date', { ascending: false })
        .limit(50)
        .returns<LeaveRequest[]>(),
    ),

  workingDays: async (companyId: string, start: string, end: string) =>
    unwrap<number>(await supabase.rpc('working_days_between', { _company: companyId, _start: start, _end: end })),

  requestLeave: async (p: { type: string; start: string; end: string; reason: string }) =>
    unwrap<RpcResult>(await supabase.rpc('request_leave', { _leave_type: p.type, _start: p.start, _end: p.end, _reason: p.reason })),

  cancelLeave: async (id: string) => unwrap<RpcResult>(await supabase.rpc('cancel_leave', { _id: id })),

  pendingApprovals: async () => unwrap<PendingApproval[]>(await supabase.rpc('my_pending_approvals')),

  decideLeave: async (id: string, approve: boolean, note?: string) =>
    unwrap<RpcResult>(await supabase.rpc('decide_leave', { _id: id, _approve: approve, _note: note ?? null })),

  teamToday: async () => unwrap<TeamMember[]>(await supabase.rpc('team_today')),

  notifications: async () =>
    unwrap<AppNotification[]>(
      await supabase
        .from('notifications')
        .select('id, kind, title, body, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(50),
    ),

  markAllRead: async (ids: string[]) => {
    if (ids.length === 0) return;
    unwrap(await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids));
  },

  announcements: async () =>
    unwrap<Announcement[]>(
      await supabase
        .from('announcements')
        .select('id, title, body, pinned, published_at')
        .order('pinned', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(20),
    ),

  directory: async () =>
    unwrap<DirectoryEntry[]>(
      await supabase
        .from('employees')
        .select('id, staff_id, first_name, last_name, preferred_name, job_title, work_email, work_phone, companies(code, color:brand_color), departments!employees_department_id_fkey(name)')
        .neq('status', 'exited')
        .order('first_name')
        .limit(1000)
        .returns<DirectoryEntry[]>(),
    ),

  registerDevice: async (deviceId: string, pushToken: string | null, appVersion?: string, osVersion?: string) =>
    unwrap<RpcResult>(
      await supabase.rpc('register_device_info', {
        _device_id: deviceId,
        _push_token: pushToken ?? '',
        _app_version: appVersion ?? '',
        _os_version: osVersion ?? '',
      }),
    ),
};
