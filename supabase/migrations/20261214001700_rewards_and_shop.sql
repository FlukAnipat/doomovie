-- Review/apply after 016. No hosted migration is run by the application.
-- Rewards are for check-in/progression only, never playback or YouTube engagement.
create table private.reward_settings (
  singleton boolean primary key default true check(singleton),
  revision integer not null default 0,
  daily_xp integer not null default 20 check(daily_xp between 0 and 10000),
  daily_coins integer not null default 5 check(daily_coins between 0 and 10000),
  level_base integer not null default 100 check(level_base between 10 and 10000),
  level_step integer not null default 50 check(level_step between 0 and 10000)
);
insert into private.reward_settings(singleton) values(true);
create table private.reward_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  xp integer not null default 0 check(xp between 0 and 2000000000),
  coins integer not null default 0 check(coins between 0 and 2000000000),
  checkins integer not null default 0 check(checkins>=0),
  color text,
  frame text,
  effect text
);
create table private.cosmetic_items (
  code text primary key check(code ~ '^[a-z_]{3,40}$'),
  name text not null check(length(btrim(name)) between 1 and 60),
  kind text not null check(kind in ('color','frame','effect')),
  style text not null check(style in ('mint','sky','gold','violet','glow','shine')),
  price integer not null check(price between 0 and 1000000),
  min_level integer not null default 1 check(min_level between 1 and 100),
  active boolean not null default true,
  revision integer not null default 0
);
insert into private.cosmetic_items(code,name,kind,style,price,min_level) values
('color_mint','ชื่อสีมิ้นต์','color','mint',100,1),
('color_sky','ชื่อสีฟ้า','color','sky',100,1),
('color_violet','ชื่อสีม่วง','color','violet',150,2),
('frame_gold','กรอบทอง','frame','gold',300,5),
('frame_mint','กรอบมิ้นต์','frame','mint',200,3),
('effect_glow','ประกายรอบชื่อ','effect','glow',250,3),
('effect_shine','แสงไล่บนชื่อ','effect','shine',300,5);
create table private.cosmetic_inventory (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_code text not null references private.cosmetic_items(code),
  acquired_at timestamptz not null default clock_timestamp(),
  primary key(user_id,item_code)
);
create table private.reward_achievements (
  code text primary key check(code ~ '^[a-z_]{3,40}$'),
  name text not null check(length(btrim(name)) between 1 and 60),
  metric text not null check(metric in ('checkins','level')),
  target integer not null check(target between 1 and 10000),
  xp integer not null check(xp between 0 and 10000),
  coins integer not null check(coins between 0 and 10000),
  item_code text references private.cosmetic_items(code),
  active boolean not null default true,
  revision integer not null default 0
);
insert into private.reward_achievements(code,name,metric,target,xp,coins,item_code) values
('first_checkin','เริ่มต้นไปด้วยกัน','checkins',1,10,5,null),
('seven_checkins','แวะมาทักทาย 7 วัน','checkins',7,50,20,null),
('thirty_checkins','สมาชิกขาประจำ','checkins',30,150,50,null),
('level_five','ก้าวสู่ระดับ 5','level',5,0,20,'frame_mint'),
('level_ten','ก้าวสู่ระดับ 10','level',10,0,50,'frame_gold');
create table private.reward_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  kind text not null check(kind in ('checkin','achievement','purchase')),
  xp integer not null,
  coins integer not null,
  label text not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(user_id,event_key)
);
create index reward_ledger_user_date on private.reward_ledger(user_id,created_at desc,id desc);
revoke all on private.reward_settings,private.reward_wallets,private.cosmetic_items,
  private.cosmetic_inventory,private.reward_achievements,private.reward_ledger from public,anon,authenticated;

create function private.reward_level(p_xp integer) returns integer
language sql stable security definer set search_path='' as $$
  select coalesce(max(n),1) from pg_catalog.generate_series(1,100) n cross join private.reward_settings s
  where (n-1)::bigint*s.level_base+(n-1)::bigint*(n-2)*s.level_step/2<=p_xp;
