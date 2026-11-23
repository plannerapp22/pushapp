-- Organiser actions: change time/place, or cancel. Each posts a system message in the chat.
create or replace function public.edit_push(
  p_push uuid, p_event_at timestamptz, p_place text, p_event_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_push public.pushes%rowtype;
  v_place text := nullif(btrim(coalesce(p_place, '')), '');
  v_notes text[] := '{}';
begin
  select * into v_push from public.pushes where id = p_push for update;
  if not found or v_push.creator_id is distinct from auth.uid() then raise exception 'not_organiser'; end if;
  if v_push.status = 'cancelled' then raise exception 'cancelled'; end if;
  if v_place is not null and char_length(v_place) > 200 then raise exception 'place_too_long'; end if;

  if p_event_at is distinct from v_push.event_at then
    v_notes := v_notes || case when p_event_at is null then 'time removed'
      else 'time changed to ' || coalesce(left(p_event_label, 60), to_char(p_event_at at time zone 'Australia/Sydney', 'Dy DD Mon HH12:MI am')) end;
  end if;
  if v_place is distinct from v_push.place then
    v_notes := v_notes || case when v_place is null then 'place removed' else 'place changed to ' || v_place end;
  end if;

  if array_length(v_notes, 1) is null then
    return jsonb_build_object('changed', false);
  end if;

  update public.pushes set event_at = p_event_at, place = v_place where id = p_push;
  insert into public.messages (push_id, sender_id, content, kind)
  values (p_push, v_push.creator_id, 'Update: ' || array_to_string(v_notes, ', '), 'system');
  return jsonb_build_object('changed', true);
end;
$$;

create or replace function public.cancel_push(p_push uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_push public.pushes%rowtype;
begin
  select * into v_push from public.pushes where id = p_push for update;
  if not found or v_push.creator_id is distinct from auth.uid() then raise exception 'not_organiser'; end if;
  if v_push.status = 'cancelled' then return jsonb_build_object('cancelled', true); end if;

  update public.pushes set status = 'cancelled' where id = p_push;
  insert into public.messages (push_id, sender_id, content, kind)
  values (p_push, v_push.creator_id, 'This push was cancelled', 'system');
  return jsonb_build_object('cancelled', true);
end;
$$;

revoke all on function public.edit_push(uuid, timestamptz, text, text), public.cancel_push(uuid) from public, anon;
grant execute on function public.edit_push(uuid, timestamptz, text, text), public.cancel_push(uuid) to authenticated;

-- Organisers go through the functions: no direct edits of the push row any more.
drop policy "pushes: creator update" on public.pushes;
