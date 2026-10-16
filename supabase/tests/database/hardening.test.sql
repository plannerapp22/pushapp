begin;
select plan(8);

select is((select count(*)::int from information_schema.role_table_grants where table_schema='public' and grantee='anon'), 0, 'the public key has no table privileges');
select is((select count(*)::int from information_schema.role_table_grants where table_schema='public' and grantee='authenticated' and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')), 0, 'signed-in users cannot truncate or alter tables');
select is((select count(*)::int from information_schema.role_table_grants where table_schema='public' and grantee='authenticated' and table_name in ('app_config','notification_outbox','claim_attempts','contact_lookups','web_responses','push_invites','events')), 0, 'internal tables are closed to signed-in users');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prorettype='trigger'::regtype and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'no trigger function is callable');

insert into auth.users (id, phone, instance_id, aud, role) values
 ('00000000-0000-0000-0000-000000000001','61400000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('00000000-0000-0000-0000-000000000002','61400000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('00000000-0000-0000-0000-000000000003','61400000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
insert into public.pushes (id, creator_id, question, expires_at) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','00000000-0000-0000-0000-000000000001','Q', now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
select is(public.blocked_either_way('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002'), false, 'a third person cannot learn that two others blocked each other');
select is(public.push_going_count('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), null, 'a stranger gets no going count');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select is(public.push_going_count('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1, 'the organiser does');
set local role anon;
select throws_ok($$ select * from public.pushes $$, '42501', null, 'the public key cannot even try to read pushes');

select * from finish();
rollback;
