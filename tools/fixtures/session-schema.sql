-- Local synthetic fixture only. Normalized application metadata, without records or Auth DDL.
create table public.feedback_messages (
  id uuid not null default gen_random_uuid(),
  report_id uuid not null,
  sender_id uuid not null,
  sender_username text not null,
  sender_role text not null,
  body text not null,
  read_by_tester boolean not null default false,
  read_by_admin boolean not null default false,
  created_at timestamp with time zone not null default now()
);
alter table public.feedback_messages enable row level security;
create table public.feedback_reports (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  username text not null,
  title text not null,
  description text not null,
  attachments jsonb not null default '[]'::jsonb,
  game_context jsonb,
  status text not null default 'new'::text,
  created_at timestamp with time zone not null default now()
);
alter table public.feedback_reports enable row level security;
create table public.game_saves (
  user_id uuid not null,
  username text not null,
  save_data jsonb not null,
  era integer not null default 1,
  step integer not null default 0,
  updated_at timestamp with time zone not null default now()
);
alter table public.game_saves enable row level security;
create table public.profiles (
  id uuid not null,
  username text not null,
  role text not null,
  created_at timestamp with time zone not null default now()
);
alter table public.profiles enable row level security;
alter table public.feedback_messages add CHECK (((length(btrim(body)) > 0) AND (length(body) <= 4000)));
alter table public.feedback_messages add PRIMARY KEY (id);
alter table public.feedback_messages add CHECK ((sender_role = ANY (ARRAY['admin'::text, 'tester'::text])));
alter table public.feedback_reports add PRIMARY KEY (id);
alter table public.feedback_reports add CHECK ((status = ANY (ARRAY['new'::text, 'in_progress'::text, 'resolved'::text])));
alter table public.game_saves add PRIMARY KEY (user_id);
alter table public.profiles add PRIMARY KEY (id);
alter table public.profiles add CHECK ((role = ANY (ARRAY['admin'::text, 'tester'::text])));
alter table public.profiles add UNIQUE (username);
alter table public.feedback_messages add FOREIGN KEY (report_id) REFERENCES feedback_reports(id) ON DELETE CASCADE;
alter table public.feedback_messages add FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.feedback_reports add FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.game_saves add FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.profiles add FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
create policy fm_delete_admin on public.feedback_messages for DELETE to authenticated
  using ((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text));
create policy fm_insert on public.feedback_messages for INSERT to authenticated
   with check (((sender_id = ( SELECT auth.uid() AS uid)) AND (((sender_role = 'admin'::text) AND (((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text)) OR ((sender_role = 'tester'::text) AND (EXISTS ( SELECT 1
   FROM feedback_reports r
  WHERE ((r.id = feedback_messages.report_id) AND (r.user_id = ( SELECT auth.uid() AS uid)))))))));
create policy fm_select on public.feedback_messages for SELECT to authenticated
  using (((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text) OR (EXISTS ( SELECT 1
   FROM feedback_reports r
  WHERE ((r.id = feedback_messages.report_id) AND (r.user_id = ( SELECT auth.uid() AS uid)))))));
create policy fm_update on public.feedback_messages for UPDATE to authenticated
  using (((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text) OR (EXISTS ( SELECT 1
   FROM feedback_reports r
  WHERE ((r.id = feedback_messages.report_id) AND (r.user_id = ( SELECT auth.uid() AS uid))))))) with check (((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text) OR (EXISTS ( SELECT 1
   FROM feedback_reports r
  WHERE ((r.id = feedback_messages.report_id) AND (r.user_id = ( SELECT auth.uid() AS uid)))))));
create policy feedback_delete_admin on public.feedback_reports for DELETE to authenticated
  using ((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text));
create policy feedback_insert_own on public.feedback_reports for INSERT to authenticated
   with check ((( SELECT auth.uid() AS uid) = user_id));
create policy feedback_select_own_or_admin on public.feedback_reports for SELECT to authenticated
  using (((( SELECT auth.uid() AS uid) = user_id) OR (((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text)));
create policy feedback_update_admin on public.feedback_reports for UPDATE to authenticated
  using ((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text)) with check ((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text));
create policy game_saves_delete_own on public.game_saves for DELETE to authenticated
  using ((( SELECT auth.uid() AS uid) = user_id));
create policy game_saves_insert_own on public.game_saves for INSERT to authenticated
   with check ((( SELECT auth.uid() AS uid) = user_id));
create policy game_saves_select_own_or_admin on public.game_saves for SELECT to authenticated
  using (((( SELECT auth.uid() AS uid) = user_id) OR (((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text)));
create policy game_saves_update_own on public.game_saves for UPDATE to authenticated
  using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy profiles_select_own_or_admin on public.profiles for SELECT to authenticated
  using (((( SELECT auth.uid() AS uid) = id) OR (((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text)));
grant INSERT,SELECT,DELETE,TRUNCATE,REFERENCES,TRIGGER on public.feedback_messages to authenticated;
grant INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER on public.feedback_reports to authenticated;
grant INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER on public.game_saves to authenticated;
grant SELECT,TRUNCATE,REFERENCES,TRIGGER on public.profiles to authenticated;
grant TRUNCATE,TRIGGER,REFERENCES on public.feedback_messages to service_role;
grant TRUNCATE,REFERENCES,TRIGGER on public.feedback_reports to service_role;
grant TRUNCATE,REFERENCES,TRIGGER on public.game_saves to service_role;
grant TRUNCATE,TRIGGER,REFERENCES on public.profiles to service_role;
grant update (read_by_tester) on public.feedback_messages to authenticated;
grant update (read_by_admin) on public.feedback_messages to authenticated;
CREATE INDEX feedback_reports_created_at_idx ON public.feedback_reports USING btree (created_at DESC);
CREATE INDEX feedback_reports_user_id_idx ON public.feedback_reports USING btree (user_id);
CREATE INDEX feedback_messages_report_created_idx ON public.feedback_messages USING btree (report_id, created_at);
CREATE INDEX feedback_messages_sender_id_idx ON public.feedback_messages USING btree (sender_id);
