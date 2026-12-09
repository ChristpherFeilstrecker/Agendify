-- 55: despesas e contas a pagar do financeiro.
-- Despesa recorrente: a linha original é o modelo; o sistema gera a
-- instância de cada mês com origem_id apontando para o modelo.

create table if not exists public.despesas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas (id) on delete cascade,
  descricao text not null,
  categoria text not null default 'Outros',
  valor numeric not null default 0,
  vencimento date not null,
  pago boolean not null default false,
  pago_em date,
  recorrente boolean not null default false,
  origem_id uuid references public.despesas (id) on delete cascade,
  criado_em timestamptz not null default now()
);

create index if not exists despesas_empresa_idx
  on public.despesas (empresa_id, vencimento);

notify pgrst, 'reload schema';
