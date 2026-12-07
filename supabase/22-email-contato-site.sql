-- E-mail de contato exibido no rodapé do site.
alter table sites_empresa add column if not exists email_contato text;
