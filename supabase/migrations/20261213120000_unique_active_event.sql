-- Migration: allow at most ONE active carol event
-- Project: JOYROUTE (CSI St. Paul's Church, KPHB)
--
-- Minimal and rerunnable. Adds one unique partial index only.
-- Does NOT touch any rows, passcodes, tables, RPCs or RLS policies.
-- Aborts (changing nothing) if more than one event is currently active.
--
-- APP NOTE: the app creates events via public.create_carol_event()
-- (migration 20261213110000), which deactivates the current event and inserts
-- the new one in a single transaction, so this index is never violated.
-- Apply order: 20261213110000 -> deploy updated app -> this migration.
-- An older app build (direct INSERT before deactivate) would get 23505 here.

begin;

do $$
declare
  v_active_count integer;
  v_relkind      "char";
  v_def          text;
  v_ok           boolean;
begin
  -- 1. Conflict check: refuse to proceed if data already violates the rule.
  select count(*) into v_active_count
  from public.carol_events
  where is_active = true;

  if v_active_count > 1 then
    raise exception
      'Aborted: % active carol events found. Deactivate all but one manually, then rerun.',
      v_active_count;
  end if;

  -- 2. Name conflict check. "create ... if not exists" below would silently skip
  --    ANY relation with this name, so verify it is exactly the intended index.
  select c.relkind into v_relkind
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'uq_carol_events_single_active';

  if v_relkind is not null then
    if v_relkind <> 'i' then
      raise exception
        'Aborted: public.uq_carol_events_single_active exists but is not an index (relkind=%).',
        v_relkind;
    end if;

    -- Checked from the catalog, field by field (whitespace/parentheses ignored
    -- only when comparing the deparsed expressions):
    --   UNIQUE, valid, on public.carol_events, exactly one key, that key is the
    --   expression (true), no INCLUDE columns, predicate is_active = true.
    select
          i.indisunique
      and i.indisvalid
      and i.indrelid = 'public.carol_events'::regclass
      and i.indnatts = 1
      and i.indnkeyatts = 1
      and i.indkey[0] = 0                                   -- 0 = expression, not a column
      and regexp_replace(lower(coalesce(pg_get_expr(i.indexprs, i.indrelid), '')), '[\s()]', '', 'g') = 'true'
      and regexp_replace(lower(coalesce(pg_get_expr(i.indpred,  i.indrelid), '')), '[\s()]', '', 'g') = 'is_active=true',
          pg_get_indexdef(i.indexrelid)
      into v_ok, v_def
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'uq_carol_events_single_active';

    if not coalesce(v_ok, false) then
      raise exception
        'Aborted: index uq_carol_events_single_active exists with an unexpected definition: %. Expected: CREATE UNIQUE INDEX ... ON public.carol_events ((true)) WHERE (is_active = true). Drop or rename it manually, then rerun.',
        v_def;
    end if;

    raise notice 'uq_carol_events_single_active already exists with the expected definition — nothing to do.';
  end if;
end $$;

-- 3. The constraint itself. Constant expression => at most one row may have is_active = true.
create unique index if not exists uq_carol_events_single_active
  on public.carol_events ((true))
  where is_active = true;

commit;