$$;
create function private.require_reward_account() returns uuid
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  return auth.uid();
end;
$$;
create function private.reward_enabled(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.is_app_admin() or exists(select 1 from private.feature_access where key=p_key and not locked);
$$;
revoke all on function private.reward_level(integer),private.require_reward_account(),private.reward_enabled(text)
  from public,anon,authenticated;

create or replace function public.admin_feature_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object('key',key,'locked',locked,'revision',revision,
    'available',key in ('checkin','levels','shop','inventory')) order by key) from private.feature_access);
end;
$$;
create function public.my_rewards() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account(); v_wallet private.reward_wallets;
  v_level integer; v_today text:=to_char(statement_timestamp() at time zone 'Asia/Bangkok','YYYY-MM-DD');
begin
  insert into private.reward_wallets(user_id) values(v_user) on conflict do nothing;
  select * into v_wallet from private.reward_wallets where user_id=v_user;
  v_level:=private.reward_level(v_wallet.xp);
  return jsonb_build_object(
    'xp',v_wallet.xp,'coins',v_wallet.coins,'checkins',v_wallet.checkins,'level',v_level,
    'nextLevelXp',(select case when v_level=100 then null else
      v_level::bigint*level_base+v_level::bigint*(v_level-1)*level_step/2 end from private.reward_settings),
    'day',v_today,
    'checkedIn',exists(select 1 from private.reward_ledger where user_id=v_user and event_key='checkin:'||v_today),
    'dailyXp',(select daily_xp from private.reward_settings),'dailyCoins',(select daily_coins from private.reward_settings),
    'access',jsonb_build_object('daily',private.reward_enabled('checkin'),
      'achievements',private.reward_enabled('levels'),'shop',private.reward_enabled('shop'),
      'inventory',private.reward_enabled('inventory'),'wallet',true),
    'equipped',jsonb_build_object('color',v_wallet.color,'frame',v_wallet.frame,'effect',v_wallet.effect),
    'items',(select coalesce(jsonb_agg(jsonb_build_object('code',i.code,'name',i.name,'kind',i.kind,'style',i.style,
      'price',i.price,'minLevel',i.min_level,'active',i.active,'revision',i.revision,
      'owned',exists(select 1 from private.cosmetic_inventory o where o.user_id=v_user and o.item_code=i.code))
      order by i.kind,i.price,i.code),'[]'::jsonb) from private.cosmetic_items i
      where i.active or exists(select 1 from private.cosmetic_inventory o where o.user_id=v_user and o.item_code=i.code)),
    'achievements',(select coalesce(jsonb_agg(jsonb_build_object('code',a.code,'name',a.name,'metric',a.metric,
      'target',a.target,'xp',a.xp,'coins',a.coins,'itemCode',a.item_code,'revision',a.revision,
      'claimed',exists(select 1 from private.reward_ledger l where l.user_id=v_user and l.event_key='achievement:'||a.code))
      order by a.metric,a.target,a.code),'[]'::jsonb) from private.reward_achievements a where a.active),
    'history',(select coalesce(jsonb_agg(jsonb_build_object('kind',l.kind,'xp',l.xp,'coins',l.coins,
      'label',l.label,'createdAt',l.created_at) order by l.id desc),'[]'::jsonb)
      from (select * from private.reward_ledger where user_id=v_user order by id desc limit 20) l));
end;
$$;
create function public.claim_daily_reward() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account(); v_settings private.reward_settings;
  v_key text:='checkin:'||to_char(statement_timestamp() at time zone 'Asia/Bangkok','YYYY-MM-DD');
