-- Script 31: liga o RLS nas tabelas lista_espera (script 29) e
-- whatsapp_conversas (script 30), que nasceram sem essa proteção.
-- A API usa a chave service_role, que ignora RLS, então nada quebra:
-- o RLS só bloqueia acesso direto com chaves públicas (anon/authenticated).
-- Idempotente: pode rodar mais de uma vez.

alter table public.lista_espera enable row level security;
alter table public.whatsapp_conversas enable row level security;

notify pgrst, 'reload schema';
