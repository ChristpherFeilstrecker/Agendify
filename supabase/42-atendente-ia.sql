-- ------------------------------------------------------------
-- 42. Atendente IA (adicional R$ 49,90/mês, Intermediário e
--     Completo): responde clientes no WhatsApp do salão com
--     preços, horários e agendamento guiado. Custo de IA por
--     salão medido em ia_uso, com teto de R$ 30/mês.
--     Decisão do Christopher em 2026-12-08/09.
-- ------------------------------------------------------------

alter table empresas
  add column if not exists atendente_ia_ativo boolean not null default false;

create table if not exists ia_conversas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  telefone_cliente text not null,
  historico jsonb not null default '[]'::jsonb,
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, telefone_cliente)
);

create table if not exists ia_uso (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  mes text not null,
  mensagens int not null default 0,
  tokens_entrada bigint not null default 0,
  tokens_saida bigint not null default 0,
  custo_estimado numeric(10,4) not null default 0,
  unique (empresa_id, mes)
);
