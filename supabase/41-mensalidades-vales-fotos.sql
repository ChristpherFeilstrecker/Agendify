-- ------------------------------------------------------------
-- 41. Mensalidade recorrente da cliente, fotos na ficha e
--     vale-presente (Completo). Decisões do Christopher em
--     2026-12-09.
-- ------------------------------------------------------------

alter table clientes
  add column if not exists fotos jsonb not null default '[]'::jsonb;

create table if not exists planos_mensalidade (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  nome text not null,
  valor numeric(10,2) not null check (valor > 0),
  dia_vencimento int not null default 10 check (dia_vencimento between 1 and 28),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists assinaturas_mensalidade (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  plano_id uuid not null references planos_mensalidade (id) on delete cascade,
  cliente_id uuid not null references clientes (id) on delete cascade,
  status text not null default 'ativa' check (status in ('ativa', 'pausada', 'cancelada')),
  proximo_vencimento date not null,
  criado_em timestamptz not null default now(),
  unique (plano_id, cliente_id)
);

create table if not exists cobrancas_mensalidade (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  assinatura_id uuid not null references assinaturas_mensalidade (id) on delete cascade,
  competencia text not null,
  valor numeric(10,2) not null,
  vencimento date not null,
  status text not null default 'pendente' check (status in ('pendente', 'pago', 'cancelado')),
  pago_em timestamptz,
  avisado_em timestamptz,
  unique (assinatura_id, competencia)
);

create table if not exists vales_presente (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  codigo text not null,
  valor numeric(10,2) not null check (valor > 0),
  saldo numeric(10,2) not null,
  comprador_nome text,
  presenteado_nome text,
  status text not null default 'ativo' check (status in ('ativo', 'usado', 'cancelado')),
  expira_em date,
  criado_em timestamptz not null default now(),
  unique (empresa_id, codigo)
);

alter table comandas
  drop constraint if exists comandas_forma_pagamento_check;
alter table comandas
  add constraint comandas_forma_pagamento_check
  check (forma_pagamento in ('pix', 'cartao', 'dinheiro', 'pacote', 'vale', 'outro'));
