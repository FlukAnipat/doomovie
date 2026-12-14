-- Existing installations: run after 009. No client may grant admin privileges.
create table private.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on private.app_admins from public, anon, authenticated;
create function private.is_app_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.app_admins a join auth.users u on u.id = a.user_id
    where a.user_id = auth.uid() and u.is_anonymous is false);
$$;
revoke all on function private.is_app_admin() from public, anon, authenticated;

create table private.app_settings (
  singleton boolean primary key default true check (singleton),
  revision integer not null default 0,
  avatar_upload boolean not null default true,
  announcement text not null default '' check (length(announcement) <= 200)
);
insert into private.app_settings(singleton) values (true);
revoke all on private.app_settings from public, anon, authenticated;

alter table public.account_profiles
  add column display_name text check (length(btrim(display_name)) between 1 and 40),
  add column avatar_path text;

create function public.my_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  return (select jsonb_build_object('username', p.username,
    'displayName', coalesce(p.display_name, p.username), 'avatarPath', p.avatar_path,
    'role', case when private.is_app_admin() then 'admin' else 'member' end,
    'avatarUpload', s.avatar_upload, 'announcement', s.announcement)
    from public.account_profiles p cross join private.app_settings s where p.id = auth.uid());
end;
$$;
create function public.save_my_profile(p_display_name text, p_avatar_path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if p_display_name is null or length(btrim(p_display_name)) not between 1 and 40
    or p_display_name ~ '[[:cntrl:]]' then raise invalid_parameter_value; end if;
  if p_avatar_path is not null and p_avatar_path <> auth.uid()::text || '/avatar.webp'
    then raise invalid_parameter_value; end if;
  if p_avatar_path is distinct from (select avatar_path from public.account_profiles where id = auth.uid())
    and p_avatar_path is not null
    and not (select avatar_upload from private.app_settings)
    then raise insufficient_privilege; end if;
  if p_avatar_path is not null and not exists (
    select 1 from storage.objects where bucket_id = 'avatars' and name = p_avatar_path)
    then raise invalid_parameter_value; end if;
  update public.account_profiles set display_name = btrim(p_display_name),
    avatar_path = p_avatar_path where id = auth.uid();
  return public.my_profile();
end;
$$;
create function public.admin_settings() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_build_object('revision', revision, 'avatarUpload', avatar_upload,
    'announcement', announcement) from private.app_settings);
end;
$$;
create function public.save_admin_settings(p_revision integer, p_avatar_upload boolean, p_announcement text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_announcement is null or length(p_announcement) > 200 or p_avatar_upload is null
    then raise invalid_parameter_value; end if;
  update private.app_settings set revision = revision + 1, avatar_upload = p_avatar_upload,
    announcement = btrim(p_announcement) where revision = p_revision;
  if not found then raise exception using errcode = '40001', message = 'Settings changed; reload'; end if;
  return public.admin_settings();
end;
$$;
revoke all on function public.my_profile(), public.save_my_profile(text,text),
  public.admin_settings(), public.save_admin_settings(integer,boolean,text) from public, anon;
grant execute on function public.my_profile(), public.save_my_profile(text,text),
  public.admin_settings(), public.save_admin_settings(integer,boolean,text) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 262144, array['image/webp']);
create function private.can_upload_avatar(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name = auth.uid()::text || '/avatar.webp'
    and (select avatar_upload from private.app_settings)
    and exists (select 1 from auth.users where id = auth.uid() and is_anonymous is false);
$$;
revoke all on function private.can_upload_avatar(text) from public, anon;
grant execute on function private.can_upload_avatar(text) to authenticated;
create policy "owners read avatar" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar.webp');
create policy "owners insert enabled avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and private.can_upload_avatar(name));
create policy "owners replace enabled avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and private.can_upload_avatar(name))
  with check (bucket_id = 'avatars' and private.can_upload_avatar(name));
create policy "owners delete avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '/avatar.webp');
