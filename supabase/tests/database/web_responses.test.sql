begin;
select plan(17);

insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-00000000000' || n)::uuid, '6140000000' || n,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
from unnest(array['1','2','3']) n;
update public.profiles set display_name = 'Ben Smith' where id = '00000000-0000-0000-0000-000000000001';
insert into public.pushes (id, creator_id, question, expires_at, cap, share_token) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Drinks?', now() + interval '1 day', 3, 'tokentokentokentokentoken0001');
insert into public.pushes (id, creator_id, question, created_at, expires_at, share_token) values
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','00000000-0000-0000-0000-000000000001','Old', now() - interval '1 day', now() - interval '1 minute', 'tokentokentokentokentoken0002');

-- the public key cannot call the web functions at all
set local role anon;
select throws_ok($$ select public.get_push_public('tokentokentokentokentoken0001') $$, '42501', null, 'anon cannot call get_push_public');
select throws_ok($$ select public.web_respond('tokentokentokentokentoken0001','Zed',true,'device-aaaaaaaaaaaa','h') $$, '42501', null, 'anon cannot call web_respond');

set local role service_role;
select is((public.get_push_public('tokentokentokentokentoken0001'))->>'sender', 'Ben', 'public view shows sender first name only');
select ok(not ((public.get_push_public('tokentokentokentokentoken0001')) ? 'creator_id'), 'public view exposes no ids');

select is((public.web_respond('tokentokentokentokentoken0001', '  Zed  ', true, 'device-aaaaaaaaaaaa', 'iphash1'))->>'going', '2', 'web Yes counts toward going');
select is((public.web_respond('tokentokentokentokentoken0001', 'Zed', true, 'device-aaaaaaaaaaaa', 'iphash1'))->>'going', '2', 'same device again does not double count');
select is((select count(*)::int from public.web_responses), 1, 'one answer per device per push');
select is((public.web_respond('tokentokentokentokentoken0001', 'Yan', true, 'device-bbbbbbbbbbbb', 'iphash2'))->>'going', '3', 'second web Yes fills the cap');
select throws_ok($$ select public.web_respond('tokentokentokentokentoken0001','Xi',true,'device-cccccccccccc','iphash3') $$, 'P0001', 'full', 'cap blocks a third web Yes');
select lives_ok($$ select public.web_respond('tokentokentokentokentoken0001','Xi',false,'device-cccccccccccc','iphash3') $$, 'a web No is allowed when full');
select throws_ok($$ select public.web_respond('tokentokentokentokentoken0002','Xi',true,'device-dddddddddddd','iphash4') $$, 'P0001', 'expired', 'expired push rejects web answers');
select throws_ok($$ select public.web_respond('nope-nope-nope-nope-nope','Xi',true,'device-dddddddddddd','iphash4') $$, 'P0001', 'not_found', 'unknown link rejected');

-- per-IP limit: 20 new responders per hour
do $$ begin
  for i in 1..20 loop
    begin perform public.web_respond('tokentokentokentokentoken0001','N'||i,false,'device-limit-'||lpad(i::text,6,'0'),'spamip'); exception when others then null; end;
  end loop;
end $$;
select throws_ok($$ select public.web_respond('tokentokentokentokentoken0001','Late',false,'device-limit-999999','spamip') $$, 'P0001', 'rate_limited', 'IP limit kicks in');

-- claim after sign-up
reset role;
create temp table zed_code as select claim_token from public.web_responses where name = 'Zed';
grant select on zed_code to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
select is((public.claim_web_response((select claim_token from zed_code)))->>'push_id', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'claim returns the push to open');
select is((select response from public.push_recipients where recipient_id = '00000000-0000-0000-0000-000000000002'), true, 'the web answer is now on the account');
select is((select count(*)::int from public.messages where content = 'Zed is in'), 1, 'and the new member sees the history');
select is((public.get_push_responses('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')->>'going')::int, 3, 'going count is unchanged by claiming');

select * from finish();
rollback;
