-- Chat: text only, bounded length, people can only post normal messages (system messages come
-- from the server), and a cancelled push's chat is read-only.
alter table public.messages
  add constraint messages_content_len check (char_length(btrim(content)) between 1 and 2000);

drop policy "messages: members insert" on public.messages;
create policy "messages: members insert" on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and kind = 'user'
    and public.is_chat_member(push_id)
    and exists (select 1 from public.pushes p where p.id = push_id and p.status = 'active')
  );
