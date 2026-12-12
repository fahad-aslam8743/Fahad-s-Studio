-- Corrective Migration: 20261118000000_memory_privacy_ownership_hardening.sql
-- Purpose:
--   1. Enforce ONE explicit canonical owner ID (`jarvis.canonical_owner_id`) shared by migration and runtime `JARVIS_OWNER_ID`.
--   2. Inspect legacy `user_id` AND existing `owner_id` across BOTH `public.memories` and `public.conversation_summaries`:
--      - FAILS FAST if `jarvis.canonical_owner_id` is unset.
--      - FAILS FAST if >1 distinct legacy `user_id` exists (never silently merges multiple owners).
--      - FAILS FAST if a single legacy `user_id` or any existing `owner_id` conflicts with `jarvis.canonical_owner_id` (never overwrites or silently reassigns ownership).
--   3. Inspect normalized duplicates (`fact_norm` AND `lower(trim(fact))`) before creating per-owner unique index (FAILS FAST; NEVER deletes user data).
--   4. Keep RLS strictly `service_role`-only (zero PUBLIC/anon/authenticated privileges on tables or RPCs).
--   5. Harden SECURITY DEFINER RPCs (`match_irfan_memories`, `jarvis_upsert_memory`, `jarvis_memory_schema_status`) with `service_role` + non-empty `p_owner_id`.
--   6. Include legacy `user_id` and `owner_id` from BOTH tables in `jarvis_memory_schema_status()`.
--
-- REQUIRED BEFORE APPLYING (inside the same migration transaction):
--   SET LOCAL jarvis.canonical_owner_id = '<your-exact-JARVIS_OWNER_ID>';
-- Run `node scripts/supabase-memory-preflight.mjs` (read-only) and back up the database BEFORE applying.

-- 0. Verify prerequisite tables exist before altering anything
do $$
begin
  if to_regclass('public.memories') is null then
    raise exception 'preflight failed: public.memories does not exist; apply 20261114000000_irfan_memories_and_summaries.sql first';
  end if;
  if to_regclass('public.conversation_summaries') is null then
    raise exception 'preflight failed: public.conversation_summaries does not exist; apply 20261114000000_irfan_memories_and_summaries.sql first';
  end if;
end;
$$;

-- 1. Canonical Owner & Legacy Ownership Conflict Guard (NEVER merge multiple owners or overwrite existing ownership)
do $$
declare
  v_canonical_owner text := nullif(trim(coalesce(
    current_setting('jarvis.canonical_owner_id', true),
    current_setting('jarvis.single_owner_id', true),
    ''
  )), '');
  v_distinct_legacy_count int := 0;
  v_legacy_owners text := '';
  v_single_legacy_owner text := null;
  v_has_mem_owner_col boolean := false;
  v_has_sum_owner_col boolean := false;
  v_conflict_owner_count int := 0;
  v_conflict_owners text := '';
begin
  if v_canonical_owner is null then
    raise exception 'preflight blocked: jarvis.canonical_owner_id must be explicitly set (SET LOCAL jarvis.canonical_owner_id = ''<exact-JARVIS_OWNER_ID>'') so migration and runtime JARVIS_OWNER_ID match exactly. Refusing to default silently to ''owner''.';
  end if;

  select count(distinct uid), coalesce(string_agg(distinct uid::text, ', '), '')
    into v_distinct_legacy_count, v_legacy_owners
  from (
    select user_id as uid from public.memories where user_id is not null
    union
    select user_id as uid from public.conversation_summaries where user_id is not null
  ) legacy_owners;

  if v_distinct_legacy_count > 1 then
    raise exception 'preflight blocked: detected % distinct non-null legacy user_id values across memories and conversation_summaries (%). Refusing to silently merge multiple owners. Run scripts/supabase-memory-preflight.mjs and supply an explicit ownership mapping.',
      v_distinct_legacy_count, v_legacy_owners;
  end if;

  if v_distinct_legacy_count = 1 then
    v_single_legacy_owner := v_legacy_owners;
    if v_single_legacy_owner <> v_canonical_owner then
      raise exception 'preflight blocked: configured jarvis.canonical_owner_id (%) does not match existing legacy user_id (%). Refusing to reassign ownership automatically. Set both JARVIS_OWNER_ID and jarvis.canonical_owner_id to %.',
        v_canonical_owner, v_single_legacy_owner, v_single_legacy_owner;
    end if;
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'memories' and column_name = 'owner_id'
  ) into v_has_mem_owner_col;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'conversation_summaries' and column_name = 'owner_id'
  ) into v_has_sum_owner_col;

  if v_has_mem_owner_col then
    execute 'select count(distinct owner_id), coalesce(string_agg(distinct owner_id, '', ''), '''') from public.memories where owner_id is not null and trim(owner_id) <> '''' and owner_id <> $1'
      into v_conflict_owner_count, v_conflict_owners
      using v_canonical_owner;
    if v_conflict_owner_count > 0 then
      raise exception 'preflight blocked: public.memories contains existing owner_id value(s) (%) conflicting with jarvis.canonical_owner_id (%). Refusing to overwrite existing ownership.',
        v_conflict_owners, v_canonical_owner;
    end if;
  end if;

  if v_has_sum_owner_col then
    execute 'select count(distinct owner_id), coalesce(string_agg(distinct owner_id, '', ''), '''') from public.conversation_summaries where owner_id is not null and trim(owner_id) <> '''' and owner_id <> $1'
      into v_conflict_owner_count, v_conflict_owners
      using v_canonical_owner;
    if v_conflict_owner_count > 0 then
      raise exception 'preflight blocked: public.conversation_summaries contains existing owner_id value(s) (%) conflicting with jarvis.canonical_owner_id (%). Refusing to overwrite existing ownership.',
        v_conflict_owners, v_canonical_owner;
    end if;
  end if;
