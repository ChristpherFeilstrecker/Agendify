-- Script 57 — Taxa da maquininha (cartão) por empresa.
-- O Financeiro desconta taxa_cartao_pct% do que entrou no cartão
-- (comandas e reservas pagas no cartão) ao calcular o lucro.
alter table empresas
  add column if not exists taxa_cartao_pct numeric(5,2) not null default 0;
