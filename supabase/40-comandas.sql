-- ------------------------------------------------------------
-- 40. Comanda digital + caixa do dia (Intermediário e
--     Completo): fecha o atendimento com serviço + produtos
--     vendidos, forma de pagamento e total no caixa.
--     Decisão do Christopher em 2026-12-09.
-- ------------------------------------------------------------

alter table produtos
  add column if not exists preco_venda numeric(10,2);

create table if not exists comandas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas (id) on delete cascade,
  agendamento_id uuid references agendamentos (id) on delete set null,
  cliente_id uuid references clientes (id) on delete set null,
  cliente_nome text,
  profissional_id uuid references profissionais (id) on delete set null,
  status text not null default 'aberta' check (status in ('aberta', 'fechada', 'cancelada')),
  desconto numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  forma_pagamento text check (forma_pagamento in ('pix', 'cartao', 'dinheiro', 'pacote', 'outro')),
  aberto_em timestamptz not null default now(),
  fechado_em timestamptz
);

create table if not exists comanda_itens (
  id uuid primary key default gen_random_uuid(),
  comanda_id uuid not null references comandas (id) on delete cascade,
  tipo text not null check (tipo in ('servico', 'produto', 'outro')),
  descricao text not null,
  quantidade numeric(10,2) not null default 1,
  valor_unitario numeric(10,2) not null,
  custo_unitario numeric(10,2) not null default 0,
  produto_id uuid references produtos (id) on delete set null,
  servico_id uuid references servicos (id) on delete set null
);

create index if not exists idx_comandas_empresa on comandas (empresa_id, status, fechado_em);
create index if not exists idx_comanda_itens_comanda on comanda_itens (comanda_id);
