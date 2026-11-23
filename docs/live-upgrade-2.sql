-- Push live upgrade part 2: remembers invited numbers so a push is waiting for new users.
-- Run once in the Supabase SQL editor. All-or-nothing.
begin;
-- When an organiser invites someone who is not on Push yet, remember (as a hash only) which number
-- was invited. When that number signs up, the push appears in their app, waiting for their answer.
create table public.push_invites (
  push_id uuid not null references public.pushes(id) on delete cascade,
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (push_id, phone_hash)
);
create index push_invites_hash_idx on public.push_invites (phone_hash);
alter table public.push_invites enable row level security;  -- no policies: functions only
revoke all on public.push_invites from anon, authenticated;

create or replace function public.invite_phones(p_push uuid, p_hashes text[])
returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if not public.is_push_creator(p_push) then raise exception 'not_organiser'; end if;
  if coalesce(array_length(p_hashes, 1), 0) > 50 then raise exception 'too_many'; end if;
  insert into public.push_invites (push_id, phone_hash)
  select p_push, h from unnest(p_hashes) h where h ~ '^[0-9a-f]{64}$'
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.invite_phones(uuid, text[]) from public, anon;
grant execute on function public.invite_phones(uuid, text[]) to authenticated;

-- At sign-up: web answers first (they carry a real answer), then plain invites.
create or replace function public.attach_on_signup()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from public.web_responses where phone_hash = new.phone_hash and claimed_by is null loop
    perform public.attach_web_response(r.id, new.id);
  end loop;

  insert into public.push_recipients (push_id, recipient_id)
  select i.push_id, new.id
  from public.push_invites i join public.pushes p on p.id = i.push_id
  where i.phone_hash = new.phone_hash
    and p.status = 'active' and p.expires_at > now() and p.creator_id <> new.id
  on conflict (push_id, recipient_id) do nothing;

  delete from public.push_invites where phone_hash = new.phone_hash;  -- used up
  return new;
end $$;
commit;
