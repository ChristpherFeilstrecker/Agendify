-- 29-lista-espera.sql
-- Lista de espera (plano Completo): cliente aguarda uma vaga; quando um
-- agendamento é cancelado, o sistema oferece o horário pelo WhatsApp.
create table if not exists public.lista_espera (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  profissional_id uuid not null references public.profissionais(id) on delete cascade,
  servico_id uuid not null references public.servicos(id) on delete cascade,
  data_desejada date not null,
  status text not null default 'aguardando'
    check (status in ('aguardando', 'ofertado', 'aceito', 'cancelado')),
  oferta_inicio timestamptz,
  oferta_fim timestamptz,
  oferta_expira_em timestamptz,
  ultima_oferta_inicio timestamptz,
  agendamento_id uuid references public.agendamentos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists lista_espera_busca_idx
  on public.lista_espera (empresa_id, profissional_id, data_desejada, status, criado_em);

create index if not exists lista_espera_ofertas_idx
  on public.lista_espera (status, oferta_expira_em)
  where status = 'ofertado';

alter table public.lista_espera enable row level security;
-- Sem políticas públicas: só a API (service role) acessa, como nas demais tabelas.