begin
  if not private.reward_enabled('checkin') then raise insufficient_privilege; end if;
  insert into private.reward_wallets(user_id) values(v_user) on conflict do nothing;
  perform 1 from private.reward_wallets where user_id=v_user for update;
  if exists(select 1 from private.reward_ledger where user_id=v_user and event_key=v_key) then return public.my_rewards(); end if;
  select * into v_settings from private.reward_settings for share;
  insert into private.reward_ledger(user_id,event_key,kind,xp,coins,label)
    values(v_user,v_key,'checkin',v_settings.daily_xp,v_settings.daily_coins,'เช็กอินประจำวัน');
  update private.reward_wallets set xp=xp+v_settings.daily_xp,coins=coins+v_settings.daily_coins,checkins=checkins+1 where user_id=v_user;
  return public.my_rewards();
end;
$$;
create function public.claim_reward_achievement(p_code text,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account(); v_wallet private.reward_wallets; v_item private.reward_achievements;
begin
  if not private.reward_enabled('levels') then raise insufficient_privilege; end if;
  insert into private.reward_wallets(user_id) values(v_user) on conflict do nothing;
  select * into v_wallet from private.reward_wallets where user_id=v_user for update;
  if exists(select 1 from private.reward_ledger where user_id=v_user and event_key='achievement:'||p_code) then return public.my_rewards(); end if;
  select * into v_item from private.reward_achievements where code=p_code and active for share;
  if not found or p_revision is distinct from v_item.revision then raise exception using errcode='40001',message='Reward changed'; end if;
  if (case v_item.metric when 'checkins' then v_wallet.checkins else private.reward_level(v_wallet.xp) end)<v_item.target
    then raise invalid_parameter_value; end if;
  insert into private.reward_ledger(user_id,event_key,kind,xp,coins,label)
    values(v_user,'achievement:'||v_item.code,'achievement',v_item.xp,v_item.coins,v_item.name);
  update private.reward_wallets set xp=xp+v_item.xp,coins=coins+v_item.coins where user_id=v_user;
  if v_item.item_code is not null then
    insert into private.cosmetic_inventory(user_id,item_code) values(v_user,v_item.item_code) on conflict do nothing;
  end if;
  return public.my_rewards();
end;
$$;
create function public.buy_cosmetic(p_code text,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account(); v_wallet private.reward_wallets; v_item private.cosmetic_items;
begin
  if not private.reward_enabled('shop') then raise insufficient_privilege; end if;
  insert into private.reward_wallets(user_id) values(v_user) on conflict do nothing;
  select * into v_wallet from private.reward_wallets where user_id=v_user for update;
  if exists(select 1 from private.cosmetic_inventory where user_id=v_user and item_code=p_code) then return public.my_rewards(); end if;
  select * into v_item from private.cosmetic_items where code=p_code and active for share;
  if not found or p_revision is distinct from v_item.revision then raise exception using errcode='40001',message='Item changed'; end if;
  if v_wallet.coins<v_item.price or private.reward_level(v_wallet.xp)<v_item.min_level then raise invalid_parameter_value; end if;
  insert into private.cosmetic_inventory(user_id,item_code) values(v_user,v_item.code);
  insert into private.reward_ledger(user_id,event_key,kind,xp,coins,label)
    values(v_user,'purchase:'||v_item.code,'purchase',0,-v_item.price,v_item.name);
  update private.reward_wallets set coins=coins-v_item.price where user_id=v_user;
  return public.my_rewards();
end;
$$;
create function public.equip_cosmetic(p_kind text,p_code text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account();
begin
  if not private.reward_enabled('inventory') then raise insufficient_privilege; end if;
  if p_kind is null or p_kind not in ('color','frame','effect') then raise invalid_parameter_value; end if;
  insert into private.reward_wallets(user_id) values(v_user) on conflict do nothing;
  perform 1 from private.reward_wallets where user_id=v_user for update;
  if p_code is not null and not exists(select 1 from private.cosmetic_inventory o
    join private.cosmetic_items i on i.code=o.item_code where o.user_id=v_user and o.item_code=p_code and i.kind=p_kind)
    then raise insufficient_privilege; end if;
  update private.reward_wallets set color=case when p_kind='color' then p_code else color end,
    frame=case when p_kind='frame' then p_code else frame end,effect=case when p_kind='effect' then p_code else effect end where user_id=v_user;
  return public.my_rewards();
end;
$$;

create function public.admin_reward_config() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return jsonb_build_object('settings',(select jsonb_build_object('revision',revision,'dailyXp',daily_xp,
    'dailyCoins',daily_coins,'levelBase',level_base,'levelStep',level_step) from private.reward_settings),
    'items',(select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'kind',kind,'style',style,
      'price',price,'minLevel',min_level,'active',active,'revision',revision) order by code),'[]'::jsonb) from private.cosmetic_items),
    'achievements',(select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'metric',metric,'target',target,
      'xp',xp,'coins',coins,'itemCode',item_code,'active',active,'revision',revision) order by code),'[]'::jsonb) from private.reward_achievements));
