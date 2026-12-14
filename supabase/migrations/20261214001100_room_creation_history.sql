-- Existing projects: review/apply after 010, never rerun setup.sql.
-- Keep only creation attribution, not room content. No room FK: deletion must
-- not erase a user's creation history. Account deletion does erase it.
create table private.room_creation_history (
  room_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade
);
create index room_creation_history_user_idx on private.room_creation_history(user_id);
revoke all on private.room_creation_history from public, anon, authenticated;

create function private.record_room_creation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.room_creation_history(room_id, user_id)
    values (new.id, new.host_id) on conflict (room_id) do nothing;
  return new;
end;
$$;
revoke all on function private.record_room_creation() from public, anon, authenticated;
create trigger record_account_room_creation after insert on public.rooms
for each row execute function private.record_room_creation();

-- Backfill only surviving rooms. Previously deleted rooms cannot be recovered.
-- Install the trigger first; unique room IDs deduplicate concurrent inserts.
insert into private.room_creation_history(room_id, user_id)
select id, host_id from public.rooms on conflict (room_id) do nothing;

create function public.my_room_creation_count() returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  return (select count(*) from private.room_creation_history where user_id = auth.uid());
end;
$$;
revoke all on function public.my_room_creation_count() from public, anon;
grant execute on function public.my_room_creation_count() to authenticated;
