-- ============================================================
-- Agendify — 13: preço e duração por profissional
-- Rode no SQL Editor do Supabase (depois do 12).
--
-- O mesmo serviço pode ter preço (e duração) diferentes para
-- cada profissional. Quando o vínculo não tem valor próprio,
-- vale o preço/duração base do serviço.
-- ============================================================

alter table profissional_servicos
  add column if not exists preco numeric(10,2),
  add column if not exists duracao_minutos int check (duracao_minutos is null or duracao_minutos > 0);
