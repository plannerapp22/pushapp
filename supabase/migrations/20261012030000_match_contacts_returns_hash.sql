-- Return the matched hash too, so the device can tell which of its contacts are on Push.
drop function public.match_contacts(text[]);

create function public.match_contacts(p_hashes text[])
returns table (id uuid, display_name text, phone_hash text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  max_hashes constant int := 1000;
  max_calls_per_hour constant int := 10;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  if coalesce(array_length(p_hashes, 1), 0) > max_hashes then raise exception 'too_many_hashes'; end if;
  if (select count(*) from public.contact_lookups
        where user_id = v_me and created_at > now() - interval '1 hour') >= max_calls_per_hour then
    raise exception 'rate_limited';
  end if;

  insert into public.contact_lookups (user_id, hash_count)
  values (v_me, coalesce(array_length(p_hashes, 1), 0));

  return query
    select p.id, p.display_name, p.phone_hash
    from public.profiles p
    where p.phone_hash = any (p_hashes) and p.id <> v_me;
end;
$$;

revoke all on function public.match_contacts(text[]) from public, anon;
grant execute on function public.match_contacts(text[]) to authenticated;
