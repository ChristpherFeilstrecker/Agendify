-- Script 49: representantes (vendedores comissionados)
-- Aba Representante no Master; link pw.tec.br/<codigo>/cadastro;
-- comissão: meses inteiros conforme cortesia + 24,24% para sempre.

create table if not exists public.representantes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  codigo text not null unique,
  whatsapp text,
  pix_chave text,
  senha_hash text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table public.empresas
  add column if not exists representante_id uuid references public.representantes(id) on delete set null;

create table if not exists public.comissoes_representante (
  id uuid primary key default gen_random_uuid(),
  representante_id uuid not null references public.representantes(id) on delete cascade,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  competencia text not null,
  tipo text not null check (tipo in ('inteira', 'percentual')),
  base numeric(10,2) not null,
  valor numeric(10,2) not null,
  status text not null default 'prevista' check (status in ('prevista', 'paga')),
  pago_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (representante_id, empresa_id, competencia)
);

create index if not exists comissoes_rep_idx on public.comissoes_representante (representante_id, competencia);
create index if not exists empresas_rep_idx on public.empresas (representante_id);

-- Representante de TESTE para validar o fluxo (senha: rep123).
-- Apague ou desative no Master depois do teste.
insert into public.representantes (nome, codigo, whatsapp, senha_hash)
values ('Representante Teste', 'teste-rep', '5551999990040', '$2b$10$W1hjD8iz/KjDoe9Q0A3yGuqXFTjnshN3D31ZBCDy3e6Lh.yFfyXj2')
on conflict (codigo) do nothing;
