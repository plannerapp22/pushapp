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
