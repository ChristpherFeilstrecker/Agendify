-- Fila do Dovakin: casos que a IA da Lia não resolveu, aguardando revisão
-- do Dovakin antes de escalarem para o Christopher.
create table if not exists public.fila_atendimento (
  id uuid primary key default gen_random_uuid(),
  telefone text not null,
  nome text,
  origem text not null default 'lia',
  pergunta text not null,
  contexto jsonb,
  status text not null default 'pendente',
  resposta text,
  criado_em timestamptz not null default now(),
  resolvido_em timestamptz
);
create index if not exists fila_atendimento_status_idx on public.fila_atendimento (status, criado_em);
notify pgrst, 'reload schema';
