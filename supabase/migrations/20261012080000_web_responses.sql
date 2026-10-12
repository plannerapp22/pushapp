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
