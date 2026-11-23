begin;
select plan(8);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3','4']) n;
-- 1 organiser; 2 says yes first; 3 says yes later; 4 stays pending
insert into public.pushes (id, creator_id, question, expires_at) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day');
insert into public.push_recipients (push_id, recipient_id)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', ('00000000-0000-0000-0000-00000000000' || n)::uuid from unnest(array['2','3','4']) n;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002','see you there');

-- late joiner sees history
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.messages), 0, 'before saying Yes: no chat access');
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select is((select count(*)::int from public.messages where kind = 'user'), 1, 'late Yes sees earlier messages');
select is((select count(*)::int from public.messages where kind = 'system'), 2, 'and the system messages');

-- rules
select throws_ok($$ insert into public.messages (push_id, sender_id, content, kind) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000003','fake','system') $$, '42501', null, 'users cannot post system messages');
select throws_ok($$ insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000003','   ') $$, '23514', null, 'empty messages are rejected');
select throws_ok($$ insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000003', repeat('x', 2001)) $$, '23514', null, 'very long messages are rejected');

-- pending invitee cannot post
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}';
select throws_ok($$ insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000004','hi') $$, '42501', null, 'a pending invitee cannot post');

-- cancelled chat is read-only
reset role;
update public.pushes set status = 'cancelled' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select throws_ok($$ insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000003','still there?') $$, '42501', null, 'cancelled push chat is read-only');

select * from finish();
rollback;
