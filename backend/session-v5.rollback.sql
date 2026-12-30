-- Maintenance window only. Restore the paired pre-v5 client as well.
begin;
set local lock_timeout = '5s';
drop trigger te_v5_feedback_guard on public.feedback_reports;
drop trigger te_v5_message_guard on public.feedback_messages;
drop trigger te_v5_save_guard on public.game_saves;
drop function public.te_claim(), public.te_session(text,bigint,uuid,bigint,jsonb);
drop function te_v5.block_direct_write(), te_v5.guard_feedback(), te_v5.live_auth(), te_v5.industrial(jsonb);
drop table te_v5.leases;
drop schema te_v5;
notify pgrst,'reload schema';
commit;
