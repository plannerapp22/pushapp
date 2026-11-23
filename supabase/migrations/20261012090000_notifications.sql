-- Server-side notifications. Four kinds only, plus chat mute:
--   1 a new push for you   2 a Yes on your push (organiser)   3 a new chat message   4 edit or cancel
-- Triggers write rows to notification_outbox; the send-notifications edge function delivers them
-- through Expo's push service. Mutes apply to chat messages.

create extension if not exists pg_net with schema extensions;

create table public.chat_mutes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  push_id uuid not null references public.pushes(id) on delete cascade,
  primary key (user_id, push_id)
);
alter table public.chat_mutes enable row level security;
create policy "mutes: own read" on public.chat_mutes for select to authenticated using (user_id = auth.uid());
create policy "mutes: own insert" on public.chat_mutes for insert to authenticated
  with check (user_id = auth.uid() and public.is_chat_member(push_id));
create policy "mutes: own delete" on public.chat_mutes for delete to authenticated using (user_id = auth.uid());

create table public.notification_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  error text
);
create index notification_outbox_unsent on public.notification_outbox (id) where sent_at is null;
alter table public.notification_outbox enable row level security;  -- no policies: server only

-- Per-environment settings the database needs to reach the edge function. Set by an admin, not in git:
--   insert into app_config values ('notify_url', 'https://<ref>.supabase.co/functions/v1/send-notifications'),
--                                 ('service_key', '<service role key>');
create table public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;

create or replace function public.enqueue_notification(p_users uuid[], p_title text, p_body text, p_data jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.notification_outbox (user_id, title, body, data)
  select u, left(p_title, 80), left(p_body, 160), p_data from unnest(p_users) u;
$$;
revoke all on function public.enqueue_notification(uuid[], text, text, jsonb) from public, anon, authenticated;

-- Wake the edge function whenever something is queued (skipped when not configured, e.g. in tests).
create or replace function public.dispatch_outbox()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_key text;
begin
  select value into v_url from public.app_config where key = 'notify_url';
  select value into v_key from public.app_config where key = 'service_key';
  if v_url is not null and v_key is not null then
    perform net.http_post(v_url, jsonb_build_object('id', new.id),
      headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || v_key));
  end if;
  return new;
end $$;
create trigger outbox_dispatch after insert on public.notification_outbox
  for each row execute function public.dispatch_outbox();

-- 1. A new push for you
create or replace function public.notify_new_recipient()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_q text; v_name text;
begin
  select p.question, coalesce(nullif(pr.display_name, ''), 'someone') into v_q, v_name
    from public.pushes p join public.profiles pr on pr.id = p.creator_id where p.id = new.push_id;
  perform public.enqueue_notification(array[new.recipient_id], 'new push.', v_name || ': ' || v_q, jsonb_build_object('pushId', new.push_id));
  return new;
end $$;
create trigger push_recipients_notify_new after insert on public.push_recipients
  for each row execute function public.notify_new_recipient();

-- 2. A Yes on your push (app answers)
create or replace function public.notify_yes_app()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_q text; v_creator uuid; v_name text;
begin
  if new.response is true and old.response is distinct from true then
    select question, creator_id into v_q, v_creator from public.pushes where id = new.push_id;
    select coalesce(nullif(display_name, ''), 'someone') into v_name from public.profiles where id = new.recipient_id;
    perform public.enqueue_notification(array[v_creator], v_name || ' is in', v_q, jsonb_build_object('pushId', new.push_id));
  end if;
  return new;
end $$;
create trigger push_recipients_notify_yes after update of response on public.push_recipients
  for each row execute function public.notify_yes_app();

-- 2b. A Yes from the web link
create or replace function public.notify_yes_web()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_q text; v_creator uuid;
begin
  if new.response is true and (tg_op = 'INSERT' or old.response is distinct from true) then
    select question, creator_id into v_q, v_creator from public.pushes where id = new.push_id;
    perform public.enqueue_notification(array[v_creator], new.name || ' is in', v_q, jsonb_build_object('pushId', new.push_id));
  end if;
  return new;
end $$;
create trigger web_responses_notify_yes after insert or update of response on public.web_responses
  for each row execute function public.notify_yes_web();

-- 3. A new chat message (not from you, not muted)
create or replace function public.notify_chat_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_users uuid[]; v_name text;
begin
  if new.kind <> 'user' then return new; end if;
  select coalesce(nullif(display_name, ''), 'someone') into v_name from public.profiles where id = new.sender_id;
  select array_agg(u) into v_users from (
    select creator_id as u from public.pushes where id = new.push_id
    union select recipient_id from public.push_recipients where push_id = new.push_id and response = true) m
  where u <> new.sender_id
    and not exists (select 1 from public.chat_mutes c where c.user_id = m.u and c.push_id = new.push_id);
  if v_users is not null then
    perform public.enqueue_notification(v_users, v_name, new.content, jsonb_build_object('pushId', new.push_id, 'chat', true));
  end if;
  return new;
end $$;
create trigger messages_notify after insert on public.messages
  for each row execute function public.notify_chat_message();

-- 4. Edit or cancel: tell the people who said Yes
create or replace function public.notify_push_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_users uuid[]; v_title text;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then v_title := 'push cancelled';
  elsif new.event_at is distinct from old.event_at or new.place is distinct from old.place then v_title := 'plans changed';
  else return new; end if;
  select array_agg(recipient_id) into v_users from public.push_recipients where push_id = new.id and response = true;
  if v_users is not null then
    perform public.enqueue_notification(v_users, v_title, new.question, jsonb_build_object('pushId', new.id));
  end if;
  return new;
end $$;
create trigger pushes_notify_changed after update on public.pushes
  for each row execute function public.notify_push_changed();
