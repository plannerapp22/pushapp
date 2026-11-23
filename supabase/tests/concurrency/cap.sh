#!/usr/bin/env bash
# 8 invitees answer Yes at the same instant on a push with cap 3 (organiser + 2).
# Exactly 2 must get in. Needs `supabase start`. Cleans up after itself.
set -euo pipefail
DB=supabase_db_push
psqlx() { docker exec -i $DB psql -U postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
PUSH=dddddddd-dddd-dddd-dddd-dddddddddddd
uid() { printf '00000000-0000-0000-0000-0000000000%02d' "$1"; }

psqlx <<SQL
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000000%';
insert into auth.users (id, phone, instance_id, aud, role)
select ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, '614000001' || lpad(n::text, 2, '0'),
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated' from generate_series(1, 9) n;
insert into public.pushes (id, creator_id, question, expires_at, cap)
values ('$PUSH', '$(uid 1)', 'race', now() + interval '1 day', 3);
insert into public.push_recipients (push_id, recipient_id)
select '$PUSH', ('00000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid from generate_series(2, 9) n;
SQL

for n in 2 3 4 5 6 7 8 9; do
  ( psqlx -c "set role authenticated; set request.jwt.claims = '{\"sub\":\"$(uid $n)\",\"role\":\"authenticated\"}'; select public.respond_to_push('$PUSH', true);" >/dev/null 2>&1 || true ) &
done
wait

YES=$(psqlx -c "select count(*) from public.push_recipients where push_id='$PUSH' and response")
psqlx -c "delete from auth.users where id::text like '00000000-0000-0000-0000-0000000000%';" >/dev/null
if [ "$YES" = "2" ]; then echo "PASS: exactly 2 Yes under concurrent answers (cap 3 incl. organiser)"; else echo "FAIL: $YES Yes"; exit 1; fi
