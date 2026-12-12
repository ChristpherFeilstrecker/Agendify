-- Descricao do produto (aparece no card Nossos produtos do site)
alter table produtos_comercio add column if not exists descricao text;
notify pgrst, 'reload schema';
