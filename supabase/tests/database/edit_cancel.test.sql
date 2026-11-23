begin;
select plan(10);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3']) n;
insert into public.pushes (id, creator_id, question, expires_at, place) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day', 'Pub A');
insert into public.push_recipients (push_id, recipient_id) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select is((public.edit_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2026-12-01 19:00+11', 'Pub B', 'Tue 1 Dec 7pm'))->>'changed', 'true', 'organiser can edit time and place');
select is((select place from public.pushes where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'Pub B', 'place updated');
select is((select content from public.messages where kind='system' order by created_at desc limit 1), 'Update: time changed to Tue 1 Dec 7pm, place changed to Pub B', 'a system message describes the change');
select is((public.edit_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2026-12-01 19:00+11', 'Pub B'))->>'changed', 'false', 'no change, no message');
update public.pushes set place = 'sneaky' where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is((select place from public.pushes where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'Pub B', 'direct edit does nothing');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.edit_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'x') $$, 'P0001', 'not_organiser', 'an invitee cannot edit');
select throws_ok($$ select public.cancel_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, 'P0001', 'not_organiser', 'an invitee cannot cancel');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.cancel_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, 'organiser can cancel');
select is((select status from public.pushes where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'cancelled', 'status is cancelled');
select throws_ok($$ select public.edit_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', null, 'x') $$, 'P0001', 'cancelled', 'cancelled push cannot be edited');

select * from finish();
rollback;
