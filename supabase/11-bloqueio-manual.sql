-- ============================================================
-- Agendify — 11: bloqueio manual pelo master
-- Rode no SQL Editor do Supabase (depois do 10).
--
-- bloqueio_manual: o dono da plataforma pode bloquear o
-- serviço de uma empresa na hora (ex.: comprovante falso),
-- independente de vencimento. Desbloqueia pelo painel master.
-- ============================================================

alter table empresas
  add column if not exists bloqueio_manual boolean not null default false;
