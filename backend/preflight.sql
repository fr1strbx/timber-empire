-- One-time snapshot of game saves, before installing session-v5.sql.
-- Run as migration owner after draining all clients and privileged writers.
-- Keep te_restore_v5 outside the exposed API schemas. Do not drop a previous copy.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;
lock table public.game_saves in share row exclusive mode nowait;

do $guard$
begin
  if to_regnamespace('te_v5') is not null or to_regnamespace('te_restore_v5') is not null then
    raise exception 'Existing session objects or restore schema. Stop and inspect.';
  end if;
  if row_security_active('public.game_saves'::regclass) or not exists
     (select from pg_class where oid = 'public.game_saves'::regclass and relrowsecurity) then
    raise exception 'Full migration-owner visibility and source RLS are required.';
  end if;
  if exists (select from public.game_saves where updated_at is null
             or updated_at >= clock_timestamp() - interval '180 seconds') then
    raise exception 'Recent or undated save. Drain clients before cutover.' using errcode = 'P0180';
  end if;
end
$guard$;

create schema te_restore_v5;
revoke all on schema te_restore_v5 from public, anon, authenticated, authenticator, service_role;
create table te_restore_v5.game_saves as table public.game_saves;
alter table te_restore_v5.game_saves enable row level security;
revoke all on table te_restore_v5.game_saves from public, anon, authenticated, authenticator, service_role;

do $verify$
begin
  if not exists (select from pg_class where oid='te_restore_v5.game_saves'::regclass
                 and relrowsecurity and relpersistence='p')
     or exists (select from pg_policy where polrelid='te_restore_v5.game_saves'::regclass)
     or exists (select from pg_namespace n,
           lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
           where n.nspname='te_restore_v5' and a.grantee<>n.nspowner)
     or exists (select from pg_class c,
           lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
           where c.oid='te_restore_v5.game_saves'::regclass and a.grantee<>c.relowner) then
    raise exception 'Snapshot permissions are not owner-only.';
  end if;
  if exists (table public.game_saves except all table te_restore_v5.game_saves)
     or exists (table te_restore_v5.game_saves except all table public.game_saves) then
    raise exception 'Save snapshot mismatch.' using errcode = 'P0181';
  end if;
end
$verify$;
commit;
