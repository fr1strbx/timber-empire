-- Run once, as the migration owner, in a maintenance window. See backend/README.md.
-- This is a barrier for older clients. It does not rewrite existing saves or policies.
begin;
set local lock_timeout = '5s';

do $$
begin
  if exists (select from pg_class where oid in ('public.game_saves'::regclass,
    'public.feedback_reports'::regclass, 'public.feedback_messages'::regclass) and not relrowsecurity) then
    raise exception 'Expected RLS on saves and feedback. Stop and audit existing schema.';
  end if;
  perform user_id, username, save_data, era, step, updated_at from public.game_saves limit 0;
  perform id, user_id from auth.sessions limit 0;
end $$;

create schema te_v5;
revoke all on schema te_v5 from public, anon, authenticated;
create table te_v5.leases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  auth_id uuid not null,
  epoch bigint not null,
  token uuid not null,
  feedback_id uuid not null,
  last_seq bigint not null,
  expires_at timestamptz not null
);
alter table te_v5.leases enable row level security;
revoke all on te_v5.leases from public, anon, authenticated;

-- Keep original grants and policies intact for rollback. Fenced RPCs run as
-- the migration owner. Raw PostgREST DML (including upsert) must fail closed.
create function te_v5.block_direct_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated', 'authenticator') then
    raise exception 'Use te_session' using errcode = '42501';
  end if;
  return null;
end $$;
create trigger te_v5_save_guard before insert or update or delete or truncate on public.game_saves
  for each statement execute function te_v5.block_direct_write();

create function te_v5.live_auth() returns uuid
language sql stable security invoker set search_path = '' as $$
  select s.id from auth.sessions s
  where s.user_id = auth.uid() and s.id::text = auth.jwt()->>'session_id'
$$;

