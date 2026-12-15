-- Apply after 025. Admin writes and member reads use the same source_access rows.
-- Explicit keys also cover existing projects without every optional source row.
create or replace function public.my_source_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  return jsonb_build_object(
    'youtube',private.source_is_enabled('youtube'),
    'movies',private.source_is_enabled('movies'),
    'netflix',private.source_is_enabled('netflix'),
    'links',private.source_is_enabled('links'),
    'uploads',private.source_is_enabled('uploads'),
    'screen',private.source_is_enabled('screen')
  );
end;
$$;
revoke all on function public.my_source_access() from public,anon;
grant execute on function public.my_source_access() to authenticated;