end;
$$;

-- 2. Add owner_id (without silent 'owner' default) and summary_hash
alter table public.memories
  add column if not exists owner_id text;

alter table public.conversation_summaries
  add column if not exists owner_id text;

alter table public.conversation_summaries
  add column if not exists summary_hash text;

-- Populate NULL owner_id rows ONLY with the verified canonical owner (never overwrites non-null existing ownership)
do $$
declare
  v_canonical_owner text := nullif(trim(coalesce(
    current_setting('jarvis.canonical_owner_id', true),
    current_setting('jarvis.single_owner_id', true),
    ''
  )), '');
begin
  update public.memories
  set owner_id = coalesce(user_id::text, v_canonical_owner)
  where owner_id is null or trim(owner_id) = '';

  update public.conversation_summaries
  set owner_id = coalesce(user_id::text, v_canonical_owner)
  where owner_id is null or trim(owner_id) = '';
end;
$$;

-- Enforce NOT NULL with NO silent 'owner' fallback default so every write must supply explicit canonical owner_id
alter table public.memories
  alter column owner_id drop default,
  alter column owner_id set not null;

alter table public.conversation_summaries
  alter column owner_id drop default,
  alter column owner_id set not null;

-- 3. Add normalized fact column matching JS normalizeMemoryFact(): lower(regexp_replace(trim(fact), '\s+', ' ', 'g'))
alter table public.memories
  add column if not exists fact_norm text generated always as (lower(regexp_replace(trim(fact), '\s+', ' ', 'g'))) stored;

-- 4. Normalized Duplicate Preflight Guard (abort cleanly on collisions; NEVER auto-delete user data)
do $$
declare
  v_dup_groups int;
  v_dup_excess int;
begin
  select count(*), coalesce(sum(cnt - 1), 0)
    into v_dup_groups, v_dup_excess
  from (
    select owner_id, fact_norm, count(*) as cnt
    from public.memories
    group by owner_id, fact_norm
    having count(*) > 1
  ) dupes;

  if v_dup_groups > 0 then
    raise exception 'preflight blocked: found % normalized duplicate fact group(s) (% colliding row(s)) in public.memories. Refusing to drop user data automatically. Run scripts/supabase-memory-preflight.mjs and reconcile duplicate rows before creating memories_owner_fact_norm_uidx.',
      v_dup_groups, v_dup_excess;
  end if;
end;
$$;

-- Replace legacy global unique index with per-owner unique index
drop index if exists public.memories_fact_norm_idx;
create unique index if not exists memories_owner_fact_norm_uidx
  on public.memories (owner_id, fact_norm);

create index if not exists memories_owner_updated_idx
  on public.memories (owner_id, updated_at desc);

create index if not exists conversation_summaries_owner_created_idx
  on public.conversation_summaries (owner_id, created_at desc);

create unique index if not exists conversation_summaries_owner_hash_uidx
  on public.conversation_summaries (owner_id, summary_hash)
  where summary_hash is not null;

