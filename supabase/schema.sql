-- Supabase → SQL Editor → New query → энэ кодыг ажиллуулна
create table if not exists predictions (
  soum_id text not null,
  soum_name text,
  aimag_name text,
  center_lat double precision,
  center_lon double precision,
  year int not null,
  doy int not null,
  date text,
  target_doy int,
  target_date text,
  vci double precision,
  class_now int,
  p30_pct_of_normal double precision,
  p90_pct_of_normal double precision,
  swvl1_z double precision,
  t2m_z double precision,
  low_reliability int,
  y_vci double precision,
  y_class int,
  split text,
  pred_class int,
  p_normal double precision,
  p_moderate double precision,
  p_severe double precision,
  pred_vci double precision,
  primary key (soum_id, year, doy)
);
create index if not exists predictions_period on predictions (year, doy);

-- Апп-ын гулсуурт зориулсан (он, үе)-ийн жагсаалт
create or replace view periods as
  select distinct year, doy, date from predictions order by year, doy;

-- Нийтэд зөвхөн унших эрх (anon key-ээр бичих боломжгүй)
alter table predictions enable row level security;
drop policy if exists "public read" on predictions;
create policy "public read" on predictions for select using (true);
-- Шинэ Supabase project-уудад эрх автоматаар олгогддоггүй тул шууд олгоно
grant select, insert, update on public.predictions to service_role;
grant select on public.predictions to anon, authenticated;
grant select on public.periods to anon, authenticated, service_role;

-- =====================================================================
-- Утасны мэдэгдэл (Web Push) — 2026-12 нэмэгдсэн. Энэ хэсгийг SQL Editor-т дахин ажиллуулахад аюулгүй.
-- anon key-ээр хүснэгтийг УНШИЖ БОЛОХГҮЙ: зөвхөн доорх 2 функцээр өөрийн бүртгэлийг нэмэх/устгах боломжтой.
-- Илгээгч скрипт (GitHub Actions) service key-ээр уншина.
-- =====================================================================
create table if not exists push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  soum_id text not null check (length(soum_id) < 40),
  drought boolean not null default true,
  weather boolean not null default true,
  role text not null default 'herder',
  sent_keys text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table push_subscriptions enable row level security;   -- policy байхгүй → anon юу ч харахгүй
grant select, insert, update, delete on public.push_subscriptions to service_role;

create or replace function push_upsert(p_endpoint text, p_p256dh text, p_auth text, p_soum_id text,
                                       p_drought boolean, p_weather boolean, p_role text)
returns void language sql security definer set search_path = public as $$
  insert into push_subscriptions (endpoint, p256dh, auth, soum_id, drought, weather, role)
  values (p_endpoint, p_p256dh, p_auth, p_soum_id, p_drought, p_weather,
          case when p_role = 'farmer' then 'farmer' else 'herder' end)
  on conflict (endpoint) do update set
    p256dh = excluded.p256dh, auth = excluded.auth, soum_id = excluded.soum_id,
    drought = excluded.drought, weather = excluded.weather, role = excluded.role, updated_at = now(),
    sent_keys = case when push_subscriptions.soum_id = excluded.soum_id then push_subscriptions.sent_keys else '{}' end;
$$;

create or replace function push_remove(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint;
$$;

revoke all on function push_upsert(text, text, text, text, boolean, boolean, text) from public;
revoke all on function push_remove(text) from public;
grant execute on function push_upsert(text, text, text, text, boolean, boolean, text) to anon, authenticated, service_role;
grant execute on function push_remove(text) to anon, authenticated, service_role;
