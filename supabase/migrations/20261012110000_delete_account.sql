-- Account deletion (App Store requirement): removes the sign-in user, which cascades to the profile,
-- their pushes (with recipients and chat), their messages, answers, blocks, reports, mutes and
-- notifications. Web answers they had claimed stay as anonymous answers on other people's pushes.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  delete from auth.users where id = v_me;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
