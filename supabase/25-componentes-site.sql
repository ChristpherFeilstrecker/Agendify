-- PlinWeb — componentes novos do site do salão:
-- promoções, combos especiais, destaques do Instagram e foto nos depoimentos.
-- Rode no SQL Editor do Supabase (uma vez).

-- Liga/desliga de cada componente no site da empresa.
alter table public.sites_empresa add column if not exists promocoes_ativo boolean not null default false;
alter table public.sites_empresa add column if not exists combos_ativo boolean not null default false;
alter table public.sites_empresa add column if not exists destaques_ativo boolean not null default false;

-- Promoções: serviço já cadastrado com preço especial.
create table if not exists public.promocoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  servico_id uuid not null references public.servicos(id) on delete cascade,
  titulo text not null,
  descricao text not null default '',
  preco_promocional numeric(10,2) not null check (preco_promocional >= 0),
  ordem integer not null default 0,
  criado_em timestamptz not null default now()
);
create index if not exists promocoes_empresa_idx on public.promocoes (empresa_id, ordem, criado_em);

-- Combos especiais: conjunto de serviços com preço fechado.
create table if not exists public.combos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  titulo text not null,
  descricao text not null default '',
  preco numeric(10,2) not null check (preco >= 0),
  ordem integer not null default 0,
  criado_em timestamptz not null default now()
);
create index if not exists combos_empresa_idx on public.combos (empresa_id, ordem, criado_em);

create table if not exists public.combo_servicos (
  combo_id uuid not null references public.combos(id) on delete cascade,
  servico_id uuid not null references public.servicos(id) on delete cascade,
  primary key (combo_id, servico_id)
);

-- Destaques do Instagram: postagens cadastradas manualmente (upload + link).
create table if not exists public.instagram_destaques (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  imagem_url text not null,
  categoria text not null default '',
  legenda text not null default '',
  link text not null default '',
  ordem integer not null default 0,
  criado_em timestamptz not null default now()
);
create index if not exists instagram_destaques_empresa_idx on public.instagram_destaques (empresa_id, ordem, criado_em);

-- Segurança: a API acessa o banco com a service_role e ignora o RLS;
-- com o RLS ligado e sem políticas, a chave pública (anon) não lê
-- nem escreve nestas tabelas. Mesmo padrão dos scripts 23 e 24.
alter table public.promocoes enable row level security;
alter table public.combos enable row level security;
alter table public.combo_servicos enable row level security;
alter table public.instagram_destaques enable row level security;
