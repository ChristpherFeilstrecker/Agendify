-- Extras por empresa (produtos, mensalidades, turmas) ativados pelo Master.
alter table empresas add column if not exists extras jsonb not null default '{}'::jsonb;
