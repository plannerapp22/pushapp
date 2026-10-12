-- Push: upgrade the LIVE project from the baseline schema to the current one.
-- Run once, in the Supabase SQL editor. All-or-nothing: if anything fails, nothing changes.
begin;

-- ===== make sure new sign-ups get a profile (the live trigger was not visible to my earlier check) =====
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== 20261012010000_contact_matching.sql =====
-- Hashed contact matching. The device sends SHA-256 hashes of E.164 numbers;
-- the server returns matches and stores nothing about non-matches.

alter table public.profiles add column phone_hash text;

create or replace function public.set_phone_hash()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Supabase Auth stores phones without '+'; hash the E.164 form including '+'.
  new.phone_hash := encode(sha256(convert_to('+' || ltrim(new.phone, '+'), 'UTF8')), 'hex');
  return new;
end;
$$;

create trigger profiles_set_phone_hash
  before insert or update of phone on public.profiles
  for each row execute function public.set_phone_hash();

update public.profiles set phone = phone;  -- backfill existing rows via the trigger

alter table public.profiles alter column phone_hash set not null;
create unique index profiles_phone_hash_key on public.profiles (phone_hash);

-- Rate-limit log: who looked up and how many hashes. Never the hashes themselves.
create table public.contact_lookups (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  hash_count integer not null,
  created_at timestamptz not null default now()
);
create index contact_lookups_user_time on public.contact_lookups (user_id, created_at desc);
alter table public.contact_lookups enable row level security;  -- no policies: only the function touches it

