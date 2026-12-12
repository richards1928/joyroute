-- Migration: Restrict anonymous SELECT on family_stops and add secure public tracking RPC
-- Project: JOYROUTE (CSI St. Paul's Church, KPHB)

begin;

-- 1. Remove unrestricted anonymous SELECT policy
drop policy if exists "Public can read family stops" on public.family_stops;

-- 2. Restrict active carol_events public read to active events only
drop policy if exists "Public can read active carol events" on public.carol_events;
create policy "Public can read active carol events"
  on public.carol_events for select
  using (is_active = true);

-- 3. Create read-only SECURITY DEFINER RPC for public tracking
create or replace function public.get_public_route_stops(p_event_id uuid)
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
  order by fs.visit_order asc;
$$;

revoke all on function public.get_public_route_stops(uuid) from public;
grant execute on function public.get_public_route_stops(uuid) to anon, authenticated;

commit;
