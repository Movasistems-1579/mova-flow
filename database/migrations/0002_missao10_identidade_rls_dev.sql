-- MISSÃO 10 — DESENHO DEV. NÃO APLICAR EM PRODUÇÃO.
-- Alvo futuro: projeto Supabase de desenvolvimento separado (nunca o projeto
-- MOVESCOLAR de produção) ou equivalente com auth.uid(). Sem projeto externo
-- criado nesta rodada; este arquivo é contrato revisável, não migration aplicada.
create extension if not exists pgcrypto;

create table if not exists public.flow_profiles (
  user_id uuid primary key,
  email text not null unique,
  display_name text not null default '',
  created_at timestamptz not null default now()
);
alter table public.workspaces add column if not exists owner_id uuid;
alter table public.workspaces add column if not exists logo_url text not null default '';
alter table public.workspaces add column if not exists primary_color text not null default '#111111';
alter table public.workspaces add column if not exists modules text[] not null default array['fotos','automacao'];
-- Papéis fechados da Missão 10. 'member/operator' legados devem ser migrados
-- para editor antes de apertar esta constraint em ambiente real.
alter table public.workspace_members add column if not exists email text;
alter table public.workspace_members add column if not exists invited_by uuid;
alter table public.workspace_members add column if not exists updated_at timestamptz not null default now();

create table if not exists public.flow_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','editor','viewer')),
  token_sha256 text not null unique,
  invited_by uuid not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists flow_invitations_active_email_idx
  on public.flow_invitations(workspace_id, lower(email))
  where accepted_at is null and revoked_at is null;

-- Sessão opaca revogável: só hash. Cookie HttpOnly é emitido pelo servidor.
create table if not exists public.flow_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  token_sha256 text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists flow_sessions_user_idx on public.flow_sessions(user_id, revoked_at);

create table if not exists public.flow_audit_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  actor_id uuid,
  action text not null,
  target_id text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.photo_project_metadata (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  template text not null default 'portfolio',
  format text not null default 'vertical',
  photo_stored_locally boolean not null default true check (photo_stored_locally),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ponte por empresa: regras/destinos/segredos nunca globais.
create table if not exists public.bridge_rules (
  id text not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  rule jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id)
);
create table if not exists public.bridge_destinations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  system text not null check (system in ('gestao','connect','generic')),
  destination_url text not null default '',
  destination_secret_ref text,
  webhook_secret_ref text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, system)
);

create or replace function public.flow_is_member(target_workspace uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = target_workspace and user_id = auth.uid()::text
  );
$$;
create or replace function public.flow_has_role(target_workspace uuid, roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = target_workspace and user_id = auth.uid()::text and role = any(roles)
  );
$$;

alter table public.flow_profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.flow_invitations enable row level security;
alter table public.flow_sessions enable row level security;
alter table public.flow_audit_log enable row level security;
alter table public.photo_project_metadata enable row level security;
alter table public.bridge_rules enable row level security;
alter table public.bridge_destinations enable row level security;
alter table public.workflows enable row level security;
alter table public.integrations enable row level security;
alter table public.workflow_executions enable row level security;

-- Policies mínimas de leitura/gestão. Escrita sensível (convite, papel,
-- sessão, segredo) deve passar por função/RPC do servidor, não insert direto.
drop policy if exists flow_profiles_self on public.flow_profiles;
create policy flow_profiles_self on public.flow_profiles
  for select using (user_id = auth.uid());
drop policy if exists workspaces_member_read on public.workspaces;
create policy workspaces_member_read on public.workspaces
  for select using (public.flow_is_member(id));
drop policy if exists workspaces_admin_update on public.workspaces;
create policy workspaces_admin_update on public.workspaces
  for update using (public.flow_has_role(id, array['owner','admin']))
  with check (public.flow_has_role(id, array['owner','admin']));
drop policy if exists members_member_read on public.workspace_members;
create policy members_member_read on public.workspace_members
  for select using (public.flow_is_member(workspace_id));
drop policy if exists invitations_admin_read on public.flow_invitations;
create policy invitations_admin_read on public.flow_invitations
  for select using (public.flow_has_role(workspace_id, array['owner','admin']));
drop policy if exists sessions_self_read on public.flow_sessions;
create policy sessions_self_read on public.flow_sessions
  for select using (user_id = auth.uid());
drop policy if exists audit_admin_read on public.flow_audit_log;
create policy audit_admin_read on public.flow_audit_log
  for select using (public.flow_has_role(workspace_id, array['owner','admin']));
drop policy if exists photo_metadata_member on public.photo_project_metadata;
create policy photo_metadata_member on public.photo_project_metadata
  for all using (public.flow_is_member(workspace_id))
  with check (public.flow_has_role(workspace_id, array['owner','admin','editor']));
drop policy if exists bridge_rules_member_read on public.bridge_rules;
create policy bridge_rules_member_read on public.bridge_rules
  for select using (public.flow_is_member(workspace_id));
drop policy if exists bridge_destinations_admin_read on public.bridge_destinations;
create policy bridge_destinations_admin_read on public.bridge_destinations
  for select using (public.flow_has_role(workspace_id, array['owner','admin']));
drop policy if exists workflows_member on public.workflows;
create policy workflows_member on public.workflows
  for all using (public.flow_is_member(workspace_id))
  with check (public.flow_has_role(workspace_id, array['owner','admin','editor']));
drop policy if exists integrations_member_read on public.integrations;
create policy integrations_member_read on public.integrations
  for select using (public.flow_is_member(workspace_id));
drop policy if exists executions_member_read on public.workflow_executions;
create policy executions_member_read on public.workflow_executions
  for select using (public.flow_is_member(workspace_id));

-- Último dono: trigger/RPC de remoção e rebaixamento deve recusar quando
-- count(role='owner') <= 1. Não liberar update/delete direto em members.
revoke insert, update, delete on public.workspace_members from authenticated;
revoke insert, update, delete on public.flow_invitations from authenticated;
revoke insert, update, delete on public.flow_sessions from authenticated;
revoke insert, update, delete on public.bridge_destinations from authenticated;