create or replace function public.match_contacts(p_hashes text[])
returns table (id uuid, display_name text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  max_hashes constant int := 1000;
  max_calls_per_hour constant int := 10;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if coalesce(array_length(p_hashes, 1), 0) > max_hashes then
    raise exception 'too_many_hashes';
  end if;
  if (select count(*) from public.contact_lookups
        where user_id = v_me and created_at > now() - interval '1 hour') >= max_calls_per_hour then
    raise exception 'rate_limited';
  end if;

  insert into public.contact_lookups (user_id, hash_count)
  values (v_me, coalesce(array_length(p_hashes, 1), 0));

  return query
    select p.id, p.display_name
    from public.profiles p
    where p.phone_hash = any (p_hashes) and p.id <> v_me;
end;
$$;

revoke all on function public.match_contacts(text[]) from public, anon;
grant execute on function public.match_contacts(text[]) to authenticated;

-- ===== 20261012020000_push_schema_and_rls.sql =====
-- Push schema: required respond-by time, event time, place, cap, share token, status.
-- Also rewrites RLS: removes the policy recursion, the profile phone-number leak and
-- the ability to re-point or forge recipient rows (see docs/rls-audit.md).

-- ── pushes columns ─────────────────────────────────────────────────────────
update public.pushes set expires_at = created_at + interval '24 hours' where expires_at is null;

alter table public.pushes
  alter column expires_at set not null,
  add column event_at timestamptz,
  add column place text check (place is null or char_length(place) <= 200),
  add column status text not null default 'active' check (status in ('active', 'cancelled')),
  add column share_token text not null
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  add column chat_started_at timestamptz,
  add constraint pushes_cap_check check (cap is null or cap >= 2),   -- includes the organiser
  add constraint pushes_expires_after_created check (expires_at > created_at),
  add constraint pushes_share_token_len check (char_length(share_token) >= 24);

update public.pushes set chat_started_at = created_at where chat_started;
create unique index pushes_share_token_key on public.pushes (share_token);
create index pushes_creator_idx on public.pushes (creator_id);
create index push_recipients_recipient_idx on public.push_recipients (recipient_id);
create index messages_push_time_idx on public.messages (push_id, created_at);

-- ── helper functions (security definer = no RLS recursion) ─────────────────
create or replace function public.is_push_creator(p_push uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pushes where id = p_push and creator_id = auth.uid());
$$;

create or replace function public.is_push_invitee(p_push uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.push_recipients
                 where push_id = p_push and recipient_id = auth.uid());
$$;

-- chat members: the organiser and anyone who answered Yes
create or replace function public.is_chat_member(p_push uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_push_creator(p_push) or exists (
    select 1 from public.push_recipients
    where push_id = p_push and recipient_id = auth.uid() and response = true);
$$;

-- true when the signed-in user and p_other are on at least one push together
create or replace function public.shares_push_with(p_other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with mine as (
    select id as push_id from public.pushes where creator_id = auth.uid()
    union select push_id from public.push_recipients where recipient_id = auth.uid()),
  theirs as (
    select id as push_id from public.pushes where creator_id = p_other
    union select push_id from public.push_recipients where recipient_id = p_other)
  select exists (select 1 from mine join theirs using (push_id));
$$;

revoke all on function public.is_push_creator(uuid), public.is_push_invitee(uuid),
  public.is_chat_member(uuid), public.shares_push_with(uuid) from public, anon;
grant execute on function public.is_push_creator(uuid), public.is_push_invitee(uuid),
  public.is_chat_member(uuid), public.shares_push_with(uuid) to authenticated;

-- ── replace every policy ───────────────────────────────────────────────────
drop policy "profiles: read all" on public.profiles;
drop policy "profiles: update own" on public.profiles;
drop policy "pushes: recipient read" on public.pushes;
drop policy "pushes: creator full" on public.pushes;
drop policy "recipients: respond own" on public.push_recipients;
drop policy "recipients: creator read" on public.push_recipients;
drop policy "recipients: creator insert" on public.push_recipients;
drop policy "messages: participants insert" on public.messages;
drop policy "messages: participants read" on public.messages;

create policy "profiles: read self or co-participants" on public.profiles
  for select to authenticated using (id = auth.uid() or public.shares_push_with(id));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "pushes: creator or invitee read" on public.pushes
  for select to authenticated
  using (creator_id = auth.uid() or public.is_push_invitee(id));
create policy "pushes: creator insert" on public.pushes
  for insert to authenticated with check (creator_id = auth.uid() and status = 'active');
create policy "pushes: creator update" on public.pushes
  for update to authenticated using (creator_id = auth.uid()) with check (creator_id = auth.uid());
create policy "pushes: creator delete" on public.pushes
  for delete to authenticated using (creator_id = auth.uid());

create policy "recipients: own or creator read" on public.push_recipients
  for select to authenticated
  using (recipient_id = auth.uid() or public.is_push_creator(push_id));
create policy "recipients: creator insert unanswered" on public.push_recipients
  for insert to authenticated
  with check (public.is_push_creator(push_id) and recipient_id <> auth.uid()
              and response is null and responded_at is null);
create policy "recipients: respond own" on public.push_recipients
  for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

create policy "messages: members read" on public.messages
  for select to authenticated using (public.is_chat_member(push_id));
create policy "messages: members insert" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_chat_member(push_id));

-- ── guards on columns policies cannot restrict ─────────────────────────────
create or replace function public.guard_profile_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and (new.phone is distinct from old.phone
      or new.phone_hash is distinct from old.phone_hash or new.id is distinct from old.id) then
    raise exception 'profile identity fields are read-only';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

create or replace function public.guard_push_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.question is distinct from old.question or new.creator_id is distinct from old.creator_id
     or new.share_token is distinct from old.share_token or new.created_at is distinct from old.created_at
     or new.cap is distinct from old.cap or new.expires_at is distinct from old.expires_at then
    raise exception 'question, creator, cap, expiry and share link cannot be changed';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'a cancelled push cannot be reopened';
  end if;
  return new;
end $$;
create trigger pushes_guard before update on public.pushes
  for each row execute function public.guard_push_update();

create or replace function public.guard_recipient_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.push_id is distinct from old.push_id or new.recipient_id is distinct from old.recipient_id then
    raise exception 'recipient rows cannot be re-pointed';
  end if;
  return new;
end $$;
create trigger push_recipients_guard before update on public.push_recipients
  for each row execute function public.guard_recipient_update();

-- pin search_path on the sign-up trigger function
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, phone) values (new.id, new.phone)
  on conflict (id) do nothing;
  return new;
end $$;

-- ===== 20261012030000_match_contacts_returns_hash.sql =====
-- Return the matched hash too, so the device can tell which of its contacts are on Push.
drop function public.match_contacts(text[]);

create function public.match_contacts(p_hashes text[])
returns table (id uuid, display_name text, phone_hash text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  max_hashes constant int := 1000;
  max_calls_per_hour constant int := 10;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if coalesce(array_length(p_hashes, 1), 0) > max_hashes then raise exception 'too_many_hashes'; end if;
  if (select count(*) from public.contact_lookups
        where user_id = v_me and created_at > now() - interval '1 hour') >= max_calls_per_hour then
    raise exception 'rate_limited';
  end if;

  insert into public.contact_lookups (user_id, hash_count)
  values (v_me, coalesce(array_length(p_hashes, 1), 0));

  return query
    select p.id, p.display_name, p.phone_hash
    from public.profiles p
    where p.phone_hash = any (p_hashes) and p.id <> v_me;
end;
$$;

revoke all on function public.match_contacts(text[]) from public, anon;
grant execute on function public.match_contacts(text[]) to authenticated;

-- ===== 20261012040000_respond_to_push.sql =====
-- Answering a push goes through one function that enforces cancel, expiry and cap atomically,
-- and opens the chat at the first Yes. Direct updates of answers are no longer allowed.

alter table public.messages
  add column kind text not null default 'user' check (kind in ('user', 'system'));

drop policy "recipients: respond own" on public.push_recipients;

-- Yes count including the organiser. (Web answers join this count in a later step.)
create or replace function public.push_going_count(p_push uuid)
returns integer language sql stable security definer set search_path = public as $$
  select 1 + (select count(*)::int from public.push_recipients
              where push_id = p_push and response = true);
$$;
revoke all on function public.push_going_count(uuid) from public, anon;

create or replace function public.respond_to_push(p_push uuid, p_answer boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_push public.pushes%rowtype;
  v_prev boolean;
  v_name text;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if p_answer is null then raise exception 'invalid_answer'; end if;

  -- Lock the push row: concurrent answers to the same push queue up here, so the cap is exact.
  select * into v_push from public.pushes where id = p_push for update;
  if not found then raise exception 'not_invited'; end if;

  select response into v_prev from public.push_recipients
    where push_id = p_push and recipient_id = v_me;
  if not found then raise exception 'not_invited'; end if;

  if v_push.status = 'cancelled' then raise exception 'cancelled'; end if;
  if v_push.expires_at <= now() then raise exception 'expired'; end if;

  if p_answer and v_prev is distinct from true
     and v_push.cap is not null and public.push_going_count(p_push) >= v_push.cap then
    raise exception 'full';
  end if;

  update public.push_recipients
     set response = p_answer, responded_at = now()
   where push_id = p_push and recipient_id = v_me;

  if p_answer and v_prev is distinct from true then
    if v_push.chat_started_at is null then
      update public.pushes set chat_started_at = now(), chat_started = true where id = p_push;
    end if;
    select coalesce(nullif(display_name, ''), 'someone') into v_name from public.profiles where id = v_me;
    insert into public.messages (push_id, sender_id, content, kind)
    values (p_push, v_me, v_name || ' is in', 'system');
  end if;

  return jsonb_build_object('response', p_answer, 'going', public.push_going_count(p_push));
end;
$$;

revoke all on function public.respond_to_push(uuid, boolean) from public, anon;
grant execute on function public.respond_to_push(uuid, boolean) to authenticated;

-- ===== 20261012050000_push_visibility.sql =====
-- Who can see which answers:
--   everyone invited (and the organiser): names of people who said Yes, pending as a count
--   organiser only: names of people who said No
create or replace function public.get_push_responses(p_push uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_is_creator boolean;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  v_is_creator := public.is_push_creator(p_push);
  if not v_is_creator and not public.is_push_invitee(p_push) then
    raise exception 'not_invited';
  end if;

  return jsonb_build_object(
    'going', public.push_going_count(p_push),
    'yes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.display_name, ''), 'someone'))
                                      order by r.responded_at)
                     from public.push_recipients r join public.profiles p on p.id = r.recipient_id
                     where r.push_id = p_push and r.response = true), '[]'::jsonb),
    'no', case when v_is_creator then
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.display_name, ''), 'someone'))
                                      order by r.responded_at)
                     from public.push_recipients r join public.profiles p on p.id = r.recipient_id
                     where r.push_id = p_push and r.response = false), '[]'::jsonb)
         else null end,
    'pending', (select count(*)::int from public.push_recipients where push_id = p_push and response is null)
  );
