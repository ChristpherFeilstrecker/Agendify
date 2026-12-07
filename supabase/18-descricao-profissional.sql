-- 18-descricao-profissional.sql
-- Descrição opcional da profissional (aparece no site do salão).

alter table profissionais
  add column if not exists descricao text;
