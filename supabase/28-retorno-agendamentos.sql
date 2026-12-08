-- 28-retorno-agendamentos.sql
-- Agrupa os agendamentos de um retorno (semanal/quinzenal/mensal) para
-- permitir cancelar a série inteira de uma vez.
alter table public.agendamentos add column if not exists retorno_id uuid;

create index if not exists agendamentos_retorno_idx
  on public.agendamentos (retorno_id)
  where retorno_id is not null;
