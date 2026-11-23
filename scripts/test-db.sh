#!/usr/bin/env bash
# Run the database tests on the LOCAL stack. Clears local test users first (the tests assume none exist).
set -euo pipefail
cd "$(dirname "$0")/.."
docker exec supabase_db_push psql -U postgres -qAt -c "select 1 from supabase_migrations.schema_migrations limit 1" >/dev/null
docker exec supabase_db_push psql -U postgres -q -c "delete from auth.users" >/dev/null
npx supabase test db
