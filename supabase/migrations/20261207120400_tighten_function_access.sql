-- Internal helpers don't need to be callable over the API. RLS helpers
-- (current_employee_id, can_view_employee, can_manage_employee, has_role,
-- is_hr, is_group_hr) stay executable because policies run as the caller.
revoke execute on function public.audit_row_change() from authenticated;
revoke execute on function public.set_updated_at() from authenticated;
revoke execute on function public.guard_exited_employee() from authenticated;
revoke execute on function public.leave_entitled(uuid, text, integer) from authenticated;
revoke execute on function public.nearest_building(double precision, double precision) from authenticated;
revoke execute on function public.is_holiday(uuid, date) from authenticated;
revoke execute on function public.distance_m(double precision, double precision, double precision, double precision) from authenticated;
