-- Push live upgrade part 5: make sure live chat updates are on (harmless if already on).
begin;
-- Live chat updates: new messages are pushed to open chat screens. Safe to run when already enabled.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
commit;
