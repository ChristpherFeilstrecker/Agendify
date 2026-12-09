-- ------------------------------------------------------------
-- 39. Controle de estoque de produtos (plano Completo):
--     estoque_qtd nulo = não controla; ao concluir o
--     atendimento, o sistema abate a quantidade usada no
--     serviço. Decisão do Christopher em 2026-12-09.
-- ------------------------------------------------------------

alter table produtos
  add column if not exists estoque_qtd numeric(10,2),
  add column if not exists estoque_minimo numeric(10,2) not null default 0;

alter table agendamentos
  add column if not exists estoque_baixado boolean not null default false;
