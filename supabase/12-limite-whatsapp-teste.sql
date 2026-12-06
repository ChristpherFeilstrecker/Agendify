-- ============================================================
-- Agendify — 12: limite de absorção de WhatsApp no teste
-- Rode no SQL Editor do Supabase (depois do 11).
--
-- Valor mensal de WhatsApp que a plataforma absorve durante
-- a cortesia. Acima dele, a empresa paga o uso integral do
-- mês. Editável no painel master, em Configuração.
-- ============================================================

alter table plataforma_config
  add column if not exists limite_absorcao_whatsapp_teste numeric(10,2) not null default 5;
