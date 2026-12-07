-- Leave types and entitlements now change only through hr_set_leave_default and
-- hr_set_entitlement, like every other setting.
drop policy if exists leave_types_write on public.leave_types;
drop policy if exists entitlements_write on public.leave_entitlements;
revoke insert, update, delete on public.leave_types, public.leave_entitlements from authenticated;

-- Supabase gives signed-in users write grants on every new table by default. RLS already
-- blocks these (no write policies), but remove the grants too so nothing depends on RLS alone.
-- Signed-in users keep only: marking their own notifications read, and their own announcement reads.
revoke insert, update, delete on public.app_config, public.audit_log, public.clock_attempts, public.devices,
  public.leave_requests, public.otp_challenges, public.profile_change_requests from authenticated;
revoke insert, delete on public.notifications from authenticated;
