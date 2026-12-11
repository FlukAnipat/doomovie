-- Database foundation only: the provider-agnostic client engine remains Step 6.
create function private.commit_room_state(
  p_room_id uuid, p_expected_rev bigint, p_status text, p_position double precision,
  p_source jsonb, p_replace_source boolean
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_room public.rooms;
  v_source jsonb;
  v_state jsonb;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not private.can_control_room(p_room_id) then
    raise exception using errcode = '42501', message = 'คุณไม่มีสิทธิ์ควบคุมห้องนี้';
  end if;
  if p_expected_rev is null or p_expected_rev < 0 or p_expected_rev >= 9007199254740991 then
    raise exception using errcode = '22023', message = 'ลำดับสถานะไม่ถูกต้อง';
  end if;
  perform private.expire_room_members(p_room_id);
  if (v_room.state->>'rev')::bigint <> p_expected_rev then
    return jsonb_build_object('applied', false, 'state', v_room.state);
  end if;
  v_source := case when p_replace_source then coalesce(p_source, 'null'::jsonb)
    else v_room.state->'source' end;
  if not private.is_valid_source(v_source) then
    raise exception using errcode = '22023', message = 'แหล่งวิดีโอไม่ถูกต้อง';
  end if;
  if p_replace_source and v_source->>'provider' = 'html5'
    and v_source->>'ref' not like 'https://%'
    and (
      split_part(v_source->>'ref', '/', 2) <> p_room_id::text
      or not exists (select 1 from storage.objects
        where bucket_id = 'videos' and name = v_source->>'ref')
    )
  then raise exception using errcode = '42501', message = 'ไฟล์นี้ไม่ได้อยู่ในห้องของคุณ'; end if;
  if p_status is null or p_status not in ('playing','paused')
    or p_position is null or not (p_position between 0 and 9007199254740991)
    or (not p_replace_source and (v_source = 'null'::jsonb or v_source->>'provider' = 'external'))
  then raise exception using errcode = '22023', message = 'ไม่สามารถควบคุมการเล่นแหล่งนี้ได้'; end if;
  v_state := jsonb_build_object(
    'source', v_source,
    'status', case when p_replace_source then 'paused' else p_status end,
    'position', case when p_replace_source then 0 else p_position end,
    'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
    'rev', p_expected_rev + 1,
    'by', auth.uid()
  );
  update public.rooms set state = v_state, updated_at = clock_timestamp()
  where id = p_room_id;
  return jsonb_build_object('applied', true, 'state', v_state);
end;
$$;

create function public.set_room_source(p_room_id uuid, p_expected_rev bigint, p_source jsonb)
returns jsonb
language sql security definer
set search_path = ''
as $$
  select private.commit_room_state(p_room_id, p_expected_rev, 'paused', 0, p_source, true);
$$;

create function public.update_playback(
  p_room_id uuid, p_expected_rev bigint, p_status text, p_position double precision
)
returns jsonb
language sql security definer
set search_path = ''
as $$
  select private.commit_room_state(p_room_id, p_expected_rev, p_status, p_position, null, false);
$$;

-- Private helpers must never become alternative client entry points.
revoke all on function private.commit_room_state(uuid,bigint,text,double precision,jsonb,boolean)
from public, anon, authenticated;
-- The wrappers run as the owner but all identity/authorization checks use auth.uid().

revoke all on function public.set_room_source(uuid,bigint,jsonb),
  public.update_playback(uuid,bigint,text,double precision)
from public, anon, authenticated;
grant execute on function public.set_room_source(uuid,bigint,jsonb),
  public.update_playback(uuid,bigint,text,double precision)
to authenticated;
