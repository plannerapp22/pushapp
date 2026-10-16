-- Push live upgrade part 4: security hardening (found in the overnight review).
-- Run once in the Supabase SQL editor. All-or-nothing.
begin;
-- Defence in depth (found in the overnight security review, 16 Oct 2026).
-- Row-level security already blocks these; this removes the privileges underneath it too.

-- 1. The public (anon) key never touches tables directly: the website uses the server-only key.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- 2. Signed-in users never need these table powers; RLS does not cover them.
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- 3. Internal tables are only touched by server-side functions.
revoke all on public.app_config, public.notification_outbox, public.claim_attempts,
  public.contact_lookups, public.web_responses, public.push_invites, public.events from authenticated;

-- 4. Trigger functions are not callable by anyone (triggers still fire).
revoke all on function
  public.attach_on_signup(), public.dispatch_outbox(), public.ev_answer(), public.ev_link_answered(),
  public.ev_message(), public.ev_push_sent(), public.guard_profile_update(), public.guard_push_update(),
  public.guard_recipient_update(), public.handle_new_user(), public.notify_chat_message(),
  public.notify_new_recipient(), public.notify_push_changed(), public.notify_yes_app(),
  public.notify_yes_web(), public.set_phone_hash()
  from public, anon, authenticated;

-- 5. Helpers used by policies must stay callable by signed-in users, but must not leak facts about others.
create or replace function public.blocked_either_way(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or p_a = auth.uid() or p_b = auth.uid())
     and exists (select 1 from public.blocks
                 where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a));
$$;

-- going count: only people on the push (or server code, where there is no signed-in user) can read it
create or replace function public.push_going_count(p_push uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null or public.is_push_creator(p_push) or public.is_push_invitee(p_push)
    then 1
      + (select count(*)::int from public.push_recipients where push_id = p_push and response = true)
      + (select count(*)::int from public.web_responses where push_id = p_push and response = true and claimed_by is null)
    end;
$$;
revoke all on function public.push_going_count(uuid) from public, anon;
grant execute on function public.push_going_count(uuid) to authenticated, service_role;
commit;
