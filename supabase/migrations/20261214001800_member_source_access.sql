-- Review/apply after 017. Exposes effective menu access, not private policies.
create function public.my_source_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  return (select jsonb_object_agg(key,private.source_is_enabled(key)) from private.source_access);
end;
$$;
revoke all on function public.my_source_access() from public,anon;
grant execute on function public.my_source_access() to authenticated;
