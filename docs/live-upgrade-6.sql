-- Push live upgrade part 6: make sure every new sign-up gets a profile, and repair existing accounts.
-- (The live project was missing the sign-up trigger, so accounts existed without profiles.)
-- Safe to run more than once.
begin;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: a profile for every existing account that lacks one (this also fills phone_hash).
insert into public.profiles (id, phone)
select id, phone from auth.users
where phone is not null and phone <> ''
on conflict (id) do nothing;

commit;
