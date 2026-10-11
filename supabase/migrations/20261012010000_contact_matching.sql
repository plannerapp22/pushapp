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
