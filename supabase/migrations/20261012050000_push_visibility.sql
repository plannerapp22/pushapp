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
