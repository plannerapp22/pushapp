begin;
select plan(9);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3','4','5']) n;
update public.profiles set display_name = 'Org'  where id = '00000000-0000-0000-0000-000000000001';
update public.profiles set display_name = 'Yara' where id = '00000000-0000-0000-0000-000000000002';
update public.profiles set display_name = 'Nico' where id = '00000000-0000-0000-0000-000000000003';
-- 1 organiser; 2 will say yes; 3 will say no; 4 pending; 5 stranger
insert into public.pushes (id, creator_id, question, expires_at) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day');
insert into public.push_recipients (push_id, recipient_id)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', ('00000000-0000-0000-0000-00000000000' || n)::uuid from unnest(array['2','3','4']) n;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', false);

-- pending invitee (4): sees Yes names, a pending count, and NOT the Nos
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}';
select is((public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'yes'->0->>'name'), 'Yara', 'invitee sees who said Yes');
select is((public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'no'), 'null'::jsonb, 'invitee does not get the No list');
select is((public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->>'pending')::int, 1, 'pending is a count');
select is((public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->>'going')::int, 2, 'going includes organiser');
select is((select count(*)::int from public.push_recipients), 1, 'invitee cannot read other invitees'' rows directly');

-- the person who said No cannot see other Nos either, and still sees Yes names
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select is(jsonb_array_length(public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'yes'), 1, 'a No-sayer still sees Yes names');

-- organiser sees Nos by name
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select is((public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'no'->0->>'name'), 'Nico', 'organiser sees who said No');

-- stranger refused
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, 'P0001', 'not_invited', 'stranger cannot see responses');

set local role anon;
select throws_ok($$ select public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, '42501', null, 'anonymous cannot call it');

select * from finish();
rollback;
