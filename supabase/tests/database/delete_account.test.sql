begin;
select plan(10);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3']) n;
-- 1 = leaver (organiser of push A, invitee of push B); 2 = friend (organiser of B, invitee of A)
insert into public.pushes (id, creator_id, question, expires_at, share_token) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Mine', now() + interval '1 day','tokentokentokentokentoken0001'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','00000000-0000-0000-0000-000000000002','Theirs', now() + interval '1 day','tokentokentokentokentoken0002');
insert into public.push_recipients (push_id, recipient_id) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','00000000-0000-0000-0000-000000000001');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select public.respond_to_push('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', true);
insert into public.messages (push_id, sender_id, content) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','00000000-0000-0000-0000-000000000001','leaver says hi');
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');

select lives_ok($$ select public.delete_my_account() $$, 'user can delete their own account');
reset role;

select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-000000000001'), 0, 'sign-in user is gone');
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-000000000001'), 0, 'profile is gone');
select is((select count(*)::int from public.pushes where creator_id = '00000000-0000-0000-0000-000000000001'), 0, 'their pushes are gone');
select is((select count(*)::int from public.push_recipients where push_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, 'and the invitations to those pushes');
select is((select count(*)::int from public.messages where content = 'leaver says hi'), 0, 'their messages are gone');
select is((select count(*)::int from public.push_recipients where recipient_id = '00000000-0000-0000-0000-000000000001'), 0, 'their answers are gone');
select is((select count(*)::int from public.blocks where blocker_id = '00000000-0000-0000-0000-000000000001'), 0, 'their blocks are gone');
select is((select count(*)::int from public.pushes where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 1, 'other people''s pushes remain');

set local role anon;
select throws_ok($$ select public.delete_my_account() $$, '42501', null, 'anonymous cannot call it');

select * from finish();
rollback;
