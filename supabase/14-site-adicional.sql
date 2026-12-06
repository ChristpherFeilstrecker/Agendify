-- ============================================================
-- PlinWeb - Script 14: site da empresa como adicional
-- (R$ 9,90/mês sobre o plano, em qualquer plano)
-- Rode no SQL Editor do Supabase.
-- ============================================================

alter table empresas
  add column if not exists site_adicional_ativo boolean not null default false;

create table if not exists sites_empresa (
  empresa_id uuid primary key references empresas (id) on delete cascade,
  titulo text,
  sobre text,
  foto_capa_url text,
  fotos jsonb not null default '[]'::jsonb,
  instagram text,
  endereco text,
  atualizado_em timestamptz not null default now()
);

alter table pagamentos_assinatura
  add column if not exists valor_site numeric(10,2) not null default 0;
