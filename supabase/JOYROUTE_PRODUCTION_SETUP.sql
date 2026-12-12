-- ============================================================================
-- JOYROUTE — Production Database Setup
-- CSI St. Paul's Church, KPHB | Christmas Carols 2026
--
-- Consolidated, idempotent setup script for a fresh Supabase project.
-- Paste and run directly in the Supabase SQL Editor.
-- ============================================================================

begin;

-- 1. Extensions
create extension if not exists "pgcrypto";

-- 2. Tables
create table if not exists public.carol_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  church_name text not null default 'CSI St. Paul''s Church, KPHB',
  tagline text not null default 'One Journey. Many Homes. Endless Joy.',
  event_date date not null default current_date,
  tracking_passcode text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.family_stops (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.carol_events(id) on delete cascade,
  family_name text not null,
  address text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  visit_order integer not null,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_family_stops_event_order
  on public.family_stops(event_id, visit_order);

create table if not exists public.live_gps_locations (
  event_id uuid primary key references public.carol_events(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  is_sharing boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 3. Migration-Safe Coordinate Constraints for Existing Tables
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chk_family_stops_lat'
  ) then
    alter table public.family_stops
      add constraint chk_family_stops_lat check (latitude between -90 and 90);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_family_stops_lng'
  ) then
    alter table public.family_stops
      add constraint chk_family_stops_lng check (longitude between -180 and 180);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_live_gps_lat'
  ) then
    alter table public.live_gps_locations
      add constraint chk_live_gps_lat check (latitude between -90 and 90);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_live_gps_lng'
  ) then
    alter table public.live_gps_locations
      add constraint chk_live_gps_lng check (longitude between -180 and 180);
  end if;
end $$;

-- 4. Explicit Table Privileges & Enable Row Level Security
revoke all on public.carol_events, public.family_stops, public.live_gps_locations, public.admins from anon, public;
grant select, insert, update, delete on public.carol_events, public.family_stops, public.live_gps_locations to authenticated;
grant select on public.admins to authenticated;

alter table public.carol_events enable row level security;
alter table public.family_stops enable row level security;
alter table public.live_gps_locations enable row level security;
alter table public.admins enable row level security;

-- 4. Admin Authorization Helper
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.admins
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- 5. RLS Policies
drop policy if exists "Admins can view own admin record" on public.admins;
create policy "Admins can view own admin record"
  on public.admins for select
  to authenticated
  using (auth.uid() = user_id);

-- Public has NO direct SELECT on carol_events (protects tracking_passcode).
drop policy if exists "Public can read active carol events" on public.carol_events;
drop policy if exists "Admins can manage carol events" on public.carol_events;
create policy "Admins can manage carol events"
  on public.carol_events for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Public can read family stops" on public.family_stops;
drop policy if exists "Authenticated users can manage family stops" on public.family_stops;
drop policy if exists "Admins can manage family stops" on public.family_stops;
create policy "Admins can manage family stops"
  on public.family_stops for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Public can read live gps location" on public.live_gps_locations;
drop policy if exists "Authenticated users can update live gps" on public.live_gps_locations;
drop policy if exists "Admins can manage live gps" on public.live_gps_locations;
create policy "Admins can manage live gps"
  on public.live_gps_locations for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 6. Safe Public Event Metadata & Passcode-Gated Tracking RPCs
-- Never expose tracking_passcode, residential addresses, or private notes.
create or replace function public.get_public_active_event()
returns table (
  id uuid,
  name text,
  church_name text,
  tagline text,
  event_date date,
  is_active boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    ce.id,
    ce.name,
    ce.church_name,
    ce.tagline,
    ce.event_date,
    ce.is_active
  from public.carol_events ce
  where ce.is_active = true
  order by ce.created_at desc
  limit 1;
$$;

revoke all on function public.get_public_active_event() from public;
grant execute on function public.get_public_active_event() to anon, authenticated;

create or replace function public.get_public_route_stops(p_event_id uuid, p_passcode text)
returns table (
  id uuid,
  event_id uuid,
  family_name text,
  visit_order integer,
  status text,
  latitude double precision,
  longitude double precision,
  completed_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    fs.id,
    fs.event_id,
    fs.family_name,
    fs.visit_order,
    fs.status,
    fs.latitude,
    fs.longitude,
    fs.completed_at
  from public.family_stops fs
  inner join public.carol_events ce on ce.id = fs.event_id
  where fs.event_id = p_event_id
    and ce.is_active = true
    and p_passcode is not null
    and ce.tracking_passcode = p_passcode
  order by fs.visit_order asc;
$$;

revoke all on function public.get_public_route_stops(uuid, text) from public;
grant execute on function public.get_public_route_stops(uuid, text) to anon, authenticated;

create or replace function public.get_public_live_gps(p_event_id uuid, p_passcode text)
returns table (
  event_id uuid,
  latitude double precision,
  longitude double precision,
  is_sharing boolean,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    lg.event_id,
    lg.latitude,
    lg.longitude,
    lg.is_sharing,
    lg.updated_at
  from public.live_gps_locations lg
  inner join public.carol_events ce on ce.id = lg.event_id
  where lg.event_id = p_event_id
    and ce.is_active = true
    and p_passcode is not null
    and ce.tracking_passcode = p_passcode;
$$;

revoke all on function public.get_public_live_gps(uuid, text) from public;
grant execute on function public.get_public_live_gps(uuid, text) to anon, authenticated;

commit;
