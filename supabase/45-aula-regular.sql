-- 45: Modo academia — serviço "aula regular" (pago por mensalidade, não por aula).
-- Rodar no SQL Editor do Supabase.
alter table public.servicos add column if not exists aula_regular boolean not null default false;
