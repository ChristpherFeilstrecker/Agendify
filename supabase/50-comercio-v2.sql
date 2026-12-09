-- Script 50: PlinWeb V2 — pequenos comércios (fruteiras, ferragens, padarias, bares)
-- Produtos por unidade/peso/metro/dose, venda com Pix de valor exato, financeiro por dia.

alter table public.empresas
  add column if not exists tipo text not null default 'agendamento'
  check (tipo in ('agendamento', 'comercio'));

create table if not exists public.produtos_comercio (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nome text not null,
  tipo_medida text not null default 'unidade' check (tipo_medida in ('unidade', 'peso', 'metro', 'dose')),
  preco numeric(10,2) not null default 0,
  custo numeric(10,2) not null default 0,
  estoque numeric(12,3) not null default 0,
  estoque_minimo numeric(12,3) not null default 0,
  doses_por_garrafa integer,
  garrafas_estoque integer not null default 0,
  doses_restantes_garrafa integer not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.vendas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  total numeric(10,2) not null default 0,
  custo_total numeric(10,2) not null default 0,
  forma_pagamento text not null default 'pix' check (forma_pagamento in ('pix', 'dinheiro', 'cartao')),
  status text not null default 'concluida' check (status in ('concluida', 'cancelada')),
  pix_copia_cola text,
  criado_em timestamptz not null default now()
);

create table if not exists public.venda_itens (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references public.vendas(id) on delete cascade,
  produto_id uuid references public.produtos_comercio(id) on delete set null,
  nome text not null,
  tipo_medida text not null,
  quantidade numeric(12,3) not null,
  preco_unitario numeric(10,2) not null,
  custo_unitario numeric(10,2) not null default 0,
  subtotal numeric(10,2) not null
);

create table if not exists public.garrafa_fechamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  produto_id uuid not null references public.produtos_comercio(id) on delete cascade,
  doses_vendidas integer not null,
  receita numeric(10,2) not null,
  custo numeric(10,2) not null,
  lucro numeric(10,2) not null,
  fechado_em timestamptz not null default now()
);

create index if not exists produtos_comercio_empresa_idx on public.produtos_comercio (empresa_id, ativo);
create index if not exists vendas_empresa_idx on public.vendas (empresa_id, criado_em desc);
create index if not exists venda_itens_venda_idx on public.venda_itens (venda_id);