-- 5. Lock down Row Level Security & table privileges (single-owner backend-only access)
alter table public.memories enable row level security;
alter table public.conversation_summaries enable row level security;

drop policy if exists authenticated_select_memories on public.memories;
drop policy if exists authenticated_select_summaries on public.conversation_summaries;

drop policy if exists service_role_all_memories on public.memories;
create policy service_role_all_memories on public.memories
  for all to service_role
  using (true) with check (true);

drop policy if exists service_role_all_summaries on public.conversation_summaries;
create policy service_role_all_summaries on public.conversation_summaries
  for all to service_role
  using (true) with check (true);

revoke all on table public.memories from public, anon, authenticated;
revoke all on table public.conversation_summaries from public, anon, authenticated;
grant all on table public.memories to service_role;
grant all on table public.conversation_summaries to service_role;

-- 6. Replace match_irfan_memories with owner-enforced, service_role-only SECURITY DEFINER RPC
drop function if exists public.match_irfan_memories(vector(768), int, float);
drop function if exists public.match_irfan_memories(vector(768), int, float, uuid);
drop function if exists public.match_irfan_memories(vector(768), text, int, float);

create or replace function public.match_irfan_memories (
  query_embedding vector(768),
  p_owner_id text,
  match_count int default 5,
  similarity_threshold float default 0.25
)
returns table (
  id uuid,
  owner_id text,
  fact text,
  importance double precision,
  similarity float
)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_owner text;
  v_limit int;
begin
  if current_user <> 'service_role' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'permission denied: match_irfan_memories requires service_role'
      using errcode = '42501';
  end if;

  v_owner := nullif(trim(coalesce(p_owner_id, '')), '');
  if v_owner is null then
    raise exception 'invalid_parameter_value: p_owner_id must be non-empty'
      using errcode = '22023';
  end if;

  v_limit := least(greatest(coalesce(match_count, 5), 1), 20);

  return query
  select
    m.id,
    m.owner_id,
    m.fact,
    m.importance,
    (1 - (m.embedding <=> query_embedding))::float as similarity
  from public.memories m
  where m.owner_id = v_owner
    and m.embedding is not null
    and (1 - (m.embedding <=> query_embedding)) > coalesce(similarity_threshold, 0.25)
  order by (m.importance * 0.2 + (1 - (m.embedding <=> query_embedding)) * 0.8) desc
  limit v_limit;
end;
$$;

revoke all on function public.match_irfan_memories(vector(768), text, int, float) from public, anon, authenticated;
grant execute on function public.match_irfan_memories(vector(768), text, int, float) to service_role;

