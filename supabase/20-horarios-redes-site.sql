-- Horário de funcionamento editável do site + redes sociais do rodapé.
alter table sites_empresa add column if not exists horarios_funcionamento jsonb;
alter table sites_empresa add column if not exists facebook text;
alter table sites_empresa add column if not exists tiktok text;
alter table sites_empresa add column if not exists youtube text;
