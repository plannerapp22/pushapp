begin;
select plan(7);

insert into auth.users (id, phone, instance_id, aud, role) values
 ('00000000-0000-0000-0000-000000000001','61400000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('00000000-0000-0000-0000-000000000002','61400000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
insert into public.pushes (id, creator_id, question, expires_at) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day');
insert into public.pushes (id, creator_id, question, created_at, expires_at) values
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','00000000-0000-0000-0000-000000000001','Old', now() - interval '2 days', now() - interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select is(public.invite_phones('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', array[encode(sha256(convert_to('+61400000077','UTF8')),'hex'), 'junk']), 1, 'valid hashes stored, junk ignored');
select public.invite_phones('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', array[encode(sha256(convert_to('+61400000077','UTF8')),'hex')]);
select throws_ok($$ select public.invite_phones('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select array_agg(md5(g::text)) from generate_series(1,51) g)) $$, 'P0001', 'too_many', 'at most 50 per call');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.invite_phones('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', array['x']) $$, 'P0001', 'not_organiser', 'only the organiser can invite numbers');
select throws_ok($$ select * from public.push_invites $$, '42501', null, 'nobody can read the invite list');
reset role;

-- the invited number signs up
insert into auth.users (id, phone, instance_id, aud, role) values
 ('00000000-0000-0000-0000-000000000077','61400000077','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
select is((select count(*)::int from public.push_recipients where recipient_id = '00000000-0000-0000-0000-000000000077' and push_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1, 'the live push appears for them, unanswered');
select is((select response from public.push_recipients where recipient_id = '00000000-0000-0000-0000-000000000077'), null, 'with no answer yet');
select is((select count(*)::int from public.push_recipients where push_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 0, 'expired pushes do not appear');

select * from finish();
rollback;
