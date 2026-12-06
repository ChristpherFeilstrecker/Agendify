-- ============================================================
-- PlinWeb - Script 15: cobrar o site durante o teste
-- (quando o cliente quer o domínio dele apontando pro site)
-- Rode no SQL Editor do Supabase.
-- ============================================================

alter table empresas
  add column if not exists site_cobrar_no_teste boolean not null default false,
  add column if not exists site_ativado_em timestamptz;
