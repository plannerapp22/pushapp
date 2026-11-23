-- Block and report (App Store requirement).
-- If I block someone: I no longer see their messages or pushes, they are left out of the lists
-- of who is going, they cannot be invited by me or invite me, and they cannot notify me.

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy "blocks: own read" on public.blocks for select to authenticated using (blocker_id = auth.uid());
create policy "blocks: own insert" on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy "blocks: own delete" on public.blocks for delete to authenticated using (blocker_id = auth.uid());

-- Reports are write-only for users; only the service role (Ben, via the dashboard) can read them.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  check (reporter_id <> target_user_id)
);
alter table public.reports enable row level security;
create policy "reports: own insert" on public.reports for insert to authenticated with check (reporter_id = auth.uid());

create or replace function public.i_blocked(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where blocker_id = auth.uid() and blocked_id = p_user);
$$;
create or replace function public.blocked_either_way(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks
                 where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a));
$$;
revoke all on function public.i_blocked(uuid), public.blocked_either_way(uuid, uuid) from public, anon;
grant execute on function public.i_blocked(uuid), public.blocked_either_way(uuid, uuid) to authenticated;

-- pushes from someone I blocked disappear
drop policy "pushes: creator or invitee read" on public.pushes;
create policy "pushes: creator or invitee read" on public.pushes for select to authenticated
  using ((creator_id = auth.uid() or public.is_push_invitee(id)) and not public.i_blocked(creator_id));

-- their messages disappear
drop policy "messages: members read" on public.messages;
create policy "messages: members read" on public.messages for select to authenticated
  using (public.is_chat_member(push_id) and not public.i_blocked(sender_id));

-- cannot invite someone who blocked me or whom I blocked
drop policy "recipients: creator insert unanswered" on public.push_recipients;
create policy "recipients: creator insert unanswered" on public.push_recipients for insert to authenticated
  with check (public.is_push_creator(push_id) and recipient_id <> auth.uid()
              and response is null and responded_at is null
              and not public.blocked_either_way(auth.uid(), recipient_id));

-- left out of who-is-going lists
create or replace function public.get_push_responses(p_push uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_is_creator boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  v_is_creator := public.is_push_creator(p_push);
  if not v_is_creator and not public.is_push_invitee(p_push) then raise exception 'not_invited'; end if;

  return jsonb_build_object(
    'going', public.push_going_count(p_push),
    'yes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.at) from (
        select p.id, coalesce(nullif(p.display_name, ''), 'someone') as name, r.responded_at as at
          from public.push_recipients r join public.profiles p on p.id = r.recipient_id
          where r.push_id = p_push and r.response = true and not public.i_blocked(p.id)
        union all
        select w.id, w.name, w.created_at from public.web_responses w
          where w.push_id = p_push and w.response = true and w.claimed_by is null) x), '[]'::jsonb),
    'no', case when v_is_creator then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.at) from (
        select p.id, coalesce(nullif(p.display_name, ''), 'someone') as name, r.responded_at as at
          from public.push_recipients r join public.profiles p on p.id = r.recipient_id
          where r.push_id = p_push and r.response = false and not public.i_blocked(p.id)
        union all
        select w.id, w.name, w.created_at from public.web_responses w
          where w.push_id = p_push and w.response = false and w.claimed_by is null) x), '[]'::jsonb)
         else null end,
    'pending', (select count(*)::int from public.push_recipients where push_id = p_push and response is null));
end;
$$;

-- a blocker is not notified by the person they blocked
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
    and not exists (select 1 from public.chat_mutes c where c.user_id = m.u and c.push_id = new.push_id)
    and not exists (select 1 from public.blocks b where b.blocker_id = m.u and b.blocked_id = new.sender_id);
  if v_users is not null then
    perform public.enqueue_notification(v_users, v_name, new.content, jsonb_build_object('pushId', new.push_id, 'chat', true));
  end if;
  return new;
end $$;

create or replace function public.notify_yes_app()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_q text; v_creator uuid; v_name text;
begin
  if new.response is true and old.response is distinct from true then
    select question, creator_id into v_q, v_creator from public.pushes where id = new.push_id;
    if exists (select 1 from public.blocks where blocker_id = v_creator and blocked_id = new.recipient_id) then return new; end if;
    select coalesce(nullif(display_name, ''), 'someone') into v_name from public.profiles where id = new.recipient_id;
    perform public.enqueue_notification(array[v_creator], v_name || ' is in', v_q, jsonb_build_object('pushId', new.push_id));
  end if;
  return new;
end $$;