-- 7. Atomic per-owner upsert RPC eliminating concurrent deduplication race conditions
create or replace function public.jarvis_upsert_memory (
  p_owner_id text,
  p_fact text,
  p_importance double precision default 0.5,
  p_embedding vector(768) default null
)
returns table (
  id uuid,
  owner_id text,
  fact text,
  importance double precision,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_owner text;
  v_fact text;
  v_importance double precision;
begin
  if current_user <> 'service_role' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'permission denied: jarvis_upsert_memory requires service_role'
      using errcode = '42501';
  end if;

  v_owner := nullif(trim(coalesce(p_owner_id, '')), '');
  if v_owner is null then
    raise exception 'invalid_parameter_value: p_owner_id must be non-empty'
      using errcode = '22023';
  end if;

  v_fact := nullif(trim(coalesce(p_fact, '')), '');
  if v_fact is null or length(v_fact) > 500 then
    raise exception 'invalid_parameter_value: p_fact must be 1..500 characters'
      using errcode = '22023';
  end if;

  v_importance := least(greatest(coalesce(p_importance, 0.5), 0.0), 1.0);

  return query
  insert into public.memories (owner_id, fact, importance, embedding)
  values (v_owner, v_fact, v_importance, p_embedding)
  on conflict (owner_id, fact_norm) do update
    set fact = excluded.fact,
        importance = greatest(public.memories.importance, excluded.importance),
        embedding = coalesce(excluded.embedding, public.memories.embedding),
        updated_at = now()
  returning
    public.memories.id,
    public.memories.owner_id,
    public.memories.fact,
    public.memories.importance,
    public.memories.created_at,
    public.memories.updated_at;
end;
$$;

revoke all on function public.jarvis_upsert_memory(text, text, double precision, vector(768)) from public, anon, authenticated;
grant execute on function public.jarvis_upsert_memory(text, text, double precision, vector(768)) to service_role;

-- 8. Read-only schema readiness diagnostic RPC inspecting BOTH memories and conversation_summaries completely (zero writes)
create or replace function public.jarvis_memory_schema_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_memories_rls boolean := false;
  v_summaries_rls boolean := false;
  v_policies jsonb := '[]'::jsonb;
  v_indexes jsonb := '[]'::jsonb;
  v_rpcs jsonb := '[]'::jsonb;
  v_mem_count bigint := 0;
  v_sum_count bigint := 0;
  v_null_owner_count bigint := 0;
  v_dup_count bigint := 0;
  v_trim_dup_count bigint := 0;
  v_distinct_legacy jsonb := '[]'::jsonb;
  v_distinct_existing_owners jsonb := '[]'::jsonb;
begin
  if current_user <> 'service_role' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'permission denied: jarvis_memory_schema_status requires service_role'
      using errcode = '42501';
  end if;

  select coalesce(c.relrowsecurity, false) into v_memories_rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'memories';

  select coalesce(c.relrowsecurity, false) into v_summaries_rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'conversation_summaries';

  select coalesce(jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname, 'roles', roles)), '[]'::jsonb)
    into v_policies
  from pg_policies
  where schemaname = 'public' and tablename in ('memories', 'conversation_summaries');

  select coalesce(jsonb_agg(indexname order by indexname), '[]'::jsonb)
    into v_indexes
  from pg_indexes
  where schemaname = 'public' and tablename in ('memories', 'conversation_summaries');

  select coalesce(jsonb_agg(jsonb_build_object(
    'name', p.proname,
    'args', pg_get_function_identity_arguments(p.oid),
    'security_definer', p.prosecdef
  ) order by p.proname), '[]'::jsonb)
    into v_rpcs
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('match_irfan_memories', 'jarvis_upsert_memory', 'jarvis_memory_schema_status');

  select count(*) into v_mem_count from public.memories;
  select count(*) into v_sum_count from public.conversation_summaries;

  select
    (select count(*) from public.memories where owner_id is null or trim(owner_id) = '') +
    (select count(*) from public.conversation_summaries where owner_id is null or trim(owner_id) = '')
    into v_null_owner_count;

  select coalesce(sum(cnt - 1), 0) into v_dup_count from (
    select owner_id, fact_norm, count(*) as cnt from public.memories group by owner_id, fact_norm having count(*) > 1
  ) d;

  select coalesce(sum(cnt - 1), 0) into v_trim_dup_count from (
    select lower(trim(fact)) as tf, count(*) as cnt from public.memories group by lower(trim(fact)) having count(*) > 1
  ) td;

  -- Union legacy user_id across BOTH memories and conversation_summaries
  select coalesce(jsonb_agg(distinct uid order by uid), '[]'::jsonb) into v_distinct_legacy
  from (
    select user_id::text as uid from public.memories where user_id is not null
    union
    select user_id::text as uid from public.conversation_summaries where user_id is not null
  ) all_legacy;

  -- Union existing owner_id across BOTH memories and conversation_summaries
  select coalesce(jsonb_agg(distinct oid order by oid), '[]'::jsonb) into v_distinct_existing_owners
  from (
    select owner_id as oid from public.memories where owner_id is not null and trim(owner_id) <> ''
    union
    select owner_id as oid from public.conversation_summaries where owner_id is not null and trim(owner_id) <> ''
  ) all_owners;

  return jsonb_build_object(
    'memories_table', true,
    'summaries_table', true,
    'memories_rls', v_memories_rls,
    'summaries_rls', v_summaries_rls,
    'policies', v_policies,
    'indexes', v_indexes,
    'rpcs', v_rpcs,
    'memories_count', v_mem_count,
    'summaries_count', v_sum_count,
    'null_owner_count', v_null_owner_count,
    'duplicate_normalized_facts', v_dup_count,
    'duplicate_trim_facts', v_trim_dup_count,
    'distinct_legacy_user_ids', v_distinct_legacy,
    'distinct_existing_owner_ids', v_distinct_existing_owners,
    'complete_inspection', true
  );
end;
$$;

revoke all on function public.jarvis_memory_schema_status() from public, anon, authenticated;
grant execute on function public.jarvis_memory_schema_status() to service_role;
