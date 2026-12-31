-- Only after draining ALL clients/writers. No save or feedback row is changed.
begin;
set local lock_timeout='3s';
lock table public.game_saves, public.feedback_reports, public.feedback_messages in access exclusive mode;
do $$
begin
  if to_regnamespace('te_v8') is not null and
     obj_description(to_regnamespace('te_v8'),'pg_namespace') is distinct from 'Timber session fence v8' then
    raise exception 'Reserved schema name in use';
  end if;
  if to_regclass('te_v8.leases') is not null then
    if exists(select from te_v8.leases where expires_at>clock_timestamp()) then
      raise exception 'Still active. Drain clients before rollback';
    end if;
  end if;
end $$;
drop trigger if exists te8_save_guard on public.game_saves;
drop trigger if exists te8_report_guard on public.feedback_reports;
drop trigger if exists te8_message_guard on public.feedback_messages;
drop function if exists public.te8_claim(), public.te8_resume(bigint), public.te8_session(text,bigint,uuid,bigint,jsonb);
drop function if exists te_v8.guard(),te_v8.check_write(boolean),te_v8.resume(bigint),te_v8.claim(),
  te_v8.command(text,bigint,uuid,bigint,jsonb),te_v8.valid_save(jsonb,jsonb),te_v8.auth_id();
drop table if exists te_v8.leases;
drop schema if exists te_v8;
notify pgrst,'reload schema';
commit;
