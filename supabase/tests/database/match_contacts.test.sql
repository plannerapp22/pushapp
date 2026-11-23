begin;
select plan(9);

-- three users; phones are stored by Supabase Auth without the leading +
insert into auth.users (id, phone, instance_id, aud, role) values
 ('00000000-0000-0000-0000-00000000000a','61400000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('00000000-0000-0000-0000-00000000000b','61400000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('00000000-0000-0000-0000-00000000000c','61400000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
update public.profiles set display_name = 'Bea' where id = '00000000-0000-0000-0000-00000000000b';

-- hash is sha256 of the E.164 number including +
select is(
  (select phone_hash from public.profiles where id = '00000000-0000-0000-0000-00000000000b'),
  encode(sha256(convert_to('+61400000002','UTF8')),'hex'),
  'profile phone_hash is sha256 of E.164');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select results_eq(
  $$ select id, display_name from public.match_contacts(array[
       encode(sha256(convert_to('+61400000002','UTF8')),'hex'),
       encode(sha256(convert_to('+61499999999','UTF8')),'hex')]) $$,
  $$ values ('00000000-0000-0000-0000-00000000000b'::uuid, 'Bea'::text) $$,
  'returns only registered matches, nothing for non-matches');

select is_empty(
  $$ select * from public.match_contacts(array[encode(sha256(convert_to('+61400000001','UTF8')),'hex')]) $$,
  'own number is not returned');

select is((select count(*)::int from public.match_contacts(array[]::text[])), 0, 'empty list is fine');

select throws_ok(
  $$ select * from public.match_contacts((select array_agg(md5(g::text)) from generate_series(1,1001) g)) $$,
  'P0001', 'too_many_hashes', 'more than 1000 hashes per call is rejected');

-- non-matches are not stored anywhere
reset role;
select is((select count(*)::int from public.contact_lookups where hash_count = 2), 1,
  'a lookup logs only a count, not the hashes');
select hasnt_column('public','contact_lookups','hashes','no hashes column exists');

-- rate limit: 10 calls per hour (2 used above plus the rejected one is not logged)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok($$ select count(*) from (select public.match_contacts(array['x'])) q; $$ , 'calls within limit succeed');
do $$ begin for i in 1..12 loop begin perform * from public.match_contacts(array['y']); exception when others then null; end; end loop; end $$;
select throws_ok($$ select * from public.match_contacts(array['z']) $$, 'P0001', 'rate_limited', 'rate limit kicks in');

select * from finish();
rollback;
