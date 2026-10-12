begin;
select plan(8);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3']) n;
delete from public.events;
insert into public.pushes (id, creator_id, question, expires_at, share_token) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day','tokentokentokentokentoken0001');
insert into public.push_recipients (push_id, recipient_id)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', ('00000000-0000-0000-0000-00000000000' || n)::uuid from unnest(array['2','3']) n;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select public.respond_to_push('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', false);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
insert into public.messages (push_id, sender_id, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','1');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
insert into public.messages (push_id, sender_id, content) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002','2'),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002','3'),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000002','4');
select throws_ok($$ select * from public.push_metrics $$, '42501', null, 'users cannot read the metrics');
select throws_ok($$ select * from public.events $$, '42501', null, 'nor the raw events') ;
reset role;

set local role service_role;
select public.get_push_public('tokentokentokentokentoken0001');
select public.web_respond('tokentokentokentokentoken0001', 'Zed', true, 'device-aaaaaaaaaaaa', 'h');
select is((select pushes_sent from public.push_metrics)::int, 1, 'pushes sent counted');
select is((select yes_answers from public.push_metrics)::int, 2, 'yes answers (app + web) counted');
select is((select yes_rate_percent from public.push_metrics), 66.7, 'yes rate = yes / (yes + no)');
select is((select links_opened from public.push_metrics)::int, 1, 'link opens counted');
select is((select links_answered from public.push_metrics)::int, 1, 'link answers counted');
select is((select threads_over_3_messages from public.push_metrics)::int, 1, 'a thread with more than 3 messages counted once');

select * from finish();
rollback;
