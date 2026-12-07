-- FinchHR leave (request → manager → HR), notifications, announcements, team view.

create type public.leave_status as enum ('pending', 'manager_approved', 'approved', 'declined', 'cancelled');

create table public.leave_types (
  code text primary key check (code ~ '^[a-z_]+$'),
  name text not null,
  default_days numeric(5, 1) not null default 0 check (default_days >= 0),
  paid boolean not null default true,
  counts_balance boolean not null default true, -- false for unpaid/unlimited types
  requires_attachment boolean not null default false,
  gender text check (gender in ('female', 'male')),
  sort integer not null default 100,
  active boolean not null default true
);

create table public.leave_entitlements (
  id uuid primary key default gen_random_uuid(),
  leave_type text not null references public.leave_types (code) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  days numeric(5, 1) not null check (days >= 0),
  company_id uuid references public.companies (id) on delete cascade,
  employee_id uuid references public.employees (id) on delete cascade,
  check (company_id is null or employee_id is null)
);
create unique index leave_entitlements_uniq on public.leave_entitlements (
  leave_type, year,
  coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid)
);

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  leave_type text not null references public.leave_types (code),
  start_date date not null,
  end_date date not null,
  working_days numeric(5, 1) not null check (working_days > 0),
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  relief_employee_id uuid references public.employees (id) on delete set null,
  attachment_path text,
  status public.leave_status not null default 'pending',
  manager_id uuid references public.employees (id) on delete set null,
  manager_decided_at timestamptz,
  manager_note text,
  hr_decided_by uuid references public.employees (id) on delete set null,
  hr_decided_at timestamptz,
  hr_note text,
  cancelled_at timestamptz,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (extract(year from start_date) = extract(year from end_date))
);
create index leave_requests_employee_idx on public.leave_requests (employee_id, start_date desc);
create index leave_requests_status_idx on public.leave_requests (status);
create index leave_requests_manager_idx on public.leave_requests (manager_id) where status = 'pending';
create trigger leave_requests_updated_at before update on public.leave_requests
  for each row execute function public.set_updated_at();
create trigger audit_leave_requests after insert or update or delete on public.leave_requests
  for each row execute function public.audit_row_change();
create trigger audit_leave_entitlements after insert or update or delete on public.leave_entitlements
  for each row execute function public.audit_row_change();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_employee_idx on public.notifications (employee_id, created_at desc);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 140),
  body text not null,
  company_id uuid references public.companies (id) on delete cascade, -- null = whole group
  pinned boolean not null default false,
  published_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now()
);
create index announcements_published_idx on public.announcements (published_at desc);

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, employee_id)
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.working_days_between(_company uuid, _start date, _end date)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from generate_series(_start, _end, interval '1 day') g(d)
  join public.companies c on c.id = _company
  where extract(isodow from g.d)::smallint = any (c.working_days)
    and not public.is_holiday(_company, g.d::date)
$$;

create or replace function public.leave_entitled(_emp uuid, _type text, _year integer)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select e.days from public.leave_entitlements e where e.employee_id = _emp and e.leave_type = _type and e.year = _year),
    (select e.days from public.leave_entitlements e join public.employees p on p.id = _emp
      where e.company_id = p.company_id and e.employee_id is null and e.leave_type = _type and e.year = _year),
    (select e.days from public.leave_entitlements e
      where e.company_id is null and e.employee_id is null and e.leave_type = _type and e.year = _year),
    (select t.default_days from public.leave_types t where t.code = _type),
    0
  )
$$;

