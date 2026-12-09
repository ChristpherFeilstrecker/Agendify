-- Script 53 — quantidades de produtos editáveis por atendimento.
-- Guarda a quantidade realmente usada em cada agendamento (quando a
-- dona ajusta no botão "Produtos usados"). Sem linha aqui, vale o
-- padrão cadastrado no serviço (servico_produtos).

create table if not exists public.agendamento_produtos (
  id uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references public.agendamentos (id) on delete cascade,
  produto_id uuid not null references public.produtos (id) on delete cascade,
  quantidade numeric not null default 0,
  criado_em timestamptz not null default now(),
  unique (agendamento_id, produto_id)
);

create index if not exists agendamento_produtos_agendamento_idx
  on public.agendamento_produtos (agendamento_id);

notify pgrst, 'reload schema';
