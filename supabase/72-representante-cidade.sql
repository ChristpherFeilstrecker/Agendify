-- Script 72: cidade do representante (cadastro público)
alter table public.representantes add column if not exists cidade text;
notify pgrst, 'reload schema';
