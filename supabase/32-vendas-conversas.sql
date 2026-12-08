-- 32-vendas-conversas.sql
-- Conversas do bot de vendas (Lia) no número comercial da PlinWeb.
-- Uma linha por lead (telefone), com o estado da conversa em JSON.
-- Idempotente: pode rodar mais de uma vez.

create table if not exists public.vendas_conversas (
  id uuid primary key default gen_random_uuid(),
  telefone text not null unique,
  conversa jsonb not null,
  ultima_mensagem_em timestamptz not null default now(),
  followup_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_vendas_conversas_followup
  on public.vendas_conversas (followup_em)
  where followup_em is not null;

alter table public.vendas_conversas enable row level security;

notify pgrst, 'reload schema';
