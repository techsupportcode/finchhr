-- Supabase grants every new table in public to the API roles by default, including
-- TRUNCATE (which skips row security) and full UPDATE. Bring the grants back to exactly
-- what the apps use: signed-in users read through row security, mark notifications
-- read and record their own announcement reads. Nothing else is written directly,
-- and sign-in codes and app settings aren't readable at all.
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, trigger, references on all tables in schema public from authenticated;
revoke select on public.otp_challenges, public.app_config from authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert, delete on public.announcement_reads to authenticated;

-- Tables added later start locked: nothing for anon, read-only for signed-in users.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke insert, update, delete, truncate, trigger, references on tables from authenticated;
