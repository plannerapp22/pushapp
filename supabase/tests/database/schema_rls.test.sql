begin;
select plan(21);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3','4']) n;
-- a = 1 organiser, b = 2 invited (pending), c = 3 invited (yes), d = 4 stranger
insert into public.pushes (id, creator_id, question, expires_at) values
 ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day'),
 ('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-000000000004','Secret plan', now() + interval '1 day');
insert into public.push_recipients (push_id, recipient_id, response) values
 ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000002', null),
 ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000003', true);
insert into public.messages (push_id, sender_id, content) values
 ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000001','hi team');

-- constraints
select throws_ok($$ insert into public.pushes (creator_id, question) values ('00000000-0000-0000-0000-000000000001','x') $$,
  '23502', null, 'respond-by time is required');
select throws_ok($$ insert into public.pushes (creator_id, question, expires_at) values ('00000000-0000-0000-0000-000000000001','x', now() - interval '1 hour') $$,
  '23514', null, 'respond-by time must be in the future');
select throws_ok($$ insert into public.pushes (creator_id, question, expires_at) values ('00000000-0000-0000-0000-000000000001', repeat('x',121), now() + interval '1 day') $$,
  '23514', null, 'question over 120 characters is rejected');
select throws_ok($$ insert into public.pushes (creator_id, question, expires_at, cap) values ('00000000-0000-0000-0000-000000000001','x', now() + interval '1 day', 1) $$,
  '23514', null, 'cap below 2 is rejected (counts the organiser)');
select cmp_ok((select char_length(share_token) from public.pushes where id='11111111-1111-1111-1111-111111111111'), '>=', 24, 'share token is long and automatic');

-- invitee reads (this used to be an infinite recursion error)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select results_eq($$ select question from public.pushes $$, $$ values ('Drinks?'::text) $$, 'invitee sees only the push they were invited to');
select is((select count(*)::int from public.push_recipients), 1, 'invitee sees only their own recipient row');
update public.push_recipients set push_id = '22222222-2222-2222-2222-222222222222' where recipient_id = '00000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.push_recipients where push_id = '11111111-1111-1111-1111-111111111111'), 1, 'invitee cannot re-point their row to another push');
select lives_ok($$ select public.respond_to_push('11111111-1111-1111-1111-111111111111', false) $$, 'invitee answers through respond_to_push');
select is((select count(*)::int from public.messages), 0, 'a non-yes invitee cannot read chat messages');

-- profiles
select is((select count(*)::int from public.profiles), 3, 'invitee sees self + organiser + co-invitee, not the stranger');
select throws_ok($$ update public.profiles set phone = '61499999999' where id = '00000000-0000-0000-0000-000000000002' $$,
  'P0001', null, 'users cannot change their phone');
select lives_ok($$ update public.profiles set display_name = 'Bea' where id = '00000000-0000-0000-0000-000000000002' $$, 'users can change their own display name');

-- yes-sayer reads chat
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.messages), 1, 'a Yes invitee reads the chat');

-- stranger
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}';
select is((select count(*)::int from public.profiles where id <> '00000000-0000-0000-0000-000000000004'), 0, 'a stranger sees no other profiles (no phone-number enumeration)');
select is((select count(*)::int from public.pushes where id='11111111-1111-1111-1111-111111111111'), 0, 'a stranger cannot see someone else''s push');

-- organiser
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ insert into public.push_recipients (push_id, recipient_id, response) values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000004', true) $$,
  '42501', null, 'organiser cannot insert a forged Yes');
update public.pushes set question = 'changed' where id='11111111-1111-1111-1111-111111111111';
select is((select question from public.pushes where id='11111111-1111-1111-1111-111111111111'), 'Drinks?', 'question cannot be edited');
select lives_ok($$ select public.edit_push('11111111-1111-1111-1111-111111111111', null, 'The Local') $$, 'organiser can edit place via edit_push');

-- anonymous
reset role;
set local role anon;
select throws_ok($$ select * from public.pushes $$, '42501', null, 'anonymous users are refused pushes');
select throws_ok($$ select * from public.profiles $$, '42501', null, 'anonymous users are refused profiles');

select * from finish();
rollback;
