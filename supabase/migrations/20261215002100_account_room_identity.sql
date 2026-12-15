-- Apply after 020. Room names follow the account profile, not a device alias.
alter table public.room_members drop constraint room_members_nickname_check;
alter table public.room_members add constraint room_members_nickname_check
  check(char_length(btrim(nickname)) between 1 and 40);

create function private.room_account_identity() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_name text;
begin
  select coalesce(nullif(btrim(p.display_name),''),p.username) into v_name
    from public.account_profiles p join auth.users u on u.id=p.id
    where p.id=new.user_id and u.is_anonymous is false;
  if v_name is not null then new.nickname:=v_name; end if;
  return new;
end;
$$;
revoke all on function private.room_account_identity() from public,anon,authenticated;
create trigger room_account_identity before insert or update on public.room_members
for each row execute function private.room_account_identity();

create function private.sync_account_room_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.room_members set nickname=coalesce(nullif(btrim(new.display_name),''),new.username)
    where user_id=new.id and left_at is null
      and nickname is distinct from coalesce(nullif(btrim(new.display_name),''),new.username);
  return new;
end;
$$;
revoke all on function private.sync_account_room_identity() from public,anon,authenticated;
create trigger sync_account_room_identity after update of display_name,username on public.account_profiles
for each row execute function private.sync_account_room_identity();

-- Fix current memberships immediately. Historical queue author labels are
-- deliberately unchanged: they describe the account name when an item was added.
update public.room_members m set nickname=coalesce(nullif(btrim(p.display_name),''),p.username)
from public.account_profiles p join auth.users u on u.id=p.id
where m.user_id=p.id and m.left_at is null and u.is_anonymous is false
  and m.nickname is distinct from coalesce(nullif(btrim(p.display_name),''),p.username);
