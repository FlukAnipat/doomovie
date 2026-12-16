-- Apply after 036. Explicit admin corrections with stale-data protection and audit.
create table private.member_edit_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  target_id uuid references auth.users(id) on delete set null,
  before_values jsonb not null,
  after_values jsonb not null,
  reason text not null,
  created_at timestamptz not null default clock_timestamp()
);
revoke all on private.member_edit_audit from public,anon,authenticated;

create function public.admin_member_details(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if not exists(select 1 from auth.users where id=p_user_id and is_anonymous is false)
    then raise invalid_parameter_value; end if;
  return (select jsonb_build_object('values',jsonb_build_object(
    'displayName',coalesce(nullif(btrim(p.display_name),''),p.username),
    'coins',coalesce(w.coins,0),'xp',coalesce(w.xp,0),'checkins',coalesce(w.checkins,0),
    'genre',coalesce(a.genre,''),'artist',coalesce(a.artist,'')),
    'level',private.reward_level(coalesce(w.xp,0)),
    'levelBase',s.level_base,'levelStep',s.level_step)
    from public.account_profiles p cross join private.reward_settings s
    left join private.reward_wallets w on w.user_id=p.id
    left join private.account_usage a on a.user_id=p.id where p.id=p_user_id);
end;
$$;

create function public.admin_save_member_details(p_user_id uuid,p_expected jsonb,p_values jsonb,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_before jsonb; v_after jsonb; v_coins integer; v_xp integer; v_checkins integer;
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if not exists(select 1 from auth.users where id=p_user_id and is_anonymous is false)
    then raise invalid_parameter_value; end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 200
    or p_reason~'[[:cntrl:]]' or jsonb_typeof(p_values) is distinct from 'object'
    or jsonb_typeof(p_expected) is distinct from 'object' then raise invalid_parameter_value; end if;
  if (select count(*) from jsonb_object_keys(p_values))<>6
    or not (p_values ?& array['displayName','coins','xp','checkins','genre','artist'])
    or jsonb_typeof(p_values->'displayName') is distinct from 'string'
    or jsonb_typeof(p_values->'genre') is distinct from 'string'
    or jsonb_typeof(p_values->'artist') is distinct from 'string'
    or jsonb_typeof(p_values->'coins') is distinct from 'number'
    or jsonb_typeof(p_values->'xp') is distinct from 'number'
    or jsonb_typeof(p_values->'checkins') is distinct from 'number'
    then raise invalid_parameter_value; end if;
  if length(btrim(p_values->>'displayName')) not between 1 and 40
    or length(btrim(p_values->>'genre'))>40 or length(btrim(p_values->>'artist'))>80
    or (p_values->>'displayName')~'[[:cntrl:]]'
    or (p_values->>'genre')~'[[:cntrl:]]' or (p_values->>'artist')~'[[:cntrl:]]'
    or (p_values->>'coins')!~'^[0-9]+$' or (p_values->>'xp')!~'^[0-9]+$'
    or (p_values->>'checkins')!~'^[0-9]+$' then raise invalid_parameter_value; end if;
  if (p_values->>'coins')::numeric>2000000000 or (p_values->>'xp')::numeric>2000000000
    or (p_values->>'checkins')::numeric>2000000000 then raise invalid_parameter_value; end if;
  v_coins:=(p_values->>'coins')::integer; v_xp:=(p_values->>'xp')::integer;
  v_checkins:=(p_values->>'checkins')::integer;
  -- Serialize account edits and normal reward transactions without trusting
  -- client-provided roles, IDs, balances, or requested levels.
  perform 1 from public.account_profiles where id=p_user_id for update;
  insert into private.reward_wallets(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from private.reward_wallets where user_id=p_user_id for update;
  insert into private.account_usage(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from private.account_usage where user_id=p_user_id for update;
  v_before:=public.admin_member_details(p_user_id)->'values';
  if v_before is distinct from p_expected then
    raise exception using errcode='40001',message='Member details changed; reload before saving';
  end if;
  update public.account_profiles set display_name=btrim(p_values->>'displayName') where id=p_user_id;
  update private.reward_wallets set coins=v_coins,xp=v_xp,checkins=v_checkins where user_id=p_user_id;
  update private.account_usage set genre=btrim(p_values->>'genre'),artist=btrim(p_values->>'artist') where user_id=p_user_id;
  v_after:=public.admin_member_details(p_user_id);
  insert into private.member_edit_audit(actor_id,target_id,before_values,after_values,reason)
    values(auth.uid(),p_user_id,v_before,v_after->'values',btrim(p_reason));
  return v_after;
end;
$$;
revoke all on function public.admin_member_details(uuid),public.admin_save_member_details(uuid,jsonb,jsonb,text) from public,anon;
grant execute on function public.admin_member_details(uuid),public.admin_save_member_details(uuid,jsonb,jsonb,text) to authenticated;
