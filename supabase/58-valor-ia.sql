-- Script 58 — Atendente IA na mensalidade.
-- A IA não tem cortesia: é cobrada desde o primeiro mês, mesmo
-- durante o teste do plano e do site. A coluna guarda o valor
-- da IA separado na fatura (o código já funciona sem ela, mas
-- o detalhamento da fatura usa esta coluna).
alter table pagamentos_assinatura
  add column if not exists valor_ia numeric(10,2) not null default 0;
