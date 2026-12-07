-- Runs in FinchTrack's database (Lovable Cloud). Returns current staff in the
-- FinchHR import template format, with companies, buildings and departments
-- mapped to FinchHR's clean lists. Rows sharing a phone number get no phone
-- (FinchHR needs one person per sign-in number); they are listed in the
-- readiness check instead.
with cur as (
  select e.*, c.code as ft_company, b.code as ft_building, b.name as ft_building_name, d.name as ft_department
  from employees e
  left join companies c on c.id = e.company_id
  left join buildings b on b.id = e.building_id
  left join departments d on d.id = e.department_id
  where e.employment_status::text <> 'exited'
),
ph as (
  select id, regexp_replace(coalesce(phone, ''), '[^0-9+]', '', 'g') as p from cur
),
shared as (
  select right(p, 10) as k from ph where p <> '' group by 1 having count(*) > 1
),
mapped as (
  select cur.*,
    case ft_company when 'FCM' then 'FCM' when 'GLOBAL' then 'FGB' when 'FGH' then 'FHL' when 'FGT' then 'FGT'
      when 'HOLDINGS-7d64' then 'FGH' when 'LAA-1db4' then 'LAA' when 'TVD' then 'TVD' end as company_code,
    case coalesce(ft_building, '')
      when 'AH' then 'AVH' when 'LAA' then 'LAA' when 'SAKA' then 'SAK' when 'FGT IKY' then 'ADM' when 'FGT APAPA' then 'APP'
      when 'ABJ' then 'ABJ' when 'ABJ IMP' then 'ABI' when 'FGT ABJ1' then 'AB1' when 'FGT ABJ2' then 'AB2'
      when 'FGT KA' then 'KAN' when 'FGT LGI' then 'LGI' when 'FGT PH' then 'PHT' when 'FMH' then 'FMH'
      when 'GAT' then 'GAT' when 'MM2' then 'MM2' when 'MMIA-INTL' then 'MIA' when 'PHC AIRPORT' then 'PHA'
      when 'PHC' then 'PHI' when 'SACHO' then 'SAH' when 'SHELL' then 'SHL'
      else case when ft_building_name ilike 'warri%' then 'WRI' end end as building_code,
    case ft_company || '|' || lower(btrim(coalesce(ft_department, '')))
      when 'FCM|accomodations' then 'Accommodation'
      when 'FCM|finance' then 'Finance' when 'FCM|finannce' then 'Finance'
      when 'FCM|fcm' then 'Operations' when 'FCM|fcm operation' then 'Operations' when 'FCM|fcm operations' then 'Operations'
      when 'FCM|operation' then 'Operations' when 'FCM|operational' then 'Operations' when 'FCM|operations' then 'Operations'
      when 'FCM|operations (protocol executive)' then 'Protocol' when 'FCM|protocol' then 'Protocol'
      when 'FCM|protocol executive' then 'Protocol' when 'FCM|protocol unit' then 'Protocol'
      when 'FCM|sales' then 'Sales' when 'FCM|strategy' then 'Strategy' when 'FCM|implant' then 'Implant'
      when 'FCM|m&e' then 'M&E' when 'FCM|meet and greet' then 'Meet and Greet' when 'FCM|travels' then 'Travel'
      when 'FCM|visa & immigration' then 'Visa and Immigration' when 'FCM|visa/immigration' then 'Visa and Immigration'
      when 'FGH|customer success' then 'Customer Success'
      when 'FGH|destination consultant' then 'Destination' when 'FGH|destination/operations' then 'Destination'
      when 'FGH|team lead, visa and destination services' then 'Destination'
      when 'FGH|finance' then 'Finance' when 'FGH|marketing' then 'Marketing'
      when 'FGH|operation' then 'Operations' when 'FGH|operations' then 'Operations'
      when 'FGT|account' then 'Accounts'
      when 'FGT|destination' then 'Destination' when 'FGT|destination department' then 'Destination' when 'FGT|destination desk' then 'Destination'
      when 'FGT|finance' then 'Finance'
      when 'FGT|finchglow travels' then 'Operations' when 'FGT|finchglowtravels' then 'Operations'
      when 'FGT|operation' then 'Operations' when 'FGT|operations' then 'Operations' when 'FGT|travel consultant' then 'Operations'
      when 'FGT|sales' then 'Sales' when 'FGT|sales department' then 'Sales' when 'FGT|strategy' then 'Strategy'
      when 'GLOBAL|admin' then 'Admin'
      when 'HOLDINGS-7d64|bmc' then 'BMC' when 'HOLDINGS-7d64|dcpo' then 'DCPO' when 'HOLDINGS-7d64|finance' then 'Finance'
      when 'HOLDINGS-7d64|oogmd' then 'OOGMD' when 'HOLDINGS-7d64|p & c' then 'People and Culture'
      when 'HOLDINGS-7d64|people and culture' then 'People and Culture' when 'HOLDINGS-7d64|rac' then 'RAC'
      when 'HOLDINGS-7d64|tech' then 'Tech'
      when 'LAA-1db4|admin' then 'Admin' when 'LAA-1db4|finance' then 'Finance' when 'LAA-1db4|operations' then 'Operations'
      when 'LAA-1db4|sales' then 'Sales' when 'LAA-1db4|training' then 'Training'
      when 'TVD|finance tvd' then 'Finance' when 'TVD|operations tvd' then 'Operations' when 'TVD|sales tvd' then 'Sales'
    end as department_name,
    regexp_split_to_array(initcap(btrim(regexp_replace(full_name, '\s+', ' ', 'g'))), ' ') as parts
  from cur
)
select
  upper(regexp_replace(m.employee_code, '\s', '', 'g')) as "Staff ID",
  m.parts[1] as "First name",
  m.parts[array_length(m.parts, 1)] as "Last name",
  case when array_length(m.parts, 1) > 2 then array_to_string(m.parts[2:array_length(m.parts, 1) - 1], ' ') end as "Other names",
  m.sex as "Gender",
  initcap(m.job_title) as "Job title",
  m.company_code as "Company",
  m.department_name as "Department",
  m.building_code as "Building",
  upper(regexp_replace(lm.employee_code, '\s', '', 'g')) as "Line manager Staff ID",
  coalesce(nullif(m.employment_type, 'Permanent'), 'Full-time') as "Employment type",
  case m.work_mode when 'hybrid' then 'Hybrid' else 'In office' end as "Work mode",
  m.date_of_joining as "Date joined",
  lower(m.email) as "Work email",
  case when ph.p ~ '^(0[789][01][0-9]{8}|[+]?234[789][01][0-9]{8}|[789][01][0-9]{8})$'
    and right(ph.p, 10) not in (select k from shared) then ph.p end as "Mobile",
  m.roving as roving_in_finchtrack,
  m.employment_status::text as status_in_finchtrack
from mapped m
join ph on ph.id = m.id
left join employees lm on lm.id = m.line_manager_id and lm.employment_status::text <> 'exited'
order by 1;
