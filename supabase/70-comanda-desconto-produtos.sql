-- Script 70: desconto separado por tipo na comanda (serviços x produtos).
-- A coluna desconto existente passa a ser o desconto dos serviços.
alter table public.comandas
  add column if not exists desconto_produtos numeric not null default 0;
