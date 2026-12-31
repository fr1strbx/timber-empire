-- Insert immediately after BEGIN and before any change in session-v5.sql.
-- Do not run alone. The transaction keeps this lock through guard installation.
set local lock_timeout = '5s';
lock table public.game_saves in share row exclusive mode nowait;
lock table te_restore_v5.game_saves in share mode nowait;
do $cutover$
begin
  if row_security_active('public.game_saves'::regclass)
     or row_security_active('te_restore_v5.game_saves'::regclass)
     or not exists (select from pg_class where oid='te_restore_v5.game_saves'::regclass
                    and relrowsecurity and relpersistence='p') then
    raise exception 'Cannot verify the complete private snapshot.';
  end if;
  if exists (select from public.game_saves where updated_at is null
             or updated_at >= clock_timestamp() - interval '180 seconds') then
    raise exception 'Recent or undated save. Drain clients before cutover.' using errcode = 'P0180';
  end if;
  if exists (table public.game_saves except all table te_restore_v5.game_saves)
     or exists (table te_restore_v5.game_saves except all table public.game_saves) then
    raise exception 'Save snapshot mismatch. Migration not installed.' using errcode = 'P0181';
  end if;
end
$cutover$;