end;
$$;

revoke all on function public.get_push_responses(uuid) from public, anon;
grant execute on function public.get_push_responses(uuid) to authenticated;

-- Invitees must not read other people's answer rows directly: the existing policy already limits
-- push_recipients to the caller's own row (or the organiser's view of all rows).

-- ===== 20261012060000_chat_rules.sql =====
-- Chat: text only, bounded length, people can only post normal messages (system messages come
-- from the server), and a cancelled push's chat is read-only.
alter table public.messages
  add constraint messages_content_len check (char_length(btrim(content)) between 1 and 2000);

drop policy "messages: members insert" on public.messages;
create policy "messages: members insert" on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and kind = 'user'
    and public.is_chat_member(push_id)
    and exists (select 1 from public.pushes p where p.id = push_id and p.status = 'active')
  );

-- ===== 20261012070000_edit_cancel_push.sql =====
-- Organiser actions: change time/place, or cancel. Each posts a system message in the chat.
create or replace function public.edit_push(
  p_push uuid, p_event_at timestamptz, p_place text, p_event_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_push public.pushes%rowtype;
  v_place text := nullif(btrim(coalesce(p_place, '')), '');
  v_notes text[] := '{}';
begin
  select * into v_push from public.pushes where id = p_push for update;
  if not found or v_push.creator_id is distinct from auth.uid() then raise exception 'not_organiser'; end if;
  if v_push.status = 'cancelled' then raise exception 'cancelled'; end if;
  if v_place is not null and char_length(v_place) > 200 then raise exception 'place_too_long'; end if;

  if p_event_at is distinct from v_push.event_at then
    v_notes := v_notes || case when p_event_at is null then 'time removed'
      else 'time changed to ' || coalesce(left(p_event_label, 60), to_char(p_event_at at time zone 'Australia/Sydney', 'Dy DD Mon HH12:MI am')) end;
  end if;
  if v_place is distinct from v_push.place then
    v_notes := v_notes || case when v_place is null then 'place removed' else 'place changed to ' || v_place end;
  end if;

  if array_length(v_notes, 1) is null then
    return jsonb_build_object('changed', false);
  end if;

  update public.pushes set event_at = p_event_at, place = v_place where id = p_push;
  insert into public.messages (push_id, sender_id, content, kind)
  values (p_push, v_push.creator_id, 'Update: ' || array_to_string(v_notes, ', '), 'system');
  return jsonb_build_object('changed', true);
end;
$$;

create or replace function public.cancel_push(p_push uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_push public.pushes%rowtype;
begin
  select * into v_push from public.pushes where id = p_push for update;
  if not found or v_push.creator_id is distinct from auth.uid() then raise exception 'not_organiser'; end if;
  if v_push.status = 'cancelled' then return jsonb_build_object('cancelled', true); end if;

  update public.pushes set status = 'cancelled' where id = p_push;
  insert into public.messages (push_id, sender_id, content, kind)
  values (p_push, v_push.creator_id, 'This push was cancelled', 'system');
  return jsonb_build_object('cancelled', true);
end;
$$;

revoke all on function public.edit_push(uuid, timestamptz, text, text), public.cancel_push(uuid) from public, anon;
grant execute on function public.edit_push(uuid, timestamptz, text, text), public.cancel_push(uuid) to authenticated;

-- Organisers go through the functions: no direct edits of the push row any more.
drop policy "pushes: creator update" on public.pushes;

-- ===== 20261012080000_web_responses.sql =====
-- People without the app answer from a link. Their answer is stored here, counted toward the cap,
-- and later attached to their account by claim_web_response() once they sign up.
-- The web functions are callable ONLY by the website's server (service_role), never the public key,
-- so the per-IP limit cannot be bypassed by calling the database directly.

create table public.web_responses (
  id uuid primary key default gen_random_uuid(),
  push_id uuid not null references public.pushes(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  response boolean not null,
  device_id text not null check (char_length(device_id) between 16 and 64),
  claim_token text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  claimed_by uuid references public.profiles(id) on delete set null,
  ip_hash text,
  created_at timestamptz not null default now(),
  unique (push_id, device_id)
);
create index web_responses_ip_idx on public.web_responses (ip_hash, created_at);
alter table public.web_responses enable row level security;  -- no policies: functions only

create table public.claim_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index claim_attempts_user_idx on public.claim_attempts (user_id, created_at desc);
alter table public.claim_attempts enable row level security;

-- Going = organiser + Yes in the app + Yes from the web not yet attached to an account.
create or replace function public.push_going_count(p_push uuid)
returns integer language sql stable security definer set search_path = public as $$
  select 1
    + (select count(*)::int from public.push_recipients where push_id = p_push and response = true)
    + (select count(*)::int from public.web_responses where push_id = p_push and response = true and claimed_by is null);
$$;

-- Public view of a push: nothing but these fields.
create or replace function public.get_push_public(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.pushes%rowtype;
  v_name text;
begin
  select * into p from public.pushes where share_token = p_token;
  if not found then raise exception 'not_found'; end if;
  select split_part(btrim(coalesce(display_name, '')), ' ', 1) into v_name from public.profiles where id = p.creator_id;
  return jsonb_build_object(
    'question', p.question,
    'sender', coalesce(nullif(v_name, ''), 'Someone'),
    'expires_at', p.expires_at,
    'event_at', p.event_at,
    'place', p.place,
    'going', public.push_going_count(p.id),
    'cap', p.cap,
    'status', case when p.status = 'cancelled' then 'cancelled'
                   when p.expires_at <= now() then 'expired'
                   when p.cap is not null and public.push_going_count(p.id) >= p.cap then 'full'
                   else 'open' end);
end;
$$;

create or replace function public.web_respond(
  p_token text, p_name text, p_answer boolean, p_device_id text, p_ip_hash text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.pushes%rowtype;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_prev public.web_responses%rowtype;
  v_token text;
begin
  if p_answer is null then raise exception 'invalid_answer'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'invalid_name'; end if;
  if p_device_id is null or char_length(p_device_id) not between 16 and 64 then raise exception 'invalid_device'; end if;

  select * into p from public.pushes where share_token = p_token for update;
  if not found then raise exception 'not_found'; end if;
  if p.status = 'cancelled' then raise exception 'cancelled'; end if;
  if p.expires_at <= now() then raise exception 'expired'; end if;

  select * into v_prev from public.web_responses where push_id = p.id and device_id = p_device_id;

  if not found then
    if p_ip_hash is not null and (select count(*) from public.web_responses
         where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'rate_limited';
    end if;
    if (select count(*) from public.web_responses where push_id = p.id) >= 200 then
      raise exception 'rate_limited';
    end if;
  end if;

  if p_answer and v_prev.response is distinct from true
     and p.cap is not null and public.push_going_count(p.id) >= p.cap then
    raise exception 'full';
  end if;

  if v_prev.id is null then
    insert into public.web_responses (push_id, name, response, device_id, ip_hash)
    values (p.id, v_name, p_answer, p_device_id, p_ip_hash) returning claim_token into v_token;
  else
    update public.web_responses set name = v_name, response = p_answer where id = v_prev.id
    returning claim_token into v_token;
  end if;

  if p_answer and v_prev.response is distinct from true then
    if p.chat_started_at is null then
      update public.pushes set chat_started_at = now(), chat_started = true where id = p.id;
    end if;
    insert into public.messages (push_id, sender_id, content, kind)
    values (p.id, p.creator_id, v_name || ' is in', 'system');
  end if;

  return jsonb_build_object('claim_token', v_token, 'response', p_answer, 'going', public.push_going_count(p.id));
end;
$$;

-- After sign-up the person enters their code; the web answer becomes a normal answer on their account.
create or replace function public.claim_web_response(p_claim_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  w public.web_responses%rowtype;
  p public.pushes%rowtype;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from public.claim_attempts where user_id = v_me and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited';
  end if;
  insert into public.claim_attempts (user_id) values (v_me);

  select * into w from public.web_responses where claim_token = upper(btrim(p_claim_token));
  if not found then raise exception 'not_found'; end if;
  select * into p from public.pushes where id = w.push_id for update;
  if p.creator_id = v_me then raise exception 'own_push'; end if;
  if w.claimed_by is not null and w.claimed_by <> v_me then raise exception 'already_claimed'; end if;

  if w.claimed_by is null then
    insert into public.push_recipients (push_id, recipient_id, response, responded_at)
    values (w.push_id, v_me, w.response, w.created_at)
    on conflict (push_id, recipient_id) do update
      set response = coalesce(public.push_recipients.response, excluded.response),
          responded_at = coalesce(public.push_recipients.responded_at, excluded.responded_at);
    update public.web_responses set claimed_by = v_me where id = w.id;
    update public.profiles set display_name = w.name where id = v_me and coalesce(display_name, '') = '';
  end if;

  return jsonb_build_object('push_id', w.push_id, 'response', w.response);
end;
$$;

-- Responses list now includes web answers that are not yet attached to an account.
create or replace function public.get_push_responses(p_push uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_is_creator boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  v_is_creator := public.is_push_creator(p_push);
  if not v_is_creator and not public.is_push_invitee(p_push) then raise exception 'not_invited'; end if;

  return jsonb_build_object(
    'going', public.push_going_count(p_push),
    'yes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.at) from (
        select p.id, coalesce(nullif(p.display_name, ''), 'someone') as name, r.responded_at as at
          from public.push_recipients r join public.profiles p on p.id = r.recipient_id
          where r.push_id = p_push and r.response = true
        union all
        select w.id, w.name, w.created_at from public.web_responses w
          where w.push_id = p_push and w.response = true and w.claimed_by is null) x), '[]'::jsonb),
    'no', case when v_is_creator then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.at) from (
        select p.id, coalesce(nullif(p.display_name, ''), 'someone') as name, r.responded_at as at
          from public.push_recipients r join public.profiles p on p.id = r.recipient_id
          where r.push_id = p_push and r.response = false
        union all
        select w.id, w.name, w.created_at from public.web_responses w
          where w.push_id = p_push and w.response = false and w.claimed_by is null) x), '[]'::jsonb)
         else null end,
    'pending', (select count(*)::int from public.push_recipients where push_id = p_push and response is null));
end;
$$;

revoke all on function public.get_push_public(text), public.web_respond(text, text, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.get_push_public(text), public.web_respond(text, text, boolean, text, text)
  to service_role;
revoke all on function public.claim_web_response(text) from public, anon;
grant execute on function public.claim_web_response(text) to authenticated;

-- ===== 20261012090000_notifications.sql =====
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

-- ===== 20261012100000_block_report.sql =====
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

-- ===== 20261012110000_delete_account.sql =====
-- Account deletion (App Store requirement): removes the sign-in user, which cascades to the profile,
-- their pushes (with recipients and chat), their messages, answers, blocks, reports, mutes and
-- notifications. Web answers they had claimed stay as anonymous answers on other people's pushes.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  delete from auth.users where id = v_me;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ===== 20261012120000_events_metrics.sql =====
-- Simple counts in our own database. No third-party analytics, nothing tied to a person:
-- an event is just (name, push, time).
create table public.events (
  id bigint generated always as identity primary key,
  name text not null check (name in ('push_sent', 'answer_yes', 'answer_no', 'link_opened', 'link_answered', 'thread_over_3')),
  push_id uuid references public.pushes(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index events_name_time on public.events (name, created_at);
alter table public.events enable row level security;  -- no policies: server only
revoke all on public.events from anon, authenticated;

create or replace function public.log_event(p_name text, p_push uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.events (name, push_id) values (p_name, p_push);
$$;
revoke all on function public.log_event(text, uuid) from public, anon, authenticated;

create or replace function public.ev_push_sent() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.log_event('push_sent', new.id); return new; end $$;
create trigger pushes_ev after insert on public.pushes for each row execute function public.ev_push_sent();

create or replace function public.ev_answer() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.response is not null and (tg_op = 'INSERT' or old.response is distinct from new.response) then
    perform public.log_event(case when new.response then 'answer_yes' else 'answer_no' end, new.push_id);
  end if;
  return new;
end $$;
create trigger recipients_ev after update of response on public.push_recipients for each row execute function public.ev_answer();
create trigger web_responses_ev after insert or update of response on public.web_responses for each row execute function public.ev_answer();

create or replace function public.ev_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'user'
     and (select count(*) from public.messages where push_id = new.push_id and kind = 'user') >= 4
     and not exists (select 1 from public.events where name = 'thread_over_3' and push_id = new.push_id) then
    perform public.log_event('thread_over_3', new.push_id);
  end if;
  return new;
end $$;
create trigger messages_ev after insert on public.messages for each row execute function public.ev_message();

-- web page views and answers
create or replace function public.get_push_public(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.pushes%rowtype;
  v_name text;
begin
  select * into p from public.pushes where share_token = p_token;
  if not found then raise exception 'not_found'; end if;
  perform public.log_event('link_opened', p.id);
  select split_part(btrim(coalesce(display_name, '')), ' ', 1) into v_name from public.profiles where id = p.creator_id;
  return jsonb_build_object(
    'question', p.question, 'sender', coalesce(nullif(v_name, ''), 'Someone'),
    'expires_at', p.expires_at, 'event_at', p.event_at, 'place', p.place,
    'going', public.push_going_count(p.id), 'cap', p.cap,
    'status', case when p.status = 'cancelled' then 'cancelled'
                   when p.expires_at <= now() then 'expired'
                   when p.cap is not null and public.push_going_count(p.id) >= p.cap then 'full'
                   else 'open' end);
end;
$$;

create or replace function public.ev_link_answered() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.log_event('link_answered', new.push_id); return new; end $$;
create trigger web_responses_ev_new after insert on public.web_responses for each row execute function public.ev_link_answered();

-- The numbers Ben looks at (service role / dashboard only).
create view public.push_metrics as
select
  (select count(*) from public.events where name = 'push_sent') as pushes_sent,
  (select count(*) from public.events where name = 'answer_yes') as yes_answers,
  (select count(*) from public.events where name = 'answer_no') as no_answers,
  round(100.0 * (select count(*) from public.events where name = 'answer_yes')
        / nullif((select count(*) from public.events where name in ('answer_yes', 'answer_no')), 0), 1) as yes_rate_percent,
  (select count(*) from public.events where name = 'link_opened') as links_opened,
  (select count(*) from public.events where name = 'link_answered') as links_answered,
  (select count(*) from public.events where name = 'thread_over_3') as threads_over_3_messages;
revoke all on public.push_metrics from public, anon, authenticated;
grant select on public.push_metrics to service_role;

-- ===== 20261012130000_web_phone_claim.sql =====
-- Web responders can optionally give a mobile number. Only its SHA-256 hash is stored (never the
-- number). When someone signs up with a matching verified number, their web answers attach
-- automatically. The claim code remains the fallback when no number was given.

alter table public.web_responses add column phone_hash text;
create index web_responses_phone_hash_idx on public.web_responses (phone_hash) where claimed_by is null;

-- Turns a web answer into a normal answer on a real account.
create or replace function public.attach_web_response(p_web uuid, p_user uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare w public.web_responses%rowtype;
begin
  select * into w from public.web_responses where id = p_web and claimed_by is null for update;
  if not found then return null; end if;
  if exists (select 1 from public.pushes where id = w.push_id and creator_id = p_user) then return null; end if;

  insert into public.push_recipients (push_id, recipient_id, response, responded_at)
  values (w.push_id, p_user, w.response, w.created_at)
  on conflict (push_id, recipient_id) do update
    set response = coalesce(public.push_recipients.response, excluded.response),
        responded_at = coalesce(public.push_recipients.responded_at, excluded.responded_at);
  update public.web_responses set claimed_by = p_user where id = w.id;
  update public.profiles set display_name = w.name where id = p_user and coalesce(display_name, '') = '';
  return w.push_id;
end;
$$;
revoke all on function public.attach_web_response(uuid, uuid) from public, anon, authenticated;

-- Automatic attach at sign-up (the number was just verified by the login code).
create or replace function public.attach_on_signup()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from public.web_responses where phone_hash = new.phone_hash and claimed_by is null loop
    perform public.attach_web_response(r.id, new.id);
  end loop;
  return new;
end $$;
create trigger profiles_attach_web after insert on public.profiles
  for each row execute function public.attach_on_signup();

-- Code fallback now uses the same helper.
create or replace function public.claim_web_response(p_claim_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  w public.web_responses%rowtype;
  v_push uuid;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from public.claim_attempts where user_id = v_me and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited';
  end if;
  insert into public.claim_attempts (user_id) values (v_me);

  select * into w from public.web_responses where claim_token = upper(btrim(p_claim_token));
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from public.pushes where id = w.push_id and creator_id = v_me) then raise exception 'own_push'; end if;
  if w.claimed_by is not null and w.claimed_by <> v_me then raise exception 'already_claimed'; end if;
  if w.claimed_by is null then perform public.attach_web_response(w.id, v_me); end if;
  return jsonb_build_object('push_id', w.push_id, 'response', w.response);
end;
$$;

-- web_respond gains an optional phone hash (computed by the website server, never the raw number).
drop function public.web_respond(text, text, boolean, text, text);
create function public.web_respond(
  p_token text, p_name text, p_answer boolean, p_device_id text, p_ip_hash text, p_phone_hash text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.pushes%rowtype;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_prev public.web_responses%rowtype;
  v_token text;
begin
  if p_answer is null then raise exception 'invalid_answer'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'invalid_name'; end if;
  if p_device_id is null or char_length(p_device_id) not between 16 and 64 then raise exception 'invalid_device'; end if;
  if p_phone_hash is not null and p_phone_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_phone'; end if;

  select * into p from public.pushes where share_token = p_token for update;
  if not found then raise exception 'not_found'; end if;
  if p.status = 'cancelled' then raise exception 'cancelled'; end if;
  if p.expires_at <= now() then raise exception 'expired'; end if;

  select * into v_prev from public.web_responses where push_id = p.id and device_id = p_device_id;

  if not found then
    if p_ip_hash is not null and (select count(*) from public.web_responses
         where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'rate_limited';
    end if;
    if (select count(*) from public.web_responses where push_id = p.id) >= 200 then raise exception 'rate_limited'; end if;
  end if;

  if p_answer and v_prev.response is distinct from true
     and p.cap is not null and public.push_going_count(p.id) >= p.cap then
    raise exception 'full';
  end if;

  if v_prev.id is null then
    insert into public.web_responses (push_id, name, response, device_id, ip_hash, phone_hash)
    values (p.id, v_name, p_answer, p_device_id, p_ip_hash, p_phone_hash) returning claim_token into v_token;
  else
    update public.web_responses
       set name = v_name, response = p_answer, phone_hash = coalesce(p_phone_hash, phone_hash)
     where id = v_prev.id returning claim_token into v_token;
  end if;

  if p_answer and v_prev.response is distinct from true then
    if p.chat_started_at is null then
      update public.pushes set chat_started_at = now(), chat_started = true where id = p.id;
    end if;
    insert into public.messages (push_id, sender_id, content, kind)
    values (p.id, p.creator_id, v_name || ' is in', 'system');
  end if;

  return jsonb_build_object('claim_token', v_token, 'response', p_answer,
                            'going', public.push_going_count(p.id), 'has_phone', p_phone_hash is not null or v_prev.phone_hash is not null);
end;
$$;
revoke all on function public.web_respond(text, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.web_respond(text, text, boolean, text, text, text) to service_role;

commit;
