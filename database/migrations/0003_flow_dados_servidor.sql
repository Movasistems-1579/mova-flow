-- Flow: dados no servidor, separados por empresa (RLS). NÃO aplicar em produção sem OK do João.
-- Único ponto a adaptar ao banco real: flow_minhas_empresas() (lê public.empresa_membros do Gestão).
create or replace function public.flow_minhas_empresas() returns setof uuid
language sql stable security definer set search_path = public as
$$ select empresa_id from public.empresa_membros where usuario_id = auth.uid() and ativo $$;
create or replace function public.flow_posso_editar(e uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.empresa_membros where usuario_id = auth.uid() and ativo and empresa_id = e and papel in ('dono','admin','supervisor')) $$;

create table if not exists public.flow_projetos (
  id uuid primary key default gen_random_uuid(), empresa_id uuid not null, criado_por uuid not null default auth.uid(),
  nome text not null, estado jsonb not null default '{}', origem_id text, atualizado_em timestamptz not null default now(),
  unique (empresa_id, origem_id));
create table if not exists public.flow_fluxos (
  id uuid primary key default gen_random_uuid(), empresa_id uuid not null, nome text not null,
  passos jsonb not null default '[]', ativo boolean not null default false, origem_id text, atualizado_em timestamptz not null default now(),
  unique (empresa_id, origem_id));
create table if not exists public.flow_execucoes (
  id uuid primary key default gen_random_uuid(), empresa_id uuid not null,
  fluxo_id uuid references public.flow_fluxos(id) on delete cascade, estado text not null, criado_em timestamptz not null default now());
create table if not exists public.flow_marca (
  empresa_id uuid primary key, nome text, cor text, logo_path text, whatsapp text, atualizado_em timestamptz not null default now());
create table if not exists public.flow_regras_ponte (
  id uuid primary key default gen_random_uuid(), empresa_id uuid not null, regra jsonb not null, atualizado_em timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['flow_projetos','flow_fluxos','flow_execucoes','flow_marca','flow_regras_ponte'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_ler', t);
    execute format('drop policy if exists %I on public.%I', t||'_escrever', t);
    execute format('create policy %I on public.%I for select to authenticated using (empresa_id in (select public.flow_minhas_empresas()))', t||'_ler', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.flow_posso_editar(empresa_id)) with check (public.flow_posso_editar(empresa_id))', t||'_escrever', t);
  end loop;
end $$;
