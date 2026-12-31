-- Candidate only. No automatic enrollment. Install as migration owner in one transaction.
begin;
set local lock_timeout = '3s';
do $$
begin
  if to_regnamespace('te_v8') is not null and
     obj_description(to_regnamespace('te_v8'),'pg_namespace') is distinct from 'Timber session fence v8' then
    raise exception 'Reserved schema name in use';
  end if;
  if to_regnamespace('te_v5') is not null
    or exists (select 1 from pg_class where oid in ('public.game_saves'::regclass,
      'public.feedback_reports'::regclass,'public.feedback_messages'::regclass) and not relrowsecurity)
    or exists (select 1 from pg_trigger where tgrelid='public.game_saves'::regclass
      and not tgisinternal and tgname <> 'te8_save_guard') then
    raise exception 'Unexpected save writer or RLS configuration';
  end if;
  perform user_id, username, save_data, era, step, updated_at from public.game_saves limit 0;
  perform id, user_id, not_after from auth.sessions limit 0;
end $$;

-- Never expose this schema through PostgREST. Only an operator enrolls a user.
create schema if not exists te_v8;
comment on schema te_v8 is 'Timber session fence v8';
revoke all on schema te_v8 from public, anon, authenticated;
create table if not exists te_v8.leases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  epoch bigint not null default 0 check (epoch>=0),
  auth_id uuid, token uuid, feedback_id uuid,
  last_seq bigint not null default 0,
  expires_at timestamptz not null default '-infinity'
);
alter table te_v8.leases enable row level security;
revoke all on te_v8.leases from public, anon, authenticated;

create or replace function te_v8.auth_id() returns uuid
language sql stable security invoker set search_path = '' as $$
  select s.id from auth.sessions s
  where s.user_id = auth.uid() and s.id = (auth.jwt()->>'session_id')::uuid
    and (s.not_after is null or s.not_after > statement_timestamp())
$$;

