-- Temas do site do salão (A elegante, C minimalista, D preto moderno)
-- e depoimentos de clientes editáveis na aba Site.
alter table sites_empresa add column if not exists tema text not null default 'a' check (tema in ('a', 'c', 'd'));
alter table sites_empresa add column if not exists depoimentos jsonb not null default '[]'::jsonb;
alter table sites_empresa add column if not exists avaliacao text;
