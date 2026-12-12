-- Migration: Restrict admin operations to authorised church administrators via public.admins & is_admin()
-- Project: JOYROUTE (CSI St. Paul's Church, KPHB)

begin;

-- 1. Create admins table
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

drop policy if exists "Admins can view own admin record" on public.admins;
create policy "Admins can view own admin record"
  on public.admins for select
  to authenticated
  using (auth.uid() = user_id);

-- 2. Create secure is_admin() function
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

-- 3. Replace overly permissive authenticated policies with is_admin()
drop policy if exists "Authenticated users can manage carol events" on public.carol_events;
create policy "Admins can manage carol events"
  on public.carol_events for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Authenticated users can manage family stops" on public.family_stops;
create policy "Admins can manage family stops"
  on public.family_stops for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Authenticated users can update live gps" on public.live_gps_locations;
create policy "Admins can manage live gps"
  on public.live_gps_locations for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
