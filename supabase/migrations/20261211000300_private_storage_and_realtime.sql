insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4','video/webm']);

create function private.video_room_id(p_name text)
returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9][A-Za-z0-9_.-]{0,199}\.(mp4|webm)$' then
    return null;
  end if;
  -- Cast safely: malformed UUID paths must deny access, never cause a policy error.
  perform split_part(p_name, '/', 1)::uuid;
  return split_part(p_name, '/', 2)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

create policy "members read room videos or own uploads"
on storage.objects for select to authenticated
using (bucket_id = 'videos' and (
  (owner_id = (select auth.uid())::text and split_part(name, '/', 1) = (select auth.uid())::text)
  or private.is_room_member(private.video_room_id(name))
));

create policy "members upload to their own room folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'videos'
  and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text
  and private.is_room_member(private.video_room_id(name))
);

create policy "upload owners delete their files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'videos'
  and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text
);
-- No UPDATE policy: clients cannot overwrite files or change ownership with upsert.

create function private.can_access_room_topic(p_topic text, p_extension text, p_write boolean)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rooms r
    where private.is_room_member(r.id) and (
      (p_topic = 'room:' || r.channel_id::text || ':chat' and p_extension in ('broadcast','presence'))
      or (p_topic = 'room:' || r.channel_id::text || ':state'
        and p_extension = 'broadcast' and not p_write)
    )
  );
$$;

-- realtime.messages already has RLS; do NOT ALTER managed table ownership/RLS.
create policy "room members receive private messages"
on realtime.messages for select to authenticated
using (private.can_access_room_topic((select realtime.topic()), extension::text, false));

create policy "room members send chat and presence only"
on realtime.messages for insert to authenticated
with check (private.can_access_room_topic((select realtime.topic()), extension::text, true));

create function private.broadcast_room_state()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.state is distinct from old.state then
    perform realtime.send(
      jsonb_build_object('roomId', new.id, 'state', new.state),
      'sync_state', 'room:' || new.channel_id::text || ':state', true
    );
  end if;
  return null;
end;
$$;

create trigger broadcast_authoritative_state
after update of state on public.rooms
for each row execute function private.broadcast_room_state();

revoke all on function private.video_room_id(text),
  private.can_access_room_topic(text,text,boolean), private.broadcast_room_state()
from public, anon, authenticated;
grant execute on function private.video_room_id(text),
  private.can_access_room_topic(text,text,boolean)
to authenticated;