create or replace function public.notify(_emp uuid, _kind text, _title text, _body text, _data jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (employee_id, kind, title, body, data)
  values (_emp, _kind, _title, _body, coalesce(_data, '{}'))
$$;

create or replace function public.employee_name(_emp uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(e.preferred_name, ''), e.first_name) || ' ' || e.last_name
  from public.employees e where e.id = _emp
$$;

-- HR employees who can give final approval for this employee (for notifications).
create or replace function public.hr_approvers_for(_emp uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct r.employee_id
  from public.role_assignments r
  join public.employees t on t.id = _emp
  join public.employees h on h.id = r.employee_id and h.status <> 'exited'
  where r.role = 'hr_admin' and (r.company_id is null or r.company_id = t.company_id)
$$;

-- Leave balances per type for a year.
create or replace function public.leave_balances(_emp uuid default null, _year integer default null)
returns table (leave_type text, name text, entitled numeric, taken numeric, pending numeric,
               remaining numeric, counts_balance boolean, paid boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  _target uuid := coalesce(_emp, public.current_employee_id());
  _y integer;
  _gender text;
begin
  if _target is null or not public.can_view_employee(_target) then
    return;
  end if;
  select e.gender into _gender from public.employees e where e.id = _target;
  _y := coalesce(_year, extract(year from (now() at time zone 'Africa/Lagos'))::integer);
  return query
    select t.code, t.name,
      public.leave_entitled(_target, t.code, _y) as entitled,
      coalesce(sum(r.working_days) filter (where r.status = 'approved'), 0) as taken,
      coalesce(sum(r.working_days) filter (where r.status in ('pending', 'manager_approved')), 0) as pending,
      public.leave_entitled(_target, t.code, _y)
        - coalesce(sum(r.working_days) filter (where r.status in ('approved', 'pending', 'manager_approved')), 0) as remaining,
      t.counts_balance, t.paid
    from public.leave_types t
    left join public.leave_requests r
      on r.leave_type = t.code and r.employee_id = _target and extract(year from r.start_date) = _y
    where t.active and (t.gender is null or t.gender = _gender)
    group by t.code, t.name, t.counts_balance, t.paid, t.sort
    order by t.sort, t.name;
end $$;

-- ---------------------------------------------------------------------------
-- Request leave
-- Errors: no_employee, invalid_type, not_eligible, invalid_dates, past_date,
-- spans_years, no_working_days, overlap, insufficient_balance, reason_required
-- ---------------------------------------------------------------------------
create or replace function public.request_leave(
  _leave_type text,
  _start date,
  _end date,
  _reason text,
  _relief_employee_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _emp public.employees%rowtype;
  _type public.leave_types%rowtype;
  _days integer;
  _today date;
  _remaining numeric;
  _id uuid;
  _approver uuid;
  _status public.leave_status := 'pending';
begin
  select * into _emp from public.employees where id = public.current_employee_id();
  if not found then return jsonb_build_object('ok', false, 'error', 'no_employee'); end if;

  select * into _type from public.leave_types where code = _leave_type and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'invalid_type'); end if;
  if _type.gender is not null and _type.gender is distinct from _emp.gender then
    return jsonb_build_object('ok', false, 'error', 'not_eligible');
  end if;

  if _start is null or _end is null or _end < _start then
    return jsonb_build_object('ok', false, 'error', 'invalid_dates');
  end if;
  _today := (now() at time zone (select timezone from public.companies where id = _emp.company_id))::date;
  if _start < _today then return jsonb_build_object('ok', false, 'error', 'past_date'); end if;
  if extract(year from _start) <> extract(year from _end) then
    return jsonb_build_object('ok', false, 'error', 'spans_years');
  end if;
  if char_length(btrim(coalesce(_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  _days := public.working_days_between(_emp.company_id, _start, _end);
  if _days = 0 then return jsonb_build_object('ok', false, 'error', 'no_working_days'); end if;

  if exists (
    select 1 from public.leave_requests r
    where r.employee_id = _emp.id and r.status in ('pending', 'manager_approved', 'approved')
      and daterange(r.start_date, r.end_date, '[]') && daterange(_start, _end, '[]')
  ) then
    return jsonb_build_object('ok', false, 'error', 'overlap');
  end if;

  if _type.counts_balance then
    select b.remaining into _remaining from public.leave_balances(_emp.id, extract(year from _start)::integer) b
    where b.leave_type = _type.code;
    if coalesce(_remaining, 0) < _days then
      return jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'remaining', coalesce(_remaining, 0), 'requested', _days);
    end if;
  end if;

  -- First-stage approver: line manager, else department head. Nobody → straight to HR.
  _approver := coalesce(
    (select m.id from public.employees m where m.id = _emp.line_manager_id and m.status <> 'exited'),
    (select d.head_employee_id from public.departments d
      join public.employees h on h.id = d.head_employee_id and h.status <> 'exited'
      where d.id = _emp.department_id and d.head_employee_id <> _emp.id)
  );
  if _approver is null then _status := 'manager_approved'; end if;

  insert into public.leave_requests (employee_id, leave_type, start_date, end_date, working_days, reason,
    relief_employee_id, status, manager_id, created_by)
  values (_emp.id, _type.code, _start, _end, _days, btrim(_reason), _relief_employee_id, _status, _approver, _emp.id)
  returning id into _id;

  if _approver is not null then
    perform public.notify(_approver, 'leave_request', 'Leave request',
      public.employee_name(_emp.id) || ' requested ' || _days || ' day(s) of ' || lower(_type.name) || ' leave.',
      jsonb_build_object('leave_request_id', _id));
  else
    perform public.notify(h, 'leave_request', 'Leave request for HR',
      public.employee_name(_emp.id) || ' requested ' || _days || ' day(s) of ' || lower(_type.name) || ' leave.',
      jsonb_build_object('leave_request_id', _id))
    from public.hr_approvers_for(_emp.id) h;
  end if;

  return jsonb_build_object('ok', true, 'id', _id, 'working_days', _days, 'status', _status);
end $$;

-- ---------------------------------------------------------------------------
-- Decide (manager stage, then HR stage)
-- Errors: not_found, not_allowed, already_decided, note_required
-- ---------------------------------------------------------------------------
create or replace function public.decide_leave(_id uuid, _approve boolean, _note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _r public.leave_requests%rowtype;
  _is_hr boolean;
  _is_first_stage boolean;
  _type_name text;
begin
  if _me is null then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  select * into _r from public.leave_requests where id = _id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if _r.employee_id = _me then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if not _approve and char_length(btrim(coalesce(_note, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'note_required');
  end if;

  _is_hr := public.can_manage_employee(_r.employee_id);
  _is_first_stage := _r.manager_id = _me or exists (
    select 1 from public.employees e join public.departments d on d.id = e.department_id
    where e.id = _r.employee_id and d.head_employee_id = _me
  );
  select name into _type_name from public.leave_types where code = _r.leave_type;

  if _r.status = 'pending' then
    if not (_is_first_stage or _is_hr) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
    if _approve then
      update public.leave_requests set status = 'manager_approved', manager_decided_at = now(),
        manager_note = nullif(btrim(coalesce(_note, '')), ''), manager_id = coalesce(manager_id, _me)
      where id = _id;
      perform public.notify(h, 'leave_request', 'Leave awaiting HR approval',
        public.employee_name(_r.employee_id) || '''s ' || lower(_type_name) || ' leave was recommended by ' || public.employee_name(_me) || '.',
        jsonb_build_object('leave_request_id', _id))
      from public.hr_approvers_for(_r.employee_id) h where h <> _me;
      perform public.notify(_r.employee_id, 'leave_update', 'Leave recommended',
        'Your ' || lower(_type_name) || ' leave was recommended and is now with HR.', jsonb_build_object('leave_request_id', _id));
      return jsonb_build_object('ok', true, 'status', 'manager_approved');
    else
      update public.leave_requests set status = 'declined', manager_decided_at = now(), manager_note = btrim(_note)
      where id = _id;
      perform public.notify(_r.employee_id, 'leave_update', 'Leave declined',
        'Your ' || lower(_type_name) || ' leave was declined: ' || btrim(_note), jsonb_build_object('leave_request_id', _id));
      return jsonb_build_object('ok', true, 'status', 'declined');
    end if;
  elsif _r.status = 'manager_approved' then
    if not _is_hr then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
    update public.leave_requests set
      status = case when _approve then 'approved'::public.leave_status else 'declined'::public.leave_status end,
      hr_decided_by = _me, hr_decided_at = now(), hr_note = nullif(btrim(coalesce(_note, '')), '')
    where id = _id;
    perform public.notify(_r.employee_id, 'leave_update',
      case when _approve then 'Leave approved' else 'Leave declined' end,
      case when _approve
        then 'Your ' || lower(_type_name) || ' leave (' || to_char(_r.start_date, 'DD Mon') || ' to ' || to_char(_r.end_date, 'DD Mon') || ') is approved.'
        else 'Your ' || lower(_type_name) || ' leave was declined by HR: ' || btrim(_note) end,
      jsonb_build_object('leave_request_id', _id));
    return jsonb_build_object('ok', true, 'status', case when _approve then 'approved' else 'declined' end);
  else
    return jsonb_build_object('ok', false, 'error', 'already_decided', 'status', _r.status);
  end if;
end $$;

-- Staff cancel their own pending request; HR can cancel any non-final request
-- or reverse an approved one (days go back to the balance).
create or replace function public.cancel_leave(_id uuid, _note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _me uuid := public.current_employee_id();
  _r public.leave_requests%rowtype;
begin
  select * into _r from public.leave_requests where id = _id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if _r.status in ('declined', 'cancelled') then
    return jsonb_build_object('ok', false, 'error', 'already_decided', 'status', _r.status);
  end if;
  if not (
    (_r.employee_id = _me and _r.status in ('pending', 'manager_approved'))
    or public.can_manage_employee(_r.employee_id)
  ) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  update public.leave_requests set status = 'cancelled', cancelled_at = now(),
    hr_note = case when _r.employee_id <> _me then coalesce(nullif(btrim(coalesce(_note, '')), ''), hr_note) else hr_note end
  where id = _id;
  if _r.employee_id <> _me then
    perform public.notify(_r.employee_id, 'leave_update', 'Leave cancelled',
      'Your leave from ' || to_char(_r.start_date, 'DD Mon') || ' was cancelled by HR.', jsonb_build_object('leave_request_id', _id));
  end if;
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end $$;

-- Requests waiting on the caller.
create or replace function public.my_pending_approvals()
returns table (id uuid, employee_id uuid, employee_name text, staff_id text, leave_type text, leave_type_name text,
               start_date date, end_date date, working_days numeric, reason text, status public.leave_status,
               stage text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.employee_id, public.employee_name(r.employee_id), e.staff_id, r.leave_type, t.name,
         r.start_date, r.end_date, r.working_days, r.reason, r.status,
         case when r.status = 'pending' then 'manager' else 'hr' end, r.created_at
  from public.leave_requests r
  join public.employees e on e.id = r.employee_id
  join public.leave_types t on t.code = r.leave_type
  where r.employee_id <> public.current_employee_id() and (
    (r.status = 'pending' and (
      r.manager_id = public.current_employee_id()
      or exists (select 1 from public.departments d where d.id = e.department_id and d.head_employee_id = public.current_employee_id())))
    or (r.status = 'manager_approved' and public.can_manage_employee(r.employee_id))
  )
  order by r.created_at
$$;

-- Team today: direct reports (and department, for heads) with today's status.
create or replace function public.team_today()
returns table (employee_id uuid, name text, staff_id text, job_title text, photo_path text,
               status text, check_in_at timestamptz, check_out_at timestamptz, building text)
language sql stable security definer set search_path = '' as $$
  with me as (select public.current_employee_id() as id),
  team as (
    select e.* from public.employees e, me
    where e.status <> 'exited' and e.id <> me.id and (
      e.line_manager_id = me.id
      or e.department_id in (select d.id from public.departments d where d.head_employee_id = me.id)
    )
  )
  select t.id, public.employee_name(t.id), t.staff_id, t.job_title, t.photo_path,
    case
      when a.check_in_at is not null then a.status::text
      when exists (select 1 from public.leave_requests l where l.employee_id = t.id and l.status = 'approved'
                   and (now() at time zone c.timezone)::date between l.start_date and l.end_date) then 'on_leave'
      else 'not_in'
    end,
    a.check_in_at, a.check_out_at, b.name
  from team t
  join public.companies c on c.id = t.company_id
  left join public.attendance a on a.employee_id = t.id and a.work_date = (now() at time zone c.timezone)::date
  left join public.buildings b on b.id = a.building_id
  order by 2
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.leave_types enable row level security;
alter table public.leave_entitlements enable row level security;
alter table public.leave_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;

create policy leave_types_read on public.leave_types for select to authenticated
  using (public.current_employee_id() is not null);
create policy leave_types_write on public.leave_types for all to authenticated
  using (public.is_group_hr()) with check (public.is_group_hr());

create policy entitlements_read on public.leave_entitlements for select to authenticated
  using (employee_id is null or public.can_view_employee(employee_id));
create policy entitlements_write on public.leave_entitlements for all to authenticated
  using (case when employee_id is null then public.is_group_hr() else public.can_manage_employee(employee_id) end)
  with check (case when employee_id is null then public.is_group_hr() else public.can_manage_employee(employee_id) end);

create policy leave_read on public.leave_requests for select to authenticated
  using (public.can_view_employee(employee_id));
-- All writes go through request_leave / decide_leave / cancel_leave.

create policy notifications_read on public.notifications for select to authenticated
  using (employee_id = public.current_employee_id());
create policy notifications_mark_read on public.notifications for update to authenticated
  using (employee_id = public.current_employee_id()) with check (employee_id = public.current_employee_id());

create policy announcements_read on public.announcements for select to authenticated
  using (public.current_employee_id() is not null and published_at <= now()
         and (expires_at is null or expires_at > now())
         and (company_id is null or company_id = (select e.company_id from public.employees e where e.id = public.current_employee_id()))
         or public.is_hr());
create policy announcements_write on public.announcements for all to authenticated
  using (public.is_hr()) with check (public.is_hr());

create policy announcement_reads_own on public.announcement_reads for all to authenticated
  using (employee_id = public.current_employee_id()) with check (employee_id = public.current_employee_id());

grant select on public.leave_types, public.leave_entitlements, public.leave_requests to authenticated;
grant insert, update, delete on public.leave_types, public.leave_entitlements to authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.announcements to authenticated;
grant select, insert, delete on public.announcement_reads to authenticated;
grant all on public.leave_types, public.leave_entitlements, public.leave_requests, public.notifications,
  public.announcements, public.announcement_reads to service_role;

revoke all on function public.working_days_between(uuid, date, date) from public, anon;
revoke all on function public.leave_entitled(uuid, text, integer) from public, anon;
revoke all on function public.notify(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.employee_name(uuid) from public, anon;
revoke all on function public.hr_approvers_for(uuid) from public, anon, authenticated;
revoke all on function public.leave_balances(uuid, integer) from public, anon;
revoke all on function public.request_leave(text, date, date, text, uuid) from public, anon;
revoke all on function public.decide_leave(uuid, boolean, text) from public, anon;
revoke all on function public.cancel_leave(uuid, text) from public, anon;
revoke all on function public.my_pending_approvals() from public, anon;
revoke all on function public.team_today() from public, anon;

grant execute on function public.working_days_between(uuid, date, date) to authenticated, service_role;
grant execute on function public.leave_entitled(uuid, text, integer) to authenticated, service_role;
grant execute on function public.notify(uuid, text, text, text, jsonb) to service_role;
grant execute on function public.employee_name(uuid) to authenticated, service_role;
grant execute on function public.leave_balances(uuid, integer) to authenticated, service_role;
grant execute on function public.request_leave(text, date, date, text, uuid) to authenticated;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;
grant execute on function public.cancel_leave(uuid, text) to authenticated;
grant execute on function public.my_pending_approvals() to authenticated;
grant execute on function public.team_today() to authenticated;

-- Anonymous callers get nothing (Supabase default privileges would otherwise grant it).
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