end;
$$;
create function public.save_reward_settings(p_revision integer,p_daily_xp integer,p_daily_coins integer,p_level_base integer,p_level_step integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_daily_xp is null or p_daily_coins is null or p_level_base is null or p_level_step is null
    or p_daily_xp not between 0 and 10000 or p_daily_coins not between 0 and 10000
    or p_level_base not between 10 and 10000 or p_level_step not between 0 and 10000 then raise invalid_parameter_value; end if;
  update private.reward_settings set daily_xp=p_daily_xp,daily_coins=p_daily_coins,level_base=p_level_base,
    level_step=p_level_step,revision=revision+1 where revision=p_revision;
  if not found then raise exception using errcode='40001',message='Settings changed'; end if;
  return public.admin_reward_config();
end;
$$;
create function public.save_cosmetic_item(p_code text,p_revision integer,p_name text,p_price integer,p_min_level integer,p_active boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 60 or p_price is null or p_min_level is null or p_active is null
    or p_price not between 0 and 1000000 or p_min_level not between 1 and 100 then raise invalid_parameter_value; end if;
  update private.cosmetic_items set name=btrim(p_name),price=p_price,min_level=p_min_level,active=p_active,revision=revision+1
    where code=p_code and revision=p_revision;
  if not found then raise exception using errcode='40001',message='Item changed'; end if;
  return public.admin_reward_config();
end;
$$;
create function public.save_reward_achievement(p_code text,p_revision integer,p_name text,p_target integer,p_xp integer,p_coins integer,p_active boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 60 or p_target is null or p_xp is null or p_coins is null or p_active is null
    or p_target not between 1 and 10000 or p_xp not between 0 and 10000 or p_coins not between 0 and 10000 then raise invalid_parameter_value; end if;
  update private.reward_achievements set name=btrim(p_name),target=p_target,xp=p_xp,coins=p_coins,active=p_active,revision=revision+1
    where code=p_code and revision=p_revision;
  if not found then raise exception using errcode='40001',message='Achievement changed'; end if;
  return public.admin_reward_config();
end;
$$;
revoke all on function public.my_rewards(),public.claim_daily_reward(),public.claim_reward_achievement(text,integer),
  public.buy_cosmetic(text,integer),public.equip_cosmetic(text,text),public.admin_reward_config(),
  public.save_reward_settings(integer,integer,integer,integer,integer),
  public.save_cosmetic_item(text,integer,text,integer,integer,boolean),
  public.save_reward_achievement(text,integer,text,integer,integer,integer,boolean) from public,anon;
grant execute on function public.my_rewards(),public.claim_daily_reward(),public.claim_reward_achievement(text,integer),
  public.buy_cosmetic(text,integer),public.equip_cosmetic(text,text),public.admin_reward_config(),
  public.save_reward_settings(integer,integer,integer,integer,integer),
  public.save_cosmetic_item(text,integer,text,integer,integer,boolean),
  public.save_reward_achievement(text,integer,text,integer,integer,integer,boolean) to authenticated;
