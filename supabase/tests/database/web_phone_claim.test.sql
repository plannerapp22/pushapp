begin;
select plan(7);

insert into auth.users (id, phone, instance_id, aud, role) values
 ('00000000-0000-0000-0000-000000000001','61400000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
insert into public.pushes (id, creator_id, question, expires_at, share_token) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day','tokentokentokentokentoken0001');

set local role service_role;
select public.web_respond('tokentokentokentokentoken0001','Zed',true,'device-aaaaaaaaaaaa','h',
  encode(sha256(convert_to('+61400000099','UTF8')),'hex'));
select throws_ok($$ select public.web_respond('tokentokentokentokentoken0001','Bad',true,'device-bbbbbbbbbbbb','h','not-a-hash') $$, 'P0001', 'invalid_phone', 'a malformed phone hash is rejected');
reset role;
select is((select count(*)::int from public.web_responses where phone_hash is not null), 1, 'phone hash stored');
select is((select count(*)::int from public.web_responses where claimed_by is not null), 0, 'not attached before sign-up');

-- Zed now signs up with that number: the answer attaches by itself
insert into auth.users (id, phone, instance_id, aud, role) values
 ('00000000-0000-0000-0000-000000000099','61400000099','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
select is((select response from public.push_recipients where recipient_id = '00000000-0000-0000-0000-000000000099'), true, 'answer attached automatically at sign-up');
select is((select claimed_by from public.web_responses where name = 'Zed'), '00000000-0000-0000-0000-000000000099'::uuid, 'web answer marked claimed');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-000000000099'), 'Zed', 'name carried over');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000099","role":"authenticated"}';
select is(jsonb_array_length(public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->'yes'), 1, 'and counted once, not twice');

select * from finish();
rollback;
