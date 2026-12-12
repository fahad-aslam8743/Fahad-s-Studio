-- Migration: 20261114000000_irfan_memories_and_summaries.sql
-- Description: Initial schema for Irfan's Studio — JARVIS long-term memory, conversation summaries, and 768-dim vector search.
-- Security: Strictly service_role-only from first execution (zero anon/authenticated table or RPC exposure window).
-- Target: 768-dimensional embeddings (matching Gemini gemini-embedding-001 outputDimensionality: 768).

-- Enable vector extension
create extension if not exists vector;

-- 1. memories table
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default null,
  fact text not null,
  importance double precision not null default 0.5,
  embedding vector(768),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for ordering and filtering
create index if not exists memories_updated_at_idx on public.memories (updated_at desc);
create index if not exists memories_created_at_idx on public.memories (created_at desc);
create index if not exists memories_user_id_idx on public.memories (user_id);

-- Cosine distance HNSW index for pgvector
create index if not exists memories_embedding_hnsw_idx
  on public.memories using hnsw (embedding vector_cosine_ops)
  where embedding is not null;

-- Deduplication preflight guard before creating initial unique index (never deletes data)
do $$
declare
  v_dup_groups int;
begin
  select count(*) into v_dup_groups
  from (
    select lower(trim(fact)) as norm_fact
    from public.memories
    group by lower(trim(fact))
    having count(*) > 1
  ) d;

  if v_dup_groups > 0 then
    raise exception 'preflight blocked: found % duplicate lower(trim(fact)) group(s) in public.memories; run scripts/supabase-memory-preflight.mjs before applying', v_dup_groups;
  end if;
end;
$$;

-- Deduplication index on lower(trim(fact)) (upgraded to per-owner fact_norm in 20261118000000)
create unique index if not exists memories_fact_norm_idx on public.memories (lower(trim(fact)));

-- Auto-update updated_at on modification (hardened search_path)
create or replace function public.set_memories_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_memories_updated_at() from public, anon, authenticated;
grant execute on function public.set_memories_updated_at() to service_role;

drop trigger if exists trg_memories_updated_at on public.memories;
create trigger trg_memories_updated_at
  before update on public.memories
  for each row execute function public.set_memories_updated_at();

-- 2. conversation_summaries table
create table if not exists public.conversation_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default null,
  summary text not null,
  created_at timestamptz not null default now()
);

create index if not exists conversation_summaries_created_at_idx
  on public.conversation_summaries (created_at desc);
create index if not exists conversation_summaries_user_id_idx
  on public.conversation_summaries (user_id);

-- 3. match_irfan_memories RPC function (service_role-only from initial execution; upgraded with mandatory p_owner_id in 20261118000000)
create or replace function public.match_irfan_memories (
  query_embedding vector(768),
  match_count int default 5,
  similarity_threshold float default 0.25,
  filter_user_id uuid default null
)
returns table (
  id uuid,
  fact text,
  importance double precision,
  similarity float
)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_limit int;
begin
  if current_user <> 'service_role' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'permission denied: match_irfan_memories requires service_role'
      using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(match_count, 5), 1), 20);

  return query
  select
    m.id,
    m.fact,
    m.importance,
    (1 - (m.embedding <=> query_embedding))::float as similarity
  from public.memories m
  where m.embedding is not null
    and (filter_user_id is null or m.user_id = filter_user_id)
    and (1 - (m.embedding <=> query_embedding)) > coalesce(similarity_threshold, 0.25)
  order by (m.importance * 0.2 + (1 - (m.embedding <=> query_embedding)) * 0.8) desc
  limit v_limit;
end;
$$;

-- 4. Row Level Security & Strict service_role-only Permissions (ZERO anon or authenticated access)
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
revoke all on function public.match_irfan_memories(vector(768), int, float, uuid) from public, anon, authenticated;

grant all on table public.memories to service_role;
grant all on table public.conversation_summaries to service_role;
grant execute on function public.match_irfan_memories(vector(768), int, float, uuid) to service_role;
