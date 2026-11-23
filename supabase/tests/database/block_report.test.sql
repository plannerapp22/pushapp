begin;
select plan(10);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3']) n;
update public.profiles set display_name = 'Org' where id = '00000000-0000-0000-0000-000000000001';
update public.profiles set display_name = 'Troll' where id = '00000000-0000-0000-0000-000000000002';
-- 1 organiser; 2 troll (invited, says yes, posts); 3 reader who will block the troll
insert into public.pushes (id, creator_id, question, expires_at) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day');
insert into public.push_recipients (push_id, recipient_id) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002'),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000003');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
insert into public.messages (id, push_id, sender_id, content) values ('dddddddd-dddd-dddd-dddd-dddddddddddd','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002','rude message');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);

select is((select count(*)::int from public.messages where content = 'rude message'), 1, 'before blocking: message visible');
select is(jsonb_array_length(public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'yes'), 2, 'before blocking: both Yes names listed');

-- report the message
select lives_ok($$ insert into public.reports (reporter_id, target_user_id, message_id, reason) values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','dddddddd-dddd-dddd-dddd-dddddddddddd','abusive') $$, 'user can report a message');
select is((select count(*)::int from public.reports), 0, 'but cannot read reports back');
select throws_ok($$ insert into public.reports (reporter_id, target_user_id, reason) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','spoof') $$, '42501', null, 'cannot report as someone else');

-- block
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.messages where content = 'rude message'), 0, 'blocked user''s messages disappear');
select is(jsonb_array_length(public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'yes'), 1, 'blocked user is left out of who is going');

reset role;
delete from public.notification_outbox;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002','another');
reset role;
select is((select count(*)::int from public.notification_outbox where user_id = '00000000-0000-0000-0000-000000000003'), 0, 'blocker is not notified by the blocked user');
select is((select count(*)::int from public.notification_outbox where user_id = '00000000-0000-0000-0000-000000000001'), 1, 'others still are');

-- cannot invite across a block
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
insert into public.pushes (id, creator_id, question, expires_at) values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','00000000-0000-0000-0000-000000000003','Mine', now() + interval '1 day');
select throws_ok($$ insert into public.push_recipients (push_id, recipient_id) values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','00000000-0000-0000-0000-000000000002') $$, '42501', null, 'cannot invite someone I blocked');
reset role;

select * from finish();
rollback;
