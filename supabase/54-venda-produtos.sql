-- Script 54 — venda de produtos pelo link de agendamento.
-- Produto marcado como disponível aparece para a cliente reservar;
-- formas de pagamento aceitas são editáveis no admin (aba Produtos).

alter table public.produtos
  add column if not exists disponivel_venda boolean not null default false;

alter table public.empresas
  add column if not exists venda_pix boolean not null default true,
  add column if not exists venda_cartao boolean not null default true,
  add column if not exists venda_dinheiro boolean not null default true,
  add column if not exists venda_crediario boolean not null default false,
  add column if not exists crediario_max_parcelas integer not null default 3;

create table if not exists public.produto_reservas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas (id) on delete cascade,
  cliente_id uuid references public.clientes (id) on delete set null,
  cliente_nome text not null,
  cliente_telefone text not null,
  agendamento_id uuid references public.agendamentos (id) on delete set null,
  forma_pagamento text not null check (forma_pagamento in ('pix', 'cartao', 'dinheiro', 'crediario')),
  status text not null default 'reservado' check (status in ('reservado', 'pago', 'entregue', 'cancelado')),
  total numeric not null default 0,
  pago_em timestamptz,
  criado_em timestamptz not null default now()
);

create table if not exists public.produto_reserva_itens (
  id uuid primary key default gen_random_uuid(),
  reserva_id uuid not null references public.produto_reservas (id) on delete cascade,
  produto_id uuid references public.produtos (id) on delete set null,
  nome text not null,
  quantidade numeric not null default 1,
  valor_unitario numeric not null default 0,
  custo_unitario numeric not null default 0
);

create index if not exists produto_reservas_empresa_idx
  on public.produto_reservas (empresa_id, criado_em desc);

-- Crediário: parcelas da venda (numero 0 = entrada).
create table if not exists public.produto_parcelas (
  id uuid primary key default gen_random_uuid(),
  reserva_id uuid not null references public.produto_reservas (id) on delete cascade,
  numero integer not null,
  valor numeric not null,
  vencimento date not null,
  status text not null default 'pendente' check (status in ('pendente', 'pago', 'cancelado')),
  pago_em timestamptz,
  lembrete_enviado boolean not null default false
);

create index if not exists produto_parcelas_vencimento_idx
  on public.produto_parcelas (vencimento, status);

notify pgrst, 'reload schema';
