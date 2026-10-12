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
