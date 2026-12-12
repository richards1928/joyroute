-- Migration: atomic, admin-only carol event creation
-- Project: JOYROUTE (CSI St. Paul's Church, KPHB)
--
-- Adds ONE new function: public.create_carol_event(text, date, text).
-- Deactivates the current active event and inserts the new active event in a
-- single transaction. Any error rolls back both steps, so the previous event
-- stays active and no event is ever left half-created.
--
-- Does NOT modify tables, rows, passcodes, existing RPCs or RLS policies.
-- SECURITY INVOKER: runs as the signed-in user, so the existing
-- "Admins can manage carol events" RLS policy still applies in full.
-- Existing events and family stops are preserved (old event is only set inactive).
--
-- Rerunnable (create or replace). Apply BEFORE 20261213120000_unique_active_event.sql
-- is relied upon by the app; the two are independent and compatible.

begin;

create or replace function public.create_carol_event(
  p_name text,
  p_event_date date,
  p_tracking_passcode text
)
returns public.carol_events
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_new public.carol_events;
begin
  -- 1. Authorisation (RLS would also block non-admins; this gives a clear error).
  if not public.is_admin() then
    raise exception 'Only church administrators can create carol events.'
      using errcode = '42501';
  end if;

  -- 2. Validation.
  if v_name = '' or length(v_name) > 120 then
    raise exception 'Event name must be 1-120 characters.'
      using errcode = '22023';
  end if;

  if p_event_date is null then
    raise exception 'Event date is required.'
      using errcode = '22023';
  end if;

  -- Same alphabet the app generates from (no 0/O/1/I), uppercase, 8-32 chars.
  if p_tracking_passcode is null
     or p_tracking_passcode !~ '^[A-HJ-NP-Z2-9]{8,32}$' then
    raise exception 'Tracking passcode must be 8-32 characters from A-Z (no I/O) and 2-9.'
      using errcode = '22023';
  end if;

  -- 3. Serialise concurrent creations (released automatically at transaction end).
  perform pg_advisory_xact_lock(hashtext('joyroute.create_carol_event'));

  -- 4. Deactivate the current active event(s). Rows are kept, never deleted.
  update public.carol_events
     set is_active = false
   where is_active = true;

  -- 5. Insert the new active event (church_name / tagline use column defaults).
  insert into public.carol_events (name, event_date, tracking_passcode, is_active)
  values (v_name, p_event_date, p_tracking_passcode, true)
  returning * into v_new;

  return v_new;
end;
$$;

revoke all on function public.create_carol_event(text, date, text) from public;
revoke all on function public.create_carol_event(text, date, text) from anon;
grant execute on function public.create_carol_event(text, date, text) to authenticated;

commit;
