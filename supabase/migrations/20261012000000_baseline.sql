-- Baseline reconstructed by hand from the live project (pgsdnysspbjofwldezok)
-- on 12 Oct 2026, using a read-only catalog query run in the SQL editor
-- (columns, RLS flags, policies, functions, constraints).
-- NOT captured by that query, so assumed/absent here: indexes, table GRANTs,
-- and the trigger on auth.users (the trigger below is an assumption: it is
-- the standard way handle_new_user is wired). Verify against live later.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  phone text not null unique,
  display_name text,
  created_at timestamptz not null default now(),
  expo_push_token text
);

create table public.pushes (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  question text not null check (char_length(question) <= 120),
  cap integer,
  expires_at timestamptz,
  chat_started boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.push_recipients (
  id uuid primary key default gen_random_uuid(),
  push_id uuid not null references public.pushes(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  response boolean,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (push_id, recipient_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  push_id uuid not null references public.pushes(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.pushes enable row level security;
alter table public.push_recipients enable row level security;
alter table public.messages enable row level security;

create policy "profiles: read all" on public.profiles
  for select to authenticated using (true);
create policy "profiles: update own" on public.profiles
  for update to authenticated using (auth.uid() = id);

create policy "pushes: recipient read" on public.pushes
  for select to authenticated using (exists (
    select 1 from public.push_recipients
    where push_recipients.push_id = pushes.id and push_recipients.recipient_id = auth.uid()));
create policy "pushes: creator full" on public.pushes
  for all to authenticated
  using (auth.uid() = creator_id) with check (auth.uid() = creator_id);

create policy "recipients: respond own" on public.push_recipients
  for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy "recipients: creator read" on public.push_recipients
  for select to authenticated using (
    recipient_id = auth.uid() or exists (
      select 1 from public.pushes
      where pushes.id = push_recipients.push_id and pushes.creator_id = auth.uid()));
create policy "recipients: creator insert" on public.push_recipients
  for insert to authenticated with check (exists (
    select 1 from public.pushes
    where pushes.id = push_recipients.push_id and pushes.creator_id = auth.uid()));

create policy "messages: participants insert" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid() and (
      exists (select 1 from public.pushes
              where pushes.id = messages.push_id and pushes.creator_id = auth.uid())
      or exists (select 1 from public.push_recipients
              where push_recipients.push_id = messages.push_id
                and push_recipients.recipient_id = auth.uid()
                and push_recipients.response = true)));
create policy "messages: participants read" on public.messages
  for select to authenticated using (
    exists (select 1 from public.pushes
            where pushes.id = messages.push_id and pushes.creator_id = auth.uid())
    or exists (select 1 from public.push_recipients
            where push_recipients.push_id = messages.push_id
              and push_recipients.recipient_id = auth.uid()
              and push_recipients.response = true));

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
as $function$
begin
  insert into public.profiles (id, phone)
  values (new.id, new.phone)
  on conflict (id) do nothing;
  return new;
end;
$function$;

-- ASSUMED wiring (not visible to the catalog query used above).
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
