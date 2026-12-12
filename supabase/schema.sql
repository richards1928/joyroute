-- JOYROUTE — CSI St. Paul's Church, KPHB
-- Christmas Carols 2026
-- Supabase PostgreSQL Schema & Row Level Security Policies

create extension if not exists "pgcrypto";

-- 1. Carol Events
create table if not exists public.carol_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  church_name text not null default 'CSI St. Paul''s Church, KPHB',
  tagline text not null default 'One Journey. Many Homes. Endless Joy.',
  event_date date not null default current_date,
  tracking_passcode text not null default 'JOY2026',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Family Stops (Single ordered route for all 8-9 vehicles)
create table if not exists public.family_stops (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.carol_events(id) on delete cascade,
  family_name text not null,
  address text not null,
  latitude double precision not null,
  longitude double precision not null,
  visit_order integer not null,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_family_stops_event_order
  on public.family_stops(event_id, visit_order);

-- 3. Live GPS Location (Lead vehicle broadcast)
create table if not exists public.live_gps_locations (
  event_id uuid primary key references public.carol_events(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  is_sharing boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 4. Authorised Church Administrators
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security
alter table public.carol_events enable row level security;
alter table public.family_stops enable row level security;
alter table public.live_gps_locations enable row level security;
alter table public.admins enable row level security;

-- Helper: Check if current authenticated user is an authorised admin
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

-- Admins table: users can only read their own record; no client-side writes allowed
create policy "Admins can view own admin record"
  on public.admins for select
  to authenticated
  using (auth.uid() = user_id);

-- Public read access for active carol events metadata only (no direct family_stops or live_gps_locations)
create policy "Public can read active carol events"
  on public.carol_events for select
  using (is_active = true);

-- Authorised admin-only read & write access for family_stops (protects private addresses)
create policy "Admins can manage carol events"
  on public.carol_events for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admins can manage family stops"
  on public.family_stops for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admins can manage live gps"
  on public.live_gps_locations for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Secure RPC for public family tracking (requires valid event tracking_passcode; never exposes addresses or notes)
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

-- Secure RPC for public live GPS tracking (requires valid event tracking_passcode)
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
