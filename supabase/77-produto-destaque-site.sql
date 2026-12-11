-- Script 77: produto em destaque no site da empresa (seção "Nossos produtos").
-- O dono marca "Destaque no site" no produto (aba Vitrine do painel de comércio)
-- e só os marcados aparecem na seção Nossos produtos do site.
alter table public.produtos_comercio
  add column if not exists destaque boolean not null default false;

-- Liga/desliga a seção "Nossos produtos" no site (aba Vendas pelo link do painel).
alter table public.sites_empresa
  add column if not exists produtos_ativo boolean not null default true;

notify pgrst, 'reload schema';
