-- JOYROUTE — READ-ONLY security audit (Phase 2)
-- Paste into Supabase SQL Editor and run. SELECT only: changes nothing.
-- Never prints passcodes, emails or family data — only counts and flags.

with
tbls(t) as (values ('carol_events'), ('family_stops'), ('live_gps_locations'), ('admins')),
roles_(r) as (values ('anon'), ('authenticated')),

-- 1. Public functions: security definer, who can execute, search_path, no-passcode overload
fns(section, item, result) as (
  select 'A_FUNCTION'::text as section,
         p.oid::regprocedure::text as item,
         concat_ws(' | ',
           case when p.prosecdef then 'SECURITY DEFINER' else 'invoker' end,
           'anon_exec=' || has_function_privilege('anon', p.oid, 'EXECUTE'),
           'auth_exec=' || has_function_privilege('authenticated', p.oid, 'EXECUTE'),
           'search_path=' || coalesce(array_to_string(p.proconfig, ','), 'NOT SET'),
           case when p.proname = 'get_public_route_stops' and p.pronargs = 1
                then '!! CRITICAL: NO-PASSCODE OVERLOAD EXISTS' end,
           case when p.proname = 'get_public_live_gps' and p.pronargs = 1
                then '!! CRITICAL: NO-PASSCODE OVERLOAD EXISTS' end
         ) as result
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),

-- 2. All RLS policies on public tables
pols(section, item, result) as (
  select 'B_POLICY', tablename || ' :: ' || policyname,
         concat_ws(' | ', 'cmd=' || cmd, 'roles=' || array_to_string(roles, ','),
                   'using=' || coalesce(qual, '-'), 'check=' || coalesce(with_check, '-'))
  from pg_policies
  where schemaname = 'public'
),

-- 3. RLS enabled / forced
rls(section, item, result) as (
  select 'C_RLS', t,
         coalesce('enabled=' || c.relrowsecurity || ' | forced=' || c.relforcerowsecurity, '!! TABLE MISSING')
  from tbls
  left join pg_class c on c.oid = to_regclass('public.' || t)
),

-- 4. Table privileges for anon / authenticated
privs(section, item, result) as (
  select 'D_TABLE_PRIV', r || ' on ' || t,
         coalesce(nullif(concat_ws(',',
           case when has_table_privilege(r, to_regclass('public.' || t), 'SELECT') then 'SELECT' end,
           case when has_table_privilege(r, to_regclass('public.' || t), 'INSERT') then 'INSERT' end,
           case when has_table_privilege(r, to_regclass('public.' || t), 'UPDATE') then 'UPDATE' end,
           case when has_table_privilege(r, to_regclass('public.' || t), 'DELETE') then 'DELETE' end), ''), 'none')
  from tbls cross join roles_
  where to_regclass('public.' || t) is not null
),

-- 5. Effective anonymous direct read (grant + RLS + policy)
anon_read(section, item, result) as (
  select 'E_ANON_DIRECT_READ', t,
         case
           when not has_table_privilege('anon', c.oid, 'SELECT') then 'NO (no SELECT grant)'
           when not c.relrowsecurity then '!! YES — RLS DISABLED'
           when exists (
             select 1 from pg_policies p
             where p.schemaname = 'public' and p.tablename = t
               and p.cmd in ('SELECT', 'ALL')
               and p.roles && array['anon', 'public']::name[]
           ) then '!! YES — via policy (check B_POLICY)'
           else 'NO (RLS on, no anon policy)'
         end
  from tbls
  join pg_class c on c.oid = to_regclass('public.' || t)
),

-- 6. Column-level: can anon select tracking_passcode?
pass_col(section, item, result) as (
  select 'F_PASSCODE_COLUMN', 'anon SELECT carol_events.tracking_passcode',
         case when has_column_privilege('anon', 'public.carol_events'::regclass, 'tracking_passcode', 'SELECT')
              then 'privilege=YES (exposed if E_ANON_DIRECT_READ for carol_events = YES)'
              else 'privilege=NO' end
),

-- 7. Passcode default on the column (value NOT printed)
pass_default(section, item, result) as (
  select 'G_PASSCODE_DEFAULT', 'carol_events.tracking_passcode',
         case when column_default is null then 'no default (good)'
              when column_default ilike '%JOY2026%' then '!! HIGH: default is the well-known demo code'
              else '!! has a non-null default (every new event gets the same code)' end
  from information_schema.columns
  where table_schema = 'public' and table_name = 'carol_events' and column_name = 'tracking_passcode'
),

-- 8. Passcode quality — counts only
pass_quality(section, item, result) as (
  select 'H_PASSCODE_QUALITY', 'carol_events',
         format('events=%s | active=%s | demo_code_JOY2026=%s | null_or_empty=%s | shorter_than_8=%s | has_lowercase=%s | shared_codes=%s',
           count(*),
           count(*) filter (where is_active),
           count(*) filter (where upper(trim(tracking_passcode)) = 'JOY2026'),
           count(*) filter (where coalesce(trim(tracking_passcode), '') = ''),
           count(*) filter (where length(trim(tracking_passcode)) < 8),
           count(*) filter (where tracking_passcode <> upper(tracking_passcode)),
           count(*) - count(distinct tracking_passcode))
  from public.carol_events
),

-- 9. Multiple active events possible?
active(section, item, result) as (
  select 'I_ACTIVE_EVENTS', 'carol_events',
         format('active_now=%s | unique_active_index=%s',
           (select count(*) from public.carol_events where is_active),
           case when exists (
             select 1 from pg_indexes
             where schemaname = 'public' and tablename = 'carol_events'
               and indexdef ilike 'create unique%' and indexdef ilike '%is_active%'
           ) then 'present' else '!! NONE — multiple active events possible' end)
),

-- 10. Admin count (no identities printed)
admins(section, item, result) as (
  select 'J_ADMINS', 'public.admins', 'count=' || count(*) from public.admins
),

-- 11. Tables broadcast over Realtime
rt(section, item, result) as (
  select 'K_REALTIME', tablename, 'in supabase_realtime publication'
  from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public'
)

select * from fns
union all select * from pols
union all select * from rls
union all select * from privs
union all select * from anon_read
union all select * from pass_col
union all select * from pass_default
union all select * from pass_quality
union all select * from active
union all select * from admins
union all select * from rt
order by 1, 2;
