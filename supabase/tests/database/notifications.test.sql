begin;
select plan(10);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3','4']) n;
update public.profiles set display_name = 'Org' where id = '00000000-0000-0000-0000-000000000001';
update public.profiles set display_name = 'Yara' where id = '00000000-0000-0000-0000-000000000002';
insert into public.pushes (id, creator_id, question, expires_at, share_token) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day', 'tokentokentokentokentoken0001');
insert into public.push_recipients (push_id, recipient_id)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', ('00000000-0000-0000-0000-00000000000' || n)::uuid from unnest(array['2','3','4']) n;

-- 1. new push for each invitee
select is((select count(*)::int from public.notification_outbox where title = 'new push.'), 3, 'every invitee is told about the new push');
delete from public.notification_outbox;

-- 2. a Yes tells the organiser (and only on the first Yes)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
reset role;
select is((select user_id from public.notification_outbox where title = 'Yara is in'), '00000000-0000-0000-0000-000000000001'::uuid, 'organiser is told about a Yes');
delete from public.notification_outbox;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', false);
reset role;
select is((select count(*)::int from public.notification_outbox), 0, 'a No sends no notification');

-- 2b. web Yes
set local role service_role;
select public.web_respond('tokentokentokentokentoken0001', 'Zed', true, 'device-aaaaaaaaaaaa', 'h');
reset role;
select is((select count(*)::int from public.notification_outbox where title = 'Zed is in'), 1, 'organiser is told about a web Yes');
delete from public.notification_outbox;

-- 3. chat: organiser posts; Yara (yes) is told; Yara muting stops it; No-sayer and pending never
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','see you at 7');
reset role;
select is((select array_agg(user_id order by user_id) from public.notification_outbox where title = 'Org'), array['00000000-0000-0000-0000-000000000002'::uuid], 'chat message goes to Yes members only, not the sender');
delete from public.notification_outbox;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
insert into public.chat_mutes (user_id, push_id) values ('00000000-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select throws_ok($$ insert into public.chat_mutes (user_id, push_id) values ('00000000-0000-0000-0000-000000000004','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, '42501', null, 'cannot mute on behalf of someone else');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','bring cash');
reset role;
select is((select count(*)::int from public.notification_outbox where title = 'Org'), 0, 'a muted chat sends nothing');
select is((select count(*)::int from public.notification_outbox where body = 'bring cash'), 0, 'not even to the others');
delete from public.notification_outbox;

-- 4. edit and cancel tell the Yes-sayers
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select public.edit_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'The Local');
reset role;
select is((select count(*)::int from public.notification_outbox where title = 'plans changed'), 1, 'edit notifies the Yes-sayer');
delete from public.notification_outbox;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select public.cancel_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
reset role;
select is((select count(*)::int from public.notification_outbox where title = 'push cancelled'), 1, 'cancel notifies the Yes-sayer');

select * from finish();
rollback;
