-- ------------------------------------------------------------
-- 36. Ficha da cliente (observações) + endereço da empresa
--     (link "como chegar" na confirmação) — decisão do
--     Christopher em 2026-12-08.
-- ------------------------------------------------------------

alter table clientes
  add column if not exists observacoes text;

alter table empresas
  add column if not exists endereco text;
