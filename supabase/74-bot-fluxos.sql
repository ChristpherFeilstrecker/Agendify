-- Editor de conversas dos bots: fluxos editáveis pelo Master.
create table if not exists public.bot_fluxos (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique,
  nome text not null,
  passos jsonb not null default '[]'::jsonb,
  instrucoes_ia text,
  atualizado_em timestamptz not null default now()
);
notify pgrst, 'reload schema';