-- A shared statement barrier takes the SAME lock as the first claim, before DML.
-- A row at epoch 0 still accepts legacy REST. Positive epochs never reopen it.
create or replace function te_v8.check_write(is_save boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  proof text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-client-info';
  l te_v8.leases;
begin
  if uid is null then raise insufficient_privilege; end if;
  -- Unversioned feedback is not gameplay. Keep its existing RLS and API.
  if not is_save and coalesce(proof,'') not like 'te-v8/%' then return; end if;
  select * into l from te_v8.leases where user_id=uid for share;
  if is_save then
    if not found or l.epoch=0 then return; end if;
    raise exception 'Игра открыта в другой сессии. Чтобы продолжить здесь, обновите страницу.' using errcode='PT409';
  end if;
  if not found or proof is distinct from ('te-v8/'||l.feedback_id)
    or l.auth_id is distinct from te_v8.auth_id() or l.expires_at<=clock_timestamp() then
    raise insufficient_privilege;
  end if;
end $$;

create or replace function te_v8.guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon','authenticated','authenticator') then
    if tg_op='TRUNCATE' or current_user <> 'authenticated' then raise insufficient_privilege; end if;
    perform te_v8.check_write(tg_table_name='game_saves');
  end if;
  return null;
end $$;
create or replace trigger te8_save_guard before insert or update or delete or truncate on public.game_saves
  for each statement execute function te_v8.guard();
create or replace trigger te8_report_guard before insert or update or delete or truncate on public.feedback_reports
  for each statement execute function te_v8.guard();
create or replace trigger te8_message_guard before insert or update or delete or truncate on public.feedback_messages
  for each statement execute function te_v8.guard();

create or replace function te_v8.claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid := te_v8.auth_id();
  l te_v8.leases;
  snap jsonb;
begin
  if uid is null or sid is null then raise insufficient_privilege; end if;
  update te_v8.leases set epoch=epoch+1, auth_id=sid, token=gen_random_uuid(),
    feedback_id=gen_random_uuid(), last_seq=0, expires_at=clock_timestamp()+interval '90 seconds'
    where user_id=uid returning * into l;
  if not found then return jsonb_build_object('mode','rest'); end if;
  select save_data into snap from public.game_saves where user_id=uid;
  if found and jsonb_typeof(snap) is distinct from 'object' then
    raise exception 'Invalid settlement snapshot';
  end if;
  return jsonb_build_object('ok',true,'epoch',l.epoch,'token',l.token,'feedback_id',l.feedback_id,
    'user_id',uid,'admin',coalesce(auth.jwt()#>>'{app_metadata,role}'='admin',false),'save_data',snap);
end $$;

-- Reload is a compare-and-claim, not a fresh entry. Keep the row locked
-- until claim has rotated it, including when pagehide already sent close.
create or replace function te_v8.resume(p_epoch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid := te_v8.auth_id();
begin
  if uid is null or sid is null then raise insufficient_privilege; end if;
  perform 1 from te_v8.leases
    where user_id=uid and auth_id=sid and epoch=p_epoch and epoch>0 for update;
  if not found then return jsonb_build_object('ok',false,'reason','stale'); end if;
  return te_v8.claim();
end $$;

-- Match restoreGame(initialLoad): the nested era wins, not the materialized index
-- or an inferred era from the presence of a particular sprite.
create or replace function te_v8.valid_save(old_save jsonb, s jsonb) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select coalesce(
    s @> '{"v":1}' and jsonb_typeof(s->'state')='object'
    and s->'era' in ('1'::jsonb,'2'::jsonb,'3'::jsonb)
    and s->'era'=s#>'{state,era}'
    and s->'era'=coalesce(old_save#>>'{state,era}',old_save->>'era','1')::jsonb
    and s#>'{state,incomeMult}'=coalesce(nullif(old_save#>'{state,incomeMult}','null'::jsonb),'1'::jsonb)
    and (old_save#>'{state,era1Completed}' is distinct from 'true'::jsonb
      or s#>'{state,era1Completed}'='true'::jsonb)
    and (s->>'era'<>'1' or (
      coalesce(s#>>'{state,hqUpgraded}','false')='false'
      and not coalesce((s#>'{state,techs}') ?| array['steam_cylinder','narrow_gauge','pulp_cooking',
        'sleeper_treat','steam_crane','sanitary_cut','transcontinental'],false)
      and not exists (select from jsonb_array_elements(case when jsonb_typeof(s->'buildings')='array'
        then s->'buildings' else '[]' end) b where b->>'type' in ('tenement','boiler','steam_mill',
        'steam_nursery','rail','pulp_mill','rail_station','repair_depot','water_tower'))))
    and jsonb_typeof(s->'buildings')='array' and jsonb_typeof(s->'workers')='array'
    and jsonb_typeof(s->'tiles')='array' and jsonb_typeof(s->'quests')='object'
    and jsonb_typeof(s#>'{fog,owned}')='array' and s->>'step' ~ '^[0-9]{1,5}$', false)
$$;

create or replace function te_v8.command(p_op text,p_epoch bigint,p_token uuid,p_seq bigint,p_save jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid := te_v8.auth_id();
  l te_v8.leases;
  ts timestamptz;
  prev jsonb;
  uname text := coalesce(auth.jwt()#>>'{app_metadata,username}',split_part(auth.jwt()->>'email','@',1));
begin
  if uid is null or sid is null then return jsonb_build_object('ok',false,'reason','revoked'); end if;
  select * into l from te_v8.leases where user_id=uid for update;
  ts := clock_timestamp();
  if not found or l.epoch=0 or l.epoch is distinct from p_epoch or l.token is distinct from p_token then
    return jsonb_build_object('ok',false,'reason','stale');
  end if;
  if l.expires_at <= ts then return jsonb_build_object('ok',false,'reason','expired'); end if;
  if p_op is null or p_op not in ('heartbeat','save','close','reset')
    or (p_op <> 'reset' and sid <> l.auth_id)
    or (p_op <> 'heartbeat' and (p_seq is null or p_seq <= l.last_seq))
    or (p_op = 'save' and p_save is null)
    or (p_op in ('heartbeat','reset') and p_save is not null) then
    return jsonb_build_object('ok',false,'reason','invalid');
  end if;
  if p_op='reset' then
    if sid=l.auth_id or not exists (
      select from jsonb_array_elements(auth.jwt()->'amr') m
      where m->>'method'='password' and to_timestamp((m->>'timestamp')::bigint)
        between ts-interval '120 seconds' and ts+interval '5 seconds'
    ) then return jsonb_build_object('ok',false,'reason','password'); end if;
    delete from public.game_saves where user_id=uid;
  elsif p_save is not null then
    select save_data into prev from public.game_saves where user_id=uid;
    if not te_v8.valid_save(prev,p_save) then
      return jsonb_build_object('ok',false,'reason','invalid');
    end if;
    insert into public.game_saves (user_id,username,save_data,era,step,updated_at)
      values (uid,uname,p_save,(p_save->>'era')::integer,(p_save->>'step')::integer+1,ts)
    on conflict (user_id) do update set username=excluded.username,save_data=excluded.save_data,
      era=excluded.era,step=excluded.step,updated_at=excluded.updated_at;
  end if;
  update te_v8.leases set
    last_seq=case when p_op='heartbeat' then last_seq else p_seq end,
    expires_at=case when p_op in ('close','reset') then ts else ts+interval '90 seconds' end
    where user_id=uid;
  return jsonb_build_object('ok',true);
end $$;

-- Only invoker wrappers are exposed by the Data API.
create or replace function public.te8_claim() returns jsonb
language sql volatile security invoker set search_path = '' as $$select te_v8.claim()$$;
create or replace function public.te8_resume(p_epoch bigint) returns jsonb
language sql volatile security invoker set search_path = '' as $$select te_v8.resume(p_epoch)$$;
create or replace function public.te8_session(p_op text,p_epoch bigint,p_token uuid,p_seq bigint,p_save jsonb)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select te_v8.command(p_op,p_epoch,p_token,p_seq,p_save)
$$;
revoke all on all functions in schema te_v8 from public,anon,authenticated;
revoke all on function public.te8_claim(),public.te8_resume(bigint),public.te8_session(text,bigint,uuid,bigint,jsonb) from public,anon,authenticated;
grant usage on schema te_v8 to authenticated;
grant execute on function te_v8.claim(),te_v8.resume(bigint),te_v8.command(text,bigint,uuid,bigint,jsonb),te_v8.check_write(boolean),
  public.te8_claim(),public.te8_resume(bigint),public.te8_session(text,bigint,uuid,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
