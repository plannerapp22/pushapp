begin;
select plan(14);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3','4','5']) n;
-- 1 organiser; 2,3 invited; 4 stranger.
-- push A: cap 2 (organiser + one more). push B: expired. push C: cancelled.
insert into public.pushes (id, creator_id, question, expires_at, cap) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','A', now() + interval '1 day', 2);
insert into public.pushes (id, creator_id, question, created_at, expires_at) values
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','00000000-0000-0000-0000-000000000001','B', now() - interval '2 days', now() - interval '1 day');
insert into public.pushes (id, creator_id, question, expires_at, status) values
 ('cccccccc-cccc-cccc-cccc-cccccccccccc','00000000-0000-0000-0000-000000000001','C', now() + interval '1 day', 'cancelled');
insert into public.push_recipients (push_id, recipient_id)
select p, r from unnest(array['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','cccccccc-cccc-cccc-cccc-cccccccccccc']::uuid[]) p,
     unnest(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[]) r;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';

select is((public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true))->>'going', '2', 'first Yes succeeds; going count includes organiser');
select isnt((select chat_started_at from public.pushes where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), null, 'chat opens at the first Yes');
select is((select count(*)::int from public.messages where push_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind='system'), 1, 'a system message is posted');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select throws_ok($$ select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true) $$, 'P0001', 'full', 'Yes is refused when the cap is reached');
select lives_ok($$ select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', false) $$, 'No is still allowed when full');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select lives_ok($$ select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', false) $$, 'changing Yes to No works');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select lives_ok($$ select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true) $$, 'the freed spot can be taken');

select throws_ok($$ select public.respond_to_push('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', true) $$, 'P0001', 'expired', 'expired push cannot be answered');
select throws_ok($$ select public.respond_to_push('cccccccc-cccc-cccc-cccc-cccccccccccc', true) $$, 'P0001', 'cancelled', 'cancelled push cannot be answered');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}';
select throws_ok($$ select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true) $$, 'P0001', 'not_invited', 'a stranger cannot answer');

-- direct writes are gone
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
update public.push_recipients set response = true where recipient_id = '00000000-0000-0000-0000-000000000003' and push_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
reset role;
select is((select response from public.push_recipients where recipient_id='00000000-0000-0000-0000-000000000003' and push_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), null, 'direct UPDATE of an answer does nothing');

set local role anon;
select throws_ok($$ select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true) $$, '42501', null, 'anonymous cannot call respond_to_push');
reset role;
select is((select count(*)::int from public.push_recipients where push_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and response), 1, 'exactly one non-organiser Yes on the capped push');
select is((public.push_going_count('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')), 2, 'going count is 2 of cap 2');

select * from finish();
rollback;
