-- Migration: Require tracking_passcode for public route & live GPS RPCs
-- Project: JOYROUTE (CSI St. Paul's Church, KPHB)

begin;

alter table public.carol_events
  add column if not exists tracking_passcode text not null default 'JOY2026';

drop policy if exists "Public can read live gps location" on public.live_gps_locations;

drop function if exists public.get_public_route_stops(uuid);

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
