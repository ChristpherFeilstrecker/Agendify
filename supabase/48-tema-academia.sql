-- 48-tema-academia.sql
-- Libera o tema 'e' (Academia) na tabela sites_empresa.
-- A constraint criada no script 19 só aceitava 'a', 'c' e 'd';
-- salvar o modelo Academia falhava com violação de check.

do $$
declare
  nome_constraint text;
begin
  select conname into nome_constraint
  from pg_constraint
  where conrelid = 'public.sites_empresa'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%tema%';

  if nome_constraint is not null then
    execute format('alter table public.sites_empresa drop constraint %I', nome_constraint);
  end if;

  alter table public.sites_empresa
    add constraint sites_empresa_tema_check check (tema in ('a', 'c', 'd', 'e'));
end $$;
