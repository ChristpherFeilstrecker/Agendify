-- ============================================================
-- Agendify — script 05: fechamento e repasse dos custos de
-- WhatsApp
-- Data: 2026-12-05 · Rodar DEPOIS dos scripts 01, 02, 03 e 04.
-- Supabase: SQL Editor > New query > colar > Run
-- (pode usar "Run without RLS").
--
-- Modelo de cobrança (decisão do Christopher):
--  - Quem paga a Meta é a plataforma (Christopher), centralizado.
--  - Cada empresa reembolsa o WhatsApp que usou junto com a
--    mensalidade do mês seguinte, sem margem sobre a tarifa.
--  - O custo real vem dos status de entrega da Meta (webhook):
--    só mensagem ENTREGUE conta. Serviço: 1.000 grátis/mês por
--    número, depois R$ 0,035. Utilidade: R$ 0,035 por entregue.
--
-- O que entra:
--  1. whatsapp_mensagens: entrega e precificação da Meta
--     (entregue_em, meta_categoria, meta_billable, custo_real).
--  2. pagamentos_assinatura: a mensalidade passa a ser
--     valor_plano + valor_whatsapp (fechamento do mês anterior)
--     = valor (total). whatsapp_detalhes guarda o breakdown.
-- ============================================================

-- 1. Entrega e precificação real de cada mensagem.
--    meta_categoria/meta_billable vêm do status.pricing do
--    webhook da Meta. custo_real é preenchido no fechamento do
--    mês (serviço só custa depois das 1.000 grátis).
alter table whatsapp_mensagens
  add column if not exists entregue_em timestamptz;
alter table whatsapp_mensagens
  add column if not exists meta_categoria text;
alter table whatsapp_mensagens
  add column if not exists meta_billable boolean;
alter table whatsapp_mensagens
  add column if not exists custo_real numeric(10,4);

-- Buscas do webhook (por ID da Meta) e do fechamento mensal.
create index if not exists idx_whatsapp_mensagens_provedor
  on whatsapp_mensagens (provedor_mensagem_id);
create index if not exists idx_whatsapp_mensagens_entregues
  on whatsapp_mensagens (empresa_id, status, entregue_em);

-- 2. Mensalidade = plano + WhatsApp do mês anterior.
alter table pagamentos_assinatura
  add column if not exists valor_plano numeric(10,2);
alter table pagamentos_assinatura
  add column if not exists valor_whatsapp numeric(10,2) not null default 0;
alter table pagamentos_assinatura
  add column if not exists whatsapp_detalhes jsonb not null default '{}'::jsonb;
alter table pagamentos_assinatura
  add column if not exists fechado_em timestamptz;

-- Linhas antigas: o valor que já existia era só o plano.
update pagamentos_assinatura
   set valor_plano = valor
 where valor_plano is null;