-- Protect old industrial settlements even if only nested save fields carry
-- the era. Do not reset them or accept a downgraded replacement.
create function te_v5.industrial(s jsonb) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select coalesce(s->>'era','1') <> '1'
    or coalesce(s#>>'{state,era}','1') <> '1'
    or coalesce(s#>>'{state,incomeMult}','1') <> '1'
    or coalesce(s#>>'{state,hqUpgraded}','false') <> 'false'
    or coalesce((s#>'{state,techs}') ?| array['steam_cylinder','narrow_gauge','pulp_cooking',
      'sleeper_treat','steam_crane','sanitary_cut','transcontinental'],false)
    or exists (
      select from jsonb_array_elements(case when jsonb_typeof(s->'buildings')='array' then s->'buildings' else '[]' end) b
      where b->>'type' in ('tenement','boiler','steam_mill','steam_nursery','rail',
        'pulp_mill','rail_station','repair_depot','water_tower')
    )
$$;

-- One row lock is shared by acquire, save, close, heartbeat and reset.
-- No snapshot supplied by the caller can be written by a claim.
create function public.te_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid := te_v5.live_auth();
  l te_v5.leases;
  snap jsonb;
  legacy boolean;
begin
  if uid is null or sid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  insert into te_v5.leases as a values
    (uid, sid, 1, gen_random_uuid(), gen_random_uuid(), 0, clock_timestamp()+interval '90 seconds')
  on conflict (user_id) do update set
    auth_id=sid, epoch=a.epoch+1, token=excluded.token, feedback_id=excluded.feedback_id,
    last_seq=0, expires_at=clock_timestamp()+interval '90 seconds'
  returning * into l;
  select save_data, (era > 1 or te_v5.industrial(save_data)) into snap, legacy
    from public.game_saves where user_id=uid;
  if found and (snap is null or jsonb_typeof(snap) <> 'object') then
    raise exception 'Cannot restore this save';
  end if;
  return jsonb_build_object('ok',true,'epoch',l.epoch,'token',l.token,'feedback_id',l.feedback_id,
    'user_id',uid,'username',coalesce(auth.jwt()#>>'{app_metadata,username}',split_part(auth.jwt()->>'email','@',1)),
    'admin',coalesce(auth.jwt()#>>'{app_metadata,role}'='admin',false),
    'save_data',snap,'legacy',coalesce(legacy,false));
end $$;

create function public.te_session(p_op text,p_epoch bigint,p_token uuid,p_seq bigint,p_save jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid := te_v5.live_auth();
  l te_v5.leases;
  ts timestamptz;
  uname text := coalesce(auth.jwt()#>>'{app_metadata,username}',split_part(auth.jwt()->>'email','@',1));
begin
  if sid is null then return jsonb_build_object('ok',false,'reason','revoked'); end if;
  select * into l from te_v5.leases where user_id=uid for update;
  ts := clock_timestamp();
  if not found or l.epoch is distinct from p_epoch or l.token is distinct from p_token then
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
  if p_op='reset' or p_save is not null then
    if exists (select from public.game_saves where user_id=uid and
      (era>1 or te_v5.industrial(save_data))) then
      return jsonb_build_object('ok',false,'reason','legacy');
    end if;
    if p_op='reset' then
      -- Existing lease AND fresh, distinct password reauthentication for this uid.
      if sid=l.auth_id or not exists (
        select from jsonb_array_elements(auth.jwt()->'amr') m
        where m->>'method'='password' and to_timestamp((m->>'timestamp')::bigint)
          between ts-interval '120 seconds' and ts+interval '5 seconds'
      ) then return jsonb_build_object('ok',false,'reason','password'); end if;
      delete from public.game_saves where user_id=uid;
    else
      if te_v5.industrial(p_save) or exists (
        select from public.game_saves where user_id=uid and save_data#>'{state,era1Completed}'='true'::jsonb
          and p_save#>'{state,era1Completed}' is distinct from 'true'::jsonb
      ) or not coalesce(p_save @> '{"v":1,"era":1,"state":{"era":1,"incomeMult":1}}'::jsonb
        and jsonb_typeof(p_save->'buildings')='array' and jsonb_typeof(p_save->'workers')='array'
        and jsonb_typeof(p_save->'tiles')='array' and jsonb_typeof(p_save->'quests')='object'
        and jsonb_typeof(p_save#>'{fog,owned}')='array' and p_save->>'step' ~ '^[0-9]{1,5}$',false) then
        return jsonb_build_object('ok',false,'reason','invalid');
      end if;
      insert into public.game_saves (user_id,username,save_data,era,step,updated_at)
        values (uid,uname,p_save,1,(p_save->>'step')::integer+1,ts)
      on conflict (user_id) do update set username=excluded.username,save_data=excluded.save_data,
        era=excluded.era,step=excluded.step,updated_at=excluded.updated_at;
    end if;
  end if;
  update te_v5.leases set
    last_seq=case when p_op='heartbeat' then l.last_seq else p_seq end,
    expires_at=case when p_op in ('close','reset') then ts else ts+interval '90 seconds' end
    where user_id=uid;
  return jsonb_build_object('ok',true);
end $$;

-- Additional barrier for feedback/chat writes. A separate disposable proof in
-- PostgREST's allowed client header is never accepted by the gameplay RPC.
create function te_v5.guard_feedback() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  h text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-client-info';
  l te_v5.leases;
begin
  if current_setting('role',true) in ('anon','authenticated','authenticator') then
    select * into l from te_v5.leases where user_id=auth.uid() for share;
    if tg_op='TRUNCATE' or not found or h is distinct from ('te-v5/'||l.feedback_id)
       or l.auth_id is distinct from te_v5.live_auth() or l.expires_at<=clock_timestamp() then
      raise exception 'Inactive game session' using errcode='42501';
    end if;
  end if;
  return null;
end $$;
create trigger te_v5_feedback_guard before insert or update or delete or truncate on public.feedback_reports
  for each statement execute function te_v5.guard_feedback();
create trigger te_v5_message_guard before insert or update or delete or truncate on public.feedback_messages
  for each statement execute function te_v5.guard_feedback();

revoke all on all functions in schema te_v5 from public,anon,authenticated;
revoke all on function public.te_claim(), public.te_session(text,bigint,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.te_claim(), public.te_session(text,bigint,uuid,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
