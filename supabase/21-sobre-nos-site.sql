-- Seção "Sobre nós" do site: título e foto da fachada (o texto usa a coluna sobre).
alter table sites_empresa add column if not exists sobre_titulo text;
alter table sites_empresa add column if not exists foto_fachada_url text;
