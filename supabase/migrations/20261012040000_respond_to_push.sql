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
