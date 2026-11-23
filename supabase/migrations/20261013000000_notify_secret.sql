-- The edge function is called with a shared secret header instead of the project key
-- (new-style secret keys are not JWTs). app_config keys: notify_url, notify_secret.
create or replace function public.dispatch_outbox()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text;
begin
  select value into v_url from public.app_config where key = 'notify_url';
  select value into v_secret from public.app_config where key = 'notify_secret';
  if v_url is not null and v_secret is not null then
    perform net.http_post(v_url, jsonb_build_object('id', new.id),
      headers := jsonb_build_object('content-type', 'application/json', 'x-notify-secret', v_secret));
  end if;
  return new;
end $$;
