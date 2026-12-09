-- ------------------------------------------------------------
-- 37. Pacotes de serviços (Intermediário e Completo): o salão
--     vende um pacote (ex.: 10 sessões), a receita entra na
--     venda e cada atendimento abate 1 sessão do saldo.
--     Decisão do Christopher em 2026-12-08.
-- ------------------------------------------------------------

create table if not exists pacotes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  nome text not null,
  servico_id uuid not null references servicos (id) on delete cascade,
  sessoes_total int not null check (sessoes_total >= 2),
  preco numeric(10,2) not null check (preco > 0),
  validade_dias int check (validade_dias is null or validade_dias > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists pacotes_clientes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  pacote_id uuid not null references pacotes (id) on delete cascade,
  cliente_id uuid not null references clientes (id) on delete cascade,
  sessoes_restantes int not null,
  preco_pago numeric(10,2) not null,
  comprado_em timestamptz not null default now(),
  expira_em timestamptz,
  status text not null default 'ativo' check (status in ('ativo', 'esgotado', 'expirado', 'cancelado'))
);

create table if not exists pacote_usos (
  id uuid primary key default gen_random_uuid(),
  pacote_cliente_id uuid not null references pacotes_clientes (id) on delete cascade,
  agendamento_id uuid not null references agendamentos (id) on delete cascade,
  usado_em timestamptz not null default now(),
  devolvido_em timestamptz
);

alter table agendamentos
  add column if not exists pacote_cliente_id uuid references pacotes_clientes (id) on delete set null;

create index if not exists idx_pacotes_empresa on pacotes (empresa_id);
create index if not exists idx_pacotes_clientes_cliente on pacotes_clientes (empresa_id, cliente_id, status);
create index if not exists idx_pacote_usos_agendamento on pacote_usos (agendamento_id);
