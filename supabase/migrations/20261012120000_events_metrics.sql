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
