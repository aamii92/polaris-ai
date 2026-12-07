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
